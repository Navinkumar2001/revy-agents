// A forma do chat (spec de 19 dez 2026, mockup aprovado): separador de hora entre blocos, a primeira frase da resposta
// como manchete, a linha "N passos · X falhou", a tabela copiada como Markdown ou CSV e a letra da fonte. Sem DOM.

import { tx } from './idioma.mjs';
import { FUSO } from './fuso.mjs';
const DIAS = [tx('dom.'), tx('seg.'), tx('ter.'), tx('qua.'), tx('qui.'), tx('sex.'), tx('sáb.')];
const MESES = [tx('jan'), tx('fev'), tx('mar'), tx('abr'), tx('mai'), tx('jun'), tx('jul'), tx('ago'), tx('set'), tx('out'), tx('nov'), tx('dez')];
const BLOCO_MS = 10 * 60_000;
const partes = (ms, fuso) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
const SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Entre duas falas: null se é o mesmo bloco (menos de 10 min, mesmo dia). Mesmo dia: "14:37". Outro dia ou primeira fala:
// "sex., 18 dez · 14:27"; outro ano leva o ano. Sem hora válida (fala antiga), não há separador.
export function separadorDeHora(anteriorMs, atualMs, { fuso = FUSO, agora = Date.now() } = {}) {
  if (!Number.isFinite(atualMs) || atualMs <= 0) return null;
  const a = partes(atualMs, fuso), hora = `${a.hour}:${a.minute}`;
  const temAnterior = Number.isFinite(anteriorMs) && anteriorMs > 0;
  const antes = temAnterior ? partes(anteriorMs, fuso) : null;
  const mesmoDia = antes && antes.day === a.day && antes.month === a.month && antes.year === a.year;
  if (mesmoDia) return atualMs - anteriorMs >= BLOCO_MS ? hora : null;
  const ano = a.year !== partes(agora, fuso).year ? ` ${a.year}` : '';
  return `${DIAS[SEMANA[a.weekday]]}, ${Number(a.day)} ${MESES[Number(a.month) - 1]}${ano} · ${hora}`;
}

// A primeira frase do primeiro parágrafo vira negrito (a manchete da resposta). Só em parágrafo de texto corrido: título,
// lista, tabela, citação, código ou um parágrafo que já começa em negrito ficam como estão. Frase acima de 200 caracteres
// não é manchete, nem a frase que é a resposta inteira. O fim da frase é ". ", "! " ou "? " (ou o fim do parágrafo), fora de `código` e de [link](...).
export function manchete(texto) {
  if (typeof texto !== 'string') return texto;
  const inicio = texto.search(/\S/);
  if (inicio < 0) return texto;
  const fimPar = texto.indexOf('\n', inicio);
  const par = texto.slice(inicio, fimPar < 0 ? undefined : fimPar);
  if (/^(#|[-*+]\s|\d+[.)]\s|>|\||```|\*\*|__)/.test(par)) return texto;
  let fim = -1, codigo = false, colchete = 0, parenteses = 0;
  for (let i = 0; i < par.length; i++) {
    const c = par[i];
    if (c === '`') { codigo = !codigo; continue; }
    if (codigo) continue;
    if (c === '[') colchete++;
    else if (c === ']') colchete = Math.max(0, colchete - 1);
    else if (c === '(' && par[i - 1] === ']') parenteses++;
    else if (c === ')' && parenteses) parenteses--;
    else if (!colchete && !parenteses && /[.!?]/.test(c) && (i === par.length - 1 || /\s/.test(par[i + 1]))) { fim = i + 1; break; }
  }
  if (fim < 0) fim = par.length;
  const frase = par.slice(0, fim).trimEnd();
  if (frase.length > 200 || /\*|_{2}/.test(frase.replace(/`[^`]*`/g, '')) || codigo) return texto;
  // Resposta de uma frase só não ganha manchete: o negrito seria a resposta inteira.
  if (!texto.slice(inicio + frase.length).trim()) return texto;
  return `${texto.slice(0, inicio)}**${frase}**${texto.slice(inicio + frase.length)}`;
}

// A linha do turno que acabou: "6 passos" e "1 falhou". Só os passos de ferramenta contam (texto, etapa e comentário não), e o
// passo que o pedido de aprovação segurou (`decisao`, passos.mjs comDecisao) não é falha.
export function resumoDosPassos(passos) {
  const feitos = (Array.isArray(passos) ? passos : []).filter((p) => p && !p.texto && !p.divisor && !p.comentario && !p.reinicio);
  const n = feitos.length, falhas = feitos.filter((p) => p.ok === false && !p.decisao).length;
  return { n, falhas, texto: n ? (n === 1 ? tx('1 passo') : tx`${n} passos`) : '', falhou: falhas ? (falhas === 1 ? tx('1 falhou') : tx`${falhas} falharam`) : '' };
}

const MARCA = { left: '---', right: '---:', center: ':---:' };
const linhaMd = (celulas) => `| ${celulas.map((c) => String(c).replace(/(?<!\\)\|/g, '\\|')).join(' | ')} |`;
// A tabela lida (markdown.mjs, lerTabela) de volta em markdown de pipes.
export function tabelaEmMarkdown(t) {
  return [linhaMd(t.cab), `| ${t.cab.map((_, k) => MARCA[t.alinhos?.[k]] ?? '---').join(' | ')} |`, ...t.corpo.map(linhaMd)].join('\n');
}

// Texto limpo da célula: sem negrito, itálico, código nem link (fica o texto do link).
const limpo = (c) => String(c).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`([^`]*)`/g, '$1').replace(/(\*\*|__)(.*?)\1/g, '$2').replace(/(\*|_)(.*?)\1/g, '$2').trim();
// Célula que começa com = ou @ (ou + e - antes de não número) viraria fórmula na planilha: ganha um apóstrofo.
const celulaCsv = (c) => {
  let v = limpo(c);
  if (/^[=@]/.test(v) || /^[+-][^\d\s.,]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};
export function tabelaEmCsv(t) {
  return [t.cab, ...t.corpo].map((l) => l.map(celulaCsv).join(',')).join('\r\n');
}

// O ícone de uma fonte: a inicial do site (sem www) ou do nome do arquivo.
export function letraDaFonte(texto) {
  const s = String(texto ?? '').trim();
  if (!s) return '·';
  let base = s;
  try { if (/^https?:\/\//i.test(s)) base = new URL(s).hostname.replace(/^www\./, ''); } catch { /* fica o texto */ }
  if (base.includes('/') && !/\s/.test(base)) base = base.split('/').filter(Boolean).pop() ?? base;
  const letra = base.match(/[\p{L}\p{N}]/u);
  return letra ? letra[0].toUpperCase() : '·';
}

// O ícone do seletor de modelo: pela família do modelo, não pelo motor (o Claude Code com o DeepSeek mostra o DeepSeek).
export function familiaDoModelo(ref, nome = '') {
  const s = `${ref ?? ''} ${nome ?? ''}`.toLowerCase();
  if (s.includes('ember')) return 'ember';
  if (s.includes('deepseek')) return 'deepseek';
  if (/claude|opus|sonnet|haiku/.test(s)) return 'claude';
  return 'outro';
}
// "alto" -> "Alto": o seletor mostra "Claude · Alto".
export const maiuscula = (t) => (typeof t === 'string' && t ? t[0].toUpperCase() + t.slice(1) : '');
