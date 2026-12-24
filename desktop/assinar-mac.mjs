// Assinatura dos binários que o app do Mac leva fora do Electron (Postgres, git e os módulos nativos do motor). O chip da
// Apple mata na hora um binário sem assinatura. Quem já tem assinatura válida (a do dono do projeto) fica como veio; o
// resto recebe a ad-hoc. O electron-builder assina o app depois e pula estas pastas (package.json, signIgnore).
import { spawnSync } from "node:child_process";
import { binariosEm } from "./macho.mjs";

const codesign = (args) => spawnSync("codesign", args, { encoding: "utf8" });

export function assinarBinarios(pasta, { rodar = codesign, listar = binariosEm } = {}) {
  const todos = listar(pasta);
  const semAssinatura = todos.filter((b) => rodar(["--verify", "--strict", b]).status !== 0);
  for (const b of semAssinatura) {
    const r = rodar(["--force", "--sign", "-", "--timestamp=none", b]);
    if (r.status !== 0) throw new Error(`codesign não assinou ${b}: ${String(r.stderr ?? "").trim()}`);
  }
  return { total: todos.length, assinados: semAssinatura.length };
}
