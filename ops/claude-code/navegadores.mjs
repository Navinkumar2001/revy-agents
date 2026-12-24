// Navegadores que o Claude Code do painel pode usar (seletor do chat). Módulo puro: quem chama injeta env, plataforma e sonda.
import { homedir } from "node:os";
import { join } from "node:path";
import { raizDoMotor, raizDoWorkspace } from "../comum/raizes.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { portaDoGateway } from "../comum/portas.mjs";
import { perfilNavegador } from "../conexoes/navegador-mcp.mjs";
import { noApp } from "../conexoes/navegador-local.mjs";
import { VARIAVEL_LIMPO } from "../conexoes/navegador-trava.mjs";
import { configDoGoogle } from "../../site/servidor/google-login.mjs";

export const NAVEGADORES = Object.freeze([
  Object.freeze({ id: "nenhum", nome: "nenhum" }),
  Object.freeze({ id: "vps-playwright", nome: "VPS · Playwright" }),
  Object.freeze({ id: "pc-playwright", nome: "PC · Playwright" }),
  Object.freeze({ id: "local-playwright", nome: "do app" }),
]);

// Onde o motor roda decide a lista e o padrão de toda conversa (o seletor sumiu do Chat em 7 dez 2026). Na VPS, o Chromium
// do serviço navegador e o do PC pelo túnel. No app de desktop (navegador-local.mjs) não há serviço da VPS nem túnel: o
// Chromium do app, que abre na tela da pessoa.
const DA_VPS = ["nenhum", "vps-playwright", "pc-playwright"];
const DO_APP = ["nenhum", "local-playwright"];
// No container roda o mesmo serviço da VPS; o túnel do PC, não.
const DO_CONTAINER = ["nenhum", "vps-playwright"];
const noContainer = (env) => env.BRAIN_SUPERVISOR === "docker";
export const navegadoresDoLugar = (env = process.env) => NAVEGADORES.filter((n) => (noApp(env) ? DO_APP : noContainer(env) ? DO_CONTAINER : DA_VPS).includes(n.id));
export const navegadorPadrao = (env = process.env) => (noApp(env) ? "local-playwright" : "vps-playwright");
// A escolha guardada na conversa, se vale onde o motor roda; senão (nada guardado, ou a escolha de outro lugar) o padrão.
export const navegadorDaConversa = (guardado, env = process.env) => (navegadoresDoLugar(env).some((n) => n.id === guardado) ? guardado : navegadorPadrao(env));
// Abre sob demanda, na primeira ação de navegador (o porteiro de navegador-local.mjs): não há serviço para sondar antes.
export const SOB_DEMANDA = "local-playwright";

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

// O Chromium do MCP roda fora do sandbox do Claude Code: bloqueia painel (nesta máquina e no domínio público), gateway e noVNC.
// E o endereço do "Continuar com Google": com a conta da pessoa aberta nele, seria um jeito de entrar no painel por ela.
// O Playwright casa origem exata (esquema + host + porta) e não olha redirecionamento: a trava completa é a
// ops/conexoes/navegador-trava.mjs, que lê esta mesma lista e entra em todo navegador por argsDaTrava.
export function origensBloqueadas(env = process.env) {
  const painel = Number(env.PAINEL_PORT) || PORTA_PAINEL_PADRAO;
  return [...new Set([painel, portaDoGateway(env), 6080])]
    .flatMap(p => [`http://127.0.0.1:${p}`, `http://localhost:${p}`, `http://[::1]:${p}`, `http://0.0.0.0:${p}`])
    .concat(dominioDoPainel(env), configDoGoogle(env)?.entrada ?? []).join(";");
}
function dominioDoPainel(env) {
  const d = String(env.PAINEL_DOMINIO ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return d ? [`https://${d}`] : [];
}
export const argsDaTrava = (env = process.env, motor = raizDoMotor()) => ["--init-page", join(motor, "ops", "conexoes", "navegador-trava.mjs"), "--blocked-origins", origensBloqueadas(env)];

// Config de MCP (vai em --mcp-config) para o navegador escolhido; `nenhum` não leva MCP.
// `raiz` (workspace) só serve ao do app: o perfil padrão sai do cliente.json, e nunca fica dentro do repositório.
export function configMcp(id, { motor = raizDoMotor(), env = process.env, home = homedir(), node = process.execPath, raiz = raizDoWorkspace() } = {}) {
  if (id === "nenhum") return null;
  if (id === "vps-playwright") {
    return { mcpServers: { navegador: {
      command: node,
      args: [join(motor, "node_modules", "@playwright", "mcp", "cli.js"),
        // O Chromium é externo (serviço navegador, na tela :99) e sobrevive ao fim do MCP.
        "--cdp-endpoint", `http://127.0.0.1:${portaCdpVps(env)}`,
        // Capturas e rastros automáticos ficam fora da worktree (o Claude Code roda `git add -A` nela).
        "--output-dir", join(home, ".cache", "brain", "navegador-claude-code"),
        ...argsDaTrava(env, motor)],
    } } };
  }
  if (id === "pc-playwright") return { mcpServers: { navegador: { type: "http", url: `http://127.0.0.1:${portaDoPc(env)}/mcp` } } };
  if (id === "local-playwright") {
    // O `claude` passa ao MCP só o ambiente da allowlist (ambiente.mjs): o perfil e a pasta do Chromium vão aqui.
    const navegadores = env.PLAYWRIGHT_BROWSERS_PATH?.trim();
    return { mcpServers: { navegador: {
      command: node,
      args: [join(motor, "ops", "conexoes", "navegador-local.mjs"),
        "--output-dir", join(home, ".cache", "brain", "navegador-claude-code"),
        ...argsDaTrava(env, motor)],
      env: { BRAIN_NAVEGADOR_PERFIL: perfilNavegador(raiz, env, home), ...(navegadores && { PLAYWRIGHT_BROWSERS_PATH: navegadores }) },
    } } };
  }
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
      ...argsDaTrava(env, motor)],
    env: { [VARIAVEL_LIMPO]: "1" },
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
  if (noApp(env)) return navegadoresDoLugar(env).map(({ id, nome }) => ({ id, nome, ok: true }));
  const [vpsOk, pcOk] = await Promise.all([
    sondar(portaCdpVps(env), { caminho: "/json/version", soSucesso: true }),
    sondar(portaDoPc(env)),
  ]);
  return navegadoresDoLugar(env).map(({ id, nome }) => {
    if (id === "vps-playwright" && !vpsOk) return { id, nome, ok: false, motivo: noContainer(env) ? "Navegador desligado. Se o .env do compose tem REVY_NAVEGADOR=0, tire a linha e rode docker compose up -d." : `Navegador da VPS desligado: ligue o serviço ${lerCliente().prefixoUnits}navegador.` };
    if (id === "pc-playwright" && !pcOk) return { id, nome, ok: false, motivo: "PC desconectado: rode o navegador-pc no Windows." };
    return { id, nome, ok: true };
  });
}
