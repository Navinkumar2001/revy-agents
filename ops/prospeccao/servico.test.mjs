import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { request } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { avisar, listarAvisos } from "./avisos.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { mudarControle } from "./controle.mjs";
import { enfileirar } from "./envios.mjs";
import { inserirLead, lerLead, mudarLead } from "./leads.mjs";
import { salvarListas, salvarNicho } from "./nichos.mjs";
import { criarPendencia, listarPendencias } from "./pendencias.mjs";
import { criarServico } from "./servico.mjs";
import { chamarServico, gravarSituacao, lerServico, lerSituacoes, pastaDaSessao, pastaDoServico } from "./servico-comum.mjs";

const comBanco = { skip: semBanco };
const DIA = Date.parse("2026-12-03T15:00:00Z"); // quinta, 12h em SP
const NICHO = { slug: "marmoraria", nome: "Marmoraria", canal: "whatsapp", buscas: ["marmoraria"], cidades: [{ nome: "Canoas", lat: -29.9, lon: -51.1 }], entra: ["m[áa]rmor"], corta: [], link: "https://exemplo.test/site" };
const SEM_ENSAIO = Object.fromEntries(Object.keys(PROSPECCAO_PADRAO.ensaio).map((k) => [k, false]));
const queda = (statusCode) => ({ connection: "close", lastDisconnect: { error: { output: { statusCode } } } });
const esperar = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const ate = async (cond, ms = 3000) => { const fim = Date.now() + ms; while (!(await cond())) { if (Date.now() > fim) throw new Error("não chegou lá"); await esperar(10); } };
const TEL = "+5551999990011", JID = "5551999990011@s.whatsapp.net";
const HUGE = 2_000_000_000;

function workspace({ modulo = true, respostasLigadas = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "prosp-servico-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { nome: "Ana", dono: true } }));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: modulo } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: {
    vendas: { nome: "Vendas", personagem: "prospeccao", faz: "", instrucoes: "", contas: [], prospeccao: { ensaio: SEM_ENSAIO, respostasLigadas } },
    recados: { nome: "Recados", personagem: "agenda", faz: "", instrucoes: "", contas: [] },
  } }));
  return raiz;
}

async function montar(t, { modulo = true, respostasLigadas = true, liberado = false, relogio = { agora: DIA }, antes = async () => {}, ...opcoes } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = workspace({ modulo, respostasLigadas }), casa = mkdtempSync(join(tmpdir(), "prosp-casa-")), pasta = pastaDoServico(raiz, { casa });
  await antes({ banco, raiz, casa, pasta });
  const sockets = [], falas = [], telegrams = [];
  const abrirSocket = async (dir) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "creds.json"), "{}");
    const s = {
      ev: new EventEmitter(), user: { id: "5551900000001:3@s.whatsapp.net" }, mandou: [], end() {}, async logout() {},
      async onWhatsApp(n) { return [{ exists: true, jid: `${String(n).replace(/\D/g, "")}@s.whatsapp.net` }]; },
      async sendMessage(jid, conteudo) {
        s.mandou.push([jid, conteudo]);
        await esperar(s.demora ?? 0);
        setTimeout(() => s.ev.emit("messages.update", [{ key: { id: "E1", fromMe: true, remoteJid: jid }, update: { status: 3 } }]), 30);
        return { key: { id: "E1", remoteJid: jid, fromMe: true }, messageTimestamp: Math.floor(relogio.agora / 1000), message: { conversation: conteudo.text ?? conteudo.caption } };
      },
    };
    sockets.push(s);
    return s;
  };
  let encerrou = 0;
  const servico = criarServico({
    raiz, casa, abrirBanco: async () => banco, abrirSocket, agora: () => relogio.agora, ociosoMs: HUGE, tiqueMs: HUGE, minutoMs: HUGE, esperaAckMs: 500, liberado,
    dizer: (x) => falas.push(x), telegram: async (a) => { telegrams.push(a); return true; }, donoDe: () => "ana", aoEncerrar: () => encerrou++, ...opcoes,
  });
  await servico.iniciar();
  t.after(() => servico.encerrar());
  const pedir = (rota, dados) => chamarServico(pasta, rota, dados, { prazoMs: 5000 });
  const ligar = async (agente = "vendas") => {
    await pedir("/conectar", { agente });
    sockets.at(-1).ev.emit("connection.update", { qr: "QR-1" });
    await esperar();
    assert.equal((await pedir("/estado", { agente })).qr, "QR-1");
    sockets.at(-1).ev.emit("connection.update", { connection: "open" });
    await ate(async () => (await pedir("/estado", { agente })).estado === "ligada");
  };
  return { banco, raiz, casa, pasta, sockets, falas, telegrams, servico, pedir, ligar, relogio, encerrou: () => encerrou };
}

