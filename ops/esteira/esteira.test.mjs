import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepararPasta } from "../claude-code/contas.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { eventos, lerCard, listarCards } from "./cards.mjs";
import { criarEsteira, JA_RESPONDIDA, OUTRO_CARD, PRAZO_DA_PERGUNTA, skillExiste, skillsQueFaltam } from "./esteira.mjs";

const SKILLS = ["grilling", "research-skills-matt", "domain-modeling", "to-spec", "to-tickets", "frontend-design", "prototype", "codebase-design"];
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
};

// Esteira com banco de teste, home e workspace temporários e um `rodarEtapa` falso: `rodar[etapa](o, chamada)` faz o
// papel do claude (grava arquivos na pasta do card, pergunta) e o sinal de abort derruba a rodada como o execucao faz.
function montar(t, banco, { skills = SKILLS, esteira = {}, contas = null, rodar = {}, alcanca = { ok: true }, ...extra } = {}) {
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
  const e = criarEsteira({
    raiz, banco, home, claudeCode: { rodarEtapa },
    ciclo: { alcancaRepo: async (r) => { alcances.push(r); return alcanca; } },
    sincronizar: async (o) => { syncs.push(o); return { status: "feito" }; },
    conversas: { registrar: async (p, c) => { regs.push([p, c]); return { id: c.id }; } },
    registrarPasso: (c, ev) => passos.push([c, ev]),
    temporizador: { definir: (fn, ms) => { const x = { fn, ms, vivo: true }; timers.push(x); return x; }, limpar: (x) => { if (x) x.vivo = false; } },
    ...extra,
  });
  return { raiz, home, esteira: e, chamadas, regs, syncs, passos, timers, alcances };
}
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
  assert.match(produto.texto, /Mensagens do Gustavo:\n- Inclua PDF também/);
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
