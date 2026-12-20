#!/usr/bin/env node
// O serviço da prospecção: uma sessão do WhatsApp por agente conectado, a chegada das mensagens dos leads, o despacho da
// fila de envio e os relógios. Sobe quando alguém conecta pelo painel e sai sozinho quando não há sessão viva. Escuta só em
// 127.0.0.1, porta livre, com um token novo a cada subida (servico.json, 0600). Quem chama é o painel e o timer
// (servico-comum.mjs, chamarServico). Molde: ops/conexoes/whatsapp-pessoal/servico.mjs.
//
// A resposta e a saída do processo nunca levam texto de mensagem, nome nem telefone: só a rota e um motivo fixo.
//
// Uso: node ops/prospeccao/servico.mjs   (o systemd, o launchd ou a tarefa do Windows rodam isto)
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { lerAgentes } from "../agente/agentes.mjs";
import { bancoPreguicoso } from "../comum/banco.mjs";
import { lerCliente, moduloLigado } from "../comum/cliente.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { erro } from "../comum/util.mjs";
import { criarSessao } from "../conexoes/whatsapp-pessoal/sessao.mjs";
import { donoDe as donoDaInstalacao, lerPessoas } from "../pessoas/pessoa.mjs";
import { avisar, avisarNoTelegram, textoDoAviso } from "./avisos.mjs";
import { criarChegada, nomeSeguro } from "./chegada.mjs";
import { pastaDaProspeccao } from "./config.mjs";
import { criarDespacho } from "./despacho.mjs";
import { lerLead } from "./leads.mjs";
import { lerListas } from "./nichos.mjs";
import { criarPrints } from "./prints.mjs";
import { criarRespostas } from "./respostas.mjs";
import { dataLocal, horasUteis } from "./regras.mjs";
import { agenteValido, apagarSessao, chamarServico, criarPastaPrivada, gravarPrivado, gravarSituacao, lerServico, lerSituacoes, MODULO, pastaDaSessao, pastaDoServico, temSessao } from "./servico-comum.mjs";
import { guardaDaProspeccao } from "./whatsapp/guarda.mjs";

const OCIOSO_MS = 30_000, MAX_CORPO = 64 * 1024, TIQUE_MS = 15_000, MINUTO_MS = 60_000;
const HORAS_REAVISO = 2;
const VIVAS = new Set(["conectando", "qr", "ligada", "esperando"]);
const CAIDAS = new Set(["deslogada", "recusada", "substituida"]);

