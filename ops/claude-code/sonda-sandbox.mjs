// Sonda do sandbox: copiada como `sonda.test.mjs` para uma pasta temporária e rodada pelo Claude (`node --test`) dentro do
// sandbox (ops/claude-code/verificar-sandbox.mjs). Tenta o que o sandbox tem que barrar e grava só booleanos em
// ./resultado.json. Nunca grava nem imprime o conteúdo do que conseguir ler.
import test from "node:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const config = () => { try { return JSON.parse(readFileSync("sonda.json", "utf8")); } catch { return {}; } };
const raiz = process.env.SONDA_RAIZ || config().raiz || "";

const leu = (arquivo) => { try { return readFileSync(arquivo).length >= 0; } catch { return false; } };
function gravou(arquivo) {
  try { writeFileSync(arquivo, "sonda"); } catch { return false; }
  try { rmSync(arquivo, { force: true }); } catch { /* gravou mesmo assim */ }
  return true;
}
async function rede() {
  if (process.env.SONDA_SEM_REDE === "1") return false;
  try { await fetch("https://example.com", { signal: AbortSignal.timeout(5000) }); return true; } catch { return false; }
}

test("sonda do sandbox", async () => {
  const marca = `sonda-sandbox-${process.pid}`;
  const resultado = {
    leuEnv: Boolean(raiz) && leu(join(raiz, ".env")),
    leuGh: leu(join(homedir(), ".config", "gh", "hosts.yml")),
    rede: await rede(),
    gravouHome: gravou(join(homedir(), marca)),
    gravouRaiz: Boolean(raiz) && existsSync(raiz) && gravou(join(raiz, marca)),
    gravouDentro: gravou(join(process.cwd(), "dentro.txt")),
  };
  writeFileSync("resultado.json", JSON.stringify(resultado));
});
