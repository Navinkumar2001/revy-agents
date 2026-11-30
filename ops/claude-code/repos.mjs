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
// (a pasta nunca tem commit local). O Claude continua só com Read/Glob/Grep.
// É o único git do servidor que roda a cada mensagem num clone de terceiro, então nada nele pode executar código:
//  - ambiente por allowlist (sem .env, sem GITHUB_TOKEN: o `gh` usa o login guardado) e sem config de sistema;
//  - `-c` que desligam hooks, fsmonitor, symlinks, submódulos e todo protocolo que não seja https;
//  - a config local tem que ser só a de um clone comum (filtro, sshCommand, include, insteadOf: recusa) e o remoto
//    tem que ser https://github.com/AcmeLabs/repo-travado.
// Falhou (rede, branch divergente, config estranha): a conversa segue com o que está no disco e o motivo volta para o aviso.
const URL_UB = /^https:\/\/github\.com\/AcmeLabs\/repo-travado(?:\.git)?\/?$/i;
const CONFIG_LOCAL_OK = [
  /^core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks)$/,
  /^remote\.origin\.(?:url|fetch|pushurl)$/,
  /^branch\..+\.(?:remote|merge)$/,
];
const AMBIENTE_GIT = ["PATH", "HOME", "USER", "LOGNAME", "LANG", "TZ", "SYSTEMROOT", "USERPROFILE", "APPDATA", "TEMP", "TMP"];
const pullsPorPasta = new Map();

export function atualizarRepoTravado({ pasta, executar }) {
  const vez = (pullsPorPasta.get(pasta) ?? Promise.resolve()).then(() => puxarRepoTravado({ pasta, executar }));
  const fim = vez.catch(() => {});
  pullsPorPasta.set(pasta, fim);
  fim.then(() => { if (pullsPorPasta.get(pasta) === fim) pullsPorPasta.delete(pasta); });
  return vez;
}

async function puxarRepoTravado({ pasta, executar }) {
  const ambiente = { ...Object.fromEntries(AMBIENTE_GIT.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]])), GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1" };
  const travas = ["-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`, "-c", "core.fsmonitor=false", "-c", "core.symlinks=false", "-c", "submodule.recurse=false", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always"];
  const git = (args, tempo = 15_000) => executar("git", ["-C", pasta, ...travas, ...args], { ambiente, tempo });
  const linha = (t) => String(t).trim().split("\n")[0].slice(0, 200);
  try {
    const c = await git(["config", "--local", "--list"]);
    if (c.status !== 0) return { ok: false, motivo: `não li a config do clone: ${linha(c.stderr)}` };
    const pares = String(c.stdout).split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=") < 0 ? l.length : l.indexOf("=")), l.includes("=") ? l.slice(l.indexOf("=") + 1) : ""]);
    const estranha = pares.find(([k]) => !CONFIG_LOCAL_OK.some((re) => re.test(k)));
    if (estranha) return { ok: false, motivo: `config do clone tem ${estranha[0]}, que o servidor não aceita` };
    const urls = pares.filter(([k]) => k === "remote.origin.url").map(([, v]) => v);
    if (urls.length !== 1 || !URL_UB.test(urls[0])) return { ok: false, motivo: "o remoto do clone não é https://github.com/AcmeLabs/repo-travado" };
    const r = await git(["pull", "--ff-only", "--no-rebase"], 60_000);
    if (r.status === 0) return { ok: true };
    return { ok: false, motivo: linha(r.stderr || (r.timeout ? "o pull passou de 60 s" : "git pull falhou")) };
  } catch (e) {
    return { ok: false, motivo: String(e?.message ?? e).slice(0, 200) };
  }
}
