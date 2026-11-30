#!/usr/bin/env node
// Hook PreToolUse do Claude Code para Bash: recusa push, gh de escrita e o repo-travado (ops/claude-code/trava.mjs).
// Fail-closed: negar é sair com 2 e o motivo no stderr; qualquer exceção, entrada ilegível ou dúvida também nega.
// O comando do hook ainda termina em "|| exit 2" (permissoes.mjs), para o node quebrado também negar.
import { analisar, remotoDe } from "./trava.mjs";

const negar = (motivo) => { process.stderr.write(`${motivo}\n`); process.exit(2); };
process.on("uncaughtException", (e) => negar(`trava: erro inesperado (${e?.message ?? e}).`));

let bruto = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (p) => { bruto += p; });
process.stdin.on("end", () => {
  try {
    let e;
    try { e = JSON.parse(bruto); } catch { return negar("trava: entrada do hook ilegível."); }
    if (e?.tool_name !== "Bash") return;
    const comando = e?.tool_input?.command;
    if (typeof comando !== "string") return negar("trava: comando ilegível.");
    // A marca vem do comando do hook (permissoes.mjs), nunca da entrada: o JSON do PreToolUse não decide liberação.
    const r = analisar(comando, { cwd: e.cwd ?? "", remoto: remotoDe(e.cwd), escrita: process.argv.includes("--escrita") });
    if (r.bloqueado) negar(r.motivo);
  } catch (erro) { negar(`trava: erro ao analisar (${erro?.message ?? erro}).`); }
});
