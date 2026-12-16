import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gravarSituacao } from "./servico-comum.mjs";
import { manterServico } from "./manter.mjs";

function workspace(modulo) {
  const raiz = mkdtempSync(join(tmpdir(), "prosp-manter-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { prospeccao: modulo } }));
  return raiz;
}

test("o timer só liga o serviço com algum agente conectado e ele parado", () => {
  const subidos = [];
  const subir = (nome) => (subidos.push(nome), true);
  const raiz = workspace(true), pasta = mkdtempSync(join(tmpdir(), "prosp-manter-pasta-"));
  assert.equal(manterServico(raiz, { pasta, subir }), "ninguem");
  gravarSituacao(pasta, "vendas", { final: "1234", desde: 1, situacao: "deslogada" });
  assert.equal(manterServico(raiz, { pasta, subir }), "ninguem");
  gravarSituacao(pasta, "vendas", { final: "1234", desde: 1, situacao: "ligada" });
  assert.equal(manterServico(raiz, { pasta, subir, vivo: () => true }), "de-pe");
  assert.equal(manterServico(raiz, { pasta, subir }), "subiu");
  assert.deepEqual(subidos, ["prospeccao"]);
  assert.equal(manterServico(raiz, { pasta, subir: () => false }), "nao-subiu");
  const desligado = workspace(false);
  assert.equal(manterServico(desligado, { pasta, subir }), "desligado");
});
