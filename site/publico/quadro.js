// Quadro do Desenvolvedor: os cards de /api/esteira/cards em três colunas (quem age agora), a linha "Também rodando" e a releitura a cada 10 s.
// Estados e etapas com nome de dono (Plano para aprovar, Fazer...); os ids da esteira ficam só no código.
import { ondeDoCard, rotuloDaEtapa } from './esteira-conversa.mjs';
// Título, repo, conta e motivo (que pode ter saída de comando) são texto de fora: entram sempre por textContent, nunca por innerHTML.
const COLUNAS = [
  { id: 'voce', nome: 'Com você', vazio: 'Nada esperando você.' },
  { id: 'trabalhando', nome: 'Trabalhando', vazio: 'Ninguém trabalhando agora.' },
  { id: 'fila', nome: 'Na fila', vazio: 'Fila vazia.' },
];
const COM_VOCE = ['spec-para-aprovar', 'travou', 'pr-pronta'];
const TRABALHANDO = ['grill', 'produto', 'fazendo'];
const FIM = ['feito', 'cancelado'];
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

// Cada card não terminado cai em exatamente uma coluna; estado desconhecido vai para a fila.
function colunaDoCard(c) {
  if (FIM.includes(c.estado)) return null;
  if (c.esperandoVoce === true || COM_VOCE.includes(c.estado)) return 'voce';
  if (TRABALHANDO.includes(c.estado)) return 'trabalhando';
  return 'fila';
}

// Linha de estado: { texto, tom, onda }
function estadoDoCard(c, coluna) {
  if (coluna === 'voce') {
    if (c.estado === 'travou') return { texto: 'Travou', tom: 'erro' };
    if (c.estado === 'pr-pronta') return { texto: 'Pronto para revisar', tom: 'ok' };
    if (c.estado === 'spec-para-aprovar') return { texto: 'Plano para aprovar', tom: 'aviso' };
    return { texto: 'Fez uma pergunta', tom: 'aviso' };
  }
  if (coluna === 'trabalhando') return { texto: c.etapa ? rotuloDaEtapa(c.etapa) : 'Trabalhando', tom: '', onda: true };
  const volta = c.retomarEm ? Date.parse(c.retomarEm) : NaN;
  if (Number.isFinite(volta) && volta > Date.now()) return { texto: `Volta às ${new Date(volta).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, tom: '' };
  return { texto: 'Esperando a vez', tom: '' };
}

let maxVoltas = 5;
const hrefDe = (c) => c.conversa ? `/conversa?${agente ? `agente=${encodeURIComponent(agente)}&` : ''}abrir=${encodeURIComponent(c.conversa)}` : '/conversa';
function quandoEl(c) { const q = el('span', 'quando', desde(c.atualizado)); q.dataset.t = String(c.atualizado ?? ''); return q; }

function cartao(c, coluna) {
  const a = el('a', 'card');
  a.dataset.estado = c.estado; a.dataset.numero = String(c.numero);
  a.href = hrefDe(c);
  const est = estadoDoCard(c, coluna);
  const linha = el('span', `estado${est.tom ? ` ${est.tom}` : ''}`);
  if (est.onda) linha.append(el('span', 'rec'));
  linha.append(el('span', 'estado-t', est.texto));
  a.append(linha, el('span', 'titulo', c.titulo ?? ''));
  if (c.estado === 'travou' && c.motivo) a.append(el('p', 'motivo', c.motivo));
  // Card sem repo espera a resposta da pergunta do repo, na conversa dele. O slug dono/repo só na dica.
  const onde = ondeDoCard(c), repo = el('span', onde.texto ? 'repo' : 'repo sem-repo', onde.texto ?? 'Onde: a escolher');
  if (onde.dica) repo.title = onde.dica;
  const rodape = el('span', 'rodape'), esq = el('span', 'esq');
  esq.append(repo);
  if (Number.isFinite(c.volta) && c.volta > 0) esq.append(el('span', 'volta', `volta ${c.volta} de ${maxVoltas}`));
  // O DeepSeek não usa conta: o card diz o modelo, nunca a conta pessoal.
  esq.append(el('span', 'conta', /^claude-code-/.test(c.modelo ?? '') ? c.modeloNome || 'DeepSeek' : c.conta || 'pessoal'));
  rodape.append(esq);
  if (desde(c.atualizado)) rodape.append(quandoEl(c));
  a.append(rodape);
  return a;
}

let cards = null; // o último quadro bom: uma releitura que falha não o apaga
let outros = null; // o que roda fora dos cards: { itens } ou { falhou: true }
let assinatura = '';

function desenhar() {
  const ver = $('mostrar-terminados').checked;
  const alvo = $('colunas');
  $('quadro-vazio').hidden = !(cards && cards.length === 0);
  const lista = cards ?? [];
  const nova = JSON.stringify([lista, ver, maxVoltas, outros]);
  // Dados iguais: não refaz a árvore (o foco e a rolagem ficam); só o "há 3 min" anda.
  if (nova === assinatura) { for (const q of document.querySelectorAll('.quando[data-t]')) q.textContent = desde(Number.isNaN(Number(q.dataset.t)) ? q.dataset.t : Number(q.dataset.t)); return; }
  assinatura = nova;
  const foco = document.activeElement?.closest?.('a.card, .terminados-lista a'), chaveFoco = foco ? `${foco.closest('.terminados-lista') ? 't' : 'c'}${foco.dataset.numero}` : null;
  alvo.replaceChildren();
  alvo.hidden = lista.length === 0;
  if (lista.length) {
    const porColuna = Object.fromEntries(COLUNAS.map((c) => [c.id, []]));
    for (const c of lista) { const k = colunaDoCard(c); if (k) porColuna[k].push(c); }
    const tudoVazio = COLUNAS.every((c) => porColuna[c.id].length === 0);
    alvo.dataset.tudoVazio = String(tudoVazio);
    for (const col of COLUNAS) {
      const itens = porColuna[col.id];
      const sec = el('section', 'coluna'); sec.dataset.coluna = col.id; sec.setAttribute('aria-label', col.nome);
      if (!itens.length) sec.dataset.vazia = 'true';
      const h = el('h2'); h.append(el('span', '', col.nome)); if (itens.length) h.append(el('span', 'n', String(itens.length)));
      sec.append(h);
      if (itens.length) for (const c of itens) sec.append(cartao(c, col.id)); else sec.append(el('p', 'vazio', col.vazio));
      alvo.append(sec);
    }
  }
  const fim = lista.filter((c) => FIM.includes(c.estado)), sec = $('terminados'), ul = $('terminados-itens'); ul.replaceChildren();
  sec.hidden = !(ver && lista.length);
  if (ver) {
    for (const c of fim) {
      const li = el('li'), a = el('a', 'linha-fim'); a.href = hrefDe(c); a.dataset.numero = String(c.numero); a.dataset.estado = c.estado;
      a.append(el('span', 'titulo', c.titulo ?? ''), el('span', 'fim-estado', ESTADO_FIM[c.estado]), quandoEl(c));
      li.append(a); ul.append(li);
    }
    if (!fim.length) { const li = el('li', 'vazio', 'Nenhum card terminado.'); ul.append(li); }
  }
  desenharOutros();
  if (chaveFoco) {
    const [t, n] = [chaveFoco[0], chaveFoco.slice(1)];
    document.querySelector(t === 't' ? `.terminados-lista a[data-numero="${CSS.escape(n)}"]` : `#colunas a.card[data-numero="${CSS.escape(n)}"]`)?.focus({ preventScroll: true });
  }
}

