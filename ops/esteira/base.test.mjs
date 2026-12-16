import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { falhaSoDaBase, falhasDaSaida, rodarNaBase, testesQueFalharam } from "./base.mjs";

test("testesQueFalharam lê TAP e spec, sem duplicata", () => {
  assert.deepEqual(testesQueFalharam("not ok 3 - salva o agente\n✖ abre a tela (12ms)"), ["salva o agente", "abre a tela"]);
  assert.deepEqual(testesQueFalharam("not ok 1 - a\nnot ok 2 - a"), ["a"]);
});

test("falhaSoDaBase", () => {
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, { ok: false, saida: "not ok 1 - a\nnot ok 2 - b" }), true);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - c" }, { ok: false, saida: "not ok 1 - a" }), false);
  assert.equal(falhaSoDaBase({ saida: "x", assinatura: "tempo esgotado" }, { ok: false, saida: "tempo esgotado", assinatura: "tempo esgotado" }), false, "sem nomes não há desculpa");
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, null), false);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, { ok: true, saida: "" }), false);
});

test("rodarNaBase tira teste que não existe na base, remove a worktree e usa cache", async (t) => {
  const repo = mkdtempSync(join(tmpdir(), "basegit-")); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const g = (...a) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
  g("init", "-q"); g("config", "user.email", "a@b.c"); g("config", "user.name", "t");
  writeFileSync(join(repo, "a.test.mjs"), "");
  g("add", "."); g("commit", "-qm", "base");
  const vistos = [];
  const rodar = async (o) => { vistos.push(o); assert.ok(existsSync(o.cwd)); return { ok: false, saida: "not ok 1 - a", assinatura: "s" }; };
  const comando = "node --test a.test.mjs novo.test.mjs";
  const r = await rodarNaBase({ repoDir: repo, ref: "HEAD", comando, preparo: "npm ci", rodar });
  assert.deepEqual(r, { ok: false, saida: "not ok 1 - a", assinatura: "s", fase: undefined });
  assert.equal(vistos[0].checagem, "node --test a.test.mjs");
  assert.equal(vistos[0].preparo, "npm ci");
  assert.equal(existsSync(vistos[0].cwd), false);
  await rodarNaBase({ repoDir: repo, ref: "HEAD", comando, preparo: "npm ci", rodar });
  assert.equal(vistos.length, 1, "segunda chamada vem do cache");
  assert.equal(await rodarNaBase({ repoDir: join(repo, "nada"), ref: "HEAD", comando, rodar }), null);
});

test("sem nomes de teste não há desculpa: assinatura igual, preparo quebrado ou saída sem 'not ok'", () => {
  const npm = { ok: false, saida: "npm ERR! network", assinatura: "n", fase: "preparo" };
  assert.equal(falhaSoDaBase({ saida: "npm ERR! network", assinatura: "n", fase: "preparo" }, npm), false);
  assert.equal(falhaSoDaBase({ saida: "boom", assinatura: "s", fase: "checagem" }, { ok: false, saida: "boom", assinatura: "s", fase: "checagem" }), false);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a", fase: "preparo" }, { ok: false, saida: "not ok 1 - a" }), false);
});

test("tempo esgotado no card ou na base nunca é desculpado", () => {
  const t = { saida: "tempo esgotado", assinatura: "tempo esgotado", fase: "checagem" };
  assert.equal(falhaSoDaBase(t, { ok: false, saida: "tempo esgotado", assinatura: "tempo esgotado" }), false);
  assert.equal(falhaSoDaBase(t, { ok: false, saida: "not ok 1 - a", assinatura: "x" }), false);
});

test("falha parcial: resumo maior que os nomes, ou arquivo inteiro quebrado, não é só da base", () => {
  const base = { ok: false, saida: "not ok 1 - a\nnot ok 2 - b\n# fail 2" };
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a\n# tests 3\n# fail 2" }, base), false, "TAP: 2 falhas, 1 nome");
  assert.equal(falhaSoDaBase({ saida: "✖ a (1ms)\nℹ fail 2" }, base), false, "spec");
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a\n# fail 1" }, base), true);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - x.test.mjs\n# fail 1" }, { ok: false, saida: "not ok 1 - x.test.mjs" }), false);
  assert.equal(falhaSoDaBase({ saida: "Error: SyntaxError", codigo: 1 }, base), false, "código não-zero sem nomes");
});

