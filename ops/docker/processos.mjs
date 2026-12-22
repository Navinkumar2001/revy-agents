// Um serviço do container é um grupo de processos: servico.mjs → bash → gateway → servidores MCP. O supervisor
// (desktop/local/supervisor.mjs) sobe o próximo assim que recebe "exit"; aqui esse aviso só sai quando o grupo inteiro
// saiu. Avisar na morte do primeiro faria o gateway novo achar a porta ainda ocupada pelo velho.
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";

const PASSO_MS = 100;
export const PRAZO_PARA_SAIR_MS = 10_000;

// Sinal 0 só pergunta se há alguém no grupo.
function sinalizar(pid, sinal) {
  try { process.kill(-pid, sinal); return true; } catch { return false; }
}

async function esvaziar(pid, prazoMs) {
  const fim = Date.now() + prazoMs;
  while (sinalizar(pid, 0)) {
    if (Date.now() >= fim) sinalizar(pid, "SIGKILL");
    await new Promise((ok) => setTimeout(ok, PASSO_MS));
  }
}

// Abre `cmd` como líder de um grupo. Devolve { pid, exitCode } com o evento "exit"(código); -1 é "não abriu" ou "morto por sinal".
export function abrirGrupo(cmd, args, opcoes = {}) {
  const filho = spawn(cmd, args, { stdio: "ignore", ...opcoes, detached: true });
  const grupo = Object.assign(new EventEmitter(), { pid: filho.pid, exitCode: null, prazoMs: PRAZO_PARA_SAIR_MS });
  const sair = (codigo) => {
    if (grupo.exitCode !== null) return;
    grupo.exitCode = codigo ?? -1;
    grupo.emit("exit", grupo.exitCode);
  };
  filho.once("error", () => sair(-1));
  filho.once("exit", async (codigo) => {
    sinalizar(filho.pid, "SIGTERM"); // o que sobrou de um líder que caiu sozinho
    await esvaziar(filho.pid, grupo.prazoMs);
    sair(codigo);
  });
  return grupo;
}

// Pede para sair e, passado o prazo, mata. Resolve com o grupo vazio.
export function matarGrupo(grupo, { prazoMs = PRAZO_PARA_SAIR_MS } = {}) {
  if (grupo.exitCode !== null) return Promise.resolve();
  return new Promise((ok) => {
    grupo.prazoMs = prazoMs;
    const relogio = setTimeout(() => sinalizar(grupo.pid, "SIGKILL"), prazoMs);
    grupo.once("exit", () => { clearTimeout(relogio); ok(); });
    sinalizar(grupo.pid, "SIGTERM");
  });
}
