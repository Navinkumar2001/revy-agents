import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pedidoDaEtapa } from "./etapas.mjs";
import { ARQUIVOS_DO_PLANO, anexosDaPasta, caminhosDoPlano, comentariosDoHtml, lerPlano, limparPlano, versaoDoPlano } from "./plano.mjs";

const nova = () => { const pasta = mkdtempSync(join(tmpdir(), "plano-")); mkdirSync(join(pasta, "anexos")); return pasta; };

// O que nasce depois da aprovação, pelo Dev, pelo QA, pela revisão ou pelo servidor: não é do plano.
// fontes/ e telas/ o servidor gera do design.html aprovado (ver-tela.mjs); app.json o QA grava ao provar a app (app-receita.mjs).
const DEPOIS = /^(?:prints|fontes|telas|app\.json|qa\.md|review\.md|seguranca\.md)/;
test("o que as etapas depois da aprovação são mandadas a ler da pasta do card está todo no plano", () => {
  const pasta = nova(), citados = new Set();
  writeFileSync(join(pasta, "anexos", "foto.png"), "x");
  for (const etapa of ["dev", "qa", "review", "seguranca"]) for (const nivel of ["rapida", "normal", "cuidadosa"]) for (const retorno of [undefined, { origem: "dono", de: "pr-pronta", itens: ["muda a cor"] }, { origem: "qa", itens: ["x"] }]) for (const cardInteiro of [false, true]) {
    const texto = pedidoDaEtapa({ card: { titulo: "x", pedido: "y", tela: true, nivel, tamanho: "medio", tipo: "feature" }, etapa, pasta, comandos: {}, mensagens: [], retorno, cardInteiro, anexos: anexosDaPasta(pasta), falasDoDono: ["z"] });
    for (const pedaco of texto.split(pasta).slice(1)) { const nome = /^[\\/]((?:anexos[\\/])?[\w<>.*-]*\w)/.exec(pedaco)?.[1]; if (nome) citados.add(nome.replace("\\", "/")); }
  }
  const doPlano = [...Object.values(ARQUIVOS_DO_PLANO), "anexos/foto.png"];
  assert.deepEqual([...citados].filter((n) => !DEPOIS.test(n)).sort(), doPlano.sort());
});

test("lerPlano: muda com qualquer arquivo, também o anexo do mesmo tamanho e da mesma hora", () => {
  const pasta = nova(), foto = join(pasta, "anexos", "a.bin"), visto = new Set();
  const outro = (o) => { const x = JSON.stringify(lerPlano(pasta)); assert.ok(!visto.has(x), o); visto.add(x); assert.equal(JSON.stringify(lerPlano(pasta)), x); };
  outro("vazio");
  for (const [k, arquivo] of Object.entries(caminhosDoPlano(pasta))) { writeFileSync(arquivo, ""); outro(`${k} nasceu`); writeFileSync(arquivo, "x"); outro(k); }
  writeFileSync(foto, "aaaa"); outro("anexo");
  const { atime, mtime } = statSync(foto);
  writeFileSync(foto, "bbbb"); utimesSync(foto, atime, mtime); outro("mesmo tamanho e hora");
});

test("limparPlano: sai o que a tela não mostra; arquivo limpo não é regravado", () => {
  const pasta = nova(), { decisoes, spec } = caminhosDoPlano(pasta);
  writeFileSync(decisoes, "azul\u200b ❤️\n"); writeFileSync(spec, "igual\n");
  const antes = statSync(spec).mtimeMs;
  limparPlano(pasta);
  assert.deepEqual([readFileSync(decisoes, "utf8"), statSync(spec).mtimeMs], ["azul ❤️\n", antes]);
});

test("comentariosDoHtml: todo comentário, inclusive o que o navegador só trata como um e o que não fecha", () => {
  assert.deepEqual(comentariosDoHtml("<!DOCTYPE html><p>oi</p>"), []);
  assert.deepEqual(comentariosDoHtml("<!-- a --><p>x</p><!--b--!><!c><?d?><!-- não fecha <p>"), ["a", "b", "c", "d?", "não fecha <p>"]);
  assert.deepEqual(comentariosDoHtml(null), []);
});

test("versaoDoPlano: muda com qualquer parte do plano e é igual para o mesmo plano", () => {
  const plano = (extra = {}) => ({ arquivos: { decisoes: "a", spec: "b", design: null, ...extra }, anexos: [] });
  assert.equal(versaoDoPlano(plano()), versaoDoPlano(plano()));
  assert.equal(new Set([plano(), plano({ spec: "c" }), plano({ design: "<p>" }), { ...plano(), anexos: [{ nome: "x", tamanho: 1, hash: "h" }] }].map(versaoDoPlano)).size, 4);
});
