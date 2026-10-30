// Lista de conversas do painel, mais recente em cima (o servidor ordena por `atualizada`). Quem desenha é conversa.js.
const conversaveis = (mensagens, max) => (mensagens ?? []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.texto === 'string').slice(-max);
// Modelo fica de fora: abrir uma conversa sem modelo gravado escolhe o padrão, e isso não é mudança dela.
const assinatura = (e, max) => JSON.stringify([e.projeto ?? null, conversaveis(e.mensagens, max).map(m => [m.role, m.texto])]);

// Arquiva a conversa aberta. Só abrir e sair dela não muda nada: sem isso a hora virava "agora" e o
// servidor a subia para o topo, enquanto a lista daqui a deixava no lugar. Quando muda, vai para o topo.
export function arquivar(itens, entrada, { maxItens, maxMsgs }) {
  const i = itens.findIndex(e => e.id === entrada.id);
  if (i >= 0 && assinatura(itens[i], maxMsgs) === assinatura(entrada, maxMsgs)) return { itens, mudou: false };
  return { itens: [entrada, ...itens.filter(e => e.id !== entrada.id)].slice(0, maxItens), mudou: true };
}
