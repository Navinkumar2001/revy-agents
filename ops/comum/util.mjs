import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Grava num temporário ao lado e renomeia: quem lê nunca vê meio arquivo.
export function gravarAtomico(arquivo, conteudo) {
  const temporario = arquivo + ".tmp";
  mkdirSync(dirname(arquivo), { recursive: true });
  writeFileSync(temporario, conteudo);
  renameSync(temporario, arquivo);
}

// JSON do disco; arquivo ausente ou ilegível devolve `padrao` (null se omitido).
export function lerJson(caminho, padrao = null) {
  try { return JSON.parse(readFileSync(caminho, "utf8")); } catch { return padrao; }
}

export function erro(status, message) { return Object.assign(new Error(message), { status }); }

// Escapa os metacaracteres de regex para montar um RegExp a partir de texto literal.
export const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
