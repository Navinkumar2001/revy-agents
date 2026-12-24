// Avisos da esteira: uma linha no Telegram quando um card ENTRA em pr-pronta ou em travou, a pergunta, o plano e a resposta; com
// `avisarAgente`, o mesmo evento vai também ao push e ao sino (ops/operacao/aviso-de-agente.mjs).
import { mascarar, segredosPadrao } from "../comum/mascara.mjs";
import { ROTULO_DO_EVENTO } from "../operacao/aviso-de-agente.mjs";
import { tx, txMotivo, txPergunta } from "../comum/texto.mjs";
import { nasceuNoChat } from "./cards.mjs";

const LIMITE_MOTIVO = 200;
export const uma = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

// https://<dominio>/conversa?abrir=<conversa>, com o PAINEL_DOMINIO sem espaços e em minúsculas, como o painel lê. Sem domínio: null.
export const linkDoCard = (conversa, env = process.env) => (conversa ? linkDoPainel(`/conversa?abrir=${encodeURIComponent(conversa)}`, env) : null);
export function linkDoPainel(caminho, env = process.env) {
  const dominio = String(env?.PAINEL_DOMINIO ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return dominio && caminho ? `https://${dominio}${caminho}` : null;
}

// Uma linha só: espaços e quebras juntados, motivo cortado em 200 caracteres. Outro estado: null.
export function textoDoAviso(card, { link = null, segredos = segredosPadrao() } = {}) {
  const base = `${uma(card?.titulo)} (${uma(card?.repo)})`;
  let texto;
  if (card?.estado === "pr-pronta") texto = tx`PR pronta: ${base}`;
  else if (card?.estado === "travou") {
    // Mascara o motivo inteiro antes de juntar e cortar: um segredo no limite dos 200 não deixa prefixo solto.
    let motivo = uma(txMotivo(uma(mascarar(card.motivo, segredos))));
    if (motivo.length > LIMITE_MOTIVO) motivo = `${motivo.slice(0, LIMITE_MOTIVO)}…`;
    texto = tx`Travou: ${base}: ${motivo}`;
  } else return null;
  return link ? `${texto} ${link}` : texto;
}

// As opções sem a marca "(Recommended)" que o Claude põe na preferida; a preferida ganha "(recomendada)".
const RECOMENDADA = /\s*\((?:recommended|recomendad[oa])\)/gi;
const opcaoDoAviso = (label) => { const t = uma(label); const limpa = uma(t.replace(RECOMENDADA, "")), dita = txPergunta(limpa); return limpa === t ? dita : tx`${dita} (recomendada)`; };

// A pergunta do card para a conversa do Telegram com o bot do agente: o card, cada pergunta com as opções numeradas e como
// responder. Vai pelo bot do agente, onde o dono responde direto (site/servidor/telegram-painel.mjs lê o número ou o texto).
export function textoDaPergunta(card, lista, { link = null } = {}) {
  const perguntas = (Array.isArray(lista) ? lista : []).filter((p) => typeof p?.question === "string" && p.question.trim());
  const varias = perguntas.length > 1;
  const blocos = perguntas.map((p, i) => {
    const opcoes = (Array.isArray(p.options) ? p.options : []).filter((o) => typeof o?.label === "string" && o.label.trim());
    return [`${varias ? `${i + 1}) ` : ""}${txPergunta(uma(p.question))}`, ...opcoes.map((o, k) => `${k + 1}. ${opcaoDoAviso(o.label)}`)].join("\n");
  });
  const algumaOpcao = perguntas.some((p) => Array.isArray(p.options) && p.options.length);
  const como = !algumaOpcao ? tx("Responda aqui.") : varias ? tx("Responda com um número por pergunta (por exemplo: 1, 2) ou escreva.") : tx("Responda com o número ou escreva.");
  return [`Card #${card?.numero}: ${uma(card?.titulo)}`, ...blocos, como, ...(link ? [link] : [])].join("\n\n");
}

/**
 * `depois(antes, depois)` recebe o estado de antes (texto) e o card de depois. Nunca lança: devolve { enviado } ou { erro }.
 * Com `enviarPeloAgente(card, texto, { foco })` (true se saiu pelo bot do agente do card), o aviso de um card vai pelo bot do
 * agente, onde o dono responde ao card (site/servidor/telegram-painel.mjs); sem bot, ou se ele falhar, vai pelo bot principal,
 * como sempre. `foco: true` só no aviso de plano, pergunta, PR pronta ou travou: é ele que põe o card em foco na conversa do
 * Telegram. A fala do card e a linha solta saem com `foco: false` e não tiram o foco de outro card que espera o dono.
 * `cardDe(conversa)` acha o card de um `dizer`. `ligado(numero)`: a última mensagem do dono ao card veio do Telegram
 * (ops/canal/telegram-cards.mjs); só então a pergunta com o dono olhando e a fala que responde a ele vão ao Telegram.
 * `avisarAgente` (o `avisar` de ops/operacao/aviso-de-agente.mjs): depois do Telegram, que segue igual, o mesmo evento vai ao
 * push e ao sino do dono do card, como o de qualquer agente (veja `alemDoTelegram`).
 */
