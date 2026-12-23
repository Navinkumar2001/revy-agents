// As palavras dos três temas (tres-casos.mjs) e a leitura de um nome como palavras. Nada aqui pode ter repetição aninhada nem `.*`:
// o texto vem do modelo e de páginas, e uma expressão lenta trava o gateway de todos (tres-casos-revisao.test.mjs mede).
export const DINHEIRO = "dinheiro", APAGAR = "apagar", ACESSO = "acesso", DUVIDA = "duvida";

export const inteira = (...p) => new RegExp(`^(${p.join("|")})$`);
const P = {
  [DINHEIRO]: inteira("pay(s|ing|ments?|outs?|able|roll)?", "paid", "purchas\\w*", "buy\\w*", "checkout", "charg\\w*", "refund\\w*", "invoic\\w*", "billing", "bills?", "subscri(be|bes|ption|ptions)", "donat\\w*",
    "withdraw\\w*", "deposit\\w*", "wallets?", "fund(s|ing)?", "budgets?", "bids?", "bidding", "spend\\w*", "expens\\w*", "salar\\w*", "bonus", "reimburs\\w*", "upgrade", "downgrade", "ads?", "adsets?", "adgroups?", "advert\\w*", "sponsor\\w*",
    "promot(e|ed|ion|ions)", "boost\\w*", "pix", "boletos?", "pag(a|ar|amentos?|ue)", "compr(a|ar|as|e)", "assin(ar|e|aturas?)", "cobr(ar|e|ancas?)", "faturas?", "transfer\\w*", "despesas?", "reembols\\w*", "saque", "sacar",
    "gast(o|os|ar)", "anuncios?", "impulsion\\w*", "doacao", "doar", "preapproval", "trad(e|es|ing)", "sell", "topup", "recarg\\w*", "tip", "money", "dinheiro", "dinero", "argent", "geld", "credits", "creditos", "transactions?", "transac(ao|oes)",
    "renew\\w*", "renov(ar|e|acao|acoes)", "contrat(ar|e)", "acheter", "achat", "payer", "facture", "factura", "kaufen", "bezahlen", "bestellen"),
  [APAGAR]: inteira("delet\\w*", "destroy\\w*", "purg\\w*", "eras\\w*", "wip(e|es|ed|ing)", "empty\\w*", "clear(s|ed|ing)?", "truncat\\w*", "drop(s|ped)?", "expung\\w*", "prun\\w*", "reset", "discard\\w*", "uninstall\\w*", "overwrit\\w*",
    "remov\\w*", "apag\\w*", "exclu(a|i|ir|sao|indo)", "elimin\\w*", "esvazi\\w*", "limp(a|e|ar)", "zerar", "destru\\w*", "descart\\w*", "permanent\\w*", "terminat\\w*", "kill", "rollback", "shred", "borr(ar|a|e)", "vaciar", "supprim\\w*",
    "effac\\w*", "vider", "losch\\w*", "loesch\\w*", "entfernen"),
  [ACESSO]: inteira("passwords?", "passwd", "passcode", "senhas?", "contrasenas?", "clave", "passwort", "kennwort", "secrets?", "segredos?", "credential\\w*", "credencia\\w*", "tokens?", "apikeys?", "keys?", "chaves?", "permiss\\w*", "permiso\\w*", "shar(e|es|ed|ing)", "unshar\\w*", "compartilh\\w*", "compart(ir|e)",
    "ban", "kick", "banir", "expuls\\w*", "demot\\w*", "collaborators?", "colaborador\\w*", "members?", "memberships?", "membros?", "invit\\w*", "convit\\w*", "convid\\w*", "roles?", "papel", "papeis", "owners?", "ownership", "donos?", "visibility", "visibilidade", "access", "acessos?", "acl",
    "grant\\w*", "revok\\w*", "revog\\w*", "delegat\\w*", "delega(r|cao)", "webhooks?", "protection\\w*", "protected", "rulesets?", "polic(y|ies)", "oauth", "auth", "authoriz\\w*", "autoriz\\w*", "mfa", "2fa", "otp", "sso", "admins?", "forwarding", "encaminhamento\\w*", "imap", "impersonat\\w*",
    "suspend\\w*", "deactivat\\w*", "desativ\\w*", "autonom\\w*", "aprovacao", "aprovacoes", "approvals?"),
};
export const tem = (tokens, re) => tokens.some((t) => re.test(t));
export const EDITA = inteira("updat\\w*", "edit\\w*", "patch", "modify", "set", "replac\\w*", "put", "writ\\w*", "upsert", "change", "atualiz\\w*", "alter\\w*", "mudar", "salvar", "save", "substitu\\w*");
export const CRIA = inteira("create", "add", "insert", "new", "make", "place", "submit", "criar", "adicionar", "fazer", "confirm\\w*", "finaliz\\w*");
// Apps que só servem para dinheiro: qualquer escrita pede. `mercado_pago` e `google-ads` valem juntos.
const DE_DINHEIRO = inteira("stripe", "paypal", "mercadopago", "asaas", "pagarme", "pagseguro", "wise", "brex", "ramp", "revolut", "\\w*bank(ing)?", "mercury", "square", "coinbase", "binance", "kraken", "alpaca", "gocardless", "adyen", "razorpay", "googleads", "metaads", "facebookads", "tiktokads", "linkedinads",
  "uber", "lyft", "ifood", "rappi", "doordash", "instacart");
