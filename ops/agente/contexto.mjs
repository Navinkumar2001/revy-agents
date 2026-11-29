// O que o OpenClaw não injeta sozinho. Ele só põe no prompt os arquivos de nome
// reconhecido (AGENTS, SOUL, IDENTITY, USER, MEMORY); RULES, WORKSPACE e SKILLS
// ficavam de fora, e o modelo raramente os abria (medido em 21 out 2026: sem a tabela
// de skills, os casos falhavam com "abriu nenhuma skill"). TOOLS.md também: no 2026.9.9
// ele é legado (o doctor quer movê-lo para "## Tools" do AGENTS.md) e não entra mais.
// Sem ele o modelo não via os ids exatos das tools de MCP e buscava cada uma com
// tool_search antes de chamar (systemPromptReport de 25 out 2026).
// O plugin brain-tetos acrescenta este texto ao prompt de sistema a cada turno,
// lendo as cópias da pasta do agente (privado/<pessoa>).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ARQUIVOS_DO_CONTEXTO = ["RULES.md", "WORKSPACE.md", "TOOLS.md", "SKILLS.md"];
const MAX_POR_ARQUIVO = 8000;

// O Temporal Context do OpenClaw traz só "Current date: AAAA-MM-DD"; sem o dia da semana o modelo
// chutou "sábado" numa segunda (9 nov 2026). O dia muda uma vez por dia, o que só refaz o cache do prompt então.
// `agora` é Date ou instante em ms.
export function linhaDeData(agora = new Date()) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .format(agora).replace(/^(\S+), (\d+) de/, "$1, $2 de");
}

export function contextoExtra(pasta, { maxPorArquivo = MAX_POR_ARQUIVO, agora = new Date() } = {}) {
  if (!pasta) return "";
  const partes = [];
  for (const nome of ARQUIVOS_DO_CONTEXTO) {
    const arq = join(pasta, nome);
    if (!existsSync(arq)) continue;
    let texto = readFileSync(arq, "utf8").trim();
    if (texto.length > maxPorArquivo) texto = `${texto.slice(0, maxPorArquivo)}\n(cortado: leia ${nome} inteiro)`;
    partes.push(`## ${nome}\n${texto}`);
  }
  if (!partes.length) return "";
  return [
    `Hoje é ${linhaDeData(agora)} (horário de São Paulo). Dia da semana e data relativa ("amanhã", "essa semana") saem daqui, nunca de cálculo meu.`,
    "Estes arquivos que o AGENTS.md manda ler já estão carregados abaixo.",
    "A cada pedido, confiro a tabela do SKILLS.md: quando o pedido casa com uma skill, abro Skills/<nome>/SKILL.md com brain__ler e sigo os passos dela antes de responder.",
    "Para dizer o que sei fazer ou listar as skills, a tabela do SKILLS.md já basta: não abro SKILL.md nenhum. Abro só o da skill que vou usar agora, uma de cada vez.",
    "",
    ...partes,
  ].join("\n\n");
}
