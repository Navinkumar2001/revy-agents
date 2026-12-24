import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerTokenNavegador, gravarTokenNavegador, apagarTokenNavegador, navegadoresConfigurados, limparTokenNavegador, perfilNavegador } from "./navegador-mcp.mjs";
import { arquivoConexao } from "../comum/caminhos.mjs";

const raiz = () => mkdtempSync(join(tmpdir(), "navegador-"));

test("o token fica em estado/conexoes/navegador.json, chaveado pelo perfil dono", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const ruim of ["", "curto", "com espaço no meio", "a\"b12345678", 7, "x".repeat(600)]) assert.throws(() => gravarTokenNavegador(r, "gustavo", ruim), /token/i, String(ruim));
  assert.throws(() => gravarTokenNavegador(r, "../x", "tok-abc12345"), /perfil/i);
});

test("navegadoresConfigurados: só donos; o painel vale mais que o .env, que serve de reserva ao primeiro dono", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
  const raiz = mkdtempSync(join(tmpdir(), "nav-")); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  gravarTokenNavegador(raiz, "gustavo", `PLAYWRIGHT_MCP_EXTENSION_TOKEN=${tok}`);
  assert.deepEqual(JSON.parse(readFileSync(arquivoConexao(raiz, "navegador"), "utf8")), { tokens: { gustavo: tok } });
});

test("o Playwright roda na pasta de arquivos de quem pediu; o snapshot de cada página vai para a temporária, com teto", async (t) => {
  const { writeFileSync, realpathSync } = await import("node:fs");
  const { iniciarNavegador, TETO_RASCUNHO_NAVEGADOR } = await import("./navegador-mcp.mjs");
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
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
  assert.equal(args, `--extension --output-dir ${rascunho} --output-max-size ${TETO_RASCUNHO_NAVEGADOR} --file-paths absolute --init-page ${join(import.meta.dirname, "navegador-trava.mjs")}`);
  assert.throws(() => iniciarNavegador({ raiz: r, pessoa: "../x", env: {}, cli }), /perfil inválido/);
});

test("modo perfil (BRAIN_NAVEGADOR=perfil): o primeiro dono tem navegador sem token, painel ou .env", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const pessoas = { ana: {}, enio: { dono: true }, gustavo: { dono: true } };
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { BRAIN_NAVEGADOR: "perfil" }), { enio: "perfil" });
  gravarTokenNavegador(r, "gustavo", "tok-abc12345");
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { BRAIN_NAVEGADOR: "perfil", PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" }), { enio: "perfil" });
  assert.deepEqual(navegadoresConfigurados(r, { ana: {} }, { BRAIN_NAVEGADOR: "perfil" }), {});
  // Qualquer outro valor segue o modo extensão de hoje.
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { BRAIN_NAVEGADOR: "extensao" }), { gustavo: "painel" });
});

test("perfilNavegador: padrão em ~/.local/share/brain/navegador, BRAIN_NAVEGADOR_PERFIL troca, e nunca dentro do repositório", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.equal(perfilNavegador(r, {}, "/home/brain"), "/home/brain/.local/share/brain/navegador");
  assert.equal(perfilNavegador(r, { BRAIN_NAVEGADOR_PERFIL: " /dados/nav " }, "/home/brain"), "/dados/nav");
  assert.throws(() => perfilNavegador(r, { BRAIN_NAVEGADOR_PERFIL: join(r, "perfil") }, "/home/brain"), /repositório/);
  assert.throws(() => perfilNavegador(r, {}, r), /repositório/);
  // Relativo seria resolvido no cwd do filho (dentro do repositório): só caminho absoluto.
  for (const ruim of ["perfil", "~/x", "./x", "../x"]) assert.throws(() => perfilNavegador(r, { BRAIN_NAVEGADOR_PERFIL: ruim }, "/home/brain"), /absoluto/, ruim);
  // Pasta chamada "..perfil" dentro do repositório continua dentro dele.
  assert.throws(() => perfilNavegador(r, { BRAIN_NAVEGADOR_PERFIL: join(r, "..perfil") }, "/home/brain"), /repositório/);
});