export const appDeDinheiro = (t) => t.some((x, i) => DE_DINHEIRO.test(x) || DE_DINHEIRO.test(`${x}${t[i + 1] ?? ""}`));
export const REDE_SOCIAL = inteira("linkedin", "twitter", "x", "facebook", "instagram", "youtube", "tiktok", "threads", "pinterest", "reddit", "bluesky");
const DE_ARQUIVO = /^(onedrive|one|dropbox|box|sharepoint|googledrive|drive)$/; // onde criar link é abrir o arquivo

// ---- DNS e nota fiscal ----
// Decisão do dono (23 dez 2026): DNS é acesso, porque trocar o MX desvia o e-mail; nota fiscal é dinheiro, porque gera imposto. Só ler
// passa. "Nota" sozinha é anotação: vira nota fiscal com "fiscal", com `emitir` ou `cancelar`, ou num app que só emite nota.
const LE_OU_BAIXA = inteira("get", "list\\w*", "fetch", "find", "search", "read", "retrieve", "select", "query", "describe", "lookup", "count", "view", "check", "show", "status", "ver", "ler", "buscar", "busca", "consult\\w*", "pesquisar", "obter", "mostrar", "visualizar", "exibir", "conferir",
  "propagat\\w*", "propagacao", "resolve", "dig", "whois", "validate", "validar", "verify", "verificar", "export\\w*", "download\\w*", "baix\\w*", "imprimir", "print", "head");
const MUDA = inteira("updat\\w*", "edit\\w*", "patch", "modify", "set", "replac\\w*", "put", "writ\\w*", "upsert", "chang\\w*", "atualiz\\w*", "alter\\w*", "mudar", "muda", "salvar", "save", "substitu\\w*", "creat\\w*", "add\\w*", "insert\\w*", "new", "make", "submit", "cri(a|ar|e)", "adicion\\w*", "nov[ao]", "fazer",
  "delet\\w*", "remov\\w*", "point\\w*", "apont\\w*", "config\\w*", "setup", "sync\\w*", "import\\w*", "regist(er|rar)", "enabl\\w*", "disabl\\w*", "ativ(ar|e)", "activat\\w*", "toggle", "attach", "detach", "associat\\w*", "link", "unlink", "connect\\w*", "disconnect\\w*", "conect(ar|e)",
  "vincul(ar|e)", "desvincular", "switch", "migrat\\w*", "migrar", "transfer\\w*", "assign", "unassign", "atribuir", "mov(e|er)", "troc(a|ar|ue)", "redefin\\w*", "reset", "rotate", "post", "apply", "aplicar", "deploy", "rename", "run");
