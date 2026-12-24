// Repos em ~/repos/<nome>: achar o que a mensagem cita e clonar na primeira vez.
// Conversa comum: os repos das contas em `repos.donos` (vazio: qualquer `dono/nome` válido que o gh/git clone) e os de
// `repos.soLeitura` (config/cliente.json). Card da esteira: qualquer repo (pastaDoRepo).
// Repo só leitura nasce com push desligado (pushurl inválido).
import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { TRAVAS_GIT, ambienteGit } from "./git-seguro.mjs";
import { repoValido, slugDoRemote } from "../esteira/config.mjs";
import { REF_VALIDA } from "../rotinas/github.mjs";
import { listaSoLeitura, nomeDaPasta, slugSoLeitura, urlEhDe } from "./so-leitura.mjs";

export const PUSHURL_INVALIDA = "no-push://repo-somente-leitura";
// Até 141: cabe a pasta de card do maior slug válido, <dono de 39>--<nome de 100> (pastaDoRepo).
const NOME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,140}$/;
const mesmoDono = (donos, dono) => (donos ?? []).some((d) => String(d).toLowerCase() === String(dono).toLowerCase());
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A conversa comum aceita o repo? Repo só leitura sempre; com `donos`, só os dessas contas; sem, qualquer slug válido.
// `repoValido` recusa "../x", "a/b/c" e nome começando por "-".
export function permitidoNaConversa(repo, { donos = [], soLeitura = [] } = {}) {
  const s = repoValido(repo);
  if (!s) return false;
  if (slugSoLeitura(s, soLeitura)) return true;
  return !(donos ?? []).length || mesmoDono(donos, s.split("/")[0]);
}

/** O repo é de uma conta de `repos.donos`? Só o .claude/ desses (hooks, permissões) vale num card; lista vazia: nenhum. */
export const ehDaCasa = (repo, donos) => { const s = repoValido(repo); return !!s && mesmoDono(donos, s.split("/")[0]); };

export const pastaDeRepos = (env = process.env) => env.CLAUDE_REPOS_DIR?.trim() || join(homedir(), "repos");
export const listarLocais = (reposDir) => { try { return readdirSync(reposDir, { withFileTypes: true }).filter((d) => d.isDirectory() && NOME.test(d.name) && d.name !== ".worktrees").map((d) => d.name); } catch { return []; } };

const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// `apelidos`: { nome: { repo, apelidos: [] } } (config/claude-repos.json). `local`: nomes das pastas já clonadas.
// `soLeitura` e `donos`: os do cliente (repos). Devolve { nome, repo } (repo null = pasta que já existe) ou null para
// "sem repo citado". `dono/nome` solto conta quando o dono está em `donos`; sem `donos`, só um endereço do GitHub
// (github.com/dono/nome) ou um `dono/nome` logo depois de "repo", "repositório" ou "projeto": caminho de arquivo
// (site/servidor.mjs) não vira repo.
export function acharRepo(texto, { local = [], apelidos = {}, soLeitura = [], donos = [] } = {}) {
  const t = String(texto ?? "");
  for (const s of listaSoLeitura(soLeitura)) {
    if (new RegExp(`(^|[^\\w])${escapar(s)}(?![\\w.-])`, "i").test(t)) return { nome: nomeDaPasta(s), repo: s };
  }
  const explicito = explicitoNoTexto(t, donos);
  if (explicito) {
    try { return { nome: pastaDoRepo(explicito, { donos, soLeitura }), repo: explicito }; } catch { /* não vira pasta: segue */ }
  }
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

const URL_DO_GITHUB = /(?<![\w.-])(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9][A-Za-z0-9._-]*)/i;
const DEPOIS_DE_REPO = /(?:^|[^\w])(?:repo|reposit[oó]rio|projeto)\s+([A-Za-z0-9-]+)\/([A-Za-z0-9][A-Za-z0-9._-]*)(?![\w/-])/i;
function explicitoNoTexto(t, donos) {
  const lista = (donos ?? []).filter((d) => typeof d === "string" && /^[A-Za-z0-9-]+$/.test(d));
  const limpo = (dono, nome) => repoValido(`${dono}/${nome.replace(/\.+$/, "").replace(/\.git$/i, "")}`);
  if (lista.length) {
    const m = new RegExp(`(^|[^\\w./-])(${lista.map(escapar).join("|")})\\/([A-Za-z0-9][A-Za-z0-9._-]*)(?![\\w/.-])`, "i").exec(t);
    return m ? limpo(m[2], m[3]) : null;
  }
  const m = URL_DO_GITHUB.exec(t) ?? DEPOIS_DE_REPO.exec(t);
  return m ? limpo(m[1], m[2]) : null;
}

