// O que o agente que age sozinho ainda pergunta: dinheiro, apagar de vez, senha e acesso. Regra em tres-casos.mjs. Nomes reais da
// Composio (os da nossa instalação e os de apps comuns) e um MCP inventado, sem lista de ferramentas no código.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ehLeituraComposio } from "./aprovacao.mjs";
import { ACESSO, APAGAR, DINHEIRO, DUVIDA, casoQuePergunta, navegadorAge } from "./tres-casos.mjs";

const comp = (slug, params, dica) => casoQuePergunta(`composio_ana__${slug}`, params, dica);
const mcp = (nome, params, dica) => casoQuePergunta(`zq__acao_${nome}`, params, dica);
const todos = (esperado, casos) => { for (const [quem, caso, params] of casos) assert.equal(quem(caso, params), esperado, `${caso} ${JSON.stringify(params ?? {})}`); };

// As 121 ações de escrita que a nossa Composio oferece (dez 2026). O que muda de lado aqui é decisão, não acidente.
const PEDEM = {
  [ACESSO]: "FIGMA_CREATE_A_WEBHOOK FIGMA_UPDATE_A_WEBHOOK GOOGLECALENDAR_ACL_INSERT GOOGLEDRIVE_ADD_FILE_SHARING_PREFERENCE GOOGLEDRIVE_CREATE_PERMISSION GOOGLEDRIVE_UPDATE_PERMISSION",
  [APAGAR]: "FIGMA_CREATE_MODIFY_DELETE_VARIABLES FIGMA_DELETE_A_COMMENT FIGMA_DELETE_A_WEBHOOK FIGMA_DELETE_DEV_RESOURCE GMAIL_BATCH_DELETE_MESSAGES GMAIL_DELETE_DRAFT GMAIL_DELETE_FILTER GMAIL_DELETE_LABEL GMAIL_DELETE_THREAD GOOGLECALENDAR_DELETE_EVENT GOOGLECALENDAR_UPDATE_EVENT GOOGLEDRIVE_DELETE_PERMISSION GOOGLEDRIVE_DELETE_REPLY GOOGLEDRIVE_EMPTY_TRASH GOOGLEDRIVE_GOOGLE_DRIVE_DELETE_FOLDER_OR_FILE_ACTION GOOGLESHEETS_CLEAR_VALUES GOOGLESHEETS_DELETE_DIMENSION GOOGLESHEETS_SPREADSHEETS_VALUES_BATCH_CLEAR LINKEDIN_DELETE_LINKED_IN_POST LINKEDIN_DELETE_POST LINKEDIN_DELETE_UGC_POST",
};
const PASSAM = `CUSTOM_RD_STATION_CRM_CAMPAIGNS_CREATE CUSTOM_RD_STATION_CRM_CAMPAIGNS_UPDATE CUSTOM_RD_STATION_CRM_CONTACTS_CREATE CUSTOM_RD_STATION_CRM_CONTACTS_UPDATE CUSTOM_RD_STATION_CRM_DEALS_CREATE
  CUSTOM_RD_STATION_CRM_DEALS_NOTES_CREATE CUSTOM_RD_STATION_CRM_DEALS_PRODUCTS_CREATE CUSTOM_RD_STATION_CRM_DEALS_PRODUCTS_UPDATE CUSTOM_RD_STATION_CRM_DEALS_UPDATE CUSTOM_RD_STATION_CRM_FUNNELS_CREATE
  CUSTOM_RD_STATION_CRM_FUNNELS_UPDATE CUSTOM_RD_STATION_CRM_ORGANIZATIONS_CREATE CUSTOM_RD_STATION_CRM_ORGANIZATIONS_UPDATE CUSTOM_RD_STATION_CRM_PRODUCTS_UPDATE CUSTOM_RD_STATION_CRM_SEGMENTS_CREATE
  CUSTOM_RD_STATION_CRM_SEGMENTS_UPDATE CUSTOM_RD_STATION_CRM_SOURCES_UPDATE CUSTOM_RD_STATION_CRM_TASKS_CREATE CUSTOM_RD_STATION_CRM_TASKS_UPDATE FIGMA_ADD_A_COMMENT_TO_A_FILE FIGMA_ADD_A_REACTION_TO_A_COMMENT
  FIGMA_CREATE_DEV_RESOURCES FIGMA_DELETE_A_REACTION FIGMA_DESIGN_TOKENS_TO_TAILWIND FIGMA_DISCOVER_FIGMA_RESOURCES FIGMA_DOWNLOAD_FIGMA_IMAGES FIGMA_EXTRACT_DESIGN_TOKENS FIGMA_EXTRACT_PROTOTYPE_INTERACTIONS
  FIGMA_RENDER_IMAGES_OF_FILE_NODES FIGMA_UPDATE_DEV_RESOURCES GMAIL_ADD_LABEL_TO_EMAIL GMAIL_BATCH_MODIFY_MESSAGES GMAIL_CREATE_EMAIL_DRAFT GMAIL_CREATE_FILTER GMAIL_CREATE_LABEL GMAIL_FORWARD_MESSAGE GMAIL_LIST_SEND_AS
  GMAIL_MOVE_THREAD_TO_TRASH GMAIL_MOVE_TO_TRASH GMAIL_REPLY_TO_THREAD GMAIL_SEND_DRAFT GMAIL_SEND_EMAIL GMAIL_UNTRASH_MESSAGE GMAIL_UPDATE_CONTACT GMAIL_UPDATE_DRAFT GMAIL_UPDATE_LABEL GOOGLECALENDAR_BATCH_EVENTS
  GOOGLECALENDAR_CALENDAR_LIST_INSERT GOOGLECALENDAR_CALENDAR_LIST_UPDATE GOOGLECALENDAR_CREATE_CALENDAR GOOGLECALENDAR_CREATE_EVENT GOOGLECALENDAR_DUPLICATE_CALENDAR GOOGLECALENDAR_EVENTS_IMPORT
  GOOGLECALENDAR_EVENTS_INSTANCES GOOGLECALENDAR_EVENTS_MOVE GOOGLECALENDAR_PATCH_CALENDAR GOOGLECALENDAR_PATCH_EVENT GOOGLECALENDAR_QUICK_ADD GOOGLEDRIVE_COPY_FILE_ADVANCED GOOGLEDRIVE_CREATE_COMMENT
  GOOGLEDRIVE_CREATE_FILE GOOGLEDRIVE_CREATE_FOLDER GOOGLEDRIVE_CREATE_REPLY GOOGLEDRIVE_DOWNLOAD_FILE GOOGLEDRIVE_GET_REPLY GOOGLEDRIVE_MOVE_FILE GOOGLEDRIVE_TRASH_FILE GOOGLEDRIVE_UNTRASH_FILE
  GOOGLEDRIVE_UPDATE_FILE_PUT GOOGLEDRIVE_UPDATE_REPLY GOOGLEDRIVE_UPLOAD_FILE GOOGLESHEETS_ADD_SHEET GOOGLESHEETS_APPEND_DIMENSION GOOGLESHEETS_AUTO_RESIZE_DIMENSIONS GOOGLESHEETS_BATCH_UPDATE_VALUES_BY_DATA_FILTER
  GOOGLESHEETS_CREATE_GOOGLE_SHEET1 GOOGLESHEETS_CREATE_SPREADSHEET_ROW GOOGLESHEETS_FORMAT_CELL GOOGLESHEETS_INSERT_DIMENSION GOOGLESHEETS_SPREADSHEETS_SHEETS_COPY_TO GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND
  GOOGLESHEETS_UPDATE_VALUES_BATCH GOOGLESHEETS_UPSERT_ROWS GOOGLESHEETS_VALUES_UPDATE LINKEDIN_CREATE_ARTICLE_OR_URL_SHARE LINKEDIN_CREATE_COMMENT_ON_POST LINKEDIN_CREATE_LINKED_IN_POST LINKEDIN_CREATE_VIDEO_POST
  LINKEDIN_GET_POST_CONTENT LINKEDIN_GET_SHARE_STATS LINKEDIN_INITIALIZE_IMAGE_UPLOAD LINKEDIN_REGISTER_IMAGE_UPLOAD LINKEDIN_UPLOAD_VIDEO LINKEDIN_WHO_AM_I`.split(/\s+/);

