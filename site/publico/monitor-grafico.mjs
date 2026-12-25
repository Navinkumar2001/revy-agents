// Os gráficos da tela Monitor, em SVG e sem biblioteca: colunas (respostas, falhas, gasto), linha (tempo) e a miniatura dos
// cartões. Um azul para dado e a cor de erro do painel; cada coluna é um botão, com uma parada só no Tab e setas entre elas.
import { locale, tx } from './idioma.mjs';
import { antesDoRegistro, curto, MEDIDAS, nomeDoPonto, nomeInteiro, numero, tempo } from '/monitor-dados.mjs';
import { h, s } from '/monitor-pecas.mjs';

// ---- escala ----
const REDONDO = [1, 2, 4, 10, 20, 40, 60, 120, 240, 600, 1200, 2400, 3600, 7200, 14400].map((x) => x * 1000);
// O alto do eixo: um número redondo cuja metade também é. Contagem não tem meio.
export function teto(maior, medida) {
  if (!(maior > 0)) return medida === 'tempo' ? 1000 : medida === 'custo' ? 0.1 : 2;
  if (medida === 'tempo') return REDONDO.find((x) => x >= maior) ?? Math.ceil(maior / 7.2e6) * 7.2e6;
  const p = 10 ** Math.floor(Math.log10(maior)), passos = medida === 'custo' ? [1, 2, 5, 10] : p >= 10 ? [1, 2, 3, 4, 5, 6, 8, 10] : [2, 4, 6, 8, 10];
  return passos.map((x) => x * p).find((x) => x >= maior - p * 1e-9);
}
const dolarNoEixo = (v) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: v < 0.01 ? 3 : 2, trailingZeroDisplay: 'stripIfInteger' }).format(v);
const noEixo = (v, medida) => (v === 0 ? '0' : medida === 'tempo' ? tempo(v) : medida === 'custo' ? dolarNoEixo(v) : medida === 'tokens' || v >= 10_000 ? curto(v) : numero(v));

// ---- a dica que segue a coluna ----
let dica = null;
const linhasDaDica = (x, quarto) => ['n', 'falhas', 'tempo', quarto].map((m) => [MEDIDAS[m].nome, MEDIDAS[m].texto(x)]);
export function esconderDica() { dica?.classList.remove('ve'); }
function mostrarDica(alvo, x, { quarto, vazio }) {
  dica ??= document.body.appendChild(h('div', { class: 'mo-dica', 'aria-hidden': 'true' }));
  dica.replaceChildren(h('b', null, nomeInteiro(x)), ...(vazio ? [h('span', null, tx('Sem registro'))] : linhasDaDica(x, quarto).map(([a, b]) => h('div', null, h('span', null, a), h('strong', null, b)))));
  // Ao lado da coluna e dentro do gráfico: nunca em cima dos cartões, nem da própria coluna. Sem lugar à direita, à esquerda.
  const r = alvo.getBoundingClientRect(), quadro = alvo.ownerSVGElement.getBoundingClientRect(), larg = dica.offsetWidth;
  const x0 = r.right + 8 + larg <= quadro.right + 8 ? r.right + 8 : r.left - 8 - larg;
  dica.style.left = `${Math.max(8, Math.min(innerWidth - larg - 8, x0))}px`;
  dica.style.top = `${Math.max(8, r.top)}px`;
  dica.classList.add('ve');
}

// Coluna com a ponta de cima arredondada e o pé reto. Coluna muito baixa ainda aparece.
function coluna(cx, larg, de, ate, classe, redonda) {
  const alt = de - ate, r = redonda ? Math.min(4, alt, larg / 2) : 0, x = cx - larg / 2;
  return s('path', { class: `mo-marca ${classe}`, d: `M${x} ${de}V${ate + r}${r ? `q0 ${-r} ${r} ${-r}h${larg - 2 * r}q${r} 0 ${r} ${r}` : `h${larg}`}V${de}Z` });
}

