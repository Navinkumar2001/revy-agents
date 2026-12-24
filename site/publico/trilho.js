// A barra lateral (trilho.html): a pessoa no pé (foto ou inicial, nome, papel, o botão de tema) e o menu com as telas fora da barra;
// recolher e reabrir a barra (PC), a gaveta (celular), Nova conversa e Ctrl K; o grupo Agentes, com as conversas do aberto.
import { tx } from './idioma.mjs';
import { agentesDaBarra, esperandoPorAgente, trabalhandoPorAgente } from '/barra-lista.mjs';
import { PERSONAGENS } from '/personagens.mjs';
import { pegarRapido, registrarServiceWorker } from '/pegar-rapido.mjs';
import { guardarTrilho } from '/trilho-guardado.mjs';
import { esquecer, lerJunto } from '/leitura-junta.mjs';
import { ligarPilula } from '/pilula-atualizacao.mjs';
import { definirTecnico } from '/preferencias.mjs';
const botao = document.getElementById('eu-botao'), menu = document.getElementById('eu-menu');
const PAPEL = { dono: tx('Dono'), colaborador: tx('Colaborador') };

export function pintarAvatar(perfil, versao = '') {
  for (const av of document.querySelectorAll('.eu-av')) {
    // O anel na cor do personagem que a pessoa escolheu no Meu perfil (.tom-<personagem> em casca.css).
    av.classList.remove(...PERSONAGENS.map(p => 'tom-' + p));
    av.classList.add('tom-' + (PERSONAGENS.includes(perfil.companheiro) ? perfil.companheiro : 'revy'));
    if (perfil.foto) {
      const img = document.createElement('img');
      img.src = `/api/perfil/foto?pessoa=${encodeURIComponent(perfil.id)}${versao ? '&v=' + versao : ''}`; img.alt = '';
      av.replaceChildren(img);
    } else av.replaceChildren(document.createTextNode([...perfil.nome][0]?.toUpperCase() ?? '?'));
  }
  document.getElementById('eu-nome').textContent = perfil.nome.split(' ')[0];
  const papel = PAPEL[perfil.papel] ?? '';
  document.getElementById('eu-papel').textContent = papel;
  botao.setAttribute('aria-label', tx`${perfil.nome}: abrir menu`);
  guardarTrilho({ avatar: document.querySelector('.eu-av')?.innerHTML ?? '', tom: PERSONAGENS.includes(perfil.companheiro) ? perfil.companheiro : 'revy', nome: document.getElementById('eu-nome').textContent, papel });
}

function abrir(aberto, foco) {
  menu.hidden = !aberto; botao.setAttribute('aria-expanded', String(aberto));
  if (aberto && foco) menu.querySelector('[role=menuitem]')?.focus();
  if (!aberto && foco) botao.focus();
}
if (botao && menu) {
  // Os itens com atributo de visibilidade (data-dono...) ficam numa linha só no HTML, que o servidor edita; o papel entra aqui.
  for (const el of menu.querySelectorAll('a:not([role]),button:not([role])')) el.setAttribute('role', 'menuitem');
  menu.addEventListener('click', e => { if (e.target.closest('a')) abrir(false, false); });
  botao.addEventListener('click', () => abrir(menu.hidden, false));
  botao.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir(true, true); } });
  menu.addEventListener('keydown', e => {
    const itens = [...menu.querySelectorAll('[role=menuitem]')], i = itens.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); itens[(i + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % itens.length].focus(); }
    else if (e.key === 'Tab') abrir(false, false);
  });
  document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target) && !botao.contains(e.target)) abrir(false, false); });
  // Esc fecha o menu de onde estiver o foco (no botão, depois de abrir com o mouse, ou dentro do menu) e o devolve ao botão.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { e.preventDefault(); abrir(false, true); } });
  // Do guardado, o avatar (e a foto, que depende do id) sai na hora; o perfil novo repinta se mudou.
  const pintar = r => (r.ok ? r.json() : null).then(p => { if (p) { pintarAvatar(p); if (typeof p.tecnico === 'boolean') definirTecnico(p.tecnico); } }).catch(() => {});
  pegarRapido('/api/perfil', pintar).then(pintar).catch(() => {});
}

