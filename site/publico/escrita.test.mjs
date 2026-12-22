// A escrita aos poucos com relógio, quadro e DOM de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { comOQueDisse, criarEscritas, escreverAosPoucos, jaVisto, mesmaFala, semPontaCrua, vigiarSubida } from './escrita.mjs';

// ---- o mínimo de DOM que a escrita usa ----
class No {
  constructor() { this.parentNode = null; }
  remove() { const f = this.parentNode?.childNodes; if (f) f.splice(f.indexOf(this), 1); this.parentNode = null; }
  get nextSibling() { const f = this.parentNode?.childNodes; return f?.[f.indexOf(this) + 1] ?? null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n.raiz === true; }
}
class Texto extends No {
  constructor(t) { super(); this.nodeType = 3; this.data = t; this.trocas = 0; }
  appendData(t) { this.data += t; }
  replaceData(i, n, t) { this.trocas++; this.data = this.data.slice(0, i) + t + this.data.slice(i + n); }
  get textContent() { return this.data; }
  get outerHTML() { return this.data; }
}
class El extends No {
  constructor(tag, attrs = {}) { super(); this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = { ...attrs }; this.childNodes = []; }
  get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
  setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k] ?? null; } removeAttribute(k) { delete this.attrs[k]; }
  get classList() { return { contains: (c) => (this.attrs.class ?? '').split(' ').includes(c) }; }
  get firstChild() { return this.childNodes[0] ?? null; }
  insertBefore(n, ref) { n.remove(); const i = ref ? this.childNodes.indexOf(ref) : this.childNodes.length; this.childNodes.splice(i, 0, n); n.parentNode = this; }
  append(...ns) { for (const n of ns) this.insertBefore(typeof n === 'string' ? new Texto(n) : n, null); }
  replaceChildren(...ns) { for (const n of [...this.childNodes]) n.remove(); this.append(...ns); }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  querySelector(s) { const c = s.replace(':scope > .', ''); return this.childNodes.find((n) => n.classList?.contains(c)) ?? null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  get outerHTML() { return `<${this.tagName.toLowerCase()}${this.attributes.map((a) => ` ${a.name}="${a.value}"`).join('')}>${this.childNodes.map((n) => n.outerHTML).join('')}</>`; }
}
const h = (tag, ...filhos) => { const e = new El(tag); e.append(...filhos); return e; };
const palco = () => { const r = new El('main'); r.raiz = true; const e = new El('div'); r.append(e); return e; };
// Um markdown de brinquedo: "**x**" no começo da linha é negrito, "- " item, "[botao]" uma peça inteira.
function desenhar(texto) {
  const f = new El('div'); let ul = null;
  for (const l of texto.split('\n').filter(Boolean)) {
    if (l.startsWith('- ')) { if (!ul) { ul = h('ul'); f.append(ul); } ul.append(h('li', l.slice(2))); continue; }
    ul = null;
    if (l === '[botao]') { f.append(h('button', 'Copiar')); continue; }
    const m = /^\*\*(.+?)\*\*(.*)$/.exec(l);
    f.append(m ? h('p', h('strong', m[1]), ...(m[2] ? [m[2]] : [])) : h('p', l));
  }
  return f;
}
function relogio() {
  let t = 0, fila = [];
  return { agora: () => t, quadro: (f) => fila.push(f), parado: () => fila.length === 0,
    andar(ms, passo = 16) { for (const fim = t + ms; t < fim;) { t = Math.min(fim, t + passo); const agora = fila; fila = []; for (const f of agora) f(); } } };
}
const montar = (o = {}) => { const r = relogio(), el = palco(); return { r, el, w: escreverAosPoucos(el, { desenhar, agora: r.agora, quadro: r.quadro, reduzido: false, ...o }) }; };
const LONGO = 'x'.repeat(100);

