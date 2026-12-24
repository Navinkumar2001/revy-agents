// MCP da pesquisa na internet para o Claude Code do chat do painel (vai em --mcp-config): web_search e web_fetch do mesmo provedor
// grátis do gateway, para todo agente e todo modelo (ops/conexoes/pesquisa-web.mjs). A etapa do card, a rodada da prospecção e a
// rotina de review não o levam. O env é montado do zero: BRAIN_RAIZ só diz onde está o .env cujos valores nunca saem numa consulta.
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";

export function configMcpPesquisa({ raiz, motor = raizDoMotor(), node = process.execPath }) {
  return { pesquisa: { command: node, args: [join(motor, "ops", "conexoes", "pesquisa-web-mcp.mjs")], env: { BRAIN_RAIZ: raiz } } };
}
