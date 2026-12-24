// Quais agentes usam cada skill (tela Ajustes). config/skills-agentes.json: { "<skill>": ["id-do-agente", ...] }.
// Skill fora do arquivo vale para todos, e é assim que agente novo nasce com ela; skill restrita só vale para quem está
// na lista (vazia: ninguém). O corte vale nos dois motores: no gateway pelo plugin (tira a linha do SKILLS.md do prompt e
// barra a leitura) e no Claude Code pelas regras de `deny` e uma nota no prompt. Sem import com efeito: o plugin carrega.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { gravarAtomico, ehObjeto } from "../comum/util.mjs";

export const ARQUIVO_QUEM_USA = "config/skills-agentes.json";
const SLUG = /^[a-z][a-z0-9-]{0,63}$/;

// Arquivo quebrado lança: quem barra trata como "não sei" e não libera.
export function lerQuemUsa(raiz) {
  const arquivo = join(raiz, ARQUIVO_QUEM_USA);
  if (!existsSync(arquivo)) return {};
  const dados = JSON.parse(readFileSync(arquivo, "utf8"));
  if (!ehObjeto(dados)) throw new Error(`${ARQUIVO_QUEM_USA} deve ser um objeto.`);
  return Object.fromEntries(Object.entries(dados).filter(([s, v]) => SLUG.test(s) && Array.isArray(v)).map(([s, v]) => [s, v.filter((x) => typeof x === "string")]));
}

// `agentes` null volta a valer para todos (tira a entrada). Devolve o caminho relativo, para o commit.
export function definirQuemUsa(raiz, skill, agentes) {
  if (typeof skill !== "string" || !SLUG.test(skill)) throw Object.assign(new Error("Skill inválida."), { status: 400 });
  const todos = lerQuemUsa(raiz);
  if (agentes === null) delete todos[skill]; else todos[skill] = [...new Set(agentes)].sort();
  const arquivo = join(raiz, ARQUIVO_QUEM_USA);
  mkdirSync(dirname(arquivo), { recursive: true });
  gravarAtomico(arquivo, `${JSON.stringify(todos, null, 2)}\n`);
  return ARQUIVO_QUEM_USA;
}

export function skillsForaDoAgente(raiz, agente) {
  return Object.entries(lerQuemUsa(raiz)).filter(([, ids]) => !ids.includes(agente)).map(([s]) => s);
}

// Tira da tabela do SKILLS.md as linhas das skills que não são deste agente.
export function semAsSkills(texto, fora) {
  if (!fora.length) return texto;
  const nomes = new Set(fora);
  return String(texto).split("\n").filter((l) => !nomes.has(/^\|\s*`([a-z][a-z0-9-]*)`\s*\|/.exec(l)?.[1])).join("\n");
}

// A skill cuja pasta o caminho toca ("Skills/x/SKILL.md", absoluto ou com volta por ".."). Sem uma, null.
export function skillDoCaminho(caminho) {
  const limpo = posix.normalize(String(caminho ?? "").replace(/\\/g, "/"));
  return /(?:^|\/)skills\/([^/]+)/i.exec(limpo)?.[1]?.toLowerCase() ?? null;
}

const LEITORES = /^(?:read|brain_[a-z0-9-]+__(?:ler|ler_documento|rodar))$/;
// O gancho do plugin antes de cada tool: ler ou rodar skill que não é do agente volta barrado, com o motivo.
export function barrarSkill(raiz, agente, toolName, params = {}) {
  if (!LEITORES.test(String(toolName ?? ""))) return undefined;
  const skill = String(toolName).endsWith("__rodar") ? String(params.skill ?? "").toLowerCase() : skillDoCaminho(params.caminho ?? params.path ?? params.file_path);
  if (!skill) return undefined;
  if (!skillsForaDoAgente(raiz, agente).includes(skill)) return undefined;
  return { block: true, blockReason: `A skill ${skill} não é deste agente. O dono escolhe quem a usa em Ajustes, Skills.` };
}
