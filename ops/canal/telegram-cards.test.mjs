// O que a conversa do Telegram com um agente do painel lembra: o card em foco, os cards tocados por lá e a conversa do dia.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cardLigado, conversaDoDia, desligarCard, guardarConversaDoDia, lerFoco, ligarCard, marcarFoco } from "./telegram-cards.mjs";

function raiz(t) {
  const r = mkdtempSync(join(tmpdir(), "tg-cards-"));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return r;
}

test("foco por agente: o último marcado vale; número inválido não grava", (t) => {
  const r = raiz(t);
  assert.equal(lerFoco(r, "oficina"), null);
  marcarFoco(r, "oficina", 3, 1000);
  marcarFoco(r, "outra", 9, 1500);
  marcarFoco(r, "oficina", 5, 2000);
  marcarFoco(r, "oficina", -1, 3000);
  marcarFoco(r, "oficina", "7", 3000);
  assert.deepEqual(lerFoco(r, "oficina"), { numero: 5, quando: 2000 });
  assert.deepEqual(lerFoco(r, "outra"), { numero: 9, quando: 1500 });
});

test("card ligado ao Telegram: liga, desliga (o painel) e sobrevive a outro gravar; arquivo quebrado vale vazio", (t) => {
  const r = raiz(t);
  assert.equal(cardLigado(r, 4), false);
  ligarCard(r, 4);
  marcarFoco(r, "oficina", 4);
  assert.equal(cardLigado(r, 4), true);
  assert.equal(cardLigado(r, 5), false);
  desligarCard(r, 4);
  desligarCard(r, 4);
  assert.equal(cardLigado(r, 4), false);
  assert.equal(lerFoco(r, "oficina").numero, 4, "desligar não mexe no foco");
  mkdirSync(join(r, "estado"), { recursive: true });
  writeFileSync(join(r, "estado", "telegram-cards.json"), "{");
  assert.equal(cardLigado(r, 4), false);
  assert.equal(lerFoco(r, "oficina"), null);
  ligarCard(r, 8);
  assert.equal(cardLigado(r, 8), true);
});

test("conversa do dia: a do mesmo dia volta; outro dia, nada", (t) => {
  const r = raiz(t);
  assert.equal(conversaDoDia(r, "vitrine", "20/12"), null);
  guardarConversaDoDia(r, "vitrine", "20/12", "c1");
  assert.equal(conversaDoDia(r, "vitrine", "20/12"), "c1");
  assert.equal(conversaDoDia(r, "vitrine", "21/12"), null);
  assert.equal(conversaDoDia(r, "outra", "20/12"), null);
});
