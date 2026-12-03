// MCP da prospecção para o Claude Code do painel (vai em --mcp-config): o mesmo brain-mcp do gateway, só com as quatro
// tools prospeccao_* (BRAIN_MCP_SO) e com Claude como modelo padrão do disparo. O env é montado do zero: nada do .env do brain
// passa além do que o cliente da prospecção lê (ops/conexoes/prospeccao.mjs). PATH e HOME o Claude Code já dá ao processo MCP.
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";

const DO_CLIENTE = ["PROSPECCAO_TOKEN", "PROSPECCAO_PORTA"];

export function configMcpProspeccao({ raiz, motor = raizDoMotor(), pessoa, env = process.env, node = process.execPath }) {
  const doCliente = Object.fromEntries(DO_CLIENTE.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
  return { prospeccao: {
    command: node,
    args: [join(motor, "ops", "empresa", "brain-mcp.mjs")],
    env: { BRAIN_PESSOA: pessoa, BRAIN_RAIZ: raiz, BRAIN_MCP_SO: "prospeccao", BRAIN_MCP_MODELO_PROSPECCAO: "claude", ...doCliente },
  } };
}
