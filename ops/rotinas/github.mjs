// Leituras do GitHub pelo `gh`, sem shell. Toda falha lança Error com causa curta (nunca o stdout inteiro).
import { executar as executarPadrao } from "../claude-code/proc.mjs";
import { ambienteGit } from "../claude-code/git-seguro.mjs";

// Nome de branch aceito: sem "-" na frente, sem "..", só caracteres comuns de ref.
export const REF_VALIDA = /^(?!-)(?!.*\.\.)[A-Za-z0-9._\/-]{1,200}$/;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9._-]{1,100}$/;
// `isDraft` só existe em PRs: `gh search issues --json isDraft` falha com campo desconhecido.
const CAMPOS = { prs: "number,title,url,repository,author,isDraft", issues: "number,title,url,repository,author" };
const GUARDA_EU_MS = 3600_000;

export function criarGitHub({ executar = executarPadrao, agora = Date.now } = {}) {
  async function gh(args) {
    let r;
    try { r = await executar("gh", args, { ambiente: ambienteGit({ GIT_TERMINAL_PROMPT: "0" }), tempo: 30_000 }); }
    catch { throw new Error("GitHub: não consegui rodar o gh"); }
    if (r.timeout) throw new Error("GitHub: o gh demorou demais");
    if (r.status !== 0) {
      const causa = String(r.stderr ?? "").split("\n")[0].trim().slice(0, 120);
      throw new Error(`GitHub: o gh saiu com erro (${r.status})${causa ? `: ${causa}` : ""}`);
    }
    return String(r.stdout ?? "");
  }

  async function buscar(alvo, consulta) {
    if (!Object.hasOwn(CAMPOS, alvo)) throw new Error('GitHub: o alvo precisa ser "prs" ou "issues"');
    const saida = await gh(["search", alvo, "--json", CAMPOS[alvo], "--limit", "50", "--", consulta]);
    let lista;
    try { lista = JSON.parse(saida); } catch { throw new Error("GitHub: resposta do gh não é JSON"); }
    if (!Array.isArray(lista)) throw new Error("GitHub: resposta do gh não é uma lista");
    return lista;
  }

  let guardado = null; // { login, ate }
  async function eu() {
    if (guardado && agora() < guardado.ate) return guardado.login;
    let login = "";
    try { login = (await gh(["api", "user", "--jq", ".login"])).trim(); } catch { return null; }
    if (!login) return null;
    guardado = { login, ate: agora() + GUARDA_EU_MS };
    return login;
  }

  async function baseDoRepo(slug) {
    if (typeof slug !== "string" || !SLUG.test(slug)) throw new Error("GitHub: repositório inválido");
    const base = (await gh(["repo", "view", slug, "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"])).trim();
    if (!REF_VALIDA.test(base)) throw new Error("GitHub: branch padrão inválido");
    return base;
  }

  return { buscar, eu, baseDoRepo };
}

// Forma de um token do GitHub (ghp_, gho_, github_pat_..., ou o hex antigo): só letra, número e _. Nada que quebre linha ou shell.
export const TOKEN_GH = /^[A-Za-z0-9_]{20,255}$/;
const SEM_LOGIN = "o gh do servidor não está logado";

// O token do `gh` do servidor, para o GH_TOKEN do claude da rotina (rodarRotina). A saída do gh nunca vai para a mensagem
// de erro: o stdout é o token e o stderr pode citá-lo. O erro é sempre o mesmo, sem `cause`.
export async function tokenDoServidor({ executar = executarPadrao } = {}) {
  let r;
  try { r = await executar("gh", ["auth", "token"], { ambiente: ambienteGit({ GIT_TERMINAL_PROMPT: "0" }), tempo: 30_000 }); } catch { r = null; }
  const token = r && !r.timeout && r.status === 0 ? String(r.stdout ?? "").trim() : "";
  if (!TOKEN_GH.test(token)) throw new Error(SEM_LOGIN);
  return token;
}
