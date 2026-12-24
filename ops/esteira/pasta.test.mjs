import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarCard, eventos, mudar } from "./cards.mjs";
import { lint } from "../skills/lint.mjs";
import { apagarPerfilQueSobrou, instrucoesDoProjeto, lerComandos, limpar, pastaDeTrabalho, pastaNoBrain, pastasDoNavegador, projetoDoRepo, publicar } from "./pasta.mjs";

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
  // O índice de cada pasta do caminho vai no mesmo commit: sem ele a pasta do card é um erro de lint na main do dono.
  const indices = ["Projects/_indice.md", "Projects/loja/_indice.md", "Projects/loja/esteira/_indice.md", `${rel}/_indice.md`];
  assert.deepEqual(sincronizar.chamadas.map((c) => c.apenas), [[`${rel}/decisoes.md`, `${rel}/spec.md`, ...indices]]);
  assert.equal(readFileSync(join(raiz, rel, "_indice.md"), "utf8"), "# 7-botao-de-pagar\n\n- `decisoes.md`\n- `spec.md`\n");
  const doIndice = () => lint(raiz).categorias.find((c) => c.id === "indices").achados.filter((a) => /^Projects/.test(a.arquivo));
  assert.deepEqual(doIndice(), []);
  // Outra etapa grava mais um arquivo, e outro card entra: só as linhas que faltam, e o que a pessoa escreveu fica.
  writeFileSync(join(raiz, "Projects/loja/esteira/_indice.md"), "# esteira\n\n- `7-botao-de-pagar/` — o botão da loja\n");
  writeFileSync(join(pasta, "design.html"), "<!doctype html><html></html>"); await publicar(raiz, card, { sincronizar });
  writeFileSync(join(pastaDeTrabalho(raiz, 8), "spec.md"), "S"); await publicar(raiz, { ...card, numero: 8, titulo: "Frete" }, { sincronizar });
  assert.equal(readFileSync(join(raiz, "Projects/loja/esteira/_indice.md"), "utf8"), "# esteira\n\n- `7-botao-de-pagar/` — o botão da loja\n- `8-frete/`\n");
  assert.deepEqual(doIndice(), []);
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
    assert.deepEqual(sincronizar.chamadas.map((c) => c.apenas.filter((x) => !x.endsWith("_indice.md"))), [[`${rel}/spec.md`]]);
  }
  writeFileSync(join(pasta, "design.html"), "<!doctype html><html></html>");
  const sincronizar = falso();
  const r = await publicar(raiz, card, { sincronizar });
  assert.deepEqual(r.pulados, []);
  assert.deepEqual(sincronizar.chamadas.map((c) => c.apenas), [[`${rel}/spec.md`, `${rel}/design.html`, `${rel}/_indice.md`]]);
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

function brainFalso() {
  const raiz = raizTemp();
  const put = (pasta, arq, texto) => { mkdirSync(join(raiz, "Projects", pasta), { recursive: true }); writeFileSync(join(raiz, "Projects", pasta, arq), texto); };
  put("app", "INSTRUCOES.md", "# app\n- Repo: `acme/app`, privado.\n");
  put("crm", "INSTRUCOES.md", "# crm\n- Repos: `acme/CRM` (é o Revy).\n");
  put("vagas", "INSTRUCOES.md", "# vagas\n- Repo: privado, `acme/vagas` (github.com/acme/vagas)\n");
  put("api", "projeto.json", JSON.stringify({ repo: "acme/api" }));
  put("multi", "projeto.json", JSON.stringify({ repos: ["acme/um", "acme/dois"] }));
  put("repos", "INSTRUCOES.md", "# repos\n- `acme/app`\n- `acme/crm`\n");
  put("sem-slug", "INSTRUCOES.md", "# x\n- Repo: privado, Python + local\n");
  return { raiz, put };
}

test("projetoDoRepo casa por projeto.json e pela linha Repo:/Repos:, sem maiúscula, e nunca pelo índice", () => {
  const { raiz } = brainFalso();
  assert.deepEqual(projetoDoRepo(raiz, "ACME/app"), { projeto: "app", outros: [] });
  assert.deepEqual(projetoDoRepo(raiz, "acme/crm"), { projeto: "crm", outros: [] });
  assert.deepEqual(projetoDoRepo(raiz, "acme/vagas"), { projeto: "vagas", outros: [] });
  assert.deepEqual(projetoDoRepo(raiz, "acme/api"), { projeto: "api", outros: [] });
  assert.deepEqual(projetoDoRepo(raiz, "acme/dois"), { projeto: "multi", outros: [] });
  assert.deepEqual(projetoDoRepo(raiz, "acme/ap"), { projeto: null, outros: [] });
  assert.deepEqual(projetoDoRepo(raiz, "acme/app-novo"), { projeto: null, outros: [] });
  assert.deepEqual(projetoDoRepo(raiz, "outro/nada"), { projeto: null, outros: [] });
  assert.notEqual(projetoDoRepo(raiz, "acme/app").projeto, "repos");
});

