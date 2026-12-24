// O que falta conferir num card antes da PR: a revisão (Review e Segurança, juntas) e, com ela passada, o QA. Lê só os eventos do
// card e o que mudou no código desde cada conferência; quem roda as etapas é o criarEsteira (esteira.mjs).
import { createHash } from "node:crypto";
import { CONFERENCIAS, DA_REVISAO, commitDoFecho, ehFecho, precisa, virouCuidadosa } from "./etapas.mjs";
import { TESTE, nivelDo } from "./nivel.mjs";

// O spec que uma conferência leu, para saber se ele mudou depois (o Dev o atualiza quando o dono muda o pedido).
export const marcaDoSpec = (spec) => createHash("sha1").update(String(spec ?? "").replace(/\r\n/g, "\n").trim()).digest("hex").slice(0, 12);

// Só aparência: estilo, imagem e fonte (SVG não, ele leva script).
const SO_APARENCIA = /\.(?:css|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot)$/i;
const DOCUMENTO = /^(?:.*\/)?(?:README|CHANGELOG)[^/]*\.(?:md|txt)$|^docs\/.*\.(?:md|txt)$/i;
const nomeDe = (caminho) => caminho.split("/").pop();
// A conferência que já passou noutro commit precisa repetir por causa destes arquivos? Só não repete quando com certeza nada do que
// ela olhou mudou; na dúvida (sem a lista, spec mudado), repete.
export function alcanca(etapa, arquivos, { spec = "" } = {}) {
  if (!Array.isArray(arquivos)) return true;
  if (etapa === "seguranca") return arquivos.some((a) => !SO_APARENCIA.test(a));
  if (etapa === "qa") return arquivos.some((a) => !(TESTE.test(nomeDe(a)) || DOCUMENTO.test(a)) || String(spec).includes(nomeDe(a)));
  return true;
}

// O último fecho de uma conferência: { passou, commit, spec, etapa, achados, itens, depois, virou }, ou null se ela nunca fechou.
// `virou`: o card passou a cuidadosa depois de ela começar, então foi conferido com o cuidado de um nível menor.
export function ultimoFecho(lidos, etapa) {
  const i = lidos.findLastIndex((e) => ehFecho(e, etapa));
  if (i < 0) return null;
  const { tipo, dados } = lidos[i];
  const comeco = lidos.findLastIndex((e, k) => k < i && e.tipo === "etapa" && e.dados?.etapa === etapa && e.dados?.nova);
  return { tipo, passou: tipo === etapa, commit: commitDoFecho(lidos, i), spec: dados?.spec ?? null, etapa, achados: dados?.achados ?? [], itens: dados?.itens ?? [], depois: lidos.slice(i + 1), virou: lidos.slice((comeco < 0 ? i : comeco) + 1).some(virouCuidadosa) };
}

// O que falta para a PR do commit `cabeca`: { revisao, reprovados, qa }.
// `revisao`: os lados que ainda precisam rodar (["review"], ["seguranca"] ou os dois). `reprovados`: os que já reprovaram este commit e
// cuja volta ainda não foi ao Dev (o outro lado seguia rodando, ou o painel caiu no meio). `qa`: o QA precisa rodar, depois da revisão.
// Repete quem reprovou, quem o código novo alcança, e tudo quando o card virou cuidadosa depois; na cuidadosa, toda conferência é do
// commit que vai para a PR. Com alguma conferência ligada, pelo menos uma viu esse commit.
// `arquivosEntre(commit)`: os arquivos que mudaram de lá até `cabeca`, ou null se não deu para saber.
export async function oQueFalta({ card, lidos, ligadas, cabeca = null, spec = "", arquivosEntre = async () => null }) {
  const pedidas = CONFERENCIAS.filter((e) => precisa(card, e, ligadas));
  const falta = [], reprovados = [];
  let vista = false;
  for (const etapa of pedidas) {
    const f = ultimoFecho(lidos, etapa);
    if (!f) { falta.push(etapa); continue; }
    const noCommit = Boolean(cabeca) && f.commit === cabeca;
    if (f.tipo === "reprovou" && noCommit && !f.depois.some((e) => e.tipo === "volta")) { reprovados.push(f); continue; }
    if (!f.passou || !cabeca || !f.commit || f.virou || (f.spec && etapa !== "seguranca" && f.spec !== marcaDoSpec(spec))) { falta.push(etapa); continue; }
    if (noCommit) { vista = true; continue; }
    // Fecho de antes de o spec ser marcado: noutro commit, não há como saber se ele é o mesmo.
    if (nivelDo(card) === "cuidadosa" || (etapa === "qa" && !f.spec) || alcanca(etapa, await arquivosEntre(f.commit), { spec })) falta.push(etapa);
  }
  if (!falta.length && !reprovados.length && !vista && pedidas.length) falta.push(pedidas[0]);
  return { revisao: DA_REVISAO.filter((e) => falta.includes(e)), reprovados, qa: falta.includes("qa") };
}

// Os achados não bloqueantes que a revisão deixou no commit `cabeca`, de quem passou e de quem reprovou: [{ etapa, itens }].
export function levesDoCommit({ card, lidos, ligadas, cabeca }) {
  if (!cabeca) return [];
  return DA_REVISAO.filter((e) => precisa(card, e, ligadas)).map((etapa) => {
    const f = ultimoFecho(lidos, etapa);
    return { etapa, itens: f?.commit === cabeca ? f.achados.filter((a) => a.bloqueante === false) : [] };
  }).filter((l) => l.itens.length);
}
// O commit da PR aberta: o gravado no evento `pr`; no card de antes disso, o da última checagem verde.
export function commitDaPR(lidos) {
  return lidos.findLast((e) => e.tipo === "pr")?.dados?.commit ?? lidos.findLast((e) => e.tipo === "checagem" && e.dados?.ok === true)?.dados.cabeca ?? null;
}
// A rodada só de leves já aconteceu desde o último pedido do dono? É uma por entrega: a revisão sempre acha mais alguma coisa.
export function jaFoiPorLeves(lidos) {
  const i = lidos.findLastIndex((e) => e.tipo === "volta" && e.dados?.origem === "dono");
  return lidos.slice(i + 1).some((e) => e.tipo === "volta" && e.dados?.soLeves === true);
}
export const faltaAlgo = (f) => f.revisao.length > 0 || f.reprovados.length > 0 || f.qa;
