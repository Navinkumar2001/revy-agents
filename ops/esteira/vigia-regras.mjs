// Regras puras do vigia de PR: quando repetir o CI, quando devolver o card ao Dev e quem escreveu cada comentário.
import { limpo } from "../comum/invisivel.mjs";

export const FALHAS_DE_CI = Object.freeze(["failure", "timed_out", "startup_failure"]);

// runs: do commit da cabeça, { id, nome, status, conclusao, tentativa }. rerun: Map id -> "ok"|"falhou" das tentativas novas já pedidas.
export function avaliarCI({ runs = [], rerun = new Map(), podeRodarDeNovo = true } = {}) {
  if (runs.length === 0) return { acao: "nada", ids: [] };
  if (runs.some((r) => r.status !== "completed")) return { acao: "esperar", ids: [] };
  const falhos = runs.filter((r) => FALHAS_DE_CI.includes(r.conclusao));
  if (falhos.length === 0) return { acao: "nada", ids: [] };
  if (!podeRodarDeNovo) return { acao: "voltar", ids: falhos.map((r) => r.id) };
  const novos = falhos.filter((r) => !rerun.has(r.id));
  if (novos.length > 0) return { acao: "rodar-de-novo", ids: novos.map((r) => r.id) };
  const decididos = falhos.filter((r) => r.tentativa >= 2 || rerun.get(r.id) === "falhou");
  if (decididos.length === falhos.length) return { acao: "voltar", ids: decididos.map((r) => r.id) };
  return { acao: "esperar", ids: [] };
}

// comentarios: { id, autor, bot, texto, url, local }. vistos: Set de ids. eu: login do gh do servidor (o dono).
// O texto sai como a tela o mostra: o dono manda atender o que leu, e o Dev não recebe nada escondido.
export function separarComentarios(comentarios = [], { vistos = new Set(), eu = "" } = {}) {
  const doDono = [];
  const deTerceiros = [];
  for (const c of comentarios) {
    const texto = limpo(c.texto).trim();
    if (vistos.has(c.id) || !texto) continue;
    const meu = !c.bot && typeof eu === "string" && eu !== "" && typeof c.autor === "string" && c.autor !== "" && c.autor.toLowerCase() === eu.toLowerCase();
    (meu ? doDono : deTerceiros).push({ ...c, texto });
  }
  return { doDono, deTerceiros };
}
