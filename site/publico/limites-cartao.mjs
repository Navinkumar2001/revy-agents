// Cartão de limite: um item por assinatura de modelo (Claude, OpenCode Go) no pé da barra lateral, acima da pessoa:
// a marca, a porcentagem usada da janela mais apertada e uma barrinha na cor do
// estado. Passar o mouse, focar ou tocar abre o cartão de vidro ao lado, com uma linha por janela (sessão de 5h,
// semana, mês). Dados de /api/limites (só o dono); assinatura que o servidor não devolve não tem item.
// Várias contas do Claude: o cartão lista todas, a padrão em cima marcada "em uso"; o item do trilho mostra a conta
// que o dono escolheu em "Mostrar no menu" (gravada no servidor), ou a padrão.
// Leitura velha (mais de 30 min, ou janela que renovou depois dela) é relida sozinha ao abrir o cartão: o Claude, conta por
// conta, por /api/limites/atualizar (o Atualizar relê todas); o OpenCode, por ?atualizar=1. Fora isso, a página só consulta o
// guardado, uma vez por minuto: quem lê com o Claude em uso é o servidor (leitura-do-uso.mjs).
// O menu de modelo da Conversa mostra os mesmos números: cada pintura sai no evento `limites`, e ele pede releitura das
// contas dele com `limites-reler`.
import { tx } from './idioma.mjs';
import { nomeDoLogin } from '/claude-code.mjs';
import { linhaDaJanela, maisApertada, lidoHa, precisaLer, nomeDoProvedor } from '/limites-formato.mjs';
import { tecnicoLigado } from '/preferencias.mjs';
import { csrfDaRede } from '/pegar-rapido.mjs';
import { guardarTrilho } from '/trilho-guardado.mjs';

const raiz = document.getElementById('limites');
const SVG = 'http://www.w3.org/2000/svg';
// Marcas do Simple Icons 16 (CC0). O OpenCode é preto e branco: no trilho segue a cor do texto; no cartão, pastilha clara.
const MARCAS = {
  claude: { vb: '0 0 24 24', cor: '#D97757', d: 'm4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z' },
  opencode: { vb: '-3 -3 30 30', cor: '#000000', mono: true, clara: true, d: 'M22 24H2V0h20zM17 4.8H7v14.4h10z' },
};
const COR = { ok: 'var(--ok)', atencao: 'var(--warn)', cheio: 'var(--error)', sem: 'var(--line-forte)' };
const ESTADO = { ok: '', atencao: tx(', está acabando'), cheio: tx(', acabou'), sem: '' };

const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
function svg(tag, attrs = {}) { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; }
function desenho(id, { trilho = false } = {}) {
  const m = MARCAS[id], s = svg('svg', { viewBox: m.vb, 'aria-hidden': 'true', class: 'lim-logo' });
  s.append(svg('path', { d: m.d, fill: trilho && m.mono ? 'currentColor' : m.cor }));
  return s;
}
function pastilha(id) { const chip = el('span', 'lim-marca' + (MARCAS[id].clara ? ' clara' : '')); chip.append(desenho(id)); return chip; }
// A conta que o item do trilho mostra: a escolhida para o menu, senão a primeira (a padrão).
const nomeDe = (p) => nomeDoProvedor(p, tecnicoLigado());
const contaDoMenu = (p) => p.contas.find((c) => c.conta && c.conta === p.menu) ?? p.contas[0];

let dados = null, aberto = null, fecharEm = 0, abrirEm = 0;
// Leitura em andamento por provedor ({ conta } no Claude) e a última falha, em linguagem comum.
const leitura = { claude: null, opencode: null }, erroDe = { claude: '', opencode: '' };
const cartao = el('div', 'lim-cartao vidro'); cartao.id = 'lim-cartao'; cartao.hidden = true;
cartao.setAttribute('role', 'group');
const MOVEL = matchMedia('(max-width:760px)');

// Uma janela. Compacta (várias contas): uma linha com nome, "renova em" e a porcentagem, e a barra embaixo.
function linhaDe(j, agora, compacta) {
  const l = linhaDaJanela(j, agora), li = el('li', 'lim-janela'); li.dataset.estado = l.estado;
  li.setAttribute('aria-label', l.rotulo + (ESTADO[l.estado] ?? ''));
  const topo = el('div', 'lim-topo'), nome = el('span', 'lim-nome', l.nome);
  if (compacta && l.renova) nome.append(el('small', null, l.pct == null ? tx('renovou, falta ler') : l.renova.replace(tx('Renova em'), tx('renova em'))));
  const pct = el('span', 'lim-pct');
  if (l.pct == null) pct.textContent = compacta ? '–' : tx('sem leitura');
  else pct.append(el('b', null, `${l.usado}%`), document.createTextNode(tx(' usado')));
  topo.append(nome, pct);
  const barra = el('div', 'lim-barra'), cheio = el('i');
  cheio.style.setProperty('--usado', `${l.usado ?? 0}%`); cheio.style.setProperty('--c', COR[l.estado]);
  barra.append(cheio);
  const partes = [topo, barra];
  if (!compacta && l.renova) partes.push(el('span', 'lim-renova', l.renova));
  for (const filho of partes) filho.setAttribute('aria-hidden', 'true');
  li.append(...partes);
  return li;
}

