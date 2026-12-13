// A página /card/<n>/prints: todos os prints do QA de um card numa tela só, para o dono logado. HTML montado aqui, sem JavaScript
// (a CSP da rota não deixa nenhum). Tudo que veio do card (título, nome de critério, nome de arquivo) passa por `escapar`.
import { escapar } from '../publico/personagens.mjs';

export const CSP_DOS_PRINTS = "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const APAGADOS = 'Os prints deste card já foram apagados. Eles ficam guardados por 7 dias depois que o card termina.';
const SEM_PRINT = 'Este card não tem prints.';

const urlDoPrint = (numero, nome) => `/api/esteira/print?numero=${encodeURIComponent(numero)}&nome=${encodeURIComponent(nome)}`;
// Do print, os critérios que o citam (na ordem deles) e se algum falhou. Só entram os prints que existem na pasta.
function agrupar(criterios, prints) {
  const existentes = new Set(prints), porNome = new Map();
  for (const c of Array.isArray(criterios) ? criterios : []) {
    for (const nome of Array.isArray(c?.prints) ? c.prints : []) {
      if (!existentes.has(nome)) continue;
      const g = porNome.get(nome) ?? { nome, criterios: [], falhou: false };
      if (!g.criterios.includes(c)) g.criterios.push(c);
      g.falhou ||= !c.passou;
      porNome.set(nome, g);
    }
  }
  // Falhas primeiro, na ordem dos critérios que falharam; depois o resto, na ordem em que os critérios citaram cada print.
  const falhas = [...new Set((Array.isArray(criterios) ? criterios : []).filter((c) => c && !c.passou).flatMap((c) => (Array.isArray(c.prints) ? c.prints : [])).filter((n) => porNome.has(n)))];
  const resto = [...porNome.keys()].filter((n) => !falhas.includes(n));
  return { citados: [...falhas, ...resto].map((n) => porNome.get(n)), soltos: prints.filter((n) => !porNome.has(n)) };
}

const figura = (numero, nome, legenda, indice) => `<figure class="print"><figcaption>${legenda}</figcaption><a href="${escapar(urlDoPrint(numero, nome))}" target="_blank" rel="noopener noreferrer"><img src="${escapar(urlDoPrint(numero, nome))}" alt="${escapar(nome)}"${indice >= 2 ? ' loading="lazy"' : ''}></a></figure>`;

export function paginaDePrints({ numero, titulo, criterios, prints, limpo } = {}) {
  const nomes = Array.isArray(prints) ? prints.filter((n) => typeof n === 'string') : [];
  const { citados, soltos } = limpo ? { citados: [], soltos: [] } : agrupar(criterios, nomes);
  let i = 0;
  const citadas = citados.map((g) => figura(numero, g.nome, `<span class="print-criterios">${g.criterios.map((c) => `<span class="print-nome">C${escapar(c.numero ?? '')} ${escapar(c.titulo ?? '')}</span>`).join('')}</span><span class="print-resultado ${g.falhou ? 'falhou' : 'passou'}"><span class="print-sinal" aria-hidden="true">${g.falhou ? '✗' : '✓'}</span>${g.falhou ? 'Falhou' : 'Passou'}</span>`, i++)).join('');
  const outras = soltos.length ? `<h2 class="print-grupo">Outros prints</h2>${soltos.map((n) => figura(numero, n, `<span class="print-criterios"><span class="print-nome">${escapar(n)}</span></span>`, i++)).join('')}` : '';
  const total = citados.length + soltos.length;
  const corpo = limpo ? `<p class="print-vazio">${APAGADOS}</p>` : total ? `${citadas}${outras}` : `<p class="print-vazio">${SEM_PRINT}</p>`;
  const conta = total ? `<p class="prints-conta">${total} ${total === 1 ? 'print' : 'prints'}</p>` : '';
  return `<!doctype html>
<html lang="pt-BR" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Prints do card ${escapar(numero)}</title>
<link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="/prints.css">
</head>
<body>
<main class="prints">
<header class="prints-topo"><h1>${escapar(titulo ?? `Card ${numero}`)}</h1>${conta}</header>
${corpo}
</main>
</body>
</html>
`;
}
