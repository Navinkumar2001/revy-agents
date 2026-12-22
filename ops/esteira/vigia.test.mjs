import test from "node:test";
import assert from "node:assert/strict";
import { criarLeitorGitHub, numeroDaPR } from "./vigia.mjs";
import { AMBIENTE_GIT } from "../claude-code/git-seguro.mjs";

// gh falso: responde por argumentos; guarda as chamadas.
function falso(respostas) {
  const chamadas = [];
  const executar = async (cmd, args, opcoes = {}) => {
    chamadas.push({ cmd, args, opcoes });
    const chave = args.join(" ");
    const achou = Object.entries(respostas).find(([k]) => chave.includes(k));
    const r = achou ? achou[1] : { status: 1, stdout: "", stderr: "sem resposta" };
    return { stderr: "", ...r };
  };
  return { executar, chamadas };
}
const ok = (stdout) => ({ status: 0, stdout });
const SLUG = "gustavocardoso/x";

test("numeroDaPR lê slug e número, e recusa URL sem /pull/", () => {
  assert.deepEqual(numeroDaPR("https://github.com/gustavocardoso/x/pull/12"), { slug: "gustavocardoso/x", numero: 12 });
  assert.equal(numeroDaPR("https://github.com/gustavocardoso/x/issues/12"), null);
  assert.equal(numeroDaPR(undefined), null);
});

test("quemSouEu guarda o login por 1 h", async () => {
  let t = 0;
  const { executar, chamadas } = falso({ "api user": ok("gustavocardoso\n") });
  const l = criarLeitorGitHub({ executar, agora: () => t });
  assert.equal(await l.quemSouEu(), "gustavocardoso");
  t = 3_599_000;
  assert.equal(await l.quemSouEu(), "gustavocardoso");
  assert.equal(chamadas.length, 1);
  t = 3_600_001;
  await l.quemSouEu();
  assert.equal(chamadas.length, 2);
});

test("quemSouEu devolve null se o gh falha", async () => {
  const l = criarLeitorGitHub({ executar: falso({}).executar });
  assert.equal(await l.quemSouEu(), null);
});

test("lerPR traduz o JSON do gh; código 1 dá null", async () => {
  const { executar } = falso({ "pr view 12": ok('{"state":"OPEN","headRefOid":"abc","headRefName":"esteira/3-x"}') });
  const l = criarLeitorGitHub({ executar });
  assert.deepEqual(await l.lerPR({ slug: SLUG, numero: 12 }), { estado: "OPEN", sha: "abc", branch: "esteira/3-x" });
  assert.equal(await criarLeitorGitHub({ executar: falso({}).executar }).lerPR({ slug: SLUG, numero: 12 }), null);
});

test("lerPR devolve null com saída que não é JSON", async () => {
  const l = criarLeitorGitHub({ executar: falso({ "pr view": ok("oi") }).executar });
  assert.equal(await l.lerPR({ slug: SLUG, numero: 1 }), null);
});

test("runsDoCommit filtra pelo sha e devolve o formato de avaliarCI", async () => {
  const lista = [
    { databaseId: 1, name: "teste", status: "completed", conclusion: "failure", attempt: 2, headSha: "abc" },
    { databaseId: 2, name: "teste", status: "completed", conclusion: "success", attempt: 1, headSha: "velho" },
    { databaseId: 3, name: "outro", status: "in_progress", conclusion: "", attempt: 1, headSha: "abc" },
  ];
  const { executar, chamadas } = falso({ "run list": ok(JSON.stringify(lista)) });
  const runs = await criarLeitorGitHub({ executar }).runsDoCommit({ slug: SLUG, branch: "b", sha: "abc" });
  assert.deepEqual(runs, [
    { id: 1, nome: "teste", status: "completed", conclusao: "failure", tentativa: 2 },
    { id: 3, nome: "outro", status: "in_progress", conclusao: null, tentativa: 1 },
  ]);
  assert.deepEqual(chamadas[0].args, ["run", "list", "--repo", SLUG, "--branch", "b", "--limit", "50", "--json", "databaseId,name,status,conclusion,attempt,headSha"]);
});

test("runsDoCommit devolve null em falha", async () => {
  const l = criarLeitorGitHub({ executar: falso({}).executar });
  assert.equal(await l.runsDoCommit({ slug: SLUG, branch: "b", sha: "abc" }), null);
});

test("rodarDeNovo chama exatamente o gh run rerun --failed", async () => {
  const { executar, chamadas } = falso({ "run rerun": ok("") });
  assert.deepEqual(await criarLeitorGitHub({ executar }).rodarDeNovo({ slug: SLUG, id: 42 }), { ok: true });
  assert.deepEqual(chamadas[0].args, ["run", "rerun", "42", "--failed", "--repo", SLUG]);
  const r = await criarLeitorGitHub({ executar: falso({}).executar }).rodarDeNovo({ slug: SLUG, id: 42 });
  assert.ok(r.erro);
});

