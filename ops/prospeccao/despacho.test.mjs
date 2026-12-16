import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarChegada } from "./chegada.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { criarDespacho } from "./despacho.mjs";
import { ENVIO_LIBERADO, digitarMs } from "./envio.mjs";
import { enfileirar, marcarEnvio } from "./envios.mjs";
import { lerControle, mudarControle } from "./controle.mjs";
import { listarAvisos } from "./avisos.mjs";
import { inserirLead, lerLead, mudarLead } from "./leads.mjs";
import { salvarListas, salvarNicho } from "./nichos.mjs";
import { listarPendencias } from "./pendencias.mjs";
import { guardaDaProspeccao, ultimaNossa } from "./whatsapp/guarda.mjs";

const comBanco = { skip: semBanco };
const DIA = Date.parse("2026-12-03T15:00:00Z"); // quinta, 12h em SP
const NOITE = Date.parse("2026-12-03T22:00:00Z"); // 19h em SP: fechado
const ABRE = Date.parse("2026-12-04T12:00:00Z"); // sexta, 9h em SP
const NICHO = { slug: "marmoraria", nome: "Marmoraria", canal: "whatsapp", buscas: ["marmoraria"], cidades: [{ nome: "Canoas", lat: -29.9, lon: -51.1 }], entra: ["m[áa]rmor"], corta: [], link: "https://exemplo.test/site" };
const SEM_ENSAIO = Object.fromEntries(Object.keys(PROSPECCAO_PADRAO.ensaio).map((k) => [k, false]));

let n = 0;
/** Um socket falso que conta `sendMessage`; a sessão falsa grava o eco do envio pela guarda de verdade. */
async function montar(t, { liberado = false, ligado = true, ensaio = PROSPECCAO_PADRAO.ensaio, esperaAckMs = 20, estado = "ligada", agora = DIA, extraDespacho = {} } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = mkdtempSync(join(tmpdir(), "despacho-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  mkdirSync(join(raiz, "prints"));
  await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  await salvarListas(banco, "vendas", { persona: "Lia" });
  if (ligado) await mudarControle(banco, "vendas", (c) => ({ ...c, envioLigado: true, envioLigadoEm: new Date(DIA - 30 * 86_400_000).toISOString() }));
  const ctx = { relogio: agora, mandadas: [], ganchos: {}, ocupadas: 0, maxOcupadas: 0, estado, digitou: [], dormiu: [], agendados: [] };
  const chegada = criarChegada({ banco, raiz: "/nao-usada", agora: () => ctx.relogio, donoDe: () => null, configDe: () => ({ respostasLigadas: true }) });
  let guarda = null;
  const sessao = {
    estado: () => ({ estado: ctx.estado }),
    existe: async (tel) => { await ctx.ganchos.existe?.(); return `${String(tel).replace(/\D/g, "")}@s.whatsapp.net`; },
    enviar: async ({ conversa, texto, imagem }) => {
      ctx.ocupadas += 1; ctx.maxOcupadas = Math.max(ctx.maxOcupadas, ctx.ocupadas);
      try {
        await ctx.ganchos.enviar?.();
        const id = `ENVIO${ctx.mandadas.length + 1}`;
        ctx.mandadas.push({ conversa, texto, imagem: imagem ?? null });
        await guarda.guardarMensagens("5551900000001", [{ conversa: { id: conversa, lid: null }, grupo: false, id, deMim: true, autor: null, apelido: null, quando: ctx.relogio, tipo: "texto", texto }], { aoVivo: true });
        return { id };
      } finally { ctx.ocupadas -= 1; }
    },
    assentar: async () => { await ctx.ganchos.assentar?.(); },
    digitando: async (jid, ligado) => { ctx.digitou.push([jid, ligado]); },
  };
  guarda = guardaDaProspeccao({ banco, agente: "vendas", agora: () => ctx.relogio, aoMeu: ({ conversa, lead }) => chegada.aoMeu({ agente: "vendas", conversa, lead }) });
  const despacho = criarDespacho({
    banco, raiz: "/nao-usada", sessaoDe: async () => sessao, guardaDe: () => guarda, ocupados: chegada.ocupados,
    agora: () => ctx.relogio, sortear: () => 0, liberado, esperaAckMs, configDe: () => ({ ...PROSPECCAO_PADRAO, ensaio }), pastaDePrints: () => join(raiz, "prints"),
    agendar: (_fn, ms) => { ctx.agendados.push(ms); return () => {}; }, dormir: async (ms) => { ctx.dormiu.push(ms); }, ...extraDespacho,
  });
  const novoLead = async (extra = {}) => {
    n += 1;
    const tel = `+55519999900${String(n).padStart(2, "0")}`;
    return inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: "Loja Exemplo", telefone: tel, chaveTelefone: `519999${String(n).padStart(4, "0")}`, ...extra });
  };
  const conversaDe = async (lead, mensagens = []) => {
    const { rows } = await banco.consultar("insert into prospeccao_conversas (agente, jid, lead) values ('vendas', $1, $2) returning id, jid", [`555199${n}${lead}@s.whatsapp.net`, lead]);
    for (const [i, m] of mensagens.entries()) {
      await banco.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, ao_vivo, servidor) values ($1, $2, $3, $4, $5, true, $6)",
        [rows[0].id, `S${lead}-${i}`, m.deMim, m.texto, m.ts, m.servidor ? JSON.stringify(m.servidor) : null]);
    }
    return { id: Number(rows[0].id), jid: rows[0].jid };
  };
  const abertura = async (extra = {}) => { const lead = await novoLead(extra); const envio = await enfileirar(banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "abertura", modelo: "abertura", nicho: "marmoraria" }); return { lead, envio }; };
  const estadoDe = async (id) => (await banco.consultar("select * from prospeccao_envios where id = $1", [id])).rows[0];
  return { banco, raiz, ctx, sessao, despacho, guarda, chegada, novoLead, conversaDe, abertura, estadoDe };
}

