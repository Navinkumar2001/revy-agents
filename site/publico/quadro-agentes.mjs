// O quadro por agente: as tarefas do Desenvolvedor com o chat ligado (esteira.chat), uma coluna por papel. Sem o chat, a página é quadro.html.
// Clicar numa tarefa abre o popup dela (tarefa-popup.mjs); `?tarefa=N` abre a página já com ele. As colunas ficam no lugar e só o cartão que
// mudou é trocado, então a releitura de 10 s não tira o foco nem a rolagem.
import { tx, txPergunta } from './idioma.mjs';
import { ondeDoCard, respostasEmOrdem } from './esteira-conversa.mjs';
import { pegarRapido } from './pegar-rapido.mjs';
import { mostrarAviso } from './toast.mjs';
import { abrirContas, abrirMenu, chatDaTarefa, el, icone, itensDaTarefa, mandar, menuAbertoEm, rosto } from './tarefa-acoes.mjs';
import { COLUNAS, colunaDaTarefa, desdeQuando, faixaDeTempo, fraseDaTarefa, lugarNaFila, nomeDoPapel, papeisDaTarefa, perguntaCurta, prDaTarefa } from './tarefa-forma.mjs';
import { classeDoPapel } from './time-do-dev.mjs';
import { abrirTarefa } from './tarefa-popup.mjs';

const PERIODO = 10_000;
const DUAS_ABERTAS = 1580; // com menos largura de quadro, abrir a Fila recolhe o Pronto, e o contrário
const $ = (id) => document.getElementById(id);
const busca = new URLSearchParams(location.search), agente = busca.get('agente') || '';

let cards = null; // o último quadro bom: uma releitura que falha não o apaga
let outros = null;
const abertas = new Set(); // fila e pronto começam recolhidas a cada visita
let vistas = null; // numero → coluna no último desenho: quem mudou de coluna se destaca um instante
let puxada = null; // o número da tarefa que está sendo arrastada
const enviando = new Set();
const atual = (numero) => cards?.find((c) => c.numero === numero);
const naFila = () => (cards ?? []).filter((c) => c.estado === 'na-fila' && colunaDaTarefa(c) === 'fila').sort((a, b) => a.lugar - b.lugar || a.numero - b.numero);

