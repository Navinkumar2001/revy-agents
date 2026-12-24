// Do pedido ao plano aprovado: Grill, Produto, Design, as perguntas do dono e a escolha do repo.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepararPasta } from "../claude-code/contas.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarCard as novoCard, lerCard, listarCards, mudar } from "./cards.mjs";
import { faltaASkill, JA_RESPONDIDA, OUTRO_CARD, PERGUNTA_DO_REPO, PRAZO_DA_PERGUNTA, skillExiste, skillsQueFaltam } from "./esteira.mjs";
import { PASTA_SKILLS_DO_MOTOR } from "./skills-do-motor.mjs";
import { LI } from "./voz.mjs";
import { lerComandos, limpar, pastaDeTrabalho } from "./pasta.mjs";
import { SKILLS, MARCADOR, SPEC, PEDIDO, ALCANCA, DO_DONO, nunca, pasta, skill, ate, PADRAO, PR, montar, cardEm, rodada, tipos, projetoNoBrain, perguntaDoRepo, grillCom, comTela, TUDO, falsoGitHub, naPR, fim, espera, travado } from "../testes/esteira-inteira.mjs";

test("criarCard com repo: nasce em grill sem projeto, o gh confere o repo e o grill abre a skill grilling sem a linha das instruções", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: "acme/app" });
  assert.equal(card.estado, "grill");
  assert.equal(card.etapa, "grill");
  assert.equal(card.repo, "acme/app");
  assert.equal(card.projeto, null);
  assert.equal(card.modelo, "claude-code");
  assert.equal(card.esforco, "high");
  assert.equal(card.titulo, "Botão de exportar");
  assert.equal(card.conta, "pessoal");
  await ate(() => m.chamadas.length === 1);
  const [c] = m.chamadas;
  assert.equal(c.etapa, "grill");
  assert.match(c.texto, /^\/grilling\n|Abra a skill grilling/);
  assert.doesNotMatch(c.texto, /Instruções do projeto no brain/);
  assert.equal(c.primeira, true);
  assert.equal(c.sessao, card.sessao);
  assert.equal(c.card.numero, card.numero);
  assert.match(c.extraDirs[0].replace(/\\/g, "/"), new RegExp(`estado/esteira/${card.numero}$`));
  assert.deepEqual(m.alcances, ["acme/app"]);
  assert.deepEqual(m.regs[0], ["gustavo", { id: card.conversa, agente: "dev", titulo: "Botão de exportar", mensagens: [{ role: "user", texto: PEDIDO.pedido }] }]);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "cancelado");
});

test("criarCard: o card guarda o nome que o gh dá ao repo e o projeto que o cita no brain; o grill recebe o caminho do INSTRUCOES.md", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  projetoNoBrain(m, "app", "acme/app");
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: " ACME/App " });
  assert.equal(card.repo, "acme/app");
  assert.equal(card.projeto, "app");
  assert.deepEqual(m.alcances, ["ACME/App"]);
  await ate(() => m.chamadas.length === 1);
  assert.ok(m.chamadas[0].texto.includes(`Instruções do projeto no brain: ${join(m.raiz, "Projects", "app", "INSTRUCOES.md")}. Leia antes de começar.`));
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("criarCard: dois projetos citam o repo: usa o primeiro e deixa o aviso", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  projetoNoBrain(m, "app", "acme/app");
  projetoNoBrain(m, "zeta", "acme/app");
  const card = await m.esteira.criarCard(PEDIDO);
  assert.equal(card.projeto, "app");
  assert.deepEqual((await tipos(banco, card.numero, "aviso")).map((e) => e.dados.texto), ["O repo acme/app casa com mais de um projeto (app, zeta); usei app."]);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("criarCard: o gh recusa o repo (sem push, arquivado, fora de alcance): 400 sem card nem conversa; o brain nem consulta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [alcanca, frase] of [
    [{ ...ALCANCA, permissao: "READ" }, "O GitHub do servidor não pode empurrar para acme/app (permissão: READ)."],
    [{ ...ALCANCA, arquivado: true }, "O repo acme/app está arquivado no GitHub: não sai PR."],
    [{ erro: "HTTP 404" }, "O gh da VPS não alcança acme/app. Sem isso não sai PR."],
  ]) {
    const m = montar(t, banco, { alcanca });
    await assert.rejects(m.esteira.criarCard(PEDIDO), (e) => e.status === 400 && e.message === frase);
    assert.deepEqual(await listarCards(banco), []);
    assert.deepEqual(m.regs, []);
  }
  const m = montar(t, banco, { alcanca: { erro: "HTTP 404" }, rodar: { grill: nunca } });
  const brain = await m.esteira.criarCard({ ...PEDIDO, repo: "gustavocardoso/gustavo-brain" });
  assert.equal(brain.repo, "gustavocardoso/gustavo-brain");
  assert.deepEqual(m.alcances, []);
  await m.esteira.cancelar(brain.numero);
  await m.esteira.ocioso();
});

test("criarCard: slug hostil no corpo dá 400 sem chamar o gh; caminho de arquivo e slug hostil no pedido não viram repo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  for (const repo of ["-x/y", "a/../b", "a/b --upload-pack=y", "git@evil:x/y", "site/publico/conversa.js", "acme", 7, {}]) {
    await assert.rejects(m.esteira.criarCard({ ...PEDIDO, repo }), (e) => e.status === 400 && e.message === "Escreva o repo como dono/nome.", String(repo));
  }
  assert.deepEqual(await listarCards(banco), []);
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null, pedido: "Muda site/publico/conversa.js e ops/esteira; veja git@evil:x/y --upload-pack=z, https://github.com/-x/y e https://github.com/a/.." });
  assert.equal(card.repo, null);
  assert.deepEqual(m.alcances, []);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 0);
});

test("criarCard sem repo no corpo: a URL do GitHub no pedido escolhe o repo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: undefined, pedido: "Corrija o bug em https://github.com/acme/app/issues/3" });
  assert.equal(card.repo, "acme/app");
  assert.deepEqual(m.alcances, ["acme/app"]);
  await ate(() => m.chamadas.length === 1);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("criarCard sem repo: o card nasce sem repo, sem grill e sem despacho, com a pergunta do repo e os repos usados de opção", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  for (const repo of ["acme/app", "acme/site"]) await novoCard(banco, { agente: "dev", pessoa: "gustavo", repo, titulo: repo, pedido: repo, conversa: randomUUID() });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null });
  assert.equal(card.repo, null);
  assert.equal(card.projeto, null);
  assert.equal(card.despacho, null);
  assert.equal(card.estado, "grill");
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 0);
  assert.equal(m.esteira.vivo(card.numero), false);
  const p = await perguntaDoRepo(banco, card.numero);
  assert.match(p.dados.id, /^repo-[0-9a-f-]{36}$/);
  assert.deepEqual(p.dados, { id: p.dados.id, painel: true, perguntas: [{ header: "Repo", question: PERGUNTA_DO_REPO, options: [{ label: "acme/site" }, { label: "acme/app" }], multiSelect: false }] });
  await m.esteira.cancelar(card.numero);
  // Dois repos no pedido: os dois entram nas opções, sem repetir o que já estava.
  const dois = await m.esteira.criarCard({ ...PEDIDO, repo: "", pedido: "Leva de https://github.com/acme/app para acme/novo" });
  assert.equal(dois.repo, null);
  assert.deepEqual((await perguntaDoRepo(banco, dois.numero)).dados.perguntas[0].options, [{ label: "acme/site" }, { label: "acme/app" }, { label: "acme/novo" }]);
  assert.deepEqual(m.alcances, []);
});

test("responder a pergunta do repo: inválido e sem push dão 400 sem gravar nada; a URL válida escolhe o repo e abre o grill uma vez", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const alcanca = { ...ALCANCA, permissao: "READ" };
  const m = montar(t, banco, { alcanca, rodar: { grill: nunca } });
  projetoNoBrain(m, "app", "acme/app");
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null });
  const { dados: { id } } = await perguntaDoRepo(banco, card.numero);
  const responder = (respostas) => m.esteira.responder({ numero: card.numero, id, respostas });
  for (const texto of ["a/../b", "-x/y", "git@evil:x/y", "https://gitlab.com/acme/app", ""]) {
    await assert.rejects(responder({ Outro: texto }), (e) => e.status === 400 && /^Não achei esse repo/.test(e.message), texto);
  }
  assert.deepEqual(m.alcances, []);
  await assert.rejects(responder({ [PERGUNTA_DO_REPO]: "acme/app" }), (e) => e.status === 400 && e.message === "O GitHub do servidor não pode empurrar para acme/app (permissão: READ).");
  assert.equal((await tipos(banco, card.numero, "resposta")).length, 0);
  assert.equal((await lerCard(banco, card.numero)).repo, null);
  assert.equal(m.esteira.vivo(card.numero), false);
  alcanca.permissao = "WRITE";
  assert.deepEqual(await responder({ [PERGUNTA_DO_REPO]: "https://github.com/acme/app" }), { entregue: true, reaberta: true });
  await ate(() => m.chamadas.length === 1);
  const depois = await lerCard(banco, card.numero);
  assert.equal(depois.repo, "acme/app");
  assert.equal(depois.projeto, "app");
  assert.equal(depois.estado, "grill");
  assert.equal(m.chamadas[0].etapa, "grill");
  assert.equal(m.chamadas[0].card.numero, card.numero);
  assert.equal(m.chamadas[0].primeira, true);
  assert.ok(m.chamadas[0].texto.includes(join(m.raiz, "Projects", "app", "INSTRUCOES.md")));
  assert.deepEqual((await tipos(banco, card.numero, "resposta")).map((e) => e.dados), [{ id, respostas: { [PERGUNTA_DO_REPO]: "https://github.com/acme/app" } }]);
  await assert.rejects(responder({ [PERGUNTA_DO_REPO]: "acme/app" }), (e) => e.status === 409);
  await assert.rejects(m.esteira.responder({ numero: card.numero, id: "repo-nao-existe", respostas: { [PERGUNTA_DO_REPO]: "acme/app" } }), (e) => e.status === 400 && e.message === "Essa pergunta não existe neste card.");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 1, "o grill rodou uma vez");
});

