// A lista fechada do que um agente pode fazer sem o "sim" (regra em autonomia.mjs). Ação fora daqui pede sempre.
// Os nomes e os campos são os da Composio (docs.composio.dev/toolkits e o esquema que o adaptador guarda em
// estado/cache/composio-definicoes.json). Cada ação diz o que faz com cada campo:
//
//   pessoas    e-mails de quem recebe. O valor inteiro tem de ser um endereço ASCII
//   recursos   { campo: tipo }: onde a ação escreve (planilha, documento, agenda, canal, pasta), pelo id
//   repo       owner e repo, os dois
//   livres     conteúdo, que não diz para onde vai
//   valores    { campo: (valor) => pode? }
//   exige      campos que têm de vir, com valor aceito em `valores`
//   destino    precisa de ao menos uma pessoa
//   ler        o destino está no servidor (rascunho, evento, mensagem): qual leitura faz (destinos-lidos.mjs)
//
// Campo que não está escrito na ação, com qualquer valor, pede: parâmetro novo da Composio não passa calado.
// Ficam de fora de propósito: apagar, lixeira, dinheiro, compartilhar, permissão, publicar em rede social, tornar público, juntar
// PR, gravar código direto no repositório, regra e encaminhamento de e-mail, e toda escrita de MCP próprio ou login direto.
import { emailInteiro } from "./destino-escrito.mjs";

const lista = (s) => s.trim().split(/\s+/).filter(Boolean);
const um = (...vs) => (v) => vs.includes(v);
const EU = { user_id: um("me"), userId: um("me") };
const SEM_LIXEIRA = (v) => Array.isArray(v) && v.every((x) => typeof x === "string" && !/^(trash|spam)$/i.test(x));
const ICONE = (v) => typeof v === "string" && v.length <= 16 && !/[:/.]/.test(v);