test("compara por arquivo e nome quando há arquivo; sem arquivo de um lado, só nome", () => {
  const tap = (arq, nome) => `# Subtest: ${arq}\n    not ok 1 - ${nome}\n`;
  assert.deepEqual(falhasDaSaida(tap("a.test.mjs", "x")), [{ arquivo: "a.test.mjs", nome: "x" }]);
  const spec = (arq, nome) => `✖ ${nome} (1ms)\ntest at ${arq}:3:1\n✖ ${nome} (1ms)\n`;
  assert.deepEqual(falhasDaSaida(spec("b.test.mjs", "x")), [{ arquivo: "b.test.mjs", nome: "x" }]);
  assert.equal(falhaSoDaBase({ saida: tap("a.test.mjs", "x") }, { ok: false, saida: tap("b.test.mjs", "x") }), false, "mesmo nome em outro arquivo");
  assert.equal(falhaSoDaBase({ saida: tap("a.test.mjs", "x") }, { ok: false, saida: tap("a.test.mjs", "x") }), true);
  assert.equal(falhaSoDaBase({ saida: tap("a.test.mjs", "x") }, { ok: false, saida: "not ok 1 - x" }), true, "sem arquivo na base");
});

function repoTmp(t) {
  const repo = mkdtempSync(join(tmpdir(), "basegit-")); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const g = (...a) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
  g("init", "-q"); g("config", "user.email", "a@b.c"); g("config", "user.name", "t");
  writeFileSync(join(repo, "a.test.mjs"), String(Math.random()));
  g("add", "."); g("commit", "-qm", "base");
  return repo;
}

test("rodarNaBase: só teste novo no comando devolve null e não roda nada", async (t) => {
  const repo = repoTmp(t);
  let chamou = 0;
  const r = await rodarNaBase({ repoDir: repo, ref: "HEAD", comando: "node --test so-novo.test.mjs", rodar: async () => { chamou++; return { ok: true, saida: "" }; } });
  assert.equal(r, null);
  assert.equal(chamou, 0);
});

test("rodarNaBase: teto de 10 min e base que estoura vira null", async (t) => {
  const repo = repoTmp(t);
  let visto;
  const r = await rodarNaBase({ repoDir: repo, ref: "HEAD", comando: "node --test a.test.mjs", rodar: async (o) => { visto = o; return { ok: false, saida: "not ok 1 - a", assinatura: "s", fase: "checagem" }; } });
  assert.equal(visto.tempoMs, 10 * 60_000);
  const repo2 = repoTmp(t);
  const lenta = await rodarNaBase({ repoDir: repo2, ref: "HEAD", comando: "node --test a.test.mjs", rodar: async () => ({ ok: false, saida: "tempo esgotado", assinatura: "tempo esgotado" }) });
  assert.equal(lenta, null);
});

test("rodarNaBase: execuções iguais e simultâneas dividem uma só e a worktree some", async (t) => {
  const repo = repoTmp(t);
  let n = 0, pasta;
  const rodar = async (o) => { n++; pasta = o.cwd; await new Promise((r) => setTimeout(r, 50)); return { ok: false, saida: "not ok 1 - a", assinatura: "s" }; };
  const [x, y] = await Promise.all([1, 2].map(() => rodarNaBase({ repoDir: repo, ref: "HEAD", comando: "node --test a.test.mjs", rodar })));
  assert.equal(n, 1);
  assert.deepEqual(x, y);
  assert.equal(existsSync(pasta), false);
});

test("rodarNaBase: o primeiro card cancela, o segundo ainda recebe a base; o cancelado recebe null na hora", async (t) => {
  const repo = repoTmp(t);
  let sinais = 0, liberar;
  const porta = new Promise((r) => { liberar = r; });
  const rodar = async (o) => { if (o.sinal) sinais++; await porta; return { ok: false, saida: "not ok 1 - a", assinatura: "s" }; };
  const um = new AbortController(), dois = new AbortController();
  const args = { repoDir: repo, ref: "HEAD", comando: "node --test a.test.mjs", rodar };
  const p1 = rodarNaBase({ ...args, sinal: um.signal });
  const p2 = rodarNaBase({ ...args, sinal: dois.signal });
  await new Promise((r) => setTimeout(r, 100));
  um.abort();
  assert.equal(await p1, null, "o cancelado sai sem esperar a base");
  liberar();
  assert.deepEqual(await p2, { ok: false, saida: "not ok 1 - a", assinatura: "s", fase: undefined });
  assert.equal(sinais, 0, "a execução compartilhada não leva o sinal de card");
  // card já cancelado nem espera
  const tres = new AbortController(); tres.abort();
  assert.equal(await rodarNaBase({ ...args, sinal: tres.signal }), null);
});
