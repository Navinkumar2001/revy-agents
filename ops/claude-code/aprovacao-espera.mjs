// O "sim" no Claude Code: a mesma regra do OpenClaw (precisaDeSim, avaliarChamada, conferir), esperando a resposta no próprio hook.
// `sim` (cartão pronto, para tool que não é MCP, como o comando da rotina) e `cron` (pedido de rotina) entram na chamada:
// sem eles `conferir` não acha o que pedir e deixaria passar. Sem resposta no prazo, nega. O pedido fica gravado (30 min): se aprovarem depois, refazer a mesma chamada passa uma vez.
import { ESPERA_DO_HOOK_MS, avaliarChamada, conferir, lerAprovacao, publica } from "../aprovacao/aprovacao.mjs";

export const ESPERA_MS = ESPERA_DO_HOOK_MS; // o mesmo prazo que a pergunta do comando da rotina mostra
// Mais que a espera: o Claude Code não pode matar o hook antes de ele negar sozinho.
export const TIMEOUT_DO_HOOK_S = 900;

const MOTIVO_RECUSA = "Recusado por quem aprova. Não fiz.";
const MOTIVO_USADO = "Esse sim já foi usado por outra chamada. Não fiz. Peça de novo se quiser repetir.";
const MOTIVO_PRAZO = "Ninguém respondeu em 10 min. Não fiz. Se aprovarem depois, refaça a mesma chamada.";

// `mcp__composio__X` vira `composio_<entrada>__X` (o nome do OpenClaw, que o cartão usa para mostrar a conta);
// `mcp__<nome>__x` (login direto) vira `<nome>__x`.
// O servidor sai da lista de conexões (o nome pode ter `__` ou terminar em `_`): vale o prefixo mais longo.
export const servidorDaTool = (tool, conexoes) =>
  [...(conexoes ?? [])].sort((a, b) => b.length - a.length).find((n) => String(tool ?? "").startsWith(`mcp__${n}__`)) ?? null;

export function nomeDoPedido(tool, entrada, conexoes) {
  const t = String(tool ?? "");
  const srv = conexoes ? servidorDaTool(t, conexoes) : /^mcp__(.+?)__/.exec(t)?.[1];
  if (!srv || !t.startsWith(`mcp__${srv}__`)) return t;
  const resto = t.slice(`mcp__${srv}__`.length);
  return srv === "composio" ? `composio_${entrada}__${resto}` : `${srv}__${resto}`;
}

export async function esperarAprovacao({ registro, entrada, sessao, tool, params, pessoas, lerAgentes, raiz, conexoes, sim = null, cron = null, aoPedido = () => {}, agora = Date.now, dormir = (ms) => new Promise((r) => setTimeout(r, ms)), prazoMs = ESPERA_MS, intervaloMs = 2000 }) {
  const toolName = nomeDoPedido(tool, entrada, conexoes);
  const chamada = { chave: `claude-code:${sessao}`, sessao, toolName, params, canal: "claude-code", ...(sim ? { sim } : {}), ...(cron ? { cron } : {}) };
  const r = await avaliarChamada(registro, { entrada, pessoas, lerAgentes, raiz, chamada }, agora());
  if (r.passa) return { passa: true };
  if (r.recusa) return { passa: false, motivo: r.recusa };
  const id = r.aprovacao.id;
  await aoPedido(publica(r.aprovacao));
  const limite = agora() + prazoMs;
  for (;;) {
    await dormir(intervaloMs);
    const atual = await lerAprovacao(registro, id);
    if (atual?.estado === "aceito") {
      // Consome o "sim" (uma vez só); se outro hook levou antes, vira pedido novo e a chamada nega.
      const c = await conferir(registro, { ...chamada, agente: entrada, aprovador: r.aprovador ?? null }, agora());
      return c.passa ? { passa: true } : { passa: false, motivo: c.recusa ?? MOTIVO_USADO };
    }
    if (atual?.estado === "recusado") return { passa: false, motivo: MOTIVO_RECUSA };
    if (atual?.estado === "usado") return { passa: false, motivo: MOTIVO_USADO };
    if (!atual || atual.estado === "expirado" || agora() >= limite) return { passa: false, motivo: MOTIVO_PRAZO };
  }
}