const ID = /^[A-Za-z0-9][A-Za-z0-9_=+/:-]{0,511}$/;
const comum = (tipo, re = ID) => (v) => { const s = typeof v === "number" && Number.isSafeInteger(v) ? String(v) : v; return typeof s === "string" && re.test(s) ? `${tipo}:${s}` : null; };
// O id de cada tipo de recurso, na forma única em que ele é guardado. null: não é um id legível. "": é da própria conta.
export const RECURSOS = {
  drive: (v) => comum("drive", /^[A-Za-z0-9_-]{10,200}$/)(v),
  pasta: (v) => (v === "root" ? "" : RECURSOS.drive(v)),
  agenda: (v) => (v === "primary" ? "" : emailInteiro(v) ? `agenda:${v.toLowerCase()}` : null),
  agendaOutlook: comum("agenda-outlook"),
  notion: (v) => (typeof v === "string" && /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(v) ? `notion:${v.replace(/-/g, "").toLowerCase()}` : null),
  canal: (v) => { const s = typeof v === "string" ? v.replace(/^#/, "") : ""; return /^[CGDU][A-Z0-9]{5,20}$/.test(s) ? `canal:${s}` : /^[a-z0-9][a-z0-9_-]{0,79}$/.test(s) ? `canal:${s}` : null; },
  linear: comum("linear"), todoist: comum("todoist"), trello: comum("trello"), asana: comum("asana"), clickup: comum("clickup"),
  pastaOutlook: (v) => (/^(archive|inbox)$/i.test(String(v)) ? "" : null),
};

const acao = ({ pessoas = "", livres = "", recursos = {}, valores = {}, ...resto }) => ({ pessoas: lista(pessoas), livres: new Set(lista(livres)), recursos, valores, ...resto });
const TEXTO_DO_EMAIL = "subject body message_body is_html attachment include_signature timezone";
const DO_EVENTO = "summary location timezone recurrence description end_datetime start_datetime start_date end_date create_meeting_room event_duration_hour event_duration_minutes transparency send_updates exclude_organizer reminders";
const VALORES_DO_EVENTO = {
  visibility: um("default", "private", "confidential"), eventType: um("default"), guestsCanModify: um(false), guestsCanInviteOthers: um(false), guestsCanSeeOtherGuests: um(true, false),
  guests_can_modify: um(false), guests_can_invite_others: um(false), guests_can_see_other_guests: um(true, false), anyone_can_add_self: um(false), status: um("confirmed", "tentative"),
};
const documento = (campo, livres) => acao({ recursos: { [campo]: "drive" }, livres });
const RESPOSTA_DA_PLANILHA = "include_values_in_response includeValuesInResponse responseValueRenderOption responseDateTimeRenderOption response_value_render_option response_datetime_render_option response_ranges response_include_grid_data include_spreadsheet_in_response";
const planilha = (campo, livres) => acao({ recursos: { [campo]: "drive" }, livres: `${livres} ${RESPOSTA_DA_PLANILHA}` });
const notion = (campo, livres, valores = {}) => acao({ recursos: { [campo]: "notion" }, livres, valores: { icon: ICONE, ...valores } });
const noRepo = (livres, valores = {}) => acao({ repo: true, livres, valores });
const DA_ISSUE = "title body labels assignee assignees milestone type issue_number";
const DA_TAREFA_GOOGLE = "title notes due status completed tasklist_id task_id";

export const ACOES = {
  // ---- e-mail ----
  GMAIL_SEND_EMAIL: acao({ pessoas: "recipient_email to extra_recipients cc bcc", livres: TEXTO_DO_EMAIL, valores: EU, destino: true }),
  GMAIL_REPLY_TO_THREAD: acao({ pessoas: "recipient_email to extra_recipients cc bcc", livres: `thread_id ${TEXTO_DO_EMAIL}`, valores: EU, destino: true }),
  GMAIL_FORWARD_MESSAGE: acao({ pessoas: "recipients cc bcc", livres: "message_id additional_text include_signature", valores: EU, destino: true }),
  GMAIL_SEND_DRAFT: acao({ livres: "draft_id", valores: EU, destino: true, ler: "gmail-rascunho" }),
  // O rascunho não chega a ninguém; quem o manda (SEND_DRAFT) relê para quem ele vai.
  GMAIL_CREATE_EMAIL_DRAFT: acao({ livres: `recipient_email to extra_recipients cc bcc thread_id ${TEXTO_DO_EMAIL}`, valores: EU }),
  GMAIL_UPDATE_DRAFT: acao({ pessoas: "recipient_email to extra_recipients cc bcc", livres: `draft_id thread_id ${TEXTO_DO_EMAIL}`, valores: EU }),
  GMAIL_ADD_LABEL_TO_EMAIL: acao({ livres: "message_id remove_label_ids", valores: { ...EU, add_label_ids: SEM_LIXEIRA } }),
  GMAIL_BATCH_MODIFY_MESSAGES: acao({ livres: "messageIds removeLabelIds", valores: { ...EU, addLabelIds: SEM_LIXEIRA } }),
  GMAIL_MODIFY_THREAD_LABELS: acao({ livres: "thread_id remove_label_ids", valores: { ...EU, add_label_ids: SEM_LIXEIRA } }),
  GMAIL_CREATE_LABEL: acao({ livres: "label_name text_color background_color label_list_visibility message_list_visibility", valores: EU }),
  GMAIL_UPDATE_LABEL: acao({ livres: "id name color labelListVisibility messageListVisibility", valores: EU }),
  GMAIL_UNTRASH_MESSAGE: acao({ livres: "message_id", valores: EU }),
  OUTLOOK_SEND_EMAIL: acao({ pessoas: "to cc_emails bcc_emails", livres: "to_name subject body is_html attachment save_to_sent_items", valores: EU, destino: true }),
  OUTLOOK_REPLY_EMAIL: acao({ pessoas: "cc_emails bcc_emails", livres: "message_id comment is_html attachment", valores: EU, destino: true, ler: "outlook-resposta" }),
  OUTLOOK_REPLY_ALL: acao({ livres: "message_id comment", valores: EU, destino: true, ler: "outlook-todos" }),
  OUTLOOK_FORWARD_MESSAGE: acao({ pessoas: "to_recipients", livres: "message_id comment", valores: EU, destino: true }),
  OUTLOOK_SEND_DRAFT: acao({ livres: "message_id", valores: EU, destino: true, ler: "outlook-rascunho" }),
  OUTLOOK_CREATE_DRAFT: acao({ livres: "to_recipients cc_recipients bcc_recipients subject body is_html attachment", valores: EU }),
  OUTLOOK_CREATE_DRAFT_REPLY: acao({ livres: "message_id comment cc_emails bcc_emails", valores: EU }),
  OUTLOOK_UPDATE_EMAIL: acao({ livres: "message_id is_read categories flag importance", valores: EU }),
  OUTLOOK_MOVE_MESSAGE: acao({ recursos: { destination_id: "pastaOutlook" }, livres: "message_id", valores: EU }),
  OUTLOOK_BATCH_MOVE_MESSAGES: acao({ recursos: { destination_id: "pastaOutlook" }, livres: "message_ids", valores: EU }),
  // ---- agenda ----
  GOOGLECALENDAR_CREATE_EVENT: acao({ pessoas: "attendees", recursos: { calendar_id: "agenda" }, livres: DO_EVENTO, valores: VALORES_DO_EVENTO }),
  // Mudar um evento chega a quem já está nele: os convidados de hoje são lidos e conferidos.
  GOOGLECALENDAR_UPDATE_EVENT: acao({ pessoas: "attendees", recursos: { calendar_id: "agenda" }, livres: `event_id ${DO_EVENTO}`, valores: VALORES_DO_EVENTO, ler: "google-evento" }),
  GOOGLECALENDAR_PATCH_EVENT: acao({ pessoas: "attendees", recursos: { calendar_id: "agenda" }, livres: `event_id start_time end_time color_id ${DO_EVENTO}`, valores: VALORES_DO_EVENTO, ler: "google-evento" }),
  OUTLOOK_CALENDAR_CREATE_EVENT: acao({ pessoas: "attendees_info", recursos: { calendar_id: "agendaOutlook" }, livres: "subject body is_html show_as location time_zone categories importance is_all_day recurrence start_datetime end_datetime is_online_meeting online_meeting_provider", valores: EU }),
  OUTLOOK_UPDATE_CALENDAR_EVENT: acao({ pessoas: "attendees", livres: "event_id subject body show_as location time_zone categories is_all_day recurrence start_datetime end_datetime", valores: EU, ler: "outlook-evento" }),
  // ---- tarefas ----
  GOOGLETASKS_INSERT_TASK: acao({ livres: `${DA_TAREFA_GOOGLE} task_parent task_previous`, valores: { deleted: um(false), hidden: um(false) } }),
  GOOGLETASKS_UPDATE_TASK: acao({ livres: DA_TAREFA_GOOGLE }),
  GOOGLETASKS_PATCH_TASK: acao({ livres: `id ${DA_TAREFA_GOOGLE}`, valores: { deleted: um(false), hidden: um(false) } }),
  GOOGLETASKS_CREATE_TASK_LIST: acao({ livres: "tasklist_title" }),
  OUTLOOK_CREATE_TASK: acao({ livres: "todo_task_list_id title body categories importance dueDateTime reminderDateTime", valores: EU }),
  OUTLOOK_UPDATE_TODO_TASK: acao({ livres: "todo_task_list_id task_id title body status categories importance dueDateTime reminderDateTime completedDateTime", valores: EU }),
  TODOIST_CREATE_TASK: acao({ recursos: { project_id: "todoist", section_id: "todoist", parent_id: "todoist" }, livres: "content description labels priority order due_date due_datetime due_string due_lang duration duration_unit" }),
  TODOIST_UPDATE_TASK: acao({ recursos: { task_id: "todoist" }, livres: "content description labels priority due_date due_datetime due_string due_lang duration duration_unit deadline_date" }),
  TODOIST_CLOSE_TASK: acao({ livres: "task_id" }),
  LINEAR_CREATE_LINEAR_ISSUE: acao({ recursos: { team_id: "linear", project_id: "linear", assignee_id: "linear" }, livres: "title description priority estimate due_date state_id label_ids cycle_id parent_id" }),
  LINEAR_UPDATE_ISSUE: acao({ recursos: { issueId: "linear", teamId: "linear", projectId: "linear", assigneeId: "linear" }, livres: "title description priority estimate dueDate stateId labelIds cycleId parentId" }),
  LINEAR_CREATE_LINEAR_COMMENT: acao({ recursos: { issueId: "linear" }, livres: "body" }),
  TRELLO_ADD_CARDS: acao({ recursos: { idList: "trello", idBoard: "trello" }, livres: "name desc due pos idLabels" }),
  TRELLO_ADD_CARDS_ACTIONS_COMMENTS_BY_ID_CARD: acao({ recursos: { idCard: "trello" }, livres: "text" }),
  ASANA_CREATE_SUBTASK: acao({ recursos: { task_gid: "asana", assignee: "asana" }, livres: "name notes due_at due_on completed" }),
  ASANA_CREATE_TASK_COMMENT: acao({ recursos: { task_id: "asana" }, livres: "text" }),
  CLICKUP_CREATE_TASK: acao({ recursos: { list_id: "clickup" }, livres: "name description status priority tags parent due_date due_date_time start_date start_date_time time_estimate", valores: { notify_all: um(false) } }),
  // ---- documentos, planilhas e arquivos (o novo nasce privado, na conta) ----
  GOOGLEDOCS_CREATE_DOCUMENT: acao({ livres: "title text" }),
  GOOGLEDOCS_CREATE_DOCUMENT2: acao({ livres: "title" }),
  GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN: acao({ livres: "title markdown_text" }),
  GOOGLEDOCS_INSERT_TEXT_ACTION: documento("document_id", "tab_id segment_id append_to_end text_to_insert insertion_index"),
  GOOGLEDOCS_REPLACE_ALL_TEXT: documento("document_id", "tab_ids find_text match_case replace_text search_by_regex"),
  GOOGLEDOCS_UPDATE_DOCUMENT_MARKDOWN: documento("id", "tab_id markdown"),
  GOOGLEDOCS_UPDATE_DOCUMENT_SECTION_MARKDOWN: documento("document_id", "tab_id start_index end_index markdown_text"),
  GOOGLEDOCS_UPDATE_EXISTING_DOCUMENT: documento("document_id", "edit_docs"),
  GOOGLEDOCS_CREATE_TAB: documento("document_id", "tab_properties"),
  GOOGLEDOCS_INSERT_TABLE_ACTION: documento("documentId", "rows columns index tabId segmentId insertAtEndOfSegment"),
  GOOGLESHEETS_CREATE_GOOGLE_SHEET1: acao({ recursos: { folder_id: "pasta" }, livres: "title" }),
  GOOGLESHEETS_SHEET_FROM_JSON: acao({ livres: "title sheet_json sheet_name" }),
  GOOGLESHEETS_ADD_SHEET: planilha("spreadsheet_id", "title properties force_unique"),
  GOOGLESHEETS_BATCH_UPDATE: planilha("spreadsheet_id", "values sheet_name first_cell_location value_input_option"),
  GOOGLESHEETS_UPDATE_VALUES_BATCH: planilha("spreadsheet_id", "data valueInputOption"),
  GOOGLESHEETS_VALUES_UPDATE: planilha("spreadsheet_id", "range values major_dimension auto_expand_sheet value_input_option"),
  GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND: planilha("spreadsheetId", "range values majorDimension insertDataOption valueInputOption"),
  GOOGLESHEETS_UPSERT_ROWS: planilha("spreadsheetId", "rows headers keyColumn sheetName strictMode tableStart key_column_index normalization_message"),
  GOOGLESHEETS_CREATE_SPREADSHEET_ROW: planilha("spreadsheet_id", "sheet_id sheet_name insert_index inherit_from_before"),
  GOOGLESHEETS_CREATE_SPREADSHEET_COLUMN: planilha("spreadsheet_id", "sheet_id sheet_name insert_index inherit_from_before"),
  GOOGLESHEETS_FORMAT_CELL: planilha("spreadsheet_id", "red blue green bold italic underline strikethrough range fontSize font_family sheet_name worksheet_id text_color background_color background_alpha border_color border_style start_row_index end_row_index start_column_index end_column_index number_format_type number_format_pattern horizontal_alignment vertical_alignment wrap_strategy"),
  GOOGLEDRIVE_CREATE_FOLDER: acao({ recursos: { parent_id: "pasta" }, livres: "name" }),
  GOOGLEDRIVE_CREATE_FILE: acao({ recursos: { parents: "pasta" }, livres: "name mimeType description starred fields file_to_upload" }),
  GOOGLEDRIVE_CREATE_FILE_FROM_TEXT: acao({ recursos: { parent_id: "pasta" }, livres: "file_name mime_type text_content" }),
  GOOGLEDRIVE_UPLOAD_FILE: acao({ recursos: { folder_to_upload_to: "pasta" }, livres: "file_to_upload" }),
  GOOGLEDRIVE_EDIT_FILE: documento("file_id", "content mime_type"),
  GOOGLESLIDES_CREATE_PRESENTATION: acao({ livres: "title locale pageSize" }),
  GOOGLESLIDES_CREATE_SLIDES_MARKDOWN: acao({ livres: "title markdown_text" }),
  NOTION_CREATE_NOTION_PAGE: notion("parent_id", "title markdown"),
  NOTION_ADD_PAGE_CONTENT: notion("parent_block_id", "content_block after"),
  NOTION_ADD_MULTIPLE_PAGE_CONTENT: notion("parent_block_id", "content_blocks after"),
  NOTION_APPEND_TEXT_BLOCKS: notion("block_id", "children after"),
  NOTION_APPEND_TASK_BLOCKS: notion("block_id", "children after"),
  NOTION_APPEND_BLOCK_CHILDREN: notion("block_id", "children after"),
  NOTION_INSERT_ROW_DATABASE: notion("database_id", "properties child_blocks"),
  NOTION_UPDATE_ROW_DATABASE: notion("row_id", "properties", { delete_row: um(false) }),
  NOTION_UPDATE_PAGE: notion("page_id", "properties", { archived: um(false) }),
  NOTION_UPDATE_PAGE_MARKDOWN: notion("page_id", "update_content", { type: um("update_content") }),
  // ---- conversa da equipe ----
  SLACK_SEND_MESSAGE: acao({ recursos: { channel: "canal" }, livres: "markdown_text fallback_text thread_ts", valores: { reply_broadcast: um(false), unfurl_links: um(false), unfurl_media: um(false) }, semLink: true }),
  // ---- repositório ----
  GITHUB_CREATE_AN_ISSUE: noRepo(DA_ISSUE),
  GITHUB_UPDATE_AN_ISSUE: noRepo(`${DA_ISSUE} state state_reason`),
  GITHUB_CLOSE_ISSUE: noRepo("issue_number state_reason"),
  GITHUB_REOPEN_ISSUE: noRepo("issue_number"),
  GITHUB_CREATE_AN_ISSUE_COMMENT: noRepo("issue_number body"),
  GITHUB_UPDATE_AN_ISSUE_COMMENT: noRepo("comment_id body"),
  GITHUB_ADD_LABELS_TO_AN_ISSUE: noRepo("issue_number labels"),
  GITHUB_CREATE_BRANCH: noRepo("branch_name sha"),
  GITHUB_CREATE_A_PULL_REQUEST: noRepo("title body head base draft issue"),
  GITHUB_UPDATE_A_PULL_REQUEST: noRepo("pull_number title body state"),
  GITHUB_CREATE_A_REPLY_FOR_A_REVIEW_COMMENT: noRepo("pull_number comment_id body"),
  GITHUB_CREATE_A_REVIEW_FOR_A_PULL_REQUEST: noRepo("pull_number commit_id body comments", { event: um("COMMENT") }),
  // Sem `private: true` o repositório nasce público.
  GITHUB_CREATE_A_REPOSITORY_FOR_THE_AUTHENTICATED_USER: acao({ livres: "name description auto_init gitignore_template license_template has_issues has_projects has_wiki", valores: { private: um(true), is_template: um(false), has_discussions: um(false) }, exige: ["private"] }),
};

// O nome da ação na Composio, em maiúsculas (o gateway muda a caixa), ou null: só `composio…__`, nunca login direto nem MCP próprio.
export const acaoDaComposio = (toolName) => /^composio(?:_[a-z0-9-]+)?__(?!acao_)([a-z][a-z0-9_]*)$/i.exec(String(toolName ?? ""))?.[1].toUpperCase() ?? null;
export function acaoLivre(toolName) {
  const slug = acaoDaComposio(toolName);
  return slug && Object.hasOwn(ACOES, slug) ? { slug, app: slug.split("_")[0].toLowerCase(), ...ACOES[slug] } : null;
}

const vazio = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const NOME_NO_GITHUB = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9_-])?$/;
export const repoInteiro = (dono, repo) => (typeof dono === "string" && typeof repo === "string" && NOME_NO_GITHUB.test(dono) && !dono.includes(".") && NOME_NO_GITHUB.test(repo) && !/\.git$/i.test(repo) ? `repo:${dono}/${repo}`.toLowerCase() : null);