test("pergunta do repo: oferece os repos do GitHub e aceita só o nome, pelo formulário ou pelo campo da conversa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const recentes = ["acme/motor", "acme/site", "outra/site"];
  const m = montar(t, banco, { rodar: { grill: nunca }, ciclo: { reposRecentes: async () => recentes, alcancaRepo: async (slug) => ({ ...ALCANCA, slug }) } });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null });
  const p = await perguntaDoRepo(banco, card.numero);
  assert.deepEqual(p.dados.perguntas[0].options, recentes.map((label) => ({ label })));
  const formulario = (texto) => m.esteira.responder({ numero: card.numero, id: p.dados.id, respostas: { [PERGUNTA_DO_REPO]: texto } });
  await assert.rejects(formulario("nao-existe"), (e) => e.status === 400 && /^Não achei esse repo/.test(e.message));
  await assert.rejects(formulario("site"), (e) => e.status === 400 && /acme\/site, outra\/site/.test(e.message));
  // Pelo campo da conversa: o que não é repo volta como erro e não fica guardado em silêncio.
  await assert.rejects(m.esteira.mensagem({ numero: card.numero, texto: "oi continua" }), (e) => e.status === 400);
  assert.equal((await tipos(banco, card.numero, "mensagem")).length, 0);
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: " Motor " }), { entregue: true, reaberta: true });
  await ate(() => m.chamadas.length === 1);
  assert.equal((await lerCard(banco, card.numero)).repo, "acme/motor");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("mensagem para card cancelado ou já limpo: 409 dizendo o que fazer, sem gravar nada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  for (const [campos, frase] of [[{ estado: "cancelado" }, /foi cancelado/], [{ estado: "feito", limpoEm: new Date() }, /terminou há mais de uma semana/]]) {
    const card = await cardEm(m, banco, campos);
    await assert.rejects(m.esteira.mensagem({ numero: card.numero, texto: "oi" }), (e) => e.status === 409 && frase.test(e.message));
    assert.equal((await tipos(banco, card.numero, "mensagem")).length, 0);
  }
  assert.equal(m.regs.length, 0);
});

test("anexos do pedido e da mensagem: copiados para a pasta do card, citados no pedido da etapa e na conversa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  const foto = join(m.raiz, "recebido-2026-12-13-foto.png"), outra = join(m.raiz, "recebido-2026-12-13-outra.png");
  writeFileSync(foto, "a"); writeFileSync(outra, "b");
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null, anexos: [foto] });
  assert.deepEqual(m.regs[0][1].mensagens[0].anexos, [{ nome: "recebido-2026-12-13-foto.png" }]);
  await m.esteira.mensagem({ numero: card.numero, texto: "acme/app", anexos: [outra] });
  await ate(() => m.chamadas.length === 1);
  for (const nome of ["recebido-2026-12-13-foto.png", "recebido-2026-12-13-outra.png"]) {
    const copia = join(m.raiz, "estado", "esteira", String(card.numero), "anexos", nome);
    assert.ok(existsSync(copia), nome);
    assert.ok(m.chamadas[0].texto.includes(copia), nome);
  }
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("a pergunta respondida e a resposta viram falas da conversa, sem a marca de recomendada; o anexo vai com a resposta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let recebida;
  const m = montar(t, banco, { rodar: { grill: async (o) => { recebida = await o.aoPergunta({ id: "q1", perguntas: [{ question: "Q1?" }, { question: "Q2?" }] }); PADRAO.grill(o); } } });
  const foto = join(m.raiz, "recebido-2026-12-13-foto.png"); writeFileSync(foto, "a");
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(async () => (await tipos(banco, card.numero, "pergunta")).length === 1);
  const antes = m.regs.length;
  await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Q1?": "A (Recommended)", "Q2?": "B" }, anexos: [foto] });
  assert.deepEqual(m.regs.slice(antes, antes + 4).map(([, c]) => { const { quando, ...fala } = c.mensagens[0]; return fala; }), [
    { role: "assistant", texto: "Q1?" }, { role: "user", texto: "A" },
    { role: "assistant", texto: "Q2?" }, { role: "user", texto: "B", anexos: [{ nome: "recebido-2026-12-13-foto.png" }] },
  ]);
  await m.esteira.ocioso();
  assert.equal(recebida.answers["Q1?"], "A (Recommended)", "o agente recebe o rótulo dele, inteiro");
  assert.ok(recebida.answers["Q2?"].includes(join(m.raiz, "estado", "esteira", String(card.numero), "anexos", "recebido-2026-12-13-foto.png")));
});

test("responder a pergunta do repo com o banco caindo ao gravar o repo: a resposta sai do registro e a pergunta segue aberta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let cair = true;
  const espiao = { consultar: async (sql, v) => {
    if (cair && /set repo = \$2/.test(sql)) throw new Error("conexão caiu");
    return banco.consultar(sql, v);
  } };
  const m = montar(t, espiao, { rodar: { grill: nunca } });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null });
  const { dados: { id } } = await perguntaDoRepo(banco, card.numero);
  const responder = () => m.esteira.responder({ numero: card.numero, id, respostas: { [PERGUNTA_DO_REPO]: "acme/app" } });
  await assert.rejects(responder(), /conexão caiu/);
  assert.equal((await tipos(banco, card.numero, "resposta")).length, 0);
  const parado = await lerCard(banco, card.numero);
  assert.equal(parado.repo, null);
  assert.equal(parado.estado, "grill");
  assert.equal(m.esteira.vivo(card.numero), false);
  cair = false;
  assert.deepEqual(await responder(), { entregue: true, reaberta: true });
  await ate(() => m.chamadas.length === 1);
  assert.equal((await lerCard(banco, card.numero)).repo, "acme/app");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("responder a pergunta do repo com outro card trabalhando com o dono: o repo fica gravado e o Grill entra quando o outro pergunta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let perguntar;
  const vez = new Promise((r) => { perguntar = r; });
  const m = montar(t, banco, { rodar: { grill: async (o) => {
    if (o.card.titulo === "Primeiro") { await vez; await o.aoPergunta({ id: "q1", perguntas: [] }); }
    await nunca();
  } } });
  const a = await m.esteira.criarCard({ ...PEDIDO, pedido: "Primeiro" });
  await ate(() => m.chamadas.length === 1);
  const b = await m.esteira.criarCard({ ...PEDIDO, repo: null, pedido: "Segundo" });
  const { dados: { id } } = await perguntaDoRepo(banco, b.numero);
  const responder = () => m.esteira.responder({ numero: b.numero, id, respostas: { [PERGUNTA_DO_REPO]: "acme/app" } });
  assert.deepEqual(await responder(), { entregue: false, guardada: true });
  assert.equal((await tipos(banco, b.numero, "resposta")).length, 1);
  assert.equal((await lerCard(banco, b.numero)).repo, "acme/app");
  assert.equal(m.esteira.vivo(b.numero), false);
  assert.equal((await tipos(banco, b.numero, "andamento")).find((e) => e.dados.chave === `li-${id}`)?.dados.texto, LI.atrasDe("Primeiro"));
  // O outro ainda trabalha: o tique não entra, e a mesma resposta de novo não duplica.
  await m.esteira.tique();
  assert.equal(m.esteira.vivo(b.numero), false);
  await assert.rejects(responder(), (e) => e.status === 409);
  // O outro para numa pergunta: a vaga cede na hora, sem esperar o tique.
  perguntar();
  await ate(() => m.chamadas.length === 2);
  assert.equal(m.chamadas[1].card.numero, b.numero);
  assert.ok(m.chamadas[0].sinal.aborted, "a primeira cedeu a vaga");
  assert.equal((await tipos(banco, a.numero, "pergunta")).length, 1, "a pergunta do outro fica gravada para a resposta reabrir");
  await m.esteira.cancelar(b.numero);
  await m.esteira.ocioso();
});