test("envio desligado: nada sai e nasce uma pendência de ensaio com o texto renderizado", comBanco, async (t) => {
  const c = await montar(t, { liberado: false });
  const { lead, envio } = await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "ensaio");
  assert.equal(c.ctx.mandadas.length, 0);
  const [p] = await listarPendencias(c.banco);
  assert.equal(p.tipo, "envio");
  assert.equal(p.dados.texto, "Oi, tudo bem? Aqui é Lia. Esse contato é da Loja Exemplo?");
  assert.deepEqual([p.dados.envio, p.dados.lead, p.dados.nomeExibicao], [envio, lead, "Loja Exemplo"]);
  const e = await c.estadoDe(envio);
  assert.deepEqual([e.estado, Number(e.pendencia), e.texto], ["ensaio", p.id, p.dados.texto]);
  assert.equal((await lerLead(c.banco, lead)).etapa, "fila");
});

test("aprovado à força no banco com a liberação falsa continua ensaio", comBanco, async (t) => {
  const c = await montar(t, { liberado: false, ensaio: SEM_ENSAIO });
  const { envio } = await c.abertura();
  await marcarEnvio(c.banco, envio, { aprovado: true });
  assert.equal(await c.despacho.tique("vendas"), "ensaio");
  assert.equal(c.ctx.mandadas.length, 0);
});

test("com a constante do código (liberada): interruptor ligado e sem ensaio sai direto, sem pendência; desligado nada sai", comBanco, async (t) => {
  const c = await montar(t, { ensaio: SEM_ENSAIO, extraDespacho: { liberado: ENVIO_LIBERADO } });
  await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(c.ctx.mandadas.length, 1);
  assert.equal((await listarPendencias(c.banco)).length, 0, "sem pendência de envio no sino");
  const d = await montar(t, { ligado: false, ensaio: SEM_ENSAIO, extraDespacho: { liberado: ENVIO_LIBERADO } });
  await d.abertura();
  assert.equal(await d.despacho.tique("vendas"), "ensaio");
  assert.equal(d.ctx.mandadas.length, 0);
});

