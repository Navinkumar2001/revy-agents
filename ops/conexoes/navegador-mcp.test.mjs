import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerTokenNavegador, gravarTokenNavegador, apagarTokenNavegador, navegadoresConfigurados, limparTokenNavegador } from "./navegador-mcp.mjs";
import { arquivoConexao } from "../comum/caminhos.mjs";

const raiz = () => mkdtempSync(join(tmpdir(), "navegador-"));

test("o token fica em estado/conexoes/navegador.json, chaveado pelo perfil dono", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true }));
  assert.equal(lerTokenNavegador(r, "gustavo"), null);
  gravarTokenNavegador(r, "gustavo", "tok-abc12345");
  gravarTokenNavegador(r, "vanusa", "tok-vanusa99");
  assert.deepEqual(JSON.parse(readFileSync(arquivoConexao(r, "navegador"), "utf8")), { tokens: { gustavo: "tok-abc12345", vanusa: "tok-vanusa99" } });
  assert.equal(lerTokenNavegador(r, "gustavo"), "tok-abc12345");
  gravarTokenNavegador(r, "gustavo", "tok-novo-6789");
  assert.equal(lerTokenNavegador(r, "gustavo"), "tok-novo-6789");
  assert.equal(apagarTokenNavegador(r, "gustavo"), true);
  assert.equal(lerTokenNavegador(r, "gustavo"), null);
  assert.equal(lerTokenNavegador(r, "vanusa"), "tok-vanusa99");
  assert.equal(apagarTokenNavegador(r, "vanusa"), true);
  assert.equal(existsSync(arquivoConexao(r, "navegador")), false);
  assert.equal(apagarTokenNavegador(r, "vanusa"), false);
});

test("token e perfil inválidos são recusados", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true }));
  for (const ruim of ["", "curto", "com espaço no meio", "a\"b12345678", 7, "x".repeat(600)]) assert.throws(() => gravarTokenNavegador(r, "gustavo", ruim), /token/i, String(ruim));
  assert.throws(() => gravarTokenNavegador(r, "../x", "tok-abc12345"), /perfil/i);
});

test("navegadoresConfigurados: só donos; o painel vale mais que o .env, que serve de reserva ao primeiro dono", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true }));
  const pessoas = { ana: {}, enio: { dono: true }, gustavo: { dono: true } };
  assert.deepEqual(navegadoresConfigurados(r, pessoas, {}), {});
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { PLAYWRIGHT_MCP_EXTENSION_TOKEN: "  " }), {});
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" }), { enio: "env" });
  gravarTokenNavegador(r, "gustavo", "tok-abc12345");
  gravarTokenNavegador(r, "ana", "tok-abc12345");
  assert.deepEqual(navegadoresConfigurados(r, pessoas, {}), { gustavo: "painel" });
  gravarTokenNavegador(r, "enio", "tok-enio1234");
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" }), { enio: "painel", gustavo: "painel" });
});

test("o adaptador sobe o Playwright no modo extensão com o token do perfil, ou do .env na falta dele", async (t) => {
  const { writeFileSync } = await import("node:fs");
  const { iniciarNavegador } = await import("./navegador-mcp.mjs");
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true }));
  const cli = join(r, "cli-falso.mjs");
  writeFileSync(cli, "process.stdout.write((process.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN ?? '-') + ' ' + process.argv.slice(2).join(' '));");
  const rodar = (env) => new Promise((ok, falha) => {
    const filho = iniciarNavegador({ raiz: r, pessoa: "gustavo", env, cli, stdio: ["ignore", "pipe", "inherit"] });
    let saida = ""; filho.stdout.on("data", (d) => { saida += d; }); filho.on("error", falha); filho.on("close", () => ok(saida));
  });
  assert.match(await rodar({ PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" }), /^do-env-123 --extension /);
  gravarTokenNavegador(r, "gustavo", "tok-abc12345");
  assert.match(await rodar({ PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" }), /^tok-abc12345 --extension /);
});

test("a linha que a extensão mostra (NOME=token) vira só o token, colada ou já gravada", (t) => {
  const tok = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE";
  for (const colado of [tok, ` ${tok}\n`, `PLAYWRIGHT_MCP_EXTENSION_TOKEN=${tok}`, `export PLAYWRIGHT_MCP_EXTENSION_TOKEN="${tok}"`, `'${tok}'`])
    assert.equal(limparTokenNavegador(colado), tok, colado);
  assert.equal(limparTokenNavegador(7), "");
  const raiz = mkdtempSync(join(tmpdir(), "nav-")); t.after(() => rmSync(raiz, { recursive: true, force: true }));
  gravarTokenNavegador(raiz, "gustavo", `PLAYWRIGHT_MCP_EXTENSION_TOKEN=${tok}`);
  assert.deepEqual(JSON.parse(readFileSync(arquivoConexao(raiz, "navegador"), "utf8")), { tokens: { gustavo: tok } });
});

test("o Playwright roda na pasta de arquivos de quem pediu; o snapshot de cada página vai para a temporária, com teto", async (t) => {
  const { writeFileSync, realpathSync } = await import("node:fs");
  const { iniciarNavegador, TETO_RASCUNHO_NAVEGADOR } = await import("./navegador-mcp.mjs");
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true }));
  const cli = join(r, "cli-falso.mjs");
  writeFileSync(cli, "process.stdout.write(process.cwd() + '|' + process.argv.slice(2).join(' '));");
  const saida = await new Promise((ok, falha) => {
    const filho = iniciarNavegador({ raiz: r, pessoa: "gustavo", env: {}, cli, stdio: ["ignore", "pipe", "inherit"], temporaria: join(r, "tmp") });
    let s = ""; filho.stdout.on("data", (d) => { s += d; }); filho.on("error", falha); filho.on("close", () => ok(s));
  });
  const pasta = realpathSync(join(r, "privado/gustavo/arquivos"));
  const rascunho = realpathSync(join(r, "tmp/brain-navegador/gustavo"));
  const [cwd, args] = saida.split("|");
  assert.equal(realpathSync(cwd), pasta);
  assert.equal(args, `--extension --output-dir ${rascunho} --output-max-size ${TETO_RASCUNHO_NAVEGADOR} --file-paths absolute`);
  assert.throws(() => iniciarNavegador({ raiz: r, pessoa: "../x", env: {}, cli }), /perfil inválido/);
});
