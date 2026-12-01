import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { comandos } from "./navegador-pc.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));

test("navegador-pc: comandos usam a porta do env, o host loopback e o destino do SSH", () => {
  const raiz = join("x", "raiz");
  const padrao = comandos({ env: {}, node: "node", raiz });
  assert.deepEqual(padrao.mcp, ["node", [join(raiz, "node_modules", "@playwright", "mcp", "cli.js"), "--extension", "--port", "8931", "--host", "127.0.0.1"]]);
  assert.deepEqual(padrao.tunel, ["ssh", ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-R", "8931:127.0.0.1:8931", "gustavo@203.0.113.10"]]);

  const c = comandos({ env: { NAVEGADOR_PC_PORTA: "9000", NAVEGADOR_PC_SSH: "eu@vps" }, node: "node", raiz });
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
