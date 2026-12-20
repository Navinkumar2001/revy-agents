// O que a conversa do Telegram do dono com um agente do painel lembra (estado/telegram-cards.json, fora do git):
// - `foco[agente]`: o card de que se fala agora (o da última notificação que saiu pelo bot, ou o último que o dono criou ou
//   tocou por lá) e quando. A mensagem seguinte vai para ele (site/servidor/telegram-painel.mjs).
// - `cards[numero]`: o card cuja última mensagem do dono veio do Telegram. As falas que respondem ao dono e as perguntas do
//   card vão também para lá. Uma mensagem do dono pelo painel tira a marca: a resposta fica onde ele escreveu por último.
// - `conversas[agente]`: a conversa do dia da Prospecção pelo Telegram ({ id, dia }).
// Arquivo quebrado vale vazio; a gravação é atômica. Só o painel escreve aqui.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico } from "../comum/util.mjs";

const arquivo = (raiz) => join(raiz, "estado", "telegram-cards.json");
const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function ler(raiz) {
  try {
    const d = JSON.parse(readFileSync(arquivo(raiz), "utf8"));
    return { foco: objeto(d?.foco) ? d.foco : {}, cards: objeto(d?.cards) ? d.cards : {}, conversas: objeto(d?.conversas) ? d.conversas : {} };
  } catch {
    return { foco: {}, cards: {}, conversas: {} };
  }
}
const gravar = (raiz, d) => gravarAtomico(arquivo(raiz), JSON.stringify(d) + "\n");
const numeroValido = (n) => Number.isSafeInteger(n) && n > 0;

/** O card em foco do agente: { numero, quando } ou null. */
export function lerFoco(raiz, agente) {
  const f = ler(raiz).foco[agente];
  return f && numeroValido(f.numero) && Number.isFinite(f.quando) ? { numero: f.numero, quando: f.quando } : null;
}

export function marcarFoco(raiz, agente, numero, agora = Date.now()) {
  if (typeof agente !== "string" || !agente || !numeroValido(numero)) return;
  const d = ler(raiz);
  d.foco[agente] = { numero, quando: agora };
  gravar(raiz, d);
}

/** A última mensagem do dono para o card veio do Telegram. */
export function ligarCard(raiz, numero, agora = Date.now()) {
  if (!numeroValido(numero)) return;
  const d = ler(raiz);
  d.cards[String(numero)] = { quando: agora };
  gravar(raiz, d);
}

/** O dono escreveu ao card pelo painel: as respostas ficam no painel. */
export function desligarCard(raiz, numero) {
  if (!numeroValido(numero)) return;
  const d = ler(raiz);
  if (!Object.hasOwn(d.cards, String(numero))) return;
  delete d.cards[String(numero)];
  gravar(raiz, d);
}

export const cardLigado = (raiz, numero) => numeroValido(numero) && Object.hasOwn(ler(raiz).cards, String(numero));

/** A conversa do dia ({ id, dia }) do agente pelo Telegram, ou null se não há uma deste dia. */
export function conversaDoDia(raiz, agente, dia) {
  const c = ler(raiz).conversas[agente];
  return c && c.dia === dia && typeof c.id === "string" ? c.id : null;
}

export function guardarConversaDoDia(raiz, agente, dia, id) {
  const d = ler(raiz);
  d.conversas[agente] = { id, dia };
  gravar(raiz, d);
}
