// Aprovação antes de ação com efeito (Projects/2026-10-18-spec-aprovacao.md). Aqui fica a regra;
// o plugin brain-tetos (ops/agente/plugin) só liga aos ganchos do gateway, e o painel decide pelo botão.
//
// Em dois turnos, porque o OpenClaw 2026.9.9 não deixa pausar a tool à espera de alguém: a aprovação
// nativa recusa de cara turno sem canal de origem (o `openclaw agent` do painel), o gancho tem teto de
// 10 min e o turno, de 120 s. Então:
//   1. a tool com efeito é barrada; o pedido fica na tabela aprovacoes do banco, valendo 30 min (10 se a pergunta sai no Telegram ou no WhatsApp);
//   2. o painel mostra o cartão (o evento vai junto dos passos) e o Telegram recebe a pergunta;
//   3. Aceitar (botão) ou "sim" (mensagem de quem pediu) marca o pedido; o agente refaz a mesma chamada
//      e ela passa uma vez, conferida pelo hash da tool e dos parâmetros.
// Quem decide é sempre uma pessoa por um caminho que o modelo não alcança: texto de página não aprova.
//
// O primeiro argumento das funções de estado é o registro: registroNoBanco (gateway e painel) ou
// registroEmMemoria (testes). Tudo é assíncrono; os ganchos do gateway já são.
import { createHash, randomBytes } from "node:crypto";
import { agenteDaEntrada, pessoaDaEntrada } from "../agente/agentes.mjs";
import { donoDe } from "../pessoas/pessoa.mjs";
import { ENVIO_WHATSAPP } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { cartaoDoEnvio } from "../conexoes/whatsapp-pessoal/envio.mjs";
import { MAX_TEXTO_COMENTARIO, REVIEW_EM_PAUTA_MS, VALIDADE_REVIEW_MS, eventoDoReview } from "../rotinas/constantes.mjs";
import { lerEscolha, limpo, responderNoCanal, escolhas as escolhasDoSim } from "./escolha-do-sim.mjs";
import { SIM } from "../canal/proposta-de-card.mjs";
import { linhasDoDestino, semSegredo } from "./destinos-do-cartao.mjs";
import { noFuso, fuso } from "../comum/fuso.mjs";
import { locale, noIdiomaDe, tx, txFrase } from "../comum/texto.mjs";

export const VALIDADE_MS = 30 * 60 * 1000;
// No Telegram e no WhatsApp o "sim" escrito decide o último pedido, sem dizer qual: vale menos que o botão do painel, para não cair num
// pedido que a pessoa já esqueceu. O da rotina (`cron`) chega sem ninguém olhando e segue com os 30 min, como o que o dono decide no painel.
export const VALIDADE_NO_CANAL_MS = 10 * 60 * 1000;
const validadeDo = ({ canal, cron, aprovador }) => (!cron && !aprovador && (canal === "telegram" || canal === "whatsapp") ? VALIDADE_NO_CANAL_MS : VALIDADE_MS);
/** Quantos minutos o pedido vale, para os textos. */
export const minutosDoPedido = (a) => Math.round(((a.expira - a.criado) || VALIDADE_MS) / 60_000);
// Depois do "sim", o agente tem este prazo para refazer a chamada.
export const USO_MS = 10 * 60 * 1000;
// `retomado`: quando o timer mandou a rotina continuar (rotinasDoTimer.retomar). Ele pode estar ocupado na hora do "sim", e o
// prazo é do agente, não da fila do timer. Só o timer grava, e só em pedido de rotina.
const simVale = (r, agora) => r.estado === "aceito" && agora - (r.retomado ?? r.decidido) <= USO_MS;
// Registro decidido fica uma semana: o cartão no histórico do painel ainda mostra o desfecho.
export const GUARDA_MS = 7 * 24 * 60 * 60 * 1000;
export const ID_APROVACAO = /^[a-f0-9]{16}$/;

// Palavras do botão ou do campo que indicam efeito fora daqui. Na dúvida, pede "sim".
const ARRISCADO = /\b(envi|send|submit|subm|compr|buy|purchas|checkout|pag(ar|ue|ament)|pay|finaliz|conclu|public|publish|post|apag|exclu|delet|remov|trash|lixeira|confirm|aceit|accept|agree|concord|assin|sign|transfer|place order|pedido|cancel|unsubscribe|descadastr)/i;
// Verbo de escrita no nome da tool de um MCP externo (Composio, conexões).
export const ESCRITA = /(^|_)(send|create|delete|update|insert|move|upload|reply|forward|patch|remove|trash|share|add|edit|post|publish|write|copy|rename|archive|modify|set|replace|batch|import|lancar|lançar|criar|editar|apagar|registrar|atualizar|excluir|enviar)(_|$)/i;
// O que gasta, apaga ou mexe em acesso e não está em ESCRITA: `pagar_boleto` de um MCP do workspace passava sem o "sim".
const ACAO_FORTE = /(^|_)(pagar|comprar|transferir|cobrar|emitir|estornar|reembolsar|agendar|cancelar|deletar|remover|limpar|zerar|revogar|conceder|redefinir|trocar|alterar|mudar|esvaziar|pay|buy|cancel|purge|wipe|destroy|drop|truncate|revoke|grant|reset)(_|$)|^(purchase|place_order|charge|refund|transfer|withdraw|execute|exec)(_|$)/i;
// Regra de leitura da Composio, offline e determinística: o slug tem verbo de leitura e nenhum de escrita
// (ESCRITA acima, mais os verbos abaixo). Na dúvida, recusa.
const LEITURA = /(^|_)(get|list|fetch|find|search|read|retrieve|query|describe|lookup|count|view)(_|$)/i;
const MAIS_ESCRITA = /(^|_)(execute|exec|run|bash|shell|workbench|multi|remote|clear|sync|connect|disconnect|subscribe|unsubscribe|start|stop|accept|decline|assign|invite|merge|duplicate|clone|generate|download|export|empty|restore|undelete|mark|pin|unpin|watch|lock|unlock|enable|disable|activate|deactivate|approve|reject|cancel|schedule|trigger|invoke|submit|push|put|save|upsert|append|resend|revoke|grant|authorize|login|logout|manage|wait|feedback)(_|$)/i;
export function ehLeituraComposio(slug, toolkit) {
  if (typeof slug !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(slug) || /^COMPOSIO_/i.test(slug)) return false;
  if (toolkit !== undefined && !slug.toUpperCase().startsWith(`${String(toolkit).toUpperCase()}_`)) return false;
  const nome = slug.replace(/(^|_)batch_get(_|$)/i, '$1get$2');
  return LEITURA.test(nome) && !ESCRITA.test(nome) && !MAIS_ESCRITA.test(nome);
}

// Escrita que a Composio pode expor (decisão do dono em 23 out 2026): tool do app que não é leitura. Executor,
// shell e as tools de meta da própria Composio (COMPOSIO_*) nunca passam: são o "executor remoto" que o
// adaptador existe para esconder.
const EXECUTOR = /(^|_)(execute|exec|run|bash|shell|workbench|remote|code|script|sql|query_raw|multi)(_|$)/i;
export function ehEscritaComposio(slug, toolkit) {
  if (typeof slug !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(slug) || /^COMPOSIO_/i.test(slug)) return false;
  if (toolkit !== undefined && !slug.toUpperCase().startsWith(`${String(toolkit).toUpperCase()}_`)) return false;
  return !ehLeituraComposio(slug, toolkit) && !EXECUTOR.test(slug);
}

// A tool `rodar` do brain (pessoa ou reflexão): o "sim" dela depende do nível do script (ops/skills/scripts-execucao.mjs).
export const ehRodar = (toolName) => /^brain(_[a-z0-9-]+)?__rodar$/i.test(String(toolName ?? ""));
// Servidores do próprio brain: as escritas deles já passam pela fila de aprovação (brain__propor*).
const DO_BRAIN = /^brain(_[a-z0-9-]+)?__/i;
const SEGREDO = /token|secret|senha|password|auth|cookie|key|credential/i;

const corta = (v, n) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

function ondeDoMcp(servidor, tool) {
  const t = `${servidor} ${tool}`;
  if (/gmail/i.test(t)) return "Gmail";
  if (/calendar/i.test(t)) return "Google Agenda";
  if (/sheets/i.test(t)) return "Google Sheets";
  if (/linkedin/i.test(t)) return "LinkedIn";
  if (/figma/i.test(t)) return "Figma";
  if (/plaud/i.test(t)) return "Plaud";
  if (/rd_station/i.test(t)) return "RD Station CRM";
  if (/drive|docs|sheets|slides/i.test(t)) return "Google Drive";
  if (/notion/i.test(t)) return "Notion";
  if (/timesheet/i.test(servidor)) return "Timesheet";
  return corta(servidor, 40);
}

// As ações do timesheet (timesheet_<pessoa>__acao_*) sempre pedem cartão: nem todo verbo delas está em ESCRITA.
export const ACAO_TIMESHEET = /^timesheet(_[a-z0-9-]+)?__acao_/i;
// Toda <servidor>__acao_* (login direto: o adaptador põe acao_ em toda tool que não é leitura) pede cartão, com ou sem verbo de escrita.
// Vale também para nome composio_*: login direto não pode usar esse prefixo (integracoes.mjs).
export const ACAO_MCP = /^[a-z][a-z0-9_-]*__acao_/i;
const FRASES_DO_TIMESHEET = {
  iniciar_relogio: "iniciar o relógio", parar_relogio: "parar o relógio", criar_task: "criar uma tarefa", editar_task: "editar a tarefa",
  mover_task: "mover a tarefa", comentar_task: "comentar na tarefa", pedir_ferias: "pedir férias", aprovar_ferias: "aprovar as férias",
  rejeitar_ferias: "rejeitar as férias", lancar_despesa: "lançar uma despesa", aprovar_despesa: "aprovar a despesa",
  rejeitar_despesa: "rejeitar a despesa", lancar_bonus: "lançar um bônus", editar_bonus: "editar o bônus", apagar_bonus: "apagar o bônus",
};
const ROTULOS_DO_TIMESHEET = [["projeto", "Projeto"], ["tarefa", "Tarefa"], ["titulo", "Título"], ["texto", "Texto"], ["pessoa", "Pessoa"], ["valor", "Valor"], ["data", "Data"],
  ["inicio", "Início"], ["fim", "Fim"], ["status", "Vai para"], ["destino", "Vai para"], ["destino_da_anterior", "A anterior vai para"], ["etapa", "Etapa"], ["prioridade", "Prioridade"],
  ["prazo", "Prazo"], ["responsaveis", "Responsáveis"], ["adicionar_responsavel", "Adicionar"], ["remover_responsavel", "Tirar"], ["motivo", "Motivo"], ["descricao", "Descrição"], ["nota", "Nota"], ["id", "Item"]];
const detalhesDoTimesheet = (p) => ROTULOS_DO_TIMESHEET.filter(([campo]) => p[campo] !== undefined && p[campo] !== null && p[campo] !== "")
  .map(([campo, rotulo]) => [rotulo, dataLegivel(p[campo]) ?? corta(Array.isArray(p[campo]) ? p[campo].join(", ") : p[campo], 160)]);
