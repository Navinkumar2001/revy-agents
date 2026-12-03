// Chromium do Claude Code na tela :99 da VPS, com CDP em loopback. O systemd o mantém de pé;
// o Playwright MCP de cada conversa só conecta (--cdp-endpoint), então a página sobrevive entre mensagens.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { lerCliente, pastaNavegadorClaudeCode } from "../comum/cliente.mjs";

export function argumentosChromium({ home = homedir(), porta = 9222, cliente = lerCliente() } = {}) {
  return [
    "--no-sandbox", // o AppArmor da VPS bloqueia userns sem privilégio (o Playwright também passa isto)
    "--remote-debugging-address=127.0.0.1",
    `--remote-debugging-port=${porta}`,
    `--user-data-dir=${pastaNavegadorClaudeCode(cliente, home)}`,
    "--no-first-run", "--no-default-browser-check",
    "--window-position=0,0", "--window-size=1440,900", "--start-maximized",
    "about:blank",
  ];
}

async function principal() {
  const { chromium } = await import("playwright-core");
  const { portaCdpVps } = await import("../claude-code/navegadores.mjs");
  const filho = spawn(chromium.executablePath(), argumentosChromium({ porta: portaCdpVps(process.env) }), {
    stdio: "inherit", env: { ...process.env, DISPLAY: process.env.DISPLAY || ":99" },
  });
  for (const sinal of ["SIGTERM", "SIGINT"]) process.on(sinal, () => filho.kill(sinal));
  filho.on("error", (e) => { console.error(`navegador-vps: ${e.message}`); process.exit(1); });
  filho.on("exit", (codigo, sinal) => process.exit(codigo ?? (sinal ? 1 : 0)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
