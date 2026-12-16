// Proposta de skill nascida numa conversa com a pessoa (módulo `guardarSkill`): a chave da conversa vem do plugin,
// nunca do modelo, e a proposta fica pendente para aprovar ali. Puro, sem I/O.
import { pessoaDaEntrada } from "../agente/agentes.mjs";

const PROPOR_SKILL_RE = /^brain_[a-z0-9-]+__propor_skill$/;
const TELEGRAM_RE = /^agent:([a-z0-9-]+(?:--[a-z0-9-]+)?):telegram:direct:\d+$/;
const PAINEL_RE = /^agent:([a-z0-9-]+(?:--[a-z0-9-]+)?):explicit:[A-Za-z0-9_.-]+$/;
const SESSAO_RE = /^[0-9a-f-]{36}$/i;
const MAX_CONVERSA = 200;

// Gancho before_tool_call. Params devolvidos juntam aos da chamada: omitir não apaga o que o modelo mandou,
// então fora da conversa a saída é `conversa: null, sessao: null`.
export function paramsComConversa({ toolName, params }, ctx, { ligado = false, delegada = false, rotina = false } = {}) {
  if (!PROPOR_SKILL_RE.test(String(toolName ?? ""))) return undefined;
  const chave = typeof ctx?.sessionKey === "string" ? ctx.sessionKey : "";
  const naConversa = ligado && !delegada && !rotina && !ctx?.jobId && ctx?.trigger !== "cron" && ctx?.trigger !== "heartbeat" && (TELEGRAM_RE.test(chave) || PAINEL_RE.test(chave));
  // O formato da sessão é conferido do lado do MCP (sessaoValida), que é quem grava.
  const sessao = typeof ctx?.sessionId === "string" && ctx.sessionId ? ctx.sessionId : null;
  return { params: { ...(params ?? {}), conversa: naConversa ? chave : null, sessao: naConversa ? sessao : null } };
}

// A chave tem de ser de conversa com a pessoa (painel ou Telegram direto) e a entrada dela tem de ser da própria pessoa.
export function conversaValida(conversa, pessoa) {
  if (typeof conversa !== "string" || !conversa || conversa.length > MAX_CONVERSA || typeof pessoa !== "string" || !pessoa) return false;
  const m = TELEGRAM_RE.exec(conversa) ?? PAINEL_RE.exec(conversa);
  return !!m && pessoaDaEntrada(m[1]) === pessoa;
}

// Chave de painel (`agent:<entrada>:explicit:<id>`): o <id> é a própria sessão, então uma sessão diferente não vale.
export function sessaoDaConversa(conversa, sessao) {
  const m = /^agent:[^:]+:explicit:([^:]+)$/.exec(String(conversa ?? ""));
  return !m || sessao === m[1];
}

export const sessaoValida = (sessao) => sessao == null || (typeof sessao === "string" && SESSAO_RE.test(sessao));

export function textoDaPropostaNaConversa(p, { dono }) {
  return dono
    ? `Proposta ${p.id} da skill ${p.nome} pronta: a pessoa vê o texto inteiro e pode aprovar aqui na conversa. Nada foi gravado ainda. Para ajustar, chame propor_skill de novo com o mesmo nome.`
    : `Proposta ${p.id} da skill ${p.nome} enviada ao dono para aprovação; a pessoa vê o texto aqui na conversa. Nada foi gravado ainda.`;
}