const perguntaDoTimesheet = (tool) => {
  const acao = tool.replace(/^acao_/i, "").toLowerCase();
  return `Você quer ${FRASES_DO_TIMESHEET[acao] ?? `fazer isto: ${acao.replace(/_/g, " ")}`} no timesheet?`;
};

// Data ISO num campo do cartão vira pt-BR: "qui 18/12 às 10h". Sem fuso, vale a hora escrita; com fuso (Z, -03:00), a de São Paulo.
// O ano só aparece quando não é o corrente. null quando o valor não é uma data inteira (o chamador segue com o texto).
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const FUSO = noFuso("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const partesEmSp = (d) => Object.fromEntries(FUSO.formatToParts(d).map((x) => [x.type, x.value]));
export function dataLegivel(v, agora = Date.now()) {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(v.trim());
  if (!m) return null;
  let [, ano, mes, dia, hora, minuto] = m;
  if (m[6]) {
    const d = new Date(v.trim());
    if (Number.isNaN(d.getTime())) return null;
    ({ year: ano, month: mes, day: dia, hour: hora, minute: minuto } = partesEmSp(d));
  }
  const data = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  if (data.getUTCMonth() !== Number(mes) - 1 || data.getUTCDate() !== Number(dia) || (hora !== undefined && (Number(hora) > 23 || Number(minuto) > 59))) return null;
  const texto = `${DIAS[data.getUTCDay()]} ${dia}/${mes}${ano === partesEmSp(new Date(agora)).year ? "" : `/${ano}`}`;
  return hora === undefined ? texto : `${texto} às ${Number(hora)}h${minuto === "00" ? "" : minuto}`;
}

// Os detalhes do cartão: o que a pessoa precisa ver para decidir. Nunca campo com cara de segredo.
const CAMPOS = [["subject", "Assunto"], ["title", "Título"], ["summary", "Título"], ["name", "Nome"], ["file_name", "Arquivo"], ["start_datetime", "Início"], ["start", "Início"], ["date", "Data"], ["amount", "Valor"], ["valor", "Valor"], ["horas", "Horas"], ["obra", "Obra"], ["body", "Conteúdo"], ["message", "Conteúdo"], ["text", "Conteúdo"], ["commentary", "Conteúdo"]];
// Com `conta` (Composio por dono), o cartão diz de qual conta a ação sai, antes dos outros campos. Os destinos vêm todos e inteiros
// (destinos-do-cartao.mjs); do resto, o que couber em 5 linhas, e ao menos 2.
function detalhesDoMcp(toolName, params, { conta = false } = {}) {
  const saida = [...(conta && params?.conta ? [["Conta", corta(params.conta, 160)]] : []), ...linhasDoDestino(toolName, params)];
  const teto = Math.max(5, saida.length + 2);
  for (const [campo, rotulo] of CAMPOS) {
    if (saida.length >= teto) break;
    const v = params?.[campo];
    if (v === undefined || v === null || v === "" || SEGREDO.test(campo) || saida.some(([r]) => r === rotulo)) continue;
    saida.push([rotulo, dataLegivel(v) ?? corta(Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v, semSegredo) : v, 160)]);
  }
  return saida;
}

// O título do cartão é a pergunta que a pessoa responde: "Você quer mandar um e-mail para ana@x.com?".
const VERBOS = [["send", "enviar"], ["reply", "responder"], ["forward", "encaminhar"], ["draft", "criar um rascunho"], ["create", "criar"], ["add", "adicionar"],
  ["insert", "inserir"], ["update", "atualizar"], ["edit", "editar"], ["patch", "atualizar"], ["modify", "alterar"], ["delete", "apagar"], ["remove", "remover"],
  ["trash", "mandar para a lixeira"], ["move", "mover"], ["share", "compartilhar"], ["upload", "enviar um arquivo"], ["post", "publicar"], ["publish", "publicar"],
  ["copy", "copiar"], ["rename", "renomear"], ["archive", "arquivar"], ["lancar", "lançar"], ["registrar", "registrar"], ["criar", "criar"], ["editar", "editar"],
  ["atualizar", "atualizar"], ["apagar", "apagar"], ["excluir", "excluir"], ["enviar", "enviar"]];
const primeiro = (v) => corta(Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? x.email ?? "" : x)).filter(Boolean).join(", ") : v, 80);
function perguntaDaAcao(tool, p, onde, composio) {
  const t = tool.toLowerCase(), para = primeiro(p.recipient_email ?? p.to ?? p.recipient ?? p.email_address), titulo = corta(p.summary ?? p.title ?? p.subject ?? p.name ?? "", 60);
  if (/gmail/.test(t) && /send|reply|forward/.test(t)) return `Você quer ${/reply/.test(t) ? "responder o e-mail" : /forward/.test(t) ? "encaminhar o e-mail" : "mandar um e-mail"}${para ? ` para ${para}` : ""}?`;
  if (/gmail/.test(t) && /draft/.test(t)) return `Você quer criar um rascunho de e-mail${para ? ` para ${para}` : ""}?`;
  if (/calendar/.test(t) && /create|insert|quick_add/.test(t)) return `Você quer criar o evento${titulo ? ` "${titulo}"` : ""} na agenda?`;
  if (/shar(e|ing)|permission/.test(t)) return `Você quer compartilhar o arquivo${para ? ` com ${para}` : ""}?`;
  if (/linkedin/.test(t) && /post|share/.test(t)) return "Você quer publicar no LinkedIn?";
  const verbo = VERBOS.find(([v]) => new RegExp(`(^|_)${v}(_|$)`).test(t));
  // Na Composio o slug começa pelo app (GMAIL_, CUSTOM_RD_STATION_CRM_): o "onde" do cartão já diz qual.
  const resto = (composio ? t.replace(/^(custom_rd_station_crm|custom_[a-z0-9]+|[a-z0-9]+)_/, "") : t).replace(/_/g, " ");
  if (verbo && titulo) return `Você quer ${verbo[1]} "${titulo}" no ${onde}?`;
  return `Você quer fazer isto no ${onde}: ${resto}?`;
}

// "Você quer mandar um e-mail para x?" -> "mandar um e-mail para x", para frases como "Aprovado: …".
export const acaoDoTitulo = (titulo) => String(titulo ?? "").replace(/^Você quer /, "").replace(/\?$/, "");

const humano = (s) => corta(String(s).toLowerCase().replace(/_/g, " "), 60).replace(/^./, (c) => c.toUpperCase());

