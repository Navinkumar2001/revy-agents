// Roda um comando e devolve { status, stdout, stderr }. Não lança por status diferente de 0 (só por não conseguir iniciar).
// Os módulos recebem este `executar` por parâmetro: os testes trocam por um falso ou usam git de verdade em pasta temporária.
import { spawn } from "node:child_process";
import { lideraGrupo, matarArvore } from "../comum/arvore.mjs";

// `ambiente` substitui o process.env por inteiro (allowlist); `env` só soma por cima dele.
// O stdout guarda os primeiros 4 MB e volta com `cortado: true` se passou disso. Com `fim`, guarda só os últimos `fim`
// caracteres (um log longo, de que só o fim serve). `sinal` (o Parar do dono): o filho nasce líder do próprio grupo e o abort mata a
// árvore inteira (o `node --test` abre um processo por arquivo); volta com `abortado: true`.
export function executar(cmd, args, { cwd, env, ambiente, tempo = 120_000, entrada, fim, sinal } = {}) {
  return new Promise((ok, falha) => {
    let filho, stdout = "", stderr = "", venceu = false, cortado = false, abortado = false;
    if (sinal?.aborted) return ok({ status: null, stdout, stderr, abortado: true });
    try { filho = spawn(cmd, args, { cwd, env: ambiente ? { ...ambiente, ...env } : env ? { ...process.env, ...env } : process.env, stdio: [entrada === undefined ? "ignore" : "pipe", "pipe", "pipe"], windowsHide: true, ...(sinal && { detached: lideraGrupo() }) }); } catch (e) { return falha(e); }
    const aoAbortar = () => { abortado = true; matarArvore(filho); };
    sinal?.addEventListener("abort", aoAbortar, { once: true });
    const relogio = setTimeout(() => { venceu = true; if (sinal) matarArvore(filho); else filho.kill(); }, tempo);
    filho.stdout.on("data", (p) => {
      if (fim) stdout = (stdout + p).slice(-fim);
      else if (stdout.length < 4_000_000) stdout += p;
      else cortado = true;
    });
    filho.stderr.on("data", (p) => { stderr = (stderr + p).slice(-8000); });
    filho.on("error", (e) => { clearTimeout(relogio); sinal?.removeEventListener("abort", aoAbortar); falha(e); });
    filho.on("close", (status) => { clearTimeout(relogio); sinal?.removeEventListener("abort", aoAbortar); ok({ status: venceu || abortado ? null : status, stdout, stderr, ...(venceu && { timeout: true }), ...(abortado && { abortado: true }), ...(cortado && { cortado: true }) }); });
    if (entrada !== undefined) filho.stdin.end(entrada);
  });
}
