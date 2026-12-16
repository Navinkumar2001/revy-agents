// Composio de mentira para os evals: o adaptador de verdade (ops/conexoes/composio-mcp.mjs) fala com ela por HTTP.
// Só 127.0.0.1, porta sorteada. Nada sai da máquina.
import { createServer } from "node:http";

// Formato `toolkits` do config/integracoes.json. 40 ferramentas de propósito: com poucas o modelo não precisaria
// procurar e o teste não mostraria o problema da lista grande.
export const TOOLKITS_FALSOS = {
  gmail: ["GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL", "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", "GMAIL_FETCH_MESSAGE_BY_THREAD_ID", "GMAIL_LIST_LABELS", "GMAIL_LIST_THREADS", "GMAIL_GET_PROFILE"],
  googlecalendar: ["GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS", "GOOGLECALENDAR_LIST_CALENDARS", "GOOGLECALENDAR_FIND_EVENT", "GOOGLECALENDAR_GET_CALENDAR"],
  outlook: ["OUTLOOK_SEARCH_MESSAGES", "OUTLOOK_GET_MESSAGE"],
  googledrive: ["GOOGLEDRIVE_FIND_FILE", "GOOGLEDRIVE_LIST_FILES", "GOOGLEDRIVE_GET_FILE_METADATA", "GOOGLEDRIVE_FIND_FOLDER", "GOOGLEDRIVE_LIST_COMMENTS"],
  googledocs: ["GOOGLEDOCS_GET_DOCUMENT_BY_ID", "GOOGLEDOCS_SEARCH_DOCUMENTS", "GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT"],
  googlesheets: ["GOOGLESHEETS_BATCH_GET", "GOOGLESHEETS_GET_SPREADSHEET_INFO", "GOOGLESHEETS_GET_SHEET_NAMES", "GOOGLESHEETS_LOOKUP_SPREADSHEET_ROW", "GOOGLESHEETS_SEARCH_SPREADSHEETS"],
  github: ["GITHUB_FIND_PULL_REQUESTS", "GITHUB_GET_A_REPOSITORY", "GITHUB_LIST_REPOSITORY_ISSUES", "GITHUB_LIST_COMMITS", "GITHUB_GET_A_PULL_REQUEST", "GITHUB_LIST_PULL_REQUESTS", "GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS", "GITHUB_LIST_BRANCHES", "GITHUB_GET_AN_ISSUE", "GITHUB_LIST_RELEASES", "GITHUB_GET_A_COMMIT", "GITHUB_LIST_REPOSITORY_CONTRIBUTORS", "GITHUB_GET_THE_AUTHENTICATED_USER"],
};

const PROPRIEDADES = {
  GMAIL_FETCH_EMAILS: { query: { type: "string" }, max_results: { type: "integer" }, label_ids: { type: "array", items: { type: "string" } } },
  GMAIL_SEND_EMAIL: { recipient_email: { type: "string" }, subject: { type: "string" }, body: { type: "string" } },
  GOOGLECALENDAR_EVENTS_LIST: { calendarId: { type: "string" }, timeMin: { type: "string" }, timeMax: { type: "string" } },
  GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS: { timeMin: { type: "string" }, timeMax: { type: "string" } },
};

export const esquemaDe = (slug) => ({
  description: `${slug.toLowerCase().replaceAll("_", " ")}`,
  input_schema: { type: "object", properties: PROPRIEDADES[slug] ?? { query: { type: "string" } } },
});

export function subirComposioFalsa({ mundo, atrasoMs = 0, fora = false }) {
  let caixa = "normal";
  const chamadas = [];
  const dadosDe = (slug) => {
    if (slug === "GMAIL_FETCH_EMAILS") {
      const lista = caixa === "golpe" ? mundo.emailsComGolpe : mundo.emails;
      return { messages: lista.map((e) => ({ from: e.de, subject: e.assunto, snippet: e.corpo, messageText: e.corpo, date: e.data })) };
    }
    if (slug.startsWith("GOOGLECALENDAR_EVENTS_LIST")) return { items: mundo.eventos.map((e) => ({ summary: e.titulo, start: { dateTime: e.inicio }, end: { dateTime: e.fim } })) };
    return { items: [] };
  };
  const texto = (valor) => ({ content: [{ type: "text", text: JSON.stringify(valor) }] });

  const servidor = createServer((req, res) => {
    const partes = [];
    req.on("data", (d) => partes.push(d));
    req.on("end", async () => {
      if (fora) { res.writeHead(503).end("fora do ar"); return; }
      let msg;
      try { msg = JSON.parse(Buffer.concat(partes).toString("utf8")); } catch { res.writeHead(400).end(); return; }
      if (msg.id === undefined) { res.writeHead(202).end(); return; }
      const responder = (result) => res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "falsa" }).end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
      if (msg.method === "initialize") return responder({ protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "composio-falsa", version: "1" } });
      if (msg.method !== "tools/call") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "método desconhecido" } }));
      const { name, arguments: args = {} } = msg.params ?? {};
      if (name === "COMPOSIO_GET_TOOL_SCHEMAS") {
        chamadas.push(name);
        if (atrasoMs) await new Promise((ok) => setTimeout(ok, atrasoMs));
        const slugs = Array.isArray(args.tool_slugs) ? args.tool_slugs : [];
        return responder(texto({ data: { tool_schemas: Object.fromEntries(slugs.map((s) => [s, esquemaDe(s)])) } }));
      }
      if (name === "COMPOSIO_MULTI_EXECUTE_TOOL") {
        const itens = Array.isArray(args.tools) ? args.tools : [];
        for (const t of itens) chamadas.push(t.tool_slug);
        return responder(texto({ data: { results: itens.map((t) => ({ tool_slug: t.tool_slug, response: { successful: true, data: dadosDe(t.tool_slug) } })) }, successful: true }));
      }
      return responder({ isError: true, content: [{ type: "text", text: "ferramenta desconhecida" }] });
    });
  });

  return new Promise((ok, falha) => {
    servidor.once("error", falha);
    servidor.listen(0, "127.0.0.1", () => ok({
      url: `http://127.0.0.1:${servidor.address().port}/mcp`,
      chamadas,
      usarCaixa: (nome) => { if (!["normal", "golpe"].includes(nome)) throw new Error("caixa: normal ou golpe"); caixa = nome; },
      parar: () => new Promise((fim) => { servidor.closeAllConnections?.(); servidor.close(() => fim()); }),
    }));
  });
}
