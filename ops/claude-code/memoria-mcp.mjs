// MCP do "Aprende com você" para o Claude Code do painel (vai em --mcp-config): o mesmo brain-mcp do gateway, só com a tool
// `aprender` (BRAIN_MCP_SO). De que agente é a conversa vai no ambiente do processo (BRAIN_MCP_AGENTE), que o modelo não
// controla; a Revy é "revy". O env é montado do zero: nada do .env do brain passa.
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { REVY } from "../agente/agentes.mjs";

export function configMcpMemoria({ raiz, motor = raizDoMotor(), pessoa, agente = REVY, node = process.execPath }) {
  return { memoria: {
    command: node,
    args: [join(motor, "ops", "empresa", "brain-mcp.mjs")],
    env: { BRAIN_PESSOA: pessoa, BRAIN_RAIZ: raiz, BRAIN_MCP_SO: "aprender", BRAIN_MCP_AGENTE: agente || REVY },
  } };
}
