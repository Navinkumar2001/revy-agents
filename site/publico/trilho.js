// A barra lateral (trilho.html): a pessoa no pé (foto ou inicial, nome, papel) e o menu com as telas fora da barra;
// recolher e reabrir a barra (PC), a gaveta (celular), Nova conversa e Ctrl K.
import { errosPara } from './vista.mjs';
import { pegarRapido, registrarServiceWorker } from '/pegar-rapido.mjs';
import { guardarTrilho } from '/trilho-guardado.mjs';
const botao = document.getElementById('eu-botao'), menu = document.getElementById('eu-menu');
const PAPEL = { dono: 'Dono', colaborador: 'Colaborador' };
const COR_ESTADO = { ok: 'var(--green)', atencao: 'var(--amber)', problema: 'var(--red)', 'sem-informacao': 'var(--muted)' }; // o mesmo do app.js
let papel = '';

export function pintarAvatar(perfil, versao = '') {
  for (const av of document.querySelectorAll('.eu-av')) {
    if (perfil.foto) {
      const img = document.createElement('img');
      img.src = `/api/perfil/foto?pessoa=${encodeURIComponent(perfil.id)}${versao ? '&v=' + versao : ''}`; img.alt = '';
      av.replaceChildren(img);
    } else av.replaceChildren(document.createTextNode([...perfil.nome][0]?.toUpperCase() ?? '?'));
  }
  document.getElementById('eu-nome').textContent = perfil.nome.split(' ')[0];
  document.getElementById('eu-menu-nome').textContent = perfil.nome;
  papel = PAPEL[perfil.papel] ?? '';
  document.getElementById('eu-menu-papel').textContent = papel;
  document.getElementById('eu-papel').textContent = papel;
  botao.setAttribute('aria-label', `${perfil.nome}: abrir menu`);
  guardarTrilho({ avatar: document.querySelector('.eu-av')?.innerHTML ?? '', nome: document.getElementById('eu-nome').textContent, papel });
}

// Sinais de Saúde e Erros e o "N agentes" do cabeçalho: lidos ao abrir; falha fica em silêncio, o menu segue sem eles.
async function atualizar() {
  const [estado, agentes] = await Promise.all([
    fetch('/api/estado', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
    papel === 'Dono' ? fetch('/api/agentes', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null) : null,
  ]);
  if (estado) {
    const saude = document.getElementById('eu-saude'), erros = document.getElementById('eu-erros'), n = errosPara(estado, null).length;
    saude.hidden = !estado.saude; if (estado.saude) saude.style.background = COR_ESTADO[estado.saude.estado] || 'var(--muted)';
    erros.hidden = !n; erros.textContent = n;
  }
  if (agentes) document.getElementById('eu-menu-papel').textContent = `${papel} · ${agentes.agentes.length} ${agentes.agentes.length === 1 ? 'agente' : 'agentes'}`;
}

function abrir(aberto, foco) {
  menu.hidden = !aberto; botao.setAttribute('aria-expanded', String(aberto));
  if (aberto) atualizar();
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
  const pintar = r => (r.ok ? r.json() : null).then(p => { if (p) pintarAvatar(p); }).catch(() => {});
  pegarRapido('/api/perfil', pintar).then(pintar).catch(() => {});
}

// Recolher vale para todas as páginas: fica no navegador e o tema.js a aplica antes da primeira pintura. No celular a
// barra é gaveta: o mesmo botão do canto a abre, e o fundo, o X e o Esc fecham, sem guardar nada.
const raiz = document.documentElement, MOVEL = matchMedia('(max-width:760px)');
const abrirBarra = document.getElementById('sb-abrir'), recolherBarra = document.getElementById('sb-recolher');
function recolher(fechada) {
  raiz.classList.toggle('sb-fechada', fechada);
  try { localStorage.setItem('revy-barra', fechada ? 'fechada' : 'aberta'); } catch { /* vale só nesta página */ }
  abrirBarra.setAttribute('aria-expanded', String(!fechada));
  (fechada ? abrirBarra : recolherBarra).focus();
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
  abrirBarra.setAttribute('aria-expanded', String(!raiz.classList.contains('sb-fechada')));
  recolherBarra.addEventListener('click', () => recolher(true));
  abrirBarra.addEventListener('click', () => (MOVEL.matches ? gaveta(true) : recolher(false)));
  document.getElementById('sb-fechar').addEventListener('click', () => gaveta(false));
  document.getElementById('sb-fundo').addEventListener('click', () => gaveta(false));
  document.getElementById('sb-nova').addEventListener('click', novaConversa);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); novaConversa(); }
    else if (e.key === 'Escape' && menu?.hidden !== false) gaveta(false);
  });
  MOVEL.addEventListener('change', () => gaveta(false, { foco: false }));
}
registrarServiceWorker();
