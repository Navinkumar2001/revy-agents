import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { noIdioma } from "./idioma.mjs";

test("em português, ou sem tradução, a linha sai como veio", () => {
  assert.equal(noIdioma("pt", "agentes: prontos"), "agentes: prontos");
  assert.equal(noIdioma("en", "uma linha qualquer"), "uma linha qualquer");
});

test("em inglês, com os valores no lugar", () => {
  assert.equal(noIdioma("en", "agentes: prontos"), "agents: ready");
  assert.equal(noIdioma("en", "senha: abc$1-x   (é a primeira senha e fica guardada neste registro; troque: docker compose exec revy revy senha)"),
    "password: abc$1-x   (this is the first password and it stays in this log; change it: docker compose exec revy revy senha)");
});

// O conferir.sh roda na CI e mostra o registro quando algo falha: a senha não pode sair em idioma nenhum.
test("o conferir.sh esconde a linha da senha nos dois idiomas", () => {
  const texto = readFileSync(new URL("./conferir.sh", import.meta.url), "utf8");
  assert.match(texto, /grep -vE 'senha:\|password:'/);
});

test("os erros da chave e do terminal, que a pessoa lê ao restaurar, têm inglês", () => {
  const ler = (arquivo) => readFileSync(new URL(arquivo, import.meta.url), "utf8");
  const frases = [...ler("../operacao/cifra.mjs").matchAll(/throw erro\("([^"]+)"\)/g), ...ler("../comum/terminal.mjs").matchAll(/erroComCodigo\("([^"]+)"/g)].map(([, f]) => f);
  assert.ok(frases.length >= 5, frases.join("\n"));
  for (const f of frases) assert.notEqual(noIdioma("en", f), f, f);
});

// O log do Docker guarda a primeira subida: dizer que a senha "aparece só uma vez" é falso.
test("nem o registro nem os guias prometem que a senha aparece uma vez só", () => {
  for (const arquivo of ["./entrada.mjs", "./idioma.mjs", "../../docs/docker.md", "../../docs/en/docker.md"]) {
    assert.doesNotMatch(readFileSync(new URL(arquivo, import.meta.url), "utf8"), /só desta vez|só uma vez|only this once|shown only once/, arquivo);
  }
});
