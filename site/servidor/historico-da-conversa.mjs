// Recomeço com histórico. A conversa mora no banco do painel; a sessão do motor (o transcript do Claude Code, a sessão do
// gateway) é outra cópia, que pode sumir: o Claude Code não acha a conversa no --resume, o gateway não tem sessão para ela,
// ou a conversa trocou de motor no seletor. Antes, o modelo recomeçava do zero e dizia que não sabia o que o dono tinha
// pedido. Agora ele recebe as últimas mensagens da conversa, lidas do banco, antes do pedido.
//
// Só o texto: anexos, passos, prints e o resto de `dados` não saem do banco (conversas.historico lê só papel e texto, e só
// da conversa da própria pessoa). Cortes: as últimas MAX_TROCAS trocas, cada mensagem até MAX_POR_MENSAGEM caracteres e o
// todo até MAX_TOTAL, guardando as mais novas. A máscara de segredos passa por cima de tudo.
import { mascarar } from '../../ops/comum/mascara.mjs';
import { semFormatoDoPainel } from '../publico/formato-do-painel.mjs';

export const MAX_TROCAS = 20;
export const MAX_POR_MENSAGEM = 2_000;
export const MAX_TOTAL = 16_000;
// O que o dono lê no começo da resposta quando o histórico entrou.
export const AVISO_RETOMOU = '_Retomei a conversa a partir do histórico salvo._';
const ABERTURA = '[Painel: a sessão anterior desta conversa não estava disponível, então ela foi retomada com as últimas mensagens salvas no painel, abaixo, da mais antiga para a mais nova (só o texto). É o que já foi conversado: use como contexto e siga dali, sem dizer que não sabe o que o dono pediu antes. Se algo daqui já estiver no seu contexto, ignore a repetição. A mensagem nova do dono vem depois do histórico.]';
const CORTE = ' […]';
// Avisos que o painel pôs em respostas de recomeços anteriores: não voltam ao modelo.
const AVISOS_DO_PAINEL = [AVISO_RETOMOU, '_O Claude não achou a conversa anterior; comecei uma nova, sem o histórico dela._'];

const limpar = (papel, texto) => {
  let t = String(texto ?? '');
  if (papel === 'user') t = semFormatoDoPainel(t);
  else for (const a of AVISOS_DO_PAINEL) t = t.split(a).join('');
  return t.trim();
};
const cortar = (t, max) => (t.length > max ? t.slice(0, Math.max(0, max - CORTE.length)).trimEnd() + CORTE : t);

// `mensagens`: [{ papel: 'user'|'assistant', texto }], da mais antiga para a mais nova (conversas.historico). `atual`: o que o
// dono acabou de mandar; se o navegador já o gravou, a última mensagem do banco é ele e sai (vai como pedido, não como passado).
// Devolve { nota, mensagens } (quantas entraram) ou null quando não há o que contar.
export function notaDoHistorico(mensagens, { atual = '', segredos = [], maxTrocas = MAX_TROCAS, maxPorMensagem = MAX_POR_MENSAGEM, maxTotal = MAX_TOTAL, abertura = ABERTURA } = {}) {
  let lista = (Array.isArray(mensagens) ? mensagens : [])
    .filter((m) => (m?.papel === 'user' || m?.papel === 'assistant') && typeof m.texto === 'string')
    .map((m) => ({ papel: m.papel, texto: limpar(m.papel, m.texto) }))
    .filter((m) => m.texto);
  const pedido = limpar('user', atual);
  if (pedido && lista.at(-1)?.papel === 'user' && lista.at(-1).texto === pedido) lista = lista.slice(0, -1);
  lista = lista.slice(-maxTrocas * 2);
  if (!lista.length) return null;
  const linhas = [];
  let total = 0;
  for (let i = lista.length - 1; i >= 0; i--) {
    const m = lista[i];
    const linha = `${m.papel === 'user' ? 'Pessoa' : 'Você'}: ${cortar(m.texto, maxPorMensagem)}`;
    if (linhas.length && total + linha.length > maxTotal) break;
    linhas.unshift(linha.length > maxTotal ? cortar(linha, maxTotal) : linha);
    total += linha.length;
  }
  const fora = lista.length - linhas.length;
  const nota = [
    abertura,
    ...(fora > 0 ? [`(${fora} ${fora === 1 ? 'mensagem mais antiga ficou' : 'mensagens mais antigas ficaram'} de fora.)`] : []),
    '<historico>',
    ...linhas,
    '</historico>',
  ].join('\n');
  return { nota: mascarar(nota, segredos), mensagens: linhas.length };
}

// Busca no banco e monta a nota; falha do banco nunca derruba o turno (sem histórico, o recomeço segue como antes).
export async function lerNotaDoHistorico(historico, { pessoa, conversa, atual, segredos = [] }) {
  if (typeof historico !== 'function') return null;
  try {
    return notaDoHistorico(await historico(pessoa, conversa, { limite: MAX_TROCAS * 2 + 1 }), { atual, segredos });
  } catch (e) {
    console.error(`Painel: não li o histórico da conversa ${conversa}: ${e?.message ?? e}`);
    return null;
  }
}