test('escreve entre 60 e 90 letras por segundo, uma letra na hora, e chega ao fim', () => {
  const { r, el, w } = montar();
  w.alvo(LONGO); assert.equal(el.textContent.length, 1, 'nunca um balão vazio');
  r.andar(1000); assert.ok(w.revelado >= 60 && w.revelado <= 90, String(w.revelado)); assert.equal(el.textContent.length, w.revelado);
  r.andar(1000); assert.equal(el.textContent, LONGO); assert.ok(r.parado(), 'parou de pedir quadro');
});

test('com muito por escrever, acelera; o revelado nunca diminui', () => {
  const { r, w } = montar();
  w.alvo('y'.repeat(3000)); const curva = [];
  for (let i = 0; i < 600; i++) { r.andar(16); curva.push(w.revelado); }
  assert.ok(curva.every((n, i) => !i || n >= curva[i - 1]));
  assert.ok(curva[62] > 600, `1 s: ${curva[62]}`); assert.ok(curva[62] < 3000); assert.equal(curva.at(-1), 3000);
});

test('texto novo estende o fim: os parágrafos prontos e o nó de texto são os mesmos, sem reescrever', () => {
  const { r, el, w } = montar();
  w.alvo('**Pronto.** Li tudo.\n- um\n- do'); r.andar(5000);
  const [p, ul] = el.childNodes, li = ul.childNodes[1], no = li.childNodes[0];
  w.alvo('**Pronto.** Li tudo.\n- um\n- dois\nFim da lista.'); r.andar(5000);
  assert.deepEqual([el.childNodes[0], el.childNodes[1], ul.childNodes[1], li.childNodes[0]], [p, ul, li, no]);
  assert.equal(no.trocas, 0); assert.equal(el.textContent, 'Pronto. Li tudo.umdoisFim da lista.');
});

test('a formatação aparece já pronta e a marca crua nunca', () => {
  const { r, el, w } = montar();
  w.alvo('**Tudo certo aqui.** E mais.\n- item um');
  for (let i = 0; i < 100; i++) { r.andar(16); assert.ok(!/[*-]/.test(el.textContent)); assert.equal(el.childNodes[0].childNodes[0].tagName, 'STRONG'); }
  assert.equal(el.childNodes[1].tagName, 'UL');
});

test('o desenho mudou no meio: fica o que é comum e a contagem não volta', () => {
  const { r, el, w } = montar();
  w.alvo('Li os arquivos. Falta um.'); r.andar(200); const antes = w.revelado, p = el.childNodes[0];
  w.alvo('**Li os arquivos.** Falta um.\nMais um.');
  assert.equal(w.revelado, antes); assert.equal(el.childNodes[0], p); assert.equal(el.textContent, 'Li os arquivos. Falta um.'.slice(0, antes));
});

test('terminar mostra tudo na hora, e o que chega depois volta a ser escrito', () => {
  const { r, el, w } = montar();
  w.alvo(LONGO); w.terminar(); assert.equal(el.textContent, LONGO); assert.ok(!w.escrevendo);
  w.alvo(LONGO + LONGO); assert.equal(w.revelado, 100); r.andar(300); assert.ok(w.revelado > 100 && w.revelado < 200);
});

test('movimento reduzido: inteiro na hora, sem pedir quadro', () => {
  const { r, el, w } = montar({ reduzido: true });
  w.alvo(LONGO); assert.equal(el.textContent, LONGO); assert.ok(r.parado());
});

test('quadros parados por muito tempo: o primeiro quadro da volta alcança o fim', () => {
  const { r, el, w } = montar();
  w.alvo('z'.repeat(2000)); r.andar(30_000, 30_000); assert.equal(el.textContent.length, 2000);
});

test('fora da tela, termina no quadro seguinte', () => {
  const { r, el, w } = montar();
  w.alvo(LONGO); el.remove(); r.andar(16); assert.equal(el.textContent, LONGO); assert.ok(r.parado());
});

