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

// ---------------------------------------------------------------------------
// Fonte do "sim" do Telegram, resumo e texto inteiro
// ---------------------------------------------------------------------------
// Tudo que sai daqui vai ao Telegram como texto puro (sem parse_mode) e vem de conteúdo que o modelo escreveu:
// controle e caracteres de formato/bidi saem, e cada campo tem tamanho máximo.

export const JANELA_SKILL_MS = 24 * 60 * 60 * 1000;
const MAX_PASSOS = 8;
const MAX_PASSO = 120;
const MAX_CAMPO = 200;
const MAX_TEXTO = 3500;
const FIM_DO_CORTE = "\n… (o resto está no painel, em Esperando você)";

const cortar = (s, n) => { const l = Array.from(s); return l.length > n ? l.slice(0, n).join("") : s; };
// Uma linha só, sem controle/bidi/formato.
const linhaLimpa = (s, n = MAX_CAMPO) => cortar(String(s ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim(), n);
// Várias linhas: quebra de linha fica, o resto do controle sai.
const blocoLimpo = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[^\S\n]/g, " ").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === "\n" ? c : "")).replace(/ +\n/g, "\n").trim();

// Os imports de brain.mjs são preguiçosos: o plugin do gateway carrega este módulo a cada chamada de tool.
const brain = () => import("./brain.mjs");

export function fonteDeSkills({ raiz, entrada, chave, agora = Date.now(), aprovar, recusar }) {
  const pessoa = pessoaDaEntrada(String(entrada ?? ""));
  // Pendentes desta conversa, desta pessoa, dentro da janela; vazio se a pessoa não é dono.
  const abertas = async () => {
    const { ehDono, filaDe } = await brain();
    if (!pessoa || typeof chave !== "string" || !chave || !ehDono(raiz, pessoa)) return [];
    const todas = await filaDe(raiz).daConversa({ conversa: chave });
    return todas.filter((p) => p.tipo === "skill" && p.estado === "pendente" && p.conversa === chave && p.pessoa === pessoa
      && Number.isFinite(Date.parse(p.criadaEm)) && agora - Date.parse(p.criadaEm) <= JANELA_SKILL_MS);
  };
  return {
    origem: "skill",
    async candidatos() {
      return (await abertas()).map((p) => ({ id: p.id, origem: "skill", rotulo: `guardar a skill ${linhaLimpa(p.nome, 60)}`, criado: Date.parse(p.criadaEm) }));
    },
    async executar(c, decisao) {
      // Não confia no candidato guardado: confere de novo que o pedido ainda é desta pessoa e desta conversa.
      const p = (await abertas()).find((x) => x.id === c?.id);
      const nome = linhaLimpa(p?.nome ?? c?.rotulo?.replace(/^guardar a skill /, "") ?? "", 60);
      if (!p) return { resposta: `Não guardei a skill ${nome}: esse pedido não está mais esperando.` };
      if (decisao === "recusar") {
        try {
          await (recusar ?? (await brain()).recusar)(raiz, p.id, { por: pessoa, motivo: "recusada na conversa" });
        } catch (e) {
          return { resposta: `Não guardei a skill ${nome}: ${linhaLimpa(e?.message, 160)}` };
        }
        return { resposta: `Não guardei a skill ${nome}.` };
      }
      try {
        const fazer = aprovar ?? (await brain()).aprovarNaConversa;
        const r = await fazer(raiz, p.id, { por: pessoa, conversa: chave });
        return { resposta: `Guardei a skill ${nome}. Ela vale para todos os agentes.${r?.commit === "pendente" ? " O commit sai na próxima rodada." : ""}` };
      } catch (e) {
        return { resposta: `Não guardei a skill ${nome}: ${linhaLimpa(e?.message, 160)}` };
      }
    },
  };
}

function passosDe(conteudo) {
  const linhas = String(conteudo ?? "").replace(/\r\n?/g, "\n").split("\n");
  const ini = linhas.findIndex((l) => /^##\s+Passos\s*$/i.test(l.trim()));
  if (ini < 0) return [];
  const itens = [];
  for (const l of linhas.slice(ini + 1)) {
    if (/^##\s/.test(l)) break;
    const m = /^\s*(?:\d+[.)]|[-*])\s+(.+)$/.exec(l);
    if (!m) continue;
    const t = linhaLimpa(m[1].replace(/\*\*|`/g, ""), MAX_PASSO);
    if (t) itens.push(t);
    if (itens.length >= MAX_PASSOS) break;
  }
  return itens;
}

export function resumoDaSkill(p, { podeAprovar = false } = {}) {
  const passos = passosDe(p?.conteudo);
  return [
    `Skill nova: ${linhaLimpa(p?.nome, 60)}`,
    `Quando usar: ${linhaLimpa(p?.quando)}`,
    "Passos:",
    ...(passos.length ? passos.map((t, i) => `${i + 1}. ${t}`) : ["(sem passos)"]),
    podeAprovar
      ? 'Responda sim para guardar (vale para todos os agentes) ou diga o que mudar. Mande "texto inteiro" para ver o SKILL.md.'
      : "Mandei para o dono aprovar.",
  ].join("\n");
}

const semAcento = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
export function pedeTextoInteiro(texto) {
  if (typeof texto !== "string" || texto.length > 60) return false;
  const t = semAcento(texto).replace(/[.!?\s]+$/g, "").trim();
  return /^((me )?(manda|mostra|envia|ver) (o )?)?texto inteiro$/.test(t) || /^(me )?(manda|mostra|envia|ver) tudo$/.test(t);
}

export function textoInteiro(p) {
  const t = blocoLimpo(p?.conteudo);
  return Array.from(t).length > MAX_TEXTO ? cortar(t, MAX_TEXTO) + FIM_DO_CORTE : t;
}

export function notaDasSkills(propostas) {
  return (propostas ?? []).map((p) => `Proposta de skill ${linhaLimpa(p?.nome, 60)} esperando o "sim" desta conversa (a pessoa recebeu o resumo). O "sim" ou "não" dela decide sozinho. Se ela pedir mudança, chame propor_skill de novo com o mesmo nome.`).join("\n");
}
