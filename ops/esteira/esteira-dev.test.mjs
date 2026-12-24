// O despachante, a volta do Dev, a checagem, a PR, o projeto novo e a recuperação depois de um reinício.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { evento, eventos, lerCard, mudar, vencidosParaLimpar } from "./cards.mjs";
import { corpoDaPR, DESFAZER, MANTER, NADA_LIGADO, PERGUNTA_DESFAZER, PERGUNTA_DO_REPO, SEM_TESTES } from "./esteira.mjs";
import { LINHAS } from "./voz.mjs";
import { pastaDeTrabalho } from "./pasta.mjs";
import { MARCADOR, SPEC, PEDIDO, ALCANCA, DO_DONO, nunca, pasta, ate, PADRAO, PR, montar, cardEm, vermelha, rodada, tipos, projetoNoBrain, perguntaDoRepo, semLinhaDeChecagem, noMeio, TUDO, etapasDe, falasDe } from "../testes/esteira-inteira.mjs";

// --- Task 13: despachante, Dev, checagem, PR e recuperação ---
test("tique: card na fila roda o Dev, a checagem passa e a PR abre; o corpo tem Acceptance criteria e a linha Card:", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { alcanca: DO_DONO, env: { PAINEL_DOMINIO: "painel.exemplo.com" } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "pr-pronta");
  assert.equal(c.pr, PR);
  assert.equal(m.chamadas.length, 1);
  assert.equal(m.chamadas[0].etapa, "dev");
  assert.match(m.chamadas[0].texto, /^\/implement\n/);
  assert.deepEqual(m.commits, [{ conversa: card.conversa, resumo: "Add CSV export", titulo: card.titulo }]);
  assert.equal(m.checagens[0].checagem, "npm test");
  assert.equal(m.checagens[0].cwd, "/wt");
  const [entrega] = m.entregas;
  assert.equal(entrega.conversa, card.conversa);
  assert.equal(entrega.titulo, "Botão de exportar");
  assert.match(entrega.corpo, /^## Summary\n\nExporta o relatório\.\n/);
  assert.match(entrega.corpo, /## Acceptance criteria\n\n1\. Exporta em CSV\.\n {3}Como verificar: clicar em Exportar\.\n\nQA was not run\.\n/);
  assert.match(entrega.corpo, /## Review\n\nReview was not run\.\n/);
  assert.match(entrega.corpo, /## Checks\n\n`npm test` passed/);
  assert.ok(entrega.corpo.includes(`Card: https://painel.exemplo.com/conversa?abrir=${card.conversa}`));
  assert.equal((await tipos(banco, card.numero, "checagem")).length, 1);
});

test("sem PAINEL_DOMINIO o corpo da PR não tem a linha Card:", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { env: {} });
  await cardEm(m, banco);
  await rodada(m);
  assert.equal(m.entregas.length, 1);
  assert.doesNotMatch(m.entregas[0].corpo, /Card:/);
  assert.doesNotMatch(corpoDaPR({ conversa: "c" }, { spec: SPEC, checagem: { comando: "npm test" }, dominio: " " }), /Card:/);
  assert.match(corpoDaPR({ conversa: "c" }, { spec: SPEC, checagem: { comando: "npm test" }, dominio: "p.x" }), /Card: https:\/\/p\.x\/conversa\?abrir=c\n$/);
});

// Revisão final, M2: o spec vem do modelo; o corpo da PR passa pela máscara de segredos antes do gh.
test("corpo da PR passa pela máscara: chave privada no spec não chega ao GitHub", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const chave = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----";
  await cardEm(m, banco, {}, { spec: `# Spec\n\nUsa a chave ${chave} no deploy.\n\n## Critérios de aceite\n\n1. Exporta.\n   Como verificar: clicar.\n` });
  await rodada(m);
  assert.equal(m.entregas.length, 1);
  assert.doesNotMatch(m.entregas[0].corpo, /BEGIN OPENSSH PRIVATE KEY|b3BlbnNzaC1rZXktdjEAAAAA/);
  assert.match(m.entregas[0].corpo, /## Summary/);
});

test("checagem vermelha 3 vezes com a mesma saída: trava com 'a mesma falha 3 vezes'; cada volta retoma a sessão e recebe só a falha", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("FAIL x.test"), vermelha("FAIL x.test"), vermelha("FAIL x.test")] });
  const card = await cardEm(m, banco);
  await rodada(m);
  const depois1 = await lerCard(banco, card.numero);
  assert.equal(depois1.estado, "na-fila");
  assert.equal(depois1.retomar, true);
  assert.equal(depois1.volta, 1);
  await rodada(m);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "a mesma falha 3 vezes");
  assert.equal((await tipos(banco, card.numero, "checagem")).length, 3);
  assert.equal((await tipos(banco, card.numero, "freio")).length, 1);
  assert.equal(m.chamadas.length, 3);
  assert.match(m.chamadas[1].texto, /\n\nA checagem anterior falhou\. Saída:\nFAIL x\.test\n\n/);
  assert.doesNotMatch(m.chamadas[1].texto, /Pedido do card/, "só o que é novo");
  assert.match(m.chamadas[1].texto, /A última linha da sua resposta é `Commit:/);
  for (const i of [1, 2]) {
    assert.equal(m.chamadas[i].primeira, false);
    assert.equal(m.chamadas[i].sessao, m.chamadas[0].sessao);
  }
  assert.equal(m.entregas.length, 0);
});

test("tique com uma etapa em segundo plano viva não inicia outra", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { dev: nunca } });
  const a = await cardEm(m, banco);
  const b = await cardEm(m, banco);
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 1);
  await m.esteira.tique();
  await m.esteira.tique();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(m.chamadas.length, 1);
  assert.equal((await lerCard(banco, a.numero)).estado, "fazendo");
  // O despachante nem toma o B (nunca passa por `fazendo` e volta): da linha dele só muda o motivo, uma vez (os dois mexem no mesmo arquivo).
  const depois = await lerCard(banco, b.numero);
  assert.deepEqual({ ...depois, motivo: null, atualizado: b.atualizado }, b);
  assert.equal(depois.motivo, `Esperando o card ${a.numero} terminar: os dois mexem nos mesmos arquivos.`);
  await m.esteira.cancelar(a.numero);
  await m.esteira.cancelar(b.numero);
  await m.esteira.ocioso();
});

test("conta no limite: o card ganha retomarEm e motivo, sem rodar; depois do retomarEm, roda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const agora = Date.now();
  const renova = agora + 3_600_000;
  const m = montar(t, banco, { uso: { pessoal: { janelas: { cincoHoras: { uso: 1, renovaEm: renova }, seteDias: { uso: 0.4, renovaEm: agora + 86_400_000 } }, lidoEm: agora } } });
  const card = await cardEm(m, banco);
  await m.esteira.tique(agora);
  await m.esteira.ocioso();
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "na-fila");
  assert.equal(c.retomarEm.getTime(), renova);
  assert.equal(c.motivo, "limite da conta pessoal");
  assert.equal(m.chamadas.length, 0);
  await m.esteira.tique(agora + 60_000);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 0, "antes do retomarEm não roda");
  await m.esteira.tique(renova + 1000);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("spec com 2 tickets: a primeira checagem verde soma subcard e não abre PR; a segunda abre; os freios zeram quando passa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("quebrou")] });
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. CSV.\n2. PDF.\n` });
  await rodada(m);
  const falhou = await lerCard(banco, card.numero);
  assert.equal(falhou.volta, 1);
  assert.deepEqual(falhou.falhas, { f1: 1 });
  await rodada(m);
  const um = await lerCard(banco, card.numero);
  assert.equal(um.estado, "na-fila");
  assert.equal(um.subcard, 1);
  assert.equal(um.volta, 0);
  assert.equal(um.semProgresso, 0);
  assert.deepEqual(um.falhas, {});
  assert.equal(m.entregas.length, 0);
  await rodada(m);
  assert.match(m.chamadas[2].texto, /trabalhe só no ticket 2/);
  assert.doesNotMatch(m.chamadas[2].texto, /A checagem anterior falhou/);
  const dois = await lerCard(banco, card.numero);
  assert.equal(dois.estado, "pr-pronta");
  assert.equal(m.entregas.length, 1);
});

