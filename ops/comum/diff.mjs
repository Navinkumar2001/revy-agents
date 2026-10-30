// Comparação por linhas, incluindo a quebra final. Não interpreta Markdown/HTML.
export function diferenca(antes, depois) {
  const a = antes.match(/[^\n]*\n|[^\n]+$/g) || [];
  const b = depois.match(/[^\n]*\n|[^\n]+$/g) || [];
  let inicio = 0, fimA = a.length, fimB = b.length;
  while (inicio < fimA && inicio < fimB && a[inicio] === b[inicio]) inicio++;
  while (fimA > inicio && fimB > inicio && a[fimA - 1] === b[fimB - 1]) { fimA--; fimB--; }
  const linhas = [];
  let numeroA = 0, numeroB = 0;
  function adicionar(tipo, linha) {
    const item = {
      tipo, texto: linha.endsWith('\n') ? linha.slice(0, -1) : linha,
      antes: tipo === 'adicionada' ? null : ++numeroA,
      depois: tipo === 'removida' ? null : ++numeroB,
    };
    if (!linha.endsWith('\n')) item.semQuebra = true;
    linhas.push(item);
  }
  for (let i = 0; i < inicio; i++) adicionar('igual', a[i]);
  const n = fimA - inicio, m = fimB - inicio, largura = m + 1;
  // ponytail: limita a matriz a 1M células; diferenças enormes viram um bloco
  // removido/adicionado. Mantém a comparação exata sem travar a aba.
  if ((n + 1) * largura > 1_000_000) {
    for (let i = inicio; i < fimA; i++) adicionar('removida', a[i]);
    for (let j = inicio; j < fimB; j++) adicionar('adicionada', b[j]);
  } else {
    const matriz = new Uint32Array((n + 1) * largura);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      matriz[i * largura + j] = a[inicio + i] === b[inicio + j]
        ? 1 + matriz[(i + 1) * largura + j + 1]
        : Math.max(matriz[(i + 1) * largura + j], matriz[i * largura + j + 1]);
    }
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[inicio + i] === b[inicio + j]) { adicionar('igual', a[inicio + i++]); j++; }
      else if (i < n && (j === m || matriz[(i + 1) * largura + j] >= matriz[i * largura + j + 1])) adicionar('removida', a[inicio + i++]);
      else adicionar('adicionada', b[inicio + j++]);
    }
  }
  for (let i = fimA; i < a.length; i++) adicionar('igual', a[i]);
  return linhas;
}
