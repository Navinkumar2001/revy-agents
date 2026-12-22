// Ambiente do filho `claude` e do portão do brain: allowlist. O painel sobe com --env-file=.env, então herdar o
// process.env entregaria ao modelo (e a qualquer código que ele escreva e rode) todo segredo do .env e o GH_TOKEN.
// O servidor, que empurra e abre o PR, segue com o ambiente dele. O `claude` acha o login pelo HOME.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { JANELA_DE_COMPACTACAO } from "../agente/modelo.mjs";
import { fuso } from "../comum/fuso.mjs";

// Todo `claude` do painel compacta perto de 400 mil tokens (modelo.mjs): o Claude Code usa min(janela do modelo, este valor).
export const COMPACTACAO = Object.freeze({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(JANELA_DE_COMPACTACAO) });

const EXATAS = new Set([
  "PATH", "HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "USER", "LOGNAME", "LANG", "TZ", "TERM", "TMPDIR", "SHELL", "CLAUDE_CONFIG_DIR",
  // Windows (nos testes e no PC do dono)
  "USERPROFILE", "SYSTEMROOT", "SystemRoot", "APPDATA", "LOCALAPPDATA", "PATHEXT", "COMSPEC", "TEMP", "TMP", "HOMEDRIVE", "HOMEPATH", "Path",
  // App de desktop (modo B): o bash do MinGit dele, e o `node` dos hooks, que é o próprio app rodando como Node.
  "CLAUDE_CODE_GIT_BASH_PATH", "ELECTRON_RUN_AS_NODE",
]);
// XDG_RUNTIME_DIR fica de fora: com ele o código do modelo falaria com o systemd --user.
const PREFIXOS = ["LC_"];

let vazia = null;
// Pasta vazia, só para o `gh` do filho não achar o login do dono (GH_TOKEN e GITHUB_TOKEN também ficam de fora).
// Uma por processo node; sai junto quando o processo termina (melhor esforço: SIGKILL deixa a pasta vazia para trás).
export function pastaGhVazia() {
  if (vazia) return vazia;
  vazia = mkdtempSync(join(tmpdir(), "cc-gh-vazio-"));
  const pasta = vazia;
  process.once("exit", () => { try { rmSync(pasta, { recursive: true, force: true }); } catch { /* melhor esforço */ } });
  return vazia;
}

// Sessão liberada fora do repo só leitura (sem sandbox, decisão do dono, 01 dez 2026): o ambiente inteiro do painel, menos
// chave de API (o Claude Code cobraria da API em vez da assinatura). Mantém XDG_RUNTIME_DIR, DBUS e GH_TOKEN.
const SEM_CHAVE = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN_API_KEY"];
export function ambienteLivre(env = process.env) {
  const saida = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === "string" && !SEM_CHAVE.includes(k)) saida[k] = v;
  // Vale para o painel (a imagem Docker sobe com ela), não para o projeto em que o claude trabalha: com ela o `npm install` pula as
  // devDependencies, e o app e os testes do repo não sobem.
  if (saida.NODE_ENV === "production") delete saida.NODE_ENV;
  return { ...saida, ...COMPACTACAO };
}

export function ambienteDoFilho(env = process.env, { ghConfigDir = pastaGhVazia() } = {}) {
  const saida = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== "string") continue;
    if (EXATAS.has(k) || PREFIXOS.some((p) => k.startsWith(p))) saida[k] = v;
  }
  saida.GH_CONFIG_DIR = ghConfigDir;
  saida.GIT_TERMINAL_PROMPT = "0";
  return { ...saida, ...COMPACTACAO };
}

// Modo restrito (rodadas da prospecção, que leem dado de terceiro): só o que o `claude` precisa para subir. A pasta da rodada
// é a home e o tmp; o login vem de `configDir` (pasta da conta) ou da chave do `provedor`. Nada do painel além disso.
const DO_WINDOWS = ["SYSTEMROOT", "SystemRoot", "WINDIR", "PATHEXT", "COMSPEC"];
export function ambienteRestrito(env, { pasta, provedor = null, configDir = null, plataforma = process.platform }) {
  const windows = plataforma === "win32";
  const saida = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== "string") continue;
    if (k === "PATH" || k === "Path" || k === "LANG" || k.startsWith("LC_") || (windows && DO_WINDOWS.includes(k))) saida[k] = v;
  }
  saida.TZ = fuso();
  Object.assign(saida, COMPACTACAO);
  const tmp = (windows ? win32 : posix).join(pasta, "tmp");
  saida.HOME = pasta;
  if (windows) {
    saida.USERPROFILE = pasta; saida.TEMP = tmp; saida.TMP = tmp;
    // O libuv completa HOMEDRIVE/HOMEPATH com os do painel quando faltam, e o claude acha a home real por eles: apontam para a pasta.
    const { root } = win32.parse(pasta);
    saida.HOMEDRIVE = root.slice(0, 2); saida.HOMEPATH = `\\${pasta.slice(root.length)}`;
  } else saida.TMPDIR = tmp;
  if (configDir) saida.CLAUDE_CONFIG_DIR = configDir;
  if (provedor) {
    saida.ANTHROPIC_BASE_URL = provedor.baseUrl; saida.ANTHROPIC_API_KEY = provedor.chave;
    // O claude não conhece o id do modelo do provedor e assumiria 1M de contexto: a janela real vai pela variável (como em rodar).
    if (provedor.janela) saida.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(provedor.janela);
  }
  return saida;
}

// Config do git pelo ambiente (GIT_CONFIG_COUNT/KEY_n/VALUE_n, escopo de linha de comando: vale como config protegida).
// Soma depois das entradas que o ambiente já traz, nunca sobrescreve. Contagem torta lança (o git a recusaria e seguiria sem nada).
export function somarConfigGit(env, pares) {
  const atual = env.GIT_CONFIG_COUNT;
  const n = atual === undefined || atual === "" ? 0 : /^\d+$/.test(atual) ? Number(atual) : NaN;
  if (!Number.isInteger(n)) throw new Error("GIT_CONFIG_COUNT inválido no ambiente");
  const saida = { ...env };
  pares.forEach(([k, v], i) => { saida[`GIT_CONFIG_KEY_${n + i}`] = k; saida[`GIT_CONFIG_VALUE_${n + i}`] = v; });
  saida.GIT_CONFIG_COUNT = String(n + pares.length);
  return saida;
}