test("liberado, ligado e sem ensaio: sai, registra abordada, conta no teto, marca servidor e não assume o lead", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const { lead, envio } = await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(c.ctx.mandadas.length, 1);
  assert.equal(c.ctx.mandadas[0].texto, "Oi, tudo bem? Aqui é Lia. Esse contato é da Loja Exemplo?");
  const l = await lerLead(c.banco, lead);
  assert.deepEqual([l.etapa, l.assumida], ["abordada", false]);
  assert.equal(l.enviadasPelaIA.length, 1);
  const e = await c.estadoDe(envio);
  assert.deepEqual([e.estado, e.confirmado, e.data.toISOString().slice(0, 10) === "2026-12-03" || typeof e.data === "string", e.msg_id], ["enviado", false, true, "ENVIO1"]);
  assert.equal(e.variacao, 0);
  assert.equal((await lerControle(c.banco, "vendas")).rodizio.abertura, 0);
  const { rows } = await c.banco.consultar("select id from prospeccao_conversas where lead = $1", [lead]);
  assert.deepEqual((await ultimaNossa(c.banco, rows[0].id)).papel, "abertura");
  assert.equal(c.chegada.ocupados.size, 0);
  const { rows: [teto] } = await c.banco.consultar("select count(*)::int as n from prospeccao_envios where agente = 'vendas' and estado = 'enviado' and tipo = 'abertura'");
  assert.equal(teto.n, 1);
});

test("o eco do envio chega antes do rastro do servidor: a resposta não deixa o lead assumido", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: false, texto: "oi", ts: DIA - 60_000 }]);
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "Oi, tudo bem!", ateMensagem: DIA - 60_000 });
  c.ctx.ganchos.assentar = () => new Promise((r) => setTimeout(r, 80));
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await lerLead(c.banco, lead)).assumida, false);
});

test("caiu entre sendMessage e registrar: recuperar registra sem confirmação e não manda de novo", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const { lead, envio } = await c.abertura();
  await marcarEnvio(c.banco, envio, { estado: "enviando", texto: "Oi, tudo bem? Aqui é Lia." });
  assert.equal(await c.despacho.recuperar(), 1);
  const e = await c.estadoDe(envio);
  assert.deepEqual([e.estado, e.confirmado], ["enviado", false]);
  assert.equal((await lerLead(c.banco, lead)).etapa, "abordada");
  assert.equal(await c.despacho.tique("vendas"), "vazio");
  assert.equal(c.ctx.mandadas.length, 0);
});

test("sem ack em 20 s: enviado com confirmado false e o próximo tique não reenvia; o ack que chega depois confirma", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, esperaAckMs: 30 });
  const { envio } = await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await c.estadoDe(envio)).confirmado, false);
  assert.equal(await c.despacho.tique("vendas"), "vazio");
  assert.equal(c.ctx.mandadas.length, 1);
  const d = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, esperaAckMs: 2000 });
  const b = await d.abertura();
  await d.despacho.tique("vendas");
  d.despacho.aoAck({ id: "ENVIO1", status: 2 });
  await d.despacho.parar();
  assert.equal((await d.estadoDe(b.envio)).confirmado, true);
});

test("lead pediu para parar depois de pegar o envio e antes do sendMessage: recusa e nada sai", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const { lead, envio } = await c.abertura();
  c.ctx.ganchos.existe = () => mudarLead(c.banco, lead, (l) => { l.etapa = "perdido"; l.motivoPerda = "pediu para parar"; });
  await c.despacho.tique("vendas");
  assert.equal(c.ctx.mandadas.length, 0);
  assert.equal((await c.estadoDe(envio)).estado, "recusado");
});

test("fora do horário fica na fila e sai às 9h de SP", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, agora: NOITE });
  const { envio } = await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "espera");
  const e = await c.estadoDe(envio);
  assert.deepEqual([e.estado, e.ate.getTime()], ["na-fila", ABRE]);
  assert.equal(await c.despacho.tique("vendas"), "vazio");
  c.ctx.relogio = ABRE;
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(c.ctx.mandadas.length, 1);
});

test("o Trabalho do chat: fila parada fora do horário vira um evento só; recusa vira evento com o motivo, sem telefone", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, agora: NOITE });
  await c.abertura(); await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "espera");
  assert.equal(await c.despacho.tique("vendas"), "espera");
  const parados = (await c.banco.consultar("select dados from prospeccao_eventos where tipo = 'parado'")).rows;
  assert.deepEqual(parados.map((r) => r.dados), [{ motivo: "horario", ate: new Date(ABRE).toISOString() }]);
  c.ctx.relogio = ABRE;
  const lead = await c.novoLead({ telefone: null, chaveTelefone: null });
  await c.banco.consultar("update prospeccao_envios set estado = 'recusado' where estado = 'na-fila'");
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "abertura", modelo: "abertura", nicho: "marmoraria" });
  assert.equal(await c.despacho.tique("vendas"), "recusado");
  const { rows } = await c.banco.consultar("select lead, dados from prospeccao_eventos where tipo = 'recusado'");
  assert.deepEqual(rows.map((r) => [Number(r.lead), r.dados]), [[lead, { tipo: "abertura", motivo: "lead sem telefone" }]]);
});

