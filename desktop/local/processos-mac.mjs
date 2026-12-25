// Os processos no Mac: listar, achar quem segura uma porta e matar uma árvore. No Windows isso é PowerShell e taskkill
// (modo-local.mjs). As leituras das saídas são puras, com teste em qualquer sistema.
import { execFile } from "node:child_process";
import { basename } from "node:path";

const rodar = (cmd, args) => new Promise((ok) => execFile(cmd, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 20_000 }, (_e, saida) => ok(saida ?? "")));
const PS = ["-xww", "-o", "pid=,ppid=,command="]; // -x: os da pessoa, com ou sem terminal

// Os mesmos campos do Win32_Process, para as regras de logica-local.mjs valerem nos dois.
export function lerPs(texto) {
  return String(texto).split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(l)).filter(Boolean)
    .map(([, pid, pai, linha]) => ({ ProcessId: Number(pid), ParentProcessId: Number(pai), CommandLine: linha.trim() }));
}

// `lsof -d txt -Fpn`: "p<pid>" e depois um "n<arquivo>" por arquivo de código aberto; o primeiro é o executável.
export function lerExecutaveis(texto) {
  const achados = new Map();
  let pid = null;
  for (const l of String(texto).split("\n")) {
    if (l[0] === "p") pid = Number(l.slice(1));
    else if (l[0] === "n" && pid && !achados.has(pid)) achados.set(pid, l.slice(1));
  }
  return achados;
}

export function descendentes(lista, pid) {
  const filhos = new Map();
  for (const p of lista) filhos.set(p.ParentProcessId, [...(filhos.get(p.ParentProcessId) ?? []), p.ProcessId]);
  const todos = [], fila = [pid], vistos = new Set([pid]);
  while (fila.length) for (const f of filhos.get(fila.shift()) ?? []) if (!vistos.has(f)) { vistos.add(f); todos.push(f); fila.push(f); }
  return todos;
}

// O executável vem do lsof e não da linha de comando: o OpenClaw e o Claude Code trocam o próprio título, e o ps passa a
// mostrar só ele. Os do sistema ficam de fora da pergunta: são centenas e nunca são do app.
export async function listarProcessosDoMac() {
  const lista = lerPs(await rodar("/bin/ps", PS)).filter((p) => p.ProcessId !== process.pid && !/^\/(System|usr\/libexec|Library\/Apple)\//.test(p.CommandLine));
  if (!lista.length) return [];
  const exes = lerExecutaveis(await rodar("/usr/sbin/lsof", ["-nPw", "-a", "-p", lista.map((p) => p.ProcessId).join(","), "-d", "txt", "-Fpn"]));
  return lista.map((p) => ({ ...p, ExecutablePath: exes.get(p.ProcessId) ?? null }));
}

export async function quemEscutaNoMac(porta) {
  const pid = Number((await rodar("/usr/sbin/lsof", ["-nPw", `-iTCP:${Number(porta)}`, "-sTCP:LISTEN", "-t"])).split("\n")[0]) || null;
  if (!pid) return null;
  const p = (await listarProcessosDoMac()).find((x) => x.ProcessId === pid) ?? { ProcessId: pid };
  return { ...p, ...(p.ExecutablePath && { Name: basename(p.ExecutablePath) }) };
}

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sinal = (pid, s) => { try { process.kill(pid, s); } catch { /* já saiu */ } };

// Pede para a árvore sair e, passado o prazo, mata quem ficou. A lista sai antes do primeiro sinal: morto o pai, os filhos
// passam para o launchd e se perderiam.
export async function matarArvoreNoMac(pid, { prazoMs = 5000 } = {}) {
  const todos = [pid, ...descendentes(lerPs(await rodar("/bin/ps", PS)), pid)];
  for (const p of todos) sinal(p, "SIGTERM");
  const fim = Date.now() + prazoMs;
  while (Date.now() < fim && todos.some(vivo)) await new Promise((r) => setTimeout(r, 100));
  for (const p of todos.filter(vivo)) sinal(p, "SIGKILL");
}
