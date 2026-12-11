// Port de test/regras.test.mjs, test/telefone.test.mjs e do teste de horasUteis de test/comandos.test.mjs
// do sistema antigo de prospecção. A escada agora vem como argumento.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FUSO, HORARIO_PADRAO, chaveTelefone, dataLocal, dentroDoHorario, ehCelular, horasUteis, normalizar, paraE164, proximoPreco,
} from "./regras.mjs";

const ESCADA = [997, 847, 767, 693];

test("escada de preço", () => {
  assert.equal(proximoPreco(null, ESCADA), 997);
  assert.equal(proximoPreco(997, ESCADA), 847);
  assert.equal(proximoPreco(767, ESCADA), 693);
  assert.equal(proximoPreco(693, ESCADA), null);
});

test("horário comercial em SP", () => {
  assert.equal(FUSO, "America/Sao_Paulo");
  assert.deepEqual(HORARIO_PADRAO, { inicio: 9, fim: 18, dias: [1, 2, 3, 4, 5] });
  assert.equal(dentroDoHorario(new Date("2026-10-21T12:00:00Z")), true);
  assert.equal(dentroDoHorario(new Date("2026-10-21T11:59:00Z")), false);
  assert.equal(dentroDoHorario(new Date("2026-10-21T21:00:00Z")), false);
  assert.equal(dentroDoHorario(new Date("2026-10-24T15:00:00Z")), false);
});

test("data local vira o dia em SP, não em UTC", () => {
  assert.equal(dataLocal(new Date("2026-10-22T02:00:00Z")), "2026-10-21");
});

test("horasUteis conta só seg-sex 9h-18h de SP", () => {
  // ter 17:00 SP -> qua 10:00 SP = 1h (ter) + 1h (qua)
  assert.equal(horasUteis("2026-10-20T20:00:00Z", new Date("2026-10-21T13:00:00Z")), 2);
  // sex 17:00 -> seg 9:30 = 1.5h
  assert.equal(horasUteis("2026-10-23T20:00:00Z", new Date("2026-10-26T12:30:00Z")), 1.5);
});

test("celular e fixo", () => {
  assert.equal(paraE164("(51) 99999-0001"), "+5551999990001");
  assert.equal(ehCelular("+5551999990001"), true);
  assert.equal(ehCelular(paraE164("+55 51 3999-0001")), false);
  assert.equal(paraE164("123"), null);
});

test("chaveTelefone fica com DDD + 8 dígitos, com ou sem o 55 e o 9", () => {
  assert.equal(chaveTelefone("+5551999990001"), "5199990001");
  assert.equal(chaveTelefone("555199990001"), "5199990001");
  assert.equal(chaveTelefone("(51) 99999-0001"), "5199990001");
  assert.equal(chaveTelefone(""), null);
  assert.equal(chaveTelefone("123"), null);
});

test("normalizar põe em minúsculas e junta os espaços", () => {
  assert.equal(normalizar("  Oi,\n  Tudo   BEM? "), "oi, tudo bem?");
});
