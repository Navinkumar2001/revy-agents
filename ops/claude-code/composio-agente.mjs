// MCP da Composio para o Claude Code de um agente (vai em --mcp-config): o mesmo adaptador de leitura do gateway,
// com BRAIN_PESSOA e BRAIN_AGENTE para só entrarem as contas que o agente recebeu. O ambiente do Claude Code é filtrado
// (ambiente.mjs), então as variáveis da integração vão expandidas aqui. A Revy e o agente sem conta da Composio ficam sem.
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { lerAgentes, REVY } from "../agente/agentes.mjs";
import { composioDoAgente, variaveisDe } from "../agente/config.mjs";
import { lerIntegracoes, validarIntegracoes } from "../conexoes/integracoes.mjs";
import { lerDonas } from "../conexoes/composio-donas.mjs";

export function mcpDaComposioDoAgente({ raiz, dono, agente, env = process.env, motor = raizDoMotor(), node = process.execPath }) {
  if (!agente || agente === REVY) return {};
  const registro = lerAgentes(raiz)[agente];
  if (!registro) return {};
  const toolkits = Object.fromEntries(Object.entries(lerDonas(raiz).contas).map(([id, c]) => [id, c.toolkit]));
  const achado = composioDoAgente({ p: dono, a: agente, agente: registro, externas: validarIntegracoes(lerIntegracoes(raiz)), toolkits })[0];
  if (!achado) return {};
  const variaveis = Object.fromEntries(Object.keys(variaveisDe(achado.integracao)).filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
  return { composio: { command: node, args: [join(motor, "ops", "conexoes", "composio-mcp.mjs")], env: { BRAIN_RAIZ: raiz, BRAIN_PESSOA: dono, BRAIN_AGENTE: agente, ...variaveis } } };
}
