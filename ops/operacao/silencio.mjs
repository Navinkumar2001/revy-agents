// O horário de silêncio dos avisos (Ajustes, Notificações), por pessoa: config/silencio.json
// { "<pessoa>": { "ligado": true, "de": 22, "ate": 7 } }, horas cheias no fuso da casa. No intervalo o push não sai e o app
// do computador não recebe; o aviso continua no sino.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fusoDe } from "../comum/fuso.mjs";
import { gravarAtomico, ehObjeto } from "../comum/util.mjs";

export const ARQUIVO_SILENCIO = "config/silencio.json";
export const SILENCIO_PADRAO = Object.freeze({ ligado: false, de: 22, ate: 7 });
const hora = (h) => Number.isInteger(h) && h >= 0 && h <= 23;

function todos(raiz) {
  const arquivo = join(raiz, ARQUIVO_SILENCIO);
  try { const d = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {}; return ehObjeto(d) ? d : {}; } catch { return {}; } // arquivo quebrado: avisa como sempre
}

export function lerSilencio(raiz, pessoa) {
  const s = todos(raiz)[pessoa];
  return s && hora(s.de) && hora(s.ate) && s.de !== s.ate ? { ligado: s.ligado === true, de: s.de, ate: s.ate } : { ...SILENCIO_PADRAO };
}

export function gravarSilencio(raiz, pessoa, { ligado, de, ate } = {}) {
  if (typeof ligado !== "boolean" || !hora(de) || !hora(ate) || de === ate) throw Object.assign(new Error("Escolha duas horas diferentes para o silêncio."), { status: 400 });
  const arquivo = join(raiz, ARQUIVO_SILENCIO);
  mkdirSync(dirname(arquivo), { recursive: true });
  gravarAtomico(arquivo, `${JSON.stringify({ ...todos(raiz), [pessoa]: { ligado, de, ate } }, null, 2)}\n`);
  return ARQUIVO_SILENCIO;
}

// A hora de agora cai no intervalo? "das 22 às 7" atravessa a meia-noite.
export function emSilencio(raiz, pessoa, agora = Date.now()) {
  const { ligado, de, ate } = lerSilencio(raiz, pessoa);
  if (!ligado) return false;
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: fusoDe(raiz), hour: "2-digit", hourCycle: "h23" }).format(new Date(agora)));
  return de < ate ? h >= de && h < ate : h >= de || h < ate;
}
