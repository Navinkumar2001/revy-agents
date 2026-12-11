import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { assumir, marcar } from "./etapas.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import {
  enviosDoAgente, inserirLead, jaVistos, lerLead, listarLeads, mensagensDoLead, mudarLead, paraLeitura, resumoDoAgente,
} from "./leads.mjs";

// Quinta-feira, 12h em SP.
const AGORA = new Date("2026-12-10T15:00:00Z");
const DIA = 24 * 3600 * 1000;
let seq = 0;
const lead = (extra = {}) => ({ agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: `Loja Teste ${++seq}`, ...extra });
const ritmo = PROSPECCAO_PADRAO.ritmo;

async function conversaCom(b, leadId, mensagens, { agente = "vendas" } = {}) {
  const { rows } = await b.consultar("insert into prospeccao_conversas (agente, jid, lead) values ($1, $2, $3) returning id",
    [agente, `${randomUUID()}@s.whatsapp.net`, leadId]);
  for (const [i, m] of mensagens.entries()) {
    await b.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, servidor) values ($1, $2, $3, $4, $5, $6)",
      [rows[0].id, `m${i}`, m.deMim, m.texto, m.ts ?? 1000 + i, m.servidor ? JSON.stringify(m.servidor) : null]);
  }
  return rows[0].id;
}

const envio = (b, { agente = "vendas", canal = "whatsapp", tipo, estado = "enviado", data }) =>
  b.consultar("insert into prospeccao_envios (agente, canal, tipo, estado, data) values ($1, $2, $3, $4, $5)", [agente, canal, tipo, estado, data]);

test("lead único por place_id e por telefone; duplicata migrada fica com a marca", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  assert.ok(await inserirLead(b, lead({ placeId: "p-1", telefone: "+5551999990001" })));
  assert.equal(await inserirLead(b, lead({ placeId: "p-1" })), null);
  assert.equal(await inserirLead(b, lead({ placeId: "p-2", telefone: "+555199990001" })), null); // sem o 9: mesma chave
  assert.ok(await inserirLead(b, lead({ placeId: "p-3", telefone: "+5551999990001", telefoneRepetido: true })));
});

test("lead único por usuário do Instagram, sem diferença de caixa", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  assert.ok(await inserirLead(b, lead({ canal: "instagram", instagram: "Loja.Teste" })));
  assert.equal(await inserirLead(b, lead({ canal: "instagram", instagram: "loja.teste" })), null);
});

test("inserirLead em conflito não aborta a transação em volta", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await b.transacao(async (q) => {
    const tx = { consultar: q };
    assert.ok(await inserirLead(tx, lead({ placeId: "p-1" })));
    assert.equal(await inserirLead(tx, lead({ placeId: "p-1" })), null);
    assert.ok(await inserirLead(tx, lead({ placeId: "p-2" })));
  });
  assert.equal((await listarLeads(b, { agente: "vendas" })).length, 2);
});

test("lerLead devolve camelCase, chave do telefone, padrões e datas como string ISO", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead({
    placeId: "p-1", telefone: "+5551999990001", nota: 4.7, avaliacoes: 31,
    abordadaEm: "2026-12-01T12:00:00-03:00", lembreteEm: "2026-12-04T12:00:00.000Z", followUpEm: "2026-12-05T12:00:00.000Z",
    exemploEm: "2026-12-03T12:00:00.000Z", printEm: "2026-12-02T12:00:00.000Z", ultimaDelaEm: "2026-12-06T12:00:00.000Z",
    audioEm: "2026-12-07T12:00:00.000Z",
  }));
  assert.equal(typeof id, "number");
  const l = await lerLead(b, id);
  assert.equal(l.id, id);
  assert.equal(l.placeId, "p-1");
  assert.equal(l.chaveTelefone, "5199990001");
  assert.equal(l.etapa, "fila");
  assert.equal(l.nota, 4.7);
  assert.equal(l.avaliacoes, 31);
  assert.equal(l.assumida, false);
  assert.equal(l.telefoneRepetido, false);
  assert.deepEqual(l.enviadasPelaIA, []);
  assert.equal(l.notas, "");
  assert.equal(l.aguardandoDono, null);
  for (const campo of ["abordadaEm", "lembreteEm", "followUpEm", "exemploEm", "printEm", "ultimaDelaEm", "audioEm", "criado", "atualizado"]) {
    assert.equal(typeof l[campo], "string", campo);
  }
  assert.equal(l.abordadaEm, "2026-12-01T15:00:00.000Z");
  assert.equal(await lerLead(b, 99999), null);
});

