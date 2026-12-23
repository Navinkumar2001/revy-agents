import test from "node:test";
import assert from "node:assert/strict";
import { GB, cabeMais, medirRecursos } from "./recursos.mjs";

const so = (livre, total) => ({ freemem: () => livre, totalmem: () => total });
const leitor = (arquivos) => async (p) => arquivos[p] ?? null;

test("Linux: MemAvailable, não o que o os.freemem diz", async () => {
  const ler = leitor({ "/proc/meminfo": "MemTotal:        8000000 kB\nMemFree:          200000 kB\nMemAvailable:    4000000 kB\n" });
  assert.deepEqual(await medirRecursos({ plataforma: "linux", ler, so: so(1, 8 * GB) }), { livre: 4000000 * 1024, total: 8 * GB });
});
test("Linux num contêiner: vale o limite do cgroup (v2 e v1), sem contar o cache inativo", async () => {
  const info = { "/proc/meminfo": "MemAvailable:    30000000 kB\n" };
  const v2 = { ...info, "/sys/fs/cgroup/memory.max": `${4 * GB}\n`, "/sys/fs/cgroup/memory.current": `${3 * GB}\n`, "/sys/fs/cgroup/memory.stat": `anon 5\ninactive_file ${GB}\n` };
  assert.deepEqual(await medirRecursos({ plataforma: "linux", ler: leitor(v2), so: so(1, 32 * GB) }), { livre: 2 * GB, total: 4 * GB });
  const d = "/sys/fs/cgroup/memory/";
  const v1 = { ...info, [`${d}memory.limit_in_bytes`]: `${4 * GB}`, [`${d}memory.usage_in_bytes`]: `${3 * GB}`, [`${d}memory.stat`]: `total_inactive_file ${GB}\n` };
  assert.deepEqual(await medirRecursos({ plataforma: "linux", ler: leitor(v1), so: so(1, 32 * GB) }), { livre: 2 * GB, total: 4 * GB });
  const semLimite = { ...info, "/sys/fs/cgroup/memory.max": "max\n", "/sys/fs/cgroup/memory.current": "5\n" };
  assert.equal((await medirRecursos({ plataforma: "linux", ler: leitor(semLimite), so: so(1, 32 * GB) })).total, 32 * GB);
});
test("macOS: soma as páginas que o sistema devolve na hora; sem o vm_stat, null", async () => {
  const saida = "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                  10000.\nPages active:               900000.\nPages inactive:             200000.\nPages speculative:            5000.\nPages purgeable:              1000.\n";
  assert.deepEqual(await medirRecursos({ plataforma: "darwin", rodarVmStat: async () => saida, so: so(1, 32 * GB) }), { livre: 216000 * 16384, total: 32 * GB });
  assert.equal(await medirRecursos({ plataforma: "darwin", rodarVmStat: async () => "", so: so(1, 32 * GB) }), null);
});
test("Windows: a memória disponível do sistema", async () => {
  assert.deepEqual(await medirRecursos({ plataforma: "win32", so: so(9 * GB, 32 * GB) }), { livre: 9 * GB, total: 32 * GB });
});
test("CPU: quanto rodou entre as duas leituras, e a cota do contêiner nos processadores", async () => {
  // A primeira leitura conta os processadores; as outras duas medem.
  let vez = 0;
  const comCpu = { ...so(9 * GB, 32 * GB), cpus: () => { const n = Math.max(0, vez++ - 1); return Array.from({ length: 4 }, () => ({ times: { user: 100 + 60 * n, sys: 0, idle: 100 + 40 * n } })); } };
  const maquina = { ...so(9 * GB, 32 * GB), cpus: () => Array.from({ length: 4 }, () => ({ times: { user: 1, idle: 1 } })) };
  const r = await medirRecursos({ cpu: true, plataforma: "win32", so: comCpu, esperar: async () => {} });
  assert.deepEqual([r.nucleos, Number(r.cpu.toFixed(2))], [4, 0.6]);
  const ler = leitor({ "/proc/meminfo": "MemAvailable:    8000000 kB\n", "/sys/fs/cgroup/cpu.max": "200000 100000\n" });
  const parada = await medirRecursos({ cpu: true, plataforma: "linux", ler, so: maquina, esperar: async () => {} });
  assert.deepEqual([parada.nucleos, parada.cpu], [2, null], "o contador que não andou não é medida");
});
test("cabeMais: com a reserva do sistema; sem medida, não cabe", () => {
  assert.equal(cabeMais({ livre: 3 * GB }, 2), true);
  assert.equal(cabeMais({ livre: 2.9 * GB }, 2), false);
  assert.equal(cabeMais(null, 1), false);
});