test("card sem repo: recuperar, tique e vigiarPRs o pulam, o iniciar recusa; cancelado, o limpar de 8 dias depois não lança", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const gh = falsoGitHub();
  const m = montar(t, banco, { github: gh });
  const card = await m.esteira.criarCard({ ...PEDIDO, repo: null });
  const feito = await m.esteira.recuperar();
  assert.deepEqual(feito, { fila: [], esperando: [], reabertos: [], parados: [] });
  await rodada(m);
  assert.equal(m.chamadas.length, 0);
  await assert.rejects(m.esteira.iniciar(await lerCard(banco, card.numero), "grill"), (e) => e.status === 409 && e.message === "Escolha o repo do card antes.");
  assert.equal(m.esteira.vivo(card.numero), false);
  const naPR = await novoCard(banco, { agente: "dev", pessoa: "gustavo", titulo: "sem repo", pedido: "x", conversa: randomUUID() });
  await mudar(banco, naPR.numero, { estado: "pr-pronta", pr: PR });
  await m.esteira.vigiarPRs(Date.now());
  assert.deepEqual(gh.chamadas, []);
  assert.deepEqual(m.alcances, []);
  assert.deepEqual(await tipos(banco, naPR.numero, "aviso"), []);
  assert.equal((await m.esteira.cancelar(card.numero)).estado, "cancelado");
  const r = await limpar(m.raiz, banco, new Date(Date.now() + 8 * 86_400_000), { sincronizar: async () => ({ status: "feito" }) });
  assert.equal(r.apagados, 1);
  assert.equal((await tipos(banco, card.numero, "limpo")).length, 1);
  assert.deepEqual(await tipos(banco, card.numero, "erro"), []);
});

test("grill grava o marcador: o card passa por produto e para em spec-para-aprovar, com decisoes.md e spec.md publicados", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  projetoNoBrain(m, "x", "acme/app");
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  const fim = await lerCard(banco, card.numero);
  assert.equal(fim.estado, "spec-para-aprovar");
  assert.equal(fim.tipo, "feature");
  assert.equal(fim.tamanho, "medio");
  assert.equal(fim.tela, false);
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["grill", "produto"]);
  assert.match(m.chamadas[1].texto, /^\/to-spec\n|Abra a skill to-spec/);
  assert.equal(m.chamadas[1].primeira, true);
  assert.notEqual(m.chamadas[1].sessao, m.chamadas[0].sessao);
  const publicados = m.syncs.flatMap((s) => s.apenas);
  const base = `Projects/x/esteira/${card.numero}-`;
  assert.ok(publicados.some((p) => p.startsWith(base) && p.endsWith("/decisoes.md")));
  assert.ok(publicados.some((p) => p.startsWith(base) && p.endsWith("/spec.md")));
  assert.ok(!publicados.includes("Projects/x/INSTRUCOES.md"), "o marcador não grava comandos no brain");
  assert.ok(m.regs.some(([, c]) => c.mensagens[0].role === "assistant" && c.mensagens[0].texto === "fim grill"));
  assert.equal((await tipos(banco, card.numero, "concluida")).length, 2);
});
const RAPIDA = "É uma tarefa rápida. Já vou fazer: Botão de exportar. Se não for isso, me fala.";

test("grill rápido: entra na fila do Dev sem aprovação, com a fala no lugar dela, e o Dev roda uma vez; sem QA", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { etapas: TUDO, rodar: { grill: grillCom({ nivel: "rapida", tela: true }) } });
  projetoNoBrain(m, "x", "acme/app");
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  const fila = await lerCard(banco, card.numero);
  assert.deepEqual([fila.estado, fila.etapa, fila.nivel, fila.tamanho, fila.retomar], ["na-fila", "dev", "rapida", "medio", false]);
  assert.ok(m.syncs.flatMap((s) => s.apenas).some((p) => p.endsWith("/spec.md")), "o spec vai para o brain como nos outros");
  assert.deepEqual(m.regs.flatMap(([, c]) => c.mensagens).filter((x) => x.texto === RAPIDA).length, 1);
  await rodada(m); await rodada(m);
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["grill", "dev", "review"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
  assert.match(m.entregas[0].corpo, /QA was not run/);
});

test("grill normal ou sem nível: grava o nível e segue para o Produto como sempre", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [nivel, grava] of [[undefined, "normal"], ["normal", "normal"], ["cuidadosa", "cuidadosa"]]) {
    const m = montar(t, banco, { rodar: { grill: grillCom({ nivel }) } });
    const card = await m.esteira.criarCard(PEDIDO);
    await m.esteira.ocioso();
    const c = await lerCard(banco, card.numero);
    assert.deepEqual([c.estado, c.nivel, m.chamadas.map((x) => x.etapa)], ["spec-para-aprovar", grava, ["grill", "produto"]]);
  }
});

test("o motivo do nível: o Grill diz no marcador e fica no evento, com segredo tapado; com o nível do dono, ou sem motivo, nada", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [marcador, doDono, espera] of [
    [{ nivel: "cuidadosa", porque: "Mexe no login" }, null, "Mexe no login"],
    [{ nivel: "cuidadosa", porque: "Usa ghp_abcdefghijklmnopqrstuvwxyz0123456789AB" }, null, "•••"],
    [{ nivel: "normal" }, null, null], [{ nivel: "normal", porque: "Tela nova" }, "cuidadosa", null],
  ]) {
    let numero;
    const m = montar(t, banco, { rodar: { grill: async (o) => { numero = o.card.numero; if (doDono) await mudar(banco, numero, { nivel: doDono }); return grillCom(marcador)(o); } } });
    await m.esteira.criarCard(PEDIDO); await m.esteira.ocioso();
    const l = (await tipos(banco, numero, "nivel")).map((e) => e.dados);
    assert.deepEqual(l, espera ? [{ de: null, para: marcador.nivel, por: "grill", motivo: espera }] : [], JSON.stringify(marcador));
  }
});

test("painel reiniciado com o grill rápido fechando: ou o card já está na fila, ou o grill reabre; o Dev roda uma vez", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  // O brain preso segura o concluir depois da escrita: é o painel que morre ali.
  const preso = nunca();
  let publicou = 0;
  const velho = montar(t, banco, { rodar: { grill: grillCom({ nivel: "rapida" }) }, sincronizar: () => { publicou++; return preso; } });
  projetoNoBrain(velho, "x", "acme/app");
  const card = await velho.esteira.criarCard(PEDIDO);
  await ate(() => publicou === 1);
  const novo = montar(t, banco);
  writeFileSync(join(pastaDeTrabalho(novo.raiz, card.numero), "spec.md"), SPEC);
  await novo.esteira.recuperar();
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  await rodada(novo); await rodada(novo);
  assert.deepEqual(novo.chamadas.map((c) => c.etapa), ["dev"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("grill rápido: cancelado antes de fechar não entra na fila; o nível que o dono escolheu no meio vale sobre o do grill", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const [trocar, estado, etapas] of [
    [{ estado: "cancelado", despacho: null }, "cancelado", ["grill"]],
    [{ nivel: "normal" }, "spec-para-aprovar", ["grill", "produto"]],
  ]) {
    // A troca entra entre a leitura do card pelo fim do grill e a escrita dele: quando ele grava a última fala.
    let numero;
    const m = montar(t, banco, {
      rodar: { grill: (o) => { numero = o.card.numero; return grillCom({ nivel: "rapida" })(o); } },
      conversas: { registrar: async (p, c) => { if (c.mensagens[0].texto === "fim grill") await mudar(banco, numero, trocar); return { id: c.id }; } },
    });
    await m.esteira.criarCard(PEDIDO);
    await m.esteira.ocioso();
    const c = await lerCard(banco, numero);
    assert.deepEqual([c.estado, m.chamadas.map((x) => x.etapa)], [estado, etapas]);
  }
});

// O grill não propõe nem grava comando: o marcador antigo, com checagem e preparo, é lido e esses campos são ignorados.
test("grill com o marcador antigo (com checagem): nada é gravado em Projects/ e o pedido não fala em checagem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const antigo = `# Decisões\n\n${MARCADOR({ checagem: "pnpm test", preparo: "pnpm i" })}\n`;
  const m = montar(t, banco, { rodar: { grill: (o) => writeFileSync(join(o.extraDirs[0], "decisoes.md"), antigo) } });
  mkdirSync(join(m.raiz, "Projects", "x"), { recursive: true });
  const instrucoes = join(m.raiz, "Projects", "x", "INSTRUCOES.md");
  writeFileSync(instrucoes, "# x\n\nRepo: acme/app\nChecagem: `make check`\nPreparo: `make deps`\n");
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
  assert.doesNotMatch(m.chamadas[0].texto, /checagem|Primeiro card deste repo/);
  assert.equal(readFileSync(instrucoes, "utf8"), "# x\n\nRepo: acme/app\nChecagem: `make check`\nPreparo: `make deps`\n");
  assert.deepEqual(lerComandos(m.raiz, "x"), { checagem: "make check", preparo: "make deps" });
  assert.ok(!m.syncs.flatMap((s) => s.apenas).includes("Projects/x/INSTRUCOES.md"));
});

