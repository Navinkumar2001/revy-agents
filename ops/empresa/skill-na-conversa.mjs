// Proposta de skill nascida numa conversa com a pessoa (módulo `guardarSkill`): a chave da conversa vem do plugin,
// nunca do modelo, e a proposta fica pendente para aprovar ali. A fonte do "sim" (no fim) lê a fila e chama brain.mjs; o resto é puro.
import { pessoaDaEntrada } from "../agente/agentes.mjs";
import { noIdiomaDe, tx, txFrase } from "../comum/texto.mjs";
import { semAcento } from "../comum/util.mjs";

export const PROPOR_SKILL_RE = /^brain_[a-z0-9-]+__(?:propor_skill|recusou_skill)$/;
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
  // No Telegram a chave da conversa basta (o sessionId do gateway pode não ser uuid e o MCP descartaria a proposta).
  const sessao = typeof ctx?.sessionId === "string" && ctx.sessionId && !TELEGRAM_RE.test(chave) ? ctx.sessionId : null;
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
    ? `Proposta ${p.id} da skill ${p.nome} pronta: a pessoa vê o texto inteiro e pode aprovar aqui na conversa. Nada foi gravado ainda. Para ajustar, chame propor_skill de novo com o mesmo nome. Para recusar: no painel, o botão "Não guardar" do cartão; no Telegram, a pessoa responde "não".`
    : `Proposta ${p.id} da skill ${p.nome} enviada ao dono para aprovação; a pessoa vê o texto aqui na conversa. Nada foi gravado ainda.`;
}

// ---------------------------------------------------------------------------
// Fonte do "sim" do Telegram, resumo e texto inteiro
// ---------------------------------------------------------------------------
// Tudo que sai daqui vai ao Telegram como texto puro (sem parse_mode) e vem de conteúdo que o modelo escreveu:
// controle e caracteres de formato/bidi saem, e cada campo tem tamanho máximo. O que o bot diz sai no idioma da pessoa.

export const JANELA_SKILL_MS = 24 * 60 * 60 * 1000;
const MAX_PASSOS = 8;
const MAX_PASSO = 120;
const MAX_CAMPO = 200;
const MAX_TEXTO = 3500;