// Recolher vale para todas as páginas: fica no navegador e o tema.js a aplica antes da primeira pintura. Recolhida, no
// computador, a barra vira a faixa de ícones e o mesmo botão do topo a abre de novo. No celular a barra é gaveta: o
// botão do canto a abre, e o fundo, o X e o Esc fecham, sem guardar nada.
const raiz = document.documentElement, MOVEL = matchMedia('(max-width:760px)');
const abrirBarra = document.getElementById('sb-abrir'), recolherBarra = document.getElementById('sb-recolher');
function pintarRecolher() {
  const fechada = raiz.classList.contains('sb-fechada'), rotulo = fechada ? tx('Abrir a barra') : tx('Recolher a barra');
  recolherBarra.setAttribute('aria-expanded', String(!fechada));
  recolherBarra.setAttribute('aria-label', rotulo); recolherBarra.title = rotulo;
}
function recolher(fechada) {
  raiz.classList.toggle('sb-fechada', fechada);
  try { localStorage.setItem('revy-barra', fechada ? 'fechada' : 'aberta'); } catch { /* vale só nesta página */ }
  pintarRecolher();
}
function gaveta(aberta, { foco = true } = {}) {
  if (!aberta && !raiz.classList.contains('sb-gaveta')) return;
  raiz.classList.toggle('sb-gaveta', aberta);
  abrirBarra.setAttribute('aria-expanded', String(aberta));
  if (foco) (aberta ? document.getElementById('sb-nova') : abrirBarra).focus();
}
// Nova conversa: a página da Conversa atende o evento (conversa nova com o agente aberto); fora dela, o chat da Revy em conversa nova.
function novaConversa() {
  gaveta(false, { foco: false });
  if (!document.dispatchEvent(new Event('revy-nova', { cancelable: true }))) return;
  location.href = '/conversa?nova=1';
}
if (abrirBarra && recolherBarra) {
  abrirBarra.setAttribute('aria-expanded', 'false');
  pintarRecolher();
  recolherBarra.addEventListener('click', () => recolher(!raiz.classList.contains('sb-fechada')));
  abrirBarra.addEventListener('click', () => gaveta(true));
  document.getElementById('sb-fechar').addEventListener('click', () => gaveta(false));
  document.getElementById('sb-fundo').addEventListener('click', () => gaveta(false));
  document.getElementById('sb-nova').addEventListener('click', novaConversa);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); novaConversa(); }
    else if (e.key === 'Escape' && menu?.hidden !== false) gaveta(false);
  });
  MOVEL.addEventListener('change', () => gaveta(false, { foco: false }));
}