// `caminhoDe(card)`: onde a tarefa nascida no chat abre (caminho.mjs), ou null para a conversa do card, que vale também se ele falhar.
export function criarAvisos({ enviarAoDono, enviarPeloAgente = null, cardDe = null, ligado = () => false, env = process.env, segredos = segredosPadrao, avisarAgente = null, caminhoDe = null } = {}) {
  const caminho = async (card) => { try { return card ? (await caminhoDe?.(card)) ?? null : null; } catch { return null; } };
  const metodos = soTelegram({ enviarAoDono, enviarPeloAgente, cardDe, ligado, env, segredos, caminho, comCaminho: caminhoDe !== null });
  return avisarAgente ? alemDoTelegram(metodos, { avisarAgente, cardDe, segredos, caminho }) : metodos;
}

// O título curto de cada evento do card no push e no sino (o Telegram tem os dele, acima). Sem o texto da conversa.
const TITULO_DO_EVENTO = {
  "pr-pronta": (c) => tx`PR pronta: ${c.titulo}`,
  travou: (c) => tx`Travou: ${c.titulo}`,
  plano: (c) => tx`Plano pronto para aprovar: ${c.titulo}`,
  pergunta: (c) => tx`Tem uma pergunta: ${c.titulo}`,
  resposta: (c) => tx`Respondeu no card: ${c.titulo}`,
  conferir: (c) => tx`Conferir no ar: ${c.titulo}`,
};

// O título do push (tela bloqueada): o evento e o número do card. O título do card só entra se é curto e não é o começo do
// pedido (o card rápido tem o pedido como título). O Telegram e o sino seguem com o título de sempre.
export const TITULO_CURTO_NO_PUSH = 40;
export function tituloDoPushDoCard(card, evento) {
  const rotulo = tx(ROTULO_DO_EVENTO[evento] ?? "Aviso");
  const numero = Number.isSafeInteger(card?.numero) ? ` · card #${card.numero}` : " · card";
  const titulo = uma(card?.titulo), pedido = uma(card?.pedido).toLowerCase();
  const mostra = titulo.length > 0 && titulo.length <= TITULO_CURTO_NO_PUSH && pedido.length > 0 && !pedido.startsWith(titulo.toLowerCase());
  return `${rotulo}${numero}${mostra ? `: ${titulo}` : ""}`;
}

// Os avisos do card também no push e no sino. O Telegram sai antes e devolve o de sempre; o resto nunca muda o resultado nem
// lança. `dizer` só vai além do Telegram com `{ evento }` (conferir, no-ar); sem ele é uma linha solta, só no Telegram.
// O aviso de agente decide o sino: pergunta, plano, PR pronta e travou o sino lê do card (GET /api/esteira/esperando), o resto vai ao Para saber.
function alemDoTelegram(metodos, { avisarAgente, cardDe, segredos, caminho }) {
  const limpo = (t) => uma(mascarar(t, segredos()));
  const avisar = async (card, evento, titulo, { noSino = true } = {}) => {
    try {
      if (!card?.conversa) return;
      const link = await caminho(card);
      await avisarAgente({ pessoa: card.pessoa ?? null, agente: card.agente ?? null, evento, titulo: limpo(titulo ?? TITULO_DO_EVENTO[evento]({ titulo: uma(card.titulo) })), tituloDoPush: limpo(tituloDoPushDoCard(card, evento)), conversa: card.conversa, noSino, ...(link && { link, ...(card.origem && { origem: card.origem }) }) });
    } catch { /* cortesia: o Telegram já saiu */ }
  };
  return {
    ...metodos,
    dizer: async (texto, conversa, { evento = null } = {}) => {
      const r = await metodos.dizer(texto, conversa);
      if (evento && cardDe) { let card = null; try { card = await cardDe(conversa); } catch { card = null; } await avisar(card ? { ...card, conversa: card.conversa ?? conversa } : null, evento, evento === "conferir" ? null : texto); }
      return r;
    },
    depois: async (antes, depois) => {
      const r = await metodos.depois(antes, depois);
      const estadoAntes = typeof antes === "string" ? antes : antes?.estado;
      if (depois?.estado !== estadoAntes && TITULO_DO_EVENTO[depois?.estado] && (depois.estado === "pr-pronta" || depois.estado === "travou")) await avisar(depois, depois.estado);
      return r;
    },
    pergunta: async (card, lista, opcoes = {}) => { const r = await metodos.pergunta(card, lista, opcoes); await avisar(card, "pergunta"); return r; },
    plano: async (card) => { const r = await metodos.plano(card); await avisar(card, "plano"); return r; },
    resposta: async (card, fala) => {
      const r = await metodos.resposta(card, fala);
      if (typeof fala === "string" && fala.trim()) await avisar(card, "resposta", null, { noSino: false });
      return r;
    },
  };
}

