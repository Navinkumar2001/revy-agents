import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepararPasta } from "../claude-code/contas.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarCard as novoCard, evento, eventos, lerCard, listarCards, mudar, vencidosParaLimpar } from "./cards.mjs";
import { corpoDaPR, criarEsteira, JA_RESPONDIDA, OUTRO_CARD, PRAZO_DA_PERGUNTA, skillExiste, skillsQueFaltam } from "./esteira.mjs";
import { lerComandos, pastaDeTrabalho } from "./pasta.mjs";
import { definirBrain } from "./config.mjs";

// O brain é o repo do workspace (remote origin); nos testes é fixo.
definirBrain("gacherubini/gustavo-brain");

const SKILLS = ["grilling", "research-skills-matt", "domain-modeling", "to-spec", "to-tickets", "frontend-design", "prototype", "codebase-design",
  "implement", "tdd", "ponytail", "diagnosing-bugs", "receiving-code-review"];
const MARCADOR = (m = {}) => `<!-- esteira ${JSON.stringify({ tipo: "feature", tamanho: "medio", tela: false, checagem: "npm test", preparo: "", ...m })} -->`;
const SPEC = "# Spec\n\nExporta o relatório.\n\n## Critérios de aceite\n\n1. Exporta em CSV.\n   Como verificar: clicar em Exportar.\n";
const PEDIDO = { pessoa: "gustavo", agente: "dev", repo: "gacherubini/x", pedido: "Botão de exportar\nNa tela de relatórios." };
const cancelado = () => Object.assign(new Error("cancelado"), { cancelado: true });
const nunca = () => new Promise(() => {});

function pasta(t, prefixo) {
  const p = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return p;
}
function skill(base, nome) { mkdirSync(join(base, nome), { recursive: true }); writeFileSync(join(base, nome, "SKILL.md"), `# ${nome}\n`); }
async function ate(cond, ms = 5000) {
  const fim = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > fim) throw new Error("a condição não chegou");
    await new Promise((r) => setTimeout(r, 10));
  }
}

const PADRAO = {
  grill: (o) => writeFileSync(join(o.extraDirs[0], "decisoes.md"), `# Decisões\n\n${MARCADOR()}\n`),
  produto: (o) => writeFileSync(join(o.extraDirs[0], "spec.md"), SPEC),
  dev: () => ({ texto: "feito\nCommit: Add CSV export", textos: ["feito\nCommit: Add CSV export"], erro: null }),
};
const PR = "https://github.com/gacherubini/x/pull/1";

// Esteira com banco de teste, home e workspace temporários e um `rodarEtapa` falso: `rodar[etapa](o, chamada)` faz o
// papel do claude (grava arquivos na pasta do card, pergunta) e o sinal de abort derruba a rodada como o execucao faz.
function montar(t, banco, { skills = SKILLS, esteira = {}, contas = null, rodar = {}, alcanca = { ok: true, privado: true, dono: "gacherubini" }, ciclo = {}, checar = [], uso = {}, ...extra } = {}) {
  const raiz = pasta(t, "est-raiz-"), home = pasta(t, "est-home-");
  mkdirSync(join(raiz, "config"), { recursive: true });
  const repos = [{ repo: "gacherubini/x", projeto: "x" }, { repo: "gacherubini/gustavo-brain", projeto: "brain" }];
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { dev: { nome: "Dev", personagem: "trabalho", faz: "programa", instrucoes: "x", modelo: "claude", contas: [], esteira: { repos, ...esteira } } } }));
  if (contas) {
    writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { contasClaude: true } }));
    writeFileSync(join(raiz, "config", "contas-claude.json"), JSON.stringify(contas));
  }
  for (const s of skills) skill(join(home, ".claude", "skills"), s);
  const chamadas = [], regs = [], syncs = [], passos = [], timers = [], alcances = [];
  const rodarEtapa = async (o) => {
    chamadas.push(o);
    const fn = rodar[o.etapa] ?? PADRAO[o.etapa] ?? (() => {});
    const abortou = new Promise((_, rej) => { const f = () => rej(cancelado()); if (o.sinal.aborted) f(); else o.sinal.addEventListener("abort", f, { once: true }); });
    abortou.catch(() => {});
    const r = await Promise.race([Promise.resolve().then(() => fn(o, chamadas.length)), abortou]);
    return r ?? { texto: `fim ${o.etapa}`, textos: [`fim ${o.etapa}`], erro: null };
  };
  // A checagem falsa devolve os resultados de `checar` em ordem; acabou a lista, passa.
  const checagens = [], commits = [], entregas = [], fila = [...checar];
  const resultado = (o) => { checagens.push(o); return fila.length ? fila.shift() : { ok: true, saida: "ok", assinatura: "" }; };
  const e = criarEsteira({
    raiz, banco, home, claudeCode: { rodarEtapa },
    ciclo: {
      alcancaRepo: async (r) => { alcances.push(r); return alcanca; },
      estadoDe: () => ({ worktree: "/wt", escrita: true }),
      commitarCard: async (o) => { commits.push(o); return { mudou: true }; },
      entregarCard: async (o) => { entregas.push(o); return { pr: PR }; },
      estadoDaPR: async () => null,
      mandarNaPadrao: async () => ({ main: "main", commit: "abc1234" }),
      ...ciclo,
    },
    checagem: { rodarChecagem: async (o) => resultado(o), checagemDoBrain: async (o) => resultado({ brain: true, ...o }) },
    limites: { ler: () => uso },
    sincronizar: async (o) => { syncs.push(o); return { status: "feito" }; },
    conversas: { registrar: async (p, c) => { regs.push([p, c]); return { id: c.id }; } },
    registrarPasso: (c, ev) => passos.push([c, ev]),
    temporizador: { definir: (fn, ms) => { const x = { fn, ms, vivo: true }; timers.push(x); return x; }, limpar: (x) => { if (x) x.vivo = false; } },
    ...extra,
  });
  return { raiz, home, esteira: e, chamadas, regs, syncs, passos, timers, alcances, checagens, commits, entregas };
}