const cortar = (s, n) => { const l = Array.from(s); return l.length > n ? l.slice(0, n).join("") : s; };
// Uma linha só, sem controle/bidi/formato.
const LIMPAR = new RegExp(`[\\p{Cc}\\p{Cf}\\p{Co}\\p{Cn}\\p{Zl}\\p{Zp}${[0x3164, 0x2800, 0x115f, 0x1160].map((c) => String.fromCodePoint(c)).join("")}]`, "gu");
const semZalgo = (s) => s.replace(/(\p{Mn}{2})\p{Mn}+/gu, "$1");
const linhaLimpa = (s, n = MAX_CAMPO) => cortar(semZalgo(String(s ?? "")).replace(LIMPAR, " ").replace(/\s+/g, " ").trim(), n);
// Várias linhas: quebra de linha fica, o resto do controle sai.
const blocoLimpo = (s) => semZalgo(String(s ?? "")).replace(/\r\n?/g, "\n").replace(/[^\S\n]/g, " ").replace(LIMPAR, (c) => (c === "\n" ? c : "")).replace(/ +\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// Os imports de brain.mjs são preguiçosos: o plugin do gateway carrega este módulo a cada chamada de tool.
const brain = () => import("./brain.mjs");

export function fonteDeSkills({ raiz, entrada, chave, agora, relogio = () => agora ?? Date.now(), aprovar, recusar, vista = () => true, marcarVista = () => {} }) {
  const pessoa = pessoaDaEntrada(String(entrada ?? ""));
  // Pendentes desta conversa, desta pessoa, dentro da janela; vazio se a pessoa não é dono.
  const abertas = async () => {
    const { ehDono, filaDe } = await brain();
    if (!pessoa || !conversaValida(chave, pessoa) || !ehDono(raiz, pessoa)) return [];
    const agora = relogio();
    const todas = await filaDe(raiz).daConversa({ conversa: chave });
    return todas.filter((p) => p.tipo === "skill" && p.estado === "pendente" && p.conversa === chave && p.pessoa === pessoa
      && Number.isFinite(Date.parse(p.criadaEm)) && agora - Date.parse(p.criadaEm) <= JANELA_SKILL_MS);
  };
  const diz = (texto) => ({ resposta: noIdiomaDe(pessoa, texto) });
  const naoGuardei = (nome, e) => diz(() => tx`Não guardei a skill ${nome}: ${txFrase(linhaLimpa(e?.message, 160))}`);
  return {
    origem: "skill",
    async candidatos() {
      return (await abertas()).map((p) => ({ id: p.id, origem: "skill", rotulo: `guardar a skill ${linhaLimpa(p.nome, 60)}`, criado: Date.parse(p.criadaEm) }));
    },
    async executar(c, decisao) {
      // Não confia no candidato guardado: confere de novo que o pedido ainda é desta pessoa e desta conversa.
      const p = (await abertas()).find((x) => x.id === c?.id);
      const nome = linhaLimpa(p?.nome ?? c?.rotulo?.replace(/^guardar a skill /, "") ?? "", 60);
      if (!p) return diz(() => tx`Não guardei a skill ${nome}: esse pedido não está mais esperando.`);
      if (decisao === "recusar") {
        try {
          await (recusar ?? (await brain()).recusar)(raiz, p.id, { por: pessoa, motivo: "recusada na conversa" });
        } catch (e) {
          return naoGuardei(nome, e);
        }
        return diz(() => tx`Não guardei a skill ${nome}. Não vou oferecer de novo algo parecido.`);
      }
      // Resumo que talvez nunca chegou à pessoa: o "sim" mostra o resumo e não grava; quem grava é o próximo "sim".
      if (!vista(p.id)) { marcarVista(p.id); return { resposta: resumoDaSkill(p, { podeAprovar: true }) }; }
      try {
        const fazer = aprovar ?? (await brain()).aprovarNaConversa;
        const r = await fazer(raiz, p.id, { por: pessoa, conversa: chave });
        return diz(() => `${tx`Guardei a skill ${nome}. Ela vale para todos os agentes.`}${r?.commit === "pendente" ? ` ${tx("O commit sai na próxima rodada.")}` : ""}`);
      } catch (e) {
        return naoGuardei(nome, e);
      }
    },
  };
}

function secoesDe(conteudo) {
  return String(conteudo ?? "").replace(/\r\n?/g, "\n").split("\n");
}

// Itens da seção "## Passos" (sem indentação: sublista não vira passo), os títulos das outras seções e quantas
// linhas com texto o resumo não mostra (o que não é item de passo nem título; `name:` e o `# título` não contam).
function lerSkill(conteudo) {
  const linhas = secoesDe(conteudo);
  const itens = [];
  const outras = [];
  let emPassos = false, achou = false, fora = 0, frontmatter = null;
  let primeira = true, titulo = false;
  for (const l of linhas) {
    const vazia = !l.trim();
    if (primeira && !vazia) { primeira = false; if (l.trim() === "---") { frontmatter = true; continue; } }
    if (frontmatter === true) {
      if (l.trim() === "---") frontmatter = false;
      else if (!/^name\s*:/.test(l) && !vazia) fora++;
      continue;
    }
    if (vazia) continue;
    const h = /^##\s+(.+?)\s*$/.exec(l);
    if (h) {
      emPassos = !achou && /^(passos|steps)$/i.test(h[1]);
      if (emPassos) achou = true;
      else { const t = linhaLimpa(h[1], 40); if (t) outras.push(t); }
      continue;
    }
    if (!titulo && /^#\s+\S/.test(l)) { titulo = true; continue; }
    // Um subtítulo encerra a lista de passos: o que vem depois dele não é passo.
    if (/^#{1,6}\s/.test(l)) emPassos = false;
    const m = emPassos ? /^ ?(?:\d+[.)]|[-*])\s+(.+)$/.exec(l) : null;
    let t = m ? linhaLimpa(m[1].replace(/\*\*|`/g, ""), MAX_PASSO + 1) : "";
    // Passo longo sai cortado com "…" e conta como texto que o resumo não mostra.
    if (Array.from(t).length > MAX_PASSO) { t = `${cortar(t, MAX_PASSO - 1)}…`; fora++; }
    if (t) itens.push(t); else fora++;
  }
  return { itens, outras, fora };
}

export const resumoDaSkill = (p, opcoes) => noIdiomaDe(p?.pessoa, () => resumir(p, opcoes));
function resumir(p, { podeAprovar = false } = {}) {
  const { itens, outras, fora } = lerSkill(p?.conteudo);
  const passos = itens.slice(0, MAX_PASSOS);
  const mais = itens.length - passos.length;
  return [
    tx`Skill nova: ${linhaLimpa(p?.nome, 60)}`,
    tx`Quando usar: ${linhaLimpa(p?.quando)}`,
    tx("Passos:"),
    ...(passos.length ? passos.map((t, i) => `${i + 1}. ${t}`) : [tx("(sem passos)")]),
    ...(mais > 0 ? [mais === 1 ? tx("(+1 passo no texto inteiro)") : tx`(+${mais} passos no texto inteiro)`] : []),
    ...(outras.length ? [tx`Outras seções: ${outras.slice(0, 5).join(", ") + (outras.length > 5 ? ", ..." : "")}`] : []),
    ...(fora > 0 ? [fora === 1 ? tx('(+1 linha fora do resumo: mande "texto inteiro")') : tx`(+${fora} linhas fora do resumo: mande "texto inteiro")`] : []),
    podeAprovar
      ? tx('Responda sim para guardar (vale para todos os agentes) ou diga o que mudar. Mande "texto inteiro" para ver o SKILL.md.')
      : tx("Mandei para o dono aprovar."),
  ].join("\n");
}

export function pedeTextoInteiro(texto) {
  if (typeof texto !== "string" || texto.length > 60) return false;
  const t = semAcento(texto).replace(/[.!?\s]+$/g, "").trim();
  return /^((me )?(manda|mostra) (o )?)?texto inteiro$/.test(t) || /^(mostra|ver) tudo$/.test(t)
    || /^((send|show)( me)? (the )?)?full text$/.test(t) || /^show (me )?everything$/.test(t);
}

// O corpo vai com prefixo fixo em cada linha e cabeçalho/fim do código: o que o agente escreveu não imita o bot nem a lista "Qual?".
export const textoInteiro = (p) => noIdiomaDe(p?.pessoa, () => inteiro(p));
function inteiro(p) {
  const t = blocoLimpo(p?.conteudo);
  const corte = Array.from(t).length > MAX_TEXTO;
  const corpo = (corte ? cortar(t, MAX_TEXTO) : t).split("\n").map((l) => `│ ${l}`).join("\n");
  return `${tx`SKILL.md da skill ${linhaLimpa(p?.nome, 60)} (escrito pelo agente):`}\n${corpo}\n${tx("Fim do SKILL.md.")}${corte ? `\n${tx("… (o resto está no painel, em Esperando você)")}` : ""}`;
}

export function notaDasSkills(propostas, { vista = () => true } = {}) {
  return (propostas ?? []).map((p) => {
    const nome = linhaLimpa(p?.nome, 60);
    return vista(p?.id)
      ? `Proposta de skill ${nome} esperando o "sim" desta conversa (a pessoa recebeu o resumo). O "sim" ou "não" dela decide sozinho. Se ela pedir mudança, chame propor_skill de novo com o mesmo nome.`
      : `Proposta de skill ${nome} esperando o "sim" desta conversa, mas a pessoa ainda não viu o resumo: o primeiro "sim" dela só mostra o resumo e o segundo guarda. Se ela pedir mudança, chame propor_skill de novo com o mesmo nome.`;
  }).join("\n");
}
