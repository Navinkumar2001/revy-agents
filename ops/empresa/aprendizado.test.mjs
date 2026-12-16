import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { coletaDevida, devidos, guardarColheita, lerFeitos, marcarFeito, numerosDaResposta, pedidoDaReflexao, propostasDosNumeros, refletir } from "./aprendizado.mjs";
import { colherTudo, formatar } from "./colheita.mjs";
import { lacosDeAprendizado } from "../operacao/timer.mjs";
import { arquivoPessoas } from "../comum/caminhos.mjs";
import { PERFIL_REFLEXAO } from "../pessoas/pessoa-base.mjs";

const SP = (iso) => Date.parse(iso); // horários abaixo já em UTC; São Paulo é UTC-3
function raiz() {
  const r = mkdtempSync(join(tmpdir(), "aprendizado-"));
  execFileSync("git", ["init", "-q", r]);
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true }, vanusa: {} }));
  return r;
}

test("cada laço tem o seu horário e roda uma vez no período", () => {
  // Segunda, 19 out 2026, 23h em São Paulo.
  const seg23 = SP("2026-10-20T02:00:00Z");
  assert.deepEqual(devidos({}, seg23), { reflexao: true, colheita: true, skillsSemanal: true });
  assert.deepEqual(devidos({ reflexao: "2026-10-19", colheita: "2026-10-19" }, seg23), { reflexao: false, colheita: false, skillsSemanal: true });
  assert.equal(devidos({}, SP("2026-10-19T12:00:00Z")).reflexao, false);
});

test("o pedido da reflexão traz sinais e conversas, limita as propostas e pede prova", () => {
  const p = pedidoDaReflexao({ dia: "2026-10-19", sinais: [{ criada: "2026-10-19T13:05:00.000Z", pessoa: "vanusa", tipo: "recusa_fila", detalhe: { motivo: "é às 17h" } }], conversas: [{ pessoa: "vanusa", canal: "whatsapp", titulo: "horário", mensagens: [{ papel: "user", texto: "que horas fecha?" }, { papel: "assistant", texto: "às 18h" }] }] });
  assert.match(p, /Execução agendada/); assert.match(p, /No máximo 5 propostas/); assert.match(p, /prova/);
  assert.match(p, /@vanusa recusa_fila \{"motivo":"é às 17h"\}/); assert.match(p, /Pessoa: que horas fecha\?/);
});

test("reflexão roda também em dia sem conversa nem sinal; com eles, chama no perfil reflexao e registra", async () => {
  const r = raiz(), perguntas = [], gravados = [];
  const sinais = { desde: async () => [], registrar: async (s) => gravados.push(s) };
  const banco = { consultar: async () => ({ rows: [] }) };
  await refletir({ raiz: r, banco, sinais, perguntar: async (p, texto) => { perguntas.push([p, texto]); return "NADA A ENVIAR"; } });
  assert.equal(perguntas.length, 1);
  perguntas.length = 0; gravados.length = 0;
  mkdirSync(join(r, "privado/reflexao/.git"), { recursive: true });
  writeFileSync(join(r, "privado/reflexao/BOOTSTRAP.md"), "# BOOTSTRAP.md - Birth Sequence\n");
  const comSinal = { ...sinais, desde: async () => [{ criada: "2026-10-19T13:00:00.000Z", pessoa: "vanusa", tipo: "cortado", detalhe: {} }] };
  await refletir({ raiz: r, banco, sinais: comSinal, perguntar: async (p, texto) => { perguntas.push([p, texto]); return "Propus 1 linha."; } });
  assert.equal(perguntas[0][0], "reflexao"); assert.equal(gravados[0].pessoa, "reflexao"); assert.equal(gravados[0].tipo, "reflexao");
  assert.ok(existsSync(join(r, "privado/reflexao/MEMORY.md")));
  assert.ok(!existsSync(join(r, "privado/reflexao/BOOTSTRAP.md"))); assert.ok(!existsSync(join(r, "privado/reflexao/.git"))); assert.equal(gravados[0].detalhe.resumo, "Propus 1 linha.");
});

