// Ajuda para quem escreve script de skill (spec do agente da empresa, seção 7).
// O executor (ops/skills/scripts.mjs) passa o endereço deste arquivo em process.argv[2]; o script não sabe o caminho:
//   const { entrada, ponte, responder } = await import(process.argv[2]);
//   const e = await entrada();
//   const r = await ponte("timesheet_horas", { mes: "2026-09" });   // só nível 2, só tools do cabeçalho
//   responder({ total: 1 });                                         // escreve {"saida":...} e sai com 0
//   if (await ensaio()) responder({ faria: [...] });                  // nível 3: ensaio não muda nada, conta o que faria
// Protocolo: linhas JSON. Entrada: 1ª linha de stdin {"entrada":...}; respostas da ponte vêm nas seguintes.
import { createInterface } from "node:readline";

const linhas = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const esperando = new Map();
let proximo = 1;
let primeira = null;
let modoEnsaio = false;
let bombeando = false;

async function lerLinha() { const { value, done } = await linhas.next(); return done ? null : value; }

async function bombear() {
  if (bombeando) return;
  bombeando = true;
  for (let l = await lerLinha(); l !== null; l = await lerLinha()) {
    let r; try { r = JSON.parse(l).ponte; } catch { continue; }
    const p = esperando.get(r?.id);
    if (!p) continue;
    esperando.delete(r.id);
    if (!esperando.size) process.stdin.unref?.();
    if (r.erro !== undefined) p.reject(new Error(r.erro)); else p.resolve(r.resultado);
  }
}

export function entrada() {
  primeira ??= lerLinha().then((l) => {
    if (l === null) throw new Error("sem entrada");
    const dado = JSON.parse(l);
    modoEnsaio = dado.ensaio === true;
    process.stdin.unref?.(); // sem ponte pendente, ler a entrada não segura o processo vivo
    bombear();
    return dado.entrada;
  });
  return primeira;
}

export async function ensaio() { await entrada(); return modoEnsaio; }

export function ponte(tool, params = {}) {
  const id = proximo++;
  return new Promise((resolve, reject) => {
    esperando.set(id, { resolve, reject });
    process.stdin.ref?.();
    process.stdout.write(JSON.stringify({ ponte: { id, tool, params } }) + "\n");
  });
}

export function responder(saida) {
  process.stdout.write(JSON.stringify({ saida }) + "\n", () => process.exit(0));
}
