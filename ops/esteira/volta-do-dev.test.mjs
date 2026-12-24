// A volta do Dev depois que ele fecha: o que a checagem prova ao QA, o reinício do painel no meio dela e a entrega que não mudou nada.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evento, eventos } from "./cards.mjs";
import { achado, ate, comBanco, fala, montar, nunca, SPEC } from "../testes/esteira-de-teste.mjs";
import { passouNaChecagem } from "./esteira.mjs";

const verde = (extra = {}) => ({ ok: true, saida: "ok", assinatura: "", ...extra });
const SO_QA = { qa: true, review: false, seguranca: false }, SO_DEV = { qa: false, review: false, seguranca: false };
const doQa = (m) => m.chamadas.filter((c) => c.etapa === "qa").map((c) => c.texto);

comBanco("QA: recebe o comando que a checagem rodou neste commit e quantos testes ela pulou", async (t, banco) => {
  const m = montar(t, banco, { etapas: SO_QA, checar: () => verde({ pulados: 5 }) });
  const c = await m.card();
  await m.rodada();
  assert.equal((await m.ler(c)).estado, "pr-pronta");
  assert.equal((await m.tipos(c, "checagem"))[0].pulados, 5);
  assert.match(doQa(m)[0], /neste mesmo commit, e nenhum falhou, mas 5 foram pulados:\n`npm test`/);
});

