import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { listarAvisos } from "./avisos.mjs";
import { criarChegada } from "./chegada.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { lerControle } from "./controle.mjs";
import { chegouNoBanco, lerDespertador } from "./despertador.mjs";
import { inserirLead, lerLead } from "./leads.mjs";
import { criarPendencia, decidirPendencia } from "./pendencias.mjs";
import { criarRespostas } from "./respostas.mjs";
import { fecharExecucao, lerRodada, pegarRodada } from "./rodadas.mjs";

const comBanco = { skip: semBanco };
const T0 = Date.parse("2026-12-03T15:00:00Z");
const BLOCO = { ...PROSPECCAO_PADRAO, respostasLigadas: true };
const SENTINELA = "SENTINELA-TEXTO-DE-LEAD";
let n = 0;

async function montar(t, { bloco = BLOCO } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const relogio = { agora: T0 }, telegrams = [];
  const respostas = criarRespostas({ banco, raiz: "/nao-usada", agora: () => relogio.agora, configDe: () => bloco, donoDe: () => "ana", telegram: async (a) => { telegrams.push(a); return true; } });
  t.after(() => respostas.parar());
  // Um lead com a conversa e uma mensagem dela em `ts`.
  const lead = async (extra = {}, { ts = T0, texto = SENTINELA } = {}) => {
    n += 1;
    const id = await inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: "Loja Exemplo", telefone: `+55519999900${String(n).padStart(2, "0")}`, chaveTelefone: `519999${String(n).padStart(4, "0")}`, etapa: "abordada", abordadaEm: new Date(T0 - 3_600_000).toISOString(), ...extra });
    const jid = `555199${n}@s.whatsapp.net`;
    const { rows } = await banco.consultar("insert into prospeccao_conversas (agente, jid, lead) values ('vendas', $1, $2) returning id", [jid, id]);
    await banco.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, ao_vivo) values ($1, $2, false, $3, $4, true)", [rows[0].id, `M${n}`, texto, ts]);
    return { id, jid, conversa: Number(rows[0].id) };
  };
  const chegou = (l, quando = relogio.agora) => chegouNoBanco(banco, { agente: "vendas", lead: l.id, agora: quando });
  const rodadas = async () => (await banco.consultar("select * from prospeccao_rodadas where tipo = 'respostas' order by id")).rows;
  return { banco, relogio, respostas, telegrams, lead, chegou, rodadas };
}

test("o lote grava lead, jid e ateMensagem; só depois do silêncio de 15 s", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead({}, { ts: T0 - 5000 });
  await c.chegou(l);
  c.relogio.agora = T0 + 14_000;
  assert.deepEqual(await c.respostas.rodada("vendas"), { motivo: "ninguem" });
  c.relogio.agora = T0 + 16_000;
  const r = await c.respostas.rodada("vendas");
  assert.deepEqual(r.leads, [l.id]);
  const [linha] = await c.rodadas();
  assert.equal(linha.estado, "na-fila");
  assert.deepEqual(linha.jids, [{ lead: l.id, jid: l.jid, ateMensagem: T0 - 5000 }]);
});

test("três mensagens seguidas acordam uma rodada só, 15 s depois da última", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead();
  await c.chegou(l, T0);
  await c.chegou(l, T0 + 10_000);
  await c.chegou(l, T0 + 20_000);
  c.relogio.agora = T0 + 30_000;
  assert.deepEqual(await c.respostas.rodada("vendas"), { motivo: "ninguem" });
  c.relogio.agora = T0 + 36_000;
  const r = await c.respostas.rodada("vendas");
  assert.equal(r.leads.length, 1);
  // Passa de novo (outro relógio, outra chegada): a rodada aberta segura, não grava segunda.
  await c.chegou(l, T0 + 40_000);
  c.relogio.agora = T0 + 60_000;
  assert.deepEqual(await c.respostas.rodada("vendas"), { motivo: "esperando" });
  assert.equal((await c.rodadas()).length, 1);
});

test("lead esperando o dono, assumido, perdido ou sem mensagem dela não entra no lote", comBanco, async (t) => {
  const c = await montar(t);
  const espera = await c.lead({ aguardandoDono: { tipo: "interesse", desde: new Date(T0).toISOString() } });
  const assumida = await c.lead({ assumida: true });
  const perdido = await c.lead({ etapa: "perdido" });
  const livre = await c.lead();
  for (const l of [espera, assumida, perdido, livre]) await c.chegou(l);
  c.relogio.agora = T0 + 20_000;
  const r = await c.respostas.rodada("vendas");
  assert.deepEqual(r.leads, [livre.id]);
  const { despertador } = await lerControle(c.banco, "vendas");
  assert.deepEqual(Object.keys(despertador.pendentes), [livre.jid]);
});

