// Scopes `brain-claude-*` vivem fora do cgroup do painel e sobrevivem ao restart dele.
// Só o serviço do painel roda o `claude`, então na subida do serviço todo scope existente é órfão. Um processo fora
// do serviço (uma conversa liberada rodando o server na mão) não pode parar os scopes dos claude vivos.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const TEM_SYSTEMD_RUN = existsSync("/usr/bin/systemd-run") || existsSync("/bin/systemd-run");

const lerCgroup = () => readFileSync("/proc/self/cgroup", "utf8");

export function pararEscoposOrfaos({ plataforma = process.platform, executar = spawnSync, temSystemdRun = TEM_SYSTEMD_RUN, prefixoUnits = "brain-", cgroup = lerCgroup } = {}) {
  if (plataforma !== "linux" || !temSystemdRun) return { parados: 0 };
  let doServico = false;
  try {
    doServico = String(cgroup()).split("\n").some((linha) => linha.trim().endsWith(`/${prefixoUnits}painel.service`));
  } catch { /* sem cgroup legível: não dá para provar que é o serviço */ }
  if (!doServico) {
    console.log("Painel: fora do serviço do painel, scopes de claude não são tocados.");
    return { parados: 0, pulado: "fora do serviço do painel" };
  }
  try {
    const lista = executar("systemctl", ["--user", "list-units", "--type=scope", "--plain", "--no-legend", "brain-claude-*"], { encoding: "utf8" });
    if (!lista || lista.status !== 0) return { parados: 0 };
    const unidades = String(lista.stdout ?? "").split("\n")
      .map((linha) => linha.trim().split(/\s+/)[0])
      .filter((nome) => nome && nome.startsWith("brain-claude-") && nome.endsWith(".scope"));
    if (!unidades.length) return { parados: 0 };
    const r = executar("systemctl", ["--user", "stop", ...unidades], { encoding: "utf8", timeout: 30_000 });
    return { parados: r && r.status === 0 ? unidades.length : 0 };
  } catch {
    return { parados: 0 };
  }
}
