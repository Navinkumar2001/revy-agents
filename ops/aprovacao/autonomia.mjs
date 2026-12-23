// "Age sozinho" ou "Pergunta antes": quando a ação com efeito passa sem o "sim". A escolha é de cada agente e mora em
// config/agentes.json (`autonomia: "sozinho"`; ausente = pergunta), com a lista `sempre` das ações liberadas pelo "Sempre deixar"
// do cartão. Todo agente nasce perguntando. Só o painel do dono e o "sempre deixar" dele no canal escrevem ali; nenhuma tool do agente mexe nela.
//
// Vale igual no gateway (ops/agente/plugin) e no Claude Code (aprovacao-hook.mjs): os dois chamam avaliarChamada, que pergunta aqui.
// Só responde "passa" quando tem certeza. Ferramenta sem classificação, arquivo quebrado e banco fora: pede.
//
//   1. quem fala é o dono, ou o dono ligou `agirSemAprovacao` na ficha da pessoa;
//   2. a ferramenta é de enviar, criar ou editar numa conta (classeDaAcao "livre");
//   3. o agente age sozinho, ou esta ação está em `sempre`;
//   4. todo destino foi escrito pela pessoa nesta conversa ou já recebeu algo deste agente com o "sim" (destinosDaAcao).
//
// O item 4 é a trava contra texto malicioso (um e-mail lido que manda o agente enviar dados). Ele não tenta descobrir se o turno
// leu conteúdo de fora: endereço que a pessoa não escreveu nem aprovou tem origem desconhecida, e origem desconhecida pede.
import { agenteDaEntrada, autonomiaDoAgente, pessoaDaEntrada, sempreDoAgente, SOZINHO } from "../agente/agentes.mjs";
import { ENVIO_WHATSAPP } from "../conexoes/whatsapp-pessoal/comum.mjs";

const conjunto = (s) => new Set(s.trim().split(/\s+/));
// Palavras do nome da ferramenta que pedem sempre, em qualquer modo.
const APAGAR = conjunto("delete deletes deleted del remove destroy erase purge empty wipe clear truncate drop uninstall apagar excluir remover limpar esvaziar");
const DINHEIRO = conjunto(`pay pays payment payments payout payouts paid pix transfer transfers buy purchase purchases checkout order orders charge charges refund refunds
  invoice invoices billing subscription subscriptions expense expenses bonus budget budgets bid campaign campaigns ad ads adset adsets
  pagar pagamento pagamentos transferir transferencia comprar compra compras pedido pedidos cobrar cobranca reembolso reembolsar fatura faturas boleto boletos assinatura despesa despesas`);
const ACESSO = conjunto(`share shares shared sharing permission permissions role roles invite invites invitation invitations collaborator collaborators member members membership
  access acl visibility public delegate delegates forwarding filter filters settings webhook webhooks token tokens secret secrets key keys password passwords credential credentials
  oauth auth owner owners ownership grant revoke admin admins compartilhar permissao permissoes convite convites convidar membro membros acesso papel senha`);
// Verbos que podem fazer qualquer coisa, ou decidir por outra pessoa: sem classificação, pede.
const DUVIDA = conjunto(`execute exec run bash shell code script scripts sql raw multi remote workbench merge accept decline approve reject sign cancel trigger invoke dispatch deploy import
  restore sync subscribe unsubscribe watch enable disable activate deactivate install connect disconnect login logout schedule manage
  aprovar rejeitar aceitar recusar assinar cancelar pedir executar rodar`);
const LIVRE = conjunto(`send reply forward resend create add insert update edit patch modify move upload post publish copy rename archive write append draft comment upsert save set replace
  mark assign duplicate trash untrash
  enviar responder encaminhar criar adicionar inserir atualizar editar alterar mover publicar comentar lancar registrar renomear copiar arquivar iniciar parar marcar salvar`);
const ENVIO = conjunto("send reply forward resend post posts publish tweet enviar responder encaminhar publicar");
const PUBLICAR = conjunto("post posts publish tweet publicar");
// Apps em que qualquer escrita mexe em dinheiro.
const APP_DE_DINHEIRO = /^(stripe|paypal|googleads|metaads|mercadopago|pagarme|asaas|quickbooks|xero|brex|ramp|square|razorpay|wise|coinbase|binance)/i;