function pintarCartao(p) {
  const agora = Date.now(), lendo = leitura[p.id], varias = p.contas.length > 1, doMenu = contaDoMenu(p);
  const cab = el('div', 'lim-cab'), quem = el('div', 'lim-quem');
  quem.append(el('b', null, nomeDe(p)));
  if (!varias && p.contas[0]?.conta) quem.append(el('small', null, tx`Conta ${nomeDoLogin(p.contas[0].conta)}`));
  else if (varias) quem.append(el('small', null, tx`${p.contas.length} contas`));
  const atualizar = el('button', 'lim-atualizar'); atualizar.type = 'button';
  atualizar.setAttribute('aria-label', tx`Atualizar os limites de ${nomeDe(p)}`); atualizar.title = tx('Atualizar');
  // aria-disabled, não disabled: o botão desabilitado perde o foco e o teclado se perde no meio da leitura.
  if (lendo) { atualizar.setAttribute('aria-disabled', 'true'); atualizar.classList.add('girando'); }
  const ic = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); ic.append(svg('path', { d: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7' }));
  atualizar.append(ic);
  atualizar.addEventListener('click', () => { if (!leitura[p.id]) atualizarProvedor(p.id, { todas: true }); });
  cab.append(pastilha(p.id), quem, atualizar);
  cartao.setAttribute('aria-label', tx`Limites de ${nomeDe(p)}`);
  cartao.setAttribute('aria-busy', String(Boolean(lendo)));
  cartao.classList.toggle('compacta', varias);
  const corpo = [cab];
  for (const c of p.contas) {
    const lendoEsta = Boolean(lendo) && (p.id !== 'claude' || lendo.conta === c.conta);
    const bloco = el('section', 'lim-bloco');
    if (varias) {
      const t = el('div', 'lim-conta'), emUso = c.conta === p.padrao;
      t.append(el('b', null, nomeDoLogin(c.conta)));
      if (emUso) t.append(el('span', 'lim-uso', tx('em uso')));
      // "Mostrar no menu": qual conta o item do trilho mostra. A marcada vira texto; as outras, um botão pequeno.
      const menu = el('button', 'lim-menu'); menu.type = 'button';
      menu.setAttribute('aria-pressed', String(c === doMenu));
      menu.textContent = c === doMenu ? tx('No menu') : tx('Mostrar no menu');
      menu.setAttribute('aria-label', c === doMenu ? tx`A conta ${nomeDoLogin(c.conta)} é a que aparece no menu` : tx`Mostrar a conta ${nomeDoLogin(c.conta)} no menu`);
      menu.addEventListener('click', () => { if (c !== doMenu) escolherMenu(c.conta); });
      t.append(lendoEsta ? el('span', 'lim-lendo', tx('lendo…')) : menu);
      bloco.append(t); bloco.setAttribute('aria-label', tx`Conta ${nomeDoLogin(c.conta)}${emUso ? tx(', em uso') : ''}`);
    }
    if (!c.janelas.length) bloco.append(el('p', 'lim-vazio', lendoEsta ? tx('Lendo o uso desta conta…') : tx('Ainda sem leitura desta conta.')));
    else { const ul = el('ul', 'lim-janelas'); for (const j of c.janelas) ul.append(linhaDe(j, agora, varias)); bloco.append(ul); }
    corpo.push(bloco);
  }
  const pe = el('p', 'lim-lido'); pe.setAttribute('role', 'status');
  if (erroDe[p.id]) { pe.classList.add('erro'); pe.textContent = erroDe[p.id]; }
  else if (lendo) pe.textContent = p.id === 'claude' && lendo.conta ? tx`Lendo a conta ${nomeDoLogin(lendo.conta)}…` : tx('Lendo agora…');
  else {
    const lidos = p.contas.map((c) => c.lidoEm).filter(Number.isFinite);
    pe.textContent = lidos.length ? lidoHa(Math.min(...lidos), agora) : '';
  }
  if (pe.textContent) corpo.push(pe);
  cartao.replaceChildren(...corpo);
}

function posicionar(botao) {
  if (!botao) { cartao.style.removeProperty('--pe'); return; }
  const r = botao.getBoundingClientRect();
  // O pé do cartão alinha com o pé do item; se o cartão for mais alto que o espaço, encosta no topo da janela.
  cartao.style.setProperty('--pe', `${Math.max(12, innerHeight - r.bottom)}px`);
}

function abrir(id, { foco = false, repintar = false } = {}) {
  clearTimeout(fecharEm); clearTimeout(abrirEm);
  const p = dados?.provedores.find((x) => x.id === id), botao = raiz.querySelector(`[data-provedor="${id}"]`);
  if (!p || !botao) return fechar();
  const novo = aberto !== id;
  aberto = id; pintarCartao(p); cartao.hidden = false;
  for (const b of raiz.querySelectorAll('.lim-botao')) b.setAttribute('aria-expanded', String(b === botao));
  posicionar(botao);
  if (foco) (cartao.querySelector(foco === true ? 'button' : foco) ?? cartao.querySelector('button'))?.focus();
  // Abriu agora com leitura velha: relê em segundo plano e redesenha quando chegar.
  if (novo && !repintar && p.contas.some((c) => precisaLer(c))) atualizarProvedor(id, { todas: false });
}
function fechar({ devolver = false } = {}) {
  clearTimeout(fecharEm); clearTimeout(abrirEm);
  const id = aberto; aberto = null; cartao.hidden = true;
  for (const b of raiz.querySelectorAll('.lim-botao')) b.setAttribute('aria-expanded', 'false');
  if (devolver && id) raiz.querySelector(`[data-provedor="${id}"]`)?.focus();
}
const fecharDepois = () => { clearTimeout(abrirEm); clearTimeout(fecharEm); fecharEm = setTimeout(() => fechar(), 220); };

function pintarIcones() {
  // O foco dentro do cartão volta ao mesmo lugar depois de repintar: o Atualizar, ou o "No menu" da conta escolhida.
  const ativo = cartao.contains(document.activeElement) ? document.activeElement : null;
  const foco = !ativo ? false : ativo.classList.contains('lim-menu') ? '.lim-menu[aria-pressed=true]' : '.lim-atualizar';
  const lista = dados?.provedores ?? [];
  const botoes = lista.map((p) => {
    const conta = contaDoMenu(p), pior = maisApertada(conta?.janelas), l = pior ? linhaDaJanela(pior, Date.now()) : null;
    const b = el('button', 'lim-botao'); b.type = 'button'; b.dataset.provedor = p.id;
    b.setAttribute('aria-expanded', String(aberto === p.id)); b.setAttribute('aria-controls', 'lim-cartao');
    const deQuem = p.contas.length > 1 && conta?.conta ? tx`, conta ${conta.conta}` : '';
    b.setAttribute('aria-label', l ? tx`${nomeDe(p)}${deQuem}: ${l.usado}% usado (${l.nome.toLowerCase()})${ESTADO[l.estado] ?? ''}. Ver limites` : tx`${nomeDe(p)}${deQuem}: sem leitura recente. Ver limites`);
    b.dataset.estado = l?.estado ?? 'sem';
    if (leitura[p.id]) b.setAttribute('aria-busy', 'true');
    const tira = el('i', 'lim-tira'), cheio = el('i');
    cheio.style.setProperty('--usado', `${l?.usado ?? 0}%`); cheio.style.setProperty('--c', COR[l?.estado ?? 'sem']);
    tira.append(cheio);
    b.append(desenho(p.id, { trilho: true }), el('span', 'lim-rotulo', l ? `${l.usado}%` : '–'), tira);
    // Mouse: abre ao parar em cima e fecha ao sair do item e do cartão. Toque e teclado: o clique alterna.
    b.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(fecharEm); abrirEm = setTimeout(() => abrir(p.id), aberto ? 0 : 90); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') fecharDepois(); });
    b.addEventListener('click', () => (aberto === p.id && !MOVEL.matches && b.matches(':hover') ? null : aberto === p.id ? fechar() : abrir(p.id)));
    b.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || (e.key === 'ArrowDown' && MOVEL.matches)) { e.preventDefault(); abrir(p.id, { foco: true }); } });
    return b;
  });
  const noItem = raiz.contains(document.activeElement) ? document.activeElement.dataset.provedor : null;
  raiz.replaceChildren(...botoes);
  if (noItem) raiz.querySelector(`[data-provedor="${noItem}"]`)?.focus({ preventScroll: true });
  raiz.hidden = !botoes.length;
  document.documentElement.style.setProperty('--limites-n', String(botoes.length));
  // A CSP barra style no HTML: no guardado, o estilo de cada barra vai em data-estilo e o trilho-cedo.js o aplica por script.
  const copia = raiz.cloneNode(true);
  for (const e of copia.querySelectorAll('[style]')) { e.dataset.estilo = e.getAttribute('style'); e.removeAttribute('style'); }
  guardarTrilho({ limites: botoes.length ? copia.innerHTML : '', limitesN: botoes.length });
  if (aberto && lista.some((p) => p.id === aberto)) abrir(aberto, { foco, repintar: true }); else if (aberto) fechar();
  document.dispatchEvent(new CustomEvent('limites', { detail: { contas: lista.find((p) => p.id === 'claude')?.contas ?? [], lendo: Boolean(leitura.claude) } }));
}

