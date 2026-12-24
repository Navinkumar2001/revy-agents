// Um item da fila, desenhado igual em todo agente: no chat comum (a fila do navegador, `fila-envio.mjs`) e na conversa de card
// (a mensagem que já foi à esteira e espera o agente ler entre um passo e outro). Clicar abre Rodar agora, Editar e Tirar.
// O que cada ação faz fica com quem chama; aqui só o desenho. Sem estado: quem chama guarda se o item está aberto.

import { tx } from './idioma.mjs';
const criar = (doc, tag, texto, classe) => {
  const n = doc.createElement(tag);
  if (texto != null) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
};

export const ACOES_DA_FILA = Object.freeze([
  ['agora', tx('Rodar agora'), 'cv-fila-agora'],
  ['editar', tx('Editar'), 'cv-fila-editar'],
  ['tirar', tx('Tirar'), 'cv-fila-tirar'],
]);

// A dica do item que pode passar na frente. No teclado é o Esc; no toque (ou na tela estreita, onde quase sempre é toque) não
// há Esc, e o que vale é tocar no item, que abre o Rodar agora.
export const TOQUE = '(hover: none), (max-width: 520px)';
export const dicaRodarAgora = (janela = globalThis) => (janela.matchMedia?.(TOQUE).matches ? tx('Na fila · toque para rodar agora') : tx('Na fila · Esc para rodar agora'));

// Os anexos do item numa linha discreta: formato e nome de cada um. `anexos`: [{ nome, formato }].
export function linhaDeAnexos(doc, anexos) {
  const ul = criar(doc, 'ul', null, 'cv-fila-anexos');
  ul.setAttribute('aria-label', anexos.length === 1 ? tx('1 anexo') : tx`${anexos.length} anexos`);
  for (const a of anexos) {
    const li = criar(doc, 'li', null, 'cv-fila-anexo');
    li.append(criar(doc, 'span', String(a.formato || '').toUpperCase().slice(0, 4), 'cv-fila-anexo-selo'), criar(doc, 'span', a.nome, 'cv-fila-anexo-nome'));
    li.title = a.nome;
    ul.append(li);
  }
  return ul;
}

// Monta o item dentro de `alvo` (o <li> da fila comum ou a bolha da mensagem do card) e devolve { gatilho, acoes }.
// - `texto`: o item ainda não está na conversa e a bolha tracejada é dele (chat comum). Sem `texto`, o alvo já mostra a
//   mensagem (card): a dica entra no fim da bolha dela (`.cv-corpo`), com a classe `cv-fila-card`, e tocar na bolha vale
//   como tocar na dica. Nos dois o desenho é um só: texto, anexos e dica dentro da mesma bolha tracejada.
// - `anexos`: [{ nome, formato }] que vão junto quando o item rodar. No card, a linha deles só aparece enquanto a mensagem
//   espera (conversa.css); lida, a mensagem volta a mostrar as miniaturas de sempre.
// - `acoes`: { agora, editar, tirar }, funções. A que falta não aparece; sem nenhuma, a dica fica parada.
// - `aberto` e `aoAlternar`: quem chama decide se as ações aparecem.
// - `citada`: a pergunta que o `texto` responde (cartão de pergunta), pequena em cima dele.
export function itemDaFila(alvo, { texto, citada, anexos = [], dica, aberto = false, acoes = {}, aoAlternar } = {}) {
  const doc = alvo.ownerDocument;
  const temAcoes = ACOES_DA_FILA.some(([chave]) => typeof acoes[chave] === 'function');
  let gatilho;
  if (texto != null) {
    gatilho = criar(doc, 'button', null, 'cv-fila-bolha');
    if (citada) gatilho.append(criar(doc, 'span', citada, 'cv-citada'));
    if (texto) gatilho.append(criar(doc, 'span', texto, 'cv-fila-texto'));
    if (anexos.length) gatilho.append(linhaDeAnexos(doc, anexos));
    gatilho.append(criar(doc, 'small', dica, 'cv-fila-dica'));
  } else {
    gatilho = criar(doc, 'button', dica, 'cv-fila-card cv-fila-dica');
    const bolha = bolhaDaMensagem(alvo);
    // Quem chama pode desenhar o item de novo (o aviso não foi): a linha de anexos e a da dica de antes saem.
    bolha.querySelectorAll(':scope > .cv-fila-anexos, :scope > .cv-fila-linha').forEach((n) => n.remove());
    if (anexos.length) bolha.append(linhaDeAnexos(doc, anexos));
    // A dica numa linha própria; quem tira a dica (`.cv-fila-card`) deixa a linha vazia, que não ocupa altura.
    const linha = criar(doc, 'span', null, 'cv-fila-linha');
    linha.append(gatilho);
    bolha.append(linha);
    bolha.addEventListener('click', (e) => { if (gatilho.isConnected && !gatilho.disabled && !e.target.closest('a,button')) gatilho.click(); });
  }
  gatilho.type = 'button';
  gatilho.disabled = !temAcoes;
  if (temAcoes) gatilho.setAttribute('aria-expanded', String(aberto));
  alvo.classList.toggle('aberto', Boolean(aberto && temAcoes));
  const caixa = criar(doc, 'div', null, 'cv-fila-acoes');
  for (const [chave, rotulo, classe] of ACOES_DA_FILA) {
    if (typeof acoes[chave] !== 'function') continue;
    const b = criar(doc, 'button', rotulo, classe);
    b.type = 'button';
    b.addEventListener('click', (e) => { e.stopPropagation(); acoes[chave](); });
    caixa.append(b);
  }
  gatilho.addEventListener('click', () => {
    if (!temAcoes) return;
    const abrir = !alvo.classList.contains('aberto');
    alvo.classList.toggle('aberto', abrir);
    gatilho.setAttribute('aria-expanded', String(abrir));
    aoAlternar?.(abrir);
  });
  if (texto != null) alvo.append(gatilho);
  if (temAcoes) alvo.append(caixa);
  return { gatilho, acoes: caixa };
}

// A bolha da mensagem do card. Mensagem só de anexo não tem bolha (conversa.js montarFala): ganha uma, que só aparece
// enquanto a mensagem espera (`cv-fila-so-anexo`, conversa.css).
function bolhaDaMensagem(alvo) {
  const corpo = alvo.querySelector('.cv-corpo');
  if (corpo) return corpo;
  const nova = criar(alvo.ownerDocument, 'div', null, 'cv-corpo cv-fila-so-anexo');
  (alvo.querySelector('.cv-user-col') ?? alvo).append(nova);
  return nova;
}
