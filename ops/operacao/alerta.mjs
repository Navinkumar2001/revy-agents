#!/usr/bin/env node
// O alerta que chega ao dono. Quem chama é o timer (alerta de rodada) e o vigia
// (gateway ou timer parado, resumo do dia).
//
// Canal: o tópico "Alertas" do grupo no Telegram (TELEGRAM_BOT_TOKEN no .env e grupo com tópico
// `alertas` em config/pessoas.json); sem isso, email por SMTP, sem dependência. Sem nenhum dos
// dois nada é enviado e quem chamou fica sabendo ("sem-canal"). Telegram que falha não cai no
// email na mesma chamada: devolve "falhou" e a rodada seguinte tenta de novo.
//
// Config do email pelo ambiente (o .env, fora do git):
//   ALERTA_PARA           quem recebe
//   ALERTA_SMTP_HOST      servidor, com TLS direto (porta 465; STARTTLS na 587 não é suportado)
//   ALERTA_SMTP_USUARIO   login; no Gmail, o endereço
//   ALERTA_SMTP_SENHA     senha; no Gmail, uma senha de app
//   ALERTA_SMTP_PORTA     opcional, padrão 465
//   ALERTA_DE             opcional, padrão o usuário
//
// Uso:
//   node --env-file=.env ops/operacao/alerta.mjs teste     manda um alerta de teste pelo canal ativo
import { idiomaDoDono } from "../comum/texto.mjs";
import { alertaNoIdioma } from "./alerta-idioma.mjs";
import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { connect as conectarTls } from "node:tls";
import { pathToFileURL } from "node:url";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { diaDe, limparFrase } from "../comum/erros.mjs";
import { configDoTelegram, enviarTelegram } from "../canal/telegram.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { registrarAviso } from "./avisos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";

const ENDERECO = /^[^\s<>@]+@[^\s<>@]+$/;
const TEMPO_MS = 20_000;

export function configDoAlerta(ambiente = process.env) {
  const v = (nome) => ambiente[nome]?.trim() || undefined;
  const cfg = { para: v("ALERTA_PARA"), host: v("ALERTA_SMTP_HOST"), usuario: v("ALERTA_SMTP_USUARIO"), senha: v("ALERTA_SMTP_SENHA") };
  if (!cfg.para || !cfg.host || !cfg.usuario || !cfg.senha) return null;
  cfg.porta = Number(v("ALERTA_SMTP_PORTA") ?? 465);
  cfg.de = v("ALERTA_DE") ?? cfg.usuario;
  if (!ENDERECO.test(cfg.para) || !ENDERECO.test(cfg.de) || !Number.isInteger(cfg.porta) || /\s/.test(cfg.host)) return null;
  return cfg;
}

const b64 = (texto) => Buffer.from(texto, "utf8").toString("base64");

// Assunto em palavras codificadas de até 45 bytes: cabe no limite de 75 da RFC 2047 com acento.
function codificarAssunto(assunto) {
  const partes = [];
  let atual = "";
  for (const letra of assunto) {
    if (Buffer.byteLength(atual + letra) > 45) {
      partes.push(atual);
      atual = "";
    }
    atual += letra;
  }
  partes.push(atual);
  return partes.map((p) => `=?UTF-8?B?${b64(p)}?=`).join("\r\n ");
}

