// A barra, a frase e o tempo com a esteira de verdade (Review e Segurança no mesmo card), e não com eventos escritos à mão.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eventos, lerCard } from "./cards.mjs";
import { emAndamento, progressoDoCard } from "./progresso.mjs";
import { tempoDoCard } from "./tempo.mjs";
import { GB, NADA, achado, ate, comBanco, fala, montar, portao } from "../testes/esteira-de-teste.mjs";

const MIN = 60_000;
const LIGADAS = { grill: true, produto: true, design: true, dev: true, qa: true, review: true, seguranca: true };
// Doze cards iguais já terminados: Dev 20 min, cada conferência 10.
const HISTORICO = Array.from({ length: 12 }, (_, i) => ({ numero: 900 + i, nivel: "normal", repo: "acme/x", modelo: null, ms: { dev: 20 * MIN, review: 10 * MIN, seguranca: 10 * MIN, qa: 10 * MIN }, conserto: 0, consertos: 0, vezes: {}, partes: 1, fim: 1 }));
const POUCA = async () => ({ livre: 2 * GB, total: 8 * GB }), SOBRA = async () => ({ livre: 32 * GB, total: 32 * GB });
const agoraDe = async (banco, numero) => {
  const card = await lerCard(banco, numero), lidos = await eventos(banco, numero);
  return { ...progressoDoCard({ card, eventos: lidos }), abertas: emAndamento(card, lidos), tempo: tempoDoCard({ card, eventos: lidos, ligadas: LIGADAS, historico: HISTORICO }) };
};
// A barra evento a evento, como a tela a viu.
async function barra(banco, numero) {
  const card = await lerCard(banco, numero), lidos = await eventos(banco, numero);
  return lidos.map((_, i) => progressoDoCard({ card: { ...card, estado: "fazendo", etapa: "dev" }, eventos: lidos.slice(0, i + 1) }).pct);
}
const sobe = (pcts) => assert.deepEqual(pcts, [...pcts].sort((a, b) => a - b));

comBanco("com memória as duas conferem ao mesmo tempo; sem memória, uma depois da outra na mesma rodada: mesmo resultado, e a frase e o tempo dizem qual é", async (t, banco) => {
  const fins = [];
  for (const recursos of [SOBRA, POUCA]) {
    const vistos = {}, portoes = { review: portao(), seguranca: portao() };
    const ver = (etapa) => async (o) => { await portoes[etapa].p; return fala(etapa === "review" ? achado("R1") : achado("S1", "src/b.mjs:2")); };
    const m = montar(t, banco, { recursos, rodar: { review: ver("review"), seguranca: ver("seguranca") } });
    const c = await m.card(), junto = recursos === SOBRA;
    const abriram = async (n) => (await m.tipos(c, "etapa")).filter((e) => e.etapa !== "dev").length === n;
    await m.esteira.tique();
    await ate(() => abriram(junto ? 2 : 1));
    await ate(() => m.juntos() === (junto ? 2 : 1)); // o evento sai antes de o processo abrir
    vistos.comeco = await agoraDe(banco, c.numero);
    portoes.review.abrir();
    await ate(async () => (await m.tipos(c, "reprovou")).length === 1 && (await abriram(2)));
    vistos.meio = await agoraDe(banco, c.numero);
    portoes.seguranca.abrir();
    await m.esteira.ocioso();
    assert.equal(vistos.comeco.frase, junto ? "Revisando o código e a segurança" : "Revisando o código");
    assert.deepEqual([vistos.meio.frase, vistos.meio.abertas], ["Conferindo a segurança", ["seguranca"]]);
    // 10 (ou 10 + 10) da revisão, 10 do QA e 1 da PR.
    assert.deepEqual([vistos.comeco.tempo.min, vistos.comeco.tempo.max], junto ? [20, 25] : [30, 35]);
    assert.equal(m.juntos(), junto ? 2 : 1);
    const etapas = (await m.tipos(c, "etapa")).filter((e) => e.etapa !== "dev");
    assert.equal(new Set(etapas.map((e) => e.despacho)).size, 1, "a mesma rodada");
    assert.deepEqual(etapas.map((e) => e.depois ?? null), junto ? [null, null] : [["seguranca"], null]);
    const v = await m.ler(c), depois = await agoraDe(banco, c.numero);
    assert.equal(depois.corrigindo, true);
    sobe(await barra(banco, c.numero));
    fins.push([v.estado, v.etapa, v.volta, v.motivo, v.falhas, (await m.tipos(c, "volta")).map((x) => [x.origem, x.conferentes, x.itens.map((i) => i.id)]), depois.pct]);
    await m.esteira.cancelar(c.numero);
  }
  assert.deepEqual(fins[0], fins[1]);
});

comBanco("a Segurança é ligada com o Review rodando: ela entra no card e a barra não volta", async (t, banco) => {
  let ligou = false;
  const m = montar(t, banco, { etapas: { seguranca: false }, rodar: {
    review: () => {
      const arq = join(m.raiz, "config", "agentes.json"), c = JSON.parse(readFileSync(arq, "utf8"));
      c.agentes.dev.esteira.etapas.seguranca = true;
      writeFileSync(arq, JSON.stringify(c)); ligou = true;
      return fala(NADA);
    },
  } });
  const c = await m.card();
  await m.rodada();
  assert.ok(ligou);
  assert.deepEqual([(await m.ler(c)).estado, m.etapas()], ["pr-pronta", ["dev", "review", "seguranca", "qa"]]);
  assert.deepEqual((await m.tipos(c, "etapa")).map((e) => e.ligadas.includes("seguranca")), [false, false, true, true]);
  const pcts = await barra(banco, c.numero);
  sobe(pcts);
  assert.equal(pcts.at(-1), 100);
  assert.ok(new Set(pcts).size >= 4, pcts.join());
});