test("entregarCard com erro: o card trava com o motivo e não vira pr-pronta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { ciclo: { entregarCard: async () => ({ erro: "push recusado" }) } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "push recusado");
  assert.equal(c.pr, null);
});

// Card cuja entrega fica na pasta do card (site de exemplo, relatório): a branch não tem commit e não há PR a abrir.
test("entregarCard sem mudança no repo: o card vai a feito sem PR e diz onde está a entrega", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { ciclo: { entregarCard: async () => ({ semMudanca: true }) } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "feito");
  assert.equal(c.pr, null);
  assert.ok(c.fim);
  assert.match(c.motivo, /pasta do card/);
  const lidos = await eventos(banco, card.numero);
  assert.ok(lidos.some((e) => e.tipo === "andamento" && /pasta do card/.test(e.dados?.texto ?? "")), "a conversa diz onde está a entrega");
  assert.ok(!lidos.some((e) => e.tipo === "pr"));
});

test("retomar um card que travou na PR e não tem mudança no repo: vai a feito", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let resposta = { erro: "pull request create failed: GraphQL: No commits between main and x" };
  const m = montar(t, banco, { etapas: TUDO, ciclo: { entregarCard: async () => resposta } });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "travou");
  resposta = { semMudanca: true };
  const r = await m.esteira.retomar({ numero: card.numero });
  assert.equal(r.estado, "feito");
  assert.equal(r.pr, null);
  assert.deepEqual(etapasDe(m), ["dev", "review", "qa"], "não refaz as etapas");
});

test("repo sem testes: o card passa do Dev à PR sem rodar nada, com um aviso só em duas voltas e a PR dizendo que não há testes", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const detectados = [];
  const m = montar(t, banco, { detectar: (wt) => { detectados.push(wt); return { semTestes: true }; } });
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. CSV.\n2. PDF.\n` });
  semLinhaDeChecagem(m);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).subcard, 1);
  // Outro aviso entre as voltas (QA que mexeu no código, skill faltando, vigia): o SEM_TESTES não volta.
  await evento(banco, card.numero, "aviso", { texto: "outro aviso" });
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "pr-pronta");
  assert.equal(SEM_TESTES, "Não achei testes automáticos neste repo: a checagem não rodou nada.");
  assert.equal((await tipos(banco, card.numero, "aviso")).filter((e) => e.dados.texto === SEM_TESTES).length, 1);
  const checagens = await tipos(banco, card.numero, "checagem");
  assert.equal(checagens.length, 2);
  assert.ok(checagens.every((e) => e.dados.ok === true && e.dados.semTestes === true && e.dados.saida === SEM_TESTES));
  assert.equal(m.checagens.length, 0, "o rodarChecagem não foi chamado");
  assert.match(m.entregas[0].corpo, /## Checks\n\nNo automated tests found in this repo; no check was run\.\n/);
  assert.ok(detectados.length >= 2 && detectados.every((w) => w === "/wt"));
});

test("tickets: a checagem de um ticket do meio procura testes desde a última verde; nada ligado segue sem rodar; o último olha o card inteiro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const pedidos = [];
  let todos = "node --test a.test.mjs";
  const m = montar(t, banco, { detectar: (wt, o) => { pedidos.push(o); return o?.desde ? { nadaLigado: true, preparo: "" } : { checagem: todos, preparo: "" }; } });
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. CSV.\n2. PDF.\n3. XLS.\n` });
  semLinhaDeChecagem(m);
  m.git.cabeca = "1111111";
  await rodada(m);
  m.git.cabeca = "2222222";
  await rodada(m);
  todos = "node --test a.test.mjs b.test.mjs";
  await rodada(m);
  // O começo de cada volta pergunta o mesmo que a checagem dela, para o pedido do Dev listar os testes.
  assert.deepEqual(pedidos, [undefined, undefined, { desde: "1111111" }, { desde: "1111111" }, undefined, undefined]);
  assert.deepEqual(m.checagens.map((o) => o.checagem), ["node --test a.test.mjs", "node --test a.test.mjs b.test.mjs"]);
  assert.match(m.chamadas[0].texto, /o servidor roda logo em seguida estes testes[^\n]*\n- a\.test\.mjs\n/);
  assert.match(m.chamadas[1].texto, /todos os testes ligados ao que você mudar/);
  assert.match(m.chamadas[2].texto, /- a\.test\.mjs\n- b\.test\.mjs\n/);
  assert.match(m.chamadas[2].texto, /`\*-layout\.test\.mjs`\) também rodam neste servidor/);
  const ev = await tipos(banco, card.numero, "checagem");
  assert.equal(ev[1].dados.ok, true);
  assert.equal(ev[1].dados.nadaLigado, true);
  assert.equal(ev[1].dados.saida, NADA_LIGADO);
  assert.ok((await tipos(banco, card.numero, "aviso")).some((e) => e.dados.texto === NADA_LIGADO));
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("tickets da mesma área seguem na mesma sessão com só o ticket novo; área diferente abre sessão nova com o pedido inteiro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. Lista (Área: chat)\n2. Envio (Área: chat)\n3. Conta (Área: conta)\n` });
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).retomar, true);
  await rodada(m);
  await rodada(m);
  assert.equal(m.chamadas.length, 3);
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao);
  assert.match(m.chamadas[1].texto, /^\[Painel: o ticket 1 passou na checagem[^\n]*ticket 2 do spec, da mesma área[^\n]*\]\nEnvio \(Área: chat\)/);
  assert.doesNotMatch(m.chamadas[1].texto, /Pedido do card/);
  assert.equal(m.chamadas[2].primeira, true);
  assert.notEqual(m.chamadas[2].sessao, m.chamadas[0].sessao);
  assert.match(m.chamadas[2].texto, /trabalhe só no ticket 3/);
  assert.match(m.chamadas[2].texto, /Pedido do card/);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("ticket mecânico roda o Dev em médio, também na sessão retomada; o ticket seguinte volta ao esforço do card", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. Lista (Área: chat)\n2. Renomear (Área: chat) (Mecânico)\n3. Conta (Área: conta)\n` });
  await banco.consultar("update esteira_cards set esforco = 'max' where numero = $1", [card.numero]);
  await rodada(m); await rodada(m); await rodada(m);
  assert.deepEqual(m.chamadas.map((x) => [x.primeira, x.card.esforco]), [[true, "max"], [false, "medium"], [true, "max"]]);
  assert.equal((await lerCard(banco, card.numero)).esforco, "max", "o card não muda");
});

test("lotes 1, 1, 2: duas voltas, não três; a primeira faz os tickets 1 a 2 com subagentes e pula o subcard para 2", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. CSV (Lote: 1)\n2. PDF (Lote: 1)\n3. XLS (Lote: 2)\n` });
  await rodada(m);
  const um = await lerCard(banco, card.numero);
  assert.equal(um.subcard, 2);
  assert.equal(um.estado, "na-fila");
  assert.deepEqual((await tipos(banco, card.numero, "subcard")).map((e) => e.dados.subcard), [2]);
  assert.match(m.chamadas[0].texto, /Trabalhe nos tickets 1 a 2 do "## Entregas" do spec/);
  assert.match(m.chamadas[0].texto, /um subagente por ticket/);
  await rodada(m);
  assert.equal(m.chamadas.length, 2);
  assert.match(m.chamadas[1].texto, /trabalhe só no ticket 3;/);
  assert.doesNotMatch(m.chamadas[1].texto, /subagente/);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("entregas: cada lote que passa na checagem marca as entregas dele como feitas, com o commit", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { ciclo: { commitarCard: async () => ({ mudou: true }) } });
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Entregas\n\n1. CSV (Critérios: 1) (Lote: 1)\n2. PDF (Lote: 1)\n3. XLS (Lote: 2)\n` });
  m.git.cabeca = "aaaaaaa";
  await rodada(m);
  m.git.cabeca = "bbbbbbb";
  await rodada(m);
  assert.deepEqual((await tipos(banco, card.numero, "entregas")).map((e) => e.dados), [{ de: 0, ate: 2, total: 3, commit: "aaaaaaa" }, { de: 2, ate: 3, total: 3, commit: "bbbbbbb" }]);
  assert.match(m.chamadas[0].texto, /Trabalhe nos tickets 1 a 2 do "## Entregas" do spec/);
});

test("entregas: a rápida, sem Plano, é uma entrega só; a checagem que passa grava a 0 com o commit", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, { nivel: "rapida" });
  m.git.cabeca = "ccccccc";
  await rodada(m);
  assert.deepEqual((await tipos(banco, card.numero, "entregas")).map((e) => e.dados), [{ de: 0, ate: 1, total: 1, commit: "ccccccc" }]);
});

test("ticketsJuntos corta o lote: com 2, um lote de 3 vira duas voltas; com 3, uma", { skip: semBanco }, async (t) => {
  const spec = `${SPEC}\n## Tickets\n\n1. A (Lote: 1)\n2. B (Lote: 1)\n3. C (Lote: 1)\n`;
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, {}, { spec });
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).subcard, 2);
  await rodada(m);
  assert.equal(m.chamadas.length, 2);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  const m3 = montar(t, banco, { esteira: { freios: { ticketsJuntos: 3 } } });
  const c3 = await cardEm(m3, banco, {}, { spec });
  await rodada(m3);
  assert.equal(m3.chamadas.length, 1);
  assert.match(m3.chamadas[0].texto, /tickets 1 a 3/);
  assert.equal((await lerCard(banco, c3.numero)).estado, "pr-pronta");
});

