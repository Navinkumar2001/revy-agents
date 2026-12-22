// A história da demo (modelos/demo): coerente, fictícia e num formato que o motor aceita.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PERSONAGENS } from "../agente/agentes.mjs";
import { validarHorario } from "../aprovacao/crons.mjs";
import { slugDe } from "../empresa/projetos.mjs";
import { problemasDaSkill } from "../skills/skills.mjs";
import { TETOS_PADRAO } from "./consumo.mjs";
import { lerConteudo as lerPasta, pastaDaDemo } from "./demo-conteudo.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

for (const idioma of ["pt", "en"]) {
const lerConteudo = () => lerPasta(pastaDaDemo(idioma));

test(`${idioma}: a dona é a marina, e o escritório parece cheio`, () => {
  const c = lerConteudo();
  assert.equal(c.dono, "marina");
  const minimo = { pessoas: 6, agentes: 7, projetos: 7, skills: 4, memoria: 12, rotinas: 9, propostas: 5, conversas: 30 };
  for (const [parte, n] of Object.entries(minimo)) assert.ok(Object.keys(c[parte]).length >= n, `${parte}: ${Object.keys(c[parte]).length} de ${n}`);
  assert.deepEqual(Object.keys(c.pessoas).filter((p) => c.pessoas[p].dono === true), ["marina"]);
});

test(`${idioma}: conversas: ids únicos, horários diferentes e de expediente, começam por quem pede e terminam na resposta`, () => {
  const { conversas, pessoas, agentes, projetos } = lerConteudo();
  assert.equal(new Set(conversas.map((c) => c.id)).size, conversas.length);
  assert.equal(new Set(conversas.map((c) => c.titulo)).size, conversas.length);
  assert.equal(new Set(conversas.map((c) => `${c.diasAtras} ${c.hora}`)).size, conversas.length);
  const slugsDosAgentes = agentes.map((a) => slugDe(a.nome)), slugsDosProjetos = projetos.map((p) => slugDe(p.nome));
  for (const c of conversas) {
    assert.match(c.id, UUID);
    assert.ok(Number.isInteger(c.diasAtras) && c.diasAtras >= 0, c.titulo);
    assert.match(c.hora, /^(0[89]|1[0-8]):[0-5]\d$/, c.titulo);
    c.mensagens.forEach((m, i) => assert.equal(m.role, i % 2 ? "assistant" : "user", c.titulo));
    assert.ok(c.custo > 0 && c.custo < 0.5, c.titulo);
    assert.ok(Object.hasOwn(pessoas, c.pessoa), c.titulo);
    assert.equal(c.mensagens[0].role, "user");
    assert.equal(c.mensagens.at(-1).role, "assistant");
    if (c.agente) assert.ok(slugsDosAgentes.includes(c.agente), c.agente);
    if (c.projeto) assert.ok(slugsDosProjetos.includes(c.projeto), c.projeto);
  }
});

test(`${idioma}: todo agente tem ao menos três conversas da dona`, () => {
  const { agentes, conversas, dono } = lerConteudo();
  for (const a of agentes) {
    assert.ok(PERSONAGENS.includes(a.personagem), a.personagem);
    assert.ok(conversas.filter((c) => c.pessoa === dono && c.agente === slugDe(a.nome)).length >= 3, a.nome);
  }
});

test(`${idioma}: o resumo de cada projeto aparece preenchido, e nada fica escondido na tela`, () => {
  for (const { nome, memoria } of lerConteudo().projetos) {
    for (const tipo of ["responsável", "etapa", "prazo"]) assert.equal(memoria.filter((m) => m.tipo === tipo).length, 1, `${nome}: ${tipo}`);
    assert.ok(memoria.find((m) => m.tipo === "prazo").emDias > 0, nome);
    // Contato e contrato só aparecem no projeto ligado a uma pasta de cliente em Spaces, que a demo não tem.
    assert.ok(!memoria.some((m) => ["contato", "contrato"].includes(m.tipo)), nome);
  }
});

test(`${idioma}: nada repetido: nomes, fatos e propostas são únicos`, () => {
  const { agentes, projetos, skills, rotinas, memoria, propostas } = lerConteudo();
  const unicos = (nome, lista) => assert.equal(new Set(lista).size, lista.length, nome);
  for (const [nome, lista] of Object.entries({ agentes, projetos, skills, rotinas })) unicos(nome, lista.map((x) => x.nome));
  for (const [nome, fatos] of [["casa", memoria], ...projetos.map((p) => [p.nome, p.memoria])]) unicos(nome, fatos.map((m) => m.texto));
  unicos("propostas", propostas.map((p) => p.texto));
});

test(`${idioma}: rotinas com horário que o timer aceita; projetos e propostas só com gente da equipe`, () => {
  const { rotinas, projetos, propostas, pessoas } = lerConteudo();
  for (const r of rotinas) assert.equal(validarHorario(r.horario), r.horario);
  for (const p of projetos) for (const c of p.colaboradores) assert.ok(Object.hasOwn(pessoas, c), `${p.nome}: ${c}`);
  for (const p of propostas) assert.ok(Object.hasOwn(pessoas, p.pessoa), p.texto);
});

test(`${idioma}: as skills passam no contrato`, () => {
  for (const { nome, conteudo, casos } of lerConteudo().skills) assert.deepEqual(problemasDaSkill({ nome, conteudo, casos }).erros, [], nome);
});

test(`${idioma}: o consumo de hoje deixa folga no teto do dia: quem mostra a demo ainda precisa conversar`, () => {
  const { consumo, pessoas } = lerConteudo();
  assert.deepEqual(Object.keys(consumo).sort(), Object.keys(pessoas).sort());
  for (const [p, { usd }] of Object.entries(consumo)) assert.ok(usd > 0 && usd <= TETOS_PADRAO.usdPorDia / 3, `${p}: ${usd}`);
});

test(`${idioma}: nada de gente de verdade: e-mail e telefone de exemplo, data nenhuma fixa`, () => {
  const { textos } = lerConteudo();
  const tudo = textos.join("\n");
  assert.doesNotMatch(tudo, /gustavo|gustavo|lacerda|elio|elio|revyapp/i);
  for (const [email] of tudo.matchAll(/[\w.+-]+@[\w.-]+\w/g)) assert.match(email, idioma === "en" ? /@example\.com$/ : /@exemplo\.com\.br$/);
  for (const [fone] of tudo.matchAll(/\+\d[\d\s-]+\d/g)) assert.match(fone, idioma === "en" ? /^\+1 512 555 01\d\d$/ : /^\+55 11 90000-00\d\d$/);
  assert.doesNotMatch(tudo, /\b20\d\d\b|\b(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/i);
  if (idioma === "en") assert.doesNotMatch(tudo.replace(/"tipo": "[^"]+"/g, ""), /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b|[ãõç]|R\$/);
});
}

test("as duas histórias têm a mesma forma: a mesma gente, os mesmos ids e as mesmas contagens", () => {
  const [pt, en] = ["pt", "en"].map((i) => lerPasta(pastaDaDemo(i)));
  assert.deepEqual(en.pessoas, pt.pessoas);
  assert.deepEqual(en.conversas.map((c) => [c.id, c.pessoa, c.mensagens.length]), pt.conversas.map((c) => [c.id, c.pessoa, c.mensagens.length]));
  for (const parte of ["agentes", "projetos", "skills", "memoria", "rotinas", "propostas"]) assert.equal(en[parte].length, pt[parte].length, parte);
});
