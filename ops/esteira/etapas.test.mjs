import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ETAPAS_NO_AR, EMBUTIDAS, SKILLS_DA_ETAPA, lerMarcador, lerTickets, pedidoDaEtapa, pronta, seguinte } from "./etapas.mjs";

const todas = { grill: true, produto: true, design: true, dev: true, qa: true, review: true };
const pasta = () => mkdtempSync(join(tmpdir(), "etapas-"));
const marcador = (o) => `# Decisões\n\n<!-- esteira ${JSON.stringify({ tipo: "feature", tamanho: "medio", tela: true, checagem: "npm test", preparo: "", ...o })} -->\n`;

test("seguinte: pequeno e refactor pulam produto e design", () => {
  assert.equal(seguinte({ etapa: "grill", tamanho: "pequeno" }, todas), "aprovacao");
  assert.equal(seguinte({ etapa: "grill", tipo: "refactor" }, todas), "aprovacao");
});
test("seguinte: sem tela pula design; depois de produto vem aprovação", () => {
  assert.equal(seguinte({ etapa: "grill", tamanho: "medio", tela: false }, todas), "produto");
  assert.equal(seguinte({ etapa: "produto", tamanho: "medio", tela: false }, todas), "aprovacao");
});
test("seguinte: com tela e design ligado, produto vai para design; desligado, pula", () => {
  assert.equal(seguinte({ etapa: "produto", tamanho: "medio", tela: true }, todas), "design");
  assert.equal(seguinte({ etapa: "produto", tamanho: "medio", tela: true }, { ...todas, design: false }), "aprovacao");
  assert.equal(seguinte({ etapa: "grill", tamanho: "medio", tela: true }, { ...todas, produto: false }), "design");
});
test("seguinte: produto desligado pula; dev vai para pr", () => {
  assert.equal(seguinte({ etapa: "grill", tamanho: "medio", tela: false }, { ...todas, produto: false }), "aprovacao");
  assert.equal(seguinte({ etapa: "dev" }, { ...todas, qa: false, review: false }), "pr");
});

test("pedidoDaEtapa grill: comando na primeira linha, nota com research-skills-matt, pedido e mensagens", () => {
  const t = pedidoDaEtapa({ card: { titulo: "Botão", pedido: "faz o botão azul" }, etapa: "grill", pasta: "/p/1", comandos: {}, mensagens: ["e no mobile também"] });
  assert.equal(t.split("\n")[0], "/grilling");
  assert.ok(t.includes("research-skills-matt"));
  assert.ok(t.indexOf("research-skills-matt") < t.indexOf("faz o botão azul"));
  assert.ok(t.indexOf("faz o botão azul") < t.indexOf("e no mobile também"));
  assert.ok(t.includes("AskUserQuestion") && t.includes(join("/p/1", "decisoes.md")));
  assert.ok(t.includes("Primeiro card deste repo"));
});
test("pedidoDaEtapa grill: com comandos guardados não repete a proposta de checagem", () => {
  const t = pedidoDaEtapa({ card: { pedido: "x" }, etapa: "grill", pasta: "/p", comandos: { checagem: "npm test" }, mensagens: [] });
  assert.ok(!t.includes("Primeiro card deste repo"));
  assert.ok(t.includes("checagem `npm test`, preparo ``"), "o guardado vai como informação");
});
test("pedidoDaEtapa design abre com /frontend-design e pede design.html na pasta", () => {
  const t = pedidoDaEtapa({ card: { pedido: "x" }, etapa: "design", pasta: "/p/2", mensagens: [] });
  assert.equal(t.split("\n")[0], "/frontend-design");
  assert.ok(t.includes(join("/p/2", "design.html")));
  assert.ok(t.includes("design.html"));
});
test("pedidoDaEtapa produto e dev abrem com o comando certo", () => {
  assert.equal(pedidoDaEtapa({ card: { pedido: "x" }, etapa: "produto", pasta: "/p", mensagens: [] }).split("\n")[0], "/to-spec");
  assert.equal(pedidoDaEtapa({ card: { pedido: "x", subcard: 1 }, etapa: "dev", pasta: "/p", mensagens: [] }).split("\n")[0], "/implement");
});
test("pedidoDaEtapa dev: falha termina o texto; sem falha não há a seção; ticket é subcard + 1", () => {
  const com = pedidoDaEtapa({ card: { pedido: "x", subcard: 1 }, etapa: "dev", pasta: "/p", mensagens: [], falha: "boom" });
  assert.ok(com.endsWith("boom"));
  assert.ok(com.includes("ticket 2"));
  assert.ok(com.includes("Commit: <resumo em inglês"));
  const sem = pedidoDaEtapa({ card: { pedido: "x", subcard: 0 }, etapa: "dev", pasta: "/p", mensagens: [], falha: "" });
  assert.ok(!sem.includes("checagem anterior"));
});

