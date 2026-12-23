// O que sobra do computador agora, para a esteira saber quantos `claude` cabem ao mesmo tempo. Só leitura, sem estado.
//   medirRecursos() -> { livre, total } em bytes, ou null se não deu para medir (quem chama supõe que não cabe mais nada)
// Linux: MemAvailable, e o que falta para o limite do cgroup (contêiner) quando ele é menor. macOS: o os.freemem não conta o que o
// sistema devolve na hora (páginas inativas), então vale o vm_stat. Windows: os.freemem já é a memória disponível.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import os from "node:os";

export const GB = 1024 ** 3;
// Revisores juntos (Review e Segurança): cada um só lê, sem terminal nem navegador. A reserva fica para o painel, o banco e o sistema.
export const POR_REVISOR = 0.75 * GB;
export const RESERVA = 1.5 * GB;
export const cabeMais = (r, n, { cada = POR_REVISOR, reserva = RESERVA } = {}) => Number.isFinite(r?.livre) && r.livre - reserva >= n * cada;

const numero = (t) => { const s = String(t ?? "").trim(); return /^\d+$/.test(s) ? Number(s) : null; };
const campo = (texto, nome) => { const m = new RegExp(`^${nome}:?\\s+(\\d+)`, "m").exec(texto ?? ""); return m ? Number(m[1]) : null; };

// O limite de memória do cgroup e o que dele está em uso. O cache de arquivos inativo sai da conta: o kernel o devolve sozinho.
async function doCgroup(ler) {
  for (const [max, uso, stat, nome] of [
    ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory.stat", "inactive_file"],
    ["/sys/fs/cgroup/memory/memory.limit_in_bytes", "/sys/fs/cgroup/memory/memory.usage_in_bytes", "/sys/fs/cgroup/memory/memory.stat", "total_inactive_file"],
  ]) {
    const limite = numero(await ler(max)), usado = numero(await ler(uso));
    if (limite === null || usado === null) continue;
    return { limite, livre: Math.max(0, limite - Math.max(0, usado - (campo(await ler(stat), nome) ?? 0))) };
  }
  return null;
}

const vmStat = () => new Promise((ok) => { execFile("/usr/bin/vm_stat", { timeout: 3000 }, (e, saida) => ok(e ? "" : String(saida))); });
export async function medirRecursos({ plataforma = process.platform, ler = (p) => readFile(p, "utf8").catch(() => null), rodarVmStat = vmStat, so = os } = {}) {
  try {
    let total = so.totalmem(), livre = so.freemem();
    if (plataforma === "linux") {
      const info = await ler("/proc/meminfo");
      const disponivel = campo(info, "MemAvailable");
      if (disponivel !== null) livre = disponivel * 1024;
      const c = await doCgroup(ler);
      if (c && c.limite < total) { total = c.limite; livre = Math.min(livre, c.livre); }
    } else if (plataforma === "darwin") {
      const t = await rodarVmStat();
      const pagina = Number(/page size of (\d+) bytes/.exec(t)?.[1]);
      const paginas = ["Pages free", "Pages inactive", "Pages speculative", "Pages purgeable"].map((n) => Number(new RegExp(`^${n}:\\s+(\\d+)`, "m").exec(t)?.[1] ?? NaN));
      if (!Number.isFinite(pagina) || !Number.isFinite(paginas[0]) || !Number.isFinite(paginas[1])) return null;
      livre = Math.min(total, pagina * paginas.reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0));
    }
    return Number.isFinite(livre) && Number.isFinite(total) && total > 0 ? { livre, total } : null;
  } catch { return null; }
}
