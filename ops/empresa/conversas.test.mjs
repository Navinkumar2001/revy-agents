import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { agentes, daPessoa, doProjeto, janelaDoZap, listar, MAX_MSGS, ocultar, previa, registrar, renomear, salvar, ultimasPorAgente, validar } from "./conversas.mjs";

const msgs = [{ role: "user", texto: "oi", skill: "anotar" }, { role: "assistant", texto: "olá", passos: [{ rotulo: "Lendo", ms: 3, ok: true }] }];

test("validar recusa o que o painel não desenha", () => {
  const id = randomUUID();
  assert.throws(() => validar({ id: "x", mensagens: [] }), /Conversa inválida/);
  assert.throws(() => validar({ id, projeto: "../x", mensagens: [] }), /Projeto inválido/);
  assert.throws(() => validar({ id, mensagens: [{ role: "system", texto: "x" }] }), /Mensagens inválidas/);
  assert.throws(() => validar({ id, mensagens: Array(MAX_MSGS + 1).fill({ role: "user", texto: "x" }) }), /Mensagens inválidas/);
  assert.equal(validar({ id: id.toUpperCase(), titulo: "  a \n b ", mensagens: [] }).titulo, "a b");
});

test("validar: a versão do Claude escolhida na conversa fica gravada", () => {
  assert.equal(validar({ id: randomUUID(), modelo: "claude-code:haiku", mensagens: [] }).modelo, "claude-code:haiku");
  assert.throws(() => validar({ id: randomUUID(), modelo: "claude code", mensagens: [] }), /Modelo inválido/);
});

test("validar: a conta do Claude segue a regra do nome da conta", () => {
  const id = randomUUID();
  assert.equal(validar({ id, contaClaude: "trabalho", mensagens: [] }).contaClaude, "trabalho");
  assert.equal(validar({ id, mensagens: [] }).contaClaude, null);
  for (const contaClaude of ["../x", "Trabalho", "", 3]) assert.throws(() => validar({ id, contaClaude, mensagens: [] }), /Conta do Claude inválida/);
});

test("a conta do Claude grava, lista e não some quando o navegador salva sem ela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID();
  await registrar(banco, "gustavo", { id, modelo: "claude-code", contaClaude: "trabalho", mensagens: msgs });
  assert.equal((await listar(banco, "gustavo"))[0].contaClaude, "trabalho");
  await salvar(banco, "gustavo", { id, titulo: "x", modelo: "claude-code", mensagens: msgs });
  assert.equal((await listar(banco, "gustavo"))[0].contaClaude, "trabalho");
  await salvar(banco, "gustavo", { id, titulo: "x", modelo: "claude-code", contaClaude: "pessoal", mensagens: msgs });
  assert.equal((await listar(banco, "gustavo"))[0].contaClaude, "pessoal");
  const sem = randomUUID();
  await salvar(banco, "gustavo", { id: sem, titulo: "sem conta", mensagens: msgs });
  assert.equal((await listar(banco, "gustavo")).find((c) => c.id === sem).contaClaude, undefined);
});

test("salvar e listar: só as da pessoa, com os dados extras, a mais nova primeiro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = randomUUID(), b = randomUUID();
  await salvar(banco, "gustavo", { id: a, titulo: "primeira", projeto: "obra-x", mensagens: msgs });
  await salvar(banco, "gustavo", { id: b, titulo: "segunda", mensagens: msgs.slice(0, 1) });
  await salvar(banco, "vanusa", { id: randomUUID(), titulo: "dela", mensagens: msgs });
  const lista = await listar(banco, "gustavo");
  assert.deepEqual(lista.map((c) => c.titulo), ["segunda", "primeira"]);
  assert.deepEqual(lista[1].mensagens, msgs);
  assert.equal(lista[1].projeto, "obra-x");
  assert.equal(lista[0].canal, "painel");
});

test("a tela com menos mensagens não apaga as do banco e conversa alheia não muda", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID();
  await salvar(banco, "gustavo", { id, titulo: "x", mensagens: msgs });
  await salvar(banco, "gustavo", { id, titulo: "x", mensagens: msgs.slice(0, 1) });
  assert.deepEqual((await listar(banco, "gustavo"))[0].mensagens, msgs);
  await assert.rejects(salvar(banco, "vanusa", { id, titulo: "tomada", mensagens: [] }), (e) => e.status === 404);
  assert.equal((await listar(banco, "gustavo"))[0].titulo, "x");
});

