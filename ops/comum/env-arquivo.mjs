// Grava uma variável no .env da raiz sem mexer no resto: as outras linhas e os comentários ficam como estão.
// A linha de `nome` troca no lugar; se não existe, entra no fim; `null` tira a linha.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NOME = /^[A-Z_][A-Z0-9_]*$/;

export function definirVariavel(raiz, nome, valor) {
  if (typeof nome !== "string" || !NOME.test(nome)) throw new Error(`nome de variável inválido: ${nome}`);
  if (valor !== null && (typeof valor !== "string" || /[\r\n]/.test(valor))) throw new Error("o valor não pode ter quebra de linha");
  const arquivo = join(raiz, ".env");
  const existe = existsSync(arquivo);
  if (!existe && valor === null) return;
  const linhas = existe ? readFileSync(arquivo, "utf8").split(/\r?\n/) : [];
  if (linhas.length && linhas[linhas.length - 1] === "") linhas.pop();
  const eDela = (l) => new RegExp(`^[ \t]*(export[ \t]+)?${nome}[ \t]*=`).test(l);
  const novas = [];
  let achou = false;
  for (const l of linhas) {
    if (!eDela(l)) { novas.push(l); continue; }
    if (valor === null || achou) continue; // repetida: fica só a primeira
    novas.push(`${nome}=${valor}`);
    achou = true;
  }
  if (valor !== null && !achou) novas.push(`${nome}=${valor}`);
  const temporario = arquivo + ".tmp";
  writeFileSync(temporario, novas.length ? novas.join("\n") + "\n" : "", { mode: 0o600 });
  if (process.platform !== "win32") chmodSync(temporario, 0o600);
  renameSync(temporario, arquivo);
}
