// O comando da rotina de evento (`gh` e `git`) nos três temas. Ao contrário das outras ferramentas, aqui a lista é do que passa: o
// `gh api` alcança tudo que o login do GitHub alcança, e nem o nome nem as palavras dizem o que ele faz. Fora da lista, pergunta.
//
// O que ele lê e o que sai da máquina (gist, release, `--body-file`, pipe, `git commit -F`) só passa quando é arquivo da pasta do
// trabalho (arquivo-do-trabalho.mjs). Sem saber qual é a pasta, pergunta.
import { acharSegredos } from "../empresa/git-sync.mjs";
import { apiEscreve, caminhosDaLeitura, destinoDoGhPermitido, ehGraphql, endpoint, lerApi, lerShell, lidosPorEle, posicionais } from "../claude-code/rotina-gh.mjs";
import { arquivoComToken, leitorDoTrabalho, levaParaFora, temLinkParaFora, temSegredo, temToken } from "./arquivo-do-trabalho.mjs";
import { ACESSO, APAGAR, DUVIDA, dnsOuNota, palavras, temaDe } from "./tres-casos-palavras.mjs";

const MAIOR = 20_000; // comando maior que isto não é lido, e pergunta

// ---- gh api ----
const CAMPO_LIVRE = /^(title|body|state|state_reason|labels|assignees|milestone|base|event|commit_id|path|line|side|start_line|start_side|comments|in_reply_to|subject_type|maintainer_can_modify)$/;
const REPO = String.raw`repos/(?!\.+/)[\w.{}-]+/(?!\.+/)[\w.{}-]+`;
const API_LIVRE = {
  POST: new RegExp(`^${REPO}/(issues|issues/\\d+/comments|pulls/\\d+/comments|pulls/\\d+/comments/\\d+/replies|pulls/\\d+/reviews|pulls/\\d+/reviews/\\d+/events)$`),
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
  run: /^(list|view|rerun|watch|download|cancel)$/, workflow: /^(list|view|run)$/, repo: /^(list|view|create|edit|sync|fork)$/, release: /^(list|view|create|upload|download|edit)$/, label: /^(list|create|edit)$/, gist: /^(list|view|create)$/, search: /./, status: /^$/, browse: /./,
};
// As opções que levam um arquivo. No release e no gist, o que sobra depois da ação é anexo: `pula` são as palavras antes deles (a tag)
// e `valor`, as opções que levam outra coisa.
const DE_ARQUIVO = { "--body-file": "arquivo", "--notes-file": "arquivo", "-F": "arquivo", "--recover": "arquivo" };
const DE_ARQUIVO_EM = { pr: { "-T": "arquivo", "--template": "arquivo" }, repo: { "-s": "pasta", "--source": "pasta" } };
const ANEXA = { "release create": { pula: 1, valor: /^(-[tnR]|--(title|notes|target|notes-start-tag|discussion-category|repo))$/ }, "release upload": { pula: 1, valor: /^(-R|--repo)$/ }, "gist create": { pula: 0, valor: /^(-[df]|--(desc|filename))$/ } };
function arquivosDoGh(sub, acao, args, depois) {
  const opcoes = { ...DE_ARQUIVO, ...(Object.hasOwn(DE_ARQUIVO_EM, sub ?? "") && DE_ARQUIVO_EM[sub]) }, saida = [], tipo = (x) => (Object.hasOwn(opcoes, x) ? opcoes[x] : null);
  args.forEach((x, i) => {
    const eq = x.indexOf("=");
    if (tipo(x)) saida.push({ i: i + 1, valor: args[i + 1] ?? "", tipo: tipo(x) });
    else if (eq > 0 && tipo(x.slice(0, eq))) saida.push({ i: -1, valor: x.slice(eq + 1), tipo: tipo(x.slice(0, eq)) });
  });
  const anexa = Object.hasOwn(ANEXA, `${sub} ${acao}`) ? ANEXA[`${sub} ${acao}`] : null, soltas = [];
  if (anexa) for (let i = depois + 1; i < args.length; i++) {
    if (anexa.valor.test(args[i]) || tipo(args[i])) i++;
    else if (args[i] === "-" || !args[i].startsWith("-")) soltas.push({ i, valor: sub === "release" ? args[i].split("#")[0] : args[i], tipo: "arquivo" }); // no release, `arquivo#rótulo`
  }
  return [...saida, ...soltas.slice(anexa?.pula ?? 0)];
}
const DE_TEXTO = /^(--(body|title|notes|message|description|comment|subject)|-[btmn])$/, TEXTO_JUNTO = /^--(body|title|notes|message|description|comment|subject)=/;
const LETRA_COM_TEXTO = /[btFRBHlq]/; // no grupo de letras (`-sd`), o que vem depois destas é o valor delas
function apagaABranch(w) {
  if (/^--delete-branch(=|$)/.test(w)) return true;
  const m = /^-([A-Za-z]+)(=|$)/.exec(w);
  if (!m) return false;
  for (const l of m[1]) { if (l === "d") return true; if (LETRA_COM_TEXTO.test(l)) return false; }
  return false;
}
function doGh(w, ehDoTrabalho) {
  const args = w.slice(1), [sub, acao, , iAcao] = posicionais(args), arquivos = arquivosDoGh(sub, acao, args, iAcao);
  const semTexto = args.filter((x, i) => !arquivos.some((a) => a.i === i) && !DE_TEXTO.test(args[i - 1] ?? "") && !TEXTO_JUNTO.test(x)), opcoes = args.filter((x) => /^--?[A-Za-z]/.test(x) && !TEXTO_JUNTO.test(x));
  if (sub === "api") return args[0] === "api" ? daApi(args.slice(1)) : DUVIDA;
  const rascunho = sub === "pr" && acao === "create"; // ali `-d` é --draft
  if (opcoes.some((x) => !(rascunho && x === "-d") && apagaABranch(x)) || opcoes.some((x) => /^--(force|clobber)(=|$)/.test(x))) return APAGAR;
  const nomes = opcoes.filter((x) => !/^--remove-(label|assignee|reviewer|milestone|project)(=|$)/.test(x)).map((x) => x.split("=")[0]).flatMap(palavras), tema = temaDe(nomes);
  if (tema || nomes.includes("public")) return tema ?? ACESSO;
  if (/^(extension|alias)$/.test(sub ?? "")) return DUVIDA;
  if (!destinoDoGhPermitido(semTexto)) return ACESSO; // o login do GitHub iria para outro servidor
  if (!Object.hasOwn(GH_LIVRE, sub ?? "") || !GH_LIVRE[sub].test(acao ?? "")) return temaDe(palavras(`${sub} ${acao}`)) ?? DUVIDA;
  if (sub === "repo" && opcoes.some((x) => /^(--clone(=(?!false$)|$)|-[A-Za-z]*c)/.test(x))) return DUVIDA; // clonar traz arquivo de terceiro
  if (acao === "create" && sub === "repo" && !opcoes.some((x) => /^--(private|internal)$/.test(x))) return ACESSO; // sem isso, nasce público
  if (sub === "workflow" && acao === "run") {
    // O arquivo do workflow diz no nome o que ele faz.
    const nome = args.slice(iAcao + 1).filter((x, i, l) => !x.startsWith("-") && !/^(-[RrfF]|--(repo|ref|field|raw-field))$/.test(l[i - 1] ?? "")), novo = dnsOuNota(palavras(nome.join(" ")));
    if (novo) return novo;
  }
  if (acao === "edit" && args.some((x, i) => (/^(--(body|title|notes)|-[btn])$/.test(x) && !(args[i + 1] ?? "").trim()) || /^--(body|title|notes)=\s*$/.test(x))) return APAGAR;
  if (args.includes("--")) return DUVIDA; // depois dele, nome que começa com `-` também é arquivo
  return arquivos.every((a) => (a.valor === "-" && a.tipo === "arquivo") || ehDoTrabalho(a.valor) === a.tipo) ? null : DUVIDA; // arquivo de fora iria para o GitHub
}