// "composio_ana--x__GMAIL_SEND_EMAIL" -> { servidor, app: "gmail", palavras }. null para o que não é ferramenta de conta.
function partes(toolName) {
  const m = /^(.+?)__(.+)$/.exec(String(toolName ?? ""));
  if (!m || /^(brain|playwright|mcp)(_|$)/i.test(m[1])) return null;
  const composio = /^composio(_|$)/i.test(m[1]);
  // Separa no primeiro "__acao_": o nome do login direto pode ter "__".
  const direto = composio ? null : /^(.*?)__acao_(.+)$/i.exec(String(toolName));
  const servidor = direto?.[1] ?? m[1], tool = direto?.[2] ?? m[2];
  const palavras = tool.replace(/([a-z0-9])([A-Z])/g, "$1_$2").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const app = composio ? palavras[0] ?? "" : servidor.toLowerCase().replace(/_.*$/, "");
  return { servidor, app, palavras: composio ? palavras.slice(1) : palavras };
}

// O nome da ação na lista `sempre`: sem a entrada no nome do servidor da Composio ou do timesheet, e em minúsculas (o gateway muda a caixa).
export const nomeDaAcao = (toolName) => String(toolName ?? "").toLowerCase().replace(/^(composio|timesheet)_[a-z0-9-]+__/, "$1__");

const FUNDO = 8;
// Parâmetro que muda o que a ação é: apagar dentro de um lote, abrir para todos, dar papel a alguém. Fundo demais: não deu para ler.
function parametroPerigoso(v, publica, fundo = 0) {
  if (v === null || typeof v !== "object") return false;
  if (fundo > FUNDO) return true;
  if (Array.isArray(v)) return v.some((x) => parametroPerigoso(x, publica, fundo + 1));
  return Object.entries(v).some(([chave, x]) => {
    const k = chave.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(), tem = x !== false && x !== null && x !== undefined && x !== "" && !(Array.isArray(x) && !x.length);
    if (tem && /^(delete|remove|clear|purge|trash)(_|$)/.test(k) && !/label/.test(k)) return true;
    if (tem && /^(permissions?|roles?|acl|sharing|share_with|transfer_ownership|new_owner|collaborators?|guests_can_.+)$/.test(k)) return true;
    if (k === "private" && x === false) return true;
    if (k === "public" && x === true && !publica) return true;
    if (k === "visibility" && /public|anyone|everyone/i.test(String(x)) && !publica) return true;
    return parametroPerigoso(x, publica, fundo + 1);
  });
}

// "livre" (enviar, criar, editar numa conta), "sempre-pede" (apagar, dinheiro, acesso, WhatsApp pessoal) ou "desconhecida".
export function classeDaAcao(toolName, params = {}) {
  if (ENVIO_WHATSAPP.test(String(toolName ?? ""))) return "sempre-pede";
  const p = partes(toolName);
  if (!p) return "desconhecida";
  const tem = (c) => p.palavras.some((x) => c.has(x));
  if (APP_DE_DINHEIRO.test(p.app) || APP_DE_DINHEIRO.test(p.servidor.replace(/[_-]/g, "")) || tem(APAGAR) || tem(DINHEIRO) || tem(ACESSO) || /(^| )send as( |$)/.test(p.palavras.join(" "))) return "sempre-pede";
  if (parametroPerigoso(params, tem(PUBLICAR))) return "sempre-pede";
  if (tem(DUVIDA) || !tem(LIVRE)) return "desconhecida";
  return "livre";
}

// ---- destinos ----

