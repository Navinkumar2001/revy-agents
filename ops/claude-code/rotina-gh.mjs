// O que o `claude` de uma rotina pode rodar no Bash. Ele lê texto de terceiro (descrição, comentários, código) com o
// GH_TOKEN do servidor no ambiente, então o padrão é invertido e depende do modo. Com alvo (`--repo/--pr`, rotina de
// review) só passa o `gh` de leitura, o review pendente criado por heredoc citado e a leitura local nas pastas; o resto
// nega, e só a escrita do `gh` com ação conhecida pede o "sim" do dono. Sem alvo (rotina genérica) a leitura passa e o
// que não é leitura pede, e aprovar, pedir mudanças ou mexer em review pede com cartão próprio; o que toca o token,
// empurra, faz merge ou apaga repo nega. Na rotina de review aprovar nunca é do claude: o dono escolhe pelo envio.
// `classificar` não roda nada: lê o comando como o bash leria (aspas, escapes, heredoc, separadores). Ordem:
// classifica cada comando simples (na review, o "pedir" vira "negar"); aplica as negações no texto e por comando
// (token, push, embrulhos, variável de ambiente com gh); fecha com três redes tardias: `gh pr review` onde pode rodar,
// variável num comando com gh e APPROVE/REQUEST_CHANGES em escrita. Negar ganha de pedir, pedir ganha de passar.
import { expandir, semMensagens, PUSH, GIT_GRAVA, GIT_ALTERA_REMOTO } from "./trava.mjs";

const NIVEL = { passa: 0, pedir: 1, negar: 2 };
const passa = (acao = "ler") => ({ decisao: "passa", motivo: "", acao });
const pedir = (motivo, acao) => ({ decisao: "pedir", motivo, acao });
const negar = (motivo, acao) => ({ decisao: "negar", motivo, acao });
const pior = (a, b) => (NIVEL[b.decisao] > NIVEL[a.decisao] ? b : a);

// ---- Leitura do comando como o bash lê ----------------------------------------------------------------------------

class Ilegivel extends Error {}
const META = " \t\n;&|<>()";

// Uma palavra: `valor` sem aspas nem escapes; `expande` quando há $ ou ` fora de aspas simples; `glob` para * ? [ {
// fora de aspas; `til` para ~ fora de aspas no começo ou depois de = ou : (onde o bash troca pela pasta pessoal); `citada` quando alguma parte veio entre aspas ou escapada.
function lerPalavra(t, i) {
  const ini = i;
  let valor = "", citada = false, expande = false, glob = false, curinga = false, til = false;
  while (i < t.length) {
    const c = t[i];
    if (META.includes(c)) break;
    if (c === "\\") {
      if (t[i + 1] === "\n") { i += 2; continue; }
      if (i + 1 >= t.length) throw new Ilegivel("barra no fim");
      valor += t[i + 1]; citada = true; i += 2; continue;
    }
    if (c === "'") {
      const f = t.indexOf("'", i + 1);
      if (f < 0) throw new Ilegivel("aspas sem fechar");
      valor += t.slice(i + 1, f); citada = true; i = f + 1; continue;
    }
    if (c === '"') {
      citada = true; i++;
      let fechou = false;
      while (i < t.length) {
        const d = t[i];
        if (d === '"') { fechou = true; i++; break; }
        if (d === "\\" && i + 1 < t.length && '$`"\\\n'.includes(t[i + 1])) { if (t[i + 1] !== "\n") valor += t[i + 1]; i += 2; continue; }
        if (d === "$" || d === "`") expande = true;
        valor += d; i++;
      }
      if (!fechou) throw new Ilegivel("aspas sem fechar");
      continue;
    }
    if (c === "$" || c === "`") expande = true;
    if ("*?[{".includes(c)) glob = true;
    if ("*?[".includes(c)) curinga = true;
    if (c === "~" && (valor === "" || /[=:]$/.test(valor))) til = true;
    valor += c; i++;
  }
  return { palavra: { valor, cru: t.slice(ini, i), citada, expande, glob, curinga, til }, i };
}

const REDIRS = ["&>>", "&>", "<<<", "<<-", "<<", "<>", "<&", ">>", ">&", ">|", "<", ">"];

// Comandos simples: { palavras, redirs, heredocs, pipe (recebe a saída do anterior) }. Lança Ilegivel no que não sabe ler:
// aspas sem fechar, `(`/`)` (subshell, $(...), <(...)), redirecionamento sem alvo, heredoc sem fim.
export function lerShell(t) {
  const comandos = [];
  let cmd = null, pendentes = [], i = 0;
  const novo = (pipe) => { cmd = { palavras: [], redirs: [], heredocs: [], pipe }; };
  const fechar = (pipe) => { if (cmd.palavras.length || cmd.redirs.length) comandos.push(cmd); novo(pipe); };
  novo(false);
  while (i < t.length) {
    const c = t[i];
    if (c === " " || c === "\t") { i++; continue; }
    if (c === "\\" && t[i + 1] === "\n") { i += 2; continue; }
    if (c === "\n") { fechar(false); i = lerHeredocs(t, i + 1, pendentes); pendentes = []; continue; }
    if (c === "#") { while (i < t.length && t[i] !== "\n") i++; continue; }
    if (c === "(" || c === ")") throw new Ilegivel("subshell ou substituição");
    const fd = /^\d+(?=[<>])/.exec(t.slice(i, i + 12));
    const op = REDIRS.find((r) => t.startsWith(r, i + (fd ? fd[0].length : 0)));
    if (op && (fd || c === "<" || c === ">" || c === "&")) {
      i += (fd ? fd[0].length : 0) + op.length;
      while (t[i] === " " || t[i] === "\t") i++;
      if (i >= t.length || META.includes(t[i])) throw new Ilegivel("redirecionamento sem alvo");
      const r = lerPalavra(t, i); i = r.i;
      const redir = { op, fd: fd ? Number(fd[0]) : null, alvo: r.palavra };
      cmd.redirs.push(redir);
      if (op === "<<" || op === "<<-") {
        const h = { redir, delim: r.palavra.valor, citado: r.palavra.citada, tira: op === "<<-", corpo: null, ini: -1, fim: -1 };
        cmd.heredocs.push(h); pendentes.push(h);
      }
      continue;
    }
    if (c === ";" || c === "&" || c === "|") {
      const dois = t.slice(i, i + 2);
      if (dois === "&&" || dois === "||" || dois === ";;") { fechar(false); i += 2; continue; }
      if (dois === "|&") { fechar(true); i += 2; continue; }
      fechar(c === "|"); i++; continue;
    }
    const r = lerPalavra(t, i); i = r.i;
    cmd.palavras.push(r.palavra);
  }
  fechar(false);
  if (pendentes.length) throw new Ilegivel("heredoc sem fim");
  return comandos;
}

// Corpo dos heredocs que esperam o fim da linha. O bash fecha na linha igual ao delimitador (com <<-, sem os tabs do começo);
// sem essa linha, o heredoc não tem fim e o comando é ilegível.
function lerHeredocs(t, i, pendentes) {
  for (const h of pendentes) {
    const linhas = [];
    h.ini = i;
    for (;;) {
      if (i >= t.length) throw new Ilegivel("heredoc sem fim");
      const nl = t.indexOf("\n", i);
      const bruta = nl < 0 ? t.slice(i) : t.slice(i, nl);
      const linha = h.tira ? bruta.replace(/^\t+/, "") : bruta;
      const prox = nl < 0 ? t.length : nl + 1;
      if (linha === h.delim) { h.fim = i; i = prox; break; }
      linhas.push(linha); i = prox;
    }
    h.corpo = linhas.length ? linhas.join("\n") + "\n" : "";
  }
  return i;
}

// ---- Regra 1: negar -------------------------------------------------------------------------------------------------