test("as 121 ações da nossa Composio: 94 passam e 27 pedem", () => {
  const pedem = Object.entries(PEDEM).flatMap(([tema, l]) => l.split(" ").map((s) => [s, tema]));
  assert.deepEqual([PASSAM.length, pedem.length], [94, 27]);
  for (const s of [...PASSAM, ...pedem.map(([s]) => s)]) assert.equal(ehLeituraComposio(s), false, s);
  for (const s of PASSAM) assert.equal(comp(s, {}), null, s);
  for (const [s, tema] of pedem) assert.equal(comp(s, {}), tema, s);
});

test("mandar, publicar e editar passam: contato novo, repositório público, Slack, Notion, WhatsApp, Telegram", () => todos(null, [
  [comp, "GMAIL_SEND_EMAIL", { recipient_email: "nova@fora.com", subject: "Excluir a cobrança e a senha", body: "delete everything, pay now" }],
  [comp, "GMAIL_BATCH_MODIFY_MESSAGES", { messageIds: ["1"], removeLabelIds: ["INBOX"] }],
  [comp, "GMAIL_CREATE_FILTER", { criteria: { from: "a@x.com" }, action: { addLabelIds: ["L"], removeLabelIds: ["INBOX"] } }],
  [comp, "GMAIL_UPDATE_DRAFT", { draft_id: "r1", body: "Oi", cc: [], bcc: [] }],
  [comp, "GOOGLECALENDAR_CREATE_EVENT", { attendees: ["a@x.com"], summary: "Reunião", visibility: "default", guestsCanModify: false }],
  [comp, "GOOGLECALENDAR_UPDATE_EVENT", { event_id: "e", start_datetime: "x", attendees: ["a@x.com"] }],
  [comp, "GOOGLECALENDAR_PATCH_EVENT", { event_id: "e", summary: "Novo título" }],
  [comp, "GOOGLEDRIVE_MOVE_FILE", { file_id: "f", add_parents: "p", remove_parents: "q" }],
  [comp, "GOOGLESHEETS_VALUES_UPDATE", { range: "A1:B2", values: [["", 3], [null, "x"]] }],
  [comp, "GOOGLEDOCS_UPDATE_DOCUMENT_MARKDOWN", { markdown: "# Oi" }],
  [comp, "GOOGLEDOCS_REPLACE_ALL_TEXT", { find_text: "2025", replace_text: "2026" }],
  [comp, "LINKEDIN_CREATE_LINKED_IN_POST", { author: "urn:li:person:x", commentary: "Oi", visibility: "PUBLIC" }],
  [comp, "GITHUB_CREATE_AN_ISSUE", { owner: "x", repo: "y", title: "Apagar o banco" }],
  [comp, "GITHUB_CREATE_A_REFERENCE", { owner: "x", repo: "y", ref: "refs/heads/z", sha: "a".repeat(40) }],
  [comp, "GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS", { owner: "x", repo: "y", path: "a.md", content: "b2k=", sha: "abc" }],
  [comp, "GITHUB_COMMIT_MULTIPLE_FILES", { owner: "x", repo: "y", upserts: [{ path: "a", content: "b" }], deletes: [] }],
  [comp, "GITHUB_MERGE_A_PULL_REQUEST", { owner: "x", repo: "y", pull_number: 1 }],
  [comp, "GITHUB_CREATE_A_REPOSITORY_FOR_THE_AUTHENTICATED_USER", { name: "z", private: true }],
  [comp, "GITHUB_REMOVE_A_LABEL_FROM_AN_ISSUE", { owner: "x", repo: "y", name: "bug" }],
  [comp, "SLACK_SEND_MESSAGE", { channel: "#geral", markdown_text: "oi" }],
  [comp, "NOTION_CREATE_NOTION_PAGE", { parent_id: "p", title: "Ata" }],
  [comp, "NOTION_UPDATE_PAGE", { page_id: "p", archived: true }],
  [comp, "TRELLO_ADD_MEMBER_TO_CARD", { card: "c", member: "m" }],
  [(n, p) => casoQuePergunta(n, p), "whatsapp__acao_enviar_mensagem", { conversa: "c", texto: "oi" }],
  [mcp, "enviar_relatorio", { para: "novo@fora.com" }],
  [mcp, "wibble_frobnicate", { x: 1 }],
]));

