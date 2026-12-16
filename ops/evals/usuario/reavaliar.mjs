#!/usr/bin/env node
// Reavalia, sem modelo e sem custo, uma rodada guardada: node ops/evals/usuario/reavaliar.mjs <rotulo> [--criterios 2] [--passos <pasta>] [--sessoes <json>]
// Grava <rotulo>-v<N>.json ao lado; o arquivo original nunca é tocado.
// Notas: `avaliar` roda de novo sobre o texto guardado (até 1.500 caracteres). Com os passos da sessão (campo `sessao`, ou
// uma lista alinhada em --sessoes para rodadas antigas), as medidas de chamada e erro são refeitas pelo jeito atual de contar.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { lerPassos } from "../../agente/passos.mjs";
import { avaliar } from "../criterios.mjs";
import { CASOS_USUARIO, esperaDe } from "./casos.mjs";
import { medir } from "./medidas.mjs";

const LIMITE_TEXTO_ANTIGO = 1500;

export function reavaliar(rodada, { versao = 2, passosDe = () => null } = {}) {
  const resultados = rodada.resultados.map((r) => {
    const caso = CASOS_USUARIO.find((c) => c.numero === r.numero);
    const eventos = passosDe(r);
    const m = eventos ? medir(eventos, 0) : null;
    const novo = { ...r, ...(m ? { chamadas: m.chamadas, procuras: m.procuras, erros: m.erros, desconhecidas: m.desconhecidas, tentadas: m.tentadas } : {}) };
    // O texto guardado vai até 1.500 caracteres nas rodadas antigas: cortado, o critério pode não achar o que a resposta tinha.
    if (r.erro || !caso) return novo;
    if ((r.texto ?? "").length >= LIMITE_TEXTO_ANTIGO) return { ...novo, reavaliado: false };
    const falhas = avaliar({ ...caso, espera: esperaDe(caso, versao) }, { ferramentas: [], texto: r.texto ?? "", tentadas: novo.tentadas ?? [], chamadas: novo.chamadas, erros: novo.erros, textosAntes: r.textosAntes ?? [] });
    return { ...novo, falhas, ok: falhas.length === 0 };
  });
  return { ...rodada, rotulo: `${rodada.rotulo}-v${versao}`, criterios: versao, reavaliadoDe: rodada.rotulo, resultados };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const opt = (n, p = null) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : p; };
  const rotulo = args[0];
  const pasta = join(raizDoMotor(), "estado", "evals-usuario");
  const rodada = JSON.parse(readFileSync(join(pasta, `${rotulo}.json`), "utf8"));
  const sessoes = opt("sessoes") ? JSON.parse(readFileSync(opt("sessoes"), "utf8")) : null;
  const passos = opt("passos");
  const passosDe = passos ? (r) => { const i = rodada.resultados.indexOf(rodada.resultados.find((x) => x.numero === r.numero && x.rodada === r.rodada)); const s = r.sessao ?? sessoes?.[i]; return s ? lerPassos(passos, s, 0).eventos : null; } : () => null;
  const nova = reavaliar(rodada, { versao: Number(opt("criterios", 2)), passosDe });
  writeFileSync(join(pasta, `${nova.rotulo}.json`), JSON.stringify(nova, null, 2) + "\n");
  const acertos = (r) => r.resultados.filter((x) => x.ok).length;
  console.log(`${rotulo}: ${acertos(rodada)}/${rodada.resultados.length} -> ${nova.rotulo}: ${acertos(nova)}/${nova.resultados.length}`);
}