test("modo perfil: sobe o Chromium do brain com --user-data-dir na tela :99, sem --extension nem token", async (t) => {
  const { writeFileSync, realpathSync } = await import("node:fs");
  const { iniciarNavegador } = await import("./navegador-mcp.mjs");
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const cli = join(r, "cli-falso.mjs");
  writeFileSync(cli, "process.stdout.write([process.env.DISPLAY ?? '-', process.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN ?? '-'].join(' ') + '|' + process.argv.slice(2).join(' '));");
  const perfil = join(tmpdir(), "perfil-falso-nao-criado");
  gravarTokenNavegador(r, "gustavo", "tok-abc12345");
  const saida = await new Promise((ok, falha) => {
    const env = { BRAIN_NAVEGADOR: "perfil", BRAIN_NAVEGADOR_PERFIL: perfil, PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" };
    const filho = iniciarNavegador({ raiz: r, pessoa: "gustavo", env, cli, stdio: ["ignore", "pipe", "inherit"], temporaria: join(r, "tmp") });
    let s = ""; filho.stdout.on("data", (d) => { s += d; }); filho.on("error", falha); filho.on("close", () => ok(s));
  });
  const [ambiente, args] = saida.split("|");
  assert.equal(ambiente, ":99 -");
  const rascunho = realpathSync(join(r, "tmp/brain-navegador/gustavo"));
  assert.match(args, /^--browser chromium --user-data-dir /);
  assert.ok(args.includes(`--user-data-dir ${perfil} `));
  assert.ok(!args.includes("--extension"));
  assert.ok(args.includes(`--output-dir ${rascunho} `));
  assert.ok(args.includes(`--init-page ${join(import.meta.dirname, "navegador-trava.mjs")}`), "a trava do painel entra em todo modo");
  assert.equal(existsSync(perfil), false, "o teste não cria o perfil");
});

test("app de desktop: o primeiro dono sem extensão usa o Chromium do app ('local'); extensão colada vale mais; colaborador nunca", (t) => {
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const app = { BRAIN_SUPERVISOR: "desktop" };
  const pessoas = { ana: {}, lia: { dono: true }, rui: { dono: true } };
  assert.deepEqual(navegadoresConfigurados(r, pessoas, app), { lia: "local" });
  assert.deepEqual(navegadoresConfigurados(r, { ana: {} }, app), {});
  // O modo perfil é da VPS (tela :99): no app ele não vale.
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { ...app, BRAIN_NAVEGADOR: "perfil" }), { lia: "local" });
  assert.deepEqual(navegadoresConfigurados(r, pessoas, { ...app, PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" }), { lia: "env" });
  gravarTokenNavegador(r, "lia", "tok-abc12345");
  assert.deepEqual(navegadoresConfigurados(r, pessoas, app), { lia: "painel" });
  gravarTokenNavegador(r, "ana", "tok-abc12345");
  assert.equal(navegadoresConfigurados(r, pessoas, app).ana, undefined);
  // Fora do app nada muda: sem token, sem navegador.
  apagarTokenNavegador(r, "lia");
  assert.deepEqual(navegadoresConfigurados(r, pessoas, {}), {});
});

test("modo local (BRAIN_NAVEGADOR=local): liga no porteiro por CDP, com as origens bloqueadas da config, sem extensão nem token", async (t) => {
  const { writeFileSync, realpathSync } = await import("node:fs");
  const { iniciarNavegador } = await import("./navegador-mcp.mjs");
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const cli = join(r, "cli-falso.mjs");
  writeFileSync(cli, "process.stdout.write([process.env.DISPLAY ?? '-', process.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN ?? '-'].join(' ') + '|' + process.argv.slice(2).join(' '));");
  gravarTokenNavegador(r, "lia", "tok-abc12345");
  const env = { BRAIN_NAVEGADOR: "local", PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" };
  const bloqueadas = "http://127.0.0.1:8787;http://localhost:8787";
  const saida = await new Promise((ok, falha) => {
    const filho = iniciarNavegador({ raiz: r, pessoa: "lia", env, cli, stdio: ["ignore", "pipe", "inherit"], temporaria: join(r, "tmp"), cdp: "http://127.0.0.1:40123", extras: ["--blocked-origins", bloqueadas] });
    let s = ""; filho.stdout.on("data", (d) => { s += d; }); filho.on("error", falha); filho.on("close", () => ok(s));
  });
  const [ambiente, args] = saida.split("|");
  assert.equal(ambiente, "- -");
  const rascunho = realpathSync(join(r, "tmp/brain-navegador/lia"));
  assert.match(args, /^--cdp-endpoint http:\/\/127\.0\.0\.1:40123 --cdp-timeout \d+ /);
  assert.ok(args.endsWith(`--output-dir ${rascunho} --output-max-size 20971520 --file-paths absolute --init-page ${join(import.meta.dirname, "navegador-trava.mjs")} --blocked-origins ${bloqueadas}`));
  assert.ok(!args.includes("--extension") && !args.includes("--user-data-dir"));
  assert.throws(() => iniciarNavegador({ raiz: r, pessoa: "lia", env, cli }), /porteiro/);
});

test("modo serviço (container): o primeiro dono usa o Chromium do serviço navegador, o mesmo do Claude Code, sem token", async (t) => {
  const { writeFileSync } = await import("node:fs");
  const { iniciarNavegador } = await import("./navegador-mcp.mjs");
  const r = raiz(); t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const env = { BRAIN_NAVEGADOR: "servico", PLAYWRIGHT_MCP_EXTENSION_TOKEN: "do-env-123" };
  assert.deepEqual(navegadoresConfigurados(r, { ana: {}, enio: { dono: true }, lia: { dono: true } }, env), { enio: "servico" });
  const cli = join(r, "cli-falso.mjs");
  writeFileSync(cli, "process.stdout.write((process.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN ?? '-') + ' ' + process.argv.slice(2).join(' '));");
  const saida = await new Promise((ok, falha) => {
    const filho = iniciarNavegador({ raiz: r, pessoa: "enio", env, cli, stdio: ["ignore", "pipe", "inherit"], extras: ["--blocked-origins", "http://x"] });
    let s = ""; filho.stdout.on("data", (d) => { s += d; }); filho.on("error", falha); filho.on("close", () => ok(s));
  });
  assert.match(saida, /^- --cdp-endpoint http:\/\/127\.0\.0\.1:9222 .*--blocked-origins http:\/\/x$/);
  assert.doesNotMatch(saida, /--user-data-dir|--extension/);
});