test("imagem fora de prints/ é recusada e nada sai", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead);
  const envio = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "segunda", modelo: "apresentacao", nicho: "marmoraria", imagem: "../fora.png" });
  await c.despacho.tique("vendas");
  assert.equal(c.ctx.mandadas.length, 0);
  assert.equal((await c.estadoDe(envio)).estado, "recusado");
});

test("segunda com print sai com a imagem e a legenda, passa na frente da abertura e não conta no intervalo", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  writeFileSync(join(c.raiz, "prints", "1.png"), Buffer.from([137, 80, 78, 71]));
  const a = await c.abertura();
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString(), print: join(c.raiz, "prints", "1.png"), nota: 4.8, avaliacoes: 120 });
  await c.conversaDe(lead);
  const segunda = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "segunda", modelo: "apresentacao", nicho: "marmoraria", imagem: join(c.raiz, "prints", "1.png"), ateMensagem: DIA - 60_000 });
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal((await c.estadoDe(segunda)).estado, "enviado");
  assert.deepEqual(c.ctx.mandadas[0].imagem, Buffer.from([137, 80, 78, 71]));
  assert.match(c.ctx.mandadas[0].texto, /Loja Exemplo/);
  assert.equal((await lerLead(c.banco, lead)).etapa, "viu-print");
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal((await c.estadoDe(a.envio)).estado, "enviado");
});

test("20 aberturas na fila: a resposta enfileirada depois sai no primeiro sendMessage", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  for (let i = 0; i < 20; i += 1) await c.abertura();
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: false, texto: "quanto custa?", ts: DIA - 60_000 }]);
  const resposta = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "Posso te explicar por aqui.", ateMensagem: DIA - 60_000 });
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(c.ctx.mandadas[0].texto, "Posso te explicar por aqui.");
  assert.equal((await c.estadoDe(resposta)).estado, "enviado");
});

test("agente pausado: a resposta sai e nenhuma abertura sai", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  await mudarControle(c.banco, "vendas", (x) => ({ ...x, pausado: true }));
  const a = await c.abertura();
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: false, texto: "oi", ts: DIA - 60_000 }]);
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "Oi!", ateMensagem: DIA - 60_000 });
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(await c.despacho.tique("vendas"), "vazio");
  assert.deepEqual(c.ctx.mandadas.map((m) => m.texto), ["Oi!"]);
  assert.equal((await c.estadoDe(a.envio)).estado, "na-fila");
});

test("a abertura espera o intervalo entre frios; a resposta logo depois não espera", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  await c.abertura();
  const b = await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(await c.despacho.tique("vendas"), "espera");
  assert.equal((await c.estadoDe(b.envio)).estado, "na-fila");
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: false, texto: "oi", ts: DIA - 60_000 }]);
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "Oi!", ateMensagem: DIA - 60_000 });
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(c.ctx.mandadas.length, 2);
});

test("follow-up com mensagem nossa recente de outra rodada espera 1 h em vez de ser perdido", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const lead = await c.novoLead({ etapa: "viu-exemplo", abordadaEm: new Date(DIA - 5 * 86_400_000).toISOString(), exemploEm: new Date(DIA - 2 * 86_400_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: true, texto: "oi", ts: DIA - 3_600_000, servidor: { papel: "resposta", rodada: 5 } }]);
  const envio = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "follow-up", modelo: "follow-up", nicho: "marmoraria" });
  assert.equal(await c.despacho.tique("vendas"), "espera");
  const e = await c.estadoDe(envio);
  assert.deepEqual([e.estado, e.ate.getTime()], ["na-fila", DIA + 3_600_000]);
  assert.equal(c.ctx.mandadas.length, 0);
});

