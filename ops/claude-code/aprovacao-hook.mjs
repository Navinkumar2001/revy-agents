#!/usr/bin/env node
// Hook PreToolUse do Claude Code para as tools de conexão (composio e logins diretos): pede o "sim" pelo mesmo registro do
// OpenClaw e espera. Uso: node aprovacao-hook.mjs --raiz <dir> --estado <dir> --entrada <e> --sessao <uuid> --conexoes a,b
// Turno de rotina leva também --rotina <id> --rotina-versao <versão>: o que a pessoa aprovou nela passa sem outro "sim".
// `--so-le`: o turno só lê (o chat das tarefas e a rotina que nasceu nele). "Age sozinho" e "Sempre deixar" não valem, e agir na página pede.
// Nos outros, o navegador só entra para o agente que age sozinho; com ele desligado, passa como sempre passou.
// Os argumentos vêm do comando do hook (permissoes.mjs), nunca do JSON de entrada.
// No PostToolUseFailure, só acerta o registro de uso: a chamada que passou deu erro.
// Fail-closed: negar é sair com 2 e o motivo no stderr; exceção, entrada ilegível, banco fora ou argumento faltando também negam.
import { ESPERA_MS, ehNavegador, esperarAprovacao, nomeDoPedido, servidorDaTool } from "./aprovacao-espera.mjs";
import { registroNoBanco, simDoTema } from "../aprovacao/aprovacao.mjs";
import { lerCrons } from "../aprovacao/crons.mjs";
import { bancoPreguicoso } from "../comum/banco.mjs";
import { registrarPasso } from "../agente/passos.mjs";
import { autonomiaDe } from "../aprovacao/autonomia.mjs";
import { naTabela } from "../aprovacao/autonomia-banco.mjs";
import { destinoDaAcao } from "../aprovacao/destinos-do-cartao.mjs";
import { quemEspera, turnoSoLe } from "../agente/delegacao.mjs";
import { registrarUso, usoFalhou } from "../operacao/uso.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { agenteDaEntrada, lerAgentes, pessoaDaEntrada } from "../agente/agentes.mjs";

const negar = (motivo) => { process.stderr.write(`${motivo}\n`); process.exit(2); };
process.on("uncaughtException", (e) => negar(`aprovação: erro inesperado (${e?.message ?? e}).`));
process.on("unhandledRejection", (e) => negar(`aprovação: erro inesperado (${e?.message ?? e}).`));

const arg = (nome) => { const i = process.argv.indexOf(`--${nome}`); return i > 0 ? process.argv[i + 1] : undefined; };

// Limite duro dentro do processo: se o banco ou o disco travar, nega aqui, antes de o Claude Code matar o hook (900 s).
setTimeout(() => negar("aprovação: sem resposta a tempo. Não fiz."), ESPERA_MS + 60_000);

let bruto = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (p) => { bruto += p; });
process.stdin.on("end", async () => {
  try {
    let e;
    try { e = JSON.parse(bruto); } catch { return negar("aprovação: entrada do hook ilegível."); }
    const tool = e?.tool_name;
    if (typeof tool !== "string") return negar("aprovação: tool ilegível.");
    if (!tool.startsWith("mcp__")) return process.exit(0); // nem é MCP: outros hooks cuidam
    const conexoes = (arg("conexoes") ?? "").split(",").filter(Boolean), navegador = ehNavegador(tool);
    if (!conexoes.length && !navegador) return negar("aprovação: faltam as conexões do hook.");
    if (!navegador && !servidorDaTool(tool, conexoes)) return process.exit(0); // MCP que não é conta (prospecção)
    const raiz = arg("raiz"), estado = arg("estado"), entrada = arg("entrada"), sessao = arg("sessao");
    if (!raiz || !estado || !entrada || !sessao) return negar("aprovação: faltam argumentos do hook.");
    process.env.BRAIN_RAIZ = raiz; // o idioma e o fuso do dono (texto.mjs, fuso.mjs) saem do workspace, que não vem no ambiente do claude
    if (e.hook_event_name === "PostToolUseFailure") { await usoFalhou(raiz, e.tool_use_id).catch((x) => { if (!navegador) throw x; }); return process.exit(0); }
    const banco = bancoPreguicoso({ raiz }), doAgente = autonomiaDe({ raiz, banco: naTabela(banco) });
    const soLe = turnoSoLe(raiz, entrada, sessao, { travado: process.argv.includes("--so-le") }), autonomia = soLe ? doAgente.soLendo() : doAgente;
    // Só o agente que age sozinho pergunta pelo que hoje passa sem "sim": o navegador e a ferramenta sem cartão, nos três casos.
    const sim = await simDoTema({ entrada, raiz, quemEspera, autonomia, toolName: nomeDoPedido(tool, entrada, conexoes), params: e.tool_input ?? {}, sessao, navegadorSemCartao: navegador }).catch((x) => { if (soLe) throw x; return null; });
    if (navegador && !sim) return process.exit(0);
    const r = await esperarAprovacao({
      registro: registroNoBanco(banco), autonomia, quemEspera, sim,
      // O gateway registra toda tool (ops/operacao/uso.mjs); aqui, a ação com efeito que passou, e como passou.
      aoPassar: ({ toolName, params, passou, conta }) => registrarUso(raiz, { pessoa: pessoaDaEntrada(entrada), agente: agenteDaEntrada(entrada), tipo: "tool", alvo: toolName, modo: "escrita", resultado: "ok", args: params, passou, conta, destino: destinoDaAcao(toolName, params), chamada: e.tool_use_id }),
      entrada, sessao, tool, params: e.tool_input ?? {},
      pessoas: lerPessoas(raiz), lerAgentes: () => lerAgentes(raiz), raiz, conexoes,
      rotina: { id: arg("rotina"), versao: arg("rotina-versao") }, lerCrons: () => lerCrons(raiz),
      // `pedido` é publica(): o `tipo` dele (do pedido) vem antes, para o do evento valer (aprovacao.mjs eventoDaAprovacao).
      // `passo`: a chamada que o pedido segura, para o painel mostrar "esperando seu sim" nela (e "recusado" se for o caso).
      aoPedido: (pedido) => registrarPasso(estado, sessao, { ...pedido, tipo: "aprovacao", ...(typeof e.tool_use_id === "string" && e.tool_use_id && { passo: e.tool_use_id.slice(0, 120) }) }),
    });
    if (!r.passa) return negar(r.motivo);
    process.exit(0);
  } catch (erro) { negar(`aprovação: erro ao pedir o sim (${erro?.message ?? erro}).`); }
});
