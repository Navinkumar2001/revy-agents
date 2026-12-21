// A pasta em que o ajudantes-hook.mjs conta os ajudantes abertos: um arquivo por ajudante em <pasta>/<sessão>/. O arquivo
// só sai no PostToolUse ou com o teto do turno (tempo-do-turno.mjs); o processo que morre (Parar, limite, painel reiniciado) não roda o Post e deixa os
// dele para trás. Quando um processo `claude` começa numa sessão, nenhum ajudante de antes está vivo nela (um turno do chat
// e um processo da etapa por vez): a pasta da sessão pode ir embora inteira.
import { lstatSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const pastaDosAjudantes = (raiz) => join(raiz, "estado", "ajudantes-claude");

// Apaga só <raiz>/estado/ajudantes-claude/<sessão>: sessão que não é UUID, caminho que não é pasta comum ou que sai de lá
// (link simbólico na sessão, na pasta de todos ou em estado/) fica como está. Nunca lança: devolve se apagou.
export function esquecerAjudantes(raiz, sessao) {
  if (typeof sessao !== "string" || !UUID.test(sessao)) return false;
  const base = pastaDosAjudantes(raiz), dir = join(base, sessao);
  try {
    const st = lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory() || lstatSync(base).isSymbolicLink()) return false;
    if (realpathSync(dir) !== join(realpathSync(raiz), "estado", "ajudantes-claude", sessao)) return false;
    rmSync(dir, { recursive: true, force: true });
    return true;
  } catch { return false; }
}