// Card criado direto no banco, já em `na-fila` na etapa dev (como o aprovar deixa), com o spec na pasta e a checagem
// `npm test` no INSTRUCOES.md do projeto.
async function cardEm(m, banco, campos = {}, { spec = SPEC, repo = "gacherubini/x", projeto = "x" } = {}) {
  mkdirSync(join(m.raiz, "Projects", projeto), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", projeto, "INSTRUCOES.md"), `# ${projeto}\n\nRepo: ${repo}\nChecagem: \`npm test\`\nPreparo: \`\`\n`);
  const c = await novoCard(banco, { agente: "dev", pessoa: "gustavo", repo, projeto, titulo: "Botão de exportar", pedido: PEDIDO.pedido, conversa: randomUUID() });
  if (spec !== null) writeFileSync(join(pastaDeTrabalho(m.raiz, c.numero), "spec.md"), spec);
  return mudar(banco, c.numero, { estado: "na-fila", etapa: "dev", despacho: randomUUID(), tipo: "feature", tamanho: "medio", tela: false, ...campos });
}
const vermelha = (saida, assinatura = "f1") => ({ ok: false, saida, assinatura });
const rodada = async (m) => { await m.esteira.tique(); await m.esteira.ocioso(); };
const tipos = async (banco, numero, tipo) => (await eventos(banco, numero)).filter((e) => e.tipo === tipo);

test("criarCard: repo fora da esteira dá 400; da lista, nasce em grill e o grill abre a skill grilling", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { rodar: { grill: nunca } });
  await assert.rejects(m.esteira.criarCard({ ...PEDIDO, repo: "gacherubini/fora" }), (e) => e.status === 400);
  const card = await m.esteira.criarCard(PEDIDO);
  assert.equal(card.estado, "grill");
  assert.equal(card.etapa, "grill");
  assert.equal(card.titulo, "Botão de exportar");
  assert.equal(card.conta, "pessoal");
  await ate(() => m.chamadas.length === 1);
  const [c] = m.chamadas;
  assert.equal(c.etapa, "grill");
  assert.match(c.texto, /^\/grilling\n|Abra a skill grilling/);
  assert.equal(c.primeira, true);
  assert.equal(c.sessao, card.sessao);
  assert.equal(c.card.numero, card.numero);
  assert.match(c.extraDirs[0].replace(/\\/g, "/"), new RegExp(`estado/esteira/${card.numero}$`));
  assert.deepEqual(m.alcances, ["gacherubini/x"]);
  assert.deepEqual(m.regs[0], ["gustavo", { id: card.conversa, agente: "dev", titulo: "Botão de exportar", mensagens: [{ role: "user", texto: PEDIDO.pedido }] }]);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "cancelado");
});

