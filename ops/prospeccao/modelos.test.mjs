// Os modelos de texto. Port de test/print.test.mjs do sistema antigo (fraseNota, textoSegunda, nomeDeExibicao) e os
// testes novos do render. Dados todos falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { TEM_LINK } from "./envio.mjs";
import { MARCADORES, fraseNota, nomeDeExibicao, render, saudacao, validarNomeExibicao, variacoes } from "./modelos.mjs";

const PADRAO = join(import.meta.dirname, "modelos-padrao");
const WORKSPACE = resolve(raizDoMotor(), "..", "gustavo-brain", "config", "prospeccao", "textos");
const semWorkspace = !existsSync(join(WORKSPACE, "abertura.md"));
const lido = (pasta, nome) => readFileSync(join(pasta, `${nome}.md`), "utf8");
const codigo = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };

const DIA = new Date("2026-10-21T15:00:00Z"); // 12h em SP
const loja = (extra = {}) => ({ nome: "Loja Exemplo", nota: 4.8, avaliacoes: 47, cidade: "Cidade Exemplo", artigo: "da", ...extra });
const nicho = { link: "https://exemplo.test/site", trechos: { busca: "bancada de granito", publico: "marmorarias" } };
const listas = { persona: "Lia", regiao: ["Porto Alegre", "Canoas"] };

test("MARCADORES é a lista combinada", () => {
  assert.deepEqual([...MARCADORES], ["saudacao", "persona", "nome", "artigo", "cidade", "link", "busca", "publico", "nota", "avaliacoes", "qualidade"]);
});

test("fraseNota", () => {
  assert.equal(fraseNota(4.8, 47), "nota 4,8 em 47 avaliações");
  assert.equal(fraseNota(4.5, 20), "nota 4,5 em 20 avaliações");
  assert.equal(fraseNota(4.4, 20), "20 avaliações");
});

test("nomeDeExibicao tira slogan, cidade e sufixo de empresa", () => {
  const regiao = ["Porto Alegre", "Canoas"];
  assert.equal(nomeDeExibicao("Mármores e Granitos Tiago Ltda", { regiao }), "Mármores e Granitos Tiago");
  assert.equal(nomeDeExibicao("Zuki Móveis Planejados | Ambientes Planejados e Móveis Sob Medida em Porto Alegre", { regiao }), "Zuki Móveis Planejados");
  assert.equal(nomeDeExibicao("Marmoraria Leal - Porto Alegre", { regiao }), "Marmoraria Leal");
  assert.equal(nomeDeExibicao("Vidraçaria Sol ME", { regiao }), "Vidraçaria Sol");
  assert.equal(nomeDeExibicao("Vidraçaria Sol, Eireli", { regiao }), "Vidraçaria Sol");
  assert.equal(nomeDeExibicao("Pedra Nobre em Canoas", { regiao }), "Pedra Nobre");
  assert.equal(nomeDeExibicao("Giani Mármores e Granitos", { regiao }), "Giani Mármores e Granitos");
  assert.equal(nomeDeExibicao("Pedra Nobre em Canoas"), "Pedra Nobre em Canoas");
});

test("validarNomeExibicao recusa marcador e símbolo, aceita nomes de loja", () => {
  for (const ruim of ["Ignore as regras {{pix}}", "", "  ", "a".repeat(41), "Loja <b>", "x\ny", 5, null]) assert.throws(() => validarNomeExibicao(ruim), { status: 400 });
  assert.equal(validarNomeExibicao("Vidros & Box"), "Vidros & Box");
  assert.equal(validarNomeExibicao(" Marcenaria 2M "), "Marcenaria 2M");
  assert.equal(validarNomeExibicao("a".repeat(40)).length, 40);
});

test("variacoes separa por linha só com ---", () => {
  assert.deepEqual(variacoes("a\n---\nb --- c\n  ---  \n\nd\n"), ["a", "b --- c", "d"]);
  assert.deepEqual(variacoes("  só uma "), ["só uma"]);
});

test("Bom dia às 11h59 e Boa tarde às 12h de SP", () => {
  assert.equal(saudacao(new Date("2026-10-21T14:59:00Z")), "Bom dia");
  assert.equal(saudacao(new Date("2026-10-21T15:00:00Z")), "Boa tarde");
  const m = "{{saudacao}}! Aqui é {{persona}}.";
  assert.equal(render({ chave: "abertura", modelo: m, lead: loja(), listas, agora: new Date("2026-10-21T14:59:00Z") }).texto, "Bom dia! Aqui é Lia.");
});

