// Git que o servidor roda em pasta onde o modelo mexe (worktree da conversa, clone do repo só leitura): sem o .env no
// ambiente e sem nada que execute programa a partir da config (hooks, fsmonitor).
// Ambiente por allowlist: o que o git e o helper de credencial do gh precisam (HOME acha ~/.gitconfig e ~/.config/gh).
// GH_CONFIG_DIR: o app de desktop guarda o login do gh na pasta de dados dele (é caminho, não segredo).
export const AMBIENTE_GIT = ["PATH", "HOME", "USER", "LOGNAME", "LANG", "TZ", "SYSTEMROOT", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "PATHEXT", "COMSPEC", "GH_CONFIG_DIR"];

export function ambienteGit(extra = {}, env = process.env) {
  const base = Object.fromEntries(AMBIENTE_GIT.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
  return { ...base, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", ...extra };
}

export const SEM_HOOKS = ["-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`];
export const TRAVAS_GIT = [...SEM_HOOKS, "-c", "core.fsmonitor=false"];
