// Parecer do revisor em partes: rótulo ("Falhas:"), itens numerados ou com "- " e observação final.
const MARCA = /(?:^|\n|\s)(?:\d+[).]|-)\s+/g;
const OBS = /^(?:o\s+|os\s+)?(?:item|itens|demais|restante|nenhum)\b/i;
export function partesDoParecer(texto) {
  const s = String(texto ?? '').replace(/^[^\p{L}\d-]*/u, '').trim();
  const marcas = [...s.matchAll(MARCA)].filter(m => !/^\s*-/.test(m[0]) || m.index === 0 || s[m.index] === '\n');
  if (!marcas.length) return { rotulo: '', itens: [], resto: s };
  const rotulo = s.slice(0, marcas[0].index).trim().replace(/:$/, '');
  const itens = marcas.map((m, i) => s.slice(m.index + m[0].length, marcas[i + 1]?.index ?? s.length).trim()).filter(Boolean);
  if (itens.length < 2) return { rotulo: '', itens: [], resto: s };
  let resto = '';
  const ult = itens.at(-1).split(/(?<=\.)\s+(?=\p{Lu})/u);
  if (ult.length > 1 && OBS.test(ult.at(-1))) { resto = ult.pop(); itens[itens.length - 1] = ult.join(' '); }
  return { rotulo, itens, resto };
}
