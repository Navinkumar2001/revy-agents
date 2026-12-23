// O comando da rotina de evento (`gh` e `git`) nos três temas. Ao contrário das outras ferramentas, aqui a lista é do que passa: o
// `gh api` alcança tudo que o login do GitHub alcança, e nem o nome nem as palavras dizem o que ele faz. Fora da lista, pergunta.
import { apiEscreve, destinoDoGhPermitido, ehGraphql, endpoint, lerApi, lerShell, posicionais } from "../claude-code/rotina-gh.mjs";
import { ACESSO, APAGAR, DUVIDA, palavras, temaDe } from "./tres-casos-palavras.mjs";

const MAIOR = 20_000; // comando maior que isto não é lido, e pergunta

// ---- gh api ----
const CAMPO_LIVRE = /^(title|body|state|state_reason|labels|assignees|milestone|base|event|commit_id|path|line|side|start_line|start_side|comments|in_reply_to|subject_type|maintainer_can_modify)$/;
const REPO = String.raw`repos/(?!\.+/)[\w.{}-]+/(?!\.+/)[\w.{}-]+`;
const API_LIVRE = {
  POST: new RegExp(`^${REPO}/(issues/\\d+/comments|pulls/\\d+/comments|pulls/\\d+/comments/\\d+/replies|pulls/\\d+/reviews|pulls/\\d+/reviews/\\d+/events)$`),
  PATCH: new RegExp(`^${REPO}/(issues/\\d+|pulls/\\d+|issues/comments/\\d+|pulls/comments/\\d+)$`),
  PUT: new RegExp(`^${REPO}/pulls/\\d+/reviews/\\d+$`),
};
function daApi(args) {
  const a = lerApi(args);
  if (a.erro || a.input.length) return DUVIDA; // opção que não se lê, ou corpo que não está no comando
  if (a.hostname.length) return ACESSO; // o login do GitHub iria para outro servidor
  if (a.header.some((h) => !/^(accept|x-github-api-version):/i.test(h))) return DUVIDA; // cabeçalho troca o método
  if (a.field.some((f) => f.slice(f.indexOf("=") + 1).startsWith("@"))) return DUVIDA; // campo que vem de arquivo
  const campos = [...a.raw, ...a.field].map((f) => [f.slice(0, Math.max(0, f.indexOf("="))), f.slice(f.indexOf("=") + 1)]), metodo = (a.method.at(-1) ?? "POST").toUpperCase();
  if (ehGraphql(a)) return apiEscreve(a) || campos.some(([, v]) => /mutation|\\u/i.test(v)) ? temaDe(campos.flatMap(([, v]) => palavras(v))) ?? DUVIDA : null;
  if (!apiEscreve(a) || metodo === "HEAD") return null;
  if (metodo === "DELETE") return APAGAR;
  const ep = endpoint(a) ?? "", chave = (k) => k.split("[").filter((x) => x && x !== "]").map((x) => x.replace(/\]$/, ""));
  if (Object.hasOwn(API_LIVRE, metodo) && API_LIVRE[metodo].test(ep)) {
    if (metodo !== "POST" && campos.some(([k, v]) => /^(body|title)$/.test(k) && /^\s*(null)?\s*$/.test(v))) return APAGAR; // esvaziar também é apagar
    return campos.every(([k, v]) => k && chave(k).every((x) => CAMPO_LIVRE.test(x)) && (k !== "event" || /^(APPROVE|REQUEST_CHANGES|COMMENT)$/.test(v))) ? null : DUVIDA;
  }
  if (/\/(git\/refs|contents)(\/|$)/.test(ep)) return APAGAR; // mexe no histórico ou grava por cima
  return temaDe([...palavras(ep), ...campos.flatMap(([k]) => palavras(k))]) ?? DUVIDA;
}

