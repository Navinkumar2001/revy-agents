// A história da demo (modelos/demo): coerente, fictícia e num formato que o motor aceita.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PERSONAGENS } from "../agente/agentes.mjs";
import { validarHorario } from "../aprovacao/crons.mjs";
import { slugDe } from "../empresa/projetos.mjs";
import { lerConteudo } from "./demo-conteudo.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("a dona é a marina, com dois colaboradores", () => {
  const c = lerConteudo();
  assert.equal(c.dono, "marina");
  assert.deepEqual(Object.keys(c.pessoas).sort(), ["bia", "lucas", "marina"]);
  assert.deepEqual(Object.keys(c.pessoas).filter((p) => c.pessoas[p].dono === true), ["marina"]);
});

test("seis conversas: ids únicos, idades diferentes, começam por quem pede e terminam na resposta", () => {
  const { conversas, pessoas, agentes, projetos } = lerConteudo();
  assert.equal(conversas.length, 6);
  assert.equal(new Set(conversas.map((c) => c.id)).size, 6);
  assert.equal(new Set(conversas.map((c) => c.horasAtras)).size, 6);
  const slugsDosAgentes = agentes.map((a) => slugDe(a.nome)), slugsDosProjetos = projetos.map((p) => slugDe(p.nome));
  for (const c of conversas) {
    assert.match(c.id, UUID);
    assert.ok(c.horasAtras > 0, c.titulo);
    assert.ok(c.custo > 0 && c.custo < 0.5, c.titulo);
    assert.ok(Object.hasOwn(pessoas, c.pessoa), c.titulo);
    assert.equal(c.mensagens[0].role, "user");
    assert.equal(c.mensagens.at(-1).role, "assistant");
    if (c.agente) assert.ok(slugsDosAgentes.includes(c.agente), c.agente);
    if (c.projeto) assert.ok(slugsDosProjetos.includes(c.projeto), c.projeto);
  }
});

test("todo agente tem ao menos uma conversa da dona", () => {
  const { agentes, conversas, dono } = lerConteudo();
  assert.equal(agentes.length, 2);
  for (const a of agentes) {
    assert.ok(PERSONAGENS.includes(a.personagem), a.personagem);
    assert.ok(conversas.some((c) => c.pessoa === dono && c.agente === slugDe(a.nome)), a.nome);
  }
});

test("três rotinas com horário que o timer aceita, dois projetos e duas propostas", () => {
  const { rotinas, projetos, propostas } = lerConteudo();
  assert.equal(rotinas.length, 3);
  for (const r of rotinas) assert.equal(validarHorario(r.horario), r.horario);
  assert.equal(projetos.length, 2);
  assert.equal(propostas.length, 2);
});

test("nada de gente de verdade: e-mail só @exemplo.com.br, telefone só +55 11 90000-00xx, data nenhuma fixa", () => {
  const { textos } = lerConteudo();
  const tudo = textos.join("\n");
  assert.doesNotMatch(tudo, /gustavo|lacerda|elio|revyapp/i);
  for (const [email] of tudo.matchAll(/[\w.+-]+@[\w.-]+\w/g)) assert.match(email, /@exemplo\.com\.br$/);
  for (const [fone] of tudo.matchAll(/\+55[\d\s-]+\d/g)) assert.match(fone, /^\+55 11 90000-00\d\d$/);
  assert.doesNotMatch(tudo, /\b20\d\d\b|\b(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/i);
});
