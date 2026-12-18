// Regras da lista de agentes da barra lateral, sem DOM: a ordem (a mesma da Equipe), o sinal de cada agente e as
// conversas do agente aberto por dia. Quem desenha é trilho.js (agentes) e conversa.js (conversas).
import { horaCurta, organizar } from './equipe-lista.mjs';

// `esperando`: { id: pedidos esperando o sim }; `trabalhando`: Set de ids com turno em curso. Espera ganha de trabalhando.
export function agentesDaBarra({ agentes, aberto = null, esperando = {}, trabalhando = new Set() }) {
  const { revy, soltos, grupos } = organizar(agentes);
  return [revy, ...soltos, ...grupos.flatMap((g) => g.agentes)].filter(Boolean).map((agente) => {
    const n = esperando[agente.id] || 0;
    return { agente, aberto: agente.id === aberto, sinal: n ? { tipo: 'espera', n } : trabalhando.has(agente.id) ? { tipo: 'trabalhando' } : null };
  });
}

const meiaNoite = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DIAS = ['Hoje', 'Ontem', 'Antes'];

// Na ordem da lista (a do servidor, mais recente em cima). Hora: "09:47" em Hoje e Ontem, depois a da Equipe ("qui", "07/12").
// Data ilegível: sem hora, em Antes.
export function conversasPorDia(conversas, agora = new Date()) {
  const grupos = new Map(DIAS.map((dia) => [dia, []]));
  for (const conversa of conversas ?? []) {
    const d = new Date(conversa.quando);
    const dias = conversa.quando && !Number.isNaN(d.getTime()) ? Math.round((meiaNoite(agora) - meiaNoite(d)) / 86400000) : null;
    const dia = dias === null || dias > 1 ? 'Antes' : dias === 1 ? 'Ontem' : 'Hoje';
    grupos.get(dia).push({ conversa, hora: dias === null ? '' : horaCurta(d, dias === 1 ? d : agora) });
  }
  return DIAS.map((dia) => ({ dia, itens: grupos.get(dia) })).filter((g) => g.itens.length);
}

// Os mesmos tipos de card que o crachá da Equipe conta (FRASE_CARD em equipe.js).
const CARD_ESPERANDO = new Set(['aprovar', 'pergunta', 'travou', 'conferir', 'comentario']);
// Quantos pedidos esperam o sim, por agente: as aprovações vivas (sem agente é a Revy) e os cards da esteira que
// esperam a pessoa, no agente que tem esteira. É a conta do crachá da Equipe.
export function esperandoPorAgente({ agentes, pendentes, cards, agora = Date.now() }) {
  const n = {};
  for (const p of pendentes ?? []) if (p && p.expira > agora) n[p.agente || 'revy'] = (n[p.agente || 'revy'] || 0) + 1;
  const dev = (agentes ?? []).find((a) => a.esteira !== undefined), doCard = (cards ?? []).filter((c) => CARD_ESPERANDO.has(c?.tipo)).length;
  if (dev && doCard) n[dev.id] = (n[dev.id] || 0) + doCard;
  return n;
}

// Agentes com turno em curso no servidor (GET /api/agente/andamento); sem agente é a Revy.
export const trabalhandoPorAgente = (andamento) => new Set((andamento ?? []).filter(Boolean).map((t) => t.agente || 'revy'));
