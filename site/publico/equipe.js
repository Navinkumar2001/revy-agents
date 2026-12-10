// Tela Equipe: os cartões dos agentes (GET /api/agentes, só o dono) e o que espera o "sim" (GET /api/aprovacoes/pendentes).
import { avatarHtml } from '/personagens.mjs';
import { iconeFonte, marcaFonte } from '/galaxia.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SO_REVY = [{ id: 'revy', nome: 'Revy', personagem: 'revy', faz: 'Sua assistente.', contas: [] }];

// Uma pastilha por marca: duas contas Gmail viram uma.
function pastilhas(contas) {
  const vistos = new Set();
  return contas.filter((c) => !vistos.has(c.toolkit) && vistos.add(c.toolkit)).map((c) => {
    const m = marcaFonte(c.toolkit), t = esc(c.toolkit);
    const miolo = m ? `<svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>` : `<svg viewBox="0 0 24 24" aria-hidden="true" class="inline-icon">${iconeFonte(c.toolkit)}</svg>`;
    return `<span class="brand-chip${m?.clara ? ' light' : ''}" title="${t}">${miolo}</span>`;
  }).join('');
}

function cartao(a, i) {
  const contas = Array.isArray(a.contas) && a.contas.length ? `<span class="contas" aria-label="Contas que usa">${pastilhas(a.contas)}</span>` : '';
  return `<a class="ag vidro" href="/conversa?agente=${encodeURIComponent(a.id)}" style="--i:${i}">${avatarHtml(a, 160)}<b>${esc(a.nome)}</b><span class="faz">${esc(a.faz || '')}</span>${contas}</a>`;
}

async function agentes() {
  try {
    const r = await fetch('/api/agentes', { cache: 'no-store' });
    if (r.ok) return (await r.json()).agentes;
  } catch {}
  return SO_REVY; // colaborador (403) ou rede fora: só a Revy
}

async function pendentes() {
  try {
    const r = await fetch('/api/aprovacoes/pendentes', { cache: 'no-store' });
    if (r.ok) return (await r.json()).aprovacoes.filter((p) => p.expira > Date.now());
  } catch {}
  return [];
}

function quando(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.round(m / 60)} h`;
}

const equipe = document.getElementById('equipe'), espera = document.getElementById('espera');
const [lista, aprovacoes] = await Promise.all([agentes(), pendentes()]);
equipe.insertAdjacentHTML('afterbegin', lista.map(cartao).join(''));
const porId = Object.fromEntries(lista.map((a) => [a.id, a]));
espera.innerHTML = aprovacoes.length ? aprovacoes.map((p) => {
  const a = porId[p.agente] ?? { id: p.agente || 'revy', nome: 'Revy', personagem: p.agente || 'revy' };
  return `<a class="aviso vidro" href="/conversa?agente=${encodeURIComponent(a.id)}" aria-label="Pedido de ${esc(a.nome)}">${avatarHtml(a, 44, 'redondo')}<div class="quem"><strong>${esc(a.nome)}</strong><small>${quando(p.criado)}</small></div><p>${esc(p.titulo || '')}</p></a>`;
}).join('') : '<p class="nada">Nada esperando por você.</p>';