function desenharOutros() {
  const p = $('vps-linha');
  if (!outros || (!outros.falhou && !outros.itens.length)) { p.hidden = true; p.textContent = ''; return; }
  p.hidden = false;
  p.textContent = outros.falhou ? 'Não deu para ler o que está rodando.' : `Também rodando: ${outros.itens.map((i) => `${i.titulo}${i.desde ? ` (${i.desde})` : ''}`).join(', ')}`;
}

function lerOutros(v) {
  if (!v) return { falhou: true };
  // Conversa de card já aparece como card; aqui só o que não tem card.
  const itens = [...(v.conversas ?? []).filter((c) => c.card === undefined).map((c) => ({ titulo: (c.texto || 'Conversa').slice(0, 60), desde: desde(c.desde) })),
    ...(v.rotinas ?? []).map((r) => ({ titulo: `Rotina ${r.cron ?? r.sessao ?? ''}`.trim(), desde: desde(r.criada) }))];
  return { itens };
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
    outros = lerOutros(v);
    $('quadro-erro').hidden = true;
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
    $('quadro-voltar').href = `/conversa?agente=${encodeURIComponent(agente)}`; $('quadro-voltar').hidden = false;
    try {
      const a = (await pegar(`/api/agentes?id=${encodeURIComponent(agente)}`)).agentes?.[0];
      if (a?.nome) $('quadro-agente').textContent = a.nome;
      const v = a?.esteira?.freios?.voltas; if (Number.isInteger(v) && v > 0) maxVoltas = v;
    } catch { /* o quadro vale sem o nome e com as 5 voltas do padrão */ }
  }
  await ler(); agendar();
})();