test("recusa de abertura vira aviso nao-enviado sem texto de lead; sessão fora do ar não faz nada", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const { lead, envio } = await c.abertura({ etapa: "abordada" });
  assert.equal(await c.despacho.tique("vendas"), "recusado");
  const e = await c.estadoDe(envio);
  assert.equal(e.estado, "recusado");
  assert.deepEqual((await listarAvisos(c.banco, { agente: "vendas" })).map((a) => a.tipo), ["nao-enviado"]);
  const d = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, estado: "esperando" });
  const x = await d.abertura();
  assert.equal(await d.despacho.tique("vendas"), "sem-sessao");
  assert.equal((await d.estadoDe(x.envio)).estado, "na-fila");
});

test("acordar roda já, um envio por vez, e quem chega durante o envio roda de novo ao terminar", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const leads = [];
  for (let i = 0; i < 2; i += 1) {
    const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
    await c.conversaDe(lead, [{ deMim: false, texto: "oi", ts: DIA - 60_000 }]);
    leads.push(lead);
  }
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead: leads[0], tipo: "resposta", texto: "um", ateMensagem: DIA - 60_000 });
  c.ctx.ganchos.enviar = () => new Promise((r) => setTimeout(r, 40));
  const primeira = c.despacho.acordar("vendas");
  await new Promise((r) => setTimeout(r, 10));
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead: leads[1], tipo: "resposta", texto: "dois", ateMensagem: DIA - 60_000 });
  const segunda = c.despacho.acordar("vendas");
  await Promise.all([primeira, segunda]);
  assert.deepEqual(c.ctx.mandadas.map((m) => m.texto), ["um", "dois"]);
  assert.equal(c.ctx.maxOcupadas, 1);
});

test("o controle é relido antes de mandar: envio desligado no meio volta a ensaio, pausa segura o frio", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const { envio } = await c.abertura();
  c.ctx.ganchos.existe = () => mudarControle(c.banco, "vendas", (x) => ({ ...x, envioLigado: false }));
  assert.equal(await c.despacho.tique("vendas"), "espera");
  assert.equal(c.ctx.mandadas.length, 0);
  assert.equal((await c.estadoDe(envio)).estado, "na-fila");
  c.ctx.ganchos.existe = undefined;
  assert.equal(await c.despacho.tique("vendas"), "ensaio");
  assert.equal(c.ctx.mandadas.length, 0);
  // Pausa no meio: o frio espera, nada sai.
  const d = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const { envio: outro } = await d.abertura();
  d.ctx.ganchos.existe = () => mudarControle(d.banco, "vendas", (x) => ({ ...x, pausado: true }));
  assert.equal(await d.despacho.tique("vendas"), "espera");
  assert.equal(d.ctx.mandadas.length, 0);
  const e = await d.estadoDe(outro);
  assert.equal(e.estado, "na-fila");
  assert.ok(new Date(e.ate).getTime() > DIA);
});

test("nicho pausado: a abertura fica na fila e nada sai; pausado no meio do envio também segura; a resposta sai", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const { envio } = await c.abertura();
  c.ctx.ganchos.existe = () => salvarNicho(c.banco, { agente: "vendas", nicho: NICHO, estado: "pausado" });
  assert.equal(await c.despacho.tique("vendas"), "espera");
  c.ctx.ganchos.existe = undefined;
  assert.equal(await c.despacho.tique("vendas"), "vazio");
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: false, texto: "oi", ts: DIA - 60_000 }]);
  await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "Oi!", ateMensagem: DIA - 60_000 });
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.deepEqual(c.ctx.mandadas.map((m) => m.texto), ["Oi!"]);
  assert.equal((await c.estadoDe(envio)).estado, "na-fila");
});

test("agente sumido do registro não derruba o tique", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, extraDespacho: { configDe: () => undefined } });
  await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "vazio");
});

test("chegada durante o envio do lead vai para a reconferência e roda ao fim do envio", comBanco, async (t) => {
  const reconferir = new Set(), chamadas = [];
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, extraDespacho: { reconferir, conferirDe: async (a) => { chamadas.push(a); } } });
  const { lead } = await c.abertura();
  c.ctx.ganchos.enviar = () => { reconferir.add(lead); };
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.deepEqual(chamadas, [{ agente: "vendas", lead }]);
  assert.equal(reconferir.size, 0);
});

