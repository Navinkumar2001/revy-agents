// O que o agente que age sozinho ainda pergunta (decisão do dono, 23 dez 2026): gastar dinheiro, apagar de vez e mudar senha ou
// acesso. Vale para qualquer ferramenta: Composio, login direto, MCP do workspace, navegador, script e comando de rotina.
//
// Não há lista de ferramentas. A resposta sai do nome, dos parâmetros em qualquer nível e da dica do próprio app (dicas.mjs).
// Palavra de um dos três temas pede, mesmo sem certeza; nome sem nenhuma passa. Contra texto malicioso isto não protege: quem
// liga aceita o risco, e a tela diz. O que protege é o "Pergunta antes", que é o padrão.
import { destinoDoGhPermitido, lerShell } from "../claude-code/rotina-gh.mjs";

export const DINHEIRO = "dinheiro", APAGAR = "apagar", ACESSO = "acesso", DUVIDA = "duvida";

const inteira = (...p) => new RegExp(`^(${p.join("|")})$`);
const P = {
  [DINHEIRO]: inteira("pay(s|ing|ments?|outs?|able|roll)?", "paid", "purchas\\w*", "buy\\w*", "checkout", "charg\\w*", "refund\\w*", "invoic\\w*", "billing", "bills?", "subscri(be|bes|ption|ptions)", "donat\\w*",
    "withdraw\\w*", "deposit\\w*", "wallets?", "fund(s|ing)?", "budgets?", "bids?", "bidding", "spend\\w*", "expens\\w*", "salar\\w*", "bonus", "reimburs\\w*", "upgrade", "ads?", "adsets?", "adgroups?", "advert\\w*", "sponsor\\w*",
    "promot(e|ed|ion|ions)", "boost\\w*", "pix", "boletos?", "pag(a|ar|amentos?|ue)", "compr(a|ar|as|e)", "assin(ar|e|aturas?)", "cobr(ar|e|ancas?)", "faturas?", "transfer\\w*", "despesas?", "reembols\\w*", "saque", "sacar",
    "gast(o|os|ar)", "anuncios?", "impulsion\\w*", "doacao", "doar", "preapproval", "trad(e|es|ing)", "sell", "topup", "recarg\\w*"),
  [APAGAR]: inteira("delet\\w*", "destroy\\w*", "purg\\w*", "eras\\w*", "wip(e|es|ed|ing)", "empty\\w*", "clear(s|ed|ing)?", "truncat\\w*", "drop(s|ped)?", "expung\\w*", "prun\\w*", "reset", "discard\\w*", "uninstall\\w*", "overwrit\\w*",
    "remov\\w*", "apag\\w*", "exclu(a|i|ir|sao|indo)", "elimin\\w*", "esvazi\\w*", "limp(a|e|ar)", "zerar", "destru\\w*", "descart\\w*", "permanent\\w*"),
  [ACESSO]: inteira("passwords?", "passwd", "passcode", "senhas?", "secrets?", "segredos?", "credential\\w*", "credencia\\w*", "tokens?", "apikeys?", "keys?", "chaves?", "permiss\\w*", "shar(e|es|ed|ing)", "unshar\\w*", "compartilh\\w*", "ban", "kick", "banir", "expuls\\w*", "collaborators?",
    "colaborador\\w*", "members?", "membros?", "invit\\w*", "convit\\w*", "convid\\w*", "roles?", "papel", "papeis", "owners?", "ownership", "donos?", "visibility", "visibilidade", "access", "acessos?", "acl", "grant\\w*", "revok\\w*",
    "revog\\w*", "delegat\\w*", "webhooks?", "protection\\w*", "protected", "rulesets?", "polic(y|ies)", "oauth", "auth", "authoriz\\w*", "autoriz\\w*", "mfa", "2fa", "otp", "sso", "admins?", "forwarding", "impersonat\\w*",
    "suspend\\w*", "deactivat\\w*", "desativ\\w*", "autonom\\w*", "aprovacao", "aprovacoes", "approvals?"),
};
const tem = (tokens, re) => tokens.some((t) => re.test(t));
const EDITA = inteira("updat\\w*", "edit\\w*", "patch", "modify", "set", "replac\\w*", "put", "writ\\w*", "upsert", "change", "atualiz\\w*", "alter\\w*", "mudar", "salvar", "save", "substitu\\w*");
const CRIA = inteira("create", "add", "insert", "new", "make", "place", "submit", "criar", "adicionar", "fazer", "confirm\\w*", "finaliz\\w*");
// Apps que só servem para dinheiro: qualquer escrita pede.
const DE_DINHEIRO = inteira("stripe", "paypal", "mercadopago", "asaas", "pagarme", "pagseguro", "wise", "brex", "ramp", "revolut", "coinbase", "binance", "kraken", "alpaca", "gocardless", "adyen", "razorpay", "googleads", "metaads", "facebookads", "tiktokads", "linkedinads");
const REDE_SOCIAL = inteira("linkedin", "twitter", "x", "facebook", "instagram", "youtube", "tiktok", "threads", "pinterest", "reddit", "bluesky");