// Pasta do repo em ~/repos. Dono em `donos` fica com o nome, como na conversa comum; os outros ganham
// `<dono minúsculo>--<nome>`, para `acme/app` e `<dono>/app` nunca dividirem a pasta. Repo só leitura (`soLeitura`) fica
// na pasta com o nome dele (as travas por nome valem ali), e nenhum outro repo ganha essa pasta. Nome que não vira pasta
// sozinho (`.github`) também ganha o dono.
// Colisão que sobrar (`<dono>/acme--app`) para no garantirClone: a pasta que existe tem que ter o mesmo origin.
export function pastaDoRepo(slug, { donos = [], soLeitura = [] } = {}) {
  const s = repoValido(slug);
  if (!s) throw new Error("repo inválido");
  const sl = slugSoLeitura(s, soLeitura);
  if (sl && NOME.test(nomeDaPasta(sl))) return nomeDaPasta(sl);
  const [dono, nome] = s.split("/");
  const reservada = listaSoLeitura(soLeitura).some((x) => nomeDaPasta(x).toLowerCase() === nome.toLowerCase());
  const pasta = mesmoDono(donos, dono) && NOME.test(nome) && !reservada ? nome : `${dono.toLowerCase()}--${nome}`;
  if (!NOME.test(pasta)) throw new Error("repo inválido");
  return pasta;
}

// origin de um clone do GitHub: só https, ssh e scp-like do próprio github.com (o slugDoRemote sozinho acha
// "github.com/dono/nome" no meio de qualquer URL).
const ORIGIN_GITHUB = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)[^/\s]+\/[^/\s]+$/i;