test("pergunta: o evento é gravado; a mesma resposta duas vezes dá 409 e, com o processo encerrado, não reabre", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let recebida;
  const m = montar(t, banco, { rodar: { grill: async (o) => { recebida = await o.aoPergunta({ id: "q1", perguntas: [{ question: "Q?" }] }); PADRAO.grill(o); } } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(async () => (await tipos(banco, card.numero, "pergunta")).length === 1);
  assert.deepEqual((await tipos(banco, card.numero, "pergunta"))[0].dados, { id: "q1", perguntas: [{ question: "Q?" }] });
  assert.ok(m.passos.some(([c, e]) => c === card.conversa && e.tipo === "pergunta" && e.id === "q1"));
  assert.equal(m.timers[0].ms, PRAZO_DA_PERGUNTA);
  assert.deepEqual(await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Q?": "A" } }), { entregue: true });
  assert.equal(m.timers[0].vivo, false);
  await assert.rejects(m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Q?": "B" } }), (e) => e.status === 409 && e.message === JA_RESPONDIDA);
  await m.esteira.ocioso();
  assert.deepEqual(recebida, { answers: { "Q?": "A" } });
  const antes = m.chamadas.length;
  await assert.rejects(m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Q?": "C" } }), (e) => e.status === 409 && e.message === JA_RESPONDIDA);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, antes);
  await assert.rejects(m.esteira.responder({ numero: card.numero, respostas: {} }), (e) => e.status === 400);
  assert.equal((await tipos(banco, card.numero, "resposta")).length, 1);
});

test("duas respostas ao mesmo tempo: uma entra, a outra dá 409, com o processo vivo e com ele encerrado", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const recebidas = [];
  const m = montar(t, banco, { rodar: { grill: async (o) => {
    if (o.primeira) { recebidas.push(await o.aoPergunta({ id: "q1", perguntas: [] })); recebidas.push(await o.aoPergunta({ id: "q2", perguntas: [] })); await nunca(); }
    PADRAO.grill(o);
  } } });
  const card = await m.esteira.criarCard(PEDIDO);
  const responder = (id, r) => m.esteira.responder({ numero: card.numero, id, respostas: { r } });
  // Vivo: as duas chegam juntas e só a primeira resolve a pergunta.
  await ate(() => m.esteira.perguntaAberta(card.numero).includes("q1"));
  const vivo = await Promise.allSettled([responder("q1", "a"), responder("q1", "b")]);
  assert.deepEqual(vivo.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(vivo.find((r) => r.status === "rejected").reason.message, JA_RESPONDIDA);
  assert.equal(vivo.find((r) => r.status === "rejected").reason.status, 409);
  // Encerrado pelo prazo: as duas chegam juntas e a etapa reabre uma vez só.
  await ate(() => m.esteira.perguntaAberta(card.numero).includes("q2"));
  m.timers.find((x) => x.vivo).fn();
  await ate(async () => (await tipos(banco, card.numero, "pergunta-expirou")).length === 1);
  const morto = await Promise.allSettled([responder("q2", "c"), responder("q2", "d")]);
  assert.deepEqual(morto.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(morto.find((r) => r.status === "rejected").reason.message, JA_RESPONDIDA);
  await m.esteira.ocioso();
  assert.equal(recebidas.length, 2);
  assert.equal(recebidas.filter(Boolean).length, 1, "a q2 expirou: o processo antigo recebe null");
  assert.equal(m.chamadas.filter((c) => c.etapa === "grill").length, 2, "uma reabertura");
  assert.equal((await tipos(banco, card.numero, "resposta")).length, 2);
});

test("pergunta expirada: o processo é abortado, o card não muda e a resposta reabre com --resume e o texto Respostas:", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: async (o) => { if (o.primeira) { await o.aoPergunta({ id: "q1", perguntas: [] }); await nunca(); } PADRAO.grill(o); } } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.esteira.perguntaAberta(card.numero).length === 1);
  m.timers[0].fn();
  assert.equal(m.esteira.vivo(card.numero), false);
  assert.ok(m.chamadas[0].sinal.aborted);
  await m.esteira.ocioso();
  const parado = await lerCard(banco, card.numero);
  assert.equal(parado.estado, "grill");
  assert.equal(parado.motivo, null);
  assert.deepEqual((await tipos(banco, card.numero, "pergunta-expirou")).map((e) => e.dados), [{ id: "q1" }]);
  const r = await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Q?": "sim" } });
  assert.equal(r.reaberta, true);
  await m.esteira.ocioso();
  const [, reaberta] = m.chamadas;
  assert.equal(reaberta.etapa, "grill");
  assert.equal(reaberta.primeira, false);
  assert.equal(reaberta.sessao, m.chamadas[0].sessao);
  assert.ok(reaberta.texto.startsWith("Respostas:"));
  assert.match(reaberta.texto, /"Q\?":"sim"/);
});

// Revisão final, M1: a resposta que reabre a etapa só vale se o card ainda é do despacho que ela leu.
test("resposta que reabre: outro despacho pegou o card no meio, a etapa não revive", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let roubar = null;
  const espiao = { consultar: async (sql, v) => {
    if (roubar && /update esteira_cards set despacho = \$2, sessao = /.test(sql)) { const n = roubar; roubar = null; await mudar(banco, n, { despacho: randomUUID() }); }
    return banco.consultar(sql, v);
  } };
  const m = montar(t, espiao, { rodar: { grill: async (o) => { if (o.primeira) { await o.aoPergunta({ id: "q1", perguntas: [] }); await nunca(); } PADRAO.grill(o); } } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.esteira.perguntaAberta(card.numero).length === 1);
  m.timers[0].fn();
  await m.esteira.ocioso();
  roubar = card.numero;
  const r = await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { "Q?": "sim" } });
  await m.esteira.ocioso();
  assert.equal(roubar, null, "o gancho rodou");
  assert.notEqual(r.reaberta, true);
  assert.equal(m.chamadas.length, 1);
});

test("concluir com um despacho velho não muda o card", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  const antes = await lerCard(banco, card.numero);
  assert.equal(await m.esteira.concluir(antes, "grill", { texto: "x", textos: ["x"], erro: null }, "despacho-velho"), null);
  await m.esteira.ocioso();
  assert.deepEqual(await lerCard(banco, card.numero), antes);
  assert.equal(m.chamadas.length, 2);
});

test("duas etapas com o Gustavo: 409 sem card nem conversa enquanto a outra trabalha; entra quando a outra pergunta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let perguntar;
  const vez = new Promise((r) => { perguntar = r; });
  const m = montar(t, banco, { rodar: { grill: async (o) => {
    if (o.card.titulo === "Primeiro") { await vez; await o.aoPergunta({ id: "qa", perguntas: [] }); }
    await nunca();
  } } });
  const a = await m.esteira.criarCard({ ...PEDIDO, pedido: "Primeiro" });
  await ate(() => m.chamadas.length === 1);
  await assert.rejects(m.esteira.criarCard({ ...PEDIDO, pedido: "Segundo" }), (e) => e.status === 409 && e.message === OUTRO_CARD);
  assert.equal((await listarCards(banco)).length, 1);
  assert.equal(m.regs.length, 1);
  perguntar();
  await ate(() => m.esteira.perguntaAberta(a.numero).length === 1);
  const b = await m.esteira.criarCard({ ...PEDIDO, pedido: "Segundo" });
  assert.ok(m.chamadas[0].sinal.aborted, "a primeira foi encerrada");
  await ate(() => m.chamadas.length === 2);
  assert.equal(m.chamadas[1].card.numero, b.numero);
  assert.equal(m.esteira.vivo(a.numero), false);
  assert.equal(m.esteira.vivo(b.numero), true);
  await m.esteira.cancelar(b.numero);
  await m.esteira.ocioso();
  const pa = await lerCard(banco, a.numero);
  assert.equal(pa.estado, "grill", "preempção não muda o card");
  assert.equal(pa.motivo, null);
});

test("segundoPlanoVivo: só etapa sem o dono ou processo de card ainda fechando; etapa com o dono não conta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  // `durante` segura o umProcesso depois do rodarEtapa voltar: é o processo `claude` que ainda não fechou.
  let soltar;
  const fechou = new Promise((r) => { soltar = r; });
  let segurar = false;
  const m = montar(t, banco, { rodar: { dev: nunca, grill: nunca }, durante: async (fn) => { try { return await fn(); } finally { if (segurar) await fechou; } } });
  assert.equal(m.esteira.segundoPlanoVivo(), false, "nada rodando");
  // etapa com o dono (grill): ele está olhando, não é segundo plano
  const g = await m.esteira.criarCard({ ...PEDIDO, pedido: "Com o dono" });
  await ate(() => m.chamadas.length === 1);
  assert.equal(m.esteira.vivo(g.numero), true);
  assert.equal(m.esteira.segundoPlanoVivo(), false);
  await m.esteira.cancelar(g.numero);
  await m.esteira.ocioso();
  // etapa sem o dono (dev)
  segurar = true;
  const card = await cardEm(m, banco);
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 2);
  assert.equal(m.esteira.segundoPlanoVivo(), true);
  // encerrada: sai de `vivas` na hora, mas o processo ainda fecha
  await m.esteira.cancelar(card.numero);
  assert.equal(m.esteira.vivo(card.numero), false);
  assert.equal(m.esteira.segundoPlanoVivo(), true, "processo do card ainda fechando");
  soltar();
  await m.esteira.ocioso();
  assert.equal(m.esteira.segundoPlanoVivo(), false);
});