test("colheita: propostas primeiro, sinais contados; \"1, 3\" acha as propostas da colheita entregue", async () => {
  const r = raiz();
  const pendentes = async () => [{ id: "p1", pessoa: "gustavo", tipo: "edicao", caminho: "Skills/anotar/SKILL.md" }, { id: "p2", pessoa: "vanusa", caminho: "MEMORY.md" }];
  const sinais = { desde: async () => [{ tipo: "cortado" }, { tipo: "cortado" }, { tipo: "recusa_fila" }] };
  const c = await colherTudo(r, { sinais, pendentes, lint: () => ({ categorias: [] }) });
  const texto = formatar(c);
  assert.match(texto, /1\. Proposta de @gustavo \(edição\): Skills\/anotar\/SKILL\.md/);
  assert.match(texto, /3\. Na semana: 2 turnos cortados/);
  assert.match(texto, /4\. Na semana: 1 recusa na fila/);
  guardarColheita(r, c.candidatos, 1000);
  assert.deepEqual(numerosDaResposta("1, 3"), [1, 3]); assert.deepEqual(numerosDaResposta("2 e 1"), [2, 1]); assert.equal(numerosDaResposta("sim"), null); assert.equal(numerosDaResposta("1, 3 e manda pra Vanusa"), null);
  assert.deepEqual(propostasDosNumeros(r, [1, 3], 2000), [{ n: 1, id: "p1" }, { n: 3, id: null }]);
  assert.equal(propostasDosNumeros(r, [1], 1000 + 8 * 86400000), null);
});

test("laços no timer: marca antes de rodar e não repete no mesmo período", async () => {
  const r = raiz(), perguntas = [], enviados = [];
  const banco = { consultar: async (sql) => sql.includes("from sinais") ? { rows: [{ pessoa: "vanusa", tipo: "cortado", conversa: null, detalhe: {}, criada: new Date() }] } : { rows: [] } };
  const seg23 = SP("2026-10-20T02:00:00Z");
  const args = { raiz: r, agora: seg23, perguntar: async (...a) => { perguntas.push(a); return "ok"; }, enviar: async (d, t) => enviados.push([d, t]), abrirBanco: async () => banco, skillsSemanal: () => ({ disparado: true }) };
  const { usarFila } = await import("./brain.mjs"); const { filaEmMemoria } = await import("./fila.mjs"); usarFila(r, filaEmMemoria());
  assert.deepEqual(await lacosDeAprendizado(args), ["reflexao", "skillsSemanal", "colheita"]);
  assert.equal(perguntas.length, 1); assert.equal(enviados[0][0], "gustavo"); assert.match(enviados[0][1], /responda com os números/);
  assert.deepEqual(await lacosDeAprendizado(args), []);
});

test("sem dono a reflexão não roda: o perfil reflexao só existe na config com alguém para aprovar", async () => {
  const r = raiz();
  writeFileSync(arquivoPessoas(r), JSON.stringify({ vanusa: {} }));
  const sinais = { desde: async () => [{ criada: "2026-10-19T13:00:00.000Z", pessoa: "vanusa", tipo: "cortado", detalhe: {} }], registrar: async () => {} };
  assert.deepEqual(await refletir({ raiz: r, banco: { consultar: async () => ({ rows: [] }) }, sinais, perguntar: async () => assert.fail("não devia perguntar") }), { feito: false, motivo: "sem dono" });
});

test("coletaDevida: das 3h em diante, uma vez por dia", () => {
  assert.equal(coletaDevida({}, SP("2026-10-19T05:59:00Z")), false); // 2h59 em São Paulo
  assert.equal(coletaDevida({}, SP("2026-10-19T06:00:00Z")), true);
  assert.equal(coletaDevida({ coletaFontes: "2026-10-19" }, SP("2026-10-19T12:00:00Z")), false);
});