test("o último lote olha o card inteiro, mesmo começando antes do último ticket", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const pedidos = [];
  const m = montar(t, banco, { detectar: (wt, o) => { pedidos.push(o); return { checagem: "node --test a.test.mjs", preparo: "" }; } });
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. A (Lote: 1)\n2. B (Lote: 2)\n3. C (Lote: 2)\n4. D (Lote: 3)\n5. E (Lote: 3)\n` });
  semLinhaDeChecagem(m);
  m.git.cabeca = "1111111";
  await rodada(m);
  await rodada(m);
  await rodada(m);
  assert.equal(m.chamadas.length, 3);
  // Começo e checagem de cada volta: o lote do meio (2 a 3) desde a verde; o último (4 a 5) desde a branch padrão.
  assert.deepEqual(pedidos, [undefined, undefined, { desde: "1111111" }, { desde: "1111111" }, undefined, undefined]);
  assert.match(m.chamadas[2].texto, /tickets 4 a 5/);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("checagem vermelha num lote: retoma a sessão e fica no mesmo lote", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("quebrou")] });
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. CSV (Lote: 1)\n2. PDF (Lote: 1)\n3. XLS (Lote: 2)\n` });
  await rodada(m);
  const falhou = await lerCard(banco, card.numero);
  assert.equal(falhou.subcard, 0);
  assert.equal(falhou.retomar, true);
  await rodada(m);
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao);
  assert.match(m.chamadas[1].texto, /^\[Painel: depois da sua última volta/);
  assert.match(m.chamadas[1].texto, /quebrou/);
  assert.equal((await lerCard(banco, card.numero)).subcard, 2);
  await rodada(m);
  assert.equal(m.chamadas.length, 3);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("lotes da mesma área seguem na mesma sessão com os tickets novos; lote só de Mecânico roda em médio", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. A (Área: chat) (Lote: 1) (Mecânico)\n2. B (Área: chat) (Lote: 1)\n3. C (Área: chat) (Lote: 2) (Mecânico)\n4. D (Área: chat) (Lote: 2) (Mecânico)\n5. E (Área: chat) (Lote: 3)\n6. F (Área: conta) (Lote: 3)\n` });
  await banco.consultar("update esteira_cards set esforco = 'max' where numero = $1", [card.numero]);
  await rodada(m); await rodada(m); await rodada(m);
  assert.equal(m.chamadas.length, 3);
  assert.deepEqual(m.chamadas.map((x) => [x.primeira, x.card.esforco]), [[true, "max"], [false, "medium"], [true, "max"]]);
  assert.match(m.chamadas[1].texto, /^\[Painel: os tickets anteriores passaram na checagem[^\n]*tickets 3 a 4 do spec, da mesma área[^\n]*\]\n3\. C \(Área: chat\)/);
  assert.match(m.chamadas[1].texto, /um subagente por ticket/);
  assert.match(m.chamadas[2].texto, /Pedido do card/, "o lote 3 mistura áreas: sessão nova");
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("sem marcas de lote, um ticket por volta como antes, mesmo com ticketsJuntos alto", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { esteira: { freios: { ticketsJuntos: 4 } } });
  const card = await cardEm(m, banco, {}, { spec: `${SPEC}\n## Tickets\n\n1. CSV.\n2. PDF.\n3. XLS.\n` });
  await rodada(m); await rodada(m); await rodada(m);
  assert.equal(m.chamadas.length, 3);
  assert.deepEqual((await tipos(banco, card.numero, "subcard")).map((e) => e.dados.subcard), [1, 2]);
  assert.ok(m.chamadas.every((x, i) => x.texto.includes(`trabalhe só no ticket ${i + 1};`)));
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("volta da vermelha cuja sessão sumiu: recomeça numa sessão nova com o pedido inteiro e a saída da checagem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("quebrou")], rodar: { dev: (o) => (o.primeira ? PADRAO.dev() : { texto: "", erro: `No conversation found with session ID: ${o.sessao}` }) } });
  const card = await cardEm(m, banco);
  await rodada(m);
  await rodada(m);
  assert.equal(m.chamadas.length, 3);
  assert.equal(m.chamadas[1].primeira, false);
  assert.match(m.chamadas[1].texto, /^\[Painel: depois da sua última volta/);
  assert.equal(m.chamadas[2].primeira, true);
  assert.notEqual(m.chamadas[2].sessao, m.chamadas[0].sessao);
  assert.match(m.chamadas[2].texto, /Pedido do card/);
  assert.match(m.chamadas[2].texto, /A checagem anterior falhou\. Saída:\nquebrou/);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("linguagem que não existe aqui: o card chega à PR sem voltar ao Dev, com o aviso ao dono e na PR", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { detectar: () => ({ semFerramenta: true, preparo: "", origem: "go", avisos: [{ lingua: "Go", ferramenta: "Go" }] }) });
  const card = await cardEm(m, banco);
  semLinhaDeChecagem(m);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.equal(m.checagens.length, 0);
  assert.equal(m.chamadas.filter((c) => c.etapa === "dev").length, 1);
  const frase = "Não consegui rodar os testes de Go: Go não está instalado aqui.";
  const avisos = (await tipos(banco, card.numero, "aviso")).filter((e) => e.dados.texto === frase);
  assert.equal(avisos.length, 1); assert.ok(!avisos[0].dados.interno, "o dono vê");
  const [dada] = await tipos(banco, card.numero, "checagem");
  assert.equal(dada.dados.semFerramenta, true); assert.equal(dada.dados.saida, frase);
  assert.ok(!falasDe(m).some((f) => /testes passaram/i.test(f)), "não diz que passou");
  assert.match(m.entregas[0].corpo, /## Checks\n\nThe Go tests were not run: Go is not installed on this machine\.\n/);
});

test("versão da linguagem que não serve e submódulo que não veio: aviso, não falha; o que rodou aparece junto", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const falta = { texto: "Não consegui baixar os submódulos deste repo: x", ingles: "This repo's submodules could not be downloaded; whatever depends on them was not checked." };
  const m = montar(t, banco, { detectar: () => ({ checagem: "go test ./...", preparo: "go mod download", origem: "go" }), checar: [{ ok: false, saida: "go: go.mod requires go >= 1.99 (running go 1.22; GOTOOLCHAIN=local)", assinatura: "a" }],
    ciclo: { estadoDe: () => ({ worktree: "/wt", escrita: true, faltas: [falta] }) } });
  const card = await cardEm(m, banco);
  semLinhaDeChecagem(m);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  const textos = (await tipos(banco, card.numero, "aviso")).map((e) => e.dados.texto);
  assert.ok(textos.includes(falta.texto)); assert.ok(textos.includes("Não consegui rodar os testes de Go: a versão de Go instalada aqui não serve para este projeto."));
  assert.match(m.entregas[0].corpo, /submodules could not be downloaded[\s\S]*the Go version on this machine does not fit this project/);
});

test("um repo só: o card começa nele sem perguntar e diz qual é; o gh que recusa volta à pergunta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const permissao = { atual: "WRITE" };
  const m = montar(t, banco, { rodar: { grill: nunca }, ciclo: { reposRecentes: async () => ["acme/loja-web"], alcancaRepo: async (slug) => ({ ...ALCANCA, slug, permissao: permissao.atual }) } });
  projetoNoBrain(m, "store", "acme/loja-web");
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null, pedido: "Button to remove an item from the cart in the store project" });
  assert.deepEqual([card.repo, card.projeto], ["acme/loja-web", "store"]);
  assert.equal(await perguntaDoRepo(banco, card.numero), undefined);
  assert.deepEqual((await tipos(banco, card.numero, "andamento")).map((e) => e.dados.texto), [LINHAS.unicoRepo("acme/loja-web")]);
  await ate(() => m.chamadas.length === 1);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
  permissao.atual = "READ";
  const semPush = await m.esteira.criarCard({ ...PEDIDO, repo: null });
  assert.equal(semPush.repo, null); assert.ok(await perguntaDoRepo(banco, semPush.numero));
});