test("respostas desligadas no bloco: nenhuma rodada, e as acumuladas entram ao ligar", comBanco, async (t) => {
  const c = await montar(t, { bloco: { ...BLOCO, respostasLigadas: false } });
  const l = await c.lead();
  await c.chegou(l);
  c.relogio.agora = T0 + 20_000;
  assert.deepEqual(await c.respostas.rodada("vendas"), { motivo: "ninguem" });
  assert.equal((await c.rodadas()).length, 0);
  const ligada = criarRespostas({ banco: c.banco, raiz: "/nao-usada", agora: () => c.relogio.agora, configDe: () => BLOCO });
  assert.deepEqual((await ligada.rodada("vendas")).leads, [l.id]);
});

test("rodada interrompida sem envio devolve o lead sem contar tentativa", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead();
  await c.chegou(l);
  c.relogio.agora = T0 + 20_000;
  const { rodada } = await c.respostas.rodada("vendas");
  const pega = await pegarRodada(c.banco);
  await fecharExecucao(c.banco, pega.id, "interrompida");
  assert.equal((await lerRodada(c.banco, rodada)).estado, "interrompida");
  // O próximo passo abandona e já grava outra rodada com o mesmo lead, sem tentativa gasta.
  const r = await c.respostas.rodada("vendas");
  assert.deepEqual(r.leads, [l.id]);
  const { despertador } = await lerControle(c.banco, "vendas");
  assert.equal(despertador.pendentes[l.jid].tentativas, 0);
});

test("rodada pronta tira o lead dos pendentes; quem escreveu no meio fica", comBanco, async (t) => {
  const c = await montar(t);
  const a = await c.lead(), b = await c.lead();
  await c.chegou(a); await c.chegou(b);
  c.relogio.agora = T0 + 20_000;
  await c.respostas.rodada("vendas");
  await c.chegou(b, T0 + 25_000);
  const pega = await pegarRodada(c.banco);
  await fecharExecucao(c.banco, pega.id, "pronta");
  c.relogio.agora = T0 + 60_000;
  const r = await c.respostas.rodada("vendas");
  assert.deepEqual(r.leads, [b.id]);
});

test("falhou duas vezes: aviso desistiu para o dono, sem texto de lead", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead();
  await c.chegou(l);
  for (let i = 0; i < 2; i += 1) {
    c.relogio.agora += 20_000 + i * 20_000;
    const r = await c.respostas.rodada("vendas");
    assert.deepEqual(r.leads, [l.id]);
    const pega = await pegarRodada(c.banco);
    await fecharExecucao(c.banco, pega.id, "falhou", "o claude não rodou");
  }
  assert.deepEqual(await c.respostas.rodada("vendas"), { motivo: "ninguem" });
  const avisos = await listarAvisos(c.banco, { agente: "vendas" });
  assert.deepEqual(avisos.map((a) => a.tipo), ["desistiu"]);
  assert.equal(c.telegrams.length, 1);
  assert.doesNotMatch(JSON.stringify([avisos, c.telegrams]), new RegExp(SENTINELA));
  assert.equal(Object.keys((await lerControle(c.banco, "vendas")).despertador.pendentes).length, 0);
});

// ---------- chegada (fase 2b) e pendência recusada ----------
function chegadaDe(c, { respostasLigadas = true } = {}) {
  const acordou = [];
  const chegada = criarChegada({
    banco: c.banco, raiz: "/nao-usada", agora: () => c.relogio.agora, fase: "2b", donoDe: () => null, telegram: async () => true,
    configDe: () => ({ ...PROSPECCAO_PADRAO, respostasLigadas }), acordarRespostas: (a) => acordou.push(a), acordar: () => {},
  });
  return { chegada, acordou };
}
const pendentes = async (c) => Object.keys(lerDespertador((await lerControle(c.banco, "vendas")).despertador).pendentes);

test("chegada 2b: a mensagem entra no despertador e acorda a rodada", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead({ etapa: "viu-exemplo" });
  const { chegada, acordou } = chegadaDe(c);
  await chegada.aoChegar({ agente: "vendas", conversa: l.conversa, lead: l.id });
  assert.deepEqual(await pendentes(c), [l.jid]);
  assert.deepEqual(acordou, ["vendas"]);
});

test("chegada 2b: o passo 2 automático já é a resposta; respostas desligadas e lead esperando não acordam", comBanco, async (t) => {
  const c = await montar(t);
  // abordada com print: a chegada enfileira a `segunda` e não acorda a rodada para essa mensagem.
  const p = await c.lead({ print: "prints/a.png" });
  const um = chegadaDe(c);
  const r = await um.chegada.aoChegar({ agente: "vendas", conversa: p.conversa, lead: p.id });
  assert.equal(r.passo2, true);
  assert.deepEqual(await pendentes(c), []);
  assert.deepEqual(um.acordou, []);
  // respostas desligadas
  const d = await c.lead({ etapa: "viu-exemplo" });
  const dois = chegadaDe(c, { respostasLigadas: false });
  await dois.chegada.aoChegar({ agente: "vendas", conversa: d.conversa, lead: d.id });
  assert.deepEqual(dois.acordou, []);
  // esperando o dono
  const e = await c.lead({ etapa: "viu-exemplo", aguardandoDono: { tipo: "duvida", desde: new Date(T0).toISOString() } });
  await um.chegada.aoChegar({ agente: "vendas", conversa: e.conversa, lead: e.id });
  assert.deepEqual(await pendentes(c), []);
});