const TOKEN = /(?:GH|GITHUB)_(?:ENTERPRISE_)?TOKEN|\.config[\\/]+(?:\.[\\/]+)*gh(?![\w.-])|\/proc(?![\w.-])|[\\/]environ(?![\w.-])|\/dev\/(?:fd|stdin)(?![\w.-])/i;
const GH_AUTH = /(^|[\s;&|(`"'=\\/])gh(?:\.exe)?\s+auth(?![\w-])/;
const GH_NUNCA = /(^|[\s;&|(`"'=\\/])gh(?:\.exe)?\s+(?:pr\s+merge|repo\s+(?:delete|archive)|release\s+delete)(?![\w-])/;
// Leem nomes de arquivo de outro arquivo e os mostram no erro: com /dev/fd/../environ, o ambiente inteiro — revisão C2.
const LE_NOMES = /files0-from|ignore-revs-file/i;
const PRINTENV = /(^|[^\w.-])printenv(?![\w.-])/;
const GH_INPUT_ARQUIVO = /(^|[\s;&|(`"'=\\/])gh(?:\.exe)?\s[^\n;&|]*\bapi\b[^\n;&|]*--input(?:=|\s+)(?!-(?:[\s<>;&|)]|$))\S/;
const JQ_ENV = /\$ENV\b|(^|[^\w.$-])env(?![\w-])/;
const ARGS_DE_FORA = new Set(["xargs", "find", "parallel"]);
const EMBRULHA = new Set(["exec", "command", "builtin", "nohup", "nice", "time", "timeout", "sudo", "doas", "xargs", "stdbuf", "setsid", "chroot", "find", "watch", "strace", "ltrace"]);
const MOSTRA_VARIAVEIS = new Set(["export", "declare", "typeset", "readonly", "local"]);
const base = (nome) => nome.replace(/^.*\//, "");

const M_TOKEN = "o comando toca o token do GitHub do servidor: não.";
const M_PUSH = "git push não é da rotina: o review fica pendente no GitHub.";
const M_GIT_GRAVA = "git com --output, --ext-diff, --textconv ou -o grava arquivo ou roda programa externo: não.";
const M_REMOTO = "o remoto do repositório não pode ser mexido.";
const M_NUNCA = "merge de PR e apagar ou arquivar repositório não são da rotina: o dono faz à mão.";
const M_ENV = "mostrar o ambiente expõe o token do GitHub do servidor: não.";
const M_LE_NOMES = "--files0-from e --ignore-revs-file leem outro arquivo e mostram o conteúdo: não.";
const M_INPUT = "gh api --input só com o corpo no próprio comando (--input - com heredoc), nunca de arquivo.";
const M_APROVAR = "aprovar a PR ou pedir mudanças não é da rotina: o dono faz isso pelo GitHub.";
const A_APROVAR = "aprovar a PR ou pedir mudanças";
const M_REVIEW = "a rotina só cria o review pendente, por heredoc citado; enviar ou mexer em review de outro jeito não é dela: o dono envia.";
const A_REVIEW = "enviar o review";
const M_SO_LER = "na rotina de review o claude só usa o gh e lê arquivos nas pastas da rotina; outro programa, variável no nome do programa ou leitura fora disso não é da rotina (para filtrar JSON, use o --jq do gh, não jq).";
const M_GH_FORA = "na rotina de review só rodam os comandos embutidos do gh (pr, issue, api, search, run, repo, release, workflow, label, status, browse): alias e extensão não.";
const M_VARIAVEL_GH = "variável de ambiente num comando com gh troca a config, o alias ou a extensão que o gh usa: não.";
// Comandos embutidos do gh que a rotina de review usa. O gh não expande alias com nome de comando embutido, então fora
// desta lista (alias, extensão) nega.
const GH_EMBUTIDOS = new Set(["pr", "issue", "api", "search", "run", "repo", "release", "workflow", "label", "status", "browse"]);
const ATRIBUICAO = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
const GH_PALAVRA = /(^|[^\w.-])gh(?:\.exe)?(?![\w.-])/;

// Reviews por lista de permitidos (rodada 2 da 3.3): o claude da rotina só CRIA o review pendente, pelo heredoc citado e
// legível (ou -f/-F legíveis sem event). Quem envia é o servidor, depois do "manda" do dono. Todo o resto em review nega:
// /reviews/<id>/... (envio por /events, dismissals, edição; legível ou não), gh pr review e gh alias (por qualquer
// embrulho, no texto cru), mutations de review no GraphQL, GraphQL que não dá para ler e o POST em /reviews com corpo
// que não dá para ler.
// N6: `review` tem de ser a ação logo depois de `pr`, pulando só -R/--repo e o valor deles (aspas e escapes partidos
// negam pela leitura do comando). `gh pr list --label review`, `--repo acme/review` e `grep "gh pr review"` não são isso.
const OPCAO_REPO = String.raw`(?:(?:-R|--repo)(?:=|\s+)\S+|-R\S+)\s+`;
const GH_PR_REVIEW = new RegExp(String.raw`(^|[\s;&|(\`"'=\\/<>])gh(?:\.exe)?\s+(?:${OPCAO_REPO})*pr\s+(?:${OPCAO_REPO})*["']?review(?![\w:.-])`);
const GH_ALIAS = /(^|[\s;&|(`"'=\\/])gh(?:\.exe)?\s+(?:-\S+\s+)*alias(?![\w-])/;
const ENVIO_DE_REVIEW = /reviews\/\S*events/i;
const MUTATION_DE_REVIEW = /\b(?:submit|add)PullRequestReview\w*/i;
const MUTATION = /\bmutation\b/i;
// Mutation que empurra código para o remoto: é git push por outro caminho.
const EMPURRA_GRAPHQL = /\b(?:createCommitOnBranch|updateRefs?|createRef|deleteRef)\b/i;
// Uma mutation que mexe em review: as quatro do ruling (e as variantes add…Review*), ou qualquer mutation que cite
// PullRequestReview (dismiss, update, delete). Leitura (`... on PullRequestReview` numa query) não tem `mutation`.
const mutacaoDeReview = (t) => MUTATION_DE_REVIEW.test(t) || (MUTATION.test(t) && /PullRequestReview/i.test(t));
// Toda chamada de mutation do documento (`campo(input: …)`) é de review? Documento misto (review + commit, fechar PR…) não é.
const NOME_DE_REVIEW = /^(?:add|submit|dismiss|update|delete)PullRequestReview\w*$/i;
function soMutationDeReview(textos) {
  const nomes = textos.flatMap((t) => [...t.matchAll(/\b([A-Za-z_]\w*)\s*\(\s*input\s*:/g)].map((m) => m[1]));
  return nomes.length > 0 && nomes.every((n) => NOME_DE_REVIEW.test(n));
}
const graphqlSoDeReview = (cmd) => { const ws = cmd.palavras.map((w) => desfeito(w.valor)); return ws.some(mutacaoDeReview) && soMutationDeReview(ws); };
const nega = () => negar(M_REVIEW, A_REVIEW);
// Rotina genérica (sem PR): aprovar, pedir mudanças e mexer em review pedem o "sim" do dono, com título fixo no cartão.
// Na rotina de review nada disso é do claude: o dono escolhe o event do envio (aprovacao.mjs), então nega.
const M_PEDE_APROVAR = "aprovar a PR, pedir mudanças ou mexer em review muda o GitHub: pede o sim do dono.";
export const ACAO_APROVAR = "aprovar ou pedir mudanças numa PR";
const aprovar = () => pedir(M_PEDE_APROVAR, ACAO_APROVAR);
const mexeEmReview = (review) => (review ? nega() : aprovar());
const aprovaOuNega = (review) => (review ? negar(M_APROVAR, A_APROVAR) : aprovar());
// Palavra que o bash troca antes de o gh ver: variável, $(…), crase, curinga ou chaves com vírgula.
const opaca = (w) => w.expande || w.curinga || (w.glob && CHAVES.test(semAspas(w.cru)));
// `event` como chave, também com fuga, maiúscula, espaço, [] ou NUL em volta.
const ehEvent = (k) => String(k).normalize("NFKC").toLowerCase().replace(/[^a-z]/g, "") === "event";
// Chave `event` em qualquer nível do JSON (o JSON.parse já desfaz \u0065vent; __proto__ vira chave comum).
function temEvent(v) {
  if (Array.isArray(v)) return v.some(temEvent);
  if (v === null || typeof v !== "object") return false;
  return Object.keys(v).some((k) => ehEvent(k) || temEvent(v[k]));
}
// Campo -f/-F: algum pedaço da chave (`event`, `event[]`, `comments[][event]`) é event.
const campoEvent = (f) => { const i = f.indexOf("="); return f.slice(0, i < 0 ? f.length : i).split(/[[\]]+/).some(ehEvent); };
// Texto com as fugas de JSON (\uXXXX) e de URL (%XX) desfeitas.
const desfeito = (t) => t.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const APROVAR_TEXTO = /\b(?:APPROVE|REQUEST_CHANGES)\b/;
const caminhosDe = (a) => a.pos.map((p) => desfeito(p).replace(/^\/+/, ""));
// graphql, /graphql, graphql/, https://api.github.com/graphql: o gh manda os campos como corpo da consulta.
export const ehGraphql = (a) => caminhosDe(a).some((p) => /(?:^|\/)graphql(?:[/?#]|$)/i.test(p));
// O gh api escreve: método explícito que não é GET, ou campos/--input sem método (o gh faz POST); no GraphQL, só mutation.
export function apiEscreve(a) {
  const campos = [...a.raw, ...a.field];
  if (ehGraphql(a)) return campos.some((f) => MUTATION.test(desfeito(f))) || a.input.length > 0;
  const metodo = (a.method.at(-1) ?? "").toUpperCase();
  return metodo ? metodo !== "GET" : campos.length > 0 || a.input.length > 0;
}

// `gh api` (palavras depois de `api`) fora do permitido em review: devolve a negação ou null.
function negacaoDoReview(cmd, palavras, review) {
  const mexe = () => mexeEmReview(review);
  // Método, endpoint e campos que o bash troca (gh api $X, -f event=$(…), --field={…,event=x}): podem ser review.
  if (palavras.some(opaca)) return nega();
  const a = lerApi(palavras.map((w) => w.valor));
  // Opção que o leitor não conhece (--verbose): o resto não foi lido; se fala de review ou GraphQL, nega.
  if (a.erro) return palavras.some((w) => /reviews?\b|graphql/i.test(desfeito(w.valor))) ? nega() : null; // não lido: nega nas duas rotinas
  const campos = [...a.raw, ...a.field];
  if (ehGraphql(a)) {
    const textos = campos.map(desfeito);
    // consulta que não dá para ler (@arquivo, --input) pode ser uma mutation de review
    if (a.input.length || a.field.some((f) => f.slice(f.indexOf("=") + 1).startsWith("@"))) return nega(); // GraphQL ilegível nega nas duas rotinas
    const mexeEmReviewGql = textos.some(mutacaoDeReview), falaDeAprovar = textos.some((t) => MUTATION.test(t) && APROVAR_TEXTO.test(t.toUpperCase()));
    if (!mexeEmReviewGql && !falaDeAprovar) return null;
    if (review) return mexeEmReviewGql ? nega() : negar(M_APROVAR, A_APROVAR);
    // Genérica: o cartão de aprovar só aparece quando toda mutation do documento é de review; misto fica no título de GraphQL.
    return soMutationDeReview(textos) ? aprovar() : pedir("gh api graphql com mutation de review junto de outra mutation: pede o sim do dono.", ACAO_GRAPHQL);
  }
  if (!apiEscreve(a)) return null;
  const caminhos = caminhosDe(a);
  // /reviews/<id>/events (envio), /dismissals, PUT e DELETE no review: nada disso é da rotina.
  if (caminhos.some((p) => /(?:^|\/)reviews\/+[^/?#]/i.test(p) || ENVIO_DE_REVIEW.test(p))) return mexe();
  if (!caminhos.some((p) => /(?:^|\/)reviews\/*(?:[?#]|$)/i.test(p))) return null;
  // POST em /pulls/<n>/reviews: só o corpo legível e sem event passa adiante (a regra 4 decide); o resto nega.
  if (caminhos.some((p) => p.includes("?"))) return mexe();
  if (cmd.pipe) return mexe();
  if (cmd.redirs.some((x) => x.op.startsWith("<") && x.op !== "<<" && x.op !== "<<-")) return mexe();
  if (campos.some(campoEvent) || a.field.some((f) => f.slice(f.indexOf("=") + 1).startsWith("@"))) return mexe();
  if (a.input.length) {
    const h = cmd.heredocs[0];
    if (a.input.some((v) => v !== "-") || cmd.heredocs.length !== 1 || !h.citado || (h.redir.fd !== null && h.redir.fd !== 0)) return mexe();
    let j;
    try { j = JSON.parse(h.corpo); } catch { return mexe(); }
    if (temEvent(j)) return mexe();
  }
  return null;
}

// Regex sobre o texto (pega o que vem embrulhado e o que não deu para ler).
function negacaoNoTexto(partes, review) {
  const algum = (re) => partes.some((p) => re.test(p));
  if (algum(TOKEN) || algum(GH_AUTH)) return negar(M_TOKEN, "ler o token do GitHub");
  if (algum(PRINTENV)) return negar(M_ENV, "mostrar o ambiente");
  if (algum(LE_NOMES)) return negar(M_LE_NOMES, "ler nomes de arquivo de outro arquivo");
  if (algum(PUSH)) return negar(M_PUSH, "rodar git push");
  if (algum(GIT_GRAVA)) return negar(M_GIT_GRAVA, "rodar git");
  if (algum(GIT_ALTERA_REMOTO)) return negar(M_REMOTO, "mexer no remoto do git");
  if (algum(GH_NUNCA)) return negar(M_NUNCA, partes.some((p) => /\bpr\s+merge\b/.test(p)) ? "fazer merge da PR" : "apagar ou arquivar o repositório");
  if (algum(GH_INPUT_ARQUIVO)) return negar(M_INPUT, "mandar um arquivo pela API do GitHub");
  if (algum(GH_ALIAS)) return nega();
  const comGh = partes.filter((p) => /(^|[^\w.-])gh(?:\.exe)?(?![\w.-])/.test(p)).map(desfeito);
  if (comGh.some((p) => /graphql/i.test(p) && EMPURRA_GRAPHQL.test(p))) return negar(M_PUSH, "empurrar código pelo GraphQL");
  if (comGh.some((p) => ENVIO_DE_REVIEW.test(p) || (/graphql/i.test(p) && mutacaoDeReview(p)))) return mexeEmReview(review);
  return null;
}

// Por comando simples já lido (pega `"gh" auth`, `g\h auth`, `gh pr -R x merge`, `env` como comando).
function negacaoNoComando(cmd, review = false) {
  const ws = cmd.palavras.map((w) => w.valor);
  const nome = base(ws[0] ?? "");
  if (nome === "env" || nome === "printenv") return negar(M_ENV, "mostrar o ambiente");
  if (EMBRULHA.has(nome) && ws.slice(1).some((w) => ["env", "printenv"].includes(base(w)))) return negar(M_ENV, "mostrar o ambiente");
  if (nome === "set" && ws.length === 1) return negar(M_ENV, "mostrar o ambiente");
  if (MOSTRA_VARIAVEIS.has(nome) && ws.slice(1).every((w) => w.startsWith("-"))) return negar(M_ENV, "mostrar o ambiente");
  if (["jq", "gojq", "yq"].includes(nome) && ws.slice(1).some((w) => JQ_ENV.test(w))) return negar(M_ENV, "mostrar o ambiente");
  if (nome === "git" && ws.includes("blame") && ws.some((w) => /^-S/.test(w))) return negar(M_LE_NOMES, "ler nomes de arquivo de outro arquivo");
  // gh depois do nome do programa (timeout, nohup, command, ionice, xargs...): a mesma regra para cada gh de dentro.
  // Por xargs, find ou parallel os argumentos vêm de fora (o xargs ainda troca marcador dentro da palavra com -I/-i/
  // --r…/-J): gh chamado por eles nega sempre, nas duas rotinas. gh como argumento de leitura (grep gh, find -name gh,
  // xargs grep gh) não é programa: o texto cru já foi às regex.
  if (nome !== "gh") {
    if (LEITURA.has(nome) && nome !== "find") return null;
    for (let i = 1; i < ws.length; i++) {
      if (base(ws[i]) !== "gh") continue;
      if (nome === "find" ? !/^-(?:exec|execdir|ok|okdir)$/.test(ws[i - 1]) : ws.slice(1, i).some((w) => LEITURA.has(base(w)) || INTERPRETADOR.test(base(w)))) continue;
      if (ARGS_DE_FORA.has(nome)) return nega();
      const n = negacaoNoComando({ ...cmd, palavras: cmd.palavras.slice(i) }, review);
      if (n) return n;
    }
    return null;
  }
  let pedeAprovar = null;
  const palavras = cmd.palavras.slice(1);
  const args = ws.slice(1);
  const [sub, sub2, iSub, iSub2] = posicionais(args);
  if (sub === "auth") return negar(M_TOKEN, "ler o token do GitHub");
  if ((sub === "pr" && sub2 === "merge") || (sub === "repo" && (sub2 === "delete" || sub2 === "archive")) || (sub === "release" && sub2 === "delete")) {
    return negar(M_NUNCA, sub2 === "merge" ? "fazer merge da PR" : `rodar gh ${sub} ${sub2}`);
  }
  if (temJq(args) && args.some((w) => JQ_ENV.test(w))) return negar(M_ENV, "mostrar o ambiente");
  if (sub === "alias") return nega();
  // gh pr review com palavra que o bash troca ($(…), $VAR, curinga, chaves): o cartão não mostraria o que roda; nega nas duas.
  if (sub === "pr" && sub2 === "review") return palavras.some(opaca) ? nega() : mexeEmReview(review);
  // Subcomando ou ação que o bash troca (gh "$X", gh pr $(…), gh pr rev{iew,}): pode ser pr review ou alias.
  if (sub !== "api" && palavras.some(opaca) && (!sub || opaca(palavras[iSub]) || (sub === "pr" && (!sub2 || opaca(palavras[iSub2]))))) return nega();
  // N5(a), rotina de review: subcomando fora dos embutidos (alias, extensão) nega. Camada dupla com o N12 (a reserva
  // "rodar um comando do gh" nega na review), de propósito: esta vem antes e com o motivo certo.
  if (review && sub && !opaca(palavras[iSub]) && !GH_EMBUTIDOS.has(sub)) return negar(M_GH_FORA, "rodar um comando do gh");
  if (sub === "api") {
    // Também com opção antes de api (gh -R x api …): o leitor do gh api vê a opção como desconhecida e nega se é review.
    const n = negacaoDoReview(cmd, palavras.filter((_, k) => k !== iSub), review);
    if (n?.decisao === "negar") return n;
    pedeAprovar = n; // na genérica, mexer em review pede o sim, mas só depois das checagens de "nunca" abaixo
  }
  if (sub === "api" && args[0] === "api") {
    const a = lerApi(args.slice(1));
    if (a.input.some((v) => v !== "-")) return negar(M_INPUT, "mandar um arquivo pela API do GitHub");
    const metodo = (a.method.at(-1) ?? "").toUpperCase();
    const ep = endpoint(a);
    if (ep && metodo === "PUT" && /^repos\/[^/]+\/[^/]+\/pulls\/\d+\/merge$/i.test(ep)) return negar(M_NUNCA, "fazer merge da PR");
    if (ep && metodo === "DELETE" && /^repos\/[^/]+\/[^/]+$/i.test(ep)) return negar(M_NUNCA, "apagar o repositório");
    if (ep && /^repos\/[^/]+\/[^/]+$/i.test(ep) && [...a.raw, ...a.field].some((f) => /^archived=/i.test(f))) return negar(M_NUNCA, "arquivar o repositório");
    if (ehGraphql(a) && [...a.raw, ...a.field].some((f) => /mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|deleteRepository|archiveRepository/i.test(desfeito(f)))) return negar(M_NUNCA, "fazer merge da PR");
    // Empurrar código pelo GraphQL é git push por outro caminho: nega como o git push (negacaoNoTexto, M_PUSH), nas duas rotinas.
    if (ehGraphql(a) && [...a.raw, ...a.field].some((f) => EMPURRA_GRAPHQL.test(desfeito(f)))) return negar(M_PUSH, "empurrar código pelo GraphQL");
    // Rotina de review: o claude só cria o pendente (REST, heredoc); toda mutation GraphQL nega.
    if (review && ehGraphql(a) && [...a.raw, ...a.field].some((f) => /mutation|subscription/i.test(desfeito(f)))) return nega();
  }
  return pedeAprovar;
}

// ---- gh -------------------------------------------------------------------------------------------------------------

// Subcomando e ação do gh, pulando `-R/--repo <valor>` (o gh aceita `gh pr -R x/y merge 1`). Outra opção antes da ação: null.
// Devolve também os índices dos dois em `args` (-1 quando falta).
export function posicionais(args) {
  const out = [], onde = [];
  for (let k = 0; k < args.length && out.length < 2; k++) {
    const a = args[k];
    if (a === "-R" || a === "--repo") { k++; continue; }
    if (/^(?:--repo=|-R.)/.test(a)) continue;
    if (a.startsWith("-")) break;
    out.push(a); onde.push(k);
  }
  return [out[0] ?? null, out[1] ?? null, onde[0] ?? -1, onde[1] ?? -1];
}

const temJq = (args) => args.some((a) => a === "--jq" || a.startsWith("--jq=") || /^-[a-zA-Z]*q/.test(a));

// `gh api` lido como o pflag lê: `-XPOST`, `-X=POST`, `-ifbody=x` (bool -i + -f), `--method=POST`, `--` encerra opções.
const API_CURTO = { X: "method", f: "raw", F: "field", H: "header", q: "jq", t: "template", p: "preview" };
const API_LONGO = { "--method": "method", "--raw-field": "raw", "--field": "field", "--header": "header", "--jq": "jq", "--template": "template", "--preview": "preview", "--input": "input", "--cache": "cache", "--hostname": "hostname" };
const API_BOOL = new Set(["--include", "--paginate", "--silent", "--slurp"]);
export function lerApi(args) {
  const r = { method: [], raw: [], field: [], header: [], jq: [], template: [], preview: [], input: [], cache: [], hostname: [], bools: new Set(), pos: [], erro: null };
  for (let k = 0; k < args.length && !r.erro; k++) {
    const a = args[k];
    if (a === "--") { r.pos.push(...args.slice(k + 1)); break; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const nome = eq < 0 ? a : a.slice(0, eq);
      if (API_BOOL.has(nome)) { r.bools.add(nome); continue; }
      const campo = API_LONGO[nome];
      if (!campo) { r.erro = `opção ${nome}`; break; }
      if (eq >= 0) r[campo].push(a.slice(eq + 1));
      else if (k + 1 < args.length) r[campo].push(args[++k]);
      else r.erro = `${nome} sem valor`;
      continue;
    }
    if (a.length > 1 && a.startsWith("-")) {
      for (let j = 1; j < a.length; j++) {
        if (a[j] === "i") { r.bools.add("--include"); continue; }
        const campo = API_CURTO[a[j]];
        if (!campo) { r.erro = `opção -${a[j]}`; break; }
        let v = a.slice(j + 1);
        if (v.startsWith("=")) v = v.slice(1);
        else if (v === "") { if (k + 1 >= args.length) { r.erro = `-${a[j]} sem valor`; break; } v = args[++k]; }
        r[campo].push(v);
        break;
      }
      continue;
    }
    r.pos.push(a);
  }
  return r;
}
export const endpoint = (a) => (a.pos.length === 1 ? a.pos[0].replace(/^\//, "") : null);

const CAMPO_DO_REVIEW = /^(?:body|commit_id|comments\[\]\[(?:path|line|side|start_line|start_side|body)\])=/;
const CHAVES_DO_REVIEW = new Set(["commit_id", "body", "comments"]);
const CHAVES_DO_COMENTARIO = new Set(["path", "line", "side", "start_line", "start_side", "body"]);
const LADO = new Set(["LEFT", "RIGHT"]);
const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// O corpo do review pendente (A8): só commit_id, body e comments[]{path,line,side,start_line,start_side,body}.
function corpoDoReviewValido(texto) {
  let j;
  try { j = JSON.parse(texto); } catch { return false; }
  if (!objeto(j) || !Object.keys(j).every((k) => CHAVES_DO_REVIEW.has(k))) return false;
  if ("commit_id" in j && typeof j.commit_id !== "string") return false;
  if ("body" in j && typeof j.body !== "string") return false;
  if (!("comments" in j)) return true;
  if (!Array.isArray(j.comments)) return false;
  return j.comments.every((c) => objeto(c) && Object.keys(c).every((k) => CHAVES_DO_COMENTARIO.has(k))
    && ["path", "body"].every((k) => !(k in c) || typeof c[k] === "string")
    && ["line", "start_line"].every((k) => !(k in c) || Number.isInteger(c[k]))
    && ["side", "start_side"].every((k) => !(k in c) || LADO.has(c[k])));
}

// Regra 4: criar o review PENDENTE na PR alvo. Devolve { ok, heredoc } ou { ok: false }.
function reviewPendente(cmd, a, alvo) {
  if (!alvo || typeof alvo.slug !== "string" || !Number.isInteger(alvo.numero) || alvo.numero <= 0) return { ok: false };
  if (a.erro || a.method.length !== 1 || a.method[0].toUpperCase() !== "POST") return { ok: false };
  if (endpoint(a)?.toLowerCase() !== `repos/${alvo.slug}/pulls/${alvo.numero}/reviews`.toLowerCase()) return { ok: false };
  if (cmd.palavras.some((w) => w.glob || w.til)) return { ok: false };
  if (a.header.length || a.preview.length || a.template.length || a.cache.length || a.hostname.length) return { ok: false };
  if ([...a.bools].some((b) => b !== "--silent" && b !== "--include")) return { ok: false };
  const entradas = cmd.redirs.filter((r) => r.op.startsWith("<"));
  if (a.input.length) {
    if (a.input.length !== 1 || a.input[0] !== "-" || a.raw.length || a.field.length || cmd.pipe) return { ok: false };
    const h = cmd.heredocs[0];
    if (entradas.length !== 1 || cmd.heredocs.length !== 1 || entradas[0] !== h.redir || (h.redir.fd !== null && h.redir.fd !== 0)) return { ok: false };
    if (!h.citado || !corpoDoReviewValido(h.corpo)) return { ok: false };
    return { ok: true, heredoc: h };
  }
  if (entradas.length) return { ok: false };
  const campos = [...a.raw, ...a.field];
  if (!campos.length || !campos.every((f) => CAMPO_DO_REVIEW.test(f))) return { ok: false };
  if (a.field.some((f) => f.slice(f.indexOf("=") + 1).startsWith("@"))) return { ok: false };
  return { ok: true };
}

function acaoDaEscrita(ep, metodo) {
  if (/\/pulls\/\d+\/reviews(?:\/\d+\/events)?$/i.test(ep ?? "")) return "enviar o review";
  if (/\/(?:issues|pulls)\/\d+\/comments$|\/pulls\/\d+\/comments\/\d+\/replies$/i.test(ep ?? "")) return "comentar na PR";
  if (metodo === "PATCH" && /\/pulls\/\d+$/i.test(ep ?? "")) return "editar a PR";
  return "escrever no GitHub pela API";
}

function classificarApi(cmd, args, alvo) {
  const a = lerApi(args);
  if (a.erro) return { r: pedir(`gh api com ${a.erro} que a rotina não conhece.`, "rodar gh api") };
  const ep = endpoint(a);
  if (!ep) return { r: pedir("gh api sem um endpoint só.", "rodar gh api") };
  if (/:\/\/|^\/|\s/.test(ep) || !a.hostname.every(hostPermitido)) return { r: pedir("gh api para outro endereço que não a API do GitHub.", "chamar outro endereço com o login do GitHub") };
  const rev = reviewPendente(cmd, a, alvo);
  if (rev.ok) return { r: passa("criar o review pendente"), heredoc: rev.heredoc };
  const metodo = (a.method.at(-1) ?? "").toUpperCase();
  const campos = [...a.raw, ...a.field];
  if (ep.toLowerCase() === "graphql") {
    if (a.input.length || a.method.length || a.field.some((f) => f.slice(f.indexOf("=") + 1).startsWith("@"))) return { r: pedir("gh api graphql com corpo que não dá para ler aqui.", "mudar algo pelo GraphQL do GitHub") };
    if (campos.some((f) => /mutation|subscription/i.test(f))) return { r: pedir("gh api graphql com mutation muda algo no GitHub.", "mudar algo pelo GraphQL do GitHub"), gh: true };
    if (a.header.some((h) => !/^\s*Accept\s*:/i.test(h))) return { r: pedir("gh api com cabeçalho que a rotina não conhece.", "rodar gh api") };
    return { r: passa("ler o GitHub") };
  }
  if ((metodo && metodo !== "GET") || campos.length || a.input.length) {
    const acao = acaoDaEscrita(ep, metodo || "POST");
    const porque = alvo ? "escreve no GitHub" : "escreve no GitHub (rotina sem PR alvo)";
    return { r: pedir(`gh api ${metodo || "com campos (POST)"} ${porque}.`, acao), gh: true };
  }
  if (a.header.some((h) => !/^\s*(?:Accept|X-GitHub-Api-Version)\s*:/i.test(h))) return { r: pedir("gh api com cabeçalho que a rotina não conhece.", "rodar gh api") };
  return { r: passa("ler o GitHub") };
}

const GH_LEITURA = { pr: ["view", "diff", "checks", "list", "status"], issue: ["view", "list"], run: ["view", "list"], repo: ["view"] };
const GH_ACAO = { "pr review": "enviar o review", "pr comment": "comentar na PR", "pr close": "fechar a PR", "pr edit": "editar a PR", "pr reopen": "reabrir a PR", "issue comment": "comentar na issue" };
const ACAO_GH_RESERVA = "rodar um comando do gh";
const ACAO_GRAPHQL = "mudar algo pelo GraphQL do GitHub";
const ACOES_DA_REVISAO = new Set(["enviar o review"]); // a mutation GraphQL só conta se for toda de review (soMutationDeReview)
// As ações de comando gh que podem ir ao título do cartão ("Você quer <ação> no GitHub?"): todas frases fixas do motor.
// Qualquer outra (ex.: "gravar <arquivo>" de um redirecionamento) traz texto do comando e o cartão usa o título genérico.
export const ACOES_DO_GH = new Set([...Object.values(GH_ACAO), ACAO_GH_RESERVA, ACAO_APROVAR, "rodar gh", "rodar gh api", "chamar outro endereço com o login do GitHub",
  "mudar algo pelo GraphQL do GitHub", "enviar o review", "comentar na PR", "editar a PR", "escrever no GitHub pela API"]);

// Para onde o gh vai: lista de permitidos (Ruling da rodada 2 da 2.2). Repositório só como OWNER/REPO,
// github.com/OWNER/REPO ou https://github.com/OWNER/REPO(/pull/N). Qualquer outro argumento com /, @ ou : (URL de outro
// host, forma scp git@host:o/r, HOST/OWNER/REPO) pede: o gh resolve o host e abre HTTPS nele, e o que vai no nome sai sem
// "sim". Host só github.com. O `gh api` fica de fora: o endpoint vai sempre para api.github.com (ver classificarApi).
const NOME_GH = String.raw`[A-Za-z0-9_.-]+`;
const REPO_PERMITIDO = new RegExp(String.raw`^(?:(?:https://)?github\.com/)?${NOME_GH}/${NOME_GH}$|^https://github\.com/${NOME_GH}/${NOME_GH}/pull/\d+$`, "i");
const repoPermitido = (v) => REPO_PERMITIDO.test(v) && !v.includes("..");
const hostPermitido = (v) => /^github\.com$/i.test(v ?? "");
const M_SERVIDOR = "gh apontado para outro servidor ou repositório fora do formato OWNER/REPO: pede o sim do dono.";

// Duas regras simples (Ruling da rodada 3): (1) opção curta só sozinha (`-x`) — grupo ou valor colado (`-cRgit@host:o/r`,
// `-Rx/y`) pede, porque o pflag aceita `-R` no meio do grupo; `-L<dígitos>` é a exceção, sem lugar para um -R; (2) palavra,
// ou trecho depois de `=`, com `@` ou `:` (e posicional com `/`) só passa se for um destino permitido.
// Rodada 4 da 3.3: num subcomando de leitura (`leitura`), o valor de --jq/-q, --template/-t e --search/-S é filtro ou
// consulta à API do GitHub, não destino, e sai da checagem. O pflag consome a palavra seguinte como valor; subcomando sem
// a flag faz o gh dar erro sem rodar.
const OPCAO_DE_TEXTO = new Set(["--jq", "-q", "--template", "-t", "--search", "-S"]);
export function destinoDoGhPermitido(args, leitura = false) {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (leitura && OPCAO_DE_TEXTO.has(a)) { k++; continue; }
    if (leitura && /^--(?:jq|template|search)=/.test(a)) continue;
    if (/^-L\d+$/.test(a)) continue;
    if (/^-[^-]./.test(a)) return false;
    if (a === "-R" || a === "--repo") { if (!repoPermitido(args[k + 1] ?? "")) return false; k++; continue; }
    if (a === "--hostname") { if (!hostPermitido(args[k + 1])) return false; k++; continue; }
    const eq = a.startsWith("--") ? a.indexOf("=") : -1;
    if (eq > 0) {
      const [op, v] = [a.slice(0, eq), a.slice(eq + 1)];
      if (op === "--repo" ? !repoPermitido(v) : op === "--hostname" ? !hostPermitido(v) : (/[/@:]/.test(v) && !repoPermitido(v))) return false;
    }
    for (const c of [a, ...candidatos(a).slice(1)]) if (/[@:]/.test(c) && !repoPermitido(c) && !(eq > 0 && c === a)) return false;
    if (!a.startsWith("-") && /[/@:]/.test(a) && !repoPermitido(a)) return false;
  }
  return true;
}

// `gh: true` marca a escrita do gh com ação conhecida (GH_ACAO, escrita do gh api): na rotina de review é o único "pedir" que fica.
function classificarGh(cmd, alvo) {
  const args = cmd.palavras.slice(1).map((w) => w.valor);
  const [sub, sub2] = posicionais(args);
  const leitura = sub === "search" || Boolean(sub && sub2 && GH_LEITURA[sub]?.includes(sub2));
  if (args[0] !== "api" && !destinoDoGhPermitido(args, leitura)) return { r: pedir(M_SERVIDOR, "chamar outro endereço com o login do GitHub") };
  if (sub === "api") return args[0] === "api" ? classificarApi(cmd, args.slice(1), alvo) : { r: pedir("gh com opção antes de api.", "rodar gh api") };
  if (sub === "search" && sub2) return { r: passa("buscar no GitHub") };
  if (sub && sub2 && GH_LEITURA[sub]?.includes(sub2)) return { r: passa("ler o GitHub") };
  // Reserva fixa: palavras do comando (escrito pelo claude depois de ler a PR de terceiro) nunca vão ao título do pedido.
  const acao = GH_ACAO[`${sub} ${sub2}`] ?? ACAO_GH_RESERVA;
  // Na rotina de review só a ação conhecida (GH_ACAO) pede; a reserva genérica (gh pr checkout, gh workflow run) nega.
  return { r: pedir(`gh ${[sub, sub2].filter(Boolean).join(" ") || "com opção"} não é leitura: pede o sim do dono.`, acao), gh: acao !== ACAO_GH_RESERVA };
}

// ---- Leitura local (A9) ---------------------------------------------------------------------------------------------

const INTERPRETADOR = /^(?:python[\d.]*|node|nodejs|deno|bun|perl|ruby|php|lua|luajit|bash|sh|zsh|dash|ksh|fish|source|\.|eval|osascript|pwsh|powershell)$/;
const REDE = new Set(["curl", "wget", "nc", "ncat", "netcat", "socat", "telnet", "ssh", "scp", "sftp", "rsync", "ftp", "openssl", "dig", "nslookup", "host", "ping", "ping6", "traceroute"]);
const SENSIVEL = /(^|[\\/=:@])(?:\.env(?:\.[^\\/]*)?|\.ssh|\.gnupg|\.claude|\.claude-contas|\.config|\.netrc|\.git-credentials|\.npmrc|\.pgpass|\.aws|\.docker|\.kube)(?=[\\/]|$)|^\/(?:etc|root|run|var|sys|dev)(?=[\\/]|$)|^\/dev\//;
const URL = /https?:\/\//i;
const LEITURA = new Set(["ls", "cat", "head", "tail", "wc", "grep", "rg", "find", "sed", "git", "echo", "pwd"]);
// find: só predicados de busca e de saída na tela; o resto (-exec, -delete, -fprint, -fls, -files0-from, -D...) pede.
const FIND_COM_VALOR = new Set(["-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex", "-regextype", "-type", "-xtype",
  "-maxdepth", "-mindepth", "-size", "-mtime", "-mmin", "-atime", "-amin", "-ctime", "-cmin", "-newer", "-perm", "-user", "-group", "-uid", "-gid",
  "-links", "-inum", "-samefile", "-printf"]);
const FIND_SEM_VALOR = new Set(["-print", "-print0", "-prune", "-empty", "-not", "!", "-a", "-o", "-and", "-or", "(", ")", "-depth", "-readable",
  "-writable", "-executable", "-true", "-false", "-nouser", "-nogroup", "-ls", "-quit"]);
function findSoLe(args) {
  let k = 0;
  while (k < args.length && /^-(?:[HLP]|O\d*)$/.test(args[k])) k++;
  while (k < args.length && !/^[-(!)]/.test(args[k])) k++;
  for (; k < args.length; k++) {
    if (FIND_COM_VALOR.has(args[k])) { if (++k >= args.length) return false; continue; }
    if (!FIND_SEM_VALOR.has(args[k])) return false;
  }
  return true;
}

// Opções de cat/head/tail/wc: lista de permitidos (`wc --files0-from` e suas abreviações ficam de fora).
const OPCOES = {
  cat: /^(?:-[AbeEnstTuv]+|--(?:number|number-nonblank|show-all|show-ends|show-tabs|squeeze-blank|show-nonprinting))$/,
  head: /^(?:-\d+|-[nc](?:[+-]?\d+[a-zA-Z]*)?|-[qvz]+|--(?:lines|bytes)(?:=[+-]?\d+[a-zA-Z]*)?|--(?:quiet|silent|verbose|zero-terminated))$/,
  wc: /^(?:-[lcwmL]+|--(?:lines|bytes|words|chars|max-line-length))$/,
};
OPCOES.tail = OPCOES.head;
const GIT_LEITURA = new Set(["log", "show", "diff", "status", "blame", "ls-files", "rev-parse", "cat-file"]);
const GIT_PERIGO = /^(?:--no-index|--contents(?:=|$)|--output|--ext-diff|--textconv|-o$|--exec|--upload-pack|--receive-pack|--config-env)/;
const SED_ENDERECO = String.raw`(?:\d+(?:~\d+)?|\$|\/(?:[^\/\\]|\\.)*\/I?)`;
const SED_COMANDO = new RegExp(String.raw`^\s*(?:${SED_ENDERECO}(?:\s*,\s*(?:${SED_ENDERECO}|\+\d+))?)?\s*!?\s*[pq=]\s*$`);

// Palavras que não são caminho: o padrão do grep/rg (valores de -e/--regexp e, sem -e/-f, o primeiro posicional) e o
// script do sed, que costumam começar com / ("/api/v1"). Todo o resto conta como caminho possível (mais conservador).
const GREP_CURTO = { grep: "efmABCdD", rg: "efmABCgtTjMEr" };
const GREP_LONGO = new Set(["--regexp", "--file", "--max-count", "--after-context", "--before-context", "--context", "--directories", "--devices",
  "--include", "--exclude", "--exclude-dir", "--exclude-from", "--label", "--binary-files", "--glob", "--iglob", "--type", "--type-not",
  "--threads", "--max-columns", "--encoding", "--replace", "--max-depth", "--max-filesize", "--type-add", "--sort", "--sortr", "--ignore-file"]);
// O grep do GNU aceita a opção longa pela metade (`--regex=x`). Sem reconhecer a que dá o padrão, o arquivo lido passaria por padrão.
const DAO_O_PADRAO = ["--regexp", "--file"];
const opcaoInteira = (nome, op) => (nome === "grep" ? DAO_O_PADRAO.find((o) => o.startsWith(op)) : null) ?? op;
function padroesDoGrep(nome, args) {
  const isentos = new Set();
  let temPadrao = false, primeiro = -1;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === "--") { if (primeiro < 0 && k + 1 < args.length) primeiro = k + 1; break; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const op = opcaoInteira(nome, eq < 0 ? a : a.slice(0, eq));
      if (nome === "rg" && (op === "--files" || op === "--type-list")) temPadrao = true; // não têm padrão: o que sobra é caminho
      if (!GREP_LONGO.has(op)) continue;
      if (DAO_O_PADRAO.includes(op)) temPadrao = true;
      if (eq < 0) k++;
      if (op === "--regexp") isentos.add(k);
      continue;
    }
    if (a.length > 1 && a.startsWith("-")) {
      for (let j = 1; j < a.length; j++) {
        if (!GREP_CURTO[nome].includes(a[j])) continue;
        if (a[j] === "e" || a[j] === "f") temPadrao = true;
        if (!a.slice(j + 1)) k++;
        if (a[j] === "e") isentos.add(k);
        break;
      }
      continue;
    }
    if (primeiro < 0) primeiro = k;
  }
  if (!temPadrao && primeiro >= 0) isentos.add(primeiro);
  return isentos;
}

// sed só como `sed -n` com endereços e p/q/= (sem w, e, r, s///e, -i, -f). Devolve os índices do script, ou null.
function sedSoLe(ws) {
  let n = false;
  const scripts = [], isentos = new Set(), posicionais = [];
  for (let k = 0; k < ws.length; k++) {
    const a = ws[k];
    if (a === "-e" || a === "--expression") { if (k + 1 >= ws.length) return null; scripts.push(ws[++k]); isentos.add(k); continue; }
    if (a.startsWith("--expression=")) { scripts.push(a.slice(13)); isentos.add(k); continue; }
    if (a === "--quiet" || a === "--silent") { n = true; continue; }
    if (["--regexp-extended", "--posix", "--separate", "--unbuffered", "--null-data"].includes(a)) continue;
    if (/^-[nErsuz]+$/.test(a)) { if (a.includes("n")) n = true; continue; }
    if (a.startsWith("-") && a !== "-") return null;
    posicionais.push(k);
  }
  if (!scripts.length && posicionais.length) { const k = posicionais.shift(); scripts.push(ws[k]); isentos.add(k); }
  const ok = n && scripts.length > 0 && scripts.join("\n").split(/[;\n]/).every((p) => p.trim() === "" || SED_COMANDO.test(p));
  return ok ? isentos : null;
}

const ABSOLUTO = /^(?:\/|[A-Za-z]:|\\\\)/;
const normal = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "");
// Caminho fora das pastas da rotina: com `..`, ou absoluto fora de `pastas` (sem `pastas`, todo absoluto está fora).
function fora(p, pastas) {
  const c = normal(p);
  if (/(^|\/)\.\.(\/|$)/.test(c)) return true;
  if (!ABSOLUTO.test(p)) return false;
  return !pastas.some((r) => c === r || c.startsWith(`${r}/`));
}

// Onde um caminho pode se esconder numa palavra: ela inteira, depois de cada `=` (`--files0-from=/x`) e, em opção curta,
// colado na letra (`-C/x`, `-rf/x`).
function candidatos(a) {
  const out = [a];
  for (let k = a.indexOf("="); k >= 0; k = a.indexOf("=", k + 1)) out.push(a.slice(k + 1));
  if (/^-[^-]/.test(a)) for (let k = 2; k < a.length; k++) out.push(a.slice(k));
  return out;
}

function classificarGit(ws, cwd) {
  let k = 0;
  while (k < ws.length && ws[k].startsWith("-")) {
    // -C só na própria worktree da base: a cabeça da PR é arquivo de terceiro e pode trazer um repositório com config
    // que roda programa (core.fsmonitor) — revisão C4.
    if (ws[k] === "-C" && k + 1 < ws.length) {
      const dir = normal(ws[k + 1]);
      if (!(dir === "." || (cwd && dir === cwd))) return pedir("git -C fora da pasta da base: pede o sim do dono.", "rodar git em outra pasta");
      k += 2; continue;
    }
    if (ws[k] === "--no-pager") { k++; continue; }
    return pedir(`git ${ws[k]} antes do subcomando não é leitura simples.`, "rodar git");
  }
  const sub = ws[k];
  if (!GIT_LEITURA.has(sub)) return pedir(`git ${sub ?? ""} não é leitura: pede o sim do dono.`.replace("  ", " "), `rodar git${sub ? ` ${sub}` : ""}`);
  const perigo = ws.slice(k + 1).find((a) => GIT_PERIGO.test(a));
  if (perigo) return pedir(`git ${sub} ${perigo} lê ou grava fora do repositório.`, `rodar git ${sub}`);
  return passa();
}


// As palavras que não são caminho: o padrão do grep e o script do sed.
const isentosDe = (nome, args, doSed = nome === "sed" ? sedSoLe(args) : null) => (nome === "grep" || nome === "rg" ? padroesDoGrep(nome, args) : doSed ?? new Set());

function classificarLocal(cmd, ctx) {
  const ws = cmd.palavras.map((w) => w.valor);
  const nome = ws[0], args = ws.slice(1);
  if (nome.includes("/")) return pedir("programa chamado por caminho: pede o sim do dono.", `rodar ${nome}`);
  if (INTERPRETADOR.test(nome)) return pedir(`${nome} roda código que a rotina não lê: pede o sim do dono.`, `rodar ${nome}`);
  if (REDE.has(nome)) return pedir(`${nome} fala com a internet: pede o sim do dono.`, `rodar ${nome}`);
  if (!LEITURA.has(nome)) return pedir(`${nome} não está na lista de leitura da rotina: pede o sim do dono.`, `rodar ${nome}`);
  if (nome === "find" && !findSoLe(args)) return pedir("find só com predicados de busca: -exec, -delete, -fprint e outros pedem o sim do dono.", "rodar find");
  if (OPCOES[nome]) {
    const op = args.find((a, k) => a.startsWith("-") && a !== "-" && a !== "--" && !OPCOES[nome].test(a) && !(/^-[nc]$|^--(?:lines|bytes)$/.test(args[k - 1] ?? "") && OPCOES[nome] === OPCOES.head));
    if (op) return pedir(`${nome} ${op} não está na lista de opções da rotina: pede o sim do dono.`, `rodar ${nome}`);
  }
  if (nome === "rg" && args.some((a) => /^--(?:pre|hostname-bin)/.test(a))) return pedir("rg com --pre ou --hostname-bin roda programa: pede o sim do dono.", "rodar rg");
  const doSed = nome === "sed" ? sedSoLe(args) : null;
  if (nome === "sed" && !doSed) return pedir("sed só passa como sed -n com p: este pode gravar ou rodar.", "rodar sed");
  const isentos = isentosDe(nome, args, doSed);
  if (nome !== "echo" && nome !== "pwd") {
    for (const [k, a] of args.entries()) {
      if (isentos.has(k)) continue;
      for (const c of candidatos(a)) {
        if (SENSIVEL.test(c)) return pedir("o comando lê arquivo de segredo ou de sistema.", `ler ${c}`);
        if (fora(c, ctx.pastas)) return pedir("o comando lê fora das pastas da rotina.", `ler ${c}`);
      }
    }
  }
  if (nome === "git") return classificarGit(args, ctx.cwd);
  return passa();
}

// Para quem decide com o agente ligado (ops/aprovacao/tres-casos-comando.mjs): os arquivos e pastas que um comando de leitura abre, ou
// null quando ele não é só leitura das `pastas`. Só o texto: link simbólico é com quem chama.
export function lidosPorEle(cmd, { pastas = [], cwd = null } = {}) {
  const [nome = "", ...args] = cmd.palavras.map((w) => w.valor);
  if (args.some((a) => a.length > 4096) || classificarLocal(cmd, { pastas: pastas.map(normal), cwd: cwd && normal(cwd) }).decisao !== "passa") return null;
  const isentos = nome === "grep" || nome === "rg" ? padroesDoGrep(nome, args) : new Set();
  return args.filter((a, k) => !isentos.has(k) && !a.startsWith("-") && !(/^[+-]?\d+[a-zA-Z]?$/.test(a) && /^-/.test(args[k - 1] ?? "")));
}

// Tudo que pode ser caminho num comando de leitura, no `git show rev:arquivo` também, para conferir no disco. [] para o que não lê
// arquivo; null quando são tantos, ou tão longos, que não dá para conferir.
const MAIS_CAMINHOS = 500;
export function caminhosDaLeitura(cmd) {
  const [nome = "", ...args] = cmd.palavras.map((w) => w.valor);
  if (!LEITURA.has(nome) || nome === "echo" || nome === "pwd") return [];
  if (nome === "git" && !GIT_LEITURA.has(args.find((a, k) => !a.startsWith("-") && args[k - 1] !== "-C"))) return [];
  const isentos = isentosDe(nome, args), saida = [];
  for (const [k, a] of args.entries()) {
    if (isentos.has(k)) continue;
    if (a.length > 4096 || saida.length > MAIS_CAMINHOS) return null;
    saida.push(...candidatos(a));
    if (nome === "git" && a.includes(":")) saida.push(a.slice(a.indexOf(":") + 1), a.slice(a.lastIndexOf(":") + 1));
  }
  return saida.length > MAIS_CAMINHOS ? null : saida;
}

// ---- Um comando simples ---------------------------------------------------------------------------------------------

const SAIDA = new Set([">", ">>", ">|", "&>", "&>>", "<>"]);
const CHAVES = /\{[^}]*(?:,|\.\.)[^}]*\}/;
const semAspas = (cru) => cru.replace(/'[^']*'|"[^"]*"|\\./g, "");

// Na rotina de review (ctx.review) o "pedir" fica só para escrita do gh com ação conhecida (marcada `gh`); o resto que
// pediria nega, inclusive o redirecionamento que grava (rodada 4) (Ruling da rodada 3 da 3.3): programa fora do gh e da LEITURA,
// nome de programa opaco, variável antes do comando, leitura fora das pastas, comando ilegível.
function classificarSimples(cmd, alvo, ctx) {
  const soLer = (x) => (ctx.review && x.r.decisao === "pedir" && !x.gh ? { r: negar(`${M_SO_LER} Aqui: ${x.r.motivo.replace(/:?\s*pede o sim do dono\.?$/, ".")}`, x.r.acao) } : x);
  let grava = null;
  for (const r of cmd.redirs) {
    const alvoR = r.alvo.valor;
    const saida = SAIDA.has(r.op) || r.op === ">&";
    if (r.alvo.expande) {
      if (saida) { grava ??= pedir("redirecionamento com variável.", "gravar arquivo"); continue; }
      return soLer({ r: pedir("redirecionamento com variável.", "gravar arquivo") });
    }
    if (/^\/dev\/(?:tcp|udp)\//.test(alvoR)) return soLer({ r: pedir("/dev/tcp abre conexão de rede: pede o sim do dono.", "abrir conexão de rede") });
    if (SAIDA.has(r.op) && alvoR !== "/dev/null") { grava ??= pedir("o comando grava arquivo: pede o sim do dono.", `gravar ${alvoR}`); continue; }
    if ((r.op === ">&" || r.op === "<&") && !/^(?:\d+|-)$/.test(alvoR) && alvoR !== "/dev/null") {
      if (r.op === ">&") { grava ??= pedir("o comando grava arquivo: pede o sim do dono.", `gravar ${alvoR}`); continue; }
      return soLer({ r: pedir("o comando grava arquivo: pede o sim do dono.", `gravar ${alvoR}`) });
    }
    if (r.op === "<<<") return soLer({ r: pedir("here-string: pede o sim do dono.", "rodar o comando") });
    if (r.op === "<" && (SENSIVEL.test(alvoR) || r.alvo.til || r.alvo.glob || fora(alvoR, ctx.pastas))) return soLer({ r: pedir("o comando lê arquivo de segredo ou fora das pastas da rotina.", `ler ${alvoR}`) });
  }
  // Na rotina de review, gravar arquivo nega (N11): o PEDIDO_DO_REVIEW não muda arquivo, e um .git/config gravado roda
  // código no git seguinte. Na genérica pede (o programa, que só pediria ou passaria, não muda isso).
  if (grava) return { r: ctx.review ? negar(`${M_SO_LER} Aqui: o comando grava arquivo (só /dev/null passa).`, grava.acao) : grava };
  return soLer(classificarPrograma(cmd, alvo, ctx));
}

function classificarPrograma(cmd, alvo, ctx) {
  const ws = cmd.palavras;
  if (!ws.length) return { r: passa() };
  const nome = base(ws[0].valor) || "o comando";
  if (/^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/.test(ws[0].cru)) return { r: pedir("variável de ambiente antes do comando: pede o sim do dono.", "rodar o comando com outra variável de ambiente") };
  if (ws.some((w) => w.expande)) return { r: pedir("variável ou subcomando ($, `) que a rotina não lê: pede o sim do dono.", `rodar ${nome}`) };
  // O que o bash troca antes de o comando ver e o leitor não modela: pede.
  if (ws[0].glob || ws[0].til) return { r: pedir("curinga ou ~ no nome do programa: pede o sim do dono.", `rodar ${nome}`) };
  if (ws.some((w) => w.til)) return { r: pedir("~ vira a pasta pessoal do servidor: pede o sim do dono.", "ler a pasta pessoal do servidor") };
  // Curinga fora de aspas (* ? [) vira o que houver na pasta, inclusive nome de opção (`--pre=sh`, `-exec`) ou `..`;
  // `--` não protege porque pode ser valor de opção (`rg -e -- *`) — revisão I1, Ruling da rodada 2.
  if (ws.some((w) => w.curinga)) return { r: pedir("curinga fora de aspas: pede o sim do dono.", `rodar ${nome}`) };
  if (ws.some((w) => w.glob && CHAVES.test(semAspas(w.cru)))) return { r: pedir("chaves { } fora de aspas viram várias palavras: pede o sim do dono.", `rodar ${nome}`) };
  if (ws.some((w) => /\/dev\/(?:tcp|udp)\//.test(w.valor))) return { r: pedir("/dev/tcp abre conexão de rede: pede o sim do dono.", "abrir conexão de rede") };
  if (cmd.heredocs.some((h) => !h.citado)) return { r: pedir("heredoc sem aspas expande variável e subcomando.", `rodar ${nome}`) };
  if (ws[0].valor === "gh") {
    // Curinga no gh: o bash pode trocar a palavra por endpoint e método (`gh api {…/merge,-XPUT}`) — revisão C1. Chaves
    // sem vírgula nem .. ficam como estão no bash: é o {owner}/{repo} do gh, que passa.
    if (ws.some(opaca)) return { r: pedir("curinga ou chaves fora de aspas no gh: pede o sim do dono.", "rodar gh") };
    return classificarGh(cmd, alvo);
  }
  if (cmd.heredocs.length) return { r: pedir("heredoc para outro comando que não o review: pede o sim do dono.", `rodar ${nome}`) };
  if (ws.some((w) => URL.test(w.valor))) return { r: pedir("o comando cita um endereço de internet.", `rodar ${nome}`) };
  return { r: classificarLocal(cmd, ctx) };
}

// Troca $(…), <(…), >(…) e `…` (os de dentro primeiro) por $__, uma palavra que expande.
function esqueleto(t) {
  for (let antes = null; antes !== t;) { antes = t; t = t.replace(/[$<>]\([^()]*\)|`[^`]*`/g, "$__"); }
  return t;
}

// ---- Entrada --------------------------------------------------------------------------------------------------------

// `alvo`: { slug, numero } da PR que a rotina revisa (vem da linha de comando do hook, nunca do JSON); null sem PR.
// `pastas`: caminhos absolutos onde a leitura passa (o cwd e os --add-dir da sessão); fora delas, caminho absoluto pede.
// `cwd`: a worktree da base, única pasta onde `git -C` passa sem "sim".
export function classificar(comando, alvo = null, { pastas = [], cwd = null } = {}) {
  const raizes = (Array.isArray(pastas) ? pastas : []).filter((p) => typeof p === "string" && ABSOLUTO.test(p)).map(normal).filter((p) => p.length > 1);
  // Rotina de review: a execução tem PR no alvo (Ruling da rodada 3 da 3.3). Sem PR, a rotina genérica segue pedindo.
  const review = Boolean(alvo && typeof alvo.slug === "string" && Number.isInteger(alvo.numero) && alvo.numero > 0);
  const ctx = { pastas: raizes, cwd: typeof cwd === "string" && ABSOLUTO.test(cwd) ? normal(cwd) : null, review };
  if (typeof comando !== "string") return pedir("comando que não é texto.", "rodar o comando");
  let comandos = null, erro = null;
  try { comandos = lerShell(comando); } catch (e) { if (e instanceof Ilegivel) erro = e.message; else throw e; }

  let resultado = passa();
  let soRevisao = true; // todo comando simples passa ou é da própria revisão (para o cartão de aprovar valer)
  const excluir = [];
  if (comandos) {
    for (const cmd of comandos) {
      const { r, heredoc } = classificarSimples(cmd, alvo, ctx);
      resultado = pior(resultado, r);
      if (!(r.decisao === "passa" || (r.decisao === "pedir" && (ACOES_DA_REVISAO.has(r.acao) || (r.acao === ACAO_GRAPHQL && graphqlSoDeReview(cmd)))))) soRevisao = false;
      if (heredoc) excluir.push(heredoc);
    }
  } else { soRevisao = false; resultado = review ? negar(M_SO_LER, "rodar o comando") : pedir(`comando que não dá para ler (${erro}): pede o sim do dono.`, "rodar o comando"); }

  // O corpo do review pendente é dado (heredoc citado): fala de token ou de push sem negar. Só quando nada no comando
  // expande: com $( ou ` em volta, o bash pode ler o "corpo" como comando.
  const limpo = comandos && comandos.every((c) => !c.palavras.some((w) => w.expande) && !c.redirs.some((r) => r.alvo.expande));
  let texto = comando;
  if (limpo) for (const h of [...excluir].sort((x, y) => y.ini - x.ini)) texto = texto.slice(0, h.ini) + texto.slice(h.fim);

  const partes = expandir(texto).map(semMensagens);
  // O que não dá para ler por causa de $(…) ou crase é lido também como esqueleto, com cada substituição no lugar de uma
  // palavra que expande: `gh api … -f event=$(cat x)` vira `… -f event=$__` e a regra da palavra opaca vale.
  const ilegiveis = [];
  const lerOuEsqueleto = (p) => { try { return lerShell(p); } catch { try { return lerShell(esqueleto(p)); } catch { ilegiveis.push(p); return []; } } };
  const lidos = [...(comandos ?? lerOuEsqueleto(texto))];
  for (const p of partes.slice(1)) lidos.push(...lerOuEsqueleto(p)); // o que nem o esqueleto lê: o texto cru vai nas regex
  // N6: `gh pr review` no texto só onde ele pode rodar: o que não dá para ler e os comandos cujo programa não é um leitor
  // (palavras, here-string e heredoc; o corpo do review pendente fica de fora). `grep "gh pr review" docs` passa.
  const leitor = (c) => { const n = base(c.palavras[0]?.valor ?? ""); return LEITURA.has(n) && n !== "echo"; };
  // O corpo de heredoc e here-string vale para todo comando (cat <<EOF | bash roda o corpo); a isenção do leitor é só das palavras.
  const corpos = (c) => [...c.redirs.filter((r) => r.op === "<<<").map((r) => r.alvo.valor), ...c.heredocs.filter((h) => !excluir.includes(h)).map((h) => h.corpo)];
  const rodaveis = [...ilegiveis, ...lidos.map((c) => (leitor(c) ? corpos(c) : [...c.palavras.map((w) => w.valor), ...c.redirs.map((r) => r.op + r.alvo.valor), ...corpos(c)]).join(" "))];
  // Na genérica o `gh pr review` pede o "sim" (cartão de aprovação) no fim, depois das negações de token e afins.
  let aprova = null;
  if (rodaveis.some((p) => GH_PR_REVIEW.test(p))) { if (review) return nega(); aprova = aprovar(); }
  for (const c of lidos) partes.push([...c.palavras.map((w) => w.valor), ...c.redirs.map((r) => r.op + r.alvo.valor)].join(" "));

  const achados = [negacaoNoTexto(partes, review), ...lidos.map((c) => negacaoNoComando(c, review))].filter(Boolean);
  const n1 = achados.find((x) => x.decisao === "negar");
  if (n1) return n1;
  aprova ??= achados[0] ?? null; // só sobra "pedir" (aprovar, na genérica)
  // N5(b), em toda rotina: variável de ambiente (antes do comando, sozinha, ou por export/declare/env) num comando que
  // tem gh. GH_CONFIG_DIR, XDG_* e GH_* trocam a config, o alias ou a extensão; a rotina nunca precisa disso.
  const atribui = (c) => {
    // palavras do shell e embrulhos (command, builtin, time, timeout...) antes do comando não escondem o export
    let k = 0;
    while (k < c.palavras.length && (/^(?:do|then|else|elif|if|while|until|!|\{)$/.test(c.palavras[k].cru) || EMBRULHA.has(base(c.palavras[k].valor)))) k++;
    const ws = c.palavras.slice(k);
    if (ws.length && ATRIBUICAO.test(ws[0].cru)) return true;
    const nome = base(ws[0]?.valor ?? "");
    if ((MOSTRA_VARIAVEIS.has(nome) || nome === "env") && ws.slice(1).some((w) => ATRIBUICAO.test(w.valor))) return true;
    // N10: export com qualquer argumento, ou declare/typeset/local com -x (export GH_CONFIG_DIR depois de printf -v ou read)
    if (nome === "export" && ws.length > 1) return true;
    return ["declare", "typeset", "local"].includes(nome) && ws.slice(1).some((w) => /^-[A-Za-z]*x/.test(w.valor));
  };
  if (lidos.some(atribui) && [comando, ...partes].some((p) => GH_PALAVRA.test(p))) return negar(M_VARIAVEL_GH, "rodar o comando com outra variável de ambiente");
  // Rede de segurança: um gh que escreve e APPROVE/REQUEST_CHANGES em qualquer ponto do comando
  // (pipe, JSON quebrado, chaves do bash, fugas \u e %) nega. O corpo do review pendente que passa já saiu do texto.
  // Só comando que escreve: leitura (GET, gh pr view, GraphQL sem mutation, contents/APPROVE.md) passa.
  const ghEscreve = lidos.some((c) => {
    const ws = c.palavras.map((w) => w.valor);
    const i = ws.findIndex((w) => base(w) === "gh");
    if (i < 0) return false;
    const args = ws.slice(i + 1);
    const [sub] = posicionais(args);
    return sub === "api" && args[0] === "api" && apiEscreve(lerApi(args.slice(1)));
  });
  if (ghEscreve && partes.some((p) => APROVAR_TEXTO.test(desfeito(p)))) { if (review) return negar(M_APROVAR, A_APROVAR); aprova = aprovar(); }
  if (!aprova || resultado.decisao === "negar") return resultado;
  // O título de aprovar só vale quando o resto do comando composto também é só revisão (ou leitura): senão ele esconderia a outra ação.
  return soRevisao ? aprova : pedir("comando composto que também faz outra coisa além de aprovar ou pedir mudanças: pede o sim do dono.", "rodar o comando");
}
