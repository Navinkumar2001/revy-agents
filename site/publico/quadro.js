// Quadro do Desenvolvedor: os cards de /api/esteira/cards em colunas, a faixa só leitura do que roda na VPS e a releitura a cada 10 s.
// Colunas e etapas com nome de dono (Entendendo o pedido, Plano para aprovar...); os ids da esteira ficam só no código.
import { ondeDoCard, rotuloDaEtapa } from './esteira-conversa.mjs';
// Título, repo, conta e motivo (que pode ter saída de comando) são texto de fora: entram sempre por textContent, nunca por innerHTML.
const COLUNAS = [
  { id: 'grill', nome: 'Entendendo o pedido', estados: ['grill', 'produto'], vazio: 'Nada em conversa.' },
  { id: 'spec', nome: 'Plano para aprovar', estados: ['spec-para-aprovar'], vazio: 'Nenhum plano esperando.' },
  { id: 'fila', nome: 'Na fila', estados: ['na-fila'], vazio: 'Fila vazia.' },
  { id: 'fazendo', nome: 'Fazendo', estados: ['fazendo'], vazio: 'Nada rodando.' },
  { id: 'travou', nome: 'Travou', estados: ['travou'], vazio: 'Nada travado.' },
  { id: 'pr', nome: 'Pronto para revisar', estados: ['pr-pronta'], vazio: 'Nada esperando revisão.' },
];
const TERMINADOS = { id: 'feito', nome: 'Terminados', estados: ['feito', 'cancelado'], vazio: 'Nenhum card terminado.', fim: true };
const ESTADO_FIM = { feito: 'Feito', cancelado: 'Cancelado' };
const PERIODO = 10_000;

const $ = (id) => document.getElementById(id);
const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto !== undefined) e.textContent = texto; return e; };
const agente = new URLSearchParams(location.search).get('agente') || '';

