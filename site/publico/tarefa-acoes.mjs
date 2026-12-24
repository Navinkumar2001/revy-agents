// O que o quadro por agente e o popup da tarefa têm em comum: montar elemento, ícone, ler e mandar ao servidor, e o menu "…" da tarefa.
// Todo texto entra por textContent: o que vem de card, arquivo ou modelo nunca é lido como HTML.
import { tx } from './idioma.mjs';
import { semJson } from './resposta.mjs';
import { csrfDaRede } from './pegar-rapido.mjs';
import { NIVEIS_TELA } from './esteira-conversa.mjs';
import { nomeDoLogin, usoDaConta } from './claude-code.mjs';
import { ajustarAvatares } from './personagens.mjs';
import { classeDoPapel, rostoDoPapel } from './time-do-dev.mjs';
import { FECHADAS, colunaDaTarefa, lugarNaFila } from './tarefa-forma.mjs';

// el('button', { class, on: { click }, 'aria-label': … }, …filhos). Filho nulo ou falso não entra; texto vira nó de texto.
export function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (k === 'on') for (const [evento, fazer] of Object.entries(v)) e.addEventListener(evento, fazer);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...filhos.flat(Infinity).filter((f) => f !== null && f !== undefined && f !== false && f !== ''));
  if (tag === 'button' && !e.hasAttribute('type')) e.type = 'button';
  return e;
}
const TRACOS = {
  pontos: '<circle cx="5" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="19" cy="12" r=".9"/>', fecha: '<path d="M6 6l12 12M18 6 6 18"/>',
  lado: '<path d="m9 5 7 7-7 7"/>', baixo: '<path d="m6 9 6 6 6-6"/>', sobe: '<path d="M12 19V5M6 11l6-6 6 6"/>', desce: '<path d="M12 5v14M6 13l6 6 6-6"/>', topo: '<path d="M5 4h14M12 20V8M6 14l6-6 6 6"/>',
  ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', fala: '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5Z"/>',
  pausa: '<path d="M9 5v14M15 5v14"/>', ajuste: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', abre: '<path d="M7 17 17 7M9 7h8v8"/>',
  lixo: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/>', pr: '<circle cx="7" cy="6" r="2.2"/><circle cx="7" cy="18" r="2.2"/><circle cx="17" cy="18" r="2.2"/><path d="M7 8.2v7.6M17 15.8V10a3 3 0 0 0-3-3h-2.5M13.5 4.5 11 7l2.5 2.5"/>',
  esforco: '<path d="M4 18a8 8 0 1 1 16 0M12 18l4-6"/>',
  conta: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
};
const GITHUB = '<path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/>';
const deHtml = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
// Só desenhos deste arquivo.
export const icone = (nome) => (nome === 'github' ? deHtml(`<svg class="tf-gh" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${GITHUB}</svg>`)
  : deHtml(`<svg class="tf-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${TRACOS[nome]}</svg>`));
export function rosto(papel, tamanho) { const r = deHtml(rostoDoPapel(papel, tamanho)); if (!r) return null; r.classList.add(classeDoPapel(papel)); r.classList.add('tf-rosto'); const caixa = el('span', {}, r); ajustarAvatares(caixa); return r; }