// A lista vem do manifest do gustavo-kit (ou de GUSTAVO_KIT) e de vendor/superpowers; pula se não houver o bloco esteira.
const raiz = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const kit = process.env.GUSTAVO_KIT ? resolve(process.env.GUSTAVO_KIT) : resolve(raiz, "../gustavo-kit");
const manifesto = existsSync(join(kit, "manifest.json")) ? JSON.parse(readFileSync(join(kit, "manifest.json"), "utf8")) : null;
test("todo nome de SKILLS_DA_ETAPA existe no kit ou no vendor/superpowers", { skip: !manifesto?.esteira && "gustavo-kit sem o bloco esteira (clone atrasado ou ausente)" }, () => {
  const doKit = new Set(manifesto.esteira.map((s) => s.name));
  const vendor = new Set(readdirSync(join(raiz, "vendor/superpowers/skills")));
  const faltam = Object.values(SKILLS_DA_ETAPA).flat().filter((n) => !EMBUTIDAS.includes(n) && !doKit.has(n) && !vendor.has(n));
  assert.deepEqual(faltam, []);
});

test("lerMarcador lê o bloco e dá null com JSON quebrado ou campo inválido", () => {
  assert.deepEqual(lerMarcador(marcador({ tela: false, preparo: "npm i" })), { tipo: "feature", tamanho: "medio", tela: false, checagem: "npm test", preparo: "npm i" });
  assert.equal(lerMarcador("<!-- esteira {quebrado -->"), null);
  assert.equal(lerMarcador(marcador({ tamanho: "gigante" })), null);
  assert.equal(lerMarcador("sem bloco"), null);
});
test("lerTickets devolve um texto por item numerado", () => {
  const spec = "## Critérios de aceite\n1. a. Como verificar: x\n\n## Tickets\n1. Um\n2. Dois\n   continua\n3. Três\n";
  assert.deepEqual(lerTickets(spec), ["Um", "Dois\ncontinua", "Três"]);
  assert.deepEqual(lerTickets("sem seção"), []);
});

test("pronta produto: critério sem Como verificar; completo passa; sem arquivo falha", () => {
  const p = pasta();
  assert.equal(pronta("produto", p).ok, false);
  writeFileSync(join(p, "spec.md"), "## Critérios de aceite\n1. Faz A. Como verificar: abrir\n2. Faz B\n");
  assert.deepEqual(pronta("produto", p), { ok: false, motivo: 'critério 2 sem "Como verificar"' });
  writeFileSync(join(p, "spec.md"), "## Critérios de aceite\n1. Faz A\n   Como verificar: abrir\n2. Faz B. Como verificar: rodar\n");
  assert.deepEqual(pronta("produto", p), { ok: true });
});
test("seguinte: dev vai para qa, depois review, depois pr; pula o desligado", () => {
  assert.equal(seguinte({ etapa: "dev" }, todas), "qa");
  assert.equal(seguinte({ etapa: "qa" }, todas), "review");
  assert.equal(seguinte({ etapa: "review" }, todas), "pr");
  assert.equal(seguinte({ etapa: "dev" }, { ...todas, qa: false }), "review");
  assert.equal(seguinte({ etapa: "qa" }, { ...todas, review: false }), "pr");
  assert.equal(seguinte({ etapa: "dev" }, { ...todas, qa: false, review: false }), "pr");
});
test("ETAPAS_NO_AR não tem design e tem qa e review", () => {
  assert.ok(!ETAPAS_NO_AR.includes("design"));
  assert.ok(ETAPAS_NO_AR.includes("qa") && ETAPAS_NO_AR.includes("review"));
});
test("pronta grill: card sem Produto (pequeno, refactor, produto desligado) exige spec.md curto", () => {
  const motivo = "card sem Produto precisa de spec.md curto com critérios de aceite";
  for (const [m, lig] of [[{ tamanho: "pequeno" }, todas], [{ tipo: "refactor" }, todas], [{ tamanho: "medio" }, { ...todas, produto: false }]]) {
    const p = pasta();
    writeFileSync(join(p, "decisoes.md"), marcador(m));
    assert.deepEqual(pronta("grill", p, { ligadas: lig }), { ok: false, motivo });
    writeFileSync(join(p, "spec.md"), "## Critérios de aceite\n1. A. Como verificar: x\n");
    assert.deepEqual(pronta("grill", p, { ligadas: lig }), { ok: true });
  }
  const q = pasta();
  writeFileSync(join(q, "decisoes.md"), marcador({ tamanho: "medio" }));
  assert.deepEqual(pronta("grill", q, { ligadas: todas }), { ok: true });
});
test("pronta grill: precisa do marcador; pequeno exige spec.md; medio não", () => {
  const p = pasta();
  assert.equal(pronta("grill", p).ok, false);
  writeFileSync(join(p, "decisoes.md"), "sem bloco");
  assert.equal(pronta("grill", p).ok, false);
  writeFileSync(join(p, "decisoes.md"), marcador({ tamanho: "pequeno" }));
  assert.deepEqual(pronta("grill", p), { ok: false, motivo: "card sem Produto precisa de spec.md curto com critérios de aceite" });
  writeFileSync(join(p, "spec.md"), "## Critérios de aceite\n1. A. Como verificar: x\n");
  assert.deepEqual(pronta("grill", p), { ok: true });
  const q = pasta();
  writeFileSync(join(q, "decisoes.md"), marcador({ tamanho: "medio" }));
  assert.deepEqual(pronta("grill", q), { ok: true });
});
test("pronta dev é sempre ok", () => assert.deepEqual(pronta("dev", "/nao/existe"), { ok: true }));
