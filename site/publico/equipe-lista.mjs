// Regras da lista da Equipe, sem DOM: a ordem (Revy, soltos, grupos) e a hora curta da última mensagem.
import { locale, tx } from './idioma.mjs';
const DIAS = [tx('dom'), tx('seg'), tx('ter'), tx('qua'), tx('qui'), tx('sex'), tx('sáb')];
const doisDigitos = (n) => String(n).padStart(2, '0');
export const meiaNoite = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// Hoje "20:24"; ontem "ontem"; de 2 a 6 dias atrás o dia curto ("qui"); antes disso "07/12" ("12/07" em inglês). Data ilegível: vazio.
export function horaCurta(quando, agora = new Date()) {
  const d = new Date(quando);
  if (!quando || Number.isNaN(d.getTime())) return '';
  const dias = Math.round((meiaNoite(new Date(agora)) - meiaNoite(d)) / 86400000);
  if (dias <= 0) return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
  if (dias === 1) return tx('ontem');
  if (dias < 7) return DIAS[d.getDay()];
  return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
}

const chave = (g) => g.trim().toLocaleLowerCase(locale);

// Revy no topo e fora dos grupos; depois os agentes sem grupo; depois os grupos em ordem alfabética (pt-BR).
// Dentro de cada um vale a ordem em que a API devolveu (a de criação). "Trabalho" e "trabalho" são o mesmo grupo.
export function organizar(agentes) {
  const lista = Array.isArray(agentes) ? agentes : [];
  const revy = lista.find((a) => a.revy === true || a.id === 'revy') ?? null;
  const demais = lista.filter((a) => a !== revy);
  const grupos = new Map();
  const soltos = [];
  for (const a of demais) {
    const g = typeof a.grupo === 'string' ? a.grupo.trim() : '';
    if (!g) { soltos.push(a); continue; }
    if (!grupos.has(chave(g))) grupos.set(chave(g), { nome: g, agentes: [] });
    grupos.get(chave(g)).agentes.push(a);
  }
  return { revy, soltos, grupos: [...grupos.values()].sort((a, b) => a.nome.localeCompare(b.nome, locale, { sensitivity: 'base' })) };
}

// A prévia é uma linha de texto: sem as marcas do markdown da resposta (_itálico_, **negrito**, `código`, títulos,
// listas, citação e [rótulo](link)), e com as quebras viradas espaço.
export function textoCorrido(texto) {
  return String(texto ?? "")
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")
    .replace(/^[ \t]*(#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(?<![\p{L}\p{N}_*])([*_])(?=\S)([^*_\n]*?\S)\1(?![\p{L}\p{N}_*])/gu, "$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
// A última mensagem numa linha que diz algo. O servidor corta em 140 letras e põe "…" (MAX_PREVIA, ops/empresa/conversas.mjs):
// o texto cortado para na última frase inteira ou, sem uma que diga algo, na última palavra inteira. Uma palavra só ("ok") ou
// só número não diz nada: vazio. Texto comprido sem espaço (link, japonês) fica.
const CORTADO = 130;
const FIM_DE_FRASE = /(?<!\b(?:dra?|sra?|av|ex|etc|mrs?|ms|vs))[.!?…]+["”')\]]*(?=\s)/giu;
const palavras = (t) => t.split(' ').filter((p) => /[\p{L}\p{N}]/u.test(p));
const dizAlgo = (t) => /\p{L}/u.test(t) && (palavras(t).length > 1 || t.length > 24);
export function semRuido(texto) {
  const bruto = String(texto ?? '').trim(), t = textoCorrido(bruto);
  if (!dizAlgo(t)) return '';
  if (!bruto.endsWith('…') || bruto.length < CORTADO) return t;
  const fim = [...t.matchAll(FIM_DE_FRASE)].at(-1), frases = fim ? t.slice(0, fim.index + fim[0].length) : '';
  return dizAlgo(frases) ? frases : `${t.slice(0, -1).replace(/\s+\S*$/, '')}…`;
}

// A linha de baixo: a última mensagem (com "Você:" quando foi a pessoa) ou, sem conversa ou sem nada a dizer nela, o que o
// agente faz. `hora` só vem vazia quando não há mensagem.
export function resumo(a, agora = new Date()) {
  const u = a.ultima, faz = a.faz || '';
  if (!u || typeof u.texto !== 'string' || !u.texto.trim()) return { texto: faz, hora: '', quando: '' };
  const texto = semRuido(u.texto);
  return { texto: texto ? (u.minha ? tx('Você: ') : '') + texto : faz, hora: horaCurta(u.quando, agora), quando: u.quando };
}
