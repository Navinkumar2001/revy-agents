import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { avisar } from "./avisos.mjs";
import { esperarDono } from "./etapas.mjs";
import { registrarEvento } from "./eventos.mjs";
import { inserirLead, mudarLead } from "./leads.mjs";
import { salvarNicho } from "./nichos.mjs";
import { criarPendencia } from "./pendencias.mjs";
import { LIMITE, janela, trabalhoDoAgente } from "./trabalho.mjs";

const comBanco = { skip: semBanco };
const AGORA = new Date("2026-12-16T18:00:00Z"); // quarta, 15h em SP
const H = 3_600_000;
const antes = (h) => new Date(AGORA.getTime() - h * H);
let n = 0;
const novoLead = (b, extra = {}) => { n += 1; return inserirLead(b, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: `Loja Exemplo ${n}`, telefone: `+55519999900${String(n).padStart(2, "0")}`, ...extra }); };
const enviado = (b, lead, tipo, em) => b.consultar(
  "insert into prospeccao_envios (agente, canal, lead, tipo, estado, data, enviado_em, texto) values ('vendas', 'whatsapp', $1, $2, 'enviado', $3, $4, 'Oi')",
  [lead, tipo, em.toISOString().slice(0, 10), em]);
async function conversa(b, lead, mensagens) {
  const { rows: [c] } = await b.consultar("insert into prospeccao_conversas (agente, jid, lead) values ('vendas', $1, $2) returning id", [`j${++n}@s.whatsapp.net`, lead]);
  for (const [i, m] of mensagens.entries()) {
    await b.consultar("insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts) values ($1, $2, $3, $4, $5)", [c.id, `m${n}-${i}`, m.deMim ?? false, m.texto, m.em.getTime()]);
  }
}

test("janela: hoje e os dias antes, em SP; fora de 1 a 7 vira o padrão ou o teto", () => {
  assert.deepEqual(janela(AGORA, 2), { dias: 2, inicio: "2026-12-15", desde: new Date("2026-12-15T03:00:00Z"), hoje: "2026-12-16" });
  assert.equal(janela(AGORA, 30).dias, 7);
  assert.equal(janela(AGORA, 0).dias, 1);
  assert.equal(janela(new Date("2026-12-16T02:00:00Z"), 1).hoje, "2026-12-15", "23h de SP ainda é ontem");
});

