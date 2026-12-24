// Decidir um pedido de aprovação, do sino e da tela Equipe. O caminho do pedido manda: no painel quem decide é a conversa
// (o navegador manda "Aprovado: …" ao agente), então vai até ela; no Telegram e no WhatsApp o servidor decide e retoma o agente.
import { tx } from './idioma.mjs';
import { semJson } from './resposta.mjs';
export const urlDaConversa = (a) => a.sessao ? `/conversa?abrir=${encodeURIComponent(a.sessao)}` : '/conversa';

export const maiuscula = (t) => { const x = String(t ?? ''); return x.charAt(0).toUpperCase() + x.slice(1); };
// Texto puro (quem mostra escapa): pedido de colaborador diz quem pediu e por qual agente; o resto fica com o título.
// O servidor manda pessoaNome/aprovadorNome (nomeDe); sem eles, o id com maiúscula.
export const tituloDoPedido = (p, nomeAgente) => p.aprovador ? tx`${p.pessoaNome || maiuscula(p.pessoa)} pediu pelo ${nomeAgente}: ${p.titulo || ''}` : (p.titulo || '');
export const quemDecide = (p) => p.aprovadorNome || maiuscula(p.aprovador);
// As linhas do cartão (Para, Mensagem...) para quem decide fora da conversa: sem elas, o sim seria dado às cegas (o envio do
// WhatsApp pessoal põe o destinatário e o texto inteiro só aqui). Texto puro; até 6 linhas.
export const linhasDoPedido = (p) => (Array.isArray(p.detalhes) ? p.detalhes : []).filter((d) => Array.isArray(d) && d.length === 2 && d.every((x) => typeof x === 'string')).slice(0, 6)
  .map(([r, v]) => [r.slice(0, 40), v.slice(0, r === 'Mensagem' ? 2000 : 200)]);

export function urlDaDecisao(a, decisao) {
  return `/conversa?abrir=${encodeURIComponent(a.sessao ?? '')}&aprov=${encodeURIComponent(a.id)}&decisao=${decisao}`;
}

// O clique fica anotado na aba, uma vez só, e a conversa só decide com ele. O endereço sozinho (um link que chegou numa mensagem)
// abre a conversa com o cartão, sem dar o "sim".
const CLIQUE = 'revy-decisao';
const anotarClique = (id, decisao) => { try { sessionStorage.setItem(CLIQUE, `${id} ${decisao}`); } catch { /* sem armazenamento: a pessoa decide no cartão */ } };
export function usarClique(id, decisao) {
  try { const v = sessionStorage.getItem(CLIQUE); sessionStorage.removeItem(CLIQUE); return v === `${id} ${decisao}`; } catch { return false; }
}

// Pedido de colaborador (aprovador) sempre vai por POST: o dono não abre a conversa dele.
// Painel: navega e devolve { navegou: true }. Outros caminhos: POST e devolve { ok, erro }.
// `evento`: só para review aceito (APPROVE ou REQUEST_CHANGES); sem ele o envio é comentário.
// O painel reiniciou (deploy) e o csrf mudou: o 403 `codigo: 'csrf'` pega o novo (`pegarCsrf({ renovar: true })`) e
// manda de novo, uma vez, como o `pedir` da conversa.
export async function decidirPedido(a, decisao, pegarCsrf, evento) {
  if (a.caminho === 'painel' && !a.aprovador) { anotarClique(a.id, decisao); location.href = urlDaDecisao(a, decisao); return { navegou: true }; }
  const corpo = JSON.stringify({ id: a.id, decisao, ...(evento && a.tipo === 'review' && decisao === 'aceitar' ? { evento } : {}) });
  const mandar = async (csrf) => { const r = await fetch('/api/aprovacoes/decidir', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf }, body: corpo }); return { r, d: await r.json().catch(() => ({ erro: semJson(r.status) })) }; };
  let { r, d } = await mandar(await pegarCsrf());
  if (r.status === 403 && d.codigo === 'csrf') ({ r, d } = await mandar(await pegarCsrf({ renovar: true })));
  return { ok: r.ok, erro: d.erro };
}