test("projetoDoRepo: dois projetos no mesmo repo, o primeiro em ordem alfabética e o outro em outros; Archives não conta", () => {
  const { raiz, put } = brainFalso();
  put("zeta", "INSTRUCOES.md", "- Repo: `acme/app`\n");
  mkdirSync(join(raiz, "Archives", "antigo"), { recursive: true });
  writeFileSync(join(raiz, "Archives", "antigo", "INSTRUCOES.md"), "- Repo: `acme/app`\n");
  put("pasta invalida", "INSTRUCOES.md", "- Repo: `acme/app`\n");
  assert.deepEqual(projetoDoRepo(raiz, "acme/app"), { projeto: "app", outros: ["zeta"] });
  assert.deepEqual(projetoDoRepo(join(raiz, "nao-existe"), "acme/app"), { projeto: null, outros: [] });
});

test("instrucoesDoProjeto devolve o caminho só se o arquivo existe", () => {
  const { raiz } = brainFalso();
  assert.equal(instrucoesDoProjeto(raiz, "app"), join(raiz, "Projects", "app", "INSTRUCOES.md"));
  assert.equal(instrucoesDoProjeto(raiz, "api"), null);
  assert.equal(instrucoesDoProjeto(raiz, null), null);
});

test("sem projeto: pastaNoBrain dá null, lerComandos vazio, publicar não grava nem sincroniza", async () => {
  const raiz = raizTemp();
  const semProjeto = { numero: 9, projeto: null, titulo: "Solto" };
  assert.equal(pastaNoBrain(semProjeto), null);
  assert.deepEqual(lerComandos(raiz, null), { checagem: "", preparo: "" });
  writeFileSync(join(pastaDeTrabalho(raiz, 9), "spec.md"), "S");
  const sincronizar = falso();
  assert.deepEqual(await publicar(raiz, semProjeto, { sincronizar }), { commit: "sem-projeto", pulados: [] });
  assert.equal(sincronizar.chamadas.length, 0);
  assert.deepEqual(readdirSync(join(raiz, "Projects")), []);
});

test("limpar de um card feito sem projeto: apaga a pasta de trabalho, grava limpoEm e nenhum erro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = raizTemp();
  const agora = new Date();
  const c = await criarCard(banco, { agente: "dev", pessoa: "gustavo", repo: "acme/solto", projeto: null, titulo: "Solto", pedido: "P", conversa: randomUUID() });
  await mudar(banco, c.numero, { estado: "feito", fim: new Date(agora.getTime() - 8 * DIA) });
  writeFileSync(join(pastaDeTrabalho(raiz, c.numero), "spec.md"), "S");
  const sincronizar = falso();
  assert.deepEqual(await limpar(raiz, banco, agora, { sincronizar }), { apagados: 1 });
  assert.equal(existsSync(join(raiz, "estado/esteira", String(c.numero))), false);
  const ev = await eventos(banco, c.numero);
  assert.deepEqual(ev.filter((e) => e.tipo === "limpo").map((e) => e.dados?.brain ?? e.dado?.brain), [[]]);
  assert.equal(ev.filter((e) => e.tipo === "erro").length, 0);
  assert.equal(sincronizar.chamadas.length, 0);
});

test("limpar apaga só o card feito há 8 dias, mantém o INSTRUCOES.md e não repete na segunda rodada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = raizTemp();
  const novo = (titulo) => criarCard(banco, { agente: "dev", pessoa: "gustavo", repo: "gustavocardoso/loja", projeto: "loja", titulo, pedido: "P", conversa: randomUUID() });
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
  const nome = (c) => pastaNoBrain(c).split("/").pop();
  writeFileSync(join(raiz, "Projects/loja/esteira/_indice.md"), `# esteira\n\n- \`${nome(velho)}/\`\n- \`${nome(recente)}/\` — nota\n`);
  const sincronizar = falso();
  assert.deepEqual(await limpar(raiz, banco, agora, { sincronizar }), { apagados: 1 });
  assert.equal(readFileSync(join(raiz, "Projects/loja/esteira/_indice.md"), "utf8"), `# esteira\n\n- \`${nome(recente)}/\` — nota\n`, "a linha da pasta que saiu sai junto");
  assert.deepEqual(sincronizar.chamadas[0].apenas, [`${pastaNoBrain(velho)}/`, "Projects/loja/esteira/_indice.md"]);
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
  const novo = (titulo, projeto = "loja") => criarCard(banco, { agente: "dev", pessoa: "gustavo", repo: "gustavocardoso/loja", projeto, titulo, pedido: "P", conversa: randomUUID() });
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