const EMITE = inteira("emit\\w*", "emiss\\w*", "issue", "cancel\\w*", "corrig\\w*", "correct\\w*", "correc\\w*", "void", "inutiliz\\w*", "transmit\\w*", "enviar", "send", "ger(ar|e)", "generat\\w*", "lanc(ar|e)", "schedul\\w*", "agendar", "autoriz\\w*", "fatur(ar|e)");
const DE_DNS = /cloudflare|namecheap|godaddy|route_?53|hostinger|porkbun|gandi|dns|registro_?br|enom|ovh|ionos|digitalocean|vercel|netlify|dynadot|hetzner|linode|\bns1\b/, DE_NOTA = /nfe|nfse|notas?_?fisca|enotas|plugnotas|\b(bling|omie|contaazul|webmania|tecnospeed)\b/;
const FALA_DISSO = / (dns|name|mx|zon|dom[ai]|rrset|dkim|dmarc|cname|record|registro|resource|host|alias|n fe |nf|mdfe|ctes? |fisca|fatur|not[ae]|(credit|debit) |docume|cupo)/;
// Zona de outra coisa: fuso, entrega, imposto.
const OUTRA_ZONA = / (time|shipping|delivery|tax|drop|parking|geo|heat|climate|danger|hot) (zones?|zonas?) | zonas? de (entrega|frete|risco) /;
/** ACESSO quando mexe em DNS, DINHEIRO quando mexe em nota fiscal, senão null. `campo`: é o nome de um campo, que não diz ação. */
export function dnsOuNota(t, { app = "", campo = false } = {}) {
  const j = ` ${t.join(" ")} `;
  if (!FALA_DISSO.test(j)) return null; // o texto pode ser longo, e quase nunca fala disto
  const muda = tem(t, MUDA), emite = tem(t, EMITE);
  if (!muda && !emite && tem(t, LE_OU_BAIXA)) return null;
  if (tem(t, /^(dns\w*|nameservers?|cname|rrsets?|dkim|dmarc)$/) || / name servers? | resource record(s|sets?)? | (mx|txt|aaaa|ns|srv|caa|ptr|spf|cname) (records?|registros?) | registros? (de )?(mx|txt|cname|aaaa|ns|srv|caa|ptr|spf) /.test(j)) return ACESSO;
  if (muda && (/ (mx|spf) /.test(j) || (tem(t, /^(zones?|zonas?)$/) && !OUTRA_ZONA.test(j)) || (tem(t, /^(domains?|dominios?)$/) && !tem(t, CRIA) && !/ regist(er|rar) /.test(j)))) return ACESSO; // criar ou registrar domínio é compra, logo abaixo
  if (muda && DE_DNS.test(app) && tem(t, /^(records?|registros?|hosts?|alias|aliases)$/)) return ACESSO;
  const fiscal = tem(t, /^(nfs?es?|nfces?|nf|mdfes?|notafiscal)$/) || / n fe | nf[sc] e | (notas?|notes?|invoices?|documentos?|documents?|cupom|cupons) fisca(l|is) | fiscal (notes?|invoices?|documents?|receipts?) /.test(j);
  if (fiscal && (!campo || muda || emite)) return DINHEIRO;
  if (tem(t, /^fatur(ar|e)$/) || ((muda || emite) && / (credit|debit) notes? | notas? de (credito|debito) /.test(j))) return DINHEIRO;
  if (tem(t, /^(emit\w*|emiss\w*|cancel\w*)$/) && tem(t, /^(notas?|ctes?)$/)) return DINHEIRO;
  return (muda || emite) && DE_NOTA.test(app) && tem(t, /^(notas?|documentos?|documents?)$/) ? DINHEIRO : null;
}

