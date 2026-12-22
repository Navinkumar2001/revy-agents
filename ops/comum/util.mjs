import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

// Id de conta Composio (config/composio-contas.json, config/agentes.json): uma definição só.
export const ID_CONTA = /^[A-Za-z0-9_-]{1,120}$/;

// Um temporário por processo: painel, timer e gateway gravam os mesmos arquivos. O pid não basta, em contêineres ele se repete.
const MARCA = randomBytes(6).toString("hex");
export const temporarioDe = (arquivo) => `${arquivo}.${MARCA}.tmp`;

// Grava num temporário ao lado e renomeia: quem lê nunca vê meio arquivo. `modo`: 0o600 nos que guardam segredo.
export function gravarAtomico(arquivo, conteudo, modo) {
  const temporario = temporarioDe(arquivo);
  mkdirSync(dirname(arquivo), { recursive: true });
  try {
    writeFileSync(temporario, conteudo, { mode: modo });
    renameSync(temporario, arquivo);
  } catch (e) {
    try { rmSync(temporario, { force: true }); } catch { /* vale o primeiro erro */ }
    throw e;
  }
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

// Objeto simples: nem null, nem lista.
export const ehObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Minúsculas e sem acento, para comparar texto digitado.
export const semAcento = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Espera sem soltar o processo: para código todo síncrono (instalar, serviços).
export const dormirParado = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

// O valor depois de `--nome` na linha de comando; sem a opção, null.
export function opcao(nome, argv = process.argv) {
  const i = argv.indexOf(`--${nome}`);
  return i > 0 ? argv[i + 1] : null;
}
