// De qual conta a ação sai: { id, apelido }, ou null quando não dá para saber. Serve ao "Sempre deixar", que vale por conta, e ao
// registro de uso. Lê só o que está em disco; quem confere a conta com a Composio é o adaptador (ops/conexoes/composio-mcp.mjs).
import { contasDoDono, nomearContas } from "../conexoes/composio-mcp.mjs";
import { lerIntegracoesAtivas } from "../conexoes/integracoes.mjs";
import { agenteDaEntrada, pessoaDaEntrada } from "../agente/agentes.mjs";
import { donoDe, lerPessoas } from "../pessoas/pessoa.mjs";

const semRede = async () => { throw new Error("sem rede"); };

// O app de uma tool da Composio: o da lista da instalação, ou o começo do nome.
function appDe(raiz, tool) {
  const kits = Object.entries(lerIntegracoesAtivas(raiz).composio?.toolkits ?? {});
  return kits.find(([, ts]) => ts.some((t) => t.toLowerCase() === tool.toLowerCase()))?.[0] ?? tool.split("_")[0].toLowerCase();
}

export const contaDaAcao = (raiz) => async ({ entrada, toolName, params }) => {
  const [, servidor, tool] = /^(.+?)__(.+)$/.exec(String(toolName ?? "")) ?? [];
  if (!servidor || servidor === "playwright") return null;
  // Conta fora da Composio: cada servidor é uma conta só, sem a entrada no nome.
  if (!/^composio(_|$)/i.test(servidor)) return { id: servidor.toLowerCase().replace(new RegExp(`_${entrada}$`, "i"), ""), apelido: "" };
  const dono = donoDe(lerPessoas(raiz)), app = appDe(raiz, tool), pedida = params?.conta;
  if (!dono) return null;
  const permitidas = await contasDoDono({ raiz, pessoa: dono, agente: agenteDaEntrada(entrada), falante: pessoaDaEntrada(entrada), apps: [app], chamar: semRede })(app);
  if (permitidas === null) return pedida === undefined ? { id: "unica", apelido: "" } : null;
  const nomeadas = nomearContas(permitidas);
  if (pedida === undefined) return nomeadas.length === 1 ? nomeadas[0] : null;
  return typeof pedida === "string" ? nomeadas.find((c) => c.apelido.toLowerCase() === pedida.trim().toLowerCase() || c.id === pedida) ?? null : null;
};