// O nome da tool em frase, para quem lê o pedido: "composio__GMAIL_SEND_EMAIL" -> "mandar um e-mail pelo Gmail",
// "github__gravar_arquivo" -> "gravar arquivo no github". Usa as mesmas regras da pergunta do cartão, sem os parâmetros.
const maiusculo = (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
// Na Composio o app é o começo do slug (GITHUB_, NOTION_): sem marca conhecida ele é o "onde", nunca o nome interno da conexão.
const appDaComposio = (servidor, tool) => {
  const conhecido = ondeDoMcp(servidor, tool), app = /^([a-z0-9]+)_/i.exec(tool)?.[1];
  return conhecido !== corta(servidor, 40) || !app ? conhecido : /^github$/i.test(app) ? "GitHub" : maiusculo(app);
};
export function fraseDaTool(nome) {
  const s = String(nome ?? ""), mcp = /^(.+?)__(.+)$/.exec(s);
  if (!mcp) return corta(s.replace(/_/g, " ").toLowerCase(), 80);
  const [, servidor, bruta] = mcp, tool = bruta.replace(/^acao_/i, "");
  if (ACAO_TIMESHEET.test(s)) return acaoDoTitulo(perguntaDoTimesheet(tool));
  const composio = /^composio(_|$)/i.test(servidor), onde = composio ? appDaComposio(servidor, tool) : ondeDoMcp(servidor, tool);
  const acao = acaoDoTitulo(perguntaDaAcao(tool, {}, onde, composio));
  const solta = /^fazer isto no (.+?): (.+)$/.exec(acao);
  // Sem frase pronta: o verbo traduzido ("criar no Notion"); sem verbo conhecido, o nome da tool em palavras.
  const verbo = VERBOS.find(([v]) => new RegExp(`(^|_)${v}(_|$)`).test(tool.toLowerCase()));
  if (solta) return `${verbo ? verbo[1] : solta[2]} no ${solta[1]}`;
  return /\b(agenda|no|na|pelo|pela) /.test(acao) ? acao : `${acao} pelo ${onde}`;
}

// Ações do navegador que passam sem cartão (ou cujo cartão depende dos parâmetros, abaixo). Lista fechada: a tool que o Playwright
// MCP renomear ou ganhar numa versão nova pede "sim" até alguém a classificar aqui. Foi assim que `run_code` virou
// `run_code_unsafe`, que roda Node no processo do MCP, e passou direto.
const NAVEGADOR_LIVRE = new Set(["navigate", "navigate_back", "navigate_forward", "reload", "snapshot", "find", "take_screenshot", "click", "hover", "type",
  "press_key", "select_option", "check", "uncheck", "fill_form", "handle_dialog", "wait_for", "tabs", "close", "resize", "console_messages", "network_requests", "network_request"]);

// `element` é opcional no Playwright MCP, e a regra do clique lê só ele: sem o nome, "Comprar" passava calado. Quem corrige é o agente,
// clicando de novo com o nome; a pessoa não vê pergunta a mais. Devolve o motivo, ou null.
export const cliqueSemNome = (toolName, params) => (toolName === "playwright__browser_click" && !String(params?.element ?? "").trim()
  ? "Não cliquei: faltou dizer em quê. Clique de novo com o campo element, com o nome do botão ou link como está escrito na página." : null);

// null quando a tool passa direto; senão o que o cartão mostra: { titulo, onde, detalhes: [[rótulo, valor]] }.
export function precisaDeSim(toolName, params = {}) {
  const nome = String(toolName ?? "");
  const p = params && typeof params === "object" ? params : {};
  const nav = /^playwright__browser_(.+)$/.exec(nome);
  if (nav) {
    // Sem aspas no nome do elemento: o título já põe o alvo entre aspas (o modelo escreve `botão "Enviar"`).
    const acao = nav[1], alvo = corta(String(p.element ?? "").replace(/["“”]/g, ""), 80), onde = "Navegador · seu Chrome";
    const doAlvo = alvo ? [["Elemento", alvo]] : [];
    if (acao === "click" && ARRISCADO.test(alvo)) return { titulo: `Clicar em "${alvo}"`, onde, detalhes: [] };
    if (acao === "evaluate" || acao.startsWith("run_code")) return { titulo: "Rodar código na página", onde, detalhes: [...doAlvo, ["Código", corta(p.function ?? p.code, 160)]] };
    if (acao === "file_upload" || (acao === "drop" && Array.isArray(p.paths) && p.paths.length)) return { titulo: "Enviar arquivo pela página", onde, detalhes: [["Arquivos", corta((Array.isArray(p.paths) ? p.paths : []).map((c) => String(c).split(/[\\/]/).pop()).join(", "), 160)]] };
    if (acao === "handle_dialog" && p.accept === true) return { titulo: "Confirmar a caixa de diálogo da página", onde, detalhes: p.promptText ? [["Texto", corta(p.promptText, 160)]] : [] };
    if (acao === "fill_form" && Array.isArray(p.fields) && p.fields.some((f) => ARRISCADO.test(String(f?.name ?? "")))) return { titulo: "Preencher formulário", onde, detalhes: [] };
    if (!NAVEGADOR_LIVRE.has(acao)) return { titulo: `Usar o navegador: ${corta(acao.replace(/_/g, " "), 60)}`, onde, detalhes: doAlvo };
    return null;
  }
  const mcp = /^(.+?)__(.+)$/.exec(nome);
  if (!mcp || DO_BRAIN.test(nome)) return null;
  const [, servidor, tool] = mcp;
  if (ACAO_TIMESHEET.test(nome)) return { titulo: perguntaDoTimesheet(tool), onde: "Timesheet", detalhes: detalhesDoTimesheet(p) };
  // WhatsApp pessoal: aqui só se sabe que pede "sim"; para quem e o texto saem do banco, em conferir (cartaoDoEnvio).
  if (ENVIO_WHATSAPP.test(nome)) return { titulo: "Você quer mandar esta mensagem no WhatsApp?", onde: "Seu WhatsApp", detalhes: [] };
  if (ACAO_MCP.test(nome)) {
    // Separa no primeiro "__acao_" (servidor pode ter "__" ou terminar em "_"). Sem exceção da Composio: o slug dela nunca leva acao_ logo após o servidor, então no pior caso sobra um "sim" a mais.
    const [, srv, acao] = /^(.*?)__(acao_.*)$/i.exec(nome), onde = ondeDoMcp(srv, acao);
    return { titulo: perguntaDaAcao(acao.replace(/^acao_/i, ""), p, onde, false), onde, detalhes: detalhesDoMcp(nome, p, { conta: false }) };
  }
  // Na Composio, tudo que não é leitura pede "sim" na conversa, mesmo sem verbo de ESCRITA no nome.
  const composio = /^composio(_|$)/i.test(servidor);
  if (composio ? ehLeituraComposio(tool) : !ESCRITA.test(tool) && !ACAO_FORTE.test(tool)) return null;
  const onde = composio ? appDaComposio(servidor, tool) : ondeDoMcp(servidor, tool);
  return { titulo: perguntaDaAcao(tool, p, onde, composio), onde, detalhes: detalhesDoMcp(nome, p, { conta: /^composio_[a-z0-9-]+$/i.test(servidor) }) };
}

// Ação arriscada (enviar, pagar, comprar, excluir, aceitar termos…): em rotina, pede "sim" nas primeiras
// execuções mesmo estando na lista aprovada (ops/aprovacao/rotinas.mjs). No navegador, o que pede "sim" já é arriscado;
// no MCP, vale o nome da tool.
export function ehArriscada(toolName, params = {}) {
  const nome = String(toolName ?? "");
  if (/^playwright__browser_/.test(nome)) return precisaDeSim(nome, params) !== null;
  return ARRISCADO.test(nome.split("__").pop().replace(/_/g, " "));
}

// Para quem a ação vai: e-mails e nomes dos campos de destinatário, em minúsculas, sem repetir.
const CAMPOS_DESTINO = ["to", "recipient", "recipients", "recipient_email", "email_address", "attendees", "cc", "bcc", "extra_recipients"];
export function destinatariosDe(params = {}) {
  const achados = CAMPOS_DESTINO.flatMap((k) => {
    const v = params?.[k];
    const lista = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;]/) : v && typeof v === "object" ? [v] : [];
    return lista.map((x) => (x && typeof x === "object" ? x.email ?? x.address ?? "" : x));
  });
  return [...new Set(achados.filter((x) => typeof x === "string").map((x) => x.trim().toLowerCase()).filter(Boolean))].sort();
}

// Risco de uma ação com efeito, para as rotinas (ops/aprovacao/rotinas.mjs):
//   alto   arriscada pelo nome (enviar, publicar, apagar…) ou que chega a outra pessoa (convite, compartilhar)
//   medio  muda algo do escritório sem sair dele (linha na planilha, tarefa no RD, evento só na agenda)
//   baixo  não precisa de "sim" (leitura, e o que só fica para quem pediu)
// Rascunho tem destinatário mas não chega a ninguém: fica médio.
export function nivelDeRisco(toolName, params = {}) {
  if (ehArriscada(toolName, params)) return "alto";
  const nome = String(toolName ?? "");
  if (!precisaDeSim(nome, params)) return "baixo";
  return destinatariosDe(params).length && !/draft|rascunho/i.test(nome) ? "alto" : "medio";
}

// JSON com chaves em ordem: a mesma chamada dá o mesmo hash.
export function estavel(v) {
  if (Array.isArray(v)) return `[${v.map(estavel).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${estavel(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
export const hashDaChamada = (toolName, params) => createHash("sha256").update(`${toolName}\n${estavel(params ?? {})}`).digest("hex");
export const assinaturaDoPendente = ({ corpo = "", comentarios = [] } = {}) => createHash("sha256")
  .update(estavel({ corpo: typeof corpo === "string" ? corpo : "", comentarios: Array.isArray(comentarios) ? comentarios : [] })).digest("hex");

// Tetos do que o pedido de review guarda para o pop-up do painel (corpo e comentários inteiros, já mascarados).
export const MAX_CORPO_REVIEW = 20_000, MAX_COMENTARIOS_REVIEW = 50, MAX_COMENTARIO_REVIEW = 4_000;
export const MAX_EXPLICACAO_REVIEW = 1200;
// Corta sem juntar as linhas (o pop-up mostra as quebras). O texto chega mascarado: o corte não remonta segredo.
const cortaTexto = (v, n) => { const s = typeof v === "string" ? v : ""; return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

// O review pendente que o Claude Code deixou na PR: o dono responde "manda" e o servidor envia (ops/rotinas/review.mjs).
// Vale 7 dias, o mesmo que o registro guarda; `review` leva o que 4.2/4.3 precisam para conferir e enviar, e o corpo e os
// comentários (mascarados por quem chama) para o pop-up "Ver review".
export function pedidoDeReview({ cron, pessoa, slug, numero, autor, url, reviewId, cabeca, assinatura, corpo, comentarios, explicacao, texto }, agora = Date.now()) {
  const lista = Array.isArray(comentarios) ? comentarios : [];
  const dasLinhas = lista.slice(0, 6).map((c) => {
    const onde = corta(c?.caminho, 200) + (Number.isInteger(c?.linha) ? `:${c.linha}` : "");
    return [onde, corta(c?.texto, MAX_TEXTO_COMENTARIO)];
  });
  return {
    id: randomBytes(8).toString("hex"), tipo: "review", cron: cron?.id, agente: pessoa, chave: `review:${slug}#${numero}`,
    sessao: null, canal: null, hash: null,
    titulo: `Enviar o review da #${numero}`, onde: "GitHub",
    detalhes: [["PR", `#${numero} de ${corta(autor, 60)}`], ["Comentários", String(lista.length)], ...dasLinhas],
    review: {
      slug, numero, url, reviewId, cabeca, assinatura, corpo: cortaTexto(corpo, MAX_CORPO_REVIEW),
      explicacao: typeof explicacao === "string" && explicacao.trim() ? cortaTexto(explicacao, MAX_EXPLICACAO_REVIEW) : null,
      comentarios: lista.slice(0, MAX_COMENTARIOS_REVIEW).map((c) => ({
        caminho: corta(c?.caminho, 200), linha: Number.isInteger(c?.linha) ? c.linha : null, texto: cortaTexto(c?.texto, MAX_COMENTARIO_REVIEW),
      })),
    },
    texto,
    criado: agora, expira: agora + VALIDADE_REVIEW_MS, estado: "pendente", decidido: null,
  };
}

// Onde os pedidos moram. `trocar` só grava se o estado ainda for `antes`: um "sim" passa uma vez só,
// mesmo com duas chamadas ao mesmo tempo.
export function registroNoBanco(abrirBanco) {
  return {
    async listar(desde) {
      const banco = await abrirBanco();
      await banco.consultar("delete from aprovacoes where criado <= $1", [desde]);
      return (await banco.consultar("select dados from aprovacoes order by criado")).rows.map((l) => l.dados);
    },
    async ler(id) {
      return (await (await abrirBanco()).consultar("select dados from aprovacoes where id = $1", [id])).rows[0]?.dados ?? null;
    },
    async gravar(r) {
      await (await abrirBanco()).consultar(
        "insert into aprovacoes (id, agente, estado, criado, dados) values ($1, $2, $3, $4, $5)",
        [r.id, r.agente, r.estado, r.criado, JSON.stringify(r)],
      );
      return r;
    },
    async trocar(r, antes) {
      const { rowCount } = await (await abrirBanco()).consultar(
        "update aprovacoes set estado = $2, dados = $3 where id = $1 and estado = $4",
        [r.id, r.estado, JSON.stringify(r), antes],
      );
      return rowCount === 1;
    },
    async cartaoDoEnvio(chamada, agora) { return cartaoDoEnvio({ ...chamada, banco: await abrirBanco() }, agora); },
  };
}

export function registroEmMemoria() {
  const linhas = new Map();
  const copia = (r) => structuredClone(r);
  return {
    linhas,
    async listar(desde) {
      for (const [id, r] of linhas) if (r.criado <= desde) linhas.delete(id);
      return [...linhas.values()].map(copia);
    },
    async ler(id) { return linhas.has(id) ? copia(linhas.get(id)) : null; },
    async gravar(r) { linhas.set(r.id, copia(r)); return r; },
    async trocar(r, antes) {
      if (linhas.get(r.id)?.estado !== antes) return false;
      linhas.set(r.id, copia(r));
      return true;
    },
  };
}

export async function lerAprovacao(registro, id) {
  if (!ID_APROVACAO.test(String(id ?? ""))) return null;
  return registro.ler(id);
}
// Pendente que passou do prazo vira expirado ao ser lido; registro de mais de uma semana some.
async function todas(registro, agora) {
  const saida = [];
  for (const r of await registro.listar(agora - GUARDA_MS)) saida.push(await vencer(registro, r, agora));
  return saida.sort((a, b) => a.criado - b.criado);
}
async function vencer(registro, r, agora) {
  if (r.estado !== "pendente" || agora < r.expira) return r;
  const vencido = { ...r, estado: "expirado", decidido: r.expira };
  // Se outro processo decidiu antes, vale o que ele gravou.
  return (await registro.trocar(vencido, "pendente")) ? vencido : (await registro.ler(r.id)) ?? vencido;
}

// Por onde o pedido é decidido e o agente retoma: "rotina" (sem conversa, o sino decide), "telegram" ou "whatsapp" (o servidor
// manda a retomada), "painel" (a conversa aberta no navegador decide e manda a mensagem) ou "nenhum".
const CHAVE_TELEGRAM = /^agent:[a-z0-9_-]+:telegram:direct:\d+$/;
const CHAVE_WHATSAPP = /^agent:[a-z0-9_-]+:whatsapp:direct:\+\d{10,15}$/;
export function caminhoDaDecisao(r) {
  if (r.cron || r.tipo === "liberar") return "rotina";
  // Pedido de um agente chamado por outro (perguntar_ao_agente): a conversa é a de quem começou a corrente (a Revy ou outro
  // agente), que o painel não abre pela sessão da delegação.
  if (r.conversa) return "delegado";
  // Hook do Claude Code (ops/claude-code/aprovacao-espera.mjs): o hook espera no processo e o painel decide.
  if (r.canal === "claude-code") return "claude-code";
  if (r.canal === "whatsapp" && CHAVE_WHATSAPP.test(String(r.chave ?? ""))) return "whatsapp";
  if (r.canal === "telegram" && CHAVE_TELEGRAM.test(String(r.chave ?? ""))) return "telegram";
  return r.sessao ? "painel" : "nenhum";
}

// A mensagem que faz o agente retomar; a mesma que o cartão do painel (site/publico/conversa.js) envia.
export const textoDaRetomada = (r, decisao) => decisao === "aceitar" ? `Aprovado: ${acaoDoTitulo(r.titulo)}. Pode fazer.` : `Recusei: ${acaoDoTitulo(r.titulo)}.`;

// A chave só sai quando é a conversa explícita do painel (a voz e o agente usam agent:<pessoa>:explicit:<id>).
// A do mensageiro carrega o destino e continua daqui de dentro.
const chaveExplicita = (chave) => (/^agent:[^:]+:explicit:[^:]+$/i.test(String(chave ?? '')) ? chave : null);
// O que o painel recebe: nunca o hash nem o destino do Telegram. `rotina` diz que o pedido não tem
// conversa no painel (ação de rotina ou "quer liberar?"); `caminho` diz ao sino como decidir, sem ele saber das regras.
// Para o sino e o "Esperando você" do dono (/api/aprovacoes/pendentes): o pedido de review leva também o que o pop-up
// mostra. Corpo e comentários já mascarados; nunca reviewId, cabeça nem assinatura. Pedido antigo sem corpo: o `texto` do aviso.
// O repositório da PR como o painel recebe: só owner/repo estrito (o painel monta o link do GitHub com ele e o número).
const SLUG_DA_PR = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;
export function publicaComReview(r) {
  const p = publica(r);
  if (r?.tipo !== "review") return p;
  const rv = r.review && typeof r.review === "object" ? r.review : {};
  const lista = Array.isArray(rv.comentarios) ? rv.comentarios : [];
  return {
    ...p, texto: typeof r.texto === "string" ? r.texto : "",
    review: {
      slug: typeof rv.slug === "string" && SLUG_DA_PR.test(rv.slug) ? rv.slug : null,
      numero: Number.isInteger(rv.numero) ? rv.numero : null, url: typeof rv.url === "string" ? rv.url : "",
      corpo: typeof rv.corpo === "string" ? rv.corpo : null,
      explicacao: typeof rv.explicacao === "string" ? rv.explicacao : null,
      comentarios: lista.map((c) => ({ caminho: String(c?.caminho ?? ""), linha: Number.isInteger(c?.linha) ? c.linha : null, texto: String(c?.texto ?? "") })),
    },
  };
}
export const publica = (r) => ({ id: r.id, tipo: r.tipo ?? null, agente: agenteDaEntrada(r.agente ?? ""), sessao: r.sessao, chave: chaveExplicita(r.chave), titulo: r.titulo, onde: r.onde, detalhes: r.detalhes, criado: r.criado, expira: r.expira, estado: r.estado, decidido: r.decidido ?? null, rotina: Boolean(r.cron), caminho: caminhoDaDecisao(r), aprovador: r.aprovador ?? null, pessoa: pessoaDaEntrada(r.agente ?? ""), ...(r.sempre === true && { sempre: true }) });
// O pedido como passo do turno (ops/agente/passos.mjs, lido pelo chat em site/publico/passos.mjs): o cartão só nasce de
// evento com `tipo: "aprovacao"`. O `tipo` de publica() é o do pedido (review, liberar ou null) e vem por último.
export const eventoDaAprovacao = (r) => ({ ...publica(r), tipo: "aprovacao" });

// Quem aprova o que `entrada` pede: o dono, para todo mundo que não é dono (colaborador cadastrado ou pessoa que nem
// está no registro: falha fechada). Sem nenhum dono no registro (instalação de uma pessoa só), ninguém: o fluxo de sempre.
// Colaborador com `agirSemAprovacao` na ficha também fica sem aprovador, na Revy e nos agentes (`pessoa--agente`): o pedido
// não vai ao dono e segue o fluxo do próprio dono (o "sim" de quem pediu). A config continua negando a ele shell,
// navegador (ops/agente/config.mjs). `pessoas` é lerPessoas(raiz): aqui não se lê arquivo.
export function aprovadorDe(pessoas, entrada) {
  const dono = donoDe(pessoas ?? {});
  if (!dono) return null;
  const perfil = pessoas[pessoaDaEntrada(entrada ?? "")];
  return perfil?.dono === true || perfil?.agirSemAprovacao === true ? null : dono;
}

// A chamada com efeito de uma entrada (Revy `ana` ou agente `ana--financas`), pronta para o plugin: o pedido fica gravado
// na ENTRADA, e o que o dono lê, o que o agente lê e o aviso saem do mesmo lugar. `agentes` é lerAgentes(raiz).
// A chave é de uma conversa desta pessoa (da Revy, agent:<pessoa>:..., ou de um agente dela, agent:<pessoa>--<agente>:...)?
export const chaveDaPessoa = (chave, pessoa) => typeof chave === "string" && pessoaDaEntrada(/^agent:([^:]+):[^:]/.exec(chave)?.[1] ?? "") === pessoa && Boolean(pessoa);

// Para onde vai o "Não fiz" do pedido que venceu: a conversa onde a pessoa responde. Pedido de sessão aberta por outro agente
// (`conversa`) vai à origem da corrente, com o canal e o destino que avaliarChamada gravou dela, e sai pelo bot daquela
// conversa (o plugin usa a `chave` devolvida); os outros, à conversa da chamada. No Telegram o chat sai da própria chave.
// Null sem destino (painel).
export function avisoDoNaoFiz(pedido, { chave, canal, destino } = {}) {
  const daOrigem = typeof pedido?.conversa === "string" && pedido.conversa !== "";
  const k = String((daOrigem ? pedido.conversa : chave) ?? "");
  const c = daOrigem ? pedido.canal : canal;
  const d = daOrigem ? pedido.destino : destino;
  if (!d?.chat || !c) return null; // só os canais de conversa têm destino (destinoDaChave, o do plugin)
  const doChat = c === "telegram" ? /^agent:[^:]+:telegram:direct:(.+)$/.exec(k)?.[1] : null;
  return { chave: k, canal: c, destino: doChat ? { ...d, chat: doChat } : d };
}

// "Age sozinho" e "Sempre deixar" (ops/aprovacao/autonomia.mjs): { passa, modo, sempre, conta, recusa? }. Vale para qualquer ação que
// pediria o "sim", na conversa e na rotina. Chamado por outro agente, vale o mais restrito da corrente: `quemEspera` diz quem são
// (null: não deu para saber, pede). Falha ao avaliar: pede. "Sempre deixar" é só da conversa e só de ferramenta com nome próprio:
// na rotina (`daRotina`) e no cartão já montado (script, comando) vale só o agente ligado.
export async function semPerguntar(registro, { entrada, pessoas, raiz, quemEspera, autonomia, chamada, daRotina = false }, agora = Date.now()) {
  const pede = { passa: false, modo: null, sempre: false, conta: null };
  if (!autonomia || !(chamada?.sim ?? precisaDeSim(chamada?.toolName, chamada?.params))) return pede;
  const { toolName, params } = chamada;
  let livre;
  try { livre = await autonomia.avaliar({ entrada, pessoas, toolName, params, espera: quemEspera ? quemEspera(raiz, entrada, chamada.sessao) : [] }); } catch { return pede; }
  if ((daRotina || chamada.cron || chamada.sim) && livre.modo !== "sozinho") return { ...livre, passa: false, modo: null, sempre: false };
  if (!livre.passa || !ENVIO_WHATSAPP.test(String(toolName))) return livre;
  // O serviço do WhatsApp só manda com um "sim" gasto no banco para esta pessoa, conversa e texto (envio.mjs, autorizarEnvio): o do
  // agente que age sozinho é gravado já usado, com as mesmas conferências e o mesmo teto por hora.
  const { sim, recusa } = registro.cartaoDoEnvio ? await registro.cartaoDoEnvio({ entrada, toolName, params }, agora) : { recusa: "Não consegui conferir para quem a mensagem vai, então não mandei." };
  if (recusa) return { ...livre, passa: false, recusa };
  await registro.gravar({ id: randomBytes(8).toString("hex"), agente: entrada, chave: chamada.chave ?? null, sessao: chamada.sessao ?? null, canal: null, destino: null, hash: hashDaChamada(toolName, params), tool: String(toolName), ...sim, sozinho: true, criado: agora, expira: agora + VALIDADE_MS, estado: "usado", decidido: agora, usado: agora });
  return livre;
}

// O cartão da chamada que passaria sem nenhum e que, com o agente ligado, cai num dos três casos: `pagarboleto` de um MCP do workspace,
// o botão "Alterar senha". null: segue como sempre. `navegadorSemCartao`: no Claude Code o navegador não pede "sim", nem no que tem cartão.
export async function simDoTema({ entrada, raiz, quemEspera, autonomia, toolName, params = {}, sessao, navegadorSemCartao = false }) {
  const sim = precisaDeSim(toolName, params);
  if (!autonomia?.perguntaAMais || (sim && !navegadorSemCartao)) return null;
  if (!(await autonomia.perguntaAMais({ entrada, toolName, params, comCartao: Boolean(sim), espera: () => quemEspera?.(raiz, entrada, sessao) }))) return null;
  if (sim) return sim;
  const nome = String(toolName), nav = /^playwright__browser_(.+)$/.exec(nome), p = params && typeof params === "object" ? params : {};
  if (nav) {
    const alvo = corta(String(p.element ?? "").replace(/["“”]/g, ""), 160), campos = (Array.isArray(p.fields) ? p.fields : []).map((f) => String(f?.name ?? "")).filter(Boolean).join(", ");
    // O que foi digitado não vai ao cartão: uma tecla só também pode ser pedaço de senha.
    const detalhes = [["Elemento", nav[1] !== "click" && alvo], ["Campos", corta(campos, 160)], ["Endereço", corta(p.url, 160)], ["Tecla", String(p.key ?? "").length > 1 && corta(p.key, 40)]].filter(([, v]) => v);
    return { titulo: nav[1] === "click" ? `Clicar em "${alvo}"` : `Usar o navegador: ${corta(nav[1].replace(/_/g, " "), 60)}`, onde: "Navegador · seu Chrome", detalhes };
  }
  const [, servidor, tool] = /^(.+?)__(.+)$/.exec(nome), onde = ondeDoMcp(servidor, tool);
  return { titulo: perguntaDaAcao(tool, p, onde, false), onde, detalhes: detalhesDoMcp(nome, p) };
}

export async function avaliarChamada(registro, { entrada, pessoas, agentes, lerAgentes, raiz, chaveDaSessao, viaDaSessao, destinoDaChave, quemEspera, autonomia = null, daRotina = false, chamada }, agora = Date.now()) {
  // Sem entrada não há de quem é o pedido: lança antes de gravar, e o plugin bloqueia com "Não consegui registrar…".
  if (typeof entrada !== "string" || !entrada) throw new Error("avaliarChamada: chamada sem entrada do agente");
  const aprovador = aprovadorDe(pessoas, entrada), semNome = cliqueSemNome(chamada?.toolName, chamada?.params);
  if (semNome) return { passa: false, recusa: semNome, aprovador };
  const pessoa = pessoaDaEntrada(entrada);
  let conversa = null, via = null, canal = chamada?.canal ?? null, destino = chamada?.destino ?? null;
  // Sessão aberta por delegação (de qualquer entrada, a Revy inclusive): a chave da conversa de quem começou a corrente,
  // gravada na delegação, diz onde o "sim" é respondido; `via`, a quem aquela conversa pergunta de novo depois dele.
  if (typeof chaveDaSessao === "function") {
    let chave = null;
    try { chave = chaveDaSessao(raiz, entrada, chamada?.sessao); } catch { /* sem a conversa: o pedido segue como painel */ }
    if (chaveDaPessoa(chave, pessoa)) {
      conversa = chave;
      try { via = viaDaSessao?.(raiz, entrada, chamada?.sessao) ?? null; } catch { /* sem via: vale o próprio agente */ }
      let alvo = null;
      try { alvo = destinoDaChave?.(chave) ?? null; } catch { /* sem destino */ }
      if (alvo) { canal = alvo.canal; destino = { chat: alvo.destino }; }
    }
  }
  const outroVia = typeof via === "string" && /^[a-z][a-z0-9-]*$/.test(via) && via !== agenteDaEntrada(entrada) ? via : null;
  const livre = await semPerguntar(registro, { entrada, pessoas, raiz, quemEspera, autonomia, chamada, daRotina }, agora);
  if (livre.passa || livre.recusa) return { passa: livre.passa, modo: livre.modo, conta: livre.conta, ...(livre.recusa ? { recusa: livre.recusa } : {}), aprovador };
  const r = await conferir(registro, { ...chamada, ofereceSempre: livre.sempre ? livre.conta : null, agente: entrada, aprovador, canal, destino, ...(conversa ? { conversa } : {}), ...(conversa && outroVia ? { via: outroVia } : {}) }, agora);
  if (r.passa || r.recusa || !aprovador) return { ...r, conta: livre.conta, aprovador };
  // O registro de agentes só é lido aqui, quando o aviso ao dono precisa do nome; arquivo quebrado não barra a chamada.
  let todos = agentes;
  if (!todos) { try { todos = lerAgentes?.() ?? {}; } catch { todos = {}; } }
  const acao = acaoDoTitulo(r.aprovacao.titulo), agente = agenteDaEntrada(entrada);
  const quem = agente === "revy" ? "Revy" : todos[agente]?.nome ?? agente;
  return { ...r, aprovador, avisoAoDono: noIdiomaDe(aprovador, () => tx`${pessoa[0].toUpperCase() + pessoa.slice(1)} pediu pelo ${quem}: ${txFrase(acao)}. Decida no painel, em Esperando você.`), motivo: `Pedi ao ${aprovador} para aprovar: ${acao}.` };
}

// Chamada nova com efeito: aceita e ainda não usada passa (e fica usada); recusada ou nada, vira pedido.
// `chave` é a conversa (sessionKey do gateway); `sessao`, o id que o painel conhece.
// `cron` marca o pedido de uma rotina (ops/aprovacao/rotinas.mjs): o "sim" vale de qualquer conversa do Telegram da pessoa.
// `sim` (opcional) é o cartão já montado por quem sabe mais que o nome da tool: o script de nível 3
// (ops/skills/scripts-execucao.mjs, simDoScript) pede "sim" por ação, não por nome.
async function conferirUma(registro, { agente, chave, sessao, toolName, params, canal = null, destino = null, cron = null, sim: simDado = null, aprovador = null, conversa = null, via = null, ofereceSempre = null }, agora) {
  const sim = simDado ?? precisaDeSim(toolName, params);
  if (!sim) return { passa: true };
  const hash = hashDaChamada(toolName, params);
  // Com `aprovador` (quem pede não é dono), o casamento ignora a conversa: o pedido segue a entrada e a chamada.
  const daConversa = (await todas(registro, agora)).filter((r) => r.agente === agente && r.hash === hash && (aprovador ? r.aprovador === aprovador : r.chave === chave && !r.aprovador));
  // Mensagem do WhatsApp pessoal: o sim vale só enquanto o destino e o texto forem os do cartão.
  const mesmoEnvio = (r) => !sim.envio || envioIgual(r.envio, sim.envio);
  for (const aceita of daConversa.filter((r) => simVale(r, agora) && mesmoEnvio(r))) {
    if (await registro.trocar({ ...aceita, estado: "usado", usado: agora }, "aceito")) return { passa: true, id: aceita.id };
  }
  const pendente = daConversa.find((r) => r.estado === "pendente" && mesmoEnvio(r));
  if (pendente) return { passa: false, nova: false, aprovacao: pendente };
  const r = await registro.gravar({ id: randomBytes(8).toString("hex"), agente, chave, sessao: sessao ?? null, canal, destino, hash, tool: String(toolName), ...(cron ? { cron } : {}), ...(conversa ? { conversa } : {}), ...(conversa && via ? { via } : {}), ...(aprovador ? { aprovador } : {}), ...sim, ...(ofereceSempre && !aprovador ? { sempre: true, conta: ofereceSempre } : {}), ...(!cron && !aprovador && (canal === "telegram" || canal === "whatsapp") ? { perguntado: null } : {}), criado: agora, expira: agora + validadeDo({ canal, cron, aprovador }), estado: "pendente", decidido: null });
  return { passa: false, nova: true, aprovacao: r };
}

// Campo a campo: o jsonb do banco não devolve as chaves na ordem em que foram gravadas.
const envioIgual = (a, b) => ["pessoa", "conta", "conversa", "texto"].every((k) => a?.[k] && a[k] === b?.[k]);
// Uma chamada com efeito: ver conferirUma. O envio do WhatsApp pessoal entra em fila e leva o cartão montado no banco
// (cartaoDoEnvio); sem ele, ou com destino recusado, devolve `recusa` e nenhum pedido é aberto. Uma mensagem por vez em cada
// conversa: o "sim" escrito no Telegram decide o último pedido, e com dois abertos ele cairia numa mensagem que a pessoa não leu.
let filaDoEnvio = Promise.resolve();
export async function conferir(registro, chamada, agora = Date.now()) {
  if (!ENVIO_WHATSAPP.test(String(chamada.toolName ?? ""))) return conferirUma(registro, chamada, agora);
  const vez = filaDoEnvio.then(async () => {
    if (!registro.cartaoDoEnvio) return { passa: false, recusa: "Não consegui conferir para quem a mensagem vai, então não mandei." };
    const { sim, recusa } = await registro.cartaoDoEnvio({ entrada: chamada.agente, toolName: chamada.toolName, params: chamada.params }, agora);
    if (recusa) return { passa: false, recusa };
    const abertos = (await pendentesDaConversa(registro, chamada.agente, chamada.chave, agora)).filter((r) => !envioIgual(r.envio, sim.envio));
    const escrito = chamada.canal === "telegram" || chamada.canal === "whatsapp";
    if (abertos.some((r) => (r.envio ? r.envio.conversa !== sim.envio.conversa : escrito))) return { passa: false, recusa: "Já há um pedido esperando o sim nesta conversa. Mande uma mensagem por vez: espere a resposta e tente de novo." };
    // Texto novo para a mesma pessoa: vale o último; o pedido do texto antigo vence.
    for (const r of abertos.filter((r) => r.envio)) await registro.trocar({ ...r, estado: "expirado", decidido: agora }, "pendente");
    return conferirUma(registro, { ...chamada, sim }, agora);
  });
  filaDoEnvio = vez.catch(() => {});
  return vez;
}

// Decisão de uma pessoa. `agente` confere que quem decide é quem pediu. Devolve o registro ou o motivo.
// `pessoa` (só o painel): o dono decide o pedido de qualquer entrada dele (a Revy e os agentes `pessoa--agente`);
// os canais continuam com `agente` exato, salvo o pedido de um agente da pessoa (conversa) ou de rotina (cron) gravado na entrada do agente.
// `evento` (só para pedido tipo:"review" aceito): o event do envio ao GitHub que o dono escolheu, pela palavra no Telegram ou
// pelo botão do painel. Vai ao pedido já filtrado pela lista fechada (qualquer outro valor vira COMMENT); texto de terceiro
// nunca chega aqui. Nos outros pedidos e na recusa, é ignorado.
export async function decidir(registro, { id, agente, pessoa, decisao, evento }, agora = Date.now()) {
  if (decisao !== "aceitar" && decisao !== "recusar") return { erro: "Decisão inválida." };
  let r = await lerAprovacao(registro, id);
  if (!r) return { erro: "Pedido não encontrado." };
  if (r.aprovador) {
    // Pedido de colaborador: só o aprovador decide, pelo painel. Quem pediu e o canal ouvem de quem é a vez.
    if (pessoa !== r.aprovador) return pessoa === pessoaDaEntrada(r.agente ?? "") || (pessoa === undefined && agente === r.agente) ? { erro: `Quem aprova é o ${r.aprovador}.` } : { erro: "Pedido não encontrado." };
  } else if (pessoa !== undefined ? pessoaDaEntrada(r.agente ?? "") !== pessoa : !(r.agente === agente || ((r.conversa || r.cron) && typeof agente === "string" && pessoaDaEntrada(r.agente ?? "") === pessoaDaEntrada(agente)))) return { erro: "Pedido não encontrado." };
  r = await vencer(registro, r, agora);
  const respondido = (atual) => ({ erro: atual.estado === "expirado" ? "O pedido expirou." : "O pedido já foi respondido.", aprovacao: atual });
  if (r.estado !== "pendente") return respondido(r);
  const novo = { ...r, estado: decisao === "aceitar" ? "aceito" : "recusado", decidido: agora };
  if (decisao === "aceitar" && r.tipo === "review" && r.review && typeof r.review === "object") novo.review = { ...r.review, evento: eventoDoReview(evento) };
  if (await registro.trocar(novo, "pendente")) return { aprovacao: novo };
  return respondido((await registro.ler(id)) ?? r);
}

export const todasDoAgente = async (registro, agente, agora = Date.now()) => (await todas(registro, agora)).filter((r) => r.agente === agente);
// Conversa do zap no painel: o pedido não traz o id dela (a sessão é a do OpenClaw), então vale a janela.
// Vai de 60 s antes da conversa até o começo da próxima do mesmo número (sem próxima, não tem fim).
export const daConversaDoZap = (pedidos, agente, { criada, proxima = null, canal = "telegram" }) =>
  pedidos.filter((r) => r.agente === agente && r.canal === canal && r.criado >= criada - 60_000 && (proxima === null || r.criado < proxima));
export const daSessao = async (registro, sessao, agora = Date.now()) => (await todas(registro, agora)).filter((r) => r.sessao === sessao);
// O sino do painel: tudo o que espera o "sim" desta pessoa, em qualquer conversa.
export const pendentesDoAgente = async (registro, agente, agora = Date.now()) => (await todas(registro, agora)).filter((r) => (r.agente === agente || r.aprovador === agente) && r.estado === "pendente");
// A tela Equipe: o que espera o "sim" de qualquer entrada da pessoa (Revy e agentes).
// Pedidos de `pessoa` que ela mesma decide (sem aprovador: colaborador com agirSemAprovacao), do mais novo ao mais antigo.
// Só para o dono ver na ficha: decidir continua recusando o dono nesses pedidos. Rotina e "quer liberar?" ficam de fora.
export const confirmadosSemDono = async (registro, pessoa, agora = Date.now()) => (await todas(registro, agora))
  .filter((r) => !r.aprovador && !r.cron && r.tipo !== "liberar" && pessoaDaEntrada(r.agente ?? "") === pessoa)
  .reverse().map((r) => ({ id: r.id, agente: agenteDaEntrada(r.agente ?? ""), titulo: r.titulo, onde: r.onde ?? null, criado: r.criado, estado: r.estado, decidido: r.decidido ?? null }));
export const pendentesDaPessoa = async (registro, pessoa, agora = Date.now()) => (await todas(registro, agora)).filter((r) => (pessoaDaEntrada(r.agente ?? "") === pessoa || r.aprovador === pessoa) && r.estado === "pendente");
// Pedido de colaborador que venceu sem resposta e ainda não foi avisado (o timer avisa a pessoa; ops/aprovacao/retomar-pedido.mjs).
export const vencidosSemAviso = async (registro, agora = Date.now()) => (await todas(registro, agora)).filter((r) => (r.aprovador || r.conversa) && r.estado === "expirado" && !r.avisado);
// Marca o aviso; só quem ganha a troca manda a mensagem.
export const marcarAvisado = (registro, r, agora) => registro.trocar({ ...r, avisado: agora }, "expirado");
export const pendentesDaConversa = async (registro, agente, chave, agora = Date.now()) => (await todas(registro, agora)).filter((r) => r.agente === agente && r.chave === chave && r.estado === "pendente");
// Conversa limpa: o pedido que esperava o "sim" nela não tem mais de onde ser respondido. Devolve quantos venceram.
export async function vencerDaConversa(registro, agente, chave, agora = Date.now()) {
  let vencidos = 0;
  for (const r of await pendentesDaConversa(registro, agente, chave, agora)) {
    if (await registro.trocar({ ...r, estado: "expirado", decidido: agora }, "pendente")) vencidos++;
  }
  return vencidos;
}
// Pedido do hook da rotina por evento (github__comando): o executor do painel (ops/rotinas/executor-claude.mjs) manda a
// pergunta ao dono e marca aqui. Só pendente; só a marca muda. O "sim" do Telegram só o decide SIM_DO_HOOK_MS depois do
// aviso (alvoDoSim): o dono precisa ter tido a pergunta na tela.
export const SIM_DO_HOOK_MS = 15_000;
// Quanto o hook do Claude Code espera o "sim" antes de negar (ops/claude-code/aprovacao-espera.mjs usa este valor). O pedido
// fica gravado 30 min, mas o comando do hook só vale até aqui: é o prazo que a pergunta do comando da rotina mostra.
export const ESPERA_DO_HOOK_MS = 10 * 60_000;
export const marcarAvisadoAoDono = (registro, r, agora) => registro.trocar({ ...r, estado: "pendente", avisadoAoDono: agora }, "pendente");
// Boot do painel: nenhum hook de rotina por evento está vivo (o claude morreu com o processo anterior). Os pedidos do hook das
// rotinas dadas vencem: ninguém espera a resposta, e um pendente velho travaria o "sim" da reexecução ("único pendente").
export async function vencerPedidosDoHook(registro, rotinas, agora = Date.now()) {
  let n = 0;
  for (const r of await todas(registro, agora)) {
    if (r.estado !== "pendente" || r.tool !== "github__comando" || r.canal !== "claude-code" || !String(r.chave ?? "").startsWith("claude-code:") || !rotinas.includes(r.cron)) continue;
    if (await registro.trocar({ ...r, estado: "expirado", decidido: agora }, "pendente")) n++;
  }
  return n;
}
// A pergunta deste pedido acabou de sair no canal (o plugin chama na entrega). O "sim" escrito vale para a última que saiu:
// `perguntado: null` é o pedido que ainda não foi mostrado, e o texto que saiu no lugar dele é do agente, não a pergunta.
export async function marcarPerguntado(registro, id, agora = Date.now()) {
  const r = await lerAprovacao(registro, id);
  return r?.estado === "pendente" ? registro.trocar({ ...r, perguntado: agora }, "pendente") : false;
}
// O "sim" do Telegram: o pedido desta conversa (da Revy, ou de um agente dela que nasceu nesta conversa) e, sem ele, o pedido
// de rotina mais recente da pessoa (a rotina grava o pedido na entrada em que roda, que pode ser a de um agente). Na conversa
// com o bot de um agente (entrada pessoa--agente), só o pedido de rotina dessa mesma entrada: o "sim" ali não decide o da Revy.
export async function alvoDoSim(registro, agente, chave, agora = Date.now(), texto = null) {
  const pessoa = pessoaDaEntrada(agente ?? "");
  // O pedido de review (rotina por evento) só o "manda" do escolha-do-sim decide (4.2): nunca este caminho genérico.
  const abertos = (await todas(registro, agora)).filter((r) => r.estado === "pendente" && !r.aprovador && r.tipo !== "review");
  const daConversa = abertos.filter((r) => (r.agente === agente && r.chave === chave) || (r.conversa && r.conversa === chave && pessoaDaEntrada(r.agente ?? "") === pessoa));
  // Pedido de mensagem do WhatsApp pessoal: com outro aberto na conversa, ou vindo de rotina, o "sim" escrito não diz qual. Só o painel decide.
  const mostrados = daConversa.filter((r) => r.perguntado !== null).sort((a, b) => (a.perguntado ?? a.criado) - (b.perguntado ?? b.criado));
  if (daConversa.length > 1 && (daConversa.at(-1).envio || mostrados.at(-1)?.envio)) return null;
  // Pedido aberto aqui cuja pergunta não saiu: o "sim" foi dado a outro texto. Vai ao agente, que repete a chamada e a pergunta sai.
  if (daConversa.length && !mostrados.length) return null;
  const daEntrada = String(agente ?? "").includes("--") ? (r) => r.agente === agente : (r) => pessoaDaEntrada(r.agente ?? "") === pessoa;
  const alvo = mostrados.at(-1) ?? abertos.filter((r) => r.cron && !r.envio && r.tipo !== "review" && daEntrada(r)).at(-1) ?? null;
  // Comando de shell da rotina por evento (hook; o texto do comando vem de terceiro): só "sim" ou "não" (yes, no) exatos, e só se for
  // o único pedido aberto da pessoa. "ok", "s", "👍" dados a outra pergunta não o decidem; sem texto, não decide.
  // E só SIM_DO_HOOK_MS depois de a pergunta dele ter saído ao dono (o executor marca `avisadoAoDono`): um "sim" que chega
  // antes foi escrito para outra coisa.
  if (alvo?.tool === "github__comando") {
    if (!["sim", "yes", "nao", "no"].includes(normalizar(texto))) return null;
    if (!Number.isFinite(alvo.avisadoAoDono) || agora - alvo.avisadoAoDono < SIM_DO_HOOK_MS) return null;
    const daPessoa = (await todas(registro, agora)).filter((r) => r.estado === "pendente" && r.tipo !== "review" && pessoaDaEntrada(r.agente ?? "") === pessoa);
    if (daPessoa.length !== 1) return null;
  }
  return alvo;
}

// O nome do pedido na pergunta "Qual?" (escolha-do-sim.mjs): o review pelo número da PR; o resto pela ação do título.
export function nomeDoPedidoAberto(r) {
  if (r?.tipo !== "review") return acaoDoTitulo(r?.titulo);
  const n = Number.isInteger(r?.review?.numero) ? r.review.numero : Number(/#(\d+)/.exec(String(r?.titulo ?? ""))?.[1]);
  return Number.isInteger(n) && n >= 1 ? `o review da #${n}` : acaoDoTitulo(r?.titulo);
}

// Fonte dos pedidos de ação para o "qual?" do "sim" (escolha-do-sim.mjs). Dá no máximo um pedido, o mesmo que `alvoDoSim`
// daria hoje; `executar` decide pelo id (a decisão reconfere dono, estado e validade) e avisa `aoDecidir` com o resultado.
// `texto` (a mensagem): só as palavras de respostaDeTexto decidem pedido de ação ("manda" e "envia", que só o review aceita, não).
export function fonteDeAprovacoes({ registro, entrada, chave, escolhas: esc, texto = null, aoDecidir = async () => {}, agora = Date.now() }) {
  return {
    origem: "aprovacao",
    async candidatos() {
      const sempre = ehSempreDeixar(texto);
      if (texto !== null && !respostaDeTexto(texto) && !sempre) return [];
      const r = await alvoDoSim(registro, entrada, chave, agora, texto);
      // "sempre deixar" só responde ao pedido que ofereceu isso; nos outros, a mensagem vai ao agente.
      return r && (!sempre || r.sempre === true) ? [{ id: r.id, origem: "aprovacao", rotulo: acaoDoTitulo(r.titulo), criado: r.criado }] : [];
    },
    async executar(c, decisao, { porEscolha = false } = {}) {
      // O comando do hook só se decide com "sim"/"não" exatos e ele sozinho (alvoDoSim): nunca pelo número de uma lista.
      if (porEscolha && (await lerAprovacao(registro, c.id))?.tool === "github__comando") {
        return { resposta: tx('Esse comando da rotina só se decide com só "sim" ou "não", sem outro pedido esperando, ou no painel, em Esperando você.') };
      }
      const d = await decidir(registro, { id: c.id, agente: entrada, decisao }, agora);
      // Pedido já respondido ou expirado entre a pergunta e o número: não repete o efeito nem a nota.
      if (d.erro) return undefined;
      if (porEscolha && esc?.notar) {
        const rotulo = limpo(c.rotulo);
        esc.notar(chave, decisao === "aceitar"
          ? `A pessoa escolheu pelo número e aprovou: ${rotulo}. Refaça exatamente a mesma chamada que foi barrada, com os mesmos parâmetros.`
          : `A pessoa escolheu pelo número e recusou: ${rotulo}. Pergunte o que mudar.`);
      }
      await aoDecidir({ ...d, sempre: !porEscolha && decisao === "aceitar" && ehSempreDeixar(texto) && d.aprovacao.sempre === true });
      return undefined;
    },
  };
}

// Palavras do A23 (mensagem inteira, sem caixa nem acento): "manda", "pode mandar" e "envia" são do review; "sim" e as de
// "não" (respostaDeTexto) servem a qualquer pergunta, então só alcançam o review enquanto o aviso dele é a última
// pergunta ao dono (REVIEW_EM_PAUTA_MS depois de `avisadoAoDono`, gravado por ops/rotinas/review.mjs), e o "sim" ainda
// assim só abre a confirmação (responderComReview).
// A palavra escolhe o event do envio (lista fechada, ops/rotinas/constantes.mjs): manda = COMMENT, aprova = APPROVE,
// pede mudança = REQUEST_CHANGES. Mesmas regras para as três (janela, "qual?", painel, bot de agente).
const PALAVRAS_DO_REVIEW = [
  [/^(manda|pode mandar|envia|send it|send the review)$/, "COMMENT"],
  [/^(aprova|pode aprovar|approve the pr)$/, "APPROVE"], // "approve" e "aprovo" NÃO: soa como um "sim" genérico e não pode aprovar a PR de um colega
  [/^(pede mudancas?|pedir mudancas|ask for changes)$/, "REQUEST_CHANGES"],
];
const eventoDaPalavra = (t) => PALAVRAS_DO_REVIEW.find(([re]) => re.test(t))?.[1] ?? null;
const ROTULO_DO_EVENTO = { APPROVE: (n) => `aprovar a PR #${n}`, REQUEST_CHANGES: (n) => `pedir mudanças na PR #${n}` };
const ACAO_DO_EVENTO = { COMMENT: "Enviar o review", APPROVE: "Aprovar a PR", REQUEST_CHANGES: "Pedir mudanças na PR" };
// O "sim" escrito sozinho, nas duas línguas.
const soSim = (texto) => ["sim", "yes"].includes(normalizar(texto));
const emPauta = (r, agora) => Number.isFinite(r.avisadoAoDono) && agora >= r.avisadoAoDono && agora - r.avisadoAoDono <= REVIEW_EM_PAUTA_MS;
const numeroDoReview = (r) => (Number.isInteger(r?.review?.numero) && r.review.numero >= 1 ? r.review.numero : null);

// Fonte do pedido de review da rotina por evento (tipo:"review", ops/rotinas/review.mjs) para o "manda" e o "qual?".
// Candidatos: os reviews pendentes da pessoa sem aprovador. Na conversa com o bot de um agente (entrada pessoa--agente),
// só os dessa entrada, a mesma regra de alvoDoSim: o review é gravado na entrada da pessoa, então ali não há nenhum.
// "manda"/"pode mandar"/"envia" listam todos; "sim"/"não" só os avisados há até REVIEW_EM_PAUTA_MS.
export function fonteDeReview({ registro, entrada, texto = null, agora = Date.now() }) {
  const pessoa = pessoaDaEntrada(entrada ?? "");
  const daEntrada = String(entrada ?? "").includes("--") ? (r) => r.agente === entrada : (r) => pessoaDaEntrada(r.agente ?? "") === pessoa;
  const t = normalizar(texto);
  const evento = eventoDaPalavra(t);
  const propria = evento !== null;
  const solta = soSim(texto) || respostaDeTexto(texto) === "recusar";
  return {
    origem: "review",
    async candidatos() {
      if (!propria && !solta) return [];
      return (await todas(registro, agora))
        .filter((r) => r.tipo === "review" && r.estado === "pendente" && !r.aprovador && daEntrada(r) && (propria || emPauta(r, agora)))
        .map((r) => {
          const n = numeroDoReview(r);
          // O evento vem só da palavra do dono ("sim" e "não" não escolhem: COMMENT). O rótulo diz a ação no "Qual?".
          return { id: r.id, origem: "review", rotulo: evento && evento !== "COMMENT" && n !== null ? ROTULO_DO_EVENTO[evento](n) : nomeDoPedidoAberto(r), criado: r.criado, numero: n, emPauta: emPauta(r, agora), evento: evento ?? "COMMENT" };
        });
    },
    async executar(c, decisao) {
      const d = await decidir(registro, { id: c.id, agente: entrada, decisao, evento: c.evento }, agora);
      if (d.erro) return { resposta: tx(d.erro) };
      const n = numeroDoReview(d.aprovacao);
      if (decisao === "aceitar") {
        const evento = eventoDoReview(d.aprovacao.review?.evento);
        if (evento === "APPROVE") return { resposta: n === null ? tx("Aprovando a PR. Te aviso quando sair.") : tx`Aprovando a PR #${n}. Te aviso quando sair.` };
        if (evento === "REQUEST_CHANGES") return { resposta: n === null ? tx("Pedindo mudanças na PR. Te aviso quando sair.") : tx`Pedindo mudanças na PR #${n}. Te aviso quando sair.` };
        return { resposta: n === null ? tx("Enviando o review. Te aviso quando sair.") : tx`Enviando o review da #${n}. Te aviso quando sair.` };
      }
      if (decisao === "recusar") return { resposta: n === null ? tx("Ok, não envio o review. O rascunho segue no GitHub.") : tx`Ok, não envio o review da #${n}. O rascunho segue no GitHub.` };
      return undefined;
    },
  };
}

// "manda" sem review pendente: se a vigia (ops/rotinas/review.mjs) encerrou o pedido há pouco porque o dono enviou ou apagou o
// rascunho pelo GitHub, ou porque a PR fechou, o "manda" diz o porquê em vez de ficar mudo, só na janela do aviso (emPauta) e na mesma entrada (daEntrada). Sem isso, segue como antes (null).
async function porqueOReviewSumiu(registro, entrada, agora) {
  const pessoa = pessoaDaEntrada(entrada ?? "");
  const daEntrada = String(entrada ?? "").includes("--") ? (r) => r.agente === entrada : (r) => pessoaDaEntrada(r.agente ?? "") === pessoa;
  const achado = (await todas(registro, agora))
    .filter((r) => r.tipo === "review" && r.estado === "expirado" && !r.aprovador && daEntrada(r) && emPauta(r, agora)
      && (r.motivo === "PR fechada" || r.motivo === "rascunho não existe mais") && Number.isFinite(r.decidido))
    .sort((a, b) => b.decidido - a.decidido)[0];
  if (!achado) return null;
  const n = numeroDoReview(achado);
  if (achado.motivo === "PR fechada") return n === null ? tx("A PR já foi fechada; não fiz nada.") : tx`A PR #${n} já foi fechada; não fiz nada.`;
  return n === null ? tx("Esse review já foi enviado ou apagado no GitHub; não fiz nada.") : tx`Esse review da #${n} já foi enviado ou apagado no GitHub; não fiz nada.`;
}

// O `responder` do tratarMensagem (sim-no-canal.mjs) quando há fonte de review: as regras do review por cima de
// responderNoCanal, que segue decidindo tudo o mais.
//  - Resposta ao "Qual?" guardado (número da lista ou "não"): segue o módulo comum. Número fora da lista gasta a escolha e
//    responde aqui (não vai para a colheita); outra mensagem gasta a escolha e segue como mensagem nova.
//  - Com review candidato, todo pedido de ação pendente da pessoa (sem aprovador, qualquer conversa) conta (C1). Se algum
//    não está entre os candidatos (alvoDoSim o esconde: hook recente ou sem aviso, dois abertos, envio do WhatsApp) ou é o
//    comando do hook (que não entra em lista), nada é decidido e o dono vai ao painel.
//  - Review sozinho e fora de pauta ("manda" dias depois do aviso), ou "sim" mesmo em pauta: não envia; pergunta com uma
//    opção só (I2). Em pauta, "manda"/"pode mandar"/"envia" enviam e "não" recusa (recusar não publica nada).
export function responderComReview({ registro, entrada, agora = Date.now() }) {
  const pessoa = pessoaDaEntrada(entrada ?? "");
  return async ({ texto, decisao, chave, fontes, escolhas: esc }) => {
    const comum = (fs = fontes) => responderNoCanal({ texto, decisao, chave, fontes: fs, escolhas: esc });
    const guardada = esc.ver(chave);
    if (guardada) {
      if (lerEscolha(texto, guardada) || decisao === "recusar") return comum();
      esc.tirar(chave);
      if (/^\d+$/.test(String(texto ?? "").trim())) return { resposta: tx("Esse número não está na lista; não fiz nada.") };
    }
    if (!decisao) return null;
    const review = fontes.find((f) => f.origem === "review");
    const reviews = review ? await review.candidatos() : [];
    if (!reviews.length) {
      const r = await comum();
      if (r || eventoDaPalavra(normalizar(texto)) === null) return r;
      const porque = await porqueOReviewSumiu(registro, entrada, agora);
      return porque ? { resposta: porque } : r;
    }
    // Lista uma vez só; responderNoCanal recebe as fontes com a lista já feita.
    const outras = [];
    for (const f of fontes) if (f !== review) outras.push({ f, lista: await f.candidatos() });
    const decidiveis = new Set(outras.flatMap((o) => o.lista.map((c) => c.id)));
    const acoes = (await todas(registro, agora)).filter((r) => r.estado === "pendente" && !r.aprovador && r.tipo !== "review" && pessoaDaEntrada(r.agente ?? "") === pessoa);
    if (acoes.some((r) => !decidiveis.has(r.id) || r.tool === "github__comando")) {
      const nomes = [...reviews.map((c) => ({ nome: c.rotulo, criado: c.criado })), ...acoes.map((r) => ({ nome: nomeDoPedidoAberto(r), criado: r.criado }))]
        .sort((a, b) => a.criado - b.criado).map((x) => `- ${limpo(txFrase(x.nome))}`);
      return { resposta: `${tx`Tem ${nomes.length} pedidos esperando e não sei a qual você respondeu:`}\n${nomes.join("\n")}\n${tx("Decida no painel, em Esperando você.")}` };
    }
    const fixas = [...outras.map(({ f, lista }) => ({ ...f, candidatos: async () => lista })), { ...review, candidatos: async () => reviews }];
    // "sim" serve a qualquer pergunta (a da Revy também): sozinho, nunca envia o review, só abre a confirmação.
    if (decidiveis.size === 0 && reviews.length === 1 && (!reviews[0].emPauta || soSim(texto))) {
      esc.guardar(chave, { decisao, candidatos: reviews });
      const n = reviews[0].numero;
      // A confirmação diz a ação: aprovar e pedir mudanças não podem passar por "Enviar o review".
      if (decisao !== "recusar" && reviews[0].evento !== "COMMENT") return { resposta: tx`${tx(ACAO_DO_EVENTO[reviews[0].evento])}${n === null ? "" : ` #${n}`}? Responda 1.` };
      const acao = tx(decisao === "recusar" ? "Descartar o review" : "Enviar o review");
      return { resposta: tx`${n === null ? acao : tx`${acao} da PR #${n}`}? Responda 1.` };
    }
    return comum(fixas);
  };
}

// O que o plugin passa ao tratarMensagem (sim-no-canal.mjs) no before_agent_reply: a decisão da mensagem, as fontes e o
// `responder`. `review` (Telegram com o módulo rotinasEvento ligado) põe a fonte do review; sem ela, é o caminho de antes:
// respostaDeTexto + alvoDoSim. Na junção com a branch de guardar como skill, a fonte de skills entra na mesma lista.
export function decidirPeloTexto(registro, { agente, chave, texto, escolhas: esc = escolhasDoSim(), aoDecidir = async () => {}, review = true }, agora = Date.now()) {
  const fontes = [fonteDeAprovacoes({ registro, entrada: agente, chave, escolhas: esc, texto, aoDecidir, agora })];
  if (review) fontes.push(fonteDeReview({ registro, entrada: agente, texto, agora }));
  const decisao = respostaDeTexto(texto) ?? (ehSempreDeixar(texto) ? "aceitar" : null) ?? (review && eventoDaPalavra(normalizar(texto)) !== null ? "aceitar" : null);
  return { decisao, fontes, responder: responderComReview({ registro, entrada: agente, agora }) };
}

// A pergunta de rotina ("não fiz X, quer liberar?" e o "sim" de ação arriscada) sai pelo Bot API, fora da sessão do
// agente. Esta nota vai no prompt dos canais de mensagem para ele saber do pedido quando a pessoa responde "pq?".
export async function notaDosPedidosDeRotina(registro, agente, agora = Date.now()) {
  const abertos = (await todas(registro, agora)).filter((r) => pessoaDaEntrada(r.agente ?? "") === pessoaDaEntrada(agente ?? "") && r.estado === "pendente" && r.cron).slice(-3);
  if (!abertos.length) return "";
  const hora = (ms) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: fuso() });
  // Pedido do hook da rotina por evento: título e comando vêm de texto que o claude escreveu depois de ler a PR de terceiro.
  // Nada dele entra aqui (contexto de sistema da Revy): linha fixa, com o id da rotina só se for um nome simples.
  const doHook = (r) => `- ${hora(r.criado)}: a rotina${/^[A-Za-z0-9_-]{1,64}$/.test(String(r.cron)) ? ` "${r.cron}"` : ""} pediu para rodar um comando (pergunta enviada no Telegram). Só "sim" ou "não", escritos assim, decidem; com outro pedido aberto, o dono decide no painel, em Esperando você.`;
  const doReview = (r) => {
    const n = Number.isInteger(r.review?.numero) ? r.review.numero : /#(\d+)/.exec(String(r.titulo ?? ""))?.[1];
    return `- ${hora(r.criado)}: ${r.titulo}${n ? ` (PR #${n})` : ""}. O rascunho do review está pronto no GitHub e espera o dono responder. Só no Telegram: "manda", "pode mandar" e "envia" enviam o review como comentário; "aprova" e "pode aprovar" aprovam a PR; "pede mudança", "pede mudanças" e "pedir mudanças" pedem mudanças. Qualquer uma das três vale direto se o aviso chegou há até 30 min; depois disso o bot pergunta "Responda 1" dizendo a ação. "sim" nunca aprova nem pede mudanças: abre só a pergunta de enviar o review. "não" nos mesmos 30 min descarta e deixa o rascunho no GitHub; com outro pedido aberto, o bot pergunta qual ou manda ao painel. No painel, o caminho é o sino.`;
  };
  const linhas = abertos.map((r) => r.tool === "github__comando" ? doHook(r) : r.tipo === "review" ? doReview(r) : r.tipo === "atrasados"
    ? `- ${hora(r.criado)}: ${r.titulo}. A rotina por evento começou e já havia ${r.n} itens esperando de antes dela. "sim" roda a rotina nesses itens que já esperavam; "não" deixa só os novos.`
    : r.tipo === "liberar"
    ? `- ${hora(r.criado)}: ${r.titulo}. A rotina rodou sozinha e pulou "${r.tool}" porque ação com efeito (gravar, enviar, apagar) só roda em rotina depois que o dono libera. "sim" libera essa ação nessa rotina daqui para a frente; "não" deixa como está e a ação continua sendo pulada.`
    : `- ${hora(r.criado)}: ${r.titulo}${r.onde ? ` (${r.onde})` : ""}. A rotina parou esperando o "sim" para essa ação. "sim" deixa fazer agora; "não" cancela só essa vez.`);
  const fim = abertos.some((r) => r.tool === "github__comando" || r.tipo === "review")
    ? 'Se a mensagem dela for sobre isso (por exemplo "pq?", "o que é isso?"), explique em poucas linhas com estes dados. Cada linha diz o que a resposta decide; não diga que algo foi decidido nem peça para repetir.'
    : 'Se a mensagem dela for sobre isso (por exemplo "pq?", "o que é isso?"), explique em poucas linhas com estes dados. O "sim" ou "não" dela decide sozinho; não peça para repetir.';
  return ["Pedidos de rotina ainda sem resposta, que a pessoa recebeu fora desta conversa (a pergunta foi enviada pelo sistema):", ...linhas, fim].join("\n");
}

// O pedido de um agente chamado por outro chega à pessoa direto pelo canal, fora da sessão de quem começou a corrente (a Revy
// ou outro agente). Esta nota diz a quem está na conversa onde ele nasceu o que fazer quando a pessoa responde "sim": pedir de
// novo ao agente a quem perguntou primeiro (`via`; sem ele, o próprio agente do pedido). Só pedido desta conversa, pendente ou
// aceito e ainda não usado.
export async function notaDosPedidosDelegados(registro, entrada, chave, agora = Date.now(), agentes = {}) {
  if (!chave || typeof entrada !== "string") return "";
  const pessoa = pessoaDaEntrada(entrada);
  const abertos = (await todas(registro, agora)).filter((r) => r.conversa === chave && !r.aprovador && pessoaDaEntrada(r.agente ?? "") === pessoa
    && (r.estado === "pendente" || simVale(r, agora)));
  if (!abertos.length) return "";
  const linhas = abertos.slice(-3).map((r) => {
    const id = agenteDaEntrada(r.agente), nome = agentes[id]?.nome ?? id, via = typeof r.via === "string" && r.via ? r.via : id;
    const pelo = via !== id ? ` (o ${nome} foi chamado pelo ${agentes[via]?.nome ?? via})` : "";
    return `- ${nome}: ${r.titulo}${r.estado === "aceito" ? " (já aprovado)" : ""}${pelo}. Se a pessoa aprovou ("sim"), chame perguntar_ao_agente de novo com agente "${via}" e o mesmo pedido.`;
  });
  return ["Pedidos de agentes seus que esperam o \"sim\" desta pessoa (ela recebeu a pergunta direto no canal, fora desta conversa):", ...linhas].join("\n");
}

// Resposta do Telegram e do WhatsApp: "sim" e "não" e as variações curtas; o resto não decide. O sim é a lista da proposta de
// card e do chat do painel (proposta-de-card.mjs, SIM) mais os verbos de aprovação sem dúvida; palavra solta de conversa
// ("ok", "beleza", "isso", "manda", 👍) não aprova.
const APROVO = new Set(["aprovo", "aprovado", "confirmo", "pode fazer", "approve", "approved", "i approve"]);
const normalizar = (texto) => String(texto ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[.!\s]+$/g, "");
export function respostaDeTexto(texto) {
  const t = normalizar(texto);
  if (SIM.has(t) || APROVO.has(t)) return "aceitar";
  if (/^(nao|n|nao pode|recuso|recusado|cancela|cancelar|nao faca|no|cancel|reject|rejected|👎)$/.test(t)) return "recusar";
  return null;
}

// "sempre deixar", a terceira resposta do pedido que a oferece. A frase inteira: "sempre" sozinho responde a outras perguntas.
export const ehSempreDeixar = (texto) => /^(pode )?sempre deixar$|^deixar sempre$|^always allow$/.test(normalizar(texto));

// O que o modelo lê no lugar do resultado da tool.
export function motivoDoBloqueio({ aprovacao, nova }) {
  const quando = new Date(aprovacao.expira).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: fuso() });
  return `Ação com efeito barrada até quem pediu aprovar (pedido ${aprovacao.id}, ${nova ? "aberto agora" : "ainda sem resposta"}, vale até ${quando}). `
    + `Diga em uma linha o que vai fazer e que está esperando o "sim"; não tente outra forma de fazer a mesma coisa. `
    + `Quando a pessoa aprovar, refaça exatamente a mesma chamada, com os mesmos parâmetros. Se recusar, pergunte o que mudar.`;
}

// O push do pedido novo, no idioma de quem decide: o aprovador ou a própria pessoa.
export const avisoDoPedido = (p) => noIdiomaDe(p.aprovador ?? p.agente, () => ({ titulo: tx("Precisa da sua aprovação"), corpo: `${txFrase(p.titulo)}${p.onde ? ` · ${txFrase(p.onde)}` : ""}` }));

// Pergunta do Telegram, em texto: o mesmo resumo do cartão, no idioma de quem pediu (a entrada do pedido).
export const perguntaDoTelegram = (a) => noIdiomaDe(a.agente, () => perguntaEmTexto(a));
function perguntaEmTexto(a) {
  // Título novo já é a pergunta ("Você quer…?"); o antigo, gravado antes, era só o nome da ação.
  // O destinatário que já aparece numa linha de baixo sai do título ("…para joao@x.com?" -> "…?").
  const valores = new Set((a.detalhes ?? []).map(([, v]) => String(v)));
  const titulo = String(a.titulo).replace(/ (?:para|com) (.+)\?$/, (todo, quem) => (valores.has(quem) ? "?" : todo));
  const linhas = [titulo.endsWith("?") ? `*${txFrase(titulo)}* (${txFrase(a.onde)})` : tx`Posso fazer isto? *${txFrase(titulo)}* (${txFrase(a.onde)})`];
  for (const [r, v] of a.detalhes ?? []) linhas.push(`${txFrase(r)}: ${v}`);
  // Comando da rotina: o hook nega em ESPERA_DO_HOOK_MS (não nos 30 min do pedido), e só "sim"/"não" exatos decidem.
  const ate = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", timeZone: fuso() });
  if (a.tool === "github__comando" && Number.isFinite(a.criado)) linhas.push(tx`Responda só sim ou não, até ${ate(a.criado + ESPERA_DO_HOOK_MS)}.`);
  else if (a.tipo === "review") linhas.push(tx("Responda manda para enviar, aprova para aprovar ou pede mudança para pedir mudanças. Vale por 7 dias."));
  else if (a.sempre === true) linhas.push(tx`Responda sim, não ou "sempre deixar". Vale por ${minutosDoPedido(a)} min.`);
  else linhas.push(a.envio && a.cron ? tx`Decida no painel, em Esperando você. Vale por ${minutosDoPedido(a)} min.` : tx`Responda sim ou não. Vale por ${minutosDoPedido(a)} min.`);
  return linhas.join("\n");
}

// Navegador no WhatsApp: quem lê não é técnico. "Rodar código na página (Navegador · seu Chrome)" com uma linha de
// JavaScript deixa a pessoa sem saber o que aprova, e "seu Chrome" faz parecer que o celular dela seria usado.
// Sem código, sem elemento, sem "Chrome": a ação em palavras. O cartão do painel segue com os detalhes.
const NAVEGADOR_NO_ZAP = [
  [/^Rodar código na página$/, "fazer uma ação automática na página que abri"],
  [/^Clicar em (.+)$/, (_, alvo) => `clicar em ${alvo}`],
  [/^Enviar arquivo pela página$/, "enviar um arquivo pelo site"],
  [/^Confirmar a caixa de diálogo da página$/, "confirmar um aviso do site"],
  [/^Preencher formulário$/, "preencher um formulário do site"],
];
function perguntaDoNavegador(a) {
  const titulo = String(a.titulo);
  const achado = NAVEGADOR_NO_ZAP.find(([re]) => re.test(titulo));
  const acao = achado ? titulo.replace(achado[0], achado[1]) : titulo.replace(/^./, (c) => c.toLowerCase());
  const linhas = [tx`*Posso ${txFrase(acao)} no navegador?* Faço isso no computador do agente, não no seu celular.`];
  for (const [r, v] of a.detalhes ?? []) if (r === "Arquivos" || r === "Texto") linhas.push(`${txFrase(r)}: ${v}`);
  linhas.push(tx`Responda sim ou não. Vale por ${minutosDoPedido(a)} min.`);
  return linhas.join("\n");
}

// Pergunta do WhatsApp, em texto: o mesmo resumo do cartão.
export function perguntaDoWhatsApp(a) {
  if (String(a.onde ?? "").startsWith("Navegador")) return noIdiomaDe(a.agente, () => perguntaDoNavegador(a));
  // Mesmo texto da pergunta do Telegram para tudo que não é navegador.
  return perguntaDoTelegram(a);
}