test("listarLeads filtra por agente, nicho, canal e etapas", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await inserirLead(b, lead({ nicho: "marmoraria" }));
  await inserirLead(b, lead({ nicho: "moveis", etapa: "abordada" }));
  await inserirLead(b, lead({ nicho: "moveis", canal: "instagram" }));
  await inserirLead(b, lead({ agente: "outro" }));
  assert.equal((await listarLeads(b, { agente: "vendas" })).length, 3);
  assert.equal((await listarLeads(b, { agente: "vendas", nicho: "moveis" })).length, 2);
  assert.equal((await listarLeads(b, { agente: "vendas", canal: "instagram" })).length, 1);
  assert.deepEqual((await listarLeads(b, { agente: "vendas", etapas: ["abordada"] })).map((l) => l.nicho), ["moveis"]);
});

test("mudarLead aplica a função portada e grava a etapa", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead({ etapa: "abordada" }));
  const l = await mudarLead(b, id, (x) => marcar(x, "respondeu", null, AGORA));
  assert.equal(l.etapa, "respondeu");
  assert.equal((await lerLead(b, id)).etapa, "respondeu");
});

test("mudarLead grava viu-exemplo com exemploEm em string, e o follow-up sai no dia seguinte", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead({ etapa: "respondeu" }));
  await mudarLead(b, id, (x) => marcar(x, "viu-exemplo", null, AGORA));
  const l = await lerLead(b, id);
  assert.equal(l.exemploEm, AGORA.toISOString());
  const amanha = new Date(AGORA.getTime() + DIA);
  assert.equal((await resumoDoAgente(b, "vendas", { agora: amanha, ritmo })).devidos.followUp, 1);
  assert.equal((await resumoDoAgente(b, "vendas", { agora: AGORA, ritmo })).devidos.followUp, 0);
});

test("mudarLead grava jsonb e só o que mudou", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead({ etapa: "respondeu", notas: "antes" }));
  const l = await mudarLead(b, id, (x) => {
    x.aguardandoDono = { tipo: "duvida", desde: AGORA.toISOString() };
    x.enviadasPelaIA.push({ hash: "h", versao: "oi" });
  });
  assert.deepEqual(l.aguardandoDono, { tipo: "duvida", desde: AGORA.toISOString() });
  const lido = await lerLead(b, id);
  assert.deepEqual(lido.enviadasPelaIA, [{ hash: "h", versao: "oi" }]);
  assert.equal(lido.notas, "antes");
  assert.equal(lido.etapa, "respondeu");
  await b.consultar("update prospeccao_leads set atualizado = '2026-01-01T00:00:00Z' where id = $1", [id]);
  const igual = await mudarLead(b, id, () => {});
  assert.equal(igual.atualizado, "2026-01-01T00:00:00.000Z");
  assert.equal((await lerLead(b, id)).atualizado, "2026-01-01T00:00:00.000Z");
});

test("mudarLead recusa campo desconhecido ou só de leitura", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead());
  await assert.rejects(mudarLead(b, id, (x) => { x.etapaa = "respondeu"; }), /desconhecido: etapaa/);
  await assert.rejects(mudarLead(b, id, (x) => { x.id = 7; }), /só de leitura: id/);
});