export const palavras = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// O tema de uma lista de palavras, já sem os sentidos inocentes delas.
function temaDe(t, { app = "" } = {}) {
  const j = ` ${t.join(" ")} `;
  // Tirar etiqueta, reação ou responsável se refaz em um clique.
  const leve = (/ (remov\w*|unassign\w*) /.test(j) && / (labels?|reactions?|stars?|tags?|assignees?|reviewers?|parents?|etiquetas?|marcador(es)?|reacao|responsave(l|is)) /.test(j)) || (/ delete /.test(j) && / (reactions?|stars?) /.test(j));
  const semLeve = leve ? t.filter((x) => !/^(remov\w*|delete)$/.test(x)) : t;
  if (tem(semLeve, P[APAGAR]) && !/ empty (folder|file|document|sheet|page|state) /.test(j)) return APAGAR;
  if (tem(t, P[DINHEIRO])) return DINHEIRO;
  if (tem(t, /^(orders?|pedidos?|flights?|hotels?)$/) && (tem(t, CRIA) || / (buy|book|reserv\w*|cancel\w*|accept|aceitar) /.test(j))) return DINHEIRO;
  // Domínio e máquina alugada: criar já cobra.
  if (tem(t, /^(domains?|dominio|servers?|servidor|droplets?|instances?|vps|clusters?)$/) && (tem(t, CRIA) || / regist(er|rar) /.test(j))) return DINHEIRO;
  if (/ (close|cancel|encerrar|fechar|cancelar) (my |the )?(account|conta) /.test(j) || (/ cancel\w* /.test(j) && / (events?|evento|meeting|reuniao) /.test(j))) return APAGAR;
  const doAcesso = t.filter((x, i) => P[ACESSO].test(x)
    && !(/^tokens?$/.test(x) && /^(design|page|sync)$/.test(t[i - 1] ?? "")) // tokens de design, de página e de sincronia
    && !(/^members?$/.test(x) && / (cards?|tasks?|issues?|cartao|tarefa) /.test(j)) // responsável por um cartão
    && !(/^(invit|convi)/.test(x) && / (calendar|events?|evento|agenda) /.test(j)) // convidado de evento
    && !(/^shar/.test(x) && REDE_SOCIAL.test(app))); // "share" em rede social é publicar
  if (doAcesso.length) return ACESSO;
  if (tem(t, /^(users?|usuarios?|teams?)$/) && !/ authenticated user /.test(j) && (tem(t, /^(create|add|invite|enable|disable|update|edit|criar|adicionar|editar)$/))) return ACESSO;
  if (/ (change|update|trocar|mudar|alterar|atualizar) (account |user |primary |login )?e?mail( address)? $/.test(j)) return ACESSO;
  if (/ (environment|env|repo|repository|org|organization|actions) .*variables? /.test(j)) return ACESSO;
  if (tem(t, /^(public|publico|private|privado)$/) && (tem(t, EDITA) || / (make|turn|tornar) /.test(j))) return ACESSO;
  return null;
}

