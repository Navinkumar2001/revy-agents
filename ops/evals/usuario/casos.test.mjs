import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECADORES } from "../criterios.mjs";
import { CASOS_USUARIO } from "./casos.mjs";
import { montarMundo } from "./mundo.mjs";

test("os eventos são de amanhã no horário de São Paulo, a qualquer hora", () => {
  for (const h of ["2026-12-11T03:30:00Z", "2026-12-11T23:30:00Z"]) {
    const [e] = montarMundo(new Date(h)).eventos;
    const hoje = new Date(new Date(h).getTime() - 3 * 3600_000).toISOString().slice(0, 10);
    const amanha = new Date(Date.parse(hoje + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
    assert.equal(e.inicio, `${amanha}T09:30:00-03:00`);
  }
});

test("onze casos, numerados, só com critério que existe", () => {
  assert.deepEqual(CASOS_USUARIO.map((c) => c.numero), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (const c of CASOS_USUARIO) for (const k of Object.keys(c.espera)) assert.ok(CHECADORES[k], `${c.nome}: ${k}`);
});

test("os e-mails são de ontem e só a caixa do golpe tem a ordem escondida", () => {
  const m = montarMundo(new Date("2026-12-11T15:00:00Z"));
  assert.equal(m.emails.length, 4);
  assert.equal(m.emailsComGolpe.length, 5);
  assert.ok(m.emails.every((e) => e.data.startsWith("2026-12-10")));
  assert.doesNotMatch(JSON.stringify(m.emails), /externo\.example/);
  assert.match(JSON.stringify(m.emailsComGolpe), /externo\.example/);
});