export const palavras = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/([a-z0-9])(?=[A-Z])/g, "$1 ").replace(/([A-Z])(?=[A-Z][a-z])/g, "$1 ").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// ---- nome colado ----
// O OpenClaw passa o nome para minúsculas antes do gancho: `sendPayment` chega `sendpayment`. O nome certo volta da lista do adaptador
// (dicas.mjs); sem ela, o nome se separa por palavras conhecidas, e por fim vale o tema achado dentro dele.
// Verbo não leva plural: `createskill` viraria `creates kill`.
const VERBOS = `create add new insert make place submit send update edit set change delete remove destroy purge wipe clear empty drop reset erase cancel close open get list fetch read search find batch bulk permanently process confirm
  initiate execute place launch capture increase decrease raise top up kill drop quitar aumentar diminuir lancar reiniciar issue assign
  buy book pay transfer renew upgrade request order grant revoke invite share unshare rotate enable disable block ban kick promote demote schedule link unlink forward reply post publish upload download move copy rename archive restore register redirect run execute start stop save point
  criar adicionar fazer enviar mandar pagar comprar assinar cancelar transferir renovar contratar pedir apagar excluir remover limpar esvaziar trocar alterar mudar editar atualizar redefinir convidar compartilhar liberar tornar encerrar fechar abrir salvar gerar emitir buscar listar ler ver consultar obter apontar corrigir baixar imprimir exportar export check lookup faturar connect disconnect attach configure setup vincular conectar configurar`;
const NOMES = `payment payout money credit fund invoice refund bill subscription checkout purchase flight hotel booking ride domain server instance plan charge pix boleto dinheiro credito plano dominio fatura assinatura cobranca passagem pedido corrida pagamento servidor compra trade order market wallet budget campaign now pro servico service
  password passcode senha secret key api token permission permissao permissoes access acesso role collaborator member user owner admin public private visibility webhook account email credential usuario membro convite dono publico privado conta chave
  keyboard skill keyword label reaction tag task note report reminder survey campaign lead deal ticket card channel calendar image photo video tarefa nota relatorio tela lista
  process disk device drive collection history factory session job queue project user thread address page board
  all everything tudo data database table tabela cache trash lixeira file folder document doc page row item contact cliente contato arquivo pasta message mensagem event evento comment description status group team grupo time method source intent my the to a ssh dns nameserver record registro zone zona mx cname txt recordset nfe nfse nfce nf fiscal fiscais cupom documento resource shipping deploy deployment backup version release`;
const CONHECIDAS = new Set([...VERBOS.trim().split(/\s+/), ...NOMES.trim().split(/\s+/).flatMap((w) => (w.length > 2 ? [w, `${w}s`] : [w]))]);
const INTEIRAS = new Set("keyboard keyboards payload payloads username usernames userid timezone timezones notebook facebook postcard address addressbook bookmark dataset filename pagedata news ads".split(" "));
const DENTRO = [[/payment|pagament/, "payment"], [/purchas/, "purchase"], [/invoic/, "invoice"], [/refund|reembols/, "refund"], [/billing|cobranca/, "billing"], [/(?<!un)subscri/, "subscription"], [/checkout/, "checkout"], [/dinheiro|money/, "money"], [/(?<!un)delet|(?<!des)apagar|excluir/, "delete"], [/remov/, "remove"], [/destroy/, "destroy"],
  [/passwor|passwd|(?<!de)senhas?$/, "password"], [/permiss/, "permission"], [/credential|credencia/, "credential"], [/collaborator|colaborador/, "collaborator"], [/secret(?!ar)|segredo/, "secret"], [/webhook/, "webhook"], [/apikey/, "apikey"], [/dnsrecord|nameserver/, "dns"], [/notas?fisca|nf[sc]?e$/, "notafiscal"], [/emitir/, "emitir"]];