test("skills: a de abertura faltando trava o card; outra faltando vira aviso; plugin instalado e conta ligada valem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const sem = montar(t, banco, { skills: SKILLS.filter((s) => s !== "grilling") });
  const travado = await sem.esteira.criarCard(PEDIDO);
  await sem.esteira.ocioso();
  const c = await lerCard(banco, travado.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, faltaASkill("grilling"));
  assert.equal(sem.chamadas.length, 0);

  const aviso = montar(t, banco, { skills: SKILLS.filter((s) => s !== "domain-modeling"), rodar: { grill: nunca } });
  const comAviso = await aviso.esteira.criarCard(PEDIDO);
  await ate(() => aviso.chamadas.length === 1);
  assert.ok((await tipos(banco, comAviso.numero, "aviso")).some((e) => /domain-modeling/.test(e.dados.texto)));
  await aviso.esteira.cancelar(comAviso.numero);
  await aviso.esteira.ocioso();

  const plugin = montar(t, banco, { skills: SKILLS.filter((s) => s !== "grilling"), rodar: { grill: nunca } });
  const instalado = join(plugin.home, ".claude", "plugins", "cache", "mp", "1.0");
  skill(join(instalado, "skills"), "grilling");
  mkdirSync(join(plugin.home, ".claude", "plugins"), { recursive: true });
  writeFileSync(join(plugin.home, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "mp@x": [{ scope: "user", installPath: instalado }] } }));
  const porPlugin = await plugin.esteira.criarCard(PEDIDO);
  await ate(() => plugin.chamadas.length === 1);
  await plugin.esteira.cancelar(porPlugin.numero);
  await plugin.esteira.ocioso();

  const conta = montar(t, banco, { contas: { padrao: "pessoal", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] }, rodar: { grill: nunca } });
  prepararPasta("trabalho", conta.home);
  assert.equal(skillExiste("grilling", { conta: "trabalho", home: conta.home }), true);
  const naConta = await conta.esteira.criarCard({ ...PEDIDO, conta: "trabalho", modelo: "claude-code", esforco: "max" });
  assert.equal(naConta.conta, "trabalho");
  assert.equal(naConta.modelo, "claude-code");
  assert.equal((await lerCard(banco, naConta.numero)).esforco, "max");
  await ate(() => conta.chamadas.length === 1);
  await conta.esteira.cancelar(naConta.numero);
  await conta.esteira.ocioso();
});

test("instalação nova, sem skill na conta: a etapa roda com as skills do motor num plugin da pasta do card", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { skills: ["domain-modeling"], skillsDoMotor: PASTA_SKILLS_DO_MOTOR, rodar: { grill: nunca } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.chamadas.length === 1);
  const plugin = join(m.raiz, "estado", "esteira", String(card.numero), "skills-do-motor");
  assert.deepEqual(m.chamadas[0].pluginDirs, [plugin]);
  // domain-modeling está na conta: só as outras duas vêm do motor.
  assert.deepEqual(readdirSync(join(plugin, "skills")).sort(), ["grilling", "research-skills-matt"]);
  assert.deepEqual(await tipos(banco, card.numero, "aviso"), [], "nada falta");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  // DeepSeek (Claude Code com o OpenCode) numa instalação nova: nada na pasta do OpenCode nem na conta; as três vêm do motor,
  // pelo mesmo --plugin-dir, e a etapa não trava nem avisa.
  const ds = montar(t, banco, { skills: [], skillsDoMotor: PASTA_SKILLS_DO_MOTOR, rodar: { grill: nunca }, env: { OPENCODE_API_KEY: "oc" } });
  const doDs = await ds.esteira.criarCard({ ...PEDIDO, modelo: "claude-code-deepseek" });
  await ate(() => ds.chamadas.length === 1);
  assert.equal(ds.chamadas[0].card.modelo, "claude-code-deepseek");
  const pluginDs = join(ds.raiz, "estado", "esteira", String(doDs.numero), "skills-do-motor");
  assert.deepEqual(ds.chamadas[0].pluginDirs, [pluginDs]);
  assert.deepEqual(readdirSync(join(pluginDs, "skills")).sort(), ["domain-modeling", "grilling", "research-skills-matt"]);
  assert.deepEqual(await tipos(banco, doDs.numero, "aviso"), []);
  assert.equal((await lerCard(banco, doDs.numero)).estado, "grill");
  await ds.esteira.cancelar(doDs.numero);
  await ds.esteira.ocioso();
  // Com tudo na conta (a VPS do dono), a etapa roda como antes: sem plugin do motor.
  const dono = montar(t, banco, { skillsDoMotor: PASTA_SKILLS_DO_MOTOR, rodar: { grill: nunca } });
  const doDono = await dono.esteira.criarCard(PEDIDO);
  await ate(() => dono.chamadas.length === 1);
  assert.equal(dono.chamadas[0].pluginDirs, undefined);
  await dono.esteira.cancelar(doDono.numero);
  await dono.esteira.ocioso();
});

test("skills embutidas (run, security-review) nunca são procuradas", () => {
  const procuradas = [];
  const existe = (n) => { procuradas.push(n); return true; };
  for (const etapa of ["grill", "produto", "design", "dev", "qa", "review"]) skillsQueFaltam(etapa, { conta: "pessoal", home: tmpdir(), existe });
  assert.ok(procuradas.includes("verification-before-completion"));
  assert.ok(!procuradas.includes("run"));
  assert.ok(!procuradas.includes("security-review"));
});

test("conta e modelo: sem conta no pedido, o card nasce no padrão do registro e no Claude Code; modelo ou esforço fora da lista dá 400", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { contas: { padrao: "trabalho", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] }, rodar: { grill: nunca }, env: { OPENCODE_API_KEY: "oc" } });
  prepararPasta("trabalho", m.home);
  for (const modelo of ["gpt", "Sonnet", "sonnet", "opus", "opencode-go/deepseek-v4.1-flash", "", 7]) {
    await assert.rejects(m.esteira.criarCard({ ...PEDIDO, modelo }), (e) => e.status === 400 && e.message === "Modelo inválido.", String(modelo));
  }
  for (const esforco of ["off", "", "máximo"]) {
    await assert.rejects(m.esteira.criarCard({ ...PEDIDO, modelo: "claude-code", esforco }), (e) => e.status === 400 && e.message === "Esforço indisponível para esse modelo.", esforco);
  }
  assert.deepEqual(await listarCards(banco), []);
  assert.deepEqual(m.alcances, []);
  const card = await m.esteira.criarCard(PEDIDO);
  assert.equal(card.conta, "trabalho");
  assert.deepEqual([card.modelo, card.esforco], ["claude-code", "high"]);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("versão do Claude no pedido: fica gravada no card com a conta, e as perguntas seguem no Sonnet", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { contas: { padrao: "trabalho", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] }, rodar: { grill: nunca } });
  prepararPasta("trabalho", m.home);
  await assert.rejects(m.esteira.criarCard({ ...PEDIDO, modelo: "claude-code:gpt-5" }), (e) => e.status === 400 && e.message === "Modelo inválido.");
  const card = await m.esteira.criarCard({ ...PEDIDO, modelo: "claude-code:haiku" });
  const gravado = await lerCard(banco, card.numero);
  assert.deepEqual([gravado.modelo, gravado.esforco, gravado.conta], ["claude-code:haiku", "high", "trabalho"]);
  await ate(() => m.chamadas.length === 1);
  assert.equal(m.chamadas[0].card.modelo, "sonnet");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("Claude Code (DeepSeek): o card nasce sem conta e com o esforço escolhido; sem a chave do OpenCode, 400 e nenhum card", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const sem = montar(t, banco, { contas: { padrao: "trabalho", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] }, rodar: { grill: nunca }, env: {} });
  await assert.rejects(sem.esteira.criarCard({ ...PEDIDO, modelo: "claude-code-deepseek" }), (e) => e.status === 400 && e.message === "Este modelo precisa da OPENCODE_API_KEY no .env da VPS.");
  assert.deepEqual(await listarCards(banco), []);
  const m = montar(t, banco, { contas: { padrao: "trabalho", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] }, rodar: { grill: nunca }, env: { OPENCODE_API_KEY: "oc" } });
  prepararPasta("trabalho", m.home);
  const card = await m.esteira.criarCard({ ...PEDIDO, modelo: "claude-code-deepseek", esforco: "max", conta: "trabalho" });
  assert.deepEqual([card.modelo, card.esforco, card.conta], ["claude-code-deepseek", "max", null]);
  assert.deepEqual((await tipos(banco, card.numero, "aviso")).map((e) => e.dados.texto), [], "sem aviso de conta");
  await ate(() => m.chamadas.length === 1);
  assert.equal(m.chamadas[0].card.modelo, "claude-code-deepseek");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("Claude Code (DeepSeek): as skills são conferidas na pasta do OpenCode, a mesma da etapa; plugin só da pessoal não conta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const env = { OPENCODE_API_KEY: "oc" };
  const pluginEm = (home, pasta) => {
    const instalado = join(home, pasta, "plugins", "cache", "mp", "1.0");
    skill(join(instalado, "skills"), "grilling");
    writeFileSync(join(home, pasta, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "mp@x": [{ scope: "user", installPath: instalado }] } }));
  };
  // grilling só num plugin da pessoal: o Claude Code acha, o DeepSeek (outra pasta) não, e trava antes de rodar.
  const so = montar(t, banco, { skills: SKILLS.filter((s) => s !== "grilling"), rodar: { grill: nunca }, env });
  pluginEm(so.home, ".claude");
  const travado = await so.esteira.criarCard({ ...PEDIDO, modelo: "claude-code-deepseek" });
  await ate(async () => so.chamadas.length > 0 || (await lerCard(banco, travado.numero)).estado === "travou");
  const rodou = so.chamadas.length;
  if (rodou) { await so.esteira.cancelar(travado.numero); await so.esteira.ocioso(); }
  assert.equal(rodou, 0, "o DeepSeek não pode rodar sem a skill na pasta dele");
  const lido = await lerCard(banco, travado.numero);
  assert.equal(lido.estado, "travou");
  assert.equal(lido.motivo, faltaASkill("grilling"));
  const naConta = await so.esteira.criarCard({ ...PEDIDO, modelo: "claude-code" });
  await ate(() => so.chamadas.length === 1);
  await so.esteira.cancelar(naConta.numero);
  await so.esteira.ocioso();
  // O plugin na pasta do OpenCode vale para o DeepSeek.
  const oc = montar(t, banco, { skills: SKILLS.filter((s) => s !== "grilling"), rodar: { grill: nunca }, env });
  pluginEm(oc.home, ".claude-opencode");
  const roda = await oc.esteira.criarCard({ ...PEDIDO, modelo: "claude-code-deepseek" });
  await ate(() => oc.chamadas.length === 1);
  await oc.esteira.cancelar(roda.numero);
  await oc.esteira.ocioso();
  // As skills da pessoal chegam pela pasta preparada (o link de skills que o prepararPastaDoOpencode cria).
  const pessoal = montar(t, banco, { rodar: { grill: nunca }, env });
  assert.equal(existsSync(join(pessoal.home, ".claude-opencode", "skills")), false);
  const comSkills = await pessoal.esteira.criarCard({ ...PEDIDO, modelo: "claude-code-deepseek" });
  await ate(() => pessoal.chamadas.length === 1);
  assert.equal(existsSync(join(pessoal.home, ".claude-opencode", "skills", "grilling", "SKILL.md")), true);
  await pessoal.esteira.cancelar(comSkills.numero);
  await pessoal.esteira.ocioso();
});

