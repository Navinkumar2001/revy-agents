// A fala do agente escrita aos poucos (card 21, entrega 4). Uma peça só, para todo agente e os dois motores: o servidor pode
// mandar em pedaços ou tudo de uma vez, a tela escreve no mesmo ritmo. Quem desenha o markdown é a conversa (`desenhar`); aqui o
// desenho inteiro é desmontado e volta letra por letra, então a formatação já nasce certa e nenhuma marca crua aparece. Os nós
// que já estão na tela ficam: texto novo só estende o fim, e a versão gravada continua no mesmo ponto.
// Sem import do DOM: relógio, quadro e documento vêm por parâmetro, para o teste rodar no node.
import { textoVisto } from './conversa-lugar.mjs';

const RITMO = 75; // letras por segundo
const ATRASO_S = 1.5; // com mais que isto por escrever, acelera na medida do que falta
// O que se escreve por dentro. O resto (linha de tabela, botão, cartão de arquivo ou de pergunta) entra inteiro na vez dele.
const POR_DENTRO = /^(?:P|UL|OL|LI|H[1-6]|BLOCKQUOTE|PRE|CODE|STRONG|EM|A|TABLE|THEAD|TBODY)$/;
const porDentro = (no) => POR_DENTRO.test(no.tagName) || (no.tagName === 'DIV' && no.classList.contains('cv-tabela'));

// ---- o desenho como lista de peças: { tipo, no, n (letras), assin, filhos? } ----
function desmontar(pai) {
  return [...pai.childNodes].map((no) => {
    no.remove();
    if (no.nodeType === 3) return { tipo: 'texto', no, texto: no.data, n: no.data.length };
    if (!porDentro(no)) return { tipo: 'inteira', no, assin: no.outerHTML, n: no.tagName === 'TR' ? Math.max(1, no.textContent.length) : 1 };
    const assin = no.tagName + [...no.attributes].map((a) => ` ${a.name}=${a.value}`).join(''), filhos = desmontar(no);
    return { tipo: 'aberta', no, assin, filhos, n: Math.max(1, somar(filhos)) };
  }).filter((p) => p.tipo !== 'texto' || p.n);
}
const somar = (pecas) => pecas.reduce((s, p) => s + p.n, 0);
// O desenho novo fica com os nós do que já estava, peça por peça; o nó que não serve mais sai. Devolve se nada mudou.
// A peça inteira só fica se o que vem antes dela também não mudou: o "Copiar" de uma tabela que cresceu copiaria a de antes.
function aproveitar(velhas, novas) {
  let igual = velhas.length === novas.length, anterior = true;
  novas.forEach((p, i) => {
    const v = velhas[i];
    let mesma = false;
    if (v && v.tipo === p.tipo && v.assin === p.assin && (p.tipo !== 'inteira' || anterior)) {
      p.no = v.no; v.ficou = true;
      mesma = p.tipo === 'texto' ? v.texto === p.texto : p.tipo === 'aberta' ? aproveitar(v.filhos, p.filhos) : true;
    }
    anterior = mesma; igual &&= mesma;
  });
  for (const v of velhas) if (!v.ficou) v.no.remove();
  return igual;
}
// O corte não separa as partes de um emoji nem a letra do acento.
const COLA = /[\udc00-\udfff\u200d\ufe0e\ufe0f\u0300-\u036f]/, TOM = /^\ud83c[\udffb-\udfff]/;
function cortar(texto, n) {
  let k = Math.min(n, texto.length);
  while (k > 0 && k < texto.length && (COLA.test(texto[k]) || texto[k - 1] === '\u200d' || TOM.test(texto.slice(k, k + 2)))) k++;
  return k;
}
// Põe em `pai` as primeiras `resta` letras das peças. O que já está pronto não é tocado; nó de fora (o Continuar) fica onde está.
function montar(pai, pecas, resta) {
  let antes = null;
  for (const p of pecas) {
    if (resta <= 0 || (p.tipo === 'inteira' && resta < p.n)) { resta = 0; if (p.no.parentNode === pai) p.no.remove(); p.pronta = false; continue; }
    if (p.no.parentNode !== pai) pai.insertBefore(p.no, antes ? antes.nextSibling : pai.firstChild);
    if (!p.pronta) {
      if (p.tipo === 'texto') escreverNo(p.no, p.texto.slice(0, cortar(p.texto, resta)));
      else if (p.tipo === 'aberta') montar(p.no, p.filhos, resta);
      p.pronta = resta >= p.n;
    }
    antes = p.no; resta -= p.n;
  }
}
// Só mexe do ponto em que muda para a frente: trocar o texto inteiro perderia a seleção de quem está copiando.
function escreverNo(no, texto) {
  const tem = no.data;
  if (tem === texto) return;
  if (texto.startsWith(tem)) { no.appendData(texto.slice(tem.length)); return; }
  let k = 0; while (k < tem.length && tem[k] === texto[k]) k++;
  no.replaceData(k, tem.length - k, texto.slice(k));
}
// O cursor vai no fim do último parágrafo, item ou título; depois de código ou tabela, no fim da fala.
function porCursor(raiz, pecas, cursor) {
  let pai = raiz, lista = pecas;
  for (;;) {
    const p = lista.findLast((x) => x.no.parentNode === pai);
    if (p?.tipo !== 'aberta' || !/^(?:P|UL|OL|LI|H[1-6]|BLOCKQUOTE)$/.test(p.no.tagName)) break;
    pai = p.no; lista = p.filhos;
  }
  if (cursor.parentNode !== pai || cursor.nextSibling) pai.append(cursor);
}

