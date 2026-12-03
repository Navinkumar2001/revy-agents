import { test } from "node:test";
import assert from "node:assert/strict";
import { ajustarArgumentos } from "./argumentos.mjs";

const LER = { properties: { caminho: {} }, required: ["caminho"] };
const BUSCAR = { properties: { texto: {}, onde: {} }, required: ["texto"] };
const ARQUIVO = { properties: { arquivo: {}, projeto: {}, caminho: {} }, required: ["caminho", "arquivo"] };

test("apelido vira o nome certo quando o certo faltou (path, consulta)", () => {
  assert.deepEqual(ajustarArgumentos({ path: "Skills/x/SKILL.md" }, LER), { caminho: "Skills/x/SKILL.md" });
  assert.deepEqual(ajustarArgumentos({ consulta: "vaga", onde: "empresa" }, BUSCAR), { texto: "vaga", onde: "empresa" });
});

test("nome certo presente, apelido declarado pela tool ou sem apelido: nada muda", () => {
  assert.deepEqual(ajustarArgumentos({ caminho: "a", path: "b" }, LER), { caminho: "a", path: "b" });
  assert.deepEqual(ajustarArgumentos({ arquivo: "x.pdf" }, ARQUIVO), { arquivo: "x.pdf" });
  assert.deepEqual(ajustarArgumentos({ outro: 1 }, LER), { outro: 1 });
  assert.deepEqual(ajustarArgumentos(undefined, LER), {});
});