// Grupo Agentes: a lista da Equipe (só o dono lê /api/agentes; os outros veem só a Revy), com o sinal de cada um. A página
// da Conversa diz qual agente está aberto e entrega a lista de conversas dele (mostrarConversas), que mora embaixo dele.
// Fora da Conversa nenhum agente fica aberto (o quadro por agente só acende o dele). A primeira pintura vem do guardado (trilho-cedo.js), sem agente aberto.
const listaAgentes = document.getElementById('sb-lista');
const SO_REVY = [{ id: 'revy', nome: tx('Revy'), personagem: 'revy' }];
const lidos = { agentes: null, esperando: {}, trabalhando: new Set() };
let aberta = null, caraDosAgentes = '';
// Clicar no agente aberto recolhe ou mostra as conversas dele; a escolha vale para os outros agentes e fica guardada.
const CHAVE_RECOLHIDA = 'sb-convs-recolhida';
let recolhida = (() => { try { return localStorage.getItem(CHAVE_RECOLHIDA) === '1'; } catch { return false; } })();
function agenteNaBarra({ agente: a, sinal }) {
  const li = document.createElement('li'), link = document.createElement('a'), av = document.createElement('span'), img = document.createElement('img');
  const p = PERSONAGENS.includes(a.personagem) ? a.personagem : 'revy', nome = String(a.nome ?? a.id);
  li.className = `sb-ag cor-${p}`; li.dataset.id = a.id;
  link.className = 'sb-ag-link'; link.href = a.id === 'revy' ? '/conversa' : `/conversa?agente=${encodeURIComponent(a.id)}`;
  av.className = 'sb-av'; av.setAttribute('aria-hidden', 'true'); img.src = `/personagens/${p}-rosto.png`; img.alt = ''; av.append(img);
  const n = document.createElement('span'); n.className = 'sb-ag-nome'; n.textContent = nome;
  link.append(av, n);
  // "Age sozinho" ligado: o triângulo pequeno ao lado do nome.
  const so = a.autonomia === 'sozinho';
  if (so) {
    const t = document.createElement('span'); t.className = 'sb-so'; t.setAttribute('aria-hidden', 'true');
    t.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3.2 2.4 20h19.2Z"/><path d="M12 10v4.6M12 17.4v.01"/></svg>';
    link.append(t);
  }
  const texto = sinal?.tipo === 'espera' ? tx`${sinal.n} ${sinal.n === 1 ? tx('pedido esperando') : tx('pedidos esperando')} o seu sim` : sinal ? 'trabalhando' : '';
  if (sinal) {
    const s = document.createElement('span'); s.className = 'sb-sinal'; s.dataset.sinal = sinal.tipo; s.setAttribute('aria-hidden', 'true');
    if (sinal.tipo === 'espera') s.textContent = String(sinal.n);
    link.append(s);
  }
  const dicas = [so && tx('age sozinho'), texto].filter(Boolean).join(', ');
  link.setAttribute('aria-label', dicas ? `${nome}, ${dicas}` : nome); link.title = dicas ? `${nome}: ${dicas}` : nome;
  li.append(link);
  return li;
}
// Põe a lista de conversas embaixo do agente aberto. Mover um nó tira o foco dele: quem estava focado lá volta a estar.
function encaixarConversas() {
  // Página de um agente que não é a Conversa (o quadro por agente): o servidor diz qual, em data-atual. Só acende.
  const atual = listaAgentes.dataset.atual;
  if (!aberta) { if (atual) [...listaAgentes.children].find((x) => x.dataset.id === atual)?.querySelector('.sb-ag-link')?.setAttribute('aria-current', 'true'); return; }
  const li = [...listaAgentes.children].find((x) => x.dataset.id === aberta.agente);
  for (const a of listaAgentes.querySelectorAll('.sb-ag-link[aria-current]')) { a.removeAttribute('aria-current'); a.removeAttribute('aria-expanded'); a.removeAttribute('aria-controls'); }
  if (!li) return;
  const link = li.querySelector('.sb-ag-link');
  link?.setAttribute('aria-current', 'true');
  link?.setAttribute('aria-expanded', String(!recolhida));
  if (aberta.caixa.id) link?.setAttribute('aria-controls', aberta.caixa.id);
  aberta.caixa.hidden = recolhida;
  if (aberta.caixa.parentElement === li) return;
  const foco = aberta.caixa.contains(document.activeElement) ? document.activeElement : null;
  li.append(aberta.caixa);
  foco?.focus({ preventScroll: true });
}
function pintarAgentes() {
  if (!listaAgentes) return;
  // Antes da leitura, fica o guardado (ou só a Revy); a lista de conversas já entra embaixo do agente dela.
  const agentes = lidos.agentes ?? (listaAgentes.children.length ? null : SO_REVY);
  if (agentes) {
    const trabalhando = new Set(lidos.trabalhando);
    // A página da conversa sabe do turno dela antes do servidor: para o agente aberto, vale o que ela diz.
    if (aberta) { trabalhando.delete(aberta.agente); if (aberta.trabalhando) trabalhando.add(aberta.agente); }
    const itens = agentesDaBarra({ agentes, esperando: lidos.esperando, trabalhando });
    const cara = JSON.stringify(itens.map((x) => [x.agente.id, x.agente.nome, x.agente.personagem, x.sinal, x.agente.autonomia]));
    if (cara !== caraDosAgentes) {
      caraDosAgentes = cara;
      const foco = aberta?.caixa.contains(document.activeElement) ? document.activeElement : null;
      // A lista de conversas que já está embaixo de um agente não sai com a lista velha. Sem `aberta` ela é de outro
      // trilho.js: a página guardada de antes de um deploy cita um `?v=` e o conversa.js importa outro, e o navegador
      // roda os dois. Este, sem saber do agente aberto, levava a caixa junto e a Conversa perdia a lista (21 dez 2026).
      const solta = aberta ? null : listaAgentes.querySelector(':scope > .sb-ag > .sb-convs-caixa');
      const dele = solta?.parentElement.dataset.id;
      listaAgentes.replaceChildren(...itens.map(agenteNaBarra));
      if (lidos.agentes) guardarTrilho({ agentes: listaAgentes.innerHTML });
      if (solta) [...listaAgentes.children].find((x) => x.dataset.id === dele)?.append(solta);
      encaixarConversas();
      foco?.focus({ preventScroll: true });
      return;
    }
  }
  encaixarConversas();
}
export function mostrarConversas({ agente, caixa, trabalhando = false }) { aberta = { agente, caixa, trabalhando }; pintarAgentes(); }
export function fecharBarra() { gaveta(false, { foco: false }); }
// O agente aberto não recarrega a página: o clique recolhe ou mostra as conversas dele.
listaAgentes?.addEventListener('click', (e) => {
  const link = e.target.closest('.sb-ag-link');
  if (!link || !aberta || link.closest('.sb-ag')?.dataset.id !== aberta.agente || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  recolhida = !recolhida;
  try { localStorage.setItem(CHAVE_RECOLHIDA, recolhida ? '1' : '0'); } catch { /* modo privado: vale só nesta página */ }
  encaixarConversas();
});
// O clique responde na hora: o item tocado acende antes de a próxima tela chegar (de longe são centenas de ms).
const barra = document.querySelector('.sb');
let acesos = null;
barra?.addEventListener('click', (e) => {
  const link = e.target.closest('a[href]');
  if (!link || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || link.target) return;
  acesos ??= [...barra.querySelectorAll('a[aria-current]')].map((a) => [a, a.getAttribute('aria-current')]);
  for (const a of barra.querySelectorAll('a[aria-current]')) a.removeAttribute('aria-current');
  link.setAttribute('aria-current', link.matches('.sb-ag-link') ? 'true' : 'page');
});
// Voltar devolve a página como estava: o destaque volta junto.
window.addEventListener('pageshow', (e) => {
  if (!e.persisted || !acesos) return;
  for (const a of barra.querySelectorAll('a[aria-current]')) a.removeAttribute('aria-current');
  for (const [a, valor] of acesos) a.setAttribute('aria-current', valor);
  acesos = null;
});
// Junto com a Conversa e o sino: /api/agentes e /api/agente/andamento saem uma vez só na abertura (leitura-junta.mjs).
const lerJson = (url) => lerJunto(url).then(async (r) => ({ status: r.status, corpo: r.ok ? await r.json() : null })).catch(() => ({ status: 0, corpo: null }));
let leitura = 0;
async function lerAgentes() {
  if (!listaAgentes || document.hidden) return;
  const vez = ++leitura;
  const [ag, pend, andamento] = await Promise.all(['/api/agentes', '/api/aprovacoes/pendentes', '/api/agente/andamento'].map(lerJson));
  if (vez !== leitura) return; // uma leitura mais nova já saiu
  // 403 é quem não é o dono (só a Revy); outra falha deixa a última lista.
  if (Array.isArray(ag.corpo?.agentes)) lidos.agentes = ag.corpo.agentes; else if (ag.status === 403) lidos.agentes = SO_REVY; else if (!lidos.agentes) return;
  // Os cards esperando só existem com um agente de esteira na lista (o módulo desligado tira a esteira dos agentes).
  const cards = lidos.agentes.some((a) => a.esteira !== undefined) ? await lerJson('/api/esteira/esperando') : { corpo: null };
  lidos.esperando = esperandoPorAgente({ agentes: lidos.agentes, pendentes: pend.corpo?.aprovacoes, cards: cards.corpo?.itens });
  lidos.trabalhando = trabalhandoPorAgente(andamento.corpo?.andamento);
  pintarAgentes();
}
lerAgentes();
setInterval(lerAgentes, 20_000);
document.addEventListener('visibilitychange', lerAgentes);
// O Configurar mudou o nome ou a autonomia de um agente: a barra acompanha na hora.
document.addEventListener('revy-agentes', () => { esquecer('/api/agentes'); lerAgentes(); });
registrarServiceWorker();
// A pílula do pé da barra: atualização do app pronta, ou versão nova do painel (pilula-atualizacao.mjs).
ligarPilula();