test("Claude Code (DeepSeek) no limite: volta à fila sem citar a conta nem esperar a janela da assinatura", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const agora = Date.now();
  const uso = { pessoal: { janelas: { cincoHoras: { uso: 1, renovaEm: agora + 3 * 86_400_000 }, seteDias: { uso: 1, renovaEm: agora + 3 * 86_400_000 } }, lidoEm: agora } };
  const m = montar(t, banco, { uso, env: { OPENCODE_API_KEY: "oc" }, agora: () => agora, rodar: { grill: () => { throw Object.assign(new Error("limite"), { limite: { tipo: "five_hour" } }); } } });
  const c = await m.esteira.criarCard({ ...PEDIDO, modelo: "claude-code-deepseek" });
  await m.esteira.ocioso();
  const lido = await lerCard(banco, c.numero);
  assert.equal(lido.estado, "na-fila");
  assert.equal(lido.motivo, "limite do OpenCode");
  assert.equal(lido.retomarEm.getTime(), agora + 30 * 60_000);
});

test("Claude Code (DeepSeek): a conta pessoal no limite não segura o card, que não usa a assinatura", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const agora = Date.now();
  const m = montar(t, banco, { uso: { pessoal: { janelas: { cincoHoras: { uso: 1, renovaEm: agora + 3_600_000 }, seteDias: { uso: 0.4, renovaEm: agora + 86_400_000 } }, lidoEm: agora } } });
  const card = await cardEm(m, banco, { modelo: "claude-code-deepseek", conta: null });
  await m.esteira.tique(agora);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 1);
  assert.notEqual((await lerCard(banco, card.numero)).motivo, "limite da conta pessoal");
});

test("falhas do rodarEtapa: silêncio trava com a mensagem; limite volta à fila com retomarEm", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const silencio = montar(t, banco, { rodar: { grill: () => { throw new Error("o Claude Code ficou 30 min sem responder"); } } });
  const a = await silencio.esteira.criarCard(PEDIDO);
  await silencio.esteira.ocioso();
  const ta = await lerCard(banco, a.numero);
  assert.equal(ta.estado, "travou");
  assert.equal(ta.motivo, "o Claude Code ficou 30 min sem responder");

  const voltaEm = Date.now() + 3_600_000;
  const limite = montar(t, banco, { rodar: { grill: () => { throw Object.assign(new Error("limite"), { limite: { tipo: "five_hour", voltaEm } }); } } });
  const b = await limite.esteira.criarCard(PEDIDO);
  await limite.esteira.ocioso();
  const tb = await lerCard(banco, b.numero);
  assert.equal(tb.estado, "na-fila");
  assert.equal(tb.retomarEm.getTime(), voltaEm);
  assert.match(tb.motivo, /^limite da conta pessoal/);
  assert.equal(tb.volta, 0);
});

test("falhas do rodarEtapa: a frase do painel (login, chave) vira o motivo como está; outro erro leva o prefixo de sempre", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const frase = "O login da conta trabalho expirou. Entre de novo na conta trabalho em Meu perfil › Contas do Claude.";
  const doPainel = montar(t, banco, { rodar: { grill: () => ({ erro: frase, fraseDoPainel: true }) } });
  const a = await doPainel.esteira.criarCard(PEDIDO);
  await doPainel.esteira.ocioso();
  assert.deepEqual(await lerCard(banco, a.numero).then((c) => [c.estado, c.motivo]), ["travou", frase]);

  const cru = montar(t, banco, { rodar: { grill: () => ({ erro: "Tool crashed" }) } });
  const b = await cru.esteira.criarCard(PEDIDO);
  await cru.esteira.ocioso();
  assert.deepEqual(await lerCard(banco, b.numero).then((c) => [c.estado, c.motivo]), ["travou", "O Claude terminou com erro: Tool crashed"]);
});

test("mensagem: com a etapa viva entra no turno (agora interrompe antes); com o card parado fica para a próxima etapa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const feitos = [];
  const m = montar(t, banco, { rodar: { grill: async (o) => {
    o.aoControle({ enviar: (x) => { feitos.push(["enviar", x]); return true; }, interromper: () => feitos.push(["interromper"]) });
    await nunca();
  } } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.chamadas.length === 1);
  assert.equal((await m.esteira.mensagem({ numero: card.numero, texto: "use CSV" })).entregue, true);
  await m.esteira.mensagem({ numero: card.numero, texto: "pare e veja isso", agora: true });
  assert.deepEqual(feitos.map(([x]) => x), ["enviar", "interromper", "enviar"]);
  assert.match(feitos[0][1], /^use CSV\n\n\[Painel: o dono escreveu enquanto você trabalha/);
  assert.match(feitos[2][1], /^pare e veja isso\n\n\[Painel: o dono te interrompeu/);
  feitos.length = 0;
  assert.deepEqual(await m.esteira.passarNaFrente(card.numero), { entregue: true });
  assert.deepEqual(feitos.map(([x]) => x), ["interromper", "enviar"]);
  assert.match(feitos[1][1], /^\[Painel: o dono te interrompeu/);
  assert.ok(m.regs.some(([, c]) => c.mensagens[0].role === "user" && c.mensagens[0].texto === "use CSV"));
  // A resposta a quem interrompeu entra na conversa na hora, e só ela: o turno cortado acaba antes dela.
  for (const e of [{ tipo: "turno", texto: "" }, { tipo: "pensamento", texto: "hm" }, { tipo: "texto", texto: "Parei. Vou trocar para CSV." }, { tipo: "texto", texto: "Agora leio o resto." }]) m.chamadas[0].aoEvento(e);
  await ate(() => m.regs.some(([, c]) => c.mensagens[0].role === "assistant"));
  assert.deepEqual(m.regs.filter(([, c]) => c.mensagens[0].role === "assistant").map(([, c]) => c.mensagens[0].texto).filter((x) => /Parei|Agora leio/.test(x)), ["Parei. Vou trocar para CSV."]);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  assert.deepEqual(await m.esteira.passarNaFrente(card.numero), { entregue: false }, "sem etapa viva, nada a interromper");
  const parado = await cardEm(m, banco, { estado: "travou" });
  assert.deepEqual(await m.esteira.mensagem({ numero: parado.numero, texto: "guardada" }), { entregue: false, respondendo: true });
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, parado.numero)).estado, "travou", "card travado: a mensagem é respondida e não retoma");
  assert.deepEqual((await tipos(banco, parado.numero, "mensagem")).map((e) => e.dados.texto), ["guardada"]);
});

