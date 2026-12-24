// O Design desenha sem navegador: o motor fotografa a tela e retoma a sessão uma vez para ele conferir.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { PEDIDO, SKILLS, ate, comTela, montar, tipos } from "../testes/esteira-inteira.mjs";
import { lerCard } from "./cards.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";

const tela = (texto) => (o) => writeFileSync(join(o.extraDirs[0], "design.html"), `<!doctype html><html><body>${texto}</body></html>\n`);
function camera(resposta = (pasta) => ({ ok: true, arquivos: [join(pasta, "telas", "inicio-desktop.png"), join(pasta, "telas", "inicio-celular.png")] })) {
  const fotos = [];
  return { fotos, fotografar: async ({ pasta }) => { fotos.push(pasta); return resposta(pasta); } };
}
async function rodarCard(t, design, cam) {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { skills: SKILLS, rodar: { ...comTela(true), design }, fotografar: cam.fotografar });
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  return { banco, m, card, doDesign: m.chamadas.filter((c) => c.etapa === "design") };
}

test("Design fechado: fotografa, retoma a mesma sessão uma vez com as fotos e refaz a foto da tela corrigida", { skip: semBanco }, async (t) => {
  const cam = camera();
  let n = 0;
  const { banco, m, card, doDesign } = await rodarCard(t, (o) => tela(`Relatórios ${++n}`)(o), cam);
  const pasta = pastaDeTrabalho(m.raiz, card.numero);
  assert.equal(doDesign.length, 2);
  assert.equal(doDesign[1].primeira, false);
  assert.equal(doDesign[1].sessao, doDesign[0].sessao);
  assert.ok(doDesign[1].texto.includes(join(pasta, "telas", "inicio-desktop.png")));
  assert.ok(doDesign[1].texto.includes(join(pasta, "telas", "inicio-celular.png")));
  assert.match(doDesign[1].texto, /Abra cada foto com Read/);
  // A segunda foto é só para o QA: não abre outra conferência.
  assert.equal(cam.fotos.length, 2);
  assert.deepEqual((await tipos(banco, card.numero, "viu-a-tela")).map((e) => [e.dados.arquivos, e.dados.final === true]),
    [[["inicio-desktop.png", "inicio-celular.png"], false], [["inicio-desktop.png", "inicio-celular.png"], true]]);
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
});

test("Conferência que não muda a tela não fotografa de novo", { skip: semBanco }, async (t) => {
  const cam = camera();
  const { doDesign } = await rodarCard(t, tela("Relatórios"), cam);
  assert.equal(doDesign.length, 2);
  assert.equal(cam.fotos.length, 1);
});

test("Foto que falha, ou que lança, não segura o card", { skip: semBanco }, async (t) => {
  for (const resposta of [() => ({ ok: false, motivo: "sem Chromium" }), () => { throw new Error("caiu"); }]) {
    const cam = camera(resposta);
    const { banco, card, doDesign } = await rodarCard(t, tela("Relatórios"), cam);
    assert.equal(doDesign.length, 1);
    assert.equal(cam.fotos.length, 1);
    assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
    assert.equal((await tipos(banco, card.numero, "viu-a-tela")).length, 1);
  }
});

test("Painel que reinicia no meio da conferência não a repete", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const cam = camera();
  let n = 0;
  // A segunda rodada do Design (a conferência) nunca termina: o painel "cai" nela.
  const m = montar(t, banco, { rodar: { ...comTela(true), design: (o) => (++n === 1 ? tela("Relatórios")(o) : new Promise(() => {})) }, fotografar: cam.fotografar });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => n === 2);
  const outra = montar(t, banco, { rodar: { ...comTela(true), design: tela("Relatórios") }, fotografar: cam.fotografar, raiz: m.raiz, home: m.home });
  await outra.esteira.recuperar();
  await outra.esteira.tique();
  await outra.esteira.ocioso();
  assert.equal(outra.chamadas.filter((c) => c.etapa === "design").length, 1);
  assert.doesNotMatch(outra.chamadas.find((c) => c.etapa === "design").texto, /fotografei a sua tela/);
  assert.equal(cam.fotos.length, 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
});