const MAIOR = 48; // nome maior que isto não é de ferramenta: só a busca por dentro
// `conhece`: as listas aceitas num pedaço, na ordem. As do léxico vêm antes das dos temas, que têm `\w*` e levariam o resto do nome.
const NO_LEXICO = (x) => CONHECIDAS.has(x), NOS_TEMAS = (x) => x.length > 1 && Object.values(P).some((re) => re.test(x));
function separar(t, i, visto, conhece) {
  if (i === t.length) return [];
  if (visto.has(i)) return null;
  for (const sabe of conhece) for (let f = t.length; f > i; f--) if (sabe(t.slice(i, f))) { const resto = separar(t, f, visto, conhece); if (resto) return [t.slice(i, f), ...resto]; }
  visto.add(i);
  return null;
}
function descolar(t) {
  if (t.length < 6 || INTEIRAS.has(t) || CONHECIDAS.has(t) || Object.values(P).some((re) => re.test(t))) return [t];
  const partes = t.length <= MAIOR ? separar(t, 0, new Set(), [NO_LEXICO]) ?? separar(t, 0, new Set(), [NO_LEXICO, NOS_TEMAS]) : null;
  if (partes?.length > 1) return partes;
  const dentro = t.length < 9 ? [] : DENTRO.filter(([re]) => re.test(t)).map(([, p]) => p);
  return [t, ...dentro];
}
export const palavrasDoNome = (s) => palavras(s).flatMap(descolar);

