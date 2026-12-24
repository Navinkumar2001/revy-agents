import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assinaturaDaFalha, bancoDaChecagem, checagemDoBrain, coletorDeFalhas, comandoComMarca, preparoSemEnsurepip, rodarChecagem, testesPulados } from "./checagem.mjs";
import { reiniciarSondaSystemd } from "../claude-code/execucao.mjs";

// Pasta vazia, não a do repositório: com preparo, rodarChecagem tira o atalho de node_modules da pasta (o de uma worktree
// ligada ao motor sumia no meio da suíte, e todo arquivo de teste seguinte quebrava sem o pg).
const cwd = mkdtempSync(join(tmpdir(), "checagem-"));
test.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));

test("checagem que passa", async () => {
  assert.equal((await rodarChecagem({ cwd, checagem: 'node -e "process.exit(0)"' })).ok, true);
});
test("checagem que falha traz a saída", async () => {
  const r = await rodarChecagem({ cwd, checagem: 'node -e "console.log(\'quebrou\');process.exit(1)"' });
  assert.equal(r.ok, false);
  assert.match(r.saida, /quebrou/);
  assert.match(r.assinatura, /^[0-9a-f]{12}$/);
});
test("preparo que falha impede a checagem", async () => {
  const r = await rodarChecagem({ cwd, preparo: 'node -e "console.log(\'preparo\');process.exit(2)"', checagem: 'node -e "console.log(\'checou\')"' });
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.saida, /checou/);
});
test("Python sem o ensurepip (Ubuntu e Debian sem python3-venv): o ambiente sai pelo venv-sem-pip.py; outra falha não muda o preparo", () => {
  const falta = "The virtual environment was not created successfully because ensurepip is not\navailable.";
  assert.match(preparoSemEnsurepip("python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt", falta), /^python3 '[^']*venv-sem-pip\.py' \.venv && \.venv\/bin\/python -m pip install -r requirements\.txt$/);
  assert.match(preparoSemEnsurepip("python3 -m venv --system-site-packages .venv && .venv/bin/python -m pip install pytest", falta), /venv-sem-pip\.py' --system-site-packages \.venv && /);
  assert.equal(preparoSemEnsurepip("python3 -m venv .venv && x", "No matching distribution found"), null);
  assert.equal(preparoSemEnsurepip("uv sync", falta), null);
});
test("Python sem o ensurepip: o preparo de novo que também falha devolve a primeira saída, que diz o que instalar", { skip: process.platform === "win32" }, async () => {
  const bin = mkdtempSync(join(tmpdir(), "bin-"));
  writeFileSync(join(bin, "python3"), '#!/bin/sh\ncase "$1" in -m) echo "ensurepip is not available"; exit 1;; *) echo "sem internet"; exit 1;; esac\n', { mode: 0o755 });
  const r = await rodarChecagem({ cwd, preparo: "python3 -m venv .venv && true", checagem: "true", ambiente: { PATH: `${bin}:${process.env.PATH}` } });
  rmSync(bin, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  assert.equal(r.ok, false);
  assert.match(r.saida, /ensurepip is not available/);
  assert.doesNotMatch(r.saida, /sem internet/);
});
test("comando que trava: mata a árvore e dá tempo esgotado", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chec-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const arq = join(dir, "pid.txt");
  const ini = Date.now();
  const r = await rodarChecagem({
    cwd, tempoMs: 300, ambiente: { PIDFILE: arq },
    checagem: 'node -e "require(\'fs\').writeFileSync(process.env.PIDFILE,String(process.pid));setTimeout(()=>{},30000)"',
  });
  assert.equal(r.ok, false);
  assert.equal(r.assinatura, "tempo esgotado");
  assert.ok(Date.now() - ini < 2000);
  const pid = Number(readFileSync(arq, "utf8"));
  await new Promise((ok) => setTimeout(ok, 200));
  assert.throws(() => process.kill(pid, 0));
});
test("checagem abortada pelo sinal: mata a árvore e volta como interrompida", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chec-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const arq = join(dir, "pid.txt");
  const parar = new AbortController();
  const rodando = rodarChecagem({
    cwd, ambiente: { PIDFILE: arq }, sinal: parar.signal,
    checagem: 'node -e "require(\'fs\').writeFileSync(process.env.PIDFILE,String(process.pid));setTimeout(()=>{},30000)"',
  });
  const ate = Date.now() + 5000;
  while (!existsSync(arq) && Date.now() < ate) await new Promise((ok) => setTimeout(ok, 20));
  const ini = Date.now();
  parar.abort();
  const r = await rodando;
  assert.deepEqual(r, { ok: false, saida: "checagem interrompida", assinatura: "checagem interrompida", interrompida: true });
  assert.ok(Date.now() - ini < 2000);
  const pid = Number(readFileSync(arq, "utf8"));
  await new Promise((ok) => setTimeout(ok, 200));
  assert.throws(() => process.kill(pid, 0));
  assert.equal((await rodarChecagem({ cwd, checagem: 'node -e "0"', sinal: AbortSignal.abort() })).saida, "checagem interrompida");
});
test("assinatura ignora números", () => {
  assert.equal(assinaturaDaFalha("falhou em 12ms"), assinaturaDaFalha("falhou em 47ms"));
  assert.notEqual(assinaturaDaFalha("falhou em 12ms"), assinaturaDaFalha("outra coisa"));
});
test("checagemDoBrain embrulha o portão", async () => {
  assert.deepEqual(await checagemDoBrain({ cwd, portao: async () => ({ ok: true }) }), { ok: true, saida: "", assinatura: "" });
  const r = await checagemDoBrain({ cwd, portao: async () => ({ ok: false, erro: "lint falhou:\nlinha 3" }) });
  assert.equal(r.ok, false);
  assert.match(r.saida, /lint falhou/);
  assert.equal(r.assinatura, assinaturaDaFalha(r.saida));
});

