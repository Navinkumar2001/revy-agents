// Onde um aviso de tarefa abre. A que nasceu no chat (`origem`, com esteira.chat ligado) abre o chat com o popup dela; se o dono apagou
// o chat, o quadro com o popup. As outras ficam fora do mapa: quem chama segue com a conversa do card, como sempre.
import { chatLigado } from "./tarefas-tools.mjs";

/** Map numero -> caminho do painel. Uma ida ao banco para todas, e nenhuma quando não há tarefa de chat. */
export async function caminhosDasTarefas({ raiz, banco }, cards) {
  const doChat = cards.filter((c) => c?.origem && chatLigado(raiz, c.agente));
  if (!doChat.length) return new Map();
  const { rows } = await banco.consultar("select id, pessoa from conversas where id = any($1::uuid[]) and not oculta", [[...new Set(doChat.map((c) => c.origem))]]);
  const vivos = new Set(rows.map((r) => `${r.pessoa} ${r.id}`));
  return new Map(doChat.map((c) => {
    const agente = encodeURIComponent(c.agente);
    return [c.numero, vivos.has(`${c.pessoa} ${c.origem}`) ? `/conversa?agente=${agente}&abrir=${encodeURIComponent(c.origem)}&popup=${c.numero}` : `/quadro?agente=${agente}&tarefa=${c.numero}`];
  }));
}
export const caminhoDaTarefa = async (onde, card) => (await caminhosDasTarefas(onde, [card])).get(card?.numero) ?? null;
