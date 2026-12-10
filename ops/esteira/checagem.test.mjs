import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assinaturaDaFalha, checagemDoBrain, rodarChecagem } from "./checagem.mjs";

const cwd = process.cwd();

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
test("comando que trava: mata a árvore e dá tempo esgotado", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chec-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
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
  t.after(() => rmSync(dir, { recursive: true, force: true }));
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
  assert.deepEqual(r, { ok: false, saida: "checagem interrompida", assinatura: "checagem interrompida" });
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