test("instalação em inglês: o que a esteira escreve na conversa sai em inglês, e o banco guarda a pergunta como sempre", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { cliente: { idioma: "en" }, rodar: { grill: nunca }, ciclo: { reposRecentes: async () => ["acme/site", "acme/api"], alcancaRepo: async (slug) => ({ ...ALCANCA, slug }) } });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null, pedido: "Button to remove an item from the cart" });
  const p = await perguntaDoRepo(banco, card.numero);
  assert.equal(p.dados.perguntas[0].question, PERGUNTA_DO_REPO);
  // A chave em inglês (a pergunta como a pessoa a leu) também responde.
  await m.esteira.responder({ numero: card.numero, id: p.dados.id, respostas: { "Which repo is this request for?": "acme/site" } });
  assert.equal((await lerCard(banco, card.numero)).repo, "acme/site");
  await ate(() => m.chamadas.length === 1);
  const falas = m.regs.flatMap(([, c]) => c.mensagens).map((x) => [x.role, x.texto]);
  assert.deepEqual(falas.slice(1), [["assistant", "Which repo is this request for?"], ["user", "acme/site"]]);
  assert.doesNotMatch(m.chamadas[0].texto, /português|Critérios de aceite"/);
  assert.match(m.chamadas[0].texto, /## Acceptance criteria/);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("a pergunta de desfazer em inglês: \"keep\" escrito à mão mantém, e não desfaz", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { cliente: { idioma: "en" }, rodar: { dev: nunca } });
  const card = await cardEm(m, banco, { estado: "travou", sessao: randomUUID() });
  const id = `desfazer-${randomUUID()}`;
  await evento(banco, card.numero, "pergunta", { id, painel: true, perguntas: [{ question: PERGUNTA_DESFAZER, options: [{ label: MANTER }, { label: DESFAZER }] }] });
  await m.esteira.responder({ numero: card.numero, id, respostas: { [PERGUNTA_DESFAZER]: "Keep it, please" } });
  assert.match((await tipos(banco, card.numero, "volta")).at(-1).dados.itens[0], /o dono escolheu "Manter o que fiz"/);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

// Projeto do zero: nada nasce no GitHub antes de o dono escolher a opção com o nome inteiro.
function comGitHub(t, banco, jaTem = [], extra = {}) {
  const criados = [];
  const m = montar(t, banco, { rodar: { grill: nunca }, ...extra, ciclo: {
    reposRecentes: async () => ["acme/motor", "acme/site"], alcancaRepo: async (slug) => ({ ...ALCANCA, slug }), contaDoGitHub: async () => "acme",
    criarRepo: async ({ nome, conta }) => { const slug = `${conta}/${nome}`; if (jaTem.includes(slug)) return { existe: slug }; criados.push(slug); return { ok: true, slug }; }, ...extra.ciclo } });
  return { m, criados };
}
test("projeto novo: a pergunta oferece criar com o nome à vista; escolher cria uma vez e abre o grill", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const { m, criados } = comGitHub(t, banco);
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null, pedido: "Quero um projeto novo chamado loja-de-cafe, parecido com https://github.com/acme/motor" });
  assert.equal(card.repo, null, "o repo citado não é o do projeto novo");
  const p = await perguntaDoRepo(banco, card.numero), criar = "Criar o repo privado acme/loja-de-cafe";
  assert.equal(p.dados.perguntas[0].options[0].label, criar);
  await assert.rejects(m.esteira.mensagem({ numero: card.numero, texto: "sim" }), (e) => e.status === 400, "com mais de uma opção, um sim solto não diz qual");
  assert.deepEqual(criados, []);
  const responder = () => m.esteira.responder({ numero: card.numero, id: p.dados.id, respostas: { [PERGUNTA_DO_REPO]: criar } });
  const [a, b] = await Promise.allSettled([responder(), responder()]);
  assert.deepEqual([a.status, b.status].sort(), ["fulfilled", "rejected"]);
  assert.deepEqual(criados, ["acme/loja-de-cafe"]);
  await ate(() => m.chamadas.length === 1);
  assert.equal((await lerCard(banco, card.numero)).repo, "acme/loja-de-cafe");
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
});