function desde(valor) {
  const t = typeof valor === 'number' ? valor : Date.parse(valor);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`;
}

let maxVoltas = 5;
function cartao(c) {
  const a = el('a', 'card');
  a.dataset.estado = c.estado; a.dataset.numero = String(c.numero);
  a.href = c.conversa ? `/conversa?${agente ? `agente=${encodeURIComponent(agente)}&` : ''}abrir=${encodeURIComponent(c.conversa)}` : '/conversa';
  // Card sem repo espera a resposta da pergunta do repo, na conversa dele. O slug dono/repo só na dica.
  const onde = ondeDoCard(c), repo = el('span', onde.texto ? 'repo' : 'repo sem-repo', onde.texto ?? 'Onde: a escolher');
  if (onde.dica) repo.title = onde.dica;
  a.append(repo, el('span', 'titulo', c.titulo ?? ''));
  const meta = el('div', 'meta');
  if (c.estado === 'feito' || c.estado === 'cancelado') meta.append(el('span', 'tag', ESTADO_FIM[c.estado]));
  else if (c.etapa) meta.append(el('span', 'tag', rotuloDaEtapa(c.etapa)));
  if (Number.isFinite(c.volta) && c.volta > 0) meta.append(el('span', 'volta', `volta ${c.volta} de ${maxVoltas}`));
  // O DeepSeek não usa conta: o card diz o modelo, nunca a conta pessoal.
  meta.append(el('span', 'conta', c.modelo === 'claude-code-deepseek' ? c.modeloNome || 'Claude Code (DeepSeek)' : c.conta || 'pessoal'));
  const quando = desde(c.atualizado);
  if (quando) meta.append(el('span', 'quando', quando));
  a.append(meta);
  if (c.estado === 'travou' && c.motivo) a.append(el('p', 'motivo', c.motivo));
  return a;
}

let cards = null; // o último quadro bom: uma releitura que falha não o apaga
function desenhar() {
  const alvo = $('colunas'), verTerminados = $('mostrar-terminados').checked;
  alvo.replaceChildren();
  $('quadro-vazio').hidden = !(cards && cards.length === 0);
  if (!cards) return;
  for (const col of verTerminados ? [...COLUNAS, TERMINADOS] : COLUNAS) {
    const do_ = cards.filter((c) => col.estados.includes(c.estado));
    const sec = el('section', `coluna${col.fim ? ' fim' : ''}`);
    sec.dataset.coluna = col.id; sec.setAttribute('aria-label', col.nome);
    const h = el('h2'); h.append(el('span', '', col.nome), el('span', 'n', String(do_.length)));
    sec.append(h);
    if (do_.length) for (const c of do_) sec.append(cartao(c)); else sec.append(el('p', 'vazio', col.vazio));
    alvo.append(sec);
  }
}

function desenharVps(v) {
  const lista = $('vps-lista'); lista.replaceChildren();
  const itens = [...(v.conversas ?? []).map((c) => ({ titulo: c.card !== undefined ? `Card ${c.card}${c.etapa ? ` · ${ETAPA[c.etapa] ?? c.etapa}` : ''}` : (c.texto || 'Conversa').slice(0, 80), desde: c.desde })),
    ...(v.rotinas ?? []).map((r) => ({ titulo: `Rotina ${r.cron ?? r.sessao ?? ''}`.trim(), desde: r.criada }))];
  for (const i of itens) { const li = el('li'); li.append(el('span', '', i.titulo), el('small', '', desde(i.desde))); lista.append(li); }
  $('vps-vazio').hidden = itens.length > 0; $('vps-vazio').textContent = 'Nada rodando agora.';
}

async function pegar(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (r.status === 404) throw Object.assign(new Error('O Desenvolvedor está desligado neste painel.'), { desligado: true });
  if (!r.ok) throw new Error(`O painel respondeu ${r.status}.`);
  return r.json();
}

let lendo = false;
async function ler() {
  if (lendo) return; lendo = true;
  try {
    const [c, v] = await Promise.all([
      pegar('/api/esteira/cards' + (agente ? `?agente=${encodeURIComponent(agente)}` : '')),
      pegar('/api/esteira/vps').catch(() => null),
    ]);
    cards = Array.isArray(c.cards) ? c.cards : [];
    $('quadro-erro').hidden = true;
    if (v) desenharVps(v); else { $('vps-lista').replaceChildren(); $('vps-vazio').hidden = false; $('vps-vazio').textContent = 'Não deu para ler o que está rodando.'; }
    desenhar();
    $('quadro-status').textContent = '';
  } catch (e) {
    $('quadro-erro-texto').textContent = e?.message || 'O painel não respondeu.';
    $('quadro-erro').hidden = false;
    $('quadro-status').textContent = 'Não deu para ler o quadro.';
  } finally { lendo = false; $('quadro').removeAttribute('aria-busy'); }
}

// Releitura a cada 10 s só com a aba à vista; escondida ou deixada, o relógio para.
let relogio = null;
function agendar() { parar(); if (!document.hidden) relogio = setTimeout(async () => { relogio = null; await ler(); agendar(); }, PERIODO); }
function parar() { if (relogio !== null) { clearTimeout(relogio); relogio = null; } }
document.addEventListener('visibilitychange', () => { if (document.hidden) parar(); else { ler().then(agendar); } });
addEventListener('pagehide', parar);
addEventListener('pageshow', (e) => { if (e.persisted && !document.hidden) { ler().then(agendar); } });

$('mostrar-terminados').addEventListener('change', desenhar);
$('quadro-tentar').addEventListener('click', () => ler());

(async () => {
  if (agente) {
    $('quadro-agente').textContent = agente;
    try {
      const a = (await pegar(`/api/agentes?id=${encodeURIComponent(agente)}`)).agentes?.[0];
      if (a?.nome) $('quadro-agente').textContent = a.nome;
      const v = a?.esteira?.freios?.voltas; if (Number.isInteger(v) && v > 0) maxVoltas = v;
    } catch { /* o quadro vale sem o nome e com as 5 voltas do padrão */ }
  }
  await ler(); agendar();
})();