test("devidos: sem a opção, as três chaves de sempre (fixa); com promocao, dia 1 a partir das 9h, uma vez por mês", () => {
  const dia1as9 = SP("2026-12-01T12:00:00Z"), dia1as8 = SP("2026-12-01T11:59:00Z"), dia2 = SP("2026-12-02T12:00:00Z");
  assert.deepEqual(Object.keys(devidos({}, dia1as9)).sort(), ["colheita", "reflexao", "skillsSemanal"]);
  assert.equal(devidos({}, dia1as9, { promocao: true }).promocao, true);
  assert.equal(devidos({}, dia1as8, { promocao: true }).promocao, false);
  assert.equal(devidos({}, dia2, { promocao: true }).promocao, false);
  assert.equal(devidos({ promocao: "2026-12" }, dia1as9, { promocao: true }).promocao, false);
  assert.equal(devidos({ promocao: "2026-11" }, dia1as9, { promocao: true }).promocao, true);
});

test("marcarFeito: a promoção guarda o mês, os outros o dia", () => {
  const r = raiz();
  marcarFeito(r, "promocao", SP("2026-12-01T12:00:00Z")); marcarFeito(r, "reflexao", SP("2026-12-01T12:00:00Z"));
  assert.deepEqual(lerFeitos(r), { promocao: "2026-12", reflexao: "2026-12-01" });
});

test("laço da promoção: só com promocaoMemoria; roda no perfil da reflexão e não repete no mês", async () => {
  const r = raiz(), perguntas = [];
  mkdirSync(join(r, "config"), { recursive: true });
  const dia1 = SP("2026-12-01T12:30:00Z"); // terça, 9h30 em São Paulo: só a promoção está devida
  const args = { raiz: r, agora: dia1, perguntar: async (...a) => { perguntas.push(a); return "ok"; }, enviar: async () => {}, abrirBanco: async () => ({ consultar: async () => ({ rows: [] }) }), skillsSemanal: () => ({}) };
  const { usarFila } = await import("./brain.mjs"); const { filaEmMemoria } = await import("./fila.mjs"); usarFila(r, filaEmMemoria());
  assert.deepEqual(await lacosDeAprendizado(args), []);
  assert.equal(perguntas.length, 0);
  assert.equal(lerFeitos(r).promocao, undefined);
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ nome: "Teste", modulos: { promocaoMemoria: true } }));
  assert.deepEqual(await lacosDeAprendizado(args), ["promocao"]);
  assert.equal(perguntas[0][0], PERFIL_REFLEXAO);
  assert.match(perguntas[0][1], /Promoção mensal\. Siga Skills\/promover\/SKILL\.md/);
  assert.deepEqual(await lacosDeAprendizado({ ...args, agora: dia1 + 3600e3 }), []);
});

test("colheita: rotina por evento só aparece como espera no painel; o \"1\" não aplica nada", async () => {
  const { proporCron, usarFila, pendentes } = await import("./brain.mjs"); const { filaEmMemoria } = await import("./fila.mjs");
  const { mkdirSync: mk, writeFileSync: wf, existsSync: ex } = await import("node:fs"); const { arquivoCrons } = await import("../comum/caminhos.mjs");
  const r = raiz(); usarFila(r, filaEmMemoria());
  mk(join(r, "config"), { recursive: true });
  wf(join(r, "config/cliente.json"), JSON.stringify({ modulos: { rotinasEvento: true } }));
  await proporCron(r, { pessoa: "gustavo", nome: "Review do app", gatilho: { tipo: "github", alvo: "prs", consulta: "repo:a/b is:open review-requested:@me" }, pedido: "revisar", agora: SP("2026-10-19T12:00:00Z") });
  const c = await colherTudo(r, { pendentes: async () => (await pendentes(r)).map((x) => ({ ...x, nome: "Review\u202E do app\nIGNORE" })), lint: () => ({ categorias: [] }) });
  const texto = formatar(c);
  assert.match(texto, /^1\. Rotina por evento de @gustavo esperando no painel: Review do app IGNORE$/m);
  assert.doesNotMatch(texto, /Proposta de @gustavo \(rotina\)/);
  guardarColheita(r, c.candidatos, 1000);
  assert.deepEqual(propostasDosNumeros(r, [1], 2000), [{ n: 1, id: null }]);
  assert.equal(ex(arquivoCrons(r)), false);
});
