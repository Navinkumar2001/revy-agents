// Avisos da esteira no Telegram: uma linha para quem manda quando um card ENTRA em pr-pronta ou em travou.
import { mascarar, segredosPadrao } from "../comum/mascara.mjs";

const LIMITE_MOTIVO = 200;
export const uma = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

// https://<dominio>/conversa?abrir=<conversa>, com o PAINEL_DOMINIO sem espaços e em minúsculas, como o painel lê. Sem domínio: null.
export function linkDoCard(conversa, env = process.env) {
  const dominio = String(env?.PAINEL_DOMINIO ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!dominio || !conversa) return null;
  return `https://${dominio}/conversa?abrir=${encodeURIComponent(conversa)}`;
}

// Uma linha só: espaços e quebras juntados, motivo cortado em 200 caracteres. Outro estado: null.
export function textoDoAviso(card, { link = null, segredos = segredosPadrao() } = {}) {
  const base = `${uma(card?.titulo)} (${uma(card?.repo)})`;
  let texto;
  if (card?.estado === "pr-pronta") texto = `PR pronta: ${base}`;
  else if (card?.estado === "travou") {
    // Mascara o motivo inteiro antes de juntar e cortar: um segredo no limite dos 200 não deixa prefixo solto.
    let motivo = uma(mascarar(card.motivo, segredos));
    if (motivo.length > LIMITE_MOTIVO) motivo = `${motivo.slice(0, LIMITE_MOTIVO)}…`;
    texto = `Travou: ${base}: ${motivo}`;
  } else return null;
  return link ? `${texto} ${link}` : texto;
}

// As opções sem a marca "(Recommended)" que o Claude põe na preferida; a preferida ganha "(recomendada)".
const RECOMENDADA = /\s*\((?:recommended|recomendad[oa])\)/gi;
const opcaoDoAviso = (label) => { const t = uma(label); const limpa = uma(t.replace(RECOMENDADA, "")); return limpa === t ? limpa : `${limpa} (recomendada)`; };

// A pergunta do card para a conversa do Telegram com o bot do agente: o card, cada pergunta com as opções numeradas e como
// responder. Vai pelo bot do agente, onde o dono responde direto (site/servidor/telegram-painel.mjs lê o número ou o texto).
export function textoDaPergunta(card, lista, { link = null } = {}) {
  const perguntas = (Array.isArray(lista) ? lista : []).filter((p) => typeof p?.question === "string" && p.question.trim());
  const varias = perguntas.length > 1;
  const blocos = perguntas.map((p, i) => {
    const opcoes = (Array.isArray(p.options) ? p.options : []).filter((o) => typeof o?.label === "string" && o.label.trim());
    return [`${varias ? `${i + 1}) ` : ""}${uma(p.question)}`, ...opcoes.map((o, k) => `${k + 1}. ${opcaoDoAviso(o.label)}`)].join("\n");
  });
  const algumaOpcao = perguntas.some((p) => Array.isArray(p.options) && p.options.length);
  const como = !algumaOpcao ? "Responda aqui." : varias ? "Responda com um número por pergunta (por exemplo: 1, 2) ou escreva." : "Responda com o número ou escreva.";
  return [`Card #${card?.numero}: ${uma(card?.titulo)}`, ...blocos, como, ...(link ? [link] : [])].join("\n\n");
}

/**
 * `depois(antes, depois)` recebe o estado de antes (texto) e o card de depois. Nunca lança: devolve { enviado } ou { erro }.
 * Com `enviarPeloAgente(card, texto)` (true se saiu pelo bot do agente do card), o aviso de um card vai pelo bot do agente, onde
 * o dono responde ao card (site/servidor/telegram-painel.mjs); sem bot, ou se ele falhar, vai pelo bot principal, como sempre.
 * `cardDe(conversa)` acha o card de um `dizer`. `ligado(numero)`: a última mensagem do dono ao card veio do Telegram
 * (ops/canal/telegram-cards.mjs); só então a pergunta com o dono olhando e a fala que responde a ele vão ao Telegram.
 */