test("ocultar some da lista só para a dona; salvar de novo traz de volta", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID();
  await salvar(banco, "gustavo", { id, titulo: "x", mensagens: msgs });
  assert.deepEqual(await ocultar(banco, "vanusa", [id]), { ocultas: 0 });
  assert.deepEqual(await ocultar(banco, "gustavo", [id]), { ocultas: 1 });
  assert.deepEqual(await listar(banco, "gustavo"), []);
  await salvar(banco, "gustavo", { id, titulo: "x", mensagens: msgs });
  assert.equal((await listar(banco, "gustavo")).length, 1);
});

test("conversa do WhatsApp é só leitura no painel", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID();
  await banco.consultar("insert into conversas (id, pessoa, canal, titulo) values ($1, 'gustavo', 'telegram', 'zap')", [id]);
  await assert.rejects(salvar(banco, "gustavo", { id, titulo: "x", mensagens: [] }), (e) => e.status === 404);
  assert.equal((await listar(banco, "gustavo"))[0].canal, "telegram");
});

test("registrar: o servidor grava a troca sem o navegador, e o salvar do painel depois completa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID().toUpperCase();
  const troca = (pergunta, resposta) => [{ role: "user", texto: pergunta, skill: "anotar" }, { role: "assistant", texto: resposta, custo: 0.01, modelo: "deepseek/deepseek-chat" }];
  assert.deepEqual(await registrar(banco, "gustavo", { id, projeto: "obra-x", mensagens: troca("procure um vídeo de gritaria e abra no máximo, por favor", "Abri.") }), { id: id.toLowerCase() });
  await registrar(banco, "gustavo", { id, mensagens: troca("e o volume?", "No máximo.") });
  const [c] = await listar(banco, "gustavo");
  assert.equal(c.titulo, "procure um vídeo de gritaria e abra no m…");
  assert.equal(c.projeto, "obra-x");
  assert.equal(c.canal, "painel");
  assert.deepEqual(c.mensagens.map((m) => m.texto), ["procure um vídeo de gritaria e abra no máximo, por favor", "Abri.", "e o volume?", "No máximo."]);
  assert.equal(c.mensagens[1].custo, 0.01);
  // O navegador que recebeu a resposta manda a versão com passos e prints: ela completa a do servidor.
  const passos = [{ rotulo: "abriu o vídeo", ok: true }];
  await salvar(banco, "gustavo", { id, titulo: "meu título", mensagens: c.mensagens.map((m, i) => (i === 3 ? { ...m, passos } : m)) });
  assert.deepEqual((await listar(banco, "gustavo"))[0].mensagens, [...c.mensagens.slice(0, 3), { ...c.mensagens[3], passos }]);
  // Escondida volta a aparecer quando chega mensagem nova.
  await ocultar(banco, "gustavo", [id]);
  await registrar(banco, "gustavo", { id, mensagens: troca("de novo", "Feito.") });
  const [volta] = await listar(banco, "gustavo");
  assert.equal(volta.titulo, "meu título");
  assert.equal(volta.mensagens.length, 6);
});

test("registrar não toca conversa alheia nem do WhatsApp", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const zap = randomUUID(), dela = randomUUID();
  await banco.consultar("insert into conversas (id, pessoa, canal, titulo) values ($1, 'gustavo', 'telegram', 'zap')", [zap]);
  await salvar(banco, "vanusa", { id: dela, titulo: "dela", mensagens: msgs });
  assert.equal(await registrar(banco, "gustavo", { id: zap, mensagens: msgs }), null);
  assert.equal(await registrar(banco, "gustavo", { id: dela, mensagens: msgs }), null);
  assert.equal((await listar(banco, "gustavo"))[0].mensagens.length, 0);
  assert.equal((await listar(banco, "vanusa"))[0].mensagens.length, 2);
});

test("janelaDoZap: abertura da conversa do zap e da próxima do mesmo número; painel e alheia dão null", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const a = randomUUID(), b = randomUUID(), p = randomUUID();
  for (const [id, pessoa, canal, ms] of [[a, "ana", "telegram", 1_000_000], [b, "ana", "telegram", 5_000_000], [p, "ana", "painel", 2_000_000]])
    await banco.consultar("insert into conversas (id, pessoa, canal, criada) values ($1, $2, $3, to_timestamp($4 / 1000.0))", [id, pessoa, canal, ms]);
  assert.deepEqual(await janelaDoZap(banco, "ana", a), { criada: 1_000_000, proxima: 5_000_000, canal: "telegram" });
  assert.deepEqual(await janelaDoZap(banco, "ana", b), { criada: 5_000_000, proxima: null, canal: "telegram" });
  assert.equal(await janelaDoZap(banco, "ana", p), null);
  assert.equal(await janelaDoZap(banco, "bia", a), null);
  assert.equal(await janelaDoZap(banco, "ana", "x"), null);
});

