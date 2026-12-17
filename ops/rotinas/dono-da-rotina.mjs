// Em que agente a rotina proposta pela conversa vai rodar. O brain MCP é um só para a Revy e para todos os agentes da pessoa
// e não sabe quem chamou; o gateway sabe. O agente vem do contexto (gancho before_tool_call), nunca do que o modelo escreve.
import { REVY, agenteDaEntrada, pessoaDaEntrada } from "../agente/agentes.mjs";

const PROPOR_CRON_RE = /^brain_[a-z0-9-]+__propor_cron$/;

// Gancho before_tool_call: apaga `entrada` e `agente` do modelo e põe a entrada do contexto. Sem ela a tool é barrada, não adivinhada.
export function paramsComEntradaDaRotina({ toolName, params }, ctx) {
  if (!PROPOR_CRON_RE.test(toolName ?? "")) return undefined;
  const { entrada: _a, agente: _b, ...resto } = params ?? {};
  if (typeof ctx?.agentId === "string" && ctx.agentId) return { params: { ...resto, entrada: ctx.agentId } };
  return { block: true, blockReason: "Não consegui identificar o agente desta conversa, então não criei a rotina." };
}

// No processo do brain MCP: o agente em que a rotina roda (undefined = Revy). O ambiente (Claude Code) vence a entrada.
export function agenteDaProposta({ pessoa, env, entrada }) {
  const doAmbiente = env?.BRAIN_MCP_AGENTE;
  if (typeof doAmbiente === "string" && doAmbiente) return doAmbiente === REVY ? undefined : doAmbiente;
  if (!entrada) return undefined;
  if (pessoaDaEntrada(entrada) !== pessoa) throw new Error("rotina de outra pessoa");
  const agente = agenteDaEntrada(entrada);
  return agente === REVY ? undefined : agente;
}
