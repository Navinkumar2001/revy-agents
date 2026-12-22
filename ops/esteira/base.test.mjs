import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { rodarChecagem } from "./checagem.mjs";
import { arquivosQueFalharam, comandoParaRepetir, falhaSoDaBase, falhasDaSaida, mesmoArquivo, passouNaRepeticao, rodarNaBase, testesQueFalharam } from "./base.mjs";

test("testesQueFalharam lê TAP e spec, sem duplicata", () => {
  assert.deepEqual(testesQueFalharam("not ok 3 - salva o agente\n✖ abre a tela (12ms)"), ["salva o agente", "abre a tela"]);
  assert.deepEqual(testesQueFalharam("not ok 1 - a\nnot ok 2 - a"), ["a"]);
});

const CAIU = (nomes, extra = {}) => ({ ok: false, comando: "node --test a.test.mjs b.test.mjs", saida: "", linhasDeFalha: `${nomes.map((n) => `test at /wt/b.test.mjs:1:1\n✖ ${n} (3ms)`).join("\n")}\nℹ fail ${nomes.length}`, ...extra });
test("comandoParaRepetir: só os testes que caíram, no arquivo deles, sem nada que o shell leia", () => {
  assert.deepEqual(comandoParaRepetir(CAIU(['a "fila" $(x) `y`'])), { comando: 'node --test --test-name-pattern="^a .fila. ..x. .y.$" b.test.mjs', nomes: ['a "fila" $(x) `y`'] });
  assert.equal(comandoParaRepetir(CAIU(["a", "b", "c"])).nomes.length, 3);
  assert.equal(comandoParaRepetir(CAIU(["a", "b", "c", "d"])), null, "muitas falhas não são azar");
  assert.equal(comandoParaRepetir(CAIU(["b.test.mjs"])), null, "o arquivo não carregou");
  assert.equal(comandoParaRepetir(CAIU(["a"], { fase: "preparo" })), null);
  assert.equal(comandoParaRepetir(CAIU(["a"], { comando: "npm test" })), null);
  assert.equal(comandoParaRepetir(CAIU(["a"], { linhasDeFalha: "test at b.test.mjs:1:1\n✖ a (1ms)\nℹ fail 2" })), null, "falta falha na saída");
  assert.equal(comandoParaRepetir({ ok: false, saida: "tempo esgotado", comando: "node --test b.test.mjs" }), null);
});

test("a repetição de verdade: o que falha às vezes passa na segunda, o que falha sempre não, e filtro vazio não vale", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "repete-")); t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  writeFileSync(join(cwd, "b.test.mjs"), `import test from "node:test"; import { existsSync, writeFileSync } from "node:fs";
test('na hora: ganha "Na fila" (390, $x)', () => { if (!existsSync("ja")) { writeFileSync("ja", ""); throw new Error("azar"); } });
test("sempre", () => { if (process.env.QUEBRA) throw new Error("bug"); });`);
  const rodar = (comando, ambiente) => rodarChecagem({ cwd, checagem: comando, ambiente });
  const um = { comando: "node --test b.test.mjs", ...(await rodar("node --test b.test.mjs")) };
  const de = comandoParaRepetir(um);
  assert.deepEqual(de.nomes, ['na hora: ganha "Na fila" (390, $x)']);
  assert.equal(passouNaRepeticao(await rodar(de.comando), de.nomes), true);
  const dois = { comando: "node --test b.test.mjs", ...(await rodar("node --test b.test.mjs", { QUEBRA: "1" })) }, outro = comandoParaRepetir(dois);
  assert.equal(passouNaRepeticao(await rodar(outro.comando, { QUEBRA: "1" }), outro.nomes), false);
  assert.equal(passouNaRepeticao(await rodar('node --test --test-name-pattern="^nada$" b.test.mjs'), ["nada"]), false);
});

test("falhaSoDaBase", () => {
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, { ok: false, saida: "not ok 1 - a\nnot ok 2 - b" }), true);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - c" }, { ok: false, saida: "not ok 1 - a" }), false);
  assert.equal(falhaSoDaBase({ saida: "x", assinatura: "tempo esgotado" }, { ok: false, saida: "tempo esgotado", assinatura: "tempo esgotado" }), false, "sem nomes não há desculpa");
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, null), false);
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, { ok: true, saida: "" }), false);
});

