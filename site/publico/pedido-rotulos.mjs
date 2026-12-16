// Rótulos e prazo dos pedidos de aprovação no painel. O pedido de review troca os botões: Enviar = aceitar (o timer
// envia depois) e Descartar = recusar.
export const rotulosDoPedido = (a) => a?.tipo === 'review' ? { sim: 'Enviar', nao: 'Descartar' } : { sim: 'Aceitar', nao: 'Recusar' };

// O pedido de review também se aprova ou pede mudanças pelo painel: o dono escolhe o event do envio (Enviar é comentário).
// Lista fechada, só rótulos do motor; o servidor confere de novo (ops/rotinas/constantes.mjs). Texto de terceiro nunca entra aqui.
export const eventosDoPedido = (a) => a?.tipo === 'review' ? [{ evento: 'APPROVE', rotulo: 'Aprovar', aviso: 'Aceito. Aprovo a PR em até 1 min.' }, { evento: 'REQUEST_CHANGES', rotulo: 'Pedir mudanças', aviso: 'Aceito. Peço as mudanças em até 1 min.' }] : [];

export function prazoDoPedido(expira, agora = Date.now()) {
  const min = Math.max(0, Math.ceil((expira - agora) / 60000));
  if (min > 48 * 60) return `expira em ${Math.round(min / 1440)} dias`;
  if (min > 90) return `expira em ${Math.round(min / 60)} h`;
  return `expira em ${min} min`;
}