test("janelaDoZap: a janela de uma conversa do WhatsApp termina na próxima do WhatsApp, não na do Telegram", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const [w1, t1, w2] = [randomUUID(), randomUUID(), randomUUID()];
  for (const [id, canal, ms] of [[w1, "whatsapp", 1_000_000], [t1, "telegram", 2_000_000], [w2, "whatsapp", 5_000_000]])
    await banco.consultar("insert into conversas (id, pessoa, canal, criada) values ($1, 'ana', $2, to_timestamp($3 / 1000.0))", [id, canal, ms]);
  assert.deepEqual(await janelaDoZap(banco, "ana", w1), { criada: 1_000_000, proxima: 5_000_000, canal: "whatsapp" });
  assert.deepEqual(await janelaDoZap(banco, "ana", t1), { criada: 2_000_000, proxima: null, canal: "telegram" });
  assert.deepEqual(await janelaDoZap(banco, "ana", w2), { criada: 5_000_000, proxima: null, canal: "whatsapp" });
});

// Sem banco: a linha que o banco devolve vira a janela, com o canal da conversa (é ele que filtra os cartões de aprovação).
test("janelaDoZap devolve o canal da conversa junto com a janela, sem precisar do banco", async () => {
  const consultas = [];
  const banco = { consultar: async (sql, params) => { consultas.push(sql); return { rows: [{ criada: "1000000", proxima: null, canal: "whatsapp" }] }; } };
  assert.deepEqual(await janelaDoZap(banco, "ana", randomUUID()), { criada: 1_000_000, proxima: null, canal: "whatsapp" });
  assert.match(consultas[0], /c.canal as canal|c.canals*,/);
  assert.equal(await janelaDoZap({ consultar: async () => ({ rows: [] }) }, "ana", randomUUID()), null);
});

test("conversa por agente: o histórico de cada agente é separado e as antigas continuam da Revy", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const [revy, fin, antiga, explicita] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await salvar(banco, "gustavo", { id: revy, titulo: "revy", mensagens: msgs });
  await salvar(banco, "gustavo", { id: fin, titulo: "fin", agente: "financas", mensagens: msgs });
  await registrar(banco, "gustavo", { id: explicita, agente: "revy", mensagens: msgs });
  // Conversa de antes da coluna: sem agente no banco.
  await banco.consultar("insert into conversas (id, pessoa, titulo, modelo) values ($1, 'gustavo', 'antiga', 'gpt-x')", [antiga]);
  const dela = (await listar(banco, "gustavo", { agente: "financas" })).map((c) => c.id);
  assert.deepEqual(dela, [fin]);
  const daRevy = (await listar(banco, "gustavo")).map((c) => c.id).sort();
  assert.deepEqual(daRevy, [revy, antiga, explicita].sort());
  assert.equal((await listar(banco, "gustavo", { agente: "financas" }))[0].agente, "financas");
  // 'revy' é gravado como null.
  assert.equal((await banco.consultar("select agente from conversas where id = $1", [explicita])).rows[0].agente, null);
  // Salvar de novo com outro agente não muda o dono; registrar também não.
  await salvar(banco, "gustavo", { id: fin, titulo: "fin", agente: "revy", mensagens: msgs });
  await registrar(banco, "gustavo", { id: fin, agente: "outro", mensagens: msgs });
  assert.equal((await daPessoa(banco, fin, "gustavo")).agente, "financas");
  assert.equal((await daPessoa(banco, antiga, "gustavo")).agente, null);
  assert.equal((await daPessoa(banco, antiga, "ana")), null);
  assert.equal((await listar(banco, "gustavo", { agente: "financas" })).length, 1);
});

test("validar: o agente segue a regra do slug", () => {
  assert.equal(validar({ id: randomUUID(), agente: "financas", mensagens: [] }).agente, "financas");
  assert.equal(validar({ id: randomUUID(), agente: "revy", mensagens: [] }).agente, null);
  assert.equal(validar({ id: randomUUID(), mensagens: [] }).agente, null);
  assert.throws(() => validar({ id: randomUUID(), agente: "A b", mensagens: [] }), { status: 400 });
});

