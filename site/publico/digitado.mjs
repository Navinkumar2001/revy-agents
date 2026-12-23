// O que a pessoa digitou no campo da conversa, letra a letra. O agente que age sozinho só usa sem perguntar o endereço que ela mesma
// escreveu (ops/aprovacao/autonomia.mjs): o que a página pôs no campo (opção do agente, transcrição de áudio, "Aprovado: …") e o texto
// colado em bloco não contam. Colar só um endereço, numa linha curta, conta: é a pessoa escolhendo.
const TECLADO = new Set(['insertText', 'insertCompositionText', 'insertReplacementText', 'insertLineBreak', 'insertParagraph']);
const MAX_COLADO = 200;
// No lugar do que não é dela: quebra a palavra em volta, para meio endereço colado não virar um endereço inteiro.
export const DE_FORA = '�';

/** Guarda, para cada letra do campo, se veio do teclado. `mudou` recebe o texto novo e de onde veio a mudança. */
export function criarMedida() {
  let texto = '', meu = [];
  function mudou(novo, { confiavel = false, tipo = '' } = {}) {
    if (novo === texto) return;
    let i = 0, f = 0;
    const max = Math.min(texto.length, novo.length);
    while (i < max && texto[i] === novo[i]) i++;
    while (f < max - i && texto[texto.length - 1 - f] === novo[novo.length - 1 - f]) f++;
    const entrou = novo.slice(i, novo.length - f);
    const dela = confiavel && (TECLADO.has(tipo) || (tipo === 'insertFromPaste' && entrou.length <= MAX_COLADO && !/[\r\n]/.test(entrou)));
    meu = [...meu.slice(0, i), ...Array(entrou.length).fill(dela), ...meu.slice(texto.length - f)];
    texto = novo;
  }
  return {
    mudou,
    ler(atual) {
      mudou(atual); // o que a página trocou sem o teclado
      return Array.from({ length: texto.length }, (_, i) => (meu[i] ? texto[i] : DE_FORA)).join('').replace(/�+/g, DE_FORA);
    },
  };
}

const PODE_TER_DESTINO = /[@#/]/;
/** Liga a medida ao campo e devolve a função que lê o digitado (undefined quando não há nada que possa ser um destino). */
export function medirDigitado(campo) {
  const m = criarMedida();
  campo.addEventListener('beforeinput', () => { m.mudou(campo.value); });
  campo.addEventListener('input', (e) => { m.mudou(campo.value, { confiavel: e.isTrusted, tipo: e.inputType }); });
  return () => { const t = m.ler(campo.value); return PODE_TER_DESTINO.test(t) ? t : undefined; };
}