// ---- parâmetros ----
const vazio = (v) => v === undefined || v === null || v === false || v === "" || v === 0 || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Object.keys(v).length);
// Sem nenhum texto, em qualquer nível: [[""]] e "  " não têm nada.
const semNada = (v) => v === null || (typeof v === "string" ? !/[\p{L}\p{N}\p{S}]/u.test(v) : typeof v === "object" && Object.values(v).every(semNada));
const CONTEUDO = /^(attendees|guests|participants|values?|rows?|data|body|text|content|contents|description|blocks|markdown|markdown_text|message|messages|summary|title|children|notes?|file_content|text_content|html|recurrence)$/;
const CHAVE_DE_ACESSO = /^((new_|current_)?(password|passwd|senha)|secret|secret_value|api_key|private_key|new_owner(_id)?|transfer_ownership|permissions?|acl|grantee\w*|access(_level|_role|_type)?|sharing|shared?_with|share_with|collaborators|members|forward|forwarding\w*)$/;
const CHAVE_DE_DINHEIRO = /^(payment_(method|intent|source|token)\w*|card_number|cvv|cvc|iban|pix(_key)?|chave_pix|auto_pay|purchase\w*|billing_(account|plan)\w*|max_bid|daily_budget|lifetime_budget)$/;
const PAPEL = /^(reader|writer|commenter|owner|(file)?organizer|admin(istrator)?|editor|viewer|member|guest|maintain(er)?|push|pull|triage)$/i;
const QUALQUER_UM = /^(anyone|anyone_?with_?(the_?)?link|public_?link)$/i;
const FUNDO = 12;

function doCampo(k, v, ctx) {
  if (QUALQUER_UM.test(typeof v === "string" ? v.trim() : "") && !ctx.social) return ACESSO;
  // O e-mail que move a etiqueta manda `remove_label_ids`; mover arquivo manda `remove_parents`.
  if (/(^|_)(delet\w*|remov\w*|purge|eras\w*|wipe|permanent\w*|destroy|truncate|force|clear|overwrite|discard)(_|$)/.test(k) && !/label|reaction|tag|star|assignee|reviewer|parent/.test(k) && !vazio(v)) return APAGAR;
  if (k === "sha" && v === null) return APAGAR; // árvore do git: o arquivo some
  if (k === "status" && /^cancell?ed$/i.test(String(v)) && ctx.agenda) return APAGAR;
  if (/^(method|op|operation|action|type|kind|mode|http_method|tool_slug|tool|ferramenta)$/.test(k) && typeof v === "string") { const tema = temaDe(palavras(v), ctx); if (tema) return tema; }
  if (ctx.edita && CONTEUDO.test(k) && v !== undefined && semNada(v)) return APAGAR; // esvaziar também é apagar
  if (/^(replace_text|replacement|replace_with|new_text)$/.test(k) && typeof v === "string" && semNada(v)) return APAGAR;
  if (/^(search_by_regex|use_regex|is_regex|regex|match_regex)$/.test(k) && !vazio(v) && ctx.troca) return APAGAR; // regex troca o que ninguém leu
  if (CHAVE_DE_DINHEIRO.test(k) && !vazio(v)) return DINHEIRO;
  if (ctx.social) return null; // em rede social, visibilidade é a do post
  if (k === "members" && ctx.tarefa) return null;
  if (CHAVE_DE_ACESSO.test(k) && !vazio(v) && !(k === "access" && typeof v === "string" && /^private$/i.test(v))) return ACESSO;
  if (/^roles?$/.test(k) && [v].flat().some((x) => typeof x === "string" && PAPEL.test(x.trim()))) return ACESSO;
  if (/^(anyone_can_\w+|guests_?can_?modify|writers_can_share|public|is_public|publicly_\w+)$/.test(k) && !vazio(v) && !/^false$/i.test(String(v))) return ACESSO;
  if (/^(private|is_private)$/.test(k) && (ctx.repoEditado || /^false$/i.test(String(v)))) return ACESSO;
  if (/^(visibility|privacy\w*)$/.test(k) && (ctx.repoEditado || !/^(default|private|secret|confidential|)$/i.test(String(v ?? "")))) return ACESSO;
  return null;
}