test("repo novo: nome escrito pede o sim; nome que já existe pergunta outro; o GitHub que falha deixa a pergunta aberta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const perguntados = [];
  const { m, criados } = comGitHub(t, banco, ["acme/loja"], { avisos: { pergunta: async (_c, lista) => { perguntados.push(lista[0].question); return {}; } } });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null });
  const falar = (texto) => m.esteira.mensagem({ numero: card.numero, texto });
  const ultima = async () => (await tipos(banco, card.numero, "pergunta")).at(-1).dados.perguntas[0];
  assert.deepEqual(await falar("criar Loja"), { entregue: true });
  assert.equal((await ultima()).question, "Posso criar o repo privado acme/loja no GitHub?");
  assert.deepEqual(criados, []);
  await falar("sim");
  assert.equal((await ultima()).question, "Já existe o repo acme/loja. Uso ele ou crio outro com outro nome?");
  assert.deepEqual((await ultima()).options.map((o) => o.label), ["Criar o repo privado acme/loja-2", "acme/loja"]);
  for (const vago of ["sim", "não"]) await assert.rejects(falar(vago), (e) => e.status === 400);
  await falar("loja-nova");
  assert.equal((await ultima()).question, "Posso criar o repo privado acme/loja-nova no GitHub?");
  assert.deepEqual(criados, []);
  await falar("sim");
  assert.deepEqual(criados, ["acme/loja-nova"]);
  assert.equal(perguntados.length, 3, "cada pergunta nova vai também ao Telegram");
  await ate(() => m.chamadas.length === 1);
  await m.esteira.cancelar(card.numero); await m.esteira.ocioso();
  const { m: cai } = comGitHub(t, banco, [], { ciclo: { criarRepo: async () => ({ erro: "sem rede" }) } });
  const outro = await cai.esteira.criarCard({ ...PEDIDO, repo: null, pedido: "Projeto novo chamado x1" });
  await assert.rejects(cai.esteira.mensagem({ numero: outro.numero, texto: "Criar o repo privado acme/x1" }), (e) => e.status === 400 && e.message === "sem rede");
  assert.equal((await tipos(banco, outro.numero, "resposta")).length, 0);
});

test("comando do projeto que não vale aqui: o card trava com a frase e nada roda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { detectar: () => ({ erro: "O repo usa pnpm, que a VPS não tem." }) });
  const card = await cardEm(m, banco);
  semLinhaDeChecagem(m);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "O repo usa pnpm, que a VPS não tem.");
  assert.equal(m.checagens.length, 0);
  assert.equal(m.entregas.length, 0);
});

test("Checagem no INSTRUCOES.md do projeto vale antes do package.json do repo; o QA recebe o preparo dela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const wt = pasta(t, "est-wt-");
  writeFileSync(join(wt, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  const m = montar(t, banco, { etapas: { qa: true, review: false }, ciclo: { estadoDe: () => ({ worktree: wt, escrita: true }) } });
  const card = await cardEm(m, banco);
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: gustavocardoso/x\nChecagem: `make check`\nPreparo: `make deps`\n");
  await rodada(m);
  assert.equal(m.checagens.length, 1);
  assert.equal(m.checagens[0].checagem, "make check");
  assert.equal(m.checagens[0].preparo, "make deps");
  assert.equal(m.checagens[0].cwd, wt);
  const qa = m.chamadas.find((c) => c.etapa === "qa");
  assert.ok(qa?.texto.includes("Rode o preparo (`make deps`)"));
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.match(m.entregas[0].corpo, /`make check` passed/);
});

test("mandarNaMain: AcmeLabs dá 403 sem chamar o mandarNaPadrao; erro do mandarNaPadrao dá 409 e o card segue pr-pronta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const chamados = [];
  let resposta = { erro: "a main andou no GitHub" };
  const m = montar(t, banco, { ciclo: { mandarNaPadrao: async (o) => { chamados.push(o); return resposta; } } });
  const ub = await cardEm(m, banco, { estado: "pr-pronta", pr: PR }, { repo: "AcmeLabs/caixa-de-ferramentas", projeto: "ub" });
  await assert.rejects(m.esteira.mandarNaMain(ub.numero), (e) => e.status === 403 && e.message === "Este repo não aceita envio direto na main.");
  assert.equal(chamados.length, 0);
  const x = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await assert.rejects(m.esteira.mandarNaMain(x.numero), (e) => e.status === 409 && e.message === "a main andou no GitHub");
  assert.equal(chamados.length, 1);
  assert.equal(chamados[0].conversa, x.conversa);
  assert.deepEqual(chamados[0].cliente.esteira, { donosMain: ["gustavocardoso"], orgsBarradas: ["AcmeLabs"], qaBarrado: ["AcmeLabs/caixa-de-ferramentas"] });
  assert.equal((await lerCard(banco, x.numero)).estado, "pr-pronta");
  resposta = { main: "main", commit: "abc1234" };
  assert.equal((await m.esteira.mandarNaMain(x.numero)).estado, "feito");
  await assert.rejects(m.esteira.mandarNaMain(x.numero), (e) => e.status === 409);
  const fila = await cardEm(m, banco);
  await assert.rejects(m.esteira.mandarNaMain(fila.numero), (e) => e.status === 409);
});

test("recuperar: card fazendo volta à fila com despacho novo; o concluir que chega depois com o despacho velho é ignorado", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const { card, despacho } = await noMeio(m, banco, { estado: "fazendo" });
  const r = await m.esteira.recuperar();
  assert.deepEqual(r.fila, [card.numero]);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "na-fila");
  assert.equal(c.retomar, true);
  assert.notEqual(c.despacho, despacho);
  assert.equal(await m.esteira.concluir(card, "dev", { texto: "x\nCommit: y", textos: ["x\nCommit: y"], erro: null }, despacho), null);
  await m.esteira.ocioso();
  assert.deepEqual(await lerCard(banco, card.numero), c);
  assert.equal(m.commits.length, 0);
  assert.equal(m.checagens.length, 0);
});

