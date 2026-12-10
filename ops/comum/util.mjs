import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

// Id de conta Composio (config/composio-contas.json, config/agentes.json): uma definição só.
export const ID_CONTA = /^[A-Za-z0-9_-]{1,120}$/;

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

// Caminho dentro de <raiz>/estado/, para os transportes falsos dos testes.
export function dentroDeEstado(raiz, caminho) {
  const rel = relative(resolve(raiz, "estado"), resolve(caminho));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

// Escapa os metacaracteres de regex para montar um RegExp a partir de texto literal.
export const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
