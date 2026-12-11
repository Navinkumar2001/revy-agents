// MCP stdio de uma tool só, `eco`, para a sonda do modo restrito (sonda-restrita.mjs). Mesmo formato de ops/empresa/brain-mcp.mjs.
import { createInterface } from "node:readline";

const ECO = {
  name: "eco",
  description: "Devolve o texto que recebeu.",
  inputSchema: { type: "object", properties: { texto: { type: "string", description: "o texto a devolver" } }, required: ["texto"] },
};

function enviar(msg) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
}

createInterface({ input: process.stdin }).on("line", (linha) => {
  let msg;
  try { msg = JSON.parse(linha); } catch { return; }
  if (msg.id === undefined) return; // notificação
  if (msg.method === "initialize") {
    enviar({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "rodada", version: "1.0.0" } } });
  } else if (msg.method === "ping") {
    enviar({ id: msg.id, result: {} });
  } else if (msg.method === "tools/list") {
    enviar({ id: msg.id, result: { tools: [ECO] } });
  } else if (msg.method === "tools/call") {
    if (msg.params?.name !== "eco") enviar({ id: msg.id, result: { content: [{ type: "text", text: "Erro: tool desconhecida" }], isError: true } });
    else enviar({ id: msg.id, result: { content: [{ type: "text", text: String(msg.params.arguments?.texto ?? "") }], isError: false } });
  } else {
    enviar({ id: msg.id, error: { code: -32601, message: "método desconhecido" } });
  }
});