comBanco("o banco de teste vai igual à checagem, à repetição e à rodada na branch padrão, e não fica no diário do card", async (t, banco) => {
  const wt = mkdtempSync(join(tmpdir(), "volta-")), url = "postgres://t:senhadoteste@127.0.0.1:1/brain_teste", recebeu = [];
  t.after(() => rmSync(wt, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  spawnSync("git", ["init", "-q"], { cwd: wt }); writeFileSync(join(wt, "a.test.mjs"), "process.env.BRAIN_DB_URL_TESTE;\n"); spawnSync("git", ["add", "-A"], { cwd: wt });
  const cai = "test at a.test.mjs:1:1\n✖ x (1ms)\nℹ fail 1\n";
  const m = montar(t, banco, { etapas: SO_DEV, env: { BRAIN_DB_URL_TESTE: url }, ciclo: { estadoDe: () => ({ worktree: wt }) },
    detectar: () => ({ checagem: "node --test a.test.mjs", preparo: "" }),
    checagem: { rodarChecagem: async (o) => { recebeu.push(o.banco); return { ok: false, saida: cai, assinatura: "f", fase: "checagem" }; } },
    base: { rodarNaBase: async ({ rodar }) => rodar({}) } });
  const c = await m.card();
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: acme/x\n");
  await m.rodada();
  assert.deepEqual(recebeu, [url, url, url]);
  assert.equal((await m.tipos(c, "checagem"))[0].ok, true, "a mesma falha na branch padrão");
  assert.doesNotMatch(JSON.stringify(await eventos(banco, c.numero)), /senhadoteste/);
});

comBanco("QA: com o commit diferente do que passou na checagem, nada é dado como provado", async (t, banco) => {
  let lidas = 0;
  const m = montar(t, banco, { etapas: SO_QA, ciclo: { cabecaDoCard: async () => (lidas++ ? "b000002" : "a000001") } });
  await m.card();
  await m.rodada();
  assert.doesNotMatch(doQa(m)[0], /O servidor acabou de rodar/);
});

test("passouNaChecagem: só a última checagem, verde, com comando e no mesmo commit; leva o que não prova", async () => {
  const ev = (dados) => [{ tipo: "checagem", dados: { ok: true, comando: "npm test", cabeca: "a1" } }, { tipo: "checagem", dados }];
  assert.deepEqual(passouNaChecagem(ev({ ok: true, comando: "npm test", cabeca: "a2", pulados: 3, base: { falhas: ["x"] }, instaveis: ["y"] }), "a2"), { comando: "npm test", falhas: ["x", "y"], pulados: 3 });
  assert.equal(passouNaChecagem(ev({ ok: false, comando: "npm test" }), "a1"), null);
  assert.equal(passouNaChecagem(ev({ ok: true, nadaLigado: true, comando: null, cabeca: "a2" }), "a2"), null);
  assert.equal(passouNaChecagem(ev({ ok: true, comando: "npm test", cabeca: "a2" }), "a1"), null);
  assert.equal(passouNaChecagem([], "a1"), null); assert.equal(passouNaChecagem(ev({ ok: true, comando: "npm test" }), null), null);
});

// O painel que caiu com a checagem rodando: `velho` fica preso nela, e `novo` é o painel que subiu.
async function caiuNaChecagem(t, banco, { velho = {}, novo = {} } = {}) {
  const wips = [], commits = [], ciclo = { salvarWip: async () => { wips.push(1); return { mudou: true }; }, commitarCard: async () => { commits.push(1); return { mudou: true }; } };
  let rodou = false;
  const a = montar(t, banco, { etapas: SO_DEV, ...velho, ciclo: { ...ciclo, ...velho.ciclo }, checar: () => { rodou = true; return nunca(); } });
  const c = await a.card(velho.campos);
  await a.esteira.tique();
  await ate(() => rodou);
  const b = montar(t, banco, { raiz: a.raiz, etapas: SO_DEV, ...novo, ciclo: { ...ciclo, ...novo.ciclo } });
  await b.esteira.recuperar();
  return { a, b, c, wips, commits };
}

comBanco("painel que reinicia na checagem: a volta segue dela, sem abrir o Dev, sem outro commit e contando a mudança", async (t, banco) => {
  let rodadas = 0;
  const { b, c, wips, commits } = await caiuNaChecagem(t, banco, { novo: { checar: () => { rodadas++; return verde(); } } });
  assert.equal((await b.ler(c)).estado, "na-fila");
  await b.rodada();
  assert.equal((await b.ler(c)).estado, "pr-pronta");
  assert.deepEqual([b.chamadas.length, rodadas, commits.length, wips.length], [0, 1, 1, 0]);
  const [ev] = await b.tipos(c, "checagem");
  assert.equal(ev.ok, true); assert.equal(ev.mudou, true);
});

comBanco("reinício na checagem, duas vezes: segue dela de novo; vermelha, o Dev volta na mesma sessão com a saída", async (t, banco) => {
  let preso = false;
  const { a, b, c } = await caiuNaChecagem(t, banco, { novo: { checar: () => { preso = true; return nunca(); } } });
  const sessao = a.chamadas[0].sessao;
  await b.esteira.tique();
  await ate(() => preso);
  let n = 0;
  const d = montar(t, banco, { raiz: a.raiz, etapas: SO_DEV, checar: () => (n++ ? verde() : { ok: false, saida: "FAIL x", assinatura: "f" }) });
  await d.esteira.recuperar(); await d.rodada();
  assert.equal(b.chamadas.length + d.chamadas.length, 0);
  await d.rodada();
  assert.equal(d.chamadas[0].sessao, sessao); assert.match(d.chamadas[0].texto, /a checagem, que falhou[\s\S]*FAIL x/);
  assert.equal((await d.ler(c)).estado, "pr-pronta");
});

comBanco("reinício na checagem: a discordância que o Dev escreveu no fim vale", async (t, banco) => {
  const etapas = { qa: false, review: true, seguranca: false };
  let checou = 0;
  const m = montar(t, banco, { etapas, rodar: { dev: (o, n) => fala(n === 1 ? "feito\nCommit: Add x" : "Discordo de R1: é de propósito"), review: () => fala(achado("R1")) },
    // Na segunda volta o painel cai entre o commit e a conferência da discordância.
    ciclo: { arquivosMudados: async () => (checou ? nunca() : ["src/a.mjs"]) }, checar: () => { checou++; return verde(); } });
  const c = await m.card();
  await m.rodada();
  await m.esteira.tique();
  await ate(async () => (await m.tipos(c, "dev-fechou")).length === 2);
  const novo = montar(t, banco, { raiz: m.raiz, etapas });
  await novo.esteira.recuperar(); await novo.rodada();
  const card = await novo.ler(c);
  assert.equal(card.estado, "travou"); assert.match(card.motivo, /discorda do achado R1/);
  assert.equal(novo.chamadas.length, 0);
});

comBanco("Parar na checagem e Retomar: quem volta é o Dev, como sempre", async (t, banco) => {
  let rodou = false;
  const m = montar(t, banco, { etapas: SO_DEV, checar: () => { if (rodou) return verde(); rodou = true; return nunca(); } });
  const c = await m.card();
  await m.esteira.tique();
  await ate(() => rodou);
  await m.esteira.parar(c.numero);
  const novo = montar(t, banco, { raiz: m.raiz, etapas: SO_DEV });
  await novo.esteira.retomar({ numero: c.numero }); await novo.rodada();
  assert.deepEqual(novo.etapas(), ["dev"]);
});

comBanco("a checagem e a PR seguram a publicação e cedem a uma que espera há muito; o Dev não cede", async (t, banco) => {
  const vistos = [], agora = [];
  const durante = async (fn, { cede = false } = {}) => { agora.push(cede); try { return await fn(); } finally { agora.pop(); } };
  const ver = (nome) => vistos.push([nome, agora.at(-1) ?? null]);
  const m = montar(t, banco, { etapas: SO_DEV, durante, rodar: { dev: () => { ver("dev"); return fala("feito\nCommit: Add x"); } }, checar: () => { ver("checagem"); return verde(); },
    ciclo: { entregarCard: async () => { ver("pr"); return { pr: "https://github.com/acme/x/pull/1" }; } } });
  await m.card();
  await m.rodada();
  assert.deepEqual(vistos, [["dev", false], ["checagem", true], ["pr", true]]);
});

// Entrega nova sem mudança no código (23 dez 2026: o Dev abriu um ajudante, encerrou antes dele e a entrega contou como feita).
const mudancas = (...seq) => { let i = 0; return { commitarCard: async () => ({ mudou: seq[Math.min(i++, seq.length - 1)] }) }; };

comBanco("entrega nova sem mudança: o Dev volta uma vez, na mesma sessão, antes de qualquer checagem; mudou, segue", async (t, banco) => {
  let checou = 0;
  const m = montar(t, banco, { etapas: SO_DEV, ciclo: mudancas(false, true), checar: () => { checou++; return verde(); } });
  const c = await m.card();
  await m.rodada();
  assert.deepEqual(m.etapas(), ["dev", "dev"]);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao); assert.equal(m.chamadas[1].primeira, false);
  assert.match(m.chamadas[1].texto, /nenhum arquivo do código mudou nesta entrega/);
  assert.equal(checou, 1);
  assert.equal((await m.tipos(c, "checagem"))[0].mudou, true);
  assert.equal((await m.ler(c)).estado, "pr-pronta");
});

comBanco("entrega que não pedia mudança: encerrou de novo sem mudar nada, vale como feita", async (t, banco) => {
  const m = montar(t, banco, { etapas: SO_DEV, ciclo: mudancas(false) });
  const c = await m.card();
  await m.rodada();
  assert.deepEqual(m.etapas(), ["dev", "dev"]);
  assert.equal((await m.tipos(c, "entregas")).length, 1);
  assert.equal((await m.ler(c)).estado, "pr-pronta");
});

comBanco("cada entrega leva o seu aviso; a volta da checagem e o trabalho guardado antes não levam", async (t, banco) => {
  const spec = `${SPEC}\n## Tickets\n\n1. Um\n2. Dois\n`;
  const m = montar(t, banco, { etapas: SO_DEV, freios: { ticketsJuntos: 1 }, ciclo: mudancas(false, true, false, true) });
  await m.card({}, { spec });
  await m.rodada(); await m.rodada();
  assert.equal(m.chamadas.filter((x) => /nenhum arquivo do código mudou/.test(x.texto)).length, 2);

  let n = 0;
  const v = montar(t, banco, { etapas: SO_DEV, ciclo: mudancas(true, false), checar: () => (n++ ? verde() : { ok: false, saida: "FAIL", assinatura: "f" }) });
  const deles = await v.card();
  await v.rodada(); await v.rodada();
  assert.equal((await v.ler(deles)).estado, "pr-pronta");
  assert.ok(!v.chamadas.some((x) => /nenhum arquivo do código mudou/.test(x.texto)), "resposta à checagem");

  const w = montar(t, banco, { etapas: SO_DEV, ciclo: mudancas(false) });
  const outro = await w.card();
  await evento(banco, outro.numero, "wip", { etapa: "dev", commit: "a1" });
  await w.rodada();
  assert.deepEqual(w.etapas(), ["dev"]);
});