test("mensagem no meio do Dev: o texto pede a resposta direta à pergunta e leva ticket, etapa e o contexto que o Claude Code contou", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const enviados = [];
  const m = montar(t, banco, { rodar: { dev: async (o) => {
    o.aoControle({ enviar: (x) => { enviados.push(x); return true; }, interromper: () => {} });
    if (o.card.titulo === "Com contexto") o.aoEvento({ tipo: "modelo", fase: "fim", id: "modelo-1", entrada: 2_000, cacheLido: 120_000, cacheEscrito: 1_500 });
    else o.aoEvento({ tipo: "modelo", fase: "fim", id: "modelo-1" });
    await nunca();
  } } });
  const spec = `${SPEC}\n## Tickets\n\n1. A.\n2. B.\n3. C.\n`;
  const card = await cardEm(m, banco, { subcard: 1, titulo: "Com contexto" }, { spec });
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 1);
  await m.esteira.mensagem({ numero: card.numero, texto: "quantas entregas faltam?" });
  assert.match(enviados[0], /^quantas entregas faltam\?\n\n\[Painel: o dono escreveu enquanto você trabalha\. [^\]]*Se ele fez uma pergunta, responda primeiro a ela, direto/);
  assert.match(enviados[0], /\n\[Estado agora, escrito pelo servidor: ticket 2 de 3 do spec \(1 já passou na checagem\); etapa Dev; contexto desta sessão: 124 mil tokens \(compacta sozinha em 400 mil\)\./);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  // Sem número de contexto (o DeepSeek manda o uso zerado), a linha sai sem ele.
  const outro = await cardEm(m, banco, { subcard: 0, titulo: "Sem contexto" }, { spec });
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 2);
  await m.esteira.mensagem({ numero: outro.numero, texto: "e o contexto?" });
  assert.match(enviados[1], /\[Estado agora, escrito pelo servidor: ticket 1 de 3 do spec \(0 já passaram na checagem\); etapa Dev\. Use estes números se ele perguntar\.\]$/);
  await m.esteira.cancelar(outro.numero);
  await m.esteira.ocioso();
});

test("aprovar leva a na-fila na etapa dev; pedir mudança roda produto de novo com o texto", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  await assert.rejects(m.esteira.pedirMudanca(card.numero, ""), (e) => e.status === 400);
  await m.esteira.pedirMudanca(card.numero, "Inclua PDF também");
  await m.esteira.ocioso();
  const produto = m.chamadas.at(-1);
  assert.equal(produto.etapa, "produto");
  assert.match(produto.texto, /Mensagens do dono:\n- Inclua PDF também/);
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
  const aprovado = await m.esteira.aprovar(card.numero);
  assert.equal(aprovado.estado, "na-fila");
  assert.equal(aprovado.etapa, "dev");
  await assert.rejects(m.esteira.aprovar(card.numero), (e) => e.status === 409);
});

test("card medio com tela: depois do Produto o Design abre na hora e o design.html vai para o brain", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: comTela(true) });
  projetoNoBrain(m, "x", "acme/app");
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["grill", "produto", "design"], "sem tique no meio");
  assert.ok(existsSync(join(pastaDeTrabalho(m.raiz, card.numero), "design.html")));
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "spec-para-aprovar");
  assert.equal(c.etapa, "aprovacao");
  assert.ok(m.syncs.some((x) => x.apenas.some((p) => p.endsWith("/design.html"))), "publicar levou o design.html");
});

test("card medio sem tela: do Produto direto para a aprovação, sem Design", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: comTela(false) });
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["grill", "produto"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
});

test("pedir mudança na tela roda o Design de novo com o texto, sem o Produto; sem design.html dá 400", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: comTela(true) });
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  const antes = m.chamadas.length;
  await assert.rejects(m.esteira.pedirMudanca(card.numero, "botão maior", { etapa: "voo" }), (e) => e.status === 400);
  await m.esteira.pedirMudanca(card.numero, "botão maior", { etapa: "design" });
  await m.esteira.ocioso();
  const depois = m.chamadas.slice(antes);
  assert.deepEqual(depois.map((c) => c.etapa), ["design"]);
  assert.match(depois[0].texto, /botão maior/);
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");

  const m2 = montar(t, banco, { rodar: comTela(false) });
  const sem = await m2.esteira.criarCard(PEDIDO);
  await m2.esteira.ocioso();
  const n = m2.chamadas.length;
  await assert.rejects(m2.esteira.pedirMudanca(sem.numero, "botão maior", { etapa: "design" }),
    (e) => e.status === 400 && e.message === "Este card não tem tela para mudar.");
  assert.equal(m2.chamadas.length, n);
  assert.equal((await lerCard(banco, sem.numero)).estado, "spec-para-aprovar");
});

test("mudar o spec de um card com tela passa de novo pelo Design", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: comTela(true) });
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  const antes = m.chamadas.length;
  await m.esteira.pedirMudanca(card.numero, "Inclua PDF também");
  await m.esteira.ocioso();
  assert.deepEqual(m.chamadas.slice(antes).map((c) => c.etapa), ["produto", "design"]);
  const pasta = pastaDeTrabalho(m.raiz, card.numero);
  assert.ok(existsSync(join(pasta, "design-volta-0.html")), "o design.html de antes ficou guardado");
  assert.ok(existsSync(join(pasta, "design.html")), "o Design gravou o novo");
});

test("Design sem a skill frontend-design trava na etapa design; o Retomar reabre o Design, não o Produto", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { skills: SKILLS.filter((s) => s !== "frontend-design"), rodar: comTela(true) });
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  assert.deepEqual(m.chamadas.map((c) => c.etapa), ["grill", "produto"]);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.etapa, "design");
  assert.equal(c.motivo, faltaASkill("frontend-design"));
  skill(join(m.home, ".claude", "skills"), "frontend-design");
  await m.esteira.retomar({ numero: card.numero });
  await m.esteira.ocioso();
  assert.deepEqual(m.chamadas.slice(2).map((x) => x.etapa), ["design"]);
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
});

test("publicar no brain: design.html fora do formato fica fora do commit e vira aviso no card", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: (o) => {
    PADRAO.grill(o);
    writeFileSync(join(o.extraDirs[0], "design.html"), "# Tela\n");
  } } });
  projetoNoBrain(m, "x", "acme/app");
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  assert.ok(m.syncs.length > 0);
  assert.ok(m.syncs.every((x) => !x.apenas.some((p) => p.endsWith("/design.html"))));
  const avisos = (await tipos(banco, card.numero, "aviso")).map((e) => e.dados.texto);
  assert.ok(avisos.includes("Não publiquei o design.html no brain: design.html não é um documento HTML."), avisos.join(" | "));
});

test("design.html velho não passa: Mudar a tela guarda o anterior; sem arquivo novo reabre (sem guardar de novo) e trava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let design = 0;
  const m = montar(t, banco, { rodar: { ...comTela(true), design: (o) => { if (++design === 1) PADRAO.design(o); } } });
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  const pasta = pastaDeTrabalho(m.raiz, card.numero);
  const antes = m.chamadas.length;
  await m.esteira.pedirMudanca(card.numero, "botão maior", { etapa: "design" });
  await m.esteira.ocioso();
  const depois = m.chamadas.slice(antes);
  assert.deepEqual(depois.map((c) => c.etapa), ["design", "design"]);
  assert.ok(depois[0].texto.includes(`A versão anterior da tela está em \`${join(pasta, "design-volta-0.html")}\``));
  assert.equal(depois[1].primeira, false, "o reabrir retoma a sessão");
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "A etapa design não fechou duas vezes: design.html não existe.");
  assert.equal(existsSync(join(pasta, "design.html")), false);
  assert.match(readFileSync(join(pasta, "design-volta-0.html"), "utf8"), /Relatórios/);
  assert.equal(existsSync(join(pasta, "design-volta-0-2.html")), false, "o reabrir não guarda de novo");
});

test("etapa que não fecha reabre uma vez com o motivo e, na segunda, trava", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: () => {} } });
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  assert.equal(m.chamadas.length, 2);
  assert.equal(m.chamadas[1].primeira, false);
  assert.match(m.chamadas[1].texto, /falta o decisoes\.md/);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.match(c.motivo, /não fechou duas vezes: falta o decisoes\.md/);
});

