// O que sobra do computador agora, para a esteira saber quantos `claude` cabem ao mesmo tempo. Só leitura, sem estado.
//   medirRecursos() -> { livre, total } em bytes, ou null se não deu para medir (quem chama supõe que não cabe mais nada)
//   medirRecursos({ cpu: true }) -> também { nucleos, cpu }: quantos processadores há e quanto deles está em uso (0 a 1, null sem medida)
// Linux: MemAvailable, e o que falta para o limite do cgroup (contêiner) quando ele é menor. macOS: o os.freemem não conta o que o
// sistema devolve na hora (páginas inativas), então vale o vm_stat. Windows: os.freemem já é a memória disponível.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import os from "node:os";

export const GB = 1024 ** 3;
// Revisores juntos (Review e Segurança): cada um só lê, sem terminal nem navegador. A reserva fica para o painel, o banco e o sistema.
// Os dois juntos pedem 3 GB livres. Medido num PC com Windows em 23 dez 2026 (claude 2.1): revisando um diff de 5 linhas, cada um chegou a
// 0,3 GB; três sessões comuns e longas chegaram a 0,3, 0,6 e 0,7 GB. O 0,75 é para o diff grande. No Linux ainda não foi medido.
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

// Quanto da CPU está em uso, entre duas leituras do contador do sistema (o os.loadavg é sempre 0 no Windows).
async function usoDaCpu(so, esperar) {
  const ler = () => so.cpus().reduce((s, c) => { const t = Object.values(c.times).reduce((a, b) => a + b, 0); return { total: s.total + t, parado: s.parado + c.times.idle }; }, { total: 0, parado: 0 });
  const antes = ler();
  await esperar();
  const depois = ler(), total = depois.total - antes.total;
  return total > 0 ? Math.min(1, Math.max(0, 1 - (depois.parado - antes.parado) / total)) : null;
}
// Os processadores que este processo pode usar: o contêiner pode ter uma cota menor que a máquina.
async function nucleosDe(so, plataforma, ler) {
  const todos = so.cpus().length || 1;
  const cota = plataforma === "linux" ? /^(\d+) (\d+)/.exec((await ler("/sys/fs/cgroup/cpu.max")) ?? "") : null;
  return cota ? Math.max(1, Math.min(todos, Math.floor(Number(cota[1]) / Number(cota[2])))) : todos;
}

const UM_SEGUNDO = () => new Promise((ok) => { setTimeout(ok, 1000); });
export async function medirRecursos({ cpu = false, plataforma = process.platform, ler = (p) => readFile(p, "utf8").catch(() => null), rodarVmStat = vmStat, so = os, esperar = UM_SEGUNDO } = {}) {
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
    if (!Number.isFinite(livre) || !Number.isFinite(total) || total <= 0) return null;
    return { livre, total, ...(cpu && { nucleos: await nucleosDe(so, plataforma, ler), cpu: await usoDaCpu(so, esperar) }) };
  } catch { return null; }
}
