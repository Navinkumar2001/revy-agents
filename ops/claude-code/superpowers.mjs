// Superpowers (github.com/obra/superpowers, MIT): o plugin de skills de programação, copiado em vendor/superpowers numa
// versão fixa (vendor/superpowers/ORIGEM.md). O Claude Code do painel carrega o plugin em toda conversa (--plugin-dir)
// e o OpenClaw lê as mesmas pastas como skills do agente do dono (ops/agente/config.mjs).
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PASTA_SUPERPOWERS = fileURLToPath(new URL("../../vendor/superpowers", import.meta.url));
export const pastaDasSkills = (pasta = PASTA_SUPERPOWERS) => join(pasta, "skills");

// Nomes das skills (o `name` do SKILL.md é igual ao nome da pasta em todas). Sem a pasta, nenhuma.
export function skillsDoSuperpowers(pasta = PASTA_SUPERPOWERS) {
  const skills = pastaDasSkills(pasta);
  if (!existsSync(skills)) return [];
  return readdirSync(skills, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(skills, d.name, "SKILL.md")))
    .map((d) => d.name)
    .sort();
}

// No OpenClaw o agente do dono é o assistente geral (Telegram): estas duas pedem skill antes de QUALQUER resposta e
// brainstorming antes de qualquer plano, "em software ou fora dele". Lá ficam de fora; as outras só disparam com código.
export const FORA_DO_OPENCLAW = Object.freeze(["using-superpowers", "brainstorming"]);
export const skillsDoOpenClaw = (pasta = PASTA_SUPERPOWERS) => skillsDoSuperpowers(pasta).filter((n) => !FORA_DO_OPENCLAW.includes(n));
