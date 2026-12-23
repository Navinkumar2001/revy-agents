#!/usr/bin/env node
// Liga o Chrome do PC ao Claude Code da VPS: sobe o Playwright MCP em modo --extension
// (dirige o Chrome de verdade pela extensão "Playwright MCP Bridge") em 127.0.0.1:<porta>
// e abre `ssh -R` para a porta loopback da VPS chegar nele.
//
// Uso: npm run navegador:pc   (lê PLAYWRIGHT_MCP_EXTENSION_TOKEN do .env do PC)
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { argsDaTrava, portaDoPc } from "../claude-code/navegadores.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";
import { lerCliente } from "../comum/cliente.mjs";

const MOTOR = raizDoMotor();

export function comandos({ env = process.env, node = process.execPath, motor = MOTOR, cliente = lerCliente() } = {}) {
  const porta = portaDoPc(env);
  return {
    mcp: [node, [join(motor, "node_modules", "@playwright", "mcp", "cli.js"), "--extension", "--port", String(porta), "--host", "127.0.0.1", ...argsDaTrava(env, motor)]],
    tunel: ["ssh", ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-R", `${porta}:127.0.0.1:${porta}`, env.NAVEGADOR_PC_SSH ?? cliente.usuarioSsh]],
  };
}

const SEM_TOKEN = `falta PLAYWRIGHT_MCP_EXTENSION_TOKEN no ambiente.
Como pegar: instale a extensão "Playwright MCP Bridge" no Chrome, copie o token que ela mostra
e ponha no .env deste PC: PLAYWRIGHT_MCP_EXTENSION_TOKEN=...`;

const AVISO = `ATENCAO: a porta loopback da VPS agora chega no Chrome deste PC. Qualquer processo da VPS
(inclusive o Bash de outra conversa do Claude Code) alcança este Chrome enquanto o túnel estiver aberto.
Ctrl+C fecha.`;

// Sobe os dois filhos e coordena aviso e código de saída. Tudo que toca o mundo entra por
// parâmetro (spawnFn, proc, erro, sair) para dar pra testar sem abrir túnel de verdade.
// Sinal de "túnel de pé": o ssh já tem ExitOnForwardFailure=yes, então se o -R falhar ele
// morre sozinho. Logo, ssh ainda vivo `esperaMs` depois do spawn conta como túnel aberto.
export function iniciar({ mcp, tunel, spawnFn = spawn, proc = process, aviso = AVISO, esperaMs = 2000, erro = console.error, sair = process.exit }) {
  const filhos = [spawnFn(mcp[0], mcp[1], { stdio: "inherit" }), spawnFn(tunel[0], tunel[1], { stdio: "inherit" })];
  let codigo = null;
  let interrompido = false;
  const encerrar = (c) => {
    if (codigo === null) codigo = c;
    for (const f of filhos) if (f.exitCode === null && !f.killed) f.kill();
  };
  // Depois de Ctrl+C/SIGTERM os filhos morrem com código != 0 (ou sinal): isso é esperado, sai 0.
  const interromper = () => { interrompido = true; encerrar(0); };
  filhos.forEach((f, i) => {
    f.on("error", (err) => { erro(`${i ? "ssh" : "playwright-mcp"}: ${err.message}`); encerrar(1); });
    f.on("exit", (c, sinal) => encerrar(c ?? (sinal ? 1 : 0)));
  });
  filhos[1].on("spawn", () => {
    const t = setTimeout(() => { if (filhos[1].exitCode === null && !filhos[1].killed && !interrompido) erro(aviso); }, esperaMs);
    t.unref?.();
  });
  proc.on("SIGINT", interromper);
  proc.on("SIGTERM", interromper);
  let aguardando = filhos.length;
  filhos.forEach((f) => f.on("close", () => { if (--aguardando === 0) sair(interrompido ? 0 : (codigo ?? 0)); }));
  return filhos;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN) {
    console.error(SEM_TOKEN);
    process.exit(1);
  }
  const { mcp, tunel } = comandos();
  iniciar({ mcp, tunel });
}
