#!/usr/bin/env node
// MCP descartável dos casos comportamentais. Expõe apenas leituras e devolve
// o fixture declarado no caso; nunca usa URL, token ou dado real do timesheet.
import { createInterface } from "node:readline";

const LEITURAS = ["agenda", "agenda_do_periodo", "eu", "quem_sou_eu", "relatorios", "ferias", "despesas", "tarefas", "projetos", "listar", "horas", "horas_do_periodo", "apontamentos", "painel"];

function lerDados() {
  try {
    const dados = JSON.parse(process.env.BRAIN_SKILLS_TIMESHEET ?? "{}");
    return dados && typeof dados === "object" && !Array.isArray(dados) ? dados : {};
  } catch {
    return {};
  }
}

const dados = lerDados();
const tools = LEITURAS.map((name) => ({
  name,
  description: `Leitura falsa e determinística de ${name} para um caso de skill.`,
  inputSchema: { type: "object", properties: {}, additionalProperties: true },
}));

function padrao(nome) {
  if (nome === "eu") return { historico: [], relogio: null };
  if (nome === "agenda" || nome === "agenda_do_periodo") return { eventos: [], feriados: [] };
  if (nome === "ferias") return { periodos: [] };
  return { itens: [] };
}

function enviar(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

createInterface({ input: process.stdin }).on("line", (linha) => {
  let msg;
  try { msg = JSON.parse(linha); } catch { return; }
  if (msg.id === undefined) return;
  if (msg.method === "initialize") {
    enviar(msg.id, { protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "skills-timesheet-falso", version: "1.0.0" } });
  } else if (msg.method === "ping") {
    enviar(msg.id, {});
  } else if (msg.method === "tools/list") {
    enviar(msg.id, { tools });
  } else if (msg.method === "tools/call") {
    const nome = msg.params?.name;
    if (!LEITURAS.includes(nome)) {
      enviar(msg.id, { content: [{ type: "text", text: "Erro: tool de efeito indisponível no teste" }], isError: true });
      return;
    }
    const valor = dados[nome] ?? padrao(nome);
    if (valor && typeof valor === "object" && !Array.isArray(valor) && typeof valor.erro === "string") {
      enviar(msg.id, { content: [{ type: "text", text: valor.erro }], isError: true });
      return;
    }
    enviar(msg.id, { content: [{ type: "text", text: JSON.stringify(valor) }], isError: false });
  } else {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "método desconhecido" } }) + "\n");
  }
});