async function novoLead(banco, extra = {}) {
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  await salvarListas(banco, "vendas", { persona: "Lia" });
  return inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: "Loja Exemplo", telefone: TEL, chaveTelefone: "519999" + "0011", ...extra });
}

test("só com o token; rota desconhecida 404; agente comum, inválido e módulo desligado 403", comBanco, async (t) => {
  const { pasta, pedir } = await montar(t);
  const s = lerServico(pasta);
  const url = `http://127.0.0.1:${s.porta}`;
  assert.equal((await fetch(`${url}/estado`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${url}/estado`, { method: "POST", headers: { authorization: `Bearer ${"0".repeat(64)}` }, body: "{}" })).status, 401);
  assert.equal((await fetch(`${url}/estado`, { method: "GET", headers: { authorization: `Bearer ${s.token}` } })).status, 404);
  const certo = { authorization: `Bearer ${s.token}`, "content-type": "application/json" };
  assert.equal((await fetch(`${url}/nao-existe`, { method: "POST", headers: certo, body: "{}" })).status, 404);
  await assert.rejects(pedir("/conectar", { agente: "recados" }), { status: 403 });
  await assert.rejects(pedir("/estado", { agente: "../vendas" }), { status: 403 });
  await assert.rejects(pedir("/acordar", { agente: "recados" }), { status: 403 });
  await assert.rejects(pedir("/estado", {}), { status: 403 });
  if (process.platform !== "win32") assert.equal((await import("node:fs")).statSync(join(pasta, "servico.json")).mode & 0o777, 0o600);
});

test("módulo desligado com o serviço de pé: o tique e o minuto encerram e a situação fica para o timer religar", comBanco, async (t) => {
  for (const relogio of ["tique", "minuto"]) {
    const c = await montar(t);
    await c.ligar();
    writeFileSync(join(c.raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: false } }));
    await c.servico[relogio]();
    await ate(() => c.encerrou() === 1);
    assert.equal(lerSituacoes(c.pasta).vendas.situacao, "ligada");
    assert.equal(existsSync(join(c.pasta, "servico.json")), false);
  }
});

test("situação de agente sem bloco de prospecção (ou apagado) é limpa na subida", comBanco, async (t) => {
  const { pasta } = await montar(t, { antes: ({ pasta }) => {
    gravarSituacao(pasta, "fantasma", { final: "0001", desde: 1, situacao: "ligada" });
    gravarSituacao(pasta, "recados", { final: "0002", desde: 1, situacao: "ligada" });
  } });
  assert.deepEqual(lerSituacoes(pasta), {});
});

test("módulo desligado: nenhuma rota abre sessão", comBanco, async (t) => {
  const { pedir, sockets } = await montar(t, { modulo: false });
  await assert.rejects(pedir("/conectar", { agente: "vendas" }), { status: 403 });
  await assert.rejects(pedir("/estado", { agente: "vendas" }), { status: 403 });
  assert.equal(sockets.length, 0);
});

test("conectar: QR, ligada com o final do número; a situação fica na pasta do serviço sem o número inteiro", comBanco, async (t) => {
  const { pasta, raiz, casa, pedir, ligar } = await montar(t);
  await ligar();
  assert.deepEqual(await pedir("/estado", { agente: "vendas" }), { estado: "ligada", qr: null, final: "0001" });
  assert.equal(lerSituacoes(pasta).vendas.final, "0001");
  assert.equal(readFileSync(join(pasta, "situacoes.json"), "utf8").includes("5551900000001"), false);
  assert.equal(existsSync(join(pastaDaSessao(raiz, "vendas", { casa }), "creds.json")), true);
});

test("situação ligada gravada religa a sessão na subida, sem QR", comBanco, async (t) => {
  const { pedir, sockets } = await montar(t, {
    antes: ({ raiz, casa, pasta }) => {
      gravarSituacao(pasta, "vendas", { final: "0001", desde: 1, situacao: "ligada" });
      mkdirSync(pastaDaSessao(raiz, "vendas", { casa }), { recursive: true });
      writeFileSync(join(pastaDaSessao(raiz, "vendas", { casa }), "creds.json"), "{}");
    },
  });
  await ate(() => sockets.length === 1);
  sockets[0].ev.emit("connection.update", { connection: "open" });
  await ate(async () => (await pedir("/estado", { agente: "vendas" })).estado === "ligada");
  assert.equal((await pedir("/estado", { agente: "vendas" })).qr, null);
  assert.equal(sockets.length, 1);
});

test("situação ligada sem credenciais na pasta: vira deslogada e avisa, sem abrir socket", comBanco, async (t) => {
  const { pasta, sockets, banco, telegrams } = await montar(t, { antes: ({ pasta }) => gravarSituacao(pasta, "vendas", { final: "0001", desde: 1, situacao: "ligada" }) });
  await ate(() => lerSituacoes(pasta).vendas?.situacao === "deslogada" && telegrams.length > 0); // o aviso sai depois da situação
  assert.equal(sockets.length, 0);
  assert.equal((await listarAvisos(banco, { agente: "vendas" })).filter((a) => a.tipo === "desconectado").length, 1);
  assert.equal(telegrams.length, 1);
});

test("deslogado no celular: para, apaga a sessão e abre o aviso desconectado (sem lead) uma vez só", comBanco, async (t) => {
  const { pasta, raiz, casa, banco, pedir, ligar, sockets, telegrams } = await montar(t);
  await ligar();
  sockets.at(-1).ev.emit("connection.update", queda(401));
  await ate(async () => (await pedir("/estado", { agente: "vendas" })).estado === "deslogada" && telegrams.length > 0);
  assert.equal(lerSituacoes(pasta).vendas.situacao, "deslogada");
  assert.equal(existsSync(pastaDaSessao(raiz, "vendas", { casa })), false);
  const avisos = (await listarAvisos(banco, { agente: "vendas" })).filter((a) => a.tipo === "desconectado");
  assert.deepEqual(avisos.map((a) => a.lead), [null]);
  assert.equal(telegrams.length, 1);
  assert.match(telegrams[0].texto, /desconectou/);
  assert.equal(sockets.length, 1);
});

test("desconectar tira a situação; sem sessão viva por um tempo o serviço sai e leva o servico.json", comBanco, async (t) => {
  const { pasta, pedir, ligar, servico, encerrou } = await montar(t, { ociosoMs: 50 });
  await ligar();
  await pedir("/desconectar", { agente: "vendas" });
  assert.deepEqual(lerSituacoes(pasta), {});
  servico.conferirOcio();
  await esperar(80);
  servico.conferirOcio();
  await ate(() => encerrou() === 1);
  assert.equal(existsSync(join(pasta, "servico.json")), false);
});

// Fase 2b: o aviso sai quando o agente não vai responder (respostas desligadas); com elas ligadas a rodada responde.
test("chegou mensagem de lead: guarda, confere, avisa o dono e o texto dela não aparece em nenhuma saída", comBanco, async (t) => {
  const c = await montar(t, { respostasLigadas: false });
  const lead = await novoLead(c.banco, { etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString() });
  await c.ligar();
  c.sockets.at(-1).ev.emit("messages.upsert", { type: "notify", messages: [{ key: { remoteJid: JID, id: "L1", fromMe: false }, messageTimestamp: Math.floor(DIA / 1000), message: { conversation: "SENTINELA-TEXTO-DELA quero saber o preço" }, pushName: "Loja Exemplo" }] });
  await ate(async () => (await listarAvisos(c.banco, { agente: "vendas" })).some((a) => a.tipo === "respondeu" && a.lead === lead));
  await ate(() => c.telegrams.length > 0); // o Telegram sai logo depois de o aviso entrar no banco
  assert.equal(c.telegrams.length, 1);
  assert.equal(c.telegrams[0].texto, "Loja Exemplo respondeu.");
  assert.match(c.telegrams[0].link, new RegExp(`lead=${lead}$`));
  for (const saida of [...c.falas, JSON.stringify(c.telegrams)]) assert.doesNotMatch(saida, /SENTINELA|5551999990011/);
});

test("acordar manda a resposta na hora, o ack chega pela sessão e SIGTERM espera o registro", comBanco, async (t) => {
  const c = await montar(t, { liberado: true });
  const lead = await novoLead(c.banco);
  await mudarControle(c.banco, "vendas", (x) => ({ ...x, envioLigado: true, envioLigadoEm: new Date(DIA - 30 * 86_400_000).toISOString() }));
  const envio = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "abertura", modelo: "abertura", nicho: "marmoraria" });
  await c.ligar();
  c.sockets.at(-1).demora = 150;
  assert.deepEqual(await c.pedir("/acordar", { agente: "vendas" }), { ok: true });
  await ate(() => c.sockets.at(-1).mandou.length === 1);
  assert.equal((await c.banco.consultar("select estado from prospeccao_envios where id = $1", [envio])).rows[0].estado, "enviando");
  await c.servico.encerrar();
  const e = (await c.banco.consultar("select estado, confirmado from prospeccao_envios where id = $1", [envio])).rows[0];
  assert.deepEqual([e.estado, e.confirmado], ["enviado", true]);
  assert.equal((await lerLead(c.banco, lead)).etapa, "abordada");
  assert.equal(existsSync(join(c.pasta, "servico.json")), false);
  assert.equal(c.encerrou(), 1);
  for (const f of c.falas) assert.doesNotMatch(f, /5551999990011|Loja Exemplo|Oi, tudo bem/);
});

test("subida recupera o envio que ficou 'enviando': vira enviado sem confirmação e nada é reenviado", comBanco, async (t) => {
  let envio;
  const c = await montar(t, {
    liberado: true,
    antes: async ({ banco }) => {
      const lead = await novoLead(banco);
      envio = await enfileirar(banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "abertura", modelo: "abertura", nicho: "marmoraria" });
      await banco.consultar("update prospeccao_envios set estado = 'enviando', texto = 'x', enviado_em = now() where id = $1", [envio]);
    },
  });
  await ate(async () => (await c.banco.consultar("select estado from prospeccao_envios where id = $1", [envio])).rows[0].estado === "enviado");
  assert.equal(c.sockets.length, 0);
});

test("reaviso: só depois de 2 horas úteis desde o aviso visto, uma vez, e o aviso não leva texto de lead", comBanco, async (t) => {
  const relogio = { agora: Date.parse("2026-12-03T14:30:00Z") }; // 11h30 em SP
  const c = await montar(t, { relogio });
  const lead = await novoLead(c.banco, { etapa: "abordada" });
  await mudarLead(c.banco, lead, (l) => { l.aguardandoDono = { tipo: "SENTINELA-PEDIDO", desde: "2026-12-03T12:00:00Z" }; });
  const { id } = await avisar(c.banco, { agente: "vendas", lead, tipo: "esperando", agora: new Date("2026-12-03T12:00:00Z") });
  const abertos = async () => (await listarAvisos(c.banco, { agente: "vendas" })).filter((a) => a.tipo === "esperando");
  await c.servico.minuto();
  assert.equal(c.telegrams.length, 0, "aviso ainda aberto, ninguém viu");
  await c.banco.consultar("update prospeccao_avisos set visto = $2, visto_por = 'ana' where id = $1", [id, new Date("2026-12-03T13:00:00Z")]); // 10h em SP
  await c.servico.minuto();
  assert.equal(c.telegrams.length, 0, "1h30 úteis ainda não vale");
  assert.equal((await abertos()).length, 0);
  relogio.agora = Date.parse("2026-12-03T15:00:00Z"); // 12h: 2h úteis
  await c.servico.minuto();
  assert.equal((await abertos()).length, 1);
  assert.equal(c.telegrams.length, 1);
  assert.equal(c.telegrams[0].texto, "Loja Exemplo está esperando você.");
  await c.servico.minuto();
  assert.equal(c.telegrams.length, 1, "o aviso novo está aberto: não repete");
  assert.doesNotMatch(JSON.stringify(c.telegrams), /SENTINELA|5551999990011/);
});

test("reaviso conta só horas úteis: da sexta 17h às 9h de segunda não passou nem 1h", comBanco, async (t) => {
  const relogio = { agora: Date.parse("2026-12-07T12:00:00Z") }; // segunda 9h em SP
  const c = await montar(t, { relogio });
  const lead = await novoLead(c.banco, { etapa: "abordada" });
  await mudarLead(c.banco, lead, (l) => { l.aguardandoDono = { tipo: "x", desde: "2026-12-04T12:00:00Z" }; });
  const { id } = await avisar(c.banco, { agente: "vendas", lead, tipo: "esperando", agora: new Date("2026-12-04T19:00:00Z") });
  await c.banco.consultar("update prospeccao_avisos set visto = $2, visto_por = 'ana' where id = $1", [id, new Date("2026-12-04T20:00:00Z")]); // sexta 17h
  await c.servico.minuto();
  assert.equal(c.telegrams.length, 0);
});

test("D12: a pendência de ensaio do dia anterior vence e o envio dela vira recusado; a de hoje fica", comBanco, async (t) => {
  const c = await montar(t);
  const lead = await novoLead(c.banco);
  const fila = async (tipo) => {
    const envio = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo, modelo: tipo, nicho: "marmoraria" });
    const p = await criarPendencia(c.banco, { agente: "vendas", tipo: "envio", dados: { envio, tipo, texto: "x", lead } });
    await c.banco.consultar("update prospeccao_envios set estado = 'ensaio', pendencia = $2 where id = $1", [envio, p]);
    return { envio, p };
  };
  const ontem = await fila("abertura"), hoje = await fila("lembrete");
  await c.banco.consultar("update prospeccao_pendencias set criada = $2 where id = $1", [ontem.p, new Date("2026-12-02T20:00:00Z")]);
  await c.servico.minuto();
  const estados = Object.fromEntries((await c.banco.consultar("select id, estado from prospeccao_envios")).rows.map((r) => [Number(r.id), r.estado]));
  assert.deepEqual([estados[ontem.envio], estados[hoje.envio]], ["recusado", "ensaio"]);
  const abertas = (await listarPendencias(c.banco)).map((p) => p.id);
  assert.deepEqual(abertas, [hoje.p]);
  const [vencida] = await listarPendencias(c.banco, { estado: "recusada" });
  assert.deepEqual([vencida.id, vencida.decididaPor], [ontem.p, "sistema"]);
});

test("a saída do processo não leva texto de mensagem, telefone nem nome, nem quando o banco cai", comBanco, async (t) => {
  const c = await montar(t, { liberado: true });
  const lead = await novoLead(c.banco, { nome: "Loja SENTINELA-NOME" });
  await mudarControle(c.banco, "vendas", (x) => ({ ...x, envioLigado: true, envioLigadoEm: new Date(DIA - 30 * 86_400_000).toISOString() }));
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "abertura", modelo: "abertura", nicho: "marmoraria" });
  await c.ligar();
  c.sockets.at(-1).ev.emit("messages.upsert", { type: "notify", messages: [{ key: { remoteJid: JID, id: "L9", fromMe: false }, messageTimestamp: Math.floor(DIA / 1000), message: { conversation: "SENTINELA-TEXTO" }, pushName: "Loja SENTINELA-NOME" }] });
  await c.pedir("/acordar", { agente: "vendas" });
  await c.servico.tique();
  await esperar(100);
  await assert.rejects(c.pedir("/conectar", { agente: "recados" }));
  await c.banco.consultar("drop table prospeccao_avisos cascade");
  await c.servico.minuto().catch(() => {});
  for (const f of c.falas) assert.match(f, /^[a-z/ :0-9-]+$/, f);
  assert.doesNotMatch(c.falas.join("\n"), /SENTINELA|5551999990011|Oi, tudo bem/);
});

test("lead escreve: o serviço grava a rodada de respostas logo depois do silêncio, sem esperar o relógio, e acorda uma só", comBanco, async (t) => {
  const c = await montar(t, { silencioMs: 50 });
  const lead = await novoLead(c.banco, { etapa: "viu-exemplo", abordadaEm: new Date(DIA - 3_600_000).toISOString() });
  await c.ligar();
  const chegar = (id, texto) => c.sockets.at(-1).ev.emit("messages.upsert", { type: "notify", messages: [{ key: { remoteJid: JID, id, fromMe: false }, messageTimestamp: Math.floor(DIA / 1000), message: { conversation: texto }, pushName: "Loja Exemplo" }] });
  chegar("L1", "oi"); chegar("L2", "tem preço?"); chegar("L3", "e prazo?");
  // O relógio do teste é de mentira: depois que as três entraram no despertador, passam os 15 s de silêncio.
  await ate(async () => (await c.banco.consultar("select despertador from prospeccao_controle where agente = 'vendas'")).rows[0]?.despertador?.pendentes?.[JID]);
  await esperar(100);
  c.relogio.agora = DIA + 20_000;
  const rodadas = async () => (await c.banco.consultar("select estado, jids from prospeccao_rodadas where tipo = 'respostas'")).rows;
  await ate(async () => (await rodadas()).length > 0, 3000);
  await esperar(300);
  const linhas = await rodadas();
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].estado, "na-fila");
  assert.equal(linhas[0].jids[0].lead, lead);
  assert.equal(linhas[0].jids[0].jid, JID);
  for (const f of c.falas) assert.doesNotMatch(f, /e prazo|tem preço|5551999990011/);
});

// Na suíte do GitHub Actions (2 vCPUs, dois arquivos ao mesmo tempo), o serviço saía por ócio no meio do primeiro
// /conectar: a sessão ainda não estava viva e o pedido morria com "não respondeu". Pedido em curso não é ócio.
test("ócio não derruba o serviço com um pedido em curso; terminado o pedido, o ócio volta a valer", async (t) => {
  const raiz = workspace(), casa = mkdtempSync(join(tmpdir(), "prosp-casa-")), pasta = pastaDoServico(raiz, { casa });
  let encerrou = 0;
  // Banco que nunca responde: o /estado não precisa dele, e o relógio do ócio só anda pelo conferirOcio do teste.
  const servico = criarServico({ raiz, casa, abrirBanco: () => new Promise(() => {}), abrirSocket: async () => { throw new Error("sem socket"); },
    ociosoMs: 50, tiqueMs: HUGE, minutoMs: HUGE, aoEncerrar: () => encerrou++ });
  await servico.iniciar();
  t.after(() => servico.encerrar());
  const { porta, token } = lerServico(pasta);
  const corpo = JSON.stringify({ agente: "vendas" });
  const resposta = new Promise((ok, nao) => {
    const req = request({ host: "127.0.0.1", port: porta, path: "/estado", method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "content-length": Buffer.byteLength(corpo) } }, (res) => {
      let texto = ""; res.setEncoding("utf8"); res.on("data", (d) => { texto += d; }); res.on("end", () => ok({ status: res.statusCode, texto }));
    });
    req.on("error", nao);
    req.write(corpo.slice(0, 5));
    // O resto do corpo só chega depois de o ócio vencer duas vezes.
    setTimeout(() => req.end(corpo.slice(5)), 250);
  });
  await esperar(50);
  servico.conferirOcio();
  await esperar(80);
  servico.conferirOcio();
  const r = await resposta;
  assert.equal(r.status, 200, r.texto);
  assert.equal(JSON.parse(r.texto).estado, "parada");
  assert.equal(encerrou, 0);
  servico.conferirOcio();
  await esperar(80);
  servico.conferirOcio();
  await ate(() => encerrou === 1);
});
