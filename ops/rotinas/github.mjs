// Leituras do GitHub pelo `gh`, sem shell. Toda falha lança Error com causa curta (nunca o stdout inteiro).
import { executar as executarPadrao } from "../claude-code/proc.mjs";
import { ambienteGit } from "../claude-code/git-seguro.mjs";
import { MAX_DIFF_BYTES, MAX_ARQUIVO_BYTES, eventoDoReview } from "./constantes.mjs";

// Nome de branch aceito: sem "-" na frente, sem "..", só caracteres comuns de ref.
export const REF_VALIDA = /^(?!-)(?!.*\.\.)[A-Za-z0-9._\/-]{1,200}$/;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9._-]{1,100}$/;
// `isDraft` só existe em PRs: `gh search issues --json isDraft` falha com campo desconhecido.
const CAMPOS = { prs: "number,title,url,repository,author,isDraft", issues: "number,title,url,repository,author" };
export const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\[bot\])?$/;
const JQ_PEDIDOS = '.[] | select(.event == "review_requested") | [.requested_reviewer.login // "", .created_at] | @tsv';
const GUARDA_EU_MS = 3600_000;
const SHA40 = /^[0-9a-fA-F]{40}$/;
const CONTROLE = /[\u0000-\u001f\u007f]/;
const CHECK_FALHOU = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure"]);

// O `gh search` junta os argumentos depois do `--` e põe entre aspas o que tem espaço: a consulta inteira num argumento
// só virava uma frase entre aspas ("Invalid search query", 16 dez). Um argumento por termo; `campo:"duas palavras"` fica inteiro.
export function termosDaConsulta(consulta) {
  return String(consulta).match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
}

function repoValido(slug) {
  if (typeof slug !== "string" || !SLUG.test(slug)) throw new Error("GitHub: repositório inválido");
}
function prValida(slug, numero) {
  repoValido(slug);
  if (!Number.isInteger(numero) || numero < 1) throw new Error("GitHub: número de PR inválido");
}
function idValido(id) {
  if (!Number.isInteger(id) || id < 1) throw new Error("GitHub: id de review inválido");
}
function cortar(texto, max) {
  if (Buffer.byteLength(texto) <= max) return texto;
  return Buffer.from(texto).subarray(0, max).toString("utf8").replace(/�+$/, "");
}

