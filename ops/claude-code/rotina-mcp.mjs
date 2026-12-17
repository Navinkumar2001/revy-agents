// MCP de rotinas para o Claude Code do painel (vai em --mcp-config): o mesmo brain-mcp do gateway, só com as tools
// `propor_cron` e `crons` (BRAIN_MCP_SO). De que agente é a conversa vai no ambiente do processo (BRAIN_MCP_AGENTE), que o
// modelo não controla: a rotina nasce rodando nesse agente. A Revy é "revy". O env é montado do zero: nada do .env passa.
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { REVY } from "../agente/agentes.mjs";

export function configMcpRotina({ raiz, motor = raizDoMotor(), pessoa, agente = REVY, node = process.execPath }) {
  return { rotina: {
    command: node,
    args: [join(motor, "ops", "empresa", "brain-mcp.mjs")],
    env: { BRAIN_PESSOA: pessoa, BRAIN_RAIZ: raiz, BRAIN_MCP_SO: "rotina", BRAIN_MCP_AGENTE: agente || REVY },
  } };
}