test("logDaFalha devolve os últimos 8000 caracteres, com tempo de 60 s", async () => {
  const texto = "a".repeat(12_000) + "b".repeat(8000);
  const { executar, chamadas } = falso({ "--log-failed": ok(texto) });
  const log = await criarLeitorGitHub({ executar }).logDaFalha({ slug: SLUG, id: 7 });
  assert.equal(log.length, 8000);
  assert.equal(log, "b".repeat(8000));
  assert.equal(chamadas[0].opcoes.tempo, 60_000);
  // O executar guarda o FIM da saída (o começo de um log de mais de 4 MB não serve ao Dev).
  assert.equal(chamadas[0].opcoes.fim, 8000);
  assert.equal(await criarLeitorGitHub({ executar: falso({}).executar }).logDaFalha({ slug: SLUG, id: 7 }), "(não consegui ler o log do run 7)");
});

const linha = (o) => JSON.stringify(o);
const respostasComentarios = () => ({
  "issues/5/comments": ok(linha({ id: 1, user: { login: "gustavocardoso", type: "User" }, body: "oi", html_url: "u1" }) + "\n" + linha({ id: 2, user: { login: "github-actions[bot]", type: "Bot" }, body: "cobertura", html_url: "u2" }) + "\n"),
  "pulls/5/comments": ok(linha({ id: 3, user: { login: "rev", type: "User" }, body: "troque isso", html_url: "u3", path: "src/a.mjs", line: 10 }) + "\n"),
  "pulls/5/reviews": ok(linha({ id: 4, user: { login: "rev", type: "User" }, body: "", html_url: "u4" }) + "\n" + linha({ id: 5, user: { login: "rev", type: "User" }, body: "refaça", html_url: "u5" }) + "\n"),
});

test("comentarios junta as três fontes e descarta review sem texto", async () => {
  const { executar, chamadas } = falso(respostasComentarios());
  const c = await criarLeitorGitHub({ executar }).comentarios({ slug: SLUG, numero: 5 });
  assert.deepEqual(c.map((x) => x.id), ["ic-1", "ic-2", "rc-3", "rv-5"]);
  assert.deepEqual(c[0], { id: "ic-1", autor: "gustavocardoso", bot: false, texto: "oi", url: "u1", local: null });
  assert.equal(c[1].bot, true);
  assert.equal(c[2].local, "src/a.mjs:10");
  for (const x of chamadas) assert.ok(x.args.includes("--paginate"));
});

test("comentarios devolve null se qualquer chamada falha", async () => {
  for (const quebra of ["issues/5/comments", "pulls/5/comments", "pulls/5/reviews"]) {
    const r = respostasComentarios();
    r[quebra] = { status: 1, stdout: "" };
    assert.equal(await criarLeitorGitHub({ executar: falso(r).executar }).comentarios({ slug: SLUG, numero: 5 }), null, quebra);
  }
});

test("comentarios com a saída cortada no teto do executar devolve { erro }, nunca a lista parcial", async () => {
  for (const quebra of ["issues/5/comments", "pulls/5/comments", "pulls/5/reviews"]) {
    const r = respostasComentarios();
    r[quebra] = { ...r[quebra], cortado: true };
    const c = await criarLeitorGitHub({ executar: falso(r).executar }).comentarios({ slug: SLUG, numero: 5 });
    assert.ok(c && !Array.isArray(c) && typeof c.erro === "string", quebra);
  }
});

test("nenhuma chamada leva GH_TOKEN nem variável fora da allowlist", async () => {
  process.env.GH_TOKEN = "segredo";
  process.env.SEGREDO_QUALQUER = "x";
  try {
    const { executar, chamadas } = falso({ "": ok("[]") });
    const l = criarLeitorGitHub({ executar });
    await l.quemSouEu(); await l.lerPR({ slug: SLUG, numero: 1 }); await l.runsDoCommit({ slug: SLUG, branch: "b", sha: "s" });
    await l.rodarDeNovo({ slug: SLUG, id: 1 }); await l.logDaFalha({ slug: SLUG, id: 1 }); await l.comentarios({ slug: SLUG, numero: 1 });
    assert.ok(chamadas.length >= 6);
    const permitidas = new Set([...AMBIENTE_GIT, "GIT_TERMINAL_PROMPT", "GIT_CONFIG_NOSYSTEM"]);
    for (const c of chamadas) {
      assert.equal(c.cmd, "gh");
      assert.equal(c.opcoes.ambiente.GIT_TERMINAL_PROMPT, "0");
      for (const k of Object.keys(c.opcoes.ambiente)) assert.ok(permitidas.has(k), k);
    }
  } finally { delete process.env.GH_TOKEN; delete process.env.SEGREDO_QUALQUER; }
});