test('emoji e acento não saem partidos', () => {
  const { r, el, w } = montar(); const t = 'a👩🏽‍💻e\u0301👍🏽b';
  w.alvo(t); const vistos = new Set();
  for (let i = 0; i < 60; i++) { r.andar(5, 5); vistos.add(el.textContent); }
  assert.deepEqual([...vistos], ['a', 'a👩🏽‍💻', 'a👩🏽‍💻e\u0301', 'a👩🏽‍💻e\u0301👍🏽', t]);
});

test('peça inteira entra na vez dela e é trocada se o que veio antes mudou', () => {
  const { r, el, w } = montar();
  w.alvo('abc\n[botao]'); assert.equal(el.childNodes.length, 1); r.andar(1000);
  const b = el.childNodes[1]; assert.equal(b.tagName, 'BUTTON');
  w.alvo('abc\n[botao]\nfim'); r.andar(1000); assert.equal(el.childNodes[1], b, 'nada antes mudou: a mesma');
  w.alvo('abcd\n[botao]\nfim'); r.andar(1000); assert.notEqual(el.childNodes[1], b); assert.equal(el.childNodes.length, 3);
});

test('nó de fora (o Continuar) fica onde está, com o texto acima dele', () => {
  const { r, el, w } = montar();
  w.alvo('um\ndois'); const pe = h('nav', '!'); el.append(pe); r.andar(1000);
  assert.deepEqual(el.childNodes.map((n) => n.textContent), ['um', 'dois', '!']);
});

test('o cursor segue o fim enquanto há o que vir, e sai no fim', () => {
  const cursor = new El('span'), { r, el, w } = montar({ cursor });
  w.alvo('- um', { aberto: true }); r.andar(1000);
  assert.equal(cursor.parentNode.tagName, 'LI'); assert.equal(el.getAttribute('aria-busy'), 'true');
  w.alvo('- um\nfim'); assert.ok(cursor.parentNode); r.andar(1000);
  assert.equal(cursor.parentNode, null); assert.equal(el.getAttribute('aria-busy'), null);
});

// ---- as escritas da conversa ----
const fala = (texto, classe = 'assistant') => { const f = new El('div', { class: classe }), c = desenhar(texto); c.setAttribute('class', 'cv-corpo'); f.append(c); f._texto = texto; return f; };
function conversa(o = {}) {
  const r = relogio(), raiz = new El('main'); raiz.raiz = true; const ouvintes = [], fins = [];
  const documento = { hidden: false, addEventListener: (_, f) => ouvintes.push(f) };
  const escritas = criarEscritas({ agora: r.agora, quadro: r.quadro, reduzido: () => false, documento, aoTerminar: (f) => fins.push(f), ...o });
  const vivo = new El('div', { class: 'digitando' }), parcial = new El('div'); vivo.append(parcial); raiz.append(vivo);
  return { r, raiz, escritas, vivo, parcial, fins, documento, avisar: () => ouvintes.forEach((f) => f()) };
}
const trocar = (c, nova) => { const pronto = c.escritas.trocar(c.vivo, nova); c.vivo.setAttribute('class', 'assistant'); c.vivo.replaceChildren(...nova.childNodes); pronto(); return c.vivo.querySelector(':scope > .cv-corpo'); };

test('a gravada continua do ponto em que o texto ao vivo estava, com os mesmos nós', () => {
  const c = conversa(), t = 'Li os três arquivos e está tudo em dia por aqui.';
  c.escritas.vivo(c.vivo, c.parcial, t.slice(0, 30), { aberto: true, desenhar }); c.r.andar(200);
  const n = c.parcial.textContent.length, p = c.parcial.childNodes[0]; assert.ok(n > 5 && n < 30);
  const corpo = trocar(c, fala(t));
  assert.equal(corpo.textContent, t.slice(0, n)); assert.equal(corpo.childNodes[0], p);
  c.r.andar(3000); assert.equal(corpo.textContent, t); assert.deepEqual(c.fins, [c.vivo]);
});

test('resposta de uma vez, sem texto ao vivo antes: escrita do começo', () => {
  const c = conversa(), corpo = trocar(c, fala(LONGO));
  assert.equal(corpo.textContent.length, 1); c.r.andar(3000); assert.equal(corpo.textContent, LONGO);
});