test("mudarLead que lança não grava nada", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead({ etapa: "abordada" }));
  await assert.rejects(mudarLead(b, id, (x) => { assumir(x); marcar(x, "entregue", null, AGORA); }), { code: "entrada-invalida" });
  const l = await lerLead(b, id);
  assert.equal(l.etapa, "abordada");
  assert.equal(l.assumida, false);
});

test("mudarLead de lead que não existe dá 404", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await assert.rejects(mudarLead(b, 99999, assumir), { status: 404 });
});

test("mudarLead roda dentro de uma transação já aberta", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead());
  await b.transacao((q) => mudarLead({ consultar: q }, id, assumir));
  assert.equal((await lerLead(b, id)).assumida, true);
});

test("jaVistos junta place_id, nome normalizado e tel:<chave> da instalação inteira", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await inserirLead(b, lead({ placeId: "p-1", nome: "  Loja   ALFA ", telefone: "+5551999990001" }));
  await inserirLead(b, lead({ agente: "outro", nome: "Loja Beta" }));
  const vistos = await jaVistos(b);
  assert.ok(vistos.has("p-1"));
  assert.ok(vistos.has("loja alfa"));
  assert.ok(vistos.has("loja beta"));
  assert.ok(vistos.has("tel:5199990001"));
  assert.equal(vistos.size, 4);
});

test("mensagensDoLead devolve as últimas em ordem, e paraLeitura adapta ao formato de etapas.mjs", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const id = await inserirLead(b, lead());
  await conversaCom(b, id, [
    { deMim: true, texto: "oi", ts: 1 },
    { deMim: false, texto: "olá", ts: 2 },
    { deMim: true, texto: "segue", ts: 3, servidor: { papel: "abertura", rodada: 7 } },
  ]);
  const ms = await mensagensDoLead(b, id, { ultimas: 2 });
  assert.deepEqual(ms, [
    { deMim: false, texto: "olá", ts: 2, servidor: null },
    { deMim: true, texto: "segue", ts: 3, servidor: { papel: "abertura", rodada: 7 } },
  ]);
  assert.equal((await mensagensDoLead(b, id)).length, 3);
  assert.deepEqual(ms.map(paraLeitura), [
    { de: "ela", texto: "olá", peloServidor: false },
    { de: "eu", texto: "segue", peloServidor: true },
  ]);
});

test("enviosDoAgente traz só o que saiu, com a data de SP em texto", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await envio(b, { tipo: "abertura", data: "2026-12-09" });
  await envio(b, { tipo: "lembrete", estado: "enviando", data: "2026-12-10" });
  await envio(b, { tipo: "abertura", estado: "na-fila", data: null });
  await envio(b, { tipo: "abertura", estado: "ensaio", data: "2026-12-10" });
  await envio(b, { tipo: "abertura", estado: "recusado", data: "2026-12-10" });
  await envio(b, { tipo: "abertura", canal: "instagram", data: "2026-12-10" });
  await envio(b, { agente: "outro", tipo: "abertura", data: "2026-12-10" });
  assert.deepEqual(await enviosDoAgente(b, "vendas", "whatsapp"), [{ data: "2026-12-09", tipo: "abertura" }, { data: "2026-12-10", tipo: "lembrete" }]);
});

