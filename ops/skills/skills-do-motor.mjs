// Skills do motor: a pasta Skills/ do motor e a do workspace se completam.
// A resolução é por arquivo: o SKILL.md do workspace vale no lugar do motor; LOGS.md e LEARNINGS.md são sempre
// do workspace; o motor nunca é gravado. Regra da spec de 2 dez.
import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { moduloLigado } from "../comum/cliente.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";

export const SKILLS_DO_MOTOR = Object.freeze({
  anotar: { quando: '"anota", "não esquece"' },
  "captura-aprendizado": { quando: '"deu errado, faz assim": correção de skill' },
  "gerar-arquivo": { quando: '"faz um PDF disso", "me manda em planilha"' },
  lint: { quando: "saúde da pasta" },
  entrevista: { quando: '"quero ensinar uma tarefa"', modulo: "entrevista" },
});

export const SO_DO_WORKSPACE = Object.freeze(["LOGS.md", "LEARNINGS.md"]);

// Trocas por workspace, só para teste (como a fila do brain).
const pastas = new Map();

export function usarSkillsDoMotor(raiz, pasta) {
  pastas.set(resolve(raiz), pasta);
}

export function pastaDoMotor(raiz) {
  return pastas.get(resolve(raiz)) ?? join(raizDoMotor(), "Skills");
}

export function nomeDeSkillDoMotor(nome) {
  return Object.hasOwn(SKILLS_DO_MOTOR, nome);
}

const real = (caminho) => { try { return realpathSync.native(caminho); } catch { return caminho; } };

function ehArquivo(caminho) {
  try { return statSync(caminho).isFile(); } catch { return false; }
}

function ehLink(caminho) {
  try { return lstatSync(caminho).isSymbolicLink(); } catch { return false; }
}

// Pasta de skill no motor: pasta de verdade (não link) com SKILL.md.
function pastaDaSkill(raiz, nome) {
  const pasta = join(pastaDoMotor(raiz), nome);
  let st;
  try { st = lstatSync(pasta); } catch { return null; }
  if (!st.isDirectory() || st.isSymbolicLink()) return null;
  return ehArquivo(join(pasta, "SKILL.md")) ? pasta : null;
}

// Módulo que lança vale desligado.
function moduloAtivo(raiz, nome) {
  try { return moduloLigado(nome, raiz); } catch { return false; }
}

export function skillsDoMotor(raiz) {
  if (!pastas.has(resolve(raiz)) && real(raiz) === real(raizDoMotor())) return [];
  return Object.keys(SKILLS_DO_MOTOR).filter((nome) => {
    if (!pastaDaSkill(raiz, nome)) return false;
    const { modulo } = SKILLS_DO_MOTOR[nome];
    if (modulo && !moduloAtivo(raiz, modulo)) return false;
    return !existsSync(join(raiz, "Skills", nome, "SKILL.md"));
  });
}

export function origemDaSkill(raiz, nome) {
  if (!/^[a-z0-9-]+$/.test(nome)) return null;
  if (existsSync(join(raiz, "Skills", nome, "SKILL.md"))) return "workspace";
  return skillsDoMotor(raiz).includes(nome) ? "motor" : null;
}

export function moduloDesligado(raiz, nome) {
  if (!nomeDeSkillDoMotor(nome)) return null;
  const { modulo } = SKILLS_DO_MOTOR[nome];
  if (!modulo || !pastaDaSkill(raiz, nome)) return null;
  return moduloAtivo(raiz, modulo) ? null : modulo;
}

export function arquivoDoMotor(raiz, rel) {
  const m = /^Skills\/([^/]+)\/(.+)$/.exec(rel);
  if (!m) return null;
  const [, nome, resto] = m;
  if (origemDaSkill(raiz, nome) !== "motor") return null;
  const partes = resto.split("/");
  if (partes.some((p) => p === "" || p === ".." || p.startsWith("."))) return null;
  if (SO_DO_WORKSPACE.includes(resto)) return null;
  const alvo = join(pastaDoMotor(raiz), nome, ...partes);
  if (!ehArquivo(alvo)) return null;
  const raizSkills = real(pastaDoMotor(raiz));
  const realDoAlvo = real(alvo);
  return realDoAlvo.startsWith(join(raizSkills, nome) + sep) ? alvo : null;
}

export function itensDoMotor(raiz, rel) {
  if (rel === "Skills") {
    const nomes = skillsDoMotor(raiz);
    return nomes.length ? nomes : null;
  }
  const m = /^Skills\/([^/]+)$/.exec(rel);
  if (!m) return null;
  const nome = m[1];
  if (origemDaSkill(raiz, nome) !== "motor") return null;
  const pasta = join(pastaDoMotor(raiz), nome);
  let nomes;
  try { nomes = readdirSync(pasta); } catch { return null; }
  return nomes.filter((n) => !n.startsWith(".") && !SO_DO_WORKSPACE.includes(n) && !ehLink(join(pasta, n))).sort();
}

export function linhaNaTabela(texto, linha) {
  const eol = texto.includes("\r\n") ? "\r\n" : "\n";
  const linhas = texto.split(eol);
  const ultima = linhas.findLastIndex((l) => l.startsWith("|"));
  if (ultima < 0) return null;
  linhas.splice(ultima + 1, 0, linha);
  return linhas.join(eol);
}

export function indiceDeSkills(raiz, texto) {
  const listadas = new Set();
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*\|\s*`([^`]+)`\s*\|/);
    if (m) listadas.add(m[1]);
  }
  const visiveis = skillsDoMotor(raiz);
  let saida = texto;
  for (const nome of Object.keys(SKILLS_DO_MOTOR)) {
    if (listadas.has(nome) || !visiveis.includes(nome)) continue;
    const novo = linhaNaTabela(saida, `| \`${nome}\` | ${SKILLS_DO_MOTOR[nome].quando} |`);
    if (novo === null) return texto;
    saida = novo;
  }
  return saida;
}