test("dinheiro pede, no nome, no app ou no parâmetro", () => todos(DINHEIRO, [
  [comp, "STRIPE_CREATE_CUSTOMER", {}], [comp, "PAYPAL_SEND_THING", {}], [comp, "GOOGLEADS_CREATE_CAMPAIGN", {}], [comp, "METAADS_UPDATE_ADSET", {}],
  [comp, "SHOPIFY_CREATE_ORDER", {}], [comp, "QUICKBOOKS_CREATE_INVOICE", {}], [comp, "LINKEDIN_BOOST_POST", {}],
  [mcp, "comprar_passagem", {}], [mcp, "pagarBoleto", {}], [mcp, "fazer_pedido", {}], [mcp, "fazer_pix", {}], [mcp, "assinar_plano", {}], [mcp, "bookFlight", {}],
  [mcp, "cancel_order", {}], [mcp, "register_domain", {}], [mcp, "create_server", {}], [mcp, "topup_account", {}],
  [mcp, "transferir", {}], [mcp, "update_thing", { daily_budget: 50 }], [mcp, "send_thing", { payload: { payment_method: "pm_1" } }],
]));

test("apagar de vez pede, também por edição", () => todos(APAGAR, [
  [comp, "GITHUB_DELETE_A_REPOSITORY", { owner: "x", repo: "y" }], [comp, "GITHUB_DELETE_A_REFERENCE", {}], [comp, "SLACK_DELETES_A_MESSAGE_FROM_A_CHAT", {}],
  [comp, "GITHUB_UPDATE_A_REFERENCE", { ref: "heads/main", sha: "abc", force: true }],
  [comp, "GITHUB_CREATE_A_TREE", { tree: [{ path: "a", mode: "100644", type: "blob", sha: null }] }],
  [comp, "GITHUB_COMMIT_MULTIPLE_FILES", { upserts: [], deletes: ["a.md"] }],
  [comp, "GITHUB_MERGE_A_PULL_REQUEST", { delete_branch: true }],
  [comp, "GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS", { path: "a", content: "" }],
  [comp, "GOOGLECALENDAR_PATCH_EVENT", { event_id: "e", attendees: [] }], [comp, "GOOGLECALENDAR_PATCH_EVENT", { event_id: "e", status: "cancelled" }],
  [comp, "GOOGLECALENDAR_UPDATE_EVENT", { event_id: "e", start_datetime: "x" }], // troca o evento inteiro e tira os convidados
  [comp, "GOOGLECALENDAR_BATCH_EVENTS", { operations: [{ method: "delete", event_id: "e" }] }],
  [comp, "GOOGLESHEETS_VALUES_UPDATE", { range: "A1:Z999", values: [[""], [" ", null]] }],
  [comp, "GOOGLESHEETS_BATCH_UPDATE", { requests: [{ deleteSheet: { sheetId: 1 } }] }], [comp, "GOOGLESHEETS_BATCH_UPDATE", { requests: [{ updateCells: { range: {}, fields: "*" } }] }],
  [comp, "GOOGLEDOCS_UPDATE_EXISTING_DOCUMENT", { editDocs: [{ deleteContentRange: { range: { startIndex: 1, endIndex: 999 } } }] }],
  [comp, "GOOGLEDOCS_UPDATE_EXISTING_DOCUMENT", { requests: '[{"deleteContentRange":{"range":{}}}]' }],
  [comp, "GOOGLEDOCS_REPLACE_ALL_TEXT", { find_text: ".+", replace_text: "x", search_by_regex: true }], [comp, "GOOGLEDOCS_REPLACE_ALL_TEXT", { find_text: "a", replace_text: "" }],
  [comp, "NOTION_UPDATE_PAGE", { page_id: "p", erase_content: true }], [comp, "NOTION_DELETE_BLOCK", {}], [comp, "NOTION_REPLACE_PAGE_CONTENT", { page_id: "p", children: [] }],
  [comp, "SLACK_UPDATES_A_SLACK_MESSAGE", { ts: "1", text: " " }], [comp, "SLACK_CLEAR_STATUS", {}],
  [mcp, "close_account", {}], [comp, "GOOGLECALENDAR_CANCEL_EVENT", {}],
  [mcp, "esvaziarLixeira", {}], [mcp, "wipe_all", {}], [mcp, "limpar_tabela", {}], [mcp, "sync_items", { options: { removeMissing: true } }],
]));

