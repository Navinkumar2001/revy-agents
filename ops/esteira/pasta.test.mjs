import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarCard, eventos, mudar } from "./cards.mjs";
import { apagarPerfilQueSobrou, gravarComandos, lerComandos, limpar, pastaDeTrabalho, pastaNoBrain, pastasDoNavegador, publicar } from "./pasta.mjs";

const DIA = 24 * 3600 * 1000;
const raizTemp = () => { const r = mkdtempSync(join(tmpdir(), "pasta-")); mkdirSync(join(r, "Projects"), { recursive: true }); return r; };
const falso = (status = "ok") => { const chamadas = []; const f = (o) => { chamadas.push(o); return { status }; }; f.chamadas = chamadas; return f; };
const card = { numero: 7, projeto: "loja", titulo: "Botão de Pagar!" };

test("pastaNoBrain usa o slug do título; pastaDeTrabalho cria a pasta", () => {
  assert.equal(pastaNoBrain(card), "Projects/loja/esteira/7-botao-de-pagar");
  const raiz = raizTemp();
  assert.ok(existsSync(pastaDeTrabalho(raiz, 7)));
  assert.throws(() => pastaNoBrain({ ...card, projeto: "../x" }));
  assert.throws(() => pastaDeTrabalho(raiz, "../x"));
});

test("pastasDoNavegador: prints e perfil dentro da pasta do card; apagarPerfilQueSobrou leva só o perfil", () => {
  const raiz = raizTemp();
  const { saida, perfil } = pastasDoNavegador(raiz, 7);
  assert.equal(saida, join(raiz, "estado", "esteira", "7", "prints"));
  assert.equal(perfil, join(raiz, "estado", "esteira", "7", "navegador-perfil"));
  assert.equal(existsSync(saida), false, "só os caminhos, sem criar");
  assert.throws(() => pastasDoNavegador(raiz, "../x"));
  assert.equal(apagarPerfilQueSobrou(raiz, 7), false);
  mkdirSync(join(perfil, "Default"), { recursive: true }); writeFileSync(join(perfil, "Default", "Cookies"), "x");
  mkdirSync(saida, { recursive: true }); writeFileSync(join(saida, "c1-tela.png"), "png");
  assert.equal(apagarPerfilQueSobrou(raiz, 7), true);
  assert.equal(existsSync(perfil), false);
  assert.equal(existsSync(join(saida, "c1-tela.png")), true);
});

test("publicar copia só o que existe e commita exatamente esses caminhos", async () => {
  const raiz = raizTemp();
  const pasta = pastaDeTrabalho(raiz, 7);
  writeFileSync(join(pasta, "spec.md"), "S");
  writeFileSync(join(pasta, "decisoes.md"), "D");
  const sincronizar = falso();
  const r = await publicar(raiz, card, { sincronizar });
  const rel = "Projects/loja/esteira/7-botao-de-pagar";
  assert.equal(readFileSync(join(raiz, rel, "spec.md"), "utf8"), "S");
  assert.equal(existsSync(join(raiz, rel, "design.html")), false);
  assert.deepEqual(sincronizar.chamadas.map((c) => c.apenas), [[`${rel}/decisoes.md`, `${rel}/spec.md`]]);
  assert.equal(sincronizar.chamadas[0].mensagem, "Update card 7 decisions and spec");
  assert.equal(r.commit, "feito");
});

test("publicar pula o design.html fora do formato (maior que 1 MB ou não HTML) e diz por quê; o válido vai", async () => {
  const raiz = raizTemp();
  const pasta = pastaDeTrabalho(raiz, 7), rel = "Projects/loja/esteira/7-botao-de-pagar";
  writeFileSync(join(pasta, "spec.md"), "S");
  for (const [conteudo, motivo] of [["# Tela\n", "design.html não é um documento HTML"], ["<html>" + "x".repeat(1_048_571), "design.html maior que 1 MB"]]) {
    writeFileSync(join(pasta, "design.html"), conteudo);
    const sincronizar = falso();
    const r = await publicar(raiz, card, { sincronizar });
    assert.deepEqual(r.pulados, [{ arquivo: "design.html", motivo }]);
    assert.equal(existsSync(join(raiz, rel, "design.html")), false);
    assert.deepEqual(sincronizar.chamadas.map((c) => c.apenas), [[`${rel}/spec.md`]]);
  }
  writeFileSync(join(pasta, "design.html"), "<!doctype html><html></html>");
  const sincronizar = falso();
  const r = await publicar(raiz, card, { sincronizar });
  assert.deepEqual(r.pulados, []);
  assert.deepEqual(sincronizar.chamadas.map((c) => c.apenas), [[`${rel}/spec.md`, `${rel}/design.html`]]);
});

test("publicar tenta de novo 3 vezes quando o git está ocupado", async () => {
  const raiz = raizTemp();
  writeFileSync(join(pastaDeTrabalho(raiz, 7), "spec.md"), "S");
  const sincronizar = falso("ocupado");
  const r = await publicar(raiz, card, { sincronizar, pausaMs: 1 });
  assert.equal(sincronizar.chamadas.length, 3);
  assert.equal(r.commit, "pendente");
});

test("lerComandos lê as duas linhas; sem arquivo ou sem linha, vazio", () => {
  const raiz = raizTemp();
  assert.deepEqual(lerComandos(raiz, "loja"), { checagem: "", preparo: "" });
  mkdirSync(join(raiz, "Projects/loja"));
  writeFileSync(join(raiz, "Projects/loja/INSTRUCOES.md"), "# loja\n\nRepo: a/b\nChecagem: `npm test -- --run`\n");
  assert.deepEqual(lerComandos(raiz, "loja"), { checagem: "npm test -- --run", preparo: "" });
});

