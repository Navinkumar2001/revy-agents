// O fuso da instalação (config/cliente.json > fuso): vale para rotina, lembrete, aviso, teto por dia e toda hora escrita.
// Sem o campo, São Paulo, que é como toda instalação nasceu. O arquivo é relido no máximo a cada 2 s: trocar no painel vale
// para o gateway e para as rotinas sem reiniciar nada. Lê o JSON direto (cliente.mjs depende de erros.mjs, que usa este).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { raizDoWorkspace } from "./raizes.mjs";
import { gravarAtomico } from "./util.mjs";

export const FUSO_PADRAO = "America/Sao_Paulo";
export function fusoValido(v) {
  if (typeof v !== "string" || !/^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/.test(v)) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: v }); return true; } catch { return false; }
}

const doArquivo = (raiz) => { try { return JSON.parse(readFileSync(join(raiz, "config", "cliente.json"), "utf8"))?.fuso; } catch { return undefined; } };
export const fusoDe = (raiz) => { const v = doArquivo(raiz); return fusoValido(v) ? v : FUSO_PADRAO; };
// `null` no arquivo: instalação nova que ainda não escolheu. Sem o campo é instalação antiga, e fica em São Paulo.
export const semFusoEscolhido = (raiz) => doArquivo(raiz) === null;

const VALE_MS = 2000;
let lido = null;
export function fuso() {
  const chave = `${process.env.BRAIN_RAIZ ?? ""}|${process.env.BRAIN_WORKSPACE ?? ""}`, t = performance.now();
  if (lido?.chave !== chave || t - lido.em > VALE_MS) lido = { chave, em: t, fuso: fusoDe(raizDoWorkspace()) };
  return lido.fuso;
}

export function gravarFuso(raiz, novo) {
  if (!fusoValido(novo)) throw Object.assign(new Error("Escolha um fuso horário da lista."), { status: 400 });
  const arq = join(raiz, "config", "cliente.json");
  let atual = {};
  try { atual = JSON.parse(readFileSync(arq, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw Object.assign(new Error("O config/cliente.json não está legível. Corrija o arquivo antes de salvar."), { status: 500 }); }
  gravarAtomico(arq, `${JSON.stringify({ ...atual, fuso: novo }, null, 2)}\n`);
  lido = null;
  return "config/cliente.json";
}

export const cidadeDoFuso = (f = fuso()) => (f === FUSO_PADRAO ? "São Paulo" : f.split("/").at(-1).replace(/_/g, " "));

// Um Intl.DateTimeFormat no fuso da instalação, feito de novo só quando o fuso muda.
export function noFuso(locale, opcoes = {}) {
  let formato = null, feitoPara = null;
  const atual = () => { const f = fuso(); if (f !== feitoPara) { formato = new Intl.DateTimeFormat(locale, { ...opcoes, timeZone: f }); feitoPara = f; } return formato; };
  return { format: (d) => atual().format(d), formatToParts: (d) => atual().formatToParts(d) };
}

const DIA = noFuso("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
/** "AAAA-MM-DD" do instante, no dia da casa. */
export const diaLocal = (ms = Date.now()) => DIA.format(new Date(ms));

const RELOGIO = noFuso("en-US", { hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
/** Quantos ms o relógio da casa está à frente do UTC neste instante (São Paulo: -3 h). Muda no horário de verão. */
export function deslocamento(ms) {
  const p = Object.fromEntries(RELOGIO.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60_000) * 60_000;
}

/** O instante (ms) de um dia e hora da casa. Hora que o horário de verão pula vira a seguinte. */
export function instanteLocal(dia, hora = "00:00") {
  const parede = Date.parse(`${dia}T${hora}:00Z`), t = parede - deslocamento(parede), d = deslocamento(t);
  return parede - d === t ? t : parede - Math.min(d, deslocamento(parede - d));
}

/** Na volta do horário de verão a mesma hora passa duas vezes: `true` na segunda, para a rotina não rodar de novo. */
export const horaRepetida = (ms) => deslocamento(ms - 3_600_000) - deslocamento(ms) === 3_600_000;