test("criarCard: o gh não alcança o repo dá 400 sem card nem conversa; o gustavo-brain não passa pela conferência", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { alcanca: { erro: "HTTP 404" } });
  await assert.rejects(m.esteira.criarCard(PEDIDO), (e) => e.status === 400 && e.message === "O gh da VPS não alcança gacherubini/x. Sem isso não sai PR.");
  assert.deepEqual(await listarCards(banco), []);
  assert.deepEqual(m.regs, []);
  const brain = await m.esteira.criarCard({ ...PEDIDO, repo: "gacherubini/gustavo-brain" });
  assert.equal(brain.projeto, "brain");
  assert.deepEqual(m.alcances, ["gacherubini/x"]);
  await m.esteira.ocioso();
});

// Revisão final, I4: o critério do push (privado, de um dono de donosMain, fora de orgsBarradas) vale já na criação.
test("criarCard: repo público ou de outro dono dá 400 antes de criar card; o do brain nem consulta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  for (const alcanca of [{ ok: true, privado: false, dono: "gacherubini" }, { ok: true, privado: true, dono: "outra" }, { ok: true, privado: true, dono: "AcmeLabs" }, { ok: true, privado: true, dono: null }]) {
    const m = montar(t, banco, { alcanca });
    await assert.rejects(m.esteira.criarCard(PEDIDO), (e) => e.status === 400 && e.message === "Repo público ou de terceiros: a esteira não empurra para gacherubini/x.");
    assert.deepEqual(await listarCards(banco), []);
    assert.deepEqual(m.regs, []);
  }
  const m = montar(t, banco, { alcanca: { ok: true, privado: false, dono: "outra" } });
  const brain = await m.esteira.criarCard({ ...PEDIDO, repo: "gacherubini/gustavo-brain" });
  assert.equal(brain.projeto, "brain");
  assert.deepEqual(m.alcances, []);
  await m.esteira.ocioso();
});

test("grill grava o marcador: o card passa por produto e para em spec-para-aprovar, com decisoes.md e spec.md publicados", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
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
  assert.ok(publicados.includes("Projects/x/INSTRUCOES.md"), "a checagem nova vai para o INSTRUCOES.md");
  assert.ok(m.regs.some(([, c]) => c.mensagens[0].role === "assistant" && c.mensagens[0].texto === "fim grill"));
  assert.equal((await tipos(banco, card.numero, "concluida")).length, 2);
});

// Revisão final, I3 (spec, decisão 8): o grill só propõe os comandos no primeiro card; depois valem os do Configurar.
test("grill de um card seguinte: o marcador com outro comando não reescreve o que o dono guardou, e o pedido leva o guardado", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  mkdirSync(join(m.raiz, "Projects", "x"), { recursive: true });
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n\nRepo: gacherubini/x\nChecagem: `make check`\nPreparo: `make deps`\n");
  const card = await m.esteira.criarCard(PEDIDO);
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, card.numero)).estado, "spec-para-aprovar");
  assert.match(m.chamadas[0].texto, /checagem `make check`, preparo `make deps`/);
  assert.doesNotMatch(m.chamadas[0].texto, /Primeiro card deste repo/);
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
    if (roubar && /^update esteira_cards set despacho = \$2, sessao = /.test(sql)) { const n = roubar; roubar = null; await mudar(banco, n, { despacho: randomUUID() }); }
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

test("skills: a de abertura faltando trava o card; outra faltando vira aviso; plugin instalado e conta ligada valem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const sem = montar(t, banco, { skills: SKILLS.filter((s) => s !== "grilling") });
  const travado = await sem.esteira.criarCard(PEDIDO);
  await sem.esteira.ocioso();
  const c = await lerCard(banco, travado.numero);
  assert.equal(c.estado, "travou");
  assert.match(c.motivo, /^Falta a skill grilling na VPS\./);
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
  const naConta = await conta.esteira.criarCard({ ...PEDIDO, conta: "trabalho" });
  assert.equal(naConta.conta, "trabalho");
  await ate(() => conta.chamadas.length === 1);
  await conta.esteira.cancelar(naConta.numero);
  await conta.esteira.ocioso();
});

test("skills embutidas (run, security-review) nunca são procuradas", () => {
  const procuradas = [];
  const existe = (n) => { procuradas.push(n); return true; };
  for (const etapa of ["grill", "produto", "design", "dev", "qa", "review"]) skillsQueFaltam(etapa, { conta: "pessoal", home: tmpdir(), existe });
  assert.ok(procuradas.includes("verification-before-completion"));
  assert.ok(!procuradas.includes("run"));
  assert.ok(!procuradas.includes("security-review"));
});