// O escritor de um elemento de fala.
//  alvo(texto): o texto todo que já chegou. O que já está na tela fica; só some o que o desenho novo não tem mais.
//    `aberto`: ainda vem mais (o cursor espera no fim). `elemento`/`desenhar`: a fala mudou de lugar (o texto ao vivo virou a
//    resposta gravada): os mesmos nós seguem para lá, do ponto em que estavam.
//    `desde`: letras do texto que a pessoa já via em outro lugar (jaVisto): a escrita começa depois delas.
//  terminar(): mostra tudo na hora. `revelado`: quantas letras estão na tela; só diminui se o texto inteiro ficar menor que isso.
//  soltar(): para de escrever sem mostrar o resto (o texto saiu da tela); o próximo `alvo` continua dali.
export function escreverAosPoucos(elemento, {
  desenhar, agora = () => performance.now(), quadro = (f) => requestAnimationFrame(f),
  reduzido = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  cursor = null, aoTerminar = () => {},
} = {}) {
  let pecas = [], total = 0, pos = 0, texto = null, aberto = false, ultimo = 0, vez = 0, rodando = false;
  function pintar() {
    montar(elemento, pecas, Math.floor(pos));
    const escrevendo = aberto || pos < total;
    if (cursor) { if (escrevendo) porCursor(elemento, pecas, cursor); else cursor.remove(); }
    // O leitor de tela espera a fala inteira em vez de anunciar letra por letra.
    if (escrevendo) elemento.setAttribute('aria-busy', 'true'); else elemento.removeAttribute('aria-busy');
  }
  function parar() { vez++; rodando = false; }
  function fechar() { parar(); aoTerminar(!aberto); } // alcançou o que chegou; com `aberto`, ainda vem mais
  function rodar() {
    if (rodando) return;
    rodando = true; ultimo = agora();
    const minha = ++vez;
    const passo = () => {
      if (minha !== vez) return;
      if (elemento.isConnected === false) return escritor.terminar(); // a conversa saiu da tela: ninguém vê a escrita
      const t = agora(), falta = total - pos;
      pos = Math.min(total, pos + Math.max(RITMO, falta / ATRASO_S) * Math.max(0, t - ultimo) / 1000); ultimo = t;
      pintar();
      if (pos < total) quadro(passo); else fechar();
    };
    quadro(passo);
  }
  const escritor = {
    alvo(novo, o = {}) {
      const mudou = o.elemento && o.elemento !== elemento;
      if (novo === texto && !mudou && (o.aberto ?? false) === aberto) return;
      if (o.desenhar) desenhar = o.desenhar;
      const novas = desmontar(desenhar(novo));
      aproveitar(pecas, novas);
      if (mudou) { elemento.removeAttribute('aria-busy'); elemento = o.elemento; }
      pecas = novas; total = somar(novas); texto = novo; aberto = o.aberto ?? false;
      pos = reduzido ? total : Math.min(total, Math.max(pos, o.desde ?? 0, 1)); // a primeira letra entra já: balão vazio não aparece
      pintar();
      if (pos < total) rodar(); else fechar();
    },
    terminar() { if (pos >= total && !rodando) return; pos = total; pintar(); fechar(); },
    soltar() { parar(); texto = null; elemento.removeAttribute('aria-busy'); },
    get revelado() { return Math.floor(pos); },
    get inteiro() { return pos >= total; },
    get escrevendo() { return rodando; },
  };
  return escritor;
}