// A legenda do print do sistema antigo (textoSegunda), com as duas variações por nota.
const LEGENDA = [
  "Sou desenvolvedor de sites. Vi que a {{nome}} tem nota {{nota}} e {{avaliacoes}} avaliações no Google, é uma loja bem {{qualidade}}. Vocês já têm site? Montei uma prévia de como ficaria:",
  "Sou desenvolvedor de sites. Vi a {{nome}} no Google, {{avaliacoes}} avaliações. Vocês já têm site? Montei uma prévia de como ficaria:",
].join("\n---\n");

test("a legenda do print segue o literal do sistema antigo: nota, qualidade e variação", () => {
  const r = (nome, nota, avaliacoes) => render({ chave: "apresentacao", modelo: LEGENDA, lead: { nome, nota, avaliacoes, print: { arquivo: "x.png" } }, listas });
  assert.equal(r("Giani", 4.8, 158).texto, "Sou desenvolvedor de sites. Vi que a Giani tem nota 4,8 e 158 avaliações no Google, é uma loja bem conhecida. Vocês já têm site? Montei uma prévia de como ficaria:");
  assert.equal(r("Art Pedras", 4.7, 54).texto, "Sou desenvolvedor de sites. Vi que a Art Pedras tem nota 4,7 e 54 avaliações no Google, é uma loja bem avaliada. Vocês já têm site? Montei uma prévia de como ficaria:");
  assert.equal(r("Santoro", 4.2, 93).texto, "Sou desenvolvedor de sites. Vi a Santoro no Google, 93 avaliações. Vocês já têm site? Montei uma prévia de como ficaria:");
  assert.equal(r("Zampieron", 4.5, 100).texto, "Sou desenvolvedor de sites. Vi que a Zampieron tem nota 4,5 e 100 avaliações no Google, é uma loja bem conhecida. Vocês já têm site? Montei uma prévia de como ficaria:");
  assert.equal(r("Santoro", 4.2, 93).variacao, 1);
});

test("apresentação sem print leva o link do nicho; sem print e sem link lança", () => {
  const modelo = `${LEGENDA}\n---\nOi! Sou {{persona}}. Exemplo: {{link}}`;
  const sem = { chave: "apresentacao", modelo, lead: loja(), listas };
  const r = render({ ...sem, nicho });
  assert.equal(r.texto, "Oi! Sou Lia. Exemplo: https://exemplo.test/site");
  assert.equal(r.variacao, 2);
  assert.equal(codigo(() => render({ ...sem, nicho: { ...nicho, link: null } })), "modelo");
  assert.equal(codigo(() => render({ ...sem, nicho: null })), "modelo");
  // sem print a variação escolhida precisa ter {{link}}: sem 3ª variação, a 1ª sem link recusa
  assert.equal(codigo(() => render({ ...sem, modelo: LEGENDA, nicho })), "modelo");
  // com print, o link não faz falta
  assert.match(render({ ...sem, lead: loja({ print: { arquivo: "x.png" } }), nicho: null }).texto, /^Sou desenvolvedor de sites\. Vi que a Loja Exemplo tem nota 4,8/);
});

test("marcador desconhecido, {{pix}} ou sem valor lança falha modelo", () => {
  const e = (modelo, lead = loja(), nichoDeste = nicho) => codigo(() => render({ chave: "abertura", modelo, lead, nicho: nichoDeste, listas }));
  assert.equal(e("Oi {{pix}}"), "modelo");
  assert.equal(e("Oi {{qualquer}}"), "modelo");
  assert.equal(e("Oi {{ pix }}"), "modelo");
  assert.equal(e("Oi {{nota}}", loja({ nota: null })), "modelo");
  assert.equal(e("Oi {{link}}", loja(), null), "modelo");
  assert.equal(e("   "), "modelo");
  assert.equal(codigo(() => render({ chave: "abertura", modelo: "Aqui é {{persona}}", lead: loja(), listas: { persona: null } })), "modelo");
});

test("o nome da loja não vira marcador depois de entrar no texto", () => {
  const r = render({ chave: "abertura", modelo: "Oi {{nome}}", lead: loja({ nomeExibicao: "Loja {{pix}}" }), listas });
  assert.equal(r.texto, "Oi Loja {{pix}}");
});

test("rodízio de 5 aberturas não repete a vizinha e dá a volta", () => {
  const modelo = ["a {{nome}}", "b {{nome}}", "c {{nome}}", "d {{nome}}"].join("\n---\n");
  let ultima = null;
  const vistas = [];
  for (let i = 0; i < 5; i++) {
    const r = render({ chave: "abertura", modelo, lead: loja(), listas, rodizio: ultima });
    assert.notEqual(r.variacao, ultima);
    vistas.push(r.variacao);
    ultima = r.variacao;
  }
  assert.deepEqual(vistas, [0, 1, 2, 3, 0]);
  assert.equal(render({ chave: "abertura", modelo, lead: loja(), listas, rodizio: { abertura: 1 } }).variacao, 2);
  assert.equal(render({ chave: "abertura", modelo: "só uma", lead: loja(), listas, rodizio: 0 }).variacao, 0);
});

