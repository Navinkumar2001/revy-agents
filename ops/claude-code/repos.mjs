// Repos em ~/repos/<nome>: achar o que a mensagem cita e clonar na primeira vez.
// Só a conta gacherubini e o AcmeLabs/repo-travado. O repo-travado nasce com push desligado (pushurl inválido).
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export const REPO_TRAVADO = "AcmeLabs/repo-travado";
export const PUSHURL_INVALIDA = "no-push://repo-travado-somente-leitura";
const NOME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const PERMITIDO = /^(?:gacherubini\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}|AcmeLabs\/repo-travado)$/;

export const pastaDeRepos = (env = process.env) => env.CLAUDE_REPOS_DIR?.trim() || join(homedir(), "repos");
export const listarLocais = (reposDir) => { try { return readdirSync(reposDir, { withFileTypes: true }).filter((d) => d.isDirectory() && NOME.test(d.name) && d.name !== ".worktrees").map((d) => d.name); } catch { return []; } };

const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// `apelidos`: { nome: { repo, apelidos: [] } } (config/claude-repos.json). `local`: nomes das pastas já clonadas.
// Devolve { nome, repo } (repo null = pasta que já existe) ou null para "sem repo citado".
export function acharRepo(texto, { local = [], apelidos = {} } = {}) {
  const t = String(texto ?? "");
  if (/(^|[^\w])AcmeLabs\/repo-travado(?![\w.-])/i.test(t)) return { nome: "repo-travado", repo: REPO_TRAVADO };
  const explicito = /(^|[^\w./-])gacherubini\/([A-Za-z0-9][A-Za-z0-9._-]*)(?![\w/.-])/.exec(t);
  if (explicito && NOME.test(explicito[2])) return { nome: explicito[2], repo: `gacherubini/${explicito[2]}` };
  const baixo = semAcento(t);
  const candidatos = new Set();
  for (const m of baixo.matchAll(/(?:^|[^\w])(?:no|na|em|do|da|repo|repositorio|projeto)\s+(?:(?:o|a|repo|repositorio|projeto)\s+)*([a-z0-9][a-z0-9._-]*(?:\s[a-z0-9][a-z0-9._-]*)?)/g)) {
    const [um, ...resto] = m[1].split(/\s/);
    candidatos.add(um); if (resto.length) candidatos.add(`${um} ${resto[0]}`);
  }
  for (const c of candidatos) {
    for (const [nome, cfg] of Object.entries(apelidos)) {
      if (NOME.test(nome) && (semAcento(nome) === c || (cfg.apelidos ?? []).some((a) => semAcento(a) === c))) return { nome, repo: cfg.repo };
    }
    const achado = local.find((n) => semAcento(n) === c);
    if (achado) return { nome: achado, repo: null };
  }
  return null;
}

// Garante a pasta clonada. `executar(cmd, args)` e `existe(caminho)` são injetáveis.
export async function garantirClone({ nome, repo, reposDir, executar, existe = existsSync, repoTravado = false }) {
  if (typeof nome !== "string" || !NOME.test(nome) || nome === "..") throw new Error("nome de repo inválido");
  const pasta = join(reposDir, nome).replace(/\\/g, "/");
  const ehUB = repoTravado || repo === REPO_TRAVADO || nome === "repo-travado";
  if (!existe(pasta)) {
    if (!repo || !PERMITIDO.test(repo)) throw new Error(`repo não permitido: só gacherubini e ${REPO_TRAVADO}`);
    const r = await executar("gh", ["repo", "clone", repo, pasta]);
    if (r.status !== 0) throw new Error(`não consegui clonar ${repo}`);
  }
  if (ehUB) {
    const r = await executar("git", ["-C", pasta, "config", "remote.origin.pushurl", PUSHURL_INVALIDA]);
    if (r.status !== 0) throw new Error("não consegui desligar o pushurl do repo-travado");
  }
  return pasta;
}

// O repo-travado anda sem o Gustavo: a cada mensagem o servidor puxa a branch atual antes de o Claude ler. Só fast-forward
// (a pasta nunca tem commit local), hooks desligados e sem prompt de credencial. O Claude continua só com Read/Glob/Grep.
// Falhou (rede, branch divergente): a conversa segue com o que está no disco e o motivo volta para o aviso.
export async function atualizarRepoTravado({ pasta, executar }) {
  const semHooks = `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`;
  try {
    const r = await executar("git", ["-C", pasta, "-c", semHooks, "pull", "--ff-only", "--no-rebase"], { env: { GIT_TERMINAL_PROMPT: "0" }, tempo: 60_000 });
    if (r.status === 0) return { ok: true };
    return { ok: false, motivo: String(r.stderr || (r.timeout ? "o pull passou de 60 s" : "git pull falhou")).trim().split("\n")[0].slice(0, 200) };
  } catch (e) {
    return { ok: false, motivo: String(e?.message ?? e).slice(0, 200) };
  }
}