test("trabalho: envios, respostas dela, etapa, recusa, fila parada, busca e aviso, por dia, sem telefone", comBanco, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  await salvarNicho(b, { agente: "vendas", nicho: { slug: "marmoraria", nome: "Marmoraria", canal: "whatsapp", buscas: ["marmoraria"], cidades: [{ nome: "Canoas", lat: -29.9, lon: -51.1 }], entra: ["m[áa]rmor"], corta: [] }, estado: "ativo" });
  const a = await novoLead(b), c = await novoLead(b), velho = await novoLead(b);
  await enviado(b, a, "abertura", antes(5));
  await enviado(b, c, "abertura", antes(4.9));
  await enviado(b, a, "resposta", antes(3));
  await enviado(b, velho, "abertura", antes(24 * 3)); // fora da janela de 2 dias
  await enviado(b, c, "abertura", antes(20)); // ontem
  await conversa(b, a, [{ texto: "Oi!\nQuero saber   mais sobre o site, quanto custa para uma loja como a minha? Tenho pressa", em: antes(4) }, { texto: "Alô?", em: antes(3.99) }]);
  // Conversa sem lead (contato pessoal no número): nunca aparece.
  await conversa(b, null, [{ texto: "Mensagem pessoal", em: antes(2) }]);
  await mudarLead(b, a, (l) => { l.etapa = "negociando"; });
  await mudarLead(b, c, (l) => { l.etapa = "abordada"; }); // calada: já aparece como abertura
  await mudarLead(b, a, (l) => { esperarDono(l, "interesse", AGORA, "fechar"); });
  await avisar(b, { agente: "vendas", lead: a, tipo: "esperando", agora: antes(1) });
  await avisar(b, { agente: "vendas", lead: a, tipo: "respondeu", agora: antes(1) }); // já vem pela mensagem
  await registrarEvento(b, { agente: "vendas", lead: c, tipo: "recusado", dados: { tipo: "lembrete", motivo: "etapa: lembrete é um só" } });
  for (let i = 0; i < 3; i++) await registrarEvento(b, { agente: "vendas", tipo: "parado", dados: { motivo: "horario", ate: "2026-12-17T12:00:00.000Z" }, unico: ["motivo", "ate"] });
  await b.consultar(`insert into prospeccao_buscas (agente, nicho, cidades, estado, contagens, criada, inicio, fim)
    values ('vendas', 'marmoraria', '[{"nome":"Canoas"},{"nome":"Esteio"}]', 'pronta', '{"lidas": 120, "entraram": 14}', $1, $1, $2)`, [antes(8), antes(7)]);
  // Os eventos nascem com o now() do banco: a hora vai para dentro do dia do teste.
  for (const [tipo, h] of [["etapa", 2.5], ["recusado", 2], ["parado", 1.5]]) await b.consultar("update prospeccao_eventos set em = $2 where agente = 'vendas' and tipo = $1", [tipo, antes(h)]);
  const p = await criarPendencia(b, { agente: "vendas", tipo: "envio", dados: { envio: 1, tipo: "abertura", texto: "Oi", lead: c, nomeExibicao: "Loja Exemplo" } });
  await b.consultar("update prospeccao_pendencias set criada = $2 where id = $1", [p, antes(0.5)]);
  // Outro agente não entra.
  await b.consultar("insert into prospeccao_eventos (agente, tipo, dados) values ('outro', 'parado', '{\"motivo\":\"teto\"}')");

  const r = await trabalhoDoAgente(b, { agente: "vendas", agora: AGORA, dias: 2 });
  assert.equal(r.hoje, "2026-12-16");
  assert.deepEqual(r.dias.map((d) => d.data), ["2026-12-15", "2026-12-16"]);
  const [ontem, hoje] = r.dias;
  assert.deepEqual(ontem.eventos.map((e) => [e.tipo, e.envio]), [["enviado", "abertura"]]);
  assert.deepEqual(ontem.resumo.aberturas, 1);
  const tipos = hoje.eventos.map((e) => e.tipo + (e.envio ? `:${e.envio}` : "") + (e.fase ? `:${e.fase}` : ""));
  assert.deepEqual(tipos, ["busca:comecou", "busca:pronta", "enviado:abertura", "enviado:abertura", "respondeu", "enviado:resposta", "etapa", "recusado:lembrete", "parado", "aviso", "ensaio:abertura"]);
  const em = (tipo) => hoje.eventos.filter((e) => e.tipo === tipo);
  assert.deepEqual(em("busca").map((e) => [e.fase, e.nicho, e.cidades ?? e.entraram]), [["comecou", "Marmoraria", 2], ["pronta", "Marmoraria", 14]]);
  const [resp] = em("respondeu");
  assert.equal(resp.quantas, 2, "duas mensagens seguidas viram uma linha");
  assert.equal(resp.previa.length, 70);
  assert.match(resp.previa, /^Oi! Quero saber mais sobre o site/);
  assert.deepEqual(resp.lead, { id: a, nome: "Loja Exemplo 1" });
  assert.deepEqual(em("etapa").map((e) => [e.lead.id, e.para, e.rotulo]), [[a, "negociando", "negociando"]]);
  assert.equal(em("parado").length, 1, "a mesma parada vira um evento só");
  assert.deepEqual(em("recusado").map((e) => [e.envio, e.motivo]), [["lembrete", "lembrete é um só"]]);
  assert.deepEqual(em("aviso").map((e) => [e.aviso, e.texto, e.motivo]), [["esperando", "Loja Exemplo 1 está esperando você.", "quer fechar"]]);
  assert.deepEqual(em("ensaio").map((e) => [e.envio, e.lead.id]), [["abertura", c]]);
  assert.deepEqual(hoje.resumo, { data: "2026-12-16", aberturas: 2, lembretes: 0, respostas: 1, responderam: 1, passaram: 1, naoSairam: 1 });
  const json = JSON.stringify(r);
  assert.ok(!json.includes("99999"), "sem telefone");
  assert.ok(!json.includes("pessoal"), "sem conversa fora dos leads");
  // ordem: do mais velho ao mais novo
  const horas = hoje.eventos.map((e) => Date.parse(e.em));
  assert.deepEqual(horas, [...horas].sort((x, y) => x - y));
});

test("trabalho: dia vazio vem com resumo zerado; a lista é limitada aos mais novos", comBanco, async (t) => {
  const b = await bancoDeTeste(t, { migrado: true });
  const vazio = await trabalhoDoAgente(b, { agente: "vendas", agora: AGORA, dias: 1 });
  assert.deepEqual(vazio.dias, [{ data: "2026-12-16", eventos: [], resumo: { data: "2026-12-16", aberturas: 0, lembretes: 0, respostas: 0, responderam: 0, passaram: 0, naoSairam: 0 } }]);
  await b.consultar(`insert into prospeccao_eventos (agente, tipo, dados, em)
    select 'vendas', 'parado', jsonb_build_object('motivo', 'teto', 'ate', '2026-12-17T12:00:00Z'), $1::timestamptz + make_interval(secs => g) from generate_series(1, $2) g`, [antes(5), LIMITE + 20]);
  const r = await trabalhoDoAgente(b, { agente: "vendas", agora: AGORA, dias: 1 });
  assert.equal(r.dias[0].eventos.length, LIMITE);
});
