#!/usr/bin/env node
// Hook PreToolUse do Claude Code para Bash: recusa push e escrita no repo-travado (ops/claude-code/trava.mjs).
// Lê o JSON do evento no stdin; para negar, imprime a decisão em JSON e sai com 0. Entrada ilegível = nega.
import { analisar, remotoDe } from "./trava.mjs";

const negar = (motivo) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: motivo } }) + "\n");

let bruto = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (p) => { bruto += p; });
process.stdin.on("end", () => {
  let e;
  try { e = JSON.parse(bruto); } catch { return negar("trava do repo-travado: entrada do hook ilegível."); }
  if (e?.tool_name !== "Bash") return;
  const comando = e?.tool_input?.command;
  if (typeof comando !== "string") return negar("trava do repo-travado: comando ilegível.");
  const r = analisar(comando, { cwd: e.cwd ?? "", remoto: remotoDe(e.cwd) });
  if (r.bloqueado) negar(r.motivo);
});