function soTelegram({ enviarAoDono, enviarPeloAgente, cardDe, ligado, env, segredos, caminho, comCaminho }) {
  const linkDe = async (card, conversa = card?.conversa) => linkDoPainel(await caminho(card), env) ?? linkDoCard(conversa, env);
  const peloAgente = async (card, texto, foco = false) => {
    if (!card || !enviarPeloAgente) return false;
    try { return (await enviarPeloAgente(card, texto, { foco })) === true; } catch { return false; }
  };
  const ligadoAoTelegram = (card) => { try { return Boolean(card) && ligado(card.numero) === true; } catch { return false; } };
  // Pelo bot do agente do card, se ele tem; senão pelo principal.
  const enviar = async (card, texto, foco = false) => { if (!(await peloAgente(card, texto, foco))) await enviarAoDono(texto); };
  const comLink = async (texto, card, conversa) => { const limpo = uma(mascarar(texto, segredos())); const link = await linkDe(card, conversa); return link ? `${limpo} ${link}` : limpo; };
  const nunca = async (fn) => { try { return await fn(); } catch (e) { return { erro: String(e?.message ?? e) }; } };
  return {
    // Uma linha solta (está no ar, não subiu) com o link do card. Nunca lança.
    dizer: (texto, conversa) => nunca(async () => {
      let card = null;
      if (cardDe && (enviarPeloAgente || comCaminho)) { try { card = await cardDe(conversa); } catch { card = null; } }
      await enviar(card, await comLink(texto, card, conversa));
      return { enviado: true };
    }),
    depois: (antes, depois) => nunca(async () => {
      const estadoAntes = typeof antes === "string" ? antes : antes?.estado;
      if (depois?.estado === estadoAntes) return { enviado: false };
      const texto = textoDoAviso(depois, { link: await linkDe(depois), segredos: segredos() });
      if (!texto) return { enviado: false };
      await enviar(depois, texto, true);
      return { enviado: true };
    }),
    // A pergunta do card. Em segundo plano (`emFundo`) vai sempre; com o dono olhando, só se ele toca o card pelo Telegram.
    // Pelo bot do agente vai com as opções; pelo principal, a linha de sempre.
    pergunta: (card, lista, { emFundo = false } = {}) => nunca(async () => {
      const noTelegram = ligadoAoTelegram(card);
      if (!emFundo && !noTelegram) return { enviado: false };
      if (await peloAgente(card, mascarar(textoDaPergunta(card, lista, { link: await linkDe(card) }), segredos()), true)) return { enviado: true };
      if (!emFundo) return { enviado: false };
      const texto = (lista ?? []).map((p) => txPergunta(p?.question)).filter(Boolean).join(" ");
      await enviarAoDono(await comLink(tx`Pergunta: ${card?.titulo}: ${texto}`, card));
      return { enviado: true };
    }),
    // O plano esperando aprovação, quando o dono toca o card pelo Telegram: ele aprova ou pede mudança por lá. Só pelo bot do agente.
    plano: (card) => nunca(async () => {
      if (!ligadoAoTelegram(card)) return { enviado: false };
      const link = await linkDe(card);
      const como = !nasceuNoChat(card) ? tx`Responda "aprovar" para seguir, ou "#${card.numero}" e o que mudar.`
        : link ? tx`Abra o plano para ler e aprovar, ou responda "#${card.numero}" e o que mudar.` : tx`Abra o painel para ler o plano e aprovar, ou responda "#${card.numero}" e o que mudar.`;
      const texto = `${tx`Card #${card.numero}: o plano de "${uma(card.titulo)}" está pronto para você aprovar.`}${link ? ` ${link}` : ""}\n\n${como}`;
      return { enviado: await peloAgente(card, mascarar(texto, segredos()), true) };
    }),
    // A fala do agente que responde ao dono, quando ele escreveu ao card pelo Telegram. Só pelo bot do agente.
    resposta: (card, fala) => nunca(async () => {
      if (!ligadoAoTelegram(card) || typeof fala !== "string" || !fala.trim()) return { enviado: false };
      return { enviado: await peloAgente(card, mascarar(`#${card.numero}: ${fala.trim()}`, segredos())) };
    }),
  };
}
