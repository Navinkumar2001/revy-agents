// Navegadores que o Claude Code do painel pode usar (seletor do chat). Módulo puro: quem chama injeta env, plataforma e sonda.
import { homedir } from "node:os";
import { join } from "node:path";
import net from "node:net";

export const NAVEGADORES = Object.freeze([
  Object.freeze({ id: "nenhum", nome: "nenhum" }),
  Object.freeze({ id: "vps-playwright", nome: "VPS · Playwright" }),
  Object.freeze({ id: "pc-playwright", nome: "PC · Playwright" }),
]);

const PORTA_PADRAO = 8931;

// Porta local do túnel que leva ao navegador do PC. Valor fora de 1024-65535 ou não inteiro volta ao padrão.
export function portaDoPc(env = process.env) {
  const bruto = String(env.NAVEGADOR_PC_PORTA ?? "");
  if (!/^\d+$/.test(bruto)) return PORTA_PADRAO;
  const n = Number(bruto);
  return n >= 1024 && n <= 65535 ? n : PORTA_PADRAO;
}

// Config de MCP (vai em --mcp-config) para o navegador escolhido; `nenhum` não leva MCP.
export function configMcp(id, { raiz, env = process.env, home = homedir(), node = process.execPath } = {}) {
  if (id === "nenhum") return null;
  if (id === "vps-playwright") {
    return { mcpServers: { navegador: {
      command: node,
      args: [join(raiz, "node_modules", "@playwright", "mcp", "cli.js"), "--browser", "chromium",
        "--user-data-dir", join(home, ".local", "share", "gustavo-brain", "navegador-claude-code")],
      env: { DISPLAY: ":99" },
    } } };
  }
  if (id === "pc-playwright") return { mcpServers: { navegador: { type: "http", url: `http://127.0.0.1:${portaDoPc(env)}/mcp` } } };
  throw new Error(`navegador desconhecido: ${id}`);
}

// Conecta em 127.0.0.1:<porta>; false em erro ou depois de 500 ms.
function sondarTcp(porta) {
  return new Promise(resolve => {
    const s = net.connect({ host: "127.0.0.1", port: porta });
    const fim = ok => { s.destroy(); resolve(ok); };
    s.setTimeout(500, () => fim(false));
    s.once("connect", () => fim(true));
    s.once("error", () => fim(false));
  });
}

export async function disponiveis({ env = process.env, plataforma = process.platform, sondar = sondarTcp } = {}) {
  const vpsOk = plataforma === "linux" && env.BRAIN_NAVEGADOR === "perfil";
  const pcOk = await sondar(portaDoPc(env));
  return NAVEGADORES.map(({ id, nome }) => {
    if (id === "vps-playwright" && !vpsOk) return { id, nome, ok: false, motivo: "Navegador da VPS indisponível: precisa de Linux com BRAIN_NAVEGADOR=perfil." };
    if (id === "pc-playwright" && !pcOk) return { id, nome, ok: false, motivo: "PC desconectado: rode o navegador-pc no Windows." };
    return { id, nome, ok: true };
  });
}
