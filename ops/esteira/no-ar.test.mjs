import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarCard, evento, eventos } from "./cards.mjs";
import { criarNoAr } from "./no-ar.mjs";

const REPO = "gustavocardoso/x";
const C1 = "1".repeat(40), C2 = "2".repeat(40);
const novo = (banco) => criarCard(banco, { agente: "dev", pessoa: "gustavo", repo: REPO, projeto: "x", titulo: "Botão", pedido: "P", conversa: randomUUID() });
const entrou = (banco, card, commit = C1, extra = {}) => evento(banco, card.numero, "entrou", { commit, repo: REPO, por: "pr", ...extra });
const linhas = async (banco, card) => (await eventos(banco, card.numero)).filter((e) => e.tipo === "andamento").map((e) => e.dados.texto);
const noArDe = async (banco, card) => (await eventos(banco, card.numero)).filter((e) => e.tipo === "no-ar").map((e) => e.dados);

// `fase` é o que o leitor do deploy diria agora; `repo` o do motor.
function montar(banco, { telegramFalha = false, repoDoMotor = REPO } = {}) {
  const m = { fase: { fase: "na-main" }, ditos: [], agora: Date.parse("2026-12-13T17:00:00Z") };
  const deploy = { situacao: async () => m.fase, repo: async () => repoDoMotor };
  const avisos = { dizer: async (texto, conversa) => { m.ditos.push(texto); return telegramFalha ? { erro: "fora" } : { enviado: true, conversa }; } };
  const novoNoAr = () => criarNoAr({ banco, deploy, avisos, agora: () => m.agora, segredos: () => ["segredo-muito-longo-123"] });
  m.noAr = novoNoAr();
  m.reiniciar = () => { m.noAr = novoNoAr(); };
  return m;
}

test("sequência inteira até o no-ar, uma linha por fase, Telegram só no fim", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco);
  const card = await novo(banco);
  await entrou(banco, card);
  await m.noAr.olhar(); await m.noAr.olhar();
  assert.deepEqual(await linhas(banco, card), ["Entrou na main."]);
  m.fase = { fase: "segurando", sha: C1, sobeAs: new Date("2026-12-13T17:10:00Z") };
  await m.noAr.olhar(); await m.noAr.olhar();
  m.fase = { fase: "segurando", sha: C2, sobeAs: new Date("2026-12-13T17:16:00Z") };
  await m.noAr.olhar();
  m.fase = { fase: "esperando-conversa" };
  await m.noAr.olhar();
  m.fase = { fase: "subindo" };
  await m.noAr.olhar(); await m.noAr.olhar();
  assert.deepEqual(m.ditos, []);
  m.fase = { fase: "no-ar", quando: new Date("2026-12-13T17:17:00Z") };
  await m.noAr.olhar(); await m.noAr.olhar();
  assert.deepEqual(await linhas(banco, card), [
    "Entrou na main.", "Sobe às 14:10.", "Entrou outra mudança. Agora sobe às 14:16.",
    "Esperando outra conversa terminar para subir.", "Subindo agora.", "Está no ar.",
  ]);
  assert.deepEqual(await noArDe(banco, card), [{ commit: C1, quando: "2026-12-13T17:17:00.000Z", entrou: (await eventos(banco, card.numero)).find((e) => e.tipo === "entrou").id }]);
  assert.deepEqual(m.ditos, ["Está no ar: Botão"]);
});

test("esperando os testes, vermelho e não rodou: uma linha por sha, sem Telegram (o alerta é do deploy)", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco), card = await novo(banco);
  await entrou(banco, card);
  for (const fase of ["esperando-testes", "testes-falharam", "testes-nao-rodaram", "voltou"]) { m.fase = { fase, sha: C1 }; await m.noAr.olhar(); await m.noAr.olhar(); }
  assert.deepEqual(await linhas(banco, card), [
    "Entrou na main.", "Esperando os testes para subir.", "Os testes falharam e não subiu. O que estava no ar continua.",
    "Os testes não rodaram e não subiu. O que estava no ar continua.", "Subiu, mas não ficou de pé. Voltei para a versão anterior.",
  ]);
  assert.deepEqual(m.ditos, []);
});

test("depois do Publicar agora: Subindo agora e Está no ar, uma vez cada, sem outro Sobe às", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco);
  const card = await novo(banco);
  await entrou(banco, card);
  m.fase = { fase: "segurando", sha: C1, sobeAs: new Date("2026-12-13T17:10:00Z") };
  await m.noAr.olhar();
  // O que a rota do painel grava no clique; com o pedido gravado o leitor passa a dizer "subindo".
  await evento(banco, card.numero, "andamento", { chave: `publicar:${C1}`, texto: "Publicando agora, pedido do dono." });
  m.fase = { fase: "subindo" };
  await m.noAr.olhar(); await m.noAr.olhar();
  m.fase = { fase: "no-ar", quando: new Date("2026-12-13T17:02:00Z") };
  await m.noAr.olhar(); await m.noAr.olhar();
  assert.deepEqual(await linhas(banco, card), ["Entrou na main.", "Sobe às 14:10.", "Publicando agora, pedido do dono.", "Subindo agora.", "Está no ar."]);
});

test("reinício no meio: instância nova com o mesmo banco não repete linha nem aviso", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco);
  const card = await novo(banco);
  await entrou(banco, card);
  m.fase = { fase: "segurando", sha: C1, sobeAs: new Date("2026-12-13T17:10:00Z") };
  await m.noAr.olhar();
  m.reiniciar();
  await m.noAr.olhar();
  assert.deepEqual(await linhas(banco, card), ["Entrou na main.", "Sobe às 14:10."]);
  m.fase = { fase: "no-ar", quando: new Date("2026-12-13T17:11:00Z") };
  await m.noAr.olhar();
  m.reiniciar();
  await m.noAr.olhar();
  assert.deepEqual(m.ditos, ["Está no ar: Botão"]);
  assert.equal((await noArDe(banco, card)).length, 1);
  assert.equal((await linhas(banco, card)).filter((l) => l === "Está no ar.").length, 1);
});