test("checagemDoBrain com o Parar: o sinal chega ao portão e o parado volta como checagem interrompida", async () => {
  const parar = new AbortController();
  let visto = null;
  const r = await checagemDoBrain({ cwd, sinal: parar.signal, portao: async (o) => { visto = o.sinal; return { ok: false, parado: true, erro: "parado pelo dono" }; } });
  assert.equal(visto, parar.signal);
  assert.equal(r.interrompida, true); assert.equal(r.ok, false);
});

test("node_modules por atalho: o preparo não esvazia o alvo", async (t) => {
  const base = mkdtempSync(join(tmpdir(), "atalho-")); t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const motor = join(base, "motor"), cwd = join(base, "card");
  mkdirSync(join(motor, "node_modules", "pg"), { recursive: true }); mkdirSync(cwd);
  writeFileSync(join(motor, "node_modules", "pg", "index.js"), "");
  symlinkSync(join(motor, "node_modules"), join(cwd, "node_modules"), "junction");
  // O mesmo efeito do `npm ci`: esvazia node_modules e instala de novo.
  writeFileSync(join(cwd, "instalar.mjs"), 'import { mkdirSync, readdirSync, rmSync } from "node:fs"; mkdirSync("node_modules", { recursive: true }); for (const n of readdirSync("node_modules")) rmSync(`node_modules/${n}`, { recursive: true }); mkdirSync("node_modules/novo");');
  const r = await rodarChecagem({ cwd, preparo: "node instalar.mjs", checagem: "node -e 0" });
  assert.equal(r.ok, true);
  assert.equal(existsSync(join(motor, "node_modules", "pg", "index.js")), true);
  assert.equal(lstatSync(join(cwd, "node_modules")).isSymbolicLink(), false);
  assert.equal(existsSync(join(cwd, "node_modules", "novo")), true);
});

test("coletorDeFalhas guarda só as linhas de falha, com a linha partida entre pedaços", () => {
  const c = coletorDeFalhas();
  c.escrever("✔ passa (1ms)\n  ✖ que");
  c.escrever("bra (2ms)\ntest at ops/a.test.mjs:3:1\nlixo\nℹ fail 1");
  assert.equal(c.texto(), "  ✖ quebra (2ms)\ntest at ops/a.test.mjs:3:1\nℹ fail 1");
});

