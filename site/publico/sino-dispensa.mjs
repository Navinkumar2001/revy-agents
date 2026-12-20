// Dispensar no sino: a marca de cada item. O servidor guarda { chave, versao } do que o dono tirou (× ou "Limpar"); o item
// some enquanto a versão for a mesma. Quando o item muda de um jeito que pede o dono de novo (review nova, proposta trocada,
// mensagem nova na fila de envios, aviso do lead com atividade nova), a versão muda e ele volta.
// Dispensar só esconde: não decide nada. Puro, para o teste rodar no node.

// FNV-1a de 32 bits: versão curta para o que é lista ou texto (envios, colheita).
export function resumoCurto(texto) {
  let h = 0x811c9dc5;
  for (const c of String(texto)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** A versão do item do sino (o modelo de sino-itens.mjs). Sempre um texto não vazio, de uma linha. */
export function versaoDe(m) {
  const v = m.config ? m.config.sessao
    : m.pedido ? m.pedido.criado
    : m.aviso ? (m.aviso.atualizado ?? m.aviso.criado)
    : m.mensagens ? `m${m.mensagens.length}-${resumoCurto(m.mensagens.map((x) => x.id).sort().join(','))}`
    : m.pendencia ? m.pendencia.criada
    : m.card ? `${m.card.numero}-${m.card.atualizado ?? ''}` // card que espera o dono: volta quando o card muda
    : m.tipo === 'fila' ? m.criado
    : m.tipo === 'aviso' ? '1'
    : resumoCurto(JSON.stringify([m.titulo, m.fazer]));
  const t = String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
  return t || '0';
}

/** O item está dispensado nesta versão? `dispensados`: Map chave -> versão. */
export const dispensado = (m, dispensados) => dispensados.get(m.chave) === versaoDe(m);