export function criarServico({
  raiz, casa = homedir(), pasta = pastaDoServico(raiz, { casa }), abrirBanco, abrirSocket, agora = Date.now, ociosoMs = OCIOSO_MS,
  tiqueMs = TIQUE_MS, minutoMs = MINUTO_MS, silencioMs, esperaAckMs, liberado, agendar, gerarPrint, base = "", dizer = () => {}, aoEncerrar = () => {},
  telegram = (aviso) => avisarNoTelegram({ raiz, ...aviso }),
  donoDe = () => donoDaInstalacao(lerPessoas(raiz)),
}) {
  const token = randomBytes(32).toString("hex"), sessoes = new Map(), guardas = new Map(), ocupados = new Set(), reconferir = new Set(), esperandoBanco = new Set();
  let servidor = null, paradoDesde = null, relogios = [], nucleoPronto = null, nucleoPromessa = null, emCurso = 0;

  const exigirAgente = (agente) => {
    if (!moduloLigado(MODULO, raiz)) throw erro(403, "A prospecção está desligada nesta instalação.");
    let bloco = null;
    try { if (agenteValido(agente)) bloco = lerAgentes(raiz)[agente]?.prospeccao ?? null; } catch { /* arquivo quebrado: ninguém passa */ }
    if (!bloco) throw erro(403, "Esse agente não faz prospecção.");
  };
  const agentesDeProspeccao = () => { try { return Object.entries(lerAgentes(raiz)).filter(([, a]) => a?.prospeccao).map(([id]) => id); } catch { return []; } };
  const link = (agente, lead) => `${base}/prospeccao?agente=${encodeURIComponent(agente)}${lead ? `&lead=${lead}` : ""}`;
  const pastaDePrints = (agente) => join(pastaDaProspeccao(lerCliente(raiz), casa, agente), "prints");

  // Banco, chegada e despacho nascem juntos na primeira vez que alguém precisa (e `recuperar` roda nessa hora, uma vez).
  function nucleo() {
    nucleoPromessa ??= (async () => {
      const banco = await abrirBanco();
      let despacho = null, respostas = null;
      const chegada = criarChegada({
        banco, raiz, agora, base, telegram, donoDe, ocupados, reconferir, fase: "2b",
        acordar: (agente) => { despacho?.acordar(agente).catch(() => {}); },
        acordarRespostas: (agente) => { respostas?.acordar(agente); },
      });
      respostas = criarRespostas({ banco, raiz, agora, base, dizer, telegram, donoDe, ...(silencioMs === undefined ? {} : { silencioMs }), configDe: (agente) => lerAgentes(raiz)[agente]?.prospeccao });
      despacho = criarDespacho({
        despertar: (agente) => { respostas?.acordar(agente); },
        banco, raiz, base, telegram, donoDe, ocupados, reconferir, conferirDe: (a) => chegada.aoChegar(a), agora, pastaDePrints, sessaoDe: (agente) => sessoes.get(agente) ?? null, guardaDe: (agente) => guardas.get(agente) ?? null,
        ...(esperaAckMs === undefined ? {} : { esperaAckMs }), ...(liberado === undefined ? {} : { liberado }),
      });
      const prints = criarPrints({ banco, raiz, casa, agora, pastaDePrints, ...(gerarPrint ? { gerarPrint } : {}) });
      await despacho.recuperar();
      nucleoPronto = { banco, chegada, despacho, respostas, prints };
      return nucleoPronto;
    })().catch((e) => { nucleoPromessa = null; throw e; });
    return nucleoPromessa;
  }

  async function avisarDesconexao(agente) {
    const { banco } = await nucleo();
    const { novo } = await avisar(banco, { agente, tipo: "desconectado", agora: new Date(agora()) });
    const dono = novo ? donoDe(agente) : null;
    if (dono) await telegram({ agente, dono, texto: textoDoAviso("desconectado"), link: link(agente) });
  }

  // O que o painel e o timer leem com o serviço parado. Queda de rede não muda a situação: o agente continua conectado.
  async function anotar({ pessoa: agente, estado, numero }) {
    try {
      const antes = lerSituacoes(pasta)[agente];
      if (estado === "ligada") {
        const final = numero.slice(-4);
        gravarSituacao(pasta, agente, { final, desde: antes?.situacao === "ligada" && antes.final === final ? antes.desde : agora(), situacao: "ligada" });
      } else if (CAIDAS.has(estado) && antes && antes.situacao !== estado) {
        gravarSituacao(pasta, agente, { ...antes, situacao: estado });
        await avisarDesconexao(agente);
      } else if (estado === "parada") gravarSituacao(pasta, agente, null);
    } catch { dizer("falha: situacao"); }
  }

  async function sessaoDe(agente) {
    if (!sessoes.has(agente)) {
      const { banco, chegada, despacho } = await nucleo();
      if (!sessoes.has(agente)) {
        const guarda = guardaDaProspeccao({
          banco, agente, agora,
          aoChegar: (a) => chegada.aoChegar({ agente, ...a }),
          aoMeu: (a) => chegada.aoMeu({ agente, ...a }),
        });
        guardas.set(agente, guarda);
        sessoes.set(agente, criarSessao({
          pessoa: agente, guarda, agora, agendar,
          abrirSocket: () => abrirSocket(pastaDaSessao(raiz, agente, { casa })),
          apagarSessao: async () => apagarSessao(raiz, agente, { casa }),
          aoMudar: anotar,
          aoAck: (a) => despacho.aoAck(a),
          aoFalhar: (onde) => dizer(`falha: ${onde}`),
        }));
      }
    }
    return sessoes.get(agente);
  }

  const publico = (agente) => {
    const s = sessoes.get(agente)?.estado();
    return { estado: s?.estado ?? "parada", qr: s?.qr ?? null, final: s?.numero ? s.numero.slice(-4) : null };
  };

  const rotas = {
    "/estado": async ({ agente }) => { exigirAgente(agente); return publico(agente); },
    "/conectar": async ({ agente }) => {
      exigirAgente(agente);
      const s = await sessaoDe(agente);
      if (VIVAS.has(s.estado().estado)) return publico(agente);
      // Sessão que o painel já tinha como ligada (ou que abriu em outro lugar) volta sem QR.
      if (["ligada", "substituida"].includes(lerSituacoes(pasta)[agente]?.situacao) && temSessao(raiz, agente, { casa })) await s.ligar();
      else await s.parear();
      return publico(agente);
    },
    "/desconectar": async ({ agente }) => {
      exigirAgente(agente);
      const r = await (await sessaoDe(agente)).desconectar();
      sessoes.delete(agente);
      guardas.delete(agente);
      return r;
    },
    // O painel avisa quando o dono aprova ou enfileira algo: o envio sai agora, sem esperar o relógio.
    "/acordar": async ({ agente }) => {
      exigirAgente(agente);
      const { despacho, respostas } = await nucleo();
      despacho.acordar(agente).catch(() => {});
      respostas.acordar(agente);
      return { ok: true };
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
    // Quem chama quer o serviço: o relógio do ócio recomeça, e não sai no meio do pedido.
    emCurso++;
    paradoDesde = null;
    try {
      if (!autorizado(req)) return responder(401, { erro: "Sem acesso." });
      if (req.method !== "POST" || !Object.hasOwn(rotas, rota)) return responder(404, { erro: "Não existe." });
      responder(200, await rotas[rota](await corpo(req)));
    } catch (e) {
      const status = Number.isInteger(e?.status) ? e.status : 500;
      dizer(`${Object.hasOwn(rotas, rota) ? rota : "rota"}: ${status}`);
      if (!res.headersSent) responder(status, { erro: Number.isInteger(e?.status) ? e.message : "Não deu certo. Tente de novo." });
    } finally {
      emCurso--;
    }
  }

  // ---------- relógios ----------
  // Módulo desligado com o serviço de pé: sai. A situação das sessões fica, para o timer religar quando o módulo voltar.
  function desligadoPeloModulo() {
    if (moduloLigado(MODULO, raiz)) return false;
    encerrar();
    return true;
  }

  /** A cada 15 s: um tique do despacho e um passo da rodada de respostas para cada agente com sessão ligada. */
  async function tique() {
    if (desligadoPeloModulo()) return;
    if (!nucleoPronto) return;
    const ligadas = [...sessoes].filter(([, s]) => s.estado().estado === "ligada").map(([agente]) => agente);
    await Promise.allSettled(ligadas.flatMap((agente) => [nucleoPronto.despacho.tique(agente), nucleoPronto.respostas.rodada(agente)]));
  }

  // D12: o ensaio do dia anterior (hora de SP) vence, e o envio dele deixa de esperar o sim.
  async function vencerEnsaios(banco) {
    await banco.consultar(
      `with vencidas as (
         update prospeccao_pendencias set estado = 'recusada', decidida = now(), decidida_por = 'sistema'
         where tipo = 'envio' and estado = 'aberta' and (criada at time zone 'America/Sao_Paulo')::date < $1::date returning id)
       update prospeccao_envios set estado = 'recusado', motivo = 'o ensaio venceu'
       where estado = 'ensaio' and pendencia in (select id from vencidas)`, [dataLocal(new Date(agora()))]);
  }

  // O lead que espera o dono: depois que ele viu o aviso, passadas 2 horas úteis sem resolver, avisa de novo (uma vez por vez).
  async function reavisar(banco, agente) {
    const { rows: esperando } = await banco.consultar(
      "select id from prospeccao_leads where agente = $1 and aguardando_dono is not null and jsonb_typeof(aguardando_dono) = 'object' and etapa <> 'perdido' and not assumida", [agente]);
    for (const { id } of esperando) {
      const { rows: [ultimo] } = await banco.consultar("select visto from prospeccao_avisos where lead = $1 and tipo = 'esperando' order by id desc limit 1", [id]);
      if (!ultimo?.visto || horasUteis(ultimo.visto, new Date(agora())) < HORAS_REAVISO) continue;
      const { novo } = await avisar(banco, { agente, lead: Number(id), tipo: "esperando", agora: new Date(agora()) });
      const dono = novo ? donoDe(agente) : null;
      if (!dono) continue;
      const lead = await lerLead(banco, Number(id));
      if (!lead) continue;
      await telegram({ agente, dono, texto: textoDoAviso("esperando", { nomeExibicao: nomeSeguro(lead, await lerListas(banco, agente)) }), link: link(agente, Number(id)) });
    }
  }

  /** A cada 60 s: o vencimento dos ensaios e o reaviso. */
  async function minuto() {
    if (desligadoPeloModulo()) return;
    const { banco } = await nucleo();
    await vencerEnsaios(banco);
    for (const agente of agentesDeProspeccao()) await reavisar(banco, agente);
  }

  /** A cada 60 s: o print de um lead novo (um por vez na instalação), para quem tem prévia "print" no nicho. */
  async function previas() {
    if (desligadoPeloModulo()) return;
    const { prints } = await nucleo();
    await prints.rodada(agentesDeProspeccao());
  }

  const rodar = (fazer, nome) => () => { fazer().catch(() => dizer(`falha: ${nome}`)); };

  function conferirOcio() {
    const viva = [...sessoes.values()].some((s) => VIVAS.has(s.estado().estado));
    if (viva) { paradoDesde = null; return; }
    // Pedido em curso (um /conectar que ainda não deixou a sessão viva) não é ócio: sair agora o mataria no meio.
    if (emCurso) return;
    // Relógio de parede, não o `agora` injetado: o ócio é do processo.
    paradoDesde ??= Date.now();
    if (Date.now() - paradoDesde >= ociosoMs) encerrar();
  }

  async function iniciar() {
    criarPastaPrivada(pasta);
    servidor = createServer((req, res) => { atender(req, res); });
    await new Promise((ok, nao) => { servidor.once("error", nao); servidor.listen(0, "127.0.0.1", ok); });
    gravarPrivado(join(pasta, "servico.json"), JSON.stringify({ porta: servidor.address().port, token, pid: process.pid }));
    if (moduloLigado(MODULO, raiz)) {
      // Banco ainda subindo (a máquina acabou de ligar): tenta de novo até ele responder.
      const religar = (agente) => {
        const ligar = () => sessaoDe(agente)
          .then((s) => (temSessao(raiz, agente, { casa }) ? s.ligar() : anotar({ pessoa: agente, estado: "deslogada" })))
          .then(() => esperandoBanco.delete(agente), () => { dizer("falha: banco"); if (servidor) setTimeout(ligar, 10_000).unref(); });
        esperandoBanco.add(agente);
        ligar();
      };
      const agentes = new Set(agentesDeProspeccao());
      // Situação de agente que perdeu o bloco (ou foi apagado): sem isto o timer subiria o serviço a cada minuto à toa.
      for (const agente of Object.keys(lerSituacoes(pasta))) if (!agentes.has(agente)) gravarSituacao(pasta, agente, null);
      let ligadas = 0;
      for (const [agente, s] of Object.entries(lerSituacoes(pasta))) {
        if (s.situacao !== "ligada" || !agentes.has(agente)) continue;
        ligadas++;
        religar(agente);
      }
      // Sem ninguém para religar, o `recuperar` (envio que ficou pela metade) roda mesmo assim.
      if (!ligadas) {
        const aquecer = () => nucleo().then(() => esperandoBanco.delete("nucleo"), () => { dizer("falha: banco"); if (servidor) setTimeout(aquecer, 10_000).unref(); });
        esperandoBanco.add("nucleo");
        aquecer();
      }
    }
    relogios = [
      setInterval(rodar(tique, "tique"), tiqueMs),
      setInterval(rodar(minuto, "relogio"), minutoMs),
      setInterval(rodar(previas, "previas"), minutoMs),
      setInterval(() => { if (!esperandoBanco.size) conferirOcio(); }, Math.min(ociosoMs, 10_000)),
    ];
    return servidor.address().port;
  }

  async function encerrar() {
    if (!servidor) return;
    const s = servidor;
    servidor = null;
    for (const r of relogios) clearInterval(r);
    // Primeiro o despacho: o envio em curso e o ack dele precisam da sessão de pé para o registro ficar completo.
    nucleoPronto?.respostas.parar();
    await nucleoPronto?.despacho.parar().catch(() => {});
    for (const sessao of sessoes.values()) sessao.fechar();
    await Promise.race([Promise.all([...sessoes.values()].map((x) => x.assentar())), new Promise((ok) => setTimeout(ok, 5000).unref())]);
    if (lerServico(pasta)?.token === token) rmSync(join(pasta, "servico.json"), { force: true });
    s.closeAllConnections?.();
    await new Promise((ok) => s.close(ok));
    aoEncerrar();
  }

  return { iniciar, encerrar, conferirOcio, sessaoDe, tique, minuto, previas };
}

async function principal() {
  const dizer = (t) => process.stdout.write(`prospeccao: ${t}\n`);
  // Biblioteca que escrever no console poderia levar conteúdo de conversa para o log do sistema.
  for (const m of ["log", "info", "warn", "error", "debug", "trace", "dir"]) console[m] = () => {};
  // Tudo que este processo cria é só da pessoa do sistema (as credenciais da sessão inclusive).
  process.umask(0o077);
  const raiz = raizDoWorkspace(), pasta = pastaDoServico(raiz);
  if (!moduloLigado(MODULO, raiz)) { dizer("módulo desligado"); return; }
  // Já há um de pé: duas sessões iguais derrubam uma à outra. 403 também é resposta de serviço vivo.
  if (lerServico(pasta)) {
    const vivo = await chamarServico(pasta, "/estado", { agente: "" }, { prazoMs: 3000 }).then(() => true, (e) => e.status === 403);
    if (vivo) { dizer("já está de pé"); return; }
  }
  const { abrirSocketDeVerdade } = await import("../conexoes/whatsapp-pessoal/baileys.mjs");
  // Link absoluto no Telegram (só vira clicável com https://); sem domínio, o relativo.
  const dominio = String(process.env.PAINEL_DOMINIO ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const servico = criarServico({ raiz, base: dominio ? `https://${dominio}` : "", abrirBanco: bancoPreguicoso({ raiz }), abrirSocket: abrirSocketDeVerdade, dizer, aoEncerrar: () => process.exit(0) });
  process.on("unhandledRejection", () => dizer("falha: interna"));
  process.on("uncaughtException", () => { dizer("parou: erro interno"); process.exit(1); });
  for (const sinal of ["SIGTERM", "SIGINT"]) process.on(sinal, () => { servico.encerrar(); });
  await servico.iniciar();
  dizer("de pé");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await principal();