const EMAIL = /[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const emails = (t) => (String(t).match(EMAIL) ?? []).map((x) => x.toLowerCase());
// Campo que faz a ação chegar a alguém, em qualquer ferramenta (convidado de um evento, por exemplo).
const CAMPO_DE_PESSOA = /^(to|cc|bcc|para|(\w+_)?recipients?(_\w+)?|attendees?(_\w+)?|guests?(_emails?)?|invitees?(_\w+)?|participants?(_\w+)?|destinat\w*)$/;
// Só no envio: fora dele, "email" e "phone" são dados do cadastro que está sendo criado, não destino.
const CAMPO_DO_ENVIO = /^(e?mails?|email_address(es)?|phones?|phone_numbers?|telefone|numero|chat_id|channel|channel_(id|name)|canal|contact_ids?)$/;
// Quem manda e o texto da mensagem não são destino.
const NAO_E_DESTINO = /^(conta|user_id|from|from_\w+|sender|sender_\w+|reply_to_message_id|subject|body|\w+_body|message|text|html|description|content|title|summary|commentary|snippet|notes?|comment|markdown|values?|query|q|signature)$/;
const telefone = (s) => { const d = s.replace(/\D/g, ""); return /^[+\d\s().-]+$/.test(s) && d.length >= 8 ? d : null; };
const normal = (s) => { const t = s.trim().toLowerCase(); return telefone(t) ?? t; };

// Para onde a ação vai: { lista, opaco }. `opaco`: é envio e não deu para saber o destino (só o id de um rascunho, por exemplo).
export function destinosDaAcao(toolName, params = {}) {
  const p = partes(toolName);
  if (!p) return { lista: [], opaco: true };
  const tem = (c) => p.palavras.some((x) => c.has(x)), envia = tem(ENVIO);
  // Rascunho não chega a ninguém; mandar o rascunho, sim.
  if (!envia && p.palavras.some((x) => x === "draft" || x === "rascunho")) return { lista: [], opaco: false };
  const achados = new Set();
  let opaco = false;
  const doCampo = (v) => {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return;
    if (typeof v === "object") {
      if (Array.isArray(v)) { for (const x of v) doCampo(x); return; }
      const dele = emails(JSON.stringify(v));
      if (dele.length) for (const e of dele) achados.add(e); else opaco = true;
      return;
    }
    for (const parte of String(v).split(/[,;\n]/)) {
      const e = emails(parte);
      if (e.length) for (const x of e) achados.add(x); else if (parte.trim()) achados.add(normal(parte));
    }
  };
  // `soltos`: no envio, e-mail em campo de nome desconhecido também conta como destino.
  const varrer = (v, soltos, fundo = 0) => {
    if (fundo > FUNDO) { opaco = true; return; }
    if (typeof v === "string") { if (soltos) for (const e of emails(v)) achados.add(e); return; }
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const x of v) varrer(x, soltos, fundo + 1); return; }
    for (const [chave, x] of Object.entries(v)) {
      const k = chave.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
      if (CAMPO_DE_PESSOA.test(k) || (envia && CAMPO_DO_ENVIO.test(k))) doCampo(x);
      else if (envia && k === "raw") opaco = true;
      // Texto da mensagem fica de fora; objeto com esse nome ainda pode levar um campo de destino dentro.
      else varrer(x, soltos && !NAO_E_DESTINO.test(k), fundo + 1);
    }
  };
  varrer(params, envia);
  if (/^github/.test(p.app) || /^github/i.test(p.servidor)) {
    const cheio = [params?.repository, params?.repo_full_name, params?.full_name, params?.repo].find((x) => typeof x === "string" && x.includes("/"));
    const repo = cheio ?? (typeof params?.owner === "string" && typeof params?.repo === "string" ? `${params.owner}/${params.repo}` : null);
    if (repo) achados.add(`repo:${repo.toLowerCase()}`);
  } else if (tem(PUBLICAR) && !achados.size) achados.add(`publico:${p.app}`);
  return { lista: [...achados].sort(), opaco: opaco || (envia && !achados.size) };
}

// Para o passo da conversa: para quem foi e o quê ("ana@x.com · Orçamento"). "" em leitura e no que não se classifica.
export function alvoDaAcao(toolName, params) {
  if (classeDaAcao(toolName, params) === "desconhecida") return "";
  const o = params && typeof params === "object" ? params : {}, titulo = [o.subject, o.title, o.summary, o.name].find((x) => typeof x === "string" && x.trim()) ?? "";
  return [destinosDaAcao(toolName, o).lista.map((d) => d.replace(/^(repo|publico):/, "")).join(", "), titulo.trim()].filter(Boolean).join(" · ");
}