const TEMPO_DO_CLONE = 20 * 60_000;
const clonando = new Map();
// Garante a pasta clonada. `executar(cmd, args)` e `existe(caminho)` são injetáveis.
// `card`: o repo do card da esteira. Vale qualquer slug que passe em `repoValido`; a pasta que já existe tem que ter o
// origin no mesmo repo, senão o card trabalharia no clone de outro.
// `donos` e `soLeitura`: os do cliente (repos); decidem o que a conversa comum clona e que clone nasce sem push.
export async function garantirClone({ nome, repo, reposDir, executar, existe = existsSync, repoTravado = false, card = false, donos = [], soLeitura = [] }) {
  if (typeof nome !== "string" || !NOME.test(nome) || nome === "..") throw new Error("nome de repo inválido");
  const pasta = join(reposDir, nome).replace(/\\/g, "/");
  const ehUB = repoTravado || Boolean(slugSoLeitura(repo, soLeitura)) || listaSoLeitura(soLeitura).some((s) => nomeDaPasta(s).toLowerCase() === nome.toLowerCase());
  const slug = card ? repoValido(repo) : repo;
  if (card && !slug) throw new Error("repo inválido");
  const emCurso = clonando.get(pasta);
  if (emCurso) await emCurso.catch(() => {}); // outro card clona a mesma pasta: ela existe, mas está pela metade
  if (!existe(pasta)) {
    if (!card && !permitidoNaConversa(repo, { donos, soLeitura })) throw new Error("repo não permitido: fora das contas aceitas (repos.donos em config/cliente.json)");
    // Sem o GITHUB_TOKEN do .env (ganharia do login do gh e não alcança uma org de terceiros): ambiente por allowlist.
    // Clone inteiro, mesmo no repo grande: no parcial (--filter), ler um arquivo antigo buscaria no GitHub, e o `claude` e o git local do
    // servidor rodam sem credencial. O LFS vem depois, na worktree (repo-qualquer.mjs).
    const clone = executar("gh", ["repo", "clone", slug, pasta], { ambiente: ambienteGit({ GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1" }), tempo: TEMPO_DO_CLONE });
    clonando.set(pasta, clone);
    try {
      const r = await clone;
      if (r.status !== 0) {
        // O que ficou de um clone cortado não pode passar por clone bom na próxima vez.
        rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        throw new Error(`não consegui clonar ${slug}${r.timeout ? ": passou de 20 minutos" : ""}`);
      }
    } finally { clonando.delete(pasta); }
  } else if (card) {
    const r = await executar("git", ["-C", pasta, ...TRAVAS_GIT, "config", "--get", "remote.origin.url"], { ambiente: ambienteGit() });
    const url = r.status === 0 ? String(r.stdout).trim() : "";
    const lido = ORIGIN_GITHUB.test(url) ? slugDoRemote(url) : null;
    if (lido !== slug.toLowerCase()) throw new Error(`A pasta ${nome} em ~/repos é de outro repo (${lido ?? (url ? "fora do GitHub" : "sem origin")}).`);
  }
  if (ehUB) {
    const r = await executar("git", ["-C", pasta, "config", "remote.origin.pushurl", PUSHURL_INVALIDA]);
    if (r.status !== 0) throw new Error("não consegui desligar o pushurl do repo só leitura");
  }
  return pasta;
}

// O repo só leitura anda sem o dono: a cada mensagem o servidor busca (fetch) no clone antes de o Claude ler; a worktree
// da conversa avança sozinha depois (ciclo.mjs). O clone em si nunca muda de commit nem recebe commit.
// Roda a cada mensagem num clone de terceiro, então nada nele pode executar código:
//  - ambiente por allowlist (sem .env, sem GITHUB_TOKEN: o `gh` usa o login guardado) e sem config de sistema;
//  - `-c` que desligam hooks, fsmonitor, symlinks, submódulos e todo protocolo que não seja https;
//  - a config local tem que ser só a de um clone comum (filtro, sshCommand, include, insteadOf: recusa) e o remoto
//    tem que ser https://github.com/<slug> (o slug da lista do cliente).
// Falhou (rede, branch divergente, config estranha): a conversa segue com o que está no disco e o motivo volta para o aviso.
const CONFIG_LOCAL_OK = [
  /^core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks)$/,
  /^remote\.origin\.(?:url|fetch|pushurl)$/,
  /^branch\..+\.(?:remote|merge)$/,
];
const pullsPorPasta = new Map();

export function atualizarSoLeitura({ pasta, slug, executar }) {
  const vez = (pullsPorPasta.get(pasta) ?? Promise.resolve()).then(() => puxarSoLeitura({ pasta, slug, executar }));
  const fim = vez.catch(() => {});
  pullsPorPasta.set(pasta, fim);
  fim.then(() => { if (pullsPorPasta.get(pasta) === fim) pullsPorPasta.delete(pasta); });
  return vez;
}

async function puxarSoLeitura({ pasta, slug, executar }) {
  const ambiente = ambienteGit();
  const travas = [...TRAVAS_GIT, "-c", "core.symlinks=false", "-c", "submodule.recurse=false", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always"];
  const git = (args, tempo = 15_000) => executar("git", ["-C", pasta, ...travas, ...args], { ambiente, tempo });
  const linha = (t) => String(t).trim().split("\n")[0].slice(0, 200);
  try {
    const c = await git(["config", "--local", "--list"]);
    if (c.status !== 0) return { ok: false, motivo: `não li a config do clone: ${linha(c.stderr)}` };
    const pares = String(c.stdout).split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=") < 0 ? l.length : l.indexOf("=")), l.includes("=") ? l.slice(l.indexOf("=") + 1) : ""]);
    const estranha = pares.find(([k]) => !CONFIG_LOCAL_OK.some((re) => re.test(k)));
    if (estranha) return { ok: false, motivo: `config do clone tem ${estranha[0]}, que o servidor não aceita` };
    const urls = pares.filter(([k]) => k === "remote.origin.url").map(([, v]) => v);
    if (urls.length !== 1 || !urlEhDe(urls[0], slug)) return { ok: false, motivo: `o remoto do clone não é https://github.com/${repoValido(slug) ?? "<repo só leitura>"}` };
    // Só busca: cada conversa tem worktree própria e avança sozinha (ciclo.mjs, avancar). O clone nunca muda de commit.
    const r = await git(["fetch", "--prune", "origin"], 60_000);
    if (r.status === 0) return { ok: true };
    return { ok: false, motivo: linha(r.stderr || (r.timeout ? "o fetch passou de 60 s" : "git fetch falhou")) };
  } catch (e) {
    return { ok: false, motivo: String(e?.message ?? e).slice(0, 200) };
  }
}

// Worktree destacada na base do repo, para a rotina por evento ler (a PR em si vem por `gh pr diff`).
// `base` vem de evento de terceiro: passa por REF_VALIDA e vai ao git só como argumento (sem shell), com `origin/` na frente.
// symlinks desligado: arquivo que é symlink vira arquivo de texto com o caminho.
export { REF_VALIDA };
const SEM_SYMLINK = ["-c", "core.symlinks=false"];
// A base de uma rotina é filha direta de <repos>/.worktrees/rotinas. `ehBaseDeRotina` é a mesma regra vista de quem só tem
// a pasta dos repos (rodarRotina confere o cwd do claude da rotina com ela).
export const ehBaseDeRotina = (reposDir, destino) => {
  const raiz = resolve(String(reposDir ?? ""), ".worktrees", "rotinas");
  const d = resolve(String(destino ?? ""));
  return dirname(d) === raiz && basename(d) !== "" && basename(d) !== ".";
};
const dentroDeBases = (pasta, destino) => ehBaseDeRotina(dirname(resolve(pasta)), destino);

// `repoTravado` com `slug`: o repo só leitura é buscado pelo caminho conferido (atualizarSoLeitura).
export async function prepararBase({ pasta, base, destino, repoTravado = false, slug = null, executar }) {
  if (typeof base !== "string" || !REF_VALIDA.test(base)) throw new Error("branch base inválido");
  if (typeof pasta !== "string" || !pasta) throw new Error("pasta do repo inválida");
  if (!dentroDeBases(pasta, destino)) throw new Error("destino da base fora de .worktrees/rotinas");
  if (repoTravado) {
    const r = await atualizarSoLeitura({ pasta, slug, executar });
    if (!r?.ok) throw new Error(`não atualizei o repo só leitura: ${r?.motivo ?? "falhou"}`);
  } else {
    const f = await executar("git", ["-C", pasta, ...TRAVAS_GIT, "fetch", "origin", base], { ambiente: ambienteGit(), tempo: 60_000 });
    if (f.status !== 0) throw new Error(`não busquei ${base}: ${String(f.stderr ?? "").trim().split("\n")[0].slice(0, 200)}`);
  }
  const w = await executar("git", ["-C", pasta, ...TRAVAS_GIT, ...SEM_SYMLINK, "worktree", "add", "--detach", destino, `origin/${base}`], { ambiente: ambienteGit(), tempo: 60_000 });
  if (w.status !== 0) throw new Error(`não criei a worktree da base: ${String(w.stderr ?? "").trim().split("\n")[0].slice(0, 200)}`);
  return destino;
}

// Nunca lança. Só mexe em <repos>/.worktrees/rotinas/<id>.
export async function removerBase({ pasta, destino, executar }) {
  try {
    if (!dentroDeBases(pasta, destino)) return;
    const r = await executar("git", ["-C", pasta, ...TRAVAS_GIT, "worktree", "remove", "--force", destino], { ambiente: ambienteGit(), tempo: 30_000 });
    if (r?.status !== 0) {
      rmSync(resolve(destino), { recursive: true, force: true });
      await executar("git", ["-C", pasta, ...TRAVAS_GIT, "worktree", "prune"], { ambiente: ambienteGit(), tempo: 30_000 });
    }
  } catch { /* nunca lança */ }
}
