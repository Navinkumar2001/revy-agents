// A história da demonstração (modelos/demo): demo.json com pessoas, agentes, projetos, memória, rotinas, propostas,
// conversas e o consumo do dia; skills/ com a pasta de cada skill; arquivos/ com os .md que vão por cima do molde do
// workspace. Trocar o roteiro é trocar o texto lá. A de uma instalação em inglês é modelos/demo-en: a mesma gente e a mesma
// estrutura, num escritório dos Estados Unidos (imposto brasileiro traduzido não diria nada a ninguém).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";

export const pastaDaDemo = (idioma) => join(raizDoMotor(), "modelos", idioma === "en" ? "demo-en" : "demo");

// `arquivos`: { nome: texto }. `textos`: tudo o que vai para a tela, para a guarda de nome real conferir.
export function lerConteudo(pasta = pastaDaDemo()) {
  const bruto = readFileSync(join(pasta, "demo.json"), "utf8");
  const base = join(pasta, "arquivos");
  const arquivos = Object.fromEntries(readdirSync(base).sort().map((nome) => [nome, readFileSync(join(base, nome), "utf8")]));
  const demo = JSON.parse(bruto);
  const daSkill = (nome, arquivo) => readFileSync(join(pasta, "skills", nome, arquivo), "utf8");
  const skills = demo.skills.map((s) => ({ ...s, conteudo: daSkill(s.nome, "SKILL.md"), casos: JSON.parse(daSkill(s.nome, "casos.json")) }));
  return { ...demo, skills, arquivos, textos: [bruto, ...Object.values(arquivos), ...skills.flatMap((s) => [s.conteudo, JSON.stringify(s.casos)])] };
}