test("conta: sem conta no pedido nem no repo, o card nasce no padrão do registro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { contas: { padrao: "trabalho", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] }, rodar: { grill: nunca } });
  prepararPasta("trabalho", m.home);
  const card = await m.esteira.criarCard(PEDIDO);
  assert.equal(card.conta, "trabalho");
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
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

test("mensagem: com a etapa viva entra no turno (agora interrompe antes); com o card parado fica para a próxima etapa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const feitos = [];
  const m = montar(t, banco, { rodar: { grill: async (o) => {
    o.aoControle({ enviar: (x) => { feitos.push(["enviar", x]); return true; }, interromper: () => feitos.push(["interromper"]) });
    await nunca();
  } } });
  const card = await m.esteira.criarCard(PEDIDO);
  await ate(() => m.chamadas.length === 1);
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "use CSV" }), { entregue: true });
  await m.esteira.mensagem({ numero: card.numero, texto: "pare e veja isso", agora: true });
  assert.deepEqual(feitos, [["enviar", "use CSV"], ["interromper"], ["enviar", "pare e veja isso"]]);
  assert.ok(m.regs.some(([, c]) => c.mensagens[0].role === "user" && c.mensagens[0].texto === "use CSV"));
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  assert.deepEqual(await m.esteira.mensagem({ numero: card.numero, texto: "guardada" }), { entregue: false });
  assert.deepEqual((await tipos(banco, card.numero, "mensagem")).map((e) => e.dados.texto), ["guardada"]);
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

test("resposta que não reabre por falta de vaga sai do registro e pode ser mandada de novo", { skip: semBanco }, async (t) => {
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
  await assert.rejects(m.esteira.responder({ numero: a.numero, id: "qa", respostas: { x: "1" } }), (e) => e.status === 409 && e.message === OUTRO_CARD);
  assert.equal((await tipos(banco, a.numero, "resposta")).length, 0);
  soltarB();
  await ate(async () => (await lerCard(banco, b.numero)).etapa === "produto" || !m.esteira.vivo(b.numero));
  await m.esteira.ocioso();
  const r = await m.esteira.responder({ numero: a.numero, id: "qa", respostas: { x: "1" } });
  assert.equal(r.reaberta, true);
  await m.esteira.ocioso();
  assert.equal((await lerCard(banco, a.numero)).estado, "spec-para-aprovar");
});

// --- rodada de correção 1 ---
test("cancelar enquanto o concluir publica: o card fica cancelado e nada roda de novo", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let soltar;
  const preso = new Promise((r) => { soltar = r; });
  const syncs = [];
  const m = montar(t, banco, { sincronizar: async (o) => { syncs.push(o); await preso; return { status: "feito" }; } });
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
  rmSync(join(m.home, ".claude", "skills", "to-spec"), { recursive: true, force: true });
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
  rmSync(join(m.home, ".claude", "skills", "grilling"), { recursive: true, force: true });
  const r = await m.esteira.responder({ numero: card.numero, id: "q1", respostas: { x: 1 } });
  assert.equal(r.reaberta, false);
  assert.match(r.motivo, /^Falta a skill grilling/);
  assert.equal(m.chamadas.length, 1);
});