// ---- git ----
const NOME = /^(?!-)[\w][\w./-]*(:[\w][\w./-]*)?$/; // branch, remoto ou `origem:destino`; endereço e `+forçado` ficam de fora
const so = (opcoes) => (r) => r.every((x) => opcoes.test(x) || (NOME.test(x) && !/(^|\/)\.\.(\/|$)/.test(x))); // com `../`, o diff lê arquivo de fora
const GIT_LIVRE = {
  status: () => true, log: so(/^--?(oneline|stat|n\d*|\d+|p|graph|all)$/), show: so(/^--?(stat|oneline|name-only)$/), diff: so(/^--?(stat|cached|staged|name-only)$/), add: () => true, commit: () => true,
  fetch: so(/^(-q|--(all|tags|quiet))$/), pull: so(/^(-q|--(rebase|ff-only|quiet))$/), push: so(/^(-[uqv]+|--(set-upstream|quiet|verbose|tags|follow-tags|porcelain|dry-run))$/),
  branch: so(/^(-[arv]+|--(all|remotes|list|show-current))$/), checkout: (r) => r[0] === "-b" && r.slice(1).every((x) => NOME.test(x)), switch: so(/^(-c|--create)$/), merge: so(/^--(ff-only|no-ff|no-edit|squash)$/),
};
// A mensagem que vem de arquivo (`-F`, `-t`) vai junto no push. O git aceita a opção longa abreviada e a curta no meio do grupo.
function arquivosDoCommit(r) {
  const saida = [];
  for (let i = 0; i < r.length; i++) {
    const x = r[i], eq = x.indexOf("=");
    if (x === "--") break;
    if (/^--(fil|te|pathspec-f)/.test(x)) saida.push(eq > 0 ? x.slice(eq + 1) : r[++i] ?? "");
    else if (/^--(message|author|date|cleanup|trailer|fixup|squash|reuse-message|reedit-message)$/.test(x)) i++;
    else if (/^-[A-Za-z]/.test(x)) for (let j = 1; j < x.length; j++) {
      if (!/[mFtcC]/.test(x[j])) continue;
      const valor = x.slice(j + 1) || (r[++i] ?? "");
      if (/[Ft]/.test(x[j])) saida.push(valor);
      break;
    }
  }
  return saida;
}
function doGit(w, ehDoTrabalho, c) {
  const [sub = "", ...r] = w.slice(1);
  if (/^(add|commit)$/.test(sub) && c.palavras.some((x) => x.til || (x.glob && !x.curinga))) return DUVIDA;
  if (sub === "add" && r.some((x) => /^(-[A-Za-z]*f|--(f|pathspec-f))/.test(x) || temSegredo(x) || /(^|\/)\.[^/]*[*?[]/.test(x))) return DUVIDA; // o arquivo que o repositório deixa de fora iria no push
  if (sub === "commit" && !arquivosDoCommit(r).every((x) => x === "-" || ehDoTrabalho(x) === "arquivo")) return DUVIDA;
  if (Object.hasOwn(GIT_LIVRE, sub) && GIT_LIVRE[sub](r)) return null;
  if (/^(push|reset|clean|restore|rebase|checkout|switch|stash|branch|tag|reflog|gc|filter-branch|update-ref|rm)$/.test(sub)) return APAGAR; // força, apaga ou descarta
  return /^(remote|config|credential)$/.test(sub) ? ACESSO : temaDe(palavras(sub)) ?? DUVIDA;
}

// `$X` e crase: o que vai rodar não está escrito aqui. Entre aspas e no texto que se publica, `$5` é só texto.
const SUBSTITUI = /\$[A-Za-z_{(]|`/, semEscape = (t) => t.replace(/\\./gs, "");
function troca(p, i, todas) {
  if (!p.expande) return false;
  if (SUBSTITUI.test(semEscape(p.cru))) return true;
  const texto = DE_TEXTO.test(todas[i - 1]?.valor ?? "") || /^(--)?(body|title|notes|message)=/.test(p.valor);
  return !(texto && /^[\w=-]*"[^"]*"$/.test(p.cru));
}

// ---- leitura ----
const LE = /^(ls|cat|head|tail|wc|grep|rg|echo|pwd)$/;
const VIRA_OUTRA = (x) => x.til || x.curinga || (x.glob && /[{][^}]*(,|\.\.)/.test(x.cru)); // `~`, `*` e `{a,b}`: o bash troca antes de rodar
// Segue link para fora, ou abre a pasta inteira sem dizer qual.
const SEGUE_LINK = { grep: /^(-[A-Za-z]*R|--deref)/, rg: /^(-[A-Za-z]*L|--follow)/, ls: /^(-[A-Za-z]*L|--deref)/, find: /^-L$/ }, PASTA_TODA = /^(-[A-Za-z]*r|--recursive|--directories|-[A-Za-z]*d)/;
/** O que o comando de leitura pode fazer: { tema } quando pergunta; senão { publica }, se o que ele mostra pode sair da máquina. */
function daLeitura(c, w, ehDoTrabalho, publicavel, trabalho, entradaLimpa) {
  if (c.palavras.some(VIRA_OUTRA)) return { tema: DUVIDA };
  if (w[0] === "echo" || w[0] === "pwd") return { publica: w[0] === "echo" };
  const lidos = lidosPorEle(c, trabalho ?? {});
  if (!lidos || lidos.length > 200) return { tema: DUVIDA };
  const abertos = lidos.filter((x) => x !== "-").map(ehDoTrabalho), todaAPasta = w.slice(1).some((x) => PASTA_TODA.test(x));
  if (abertos.includes(null) || w.slice(1).some((x) => SEGUE_LINK[w[0]]?.test(x))) return { tema: DUVIDA };
  if (!abertos.length && (w[0] === "ls" || w[0] === "rg" || todaAPasta) && ehDoTrabalho(".") !== "pasta") return { tema: DUVIDA };
  const daEntrada = w[0] !== "rg" && !(w[0] === "grep" && todaAPasta) && (c.pipe || c.redirs.some((r) => r.op.startsWith("<")));
  return { publica: w[0] !== "ls" && entradaLimpa && (abertos.length ? abertos.every((x) => x === "arquivo") && lidos.every((x) => x === "-" || publicavel(x)) : daEntrada) };
}
const MUDA_A_PASTA = (w) => (w[0] === "git" ? /^(pull|merge|checkout|switch)$/.test(w[1]) : w[0] === "gh" && /^(checkout|clone|sync|download)$/.test(posicionais(w.slice(1))[1] ?? ""));

/**
 * O comando que passa por ser só leitura deve perguntar? Quando ele abre, por link, um arquivo de fora do trabalho, ou um segredo de
 * dentro, ou quando a consulta do `gh` leva um token. `trabalho` como em doComando. `soLink`: só o link que sai da pasta conta, para
 * quando não dá para saber se o agente está ligado.
 */
export function perguntaALer(comando, trabalho, { soLink = false } = {}) {
  if (trabalho?.deFora && !soLink) return true;
  let lista;
  try { lista = lerShell(comando); } catch { return !soLink; }
  if (soLink) return lePorFora(lista, trabalho, true);
  return lista.some((c) => c.palavras[0]?.valor === "gh") && comToken(comando, lista) ? true : lePorFora(lista, trabalho);
}
function lePorFora(lista, trabalho, soLink = false) {
  if (!trabalho?.cwd) return false;
  const leitor = leitorDoTrabalho(trabalho, { soLink }), fora = (x) => levaParaFora(x, trabalho, leitor);
  return lista.some((c) => {
    const w = c.palavras.map((x) => x.valor), caminhos = caminhosDaLeitura(c);
    if ((!caminhos && !soLink) || caminhos?.some(fora) || c.redirs.some((r) => r.op === "<" && r.alvo.cru !== "/dev/null" && fora(r.alvo.valor))) return true;
    if (!w.slice(1).some((x) => SEGUE_LINK[w[0]]?.test(x))) return false;
    const pastas = w.slice(1).filter((x) => leitor(x) === "pasta");
    return (pastas.length ? pastas : ["."]).some((p) => temLinkParaFora(p, trabalho, leitor, !soLink));
  });
}
const comToken = (comando, lista) => [comando, ...lista.flatMap((c) => [...c.palavras.map((x) => x.valor), ...c.redirs.map((r) => r.alvo.valor)])].some((x) => temToken(x) || acharSegredos(x).length > 0);

/** null: passa. Senão o tema, ou DUVIDA. `trabalho`: { pastas, cwd, raiz, deFora } da rotina; sem ele, arquivo nenhum passa.
 * `deFora`: o terminal está parado fora das `pastas`, e aí nada do que ele roda se confere. */
export function doComando(comando, trabalho = null) {
  if (comando.length > MAIOR || trabalho?.deFora) return DUVIDA;
  let lista;
  try { lista = lerShell(comando); } catch { return DUVIDA; }
  if (comToken(comando, lista) || lePorFora(lista, trabalho)) return DUVIDA;
  const noDisco = leitorDoTrabalho(trabalho ?? {});
  let mudou = false, publica = true; // `publica`: o que vem pelo pipe pode sair da máquina
  const ehDoTrabalho = (x) => (mudou ? null : noDisco(x)), publicavel = (x) => { const tipo = ehDoTrabalho(x); return tipo === "arquivo" && arquivoComToken(x, trabalho.cwd) ? null : tipo; }; // depois de trocar os arquivos, o que se olhou aqui já não vale
  for (const c of lista) {
    if (c.palavras.some(troca) || c.heredocs.some((h) => !h.citado && SUBSTITUI.test(semEscape(h.corpo ?? "")))) return DUVIDA;
    if (c.redirs.some((r) => r.op.includes(">") && !/^(\/dev\/null|\d)$/.test(r.alvo.valor))) return DUVIDA; // grava em arquivo
    if (c.redirs.some((r) => (r.op === "<<<" && r.alvo.expande) || (r.op === "<&" && !/^[\d-]$/.test(r.alvo.valor)) || (r.op === "<" && r.alvo.cru !== "/dev/null" && (r.alvo.expande || VIRA_OUTRA(r.alvo) || publicavel(r.alvo.valor) !== "arquivo")))) return DUVIDA;
    const w = c.palavras.map((x) => String(x.valor ?? "")), entradaLimpa = !c.pipe || publica;
    if (LE.test(w[0])) {
      const l = daLeitura(c, w, ehDoTrabalho, publicavel, trabalho, entradaLimpa);
      if (l.tema) return l.tema;
      publica = l.publica;
      continue;
    }
    const tema = w[0] === "gh" ? doGh(w, publicavel) : w[0] === "git" ? doGit(w, publicavel, c) : DUVIDA; // programa solto: o nome não diz o que ele faz
    if (tema) return tema;
    if (!entradaLimpa || (w[0] === "gh" && c.palavras.some(VIRA_OUTRA))) return DUVIDA; // publicaria o que não é do trabalho
    mudou ||= MUDA_A_PASTA(w); publica = w[0] !== "git"; // o histórico e o diff trazem o que ninguém conferiu
  }
  return null;
}
