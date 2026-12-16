// O agente lê mensagens de estranhos e roda ferramentas com qualquer argumento: todo arquivo que uma ferramenta lê ou
// grava por pedido dele fica em <pasta da prospecção>/prints/, fora das pastas de sessão e perfil.
// Vale o caminho real (links seguidos), não o escrito: um link dentro de prints/ para fora é recusado.
// Portado de antigo:lib/caminho.mjs (soEmDados); a pasta agora vem de quem chama.
import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

export const FORA = "arquivo-fora-de-prints";
const PROIBIDAS = ["wa-sessao", "perfil-chrome", "perfil-instagram"];

// Caminho real: a parte que existe passa pelo realpath e o resto (arquivo novo, pasta nova) vai por cima.
// Link quebrado ou erro que não seja "não existe" dá null.
function caminhoReal(abs) {
  const resto = [];
  let atual = abs;
  for (;;) {
    try {
      return join(realpathSync.native(atual), ...resto);
    } catch (e) {
      if (e.code !== "ENOENT") return null;
    }
    try {
      lstatSync(atual);
      return null;
    } catch { /* não existe: sobe um nível */ }
    const pai = dirname(atual);
    if (pai === atual) return null;
    resto.unshift(basename(atual));
    atual = pai;
  }
}

/**
 * Caminho real de `arg` (relativo ao cwd) se ele cai dentro de `pasta` (a prints/ da prospecção) e fora de
 * wa-sessao/, perfil-chrome/ e perfil-instagram/. Senão lança um erro com code FORA.
 * `gravar` só muda a mensagem; a regra é a mesma para ler e gravar.
 */
export function soEmPrints(arg, { gravar = false, pasta } = {}) {
  const recusa = () => Object.assign(
    new Error(`arquivo fora da pasta de prints (ou numa pasta de sessão/perfil); ${gravar ? "grave" : "leia"} só dentro dela`),
    { code: FORA },
  );
  if (typeof arg !== "string" || !arg || typeof pasta !== "string" || !pasta) throw recusa();
  let raiz;
  try { raiz = realpathSync.native(pasta); } catch { throw recusa(); }
  const real = caminhoReal(resolve(process.cwd(), arg));
  if (!real || !real.startsWith(raiz + sep)) throw recusa();
  const primeira = real.slice(raiz.length + 1).split(sep)[0].toLowerCase();
  if (PROIBIDAS.includes(primeira)) throw recusa();
  return real;
}