// --- Task 13: despachante, Dev, checagem, PR e recuperação ---
test("tique: card na fila roda o Dev, a checagem passa e a PR abre; o corpo tem Acceptance criteria e a linha Card:", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { env: { PAINEL_DOMINIO: "painel.exemplo.com" } });
  const card = await cardEm(m, banco);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "pr-pronta");
  assert.equal(c.pr, PR);
  assert.equal(m.chamadas.length, 1);
  assert.equal(m.chamadas[0].etapa, "dev");
  assert.match(m.chamadas[0].texto, /^\/implement\n/);
  assert.deepEqual(m.commits, [{ conversa: card.conversa, resumo: "Add CSV export" }]);
  assert.equal(m.checagens[0].checagem, "npm test");
  assert.equal(m.checagens[0].cwd, "/wt");
  const [entrega] = m.entregas;
  assert.equal(entrega.conversa, card.conversa);
  assert.equal(entrega.titulo, "Botão de exportar");
  assert.match(entrega.corpo, /^## Summary\n\nExporta o relatório\.\n/);
  assert.match(entrega.corpo, /## Acceptance criteria\n\n1\. Exporta em CSV\. \(QA comes in a later delivery\)\n {3}Como verificar: clicar em Exportar\./);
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
  assert.doesNotMatch(corpoDaPR({ conversa: "c" }, SPEC, { comando: "npm test" }, { dominio: " " }), /Card:/);
  assert.match(corpoDaPR({ conversa: "c" }, SPEC, { comando: "npm test" }, { dominio: "p.x" }), /Card: https:\/\/p\.x\/conversa\?abrir=c\n$/);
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

test("checagem vermelha 3 vezes com a mesma saída: trava com 'a mesma falha 3 vezes'; cada volta é sessão nova com a falha no fim do texto", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("FAIL x.test"), vermelha("FAIL x.test"), vermelha("FAIL x.test")] });
  const card = await cardEm(m, banco);
  await rodada(m);
  const depois1 = await lerCard(banco, card.numero);
  assert.equal(depois1.estado, "na-fila");
  assert.equal(depois1.retomar, false);
  assert.equal(depois1.volta, 1);
  await rodada(m);
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "a mesma falha 3 vezes");
  assert.equal((await tipos(banco, card.numero, "checagem")).length, 3);
  assert.equal((await tipos(banco, card.numero, "freio")).length, 1);
  assert.equal(m.chamadas.length, 3);
  assert.ok(m.chamadas[1].texto.endsWith("A checagem anterior falhou. Saída:\nFAIL x.test"));
  assert.equal(m.chamadas[1].primeira, true);
  assert.notEqual(m.chamadas[1].sessao, m.chamadas[0].sessao);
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
  // O despachante nem toma o B (nunca passa por `fazendo` e volta): a linha dele, despacho e `atualizado` inclusos, não muda.
  assert.deepEqual(await lerCard(banco, b.numero), b);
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

test("sem comando de checagem: trava pedindo para confirmar no Configurar", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco);
  const card = await cardEm(m, banco);
  writeFileSync(join(m.raiz, "Projects", "x", "INSTRUCOES.md"), "# x\n");
  await rodada(m);
  const c = await lerCard(banco, card.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "Sem comando de checagem para x. Confirme no Configurar.");
  assert.equal(m.checagens.length, 0);
});

test("mandarNaMain: AcmeLabs dá 403 sem chamar o mandarNaPadrao; erro do mandarNaPadrao dá 409 e o card segue pr-pronta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const chamados = [];
  let resposta = { erro: "a main andou no GitHub" };
  const m = montar(t, banco, { ciclo: { mandarNaPadrao: async (o) => { chamados.push(o); return resposta; } } });
  const ub = await cardEm(m, banco, { estado: "pr-pronta", pr: PR }, { repo: "AcmeLabs/repo-travado", projeto: "ub" });
  await assert.rejects(m.esteira.mandarNaMain(ub.numero), (e) => e.status === 403 && e.message === "Este repo não aceita envio direto na main.");
  assert.equal(chamados.length, 0);
  const x = await cardEm(m, banco, { estado: "pr-pronta", pr: PR });
  await assert.rejects(m.esteira.mandarNaMain(x.numero), (e) => e.status === 409 && e.message === "a main andou no GitHub");
  assert.equal(chamados.length, 1);
  assert.equal(chamados[0].conversa, x.conversa);
  assert.deepEqual(chamados[0].cliente.esteira, { donosMain: ["gacherubini"], orgsBarradas: ["AcmeLabs"], qaBarrado: ["AcmeLabs/repo-travado"] });
  assert.equal((await lerCard(banco, x.numero)).estado, "pr-pronta");
  resposta = { main: "main", commit: "abc1234" };
  assert.equal((await m.esteira.mandarNaMain(x.numero)).estado, "feito");
  await assert.rejects(m.esteira.mandarNaMain(x.numero), (e) => e.status === 409);
  const fila = await cardEm(m, banco);
  await assert.rejects(m.esteira.mandarNaMain(fila.numero), (e) => e.status === 409);
});

// Card como o painel deixaria se morresse no meio da etapa: estado, despacho e sessão gravados e o evento `etapa`.
async function noMeio(m, banco, campos) {
  const despacho = "despacho-velho";
  const sessao = randomUUID();
  const c = await cardEm(m, banco, { despacho, sessao, ...campos });
  await evento(banco, c.numero, "etapa", { etapa: c.etapa, despacho, nova: true });
  return { card: c, despacho, sessao };
}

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

