// As entregas do plano: o Produto as escreve em "## Entregas" no spec.md, numeradas e com as marcas da esteira
// (`(Critérios: 1-5)`, `(Área: x)`, `(Lote: n)`, `(Mecânico)`; em inglês, as de linguaDe); o Dev anda por elas de lote em lote, e quando a checagem de um
// lote passa o servidor grava o evento "entregas" ({ de, ate, commit }: índices a partir de 0, `ate` não entra). A API do card
// manda a lista com o estado de cada uma. Spec sem "## Entregas" (card antigo ou o de "## Tickets") não tem lista: null, e a
// tela não mostra o painel. A exceção é o card rápida, que não passa pelo Plano: o pedido inteiro é uma entrega só (ver
// entregaDaRapida). Nada aqui inventa estado: feita só com o evento, fazendo só com o card no Dev.
import { CONFERENCIAS, SECAO_ENTREGAS, criteriosDoSpec, lerTickets, loteAtual, numeradosDaSecao } from "./etapas.mjs";
import { nivelDo } from "./nivel.mjs";

const MARCA = /\(\s*(?:crit[ée]rios?|criteria|[áa]rea|lote|batch|mec[âa]nic[oa]|mechanical)\b[^)]*\)/gi;

// "1, 2, 5-7" → [1, 2, 5, 6, 7]. Faixa invertida ou grande demais (mais de 50) fica de fora.
function numerosDe(texto) {
  const lista = [];
  for (const parte of String(texto).split(/[,;]|\s+(?:e|and)\s+/)) {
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
  const m = /\(\s*(?:crit[ée]rios?|criteria)\s*:\s*([^)]*)\)/i.exec(String(texto ?? ""));
  return m ? numerosDe(m[1]) : [];
}

// O título que o dono lê: a primeira linha, sem as marcas nem a negrito/código do Markdown, até 140 caracteres.
export function tituloDaEntrega(texto) {
  const linha = String(texto ?? "").split("\n")[0].replace(MARCA, "").replace(/[*`_]+/g, "").replace(/\s+/g, " ").trim().replace(/[.:;,]+$/, "");
  return linha.length > 140 ? `${linha.slice(0, 139).trimEnd()}…` : linha;
}

// As entregas do spec: [{ numero, titulo, criterios }]. Só a seção "## Entregas"; sem ela, [].
export function lerEntregas(textoSpec) {
  return numeradosDaSecao(textoSpec, SECAO_ENTREGAS).map((i) => ({ numero: i.numero, titulo: tituloDaEntrega(i.texto) || `Entrega ${i.numero}`, criterios: criteriosDaEntrega(i.texto) }));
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
// Estados de um card que ainda não passou do Fazer (com a etapa antes do QA e do Review).
const ANTES_DO_FIM = ["grill", "spec-para-aprovar", "na-fila", "fazendo", "travou"];

// O card rápida (ou que nasceu rápida e o servidor subiu, por mexer em arquivo sensível) não tem Plano, então não tem
// "## Entregas": o pedido inteiro vira uma entrega só, com o título do spec ("# ...") ou o do card, e todos os critérios.
// O Fazer grava o mesmo evento { de: 0, ate: 1, commit } quando a checagem passa. Sem o evento e já depois do Fazer, o card é
// de antes dessa gravação: sem lista, para não mostrar "0 de 1" num card que já foi feito. Fora isso, null.
function entregaDaRapida({ spec, eventos, card }) {
  const foiRapida = nivelDo(card) === "rapida" || (eventos ?? []).some((e) => e?.tipo === "nivel" && e.dados?.de === "rapida");
  if (!foiRapida || !String(spec ?? "").trim() || lerTickets(spec).length) return null;
  const comEvento = (eventos ?? []).some((e) => e?.tipo === "entregas");
  const antesDoFim = !CONFERENCIAS.includes(card?.etapa) && ANTES_DO_FIM.includes(card?.estado);
  if (!comEvento && !antesDoFim) return null;
  const cabeca = /^#[ \t]+(.+)$/m.exec(String(spec))?.[1] ?? "";
  const titulo = [cabeca, card?.titulo].map(tituloDaEntrega).find((t) => t && !/^spec do card\b/i.test(t)) || "O pedido";
  return { numero: 1, titulo, criterios: criteriosDoSpec(spec).map((c) => c.numero) };
}

// A lista para a API do card, ou null sem "## Entregas" (fora o card rápida). `card`: { etapa, estado, subcard, nivel, titulo };
// `juntos`: quantas entregas o Dev faz numa volta (freios.ticketsJuntos). Fazendo: as do lote atual, só com o card no Dev e andando.
export function entregasDoCard({ spec, eventos, card, juntos = 1 } = {}) {
  const brutas = numeradosDaSecao(spec, SECAO_ENTREGAS);
  const unica = brutas.length ? null : entregaDaRapida({ spec, eventos, card });
  if (!brutas.length && !unica) return null;
  const lista = unica ? [unica] : lerEntregas(spec);
  const feitas = feitasDosEventos(eventos);
  const noDev = card?.etapa === "dev" && NO_DEV.includes(card?.estado);
  const inicio = !unica && Number.isInteger(card?.subcard) ? card.subcard : 0;
  const lote = noDev ? loteAtual(unica ? [unica.titulo] : brutas.map((b) => b.texto), inicio, juntos) : null;
  const itens = lista.map((e, i) => {
    if (feitas.has(i)) return { ...e, estado: "feita", commit: feitas.get(i) };
    if (lote && i >= lote.inicio && i < lote.fim) return { ...e, estado: "fazendo", commit: null };
    return { ...e, estado: "falta", commit: null };
  });
  return { total: itens.length, feitas: itens.filter((e) => e.estado === "feita").length, itens };
}
