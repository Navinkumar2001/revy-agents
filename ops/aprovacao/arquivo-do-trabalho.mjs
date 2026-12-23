// O arquivo é da pasta do trabalho da rotina (a worktree e os dados que o motor deixou para ela)? É o que ela pode ler e publicar sem
// perguntar. `~`, `..` e link simbólico se resolvem no disco: vale onde o arquivo está, e não o nome dele.
import { closeSync, lstatSync, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const SEGREDO = /^(\.env(\.(?!(example|sample|template)$).*)?|\.git|\.ssh|\.gnupg|\.aws|\.azure|\.docker|\.kube|\.claude.*|\.config|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519).*|.*\.(pem|key|p12|pfx|jks|keystore))$/i;
/** Alguma parte do caminho costuma guardar senha ou chave? */
export const temSegredo = (caminho) => String(caminho).split(/[\\/]/).some((x) => SEGREDO.test(x));

const real = (p) => { try { return realpathSync.native(p); } catch { return null; } };
const dentro = (pasta, p) => p === pasta || p.startsWith(pasta.endsWith(sep) ? pasta : pasta + sep);

/**
 * Devolve a função que diz o que um caminho é: "arquivo", "pasta", ou null (de fora, segredo, não existe, não se sabe a pasta).
 * `soLink`: null só para o que está fora das `pastas`; segredo de dentro e a pasta do brain não contam.
 */
export function leitorDoTrabalho({ pastas = [], cwd = null, raiz = null } = {}, { soLink = false } = {}) {
  const brain = raiz ? real(raiz) : null;
  // A pasta do brain (ou uma acima) nunca é o trabalho: ali moram as pessoas, as contas e o que é privado.
  const areas = cwd ? pastas.map(real).filter((p) => p && !(!soLink && raiz && (!brain || dentro(p, brain)))) : [];
  return (caminho) => {
    if (!areas.length || !caminho || caminho.startsWith("~")) return null;
    const p = real(resolve(cwd, caminho)), area = p && areas.find((a) => dentro(a, p));
    if (!area || (!soLink && temSegredo(relative(area, p)))) return null;
    try { const s = statSync(p); return s.isFile() ? "arquivo" : s.isDirectory() ? "pasta" : soLink ? "outro" : null; } catch { return null; }
  };
}

/** O caminho leva para fora do trabalho, ou a um segredo dele? O que ainda não existe vale pela pasta em que estaria. */
export function levaParaFora(caminho, trabalho, leitor) {
  if (!caminho) return false;
  let p = resolve(trabalho.cwd, caminho), n = 0;
  for (; n < 64; n++) {
    try { lstatSync(p); break; } catch (e) {
      if (e.code === "ENAMETOOLONG") return false; // ninguém abre um nome desses
      if (e.code !== "ENOENT" && e.code !== "ENOTDIR") return true;
      p = dirname(p);
    }
  }
  return leitor(n ? p : caminho) === null;
}

/** Algum link dentro da pasta leva para fora? É o que `grep -R` e `rg --follow` seguem. `grandeDemais`: a resposta quando a pasta é grande demais para olhar. */
export function temLinkParaFora(pasta, trabalho, leitor, grandeDemais) {
  const vistas = new Set(), fila = [resolve(trabalho.cwd, pasta)];
  let entradas = 0;
  while (fila.length) {
    const p = real(fila.pop());
    if (!p || vistas.has(p)) continue;
    vistas.add(p);
    let lista;
    try { lista = readdirSync(p, { withFileTypes: true }); } catch { continue; }
    if ((entradas += lista.length) > 50_000) return grandeDemais;
    for (const x of lista) {
      const filho = join(p, x.name);
      if (x.isSymbolicLink() && leitor(filho) === null) return true;
      if (x.isDirectory() || x.isSymbolicLink()) fila.push(filho);
    }
  }
  return false;
}

// O formato dos tokens e chaves mais comuns, o endereço com senha e a linha de um .env. Toda repetição tem limite: o texto pode ser de terceiro.
const TOKEN = new RegExp([String.raw`gh[pousr]_[A-Za-z0-9]{20}|github_pat_\w{20}|glpat-[\w-]{20}|\bnpm_[A-Za-z0-9]{36}|\bhf_[A-Za-z0-9]{30}`, String.raw`\bsk-(?=[\w-]{0,60}\d)[\w-]{20}|\b[sr]k_(live|test)_\w{10}`,
  String.raw`\bA(KIA|SIA)[0-9A-Z]{16}|\bAIza[\w-]{35}|\bxox[a-z]-[\w-]{10}|\beyJ[\w-]{10,300}\.eyJ[\w-]{10}`, String.raw`-----BEGIN [A-Z ]{0,40}PRIVATE KEY`, String.raw`\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s\/:@]{1,100}:[^\s\/@]{8,200}@`, String.raw`\b[A-Z][A-Z0-9_]{0,60}(TOKEN|SECRET|SEGREDO|PASSWORD|SENHA|KEY)[A-Z0-9_]{0,20}=['\"]?(?=\S{0,60}\d)[^\s'\"]{12}`].join("|"));
export const temToken = (texto) => TOKEN.test(texto);

/** O arquivo, que vai ser publicado, tem algo com formato de token ou chave? O que não dá para ler conta como sim. */
export function arquivoComToken(caminho, cwd) {
  let fd;
  try {
    fd = openSync(resolve(cwd, caminho), "r");
    const b = Buffer.alloc(Math.min(statSync(resolve(cwd, caminho)).size, 8 * 1024 * 1024));
    return temToken(b.toString("latin1", 0, readSync(fd, b, 0, b.length, 0)));
  } catch { return true; } finally { if (fd !== undefined) closeSync(fd); }
}
