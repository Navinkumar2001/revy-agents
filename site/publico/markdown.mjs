// Tabela GFM de pipes, sem DOM: o painel monta os nós, os testes só olham os dados.
const SEPARADOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const NUMERO = /^[-+(]?\s*(R\$|US\$|\$|€)?\s*[-+]?\d[\d.,\s]*\s*(%|h|min|k|mi|M)?\)?$/i;

export function celulas(linha) {
  let t = linha.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());
}
export const ehNumero = c => NUMERO.test(c.trim());

// Lê uma tabela que começa em linhas[i]: cabeçalho, separador e linhas até a primeira sem pipe.
// Devolve { cab, alinhos, corpo, proximo } ou null. Alinha à direita se o separador pede (---:) ou se a coluna é só número.
export function lerTabela(linhas, i) {
  const cabecalho = linhas[i], sep = linhas[i + 1];
  if (cabecalho === undefined || sep === undefined || !cabecalho.includes('|') || !sep.includes('-') || !SEPARADOR.test(sep)) return null;
  const cab = celulas(cabecalho), marcas = celulas(sep);
  if (cab.length !== marcas.length) return null;
  const corpo = []; let k = i + 2;
  for (; k < linhas.length && linhas[k].includes('|') && linhas[k].trim(); k++) {
    const linha = celulas(linhas[k]);
    while (linha.length < cab.length) linha.push('');
    corpo.push(linha.slice(0, cab.length));
  }
  const alinhos = marcas.map((m, c) => {
    const esq = m.startsWith(':'), dir = m.endsWith(':');
    if (dir && !esq) return 'right';
    if (dir && esq) return 'center';
    if (esq) return 'left';
    const col = corpo.map(l => l[c]).filter(Boolean);
    return col.length && col.every(ehNumero) ? 'right' : 'left';
  });
  return { cab, alinhos, corpo, proximo: k };
}

