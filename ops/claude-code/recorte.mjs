// A worktree do brain de um agente que não vê todos os projetos (ops/empresa/projetos-do-agente.mjs): o que aparece nela e o
// que o servidor aceita commitar dela. O resto do brain ele lê e propõe pelas tools do brain, que têm a mesma regra.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { agenteVe, projetosDoAgente } from "../empresa/projetos-do-agente.mjs";
import { podeVer } from "../empresa/projetos.mjs";
import { TRAVAS_GIT, ambienteGit } from "./git-seguro.mjs";
import { remotoDe } from "./trava.mjs";

const NOME = /^[a-z0-9][a-z0-9-]*$/;

/** Põe no lugar do `.git` da worktree um repositório vazio, e o que estiver ali sai sem ser aberto nem seguido. O ponteiro de verdade
 *  leva ao git do brain, que tem todos os projetos, e o Claude Code roda git fora da caixa: os assuntos dos últimos commits iam para o
 *  contexto. Sem um repositório válido ele acha o do brain subindo as pastas e põe o ponteiro de volta (medido no Linux, 2.1.354). */
export function porGitVazio(ponteiro) {
  rmSync(ponteiro, { recursive: true, force: true });
  for (const d of ["", "objects", "refs"]) mkdirSync(join(ponteiro, d));
  writeFileSync(join(ponteiro, "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(ponteiro, "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n");
}

/** null: o agente vê todos os projetos. Senão, { pessoa, agente, slugs }: o que entra na worktree dele. */
export function recorteDe(raiz, { pessoa, agente }) {
  const lista = projetosDoAgente(raiz, agente);
  if (lista === null) return null;
  if (!NOME.test(pessoa) || !NOME.test(agente)) throw new Error("recorte: pessoa ou agente inválido");
  return { pessoa, agente, slugs: lista.filter((s) => NOME.test(s) && podeVer(raiz, pessoa, `Projects/${s}`)).sort() };
}

/** Os padrões do sparse-checkout (a última linha que casa vence). `config/` tem conta e regra do sistema; `privado/`, as notas da
 *  pessoa e a pasta dos outros agentes (a dele o turno recebe à parte). */
export const padroesDoRecorte = ({ slugs }) => ["/*", "!/config/", "!/privado/", "!/Resources/claude-projects/",
  "!/Projects/*", ...slugs.map((s) => `/Projects/${s}/`), "!/Archives/projetos/*", ...slugs.map((s) => `/Archives/projetos/${s}/`), ""].join("\n");

/** Um recorte só pode crescer na mesma worktree: o que saiu da lista já foi lido, e a conversa não segue (projeto-perdido.mjs). */
export const cabeNo = (antes, agora) => Boolean(antes) && antes.pessoa === agora.pessoa && antes.agente === agora.agente && antes.slugs.every((s) => agora.slugs.includes(s));

/** O servidor commita este caminho da worktree? A regra é lida agora, não a do começo do turno. */
export function podeGravar(raiz, { pessoa, agente }, caminho) {
  const segs = String(caminho).split("/");
  if (segs.length < 2 || segs.some((s) => !s || s === ".." || (s.startsWith(".") && s !== ".gitkeep"))) return false;
  const [a, b, c, d] = segs, resto = segs.length;
  const onde = a === "Projects" ? resto > 2 && NOME.test(b) && !(resto === 3 && c === "projeto.json")
    : a === "Archives" ? b === "projetos" && resto > 3 && NOME.test(c) && !(resto === 4 && d === "projeto.json")
    : a === "Resources" || a === "Spaces";
  return onde && agenteVe(raiz, agente, caminho) && podeVer(raiz, pessoa, caminho);
}

/** O agente e a pessoa veem este arquivo do brain? */
export const veDoRecorte = (raiz, { pessoa, agente }, caminho) => agenteVe(raiz, agente, caminho) && podeVer(raiz, pessoa, caminho);

/** O terminal dele grava na própria pasta: um link dali para fora seria seguido depois por quem lê a pasta sem caixa. */
export function tirarLinksParaFora(pasta) {
  let base;
  try { base = realpathSync(pasta); } catch { return; }
  const olhar = (dir) => {
    for (const i of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, i.name);
      if (i.isDirectory()) { olhar(p); continue; }
      if (!lstatSync(p).isSymbolicLink()) continue;
      let alvo = "";
      try { alvo = realpathSync(p); } catch { /* quebrado: sai também */ }
      if (!alvo.startsWith(base + sep)) unlinkSync(p);
    }
  };
  olhar(base);
}

// Só o dono e o nome: o host pode ser um apelido do ssh (git@github-x:dono/nome.git).
const donoENome = (url) => /[:/]([^/\s:]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(`/${url}`)?.[1].toLowerCase() ?? null;
/** O clone é do brain, que tem todos os projetos? Pelo remoto ou pelo primeiro commit: a cópia renomeada e o fork têm a mesma história. */
export function ehCloneDoBrain(raiz, clone, slug = null) {
  const brain = donoENome(remotoDe(raiz));
  if (brain && [remotoDe(clone), slug ?? ""].some((x) => donoENome(x) === brain)) return true;
  const git = (dir, ...args) => spawnSync("git", ["-C", dir, ...TRAVAS_GIT, ...args], { encoding: "utf8", timeout: 10_000, env: ambienteGit() });
  const inicio = git(raiz, "rev-list", "--max-parents=0", "HEAD");
  if (inicio.error) return true;
  return String(inicio.stdout).split("\n").filter(Boolean).some((c) => { const r = git(clone, "cat-file", "-e", `${c}^{commit}`); return Boolean(r.error) || r.status === 0; });
}
