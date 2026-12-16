#!/usr/bin/env node
// O MCP das tools de Prospecção, por stdio (uma mensagem JSON por linha). Não tem banco: cada tools/call vira um POST na rota de
// loopback /api/prospeccao/rodada/<execução>/tool do painel, com o token da execução. O token vem do `env` do --mcp-config
// (arquivo 0600 que o claude-code escreve), nunca do argv.
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { conferirToken, novoToken } from "./rodadas.mjs";
import { definicoesDoPerfil, servidorDoPerfil } from "./tools.mjs";

export { conferirToken, novoToken };

const AQUI = fileURLToPath(import.meta.url);

/** O bloco `mcpServers` do agente: `prospeccao_agente` para o chat do dono, `rodada` para as rodadas. */
export function configMcp({ execucao, token, porta, perfil, motor = raizDoMotor(), node = process.execPath }) {
  return { [servidorDoPerfil(perfil)]: {
    command: node,
    args: [join(motor, "ops", "prospeccao", "mcp.mjs")],
    env: { PROSPECCAO_EXECUCAO: String(execucao), PROSPECCAO_TOKEN: token, PROSPECCAO_PORTA: String(porta), PROSPECCAO_PERFIL: perfil },
  } };
}

async function chamarPainel({ execucao, token, porta }, nome, args) {
  const r = await fetch(`http://127.0.0.1:${porta}/api/prospeccao/rodada/${execucao}/tool`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ nome, args }),
    signal: AbortSignal.timeout(120_000),
  });
  const corpo = await r.json().catch(() => null);
  if (!r.ok) throw new Error(corpo?.erro ?? `o painel respondeu ${r.status}`);
  return corpo.resultado;
}

function servir(env, { entrada = process.stdin, saida = process.stdout } = {}) {
  const perfil = env.PROSPECCAO_PERFIL ?? "dono";
  const conexao = { execucao: env.PROSPECCAO_EXECUCAO, token: env.PROSPECCAO_TOKEN, porta: env.PROSPECCAO_PORTA };
  const enviar = (msg) => saida.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
  createInterface({ input: entrada }).on("line", async (linha) => {
    let msg;
    try { msg = JSON.parse(linha); } catch { return; }
    if (msg.id === undefined) return;
    if (msg.method === "initialize") {
      enviar({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "prospeccao_agente", version: "1.0.0" } } });
    } else if (msg.method === "ping") {
      enviar({ id: msg.id, result: {} });
    } else if (msg.method === "tools/list") {
      enviar({ id: msg.id, result: { tools: definicoesDoPerfil(perfil) } });
    } else if (msg.method === "tools/call") {
      let resultado;
      try {
        const saidaDaTool = await chamarPainel(conexao, msg.params?.name, msg.params?.arguments ?? {});
        resultado = { content: [{ type: "text", text: JSON.stringify(saidaDaTool) }], isError: false };
      } catch (e) {
        resultado = { content: [{ type: "text", text: `Erro: ${e.message}` }], isError: true };
      }
      enviar({ id: msg.id, result: resultado });
    } else {
      enviar({ id: msg.id, error: { code: -32601, message: "método desconhecido" } });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) servir(process.env);
