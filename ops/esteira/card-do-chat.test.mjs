// O card que nasce numa conversa do chat do Desenvolvedor: a ligação com ela, a espera pela vaga, a ordem da fila e os fatos.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cardDaConversa, cardsDaOrigem, eventos } from "./cards.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";
import { NADA, S, SPEC, ate, comBanco, fala, montar, nunca, portao } from "../testes/esteira-de-teste.mjs";

const fatos = async (banco, c) => (await eventos(banco, c.numero)).filter((e) => e.tipo === "fato").map((e) => e.dados);
const decisoes = (nivel = "normal") => `# D\n\n<!-- esteira ${JSON.stringify({ tipo: "feature", tamanho: "medio", tela: false, checagem: "npm test", preparo: "", nivel })} -->\n`;
// O Grill de cada card só acaba quando o teste manda.
function comGrillPreso(t, banco, extra = {}) {
  const presos = new Map(), comecaram = [];
  const m = montar(t, banco, { etapas: { produto: false, design: false }, ciclo: { alcancaRepo: async (slug) => ({ ok: true, slug, permissao: "WRITE", arquivado: false }) }, ...extra, rodar: {
    grill: async (o) => { comecaram.push(o.card.numero); const p = portao(); presos.set(o.card.numero, p); await p.p; writeFileSync(join(pastaDeTrabalho(m.raiz, o.card.numero), "decisoes.md"), decisoes()); writeFileSync(join(pastaDeTrabalho(m.raiz, o.card.numero), "spec.md"), SPEC); return fala("ok"); }, dev: nunca, ...extra.rodar } });
  mkdirSync(join(m.raiz, "Projects", "x"), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: acme/x\nChecagem: `npm test`\nPreparo: ``\n");
  m.criar = (pedido, mais = {}) => m.esteira.criarCard({ pessoa: "ana", agente: "dev", repo: "acme/x", pedido, ...mais });
  m.comecaram = comecaram;
  m.soltar = (n) => presos.get(n).abrir();
  return m;
}

comBanco("três pedidos do chat viram três cards na hora: o primeiro começa e os outros esperam a vaga, em ordem", async (t, banco) => {
  const m = comGrillPreso(t, banco), origem = S(1);
  const cs = []; for (const p of ["arruma o login", "troca o botão", "sobe a versão"]) cs.push(await m.criar(p, { origem }));
  assert.deepEqual((await cardsDaOrigem(banco, origem, { pessoa: "ana" })).map((c) => c.numero), cs.map((c) => c.numero));
  assert.equal(new Set(cs.map((c) => c.conversa)).size, 3, "cada card com a conversa, a sessão e a worktree dele");
  assert.equal((await cardDaConversa(banco, cs[1].conversa)).numero, cs[1].numero, "abre como hoje, pela conversa dele");
  for (const [i, c] of cs.entries()) { await ate(() => m.comecaram.includes(c.numero)); assert.deepEqual(m.comecaram, cs.slice(0, i + 1).map((x) => x.numero)); m.soltar(c.numero); }
  await ate(async () => (await m.ler(cs[2])).estado === "spec-para-aprovar");
});

comBanco("a vaga que libera enquanto a fila é lida é do segundo pedido, não do terceiro", async (t, banco) => {
  // A leitura do terceiro card demora: a vaga do primeiro libera no meio dela.
  let lento = null;
  const devagar = new Proxy(banco, { get: (b, k) => (k !== "consultar" ? b[k] : async (sql, v) => { if (lento && /^\s*select/i.test(sql) && v?.[0] === lento) await new Promise((r) => setTimeout(r, 300)); return b.consultar(sql, v); }) });
  const m = comGrillPreso(t, devagar), cs = []; for (const p of ["um", "dois", "três"]) cs.push(await m.criar(p, { origem: S(1) }));
  await ate(() => m.comecaram.length === 1);
  lento = cs[2].numero; m.soltar(cs[0].numero);
  await ate(() => m.comecaram.length === 2);
  assert.deepEqual(m.comecaram, [cs[0].numero, cs[1].numero]);
  lento = null; m.soltar(cs[1].numero); await ate(() => m.comecaram.length === 3); m.soltar(cs[2].numero);
  await ate(async () => (await m.ler(cs[2])).estado === "spec-para-aprovar");
});

comBanco("sem origem, o segundo pedido com o dono ocupado segue recusado com 409, sem card solto", async (t, banco) => {
  const m = comGrillPreso(t, banco);
  const a = await m.criar("arruma o login");
  await assert.rejects(m.criar("troca o botão"), (e) => e.status === 409);
  assert.equal((await banco.consultar("select count(*)::int as n from esteira_cards")).rows[0].n, 1);
  assert.equal(a.origem, null);
  await assert.rejects(m.criar("x", { origem: "torto" }), (e) => e.status === 400);
  await assert.rejects(m.criar("x", { origem: S(1), nivel: "voando" }), (e) => e.status === 400);
  await m.esteira.parar(a.numero);
});

comBanco("o card do chat que esperava a vaga volta depois do reinício, sem começar duas vezes", async (t, banco) => {
  const m = comGrillPreso(t, banco), a = await m.criar("arruma o login", { origem: S(1) }), b = await m.criar("troca o botão", { origem: S(1) });
  await ate(() => m.comecaram.length === 1);
  const novo = comGrillPreso(t, banco, { raiz: m.raiz });
  await novo.esteira.recuperar();
  await ate(() => novo.comecaram.length === 1);
  assert.deepEqual(novo.comecaram, [a.numero]);
  novo.soltar(a.numero);
  await ate(() => novo.comecaram.length === 2);
  assert.deepEqual(novo.comecaram, [a.numero, b.numero]);
  novo.soltar(b.numero);
  await novo.esteira.ocioso();
});

comBanco("o modo que o dono pediu fica no card e o Grill não o troca; o plano pronto é um fato", async (t, banco) => {
  const m = comGrillPreso(t, banco), c = await m.criar("arruma o login", { origem: S(1), nivel: "cuidadosa" });
  await ate(() => m.comecaram.length === 1); m.soltar(c.numero);
  await ate(async () => (await m.ler(c)).estado === "spec-para-aprovar");
  assert.equal((await m.ler(c)).nivel, "cuidadosa");
  assert.deepEqual((await fatos(banco, c)).map((f) => f.estado), ["spec-para-aprovar"]);
});

comBanco("fatos: a PR pronta fica gravada uma vez, só no card do chat; devolvida pela revisão não vira fato", async (t, banco) => {
  let voltas = 0;
  const m = montar(t, banco, { etapas: { qa: false, seguranca: false }, rodar: { review: () => fala(voltas++ ? NADA : "## Findings\n- R1 [blocking] src/a.mjs:1 — quebra\n") } });
  const doChat = await m.card(), daTela = await m.card();
  await banco.consultar("update esteira_cards set origem = $2 where numero = $1", [doChat.numero, S(1)]);
  for (let i = 0; i < 8; i++) await m.rodada(Date.now() + i * 70_000);
  assert.deepEqual([(await m.ler(doChat)).estado, (await m.ler(daTela)).estado], ["pr-pronta", "pr-pronta"]);
  assert.ok((await m.tipos(doChat, "volta")).length >= 1, "a revisão devolveu uma vez");
  assert.deepEqual(await fatos(banco, doChat), [{ estado: "pr-pronta", motivo: null, pr: "https://github.com/acme/x/pull/1" }]);
  assert.deepEqual(await fatos(banco, daTela), []);
  await m.esteira.recuperar(); await m.rodada();
  assert.equal((await fatos(banco, doChat)).length, 1, "o reinício não repete");
});

comBanco("fatos: parar não é fato, travar é", async (t, banco) => {
  const m = montar(t, banco, { rodar: { dev: nunca } }), c = await m.card();
  await banco.consultar("update esteira_cards set origem = $2 where numero = $1", [c.numero, S(1)]);
  m.esteira.tique(); await ate(() => m.chamadas.length === 1);
  await m.esteira.parar(c.numero);
  assert.deepEqual(await fatos(banco, c), []);
  const outro = montar(t, banco, { raiz: m.raiz, rodar: { dev: () => { throw new Error("caiu"); } } });
  await outro.esteira.retomar({ numero: c.numero }); await outro.rodada();
  assert.equal((await m.ler(c)).estado, "travou");
  const [f, ...resto] = await fatos(banco, c);
  assert.equal(f.estado, "travou"); assert.match(f.motivo, /caiu/); assert.deepEqual(resto, []);
});

comBanco("reordenar: primeira, última e antes de outro; quem já roda ou terminou dá 409", async (t, banco) => {
  const m = montar(t, banco, { freios: { processos: 1 }, rodar: { dev: nunca } });
  const [a, b, c, d] = [await m.card(), await m.card(), await m.card(), await m.card()];
  const fila = async () => (await banco.consultar("select numero from esteira_cards where estado = 'na-fila' order by coalesce(ordem, numero), numero")).rows.map((r) => Number(r.numero));
  await m.esteira.reordenar({ numero: c.numero, lugar: "primeira" });
  assert.deepEqual(await fila(), [c, a, b, d].map((x) => x.numero));
  await m.esteira.reordenar({ numero: a.numero, lugar: "ultima" });
  await m.esteira.reordenar({ numero: d.numero, lugar: { antesDe: b.numero } });
  assert.deepEqual(await fila(), [c, d, b, a].map((x) => x.numero));
  for (const lugar of [null, "meio", { antesDe: 9999 }, { antesDe: a.numero }]) await assert.rejects(m.esteira.reordenar({ numero: a.numero, lugar }), (e) => e.status === 400);
  m.esteira.tique(); await ate(() => m.chamadas.length === 1);
  assert.equal(m.chamadas[0].card.numero, c.numero, "a fila anda na ordem nova");
  await assert.rejects(m.esteira.reordenar({ numero: c.numero, lugar: "ultima" }), (e) => e.status === 409);
  await assert.rejects(m.esteira.reordenar({ numero: 9999, lugar: "ultima" }), (e) => e.status === 404);
  await m.esteira.parar(c.numero);
});

comBanco("card do chat: só a aprovação ou o modo rápido escolhido na tela abrem o Dev; o card da tela não muda", async (t, banco) => {
  const m = montar(t, banco, { rodar: { dev: nunca, grill: nunca, produto: nunca } });
  const doChat = async (campos = {}) => { const c = await m.card(); await banco.consultar("update esteira_cards set exige_plano = true, estado = $2, etapa = $3 where numero = $1", [c.numero, campos.estado ?? "spec-para-aprovar", campos.etapa ?? "aprovacao"]); return c; };
  const a = await doChat();
  await m.esteira.trocarNivel({ numero: a.numero, nivel: "cuidadosa" });
  assert.equal((await m.ler(a)).exigePlano, true);
  await m.esteira.trocarNivel({ numero: a.numero, nivel: "rapida" });
  assert.equal((await m.ler(a)).exigePlano, false);
  await m.esteira.trocarNivel({ numero: a.numero, nivel: "normal" });
  assert.equal((await m.ler(a)).exigePlano, true, "voltou atrás: espera de novo");
  await m.esteira.aprovar(a.numero);
  assert.deepEqual([(await m.ler(a)).exigePlano, (await m.ler(a)).estado], [false, "na-fila"]);
  await m.esteira.trocarNivel({ numero: a.numero, nivel: "cuidadosa" });
  assert.equal((await m.ler(a)).exigePlano, false, "aprovado segue aprovado");
  // Retomar uma tarefa que nunca teve o plano aprovado também não abre o Dev.
  const b = await doChat({ estado: "travou", etapa: "dev" });
  await m.esteira.retomar({ numero: b.numero });
  await m.esteira.cancelar(a.numero);
  await m.esteira.tique(new Date());
  await ate(async () => (await m.ler(b)).estado === "spec-para-aprovar");
  const daTela = await m.card();
  await m.esteira.trocarNivel({ numero: daTela.numero, nivel: "rapida" });
  assert.equal((await m.ler(daTela)).exigePlano, null);
  assert.ok(!m.chamadas.some((x) => x.card.numero === b.numero && x.etapa === "dev"));
  await m.esteira.parar(daTela.numero).catch(() => {});
});
