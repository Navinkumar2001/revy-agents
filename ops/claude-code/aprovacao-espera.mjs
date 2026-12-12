// O "sim" no Claude Code: a mesma regra do OpenClaw (precisaDeSim, avaliarChamada, conferir), esperando a resposta no próprio hook.
// Sem resposta no prazo, nega. O pedido fica gravado (30 min): se aprovarem depois, refazer a mesma chamada passa uma vez.
import { avaliarChamada, conferir, lerAprovacao, publica } from "../aprovacao/aprovacao.mjs";

export const ESPERA_MS = 10 * 60_000;
// Mais que a espera: o Claude Code não pode matar o hook antes de ele negar sozinho.
export const TIMEOUT_DO_HOOK_S = 900;

const MOTIVO_RECUSA = "Recusado por quem aprova. Não fiz.";
const MOTIVO_PRAZO = "Ninguém respondeu em 10 min. Não fiz. Se aprovarem depois, refaça a mesma chamada.";

// `mcp__composio__X` vira `composio_<entrada>__X` (o nome do OpenClaw, que o cartão usa para mostrar a conta);
// `mcp__<nome>__x` (login direto) vira `<nome>__x`.
export function nomeDoPedido(tool, entrada) {
  const m = /^mcp__(.+?)__(.+)$/.exec(String(tool ?? ""));
  if (!m) return String(tool ?? "");
  return m[1] === "composio" ? `composio_${entrada}__${m[2]}` : `${m[1]}__${m[2]}`;
}

export async function esperarAprovacao({ registro, entrada, sessao, tool, params, pessoas, lerAgentes, raiz, aoPedido = () => {}, agora = Date.now, dormir = (ms) => new Promise((r) => setTimeout(r, ms)), prazoMs = ESPERA_MS, intervaloMs = 2000 }) {
  const toolName = nomeDoPedido(tool, entrada);
  const chamada = { chave: `claude-code:${sessao}`, sessao, toolName, params, canal: "claude-code" };
  const r = await avaliarChamada(registro, { entrada, pessoas, lerAgentes, raiz, chamada }, agora());
  if (r.passa) return { passa: true };
  const id = r.aprovacao.id;
  await aoPedido(publica(r.aprovacao));
  const limite = agora() + prazoMs;
  for (;;) {
    await dormir(intervaloMs);
    const atual = await lerAprovacao(registro, id);
    if (atual?.estado === "aceito") {
      // Consome o "sim" (uma vez só); se outro hook levou antes, vira pedido novo e a chamada nega.
      const c = await conferir(registro, { ...chamada, agente: entrada, aprovador: r.aprovador ?? null }, agora());
      return c.passa ? { passa: true } : { passa: false, motivo: MOTIVO_PRAZO };
    }
    if (atual?.estado === "recusado") return { passa: false, motivo: MOTIVO_RECUSA };
    if (!atual || atual.estado === "expirado" || atual.estado === "usado" || agora() >= limite) return { passa: false, motivo: MOTIVO_PRAZO };
  }
}