test("gravarComandos cria o arquivo mínimo; num existente troca só a linha e acrescenta a que falta", async () => {
  const raiz = raizTemp();
  const sincronizar = falso();
  await gravarComandos(raiz, "loja", "gacherubini/loja", { checagem: "npm test", preparo: "npm ci" }, { sincronizar });
  const arq = join(raiz, "Projects/loja/INSTRUCOES.md");
  assert.equal(readFileSync(arq, "utf8"), "# loja\n\nRepo: gacherubini/loja\nChecagem: `npm test`\nPreparo: `npm ci`\n");
  assert.equal(sincronizar.chamadas[0].mensagem, "Set check commands for loja");
  writeFileSync(arq, "# loja\n\nRepo: gacherubini/loja\n\nNotas livres.\nChecagem: `velho`\n");
  await gravarComandos(raiz, "loja", "gacherubini/loja", { checagem: "npm run check", preparo: "" }, { sincronizar });
  const texto = readFileSync(arq, "utf8");
  assert.match(texto, /Notas livres\.\nChecagem: `npm run check`\n/);
  assert.match(texto, /Preparo: ``\n$/);
  assert.equal(texto.match(/Checagem:/g).length, 1);
  await assert.rejects(gravarComandos(raiz, "loja", "a/b", { checagem: "a\nb", preparo: "" }, { sincronizar }));
  await assert.rejects(gravarComandos(raiz, "loja", "a/b\nX: y", { checagem: "a", preparo: "" }, { sincronizar }));
});

test("limpar apaga só o card feito há 8 dias, mantém o INSTRUCOES.md e não repete na segunda rodada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = raizTemp();
  const novo = (titulo) => criarCard(banco, { agente: "dev", pessoa: "gustavo", repo: "gacherubini/loja", projeto: "loja", titulo, pedido: "P", conversa: randomUUID() });
  const agora = new Date();
  const velho = await novo("Velho");
  const recente = await novo("Recente");
  await mudar(banco, velho.numero, { estado: "feito", fim: new Date(agora.getTime() - 8 * DIA) });
  await mudar(banco, recente.numero, { estado: "feito", fim: new Date(agora.getTime() - DIA) });
  writeFileSync(join(pastaDeTrabalho(raiz, velho.numero), "spec.md"), "S");
  writeFileSync(join(pastaDeTrabalho(raiz, recente.numero), "spec.md"), "S");
  for (const c of [velho, recente]) {
    mkdirSync(join(raiz, pastaNoBrain(c)), { recursive: true });
    writeFileSync(join(raiz, pastaNoBrain(c), "spec.md"), "S");
  }
  writeFileSync(join(raiz, "Projects/loja/INSTRUCOES.md"), "# loja\n");
  const sincronizar = falso();
  assert.deepEqual(await limpar(raiz, banco, agora, { sincronizar }), { apagados: 1 });
  assert.equal(existsSync(join(raiz, pastaNoBrain(velho))), false);
  assert.equal(existsSync(join(raiz, "estado/esteira", String(velho.numero))), false);
  assert.ok(existsSync(join(raiz, pastaNoBrain(recente))));
  assert.ok(existsSync(join(raiz, "estado/esteira", String(recente.numero))));
  assert.ok(existsSync(join(raiz, "Projects/loja/INSTRUCOES.md")));
  assert.equal(sincronizar.chamadas.length, 1);
  assert.equal(sincronizar.chamadas[0].mensagem, "Remove pipeline folders of finished cards");
  assert.deepEqual(await limpar(raiz, banco, agora, { sincronizar }), { apagados: 0 });
  assert.equal((await eventos(banco, velho.numero)).filter((e) => e.tipo === "limpo").length, 1);
  assert.equal(sincronizar.chamadas.length, 1);
});

test("limpar: card malformado no meio não para os outros nem é repetido; pasta de título mudado também sai", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = raizTemp();
  const agora = new Date();
  const novo = (titulo, projeto = "loja") => criarCard(banco, { agente: "dev", pessoa: "gustavo", repo: "gacherubini/loja", projeto, titulo, pedido: "P", conversa: randomUUID() });
  const a = await novo("Primeiro");
  const ruim = await novo("Ruim", "../fora");
  const c = await novo("Terceiro");
  for (const x of [a, ruim, c]) await mudar(banco, x.numero, { estado: "feito", fim: new Date(agora.getTime() - 8 * DIA) });
  // a pasta no brain tem um título antigo, diferente do atual
  const antiga = join(raiz, "Projects/loja/esteira", `${a.numero}-titulo-antigo`);
  mkdirSync(antiga, { recursive: true });
  writeFileSync(join(antiga, "spec.md"), "S");
  mkdirSync(join(raiz, "Projects/loja/esteira", `${c.numero}-terceiro`), { recursive: true });
  const sincronizar = falso();
  const w = t.mock.method(console, "warn", () => {});
  assert.deepEqual(await limpar(raiz, banco, agora, { sincronizar }), { apagados: 2 });
  assert.equal(w.mock.callCount(), 1);
  assert.equal(existsSync(antiga), false);
  assert.equal(existsSync(join(raiz, "Projects/loja/esteira", `${c.numero}-terceiro`)), false);
  assert.equal((await eventos(banco, ruim.numero)).filter((e) => e.tipo === "erro").length, 1);
  assert.deepEqual(await limpar(raiz, banco, agora, { sincronizar }), { apagados: 0 });
  assert.equal((await eventos(banco, ruim.numero)).filter((e) => e.tipo === "erro").length, 1);
  assert.equal(w.mock.callCount(), 1);
});
