// O que o quadro e o chat mostram de um card: quanto do trabalho já foi feito, o que ele faz agora, o modo e a contagem da lista.
// Funções puras sobre o card e o diário de eventos. A barra conta só trabalho concluído (etapas e partes do plano), nunca o relógio.
// Ela não diminui porque é o maior valor que os eventos já deram, cada um com o nível e o tamanho do plano daquele momento.
// A ordem das etapas vem do `seguinte` (etapas.mjs): aqui ninguém a copia. `proxima` pode devolver uma etapa ou várias que rodam juntas.
import { tx } from "../../site/publico/idioma.mjs";
import { ETAPAS } from "./config.mjs";
import * as ordem from "./etapas.mjs";
import { assuntoDe, nivelDo } from "./nivel.mjs";

const MIN = 60_000;
// Quanto pesa cada etapa sem histórico, em ms: a ordem de grandeza de um card normal. Com cards terminados, valem as medianas deles
// (pesosDe, tempo.mjs). A aprovação é tempo do dono: não pesa.
export const PESOS = Object.freeze({ grill: 4 * MIN, produto: 5 * MIN, design: 6 * MIN, dev: 25 * MIN, qa: 10 * MIN, review: 6 * MIN, seguranca: 6 * MIN, pr: MIN });
// As que conferem o trabalho do Dev, em qualquer ordem.
export const CONFERENCIAS = Object.freeze(ETAPAS.slice(ETAPAS.indexOf("dev") + 1));
const { COM_O_DONO } = ordem;
const PRONTOS = ["pr-pronta", "conferir", "feito"];
const inteiro = (n) => Number.isInteger(n) && n >= 0;

// A etapa seguinte de um card que passa de primeira, ou as que rodam juntas. O `seguinte` diz só a primeira da revisão; quando o
// etapas.mjs exporta a dupla (DA_REVISAO e precisa: Review e Segurança ao mesmo tempo), ela vem inteira.
export function proximasEtapas(card, ligadas, { seguinte, DA_REVISAO, precisa } = ordem) {
  const etapa = seguinte(card, ligadas);
  return DA_REVISAO?.includes(etapa) && precisa ? DA_REVISAO.filter((e) => precisa(card, e, ligadas)) : etapa;
}
// As etapas que este card faz, em grupos: [["grill"], ["dev"], ["review", "seguranca"], ["pr"]]. Um grupo de duas roda junto.
export function caminhoDoCard(card, ligadas, proxima = proximasEtapas) {
  const grupos = [["grill"]], vistas = new Set(["grill"]);
  for (let etapa = "grill"; ;) {
    const juntas = [proxima({ ...card, etapa }, ligadas)].flat().filter((e) => e && !vistas.has(e));
    if (!juntas.length || juntas.includes("pr")) return [...grupos, ["pr"]];
    juntas.forEach((e) => vistas.add(e));
    grupos.push(juntas);
    etapa = juntas.at(-1);
  }
}

// As etapas abertas agora: a do card e a que roda junto com ela. A que fechou (gasto ou resultado) sai; o Dev derruba as conferências.
export function emAndamento(card, eventos) {
  if (card?.estado !== "fazendo" && card?.estado !== "grill") return [];
  const abertas = new Set();
  for (const e of eventos) {
    const etapa = e.dados?.etapa;
    if (e.tipo === "etapa" && etapa) {
      if (!CONFERENCIAS.includes(etapa)) abertas.clear();
      abertas.add(etapa);
    } else if (e.tipo === "gasto" || e.tipo === "barrou" || e.tipo === "reprovou") abertas.delete(etapa);
    else if (e.tipo === "volta") abertas.clear();
  }
  abertas.delete(card.etapa);
  return [card.etapa, ...[...abertas].filter((e) => CONFERENCIAS.includes(e) && CONFERENCIAS.includes(card.etapa))];
}

// A volta que o Dev atende agora: a última que não é da checagem dele mesmo, enquanto nenhuma conferência reabriu. Senão null.
export function voltaAberta(card, eventos) {
  if (card?.etapa !== "dev" || !["fazendo", "na-fila"].includes(card.estado)) return null;
  const i = eventos.findLastIndex((e) => e.tipo === "volta" && e.dados?.origem && e.dados.origem !== "checagem");
  return i >= 0 && !eventos.slice(i + 1).some((e) => e.tipo === "etapa" && CONFERENCIAS.includes(e.dados?.etapa)) ? eventos[i].dados : null;
}