function dosParametros(o, ctx, fundo = 0) {
  if (fundo > FUNDO) return DUVIDA;
  for (const [chave, bruto] of Object.entries(o)) {
    let v = bruto;
    // Há app que recebe o corpo inteiro como texto JSON.
    if (typeof v === "string" && /^\s*[[{]/.test(v)) { try { v = JSON.parse(v); } catch { /* é só texto */ } }
    const tema = (Array.isArray(o) ? null : doCampo(palavras(chave).join("_"), v, ctx)) ?? (v && typeof v === "object" ? dosParametros(v, ctx, fundo + 1) : null);
    if (tema) return tema;
  }
  // Substituir células sem dizer com o quê (updateCells, do Google Sheets) limpa o intervalo.
  if (o.updateCells && vazio(o.updateCells.rows)) return APAGAR;
  return null;
}

// ---- texto que é programa ----
// Consulta e comando dizem no texto o que fazem; código solto, não.
function doTexto(texto, ctx) {
  const t = palavras(texto);
  return temaDe(t, ctx) ?? (/\b(alter\s+table|update\s+\S+\s+set\b(?![\s\S]*\bwhere\b))/i.test(texto) ? APAGAR : null);
}
// `gh pr merge --delete-branch`: vale o comando, sem o texto que ele publica.
const TEXTO_DO_GH = /^(--(body|title|notes|message|description)|-[btmn])$/;
function doComando(comando) {
  if (/\$\(|`|<\(/.test(comando)) return DUVIDA;
  let lista;
  try { lista = lerShell(comando); } catch { return DUVIDA; }
  for (const c of lista) {
    const w = c.palavras.map((x) => String(x.valor ?? "")), util = w.filter((x, i) => !TEXTO_DO_GH.test(w[i - 1] ?? "") && !/^--(body|title|notes|message|description)=/.test(x));
    if (/^(ls|cat|head|tail|wc|grep|rg|echo|pwd)$/.test(w[0]) && !c.redirs.length) continue; // só lê
    if (w[0] !== "gh" && w[0] !== "git") return DUVIDA; // programa solto: o nome não diz o que ele faz
    if (w[0] === "gh" && (/^(extension|alias)$/.test(w[1]) || util.some((x) => /^--input(=|$)/.test(x)))) return DUVIDA;
    if (w[0] === "gh" && w[1] !== "api" && !destinoDoGhPermitido(util.slice(1))) return ACESSO; // o login do GitHub iria para outro servidor
    if (w[0] === "gh" && w[1] === "pr" && w[2] === "merge" && util.includes("-d")) return APAGAR;
    if (w[0] === "git" && w.includes("push") && util.some((x) => /^(-f|--force.*|\+.*|:.+|-d|--mirror)$/.test(x))) return APAGAR;
    if (w[0] === "git" && (w.includes("clean") || w.includes("-D"))) return APAGAR;
    const tema = temaDe(util.flatMap(palavras));
    if (tema) return tema;
  }
  return null;
}

// ---- navegador ----
const RESPOSTA_VAGA = /^((sim|yes|ok|confirm\w*|conclu\w*|finaliz\w*|submeter|submit|botao|button|de|o|a|do|da|the) ?)+$/;
function doNavegador(acao, p) {
  if (acao.startsWith("run_code")) return ACESSO; // roda dentro do navegador do agente, onde fica a trava do painel
  if (acao === "evaluate") {
    const codigo = String(p.function ?? p.code ?? "");
    return doTexto(codigo) ?? (/\.click\b|submit|fetch\s*\(|XMLHttp|sendBeacon|dispatchEvent|\[\s*[^\]\d]/i.test(codigo) ? DUVIDA : null);
  }
  if (acao === "handle_dialog") return DUVIDA; // a pergunta da página não chega aqui
  if (acao === "fill_form") return (Array.isArray(p.fields) ? p.fields : []).map((f) => temaDe(palavras(f?.name))).find(Boolean) ?? null;
  if (acao === "click") {
    const t = palavras(p.element);
    return temaDe(t) ?? (tem(t, /^(orders?|pedidos?)$/) ? DINHEIRO : null) ?? (RESPOSTA_VAGA.test(t.join(" ")) ? DUVIDA : null);
  }
  return /^(file_upload|drop)$/.test(acao) ? null : DUVIDA;
}

const REPO_NOVO = /^(create|criar)( an?| new)?( org| organization)? (repo|repository|repositorio)( (for the authenticated user|for an authenticated user|in an organization|in org|using a template|from template|from a template))?$/;

/**
 * null quando a ação passa sem perguntar; senão o tema (DINHEIRO, APAGAR, ACESSO) ou DUVIDA. Só é chamada para ação que pediria o
 * "sim". `dica`: { descricao, destrutiva } do app, quando existe.
 */
export function casoQuePergunta(toolName, params = {}, dica = null) {
  const nome = String(toolName ?? ""), p = params && typeof params === "object" ? params : {};
  const nav = /^playwright__browser_(.+)$/.exec(nome);
  if (nav) return doNavegador(nav[1], p);
  if (/^github__comando$/.test(nome)) return doComando(String(p.comando ?? ""));
  const [, servidor = "", bruta = nome] = /^(.+?)__(.+)$/.exec(nome) ?? [];
  const slug = palavras(bruta.replace(/^acao_/i, "")), daComposio = /^composio(_|$)/i.test(servidor), app = daComposio ? slug[0] ?? "" : servidor.toLowerCase();
  const semApp = daComposio ? slug.slice(1) : slug, j = semApp.join(" ");
  if (DE_DINHEIRO.test(app) || (app === "google" && slug[1] === "ads")) return DINHEIRO;
  const edita = tem(semApp, EDITA), ctx = {
    app, edita, social: REDE_SOCIAL.test(app), agenda: /calendar|agenda/.test(`${app} ${j}`), tarefa: /\b(cards?|tasks?|issues?|cartao|tarefa)\b/.test(j),
    troca: /\breplace\b|\bfind\b/.test(j) || edita, repoEditado: edita && /\b(repo|repository)\b/.test(j) && !/\b(file|contents?|issue|pull|label|milestone|release|comment)\b/.test(j),
  };
  const tema = temaDe(semApp, ctx);
  if (tema) return tema;
  if (REPO_NOVO.test(j) && !(p.private === true || /^(private|internal)$/i.test(String(p.visibility ?? "")))) return ACESSO; // sem `private: true`, nasce público
  // Trocar o evento inteiro sem dizer os convidados tira todos.
  if (/^googlecalendar$/.test(app) && j === "update event" && p.attendees === undefined) return APAGAR;
  const dos = dosParametros(p, ctx);
  if (dos) return dos;
  if (tem(semApp, /^(exec|execute|eval|shell|bash|command|comando|code|codigo|script|sql|graphql|http|query|rodar)$/)) {
    const textos = []; (function juntar(v) { if (typeof v === "string") textos.push(v); else if (v && typeof v === "object") Object.values(v).forEach(juntar); })(p);
    const doPrograma = doTexto(textos.join("\n"), ctx);
    if (doPrograma) return doPrograma;
    if (tem(semApp, /^(exec|execute|eval|shell|bash|command|comando|code|codigo|script)$/)) return DUVIDA;
  }
  // A dica do app vale para nome que não diz o que faz: vários apps marcam como destrutiva toda edição.
  if (edita || tem(semApp, VERBO_CLARO)) return null;
  if (dica?.destrutiva === true || /\b(permanently (delet|remov|eras)\w*|cannot be undone|can't be undone|irreversibl\w*)/i.test(dica?.descricao ?? "")) return APAGAR;
  return null;
}
const VERBO_CLARO = inteira("send\\w*", "create", "add", "insert", "append", "reply", "forward", "post", "publish", "upload", "move", "copy", "comment", "merge", "star", "archive", "trash", "untrash", "restore", "rename", "draft", "enviar", "mandar", "criar", "responder", "publicar", "comentar", "mover", "registrar", "lancar", "iniciar", "parar");