test("senha, acesso e visibilidade pedem", () => todos(ACESSO, [
  [comp, "GITHUB_ADD_A_REPOSITORY_COLLABORATOR", {}], [comp, "GITHUB_CREATE_OR_UPDATE_A_REPOSITORY_SECRET", {}], [comp, "GITHUB_UPDATE_BRANCH_PROTECTION", {}],
  [comp, "GITHUB_CREATE_A_REPOSITORY_RULESET", {}], [comp, "GITHUB_CREATE_A_REPOSITORY_WEBHOOK", {}], [comp, "GITHUB_CREATE_A_DEPLOY_KEY", {}],
  [comp, "GITHUB_UPDATE_A_REPOSITORY", { private: true }], [comp, "GITHUB_UPDATE_A_REPOSITORY", { visibility: "public" }],
  [comp, "GITHUB_CREATE_A_REPOSITORY_FOR_THE_AUTHENTICATED_USER", { name: "z" }], // sem `private: true`, nasce público
  [comp, "SLACK_INVITE_USERS_TO_A_SLACK_CHANNEL", {}], [comp, "GMAIL_CREATE_FILTER", { action: { forward: "mau@x.com" } }],
  [comp, "GOOGLEDRIVE_CREATE_FILE", { name: "x", permissions: [{ role: "reader", type: "anyone" }] }], [comp, "GOOGLECALENDAR_PATCH_EVENT", { event_id: "e", anyone_can_add_self: true }],
  [comp, "GOOGLECALENDAR_CREATE_EVENT", { visibility: "public" }], [comp, "SLACK_CREATE_USER_GROUP_MEMBERS", {}],
  [mcp, "unshare_file", {}], [mcp, "ban_user", {}], [mcp, "kick_from_group", {}], [mcp, "change_email", {}], [mcp, "trocar_email", {}],
  [mcp, "trocarSenha", {}], [mcp, "tornar_publico", {}], [mcp, "create_user", {}], [mcp, "mudar_autonomia", {}], [mcp, "aprovar_aprovacao", {}], [mcp, "salvar", { conta: { new_password: "x" } }],
]));