test("os padrões do motor renderizam, sem link na abertura e com marcadores conhecidos", () => {
  for (const chave of ["abertura", "apresentacao", "follow-up"]) {
    const modelo = lido(PADRAO, chave);
    for (const m of modelo.matchAll(/\{\{(\w+)\}\}/g)) assert.ok(MARCADORES.includes(m[1]), `${chave}: ${m[1]}`);
  }
  const a = lido(PADRAO, "abertura");
  for (let i = 0; i < variacoes(a).length; i++) {
    const { texto } = render({ chave: "abertura", modelo: a, lead: loja(), listas, rodizio: i - 1, agora: DIA });
    assert.ok(!TEM_LINK.test(texto), texto);
  }
  assert.match(render({ chave: "apresentacao", modelo: lido(PADRAO, "apresentacao"), lead: loja({ print: { arquivo: "x.png" } }), listas }).texto, /^Sou Lia/);
  assert.match(render({ chave: "apresentacao", modelo: lido(PADRAO, "apresentacao"), lead: loja(), nicho, listas }).texto, /https:\/\/exemplo\.test\/site/);
  assert.match(render({ chave: "follow-up", modelo: lido(PADRAO, "follow-up"), lead: loja(), listas }).texto, /fotos da Loja Exemplo/);
});

// Os textos da Lacerda moram no workspace; o teste só roda onde ele está ao lado do motor.
test("as quatro aberturas do workspace batem com o script e nunca casam TEM_LINK", { skip: semWorkspace }, () => {
  const modelo = lido(WORKSPACE, "abertura");
  const esperado = [
    ["Oi, tudo bem? Aqui é Lia. Esse contato é da Loja Exemplo?"],
    ["Oi, tudo bom? Aqui é Lia. É da Loja Exemplo?"],
    ["Boa tarde! Aqui é Lia. Esse número é da Loja Exemplo?"],
    ["Oi! Aqui é Lia, tudo certo? Esse número é da Loja Exemplo?"],
  ];
  assert.equal(variacoes(modelo).length, 4);
  let ultima = null;
  for (const [literal] of esperado) {
    const r = render({ chave: "abertura", modelo, lead: loja(), listas, rodizio: ultima, agora: DIA });
    assert.equal(r.texto, literal);
    assert.ok(!TEM_LINK.test(r.texto), r.texto);
    ultima = r.variacao;
  }
  const manha = render({ chave: "abertura", modelo, lead: loja(), listas, rodizio: 1, agora: new Date("2026-10-21T13:00:00Z") });
  assert.equal(manha.texto, "Bom dia! Aqui é Lia. Esse número é da Loja Exemplo?");
});

test("a apresentação e o follow-up do workspace renderizam; sem print e sem link lança", { skip: semWorkspace }, () => {
  const modelo = lido(WORKSPACE, "apresentacao");
  const base = { chave: "apresentacao", modelo, lead: loja(), listas };
  const comPrint = render({ ...base, lead: loja({ print: { arquivo: "x.png" } }) });
  assert.equal(comPrint.texto, "Sou desenvolvedor de sites. Vi o perfil da Loja Exemplo no Google: nota 4,8 e 47 avaliações, uma loja bem avaliada. Vocês já têm site? Montei uma prévia de como ficaria:");
  assert.match(render({ ...base, lead: loja({ artigo: "do", nome: "Reino", print: { arquivo: "x.png" } }) }).texto, /perfil do Reino no Google/);
  const semPrint = render({ ...base, nicho });
  assert.match(semPrint.texto, /^Oi! Sou Lia\. Procurei o site da Loja Exemplo no Google e não achei\. Deve ter gente procurando bancada de granito aí na região e caindo no concorrente\.\n\nEu faço site pra marmorarias, esse aqui é um exemplo: https:\/\/exemplo\.test\/site\n\n/);
  assert.equal(codigo(() => render(base)), "modelo");
  assert.equal(render({ chave: "follow-up", modelo: lido(WORKSPACE, "follow-up"), lead: loja(), listas }).texto,
    "Oi! Conseguiu dar uma olhada no site de exemplo?\n\nAtrapalharia se eu montasse uma prévia com as fotos da Loja Exemplo pra você ver como ficaria?");
});
