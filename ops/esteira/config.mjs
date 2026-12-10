// Config da esteira (pedido -> PR) do agente Desenvolvedor: etapas ligadas, repos, freios e as regras de main/brain.
import { erro } from "../comum/util.mjs";

export const ETAPAS = Object.freeze(["grill", "produto", "design", "dev", "qa", "review", "seguranca"]);
export const ESTEIRA_PADRAO = Object.freeze({
  etapas: Object.freeze({ grill: true, produto: true, design: false, dev: true, qa: false, review: false, seguranca: false }),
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

export function podeMandarNaMain(repo, regras) {
  const dono = donoDe(repo);
  if (!dono || !String(repo).includes("/")) return false;
  if ((regras?.orgsBarradas ?? []).some((o) => String(o).toLowerCase() === dono)) return false;
  return (regras?.donosMain ?? []).some((d) => String(d).toLowerCase() === dono);
}

export function ehOBrain(repo) { return typeof repo === "string" && repo.toLowerCase() === "gacherubini/gustavo-brain"; }
