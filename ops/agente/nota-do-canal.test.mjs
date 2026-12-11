import { test } from "node:test";
import assert from "node:assert/strict";
import { notaDoDesenvolvedor } from "./nota-do-canal.mjs";

const dev = { nome: "Dev", esteira: { etapas: {} } };

test("com esteira e domínio, a nota tem o link da conversa do agente", () => {
  const n = notaDoDesenvolvedor({ agente: dev, id: "dev", dominio: " HTTPS://Painel.Exemplo.com/ " });
  assert.match(n, /https:\/\/painel\.exemplo\.com\/conversa\?agente=dev/);
  assert.match(n, /card, spec, PR/);
});

test("com esteira e sem domínio, aponta a conversa pelo nome", () => {
  const n = notaDoDesenvolvedor({ agente: dev, id: "dev", dominio: "" });
  assert.match(n, /no painel, na conversa de Dev/);
  assert.doesNotMatch(n, /https:/);
});

test("sem esteira, a nota é vazia", () => {
  assert.equal(notaDoDesenvolvedor({ agente: { nome: "Finanças" }, id: "financas", dominio: "x.com" }), "");
  assert.equal(notaDoDesenvolvedor({ id: "ghost", dominio: "x.com" }), "");
});