test("o dono respondeu pelo celular: sai do despertador, a menos que ela tenha escrito depois", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead({ etapa: "viu-exemplo" });
  await c.chegou(l, T0);
  const { chegada } = chegadaDe(c);
  await chegada.aoMeu({ agente: "vendas", conversa: l.conversa, lead: l.id, ts: T0 - 1000 });
  assert.deepEqual(await pendentes(c), [l.jid]);
  await chegada.aoMeu({ agente: "vendas", conversa: l.conversa, lead: l.id, ts: T0 + 1000 });
  assert.deepEqual(await pendentes(c), []);
});

test("pendência de resposta recusada: a 1ª volta ao despertador, a 2ª vira dúvida para o dono com aviso", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead({ etapa: "viu-exemplo" });
  const recusar = async () => {
    const id = await criarPendencia(c.banco, { agente: "vendas", tipo: "envio", dados: { envio: 0, tipo: "resposta", texto: "oi", imagem: null, lead: l.id, nomeExibicao: null } });
    await decidirPendencia(c.banco, { id, decisao: "recusar", por: "ana" });
  };
  await recusar();
  assert.deepEqual(await pendentes(c), [l.jid]);
  assert.equal((await lerLead(c.banco, l.id)).aguardandoDono, null);
  await recusar();
  const lead = await lerLead(c.banco, l.id);
  assert.equal(lead.aguardandoDono.tipo, "duvida");
  assert.deepEqual((await listarAvisos(c.banco, { agente: "vendas" })).map((a) => a.tipo), ["esperando"]);
});

// ---------- conserto 1 ----------
test("seis chegadas juntas de leads diferentes não esgotam o pool e geram uma rodada só", comBanco, async (t) => {
  const c = await montar(t);
  const leads = [];
  for (let i = 0; i < 6; i += 1) leads.push(await c.lead());
  await Promise.all(leads.map((l) => c.chegou(l)));
  c.relogio.agora = T0 + 20_000;
  const passos = await Promise.all([c.respostas.rodada("vendas"), c.respostas.rodada("vendas")]);
  assert.equal(passos[0].leads?.length ?? passos[1].leads?.length, 6);
  const linhas = await c.rodadas();
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].jids.length, 6);
});

test("o banco só deixa uma rodada de respostas aberta por agente", comBanco, async (t) => {
  const c = await montar(t);
  await c.banco.consultar("insert into prospeccao_rodadas (agente, tipo, estado) values ('vendas', 'respostas', 'na-fila')");
  await assert.rejects(c.banco.consultar("insert into prospeccao_rodadas (agente, tipo, estado) values ('vendas', 'respostas', 'rodando')"), (e) => e.code === "23505");
});

test("rodada rodando além da validade do token vira interrompida e o agente volta a responder", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead();
  await c.chegou(l);
  c.relogio.agora = T0 + 20_000;
  const { rodada } = await c.respostas.rodada("vendas");
  const pega = await pegarRodada(c.banco);
  assert.equal(pega.id, rodada);
  await c.banco.consultar("update prospeccao_rodadas set inicio = now() - interval '40 minutes' where id = $1", [rodada]);
  const r = await c.respostas.rodada("vendas");
  assert.equal((await lerRodada(c.banco, rodada)).estado, "interrompida");
  assert.deepEqual(r.leads, [l.id]);
});

test("rodada na fila há mais de 10 min (painel fora) avisa o dono uma vez", comBanco, async (t) => {
  const c = await montar(t);
  const l = await c.lead();
  await c.chegou(l);
  c.relogio.agora = T0 + 20_000;
  const { rodada } = await c.respostas.rodada("vendas");
  await c.banco.consultar("update prospeccao_rodadas set criada = now() - interval '11 minutes' where id = $1", [rodada]);
  await c.respostas.rodada("vendas");
  await c.respostas.rodada("vendas");
  assert.deepEqual((await listarAvisos(c.banco, { agente: "vendas" })).map((a) => [a.tipo, a.lead]), [["respostas-paradas", null]]);
  assert.equal(c.telegrams.length, 1);
});

test("modelo do bloco que não é do OpenCode: sem rodada e um aviso por agente, não um por lead", comBanco, async (t) => {
  const c = await montar(t, { bloco: { ...BLOCO, modelo: "claude-code" } });
  const a = await c.lead(), b = await c.lead();
  await c.chegou(a); await c.chegou(b);
  c.relogio.agora = T0 + 20_000;
  assert.deepEqual(await c.respostas.rodada("vendas"), { motivo: "ninguem" });
  await c.respostas.rodada("vendas");
  assert.equal((await c.rodadas()).length, 0);
  assert.deepEqual((await listarAvisos(c.banco, { agente: "vendas" })).map((x) => [x.tipo, x.lead]), [["respostas-sem-modelo", null]]);
  assert.equal(c.telegrams.length, 1);
});