// ---- Cartão ----
function acoesDoCartao(c) {
  const parado = enviando.has(c.numero), n = c.numero;
  const botao = (texto, fazer, cheio, k = texto) => el('button', { class: `qa-bt${cheio ? ' cheio' : ''}`, disabled: parado, 'data-k': `${k}-${n}`, on: { click: fazer } }, texto);
  const abre = (texto, aba, cheio = false) => botao(texto, () => abrir(n, aba), cheio);
  const curta = perguntaCurta(c.acao), pr = prDaTarefa(c.pr);
  switch (c.acao?.tipo) {
    case 'responder': return curta ? curta.opcoes.map((o) => botao(o.rotulo, () => agir(n, 'responder', { id: c.acao.pergunta.id, respostas: respostasEmOrdem(c.acao.pergunta.perguntas, [o.valor]) }), false, `op-${c.acao.pergunta.id}-${o.valor}`)) : [abre(tx('Responder'), 'duvida', true)];
    case 'aprovar': return [abre(tx('Ver o plano'), 'plano', true)]; // o sim fica no popup, ao lado do plano inteiro
    case 'decidir': case 'comentario': return [abre(tx('Decidir'), 'revisao', true)];
    case 'retomar': return [botao(tx('Retomar'), () => agir(n, 'retomar'), true)];
    case 'conferir': return [botao(tx('Conferido'), () => agir(n, 'conferido'), true)];
    case 'pr': return pr ? [el('a', { class: 'qa-bt cheio', href: pr.url, target: '_blank', rel: 'noopener noreferrer', 'data-k': `pr-${n}` }, tx('Abrir a PR'))] : [];
    default: return [];
  }
}
// Parada pela conta (limite ou login vencido): a troca, no próprio cartão.
function trocaNoCartao(c) {
  if (!c.contaParada || !c.podeTrocarConta) return null;
  const n = c.numero;
  return el('button', { class: `qa-bt${c.contaParada === 'login' ? '' : ' cheio'}`, disabled: enviando.has(n), 'data-k': `conta-${n}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', on: { click: (e) => { const t = atual(n); if (t) abrirContas(e.currentTarget, t, (rota, corpo) => agir(n, rota, corpo)); } } }, tx('Trocar a conta'));
}
// O que a tarefa diz de si no cartão. Na fila, de quem ela espera; pronta, desde quando e a PR; com você, a pergunta.
function dizer(c, coluna) {
  if (coluna === 'fila') {
    const antes = atual(c.esperandoCard);
    return antes ? tx`Depois de "${antes.titulo}"` : c.retomarEm || c.contaParada || c.estado !== 'na-fila' ? fraseDaTarefa(c) : '';
  }
  if (coluna === 'pronto') { const pr = prDaTarefa(c.pr); return [c.estado === 'cancelado' && tx('Cancelada'), desdeQuando(c.atualizado), pr && `PR #${pr.numero}`].filter(Boolean).join(' · '); }
  const pergunta = c.acao?.tipo === 'responder' ? c.acao.pergunta?.perguntas?.[0]?.question : null;
  return typeof pergunta === 'string' ? txPergunta(pergunta) : fraseDaTarefa(c);
}
function barra(pct) {
  const cheios = pct / 10;
  return el('div', { class: 'qa-barra', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': pct, 'aria-label': tx('Progresso') },
    Array.from({ length: 10 }, (_, i) => el('i', { class: i + 1 <= cheios ? 'feita' : i < cheios ? 'agora' : null })));
}
function cartao(c, coluna, chegou) {
  const papeis = papeisDaTarefa(c), quieta = coluna === 'fila' || coluna === 'pronto', onde = ondeDoCard(c), tempo = quieta || coluna === 'voce' ? '' : faixaDeTempo(c.tempo), frase = dizer(c, coluna), n = c.numero;
  // Revisão e Segurança andam juntas num cartão só, na coluna do Reviewer, e a frase do servidor diz as duas. Sozinha, a Segurança diz o nome.
  const nome = papeis.length === 1 && papeis[0] === 'seguranca' ? nomeDoPapel('seguranca') : '';
  const pct = c.progresso?.pct;
  return el('article', { class: ['qa-tc', classeDoPapel(papeis[0]), chegou && 'chega'].filter(Boolean).join(' '), 'data-n': n, 'data-estado': c.estado, draggable: coluna === 'fila' && c.estado === 'na-fila' ? 'true' : null },
    el('h3', {}, el('button', { 'data-k': `abre-${n}`, title: c.titulo ?? '', 'aria-haspopup': 'dialog', on: { click: () => abrir(n) } }, c.titulo ?? '')),
    el('button', { class: 'qa-pts', 'data-k': `menu-${n}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': tx`Opções de ${c.titulo ?? ''}`, on: { click: (e) => { const t = atual(n); if (t) abrirMenu(e.currentTarget, itensDaTarefa(t, { agir: (rota, corpo) => agir(n, rota, corpo), fila: naFila().map((x) => x.numero), falar: chatDaTarefa(t) && { href: chatDaTarefa(t) } })); } } }, icone('pontos')),
    el('p', { class: 'qa-repo', title: onde.dica || null }, onde.texto && icone('github'), el('span', {}, onde.texto ?? tx('Onde: a escolher'))),
    frase && el('p', { class: `qa-fr${quieta ? ' fraca' : ''}` }, papeis[0] && rosto(papeis[0], 28), el('span', {}, nome && el('b', {}, `${nome}: `), frase)),
    (coluna === 'voce' || trocaNoCartao(c)) && el('div', { class: 'qa-acoes' }, coluna === 'voce' && acoesDoCartao(c), trocaNoCartao(c)),
    !quieta && coluna !== 'voce' && Number.isFinite(pct) && barra(pct),
    tempo && el('span', { class: 'qa-meta' }, tempo));
}

// ---- Colunas ----
const partes = new Map(); // id → { sec, lista, n, botao }
function montar() {
  $('qa-colunas').append(...COLUNAS.map(({ id, nome, papel, dobra }) => {
    const n = el('em'), lista = el('div', { class: 'qa-lista', id: `qa-l-${id}` }), titulo = [papel && rosto(papel, 28), el('span', {}, nome), n];
    const botao = dobra && el('button', { class: 'qa-dobra', 'data-k': `col-${id}`, 'aria-controls': `qa-l-${id}`, on: { click: () => dobrar(id) } }, titulo, icone('lado'));
    const sec = el('section', { class: 'qa-col', 'data-coluna': id, 'aria-label': nome }, el('h2', {}, botao || titulo), lista);
    partes.set(id, { sec, lista, n, botao });
    return sec;
  }));
  for (const [id] of partes) mostrarDobra(id);
  for (const p of partes.values()) p.lista.append(el('div', { class: 'qa-osso', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')));
}
function mostrarDobra(id) {
  const { sec, lista, botao } = partes.get(id); if (!botao) return;
  const aberta = abertas.has(id);
  sec.classList.toggle('fechada', !aberta); lista.hidden = !aberta; $('qa-colunas').toggleAttribute(`data-${id}`, aberta);
  botao.setAttribute('aria-expanded', String(aberta)); botao.title = aberta ? tx('Recolher') : tx('Abrir');
}
function dobrar(id) {
  const abre = !abertas.has(id);
  if (abre && $('qa-colunas').clientWidth < DUAS_ABERTAS) abertas.clear();
  if (abre) abertas.add(id); else abertas.delete(id);
  mostrarDobra('fila'); mostrarDobra('pronto');
}

function desenhar() {
  if (!cards || puxada !== null || $('qa-colunas').contains(menuAbertoEm())) return;
  $('qa-vazio').hidden = cards.length > 0; $('qa-colunas').hidden = cards.length === 0;
  const por = Object.fromEntries(COLUNAS.map((c) => [c.id, []])), onde = new Map();
  for (const c of cards) { const k = colunaDaTarefa(c); por[k].push(c); onde.set(c.numero, k); }
  por.fila.sort((a, b) => a.lugar - b.lugar || a.numero - b.numero);
  const cancelada = (c) => c.estado === 'cancelado', prontas = por.pronto.filter((c) => !cancelada(c)).length;
  por.pronto.sort((a, b) => cancelada(a) - cancelada(b) || new Date(b.atualizado) - new Date(a.atualizado) || b.numero - a.numero);
  const foco = $('qa-colunas').contains(document.activeElement) ? document.activeElement : null, k = foco?.dataset.k;
  for (const [id, { sec, lista, n }] of partes) {
    const itens = por[id], velhos = new Map([...lista.children].map((x) => [Number(x.dataset.n), x])), topo = lista.scrollTop;
    const nos = itens.map((c) => { const novo = cartao(c, id, vistas !== null && vistas.get(c.numero) !== id), velho = velhos.get(c.numero); return velho?.isEqualNode(novo) ? velho : novo; });
    if (nos.length !== lista.children.length || nos.some((x, i) => x !== lista.children[i])) { lista.replaceChildren(...nos); lista.scrollTop = topo; }
    const quantas = id === 'pronto' ? prontas : itens.length;
    n.textContent = quantas ? String(quantas) : ''; sec.classList.toggle('vazia', !itens.length);
  }
  vistas = onde;
  if (foco && k && document.activeElement !== foco) focar(k); // trocado ou só mudado de lugar, ele perde o foco
  const andando = cards.filter((c) => !['fila', 'voce', 'pronto'].includes(onde.get(c.numero))).length;
  const resumo = [por.voce.length > 0 && el('b', {}, tx`${por.voce.length} esperando você`), andando > 0 && el('span', {}, tx`${andando} andando`), prontas > 0 && el('span', {}, prontas > 1 ? tx`${prontas} prontas` : tx`${prontas} pronta`)].filter(Boolean);
  $('qa-resumo').replaceChildren(...resumo);
}
const focar = (k) => $('qa-colunas').querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
$('qa-colunas').addEventListener('animationend', (e) => e.target.classList.remove('chega'));
// O cartão inteiro abre a tarefa; os botões dele continuam sendo deles, e selecionar um texto não abre.
$('qa-colunas').addEventListener('click', (e) => {
  const c = e.target.closest('.qa-tc');
  if (c && !e.target.closest('button,a') && !String(getSelection())) abrir(Number(c.dataset.n));
});

// ---- Arrastar na Fila (o mesmo que Subir, Descer e Passar na frente do menu) ----
const lista = () => partes.get('fila').lista;
$('qa-colunas').addEventListener('dragstart', (e) => {
  const c = e.target.closest?.('.qa-tc[draggable=true]'); if (!c) return;
  puxada = Number(c.dataset.n); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.querySelector('h3').textContent); c.classList.add('puxada');
});
$('qa-colunas').addEventListener('dragover', (e) => {
  if (puxada === null || !e.target.closest?.('[data-coluna=fila]')) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const minha = lista().querySelector('.puxada'), sobre = e.target.closest('.qa-tc[draggable=true]');
  if (!minha || !sobre || sobre === minha) return;
  const r = sobre.getBoundingClientRect(), depois = minha.compareDocumentPosition(sobre) & Node.DOCUMENT_POSITION_FOLLOWING, emColunas = getComputedStyle(lista()).display === 'grid';
  const passou = emColunas ? true : depois ? e.clientY > r.top + r.height * .45 : e.clientY < r.top + r.height * .55;
  if (passou) sobre[depois ? 'after' : 'before'](minha);
});
let soltou = false;
$('qa-colunas').addEventListener('drop', (e) => { if (puxada !== null) { e.preventDefault(); soltou = Boolean(e.target.closest?.('[data-coluna=fila]')); } });
$('qa-colunas').addEventListener('dragend', () => {
  const n = puxada, minha = lista().querySelector('.puxada'); if (n === null) return;
  minha?.classList.remove('puxada');
  let vizinha = minha?.nextElementSibling; while (vizinha && vizinha.getAttribute('draggable') !== 'true') vizinha = vizinha.nextElementSibling;
  const numeros = naFila().map((c) => c.numero), primeira = numeros.find((x) => x !== n);
  const lugar = soltou ? lugarNaFila(numeros, n, vizinha ? Number(vizinha.dataset.n) : null) : null;
  puxada = null; soltou = false;
  if (lugar) agir(n, 'ordem', { lugar: lugar.antesDe === primeira ? 'primeira' : lugar }); else desenhar();
});

// ---- Agir e abrir ----
async function agir(numero, rota, corpo = {}) {
  if (enviando.has(numero)) return;
  enviando.add(numero); if (rota !== 'ordem') desenhar();
  try { const r = await mandar(rota, { numero, ...corpo }); if (typeof r?.aviso === 'string') mostrarAviso(r.aviso, { ms: 6000 }); }
  catch (e) { mostrarAviso(e.message, { ms: 6000 }); }
  enviando.delete(numero);
  await reler();
}
const noEndereco = (numero) => { const u = new URL(location.href); if (numero) u.searchParams.set('tarefa', numero); else u.searchParams.delete('tarefa'); history.replaceState(history.state, '', u); };
function abrir(numero, aba = null) {
  noEndereco(numero);
  // O cartão pode ter mudado de coluna, ou ido para uma recolhida, com o popup aberto.
  const volta = () => { const b = $('qa-colunas').querySelector(`[data-k="abre-${numero}"]`), col = atual(numero) && colunaDaTarefa(atual(numero)); return b?.checkVisibility() ? b : $('qa-colunas').querySelector(`[data-k="col-${col}"]`) ?? $('qa-colunas'); };
  return abrirTarefa(numero, { aba, cartao: atual(numero) ?? null, volta, aoMudar: reler, aoFechar: () => { noEndereco(null); reler(); } });
}

// ---- Ler ----
function lerOutros(v) {
  if (!v) return null;
  // Conversa de tarefa já aparece como cartão; aqui só o que não tem um.
  return [...(v.conversas ?? []).filter((c) => c.card === undefined).map((c) => ({ titulo: (c.texto || tx('Conversa')).slice(0, 60), desde: desdeQuando(c.desde) })),
    ...(v.rotinas ?? []).map((r) => ({ titulo: tx`Rotina ${r.cron ?? r.sessao ?? ''}`.trim(), desde: desdeQuando(r.criada) }))];
}
function desenharOutros() {
  const p = $('qa-rodando'); if (!cards) return;
  p.hidden = Array.isArray(outros) && !outros.length;
  p.textContent = outros === null ? tx('Não deu para ler o que está rodando.') : tx`Também rodando: ${outros.map((i) => `${i.titulo}${i.desde ? ` (${i.desde})` : ''}`).join(', ')}`;
}
async function resposta(r) {
  if (r.status === 401) { location.assign('/entrar'); throw new Error(tx('Sessão encerrada.')); }
  if (r.status === 404) throw new Error(tx('O Desenvolvedor está desligado neste painel.'));
  if (!r.ok) throw new Error(tx`O painel respondeu ${r.status}.`);
  return r.json();
}
const pegar = async (url, aoAtualizar) => resposta(await (aoAtualizar ? pegarRapido(url, (r) => resposta(r).then(aoAtualizar, () => {})) : fetch(url, { cache: 'no-store' })).catch(() => { throw new Error(tx('Sem conexão com o painel.')); }));

let vez = 0;
// `guardado`: a primeira leitura abre do que o navegador guardou e o quadro da rede redesenha por trás. "Também rodando" lê os processos da
// máquina, demora mais e entra depois, na linha dela. Só a leitura mais nova pinta: uma ação relê por cima da que estava no ar.
async function ler(guardado = false) {
  const minha = ++vez, comCards = (d) => { if (minha !== vez) return; cards = Array.isArray(d.cards) ? d.cards : []; $('qa-erro').hidden = true; $('qa-status').textContent = ''; $('qa').removeAttribute('aria-busy'); desenhar(); desenharOutros(); };
  const comOutros = (d) => { if (minha !== vez) return; outros = lerOutros(d); desenharOutros(); };
  const lendoOutros = pegar('/api/esteira/vps', guardado && comOutros).catch(() => null).then(comOutros);
  try { comCards(await pegar(`/api/esteira/cards${agente ? `?agente=${encodeURIComponent(agente)}` : ''}`, guardado && comCards)); } catch (e) {
    if (minha !== vez) return;
    $('qa-erro-texto').textContent = e.message; $('qa-erro').hidden = false; $('qa').removeAttribute('aria-busy');
    $('qa-status').textContent = tx('Não deu para ler o quadro.'); $('qa-colunas').hidden = !cards?.length;
    return;
  }
  await lendoOutros;
}
let relogio = null;
const parar = () => { clearTimeout(relogio); relogio = null; };
function agendar() { parar(); if (!document.hidden) relogio = setTimeout(reler, PERIODO); }
async function reler() { parar(); await ler(); agendar(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) parar(); else reler(); });
addEventListener('pagehide', parar);
addEventListener('pageshow', (e) => { if (e.persisted && !document.hidden) reler(); });
$('qa-tentar').addEventListener('click', reler);

montar();
$('qa-voltar').href = `/conversa?agente=${encodeURIComponent(agente)}`;
const comNome = (d) => { const nome = d.agentes?.[0]?.nome; if (nome) { document.title = tx`Quadro · ${nome}`; $('qa-agente').textContent = nome; $('qa-agente').title = nome; } };
pegar(`/api/agentes?id=${encodeURIComponent(agente)}`, comNome).then(comNome).catch(() => { /* o quadro vale sem o nome */ });
const pedida = busca.get('tarefa');
if (/^[1-9]\d{0,8}$/.test(pedida ?? '')) abrir(Number(pedida));
ler(true).then(agendar);
