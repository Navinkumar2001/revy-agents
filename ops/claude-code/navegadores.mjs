// Navegadores que o Claude Code do painel pode usar (seletor do chat). Módulo puro: quem chama injeta env, plataforma e sonda.
import { homedir } from "node:os";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { portaDoGateway } from "../comum/portas.mjs";

export const NAVEGADORES = Object.freeze([
  Object.freeze({ id: "nenhum", nome: "nenhum" }),
  Object.freeze({ id: "vps-playwright", nome: "VPS · Playwright" }),
  Object.freeze({ id: "pc-playwright", nome: "PC · Playwright" }),
]);

// Padrão de toda conversa do Claude Code (pedido do Gustavo, 7 dez 2026): o seletor sumiu do Chat.
export const NAVEGADOR_PADRAO = "vps-playwright";

const PORTA_PADRAO = 8931;
const PORTA_PAINEL_PADRAO = 8787;

const PORTA_CDP_PADRAO = 9222;

// Valor fora de 1024-65535 ou não inteiro volta ao padrão.
function lerPorta(bruto, padrao) {
  bruto = String(bruto ?? "");
  if (!/^\d+$/.test(bruto)) return padrao;
  const n = Number(bruto);
  return n >= 1024 && n <= 65535 ? n : padrao;
}

// Porta local do túnel que leva ao navegador do PC.
export const portaDoPc = (env = process.env) => lerPorta(env.NAVEGADOR_PC_PORTA, PORTA_PADRAO);

// Porta do CDP (loopback) do Chromium da VPS, mantido pelo serviço <prefixoUnits>navegador.
export const portaCdpVps = (env = process.env) => lerPorta(env.NAVEGADOR_VPS_CDP_PORTA, PORTA_CDP_PADRAO);

// O Chromium do MCP roda fora do sandbox do Claude Code: bloqueia painel, gateway e noVNC.
// O Playwright casa origem exata (esquema + host + porta) e não olha redirecionamento: é filtro, não fronteira.
export function origensBloqueadas(env = process.env) {
  const painel = Number(env.PAINEL_PORT) || PORTA_PAINEL_PADRAO;
  return [...new Set([painel, portaDoGateway(env), 6080])]
    .flatMap(p => [`http://127.0.0.1:${p}`, `http://localhost:${p}`, `http://[::1]:${p}`, `http://0.0.0.0:${p}`]).join(";");
}

// Config de MCP (vai em --mcp-config) para o navegador escolhido; `nenhum` não leva MCP.
export function configMcp(id, { motor = raizDoMotor(), env = process.env, home = homedir(), node = process.execPath } = {}) {
  if (id === "nenhum") return null;
  if (id === "vps-playwright") {
    const bloqueadas = origensBloqueadas(env);
    return { mcpServers: { navegador: {
      command: node,
      args: [join(motor, "node_modules", "@playwright", "mcp", "cli.js"),
        // O Chromium é externo (serviço navegador, na tela :99) e sobrevive ao fim do MCP.
        "--cdp-endpoint", `http://127.0.0.1:${portaCdpVps(env)}`,
        // Capturas e rastros automáticos ficam fora da worktree (o Claude Code roda `git add -A` nela).
        "--output-dir", join(home, ".cache", "brain", "navegador-claude-code"),
        "--blocked-origins", bloqueadas],
    } } };
  }
  if (id === "pc-playwright") return { mcpServers: { navegador: { type: "http", url: `http://127.0.0.1:${portaDoPc(env)}/mcp` } } };
  throw new Error(`navegador desconhecido: ${id}`);
}

// Navegador da etapa de QA da esteira (decisão 2 de 10 dez): o MCP lança o próprio Chromium, headless e sem sandbox
// (o AppArmor da VPS barra userns sem privilégio, como em ops/operacao/navegador-vps.mjs). Nunca --cdp-endpoint: o QA
// não usa o Chromium compartilhado. Filho do `claude`, ele mora no scope da etapa e morre com ele. `perfil` é temporário
// (quem chama apaga no fim); `saida` recebe os prints sem nome (com nome, o MCP grava na raiz do workspace).
export function configMcpDoQa({ saida, perfil, motor = raizDoMotor(), env = process.env, node = process.execPath }) {
  if (!saida || !perfil) throw new Error("configMcpDoQa precisa de saida e perfil");
  return { mcpServers: { navegador: {
    command: node,
    args: [join(motor, "node_modules", "@playwright", "mcp", "cli.js"),
      "--browser", "chromium", "--headless", "--no-sandbox",
      "--user-data-dir", perfil,
      "--output-dir", saida,
      "--blocked-origins", origensBloqueadas(env)],
  } } };
}

// Pede http://127.0.0.1:<porta><caminho>; erro de rede ou 1000 ms sem resposta é fora do ar.
// Por padrão qualquer status conta como no ar; `soSucesso` exige 2xx.
// Só conectar não basta: com o PC fora da rede o sshd da VPS pode manter o listener do -R aberto sem ninguém do outro lado.
export async function sondarHttp(porta, { caminho = "/mcp", soSucesso = false } = {}) {
  try {
    const r = await fetch(`http://127.0.0.1:${porta}${caminho}`, { signal: AbortSignal.timeout(1000) });
    r.body?.cancel().catch(() => {});
    return soSucesso ? r.ok : true;
  } catch { return false; }
}

export async function disponiveis({ env = process.env, sondar = sondarHttp } = {}) {
  const [vpsOk, pcOk] = await Promise.all([
    sondar(portaCdpVps(env), { caminho: "/json/version", soSucesso: true }),
    sondar(portaDoPc(env)),
  ]);
  return NAVEGADORES.map(({ id, nome }) => {
    if (id === "vps-playwright" && !vpsOk) return { id, nome, ok: false, motivo: `Navegador da VPS desligado: ligue o serviço ${lerCliente().prefixoUnits}navegador.` };
    if (id === "pc-playwright" && !pcOk) return { id, nome, ok: false, motivo: "PC desconectado: rode o navegador-pc no Windows." };
    return { id, nome, ok: true };
  });
}