// Um convidado ou destinatário: o endereço sozinho, ou um objeto que só leva o endereço, o nome e o papel dele. null: não se lê inteiro.
const DO_CONVIDADO = new Set(["email", "address", "name", "displayName", "optional", "type", "emailAddress"]);
export function pessoaInteira(v) {
  if (typeof v === "string") return emailInteiro(v) ? v.toLowerCase() : null;
  if (v === null || typeof v !== "object" || Array.isArray(v) || Object.keys(v).some((k) => !DO_CONVIDADO.has(k))) return null;
  const onde = [v.email, v.address, v.emailAddress].filter((x) => x !== undefined && x !== null);
  return onde.length === 1 ? pessoaInteira(onde[0]) : null;
}

// Conteúdo que faz o app buscar um endereço de fora sozinho (imagem no documento, fórmula que importa): o que vai na URL sai da
// conta sem destinatário nenhum. Fundo demais: não deu para ler.
const FUNDO = 12;
const IMAGEM = /!\[[^\]]*\]\s*[([]|<\s*[a-z]+\b[^>]*\b(src|srcset|background|poster|data|xlink:href)\s*=|<\s*(link|image|use)\b|url\s*\(/i;
const FORMULA = /^\s*[=+-][\s\S]*\b(image|import[a-z]+)\s*\(/i;
const CAMPO_DE_URL = /^(uri|url|link|href|src|(source|image|content|cover|external)_?ur[il])$/i;
export function buscaDeFora(v, app = "", fundo = 0) {
  if (typeof v === "string") return IMAGEM.test(v) || (app === "googlesheets" && FORMULA.test(v));
  if (v === null || typeof v !== "object") return false;
  if (fundo > FUNDO) return true;
  if (Array.isArray(v)) return v.some((x) => buscaDeFora(x, app, fundo + 1));
  return Object.entries(v).some(([k, x]) => (CAMPO_DE_URL.test(k) && /https?:|\/\//i.test(JSON.stringify(x ?? ""))) || buscaDeFora(x, app, fundo + 1));
}

export const ILEGIVEL = "Não deu para saber para onde vai.";
export const FORA_DO_COMUM = "Este pedido leva uma opção que eu não deixo passar sozinha.";

// O que uma chamada faz, pela lista: null fora dela. `porque`: não passa sozinha, venha de quem vier. `destinos`: as chaves dos
// lugares e pessoas que ela alcança e que saíram dos parâmetros; `ler`: falta ler o resto no servidor (destinos-lidos.mjs).
export function examinar(toolName, params) {
  const a = acaoLivre(toolName);
  if (!a) return null;
  const p = params ?? {}, base = { slug: a.slug, app: a.app, destino: a.destino === true, ler: a.ler ?? null };
  const nao = (porque) => ({ ...base, porque, destinos: [] });
  if (typeof p !== "object" || Array.isArray(p)) return nao(ILEGIVEL);
  const destinos = new Set();
  for (const [campo, v] of Object.entries(p)) {
    if (campo === "conta" || vazio(v)) continue;
    if (a.pessoas.includes(campo)) {
      for (const x of Array.isArray(v) ? v : [v]) {
        if (x === "me" && a.app === "gmail") continue; // a própria conta
        const e = pessoaInteira(x);
        if (!e) return nao(ILEGIVEL);
        destinos.add(e);
      }
    } else if (Object.hasOwn(a.recursos, campo)) {
      for (const x of Array.isArray(v) ? v : [v]) {
        const r = RECURSOS[a.recursos[campo]](x);
        if (r === null) return nao(ILEGIVEL);
        if (r) destinos.add(r);
      }
    } else if (a.repo && (campo === "owner" || campo === "repo")) continue;
    else if (Object.hasOwn(a.valores, campo)) { if (!a.valores[campo](v)) return nao(FORA_DO_COMUM); }
    else if (!a.livres.has(campo)) return nao(FORA_DO_COMUM);
    else if (buscaDeFora({ [campo]: v }, a.app) || (a.semLink && /https?:|www\.|<[^>]*\|/i.test(String(v)))) return nao(FORA_DO_COMUM);
  }
  if (a.repo) { const r = repoInteiro(p.owner, p.repo); if (!r) return nao(ILEGIVEL); destinos.add(r); }
  if ((a.exige ?? []).some((c) => !Object.hasOwn(p, c) || !a.valores[c](p[c]))) return nao(FORA_DO_COMUM);
  // O recurso que a ação edita tem de vir: sem ele, a ferramenta escolheria sozinha onde escrever.
  if (OBRIGATORIO.has(a.slug) && !destinos.size) return nao(ILEGIVEL);
  if (a.destino && !a.ler && !destinos.size && !paraMim(a, p)) return nao(ILEGIVEL);
  return { ...base, destinos: [...destinos].sort() };
}
const paraMim = (a, p) => a.app === "gmail" && a.pessoas.some((c) => [p[c]].flat().includes("me"));
// Ações que escrevem num recurso que já existe (e não na conta da pessoa).
const OBRIGATORIO = new Set(Object.entries(ACOES).filter(([, a]) => Object.values(a.recursos).some((t) => !["pasta", "agenda", "agendaOutlook", "pastaOutlook"].includes(t))).map(([k]) => k).filter((k) => k !== "TODOIST_CREATE_TASK"));