test("recuperar liga retomar; o tique retoma com --resume da mesma sessão; depois de uma volta vermelha, a mesma sessão de novo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("quebrou")] });
  const { card, sessao } = await noMeio(m, banco, { estado: "fazendo" });
  await m.esteira.recuperar();
  await rodada(m);
  assert.equal(m.chamadas[0].primeira, false);
  assert.equal(m.chamadas[0].sessao, sessao);
  const depois = await lerCard(banco, card.numero);
  assert.equal(depois.retomar, true, "a vermelha liga o retomar para a volta seguinte");
  await rodada(m);
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, sessao);
  assert.match(m.chamadas[1].texto, /A checagem anterior falhou\. Saída:\nquebrou\n/);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("resposta guardada: o Parar do card que ocupa a vaga a libera, e a etapa que esperava reabre na hora, sem o tique", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: async (o) => {
    if (o.card.titulo === "Primeiro" && o.primeira) { await o.aoPergunta({ id: "qa", perguntas: [] }); await nunca(); }
    if (o.card.titulo === "Segundo") await nunca();
    PADRAO.grill(o);
  } } });
  const a = await m.esteira.criarCard({ ...PEDIDO, pedido: "Primeiro" });
  await ate(() => m.esteira.perguntaAberta(a.numero).length === 1);
  const b = await m.esteira.criarCard({ ...PEDIDO, pedido: "Segundo" });
  await ate(() => m.chamadas.length === 2);
  assert.deepEqual(await m.esteira.responder({ numero: a.numero, id: "qa", respostas: { x: "1" } }), { entregue: false, guardada: true });
  assert.equal(m.esteira.vivo(a.numero), false);
  await m.esteira.parar(b.numero);
  // >= e não ===: o Grill reaberto acaba na hora e o Produto, a quarta chamada, começa uns 50 ms depois. Num computador lento o
  // `ate` olha uma vez com duas chamadas e a seguinte já com quatro.
  await ate(() => m.chamadas.length >= 3);
  assert.equal(m.chamadas[2].card.numero, a.numero);
  assert.match(m.chamadas[2].texto, /Respostas: \{"x":"1"\}/);
  assert.equal(m.chamadas[2].primeira, false);
  assert.equal((await lerCard(banco, b.numero)).estado, "travou", "o B fica parado esperando o dono");
  await m.esteira.ocioso();
  assert.equal(m.chamadas.filter((c) => c.card.numero === a.numero && /Respostas:/.test(c.texto)).length, 1, "reaberta uma vez só");
});

test("resposta guardada: a vaga libera antes de o processo do próprio card fechar; quando ele fecha, a etapa reabre, sem o tique", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let fecharA; const aFechou = new Promise((r) => { fecharA = r; });
  const m = montar(t, banco, { claudeCode: { rodarEtapa: async (o) => {
    m.chamadas.push(o);
    const abortou = new Promise((_, rej) => o.sinal.addEventListener("abort", () => rej(Object.assign(new Error("cancelado"), { cancelado: true })), { once: true }));
    if (o.card.titulo === "Primeiro" && o.primeira) { o.aoPergunta({ id: "qa", perguntas: [] }); await abortou.catch(() => {}); await aFechou; throw Object.assign(new Error("cancelado"), { cancelado: true }); }
    return abortou;
  } } });
  const a = await m.esteira.criarCard({ ...PEDIDO, pedido: "Primeiro" });
  await ate(() => m.esteira.perguntaAberta(a.numero).length === 1);
  const b = await m.esteira.criarCard({ ...PEDIDO, pedido: "Segundo" });
  await ate(() => m.chamadas.length === 2);
  assert.deepEqual(await m.esteira.responder({ numero: a.numero, id: "qa", respostas: { x: "1" } }), { entregue: false, guardada: true });
  await m.esteira.parar(b.numero);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(m.chamadas.length, 2, "o processo do A ainda fecha: nada abre na mesma sessão");
  fecharA();
  await ate(() => m.chamadas.length >= 3);
  assert.equal(m.chamadas[2].card.numero, a.numero);
  assert.match(m.chamadas[2].texto, /Respostas: \{"x":"1"\}/);
  await m.esteira.parar(a.numero);
});

test("recuperar com o Gustavo: sem pergunta reabre com a mesma sessão; com pergunta espera a resposta; com a vaga ocupada fica como está", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  const semPergunta = await noMeio(m, banco, { estado: "grill", etapa: "grill" });
  const comPergunta = await noMeio(m, banco, { estado: "grill", etapa: "grill" });
  await evento(banco, comPergunta.card.numero, "pergunta", { id: "q1", perguntas: [] });
  const r = await m.esteira.recuperar();
  assert.deepEqual(r.reabertos, [semPergunta.card.numero]);
  assert.deepEqual(r.esperando, [comPergunta.card.numero]);
  await ate(() => m.chamadas.length === 1);
  assert.equal(m.chamadas[0].card.numero, semPergunta.card.numero);
  assert.equal(m.chamadas[0].primeira, false);
  assert.equal(m.chamadas[0].sessao, semPergunta.sessao);
  const esperando = await lerCard(banco, comPergunta.card.numero);
  assert.equal(esperando.estado, "grill");
  assert.notEqual(esperando.despacho, comPergunta.despacho);
  assert.equal(m.esteira.vivo(comPergunta.card.numero), false);

  // Vaga com o Gustavo ocupada (a reaberta está trabalhando): o terceiro não reabre e não muda de estado.
  const ocupada = await noMeio(m, banco, { estado: "grill", etapa: "grill" });
  const r2 = await m.esteira.recuperar();
  assert.deepEqual(r2.parados, [ocupada.card.numero]);
  assert.equal(m.chamadas.length, 1);
  assert.equal((await lerCard(banco, ocupada.card.numero)).estado, "grill");
  // Com a vaga ocupada, o tique não reabre; liberada, o preso reabre na hora (sem esperar o tique) com --resume da mesma sessão.
  await m.esteira.tique();
  assert.equal(m.chamadas.length, 1);
  await m.esteira.cancelar(semPergunta.card.numero);
  await ate(() => m.chamadas.length === 2);
  assert.equal(m.chamadas[1].card.numero, ocupada.card.numero);
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, ocupada.sessao);
  await m.esteira.cancelar(ocupada.card.numero);
  await m.esteira.ocioso();
  await m.esteira.tique();
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 2, "com a vaga livre, o card com pergunta aberta segue esperando a resposta");
});

test("refactor: o Dev abre sem checagem prévia (a suíte inteira não roda antes); a checagem é só a da volta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco, { tipo: "refactor" });
  await rodada(m);
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["dev"]);
  assert.equal(m.checagens.length, 1, "só a checagem da volta do Dev");
  assert.deepEqual(await tipos(banco, card.numero, "checagem-base"), []);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("tique olha o deploy dos cards que entraram na main; sem o leitor, nada muda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const OID = "d".repeat(40);
  const dito = [];
  const deploy = { situacao: async (c) => { assert.equal(c, OID); return { fase: "no-ar", quando: new Date("2026-12-13T17:05:00Z") }; }, repo: async () => "gustavocardoso/x" };
  const m = montar(t, banco, { deploy, avisos: { dizer: async (x) => { dito.push(x); return { enviado: true }; }, depois: async () => ({ enviado: false }) } });
  const card = await cardEm(m, banco, { estado: "feito", pr: PR });
  await evento(banco, card.numero, "entrou", { commit: OID, repo: card.repo, por: "pr" });
  await m.esteira.tique();
  assert.equal((await tipos(banco, card.numero, "no-ar")).length, 1);
  assert.deepEqual(dito, ["Está no ar: " + card.titulo]);
  const sem = montar(t, banco);
  await sem.esteira.tique();
});