export function montarMensagem(cfg, { assunto, texto, agora = Date.now() }) {
  const umaLinha = String(assunto).replace(/[\r\n]+/g, " ").trim().slice(0, 120);
  return [
    `From: ${cfg.de}`,
    `To: ${cfg.para}`,
    `Subject: ${codificarAssunto(umaLinha)}`,
    `Date: ${new Date(agora).toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${agora}.${Math.random().toString(36).slice(2)}@brain>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    // Corpo em base64: nenhuma linha começa com ponto e nada do texto vira comando.
    ...(b64(String(texto)).match(/.{1,76}/g) ?? [""]),
  ].join("\r\n");
}

// Uma conversa SMTP inteira. O erro leva só o passo e o código do servidor, nunca a senha nem a resposta.
export async function enviarEmail(cfg, mensagem, { conectar = (c) => conectarTls({ host: c.host, port: c.porta, servername: c.host }) } = {}) {
  const socket = conectar(cfg);
  socket.setEncoding("utf8");
  socket.setTimeout(TEMPO_MS, () => socket.destroy(new Error("tempo esgotado")));
  let buffer = "";
  const respostas = [];
  let falhou = null;
  let espera = null;
  const entregar = () => {
    if (!espera || !(respostas.length || falhou)) return;
    const { ok, falha } = espera;
    espera = null;
    if (respostas.length) ok(respostas.shift());
    else falha(falhou);
  };
  socket.on("data", (pedaco) => {
    buffer += pedaco;
    for (;;) {
      // Resposta de várias linhas: "250-..." repetido e a última com espaço depois do código.
      const m = /^(?:\d{3}-[^\n]*\n)*\d{3}(?: [^\n]*)?\r?\n/.exec(buffer);
      if (!m) break;
      buffer = buffer.slice(m[0].length);
      respostas.push(m[0]);
    }
    entregar();
  });
  const parar = (err) => {
    falhou ??= new Error(err?.code ?? err?.message ?? "conexão fechada");
    entregar();
  };
  socket.on("error", parar);
  socket.on("close", () => parar());

  const esperar = async (passo, codigo) => {
    let r;
    try {
      r = await new Promise((ok, falha) => {
        espera = { ok, falha };
        entregar();
      });
    } catch (err) {
      throw new Error(`smtp ${passo}: ${err.message}`);
    }
    if (!r.startsWith(codigo)) throw new Error(`smtp ${passo}: servidor respondeu ${r.slice(0, 3)}`);
  };
  const mandar = (passo, linha, codigo) => {
    socket.write(linha + "\r\n");
    return esperar(passo, codigo);
  };
  try {
    await esperar("conexão", "220");
    await mandar("ehlo", `EHLO ${hostname().replace(/[^A-Za-z0-9.-]/g, "") || "localhost"}`, "250");
    await mandar("auth", "AUTH LOGIN", "334");
    await mandar("usuário", b64(cfg.usuario), "334");
    await mandar("senha", b64(cfg.senha), "235");
    await mandar("remetente", `MAIL FROM:<${cfg.de}>`, "250");
    await mandar("destinatário", `RCPT TO:<${cfg.para}>`, "25");
    await mandar("data", "DATA", "354");
    await mandar("corpo", montarMensagem(cfg, mensagem) + "\r\n.", "250");
    socket.end("QUIT\r\n");
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

const arquivoDeEstado = (raiz) => join(pastaDeEstado(raiz), "brain-alertas-estado.json");

// Canal ativo: Telegram (precisa de grupo com tópico alertas), senão email, senão null.
export function canalDoAlerta(raiz, ambiente = process.env) {
  let pessoas = {};
  try {
    pessoas = lerPessoas(raiz);
  } catch {
    // pessoas.json ilegível: sem Telegram, cai para o email
  }
  const telegram = configDoTelegram(ambiente, pessoas);
  if (telegram && telegram.grupo != null && telegram.topicos?.alertas != null) return { tipo: "telegram", cfg: telegram };
  const email = configDoAlerta(ambiente);
  return email ? { tipo: "email", cfg: email } : null;
}

const enviarPeloCanal = (canal, mensagem, buscar) =>
  canal.tipo === "telegram"
    ? enviarTelegram(canal.cfg, { para: "alertas", texto: `${mensagem.assunto}\n${mensagem.texto}`.trimEnd() }, { buscar })
    : enviarEmail(canal.cfg, mensagem);

// Manda no máximo um alerta por chave por dia (dia de São Paulo). Devolve "enviado",
// "repetido", "sem-canal" ou "falhou"; nunca lança. Só marca a chave quando o envio deu certo,
// então a rodada seguinte tenta de novo. O texto passa pelo mesmo filtro do registro de erros.
// `enviar` (teste) troca o canal; `buscar` troca o fetch do Telegram.
export async function alertar(raiz, { chave, assunto: assuntoPt, linhas: linhasPt, agora = Date.now(), ambiente = process.env, enviar, buscar }) {
  try {
    const canal = enviar ? {} : canalDoAlerta(raiz, ambiente);
    if (!canal) return "sem-canal";
    const hoje = diaDe(agora);
    const arquivo = arquivoDeEstado(raiz);
    let enviados = {};
    try {
      if (existsSync(arquivo)) enviados = JSON.parse(readFileSync(arquivo, "utf8"));
    } catch {
      // truncado: vale como vazio, no pior caso um alerta repetido
    }
    if (enviados[chave] === hoje) return "repetido";
    const idioma = idiomaDoDono(), assunto = alertaNoIdioma(idioma, assuntoPt), linhas = linhasPt.map((l) => alertaNoIdioma(idioma, l));
    const mensagem = { assunto: `[brain] ${limparFrase(assunto)}`, texto: linhas.map(limparFrase).join("\n") + "\n", agora };
    await (enviar ?? ((m) => enviarPeloCanal(canal, m, buscar)))(mensagem);
    // Só as chaves de hoje ficam: o arquivo não cresce.
    const deHoje = Object.fromEntries(Object.entries(enviados).filter(([, dia]) => dia === hoje));
    gravarAtomico(arquivo, JSON.stringify({ ...deHoje, [chave]: hoje }));
    registrarAviso(raiz, { tipo: "alerta", titulo: limparFrase(assunto), texto: linhas.map(limparFrase).join(String.fromCharCode(10)), agora });
    return "enviado";
  } catch (err) {
    console.error(`ALERTA erro: alerta não saiu: ${limparFrase(err.message)}`);
    return "falhou";
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] !== "teste") {
    console.error("uso: node --env-file=.env ops/operacao/alerta.mjs teste");
    process.exit(1);
  }
  const raiz = raizDoWorkspace();
  const canal = canalDoAlerta(raiz);
  if (!canal) {
    console.error("alerta não configurado: TELEGRAM_BOT_TOKEN com grupo e tópico alertas em config/pessoas.json, ou ALERTA_PARA, ALERTA_SMTP_HOST, ALERTA_SMTP_USUARIO e ALERTA_SMTP_SENHA no .env");
    process.exit(2);
  }
  try {
    await enviarPeloCanal(canal, { assunto: "[brain] teste de alerta", texto: `Teste enviado de ${raiz}.\nSe chegou, o alerta do brain está ligado.\n` });
    console.log(`enviado (${canal.tipo})`);
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
}