// As partes do plano já entregues (índices) e o total, evento a evento. Card de antes do evento `entregas` vale pelo ticket (`subcard`).
function anotarPartes(e, partes) {
  const d = e.dados ?? {};
  if (e.tipo === "entregas" && inteiro(d.de) && inteiro(d.ate)) for (let i = d.de; i < d.ate; i++) partes.feitas.add(i);
  else if (e.tipo === "subcard" && inteiro(d.subcard)) for (let i = 0; i < d.subcard; i++) partes.feitas.add(i);
  if (e.tipo === "entregas" && inteiro(d.total) && d.total > 0) partes.total = d.total;
}
export function partesDoCard(eventos, total = null) {
  const partes = { feitas: new Set(), total: null };
  for (const e of eventos) anotarPartes(e, partes);
  return { feitas: partes.feitas.size, total: total ?? partes.total };
}

// `etapas`: [[etapa, peso]] do caminho do card.
function porcento(etapas, feitas, partes) {
  let total = 0, feito = 0;
  for (const [etapa, p] of etapas) {
    total += p;
    if (feitas.has(etapa)) feito += p;
    else if (etapa === "dev") feito += p * Math.min(1, partes.feitas.size / Math.max(1, partes.total ?? 1));
  }
  return total ? Math.floor((feito / total) * 100) : 0;
}

// { pct, corrigindo, frase }. `partes`: quantas o plano tem hoje (lerTickets do spec.md), ou null. `pesos(nivel)`: o peso de cada etapa.
// `fase`: o nome da fase do servidor (voz.mjs); `pergunta`, `parado`, `respondendo`: o que a rota já sabe do card.
export function progressoDoCard({ card, eventos = [], ligadas, partes: total = null, pesos = () => PESOS, proxima = proximasEtapas, agora = Date.now(), ...mais }) {
  const niveis = eventos.filter((e) => e.tipo === "nivel");
  let nivel = niveis.length ? niveis[0].dados?.de ?? card.nivel : card.nivel;
  const feitas = new Set(), partes = { feitas: new Set(), total };
  let pct = 0, pronta = PRONTOS.includes(card.estado);
  const doNivel = new Map();
  const etapas = () => {
    const n = nivelDo({ nivel });
    if (!doNivel.has(n)) { const peso = pesos(n); doNivel.set(n, caminhoDoCard({ ...card, nivel }, ligadas, proxima).flat().map((e) => [e, peso[e] ?? 0])); }
    return doNivel.get(n);
  };
  const medir = () => { pct = Math.max(pct, porcento(etapas(), feitas, partes)); };
  const antesDe = (etapa) => {
    const i = COM_O_DONO.indexOf(etapa);
    COM_O_DONO.slice(0, i < 0 ? undefined : i).forEach((e) => feitas.add(e));
    if (CONFERENCIAS.includes(etapa)) feitas.add("dev");
  };
  for (const e of eventos) {
    const etapa = e.dados?.etapa;
    if (e.tipo === "nivel") nivel = e.dados?.para ?? nivel;
    else if (e.tipo === "etapa" && ETAPAS.includes(etapa)) antesDe(etapa);
    else if (e.tipo === "concluida" && etapa) feitas.add(etapa);
    else if (e.tipo === "aprovado") antesDe("dev");
    else if (e.tipo === "entregas" || e.tipo === "subcard") anotarPartes(e, partes);
    else if (CONFERENCIAS.includes(e.tipo)) { antesDe(e.tipo); feitas.add(e.tipo); }
    else if (e.tipo === "pr") pronta = true;
    else continue;
    medir();
  }
  nivel = card.nivel; partes.total = total ?? partes.total;
  medir();
  const volta = mais.respondendo ? null : voltaAberta(card, eventos);
  return { pct: pronta ? 100 : Math.min(99, pct), corrigindo: volta !== null, frase: fraseDoCard({ card, eventos, partes, volta, agora, ...mais }) };
}

