// O que um repo do GitHub pode ter e o clone comum não trata: nenhum commit, branch padrão com outro nome, submódulo, Git LFS e as
// pastas que a instalação de dependência cria. Quem chama é o ciclo.mjs, com o `git` dele (travas, ambiente por allowlist).
// `git(cwd, args, env, { rede })` roda no clone; `gitWt(e, args, env, { rede })`, na worktree da conversa.
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";

const linhas = (t) => String(t ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
const curto = (t) => linhas(t).slice(-2).join(" ").slice(-300);

// A branch padrão do origin. O `set-head --auto` pergunta ao GitHub: sem ele, um clone feito com o repo vazio não tem origin/HEAD,
// e o de um repo que trocou de padrão segue apontando para a antiga.
export async function acharPadrao(git, dir, { rede = true } = {}) {
  if (rede) await git(dir, ["remote", "set-head", "origin", "--auto"], {}, { rede: true });
  const existe = async (b) => (await git(dir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${b}`])).status === 0;
  const nome = async (ref, tirar) => { const r = await git(dir, ["symbolic-ref", "--short", ref]); return r.status === 0 ? r.stdout.trim().replace(tirar, "") : ""; };
  const doOrigin = await nome("refs/remotes/origin/HEAD", /^origin\//);
  if (doOrigin && await existe(doOrigin)) return doOrigin;
  const doClone = await nome("HEAD", /^$/);
  for (const b of [doClone, "main", "master"]) if (b && await existe(b)) return b;
  const r = await git(dir, ["for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes/origin"]);
  const todas = linhas(r.stdout).filter((b) => b !== "HEAD");
  return todas.length === 1 ? todas[0] : doOrigin || doClone || "main";
}

// O repo não tem commit nenhum? Só com a resposta do GitHub: sem rede, a pergunta falha e ele não é dado por vazio.
export async function estaVazio(git, dir) {
  const local = await git(dir, ["for-each-ref", "--count=1", "refs/remotes/origin"]);
  if (local.status !== 0 || local.stdout.trim()) return false;
  const r = await git(dir, ["ls-remote", "--heads", "origin"], {}, { rede: true });
  return r.status === 0 && !r.stdout.trim();
}

// O primeiro commit (um README com o nome do repo) na branch padrão, para o card ter de onde sair e a PR ter base. Nunca força: se
// outro commit chegou antes, vale o dele. Quem chama já conferiu o destino.
export async function semear(git, dir, { padrao, nome, autor }) {
  const fazer = async (args, env, opcoes) => {
    const r = await git(dir, args, env, opcoes);
    if (r.status !== 0) throw new Error(`não consegui criar o primeiro commit: ${curto(r.stderr || r.stdout)}`);
    return r.stdout.trim();
  };
  const blob = await fazer(["hash-object", "-w", "--stdin"], {}, { entrada: `# ${nome}\n` });
  const arvore = await fazer(["mktree"], {}, { entrada: `100644 blob ${blob}\tREADME.md\n` });
  const commit = await fazer(["commit-tree", arvore, "-m", "Initial commit"], autor);
  const p = await git(dir, ["push", "--no-verify", "origin", `${commit}:refs/heads/${padrao}`], {}, { rede: true });
  await git(dir, ["fetch", "origin"], {}, { rede: true });
  if (p.status !== 0 && (await git(dir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${padrao}`])).status !== 0) {
    throw new Error(`O repo está vazio e não consegui criar o primeiro commit na ${padrao}: ${curto(p.stderr)}`);
  }
  await git(dir, ["remote", "set-head", "origin", padrao]);
}

// ---- Pastas de instalação e de build: fora do `git add -A` do card, mesmo que o .gitignore do repo não as cite (projeto novo).
const SEMPRE = ["node_modules", ".venv", "__pycache__", ".pytest_cache", ".ruff_cache", ".tox", ".nox", "*.egg-info", ".gradle", ".bundle"];
const POR_MANIFESTO = [
  [/^(?:Cargo\.toml|pom\.xml)$/, ["target"]], [/^composer\.json$/, ["vendor"]], [/^Gemfile$/, ["vendor/bundle"]], [/^mix\.exs$/, ["_build", "deps"]],
  [/^build\.gradle(?:\.kts)?$/, ["build"]], [/\.(?:cs|fs|vb)proj$/, ["bin", "obj"]], [/^\.yarnrc\.yml$/, [".yarn/install-state.gz", ".yarn/unplugged"]],
];
const SEGURO = /^[\w@+., /-]+$/;
// `rastreados` e `novos`: caminhos do repo. Pasta em que o repo já guarda arquivo (vendor/ do Go, node_modules de uma Action) não entra.
export function pastasParaIgnorar(rastreados, novos = []) {
  const noNome = (nome) => { const re = new RegExp(`(?:^|/)${nome.replace(/[.+]/g, "\\$&").replace("*", "[^/]*")}/`); return rastreados.some((f) => re.test(f)); };
  const saida = SEMPRE.filter((n) => !noNome(n));
  for (const f of [...rastreados, ...novos]) {
    if (!SEGURO.test(f) || /(?:^|\/)(?:node_modules|vendor|\.venv)\//.test(f)) continue;
    const dir = posix.dirname(f) === "." ? "" : `${posix.dirname(f)}/`;
    for (const [re, pastas] of POR_MANIFESTO) if (re.test(posix.basename(f))) {
      for (const p of pastas) if (!rastreados.some((x) => x.startsWith(`${dir}${p}/`)) && !saida.includes(`/${dir}${p}`)) saida.push(`/${dir}${p}`);
    }
  }
  return saida;
}
// No info/exclude do clone (fora da árvore do repo): vale para todas as worktrees e nunca vai num commit. Só acrescenta.
export async function ignorarInstalacao(git, gitWt, e) {
  const listar = async (args) => { const r = await gitWt(e, ["ls-files", "-z", ...args]); if (r.status !== 0) throw new Error(curto(r.stderr)); return r.stdout.split("\0").filter(Boolean); };
  try {
    const comum = resolve(e.principal, (await git(e.principal, ["rev-parse", "--git-common-dir"])).stdout.trim()), arquivo = join(comum, "info", "exclude");
    if (existsSync(arquivo) && !lstatSync(arquivo).isFile()) return;
    const antes = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : "", tem = new Set(antes.split(/\r?\n/));
    const faltam = pastasParaIgnorar(await listar(["--cached"]), await listar(["--others", "--exclude-standard"])).filter((l) => !tem.has(l));
    if (!faltam.length) return;
    mkdirSync(dirname(arquivo), { recursive: true });
    appendFileSync(arquivo, `${antes && !antes.endsWith("\n") ? "\n" : ""}${faltam.join("\n")}\n`);
  } catch (x) { console.warn(`git: não atualizei o info/exclude de ${e.principal}: ${x?.message ?? x}`); }
}

// ---- Submódulos e LFS: vêm depois da worktree. O que não vem não segura o card; volta como { texto, ingles } para o dono e a PR.
const POR_HTTPS = ["-c", "url.https://github.com/.insteadOf=git@github.com:", "-c", "url.https://github.com/.insteadOf=ssh://git@github.com/"];
const temLfs = async (gitWt, e) => (await gitWt(e, ["grep", "-q", "filter=lfs", "--", ".gitattributes", ":(glob)**/.gitattributes"])).status === 0;

export async function trazerOQueFalta(git, gitWt, e) {
  const faltas = [];
  // O motivo do git (caminho, URL) fica no log do servidor.
  const faltou = (r, texto, ingles) => { console.warn(`git: ${e.principal}: ${curto(r.stderr)}`); faltas.push({ texto, ingles }); };
  if (existsSync(join(e.worktree, ".gitmodules"))) {
    const r = await gitWt(e, [...POR_HTTPS, "submodule", "update", "--init", "--recursive"], {}, { rede: true });
    if (r.status !== 0) faltou(r, "Não consegui baixar os submódulos deste repo: o que depende deles não foi conferido.", "This repo's submodules could not be downloaded; whatever depends on them was not checked.");
  }
  if (await temLfs(gitWt, e)) {
    const tem = await git(e.principal, ["lfs", "version"]);
    if (tem.status !== 0) faltas.push({ texto: "Este repo guarda arquivos grandes no Git LFS, e o git-lfs não está instalado aqui: eles ficaram só como ponteiro.", ingles: "This repo uses Git LFS and git-lfs is not installed on this machine; large files were left as pointers." });
    else {
      // Os filtros na config do clone: sem eles, o arquivo baixado pareceria mudado e entraria inteiro no commit.
      await git(e.principal, ["lfs", "install", "--local", "--skip-repo"]);
      const r = await gitWt(e, ["lfs", "pull"], {}, { rede: true });
      if (r.status !== 0) faltou(r, "Não consegui baixar os arquivos do Git LFS deste repo: eles ficaram só como ponteiro.", "This repo's Git LFS files could not be downloaded; they were left as pointers.");
    }
  }
  return faltas;
}

// Os objetos do LFS sobem antes da branch (é o que o hook pre-push faria, e os hooks do repo não rodam aqui). Devolve o erro ou null.
export async function subirLfs(gitWt, e) {
  if (!(await temLfs(gitWt, e)) || (await gitWt(e, ["config", "--get", "filter.lfs.clean"])).status !== 0) return null;
  const r = await gitWt(e, ["lfs", "push", "origin", e.branch], {}, { rede: true });
  return r.status === 0 ? null : `Não consegui enviar os arquivos do Git LFS: ${curto(r.stderr)}`;
}

// ---- Repo novo no GitHub: sempre privado, na conta do gh do servidor. Nada aqui apaga nem torna público.
export const NOME_DE_REPO = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;
const NAO_EXISTE = /Could not resolve to a Repository|HTTP 404|Not Found/i;
// `gh(args)`; devolve { ok, slug }, { existe: slug } ou { erro }.
export async function criarRepoPrivado(gh, { conta, nome }) {
  if (!conta) return { erro: "O gh do servidor não disse de quem é a conta do GitHub." };
  if (!NOME_DE_REPO.test(String(nome)) || String(nome).includes("..") || /\.git$/i.test(nome)) return { erro: `Nome de repo inválido: ${nome}.` };
  const slug = `${conta}/${nome}`;
  const ver = async () => {
    const r = await gh(["repo", "view", slug, "--json", "nameWithOwner,isPrivate"]);
    if (r.status !== 0) return { falta: NAO_EXISTE.test(`${r.stderr}${r.stdout}`), motivo: curto(r.stderr || r.stdout) };
    try { return JSON.parse(r.stdout); } catch { return { motivo: "resposta estranha do gh" }; }
  };
  const antes = await ver();
  if (antes.nameWithOwner) return { existe: antes.nameWithOwner };
  if (!antes.falta) return { erro: `Não consegui ver se ${slug} já existe: ${antes.motivo}` };
  const r = await gh(["repo", "create", slug, "--private"]);
  if (r.status !== 0) return /already exists/i.test(`${r.stderr}${r.stdout}`) ? { existe: slug } : { erro: `Não consegui criar o repo ${slug}: ${curto(r.stderr || r.stdout)}` };
  const depois = await ver();
  if (depois.nameWithOwner && depois.isPrivate !== true) return { erro: `O GitHub criou ${slug}, mas ele não está privado. Não vou usá-lo: confira no GitHub.` };
  return { ok: true, slug: depois.nameWithOwner ?? slug };
}
