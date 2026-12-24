import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GH, ambienteDoGh, baixarGh, codigoDoGh, entrarNoGithub, estadoDoGithub, ghDaPasta, navegadorPronto } from "./desenvolvedor.mjs";

test("código do gh: as duas falas que ele usa", () => {
  assert.equal(codigoDoGh("\n! One-time code (5BC6-5C40) copied to clipboard\nOpen this URL"), "5BC6-5C40");
  assert.equal(codigoDoGh("! First copy your one-time code: AB12-CD34\n"), "AB12-CD34");
  assert.equal(codigoDoGh("nada aqui"), null);
});

test("ambiente do gh: nunca abre o navegador sozinho e não leva token de fora", () => {
  const e = ambienteDoGh({ PATH: "x", GH_TOKEN: "t", GITHUB_TOKEN: "t" });
  assert.equal(e.GH_TOKEN, undefined);
  assert.equal(e.GITHUB_TOKEN, undefined);
  assert.equal(e.GH_BROWSER, "cmd /c rem");
});

test("baixar o gh: confere o sha256; zip errado não deixa nada; o certo fica com a marca da versão", async () => {
  const base = mkdtempSync(join(tmpdir(), "gh-"));
  const pasta = join(base, "gh");
  const ruim = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode("outro").buffer });
  await assert.rejects(baixarGh({ pasta, buscar: ruim }), /sha256/);
  assert.equal(existsSync(pasta), false);
  const conteudo = new TextEncoder().encode("zip");
  const fonte = { versao: "9.9.9", url: "https://x/gh.zip", sha256: createHash("sha256").update(conteudo).digest("hex") };
  const extrair = (_zip, destino) => { mkdirSync(join(destino, "bin"), { recursive: true }); writeFileSync(join(destino, "bin", "gh.exe"), ""); return { status: 0 }; };
  assert.deepEqual(await baixarGh({ pasta, fonte, buscar: async () => ({ ok: true, arrayBuffer: async () => conteudo.buffer }), extrair }), { baixou: true });
  assert.ok(existsSync(join(pasta, "versao-9.9.9")));
  assert.equal(existsSync(`${pasta}.baixando`), false);
  rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  mkdirSync(join(pasta, "bin"), { recursive: true });
  writeFileSync(ghDaPasta(pasta), "");
  writeFileSync(join(pasta, `versao-${GH.versao}`), "");
  assert.deepEqual(await baixarGh({ pasta, buscar: () => { throw new Error("não devia baixar"); } }), { baixou: false });
  rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
});

test("estado do GitHub: sem gh, fora; com gh, lê o auth status", () => {
  assert.deepEqual(estadoDoGithub({ gh: "C:\\nao\\existe\\gh.exe", env: {} }), { gh: false, logado: false, conta: null });
  const base = mkdtempSync(join(tmpdir(), "gh-"));
  const gh = join(base, "gh.exe"); writeFileSync(gh, "");
  const logado = () => ({ status: 0, stdout: "github.com\n  ✓ Logged in to github.com account ana-souza (keyring)\n", stderr: "" });
  assert.deepEqual(estadoDoGithub({ gh, env: {}, rodar: logado }), { gh: true, logado: true, conta: "ana-souza" });
  assert.deepEqual(estadoDoGithub({ gh, env: {}, rodar: () => ({ status: 1, stdout: "", stderr: "not logged" }) }), { gh: true, logado: false, conta: null });
  rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
});

test("entrar no GitHub: avisa o código uma vez, liga o git ao gh no fim e falha com a última linha", async () => {
  const processo = () => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => p.emit("exit", 1); return p; };
  let p = processo(); const codigos = [], chamadas = [];
  const login = entrarNoGithub({ gh: "gh.exe", env: { GH_TOKEN: "x" }, aoCodigo: (c) => codigos.push(c), gerar: (cmd, args, o) => { chamadas.push([args, o.env]); return p; }, rodar: (cmd, args) => { chamadas.push([args]); return { status: 0 }; } });
  p.stderr.emit("data", "! One-time code (5BC6-");
  p.stderr.emit("data", "5C40) copied\n");
  p.stdout.emit("data", "! One-time code (5BC6-5C40) de novo\n");
  p.emit("exit", 0);
  assert.deepEqual(await login.fim, { ok: true });
  assert.deepEqual(codigos, ["5BC6-5C40"]);
  assert.deepEqual(chamadas[0][0].slice(0, 2), ["auth", "login"]);
  assert.equal(chamadas[0][1].GH_TOKEN, undefined);
  assert.deepEqual(chamadas[1][0], ["auth", "setup-git", "--hostname", "github.com"]);
  p = processo();
  const outro = entrarNoGithub({ gh: "gh.exe", env: {}, gerar: () => p });
  p.stderr.emit("data", "linha 1\nerror: expirou\n");
  outro.cancelar();
  await assert.rejects(outro.fim, /expirou/);
});

test("navegador pronto: só com a pasta chromium baixada", () => {
  const base = mkdtempSync(join(tmpdir(), "nav-"));
  assert.equal(navegadorPronto(join(base, "nao")), false);
  assert.equal(navegadorPronto(base), false);
  mkdirSync(join(base, "chromium-1234"));
  assert.equal(navegadorPronto(base), true);
  rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
});
