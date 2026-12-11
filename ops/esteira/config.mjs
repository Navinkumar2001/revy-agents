// Config da esteira (pedido -> PR) do agente Desenvolvedor: etapas ligadas, repos, freios e as regras de main/brain.
import { spawnSync } from "node:child_process";
import { erro } from "../comum/util.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";

export const ETAPAS = Object.freeze(["grill", "produto", "design", "dev", "qa", "review", "seguranca"]);
export const ESTEIRA_PADRAO = Object.freeze({
  etapas: Object.freeze({ grill: true, produto: true, design: false, dev: true, qa: true, review: true, seguranca: false }),
  repos: Object.freeze([]),
  freios: Object.freeze({ voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 2 }),
});

const MAX_REPOS = 30;
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/;
const SLUG = /^[a-z0-9][a-z0-9_-]*$/;
const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const FREIOS_MAX = { voltas: 20, semProgresso: 20, mesmaFalha: 20, processos: 4 };

export function validarEsteira(v) {
  if (v === undefined) return structuredClone(ESTEIRA_PADRAO);
  if (!objeto(v)) throw erro(400, "A esteira deve ser um objeto.");
  const etapas = { ...ESTEIRA_PADRAO.etapas };
  if (v.etapas !== undefined) {
    if (!objeto(v.etapas)) throw erro(400, "As etapas da esteira devem ser um objeto.");
    for (const [k, on] of Object.entries(v.etapas)) {
      if (!ETAPAS.includes(k)) throw erro(400, `Etapa desconhecida: ${k}.`);
      if (typeof on !== "boolean") throw erro(400, `A etapa ${k} deve ser ligada ou desligada.`);
      etapas[k] = on;
    }
  }
  let repos = [];
  if (v.repos !== undefined) {
    if (!Array.isArray(v.repos)) throw erro(400, "Os repos da esteira devem ser uma lista.");
    if (v.repos.length > MAX_REPOS) throw erro(400, `A esteira aceita no máximo ${MAX_REPOS} repos.`);
    const vistos = new Set();
    repos = v.repos.map((r) => {
      if (!objeto(r) || typeof r.repo !== "string" || !REPO.test(r.repo.trim())) throw erro(400, `Repo inválido: ${objeto(r) ? String(r.repo) : String(r)}.`);
      if (typeof r.projeto !== "string" || !SLUG.test(r.projeto)) throw erro(400, `Projeto inválido: ${String(r.projeto)}.`);
      const chave = r.repo.trim().toLowerCase();
      if (vistos.has(chave)) throw erro(400, `Repo repetido: ${r.repo.trim()}.`);
      vistos.add(chave);
      const item = { repo: r.repo.trim(), projeto: r.projeto };
      if (r.conta !== undefined) {
        if (typeof r.conta !== "string" || !r.conta.trim()) throw erro(400, `Conta inválida: ${String(r.conta)}.`);
        item.conta = r.conta.trim();
      }
      return item;
    });
  }
  const freios = { ...ESTEIRA_PADRAO.freios };
  if (v.freios !== undefined) {
    if (!objeto(v.freios)) throw erro(400, "Os freios da esteira devem ser um objeto.");
    for (const [k, n] of Object.entries(v.freios)) {
      if (!(k in FREIOS_MAX)) throw erro(400, `Freio desconhecido: ${k}.`);
      if (!Number.isInteger(n) || n < 1 || n > FREIOS_MAX[k]) throw erro(400, `O freio ${k} deve ser um inteiro de 1 a ${FREIOS_MAX[k]}.`);
      freios[k] = n;
    }
  }
  return { etapas, repos, freios };
}

const donoDe = (repo) => String(repo).split("/")[0].toLowerCase();

// Mesmo critério do destinoPermitido do ciclo para o push da branch: repo privado de um dono permitido (`donosMain`,
// fora de `orgsBarradas`). `alcance`: o que o ciclo.alcancaRepo devolveu.
export const MSG_REPO_RECUSADO = (repo) => `Repo público ou de terceiros: a esteira não empurra para ${repo}.`;
export function repoRecebePush(alcance, regras) {
  const dono = String(alcance?.dono ?? "").toLowerCase();
  if (alcance?.privado !== true || !dono) return false;
  if ((regras?.orgsBarradas ?? []).some((o) => String(o).toLowerCase() === dono)) return false;
  return (regras?.donosMain ?? []).some((d) => String(d).toLowerCase() === dono);
}

export function podeMandarNaMain(repo, regras) {
  const dono = donoDe(repo);
  if (!dono || !String(repo).includes("/")) return false;
  if ((regras?.orgsBarradas ?? []).some((o) => String(o).toLowerCase() === dono)) return false;
  return (regras?.donosMain ?? []).some((d) => String(d).toLowerCase() === dono);
}

// Repo em `esteira.qaBarrado` (cliente.json): o card trava ao chegar no QA e a etapa nunca começa (decisão 1 de 10 dez).
// Devolve o motivo para o card, ou null fora da lista. Quem usa é o `iniciar` da esteira.
export function qaBarrado(repo, regras) {
  const alvo = String(repo ?? "").toLowerCase();
  const achado = alvo ? (regras?.qaBarrado ?? []).find((r) => String(r).toLowerCase() === alvo) : undefined;
  if (!achado) return null;
  const nome = String(achado).split("/").pop();
  return `O QA do ${nome} precisa do ambiente de teste na VPS (ponto 6 do spec de 8 dez), que ainda não existe. Quando existir, tire o repo de esteira.qaBarrado em config/cliente.json e clique em Retomar.`;
}

// O brain é o repo do próprio workspace: o slug "dono/nome" vem do remote origin dele, lido uma vez. Sem remote legível,
// nada é o brain (e avisa uma vez). `definirBrain(slug)` troca o valor (teste); `definirBrain()` volta a ler do git.
let brainSlug;
export function definirBrain(slug) { brainSlug = slug === undefined ? undefined : slug === null ? null : String(slug).toLowerCase(); }
export function slugDoRemote(url) {
  const m = String(url ?? "").trim().match(/github\.com[:/]+([^/\s:]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}
function brainDoWorkspace() {
  if (brainSlug !== undefined) return brainSlug;
  let slug = null;
  try {
    const r = spawnSync("git", ["-C", raizDoWorkspace(), "remote", "get-url", "origin"], { encoding: "utf8", timeout: 5000 });
    if (r.status === 0) slug = slugDoRemote(r.stdout);
  } catch { /* sem git: cai no aviso */ }
  if (!slug) console.warn("esteira: não consegui ler o remote origin do workspace; nenhum repo conta como o brain");
  return (brainSlug = slug);
}
export function ehOBrain(repo, { brain } = {}) {
  if (typeof repo !== "string") return false;
  const alvo = brain === undefined ? brainDoWorkspace() : brain && String(brain).toLowerCase();
  return !!alvo && repo.toLowerCase() === alvo;
}
