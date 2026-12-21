// A troca de um turno do Claude Code como vai para a conversa gravada: a pergunta, as mensagens que o dono mandou no meio e a
// resposta. Com `r.partes` (claude-code.mjs, partes-do-turno.mjs), na ordem do tempo: o bloco de antes de cada mensagem, a
// mensagem, a resposta a ela e o resto; a última fala é `fala` (a resposta inteira, com custo e uso). Sem partes, como antes:
// a pergunta, as do meio e a resposta. A do meio que as partes não citam (a da retomada, lida pela nota) fica logo depois da pergunta.
const comoFala = (m) => ({ role: 'user', texto: m.texto, ...(Number.isFinite(m.quando) && { quando: m.quando }), ...(m.anexos?.length && { anexos: m.anexos.map((nome) => ({ nome })) }) });

// `r.respostaAoMeio` (claude-code.mjs responderOMeio): a resposta do turno curto que respondeu à mensagem do meio que ele tinha
// deixado sem resposta. Vem logo depois da final, marcada (`respostaAoMeio`) para a tela não pôr nela o bloco do turno.
export function trocaDoTurno(pergunta, r, fala) {
  const extra = typeof r?.respostaAoMeio?.texto === 'string' && r.respostaAoMeio.texto.trim() ? [{ role: 'assistant', texto: r.respostaAoMeio.texto, respostaAoMeio: true, ...(fala?.modelo && { modelo: fala.modelo }) }] : [];
  return [...semExtra(pergunta, r, fala), ...extra];
}
function semExtra(pergunta, r, fala) {
  const meio = (Array.isArray(r?.noMeio) ? r.noMeio : []).filter((m) => typeof m?.texto === 'string');
  const partes = Array.isArray(r?.partes) ? r.partes.filter((p) => typeof p?.fala === 'string' || typeof p?.meio === 'string') : [];
  if (!partes.some((p) => typeof p.fala === 'string')) return [pergunta, ...meio.map(comoFala), fala];
  const porId = new Map(meio.map((m) => [m.id, m])), usadas = new Set(), ultima = partes.findLastIndex((p) => typeof p.fala === 'string');
  const corpo = [];
  partes.forEach((p, i) => {
    if (typeof p.meio === 'string') {
      const m = porId.get(p.meio);
      if (m && !usadas.has(m.id)) { usadas.add(m.id); corpo.push(comoFala(m)); }
    } else corpo.push(i === ultima ? fala : { role: 'assistant', texto: p.fala, ...(fala?.modelo && { modelo: fala.modelo }) });
  });
  return [pergunta, ...meio.filter((m) => !usadas.has(m.id)).map(comoFala), ...corpo];
}
