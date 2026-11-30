// Trabalhar numa PR que já existe (spec de 30 nov 2026): o Gustavo cita "PR #123" (ou o link) na conversa liberada e o
// servidor passa a empurrar na branch dela. Só PR aberta, dele, do próprio repo (não de fork) e com head não protegida.
// Conferida ao fixar e de novo antes de cada push.
const PROTEGIDAS = ["main", "master", "develop", "trunk"];
const escapar = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function acharPR(texto, slug) {
  const t = String(texto ?? "");
  const link = new RegExp(`github\\.com/${escapar(slug)}/pull/(\\d+)`, "i").exec(t);
  const citada = link ?? /(?:^|[^\w])(?:pr|pull request)\s*#?\s*(\d+)\b/i.exec(t);
  const n = citada ? Number(citada[1]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

import { ambienteGit } from "./git-seguro.mjs";

const SEM_PROMPT = { GIT_TERMINAL_PROMPT: "0" };
const json = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };

export async function conferirPR({ slug, numero, executar }) {
  const v = await executar("gh", ["pr", "view", String(numero), "--repo", slug, "--json", "state,author,headRefName,baseRefName,isCrossRepository,url"], { ambiente: ambienteGit(SEM_PROMPT) });
  const pr = v.status === 0 ? json(v) : null;
  if (!pr) return { ok: false, motivo: `não consegui ler a PR #${numero} de ${slug}` };
  if (pr.state === "MERGED") return { ok: false, motivo: `a PR #${numero} já foi mergeada` };
  if (pr.state !== "OPEN") return { ok: false, motivo: `a PR #${numero} está fechada` };
  const eu = await executar("gh", ["api", "user", "--jq", ".login"], { ambiente: ambienteGit(SEM_PROMPT) });
  const login = eu.status === 0 ? eu.stdout.trim().toLowerCase() : "";
  if (!login || String(pr.author?.login ?? "").toLowerCase() !== login) return { ok: false, motivo: `a PR #${numero} não é sua` };
  if (pr.isCrossRepository !== false) return { ok: false, motivo: `a PR #${numero} vem de um fork` };
  const head = String(pr.headRefName ?? ""), base = String(pr.baseRefName ?? "");
  if (!head || PROTEGIDAS.includes(head.toLowerCase()) || head.toLowerCase() === base.toLowerCase()) return { ok: false, motivo: `a branch da PR #${numero} (${head}) é protegida` };
  const p = await executar("gh", ["api", `repos/${slug}/branches/${head}`, "--jq", ".protected"], { ambiente: ambienteGit(SEM_PROMPT) });
  if (p.status !== 0 || p.stdout.trim() !== "false") return { ok: false, motivo: `a branch da PR #${numero} (${head}) é protegida no GitHub` };
  return { ok: true, numero: Number(numero), head, base, url: String(pr.url ?? "") };
}
