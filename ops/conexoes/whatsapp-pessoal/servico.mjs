#!/usr/bin/env node
// O serviço do WhatsApp pessoal: segura a sessão de cada pessoa e é o único que envia. Sobe quando alguém conecta pelo
// painel e sai sozinho quando não há ninguém conectado nem conectando. Escuta só em 127.0.0.1, porta livre, com um token
// novo a cada subida (servico.json, 0600, na pasta do serviço). Quem chama é o painel e o MCP (comum.mjs, chamarServico).
//
// A resposta e a saída do processo nunca levam texto, nome ou número de conversa: só a rota e um motivo fixo.
//
// Uso: node ops/conexoes/whatsapp-pessoal/servico.mjs   (o systemd, o launchd ou a tarefa do Windows rodam isto)
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { agenteDaEntrada, pessoaDaEntrada } from "../../agente/agentes.mjs";
import { bancoPreguicoso } from "../../comum/banco.mjs";
import { moduloLigado } from "../../comum/cliente.mjs";
import { registrarErro } from "../../comum/erros.mjs";
import { raizDoWorkspace } from "../../comum/raizes.mjs";
import { erro } from "../../comum/util.mjs";
import { lerPessoas } from "../../pessoas/pessoa.mjs";
import { conexoesDaEntrada, lerConexoes } from "../conexoes-da-entrada.mjs";
import { apagarSessao, chamarServico, criarPastaPrivada, gravarPrivado, gravarSituacao, lerServico, lerSituacoes, MODULO, donoDoWhatsapp, pastaDaSessao, pastaDoServico, pessoaValida, temSessao } from "./comum.mjs";
import { autorizarEnvio, marcarEnviada } from "./envio.mjs";
import { guardaDe } from "./guarda.mjs";
import { criarSessao } from "./sessao.mjs";

const OCIOSO_MS = 30_000, MAX_CORPO = 64 * 1024, PRAZO_DO_ENVIO_MS = 30_000;
const VIVAS = new Set(["conectando", "qr", "ligada", "esperando"]);
const AVISOS = {
  deslogada: "WhatsApp pessoal: o aparelho foi desconectado no celular. Reconecte em Conexões.",
  recusada: "WhatsApp pessoal: o WhatsApp recusou a conexão deste número. Veja em Conexões.",
  substituida: "WhatsApp pessoal: a mesma sessão abriu em outro lugar e esta parou. Veja em Conexões.",
};
const SEM_CONFIRMACAO = "O WhatsApp não confirmou o envio. Não mande de novo antes de a pessoa conferir no celular se a mensagem saiu.";

