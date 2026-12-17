// Cartão de limite: um ícone por assinatura de modelo (Claude, OpenCode Go) logo acima do avatar, com um anel do
// quanto resta na janela mais apertada. Passar o mouse, focar ou tocar abre o cartão de vidro ao lado, com uma linha
// por janela (sessão de 5h, semana, mês). Dados de /api/limites (só o dono); sem dado, o ícone some.
import { linhaDaJanela, maisApertada, lidoHa } from '/limites-formato.mjs';

const raiz = document.getElementById('limites');
const SVG = 'http://www.w3.org/2000/svg';
// Marcas do Simple Icons 16 (CC0). O OpenCode é preto: vai em pastilha clara, como em galaxia.mjs.
const MARCAS = {
  claude: { vb: '0 0 24 24', cor: '#D97757', d: 'm4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z' },
  opencode: { vb: '-3 -3 30 30', cor: '#000000', clara: true, d: 'M22 24H2V0h20zM17 4.8H7v14.4h10z' },
};
const COR = { ok: 'var(--ok)', atencao: 'var(--warn)', cheio: 'var(--error)', sem: 'var(--muted)' };
const ESTADO = { ok: '', atencao: ', está acabando', cheio: ', acabou' };

const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
function svg(tag, attrs = {}) { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; }
function marca(id) {
  const m = MARCAS[id], s = svg('svg', { viewBox: m.vb, 'aria-hidden': 'true' });
  s.append(svg('path', { d: m.d, fill: m.cor }));
  const chip = el('span', 'lim-marca' + (m.clara ? ' clara' : '')); chip.append(s);
  return chip;
}
// O anel em volta da marca: trilha apagada e o arco do quanto resta, a partir do topo, no sentido do relógio.
function anel(pct, estado) {
  const r = 20, volta = 2 * Math.PI * r, s = svg('svg', { class: 'lim-anel', viewBox: '0 0 44 44', 'aria-hidden': 'true' });
  s.append(svg('circle', { class: 'lim-anel-trilha', cx: 22, cy: 22, r }));
  const arco = svg('circle', { class: 'lim-anel-arco', cx: 22, cy: 22, r, 'stroke-dasharray': `${(volta * pct) / 100} ${volta}`, transform: 'rotate(-90 22 22)' });
  arco.style.setProperty('stroke', COR[estado]);
  if (pct > 0) s.append(arco);
  return s;
}

let dados = null, aberto = null, fecharEm = 0, abrirEm = 0;
const cartao = el('div', 'lim-cartao vidro'); cartao.id = 'lim-cartao'; cartao.hidden = true;
cartao.setAttribute('role', 'group');
const MOVEL = matchMedia('(max-width:760px)');

function linhaDe(j, agora) {
  const l = linhaDaJanela(j, agora), li = el('li', 'lim-janela'); li.dataset.estado = l.estado;
  li.setAttribute('aria-label', l.rotulo + (ESTADO[l.estado] ?? ''));
  const topo = el('div', 'lim-topo');
  const pct = el('span', 'lim-pct'); pct.append(el('b', null, `${l.pct}%`), document.createTextNode(' livre'));
  topo.append(el('span', 'lim-nome', l.nome), pct);
  const barra = el('div', 'lim-barra'), cheio = el('i');
  cheio.style.setProperty('--resta', `${l.pct}%`); cheio.style.setProperty('--c', COR[l.estado]);
  barra.append(cheio);
  const renova = el('span', 'lim-renova', l.renova);
  for (const filho of [topo, barra, renova]) filho.setAttribute('aria-hidden', 'true');
  li.append(topo, barra, renova);
  return li;
}