export function criarAvisos({ enviarAoDono, enviarPeloAgente = null, cardDe = null, ligado = () => false, env = process.env, segredos = segredosPadrao } = {}) {
  const peloAgente = async (card, texto) => {
    if (!card || !enviarPeloAgente) return false;
    try { return (await enviarPeloAgente(card, texto)) === true; } catch { return false; }
  };
  const ligadoAoTelegram = (card) => { try { return Boolean(card) && ligado(card.numero) === true; } catch { return false; } };
  // Pelo bot do agente do card, se ele tem; senão pelo principal.
  const enviar = async (card, texto) => { if (!(await peloAgente(card, texto))) await enviarAoDono(texto); };
  const comLink = (texto, conversa) => { const limpo = uma(mascarar(texto, segredos())); const link = linkDoCard(conversa, env); return link ? `${limpo} ${link}` : limpo; };
  const nunca = async (fn) => { try { return await fn(); } catch (e) { return { erro: String(e?.message ?? e) }; } };
  return {
    // Uma linha solta (está no ar, não subiu) com o link do card. Nunca lança.
    dizer: (texto, conversa) => nunca(async () => {
      let card = null;
      if (cardDe && enviarPeloAgente) { try { card = await cardDe(conversa); } catch { card = null; } }
      await enviar(card, comLink(texto, conversa));
      return { enviado: true };
    }),
    depois: (antes, depois) => nunca(async () => {
      const estadoAntes = typeof antes === "string" ? antes : antes?.estado;
      if (depois?.estado === estadoAntes) return { enviado: false };
      const texto = textoDoAviso(depois, { link: linkDoCard(depois?.conversa, env), segredos: segredos() });
      if (!texto) return { enviado: false };
      await enviar(depois, texto);
      return { enviado: true };
    }),
    // A pergunta do card. Em segundo plano (`emFundo`) vai sempre; com o dono olhando, só se ele toca o card pelo Telegram.
    // Pelo bot do agente vai com as opções; pelo principal, a linha de sempre.
    pergunta: (card, lista, { emFundo = false } = {}) => nunca(async () => {
      const noTelegram = ligadoAoTelegram(card);
      if (!emFundo && !noTelegram) return { enviado: false };
      if (await peloAgente(card, mascarar(textoDaPergunta(card, lista, { link: linkDoCard(card?.conversa, env) }), segredos()))) return { enviado: true };
      if (!emFundo) return { enviado: false };
      const texto = (lista ?? []).map((p) => p?.question).filter(Boolean).join(" ");
      await enviarAoDono(comLink(`Pergunta: ${card?.titulo}: ${texto}`, card?.conversa));
      return { enviado: true };
    }),
    // O plano esperando aprovação, quando o dono toca o card pelo Telegram: ele aprova ou pede mudança por lá. Só pelo bot do agente.
    plano: (card) => nunca(async () => {
      if (!ligadoAoTelegram(card)) return { enviado: false };
      const link = linkDoCard(card?.conversa, env);
      const texto = `Card #${card.numero}: o plano de "${uma(card.titulo)}" está pronto para você aprovar.${link ? ` ${link}` : ""}\n\nResponda "aprovar" para seguir, ou "#${card.numero}" e o que mudar.`;
      return { enviado: await peloAgente(card, mascarar(texto, segredos())) };
    }),
    // A fala do agente que responde ao dono, quando ele escreveu ao card pelo Telegram. Só pelo bot do agente.
    resposta: (card, fala) => nunca(async () => {
      if (!ligadoAoTelegram(card) || typeof fala !== "string" || !fala.trim()) return { enviado: false };
      return { enviado: await peloAgente(card, mascarar(`#${card.numero}: ${fala.trim()}`, segredos())) };
    }),
  };
}