// ---- gh ----
const GH_LIVRE = {
  pr: /^(comment|create|edit|close|reopen|ready|review|merge|list|view|diff|checks|status|checkout|update-branch)$/, issue: /^(comment|create|edit|close|reopen|list|view|status|develop|pin|unpin)$/,
  run: /^(list|view|rerun|watch|download|cancel)$/, workflow: /^(list|view|run)$/, repo: /^(list|view|clone|create|edit|sync|fork)$/, release: /^(list|view|create|upload|download|edit)$/, label: /^(list|create|edit)$/, gist: /^(list|view|create)$/, search: /./, status: /^$/, browse: /./,
};
const DE_TEXTO = /^(--(body|title|notes|message|description|comment|subject)|-[btmn])$/, TEXTO_JUNTO = /^--(body|title|notes|message|description|comment|subject)=/;
const LETRA_COM_TEXTO = /[btFRBHlq]/; // no grupo de letras (`-sd`), o que vem depois destas é o valor delas
function apagaABranch(w) {
  if (/^--delete-branch(=|$)/.test(w)) return true;
  const m = /^-([A-Za-z]+)(=|$)/.exec(w);
  if (!m) return false;
  for (const l of m[1]) { if (l === "d") return true; if (LETRA_COM_TEXTO.test(l)) return false; }
  return false;
}
const ARQUIVO_DA_PASTA = /^(-|(?!\.)[\w][\w.-]*(\/[A-Za-z0-9_][\w.-]*)*)$/;
function doGh(w) {
  const args = w.slice(1), [sub, acao] = posicionais(args);
  const semTexto = args.filter((x, i) => !DE_TEXTO.test(args[i - 1] ?? "") && !TEXTO_JUNTO.test(x)), opcoes = args.filter((x) => /^--?[A-Za-z]/.test(x) && !TEXTO_JUNTO.test(x));
  if (sub === "api") return args[0] === "api" ? daApi(args.slice(1)) : DUVIDA;
  if (opcoes.some(apagaABranch) || opcoes.some((x) => /^--(force|clobber)(=|$)/.test(x))) return APAGAR;
  const nomes = opcoes.filter((x) => !/^--remove-(label|assignee|reviewer|milestone|project)(=|$)/.test(x)).map((x) => x.split("=")[0]).flatMap(palavras), tema = temaDe(nomes);
  if (tema || nomes.includes("public")) return tema ?? ACESSO;
  if (/^(extension|alias)$/.test(sub ?? "")) return DUVIDA;
  if (!destinoDoGhPermitido(semTexto)) return ACESSO; // o login do GitHub iria para outro servidor
  if (!Object.hasOwn(GH_LIVRE, sub ?? "") || !GH_LIVRE[sub].test(acao ?? "")) return temaDe(palavras(`${sub} ${acao}`)) ?? DUVIDA;
  if (acao === "create" && sub === "repo" && !opcoes.some((x) => /^--(private|internal)$/.test(x))) return ACESSO; // sem isso, nasce público
  if (acao === "edit" && args.some((x, i) => (/^(--(body|title|notes)|-[btn])$/.test(x) && !(args[i + 1] ?? "").trim()) || /^--(body|title|notes)=\s*$/.test(x))) return APAGAR;
  const arquivo = args.flatMap((x, i) => (/^(--(body|notes)-file|-F)$/.test(x) ? [args[i + 1] ?? ""] : /^--(body|notes)-file=/.test(x) ? [x.slice(x.indexOf("=") + 1)] : []));
  return arquivo.every((x) => ARQUIVO_DA_PASTA.test(x)) ? null : DUVIDA; // arquivo de fora da pasta iria para o GitHub
}

// ---- git ----
const NOME = /^(?!-)[\w][\w./-]*(:[\w][\w./-]*)?$/; // branch, remoto ou `origem:destino`; endereço e `+forçado` ficam de fora
const so = (opcoes) => (r) => r.every((x) => opcoes.test(x) || NOME.test(x));
const GIT_LIVRE = {
  status: () => true, log: so(/^--?(oneline|stat|n\d*|\d+|p|graph|all)$/), show: so(/^--?(stat|oneline|name-only)$/), diff: so(/^--?(stat|cached|staged|name-only)$/), add: () => true, commit: () => true,
  fetch: so(/^(-q|--(all|tags|quiet))$/), pull: so(/^(-q|--(rebase|ff-only|quiet))$/), push: so(/^(-[uqv]+|--(set-upstream|quiet|verbose|tags|follow-tags|porcelain|dry-run))$/),
  branch: so(/^(-[arv]+|--(all|remotes|list|show-current))$/), checkout: (r) => r[0] === "-b" && r.slice(1).every((x) => NOME.test(x)), switch: so(/^(-c|--create)$/), merge: so(/^--(ff-only|no-ff|no-edit|squash)$/),
};
function doGit(w) {
  const [sub = "", ...r] = w.slice(1);
  if (Object.hasOwn(GIT_LIVRE, sub) && GIT_LIVRE[sub](r)) return null;
  if (/^(push|reset|clean|restore|rebase|checkout|switch|stash|branch|tag|reflog|gc|filter-branch|update-ref|rm)$/.test(sub)) return APAGAR; // força, apaga ou descarta
  return /^(remote|config|credential)$/.test(sub) ? ACESSO : temaDe(palavras(sub)) ?? DUVIDA;
}

// `$X` e crase: o que vai rodar não está escrito aqui. Entre aspas e no texto que se publica, `$5` é só texto.
const SUBSTITUI = /\$\(|`/;
function troca(p, i, todas) {
  if (!p.expande) return false;
  if (SUBSTITUI.test(p.cru)) return true;
  const texto = DE_TEXTO.test(todas[i - 1]?.valor ?? "") || /^(--)?(body|title|notes|message)=/.test(p.valor);
  return !(texto && /^[\w=-]*"[^"]*"$/.test(p.cru));
}

/** null: passa. Senão o tema, ou DUVIDA. */
export function doComando(comando) {
  if (comando.length > MAIOR) return DUVIDA;
  let lista;
  try { lista = lerShell(comando); } catch { return DUVIDA; }
  for (const c of lista) {
    if (c.palavras.some(troca) || c.heredocs.some((h) => !h.citado && SUBSTITUI.test(h.corpo ?? ""))) return DUVIDA;
    if (c.redirs.some((r) => r.op.includes(">") && !/^(\/dev\/null|\d)$/.test(r.alvo.valor))) return DUVIDA; // grava em arquivo
    const w = c.palavras.map((x) => String(x.valor ?? ""));
    if (/^(ls|cat|head|tail|wc|grep|rg|echo|pwd)$/.test(w[0])) continue; // só lê
    const tema = w[0] === "gh" ? doGh(w) : w[0] === "git" ? doGit(w) : DUVIDA; // programa solto: o nome não diz o que ele faz
    if (tema) return tema;
  }
  return null;
}
