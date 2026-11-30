// Trava do AcmeLabs/repo-travado e do push em geral. Duas camadas usam este arquivo: o hook PreToolUse
// (trava-hook.mjs) e, por baixo, as regras de deny (permissoes.mjs). O clone ainda tem pushurl inválido (repos.mjs).
// Conservador de propósito: na dúvida, recusa. Quem empurra a branch da conversa é o servidor, nunca o Claude.
import { spawnSync } from "node:child_process";

const NOME = /(^|[\\/])repo-travado([\\/]|$)/i;
export const ehRepoTravado = (caminho) => NOME.test(String(caminho ?? ""));
const REMOTO_UB = /AcmeLabs[/:]repo-travado/i;

// O texto de mensagem de commit pode falar de "push" ou "gh": sai antes da busca.
const semMensagens = (c) => c.replace(/(?:-m|--message(?:=|\s+)|-F)\s*(?:"[^"]*"|'[^']*')/g, " ");

// O comando mais o que vem embrulhado nele: $(...), `...`, bash -c "...", eval "...".
function expandir(comando) {
  const todos = new Set([comando]);
  const fila = [comando];
  const embrulhos = [/\$\(([^()]*)\)/g, /`([^`]*)`/g, /\b(?:ba|z|da)?sh\s+(?:-\w+\s+)*-c\s+(["'])([\s\S]*?)\1/g, /\beval\s+(["'])([\s\S]*?)\1/g];
  while (fila.length && todos.size < 50) {
    const atual = fila.shift();
    for (const re of embrulhos) for (const m of atual.matchAll(re)) {
      const dentro = m[m.length - 1];
      if (dentro && !todos.has(dentro)) { todos.add(dentro); fila.push(dentro); }
    }
  }
  return [...todos];
}

const PUSH = /(^|[^\w.-])git(?:\.exe)?(?![\w-])[^\n;&|]*?(?<![\w-])push(?![\w-])/;
const GH = /(^|[\s;&|(`"'=])gh(?:\.exe)?(\s|$)/;
const GH_PERIGOSO = /(^|[\s;&|(`"'=])gh(?:\.exe)?\s+(?:pr\s+merge|repo\s+(?:delete|archive)|release\s+delete)\b/;
const HTTP_GITHUB = /\b(?:curl|wget|http|https)\b[^\n;&|]*api\.github\.com/i;
const GIT_ALTERA_REMOTO = /(^|[^\w.-])git(?:\.exe)?(?![\w-])[^\n;&|]*?(?:\bremote\s+(?:add|set-url|rename|remove|rm)\b|\bconfig\b[^\n;&|]*(?:pushurl|remote\.|url\.))/i;

export function analisar(comando, { cwd = "", remoto = "" } = {}) {
  const texto = String(comando ?? "");
  const partes = expandir(texto).map(semMensagens);
  const noUB = ehRepoTravado(cwd) || REMOTO_UB.test(String(remoto)) || /repo-travado/i.test(texto);
  const algum = (re) => partes.some((p) => re.test(p));
  if (algum(PUSH)) return { bloqueado: true, motivo: noUB ? "git push é proibido no repo-travado (só leitura)." : "git push não é do Claude: o servidor empurra a branch da conversa." };
  if (algum(GH_PERIGOSO)) return { bloqueado: true, motivo: "merge de PR e apagar repositório não são permitidos." };
  if (noUB) {
    if (algum(GH)) return { bloqueado: true, motivo: "gh é proibido no repo-travado (só leitura, sem gh pr/api/issue/repo)." };
    if (algum(HTTP_GITHUB)) return { bloqueado: true, motivo: "chamada à API do GitHub é proibida no repo-travado." };
    if (algum(GIT_ALTERA_REMOTO)) return { bloqueado: true, motivo: "o remoto do repo-travado não pode ser mexido (push desligado)." };
  }
  return { bloqueado: false, motivo: "" };
}

// Remoto do clone em `cwd`; vazio se não for repositório ou o git falhar.
export function remotoDe(cwd) {
  if (!cwd) return "";
  try {
    const r = spawnSync("git", ["-C", cwd, "remote", "get-url", "origin"], { encoding: "utf8", timeout: 2000 });
    return r.status === 0 ? r.stdout.trim() : "";
  } catch { return ""; }
}