test("resumoDoAgente conta colunas, teto do dia, devidos e aguardando você", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  // 2 em fila, 1 abordada há 4 dias, 1 viu-print com respostaDe gente, 1 com aguardandoDono; envio que conta ontem.
  await inserirLead(b, lead());
  await inserirLead(b, lead());
  await inserirLead(b, lead({ etapa: "abordada", abordadaEm: new Date(AGORA.getTime() - 4 * DIA).toISOString() }));
  await inserirLead(b, lead({ etapa: "viu-print", respostaDe: "gente" }));
  await inserirLead(b, lead({ etapa: "respondeu", aguardandoDono: { tipo: "duvida", desde: AGORA.toISOString() } }));
  await envio(b, { tipo: "abertura", data: "2026-12-09" });
  await envio(b, { tipo: "resposta", data: "2026-12-10" });
  await envio(b, { tipo: "abertura", data: "2026-12-10" });
  const r = await resumoDoAgente(b, "vendas", { agora: AGORA, ritmo });
  assert.deepEqual(r.porColuna, { fila: 2, abordado: 1, interessado: 2, cliente: 0, perdido: 0 });
  assert.equal(r.porEtapa.fila, 2);
  assert.equal(r.porEtapa["viu-print"], 1);
  assert.equal(r.porEtapa.entregue, 0);
  assert.equal(r.teto, 30);
  assert.equal(r.enviadasHoje, 1);
  assert.equal(r.filaDeEnvio, 0);
  assert.equal(r.devidos.lembrete, 1);
  assert.equal(r.devidos.followUp, 0);
  assert.equal(r.aguardandoVoce, 1);
  assert.equal(r.respostasEsperando, 0);
});

test("resumoDoAgente: sem envio antes de hoje vale o teto do primeiro dia", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await envio(b, { tipo: "abertura", data: "2026-12-10" });
  await envio(b, { tipo: "abertura", estado: "na-fila", data: null });
  const r = await resumoDoAgente(b, "vendas", { agora: AGORA, ritmo });
  assert.equal(r.teto, 20);
  assert.equal(r.enviadasHoje, 1);
  assert.equal(r.filaDeEnvio, 1);
});

test("aguardandoVoce conta todo lead com a marca, perdido inclusive (como o antigo)", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const marca = { tipo: "pix-entrada", desde: AGORA.toISOString() };
  await inserirLead(b, lead({ etapa: "negociando", aguardandoDono: marca }));
  await inserirLead(b, lead({ etapa: "perdido", motivoPerda: "sumiu", aguardandoDono: marca }));
  await inserirLead(b, lead({ etapa: "perdido", motivoPerda: "sumiu" }));
  assert.equal((await resumoDoAgente(b, "vendas", { agora: AGORA, ritmo })).aguardandoVoce, 2);
});

test("respostasEsperando conta conversas cuja última mensagem é dela, fora perdido e assumido", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const espera = await inserirLead(b, lead({ etapa: "abordada" }));
  const respondida = await inserirLead(b, lead({ etapa: "respondeu" }));
  const perdido = await inserirLead(b, lead({ etapa: "perdido", motivoPerda: "pediu para parar" }));
  const assumido = await inserirLead(b, lead({ etapa: "respondeu", assumida: true }));
  await conversaCom(b, espera, [{ deMim: true, texto: "oi" }, { deMim: false, texto: "quanto custa?" }]);
  await conversaCom(b, respondida, [{ deMim: false, texto: "oi" }, { deMim: true, texto: "olá" }]);
  await conversaCom(b, perdido, [{ deMim: true, texto: "oi" }, { deMim: false, texto: "para" }]);
  await conversaCom(b, assumido, [{ deMim: true, texto: "oi" }, { deMim: false, texto: "oi" }]);
  assert.equal((await resumoDoAgente(b, "vendas", { agora: AGORA, ritmo })).respostasEsperando, 1);
});

test("só um pedido na fila ou rodando por agente: o segundo insert simultâneo dá 23505", { skip: semBanco }, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const pedir = () => b.consultar("insert into prospeccao_rodadas (agente, pessoa, tipo, estado, pedido) values ('vendas', 'dono', 'pedido', 'na-fila', 'x')");
  const r = await Promise.allSettled([pedir(), pedir()]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(r.find((x) => x.status === "rejected").reason.code, "23505");
  await b.consultar("update prospeccao_rodadas set estado = 'pronta'");
  await pedir();
  await b.consultar("insert into prospeccao_rodadas (agente, pessoa, tipo, estado) values ('vendas', 'dono', 'respostas', 'na-fila')");
  await b.consultar("insert into prospeccao_rodadas (agente, pessoa, tipo, estado, pedido) values ('outro', 'dono', 'pedido', 'rodando', 'x')");
});
