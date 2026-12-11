// Roda um comando e devolve { status, stdout, stderr }. Não lança por status diferente de 0 (só por não conseguir iniciar).
// Os módulos recebem este `executar` por parâmetro: os testes trocam por um falso ou usam git de verdade em pasta temporária.
import { spawn } from "node:child_process";

// `ambiente` substitui o process.env por inteiro (allowlist); `env` só soma por cima dele.
// O stdout guarda os primeiros 4 MB e volta com `cortado: true` se passou disso. Com `fim`, guarda só os últimos `fim`
// caracteres (um log longo, de que só o fim serve).
export function executar(cmd, args, { cwd, env, ambiente, tempo = 120_000, entrada, fim } = {}) {
  return new Promise((ok, falha) => {
    let filho, stdout = "", stderr = "", venceu = false, cortado = false;
    try { filho = spawn(cmd, args, { cwd, env: ambiente ? { ...ambiente, ...env } : env ? { ...process.env, ...env } : process.env, stdio: [entrada === undefined ? "ignore" : "pipe", "pipe", "pipe"], windowsHide: true }); } catch (e) { return falha(e); }
    const relogio = setTimeout(() => { venceu = true; filho.kill(); }, tempo);
    filho.stdout.on("data", (p) => {
      if (fim) stdout = (stdout + p).slice(-fim);
      else if (stdout.length < 4_000_000) stdout += p;
      else cortado = true;
    });
    filho.stderr.on("data", (p) => { stderr = (stderr + p).slice(-8000); });
    filho.on("error", (e) => { clearTimeout(relogio); falha(e); });
    filho.on("close", (status) => { clearTimeout(relogio); ok({ status: venceu ? null : status, stdout, stderr, ...(venceu && { timeout: true }), ...(cortado && { cortado: true }) }); });
    if (entrada !== undefined) filho.stdin.end(entrada);
  });
}