test('o texto ao vivo saiu da tela antes de a gravada chegar: ela não recomeça', () => {
  const c = conversa(), t = 'Oi! Tudo bem por aqui, e você?';
  c.escritas.vivo(c.vivo, c.parcial, t, { desenhar }); c.r.andar(3000);
  c.escritas.vivo(c.vivo, c.parcial, '', { desenhar }); assert.equal(c.parcial.childNodes.length, 0);
  assert.equal(trocar(c, fala(t)).textContent, t);
});

test('outra fala no mesmo bloco ao vivo começa do zero', () => {
  const c = conversa();
  c.escritas.vivo(c.vivo, c.parcial, 'Primeira fala inteira, bem comprida.', { desenhar }); c.r.andar(3000);
  c.escritas.vivo(c.vivo, c.parcial, 'Agora outra coisa.', { aberto: true, desenhar }); assert.equal(c.parcial.textContent, 'A');
});

test('fala nova é escrita; a que já estava ao vivo continua; a antiga entra inteira', () => {
  const c = conversa(), a = fala(LONGO), b = fala('Isto já estava sendo escrito.'), v = fala(LONGO); c.raiz.append(a, b, v);
  c.escritas.nova(a, { quando: Date.now() }); assert.equal(a.textContent.length, 1);
  c.escritas.vivo(c.vivo, c.parcial, b._texto, { desenhar }); c.r.andar(200); const n = c.parcial.textContent.length;
  c.escritas.nova(b, { de: c.vivo, quando: Date.now() }); assert.equal(b.textContent.length, n); assert.equal(c.parcial.textContent, '');
  c.escritas.nova(v, { quando: Date.now() - 3_600_000 }); assert.equal(v.textContent, LONGO);
});

test('trocar uma fala que já estava pronta não a escreve de novo', () => {
  const c = conversa(), pronta = fala('um'); c.raiz.append(pronta);
  const nova = fala('um e dois'); c.escritas.trocar(pronta, nova); assert.equal(nova.textContent, 'um e dois');
});

test('a gravada traz mais que a fala já escrita até o fim: só o que falta é escrito, nos mesmos nós', () => {
  const c = conversa(), t = 'Li os três arquivos e está tudo em dia.', corpo = trocar(c, fala(t)); c.r.andar(3000);
  const p = corpo.childNodes[0]; assert.equal(corpo.textContent, t);
  const novo = trocar(c, fala(`${t} Falta só o endereço da Marta.`));
  assert.equal(novo.textContent, t); assert.equal(novo.childNodes[0], p);
  c.r.andar(3000); assert.equal(novo.textContent, `${t} Falta só o endereço da Marta.`);
  assert.equal(trocar(c, fala('Outra coisa, do servidor.')).textContent, 'Outra coisa, do servidor.', 'outra fala não é escrita de novo');
});

test('aba escondida: o que estava no meio termina e o que chega entra inteiro', () => {
  const c = conversa();
  c.escritas.vivo(c.vivo, c.parcial, LONGO, { aberto: true, desenhar }); assert.ok(c.escritas.escrevendo);
  c.documento.hidden = true; c.avisar(); assert.equal(c.parcial.textContent, LONGO); assert.ok(!c.escritas.escrevendo);
  c.escritas.vivo(c.vivo, c.parcial, LONGO + 'fim', { aberto: true, desenhar }); assert.equal(c.parcial.textContent, LONGO + 'fim');
});

test('terminarTudo acaba todas as falas', () => {
  const c = conversa(), a = fala(LONGO), b = fala(LONGO); c.raiz.append(a, b);
  c.escritas.nova(a); c.escritas.nova(b); c.escritas.terminarTudo();
  assert.equal(a.textContent + b.textContent, LONGO + LONGO);
});

