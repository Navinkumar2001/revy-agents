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

// `depois(antes, depois)` recebe o estado de antes (texto) e o card de depois. Nunca lança: devolve { enviado } ou { erro }.
export function criarAvisos({ enviarAoDono, env = process.env, segredos = segredosPadrao } = {}) {
  return {
    // Uma linha solta (está no ar, não subiu) com o link do card. Nunca lança.
    async dizer(texto, conversa) {
      try {
        const limpo = uma(mascarar(texto, segredos()));
        const link = linkDoCard(conversa, env);
        await enviarAoDono(link ? `${limpo} ${link}` : limpo);
        return { enviado: true };
      } catch (e) {
        return { erro: String(e?.message ?? e) };
      }
    },
    async depois(antes, depois) {
      try {
        const estadoAntes = typeof antes === "string" ? antes : antes?.estado;
        if (depois?.estado === estadoAntes) return { enviado: false };
        const texto = textoDoAviso(depois, { link: linkDoCard(depois?.conversa, env), segredos: segredos() });
        if (!texto) return { enviado: false };
        await enviarAoDono(texto);
        return { enviado: true };
      } catch (e) {
        return { erro: String(e?.message ?? e) };
      }
    },
  };
}