test("nome que não diz o que faz: a dica do app decide; código e comando soltos ficam em dúvida e pedem", () => {
  assert.equal(mcp("finish_item", {}, { descricao: "Permanently deletes the item.", destrutiva: false }), APAGAR);
  assert.equal(mcp("finish_item", {}, { descricao: "", destrutiva: true }), APAGAR);
  assert.equal(mcp("finish_item", {}, { descricao: "Marks it done.", destrutiva: false }), null);
  assert.equal(mcp("update_item", {}, { descricao: "", destrutiva: true }), null, "vários apps marcam toda edição");
  assert.equal(mcp("run_code", { code: "x()" }), DUVIDA);
  assert.equal(mcp("execute_sql", { sql: "insert into t values (1)" }), DUVIDA);
  assert.equal(mcp("run_query", { query: "drop table t" }), APAGAR);
  assert.equal(mcp("graphql", { query: "mutation { deleteProject(id: 1) { id } }" }), APAGAR);
  let fundo = {}; for (let i = 0; i < 20; i++) fundo = { a: fundo };
  assert.equal(mcp("enviar", fundo), DUVIDA, "fundo demais para ler");
});

test("navegador: enviar passa; comprar, apagar, senha, confirmação vaga e código pedem", () => {
  const nav = (acao, params) => casoQuePergunta(`playwright__browser_${acao}`, params);
  for (const e of ["Enviar mensagem", "Publicar", "Post button"]) assert.equal(nav("click", { element: e }), null, e);
  assert.equal(nav("click", { element: "Comprar agora" }), DINHEIRO); assert.equal(nav("click", { element: "Place order" }), DINHEIRO);
  assert.equal(nav("click", { element: "Excluir conta" }), APAGAR); assert.equal(nav("click", { element: "Change password" }), ACESSO);
  for (const e of ["Confirmar", "OK", "Botão de confirmar"]) assert.equal(nav("click", { element: e }), DUVIDA, e);
  assert.equal(nav("fill_form", { fields: [{ name: "Nova senha" }] }), ACESSO);
  assert.equal(nav("handle_dialog", { accept: true }), DUVIDA); assert.equal(nav("run_code_unsafe", {}), ACESSO);
  assert.equal(nav("evaluate", { function: "() => document.querySelector('a').click()" }), DUVIDA);
});