test("previa: tira o markdown simples, colapsa espaços e corta em 140", () => {
  assert.equal(previa("## Título\n\n**Fechado**, veja [o link](http://x.y) e `código`.\n- item"), "Título Fechado, veja o link e código. item");
  assert.equal(previa("```js\nlet a = 1;\n```\ndepois"), "let a = 1; depois");
  assert.equal(previa("   "), "");
  const longa = previa("palavra ".repeat(60));
  assert.equal(longa.length, 140);
  assert.ok(longa.endsWith("…"));
  assert.equal(previa("<img src=x onerror=alert(1)>"), "<img src=x onerror=alert(1)>"); // o escape é da tela
});

test("agentes: todo agente que já teve conversa, de qualquer pessoa, ocultas também; a Revy (null) não", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), oculta = randomUUID();
  await registrar(banco, "gustavo", { id: oculta, agente: "divulgacao", mensagens: msgs }); await ocultar(banco, "gustavo", [oculta]);
  await registrar(banco, "ana", { id: randomUUID(), agente: "vendas", mensagens: msgs });
  await registrar(banco, "ana", { id: randomUUID(), agente: "vendas", mensagens: msgs });
  await registrar(banco, "ana", { id: randomUUID(), mensagens: msgs });
  assert.deepEqual((await agentes(banco)).sort(), ["divulgacao", "vendas"]);
});

test("ultimasPorAgente: a última mensagem de cada agente da pessoa, Revy como null, sem oculta nem de outra pessoa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const conv = (agente, mensagens) => registrar(banco, "gustavo", { id: randomUUID(), agente, mensagens });
  const velha = randomUUID();
  await registrar(banco, "gustavo", { id: velha, agente: "financas", mensagens: [{ role: "user", texto: "antiga" }] });
  await banco.consultar("update conversas set atualizada = now() - interval '2 days' where id = $1", [velha]);
  await conv("financas", [{ role: "user", texto: "quanto sobrou?" }, { role: "assistant", texto: "**Sobraram** R$ 10" }]);
  await conv(undefined, [{ role: "assistant", texto: "oi" }, { role: "user", texto: "bom dia" }]);
  // A rotina que não tinha o que avisar é mais nova que as duas e não conta, como quer que o modelo escreva o recado.
  for (const texto of ["NADA A ENVIAR", "**`Nada a enviar`.**"]) for (const agente of ["financas", undefined]) await conv(agente, [{ role: "user", texto: "rotina" }, { role: "assistant", texto }]);
  await conv("vazio", []);
  const oculta = randomUUID();
  await registrar(banco, "gustavo", { id: oculta, agente: "agenda", mensagens: [{ role: "user", texto: "segredo" }] });
  await ocultar(banco, "gustavo", [oculta]);
  await registrar(banco, "ana", { id: randomUUID(), agente: "vendas", mensagens: [{ role: "user", texto: "da ana" }] });
  const u = await ultimasPorAgente(banco, "gustavo");
  assert.deepEqual(Object.keys(u).sort(), ["financas", "revy"]);
  assert.deepEqual(Object.keys(u.financas).sort(), ["minha", "quando", "texto"]);
  assert.equal(u.financas.texto, "Sobraram R$ 10");
  assert.equal(u.financas.minha, false);
  assert.equal(u.revy.texto, "bom dia");
  assert.equal(u.revy.minha, true);
  assert.ok(Date.now() - Date.parse(u.financas.quando) < 60_000, "vale a conversa mais nova, não a de dois dias atrás");
});

test("registrar com título: vale ao criar; depois a conversa só cresce e o título fica", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID();
  await registrar(banco, "gustavo", { id, agente: "prospeccao", mensagens: [{ role: "user", texto: "Enfileirar as aberturas do dia", rotina: { nome: "Manhã" } }] }, { titulo: "Rotina: Manhã — 17/12" });
  await registrar(banco, "gustavo", { id, agente: "prospeccao", mensagens: [{ role: "assistant", texto: "Feito." }] }, { titulo: "outro" });
  const [c] = await listar(banco, "gustavo", { agente: "prospeccao" });
  assert.equal(c.titulo, "Rotina: Manhã — 17/12");
  assert.deepEqual(c.mensagens.map((m) => m.rotina?.nome ?? m.texto), ["Manhã", "Feito."]);
  const sem = randomUUID();
  await registrar(banco, "gustavo", { id: sem, titulo: "ignorado", mensagens: [{ role: "user", texto: "oi tudo bem" }] });
  assert.equal((await listar(banco, "gustavo")).find((x) => x.id === sem).titulo, "oi tudo bem");
});