// A linha do comentário a partir do diff_hunk que o GitHub devolve: o trecho vai do cabeçalho @@ até a linha comentada,
// que é a última. Linha com "-" é do lado antigo (LEFT) e leva o número antigo; as outras, o número novo. Sem trecho
// legível, null (o comentário fica no arquivo).
export function linhaDoTrecho(trecho) {
  if (typeof trecho !== "string" || !trecho) return null;
  let velha = null, nova = null, ultima = null;
  for (const bruta of trecho.replace(/\r?\n$/, "").split("\n")) {
    const l = bruta.replace(/\r$/, "");
    const cab = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (cab) { velha = Number(cab[1]); nova = Number(cab[2]); ultima = null; continue; }
    if (nova === null || l.startsWith("\\")) continue; // antes do cabeçalho, ou "\ No newline at end of file"
    if (l.startsWith("-")) { ultima = velha; velha++; }
    else if (l.startsWith("+")) { ultima = nova; nova++; }
    else { ultima = nova; velha++; nova++; }
  }
  return Number.isInteger(ultima) && ultima > 0 ? ultima : null;
}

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
    const saida = await gh(["search", alvo, "--json", CAMPOS[alvo], "--limit", "50", "--", ...termosDaConsulta(consulta)]);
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

  // ISO do último `review_requested` para `login` na PR, ou null se não houve (pedido a um time, por exemplo).
  // Uma chamada por PR; `--jq` roda por página, então o resultado já vem em linhas "login<TAB>quando".
  async function momentoDoPedido(slug, numero, login) {
    if (typeof slug !== "string" || !SLUG.test(slug)) throw new Error("GitHub: repositório inválido");
    if (!Number.isInteger(numero) || numero < 1) throw new Error("GitHub: número de PR inválido");
    if (typeof login !== "string" || !LOGIN.test(login)) throw new Error("GitHub: login inválido");
    const saida = await gh(["api", `repos/${slug}/issues/${numero}/timeline`, "--paginate", "--jq", JQ_PEDIDOS]);
    let ultimo = null;
    for (const linha of saida.split("\n")) {
      const [quem, quando] = linha.replace(/\r$/, "").split("\t");
      if (!quando || quem.toLowerCase() !== login.toLowerCase() || Number.isNaN(Date.parse(quando))) continue;
      if (ultimo === null || Date.parse(quando) > Date.parse(ultimo)) ultimo = quando;
    }
    return ultimo;
  }

  async function lerPR(slug, n) {
    prValida(slug, n);
    const saida = await gh(["pr", "view", String(n), "--repo", slug, "--json", "state,title,author,baseRefName,headRefOid,url,files"]);
    let j;
    try { j = JSON.parse(saida); } catch { throw new Error("GitHub: resposta do gh não é JSON"); }
    if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("GitHub: resposta do gh não é um objeto");
    const arquivos = Array.isArray(j.files) ? j.files.map((f) => f?.path).filter((c) => typeof c === "string") : [];
    return { estado: j.state, titulo: j.title, autor: j.author?.login ?? "", base: j.baseRefName, cabeca: j.headRefOid, url: j.url, arquivos };
  }

  async function diff(slug, n) {
    prValida(slug, n);
    return cortar(await gh(["pr", "diff", String(n), "--repo", slug]), MAX_DIFF_BYTES);
  }

  // Conteúdo do arquivo na cabeça da PR, ou null (caminho/sha inválido, arquivo grande ou binário). Nada inválido chega ao gh.
  async function arquivoNaCabeca(slug, caminho, sha) {
    repoValido(slug);
    if (typeof sha !== "string" || !SHA40.test(sha)) return null;
    if (typeof caminho !== "string" || !caminho || caminho.startsWith("/") || CONTROLE.test(caminho) || caminho.includes("\\")) return null;
    const partes = caminho.split("/");
    if (partes.some((p) => p === "" || p === "." || p === "..")) return null;
    const url = `repos/${slug}/contents/${partes.map(encodeURIComponent).join("/")}?ref=${sha}`;
    const texto = await gh(["api", url, "-H", "Accept: application/vnd.github.raw"]);
    if (Buffer.byteLength(texto) > MAX_ARQUIVO_BYTES || texto.includes("\0")) return null;
    return texto;
  }

  // O review pendente só aparece para o autor; o filtro por login aqui é defesa.
  async function pendenteDe(slug, n, login) {
    prValida(slug, n);
    if (typeof login !== "string" || !LOGIN.test(login)) throw new Error("GitHub: login inválido");
    const saida = await gh(["api", `repos/${slug}/pulls/${n}/reviews`, "--paginate", "--jq", '.[] | select(.state == "PENDING") | [.id, .user.login, .commit_id] | @tsv']);
    for (const linha of saida.split("\n")) {
      const [id, quem, commit] = linha.replace(/\r$/, "").split("\t");
      if (!id || !quem || quem.toLowerCase() !== login.toLowerCase() || !/^\d+$/.test(id)) continue;
      return { id: Number(id), commit: commit ?? "" };
    }
    return null;
  }

  async function comentariosDoPendente(slug, n, id) {
    prValida(slug, n);
    idValido(id);
    const base = `repos/${slug}/pulls/${n}/reviews/${id}`;
    const corpo = (await gh(["api", base, "--jq", ".body"])).trim();
    // O GitHub não devolve line/original_line/side nos comentários de /reviews/<id>/comments (nem no pendente nem no
    // enviado): só position e diff_hunk. A linha sai do trecho do diff, que termina na linha comentada.
    const saida = await gh(["api", `${base}/comments`, "--paginate", "--jq", ".[] | {caminho: .path, linha: .line, original: .original_line, trecho: .diff_hunk, texto: .body} | @json"]);
    const comentarios = [];
    for (const linha of saida.split("\n")) {
      if (!linha.trim()) continue;
      let c;
      try { c = JSON.parse(linha); } catch { throw new Error("GitHub: comentário do gh não é JSON"); }
      if (!c || typeof c !== "object") throw new Error("GitHub: comentário do gh inválido");
      const numero = [c.linha, c.original].find((n) => Number.isInteger(n) && n > 0) ?? linhaDoTrecho(c.trecho);
      comentarios.push({ caminho: c.caminho, linha: numero, texto: c.texto });
    }
    return { corpo, comentarios };
  }

  // Única escrita. Lança em erro; a mensagem não carrega a saída do gh. O event é o que o dono escolheu, da lista fechada
  // (constantes.mjs); qualquer outro valor vira COMMENT.
  async function enviarPendente(slug, n, id, evento = "COMMENT") {
    prValida(slug, n);
    idValido(id);
    try { await gh(["api", "-X", "POST", `repos/${slug}/pulls/${n}/reviews/${id}/events`, "-f", `event=${eventoDoReview(evento)}`]); }
    catch (e) { throw new Error(String(e.message).startsWith("GitHub: o gh demorou") ? "GitHub: o gh demorou demais ao enviar o review" : "GitHub: não consegui enviar o review"); }
  }

  // Como estão os checks da cabeça da PR, só leitura: check runs (GitHub Actions e apps) e os status antigos (commit
  // status). { pendentes, falharam, total }. Check run não terminado (queued, in_progress, waiting...) e status
  // "pending" contam como pendentes; falha, timeout, cancelado e "error" como falharam.
  async function checksDaCabeca(slug, sha) {
    repoValido(slug);
    if (typeof sha !== "string" || !SHA40.test(sha)) throw new Error("GitHub: sha inválido");
    const runs = await gh(["api", `repos/${slug}/commits/${sha}/check-runs`, "--paginate", "--jq", '.check_runs[] | [.status, (.conclusion // "")] | @tsv']);
    const status = await gh(["api", `repos/${slug}/commits/${sha}/status`, "--jq", ".statuses[] | .state"]);
    let pendentes = 0, falharam = 0, total = 0;
    for (const linha of runs.split("\n")) {
      const [estado, conclusao] = linha.replace(/\r$/, "").split("\t");
      if (!estado) continue;
      total++;
      if (estado !== "completed") pendentes++;
      else if (CHECK_FALHOU.has(conclusao)) falharam++;
    }
    for (const linha of status.split("\n")) {
      const estado = linha.trim();
      if (!estado) continue;
      total++;
      if (estado === "pending") pendentes++;
      else if (estado === "failure" || estado === "error") falharam++;
    }
    return { pendentes, falharam, total };
  }

  return { buscar, eu, baseDoRepo, momentoDoPedido, lerPR, diff, arquivoNaCabeca, pendenteDe, comentariosDoPendente, enviarPendente, checksDaCabeca };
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