test("recusa 'ela escreveu de novo': o lead volta ao despertador e a rodada é acordada", comBanco, async (t) => {
  const acordadas = [];
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, extraDespacho: { despertar: (agente) => acordadas.push(agente) } });
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(DIA - 3_600_000).toISOString() });
  const conversa = await c.conversaDe(lead, [{ deMim: false, texto: "quanto custa?", ts: DIA - 60_000 }]);
  const resposta = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "Posso te explicar.", ateMensagem: DIA - 120_000 });
  assert.equal(await c.despacho.tique("vendas"), "recusado");
  assert.match((await c.estadoDe(resposta)).motivo, /^ela-escreveu/);
  const { despertador } = await lerControle(c.banco, "vendas");
  assert.ok(despertador.pendentes[conversa.jid]);
  assert.deepEqual(acordadas, ["vendas"]);
});

test("N9: resposta com chave PIX posta à mão na fila é barrada, nada sai e o lead vai para Esperando você", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const avisosTelegram = [];
  const lead = await c.novoLead({ etapa: "respondeu", nomeExibicao: "Zuki", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: false, texto: "oi", ts: DIA - 60_000 }]);
  const envio = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "Segue a chave pix: 51999990001", ateMensagem: DIA - 60_000 });
  const { despacho } = { despacho: criarDespacho({
    banco: c.banco, raiz: "/nao-usada", sessaoDe: async () => c.sessao, guardaDe: () => c.guarda, ocupados: c.chegada.ocupados, agora: () => c.ctx.relogio, sortear: () => 0,
    liberado: true, configDe: () => ({ ...PROSPECCAO_PADRAO, ensaio: SEM_ENSAIO }), donoDe: () => "ana", telegram: async (a) => { avisosTelegram.push(a); }, base: "https://p.test",
  }) };
  assert.equal(await despacho.tique("vendas"), "recusado");
  assert.equal(c.ctx.mandadas.length, 0);
  const e = await c.estadoDe(envio);
  assert.deepEqual([e.estado, e.motivo], ["recusado", "pix"]);
  const l = await lerLead(c.banco, lead);
  assert.equal(l.aguardandoDono.tipo, "interesse");
  assert.deepEqual((await listarAvisos(c.banco)).map((a) => a.tipo), ["esperando"]);
  assert.equal(avisosTelegram.length, 1);
  assert.equal(avisosTelegram[0].texto, "Zuki quer falar de pagamento. Está esperando você.");
  assert.ok(!JSON.stringify(avisosTelegram).includes("51999990001"));
});

test("N9: pendência de ensaio aprovada com PIX no texto também é barrada", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const lead = await c.novoLead({ etapa: "respondeu", abordadaEm: new Date(DIA - 3_600_000).toISOString(), ultimaDelaEm: new Date(DIA - 60_000).toISOString() });
  await c.conversaDe(lead, [{ deMim: false, texto: "oi", ts: DIA - 60_000 }]);
  const envio = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto: "manda o comprovante depois", ateMensagem: DIA - 60_000 });
  await marcarEnvio(c.banco, envio, { aprovado: true });
  assert.equal(await c.despacho.tique("vendas"), "recusado");
  assert.equal(c.ctx.mandadas.length, 0);
  assert.ok((await lerLead(c.banco, lead)).aguardandoDono);
});

// ---------- espera de gente antes de responder ----------
const HORA_SP = (hhmm, dia = "2026-12-03") => Date.parse(`${dia}T${hhmm}-03:00`);
async function respostaRecente(c, { ts = c.ctx.relogio - 2_000, texto = "Faço sim, quer ver?" } = {}) {
  const lead = await c.novoLead({ etapa: "abordada", abordadaEm: new Date(ts - 3_600_000).toISOString(), ultimaDelaEm: new Date(ts).toISOString() });
  const conversa = await c.conversaDe(lead, [{ deMim: false, texto: "vocês fazem pia?", ts }]);
  const envio = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead, tipo: "resposta", texto, ateMensagem: ts });
  return { lead, conversa, envio, ts, texto };
}

