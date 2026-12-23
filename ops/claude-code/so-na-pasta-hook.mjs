#!/usr/bin/env node
// Hook do Claude Code nas etapas de um card que ainda espera o plano aprovado: vale para a etapa e para os ajudantes dela.
// Negar é sair com 2 e o motivo no stderr. Na dúvida, nega.
import { porQueNao } from "./so-na-pasta.mjs";

const negar = (motivo) => { process.stderr.write(`${motivo}\n`); process.exit(2); };
process.on("uncaughtException", (e) => negar(`trava do plano: erro inesperado (${e?.message ?? e}).`));

const i = process.argv.indexOf("--pasta"), pasta = i > 0 ? process.argv[i + 1] : null;
let bruto = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (p) => { bruto += p; });
process.stdin.on("end", () => {
  let e;
  try { e = JSON.parse(bruto); } catch { return negar("trava do plano: entrada do hook ilegível."); }
  const motivo = porQueNao(pasta, e?.tool_name, e?.tool_input);
  if (motivo) negar(motivo);
});
