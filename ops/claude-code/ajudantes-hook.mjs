#!/usr/bin/env node
// Hook do Claude Code para `Agent` (módulo `subagentes`): até LIMITE ajudantes abertos por conversa, ajudante não abre
// outro (o `claude` 2.1.332 dá `Agent` ao ajudante; sonda do card 4) e nada em segundo plano (a resposta espera todos). O tipo `fork` roda
// sempre em segundo plano, mesmo sem `run_in_background`: a etapa encerra antes dele e o trabalho se perde.
// Cada ajudante aberto é um arquivo `<pasta>/<session_id>/<tool_use_id>`: PreToolUse cria e conta, PostToolUse(Failure) apaga.
// O processo que morre não roda o Post: o painel apaga a pasta da sessão quando o processo seguinte começa (ajudantes-pasta.mjs).
// Criar antes de contar: dois PreToolUse ao mesmo tempo podem os dois negar, nunca os dois passar do limite.
// Fail-closed no PreToolUse, como o trava-hook: negar é sair com 2 e o motivo no stderr.
// `--limite N` troca o LIMITE do chat (a etapa do card passa o dela, permissoes.mjs); ilegível nega todo ajudante.
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LIMITE } from "../agente/ajudantes.mjs";
import { TEMPO_MAX_DO_TURNO_MS } from "./tempo-do-turno.mjs";

// Nenhum turno do chat passa do teto (tempoMax em execucao.mjs): arquivo mais velho é de um claude que morreu.
const VELHO_MS = TEMPO_MAX_DO_TURNO_MS;
const ID = /^[\w-]{1,200}$/;

const negar = (motivo) => { process.stderr.write(`${motivo}\n`); process.exit(2); };
process.on("uncaughtException", (e) => negar(`ajudantes: erro inesperado (${e?.message ?? e}).`));

const i = process.argv.indexOf("--pasta");
const base = i > 0 ? process.argv[i + 1] : null;
const l = process.argv.indexOf("--limite");
const limite = l < 0 ? LIMITE : /^\d{1,2}$/.test(process.argv[l + 1] ?? "") && Number(process.argv[l + 1]) >= 1 ? Number(process.argv[l + 1]) : null;

let bruto = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (p) => { bruto += p; });
process.stdin.on("end", () => {
  let e;
  try { e = JSON.parse(bruto); } catch { return negar("ajudantes: entrada do hook ilegível."); }
  if (e?.tool_name !== "Agent" && e?.tool_name !== "Task") return;
  const inicio = e.hook_event_name === "PreToolUse";
  if (!base || !ID.test(String(e.session_id)) || !ID.test(String(e.tool_use_id))) return inicio ? negar("ajudantes: conversa ou chamada ilegível.") : undefined;
  const dir = join(base, e.session_id), meu = join(dir, e.tool_use_id);
  if (!inicio) return rmSync(meu, { force: true });
  if (limite === null) return negar("ajudantes: limite ilegível.");
  if (e.agent_id) return negar("Ajudante não abre outro ajudante.");
  if (e.tool_input?.run_in_background === true) return negar("Abra o ajudante sem run_in_background: a resposta espera todos os ajudantes.");
  if (e.tool_input?.subagent_type === "fork") return negar("O ajudante fork roda em segundo plano, e a resposta espera todos os ajudantes. Abra um de outro tipo (general-purpose) e escreva no pedido o que ele precisa saber.");
  mkdirSync(dir, { recursive: true });
  writeFileSync(meu, "");
  let abertos = 0;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    let idade;
    try { idade = Date.now() - statSync(p).mtimeMs; } catch { continue; } // outro hook apagou agora
    if (idade > VELHO_MS) rmSync(p, { force: true }); else abertos++;
  }
  if (abertos > limite) { rmSync(meu, { force: true }); negar(`Já há ${limite} ajudantes rodando nesta conversa. Espere um terminar.`); }
});
