import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarChegada, regraDoAviso } from "./chegada.mjs";
import { enfileirar, marcarEnvio } from "./envios.mjs";
import { liberar } from "./envio.mjs";
import { listarAvisos } from "./avisos.mjs";
import { inserirLead, lerLead, mudarLead } from "./leads.mjs";
import { salvarNicho } from "./nichos.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";

const comBanco = { skip: semBanco };
const AGORA = Date.parse("2026-12-03T15:00:00Z");
const ABORDADA = new Date(AGORA - 3_600_000).toISOString();
const SENTINELA = "SENTINELA-MENSAGEM-DELA";
const NICHO = { slug: "marmoraria", nome: "Marmoraria", canal: "whatsapp", buscas: ["marmoraria"], cidades: [{ nome: "Canoas", lat: -29.9, lon: -51.1 }], entra: ["m[áa]rmor"], corta: [], link: "https://exemplo.test/site" };

let n = 0;
async function montar(t, { fase = "2a", respostasLigadas = true, print = null, nicho = true, etapa = "abordada", ...extra } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  if (nicho) await salvarNicho(banco, { agente: "vendas", nicho: NICHO, estado: "ativo" });
  n += 1;
  const tel = `+55519999900${String(n).padStart(2, "0")}`;
  const lead = await inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: "Loja Exemplo", telefone: tel, chaveTelefone: `519999${String(n).padStart(4, "0")}`, etapa, abordadaEm: ABORDADA, print, ...extra });
  const { rows } = await banco.consultar("insert into prospeccao_conversas (agente, jid, lead, telefone) values ('vendas', $1, $2, $3) returning id", [`555199${n}@s.whatsapp.net`, lead, tel]);
  const conversa = Number(rows[0].id);
  let seq = 0;
  const msg = (deMim, texto, extra = {}) => banco.consultar(
    "insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, ao_vivo, servidor) values ($1, $2, $3, $4, $5, true, $6)",
    [conversa, `M${conversa}-${++seq}`, deMim, texto, extra.ts ?? AGORA - 1000 * (100 - seq), extra.servidor ? JSON.stringify(extra.servidor) : null]);
  const telegram = [], acordou = [];
  const chegada = criarChegada({
    banco, raiz: "/nao-usada", agora: () => AGORA, fase,
    telegram: async (a) => { telegram.push(a); return true; },
    donoDe: () => "ana", configDe: () => ({ ...PROSPECCAO_PADRAO, respostasLigadas }),
    acordar: (agente) => acordou.push(agente),
  });
  const chegou = (texto) => msg(false, texto).then(() => chegada.aoChegar({ agente: "vendas", conversa, lead }));
  return { banco, lead, conversa, msg, chegada, chegou, telegram, acordou };
}
const envioDe = async (b, lead, tipo) => (await b.consultar("select * from prospeccao_envios where lead = $1 and tipo = $2 order by id desc limit 1", [lead, tipo])).rows[0];

test("regraDoAviso: 2a sempre avisa; 2b só quando o agente não vai responder", () => {
  const solto = { assumida: false, aguardandoDono: null };
  assert.equal(regraDoAviso({ lead: solto, respostasLigadas: true, fase: "2a" }), true);
  assert.equal(regraDoAviso({ lead: solto, respostasLigadas: true, fase: "2b" }), false);
  assert.equal(regraDoAviso({ lead: solto, respostasLigadas: false, fase: "2b" }), true);
  assert.equal(regraDoAviso({ lead: { ...solto, assumida: true }, respostasLigadas: true, fase: "2b" }), true);
  assert.equal(regraDoAviso({ lead: { ...solto, aguardandoDono: { tipo: "x" } }, respostasLigadas: true, fase: "2b" }), true);
});

