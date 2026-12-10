// Scopes `brain-claude-*` vivem fora do cgroup do painel e sobrevivem ao restart dele.
// Só o painel roda o `claude`, então qualquer um que exista na subida é órfão.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const TEM_SYSTEMD_RUN = existsSync("/usr/bin/systemd-run") || existsSync("/bin/systemd-run");

export function pararEscoposOrfaos({ plataforma = process.platform, executar = spawnSync, temSystemdRun = TEM_SYSTEMD_RUN } = {}) {
  if (plataforma !== "linux" || !temSystemdRun) return { parados: 0 };
  try {
    const lista = executar("systemctl", ["--user", "list-units", "--type=scope", "--plain", "--no-legend", "brain-claude-*"], { encoding: "utf8" });
    if (!lista || lista.status !== 0) return { parados: 0 };
    const unidades = String(lista.stdout ?? "").split("\n")
      .map((linha) => linha.trim().split(/\s+/)[0])
      .filter((nome) => nome && nome.startsWith("brain-claude-") && nome.endsWith(".scope"));
    let parados = 0;
    for (const unidade of unidades) {
      try {
        const r = executar("systemctl", ["--user", "stop", unidade], { encoding: "utf8" });
        if (r && r.status === 0) parados += 1;
      } catch { /* esse não parou; segue com os outros */ }
    }
    return { parados };
  } catch {
    return { parados: 0 };
  }
}
