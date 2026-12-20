// Um item da fila, desenhado igual em todo agente: no chat comum (a fila do navegador, `fila-envio.mjs`) e na conversa de card
// (a mensagem que já foi à esteira e espera o agente ler entre um passo e outro). Clicar abre Rodar agora, Editar e Tirar.
// O que cada ação faz fica com quem chama; aqui só o desenho. Sem estado: quem chama guarda se o item está aberto.

const criar = (doc, tag, texto, classe) => {
  const n = doc.createElement(tag);
  if (texto != null) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
};

export const ACOES_DA_FILA = Object.freeze([
  ['agora', 'Rodar agora', 'cv-fila-agora'],
  ['editar', 'Editar', 'cv-fila-editar'],
  ['tirar', 'Tirar', 'cv-fila-tirar'],
]);

// Os anexos do item numa linha discreta: formato e nome de cada um. `anexos`: [{ nome, formato }].
export function linhaDeAnexos(doc, anexos) {
  const ul = criar(doc, 'ul', null, 'cv-fila-anexos');
  ul.setAttribute('aria-label', anexos.length === 1 ? '1 anexo' : `${anexos.length} anexos`);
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
//   mensagem (card) e o gatilho é só a linha da dica, com a classe `cv-fila-card`.
// - `anexos`: [{ nome, formato }] que vão junto quando o item rodar.
// - `acoes`: { agora, editar, tirar }, funções. A que falta não aparece; sem nenhuma, a dica fica parada.
// - `aberto` e `aoAlternar`: quem chama decide se as ações aparecem.
export function itemDaFila(alvo, { texto, anexos = [], dica, aberto = false, acoes = {}, aoAlternar } = {}) {
  const doc = alvo.ownerDocument;
  const temAcoes = ACOES_DA_FILA.some(([chave]) => typeof acoes[chave] === 'function');
  let gatilho;
  if (texto != null) {
    gatilho = criar(doc, 'button', null, 'cv-fila-bolha');
    if (texto) gatilho.append(criar(doc, 'span', texto, 'cv-fila-texto'));
    if (anexos.length) gatilho.append(linhaDeAnexos(doc, anexos));
    gatilho.append(criar(doc, 'small', dica, 'cv-fila-dica'));
  } else {
    gatilho = criar(doc, 'button', dica, 'cv-fila-card');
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
  alvo.append(gatilho);
  if (temAcoes) alvo.append(caixa);
  return { gatilho, acoes: caixa };
}