test("chegou 'para de mandar': perdido, lembrete da fila recusado, nenhum aviso e nenhum lembrete novo", comBanco, async (t) => {
  const c = await montar(t);
  const id = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead: c.lead, tipo: "lembrete", modelo: "apresentacao", nicho: "marmoraria" });
  await c.msg(true, "Oi, tudo bem?", { servidor: { papel: "abertura", rodada: null } });
  const r = await c.chegou("para de mandar mensagem");
  assert.equal(r.pediuParaParar, true);
  const l = await lerLead(c.banco, c.lead);
  assert.equal(l.etapa, "perdido");
  const e = (await c.banco.consultar("select estado, motivo from prospeccao_envios where id = $1", [id])).rows[0];
  assert.deepEqual([e.estado, e.motivo], ["recusado", "pediu para parar"]);
  assert.equal((await listarAvisos(c.banco, { agente: "vendas" })).length, 0);
  assert.equal(c.telegram.length, 0);
  assert.throws(() => liberar({ envio: { tipo: "lembrete", texto: "oi" }, lead: l, ritmo: PROSPECCAO_PADRAO.ritmo, canal: "whatsapp", agora: new Date(AGORA) }), { code: "etapa" });
  assert.equal(await envioDe(c.banco, c.lead, "segunda"), undefined);
});

test("lead respondeu: um aviso; a segunda mensagem atualiza o mesmo; Telegram só uma vez", comBanco, async (t) => {
  const c = await montar(t);
  await c.chegou("oi, tudo bem sim");
  await c.chegou("e aí?");
  const avisos = await listarAvisos(c.banco, { agente: "vendas" });
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].tipo, "respondeu");
  assert.equal(c.telegram.length, 1);
  assert.equal(c.telegram[0].link, `/prospeccao?agente=vendas&lead=${c.lead}`);
});

test("o texto do Telegram não tem a mensagem dela nem o telefone", comBanco, async (t) => {
  const c = await montar(t);
  await c.chegou(SENTINELA);
  assert.equal(c.telegram.length, 1);
  const tudo = JSON.stringify(c.telegram[0]);
  assert.match(c.telegram[0].texto, /respondeu/);
  for (const proibido of [SENTINELA, "519999", "+5551"]) assert.ok(!tudo.includes(proibido), proibido);
});

test("o dono respondeu pelo celular: assumida e o follow-up da fila é recusado", comBanco, async (t) => {
  const c = await montar(t);
  const id = await enfileirar(c.banco, { agente: "vendas", canal: "whatsapp", lead: c.lead, tipo: "follow-up", modelo: "follow-up", nicho: "marmoraria" });
  await c.msg(true, "Boa tarde, aqui é o dono, posso ajudar?");
  const r = await c.chegada.aoMeu({ agente: "vendas", conversa: c.conversa, lead: c.lead });
  assert.equal(r.assumida, true);
  assert.equal((await lerLead(c.banco, c.lead)).assumida, true);
  const e = (await c.banco.consultar("select estado, motivo from prospeccao_envios where id = $1", [id])).rows[0];
  assert.deepEqual([e.estado, e.motivo], ["recusado", "o dono assumiu"]);
  assert.equal(await envioDe(c.banco, c.lead, "segunda"), undefined);
});

test("mensagem que o servidor mandou não assume; a que o servidor está mandando agora é ignorada pelo aoMeu", comBanco, async (t) => {
  const c = await montar(t);
  await c.msg(true, "Oi, tudo bem?", { servidor: { papel: "abertura", rodada: null } });
  assert.equal((await c.chegada.aoMeu({ agente: "vendas", conversa: c.conversa, lead: c.lead })).assumida, false);
  await c.msg(true, "texto do celular");
  c.chegada.ocupados.add(c.lead);
  assert.equal((await c.chegada.aoMeu({ agente: "vendas", conversa: c.conversa, lead: c.lead })).assumida, false);
  c.chegada.ocupados.delete(c.lead);
  assert.equal((await c.chegada.aoMeu({ agente: "vendas", conversa: c.conversa, lead: c.lead })).assumida, true);
});