test("serviço que não voltou avisa, o card segue esperando, e o deploy bom seguinte libera", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco);
  const card = await novo(banco);
  await entrou(banco, card);
  m.fase = { fase: "caido", servicos: ["gateway"] };
  await m.noAr.olhar(); await m.noAr.olhar();
  assert.deepEqual(m.ditos, ["Botão: subiu, mas o gateway não voltou."]);
  assert.equal((await noArDe(banco, card)).length, 0);
  m.fase = { fase: "no-ar", quando: new Date("2026-12-13T17:30:00Z") };
  await m.noAr.olhar();
  assert.deepEqual(await linhas(banco, card), ["Entrou na main.", "Subiu, mas o gateway não voltou.", "Está no ar."]);
  assert.equal(m.ditos.length, 2);
});

test("deploy que falhou: motivo mascarado na linha e no Telegram, uma vez; depois bom", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco);
  const card = await novo(banco);
  await entrou(banco, card);
  m.fase = { fase: "falhou", motivo: "npm ci falhou: token segredo-muito-longo-123" };
  await m.noAr.olhar(); await m.noAr.olhar();
  const l = await linhas(banco, card);
  assert.equal(l.length, 2);
  assert.match(l[1], /^Não subiu: npm ci falhou: token .*\. O que estava no ar continua\.$/);
  assert.doesNotMatch(l[1], /segredo-muito-longo-123/);
  assert.equal(m.ditos.length, 1);
  assert.match(m.ditos[0], /^Não subiu: Botão: npm ci falhou/);
  assert.doesNotMatch(m.ditos[0], /segredo-muito-longo-123/);
});

test("outro repo: só 'Entrou na main de <repo>.', sem esperar deploy nem Telegram", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco, { repoDoMotor: "gustavocardoso/brain-motor" });
  const card = await novo(banco);
  await entrou(banco, card, C1, { repo: "acme/site" });
  m.fase = { fase: "no-ar", quando: new Date() };
  await m.noAr.olhar(); await m.noAr.olhar();
  assert.deepEqual(await linhas(banco, card), ["Entrou na main de acme/site."]);
  assert.deepEqual(m.ditos, []);
  assert.equal((await noArDe(banco, card)).length, 0);
});

test("dois entrou no mesmo card esperam cada um o seu", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco);
  const card = await novo(banco);
  await entrou(banco, card, C1);
  const porCommit = { [C1]: { fase: "no-ar", quando: new Date("2026-12-13T17:05:00Z") }, [C2]: { fase: "na-main" } };
  const deploy = { situacao: async (c) => porCommit[c], repo: async () => REPO };
  const noAr = criarNoAr({ banco, deploy, avisos: { dizer: async (x) => { m.ditos.push(x); return { enviado: true }; } }, agora: () => m.agora, segredos: () => [] });
  await noAr.olhar();
  await entrou(banco, card, C2);
  await noAr.olhar();
  assert.equal((await noArDe(banco, card)).length, 1);
  porCommit[C2] = { fase: "no-ar", quando: new Date("2026-12-13T17:20:00Z") };
  await noAr.olhar(); await noAr.olhar();
  const finais = await noArDe(banco, card);
  assert.deepEqual(finais.map((f) => f.commit), [C1, C2]);
  assert.equal(m.ditos.length, 2);
  assert.deepEqual((await linhas(banco, card)).filter((l) => l === "Está no ar."), ["Está no ar.", "Está no ar."]);
});

test("Telegram que falha não impede o evento nem a linha", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco, { telegramFalha: true });
  const card = await novo(banco);
  await entrou(banco, card);
  m.fase = { fase: "no-ar", quando: new Date("2026-12-13T17:05:00Z") };
  await m.noAr.olhar();
  assert.equal((await noArDe(banco, card)).length, 1);
  assert.ok((await linhas(banco, card)).includes("Está no ar."));
});

test("canal estavel: a linha diz que sobe na próxima versão; a espera some quando a versão sobe", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(banco);
  const card = await novo(banco);
  await entrou(banco, card);
  m.fase = { fase: "proxima-versao" };
  await m.noAr.olhar(); await m.noAr.olhar();
  assert.deepEqual(await linhas(banco, card), ["Entrou na main. Sobe na próxima versão."]);
  m.fase = { fase: "no-ar", quando: new Date("2026-12-14T10:00:00Z") };
  await m.noAr.olhar();
  assert.equal((await noArDe(banco, card)).length, 1);
});

test("leitor que quebra não derruba o olhar nem os outros cards", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = await novo(banco), b = await novo(banco);
  await entrou(banco, a, C1); await entrou(banco, b, C2);
  const deploy = { situacao: async (c) => { if (c === C1) throw new Error("git sumiu"); return { fase: "no-ar", quando: new Date("2026-12-13T17:05:00Z") }; }, repo: async () => REPO };
  const noAr = criarNoAr({ banco, deploy, avisos: { dizer: async () => ({ enviado: true }) }, agora: () => Date.parse("2026-12-13T17:00:00Z"), segredos: () => [] });
  await noAr.olhar();
  assert.equal((await noArDe(banco, b)).length, 1);
  assert.equal((await noArDe(banco, a)).length, 0);
});
