// Leitura do GitHub pelo vigia de PR, com o gh do servidor. Só lê; a única escrita é `gh run rerun --failed`.
// Toda falha vira null (ou { erro }): o vigia tenta de novo na próxima volta, nada aqui lança.
import { executar as executarPadrao } from "../claude-code/proc.mjs";
import { ambienteGit } from "../claude-code/git-seguro.mjs";

const UMA_HORA = 3_600_000;
const FIM_DO_LOG = 8000;
const CORTADA = Symbol("cortada");

export function numeroDaPR(url) {
  const m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(String(url ?? "").trim());
  return m ? { slug: m[1], numero: Number(m[2]) } : null;
}

const json = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
const linhas = (texto) => String(texto ?? "").split("\n").map((l) => l.trim()).filter(Boolean);

export function criarLeitorGitHub({ executar = executarPadrao, agora = Date.now } = {}) {
  const gh = async (args, extra = {}) => {
    try {
      const r = await executar("gh", args, { ambiente: ambienteGit({ GIT_TERMINAL_PROMPT: "0" }), ...extra });
      return r.status === 0 ? r : null;
    } catch { return null; }
  };

  let eu = null; // { login, ate }
  async function quemSouEu() {
    if (eu && agora() < eu.ate) return eu.login;
    const r = await gh(["api", "user", "--jq", ".login"]);
    const login = r ? r.stdout.trim() : "";
    if (!login) return null;
    eu = { login, ate: agora() + UMA_HORA };
    return login;
  }

  async function lerPR({ slug, numero }) {
    const r = await gh(["pr", "view", String(numero), "--repo", slug, "--json", "state,headRefOid,headRefName"]);
    const pr = r && json(r);
    if (!pr?.state || !pr.headRefOid) return null;
    return { estado: pr.state, sha: pr.headRefOid, branch: pr.headRefName };
  }

  async function runsDoCommit({ slug, branch, sha }) {
    const r = await gh(["run", "list", "--repo", slug, "--branch", branch, "--limit", "50", "--json", "databaseId,name,status,conclusion,attempt,headSha"]);
    const lista = r && json(r);
    if (!Array.isArray(lista)) return null;
    return lista.filter((x) => x.headSha === sha).map((x) => ({ id: x.databaseId, nome: x.name, status: x.status, conclusao: x.conclusion || null, tentativa: x.attempt ?? 1 }));
  }

  async function rodarDeNovo({ slug, id }) {
    const r = await gh(["run", "rerun", String(id), "--failed", "--repo", slug]);
    return r ? { ok: true } : { erro: `não consegui rodar de novo o run ${id}` };
  }

  async function logDaFalha({ slug, id }) {
    // `fim`: o executar guarda o fim do log, não os primeiros 4 MB (o fim é onde o job quebrou).
    const r = await gh(["run", "view", String(id), "--repo", slug, "--log-failed"], { tempo: 60_000, fim: FIM_DO_LOG });
    return r ? r.stdout.slice(-FIM_DO_LOG) : `(não consegui ler o log do run ${id})`;
  }

  // null: o gh falhou. CORTADA: a saída passou do teto do executar e a lista viria pela metade.
  async function itens(caminho) {
    const r = await gh(["api", "--paginate", caminho, "--jq", ".[] | tojson"]);
    if (!r) return null;
    if (r.cortado) return CORTADA;
    const out = [];
    for (const l of linhas(r.stdout)) {
      try { out.push(JSON.parse(l)); } catch { return null; }
    }
    return out;
  }

  const converter = (prefixo, x, local = null) => ({ id: `${prefixo}-${x.id}`, autor: x.user?.login ?? "", bot: x.user?.type === "Bot", texto: x.body ?? "", url: x.html_url ?? "", local });

  // Lista parcial nunca volta: com a saída cortada, { erro } (o vigia avisa no card); com o gh falhando, null. Para na
  // primeira fonte que falha.
  async function comentarios({ slug, numero }) {
    const base = `repos/${slug}`;
    const fontes = [];
    for (const caminho of [`${base}/issues/${numero}/comments`, `${base}/pulls/${numero}/comments`, `${base}/pulls/${numero}/reviews`]) {
      const lista = await itens(caminho);
      if (lista === CORTADA) return { erro: "a lista de comentários desta PR passou do teto de 4 MB do executar" };
      if (!lista) return null;
      fontes.push(lista);
    }
    const [gerais, deLinha, reviews] = fontes;
    return [
      ...gerais.map((x) => converter("ic", x)),
      ...deLinha.map((x) => converter("rc", x, x.path ? `${x.path}:${x.line ?? x.original_line ?? ""}` : null)),
      ...reviews.filter((x) => String(x.body ?? "").trim()).map((x) => converter("rv", x)),
    ];
  }

  return { quemSouEu, lerPR, runsDoCommit, rodarDeNovo, logDaFalha, comentarios };
}
