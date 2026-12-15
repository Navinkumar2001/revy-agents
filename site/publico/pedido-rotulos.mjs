// Rótulos e prazo dos pedidos de aprovação no painel. O pedido de review troca os botões: Enviar = aceitar (o timer
// envia depois) e Descartar = recusar.
export const rotulosDoPedido = (a) => a?.tipo === 'review' ? { sim: 'Enviar', nao: 'Descartar' } : { sim: 'Aceitar', nao: 'Recusar' };

export function prazoDoPedido(expira, agora = Date.now()) {
  const min = Math.max(0, Math.ceil((expira - agora) / 60000));
  if (min > 48 * 60) return `expira em ${Math.round(min / 1440)} dias`;
  if (min > 90) return `expira em ${Math.round(min / 60)} h`;
  return `expira em ${min} min`;
}