export function criarServico({ raiz, pasta, abrirBanco, abrirSocket, agora = Date.now, ociosoMs = OCIOSO_MS, prazoMs = PRAZO_DO_ENVIO_MS, agendar, dizer = () => {}, aoEncerrar = () => {} }) {
  const token = randomBytes(32).toString("hex"), sessoes = new Map(), esperandoBanco = new Set();
  let servidor = null, paradoDesde = null, relogio = null;

  const ehDono = (p) => { try { return donoDoWhatsapp(lerPessoas(raiz), p); } catch { return false; } };
  const podeUsar = (entrada) => { try { return conexoesDaEntrada({ ...lerConexoes(raiz), p: pessoaDaEntrada(entrada), a: agenteDaEntrada(entrada) }).whatsapp === true; } catch { return false; } };
  const exigirDono = (p) => { if (!pessoaValida(p) || !ehDono(p)) throw erro(403, "Só o dono conecta o WhatsApp dele."); };
  const exigirModulo = () => { if (!moduloLigado(MODULO, raiz)) throw erro(403, "A conexão com o WhatsApp está desligada nesta instalação."); };

  // O que a tela e a config leem com o serviço parado. Queda de rede não muda a situação: o agente continua com a conta.
  function anotar({ pessoa, estado, numero }) {
    const antes = lerSituacoes(raiz)[pessoa];
    if (estado === "ligada") {
      const final = numero.slice(-4);
      gravarSituacao(raiz, pessoa, { final, desde: antes?.situacao === "ligada" && antes.final === final ? antes.desde : agora(), situacao: "ligada" });
    } else if (AVISOS[estado] && antes && antes.situacao !== estado) {
      gravarSituacao(raiz, pessoa, { ...antes, situacao: estado });
      registrarErro(raiz, { pessoa, origem: "mcps", tipo: "whatsapp-pessoal", frase: AVISOS[estado], agora: agora(), unico: true });
    } else if (estado === "parada") gravarSituacao(raiz, pessoa, null);
  }

  async function sessaoDe(pessoa) {
    if (!sessoes.has(pessoa)) {
      const banco = await abrirBanco();
      sessoes.set(pessoa, sessoes.get(pessoa) ?? criarSessao({
        pessoa, guarda: guardaDe(banco, pessoa, { agora }), agora, agendar,
        abrirSocket: () => abrirSocket(pastaDaSessao(pasta, pessoa)),
        apagarSessao: async () => apagarSessao(pasta, pessoa),
        aoMudar: anotar,
        aoFalhar: (onde) => dizer(`falha: ${onde}`),
      }));
    }
    return sessoes.get(pessoa);
  }

  const publico = (pessoa) => {
    const s = sessoes.get(pessoa)?.estado();
    return { estado: s?.estado ?? "parada", qr: s?.qr ?? null, final: s?.numero ? s.numero.slice(-4) : null };
  };

  const rotas = {
    "/estado": async ({ pessoa }) => { exigirDono(pessoa); return publico(pessoa); },
    "/conectar": async ({ pessoa }) => {
      exigirModulo(); exigirDono(pessoa);
      const s = await sessaoDe(pessoa);
      if (VIVAS.has(s.estado().estado)) return publico(pessoa);
      // Sessão que abriu em outro lugar ainda vale: volta sem QR.
      if (lerSituacoes(raiz)[pessoa]?.situacao === "substituida" && temSessao(pasta, pessoa)) await s.ligar();
      else await s.parear();
      return publico(pessoa);
    },
    "/desconectar": async ({ pessoa }) => {
      exigirDono(pessoa);
      const r = await (await sessaoDe(pessoa)).desconectar();
      sessoes.delete(pessoa);
      return r;
    },
    "/enviar": async ({ pessoa, conversa, texto }) => {
      exigirModulo(); exigirDono(pessoa);
      const s = sessoes.get(pessoa);
      if (s?.estado().estado !== "ligada") throw erro(503, "O WhatsApp está sem conexão agora. Não mandei.");
      const banco = await abrirBanco();
      const pedido = await autorizarEnvio({ banco, pessoa, conversa, texto, podeUsar }, agora());
      // O número do sim é o desta sessão: sessão trocada no meio não envia pela conta nova.
      if (pedido.conta !== s.estado().numero) throw erro(409, "O WhatsApp conectado mudou. Não mandei.");
      let relogioDoEnvio;
      try {
        await Promise.race([
          s.enviar({ conversa: pedido.conversa.id, texto: pedido.texto, temporaria: pedido.conversa.temporaria }),
          new Promise((_, nao) => { relogioDoEnvio = setTimeout(() => nao(new Error("prazo")), prazoMs); }),
        ]);
      } catch { throw erro(504, SEM_CONFIRMACAO); } finally { clearTimeout(relogioDoEnvio); }
      await marcarEnviada(banco, pedido.aprovacao).catch(() => {});
      return { enviada: true };
    },
  };

  const digest = (v) => { const b = Buffer.alloc(80); b.write(String(v ?? "")); return b; };
  const autorizado = (req) => { const v = String(req.headers.authorization ?? ""); return v.length === 71 && timingSafeEqual(digest(v), digest(`Bearer ${token}`)); };
  async function corpo(req) {
    const partes = []; let total = 0;
    for await (const p of req) { total += p.length; if (total > MAX_CORPO) throw erro(413, "Pedido grande demais."); partes.push(p); }
    let dado;
    try { dado = JSON.parse(Buffer.concat(partes).toString("utf8")); } catch { throw erro(400, "Pedido inválido."); }
    if (!dado || typeof dado !== "object" || Array.isArray(dado)) throw erro(400, "Pedido inválido.");
    return dado;
  }
  async function atender(req, res) {
    const responder = (status, dado) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(dado)); };
    const rota = req.url;
    try {
      if (!autorizado(req)) return responder(401, { erro: "Sem acesso." });
      if (req.method !== "POST" || !Object.hasOwn(rotas, rota)) return responder(404, { erro: "Não existe." });
      responder(200, await rotas[rota](await corpo(req)));
    } catch (e) {
      const status = Number.isInteger(e?.status) ? e.status : 500;
      dizer(`${Object.hasOwn(rotas, rota) ? rota : "rota"}: ${status}`);
      if (!res.headersSent) responder(status, { erro: Number.isInteger(e?.status) ? e.message : "Não deu certo. Tente de novo." });
    }
  }

  function conferirOcio() {
    const viva = [...sessoes.values()].some((s) => VIVAS.has(s.estado().estado));
    if (viva) { paradoDesde = null; return; }
    paradoDesde ??= agora();
    if (agora() - paradoDesde >= ociosoMs) encerrar();
  }

  async function iniciar() {
    criarPastaPrivada(pasta);
    servidor = createServer((req, res) => { atender(req, res); });
    await new Promise((ok, nao) => { servidor.once("error", nao); servidor.listen(0, "127.0.0.1", ok); });
    gravarPrivado(join(pasta, "servico.json"), JSON.stringify({ porta: servidor.address().port, token, pid: process.pid }));
    for (const pessoa of Object.keys(lerSituacoes(raiz))) {
      if (!moduloLigado(MODULO, raiz) || !ehDono(pessoa) || lerSituacoes(raiz)[pessoa].situacao !== "ligada") continue;
      // Banco ainda subindo (a máquina acabou de ligar): tenta de novo até ele responder.
      const ligar = () => sessaoDe(pessoa).then((s) => (temSessao(pasta, pessoa) ? s.ligar() : anotar({ pessoa, estado: "deslogada" })))
        .then(() => esperandoBanco.delete(pessoa), () => { dizer("falha: banco"); if (servidor) setTimeout(ligar, 10_000).unref(); });
      esperandoBanco.add(pessoa);
      ligar();
    }
    relogio = setInterval(() => { if (!esperandoBanco.size) conferirOcio(); }, Math.min(ociosoMs, 10_000));
    return servidor.address().port;
  }

  async function encerrar() {
    if (!servidor) return;
    const s = servidor;
    servidor = null;
    clearInterval(relogio);
    for (const sessao of sessoes.values()) sessao.fechar();
    await Promise.race([Promise.all([...sessoes.values()].map((x) => x.assentar())), new Promise((ok) => setTimeout(ok, 5000).unref())]);
    if (lerServico(pasta)?.token === token) rmSync(join(pasta, "servico.json"), { force: true });
    s.closeAllConnections?.();
    await new Promise((ok) => s.close(ok));
    aoEncerrar();
  }

  return { iniciar, encerrar, conferirOcio, sessaoDe };
}