test("fase 2b: com respostas ligadas e lead sem marca, não avisa; assumida avisa; respostas desligadas avisa", comBanco, async (t) => {
  const c = await montar(t, { fase: "2b" });
  await c.chegou("oi");
  assert.equal((await listarAvisos(c.banco, { agente: "vendas" })).length, 0);
  assert.equal(c.telegram.length, 0);
  await c.msg(true, "do celular, sem registro");
  await c.chegou("e agora?");
  assert.equal((await lerLead(c.banco, c.lead)).assumida, true);
  assert.equal((await listarAvisos(c.banco, { agente: "vendas" })).length, 1);
  const d = await montar(t, { fase: "2b", respostasLigadas: false });
  await d.chegou("oi");
  assert.equal((await listarAvisos(d.banco, { agente: "vendas" })).length, 1);
});

test("lead em abordada que responde ganha uma segunda na fila com o print, e acorda o despacho; de novo não duplica", comBanco, async (t) => {
  const c = await montar(t, { print: "prints/7.png" });
  const r = await c.chegou("oi, tudo bem!");
  assert.equal(r.passo2, true);
  const e = await envioDe(c.banco, c.lead, "segunda");
  assert.deepEqual([e.estado, e.modelo, e.imagem], ["na-fila", "apresentacao", "prints/7.png"]);
  assert.deepEqual(c.acordou, ["vendas"]);
  const r2 = await c.chegou("tá aí?");
  assert.equal(r2.passo2, false);
  assert.equal((await c.banco.consultar("select count(*)::int as n from prospeccao_envios where lead = $1 and tipo = 'segunda'", [c.lead])).rows[0].n, 1);
});

test("segunda também sai na fase 2b; sem print e sem link do nicho não enfileira; segunda já enviada não se repete", comBanco, async (t) => {
  const b2 = await montar(t, { fase: "2b" });
  assert.equal((await b2.chegou("oi")).passo2, true);
  const sem = await montar(t, { nicho: false });
  assert.equal((await sem.chegou("oi")).passo2, false);
  const feita = await montar(t);
  const id = await enfileirar(feita.banco, { agente: "vendas", canal: "whatsapp", lead: feita.lead, tipo: "segunda", modelo: "apresentacao" });
  await marcarEnvio(feita.banco, id, { estado: "enviado" });
  assert.equal((await feita.chegou("oi")).passo2, false);
});

test("lead ainda na fila (mensagem antes da abertura) e conversa sem lead não geram nada além da gravação", comBanco, async (t) => {
  const c = await montar(t, { etapa: "fila" });
  const r = await c.chegou("oi");
  assert.deepEqual(r, { pediuParaParar: false, assumida: false, passo2: false });
  assert.equal((await listarAvisos(c.banco, { agente: "vendas" })).length, 0);
  assert.deepEqual(await c.chegada.aoChegar({ agente: "vendas", conversa: c.conversa, lead: null }), { pediuParaParar: false, assumida: false, passo2: false });
});

test("lead em envio: a chegada não confere (o eco ainda sem marca viraria 'assumida') e fica para a reconferência", comBanco, async (t) => {
  const c = await montar(t);
  await c.msg(true, "Oi, tudo bem?");
  await c.msg(false, "oi");
  const ocupados = new Set([c.lead]), reconferir = new Set();
  const chegada = criarChegada({ banco: c.banco, raiz: "/nao-usada", agora: () => AGORA, telegram: async (a) => { c.telegram.push(a); return true; }, donoDe: () => "ana", configDe: () => ({ ...PROSPECCAO_PADRAO }), ocupados, reconferir });
  const r = await chegada.aoChegar({ agente: "vendas", conversa: c.conversa, lead: c.lead });
  assert.deepEqual(r, { pediuParaParar: false, assumida: false, passo2: false });
  assert.deepEqual([...reconferir], [c.lead]);
  assert.equal((await lerLead(c.banco, c.lead)).assumida, false);
  assert.equal((await listarAvisos(c.banco, { agente: "vendas" })).length, 0);
});