test("resposta recém-gerada espera 20 s da mensagem dela sem segurar a fila; na hora sai com 'digitando…'", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const r = await respostaRecente(c);
  const a = await c.abertura();
  assert.equal(await c.despacho.tique("vendas"), "agendado");
  const alvo = r.ts + 20_000 - digitarMs(r.texto);
  const e = await c.estadoDe(r.envio);
  assert.deepEqual([e.estado, new Date(e.ate).getTime()], ["na-fila", alvo]);
  assert.deepEqual(c.ctx.agendados, [alvo - c.ctx.relogio]);
  // Enquanto espera, o resto da fila anda.
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal((await c.estadoDe(a.envio)).estado, "enviado");
  c.ctx.relogio = alvo;
  assert.equal(await c.despacho.tique("vendas"), "enviado");
  assert.equal(c.ctx.mandadas.at(-1).texto, r.texto);
  assert.deepEqual(c.ctx.digitou, [[r.conversa.jid, true]]);
  assert.deepEqual(c.ctx.dormiu, [digitarMs(r.texto)]);
});

test("acordar: a resposta agendada não para o laço; a abertura atrás dela sai no mesmo acordar", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO });
  const r = await respostaRecente(c);
  const a = await c.abertura();
  await c.despacho.acordar("vendas");
  assert.equal((await c.estadoDe(a.envio)).estado, "enviado");
  assert.equal((await c.estadoDe(r.envio)).estado, "na-fila");
});

test("ela escreve de novo durante a espera: na hora, a resposta velha é recusada e a rodada é acordada", comBanco, async (t) => {
  const acordadas = [];
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, extraDespacho: { despertar: (agente) => acordadas.push(agente) } });
  const r = await respostaRecente(c);
  assert.equal(await c.despacho.tique("vendas"), "agendado");
  await c.banco.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, ao_vivo) values ($1, 'NOVA', false, 'e granito?', $2, true)", [r.conversa.id, r.ts + 8_000]);
  c.ctx.relogio = r.ts + 20_000;
  assert.equal(await c.despacho.tique("vendas"), "recusado");
  assert.match((await c.estadoDe(r.envio)).motivo, /^ela-escreveu/);
  assert.deepEqual([c.ctx.mandadas.length, acordadas], [0, ["vendas"]]);
});

test("horário das respostas: 21:59 sai depois da espera; 22:01 e 07:59 ficam para as 8h", comBanco, async (t) => {
  const c = await montar(t, { liberado: true, ensaio: SEM_ENSAIO, agora: HORA_SP("21:59:00") });
  const tarde = await respostaRecente(c);
  assert.equal(await c.despacho.tique("vendas"), "agendado");
  c.ctx.relogio = new Date((await c.estadoDe(tarde.envio)).ate).getTime();
  assert.equal(await c.despacho.tique("vendas"), "enviado");

  c.ctx.relogio = HORA_SP("22:01:00");
  const noite = await respostaRecente(c);
  assert.equal(await c.despacho.tique("vendas"), "agendado");
  const ate = new Date((await c.estadoDe(noite.envio)).ate).getTime();
  assert.equal(ate, HORA_SP("08:00:20", "2026-12-04") - digitarMs(noite.texto));
  c.ctx.relogio = HORA_SP("07:59:00", "2026-12-04");
  assert.equal(await c.despacho.tique("vendas"), "vazio", "às 7:59 ainda não");
  c.ctx.relogio = ate;
  assert.equal(await c.despacho.tique("vendas"), "enviado");

  const cedo = await respostaRecente(c, { ts: HORA_SP("07:59:00", "2026-12-05") });
  c.ctx.relogio = HORA_SP("07:59:00", "2026-12-05");
  assert.equal(await c.despacho.tique("vendas"), "agendado");
  assert.equal(new Date((await c.estadoDe(cedo.envio)).ate).getTime(), HORA_SP("08:00:20", "2026-12-05") - digitarMs(cedo.texto));
  assert.equal(c.ctx.mandadas.length, 2);
});

test("resposta que vai a ensaio não espera: vira pedido no sino na hora", comBanco, async (t) => {
  const c = await montar(t, { liberado: true });
  await respostaRecente(c);
  assert.equal(await c.despacho.tique("vendas"), "ensaio");
  assert.deepEqual(c.ctx.agendados, []);
});