test("resposta com outro card trabalhando com o dono: fica gravada, nunca é recusada, e a etapa reabre com ela quando a vaga libera", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltarB;
  const segue = new Promise((r) => { soltarB = r; });
  const m = montar(t, banco, { rodar: { grill: async (o) => {
    if (o.card.titulo === "Primeiro" && o.primeira) { await o.aoPergunta({ id: "qa", perguntas: [] }); await nunca(); }
    if (o.card.titulo === "Segundo") await segue;
    PADRAO.grill(o);
  } } });
  const a = await m.esteira.criarCard({ ...PEDIDO, pedido: "Primeiro" });
  await ate(() => m.esteira.perguntaAberta(a.numero).length === 1);
  const b = await m.esteira.criarCard({ ...PEDIDO, pedido: "Segundo" });
  await ate(() => m.chamadas.length === 2);
  // Texto digitado e clique chegam pela mesma rota (responder): a resposta fica gravada.
  assert.deepEqual(await m.esteira.responder({ numero: a.numero, id: "qa", respostas: { x: "1" } }), { entregue: false, guardada: true });
  assert.equal((await tipos(banco, a.numero, "resposta")).length, 1);
  assert.equal((await tipos(banco, a.numero, "andamento")).find((e) => e.dados.chave === "li-qa")?.dados.texto, LI.atrasDe("Segundo"));
  assert.equal(m.esteira.vivo(a.numero), false);
  await assert.rejects(m.esteira.responder({ numero: a.numero, id: "qa", respostas: { x: "1" } }), (e) => e.status === 409);
  // O B segue trabalhando: o tique não o derruba (uma etapa por vez com o dono).
  await m.esteira.tique();
  assert.equal(m.esteira.vivo(b.numero), true);
  assert.equal(m.esteira.vivo(a.numero), false);
  // O B termina: a vaga libera e o A reabre com a resposta na hora, sem esperar o tique.
  const antes = m.chamadas.length;
  soltarB();
  await ate(() => m.chamadas.slice(antes).some((c) => c.card.numero === a.numero));
  await m.esteira.ocioso();
  const reaberta = m.chamadas.slice(antes).find((c) => c.card.numero === a.numero);
  assert.ok(reaberta, "o A reabriu quando a vaga liberou");
  assert.match(reaberta.texto, /Respostas: \{"x":"1"\}/);
  assert.equal(reaberta.primeira, false);
  // Reaberta uma vez só: o próximo tique não manda a resposta de novo.
  await m.esteira.tique();
  await m.esteira.ocioso();
  assert.equal(m.chamadas.filter((c) => c.card.numero === a.numero && /Respostas:/.test(c.texto)).length, 1);
  assert.equal((await lerCard(banco, a.numero)).estado, "spec-para-aprovar");
});

// --- rodada de correção 1 ---
test("cancelar enquanto o concluir publica: o card fica cancelado e nada roda de novo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltar;
  const preso = new Promise((r) => { soltar = r; });
  const syncs = [];
  const m = montar(t, banco, { sincronizar: async (o) => { syncs.push(o); await preso; return { status: "feito" }; } });
  projetoNoBrain(m, "x", "acme/app");
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => syncs.length === 1);
  await m.esteira.cancelar(card.numero);
  soltar();
  await m.esteira.ocioso();
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "cancelado");
  assert.equal(c.despacho, null);
  assert.equal(m.chamadas.length, 1, "produto não rodou");
});

test("o concluir que perdeu o card não abre a etapa seguinte nem trava por skill (despacho guardado no iniciar)", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.chamadas.length === 1);
  const vivo = await lerCard(banco, card.numero);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  assert.equal(await m.esteira.iniciar(vivo, "produto", { dono: vivo.despacho }), null);
  rmSync(join(m.home, ".claude", "skills", "to-spec"), { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  assert.equal(await m.esteira.iniciar(vivo, "produto", { dono: vivo.despacho }), null);
  await m.esteira.ocioso();
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "cancelado");
  assert.equal(m.chamadas.length, 1);
  assert.equal(m.esteira.vivo(card.numero), false);
});

test("aprovar duas vezes, ou aprovar e pedir mudança juntos: só um vale, o outro dá 409", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const a = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  const dois = await Promise.allSettled([m.esteira.aprovar(a.numero), m.esteira.aprovar(a.numero)]);
  assert.deepEqual(dois.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(dois.find((r) => r.status === "rejected").reason.status, 409);
  assert.equal((await tipos(banco, a.numero, "aprovado")).length, 1);

  const b = await m.esteira.criarCard({ ...PEDIDO, pedido: "Outro" });
  await m.esteira.ocioso();
  const antes = m.chamadas.length;
  const juntos = await Promise.allSettled([m.esteira.aprovar(b.numero), m.esteira.pedirMudanca(b.numero, "muda")]);
  assert.deepEqual(juntos.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(juntos.find((r) => r.status === "rejected").reason.status, 409);
  await m.esteira.ocioso();
  const fb = await lerCard(banco, b.numero);
  if (juntos[0].status === "fulfilled") {
    assert.equal(fb.estado, "na-fila");
    assert.equal(m.chamadas.length, antes);
  } else {
    assert.equal(fb.estado, "spec-para-aprovar");
    assert.equal(m.chamadas.length, antes + 1);
  }
});

test("resposta a uma pergunta que o card nunca fez: 400 e sai do registro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  await assert.rejects(m.esteira.responder({ numero: card.numero, id: "inventada", respostas: { x: 1 } }), (e) => e.status === 400);
  assert.equal((await tipos(banco, card.numero, "resposta")).length, 0);
});

test("resposta que reabre numa etapa sem a skill de abertura: reaberta false com o motivo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: async (o) => { await o.aoPergunta({ id: "q1", perguntas: [] }); await nunca(); } } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.esteira.perguntaAberta(card.numero).length === 1);
  m.timers[0].fn();
  await m.esteira.ocioso();
  rmSync(join(m.home, ".claude", "skills", "grilling"), { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  const r = await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { x: 1 } });
  assert.equal(r.reaberta, false);
  assert.match(r.motivo, /^Falta a skill grilling/);
  assert.equal(m.chamadas.length, 1);
});

// --- títulos do card (teste real de 20 dez) ---
const PEDIDO_COM_REPO = "No repo acme/app: adicione um arquivo de configuração do bot com as chaves de exemplo e um texto de uso";
test("título do card: sem o prefixo do repo, cortado em palavra inteira, e a conversa nasce com o mesmo nome", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const regs = [];
  const m = montar(t, banco, { rodar: { grill: nunca }, conversas: { registrar: async (p, c, o) => { regs.push([c, o]); return { id: c.id }; } } });
  const card = await m.esteira.criarCard({ ...PEDIDO, pedido: PEDIDO_COM_REPO });
  assert.ok(card.titulo.startsWith("Adicione um arquivo de configuração do bot"), card.titulo);
  assert.ok(card.titulo.length <= 70 && card.titulo.endsWith("…"), card.titulo);
  assert.ok(PEDIDO_COM_REPO.includes(`${card.titulo.slice(1, -1)} `), "corta numa palavra inteira");
  assert.equal(regs[0][1].titulo, card.titulo);
  assert.equal(regs[0][0].mensagens[0].texto, PEDIDO_COM_REPO, "o pedido fica inteiro na conversa");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("título do card: o nome curto do Grill vira o título do card e da conversa (só se o dono não a renomeou)", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const nomes = [];
  const m = montar(t, banco, {
    rodar: { grill: (o) => writeFileSync(join(o.extraDirs[0], "decisoes.md"), `# Decisões\n\n${MARCADOR({ titulo: "Arquivo de configuração do bot" })}\n`), produto: nunca },
    conversas: { registrar: async (p, c) => ({ id: c.id }), renomear: async (...a) => { nomes.push(a); return { id: a[1], titulo: a[2] }; } },
  });
  const card = await m.esteira.criarCard({ ...PEDIDO, pedido: PEDIDO_COM_REPO });
  await ate(async () => (await lerCard(banco, card.numero)).titulo === "Arquivo de configuração do bot");
  assert.deepEqual(nomes, [["gustavo", card.conversa, "Arquivo de configuração do bot", { de: card.titulo }]]);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("título do card: Grill sem nome curto deixa o título como nasceu e não renomeia a conversa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const nomes = [];
  const m = montar(t, banco, { rodar: { produto: nunca }, conversas: { registrar: async (p, c) => ({ id: c.id }), renomear: async (...a) => { nomes.push(a); } } });
  const card = await m.esteira.criarCard({ ...PEDIDO, pedido: PEDIDO_COM_REPO });
  await ate(() => m.chamadas.some((c) => c.etapa === "produto"));
  assert.equal((await lerCard(banco, card.numero)).titulo, card.titulo);
  assert.deepEqual(nomes, []);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
});

test("título da PR: sem Summary no spec, o nome curto do card; card sem nome do Grill, o pedido sem o prefixo do repo", { skip: semBanco }, async (t) => {
  for (const [titulo, espera] of [["Arquivo de configuração do bot", /^Arquivo de configuração do bot$/], [null, /^Adicione um arquivo de configuração do bot com as chaves de exemplo…$/]]) {
    const banco = await bancoDeTeste(t, { migrado: true });
    const m = montar(t, banco, { alcanca: DO_DONO });
    const card = await cardEm(m, banco, { pedido: PEDIDO_COM_REPO, titulo: titulo ?? PEDIDO_COM_REPO.slice(0, 70) }, { repo: "acme/app" });
    await rodada(m);
    assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
    assert.match(m.entregas[0].titulo, espera);
    assert.ok(m.entregas[0].titulo.length <= 72);
  }
});
