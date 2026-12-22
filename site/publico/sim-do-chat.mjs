// "sim" digitado no chat do painel: as mesmas palavras que dizem sim no Telegram (ops/canal/proposta-de-card.mjs, SIM).
// A página não lê ops/, então a lista se repete aqui; sim-do-chat.test.mjs confere que as duas são iguais.
// Palavra solta de conversa ("ok", "beleza", "aceitei") não aprova: vai ao agente como qualquer mensagem.
import { tx } from './idioma.mjs';
export const SIM = ['sim', 's', 'pode', 'pode sim', 'sim pode', 'yes'];
const normal = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
export const ehSim = (texto) => SIM.includes(normal(texto));

// Com quantos pedidos esperando o "sim" decide: um aprova pelo cartão; mais de um, nenhum (o dono escolhe no cartão).
export function alvoDoSim(pendentes) {
  if (!pendentes.length) return { tipo: 'nenhum' };
  if (pendentes.length === 1) return { tipo: 'um', id: pendentes[0].id };
  return { tipo: 'varios', aviso: tx`${pendentes.length} pedidos esperam o seu sim nesta conversa. Aceite no cartão de cada um.` };
}