test("renomear com `de`: só troca se o título ainda é aquele (a esteira não passa por cima do nome que o dono deu)", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID();
  await registrar(banco, "gustavo", { id, agente: "dev", mensagens: [{ role: "user", texto: "No repo acme/app: faça X" }] }, { titulo: "Faça X" });
  assert.equal((await listar(banco, "gustavo", { agente: "dev" }))[0].titulo, "Faça X");
  assert.deepEqual(await renomear(banco, "gustavo", id, "Tela X", { de: "Faça X" }), { id, titulo: "Tela X" });
  await renomear(banco, "gustavo", id, "Meu nome");
  await assert.rejects(renomear(banco, "gustavo", id, "Outro do Grill", { de: "Tela X" }), (e) => e.status === 404);
  assert.equal((await listar(banco, "gustavo", { agente: "dev" }))[0].titulo, "Meu nome");
});

test("renomear: o título do dono fica, e o salvar do painel (que manda o começo da pergunta) não o troca", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const id = randomUUID();
  await salvar(banco, "gustavo", { id, titulo: "oi", agente: "financas", mensagens: msgs });
  assert.equal((await listar(banco, "gustavo", { agente: "financas" }))[0].tituloProprio, undefined);
  assert.deepEqual(await renomear(banco, "gustavo", id.toUpperCase(), "  Fechamento \n de novembro "), { id, titulo: "Fechamento de novembro" });
  await salvar(banco, "gustavo", { id, titulo: "oi", agente: "financas", mensagens: [...msgs, { role: "user", texto: "e agora?" }] });
  const [c] = await listar(banco, "gustavo", { agente: "financas" });
  assert.equal(c.titulo, "Fechamento de novembro"); assert.equal(c.tituloProprio, true); assert.equal(c.mensagens.length, 3);
  await registrar(banco, "gustavo", { id, agente: "financas", mensagens: [{ role: "assistant", texto: "certo" }] });
  assert.equal((await listar(banco, "gustavo", { agente: "financas" }))[0].titulo, "Fechamento de novembro");
  // Outra pessoa, id ruim e título vazio ou longo: recusa, e nada muda.
  await assert.rejects(renomear(banco, "vanusa", id, "tomada"), (e) => e.status === 404);
  await assert.rejects(renomear(banco, "gustavo", "x", "a"), (e) => e.status === 400);
  for (const titulo of ["", "  ", "x".repeat(81), "a\u0007b", null]) await assert.rejects(renomear(banco, "gustavo", id, titulo), (e) => e.status === 400, JSON.stringify(titulo));
  assert.equal((await listar(banco, "gustavo", { agente: "financas" }))[0].titulo, "Fechamento de novembro");
  // A conversa da Revy (agente null) também.
  const daRevy = randomUUID();
  await salvar(banco, "gustavo", { id: daRevy, titulo: "oi", mensagens: msgs });
  await renomear(banco, "gustavo", daRevy, "Da Revy");
  assert.equal((await listar(banco, "gustavo")).find((x) => x.id === daRevy).titulo, "Da Revy");
});

test("doProjeto: de qualquer agente, só as da pessoa e do projeto, sem as escondidas", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const [a, b, c, d] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await salvar(banco, "gustavo", { id: a, titulo: "um", projeto: "obra", mensagens: msgs });
  await salvar(banco, "gustavo", { id: b, titulo: "dois", projeto: "obra", agente: "zelador", mensagens: msgs });
  await salvar(banco, "gustavo", { id: c, titulo: "outro", projeto: "loja", mensagens: msgs });
  await salvar(banco, "bia", { id: d, titulo: "da bia", projeto: "obra", mensagens: msgs });
  assert.deepEqual((await doProjeto(banco, "gustavo", "obra")).map((x) => [x.titulo, x.agente]), [["dois", "zelador"], ["um", null]]);
  await ocultar(banco, "gustavo", [b]);
  assert.deepEqual((await doProjeto(banco, "gustavo", "obra")).map((x) => x.id), [a]);
});