// ---- Servidor ----
const falha = (mensagem, extra) => Object.assign(new Error(mensagem), extra);
async function resposta(chamada) {
  let r;
  try { r = await chamada; } catch { throw falha(tx('Sem conexão com o painel.'), { semRede: true }); }
  if (r.status === 401) { location.assign('/entrar'); throw falha(tx('Sessão encerrada.'), { status: 401 }); }
  const corpo = await r.json().catch(() => null);
  if (!r.ok || !corpo) throw falha(typeof corpo?.erro === 'string' ? corpo.erro : corpo ? tx`O painel respondeu ${r.status}.` : semJson(r.status), { status: r.status, codigo: corpo?.codigo });
  return corpo;
}
export const ler = (url) => resposta(fetch(url, { cache: 'no-store' }));
/** POST em /api/esteira/<rota>. O painel que reiniciou recusa o csrf antigo: pega o novo e tenta uma vez. */
export async function mandar(rota, corpo) {
  const ir = async (o) => { const csrf = await csrfDaRede(o).catch(() => { throw falha(tx('Sem conexão com o painel.'), { semRede: true }); });
    return resposta(fetch(`/api/esteira/${rota}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf ?? '' }, body: JSON.stringify(corpo) })); };
  let r;
  try { r = await ir(); } catch (e) { if (e.codigo !== 'csrf') throw e; r = await ir({ renovar: true }); }
  document.dispatchEvent(new Event('painel-sino')); // o que esperava você já não espera: o sino relê
  return r;
}

// ---- Endereços ----
const enderecoDe = (agente, conversa) => `/conversa?${agente ? `agente=${encodeURIComponent(agente)}&` : ''}abrir=${encodeURIComponent(conversa)}`;
export const conversaDaTarefa = (c) => (c.conversa ? enderecoDe(c.agente, c.conversa) : null);
// O chat de onde ela veio, já com a próxima mensagem ligada a ela (`tarefa`: chat-tarefas.mjs, `abrirCom`).
export const chatDaTarefa = (c) => (c.origem ? `${enderecoDe(c.agente, c.origem)}&tarefa=${c.numero}` : null);

// ---- Estilo ----
// O do popup e do menu: entra quando o primeiro dos dois é preciso (o chat não o carrega de saída).
let estilo = null;
export function cssDaTarefa() {
  if (typeof document === 'undefined') return Promise.resolve();
  if (estilo) return estilo;
  const jaTem = [...document.querySelectorAll('link[rel=stylesheet]')].find((l) => new URL(l.href).pathname === '/tarefa-popup.css');
  const link = jaTem ?? el('link', { rel: 'stylesheet', href: '/tarefa-popup.css' });
  if (!jaTem) document.head.append(link);
  return (estilo = link.sheet ? Promise.resolve() : new Promise((ok) => { link.addEventListener('load', ok); link.addEventListener('error', ok); }));
}

// ---- Menu ----
let aberto = null; // { menu, botao, fora }
export function fecharMenu(focar = false) {
  if (!aberto) return false;
  const { menu, botao, solta } = aberto; aberto = null;
  solta(); menu.remove(); botao.setAttribute('aria-expanded', 'false');
  if (focar) botao.focus();
  return true;
}
export const menuAbertoEm = () => aberto?.botao ?? null;
// `inicio`: alinhado à esquerda do botão (o botão de um aviso); sem ele, à direita (o "…"). Nunca sai da conversa nem da tela.
function posicionar(menu, botao, inicio = false) {
  const b = botao.getBoundingClientRect(), m = menu.getBoundingClientRect(), folga = 8;
  const area = inicio ? botao.closest('#conversa, dialog')?.getBoundingClientRect() : null;
  const de = Math.max(folga, area ? area.left + folga : 0), ate = Math.min(innerWidth, area?.right ?? innerWidth) - folga;
  const x = Math.max(de, Math.min(inicio ? b.left : b.right - m.width, ate - m.width));
  const cabe = b.bottom + 6 + m.height <= innerHeight - folga;
  menu.style.left = `${x}px`;
  menu.style.top = `${Math.max(folga, cabe ? b.bottom + 6 : Math.min(b.top - 6 - m.height, innerHeight - m.height - folga))}px`;
}
/**
 * `itens`: [{ texto, nota, icone, marcado, mau, href, fora, confirmar, fazer, itens }]. `confirmar`: o segundo toque é que faz. `itens`: abre outra lista
 * no lugar desta (ou função que a lê na hora). `titulo`: uma linha em cima, só para ler.
 */
export function abrirMenu(botao, itens, { titulo = '', abre = null, inicio = false } = {}) {
  if (aberto?.botao === botao) { fecharMenu(true); return; }
  fecharMenu();
  const menu = el('div', { class: 'tf-menu', role: 'menu', popover: 'manual', 'aria-label': botao.getAttribute('aria-label') ?? botao.textContent });
  const pintar = (lista, nome) => {
    menu.replaceChildren(...(nome ? [el('p', { class: 'tf-menu-titulo' }, nome)] : []), ...lista.map((i) => {
      const dentro = [i.icone && icone(i.icone), el('span', {}, el('b', {}, i.texto), i.nota && el('small', {}, i.nota)), i.marcado && icone('ok')];
      const base = { class: i.mau ? 'mau' : null, role: i.marcado === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': i.marcado === undefined ? null : String(Boolean(i.marcado)), tabindex: '-1' };
      if (i.href) return el('a', { ...base, href: i.href, ...(i.fora && { target: '_blank', rel: 'noopener noreferrer' }), on: { click: () => fecharMenu() } }, dentro);
      let armado = false;
      const b = el('button', { ...base, on: { click: () => {
        if (i.itens) { abrirLista(i); return; }
        if (i.confirmar && !armado) { armado = true; b.classList.add('certo'); b.querySelector('b').textContent = i.confirmar; return; }
        fecharMenu(true); i.fazer();
      } } }, dentro);
      return b;
    }));
  };
  const foco = (x) => x?.focus({ preventScroll: true });
  const mostrar = (lista, nome) => { pintar(lista, nome); posicionar(menu, botao, inicio); foco(menu.querySelector('[aria-checked=true]') ?? menu.querySelector('[role^=menuitem]')); };
  // A lista que vem do servidor: o menu mostra que está lendo, e a resposta só entra se ele ainda estiver aberto.
  const abrirLista = async (i) => {
    if (typeof i.itens !== 'function') { mostrar(i.itens, i.titulo); return; }
    mostrar([{ texto: i.lendo, fazer: () => {} }], i.titulo);
    const lista = await i.itens();
    if (aberto?.menu === menu) mostrar(lista, i.titulo);
  };
  const teclas = (e) => {
    if (!menu.contains(e.target) && e.key !== 'Escape') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fecharMenu(true); return; }
    if (e.key === 'Tab') { e.preventDefault(); fecharMenu(true); return; }
    const lista = [...menu.querySelectorAll('[role^=menuitem]')], n = lista.indexOf(document.activeElement);
    const vai = { ArrowDown: n + 1, ArrowUp: n - 1, Home: 0, End: lista.length - 1 }[e.key];
    if (vai === undefined) return;
    e.preventDefault(); foco(lista[(vai + lista.length) % lista.length]);
  };
  const fora = (e) => { if (!menu.contains(e.target) && !botao.contains(e.target)) fecharMenu(); };
  const some = () => fecharMenu();
  document.addEventListener('keydown', teclas, true); document.addEventListener('pointerdown', fora, true); addEventListener('resize', some);
  aberto = { menu, botao, solta: () => { document.removeEventListener('keydown', teclas, true); document.removeEventListener('pointerdown', fora, true); removeEventListener('resize', some); } };
  pintar(itens, titulo);
  (botao.closest('dialog') ?? document.body).append(menu); menu.showPopover?.();
  botao.setAttribute('aria-expanded', 'true');
  posicionar(menu, botao, inicio); foco(menu.querySelector('[aria-checked=true]') ?? menu.querySelector('[role^=menuitem]'));
  if (abre) abrirLista(abre);
}

// As contas do Claude para uma tarefa, com o uso guardado de cada uma (GET /api/esteira/contas), como o seletor do chat.
async function itensDeConta(c, agir) {
  let r;
  try { r = await ler(`/api/esteira/contas?numero=${encodeURIComponent(c.numero)}`); }
  catch (e) { return [{ texto: e.message, fazer: () => {} }]; }
  const uso = (rotulo, pct) => (pct === null ? tx`${rotulo} sem leitura` : tx`${rotulo} ${pct}% usado`);
  return r.contas.map((conta) => {
    const u = usoDaConta(conta);
    const nota = conta.estado === 'expirou' ? tx('Login expirou') : [uso(tx('5 horas'), u.cincoHoras), uso(tx('semana'), u.semana)].join(', ');
    return { texto: nomeDoLogin(conta.nome), nota, marcado: conta.nome === r.atual, fazer: () => conta.nome !== r.atual && agir('conta', { conta: conta.nome }) };
  });
}
const trocaDeConta = (c, agir) => ({ texto: tx('Trocar a conta'), icone: 'conta', titulo: tx('Trocar a conta'), lendo: tx('Lendo o uso…'), itens: () => itensDeConta(c, agir) });
/** O botão do aviso de tarefa parada pela conta: abre a mesma lista do menu "…", direto. */
export async function abrirContas(botao, c, agir) {
  if (menuAbertoEm() === botao) { fecharMenu(true); return; }
  fecharMenu();
  await cssDaTarefa(); // antes de medir onde o menu cabe
  if (!botao.isConnected) return;
  abrirMenu(botao, [], { abre: trocaDeConta(c, agir), inicio: true });
}

export const itensDeModo = (c, agir) => NIVEIS_TELA.map((n) => ({ texto: n.rotulo, nota: n.frase, marcado: n.valor === c.modo?.nivel, fazer: () => n.valor !== c.modo?.nivel && agir('nivel', { nivel: n.valor }) }));
const ESFORCOS = { off: tx('sem raciocínio'), minimal: tx('mínimo'), low: tx('baixo'), medium: tx('médio'), high: tx('alto'), xhigh: tx('muito alto'), max: tx('máximo') };
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// O modelo e a conta da tarefa. O DeepSeek não usa conta: diz só o modelo.
export const quemRoda = (c) => [c.modeloNome, !/^claude-code-/.test(c.modelo ?? '') && c.conta ? tx`conta ${nomeDoLogin(c.conta)}` : ''].filter(Boolean).join(', ');

/**
 * O menu "…" de uma tarefa. `agir(rota, corpo)`: manda com o número dela. `fila`: os números da fila, em ordem (só o quadro sabe). `falar`: { href } ou
 * { fazer }, ou null quando a tarefa não veio de um chat.
 */
export function itensDaTarefa(c, { agir, fila = null, falar = null }) {
  const viva = !FECHADAS.includes(c.estado), naFila = colunaDaTarefa(c) === 'fila' && c.estado === 'na-fila', numeros = fila ?? [c.numero];
  const mover = (texto, icone, lugar) => lugar && { texto, icone, fazer: () => agir('ordem', { lugar }) };
  const lugar = (para) => lugarNaFila(numeros, c.numero, para);
  return [
    falar && { texto: tx('Falar no chat'), icone: 'fala', ...falar },
    naFila && mover(tx('Passar na frente'), 'topo', fila ? lugar('primeira') : 'primeira'),
    naFila && numeros.indexOf(c.numero) > 1 && mover(tx('Subir na fila'), 'sobe', lugar('sobe')),
    naFila && mover(tx('Descer na fila'), 'desce', lugar('desce')),
    viva && c.podeParar && c.estado !== 'travou' && { texto: tx('Pausar'), icone: 'pausa', fazer: () => agir('parar') },
    c.podeTrocarNivel && c.modo && { texto: tx('Trocar o modo'), icone: 'ajuste', itens: itensDeModo(c, agir) },
    c.podeTrocarEsforco && c.esforcos?.length > 1 && { texto: tx('Trocar o esforço'), icone: 'esforco', titulo: quemRoda(c),
      itens: c.esforcos.map((e) => ({ texto: maiuscula(ESFORCOS[e] ?? e), marcado: e === c.esforco, fazer: () => e !== c.esforco && agir('esforco', { esforco: e }) })) },
    c.podeTrocarConta && trocaDeConta(c, agir),
    c.conversa && { texto: tx('Abrir a conversa da tarefa'), icone: 'abre', href: conversaDaTarefa(c) },
    viva && { texto: tx('Cancelar'), icone: 'lixo', mau: true, confirmar: tx('Confirmar: cancelar a tarefa?'), fazer: () => agir('cancelar') },
  ].filter(Boolean);
}