// O modo técnico mudou depois do cartão pintar (o perfil chega da rede): o nome do provedor se refaz.
document.addEventListener('vb-tecnico', () => { if (dados) pintarIcones(); });

function aceitar(r) { if (r && Array.isArray(r.provedores)) { dados = r; return true; } return false; }
async function carregar() {
  const r = await fetch('/api/limites', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (!aceitar(r)) dados = null;
  pintarIcones();
}
async function postar(rota, corpo) {
  const r = await fetch(rota, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': await csrfDaRede() }, body: JSON.stringify(corpo) });
  const resposta = await r.json().catch(() => null);
  return r.ok && aceitar(resposta) ? { ok: true } : { ok: false, erro: typeof resposta?.erro === 'string' ? resposta.erro : '' };
}

async function escolherMenu(conta) {
  erroDe.claude = '';
  const r = await postar('/api/limites/menu', { conta }).catch(() => ({ ok: false, erro: '' }));
  if (!r.ok) erroDe.claude = r.erro || tx('Não consegui trocar a conta do menu agora. Tente de novo.');
  pintarIcones();
}

// Leitura de verdade. Claude: conta por conta (o servidor já lê uma por conta de cada vez); `todas` relê todas, senão
// só as velhas (`so`: só destas contas). Cada conta que chega redesenha o cartão e o item do trilho. A falha vira uma frase no pé do cartão.
async function atualizarProvedor(id, { todas, so = null }) {
  if (leitura[id]) return;
  erroDe[id] = '';
  const p = dados?.provedores.find((x) => x.id === id);
  if (!p) return;
  if (id !== 'claude') {
    leitura[id] = {}; pintarIcones();
    const r = await fetch('/api/limites?atualizar=1', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (!aceitar(r) || !dados.provedores.find((x) => x.id === id)?.contas[0]?.lidoEm) erroDe[id] = tx('Não consegui ler o OpenCode agora. Tente de novo em instantes.');
    leitura[id] = null; pintarIcones(); return;
  }
  const falhas = [];
  for (const conta of p.contas.filter((c) => (todas || precisaLer(c)) && (!so || so.includes(c.conta))).map((c) => c.conta)) {
    leitura.claude = { conta }; pintarIcones();
    const r = await postar('/api/limites/atualizar', { conta }).catch(() => ({ ok: false, erro: '' }));
    if (!r.ok) falhas.push({ conta, erro: r.erro });
  }
  leitura.claude = null;
  if (falhas.length === 1 && falhas[0].erro) erroDe.claude = tx`Conta ${falhas[0].conta}: ${falhas[0].erro}`;
  else if (falhas.length && falhas[0].erro && falhas.every((f) => f.erro === falhas[0].erro)) erroDe.claude = tx`Contas ${falhas.map((f) => f.conta).join(', ')}: ${falhas[0].erro}`;
  else if (falhas.length) erroDe.claude = tx`Não consegui ler ${falhas.length === 1 ? tx('a conta') : tx('as contas')} ${falhas.map((f) => f.conta).join(', ')} agora. Tente de novo.`;
  pintarIcones();
}

if (raiz) {
  document.body.append(cartao);
  cartao.addEventListener('pointerenter', () => clearTimeout(fecharEm));
  cartao.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') fecharDepois(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && aberto) { e.preventDefault(); fechar({ devolver: true }); } });
  document.addEventListener('click', (e) => { if (aberto && !cartao.contains(e.target) && !raiz.contains(e.target) && e.target.isConnected) fechar(); });
  // O foco que sai do item e do cartão fecha (Tab adiante).
  document.addEventListener('focusin', (e) => { if (aberto && !cartao.contains(e.target) && !raiz.contains(e.target)) fechar(); });
  addEventListener('resize', () => { if (aberto) posicionar(raiz.querySelector(`[data-provedor="${aberto}"]`)); });
  const primeira = carregar();
  document.addEventListener('limites-reler', async (e) => { await primeira; atualizarProvedor('claude', { todas: false, so: e.detail.contas }); });
  // Consulta o guardado a cada minuto com a aba à vista: a leitura nova, a idade e a contagem "renova em" seguem o tempo.
  setInterval(() => { if (document.visibilityState === 'visible' && !leitura.claude && !leitura.opencode) carregar(); }, 60_000);
}