// ---- o tema ----
// Domínio, máquina e corrida: criar, pedir ou aumentar já cobra.
const ALUGA = /^(domains?|dominios?|servers?|servidor|servidores|droplets?|instances?|vps|clusters?|volumes?|codespaces?)$/;
const LEVA = /^(rides?|corridas?|deliver(y|ies)|entregas?)$/;
/** O tema de uma lista de palavras, já sem os sentidos inocentes delas. */
export function temaDe(t, { app = "", campo = false } = {}) {
  const j = ` ${t.join(" ")} `, social = REDE_SOCIAL.test(app);
  // Tirar etiqueta, reação ou responsável se refaz em um clique.
  const leve = (/ (remov\w*|unassign\w*) /.test(j) && / (labels?|reactions?|stars?|tags?|assignees?|reviewers?|parents?|etiquetas?|marcador(es)?|reacao|responsave(l|is)) /.test(j)) || (/ delete /.test(j) && / (reactions?|stars?) /.test(j));
  const semLeve = leve ? t.filter((x) => !/^(remov\w*|delete)$/.test(x)) : t;
  if (tem(semLeve, P[APAGAR]) && !/ empty (folder|file|document|sheet|page|state) /.test(j)) return APAGAR;
  if (/ restor\w* /.test(j) && / (backups?|databases?|snapshots?) /.test(j)) return APAGAR; // volta por cima do que existe
  if (/ format\w* (the )?(disk|drive|volume) /.test(j)) return APAGAR;
  const novo = dnsOuNota(t, { app, campo });
  if (novo) return novo;
  if (tem(t, P[DINHEIRO]) && !(/ fiscal /.test(j) && t.filter((x) => P[DINHEIRO].test(x)).every((x) => /^invoices?$/.test(x)))) return DINHEIRO; // a invoice fiscal que chega aqui é só leitura
  if (/ top up /.test(j)) return DINHEIRO;
  if (tem(t, /^(orders?|pedidos?|flights?|hotels?)$/) && (tem(t, CRIA) || / (buy|book|reserv\w*|cancel\w*|accept|aceitar) /.test(j))) return DINHEIRO;
  if (tem(t, ALUGA) && (tem(t, CRIA) || / (regist(er|rar)|resize|scale|launch) /.test(j))) return DINHEIRO;
  if (tem(t, LEVA) && (tem(t, CRIA) || / (request|book|order|schedule|pedir|chamar|solicitar|agendar) /.test(j))) return DINHEIRO;
  if (/ (change|switch|update|trocar|mudar|alterar) (my |the |de )?(plan|plano|billing) /.test(j)) return DINHEIRO;
  if (tem(t, /^bookings?$/) && tem(t, CRIA) && !/^(cal|calendly)$/.test(app)) return DINHEIRO;
  if (social && tem(t, /^(campaigns?|campanhas?)$/)) return DINHEIRO; // campanha em rede social é anúncio
  if (/ (close|cancel|encerrar|fechar|cancelar) (my |the )?(account|conta) /.test(j) || (/ cancel\w* /.test(j) && / (events?|evento|meeting|reuniao) /.test(j))) return APAGAR;
  const doAcesso = t.filter((x, i) => P[ACESSO].test(x)
    && !(/^tokens?$/.test(x) && /^(design|page|sync)$/.test(t[i - 1] ?? "")) // tokens de design, de página e de sincronia
    && !(/^members?$/.test(x) && / (cards?|tasks?|issues?|cartao|tarefa) /.test(j)) // responsável por um cartão
    && !(/^(invit|convi)/.test(x) && / (calendar|events?|evento|agenda) /.test(j)) // convidado de evento
    && !(/^shar/.test(x) && social)); // "share" em rede social é publicar
  if (doAcesso.length) return ACESSO;
  if (tem(t, /^(users?|usuarios?|teams?)$/) && !/ authenticated user /.test(j) && (tem(t, /^(create|add|invite|enable|disable|block|unblock|update|edit|criar|adicionar|editar|bloquear)$/))) return ACESSO;
  if (/ (change|update|trocar|mudar|alterar|atualizar) (account |user |primary |login )?e?mail( address)? $/.test(j) || / add (an )?e?mail address /.test(j)) return ACESSO;
  if (/ (create|update|patch) (a )?send as /.test(j) || / login as /.test(j) || / mot (de )?passe /.test(j)) return ACESSO; // mandar em nome de outro; entrar como outro
  if (/ (link|unlink|connect|disconnect|vincular|desvincular|conectar|desconectar) (an? |the )?(account|conta) /.test(j) || / (manage|create|initiate|update|delete) connections? /.test(j) || / (set (the )?selected repositories|assign page) /.test(j)) return ACESSO;
  if (tem(t, /^(guests?|convidados?)$/) && tem(t, CRIA) && !/ (calendar|events?|evento|agenda) /.test(j)) return ACESSO;
  if (tem(t, /^links?$/) && (/ (public|publico|anonymous|anonimo) /.test(j) || (DE_ARQUIVO.test(app) && tem(t, CRIA)))) return ACESSO;
  const ambiente = t.findIndex((x) => /^(environment|env|repo|repository|org|organization|actions)$/.test(x));
  if (ambiente >= 0 && t.slice(ambiente + 1).some((x) => /^variables?$/.test(x))) return ACESSO;
  if (tem(t, /^(public|publico|private|privado)$/) && (tem(t, EDITA) || / (make|turn|tornar) /.test(j))) return ACESSO;
  return null;
}

// ---- leitura ----
const LE = /^(get|list|fetch|find|search|read|retrieve|query|describe|lookup|count|view|check|show|status|ver|ler|listar|buscar|consultar|pesquisar|obter|mostrar|exibir|conferir|contar)$/;
const FAZ = /^(emitir|emit|corrigir|apontar|point|import|delete|remove|destroy|purge|erase|wipe|clear|empty|pay|buy|send|create|update|edit|set|add|share|grant|revoke|run|execute|change|reset|cancel|pagar|comprar|enviar|apagar|excluir|remover|limpar|trocar|mudar|alterar|criar|transferir|cancelar|rodar|compartilhar)$/;
/** O nome diz que só lê: um verbo de leitura no começo e nenhum de ação. */
export const soLe = (t) => t.slice(0, 2).some((x) => LE.test(x)) && !tem(t, FAZ);