// Linha `MEDIA:<caminho>` sozinha (até 3 espaços antes, caminho entre aspas ou não), fora de cerca de código.
// Devolve o texto sem essas linhas e os caminhos achados.
export function extrairMedia(texto) {
  const saida = [], midias = []; let cerca = null;
  for (const linha of String(texto).split('\n')) {
    const c = linha.match(/^ {0,3}(`{3,}|~{3,})/);
    if (cerca) { if (c && c[1][0] === cerca[0] && c[1].length >= cerca.length) cerca = null; saida.push(linha); continue; }
    if (c) { cerca = c[1]; saida.push(linha); continue; }
    const m = linha.match(/^ {0,3}MEDIA:\s*(?:"([^"]+)"|(\S.*?))\s*$/);
    if (m) midias.push((m[1] ?? m[2]).trim()); else saida.push(linha);
  }
  return { texto: saida.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd(), midias };
}
// Linha "Fonte: Spaces/revy/MEMORY.md · github (repos.lista)" (regra 8 do RULES.md); "Source:" na instalação em inglês.
// Devolve os pedaços, com `caminho` nos que são arquivo .md da pasta da Revy, ou null se a linha não é de fonte.
// O caminho é só relativo e sem ponto na frente de nenhum trecho; quem decide se a pessoa pode ver é o servidor.
const CAMINHO_FONTE = /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*(\/[\p{L}\p{N}_-][\p{L}\p{N}_. -]*)*\.md$/u;
export function partesDaFonte(linha) {
  const m = String(linha).match(/^\s*((?:Fonte|Source):\s*)(\S.*)$/);
  if (!m) return null;
  const partes = [{ texto: m[1] }];
  m[2].split(' · ').forEach((p, i) => {
    if (i) partes.push({ texto: ' · ' });
    const t = p.trim();
    const arquivo = CAMINHO_FONTE.test(t) && !t.split('/').some(s => s.startsWith('.') || s.includes('..'));
    partes.push(arquivo ? { texto: t, caminho: t } : { texto: p });
  });
  return partes;
}
// As linhas "Fonte: ..." (e o "Fonte:" que vem depois de uma frase, no fim da linha) saem do corpo (fora de cerca de código) e vêm em partes: o chat as mostra como "N fontes", recolhidas.
export function separarFontes(texto) {
  const corpo = [], fontes = []; let cerca = null;
  for (const linha of String(texto).split('\n')) {
    const c = linha.match(/^ {0,3}(`{3,}|~{3,})/);
    if (cerca) { if (c && c[1][0] === cerca[0] && c[1].length >= cerca.length) cerca = null; corpo.push(linha); continue; }
    if (c) { cerca = c[1]; corpo.push(linha); continue; }
    const f = partesDaFonte(linha);
    if (f) { fontes.push(f); continue; }
    // "Fonte:" no meio do parágrafo, depois do fim de uma frase (o modelo nem sempre pula a linha): sai do mesmo jeito.
    const m = linha.match(/^(.*?[.!?)][*_"”']*)\s+((?:Fonte|Source):\s*\S.*)$/);
    if (m && (m[1].match(/`/g) ?? []).length % 2 === 0) { corpo.push(m[1]); fontes.push(partesDaFonte(m[2])); } else corpo.push(linha);
  }
  return { corpo: fontes.length ? corpo.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() : String(texto), fontes };
}
// Texto de uma linha em pedaços: texto, negrito/itálico (com filhos), código e link (só http/https; o resto fica texto cru).
// `aberto` (resposta ainda chegando): marca sem par vai até o fim e marca solta no fim some, para não piscar `**` na tela.
// `_itálico_` só fora de palavra: nome_de_arquivo e snake_case ficam como estão.
const FECHADO = /`([^`]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*(\S(?:[\s\S]*?\S)?)\*\*(?!\*)|\*([^\s*](?:[^*]*[^\s*])?)\*|(?<![\p{L}\p{N}_])_([^\s_](?:[^_\n]*[^\s_])?)_(?![\p{L}\p{N}_])/.source;
const ABERTO = /`([^`]+)$|\*\*(\S[\s\S]*)$|\*([^\s*][^*]*)$/.source;
export function pedacosInline(texto, { aberto = false } = {}) {
  const t = aberto ? String(texto).replace(/[*`]+$/, '') : String(texto), saida = [];
  const solto = s => { if (!s) return; const u = saida.at(-1); if (u?.tipo === 'texto') u.texto += s; else saida.push({ tipo: 'texto', texto: s }); };
  let pos = 0;
  for (const m of t.matchAll(new RegExp(aberto ? `${FECHADO}|${ABERTO}` : FECHADO, 'gu'))) {
    solto(t.slice(pos, m.index)); pos = m.index + m[0].length;
    const [, cod, rotulo, endereco, neg, itaAst, itaSub, codA, negA, itaA] = m;
    const ita = itaAst ?? itaSub;
    if (cod ?? codA) saida.push({ tipo: 'codigo', texto: cod ?? codA });
    else if (rotulo) { if (/^https?:\/\//i.test(endereco)) saida.push({ tipo: 'link', texto: rotulo, endereco }); else solto(m[0]); }
    else saida.push({ tipo: (neg ?? negA) ? 'negrito' : 'italico', filhos: pedacosInline(neg ?? negA ?? ita ?? itaA, { aberto: Boolean(negA ?? itaA) }) });
  }
  solto(t.slice(pos));
  return saida;
}
// Só o que está em /privado/<pessoa>/arquivos/<nome> vira rota do painel (o nome é o último trecho).
// No Windows o caminho vem com barra invertida.
export function nomeNoPainel(caminho) {
  const m = String(caminho).replaceAll('\\', '/').match(/\/privado\/[^/]+\/arquivos\/((?:prints\/)?[^/]+)$/);
  return m && !m[1].split('/').includes('..') ? m[1] : null;
}
