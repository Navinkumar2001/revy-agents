// Ciclo de uma conversa do Claude Code: uma branch e uma worktree por conversa.
//  - brain: worktree em <raiz>/.claude/worktrees/<id> (ignorada pelo git, para o git-sync não pegar trabalho pela metade).
//    Ao fim de cada mensagem que mudou algo: lint + skills:teste; passou, commita e junta na branch em que o checkout do
//    brain está agora (lida na hora, nunca `main` fixo); falhou, o commit fica só na branch da conversa e o erro volta.
//  - outros repos: worktree em <reposDir>/.worktrees/<nome>/<id>; o servidor empurra a branch e mantém um PR rascunho.
//    Nunca push na branch padrão, nunca merge. O Claude em si nunca empurra (permissoes.mjs).
//  - repo-travado: só leitura, roda na pasta clonada, sem branch nem worktree, nada é empurrado.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, rmdirSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { executar as executarPadrao } from "./proc.mjs";
import { pastaClaudeCode } from "../comum/caminhos.mjs";
import { pegarTrava } from "../empresa/git-sync.mjs";

const DIA = 86_400_000;
export const DIAS_PARADA = 7;
const PROTEGIDAS = new Set(["main", "master", "develop", "trunk"]);
export const ehProtegida = (branch, padrao) => PROTEGIDAS.has(branch) || branch === padrao || !/^claude\/[0-9a-f]{8}$/.test(branch);
const idCurto = (conversa) => String(conversa).toLowerCase().slice(0, 8);
const AUTOR = { GIT_AUTHOR_NAME: "claude code via @gustavo", GIT_AUTHOR_EMAIL: "claude-code@gustavo-brain.invalid", GIT_COMMITTER_NAME: "claude code via @gustavo", GIT_COMMITTER_EMAIL: "claude-code@gustavo-brain.invalid" };
const SEM_PROMPT = { GIT_TERMINAL_PROMPT: "0" };
const fim = (s, n = 1500) => String(s ?? "").trim().slice(-n);

// Portão do brain: o mesmo que `npm run lint` e `npm run skills:teste`, chamado direto pelo node (npm.cmd não roda sem shell no Windows).
export async function portaoPadrao({ cwd, executar = executarPadrao }) {
  for (const [nome, args] of [["lint", ["Skills/lint/scripts/lint.mjs"]], ["skills:teste", ["ops/skills/skills-qualidade.mjs", "--estatico"]]]) {
    const r = await executar(process.execPath, args, { cwd, tempo: 300_000 });
    if (r.status !== 0) return { ok: false, erro: `${nome} falhou:\n${fim(r.stdout || r.stderr)}` };
  }
  return { ok: true };
}

