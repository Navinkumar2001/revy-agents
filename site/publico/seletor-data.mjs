import { idioma, tx } from './idioma.mjs';
function h(tag, classe, ...filhos) { const e = document.createElement(tag); if (classe) e.className = classe; for (const f of filhos.flat()) if (f != null && f !== false) e.append(f); return e; }
// Seletor de data do painel, no lugar do calendário do navegador. O botão guarda AAAA-MM-DD em .value e
// dispara "input" ao mudar. O calendário flutua colado ao campo, sem empurrar o formulário: abre para baixo,
// ou para cima se não couber, e fecha ao clicar fora.
const MESES_CAL = [tx('janeiro'), tx('fevereiro'), tx('março'), tx('abril'), tx('maio'), tx('junho'), tx('julho'), tx('agosto'), tx('setembro'), tx('outubro'), tx('novembro'), tx('dezembro')];
const isoDe = (a, m, d) => `${a}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const porExtenso = iso => { const [a, m, d] = iso.split('-').map(Number); return tx`${d} de ${MESES_CAL[m - 1]} de ${a}`; };
export function seletorData() {
  const agora = new Date(), hoje = isoDe(agora.getFullYear(), agora.getMonth(), agora.getDate());
  let valor = '', ano = agora.getFullYear(), mes = agora.getMonth(), foco = null;
  const texto = h('span', 'pop-data-texto'), botao = h('button', 'pop-entrada pop-data', texto);
  botao.type = 'button'; botao.setAttribute('aria-expanded', 'false');
  const titulo = h('span', 'cal-mes'); titulo.setAttribute('aria-live', 'polite');
  const seta = (rotulo, passo, d) => {
    const b = h('button', 'cal-seta'); b.type = 'button'; b.setAttribute('aria-label', rotulo);
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
    b.addEventListener('click', () => irPara(ano, mes + passo));
    return b;
  };
  const dias = h('div', 'cal-dias');
  const semana = h('div', 'cal-semana', ...[tx('dom'), tx('seg'), tx('ter'), tx('qua'), tx('qui'), tx('sex'), tx('sáb')].map(s => h('span', null, s)));
  const limpar = h('button', 'cal-pe', tx('Limpar')), botaoHoje = h('button', 'cal-pe', tx('Hoje'));
  limpar.type = botaoHoje.type = 'button';
  limpar.addEventListener('click', () => escolher(''));
  botaoHoje.addEventListener('click', () => escolher(hoje));
  const cal = h('div', 'cal', h('div', 'cal-cabeca', titulo, seta(tx('Mês anterior'), -1, 'm15 6-6 6 6 6'), seta(tx('Próximo mês'), 1, 'm9 6 6 6-6 6')), semana, dias, h('div', 'cal-rodape', limpar, botaoHoje));
  cal.setAttribute('role', 'group'); cal.setAttribute('aria-label', tx('Calendário')); cal.hidden = true;
  const mostrarTexto = () => { texto.textContent = valor ? porExtenso(valor) : tx('Escolher data'); texto.classList.toggle('vazio', !valor); };
  function irPara(a, m, focar) {
    const d = new Date(a, m, 1); ano = d.getFullYear(); mes = d.getMonth();
    titulo.textContent = idioma === 'en' ? `${MESES_CAL[mes]} ${ano}` : `${MESES_CAL[mes]} de ${ano}`;
    const inicio = new Date(ano, mes, 1 - d.getDay());
    const alvo = focar ?? (valor.startsWith(isoDe(ano, mes, 1).slice(0, 7)) ? valor : hoje.startsWith(isoDe(ano, mes, 1).slice(0, 7)) ? hoje : isoDe(ano, mes, 1));
    dias.replaceChildren(...Array.from({ length: Math.ceil((d.getDay() + new Date(ano, mes + 1, 0).getDate()) / 7) * 7 }, (_, i) => {
      const x = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i), iso = isoDe(x.getFullYear(), x.getMonth(), x.getDate());
      const b = h('button', 'cal-dia' + (x.getMonth() !== mes ? ' fora' : ''), String(x.getDate()));
      b.type = 'button'; b.dataset.iso = iso; b.tabIndex = iso === alvo ? 0 : -1; b.setAttribute('aria-label', porExtenso(iso));
      if (iso === valor) b.setAttribute('aria-pressed', 'true');
      if (iso === hoje) b.setAttribute('aria-current', 'date');
      b.addEventListener('click', () => escolher(iso));
      return b;
    }));
    foco = alvo;
    if (focar) dias.querySelector(`[data-iso="${alvo}"]`)?.focus();
  }
  function abrir(aberto) {
    cal.hidden = !aberto; botao.setAttribute('aria-expanded', String(aberto));
    if (!aberto) { document.removeEventListener('pointerdown', clicouFora, true); window.removeEventListener('resize', posicionar); return; }
    const base = (valor || hoje).split('-').map(Number); irPara(base[0], base[1] - 1);
    posicionar();
    document.addEventListener('pointerdown', clicouFora, true); window.addEventListener('resize', posicionar);
    dias.querySelector('[tabindex="0"]')?.focus();
  }
  function posicionar() {
    const b = botao.getBoundingClientRect(), altura = cal.offsetHeight, largura = cal.offsetWidth, folga = 8;
    const cabeAbaixo = b.bottom + 6 + altura <= innerHeight - folga, cabeAcima = b.top - 6 - altura >= folga;
    const topo = cabeAbaixo || !cabeAcima ? Math.min(b.bottom + 6, innerHeight - altura - folga) : b.top - 6 - altura;
    cal.style.top = Math.max(folga, topo) + 'px';
    cal.style.left = Math.max(folga, Math.min(b.left, innerWidth - largura - folga)) + 'px';
  }
  function clicouFora(e) { if (!cal.contains(e.target) && !botao.contains(e.target)) abrir(false); }
  function escolher(iso) { botao.value = iso; botao.dispatchEvent(new Event('input', { bubbles: true })); abrir(false); botao.focus(); }
  botao.addEventListener('click', () => abrir(cal.hidden));
  dias.addEventListener('keydown', e => {
    const passo = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!passo) return;
    e.preventDefault();
    const [a, m, d] = foco.split('-').map(Number), x = new Date(a, m - 1, d + passo);
    irPara(x.getFullYear(), x.getMonth(), isoDe(x.getFullYear(), x.getMonth(), x.getDate()));
  });
  // Esc fecha só o calendário; o pop-up continua aberto.
  cal.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); abrir(false); botao.focus(); } });
  Object.defineProperty(botao, 'value', { get: () => valor, set: v => { valor = v || ''; mostrarTexto(); } });
  mostrarTexto();
  return { botao, cal };
}
