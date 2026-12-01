#!/usr/bin/env node
// Liga o Chrome do PC ao Claude Code da VPS: sobe o Playwright MCP em modo --extension
// (dirige o Chrome de verdade pela extensão "Playwright MCP Bridge") em 127.0.0.1:<porta>
// e abre `ssh -R` para a porta loopback da VPS chegar nele.
//
// Uso: npm run navegador:pc   (lê PLAYWRIGHT_MCP_EXTENSION_TOKEN do .env do PC)
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { portaDoPc } from "../claude-code/navegadores.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function comandos({ env = process.env, node = process.execPath, raiz = RAIZ } = {}) {
  const porta = portaDoPc(env);
  return {
    mcp: [node, [join(raiz, "node_modules", "@playwright", "mcp", "cli.js"), "--extension", "--port", String(porta), "--host", "127.0.0.1"]],
    tunel: ["ssh", ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-R", `${porta}:127.0.0.1:${porta}`, env.NAVEGADOR_PC_SSH ?? "gustavo@203.0.113.10"]],
  };
}

const SEM_TOKEN = `falta PLAYWRIGHT_MCP_EXTENSION_TOKEN no ambiente.
Como pegar: instale a extensão "Playwright MCP Bridge" no Chrome, copie o token que ela mostra
e ponha no .env deste PC: PLAYWRIGHT_MCP_EXTENSION_TOKEN=...`;

const AVISO = `ATENCAO: a porta loopback da VPS agora chega no Chrome deste PC. Qualquer processo da VPS
(inclusive o Bash de outra conversa do Claude Code) alcança este Chrome enquanto o túnel estiver aberto.
Ctrl+C fecha.`;

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN) {
    console.error(SEM_TOKEN);
    process.exit(1);
  }
  const { mcp, tunel } = comandos();
  const filhos = [spawn(mcp[0], mcp[1], { stdio: "inherit" }), spawn(tunel[0], tunel[1], { stdio: "inherit" })];
  let codigo = null;
  const encerrar = (c) => {
    if (codigo === null) codigo = c;
    for (const f of filhos) if (f.exitCode === null && !f.killed) f.kill();
  };
  filhos.forEach((f, i) => {
    f.on("error", (err) => { console.error(`${i ? "ssh" : "playwright-mcp"}: ${err.message}`); encerrar(1); });
    f.on("exit", (c, sinal) => encerrar(c ?? (sinal ? 1 : 0)));
  });
  filhos[1].on("spawn", () => console.error(AVISO));
  process.on("SIGINT", () => encerrar(0));
  process.on("SIGTERM", () => encerrar(0));
  let aguardando = filhos.length;
  filhos.forEach((f) => f.on("close", () => { if (--aguardando === 0) process.exit(codigo ?? 0); }));
}