test("entrou: merge no GitHub guarda o commit do merge; gh fora guarda commit nulo; PR fechada não grava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const estados = { "pr/1": "mergeada", "pr/2": "mergeada", "pr/3": "fechada" };
  const OID = "b".repeat(40);
  const m = montar(t, banco, { ciclo: { estadoDaPR: async (pr) => estados[pr], mergeDaPR: async (pr) => (pr === "pr/1" ? { commit: OID } : null) } });
  const cards = [];
  for (const pr of Object.keys(estados)) cards.push(await cardEm(m, banco, { estado: "pr-pronta", pr }));
  await m.esteira.vigiarFechadas(Date.now());
  const [um, dois, tres] = await Promise.all(cards.map((c) => tipos(banco, c.numero, "entrou")));
  assert.equal(um.length, 1); assert.deepEqual(um[0].dados, { commit: OID, repo: cards[0].repo, por: "pr" });
  assert.deepEqual(dois[0].dados, { commit: null, repo: cards[1].repo, por: "pr" });
  assert.deepEqual((await tipos(banco, cards[1].numero, "andamento")).map((e) => e.dados.texto), ["Entrou na main."]);
  assert.equal(tres.length, 0);
  // O vigia não repete: o card já saiu de pr-pronta.
  await m.esteira.vigiarFechadas(Date.now() + 10 * 60_000);
  assert.equal((await tipos(banco, cards[0].numero, "entrou")).length, 1);
});

test("entrou: mandar na main guarda o commit inteiro; sem ele, commit nulo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const INTEIRO = "c".repeat(40);
  let resposta = { main: "main", commit: "ccccccc", commitInteiro: INTEIRO };
  const m = montar(t, banco, { ciclo: { mandarNaPadrao: async () => resposta } });
  const x = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await m.esteira.mandarNaMain(x.numero);
  assert.deepEqual((await tipos(banco, x.numero, "entrou")).map((e) => e.dados), [{ commit: INTEIRO, repo: x.repo, por: "main" }]);
  resposta = { main: "main", commit: "abc1234" };
  const y = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await m.esteira.mandarNaMain(y.numero);
  assert.deepEqual((await tipos(banco, y.numero, "entrou")).map((e) => e.dados), [{ commit: null, repo: y.repo, por: "main" }]);
});

test("vigiarFechadas: mergeada vira feito (limpa 8 dias depois), fechada vira cancelado, null não muda; 2 tiques em 5 min perguntam uma vez", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const perguntas = [];
  const estados = { "pr/1": "mergeada", "pr/2": "fechada", "pr/3": null, "pr/4": "aberta" };
  const m = montar(t, banco, { ciclo: { estadoDaPR: async (pr) => { perguntas.push(pr); return estados[pr]; } } });
  const cards = [];
  for (const pr of Object.keys(estados)) cards.push(await cardEm(m, banco, { estado: "pr-pronta", pr }));
  const agora = Date.now();
  await m.esteira.vigiarFechadas(agora);
  const [mergeada, fechada, nula, aberta] = await Promise.all(cards.map((c) => lerCard(banco, c.numero)));
  assert.equal(mergeada.estado, "feito");
  assert.equal(mergeada.motivo, "merge no GitHub");
  assert.equal(mergeada.fim.getTime(), agora);
  assert.equal(fechada.estado, "cancelado");
  assert.equal(fechada.motivo, "PR fechada no GitHub");
  assert.equal(nula.estado, "pr-pronta");
  assert.equal(aberta.estado, "pr-pronta");
  const vencidos = (await vencidosParaLimpar(banco, new Date(agora + 8 * 86_400_000))).map((c) => c.numero);
  assert.ok(vencidos.includes(mergeada.numero));
  assert.ok(!(await vencidosParaLimpar(banco, new Date(agora + 6 * 86_400_000))).some((c) => c.numero === mergeada.numero));
  await m.esteira.tique(agora + 60_000);
  await m.esteira.tique(agora + 120_000);
  assert.equal(perguntas.filter((p) => p === "pr/4").length, 1);
  await m.esteira.tique(agora + 6 * 60_000);
  assert.equal(perguntas.filter((p) => p === "pr/4").length, 2);
  await m.esteira.ocioso();
});

test("--resume sem a sessão (No conversation found): a etapa recomeça do zero com sessão nova, uma vez, e deixa um aviso", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { dev: (o) => (o.primeira ? PADRAO.dev() : { texto: "", erro: `No conversation found with session ID: ${o.sessao}` }) } });
  const sessao = randomUUID();
  const card = await cardEm(m, banco, { retomar: true, sessao });
  await rodada(m);
  assert.equal(m.chamadas.length, 2);
  assert.equal(m.chamadas[0].primeira, false);
  assert.equal(m.chamadas[0].sessao, sessao);
  assert.equal(m.chamadas[1].primeira, true);
  assert.notEqual(m.chamadas[1].sessao, sessao);
  assert.match(m.chamadas[1].texto, /^\/implement\n/);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.sessao, m.chamadas[1].sessao);
  assert.equal(c.estado, "pr-pronta");
  assert.ok((await tipos(banco, card.numero, "aviso")).some((e) => /recomeçou do zero/.test(e.dados.texto)));

  // De novo sem a sessão na segunda: não entra em laço, trava com o erro.
  const sempre = montar(t, banco, { rodar: { dev: (o) => ({ texto: "", erro: `No conversation found with session ID: ${o.sessao}` }) } });
  const outro = await cardEm(sempre, banco, { retomar: true, sessao: randomUUID() });
  await rodada(sempre);
  assert.equal(sempre.chamadas.length, 2);
  assert.equal((await lerCard(banco, outro.numero)).estado, "travou");
});

test("tique retoma a etapa do card: produto parado no limite reabre produto com a mesma sessão, nunca dev", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const sessao = randomUUID();
  const card = await cardEm(m, banco, { etapa: "produto", retomar: true, sessao, motivo: "limite da conta pessoal" });
  writeFileSync(join(pastaDeTrabalho(m.raiz, card.numero), "decisoes.md"), `# Decisões\n\n${MARCADOR()}\n`);
  await rodada(m);
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["produto"]);
  assert.equal(m.chamadas[0].primeira, false);
  assert.equal(m.chamadas[0].sessao, sessao);
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
});

test("processo encerrado que ainda não fechou: a resposta fica guardada, o tique não abre outra rodada até ele fechar, e fechado o grill retoma com ela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let fechar;
  const fechou = new Promise((r) => { fechar = r; });
  // `durante` envolve o rodarEtapa: segura a volta dele como um processo que demora a morrer depois do abort.
  const m = montar(t, banco, {
    durante: async (fn) => { try { return await fn(); } catch (e) { if (e?.cancelado) await fechou; throw e; } },
    rodar: { grill: async (o) => { if (o.primeira) { await o.aoPergunta({ id: "q1", perguntas: [] }); await nunca(); } PADRAO.grill(o); } },
  });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.esteira.perguntaAberta(card.numero).length === 1);
  m.timers[0].fn();
  assert.equal(m.esteira.vivo(card.numero), false);
  // Responder uma pergunta aberta nunca é recusado: a resposta fica gravada e espera o processo fechar.
  assert.deepEqual(await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { x: 1 } }), { entregue: false, guardada: true });
  assert.equal((await tipos(banco, card.numero, "resposta")).length, 1);
  await m.esteira.tique();
  assert.equal(m.chamadas.length, 1, "nada roda enquanto o processo não fecha");
  // Fechou: o tique seguinte retoma a mesma sessão, com a resposta.
  fechar();
  await m.esteira.ocioso();
  await m.esteira.tique();
  // ">= 2": o grill retomado conclui e o Produto já abre; com a máquina ocupada, os dois cabem entre duas leituras do `ate`.
  await ate(() => m.chamadas.length >= 2);
  assert.equal(m.chamadas[1].etapa, "grill");
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao);
  assert.match(m.chamadas[1].texto, /Respostas: \{"x":1\}/);
  await m.esteira.ocioso();
});

