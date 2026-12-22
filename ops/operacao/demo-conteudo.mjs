// A história da demonstração (modelos/demo): demo.json com pessoas, agentes, projetos, memória, rotinas, propostas e
// conversas, e arquivos/ com os .md que vão por cima do molde do workspace. Trocar o roteiro é trocar o texto lá.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";

export const PASTA_DA_DEMO = join(raizDoMotor(), "modelos", "demo");

// `arquivos`: { nome: texto }. `textos`: tudo o que vai para a tela, para a guarda de nome real conferir.
export function lerConteudo(pasta = PASTA_DA_DEMO) {
  const bruto = readFileSync(join(pasta, "demo.json"), "utf8");
  const base = join(pasta, "arquivos");
  const arquivos = Object.fromEntries(readdirSync(base).sort().map((nome) => [nome, readFileSync(join(base, nome), "utf8")]));
  return { ...JSON.parse(bruto), arquivos, textos: [bruto, ...Object.values(arquivos)] };
}
