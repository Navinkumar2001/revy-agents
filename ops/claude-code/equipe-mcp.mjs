// MCP da equipe para o Claude Code do chat do painel (vai em --mcp-config): o mesmo brain-mcp do gateway, só com a tool
// `perguntar_ao_agente` (BRAIN_MCP_SO). Quem pergunta e de onde vão no ambiente do processo, que o modelo não controla:
// BRAIN_MCP_CHAVE é a chave da conversa (agent:<entrada>:explicit:<conversa>, a mesma forma da conversa do painel no
// gateway), e é ela que diz à delegação quem está esperando e onde cai o "sim" do agente chamado. A Revy é "revy".
// Só o chat: a etapa do card não leva este MCP. O env é montado do zero: nada do .env do brain passa.
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { idDaEntrada, REVY } from "../agente/agentes.mjs";

export function configMcpEquipe({ raiz, motor = raizDoMotor(), pessoa, agente = REVY, conversa, node = process.execPath }) {
  const entrada = idDaEntrada(pessoa, agente || REVY);
  return { equipe: {
    command: node,
    args: [join(motor, "ops", "empresa", "brain-mcp.mjs")],
    env: { BRAIN_PESSOA: pessoa, BRAIN_RAIZ: raiz, BRAIN_MCP_SO: "equipe", BRAIN_MCP_AGENTE: agente || REVY, BRAIN_MCP_CHAVE: `agent:${entrada}:explicit:${String(conversa).toLowerCase()}` },
  } };
}