// --- Task 13, rodada de correção 1 ---
test("limite sem voltaEm: retomarEm vira a janela cheia do limites.json ou daqui a 30 min; o tique seguinte não roda o card", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const semHora = () => { throw Object.assign(new Error("limite"), { limite: { tipo: "five_hour", voltaEm: null } }); };
  // Sem registro da conta: 30 min.
  const m = montar(t, banco, { rodar: { dev: semHora } });
  const card = await cardEm(m, banco);
  const antes = Date.now();
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "na-fila");
  assert.ok(c.retomarEm.getTime() >= antes + 30 * 60_000 && c.retomarEm.getTime() <= Date.now() + 30 * 60_000);
  await rodada(m);
  assert.equal(m.chamadas.length, 1, "o tique seguinte não roda o card");
  await m.esteira.tique(c.retomarEm.getTime() + 1000);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 2, "depois do retomarEm, roda");

  // Com a janela cheia gravada pelo CLI no limites.json: o renovaEm dela.
  const uso = {};
  const renova = Date.now() + 2 * 3_600_000;
  const comJanela = montar(t, banco, { uso, rodar: { dev: () => { uso.pessoal = { janelas: { cincoHoras: { uso: 1, renovaEm: renova }, seteDias: { uso: 0.3, renovaEm: Date.now() + 5 * 86_400_000 } } }; semHora(); } } });
  const outro = await cardEm(comJanela, banco);
  await rodada(comJanela);
  assert.equal((await lerCard(banco, outro.numero)).retomarEm.getTime(), renova);
});

test("mandarNaMain: se o card saiu de pr-pronta no meio, não grava o evento main", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let numero;
  const m = montar(t, banco, { ciclo: { mandarNaPadrao: async () => { await mudar(banco, numero, { estado: "cancelado" }); return { main: "main", commit: "abc" }; } } });
  const card = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  numero = card.numero;
  assert.equal((await m.esteira.mandarNaMain(card.numero)).estado, "cancelado");
  assert.equal((await tipos(banco, card.numero, "main")).length, 0);
});

test("checagem vermelha sem diff e depois verde sem diff: segue para a PR, não trava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("quebrou")], ciclo: { commitarCard: async () => ({ mudou: false }) } });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.equal((await lerCard(banco, card.numero)).semProgresso, 1);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "pr-pronta");
  assert.equal(m.entregas.length, 1);
});

test("falha que a main também tem segue como verde; falha só do card volta de Dev", { skip: semBanco }, async (t) => {
  const velha = { rodarNaBase: async () => ({ ok: false, saida: "not ok 1 - velho", assinatura: "b" }) };
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("not ok 1 - velho")], base: velha });
  const card = await cardEm(m, banco);
  await rodada(m);
  assert.equal((await tipos(banco, card.numero, "volta")).length, 0, "sem volta");
  const ev = await tipos(banco, card.numero, "checagem");
  assert.equal(ev[0].dados.ok, true);
  assert.deepEqual(ev[0].dados.base, { falhas: ["velho"] });
  assert.ok((await tipos(banco, card.numero, "aviso")).some((e) => e.dados.texto === "Os testes que falharam já falham na main; segui."));
  const banco2 = await bancoDeTeste(t, { migrado: true });
  const m2 = montar(t, banco2, { checar: [vermelha("not ok 1 - novo")], base: velha });
  const card2 = await cardEm(m2, banco2);
  await rodada(m2);
  assert.equal((await tipos(banco2, card2.numero, "volta")).length, 1);
  assert.equal((await lerCard(banco2, card2.numero)).volta, 1);
});

test("teste que falha às vezes: roda de novo sozinho; passou, o card segue sem volta e sem olhar a main; falhou de novo, volta ao Dev", { skip: semBanco }, async (t) => {
  const caiu = { ok: false, saida: "ℹ fail 1", linhasDeFalha: "test at /srv/wt/ops/b.test.mjs:9:1\n✖ pisca (4ms)\nℹ fail 1", assinatura: "f" };
  const detectar = () => ({ checagem: "node --test ops/a.test.mjs ops/b.test.mjs", preparo: "npm ci" });
  for (const passa of [true, false]) {
    const banco = await bancoDeTeste(t, { migrado: true });
    let naBase = 0;
    const m = montar(t, banco, { checar: [caiu, passa ? { ok: true, saida: "✔ pisca (3ms)\nℹ pass 1\nℹ fail 0", assinatura: "" } : caiu], base: { rodarNaBase: async () => { naBase++; return null; } }, detectar });
    const card = await cardEm(m, banco);
    semLinhaDeChecagem(m);
    await rodada(m);
    assert.equal(m.checagens[1].checagem, 'node --test --test-name-pattern="^pisca$" ops/b.test.mjs');
    assert.equal(m.checagens[1].preparo, null, "as dependências já estão lá");
    const ev = (await tipos(banco, card.numero, "checagem"))[0].dados;
    assert.equal(ev.ok, passa);
    assert.deepEqual(ev.instaveis, passa ? ["pisca"] : undefined);
    assert.equal(naBase, passa ? 0 : 1);
    assert.equal((await tipos(banco, card.numero, "volta")).length, passa ? 0 : 1);
    assert.equal((await tipos(banco, card.numero, "aviso")).some((e) => e.dados.interno === true && /Teste que falha às vezes: pisca$/.test(e.dados.texto)), passa);
  }
});

test("falha num node --test: a base recebe só os arquivos que falharam e compara pelas linhas de falha da saída inteira", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const pedidos = [];
  const base = { rodarNaBase: async (o) => { pedidos.push(o); return { ok: false, saida: "", linhasDeFalha: "test at ops/b.test.mjs:1:1\n✖ velho (1ms)" }; } };
  const falha = { ok: false, saida: "ℹ fail 1", linhasDeFalha: "test at /srv/wt/ops/b.test.mjs:9:1\n✖ velho (4ms)\nℹ fail 1", assinatura: "f" };
  const m = montar(t, banco, { checar: [falha], base, detectar: () => ({ checagem: "node --test ops/a.test.mjs ops/b.test.mjs", preparo: "npm ci" }) });
  const card = await cardEm(m, banco);
  semLinhaDeChecagem(m);
  await rodada(m);
  assert.deepEqual(pedidos.map((o) => o.arquivos), [["ops/b.test.mjs"]]);
  const ev = await tipos(banco, card.numero, "checagem");
  assert.equal(ev[0].dados.ok, true);
  assert.deepEqual(ev[0].dados.base, { falhas: ["velho"] });
});

test("card do brain nunca roda a base", { skip: semBanco }, async (t) => {
  let chamou = 0;
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("not ok 1 - velho")], base: { rodarNaBase: async () => { chamou++; return { ok: false, saida: "not ok 1 - velho" }; } } });
  const card = await cardEm(m, banco, {}, { repo: "gustavocardoso/gustavo-brain" });
  await rodada(m);
  assert.equal(chamou, 0);
  assert.equal((await tipos(banco, card.numero, "volta")).length, 1);
});