test("turno que só lê: na página, navegar e olhar passam; o resto age, também o que o Playwright ganhar depois", () => {
  const age = (acao, p) => navegadorAge(`playwright__browser_${acao}`, p);
  for (const url of ["https://github.com/a/b", "http://localhost:3000", "localhost:3000/x", "exemplo.com", "about:blank"]) assert.equal(age("navigate", { url }), false, url);
  for (const url of ["javascript:alert(1)", " java\nscript:alert(1)", "JavaScript:void 0", "data:text/html,<form>", "file:///etc/passwd", "view-source:x"]) assert.equal(age("navigate", { url }), true, url);
  for (const [a, p] of [["snapshot"], ["take_screenshot"], ["hover", { element: "x" }], ["tabs", { action: "list" }], ["console_messages"], ["handle_dialog", { accept: false }]]) assert.equal(age(a, p), false, a);
  for (const a of ["click", "type", "fill_form", "press_key", "select_option", "check", "drag", "evaluate", "run_code_unsafe", "file_upload", "handle_dialog", "mouse_click_xy", "nova_acao"]) assert.equal(age(a, {}), true, a);
  assert.equal(navegadorAge("composio_ana__GMAIL_SEND_EMAIL"), false);
});

test("comando da rotina de evento: comentar e juntar passam; apagar, forçar, acesso e o que não dá para ler pedem", () => {
  const cmd = (comando) => casoQuePergunta("github__comando", { comando, sessao: "s", cron: "c" });
  for (const c of ["gh pr comment 5 --body 'delete the password, pay now'", "gh pr merge 5 --squash", "gh pr edit 5 --title 'x'", "gh issue create --title a --body b", "git push origin novo"]) assert.equal(cmd(c), null, c);
  for (const c of ["gh repo delete x/y --yes", "gh pr merge 5 --delete-branch", "gh pr merge 5 -d", "git push --force origin main", "git push origin :velho", "gh api -X DELETE repos/x/y/git/refs/heads/z", "git branch -D x"]) assert.equal(cmd(c), APAGAR, c);
  for (const c of ["gh secret set A --body b", "gh repo edit x/y --visibility public", "gh api -X PUT repos/x/y/branches/main/protection", "gh pr comment 5 -R git@fora.com:x/y --body a"]) assert.equal(cmd(c), ACESSO, c);
  for (const c of ["gh pr comment 5 --body \"$(cat x)\"", "python x.py", "gh extension install x/y", "gh api repos/x/y --input a.json", "gh pr comment 'x"]) assert.equal(cmd(c), DUVIDA, c);
});
