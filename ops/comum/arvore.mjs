// Matar um filho e tudo o que ele abriu. POSIX: o filho tem que ter nascido com `detached: true` (líder do próprio
// grupo) e o sinal vai para o grupo. Windows: `taskkill /T /F` desce a árvore pelo pid.
import { spawnSync } from "node:child_process";

export const lideraGrupo = (plataforma = process.platform) => plataforma !== "win32";

export function matarArvore(filho, { sinal = "SIGKILL", plataforma = process.platform } = {}) {
  try {
    if (lideraGrupo(plataforma)) process.kill(-filho.pid, sinal);
    else spawnSync("taskkill", ["/pid", String(filho.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } catch { /* o grupo já acabou */ }
  try { filho.kill(sinal); } catch { /* idem */ }
}
