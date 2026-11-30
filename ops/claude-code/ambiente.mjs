// Ambiente do filho `claude` e do portão do brain: allowlist. O painel sobe com --env-file=.env, então herdar o
// process.env entregaria ao modelo (e a qualquer código que ele escreva e rode) todo segredo do .env e o GH_TOKEN.
// O servidor, que empurra e abre o PR, segue com o ambiente dele. O `claude` acha o login pelo HOME.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const EXATAS = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "LANG", "TZ", "TERM", "TMPDIR", "SHELL", "CLAUDE_CONFIG_DIR",
  // Windows (nos testes e no PC do Gustavo)
  "USERPROFILE", "SYSTEMROOT", "SystemRoot", "APPDATA", "LOCALAPPDATA", "PATHEXT", "COMSPEC", "TEMP", "TMP", "HOMEDRIVE", "HOMEPATH", "Path",
]);
const PREFIXOS = ["LC_", "XDG_"];

let vazia = null;
// Pasta vazia, só para o `gh` do filho não achar o login do Gustavo (GH_TOKEN e GITHUB_TOKEN também ficam de fora).
export const pastaGhVazia = () => (vazia ??= mkdtempSync(join(tmpdir(), "cc-gh-vazio-")));

export function ambienteDoFilho(env = process.env, { ghConfigDir = pastaGhVazia() } = {}) {
  const saida = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== "string") continue;
    if (EXATAS.has(k) || PREFIXOS.some((p) => k.startsWith(p))) saida[k] = v;
  }
  saida.GH_CONFIG_DIR = ghConfigDir;
  saida.GIT_TERMINAL_PROMPT = "0";
  return saida;
}