// Desenha em `svg` (o tamanho é o que o CSS deu a ele). `aoEscolher(dia|null)`: clique, Enter ou Esc numa coluna de dia.
export function desenhar(svg, { serie, medida, dia = null, inicio = null, quarto = 'custo', aoEscolher = () => {} }) {
  const w = svg.clientWidth || 600, alto = svg.clientHeight || 232, base = alto - 26, topo = 10;
  const valor = (x) => (antesDoRegistro(x, inicio) ? null : x[medida]), max = teto(Math.max(0, ...serie.map((x) => valor(x) ?? 0)), medida);
  const marcas = [0, max / 2, max], textos = marcas.map((v) => noEixo(v, medida));
  const esq = Math.max(24, Math.max(...textos.map((t) => t.length)) * 7.2 + 12), y = (v) => base - (base - topo) * v / max;
  const passo = (w - esq) / serie.length, larg = Math.min(24, Math.max(3, passo - 2)), meio = (i) => esq + passo * (i + 0.5);
  const nos = marcas.map((v, i) => [s('line', { class: 'mo-grade', x1: esq, x2: w, y1: y(v), y2: y(v) }), s('text', { x: 0, y: y(v) + 4 }, textos[i])]);

  // Linha do tempo: um dia sem medida é um buraco, não uma reta inventada entre os vizinhos.
  if (medida === 'tempo') {
    let caminho = '', solto = true;
    serie.forEach((x, i) => { const v = valor(x); if (v == null) solto = true; else { caminho += `${solto ? 'M' : 'L'}${meio(i)} ${y(v)}`; solto = false; } });
    if (caminho) nos.push(s('path', { class: 'mo-linha', d: caminho }));
  }
  const cadaQuantos = Math.ceil(serie.length / Math.max(2, Math.floor((w - esq) / 62)));
  const focado = Math.max(0, dia ? serie.findIndex((x) => x.dia === dia) : serie.length - 1);
  serie.forEach((x, i) => {
    const c = meio(i), v = valor(x), vazio = antesDoRegistro(x, inicio), clica = Boolean(x.dia) && !vazio, marca = [];
    if (medida === 'tempo') { if (v != null) marca.push(s('circle', { class: 'mo-marca dado', cx: c, cy: y(v), r: 4.5 })); }
    else if (medida === 'n' && v) {
      const certas = v - x.falhas;
      if (certas > 0) marca.push(coluna(c, larg, base, y(certas), 'dado', !x.falhas));
      // Dois pixels do fundo entre as partes; a falha nunca fica menor que o traço dela.
      if (x.falhas) { const de = certas > 0 ? y(certas) - 2 : base; marca.push(coluna(c, larg, de, Math.min(y(v) - (certas > 0 ? 2 : 0), de - 3), 'erro', true)); }
    } else if (v) marca.push(coluna(c, larg, base, Math.min(y(v), base - 2), MEDIDAS[medida].cor, true));
    const g = s('g', {
      class: `mo-col${dia && x.dia !== dia ? ' fora' : ''}`, 'data-i': i, 'data-foco': `col:${i}`, tabindex: i === focado ? 0 : -1, role: clica ? 'button' : 'img', 'aria-pressed': clica ? String(x.dia === dia) : null,
      'aria-label': `${nomeInteiro(x)}: ${vazio ? tx('Sem registro') : linhasDaDica(x, quarto).map(([a, b]) => `${a} ${b}`).join(', ')}`, 'data-clica': clica ? '' : null,
      onpointerenter: () => mostrarDica(g, x, { quarto, vazio }), onpointerleave: esconderDica, onfocus: () => mostrarDica(g, x, { quarto, vazio }), onblur: esconderDica,
      onclick: () => { if (clica) { esconderDica(); aoEscolher(x.dia === dia ? null : x.dia); } },
    }, s('rect', { class: 'mo-alvo', x: esq + passo * i, y: topo - 6, width: passo, height: base - topo + 6, rx: Math.min(8, passo / 4) }), marca);
    nos.push(g);
    // O nome fica no meio da coluna; o último, sem lugar, termina na margem do cartão.
    if ((serie.length - 1 - i) % cadaQuantos === 0) { const nome = nomeDoPonto(x), passa = c + nome.length * 3.6 > w; nos.push(s('text', { x: passa ? w : c, y: alto - 6, 'text-anchor': passa ? 'end' : 'middle' }, nome)); }
  });
  svg.setAttribute('viewBox', `0 0 ${w} ${alto}`);
  svg.replaceChildren(...nos.flat());
  svg.onkeydown = (ev) => {
    const g = ev.target.closest('.mo-col'); if (!g) return;
    const i = Number(g.dataset.i), vai = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: serie.length - 1 }[ev.key];
    if (vai !== undefined) {
      ev.preventDefault();
      const novo = svg.querySelector(`.mo-col[data-i="${Math.max(0, Math.min(serie.length - 1, vai))}"]`);
      g.setAttribute('tabindex', '-1'); novo.setAttribute('tabindex', '0'); novo.focus({ preventScroll: true });
    } else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if ('clica' in g.dataset) { esconderDica(); aoEscolher(serie[i].dia === dia ? null : serie[i].dia); } }
    else if (ev.key === 'Escape') { esconderDica(); if (dia) aoEscolher(null); }
  };
}

// A miniatura do cartão: a mesma série, sem eixo. Faltando lugar, perde os dias mais velhos em vez de encolher. O ponto de agora (ou o dia escolhido) fica cheio.
export function miniatura(serie, medida, inicio = null, dia = null) {
  const cheio = dia ? serie.findIndex((x) => x.dia === dia) : serie.length - 1;
  const L = 74, A = 26, valores = serie.map((x) => (antesDoRegistro(x, inicio) ? 0 : x[medida] ?? 0)), max = Math.max(...valores) || 1, passo = L / valores.length;
  return s('svg', { class: 'mo-mini', viewBox: `0 0 ${L} ${A}`, preserveAspectRatio: 'xMaxYMax slice', 'aria-hidden': 'true' }, valores.map((v, i) => {
    const alt = Math.max(1.5, (A - 2) * v / max);
    return s('rect', { class: `${MEDIDAS[medida].cor}${i === cheio ? ' agora' : ''}`, x: i * passo, y: A - alt, width: Math.max(1, passo - 1.5), height: alt, rx: 1 });
  }));
}