const CORRIGINDO = {
  qa: tx("Corrigindo o que o teste achou"), review: tx("Corrigindo o que a revisão achou"), seguranca: tx("Corrigindo o que a segurança achou"),
  ci: tx("Corrigindo o teste que falhou no GitHub"), comentario: tx("Ajustando o que pediram na PR"), conflito: tx("Juntando com o que mudou na main"),
};
const DA_FASE = { commit: tx("Guardando o que mudou"), testes: tx("Rodando os testes"), pr: tx("Abrindo a PR"), main: tx("Mandando para a main") };
const DA_ETAPA = {
  grill: tx("Entendendo o pedido"), produto: tx("Montando o plano"), design: tx("Desenhando a tela"), dev: tx("Escrevendo o código"),
  qa: tx("Testando como um usuário"), review: tx("Revisando o código"), seguranca: tx("Conferindo a segurança"), pr: tx("Abrindo a PR"),
};
const DO_ESTADO = {
  "spec-para-aprovar": tx("Plano pronto, esperando você aprovar"), "pr-pronta": tx("Pronto para você ver"), conferir: tx("No ar, falta você conferir"),
  feito: tx("Pronto"), cancelado: tx("Cancelado"),
};
// Em português: quem responde o pedido a põe no idioma da pessoa (traduzirResposta, site/servidor/idioma.mjs, campo `frase`).
function fraseDoCard({ card, eventos, partes, volta, agora, fase = null, pergunta = false, parado = false, respondendo = false }) {
  if (pergunta) return tx("Esperando a sua resposta");
  if (card.estado === "travou") return parado ? tx("Parado por você") : tx("Travou e precisa de você");
  if (DO_ESTADO[card.estado]) return DO_ESTADO[card.estado];
  if (card.estado === "na-fila") return card.retomarEm && new Date(card.retomarEm) > agora ? tx("Esperando o limite de uso voltar") : tx("Na fila");
  if (DA_FASE[fase]) return DA_FASE[fase];
  if (respondendo) return tx("Respondendo você");
  // A revisão junta grava a origem "review" e, em `conferentes`, quem reprovou.
  if (volta) return CORRIGINDO[volta.conferentes?.join() === "seguranca" ? "seguranca" : volta.origem] ?? tx("Fazendo o que você pediu");
  const abertas = emAndamento(card, eventos);
  if (abertas.includes("review") && abertas.includes("seguranca")) return tx("Revisando o código e a segurança");
  if (card.etapa === "dev" && partes.total > 1 && partes.feitas.size < partes.total) return tx`Escrevendo o código, parte ${partes.feitas.size + 1} de ${partes.total}`;
  return DA_ETAPA[card.etapa] ?? tx("Trabalhando");
}

// { nivel, motivo, por }: o último evento `nivel` que levou o card ao nível de agora. Card antigo (o Grill não dizia por quê) vem com
// motivo null. null enquanto o Grill não escolheu. O motivo do Grill é texto dele; os outros são frases nossas.
export function modoDoCard(card, eventos = []) {
  if (!card.nivel && card.etapa === "grill") return null;
  const nivel = nivelDo(card), d = eventos.findLast((e) => e.tipo === "nivel" && e.dados?.para === nivel)?.dados;
  const motivo = d?.por === "grill" ? d.motivo : d?.por === "dono" ? tx("Você escolheu") : d?.por === "sensivel" ? tx`Mexe em ${assuntoDe(d.arquivos)}`
    : d?.por === "sem-lista" ? tx("Não deu para ver tudo o que mudou") : null;
  return { nivel, motivo: motivo ?? null, por: motivo ? d.por : null };
}

// "2 prontas, 1 esperando você": cada card da lista num lugar só. Feito e cancelado ficam de fora, senão a conta só cresceria.
export function contagemDosCards(cards) {
  const n = { prontas: 0, esperando: 0, trabalhando: 0, fila: 0 };
  for (const c of cards) {
    if (c.estado === "feito" || c.estado === "cancelado") continue;
    n[c.esperandoVoce ? "esperando" : c.estado === "pr-pronta" ? "prontas" : c.estado === "na-fila" ? "fila" : "trabalhando"]++;
  }
  return n;
}
