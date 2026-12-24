// Uma pasta de workspace só com idiomas: a instalação, o dono e quem mais o teste quiser. Vale para tx e noIdiomaDe até o fim do teste.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { esquecerIdioma } from "../comum/texto.mjs";

export function idiomaDeTeste(t, { instalacao = "pt", dono = "rui", perfis = {} } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "idioma-de-teste-")), antes = process.env.BRAIN_RAIZ;
  mkdirSync(join(raiz, "config", "perfis"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ idioma: instalacao }));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ [dono]: { dono: true }, ...Object.fromEntries(Object.keys(perfis).filter((p) => p !== dono).map((p) => [p, {}])) }));
  for (const [pessoa, idioma] of Object.entries(perfis)) writeFileSync(join(raiz, "config", "perfis", `${pessoa}.json`), JSON.stringify({ idioma }));
  process.env.BRAIN_RAIZ = raiz; esquecerIdioma();
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_RAIZ; else process.env.BRAIN_RAIZ = antes; esquecerIdioma(); rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  return raiz;
}