export function criarCiclo({ raiz, reposDir, executar = executarPadrao, agora = () => Date.now(), portao = portaoPadrao, tentativasTrava = 5, pausaTrava = 1000 }) {
  const pastaEstado = pastaClaudeCode(raiz);
  const arquivo = (conversa) => join(pastaEstado, `${String(conversa).toLowerCase()}.json`);
  const ler = (conversa) => { try { return JSON.parse(readFileSync(arquivo(conversa), "utf8")); } catch { return null; } };
  const gravar = (e) => { mkdirSync(pastaEstado, { recursive: true }); writeFileSync(arquivo(e.conversa), JSON.stringify(e, null, 2)); };
  const git = (cwd, args, env = {}) => executar("git", args, { cwd, env: { ...SEM_PROMPT, ...env } });
  async function exigir(cwd, args, env) {
    const r = await git(cwd, args, env);
    if (r.status !== 0) throw new Error(`git ${args[0]} falhou: ${fim(r.stderr || r.stdout, 400)}`);
    return r.stdout.trim();
  }

  // node_modules e estado/ da raiz entram na worktree por link e ficam fora do git dela.
  async function ligarDaRaiz(wt) {
    const excluir = resolve(wt, await exigir(wt, ["rev-parse", "--git-path", "info/exclude"]));
    mkdirSync(dirname(excluir), { recursive: true });
    const atual = existsSync(excluir) ? readFileSync(excluir, "utf8") : "";
    for (const nome of ["node_modules", "estado"]) {
      if (!atual.includes(`\n${nome}\n`) && !atual.startsWith(`${nome}\n`)) appendFileSync(excluir, `${atual && !atual.endsWith("\n") ? "\n" : ""}${nome}\n`);
      const destino = join(wt, nome), origem = join(raiz, nome);
      if (existsSync(origem) && !existsSync(destino)) symlinkSync(origem, destino, "junction");
    }
  }
  function soltarLinks(wt) {
    for (const nome of ["node_modules", "estado"]) {
      const link = join(wt, nome);
      try { unlinkSync(link); } catch { try { rmdirSync(link); } catch { /* não era link */ } }
    }
  }

  async function ramoAtualDaRaiz() { return exigir(raiz, ["rev-parse", "--abbrev-ref", "HEAD"]); }

  async function padraoDoRepo(dir) {
    const r = await git(dir, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    return r.status === 0 ? r.stdout.trim().replace(/^origin\//, "") : "main";
  }

  // repo: null (brain) ou { nome, repoTravado? }. Devolve onde o Claude roda.
  async function preparar({ conversa, repo = null, titulo = "" }) {
    const id = idCurto(conversa);
    let e = ler(conversa) ?? { conversa: String(conversa).toLowerCase(), sessao: String(conversa).toLowerCase(), iniciada: false, criada: agora(), titulo: String(titulo).replace(/\s+/g, " ").trim().slice(0, 70) };
    if (e.nome !== undefined && repo && e.nome !== repo.nome) repo = { nome: e.nome, repoTravado: e.repoTravado }; // o repo fica fixo na conversa
    if (e.nome !== undefined && !repo) repo = e.nome === null ? null : { nome: e.nome, repoTravado: e.repoTravado };
    e.nome = repo?.nome ?? null; e.repoTravado = Boolean(repo?.repoTravado);
    e.ultima = agora();

    if (e.repoTravado) {
      e.cwd = join(reposDir, repo.nome).replace(/\\/g, "/"); e.worktree = null; e.branch = null;
      gravar(e);
      return { cwd: e.cwd, ub: true, primeira: !e.iniciada, estado: e };
    }
    const principal = repo ? join(reposDir, repo.nome) : raiz;
    const wt = (repo ? join(reposDir, ".worktrees", repo.nome, id) : join(raiz, ".claude", "worktrees", id)).replace(/\\/g, "/");
    const branch = `claude/${id}`;
    if (!existsSync(wt)) {
      mkdirSync(dirname(wt), { recursive: true });
      let base;
      if (repo) { await git(principal, ["fetch", "origin"]); e.padrao = await padraoDoRepo(principal); base = `origin/${e.padrao}`; const t = await git(principal, ["rev-parse", "--verify", base]); if (t.status !== 0) base = e.padrao; }
      else { const atual = await ramoAtualDaRaiz(); base = atual === "HEAD" ? "HEAD" : atual; e.padrao = atual; }
      const existe = (await git(principal, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])).status === 0;
      await exigir(principal, existe ? ["worktree", "add", wt, branch] : ["worktree", "add", "-b", branch, wt, base]);
      e.base = base;
    }
    if (!repo) await ligarDaRaiz(wt);
    e.cwd = wt; e.worktree = wt; e.branch = branch; e.principal = principal.replace(/\\/g, "/");
    gravar(e);
    return { cwd: wt, ub: false, branch, primeira: !e.iniciada, estado: e };
  }

  function iniciou(conversa) { const e = ler(conversa); if (e) { e.iniciada = true; e.ultima = agora(); gravar(e); } }
  function tocar(conversa) { const e = ler(conversa); if (e) { e.ultima = agora(); gravar(e); } }

  async function commitar(wt, e, comIdentidade) {
    const sujo = (await exigir(wt, ["status", "--porcelain"])).length > 0;
    if (sujo) {
      await exigir(wt, ["add", "-A"]);
      const msg = `claude: ${e.titulo || "conversation work"}`.slice(0, 72);
      let env = AUTOR;
      if (!comIdentidade) { const u = await git(wt, ["config", "user.email"]); env = u.stdout.trim() ? {} : AUTOR; }
      await exigir(wt, ["commit", "-m", msg], env);
    }
    const base = e.base;
    const n = (await git(wt, ["rev-list", "--count", `${base}..HEAD`])).stdout.trim();
    return { sujo, adiante: Number(n) > 0 };
  }

  async function juntarNoBrain(e) {
    const alvo = await ramoAtualDaRaiz();
    if (alvo === "HEAD") return { juntou: false, erro: "O checkout do brain está sem branch (HEAD solto): não juntei. O trabalho está na branch " + e.branch + "." };
    const gitDir = resolve(raiz, await exigir(raiz, ["rev-parse", "--git-dir"]));
    const trava = join(gitDir, "brain-sync.lock");
    let pegou = false;
    for (let i = 0; i < tentativasTrava && !(pegou = pegarTrava(trava, agora())); i++) await new Promise((ok) => setTimeout(ok, pausaTrava));
    if (!pegou) return { juntou: false, erro: "O git do brain está ocupado (sincronização em andamento). Tente de novo; o trabalho está na branch " + e.branch + "." };
    try {
      const m = await git(raiz, ["merge", "--no-edit", e.branch], AUTOR);
      if (m.status !== 0) {
        await git(raiz, ["merge", "--abort"]);
        return { juntou: false, erro: `Não consegui juntar em ${alvo}: ${fim(m.stderr || m.stdout, 400)}. O trabalho está na branch ${e.branch}.` };
      }
      return { juntou: true, em: alvo };
    } finally { rmSync(trava, { force: true }); }
  }

  async function abrirOuAtualizarPR(wt, e) {
    if (ehProtegida(e.branch, e.padrao)) return { erro: "Branch protegida: não empurrei." };
    const p = await git(wt, ["push", "-u", "origin", e.branch]);
    if (p.status !== 0) return { erro: `Não consegui empurrar a branch: ${fim(p.stderr, 300)}` };
    if (e.pr) return { pr: e.pr };
    const lista = await executar("gh", ["pr", "list", "--head", e.branch, "--json", "url", "--jq", ".[0].url"], { cwd: wt, env: SEM_PROMPT });
    if (lista.status === 0 && lista.stdout.trim()) return { pr: lista.stdout.trim() };
    const c = await executar("gh", ["pr", "create", "--draft", "--base", e.padrao, "--head", e.branch, "--title", e.titulo || `Claude Code ${idCurto(e.conversa)}`, "--body", "Draft opened from a Claude Code conversation in the gustavo-brain panel."], { cwd: wt, env: SEM_PROMPT });
    if (c.status !== 0) return { erro: `A branch foi empurrada, mas o PR rascunho falhou: ${fim(c.stderr, 300)}` };
    return { pr: c.stdout.trim().split("\n").pop() };
  }

  // Depois de cada mensagem. Nunca lança: o erro volta no resultado para o Claude/painel dizerem.
  async function fechar({ conversa }) {
    const e = ler(conversa);
    if (!e || e.repoTravado || !e.worktree) return { mudou: false };
    try {
      const { sujo, adiante } = await commitar(e.worktree, e, Boolean(e.nome === null));
      if (!sujo && !adiante) return { mudou: false };
      let r;
      if (e.nome === null) {
        const p = await portao({ cwd: e.worktree, executar });
        r = p.ok ? await juntarNoBrain(e) : { juntou: false, erro: `Não juntei no brain: ${p.erro}` };
      } else {
        r = await abrirOuAtualizarPR(e.worktree, e);
        if (r.pr) { e.pr = r.pr; gravar(e); }
      }
      return { mudou: true, ...r };
    } catch (erro) { return { mudou: true, erro: String(erro?.message ?? erro) }; }
  }

  // Worktree de conversa sem mensagem há 7 dias sai; a branch fica.
  async function limparParadas() {
    const removidas = [];
    let nomes = []; try { nomes = readdirSync(pastaEstado).filter((n) => n.endsWith(".json")); } catch { return removidas; }
    for (const n of nomes) {
      let e; try { e = JSON.parse(readFileSync(join(pastaEstado, n), "utf8")); } catch { continue; }
      if (!e.worktree || agora() - (e.ultima ?? 0) < DIAS_PARADA * DIA) continue;
      if (existsSync(e.worktree)) {
        soltarLinks(e.worktree);
        const r = await git(e.principal ?? raiz, ["worktree", "remove", "--force", e.worktree]);
        if (r.status !== 0) continue;
      }
      await git(e.principal ?? raiz, ["worktree", "prune"]);
      removidas.push(e.worktree);
      e.worktree = null; gravar(e);
    }
    return removidas;
  }

  return { preparar, fechar, iniciou, tocar, limparParadas, estadoDe: ler };
}