test("checagem vermelha com saída longa: as linhasDeFalha guardam a falha do começo que a saída cortou", async () => {
  const script = "console.log('not ok 1 - primeira'); console.log('x'.repeat(20000)); console.log('not ok 2 - ultima'); process.exit(1)";
  const r = await rodarChecagem({ cwd, checagem: `node -e "${script}"` });
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.saida, /primeira/);
  assert.equal(r.linhasDeFalha, "not ok 1 - primeira\nnot ok 2 - ultima");
});

test("banco: só o de teste chega, só a quem o recebe e só ao comando dos testes; o de verdade e os outros segredos, nunca; a senha não sai na saída", async (t) => {
  const banco = "postgres://u:senhadoteste@127.0.0.1:5432/brain_teste";
  const antes = { ...process.env };
  t.after(() => { for (const k of ["BRAIN_DB_URL", "BRAIN_DB_URL_TESTE", "GH_TOKEN"]) if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; });
  Object.assign(process.env, { BRAIN_DB_URL: "postgres://u:x@127.0.0.1:5432/brain", BRAIN_DB_URL_TESTE: banco, GH_TOKEN: "ghp_falso" });
  const mostrar = (fim) => `node -e "const e=process.env;console.log('[' + [e.BRAIN_DB_URL_TESTE, e.BRAIN_DB_URL, e.GH_TOKEN].map((v) => v ? 'tem' : 'nada').join() + ']', '✖ ' + e.BRAIN_DB_URL_TESTE);console.log('✖ ' + e.BRAIN_DB_URL_TESTE);process.exit(${fim})"`;
  const r = await rodarChecagem({ cwd, checagem: mostrar(1), banco });
  assert.match(r.saida, /\[tem,nada,nada\]/);
  assert.doesNotMatch(r.saida + r.linhasDeFalha, /senhadoteste/); assert.match(r.linhasDeFalha, /•••/);
  assert.match((await rodarChecagem({ cwd, preparo: mostrar(1), checagem: "node -e 0", banco })).saida, /\[nada,nada,nada\]/, "o preparo não recebe");
  assert.match((await rodarChecagem({ cwd, checagem: mostrar(1) })).saida, /\[nada,nada,nada\]/, "sem `banco`, nem os testes");
});

