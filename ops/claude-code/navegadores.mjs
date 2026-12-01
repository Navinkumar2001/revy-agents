// Navegadores que o Claude Code do painel pode usar (seletor do chat). Módulo puro: quem chama injeta env, plataforma e sonda.
import { homedir } from "node:os";
import { join } from "node:path";

export const NAVEGADORES = Object.freeze([
  Object.freeze({ id: "nenhum", nome: "nenhum" }),
  Object.freeze({ id: "vps-playwright", nome: "VPS · Playwright" }),
  Object.freeze({ id: "pc-playwright", nome: "PC · Playwright" }),
]);

const PORTA_PADRAO = 8931;
const PORTA_PAINEL_PADRAO = 8787;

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
    const painel = Number(env.PAINEL_PORT) || PORTA_PAINEL_PADRAO;
    // O Chromium do MCP roda fora do sandbox do Claude Code: bloqueia painel, gateway e noVNC.
    // O Playwright casa origem exata (esquema + host + porta) e não olha redirecionamento: é filtro, não fronteira.
    const bloqueadas = [...new Set([painel, 18789, 6080])]
      .flatMap(p => [`http://127.0.0.1:${p}`, `http://localhost:${p}`]).join(";");
    return { mcpServers: { navegador: {
      command: node,
      args: [join(raiz, "node_modules", "@playwright", "mcp", "cli.js"), "--browser", "chromium",
        "--user-data-dir", join(home, ".local", "share", "gustavo-brain", "navegador-claude-code"),
        // Capturas e rastros automáticos ficam fora da worktree (o Claude Code roda `git add -A` nela).
        "--output-dir", join(home, ".cache", "gustavo-brain", "navegador-claude-code"),
        "--blocked-origins", bloqueadas],
      env: { DISPLAY: ":99" },
    } } };
  }
  if (id === "pc-playwright") return { mcpServers: { navegador: { type: "http", url: `http://127.0.0.1:${portaDoPc(env)}/mcp` } } };
  throw new Error(`navegador desconhecido: ${id}`);
}

// Pede http://127.0.0.1:<porta>/mcp; qualquer status conta como no ar, erro de rede ou 1000 ms sem resposta, não.
// Só conectar não basta: com o PC fora da rede o sshd da VPS pode manter o listener do -R aberto sem ninguém do outro lado.
export async function sondarHttp(porta) {
  try {
    const r = await fetch(`http://127.0.0.1:${porta}/mcp`, { signal: AbortSignal.timeout(1000) });
    r.body?.cancel().catch(() => {});
    return true;
  } catch { return false; }
}

export async function disponiveis({ env = process.env, plataforma = process.platform, sondar = sondarHttp } = {}) {
  const vpsOk = plataforma === "linux" && env.BRAIN_NAVEGADOR === "perfil";
  const pcOk = await sondar(portaDoPc(env));
  return NAVEGADORES.map(({ id, nome }) => {
    if (id === "vps-playwright" && !vpsOk) return { id, nome, ok: false, motivo: "Navegador da VPS indisponível: precisa de Linux com BRAIN_NAVEGADOR=perfil." };
    if (id === "pc-playwright" && !pcOk) return { id, nome, ok: false, motivo: "PC desconectado: rode o navegador-pc no Windows." };
    return { id, nome, ok: true };
  });
}
