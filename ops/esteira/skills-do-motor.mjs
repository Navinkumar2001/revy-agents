// Skills da esteira que vêm com o motor (vendor/esteira; origem e licenças no ORIGEM.md de lá). Uma instalação nova, sem
// plugin nem skill na pasta da conta, roda a esteira com elas. Só entram as que a pessoa não tem: a etapa recebe um plugin
// montado na hora com essas, e a skill da conta (ou de um plugin dela) continua valendo primeiro, sem nome repetido.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PASTA_SKILLS_DO_MOTOR = fileURLToPath(new URL("../../vendor/esteira", import.meta.url));
export const NOME_DO_PLUGIN = "skills-da-esteira";

export const temNoMotor = (nome, motor = PASTA_SKILLS_DO_MOTOR) => Boolean(motor) && existsSync(join(motor, "skills", nome, "SKILL.md"));

// O plugin do Claude Code com só `nomes`, copiados do motor para `destino` (refeito a cada etapa). Sem nome: apaga e devolve null.
export function montarPluginDoMotor(nomes, destino, motor = PASTA_SKILLS_DO_MOTOR) {
  rmSync(destino, { recursive: true, force: true });
  if (!nomes?.length) return null;
  mkdirSync(join(destino, ".claude-plugin"), { recursive: true });
  writeFileSync(join(destino, ".claude-plugin", "plugin.json"), JSON.stringify({ name: NOME_DO_PLUGIN, description: "Skills da esteira que vêm com o motor.", version: "1.0.0" }, null, 2));
  for (const n of nomes) cpSync(join(motor, "skills", n), join(destino, "skills", n), { recursive: true });
  return destino;
}