test("bancoDaChecagem: só com o código do card falando da variável; apontando para o banco de verdade, ou sem dar para comparar, não vai", (t) => {
  const url = "postgres://t:s@127.0.0.1:5432/brain_teste", dir = mkdtempSync(join(tmpdir(), "chec-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const git = (...a) => assert.equal(spawnSync("git", a, { cwd: dir }).status, 0);
  const da = (env, usa = () => true) => bancoDaChecagem(dir, { env, usa });
  assert.equal(da({ BRAIN_DB_URL_TESTE: url, BRAIN_DB_URL: "postgres://a:b@127.0.0.1:5432/brain" }), url);
  assert.equal(da({ BRAIN_DB_URL_TESTE: url }), url);
  for (const real of [url, "postgres://outro:senha@localhost/brain_teste", "postgresql://a@[::1]:5432/brain_teste?sslmode=disable", "host=127.0.0.1 dbname=x"]) assert.equal(da({ BRAIN_DB_URL_TESTE: url, BRAIN_DB_URL: real }), null, real);
  // Outro banco, mas com um usuário que abre o de verdade: não vai. Em outro servidor, vai.
  for (const teste of ["postgres://a:b@localhost:5432/brain_teste", "postgres://postgres:x@127.0.0.1:5432/brain_teste", "postgres://127.0.0.1/brain_teste"]) assert.equal(da({ BRAIN_DB_URL_TESTE: teste, BRAIN_DB_URL: "postgres://a:b@127.0.0.1:5432/brain" }), null, teste);
  assert.equal(da({ BRAIN_DB_URL_TESTE: "postgres://postgres:x@127.0.0.1:55499/brain_teste", BRAIN_DB_URL: "postgres://a:b@127.0.0.1:5432/brain" }), "postgres://postgres:x@127.0.0.1:55499/brain_teste");
  assert.equal(da({ BRAIN_DB_URL: url }), null); assert.equal(da({ BRAIN_DB_URL_TESTE: " " }), null);
  git("init", "-q"); writeFileSync(join(dir, "a.mjs"), "// nada\n"); git("add", "-A");
  assert.equal(bancoDaChecagem(dir, { env: { BRAIN_DB_URL_TESTE: url } }), null, "projeto que não usa");
  writeFileSync(join(dir, "b.test.mjs"), "process.env.BRAIN_DB_URL_TESTE;\n"); git("add", "-A");
  assert.equal(bancoDaChecagem(dir, { env: { BRAIN_DB_URL_TESTE: url } }), url);
});

test("testes pulados: a conta do resumo de cada ferramenta, e a checagem verde a leva", async () => {
  assert.equal(testesPulados("ℹ tests 578\nℹ pass 216\nℹ skipped 362\n"), 362);
  assert.equal(testesPulados("# skipped 2\n...\n# skipped 3\n"), 5, "um resumo por `node --test`");
  assert.equal(testesPulados("# skipped 0\npulei 9 skipped rows"), 0);
  assert.equal(testesPulados("===== 10 passed, 3 skipped in 0.5s ====="), 3);
  assert.equal(testesPulados(" Test Files  8 skipped (9)\n      Tests  5 passed | 2 skipped (7)"), 2);
  assert.equal(testesPulados("test result: ok. 5 passed; 0 failed; 4 ignored; 0 measured"), 4);
  assert.equal(testesPulados("Tests run: 5, Failures: 0, Skipped: 1\nTests run: 5, Failures: 0, Skipped: 1"), 1);
  assert.equal(testesPulados("ok"), 0); assert.equal(testesPulados(undefined), 0);
  assert.equal((await rodarChecagem({ cwd, checagem: "node -e \"console.log('# skipped 4')\"" })).pulados, 4);
  assert.ok(!("pulados" in (await rodarChecagem({ cwd, checagem: "node -e 0" }))));
});

test("a marca da checagem: o shell líder guarda o id na linha de comando, e o código e a saída do comando passam iguais", async () => {
  assert.equal(comandoComMarca("npm test", "abc-1", "linux"), ": revy-checagem abc-1\n{ npm test\n}\nexit $?");
  assert.equal(comandoComMarca("npm test", "abc-1", "win32"), "npm test");
  assert.equal(comandoComMarca("npm test", null, "linux"), "npm test");
  assert.equal(comandoComMarca("npm test", "x\nrm -rf", "linux"), "npm test", "só id entra na linha");
  const pids = [];
  const r = await rodarChecagem({ cwd, escopo: { teto: "0" }, marca: "abc-1", aoProcesso: (p) => pids.push(p.pid), preparo: "node -e 0", checagem: 'node -e "console.log(7);process.exit(3)"' });
  assert.equal(r.codigo, 3); assert.match(r.saida, /7/);
  assert.equal(pids.length, 2); assert.ok(pids.every(Number.isInteger));
});

test("teste que passa e deixa um servidor vivo: a checagem acaba com o código do comando, sem esperar o teto", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chec-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  writeFileSync(join(dir, "servidor.mjs"), 'import { writeFileSync } from "node:fs"; writeFileSync("pid.txt", String(process.pid)); setTimeout(() => process.exit(0), 15000);');
  writeFileSync(join(dir, "teste.mjs"), 'import { spawn } from "node:child_process"; import { existsSync } from "node:fs"; spawn(process.execPath, ["servidor.mjs"], { stdio: "inherit", detached: process.platform === "win32" }).unref(); console.log("ok 1 - passou"); const r = setInterval(() => { if (existsSync("pid.txt")) { clearInterval(r); process.exit(Number(process.argv[2])); } }, 20);');
  for (const codigo of [0, 3]) {
    rmSync(join(dir, "pid.txt"), { force: true });
    const ini = Date.now();
    const r = await rodarChecagem({ cwd: dir, tempoMs: 12_000, checagem: `node teste.mjs ${codigo}` });
    assert.equal(r.ok, codigo === 0); assert.match(r.saida, /passou/);
    assert.ok(Date.now() - ini < 9000, `levou ${Date.now() - ini} ms`);
    const pid = Number(readFileSync(join(dir, "pid.txt"), "utf8"));
    // No POSIX o que sobrou morre com o grupo; no Windows o pai já saiu e não há árvore para descer.
    if (process.platform !== "win32") { await new Promise((ok) => setTimeout(ok, 200)); assert.throws(() => process.kill(pid, 0)); }
    else process.kill(pid);
  }
});

test("tempo esgotado: a saída diz onde o teste estava, e a assinatura segue a mesma", async () => {
  const r = await rodarChecagem({ cwd, tempoMs: 1500, checagem: "node -e \"console.log('rodando o teste da agenda');setTimeout(()=>{},30000)\"" });
  assert.equal(r.assinatura, "tempo esgotado");
  assert.match(r.saida, /rodando o teste da agenda[\s\S]*tempo esgotado$/);
});

// O systemd-run e o systemctl falsos. `rodar(filho, args)`: o papel do comando dentro do scope.
function noScope(t, rodar) {
  reiniciarSondaSystemd(); t.after(() => reiniciarSondaSystemd());
  const paradas = [], comandos = [];
  const spawn = (cmd, args, o) => {
    const f = new EventEmitter();
    f.stdout = new EventEmitter(); f.stderr = new EventEmitter(); f.stdout.setEncoding = () => {}; f.kill = () => {};
    if (cmd === "systemctl") { paradas.push(args.join(" ")); setImmediate(() => f.emit("close", 0)); return f; }
    comandos.push({ cmd, args, o }); setImmediate(() => rodar(f, args)); return f;
  };
  return { paradas, comandos, escopo: { teto: "2500M", plataforma: "linux", temSystemdRun: true, envPainel: { XDG_RUNTIME_DIR: "/run/user/1" }, sondar: () => ({ ok: true }), spawn } };
}

test("no Linux com systemd: preparo e checagem saem num scope próprio, sem pid no card, e o scope é parado no fim", async (t) => {
  const m = noScope(t, (f) => { f.stdout.emit("data", "ok 1 - a\n"); f.emit("exit", 0); f.emit("close", 0); });
  const pids = [];
  const r = await rodarChecagem({ cwd, preparo: "npm ci", checagem: "npm test && echo fim", escopo: m.escopo, marca: "abc", aoProcesso: (p) => pids.push(p) });
  assert.equal(r.ok, true); assert.deepEqual(pids, []);
  assert.deepEqual(m.comandos.map((c) => [c.cmd, c.args.at(-1), c.o.shell]), [["systemd-run", "npm ci", undefined], ["systemd-run", "npm test && echo fim", undefined]]);
  assert.equal(m.paradas.length, 2); assert.match(m.paradas[0], /^--user stop brain-claude-checagem-\S+\.scope$/);
});

test("no scope: tempo esgotado e Parar param o scope", async (t) => {
  const lento = noScope(t, () => {});
  assert.equal((await rodarChecagem({ cwd, checagem: "npm test", tempoMs: 50, escopo: lento.escopo })).assinatura, "tempo esgotado");
  assert.equal(lento.paradas.length, 1);
  const parado = noScope(t, () => {}), parar = new AbortController();
  const p = rodarChecagem({ cwd, checagem: "npm test", sinal: parar.signal, escopo: parado.escopo });
  setTimeout(() => parar.abort(), 30);
  assert.equal((await p).interrompida, true); assert.equal(parado.paradas.length, 1);
});

test("no scope: morte por falta de memória volta em palavras, não como teste que falhou", async (t) => {
  const m = noScope(t, (f, args) => { f.stdout.emit("data", "not ok 1 - a\n"); f.stderr.emit("data", `${args.find((a) => a.includes("oom_kill")).match(/echo (\S+)/)[1]}\n`); f.emit("exit", 1); f.emit("close", 1); });
  const r = await rodarChecagem({ cwd, checagem: "npm test", escopo: m.escopo });
  assert.equal(r.ok, false); assert.equal(r.semMemoria, true);
  assert.match(r.saida, /not ok 1 - a[\s\S]*Faltou memória/); assert.doesNotMatch(r.saida, /oom_kill|revy-sem/);
  const morto = noScope(t, (f) => { f.emit("exit", null, "SIGKILL"); f.emit("close", null, "SIGKILL"); });
  assert.equal((await rodarChecagem({ cwd, checagem: "npm test", escopo: morto.escopo })).semMemoria, true);
  assert.equal((await checagemDoBrain({ cwd, portao: async () => ({ ok: false, semMemoria: true, erro: "Faltou memória" }) })).semMemoria, true);
});
