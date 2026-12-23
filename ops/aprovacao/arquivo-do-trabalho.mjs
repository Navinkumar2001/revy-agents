// O arquivo é da pasta do trabalho da rotina (a worktree e os dados que o motor deixou para ela)? É o que ela pode ler e publicar sem
// perguntar. `~`, `..` e link simbólico se resolvem no disco: vale onde o arquivo está, e não o nome dele.
import { realpathSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

const SEGREDO = /^(\.env(\.(?!(example|sample|template)$).*)?|\.git|\.ssh|\.gnupg|\.aws|\.azure|\.docker|\.kube|\.claude.*|\.config|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519).*|.*\.(pem|key|p12|pfx|jks|keystore))$/i;
/** Alguma parte do caminho costuma guardar senha ou chave? */
export const temSegredo = (caminho) => String(caminho).split(/[\\/]/).some((x) => SEGREDO.test(x));

const real = (p) => { try { return realpathSync.native(p); } catch { return null; } };
const dentro = (pasta, p) => p === pasta || p.startsWith(pasta.endsWith(sep) ? pasta : pasta + sep);

/** Devolve a função que diz o que um caminho é: "arquivo", "pasta", ou null (de fora, segredo, não existe, não se sabe a pasta). */
export function leitorDoTrabalho({ pastas = [], cwd = null, raiz = null } = {}) {
  const brain = raiz ? real(raiz) : null;
  // A pasta do brain (ou uma acima) nunca é o trabalho: ali moram as pessoas, as contas e o que é privado.
  const areas = cwd ? pastas.map(real).filter((p) => p && !(raiz && (!brain || dentro(p, brain)))) : [];
  return (caminho) => {
    if (!areas.length || !caminho || caminho.startsWith("~")) return null;
    const p = real(resolve(cwd, caminho)), area = p && areas.find((a) => dentro(a, p));
    if (!area || temSegredo(relative(area, p))) return null;
    try { const s = statSync(p); return s.isFile() ? "arquivo" : s.isDirectory() ? "pasta" : null; } catch { return null; }
  };
}
