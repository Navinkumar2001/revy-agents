// O que o agente que age sozinho ainda pergunta (decisão do dono, 23 dez 2026): gastar dinheiro, apagar de vez e mudar senha ou
// acesso. Nota fiscal conta como dinheiro, e DNS, como acesso. Vale para qualquer ferramenta: Composio, login direto, MCP do workspace, navegador, script e comando de rotina.
//
// Não há lista de ferramentas. A resposta sai do nome, dos parâmetros em qualquer nível e da dica do próprio app (dicas.mjs).
// Palavra de um dos três temas pede, mesmo sem certeza; nome sem nenhuma passa. A exceção é o comando de rotina, que só passa por
// lista (tres-casos-comando.mjs). Contra texto malicioso isto não protege: quem liga aceita o risco, e a tela diz. O que protege é
// o "Pergunta antes", que é o padrão.
import { doComando } from "./tres-casos-comando.mjs";
import { ACESSO, APAGAR, CRIA, DINHEIRO, DUVIDA, EDITA, REDE_SOCIAL, appDeDinheiro, dnsOuNota, inteira, palavras, palavrasDoNome, soLe, tem, temaDe } from "./tres-casos-palavras.mjs";

export { ACESSO, APAGAR, DINHEIRO, DUVIDA, palavras };

// ---- parâmetros ----
const vazio = (v) => v === undefined || v === null || v === false || v === "" || v === 0 || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Object.keys(v).length);
// Sem nenhum texto, em qualquer nível: [[""]] e "  " não têm nada.
const semNada = (v) => v === null || (typeof v === "string" ? !/[\p{L}\p{N}\p{S}]/u.test(v) : typeof v === "object" && Object.values(v).every(semNada));
const CONTEUDO = /^((new|updated)_)?(attendees|guests|participants|values?|rows?|data|body|text|content|contents|description|blocks|markdown|markdown_text|message|messages|summary|title|children|notes?|file_content|text_content|html|recurrence)$/;
const CHAVE_DE_ACESSO = /^((new_|current_)?(password|passwd|senha)|secret|secret_value|api_?key|private_key|new_owner(_id)?|transfer_ownership|permissions?|acl|grantee\w*|access(_level|_role|_type)?|sharing|shared?_with|share_with|collaborators|members)$/;
// Regra de e-mail que encaminha: `forwardTo`, `action_forward`, `redirectTo`. `redirect_url` é endereço de página.
const ENCAMINHA = /(^|_)(forward|forwarding|redirect|encaminhar)(_(to|para|address(es)?|emails?|recipients?|as_attachment_to))?$/;
const CHAVE_DE_DINHEIRO = /^(payment_(method|intent|source|token)\w*|card_number|cvv|cvc|iban|pix(_key)?|chave_pix|auto_pay|purchase\w*|billing_(account|plan)\w*|max_bid|daily_budget|lifetime_budget)$/;
const PAPEL = /^(reader|writer|commenter|owner|(file)?organizer|admin(istrator)?|editor|viewer|member|guest|maintain(er)?|push|pull|triage)$/i;
const QUALQUER_UM = /^(anyone|anyone_?with_?(the_?)?link|public_?link)$/i;
const CODIGO = /^(code_to_\w+|(source|python|js|javascript|shell|sql)_code|script|python|javascript|js|bash|shell|command|cmd|snippet|program)$/;
// O registro de DNS diz o tipo no parâmetro. `A` e `TXT` querem dizer outra coisa fora dele: só com `ttl`, `proxied` ou um nome de domínio.
const TIPO_DE_DNS = /^(MX|CNAME|NS|SRV|CAA|AAAA|SOA|PTR)$/i, CHAVE_DE_DNS = /^(name_?servers?|dns(_\w+)?|(mx|txt|cname|ns)_records?|cname|custom_domains?|domain_alias(es)?)$/;
function registroDeDns(o) {
  const de = (re) => Object.entries(o).find(([k, v]) => re.test(k) && typeof v === "string")?.[1].trim() ?? "", ha = (re) => Object.keys(o).some((k) => re.test(k));
  const doRegistro = de(/^(record|rr|registro|tipo)_?(type|tipo|registro)$/i), tipo = de(/^(type|tipo)$/i), curto = /^(A|TXT)$/i;
  if (TIPO_DE_DNS.test(doRegistro) || curto.test(doRegistro)) return ACESSO;
  if (TIPO_DE_DNS.test(tipo) && ha(/^(name|host|content|value|data|ttl|priority|target)$/i)) return ACESSO;
  if (curto.test(tipo) && (ha(/^(ttl|proxied)$/i) || (/^@$|^[\w*-]+(\.[\w-]+)+\.?$/.test(de(/^(name|host)$/i)) && ha(/^(content|value|data)$/i)))) return ACESSO;
  // O pedido HTTP escrito em partes: o método e o caminho.
  const metodo = de(/^(http_?)?method$/i), caminho = de(/^(path|url|uri|endpoint|route)$/i).slice(0, 2000);
  return metodo && caminho && !/^(get|head)$/i.test(metodo) ? dnsOuNota([...palavras(metodo), ...palavras(caminho)]) : null;
}
const FUNDO = 12;