async function principal() {
  const dizer = (t) => process.stdout.write(`whatsapp-pessoal: ${t}\n`);
  // Biblioteca que escrever no console poderia levar conteúdo de conversa para o log do sistema.
  for (const m of ["log", "info", "warn", "error", "debug", "trace", "dir"]) console[m] = () => {};
  // Tudo que este processo cria é só da pessoa do sistema (as credenciais da sessão inclusive).
  process.umask(0o077);
  const raiz = raizDoWorkspace(), pasta = pastaDoServico(raiz);
  if (!moduloLigado(MODULO, raiz)) { dizer("módulo desligado"); return; }
  // Já há um de pé: dois com a mesma sessão derrubam um ao outro. 403 também é resposta de serviço vivo.
  if (lerServico(pasta)) {
    const vivo = await chamarServico(pasta, "/estado", { pessoa: "" }, { prazoMs: 3000 }).then(() => true, (e) => e.status === 403);
    if (vivo) { dizer("já está de pé"); return; }
  }
  const { abrirSocketDeVerdade } = await import("./baileys.mjs");
  const servico = criarServico({ raiz, pasta, abrirBanco: bancoPreguicoso({ raiz }), abrirSocket: abrirSocketDeVerdade, dizer, aoEncerrar: () => process.exit(0) });
  process.on("unhandledRejection", () => dizer("falha: interna"));
  process.on("uncaughtException", () => { dizer("parou: erro interno"); process.exit(1); });
  for (const sinal of ["SIGTERM", "SIGINT"]) process.on(sinal, () => { servico.encerrar(); });
  await servico.iniciar();
  dizer("de pé");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await principal();