test("recuperar liga retomar; o tique retoma com --resume da mesma sessão; depois de uma volta vermelha, sessão nova", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("quebrou")] });
  const { card, sessao } = await noMeio(m, banco, { estado: "fazendo" });
  await m.esteira.recuperar();
  await rodada(m);
  assert.equal(m.chamadas[0].primeira, false);
  assert.equal(m.chamadas[0].sessao, sessao);
  const depois = await lerCard(banco, card.numero);
  assert.equal(depois.retomar, false);
  await rodada(m);
  assert.equal(m.chamadas[1].primeira, true);
  assert.notEqual(m.chamadas[1].sessao, sessao);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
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
  // Com a vaga ocupada, o tique não reabre; liberada, reabre o preso com --resume da mesma sessão.
  await m.esteira.tique();
  assert.equal(m.chamadas.length, 1);
  await m.esteira.cancelar(semPergunta.card.numero);
  await m.esteira.ocioso();
  await m.esteira.tique();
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

test("refactor: checagem vermelha na base trava sem chamar o Dev; verde, o Dev roda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const m = montar(t, banco, { checar: [vermelha("3 testes falham")] });
  const vermelho = await cardEm(m, banco, { tipo: "refactor" });
  await rodada(m);
  const c = await lerCard(banco, vermelho.numero);
  assert.equal(c.estado, "travou");
  assert.equal(c.motivo, "A checagem já falha antes do refactor: 3 testes falham");
  assert.equal(m.chamadas.length, 0);
  const verde = await cardEm(m, banco, { tipo: "refactor" });
  await rodada(m);
  assert.equal(m.chamadas.length, 1);
  assert.equal(m.checagens.length, 3, "a da base do vermelho, a da base do verde e a da volta");
  assert.equal((await lerCard(banco, verde.numero)).estado, "pr-pronta");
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

test("processo encerrado que ainda não fechou: nem a resposta nem o tique abrem outra rodada do card até ele fechar", { skip: semBanco }, async (t) => {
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
  await assert.rejects(m.esteira.responder({ numero: card.numero, id: "q1", respostas: { x: 1 } }), (e) => e.status === 409 && /ainda está fechando/.test(e.message));
  assert.equal((await tipos(banco, card.numero, "resposta")).length, 0, "a resposta sai e pode ser mandada de novo");
  // O mesmo card posto na fila (como o limite deixaria) também não sai pelo tique enquanto o processo não fecha.
  await mudar(banco, card.numero, { estado: "na-fila", retomar: true });
  await m.esteira.tique();
  assert.equal(m.chamadas.length, 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  // Fechou: o tique seguinte retoma a mesma sessão.
  fechar();
  await m.esteira.ocioso();
  await m.esteira.tique();
  await ate(() => m.chamadas.length === 2);
  assert.equal(m.chamadas[1].etapa, "grill");
  assert.equal(m.chamadas[1].primeira, false);
  assert.equal(m.chamadas[1].sessao, m.chamadas[0].sessao);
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

test("banco falha ao ler os eventos do card tomado: a vaga é solta, o card volta à fila e o tique seguinte o despacha", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let falhar = true;
  const instavel = Object.create(banco, { consultar: { value: async (sql, valores) => {
    if (falhar && /from esteira_eventos where card/.test(sql)) { falhar = false; throw new Error("conexão caiu"); }
    return banco.consultar(sql, valores);
  } } });
  const m = montar(t, instavel);
  const card = await cardEm(m, banco, { tipo: "refactor" });
  await rodada(m);
  assert.equal(falhar, false, "a falha aconteceu");
  assert.equal((await lerCard(banco, card.numero)).estado, "na-fila");
  assert.equal(m.esteira.vivo(card.numero), false);
  assert.equal(m.chamadas.length, 0);
  await rodada(m);
  assert.equal(m.chamadas.length, 1);
  assert.equal((await lerCard(banco, card.numero)).estado, "pr-pronta");
});

test("cancelar durante a checagem da base do refactor aborta a checagem", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  let sinal;
  const m = montar(t, banco, { checagem: {
    rodarChecagem: (o) => new Promise((ok) => { sinal = o.sinal; o.sinal.addEventListener("abort", () => ok({ ok: false, saida: "checagem interrompida", assinatura: "x" }), { once: true }); }),
    checagemDoBrain: async () => ({ ok: true, saida: "", assinatura: "" }),
  } });
  const card = await cardEm(m, banco, { tipo: "refactor" });
  await m.esteira.tique();
  await ate(() => sinal);
  await m.esteira.cancelar(card.numero);
  await m.esteira.ocioso();
  assert.equal(sinal.aborted, true);
  assert.equal((await lerCard(banco, card.numero)).estado, "cancelado");
  assert.equal(m.chamadas.length, 0);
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