function doCampo(k, v, ctx) {
  const texto = typeof v === "string" ? v.trim() : null;
  if (QUALQUER_UM.test(texto ?? "") && !ctx.social) return ACESSO;
  // O e-mail que move a etiqueta manda `remove_label_ids`; mover arquivo manda `remove_parents`.
  if (/(^|_)(delet\w*|remov\w*|purge|eras\w*|wipe|permanent\w*|destroy|truncate|force|clear|overwrite|discard)(_|$)/.test(k) && !/label|reaction|tag|star|assignee|reviewer|parent/.test(k) && !vazio(v)) return APAGAR;
  if (k === "sha" && v === null) return APAGAR; // árvore do git: o arquivo some
  if (k === "status" && /^cancell?ed$/i.test(texto ?? "") && ctx.agenda) return APAGAR;
  if (texto && /^DELETE\s+\//i.test(texto)) return APAGAR; // pedido HTTP escrito como texto
  if (/^((request|http|operation|change)_)?(method|op|operation|action|type|kind|mode)$|^(tool_slug|tool|ferramenta)$/.test(k) && texto) { const tema = temaDe(palavrasDoNome(texto), ctx); if (tema) return tema; }
  if (/^(operations|actions|commands|steps)$/.test(k) && Array.isArray(v)) { const tema = v.filter((x) => typeof x === "string").map((x) => temaDe(palavrasDoNome(x), ctx)).find(Boolean); if (tema) return tema; }
  // Pedido em lote com o nome da ação na chave: `addProtectedRange: {…}`.
  if (v && typeof v === "object" && !Array.isArray(v) && /^(add|create|update|delete|remove|set|insert|grant|revoke)_/.test(k)) { const tema = temaDe(k.split("_"), ctx); if (tema) return tema; }
  if (ctx.edita && (CONTEUDO.test(k) || (k === "fields" && v && typeof v === "object")) && v !== undefined && semNada(v)) return APAGAR; // esvaziar também é apagar
  if (ctx.edita && k === "properties" && v && typeof v === "object" && Object.values(v).includes(null)) return APAGAR; // coluna com null some
  if (/^(replace|replace_text|replacement|replace_with|new_text)$/.test(k) && texto !== null && semNada(v)) return APAGAR;
  if (/^(search_by_regex|use_regex|is_regex|regex|match_regex)$/.test(k) && !vazio(v) && ctx.troca) return APAGAR; // regex troca o que ninguém leu
  if (CHAVE_DE_DINHEIRO.test(k) && !vazio(v)) return DINHEIRO;
  if (CHAVE_DE_DNS.test(k) && !vazio(v)) return ACESSO;
  if (texto && ctx.cria && /^(tipo|type|modelo|model|kind|(document|tipo)_\w+)$/.test(k) && dnsOuNota(palavrasDoNome(texto)) === DINHEIRO) return DINHEIRO;
  if (texto && (CODIGO.test(k) || (k === "code" && /[\s(=;]/.test(texto)))) return doTexto(texto, ctx) ?? DUVIDA;
  if (ctx.social) return null; // em rede social, visibilidade é a do post
  if (k === "members" && ctx.tarefa) return null;
  if ((CHAVE_DE_ACESSO.test(k) || (ENCAMINHA.test(k) && !ctx.encaminha)) && !vazio(v) && !(k === "access" && /^private$/i.test(texto ?? ""))) return ACESSO;
  if (/^((link|share|sharing)_)?(scope|audience)$/.test(k) && /^(anonymous|anyone|public|everyone)$/i.test(texto ?? "")) return ACESSO;
  if (/_permissions?$/.test(k) && v === false) return ACESSO; // `copyRequiresWriterPermission: false`
  if (/^roles?$/.test(k) && [v].flat().some((x) => typeof x === "string" && PAPEL.test(x.trim()))) return ACESSO;
  if (/^(anyone_can_\w+|guests_?can_?modify|writers_can_share|public|is_public|publicly_\w+)$/.test(k) && !vazio(v) && !/^false$/i.test(String(v))) return ACESSO;
  if (/^(private|is_private)$/.test(k) && (ctx.repoEditado || /^false$/i.test(String(v)))) return ACESSO;
  if (/^(\w+_)?visibility$|^privacy\w*$/.test(k) && (ctx.repoEditado || !/^(default|private|secret|confidential|)$/i.test(String(v ?? "")))) return ACESSO;
  return null;
}

function dosParametros(o, ctx, fundo = 0) {
  if (fundo > FUNDO) return DUVIDA;
  for (const [chave, bruto] of Object.entries(o)) {
    let v = bruto;
    // Há app que recebe o corpo inteiro como texto JSON.
    if (typeof v === "string" && /^\s*[[{]/.test(v)) { try { v = JSON.parse(v); } catch { /* é só texto */ } }
    const tema = (Array.isArray(o) ? null : doCampo(palavrasDoNome(chave).join("_"), v, ctx)) ?? (v && typeof v === "object" ? dosParametros(v, ctx, fundo + 1) : null);
    if (tema) return tema;
  }
  const registro = Array.isArray(o) ? null : registroDeDns(o);
  if (registro) return registro;
  // Trocar células sem dizer com o quê (updateCells e repeatCell, do Google Sheets) limpa o intervalo.
  if (o.updateCells && vazio(o.updateCells.rows)) return APAGAR;
  if (o.repeatCell && vazio(o.repeatCell.cell) && /\*|userEnteredValue/.test(String(o.repeatCell.fields ?? ""))) return APAGAR;
  return null;
}

// ---- texto que é programa ----
// Consulta e comando dizem no texto o que fazem; código solto, não.
function doTexto(texto, ctx) {
  const t = palavras(texto), onde = t.lastIndexOf("where");
  if (t.some((x, i) => (x === "alter" && t[i + 1] === "table") || (x === "update" && i > onde && t.slice(i + 2, i + 6).includes("set")))) return APAGAR; // `update` sem `where`
  return temaDe(t, ctx);
}

// ---- navegador ----
const VAGA = inteira("emitir", "sim", "yes", "ok", "confirm\\w*", "conclu\\w*", "finaliz\\w*", "submeter", "submit"), LIGA = inteira("botao", "button", "de", "o", "a", "do", "da", "the");
const NAO_AGE = /^(navigate|navigate_back|navigate_forward|reload|snapshot|find|take_screenshot|hover|press_key|wait_for|tabs|close|resize|console_messages|network_requests?|file_upload|drop)$/;
// O turno que só lê (ops/agente/delegacao.mjs, turnoSoLe) pergunta por toda ação na página, não só nos três casos. Lista fechada: o que
// o Playwright MCP ganhar numa versão nova pergunta. Endereço que não é de página (`javascript:`, `data:`) age: roda código. `javascript:1/x` parece `servidor:porta`: antes da porta, só localhost ou nome com ponto.
const SO_OLHA = /^(navigate|navigate_back|navigate_forward|reload|snapshot|find|take_screenshot|hover|wait_for|tabs|close|resize|console_messages|network_requests?)$/;
const DE_PAGINA = (url) => { const u = String(url).replace(/[\p{Cc}\s]/gu, ""); return /^(https?:\/\/|about:blank$|(localhost|[\w-]+(\.[\w-]+)+):\d+(\/|$))/i.test(u) || !/^[a-z][a-z0-9+.-]*:/i.test(u); };
export function navegadorAge(toolName, params = {}) {
  const acao = /^playwright__browser_(.+)$/s.exec(String(toolName ?? ""))?.[1], p = params && typeof params === "object" ? params : {};
  if (!acao) return false;
  if (acao === "handle_dialog") return p.accept !== false;
  return !SO_OLHA.test(acao) || (p.url !== undefined && !DE_PAGINA(p.url));
}
// No clique, três coisas que só parecem do tema: ver ou baixar a fatura, o menu de pedidos, e tirar o filtro ou a busca da tela.
const VE = inteira("ver", "view", "mostrar", "show", "visualizar", "exibir", "consultar"), BAIXA = inteira("baixar", "download"), LIGACAO = inteira("botao", "button", "link", "aba", "tab", "menu", "de", "do", "da", "o", "a", "os", "as", "the", "todos", "todas", "all", "meus", "minhas", "my");
const CONTA = inteira("faturas?", "invoices?", "boletos?"), CONTA_OU_PEDIDO = inteira("faturas?", "invoices?", "boletos?", "pedidos?", "orders?", "pagamentos?", "payments?"), NO_MENU = inteira("pedidos", "orders", "faturas", "invoices");
const MENU_DE_DOIS = /^(dns|(registros|configuracoes|zona) dns|dns (records?|settings|zones?)|notas? fisca(l|is)|nfs? ?e|nfse)$/; // `de` já saiu
const TIRA = inteira("remover", "remove", "limpar", "clear"), DA_TELA = inteira("filtros?", "filters?", "busca", "pesquisa", "search");
function soParece(element) {
  const t = palavras(element).filter((x) => !LIGACAO.test(x)), [um, ...resto] = t, todas = (re) => resto.length > 0 && resto.every((x) => re.test(x));
  return (t.length === 1 && NO_MENU.test(um)) || MENU_DE_DOIS.test(t.join(" ")) || (t.length > 1 && ((VE.test(um) && todas(CONTA_OU_PEDIDO)) || (BAIXA.test(um) && todas(CONTA)) || (TIRA.test(um) && todas(DA_TELA))));
}
const doElemento = (p, campo = false) => { const t = palavras(p.element); return temaDe(t, { campo }) ?? (tem(t, /^(orders?|pedidos?)$/) || / (numero|number) (do |of )?(cartao|card) | (credit card|cartao de credito|card number|cvv|cvc) /.test(` ${t.join(" ")} `) ? DINHEIRO : null); };
function doNavegador(acao, p) {
  if (p.url !== undefined && !DE_PAGINA(p.url)) return DUVIDA; // `javascript:` roda código na página
  if (acao.startsWith("run_code")) return ACESSO; // roda dentro do navegador do agente, onde fica a trava do painel
  if (acao === "evaluate") {
    const codigo = String(p.function ?? p.code ?? "");
    return doTexto(codigo) ?? (/\.click\b|submit|fetch\s*\(|XMLHttp|sendBeacon|dispatchEvent|\[\s*(?!\.\.\.)[^\]\d\s]/i.test(codigo) ? DUVIDA : null);
  }
  if (acao === "handle_dialog") return DUVIDA; // a pergunta da página não chega aqui
  if (acao === "fill_form") return (Array.isArray(p.fields) ? p.fields : []).map((f) => doElemento({ element: f?.name }, true)).find(Boolean) ?? null;
  if (acao === "click") {
    if (soParece(p.element)) return null;
    const t = palavras(p.element);
    return doElemento(p) ?? (tem(t, VAGA) && t.every((x) => VAGA.test(x) || LIGA.test(x)) ? DUVIDA : null);
  }
  if (/^(type|select_option|check|uncheck)$/.test(acao)) return doElemento(p, true);
  return NAO_AGE.test(acao) ? null : DUVIDA;
}

const REPO_NOVO = /^(create|criar)( an?| new)?( org| organization)? (repo|repository|repositorio)( (for the authenticated user|for an authenticated user|in an organization|in org|using a template|from template|from a template))?$/;
const partesDe = (nome) => { const [, servidor = "", bruta = nome] = /^(.+?)__(.+)$/s.exec(nome) ?? []; return { servidor, bruta }; };

/**
 * null quando a ação passa sem perguntar; senão o tema (DINHEIRO, APAGAR, ACESSO) ou DUVIDA. `dica`: { nome, descricao, destrutiva }
 * do app, quando existe; `nome` é o da ferramenta com as maiúsculas, que o gateway tira. `trabalho`: a pasta da rotina de evento.
 */
export function casoQuePergunta(toolName, params = {}, dica = null, trabalho = null) {
  const nome = String(toolName ?? ""), p = params && typeof params === "object" ? params : {};
  if (nome.length > 1000) return DUVIDA;
  const nav = /^playwright__browser_(.+)$/s.exec(nome);
  if (nav) return doNavegador(nav[1], p);
  if (nome === "github__comando") return doComando(String(p.comando ?? ""), trabalho);
  const { servidor, bruta } = partesDe(nome), daComposio = /^composio(_|$)/i.test(servidor);
  const slug = palavrasDoNome(dica?.nome ?? bruta.replace(/^acao_/i, "")), app = daComposio ? slug[0] ?? "" : servidor.toLowerCase();
  const semApp = daComposio ? slug.slice(1) : slug, j = semApp.join(" ");
  if (appDeDinheiro(daComposio ? slug.slice(0, 1) : palavras(servidor)) || (daComposio && appDeDinheiro([slug.slice(0, 2).join("")]))) return DINHEIRO;
  const edita = tem(semApp, EDITA), ctx = {
    app, edita, cria: tem(semApp, CRIA) || tem(semApp, /^(emit\w*|gerar|generate|issue)$/), social: REDE_SOCIAL.test(app), agenda: /calendar|agenda/.test(`${app} ${j}`), tarefa: /\b(cards?|tasks?|issues?|cartao|tarefa)\b/.test(j), encaminha: / (forward|encaminhar) (a |the )?(message|email|mail|thread|mensagem) /.test(` ${j} `),
    troca: /\breplace\b|\bfind\b/.test(j) || edita, repoEditado: edita && /\b(repo|repository)\b/.test(j) && !/\b(file|contents?|issue|pull|label|milestone|release|comment)\b/.test(j),
  };
  const tema = temaDe(semApp, ctx);
  if (tema) return tema;
  if (REPO_NOVO.test(j) && !(p.private === true || /^(private|internal)$/i.test(String(p.visibility ?? "")))) return ACESSO; // sem `private: true`, nasce público
  // Trocar o evento inteiro sem dizer os convidados tira todos.
  if (app === "googlecalendar" && j === "update event" && p.attendees === undefined) return APAGAR;
  const dos = dosParametros(p, ctx);
  if (dos) return dos;
  if (tem(semApp, /^(exec|execute|eval|evaluate|shell|bash|command|comando|code|codigo|script|workbench|interpreter|sql|graphql|http|query|rodar)$/)) {
    const textos = []; (function juntar(v) { if (typeof v === "string") textos.push(v); else if (v && typeof v === "object") Object.values(v).forEach(juntar); })(p);
    const doPrograma = doTexto(textos.join("\n"), ctx);
    if (doPrograma) return doPrograma;
    if (tem(semApp, /^(exec|execute|eval|evaluate|shell|bash|command|comando|code|codigo|script|workbench|interpreter)$/)) return DUVIDA;
  }
  // A dica do app vale para nome que não diz o que faz: vários apps marcam como destrutiva toda edição.
  if (edita || tem(semApp, VERBO_CLARO)) return null;
  if (dica?.destrutiva === true || /\b(permanently (delet|remov|eras)|cannot be undone|can't be undone|irreversibl)/i.test(dica?.descricao ?? "")) return APAGAR;
  return null;
}
const VERBO_CLARO = inteira("send\\w*", "create", "add", "insert", "append", "reply", "forward", "post", "publish", "upload", "move", "copy", "comment", "merge", "star", "archive", "trash", "untrash", "restore", "rename", "draft", "enviar", "mandar", "criar", "responder", "publicar", "comentar", "mover", "registrar", "lancar", "iniciar", "parar");

/**
 * O mesmo, para a ferramenta que passa sem cartão (precisaDeSim devolveu null): só o agente ligado pergunta por ela. `pagar_boleto` de
 * um MCP do workspace, o botão "Alterar senha". Nome que só lê, ferramenta do próprio brain e botão sem tema passam. Roda em toda
 * chamada, então `dica` aqui é a função, e só lê o disco quando o nome não basta.
 */
export function casoSemCartao(toolName, params = {}, dica = () => null) {
  const nome = String(toolName ?? "");
  if (/^playwright__browser_/.test(nome)) { const c = casoQuePergunta(nome, params); return c === DUVIDA ? null : c; }
  if (!nome.includes("__") || /^(brain|composio)(_[a-z0-9-]+)?__/i.test(nome)) return null; // na Composio, sem cartão é leitura
  if (nome.length > 1000) return DUVIDA;
  if (soLe(palavrasDoNome(partesDe(nome).bruta))) return null;
  const d = dica(nome);
  return d?.nome && soLe(palavras(d.nome)) ? null : casoQuePergunta(nome, params, d);
}
