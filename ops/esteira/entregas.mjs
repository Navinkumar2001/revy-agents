// As entregas do plano: o Produto as escreve em "## Entregas" no spec.md, numeradas e com as marcas da esteira
// (`(Critérios: 1-5)`, `(Área: x)`, `(Lote: n)`, `(Mecânico)`); o Dev anda por elas de lote em lote, e quando a checagem de um
// lote passa o servidor grava o evento "entregas" ({ de, ate, commit }: índices a partir de 0, `ate` não entra). A API do card
// manda a lista com o estado de cada uma. Spec sem "## Entregas" (card antigo, card pequeno ou o de "## Tickets") não tem
// lista: null, e a tela não mostra o painel. Nada aqui inventa estado: feita só com o evento, fazendo só com o card no Dev.
import { loteAtual, numeradosDaSecao } from "./etapas.mjs";

const MARCA = /\(\s*(?:crit[ée]rios?|[áa]rea|lote|mec[âa]nic[oa])\b[^)]*\)/gi;

// "1, 2, 5-7" → [1, 2, 5, 6, 7]. Faixa invertida ou grande demais (mais de 50) fica de fora.
function numerosDe(texto) {
  const lista = [];
  for (const parte of String(texto).split(/[,;]|\s+e\s+/)) {
    const m = /^\s*C?(\d+)\s*(?:[-–—a]\s*C?(\d+))?\s*$/i.exec(parte);
    if (!m) continue;
    const de = Number(m[1]), ate = m[2] ? Number(m[2]) : de;
    if (ate < de || ate - de > 50) continue;
    for (let n = de; n <= ate; n++) if (!lista.includes(n)) lista.push(n);
  }
  return lista;
}

// Os critérios da marca `(Critérios: 1, 2, 5-7)`; [] sem ela.
export function criteriosDaEntrega(texto) {
  const m = /\(\s*crit[ée]rios?\s*:\s*([^)]*)\)/i.exec(String(texto ?? ""));
  return m ? numerosDe(m[1]) : [];
}

// O título que o dono lê: a primeira linha, sem as marcas nem a negrito/código do Markdown, até 140 caracteres.
export function tituloDaEntrega(texto) {
  const linha = String(texto ?? "").split("\n")[0].replace(MARCA, "").replace(/[*`_]+/g, "").replace(/\s+/g, " ").trim().replace(/[.:;,]+$/, "");
  return linha.length > 140 ? `${linha.slice(0, 139).trimEnd()}…` : linha;
}

// As entregas do spec: [{ numero, titulo, criterios }]. Só a seção "## Entregas"; sem ela, [].
export function lerEntregas(textoSpec) {
  return numeradosDaSecao(textoSpec, "Entregas").map((i) => ({ numero: i.numero, titulo: tituloDaEntrega(i.texto) || `Entrega ${i.numero}`, criterios: criteriosDaEntrega(i.texto) }));
}

// O que os eventos "entregas" dizem: índice → commit da primeira vez em que a entrega passou na checagem.
function feitasDosEventos(eventos) {
  const feitas = new Map();
  for (const e of eventos ?? []) {
    if (e?.tipo !== "entregas") continue;
    const { de, ate, commit } = e.dados ?? {};
    if (!Number.isInteger(de) || !Number.isInteger(ate) || de < 0 || ate <= de) continue;
    for (let i = de; i < ate; i++) if (!feitas.has(i)) feitas.set(i, typeof commit === "string" && /^[0-9a-f]{7,40}$/i.test(commit) ? commit : null);
  }
  return feitas;
}

const NO_DEV = ["fazendo", "na-fila"];

// A lista para a API do card, ou null sem "## Entregas". `card`: { etapa, estado, subcard }; `juntos`: quantas entregas o Dev
// faz numa volta (freios.ticketsJuntos). Fazendo: as do lote atual, só com o card no Dev e andando.
export function entregasDoCard({ spec, eventos, card, juntos = 1 } = {}) {
  const brutas = numeradosDaSecao(spec, "Entregas");
  if (!brutas.length) return null;
  const lista = lerEntregas(spec);
  const feitas = feitasDosEventos(eventos);
  const noDev = card?.etapa === "dev" && NO_DEV.includes(card?.estado);
  const inicio = Number.isInteger(card?.subcard) ? card.subcard : 0;
  const lote = noDev ? loteAtual(brutas.map((b) => b.texto), inicio, juntos) : null;
  const itens = lista.map((e, i) => {
    if (feitas.has(i)) return { ...e, estado: "feita", commit: feitas.get(i) };
    if (lote && i >= lote.inicio && i < lote.fim) return { ...e, estado: "fazendo", commit: null };
    return { ...e, estado: "falta", commit: null };
  });
  return { total: itens.length, feitas: itens.filter((e) => e.estado === "feita").length, itens };
}