test("rodarNaBase tira teste que não existe na base, remove a worktree e usa cache", async (t) => {
  const repo = mkdtempSync(join(tmpdir(), "basegit-")); t.after(() => rmSync(repo, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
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
  // A saída traz o que já tinha rodado: a falha que está nela não desculpa o que nem chegou a rodar.
  const comSaida = { ok: false, saida: "# Subtest: a.test.mjs\n    not ok 1 - a\n# fail 1\ntempo esgotado", assinatura: "tempo esgotado", fase: "checagem", comando: "node --test a.test.mjs" };
  assert.equal(falhaSoDaBase(comSaida, { ok: false, saida: "not ok 1 - a", assinatura: "x" }), false);
  assert.equal(comandoParaRepetir(comSaida), null);
  assert.notEqual(comandoParaRepetir({ ...comSaida, assinatura: "x" }), null);
  const semMemoria = { ...comSaida, assinatura: "x", semMemoria: true };
  assert.equal(falhaSoDaBase(semMemoria, { ok: false, saida: comSaida.saida }), false);
  assert.equal(falhaSoDaBase({ ...comSaida, assinatura: "x" }, { ok: false, saida: comSaida.saida }), true);
  assert.equal(comandoParaRepetir(semMemoria), null);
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
  const repo = mkdtempSync(join(tmpdir(), "basegit-")); t.after(() => rmSync(repo, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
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
  const sinais = []; let liberar;
  const porta = new Promise((r) => { liberar = r; });
  const rodar = async (o) => { sinais.push(o.sinal); await porta; return { ok: false, saida: "not ok 1 - a", assinatura: "s" }; };
  const um = new AbortController(), dois = new AbortController();
  const args = { repoDir: repo, ref: "HEAD", comando: "node --test a.test.mjs", rodar };
  const p1 = rodarNaBase({ ...args, sinal: um.signal });
  const p2 = rodarNaBase({ ...args, sinal: dois.signal });
  await new Promise((r) => setTimeout(r, 100));
  um.abort();
  assert.equal(await p1, null, "o cancelado sai sem esperar a base");
  liberar();
  assert.deepEqual(await p2, { ok: false, saida: "not ok 1 - a", assinatura: "s", fase: undefined });
  assert.equal(sinais.length, 1);
  assert.ok(sinais[0] !== um.signal && sinais[0] !== dois.signal && !sinais[0].aborted, "a execução compartilhada tem o sinal dela, que só cai sem ninguém esperando");
  // card já cancelado nem espera
  const tres = new AbortController(); tres.abort();
  assert.equal(await rodarNaBase({ ...args, sinal: tres.signal }), null);
});

test("TAP com vários arquivos: a linha do arquivo inteiro sai quando há falha dentro dele; a mesma falha na base é desculpada", () => {
  const tap = (pasta) => `# Subtest: ${pasta}ops/a.test.mjs\n    # Subtest: soma\n    not ok 1 - soma\nnot ok 1 - ${pasta}ops/a.test.mjs\n# fail 2\n`;
  assert.deepEqual(falhasDaSaida(tap("")), [{ arquivo: "ops/a.test.mjs", nome: "soma" }]);
  assert.equal(falhaSoDaBase({ saida: tap("/srv/card/") }, { ok: false, saida: tap("/tmp/base-1/wt/") }), true, "caminhos absolutos de pastas diferentes");
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - ops/a.test.mjs\n# fail 1" }, { ok: false, saida: tap("") }), false, "arquivo que nem carregou");
});

test("mesmoArquivo: relativo e absoluto, pastas de worktree diferentes; nome igual em outra pasta não", () => {
  assert.equal(mesmoArquivo("ops/a.test.mjs", "/srv/wt/ops/a.test.mjs"), true);
  assert.equal(mesmoArquivo("C:\\wt\\ops\\a.test.mjs", "/tmp/base/wt/ops/a.test.mjs"), true);
  assert.equal(mesmoArquivo("ops/a.test.mjs", "site/a.test.mjs"), false);
});

test("falhaSoDaBase lê as linhasDeFalha (a saída inteira) quando há: o começo cortado da saída não esconde falha", () => {
  const card = { saida: "✖ b (1ms)\nℹ fail 2", linhasDeFalha: "test at ops/a.test.mjs:1:1\n✖ a (2ms)\ntest at ops/b.test.mjs:1:1\n✖ b (1ms)\nℹ fail 2" };
  assert.equal(falhaSoDaBase(card, { ok: false, saida: "test at ops/b.test.mjs:1:1\n✖ b (3ms)" }), false, "a não falha na base");
  assert.equal(falhaSoDaBase(card, { ok: false, saida: "x", linhasDeFalha: "test at ops/a.test.mjs:1:1\n✖ a (9ms)\ntest at ops/b.test.mjs:9:1\n✖ b (3ms)" }), true, "tempo e linha diferentes não contam");
});

test("arquivosQueFalharam: só os do comando node --test, pelo arquivo de cada falha", () => {
  const cmd = "node --test --test-concurrency=2 ops/a.test.mjs ops/b.test.mjs ops/c.test.mjs";
  const saida = "test at /srv/wt/ops/a.test.mjs:3:1\n✖ x (1ms)\nnot ok 2 - ops/c.test.mjs\n";
  assert.deepEqual(arquivosQueFalharam(saida, cmd), ["ops/a.test.mjs", "ops/c.test.mjs"]);
  assert.deepEqual(arquivosQueFalharam(saida, "npm test"), []);
  assert.deepEqual(arquivosQueFalharam("✖ x (1ms)", cmd), [], "sem arquivo na falha");
});

test("rodarNaBase com arquivos: roda na base só os que falharam, um por vez, preparo uma vez, e guarda cada um", async (t) => {
  const repo = repoTmp(t);
  writeFileSync(join(repo, "b.test.mjs"), "");
  execFileSync("git", ["add", "."], { cwd: repo }); execFileSync("git", ["commit", "-qm", "b"], { cwd: repo });
  const vistos = [];
  const rodar = async (o) => { vistos.push({ checagem: o.checagem, preparo: o.preparo }); const a = o.checagem.split(" ").at(-1); return { ok: false, saida: `test at ${a}:1:1\n✖ velho ${a} (1ms)`, assinatura: "s", fase: "checagem" }; };
  const comando = "node --test --test-concurrency=2 a.test.mjs b.test.mjs novo.test.mjs";
  const r = await rodarNaBase({ repoDir: repo, ref: "HEAD", comando, preparo: "npm ci", rodar, arquivos: ["a.test.mjs", "novo.test.mjs"] });
  assert.deepEqual(vistos, [{ checagem: "node --test --test-concurrency=2 a.test.mjs", preparo: "npm ci" }]);
  assert.equal(r.ok, false);
  assert.deepEqual(testesQueFalharam(r.linhasDeFalha), ["velho a.test.mjs"]);
  // De novo, com mais um arquivo: o a vem do que foi guardado, só o b roda.
  const r2 = await rodarNaBase({ repoDir: repo, ref: "HEAD", comando, preparo: "npm ci", rodar, arquivos: ["a.test.mjs", "b.test.mjs"] });
  assert.deepEqual(vistos.slice(1), [{ checagem: "node --test --test-concurrency=2 b.test.mjs", preparo: "npm ci" }]);
  assert.deepEqual(testesQueFalharam(r2.linhasDeFalha), ["velho a.test.mjs", "velho b.test.mjs"]);
  // Só arquivo novo: nada roda.
  assert.equal(await rodarNaBase({ repoDir: repo, ref: "HEAD", comando, preparo: "npm ci", rodar, arquivos: ["novo.test.mjs"] }), null);
  assert.equal(vistos.length, 2);
});

test("rodarNaBase com arquivos: o preparo quebrado na base para a fila e não é desculpa; a base que estoura não fica guardada", async (t) => {
  const repo = repoTmp(t);
  let n = 0;
  const quebrado = async () => { n++; return { ok: false, saida: "npm ERR!", assinatura: "n", fase: "preparo" }; };
  const r = await rodarNaBase({ repoDir: repo, ref: "HEAD", comando: "node --test a.test.mjs", preparo: "npm ci", rodar: quebrado, arquivos: ["a.test.mjs"] });
  assert.equal(r.fase, "preparo");
  assert.equal(falhaSoDaBase({ saida: "not ok 1 - a" }, r), false);
  const repo2 = repoTmp(t);
  const lenta = async () => { n++; return { ok: false, saida: "tempo esgotado", assinatura: "tempo esgotado" }; };
  const args = { repoDir: repo2, ref: "HEAD", comando: "node --test a.test.mjs", rodar: lenta, arquivos: ["a.test.mjs"] };
  assert.equal(await rodarNaBase(args), null);
  assert.equal(await rodarNaBase(args), null);
  assert.equal(n, 3, "o estouro roda de novo na próxima");
});

// 21 dez 2026: a base do card 21 seguiu 20 min depois do Parar. Sem ninguém mais esperando, a execução compartilhada para: o teste
// morre e a worktree da base sai. Com o comando inteiro e com os arquivos um por vez.
test("rodarNaBase: o último card que desiste para a execução da base; o resultado parado não fica no cache", async (t) => {
  const repo = repoTmp(t);
  for (const arquivos of [[], ["a.test.mjs"]]) {
    const vistos = [];
    const rodar = (o) => new Promise((ok) => {
      vistos.push(o);
      o.sinal.addEventListener("abort", () => ok({ ok: false, saida: "checagem interrompida", assinatura: "checagem interrompida", interrompida: true }), { once: true });
    });
    const args = { repoDir: repo, ref: "HEAD", comando: `node --test a.test.mjs${arquivos.length ? "" : " "}`, rodar, arquivos };
    const um = new AbortController(), dois = new AbortController();
    const p1 = rodarNaBase({ ...args, sinal: um.signal }), p2 = rodarNaBase({ ...args, sinal: dois.signal });
    const ate = Date.now() + 5000;
    while (!vistos.length && Date.now() < ate) await new Promise((r) => setTimeout(r, 20));
    assert.equal(vistos.length, 1, "uma execução só para os dois");
    um.abort();
    assert.equal(await p1, null);
    assert.equal(vistos[0].sinal.aborted, false, "o segundo ainda espera");
    dois.abort();
    assert.equal(await p2, null);
    assert.equal(vistos[0].sinal.aborted, true, "ninguém espera: a base para");
    // A próxima falha roda a base de novo (o parado não ficou guardado).
    const tres = new AbortController();
    const p3 = rodarNaBase({ ...args, sinal: tres.signal });
    const ate3 = Date.now() + 5000;
    while (vistos.length < 2 && Date.now() < ate3) await new Promise((r) => setTimeout(r, 20));
    assert.equal(vistos.length, 2);
    tres.abort(); assert.equal(await p3, null);
  }
});

test("repo cuja branch padrão é a master: busca e compara com origin/master, não com origin/main", async (t) => {
  const p = mkdtempSync(join(tmpdir(), "base-master-"));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const g = (cwd, ...a) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@x.invalid", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const origem = join(p, "origem"), clone = join(p, "clone");
  mkdirSync(origem); g(origem, "init", "-q", "-b", "master"); writeFileSync(join(origem, "a.test.mjs"), "1\n"); g(origem, "add", "-A"); g(origem, "commit", "-qm", "a");
  g(p, "clone", "-q", origem, clone);
  // A master anda no GitHub depois do clone: só o fetch dela mostra o commit novo.
  writeFileSync(join(origem, "a.test.mjs"), "2\n"); g(origem, "commit", "-qam", "b");
  let visto = null;
  const r = await rodarNaBase({ repoDir: clone, ref: "origin/master", comando: "npm test", buscar: true, rodar: async ({ cwd }) => { visto = readFileSync(join(cwd, "a.test.mjs"), "utf8").trim(); return { ok: false, saida: "not ok 1 - a", assinatura: "x" }; } });
  assert.equal(visto, "2"); assert.equal(r.ok, false);
});
