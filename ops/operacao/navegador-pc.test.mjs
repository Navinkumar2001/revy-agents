import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EventEmitter } from "node:events";
import { comandos, iniciar } from "./navegador-pc.mjs";
import { argsDaTrava } from "../claude-code/navegadores.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));

test("navegador-pc: comandos usam a porta do env, o host loopback e o destino do SSH", () => {
  const motor = join("x", "motor");
  const padrao = comandos({ env: {}, node: "node", motor, cliente: { usuarioSsh: "dono@vps" } });
  assert.deepEqual(padrao.mcp, ["node", [join(motor, "node_modules", "@playwright", "mcp", "cli.js"), "--extension", "--port", "8931", "--host", "127.0.0.1", ...argsDaTrava({}, motor)]]);
  assert.deepEqual(padrao.tunel, ["ssh", ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-R", "8931:127.0.0.1:8931", "dono@vps"]]);

  const c = comandos({ env: { NAVEGADOR_PC_PORTA: "9000", NAVEGADOR_PC_SSH: "eu@vps" }, node: "node", motor });
  assert.ok(c.mcp[1].includes("9000"));
  assert.ok(c.tunel[1].includes("9000:127.0.0.1:9000"));
  assert.equal(c.tunel[1].at(-1), "eu@vps");
});

test("navegador-pc: sem token no ambiente o script para e explica como pegar o token", () => {
  const env = { ...process.env };
  delete env.PLAYWRIGHT_MCP_EXTENSION_TOKEN;
  const r = spawnSync(process.execPath, [join(AQUI, "navegador-pc.mjs")], { env, encoding: "utf8", timeout: 10_000 });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /PLAYWRIGHT_MCP_EXTENSION_TOKEN/);
  assert.match(r.stderr, /Playwright MCP Bridge/);
  assert.match(r.stderr, /\.env/);
});

function filhoFalso() {
  const f = new EventEmitter();
  f.exitCode = null;
  f.killed = false;
  // Como no Windows: o kill derruba o filho com código != 0.
  f.kill = () => {
    f.killed = true;
    setImmediate(() => { f.exitCode = 1; f.emit("exit", 1, null); f.emit("close", 1, null); });
  };
  return f;
}

function montar(extra = {}) {
  const filhos = [filhoFalso(), filhoFalso()];
  let i = 0;
  const proc = new EventEmitter();
  const saidas = [];
  const erros = [];
  iniciar({
    mcp: ["mcp", []], tunel: ["ssh", []],
    spawnFn: () => filhos[i++],
    proc, aviso: "AVISO", esperaMs: 30,
    erro: (m) => erros.push(m),
    sair: (c) => saidas.push(c),
    ...extra,
  });
  return { filhos, proc, saidas, erros };
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

test("navegador-pc: o aviso só sai depois que o ssh segue vivo após o spawn", async () => {
  const { filhos, erros } = montar();
  filhos[1].emit("spawn");
  assert.deepEqual(erros, [], "no spawn o -R ainda não está aberto");
  await espera(60);
  assert.deepEqual(erros, ["AVISO"]);
});

test("navegador-pc: sem aviso se o ssh morre antes do túnel subir", async () => {
  const { filhos, erros } = montar();
  filhos[1].emit("spawn");
  filhos[1].exitCode = 255;
  filhos[1].emit("exit", 255, null);
  await espera(60);
  assert.ok(!erros.includes("AVISO"));
});

test("navegador-pc: Ctrl+C sai com 0 mesmo com os filhos saindo com código != 0", async () => {
  const { filhos, proc, saidas } = montar();
  filhos[1].emit("spawn");
  proc.emit("SIGINT");
  await espera(20);
  assert.deepEqual(saidas, [0]);
});

test("navegador-pc: filho que morre sozinho com erro mantém o código do erro", async () => {
  const { filhos, saidas } = montar();
  filhos[0].exitCode = 3;
  filhos[0].emit("exit", 3, null);
  filhos[0].emit("close", 3, null);
  await espera(20);
  assert.deepEqual(saidas, [3]);
});