test('mesmaFala: começo igual, sem contar o que não se vê', () => {
  assert.ok(mesmaFala('Oi', '**Oi** tudo')); assert.ok(mesmaFala('Li os três arquivos agora', 'Li os três arquivos agora mesmo'));
  assert.ok(!mesmaFala('Vou ler', 'Li tudo')); assert.ok(!mesmaFala('', 'x'));
});

test('semPontaCrua: segura o que ainda pode virar marca e solta o resto', () => {
  for (const [t, certo] of [['a\n- ', 'a'], ['a\n1.', 'a'], ['a\n##', 'a'], ['a\n```js', 'a'], ['a\n```js\nx\n``', 'a\n```js\nx'], ['a\n| b | c |', 'a'], ['a\n| b |\n|--', 'a'],
    ['a\n| b |\n|---|\n', 'a\n| b |\n|---|\n'], ['a\n| b |\n|---|\n| 1', 'a\n| b |\n|---|'], ['veja [o site](https://x', 'veja '], ['veja [o', 'veja '], ['uma _enfase', 'uma '],
    ['Li. Fonte:', 'Li. '], ['a\nMEDIA:/x/y', 'a'], ['nome_de_arquivo', 'nome_de_arquivo'], ['a\n- item', 'a\n- item'], ['tudo certo', 'tudo certo']]) assert.equal(semPontaCrua(t), certo, t);
});

test('comOQueDisse: o Parar guarda o que já tinha chegado; resposta de verdade não muda', () => {
  assert.equal(comOQueDisse('Li dois.', '_Parado a pedido._'), 'Li dois.\n\n_Parado a pedido._');
  assert.equal(comOQueDisse('x\n```js\ny', '_Parado a pedido._'), 'x\n```js\ny\n```\n\n_Parado a pedido._');
  assert.equal(comOQueDisse('Li dois.\n\n_Parado a pedido._', '_Parado a pedido._'), 'Li dois.\n\n_Parado a pedido._', 'uma vez só');
  assert.equal(comOQueDisse('', '_Parado a pedido._'), '_Parado a pedido._'); assert.equal(comOQueDisse('Li', 'Li dois.'), 'Li dois.');
});

test('vigiarSubida: só o gesto para cima conta, por um instante', () => {
  const ouvem = {}, r = relogio(); let vezes = 0;
  const subindo = vigiarSubida({ scrollTop: 50, addEventListener: (k, f) => { ouvem[k] = f; } }, { agora: r.agora, aoSubir: () => vezes++ });
  ouvem.wheel({ deltaY: 5 }); assert.ok(!subindo()); ouvem.wheel({ deltaY: -5 }); assert.ok(subindo()); assert.equal(vezes, 1);
  r.andar(500, 500); assert.ok(!subindo());
});

test('dois textos no bloco ao vivo: o que muda de fala não faz o outro ser escrito de novo', () => {
  const w = { texto: 'Li o arquivo inteiro.\n\nAgora vou **rodar** os testes.', inteiro: true, revelado: 0 };
  assert.equal(jaVisto(w, 'Agora vou rodar os testes.'), 'Agora vou rodar os testes.'.length, 'já estava todo à vista');
  assert.equal(jaVisto({ ...w, inteiro: false, revelado: 30 }, 'Agora vou rodar os testes.'), 30 - 'Li o arquivo inteiro. '.length, 'só o pedaço que já se via');
  assert.equal(jaVisto({ ...w, inteiro: false, revelado: 5 }, 'Agora vou rodar os testes.'), 0);
  assert.equal(jaVisto(w, 'Outra coisa.'), 0); assert.equal(jaVisto(null, 'x'), 0); assert.equal(jaVisto(w, ''), 0);
  const r = relogio(), el = palco(), e = escreverAosPoucos(el, { desenhar, agora: r.agora, quadro: r.quadro, reduzido: false });
  e.alvo('Agora vou rodar os testes.', { desde: 9 }); assert.equal(el.textContent, 'Agora vou');
  r.andar(2000); assert.equal(el.textContent, 'Agora vou rodar os testes.');
});