// A mesma fala, ainda que uma das duas esteja incompleta ou com marca que não se vê: começam igual.
export function mesmaFala(a, b) {
  const x = textoVisto(a), y = textoVisto(b), minimo = Math.min(20, x.length, y.length);
  let k = 0; while (k < minimo && x[k] === y[k]) k++;
  return minimo > 0 && k === minimo;
}

// O fim do texto que ainda chega, sem o que pode virar outra coisa: "- ", "1.", "##", a cerca do código, o cabeçalho de uma tabela
// sem o separador, "[nome](https://…" pela metade, "Fonte:" e "MEDIA:". Espera o pedaço seguinte em vez de piscar cru.
const MARCA_SOLTA = /^\s*(?:#{1,6}|[-*+>]|[-*_]{2,}|\d{1,3}[.)]?|`{1,2}|```.*)\s*$/;
export function semPontaCrua(texto) {
  const linhas = String(texto ?? '').split('\n');
  const dentroDeCodigo = linhas.slice(0, -1).filter((l) => l.startsWith('```')).length % 2 === 1;
  let fim = linhas.pop();
  if (dentroDeCodigo) return [...linhas, ...(/^`{1,3}\s*$/.test(fim) ? [] : [fim])].join('\n');
  let k = 0; while (k < linhas.length && linhas[linhas.length - 1 - k].trimStart().startsWith('|')) k++;
  if (fim.trimStart().startsWith('|')) { if (k < 2) linhas.length -= k; return linhas.join('\n'); }
  if (!fim.trim() && k === 1) { linhas.pop(); return linhas.join('\n'); }
  fim = fim.replace(/!?\[[^\]\n]{0,200}(?:\](?:\([^)\s]{0,500})?)?$/, '')
    .replace(/(^|[^\p{L}\p{N}_])_(?:[^\s_][^_\n]{0,80})?$/u, '$1')
    .replace(/(^\s*|[.!?)]["*_”’]*\s+)F(?:o(?:n(?:t(?:e(?::\s*)?)?)?)?)?$/, '$1');
  if (/^ {0,3}M(?:E(?:D(?:I(?:A(?::.*)?)?)?)?)?$/.test(fim) || MARCA_SOLTA.test(fim)) return linhas.join('\n');
  return [...linhas, fim].join('\n');
}

// O bloco ao vivo pode mostrar mais de um texto, um embaixo do outro. Quando um deles muda de fala, o outro já estava na tela:
// quantas letras de `texto` a escrita `w` (ou o retrato dela) já mostrava. Escrever de novo o que a pessoa leu é piscar.
export function jaVisto(w, texto) {
  const antes = textoVisto(w?.texto), novo = textoVisto(texto), em = novo ? antes.indexOf(novo.slice(0, 40)) : -1;
  return em < 0 ? 0 : Math.max(0, (w.inteiro ? antes.length : w.revelado) - em);
}
const retrato = (w) => (w ? { texto: w.texto, inteiro: w.inteiro, revelado: w.revelado } : null);

const RECENTE_MS = 60_000;
// As escritas da conversa. O escritor mora na fala (`_escrita`): a do turno em curso, no bloco ao vivo; quando a resposta gravada
// entra no lugar dele, passa para ela.
//  `cursor()`: um cursor novo. `aoTerminar(fala)`: a fala está inteira na tela (os cartões dela já existem para quem os procura).
export function criarEscritas({ cursor = () => null, aoTerminar = () => {}, documento = globalThis.document, reduzido, ...relogio } = {}) {
  const todas = new Set();
  // Aba escondida não tem quadro: o texto que chega entra inteiro, e o que estava no meio termina antes de sair de vista.
  documento?.addEventListener?.('visibilitychange', () => { if (documento.hidden) terminarTudo(); });
  function terminarTudo() { for (const w of [...todas]) w.terminar(); }
  function novo(elemento, fala) {
    const quieto = reduzido?.() ?? globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const w = escreverAosPoucos(elemento, { ...relogio, reduzido: quieto, cursor: cursor(), aoTerminar: (inteira) => { todas.delete(w); if (inteira) aoTerminar(w.fala); } });
    w.fala = fala;
    return w;
  }
  function escrever(w, texto, desenhado, o) {
    w.texto = texto;
    todas.add(w);
    const repor = guardarSelecao(o.elemento);
    w.alvo(desenhado, o); repor(o.elemento);
    if (documento?.hidden) w.terminar();
    if (!w.escrevendo) todas.delete(w);
  }
  // Em `corpo` (já desenhado inteiro), a fala `el` é escrita do ponto em que a mesma fala estava em `de`, ou do começo.
  function corpoDe(el, corpo, texto, de, desde = 0) {
    let w = de?._escrita;
    if (w && mesmaFala(w.texto, texto)) { if (de !== el) de._visto = retrato(w); de._escrita = undefined; } else w = novo(corpo, el);
    w.fala = el; el._escrita = w;
    escrever(w, texto, texto, { elemento: corpo, desenhar: () => corpo, desde });
  }
  return {
    // O texto ao vivo do turno, em `elemento` (dentro da fala `fala`). `texto`: o que chegou; `desenhado`: o que se desenha dele.
    vivo(fala, elemento, texto, { desenhado = texto, aberto = false, desenhar }) {
      let w = fala._escrita;
      if (!String(desenhado ?? '').trim()) { if (w) { w.soltar(); todas.delete(w); } elemento.replaceChildren(); return; }
      let desde = 0;
      if (!w || !mesmaFala(w.texto, texto)) { desde = jaVisto(w ?? fala._visto, texto); w?.soltar(); todas.delete(w); elemento.replaceChildren(); w = fala._escrita = novo(elemento, fala); }
      fala._visto = undefined;
      escrever(w, texto, desenhado, { elemento, aberto, desenhar, desde });
    },
    // `fala` vai receber os filhos de `nova` (a gravada, já desenhada). Se ela é o bloco ao vivo ou foi escrita aqui, o texto
    // continua de onde estava, mesmo que a escrita já tivesse alcançado o fim: só o que falta é escrito. Chamar antes da troca; a função devolvida, depois dela, repõe a seleção de quem copiava.
    trocar(fala, nova) {
      const w = fala._escrita, corpo = nova.querySelector(':scope > .cv-corpo'), texto = nova._texto;
      if (!fala.classList.contains('digitando') && !w?.escrevendo && !(w && mesmaFala(w.texto, texto))) { fala._escrita = undefined; return () => {}; }
      const repor = guardarSelecao(fala.querySelector('.cv-parcial') ?? fala.querySelector(':scope > .cv-corpo'));
      const desde = jaVisto(w, texto);
      if (w && !mesmaFala(w.texto, texto)) { w.soltar(); todas.delete(w); fala._escrita = undefined; }
      // Sem texto nenhum (o bloco que só trabalhou), não há o que escrever.
      if (corpo && String(texto ?? '').trim()) corpoDe(fala, corpo, texto, fala, desde);
      return () => corpo && repor(corpo);
    },
    // Fala nova que acabou de entrar pronta na conversa. `de`: o bloco ao vivo, se era ele que a escrevia. `quando`: a hora dela;
    // a que chega atrasada (a aba dormiu, a rede voltou) é histórico e fica inteira.
    nova(fala, { de = null, quando } = {}) {
      const corpo = fala.querySelector(':scope > .cv-corpo'), texto = fala._texto;
      if (!corpo || !String(texto ?? '').trim()) return;
      const segue = Boolean(de?._escrita) && mesmaFala(de._escrita.texto, texto);
      if (!segue && Number.isFinite(quando) && quando > 0 && Date.now() - quando > RECENTE_MS) return;
      corpoDe(fala, corpo, texto, segue ? de : null, segue ? 0 : jaVisto(de?._escrita, texto));
    },
    terminar(fala) { fala?._escrita?.terminar(); },
    terminarTudo,
    get escrevendo() { return todas.size > 0; },
  };
}
// Quem está copiando não perde a seleção quando o texto muda de lugar (o ao vivo virou o gravado) ou de forma (a primeira frase
// ganhou o negrito da manchete): guarda o trecho em letras e o repõe se ele se soltou.
function guardarSelecao(raiz) {
  const s = globalThis.getSelection?.();
  if (!raiz || !s || s.isCollapsed || !raiz.contains(s.anchorNode) || !raiz.contains(s.focusNode)) return () => {};
  const letras = (no, k) => { const r = document.createRange(); r.setStart(raiz, 0); r.setEnd(no, k); return r.toString().length; };
  const pontas = [letras(s.anchorNode, s.anchorOffset), letras(s.focusNode, s.focusOffset)], trecho = s.toString();
  return (agora) => {
    if (s.toString() === trecho && agora.contains(s.anchorNode)) return;
    const [a, b] = pontas.map((n) => { const w = document.createTreeWalker(agora, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) { if (n <= t.length) return [t, n]; n -= t.length; } return null; });
    if (a && b) s.setBaseAndExtent(...a, ...b);
  };
}

// O dono parou o turno: a resposta é só "_Parado a pedido._", e o que ele já tinha escrito fica acima dela, na mesma fala.
export function comOQueDisse(dito, texto) {
  const d = String(dito ?? '').trimEnd();
  if (d.endsWith(`\n\n${texto}`)) return d; // já juntado: a conversa foi relida
  if (!d.trim() || !/^_Parado a pedido[. ]/.test(String(texto ?? ''))) return texto;
  return `${d}${d.split('\n').filter((l) => l.startsWith('```')).length % 2 ? '\n```' : ''}\n\n${texto}`;
}

// Quem rola para cima enquanto a fala cresce: a cada quadro a conversa volta ao fim, e um gesto pequeno (perto do fim) nunca
// soltava. `subindo()` diz se a pessoa rolou para cima agora há pouco.
export function vigiarSubida(rolagem, { agora = () => performance.now(), aoSubir = () => {} } = {}) {
  let em = -Infinity, y = null, barra = false;
  const subiu = () => { if (rolagem.scrollTop <= 0) return; em = agora(); aoSubir(); };
  const passivo = { passive: true };
  rolagem.addEventListener('wheel', (e) => { if (e.deltaY < 0) subiu(); else if (e.deltaY > 0) em = -Infinity; }, passivo);
  rolagem.addEventListener('touchstart', (e) => { y = e.touches[0]?.clientY ?? null; }, passivo);
  rolagem.addEventListener('touchmove', (e) => { const n = e.touches[0]?.clientY; if (y !== null && n > y) subiu(); else if (n < y) em = -Infinity; y = n; }, passivo);
  // Teclado (fora de um campo) e a barra de rolagem, que é o próprio elemento e não um filho.
  rolagem.addEventListener('keydown', (e) => { if (/^(?:PageUp|ArrowUp|Home)$/.test(e.key) && !e.target?.closest?.('input, textarea, select')) subiu(); });
  rolagem.addEventListener('pointerdown', (e) => { barra = e.target === rolagem; }, passivo);
  for (const tipo of ['pointerup', 'pointercancel']) globalThis.addEventListener?.(tipo, () => { barra = false; }, passivo);
  return () => barra || agora() - em < 400;
}
