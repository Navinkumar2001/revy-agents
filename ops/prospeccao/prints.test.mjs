import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { listarAvisos } from "./avisos.mjs";
import { enfileirar } from "./envios.mjs";
import { inserirLead, lerLead } from "./leads.mjs";
import { salvarListas, salvarNicho } from "./nichos.mjs";
import { assinaturaDaVitrine, criarPrints } from "./prints.mjs";

const comBanco = { skip: semBanco };
const NICHO = { slug: "marmoraria", nome: "Marmoraria", canal: "whatsapp", buscas: ["marmoraria"], cidades: [{ nome: "Canoas", lat: -29.9, lon: -51.1 }], entra: ["m[áa]rmor"], molde: "marmoraria", previa: "print" };
let n = 0;

async function montar(t, { nicho = NICHO } = {}) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = mkdtempSync(join(tmpdir(), "prints-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, "config", "prospeccao", "moldes", "marmoraria"), { recursive: true });
  const pasta = join(raiz, "prints");
  mkdirSync(pasta);
  await salvarNicho(banco, { agente: "vendas", nicho, estado: "ativo", raiz });
  const chamadas = [];
  let roteiro = [];
  const gerarPrint = async (a) => {
    chamadas.push(a);
    const r = roteiro.shift() ?? { ok: true };
    if (r.ok) writeFileSync(a.saida, "png");
    return r;
  };
  const prints = criarPrints({ banco, raiz, gerarPrint, pastaDePrints: () => pasta, agora: () => Date.parse("2026-12-16T15:00:00Z") });
  const lead = async (extra = {}) => {
    n += 1;
    const id = await inserirLead(banco, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", nome: "Loja Sentinela", telefone: `+55519999900${String(n).padStart(2, "0")}`, chaveTelefone: `519999${String(n).padStart(4, "0")}`, etapa: "fila", grupo: "sem-site", nota: 4.7, avaliacoes: 80, cidade: "Canoas", foto: "https://exemplo.test/f.jpg", ...extra });
    return id;
  };
  const abertura = (id) => enfileirar(banco, { agente: "vendas", canal: "whatsapp", lead: id, tipo: "abertura", modelo: "abertura", nicho: "marmoraria" });
  return { banco, raiz, prints, chamadas, pasta, lead, abertura, roteiro: (r) => { roteiro = r; } };
}

test("gera o print do lead com abertura na fila, só um por vez, e guarda o nome relativo; site-fraco fica de fora", comBanco, async (t) => {
  const c = await montar(t);
  const a = await c.lead(), b = await c.lead(), fraco = await c.lead({ grupo: "site-fraco" }), semAbertura = await c.lead();
  for (const id of [a, b, fraco]) await c.abertura(id);
  assert.equal(await c.prints.passo("vendas"), "gerou");
  assert.equal(c.chamadas.length, 1);
  assert.equal(c.chamadas[0].saida, join(c.pasta, `${a}.png`));
  assert.equal(c.chamadas[0].dados.foto, "https://exemplo.test/f.jpg");
  assert.equal((await lerLead(c.banco, a)).print, `${a}.png`);
  assert.equal(await c.prints.passo("vendas"), "gerou");
  assert.equal((await lerLead(c.banco, b)).print, `${b}.png`);
  assert.equal(await c.prints.passo("vendas"), "nada");
  for (const id of [fraco, semAbertura]) assert.equal((await lerLead(c.banco, id)).print, null);
  assert.ok(!existsSync(join(c.pasta, `${fraco}.png`)));
});

test("print com o arquivo sumido é refeito; nicho sem prévia print não gera", comBanco, async (t) => {
  const c = await montar(t);
  const a = await c.lead({ etapa: "abordada" });
  await c.prints.passo("vendas");
  rmSync(join(c.pasta, `${a}.png`));
  assert.equal(await c.prints.passo("vendas"), "gerou");
  assert.equal(c.chamadas.length, 2);
  const d = await montar(t, { nicho: { ...NICHO, previa: "nada" } });
  await d.abertura(await d.lead());
  assert.equal(await d.prints.passo("vendas"), "nada");
  assert.equal(d.chamadas.length, 0);
});

test("foto que falha refaz sem foto", comBanco, async (t) => {
  const c = await montar(t);
  const id = await c.lead();
  await c.abertura(id);
  c.roteiro([{ ok: false, motivo: "foto" }]);
  assert.equal(await c.prints.passo("vendas"), "gerou");
  assert.deepEqual(c.chamadas.map((x) => Boolean(x.dados.foto)), [true, false]);
  assert.equal((await lerLead(c.banco, id)).print, `${id}.png`);
});

test("duas falhas avisam sem-print e o lead não é tentado de novo", comBanco, async (t) => {
  const c = await montar(t);
  const id = await c.lead();
  await c.abertura(id);
  c.roteiro([{ ok: false, motivo: "foto" }, { ok: false, motivo: "falha" }]);
  assert.equal(await c.prints.passo("vendas"), "falhou");
  const avisos = await listarAvisos(c.banco, { agente: "vendas" });
  assert.deepEqual(avisos.map((a) => [a.lead, a.tipo]), [[id, "sem-print"]]);
  assert.equal((await lerLead(c.banco, id)).print, null);
  assert.equal(await c.prints.passo("vendas"), "nada");
  assert.equal(c.chamadas.length, 2);
});

test("amostra: pedidos juntos dividem uma geração; a falha vale por 30 s sem nova chamada", comBanco, async (t) => {
  const c = await montar(t);
  let agora = 1_000_000;
  const prints = criarPrints({ banco: c.banco, raiz: c.raiz, agora: () => agora, pastaDePrints: () => c.pasta, gerarPrint: async (a) => { c.chamadas.push(a); await new Promise((ok) => setTimeout(ok, 20)); return { ok: false, motivo: "falha" }; } });
  const pedido = { agente: "vendas", molde: "marmoraria", cidade: "Canoas" };
  const tres = await Promise.all([prints.amostra(pedido), prints.amostra(pedido), prints.amostra(pedido)]);
  assert.deepEqual(tres, [null, null, null]);
  assert.equal(c.chamadas.length, 1);
  assert.equal(await prints.amostra(pedido), null);
  assert.equal(c.chamadas.length, 1, "falha em cache");
  agora += 31_000;
  await prints.amostra(pedido);
  assert.equal(c.chamadas.length, 2);
});

test("molde reprovado avisa o dono uma vez e não trava os leads de outros nichos", comBanco, async (t) => {
  const c = await montar(t);
  await salvarNicho(c.banco, { agente: "vendas", nicho: { ...NICHO, slug: "outro", nome: "Outro", molde: "marmoraria" }, estado: "ativo", raiz: c.raiz });
  const ruim = await c.lead(), bom = await c.lead({ nicho: "outro" });
  for (const id of [ruim, bom]) await c.abertura(id);
  c.roteiro([{ ok: false, motivo: "molde" }]);
  assert.equal(await c.prints.passo("vendas"), "gerou");
  assert.equal((await lerLead(c.banco, bom)).print, `${bom}.png`);
  assert.equal((await lerLead(c.banco, ruim)).print, null);
  const avisos = await listarAvisos(c.banco, { agente: "vendas" });
  assert.deepEqual(avisos.map((a) => [a.lead, a.tipo]), [[null, "molde-ruim"]]);
});

test("assinatura da vitrine: o nome do dono; sem ele, a persona curta; senão ninguém", () => {
  const raiz = mkdtempSync(join(tmpdir(), "prints-assina-"));
  try {
    assert.equal(assinaturaDaVitrine(raiz, { persona: "Ana" }), "Ana");
    assert.equal(assinaturaDaVitrine(raiz, { persona: "x".repeat(200) }), null);
    assert.equal(assinaturaDaVitrine(raiz, null), null);
    mkdirSync(join(raiz, "config"), { recursive: true });
    writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, nome: "Ana Exemplo" } }));
    assert.equal(assinaturaDaVitrine(raiz, { persona: "Ana" }), "Ana Exemplo");
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test("o print leva a assinatura do dono, ou a persona do agente", comBanco, async (t) => {
  const c = await montar(t);
  await salvarListas(c.banco, "vendas", { persona: "Ana" });
  await c.abertura(await c.lead());
  await c.prints.passo("vendas");
  assert.equal(c.chamadas[0].dados.assinatura, "Ana");
  writeFileSync(join(c.raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, nome: "Ana Exemplo" } }));
  await c.abertura(await c.lead());
  await c.prints.passo("vendas");
  assert.equal(c.chamadas[1].dados.assinatura, "Ana Exemplo");
});

test("amostra de um rascunho de molde: gera da pasta do rascunho, num arquivo próprio, sem confundir com o molde de mesmo nome", comBanco, async (t) => {
  const c = await montar(t);
  const rascunho = mkdtempSync(join(tmpdir(), "rascunho-"));
  t.after(() => rmSync(rascunho, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const n of ["index.html", "molde.json"]) writeFileSync(join(rascunho, n), "x");
  const chamadas = [];
  const prints = criarPrints({ banco: c.banco, raiz: c.raiz, pastaDePrints: () => c.pasta, gerarPrint: async (a) => { chamadas.push(a); writeFileSync(a.saida, "png"); return { ok: true }; } });
  const arq = await prints.amostra({ agente: "vendas", molde: "estetica.0011aabb", rascunho });
  assert.equal(chamadas[0].pastaMolde, rascunho);
  assert.equal(chamadas[0].dados.nome, "Loja Exemplo");
  assert.ok(arq.endsWith(join("amostras", "rascunho-estetica.0011aabb.png")));
  assert.ok(existsSync(arq));
});