function pintarCartao(p) {
  const agora = Date.now();
  const cab = el('div', 'lim-cab'), quem = el('div', 'lim-quem');
  const unica = p.contas.length === 1 ? p.contas[0].conta : null;
  quem.append(el('b', null, p.nome));
  if (unica) quem.append(el('small', null, `Conta ${unica}`));
  const atualizar = el('button', 'lim-atualizar'); atualizar.type = 'button';
  atualizar.setAttribute('aria-label', `Atualizar os limites de ${p.nome}`); atualizar.title = 'Atualizar';
  const ic = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); ic.append(svg('path', { d: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7' }));
  atualizar.append(ic);
  // aria-disabled, não disabled: o botão desabilitado perde o foco e o teclado se perde no meio da leitura.
  atualizar.addEventListener('click', async () => { if (atualizar.getAttribute('aria-disabled') === 'true') return; atualizar.setAttribute('aria-disabled', 'true'); atualizar.classList.add('girando'); await carregar(true); });
  cab.append(marca(p.id), quem, atualizar);
  cartao.setAttribute('aria-label', `Limites de ${p.nome}`);
  const corpo = [cab];
  for (const c of p.contas) {
    if (!unica && c.conta) corpo.push(el('div', 'lim-conta', `Conta ${c.conta}`));
    const ul = el('ul', 'lim-janelas');
    for (const j of c.janelas) ul.append(linhaDe(j, agora));
    corpo.push(ul);
  }
  const lido = Math.min(...p.contas.map((c) => c.lidoEm).filter(Number.isFinite));
  if (Number.isFinite(lido)) corpo.push(el('p', 'lim-lido', lidoHa(lido, agora)));
  cartao.replaceChildren(...corpo);
}

function posicionar(botao) {
  if (MOVEL.matches) { cartao.style.removeProperty('--pe'); return; }
  const r = botao.getBoundingClientRect();
  // O pé do cartão alinha com o pé do ícone; se o cartão for mais alto que o espaço, encosta no topo da janela.
  cartao.style.setProperty('--pe', `${Math.max(12, innerHeight - r.bottom - 4)}px`);
}

function abrir(id, { foco = false } = {}) {
  clearTimeout(fecharEm); clearTimeout(abrirEm);
  const p = dados?.provedores.find((x) => x.id === id), botao = raiz.querySelector(`[data-provedor="${id}"]`);
  if (!p || !botao) return fechar();
  aberto = id; pintarCartao(p); cartao.hidden = false;
  for (const b of raiz.querySelectorAll('.lim-botao')) b.setAttribute('aria-expanded', String(b === botao));
  posicionar(botao);
  if (foco) cartao.querySelector('button')?.focus();
}
function fechar({ devolver = false } = {}) {
  clearTimeout(fecharEm); clearTimeout(abrirEm);
  const id = aberto; aberto = null; cartao.hidden = true;
  for (const b of raiz.querySelectorAll('.lim-botao')) b.setAttribute('aria-expanded', 'false');
  if (devolver && id) raiz.querySelector(`[data-provedor="${id}"]`)?.focus();
}
const fecharDepois = () => { clearTimeout(abrirEm); clearTimeout(fecharEm); fecharEm = setTimeout(() => fechar(), 220); };

function pintarIcones() {
  const focoNoCartao = cartao.contains(document.activeElement);
  const lista = dados?.provedores ?? [];
  const botoes = lista.map((p) => {
    const pior = maisApertada(p.contas[0].janelas), l = linhaDaJanela(pior, Date.now());
    const b = el('button', 'lim-botao'); b.type = 'button'; b.dataset.provedor = p.id;
    b.setAttribute('aria-expanded', String(aberto === p.id)); b.setAttribute('aria-controls', 'lim-cartao');
    b.setAttribute('aria-label', `${p.nome}: ${l.pct}% livre (${l.nome.toLowerCase()})${ESTADO[l.estado] ?? ''}. Ver limites`);
    b.dataset.estado = l.estado;
    b.append(anel(l.pct, l.estado), marca(p.id));
    // Mouse: abre ao parar em cima e fecha ao sair do ícone e do cartão. Toque e teclado: o clique alterna.
    b.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(fecharEm); abrirEm = setTimeout(() => abrir(p.id), aberto ? 0 : 90); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') fecharDepois(); });
    b.addEventListener('click', () => (aberto === p.id && !MOVEL.matches && b.matches(':hover') ? null : aberto === p.id ? fechar() : abrir(p.id)));
    b.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || (e.key === 'ArrowDown' && MOVEL.matches)) { e.preventDefault(); abrir(p.id, { foco: true }); } });
    return b;
  });
  raiz.replaceChildren(...botoes);
  raiz.hidden = !botoes.length;
  document.documentElement.style.setProperty('--limites-alto', `${botoes.length ? botoes.length * 52 + 8 : 0}px`);
  // Repintar o cartão aberto (depois do Atualizar) devolve o foco ao botão novo, se ele estava lá dentro.
  if (aberto && lista.some((p) => p.id === aberto)) abrir(aberto, { foco: focoNoCartao }); else if (aberto) fechar();
}

async function carregar(atualizar = false) {
  const r = await fetch(`/api/limites${atualizar ? '?atualizar=1' : ''}`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (r && Array.isArray(r.provedores)) dados = r;
  else if (!atualizar) dados = null;
  pintarIcones();
}

if (raiz) {
  document.body.append(cartao);
  cartao.addEventListener('pointerenter', () => clearTimeout(fecharEm));
  cartao.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') fecharDepois(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && aberto) { e.preventDefault(); fechar({ devolver: true }); } });
  document.addEventListener('click', (e) => { if (aberto && !cartao.contains(e.target) && !raiz.contains(e.target)) fechar(); });
  // O foco que sai do ícone e do cartão fecha (Tab adiante).
  document.addEventListener('focusin', (e) => { if (aberto && !cartao.contains(e.target) && !raiz.contains(e.target)) fechar(); });
  addEventListener('resize', () => { if (aberto) posicionar(raiz.querySelector(`[data-provedor="${aberto}"]`)); });
  carregar();
  // Relê a cada 5 min com a aba à vista: a contagem "renova em" e o anel seguem o tempo.
  setInterval(() => { if (document.visibilityState === 'visible') carregar(); }, 5 * 60_000);
}