const MAX_CITADOS = 50;
const REDES = ["linkedin", "instagram", "facebook", "twitter", "tiktok", "youtube", "threads", "wordpress", "medium"];
// Os destinos que a pessoa escreveu. A mensagem que o cartão manda sozinho ("Aprovado: …", "Recusei: …") não é escrita dela: repete
// o destino que o modelo escolheu, e um "Recusei" não pode liberar quem foi recusado. Encaminhada também não.
export function destinosCitados(texto) {
  const t = String(texto ?? "");
  if (/^\s*(Aprovado|Recusei): /.test(t) || /^\s*\[?(forwarded|encaminhad[ao])\b/i.test(t)) return [];
  const achados = new Set(emails(t));
  const sem = t.replace(EMAIL, " ");
  for (const m of sem.matchAll(/\+?\d[\d\s().-]{8,}\d/g)) { const d = telefone(m[0].trim()); if (d) achados.add(d); }
  for (const m of sem.matchAll(/(?:github\.com\/|(?<![\w./-]))([a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100})/gi)) achados.add(`repo:${m[1].toLowerCase().replace(/(\.git|\.)$/, "")}`);
  for (const m of sem.matchAll(/(?<![\w&])#[\p{L}\d][\p{L}\d_-]*/gu)) { achados.add(m[0].toLowerCase()); achados.add(m[0].slice(1).toLowerCase()); }
  if (/\b(publi|post)/i.test(t)) for (const r of REDES) if (new RegExp(`\\b${r}\\b`, "i").test(t)) achados.add(`publico:${r}`);
  return [...achados].slice(0, MAX_CITADOS);
}

// A conversa em que a pessoa escreveu, com o mesmo nome nos dois motores: o id da conversa do painel, ou a chave do canal.
export function escopoDaConversa(pessoa, chave) {
  const k = String(chave ?? "");
  const id = /^agent:[^:]+:explicit:([^:]+)$/i.exec(k)?.[1] ?? /^claude-code:(.+)$/.exec(k)?.[1] ?? k;
  return id ? `conversa:${pessoa}:${id.toLowerCase()}` : null;
}
const escopoDaEntrada = (entrada) => `entrada:${entrada}`;

const DIAS_DA_CONVERSA = 180;
export function destinosNoBanco(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  return {
    async guardar(escopo, destinos) {
      if (!escopo || !destinos.length) return;
      await q("insert into destinos_conhecidos (escopo, destino) select $1, d from unnest($2::text[]) d on conflict (escopo, destino) do update set quando = now()", [escopo, destinos]);
      if (escopo.startsWith("conversa:")) await q("delete from destinos_conhecidos where escopo like 'conversa:%' and quando < now() - make_interval(days => $1)", [DIAS_DA_CONVERSA]);
    },
    async conhecidos(escopos, destinos) {
      return new Set((await q("select destino from destinos_conhecidos where escopo = any($1::text[]) and destino = any($2::text[])", [escopos, destinos])).rows.map((r) => r.destino));
    },
  };
}
export function destinosEmMemoria() {
  const linhas = new Set(), k = (e, d) => `${e}\n${d}`;
  return {
    linhas,
    async guardar(escopo, destinos) { if (escopo) for (const d of destinos) linhas.add(k(escopo, d)); },
    async conhecidos(escopos, destinos) { return new Set(destinos.filter((d) => escopos.some((e) => linhas.has(k(e, d))))); },
  };
}

// O que a pessoa escreveu numa conversa. Quem chama é o servidor do painel ou o gancho do canal, com o texto dela e nada mais.
export async function anotarCitados(destinos, { pessoa, chave, texto }) {
  const citados = destinosCitados(texto);
  if (citados.length) await destinos.guardar(escopoDaConversa(pessoa, chave), citados);
}

const PEDE = Object.freeze({ passa: false, sempre: false });
const DESTINO_NOVO = "É a primeira vez que ele manda para este destino.";
const DESTINO_OPACO = "Não deu para saber para quem vai.";

// `lerAgentes()` lê config/agentes.json a cada chamada: a troca na ficha vale na próxima ação, sem reiniciar nada.
export function criarAutonomia({ lerAgentes, destinos }) {
  return {
    // { passa, sempre, porque? }. `sempre`: o cartão pode oferecer "Sempre deixar". `porque`: por que um agente que age sozinho perguntou.
    async avaliar({ entrada, pessoas, toolName, params = {}, conversa }) {
      const pessoa = pessoaDaEntrada(entrada), perfil = Object.hasOwn(pessoas ?? {}, pessoa) ? pessoas[pessoa] : null;
      if (perfil?.dono !== true && perfil?.agirSemAprovacao !== true) return PEDE;
      if (classeDaAcao(toolName, params) !== "livre") return PEDE;
      let agente;
      try { const todos = lerAgentes(), id = agenteDaEntrada(entrada); agente = Object.hasOwn(todos, id) ? todos[id] : null; } catch { return PEDE; }
      if (!agente) return PEDE;
      if (autonomiaDoAgente(agente) !== SOZINHO && !sempreDoAgente(agente).includes(nomeDaAcao(toolName))) return { passa: false, sempre: perfil.dono === true };
      const { lista, opaco } = destinosDaAcao(toolName, params);
      if (opaco) return { ...PEDE, porque: DESTINO_OPACO };
      if (!lista.length) return { passa: true, sempre: false };
      let sabidos;
      try { sabidos = await destinos.conhecidos([escopoDaEntrada(entrada), escopoDaConversa(pessoa, conversa)].filter(Boolean), lista); } catch { return PEDE; }
      if (!lista.every((d) => sabidos.has(d))) return { ...PEDE, porque: DESTINO_NOVO };
      try { await destinos.guardar(escopoDaEntrada(entrada), lista); } catch { /* na próxima, pergunta */ }
      return { passa: true, sempre: false };
    },
    // Passou com o "sim" de uma pessoa: os destinos desta chamada viram conhecidos deste agente.
    async aprovada({ entrada, toolName, params = {} }) {
      try { await destinos.guardar(escopoDaEntrada(entrada), destinosDaAcao(toolName, params).lista); } catch { /* na próxima, pergunta */ }
    },
  };
}
