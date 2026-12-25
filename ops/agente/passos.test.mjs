import { NOTA_DA_RESPOSTA } from "./fala-de-agente.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_ARQUIVO, MAX_TEXTO, arquivoDoNavegador, criarEsperas, criarMedidor, criarParciais, eventoDeTool, ultimaResposta, usoDe, anoteiDaSaida, lerPassos, lerTurnoAtual, lerTurnos, pensamentoDe, registrarPasso, rotuloDaTool, textoCruVisivel, textoDe } from "./passos.mjs";

test("rótulos: tools conhecidas em português comum, desconhecida vira Trabalhando", () => {
  assert.equal(rotuloDaTool("brain__listar"), "Lendo as anotações");
  assert.equal(rotuloDaTool("brain_gustavo__ler"), "Lendo as anotações");
  assert.equal(rotuloDaTool("brain__propor"), "Anotando");
  assert.equal(rotuloDaTool("brain_gustavo__propor_skill"), "Propondo uma skill");
  assert.equal(rotuloDaTool("brain_ana__recusou_skill"), "Anotando que não quer a skill");
  assert.equal(rotuloDaTool("brain_gustavo__gerar_arquivo"), "Gerando o arquivo");
  assert.equal(rotuloDaTool("brain_gustavo__rodar"), "Rodando um comando");
  assert.equal(rotuloDaTool("brain_gustavo__crons"), "Olhando os lembretes");
  assert.equal(rotuloDaTool("web_search"), "Pesquisando na web");
  assert.equal(rotuloDaTool("web_fetch"), "Lendo uma página");
  assert.equal(rotuloDaTool("read"), "Lendo arquivos");
  assert.equal(rotuloDaTool("GMAIL_FETCH_EMAILS"), "Lendo o e-mail");
  assert.equal(rotuloDaTool("composio__gmail_send_email"), "Mandando o e-mail");
  assert.equal(rotuloDaTool("GMAIL_REPLY_TO_THREAD"), "Mandando o e-mail");
  assert.equal(rotuloDaTool("GOOGLECALENDAR_LIST_EVENTS"), "Olhando a agenda");
  assert.equal(rotuloDaTool("GITHUB_LIST_PULL_REQUESTS"), "Olhando o GitHub");
  assert.equal(rotuloDaTool("GITHUB_CREATE_AN_ISSUE"), "Mexendo no GitHub");
  assert.equal(rotuloDaTool("LINEAR_LIST_ISSUES"), "Olhando o Linear");
  assert.equal(rotuloDaTool("LINKEDIN_GET_MY_INFO"), "Olhando o LinkedIn");
  assert.equal(rotuloDaTool("GOOGLEDRIVE_FIND_FILE"), "Olhando o Drive");
  assert.equal(rotuloDaTool("exec"), "Rodando um comando");
  assert.equal(rotuloDaTool("gerar_pdf"), "Gerando o arquivo");
  assert.equal(rotuloDaTool("coisa_nova"), "Trabalhando");
  assert.equal(rotuloDaTool("x<script>"), "Trabalhando");
  assert.equal(rotuloDaTool("tool_search"), "Procurando a ferramenta");
  assert.equal(rotuloDaTool("tool_describe"), "Procurando a ferramenta");
});

test("tool_call ganha o rótulo da tool que ele chama, e sem id fica com o próprio nome", () => {
  assert.equal(eventoDeTool("inicio", { toolName: "tool_call", toolCallId: "c", params: { id: "mcp:composio:composio__GMAIL_SEND_EMAIL", args: { subject: "x" } } }).rotulo, "Mandando o e-mail");
  const sem = eventoDeTool("fim", { toolName: "tool_call", toolCallId: "c", durationMs: 5, error: "x" });
  assert.equal(sem.rotulo, "Trabalhando"); assert.equal(sem.tool, "tool_call");
});

test("evento de tool sem argumento conhecido leva só rótulo, nome, duração e ok", () => {
  const ini = eventoDeTool("inicio", { toolName: "web_search", toolCallId: "c1", params: { segredo: "X" } });
  assert.deepEqual(ini, { tipo: "passo", fase: "inicio", id: "c1", tool: "web_search", rotulo: "Pesquisando na web" });
  const fim = eventoDeTool("fim", { toolName: "web_search", toolCallId: "c1", durationMs: 812.4, error: "falhou", params: { k: "SEGREDO" } });
  assert.equal(fim.ok, false); assert.equal(fim.ms, 812);
  assert.ok(!JSON.stringify(fim).includes("SEGREDO"));
});

test("eventoDeTool: o argumento vai só no detalhe, o rótulo fica em português comum", () => {
  const ev = eventoDeTool("inicio", { toolName: "exec", toolCallId: "e1", params: { command: "ls -la\necho oi" } });
  assert.equal(ev.rotulo, "Rodando um comando");
  assert.equal(ev.detalhe, "ls -la\necho oi");
  assert.equal(eventoDeTool("inicio", { toolName: "read", params: { path: "a/b.md" } }).rotulo, "Lendo arquivos");
  assert.equal(eventoDeTool("inicio", { toolName: "edit", params: { path: "a.md" } }).rotulo, "Editando arquivos");
  assert.equal(eventoDeTool("inicio", { toolName: "web_fetch", params: { url: "https://x.io" } }).rotulo, "Lendo uma página");
  assert.equal(eventoDeTool("inicio", { toolName: "web_search", params: { query: "gatos" } }).rotulo, "Pesquisando na web");
  const mcp = eventoDeTool("inicio", { toolName: "tool_call", params: { id: "mcp:composio:composio__GMAIL_SEND_EMAIL", args: { to: "a@b.c" } } });
  assert.equal(mcp.rotulo, "Mandando o e-mail");
  assert.equal(mcp.detalhe, "a@b.c");
  const brain = eventoDeTool("inicio", { toolName: "brain_ana__ler", params: { caminho: "Spaces/x.md" } });
  assert.equal(brain.detalhe, "Spaces/x.md");
  assert.equal(brain.rotulo, "Lendo as anotações");
  assert.equal(eventoDeTool("inicio", { toolName: "brain_gustavo__prospeccao_pedir", params: { texto: "roda" } }).rotulo, "Pedindo à prospecção");
  const rotulo = (nome) => eventoDeTool("inicio", { toolName: nome, params: {} }).rotulo;
  assert.equal(rotulo("prospeccao_agente__buscar"), "Buscando lojas no Maps");
  assert.equal(rotulo("prospeccao_agente__rascunho_nicho"), "Escrevendo um rascunho");
  assert.equal(rotulo("prospeccao_agente__pesquisar_nicho"), "Pesquisando o nicho");
  assert.equal(rotulo("prospeccao_agente__fila"), "Olhando a prospecção");
});

test("eventoDeTool: fim traz a saída de result com content[].text", () => {
  const f = (result) => eventoDeTool("fim", { toolName: "exec", toolCallId: "e", durationMs: 1, result, params: { command: "x" } });
  assert.equal(f("ok").saida, "ok");
  assert.equal(f({ content: [{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }] }).saida, "a\nb");
  assert.equal(f({ n: 1 }).saida, '{"n":1}');
  assert.equal(f(undefined).saida, undefined);
  assert.equal(f("x".repeat(100000)).saida.length, 64 * 1024);
});

test("textoDe: junta os blocos text e ignora thinking", () => {
  assert.equal(textoDe({ content: [{ type: "thinking", thinking: "hm" }, { type: "text", text: "Vou ver." }, { type: "toolCall", name: "x" }, { type: "text", text: "Pronto." }] }), "Vou ver.\nPronto.");
  assert.equal(textoDe({ content: "oi" }), "oi");
  assert.equal(textoDe(undefined), "");
});

test("pensamento: só blocos thinking da resposta", () => {
  assert.equal(pensamentoDe({ content: [{ type: "thinking", thinking: " Vou ver. " }, { type: "text", text: "oi" }] }), "Vou ver.");
  assert.equal(pensamentoDe({ content: [{ type: "text", text: "oi" }] }), "");
  assert.equal(pensamentoDe(undefined), "");
});

test("evento de tool que lê SKILL.md leva só o nome da skill, nunca o caminho", () => {
  const ini = eventoDeTool("inicio", { toolName: "brain_ana__ler", toolCallId: "s1", params: { caminho: "Skills/fonte/SKILL.md" } });
  assert.equal(ini.skill, "fonte");
  assert.ok(!JSON.stringify(ini).includes("Skills/"));
  const outro = eventoDeTool("inicio", { toolName: "brain_ana__ler", toolCallId: "s2", params: { caminho: "Spaces/acme/MEMORY.md" } });
  assert.equal(outro.skill, undefined);
  const readComPath = eventoDeTool("inicio", { toolName: "read", toolCallId: "s3", params: { path: "Skills/fonte/SKILL.md" } });
  assert.equal(readComPath.skill, "fonte");
  assert.ok(!JSON.stringify(readComPath).includes("Skills/"));
});

test("arquivo de eventos: lê só linhas completas e continua de onde parou", () => {
  const estado = mkdtempSync(join(tmpdir(), "passos-"));
  assert.deepEqual(lerPassos(estado, "s1", -1), { pos: 0, eventos: [] });
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 1 });
  registrarPasso(estado, "s1", eventoDeTool("inicio", { toolName: "read", toolCallId: "a" }), { agora: 2 });
  const marca = lerPassos(estado, "s1", -1).pos;
  assert.ok(marca > 0);
  assert.deepEqual(lerPassos(estado, "s1", marca).eventos, []);
  registrarPasso(estado, "s1", { tipo: "fim", ok: true }, { agora: 3 });
  const a = lerPassos(estado, "s1", marca);
  assert.deepEqual(a.eventos.map(e => e.tipo), ["fim"]);
  // linha pela metade não sai até fechar
  appendFileSync(join(estado, "passos", "s1.jsonl"), '{"tipo":"passo"');
  assert.deepEqual(lerPassos(estado, "s1", a.pos), { pos: a.pos, eventos: [] });
  appendFileSync(join(estado, "passos", "s1.jsonl"), ',"fase":"fim"}\n');
  assert.equal(lerPassos(estado, "s1", a.pos).eventos[0].fase, "fim");
  assert.equal(lerPassos(estado, "../x", -1).pos, 0); // nome da sessão não escapa da pasta
});

test("arquivo grande é zerado ao começar um turno", () => {
  const estado = mkdtempSync(join(tmpdir(), "passos-"));
  registrarPasso(estado, "s", { tipo: "inicio" });
  writeFileSync(join(estado, "passos", "s.jsonl"), "x".repeat(MAX_ARQUIVO + 1));
  registrarPasso(estado, "s", { tipo: "inicio" });
  assert.ok(lerPassos(estado, "s", -1).pos < 200);
});

test("print e PDF do navegador saem só com o nome: com pasta, cairiam onde o painel não mostra", () => {
  const ev = (toolName, filename) => ({ toolName, params: { type: "png", ...(filename !== undefined && { filename }) } });
  assert.deepEqual(arquivoDoNavegador(ev("playwright__browser_take_screenshot", ".openclaw/tmp/teste.png")), { params: { type: "png", filename: "teste.png" } });
  assert.deepEqual(arquivoDoNavegador(ev("playwright__browser_pdf_save", "C:\\x\\privado\\gustavo\\rel.pdf")), { params: { type: "png", filename: "rel.pdf" } });
  for (const [tool, nome] of [["playwright__browser_take_screenshot", "teste.png"], ["brain_gustavo__gerar_arquivo", "a/b.png"], ["brain_gustavo__gerar_arquivo", undefined]])
    assert.equal(arquivoDoNavegador(ev(tool, nome)), undefined, `${tool} ${nome}`);
});

test("print e PDF sem nome ganham nome com data: sem nome, cairiam na pasta temporária dos snapshots", () => {
  const agora = new Date("2026-10-19T01:16:15.277Z");
  assert.deepEqual(arquivoDoNavegador({ toolName: "playwright__browser_take_screenshot", params: { type: "png" } }, agora), { params: { type: "png", filename: "prints/print-2026-10-19T01-16-15-277.png" } });
  assert.deepEqual(arquivoDoNavegador({ toolName: "playwright__browser_take_screenshot", params: { type: "jpeg", filename: " " } }, agora), { params: { type: "jpeg", filename: "prints/print-2026-10-19T01-16-15-277.jpeg" } });
  assert.deepEqual(arquivoDoNavegador({ toolName: "playwright__browser_pdf_save" }, agora), { params: { filename: "pagina-2026-10-19T01-16-15-277.pdf" } });
});

test("print de acompanhamento que deu certo vira evento; com erro, com outro nome ou de outra tool, não", async () => {
  const { eventoDePrint } = await import("./passos.mjs");
  const ok = { toolName: "playwright__browser_take_screenshot", params: { filename: "prints/print-2026-10-19T01-16-15-277.png" } };
  assert.deepEqual(eventoDePrint(ok), { tipo: "print", nome: "prints/print-2026-10-19T01-16-15-277.png" });
  for (const ruim of [{ ...ok, error: "x" }, { ...ok, params: { filename: "tela.png" } }, { ...ok, params: { filename: "prints/../x.png" } }, { ...ok, toolName: "playwright__browser_click" }]) assert.equal(eventoDePrint(ruim), null);
});

test("registrarPasso mascara antes de cortar", () => {
  const estado = mkdtempSync(join(tmpdir(), "passos-mask-"));
  const segredo = "Zq9XkL2mNp7RvT4wYb8H";
  const saida = "a".repeat(4090) + segredo + "b".repeat(5000 - 4090 - segredo.length);
  registrarPasso(estado, "s1", { tipo: "passo", rotulo: "x", detalhe: `cat .env ${segredo}`, saida }, { segredos: [segredo] });
  const bruto = readFileSync(join(estado, "passos", "s1.jsonl"), "utf8");
  for (let i = 0; i + 8 <= segredo.length; i++) assert.ok(!bruto.includes(segredo.slice(i, i + 8)));
  assert.ok(bruto.includes("•••"));
  const e = JSON.parse(bruto);
  assert.ok(Buffer.byteLength(e.saida) <= 4096);
});

test("registrarPasso sem campos novos grava como antes", () => {
  const estado = mkdtempSync(join(tmpdir(), "passos-mask-"));
  registrarPasso(estado, "s2", { tipo: "passo", rotulo: "Lendo documentos" }, { agora: 5, segredos: ["abcdefgh"] });
  assert.equal(readFileSync(join(estado, "passos", "s2.jsonl"), "utf8"), '{"t":5,"tipo":"passo","rotulo":"Lendo documentos"}\n');
});

test("registrarPasso mascara o segredo que veio dentro do rótulo", () => {
  const estado = mkdtempSync(join(tmpdir(), "passos-mask-"));
  const segredo = "Zq9XkL2mNp7RvT4wYb8H";
  registrarPasso(estado, "s3", { tipo: "passo", fase: "fim", rotulo: `Rodando: curl -H "Authorization: ${segredo}"` }, { segredos: [segredo] });
  const bruto = readFileSync(join(estado, "passos", "s3.jsonl"), "utf8");
  for (let i = 0; i + 8 <= segredo.length; i++) assert.ok(!bruto.includes(segredo.slice(i, i + 8)));
  assert.ok(bruto.includes("•••"));
});

test("tool sem frase própria: o nome dela vai no detalhe, antes do argumento", () => {
  assert.equal(eventoDeTool("inicio", { toolName: "pluggy__listar_contas", toolCallId: "p", params: {} }).detalhe, "pluggy__listar_contas");
  assert.equal(eventoDeTool("inicio", { toolName: "pluggy__extrato", toolCallId: "p", params: { conta: "itau" } }).detalhe, "pluggy__extrato · itau");
  assert.equal(eventoDeTool("inicio", { toolName: "tool_call", toolCallId: "p", params: { id: "mcp:composio:composio__NOTION_SEARCH", args: { query: "ata" } } }).detalhe, "composio__NOTION_SEARCH · ata");
  assert.equal(eventoDeTool("inicio", { toolName: "web_search", toolCallId: "p", params: { query: "x" } }).detalhe, "x");
});

test("lerTurnoAtual: devolve os eventos desde o último inicio e a posição do fim, para retomar um turno depois do F5", (t) => {
  const estado = mkdtempSync(join(tmpdir(), "passos-turno-")); t.after(() => rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.deepEqual(lerTurnoAtual(estado, "s1"), { pos: 0, eventos: [] });
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 1 });
  registrarPasso(estado, "s1", { tipo: "passo", fase: "inicio", id: "a", rotulo: "velho" }, { agora: 2 });
  registrarPasso(estado, "s1", { tipo: "fim" }, { agora: 3 });
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 4 });
  registrarPasso(estado, "s1", { tipo: "aprovacao", id: "a1b2c3d4e5f60718", titulo: "Mandar e-mail?" }, { agora: 5 });
  const r = lerTurnoAtual(estado, "s1");
  assert.deepEqual(r.eventos.map((e) => e.tipo), ["inicio", "aprovacao"]);
  assert.equal(r.pos, lerPassos(estado, "s1", -1).pos);
  // Turno já acabado: nada a retomar.
  registrarPasso(estado, "s1", { tipo: "fim" }, { agora: 6 });
  assert.deepEqual(lerTurnoAtual(estado, "s1").eventos, []);
});

test("parcial: só o último fica guardado, sai no fim de cada leitura e some quando chega outro evento", (t) => {
  const estado = mkdtempSync(join(tmpdir(), "passos-parcial-")); t.after(() => rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 1 });
  const marca = lerPassos(estado, "s1", -1).pos;
  registrarPasso(estado, "s1", { tipo: "parcial", texto: "Olá" }, { agora: 2 });
  registrarPasso(estado, "s1", { tipo: "parcial", texto: "Olá, tudo" }, { agora: 3 });
  assert.equal(lerPassos(estado, "s1", -1).pos, marca, "o parcial não entra no arquivo do turno");
  assert.deepEqual(lerPassos(estado, "s1", marca), { pos: marca, eventos: [{ t: 3, tipo: "parcial", texto: "Olá, tudo" }] });
  assert.deepEqual(lerTurnoAtual(estado, "s1").eventos.map((e) => e.texto ?? e.tipo), ["inicio", "Olá, tudo"]);
  assert.deepEqual(lerPassos(estado, "s1", -1).eventos, [], "só a posição, como antes");
  registrarPasso(estado, "s1", { tipo: "texto", texto: "Olá, tudo bem?" }, { agora: 4 });
  assert.deepEqual(lerPassos(estado, "s1", marca).eventos.map((e) => e.tipo), ["texto"]);
});

test("parcial: resposta de 20 mil caracteres não passa de MAX_TEXTO nem faz o arquivo do turno passar de MAX_ARQUIVO; segredo sai mascarado", (t) => {
  const estado = mkdtempSync(join(tmpdir(), "passos-parcial-")); t.after(() => rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const segredo = "Zq9XkL2mNp7RvT4wYb8H";
  registrarPasso(estado, "s1", { tipo: "inicio" });
  let texto = segredo;
  while (texto.length < 20_000) { texto += "x".repeat(100); registrarPasso(estado, "s1", { tipo: "parcial", texto }, { segredos: [segredo] }); }
  registrarPasso(estado, "s1", { tipo: "fim", ok: true });
  assert.ok(lerPassos(estado, "s1", -1).pos < MAX_ARQUIVO);
  registrarPasso(estado, "s1", { tipo: "inicio" });
  registrarPasso(estado, "s1", { tipo: "parcial", texto }, { segredos: [segredo] });
  const [p] = lerTurnoAtual(estado, "s1").eventos.filter((e) => e.tipo === "parcial");
  assert.equal(p.texto.length, MAX_TEXTO);
  assert.ok(!p.texto.includes(segredo) && p.texto.includes("•••"));
});

test("aprender: rótulo em português e a linha Anotei sai do dado da ferramenta", () => {
  for (const nome of ["brain_ana__aprender", "brain__aprender", "mcp__memoria__aprender"]) assert.equal(rotuloDaTool(nome.replace(/^mcp__/, "")), "Anotando uma preferência", nome);
  const params = { texto: "sem emoji", vale: "geral", entrada: "ana" };
  const ok = eventoDeTool("fim", { toolName: "brain_ana__aprender", params, result: { content: [{ type: "text", text: "Anotei: sem emoji\nSe a conversa não mostrar os passos, termine com: Anotei: sem emoji" }] } });
  assert.equal(ok.anotei, "sem emoji");
  assert.equal(ok.detalhe, "sem emoji");
  // Repetição, recusa e erro não geram a linha.
  assert.equal(eventoDeTool("fim", { toolName: "brain_ana__aprender", params, result: "Já estava anotado: sem emoji." }).anotei, undefined);
  assert.equal(eventoDeTool("fim", { toolName: "brain_ana__aprender", params, error: "x", result: "Anotei: sem emoji" }).anotei, undefined);
  assert.equal(eventoDeTool("fim", { toolName: "brain_ana__ler", params: {}, result: "Anotei: texto" }).anotei, undefined);
  assert.equal(anoteiDaSaida("mcp__memoria__aprender", "Anotei: usa reais"), "usa reais");
});

test("registrarPasso mascara e corta a linha Anotei", () => {
  const estado = mkdtempSync(join(tmpdir(), "passos-"));
  try {
    registrarPasso(estado, "s1", { tipo: "passo", fase: "fim", anotei: "x".repeat(500) });
    assert.equal(lerPassos(estado, "s1", 0).eventos[0].anotei.length, 300);
  } finally { rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test("ajudante no OpenClaw: abrir é 'Delegando uma parte' com o modelo na frente da tarefa", () => {
  const spawn = { task: "Leia a pasta A\ne resuma", label: "Pasta A", collect: true };
  const ini = eventoDeTool("inicio", { toolName: "sessions_spawn", toolCallId: "s", params: spawn }, { modelo: "deepseek-v4.1-flash" });
  assert.equal(ini.rotulo, "Delegando uma parte");
  assert.equal(ini.detalhe, "DeepSeek: Pasta A");
  // Sem label, a primeira linha da tarefa; o modelo pedido na chamada vence o da sessão; sem modelo, só a tarefa.
  assert.equal(eventoDeTool("inicio", { toolName: "sessions_spawn", params: { task: "Leia a pasta A\ne resuma", model: "opencode-go/muse-ember-1.1" } }, { modelo: "deepseek-v4.1-flash" }).detalhe, "Ember: Leia a pasta A");
  assert.equal(eventoDeTool("inicio", { toolName: "sessions_spawn", params: spawn }).detalhe, "Pasta A");
  // Pelo envelope do toolSearch, o mesmo passo.
  assert.equal(eventoDeTool("inicio", { toolName: "tool_call", params: { id: "sessions_spawn", args: spawn } }, { modelo: "deepseek-v4.1-flash" }).detalhe, "DeepSeek: Pasta A");
});

test("ajudante no OpenClaw: a espera é 'Esperando as partes', com quantas partes e quantas voltaram", () => {
  const params = { ids: ["a", "b", "c"], timeoutSeconds: 60 };
  const ini = eventoDeTool("inicio", { toolName: "agents_wait", params });
  assert.equal(ini.rotulo, "Esperando as partes");
  assert.equal(ini.detalhe, "3 partes");
  assert.equal(eventoDeTool("inicio", { toolName: "agents_wait", params: { ids: ["a"] } }).detalhe, "1 parte");
  // O resultado (AgentsWaitResult do OpenClaw) diz quais voltaram prontas; timeout e falha não contam.
  const espera = { completed: [{ runId: "a", status: "done", result: "x" }, { runId: "b", status: "timeout", result: "" }], pending: ["c"] };
  assert.equal(eventoDeTool("fim", { toolName: "agents_wait", params, result: { content: [{ type: "text", text: JSON.stringify(espera) }] } }).detalhe, "1 de 3 partes voltaram");
  assert.equal(eventoDeTool("fim", { toolName: "agents_wait", params, result: { content: [], details: espera } }).detalhe, "1 de 3 partes voltaram");
  assert.equal(eventoDeTool("fim", { toolName: "tool_call", params: { id: "agents_wait", args: params }, result: JSON.stringify(espera) }).detalhe, "1 de 3 partes voltaram");
  // Resultado que não se lê (erro, texto solto): fica a conta da chamada.
  assert.equal(eventoDeTool("fim", { toolName: "agents_wait", params, error: "x", result: "falhou" }).detalhe, "3 partes");
});

test("perguntar_ao_agente: o rótulo diz a quem a pergunta foi, o detalhe é o pedido e a saída é a resposta", () => {
  const params = { agente: "  Desenvolvedor\n", pedido: "Como está o card 12?" };
  const ini = eventoDeTool("inicio", { toolName: "brain_gustavo__perguntar_ao_agente", toolCallId: "d1", params });
  assert.equal(ini.rotulo, "Perguntei ao Desenvolvedor");
  assert.equal(ini.detalhe, "Como está o card 12?");
  const fim = eventoDeTool("fim", { toolName: "brain_gustavo__perguntar_ao_agente", toolCallId: "d1", durationMs: 4000, params, result: { content: [{ type: "text", text: "Está em revisão." }] } });
  assert.equal(fim.rotulo, "Perguntei ao Desenvolvedor");
  assert.equal(fim.saida, "Está em revisão.");
  assert.equal(rotuloDaTool("brain__perguntar_ao_agente"), "Perguntando a um agente");
});

test("perguntar_ao_agente: mostra o nome resolvido; recusa vira 'Não consegui perguntar' com o motivo", () => {
  const ev = { toolName: "brain_ana__perguntar_ao_agente", toolCallId: "d2" };
  const achou = eventoDeTool("inicio", { ...ev, params: { agente: "desenvolvedor", pedido: "oi" } }, { alvoDe: () => ({ ok: true, id: "dev", nome: "Desenvolvedor" }) });
  assert.equal(achou.rotulo, "Perguntei ao Desenvolvedor");
  assert.equal(achou.detalhe, "oi");
  const nega = eventoDeTool("fim", { ...ev, params: { agente: "Zé", pedido: "oi" }, result: "Você ainda não tem acesso ao Zé. Peça ao dono." }, { alvoDe: () => ({ ok: false, texto: "Você ainda não tem acesso ao Zé. Peça ao dono." }) });
  assert.equal(nega.rotulo, "Não consegui perguntar ao Zé");
  assert.equal(nega.detalhe, "Você ainda não tem acesso ao Zé. Peça ao dono.");
  const quebra = eventoDeTool("inicio", { ...ev, params: { agente: "Zé", pedido: "oi" } }, { alvoDe: () => { throw new Error("x"); } });
  assert.equal(quebra.rotulo, "Perguntei ao Zé");
});

test("trace: o fim da tool leva desde (hora do fim menos a duração) só quando sabe a hora; WhatsApp também", () => {
  const fim = eventoDeTool("fim", { toolName: "exec", toolCallId: "a", durationMs: 1500.4, params: { command: "ls" } }, { agora: 10_000 });
  assert.equal(fim.ms, 1500); assert.equal(fim.desde, 8500);
  assert.ok(!("desde" in eventoDeTool("fim", { toolName: "exec", toolCallId: "a", durationMs: 1500 })));
  assert.ok(!("desde" in eventoDeTool("fim", { toolName: "exec", toolCallId: "a" }, { agora: 10_000 })));
  assert.equal(eventoDeTool("fim", { toolName: "whatsapp_pessoal__ler_conversa", toolCallId: "z", durationMs: 200 }, { agora: 1000 }).desde, 800);
});

test("usoDe: OpenClaw e Anthropic nos nomes do painel; tudo zero ou ausente é não medido", () => {
  assert.deepEqual(usoDe({ input: 12, output: 30, cacheRead: 4000, cacheWrite: 0, totalTokens: 4042 }), { entrada: 12, saida: 30, cacheLido: 4000, cacheEscrito: 0 });
  assert.deepEqual(usoDe({ input_tokens: 5, output_tokens: 7 }), { entrada: 5, saida: 7 });
  assert.deepEqual(usoDe({ input: 0, output: 0 }), {});
  assert.deepEqual(usoDe({ input: -3, output: "9" }), {});
  assert.deepEqual(usoDe(null), {});
});

test("criarMedidor: cada volta do modelo com tempo e tokens; o resumo soma, conta tools e erros e nunca traz custo", () => {
  let t = 1000;
  const m = criarMedidor(() => t);
  t = 1200; assert.deepEqual(m.modeloInicio(), { tipo: "modelo", fase: "inicio", id: "modelo-1", desde: 1200 });
  t = 4200; assert.deepEqual(m.modeloFim({ usage: { input: 100, output: 20, cacheRead: 9000, cacheWrite: 50 } }), { tipo: "modelo", fase: "fim", id: "modelo-1", desde: 1200, ms: 3000, entrada: 100, saida: 20, cacheLido: 9000, cacheEscrito: 50 });
  assert.equal(m.modeloFim({}), null, "sem chamada aberta, nada");
  m.tool(true); m.tool(false);
  t = 5000; m.modeloInicio();
  t = 6000; assert.deepEqual(m.modeloFim({ usage: { input: 0, output: 0 } }), { tipo: "modelo", fase: "fim", id: "modelo-2", desde: 5000, ms: 1000 });
  t = 37_000;
  assert.deepEqual(m.resumo(), { tipo: "resumo", ms: 36_000, chamadas: 2, ferramentas: 2, erros: 1, entrada: 100, saida: 20, cacheLido: 9000, cacheEscrito: 50 });
  // Resposta sem usage na mensagem: vale o usage do próprio llm_output (o gateway informa o total da tentativa).
  const g = criarMedidor(() => 0); g.modeloInicio();
  assert.deepEqual(g.modeloFim({ content: [] }, { input: 40, output: 12, cacheRead: 15_000, total: 15_052 }), { tipo: "modelo", fase: "fim", id: "modelo-1", desde: 0, ms: 0, entrada: 40, saida: 12, cacheLido: 15_000 });
  g.modeloInicio();
  assert.equal(g.modeloFim({ usage: { input: 5, output: 1 } }, { input: 999 }).entrada, 5, "o da mensagem vale mais");
  const a = criarMedidor(() => 0); assert.equal(a.aberta(), false); a.modeloInicio(); assert.equal(a.aberta(), true); a.modeloFim({}); assert.equal(a.aberta(), false);
  assert.deepEqual(ultimaResposta([{ role: "assistant", usage: { input: 1 } }, { role: "user" }, { role: "assistant", usage: { input: 2 } }, { role: "toolResult" }]), { role: "assistant", usage: { input: 2 } });
  assert.equal(ultimaResposta(undefined), null);
  // Sem usage em nenhuma volta, o resumo vai sem tokens (não zero).
  const s = criarMedidor(() => 0); s.modeloInicio(); s.modeloFim({});
  assert.deepEqual(s.resumo(), { tipo: "resumo", ms: 0, chamadas: 1, ferramentas: 0, erros: 0 });
});

test("lerTurnos: os turnos acabados da conversa, cada um com os eventos do inicio ao fim, do mais velho ao mais novo", (t) => {
  const estado = mkdtempSync(join(tmpdir(), "passos-turnos-")); t.after(() => rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.deepEqual(lerTurnos(estado, "s1"), []);
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 10 });
  registrarPasso(estado, "s1", { tipo: "etapa", etapa: "dev" }, { agora: 11 });
  registrarPasso(estado, "s1", { tipo: "passo", fase: "fim", id: "a", rotulo: "x", ms: 5 }, { agora: 15 });
  registrarPasso(estado, "s1", { tipo: "fim" }, { agora: 20 });
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 30 });
  registrarPasso(estado, "s1", { tipo: "fim" }, { agora: 40 });
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 50 }); // o que ainda roda não entra
  const r = lerTurnos(estado, "s1");
  assert.deepEqual(r.map((x) => [x.desde, x.fim, x.eventos.map((e) => e.tipo)]), [[10, 20, ["inicio", "etapa", "passo", "fim"]], [30, 40, ["inicio", "fim"]]]);
  assert.equal(lerTurnos(estado, "s1", { limite: 1 }).length, 1, "só os últimos");
  assert.equal(lerTurnos(estado, "s1", { limite: 1 })[0].desde, 30);
});

test("lerTurnos com `abertos`: também o turno que nunca fechou (processo morto, tempo esgotado), sem `fim`", (t) => {
  const estado = mkdtempSync(join(tmpdir(), "passos-abertos-")); t.after(() => rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const [tipo, agora] of [["inicio", 10], ["inicio", 30], ["fim", 40], ["inicio", 50], ["texto", 60]]) registrarPasso(estado, "s1", { tipo, ...(tipo === "texto" && { texto: "oi" }) }, { agora });
  assert.deepEqual(lerTurnos(estado, "s1").map((x) => x.desde), [30]);
  assert.deepEqual(lerTurnos(estado, "s1", { abertos: true }).map((x) => [x.desde, x.fim, x.eventos.length]), [[10, null, 1], [30, 40, 2], [50, null, 2]]);
});

test("parciais: o raciocínio ao vivo sai em `pensamento` só até a resposta começar; o mesmo acumulado não repete", () => {
  let agora = 0;
  const gravados = [];
  const p = criarParciais({ gravar: (s, e) => gravados.push(e), agora: () => agora, intervalo: 100 });
  p.pensou("s", "Vou"); agora = 50; p.pensou("s", "Vou ver"); agora = 150; p.pensou("s", "Vou ver o arquivo"); p.pensou("s", "   ");
  assert.deepEqual(gravados, [{ tipo: "parcial", texto: "", pensamento: "Vou" }, { tipo: "parcial", texto: "", pensamento: "Vou ver o arquivo" }]);
  agora = 300; p.escreveu("s", "Li."); agora = 400; p.escreveu("s", "Li."); agora = 500; p.pensou("s", "mais raciocínio");
  assert.deepEqual(gravados.slice(2), [{ tipo: "parcial", texto: "Li." }], "o mesmo texto e o raciocínio depois da resposta não regravam");
  p.encerrar("s"); agora = 900; p.pensou("s", "tarde");
  assert.equal(gravados.length, 3);
});

test("texto cru ao vivo: corta na tag de raciocínio ou de tool do modelo e no '<' que ainda pode virar uma", () => {
  assert.equal(textoCruVisivel("Olá, tudo bem?"), "Olá, tudo bem?");
  assert.equal(textoCruVisivel("Olá <thi"), "Olá ");
  assert.equal(textoCruVisivel("Pronto.<think>segredo</think>"), "Pronto.");
  assert.equal(textoCruVisivel("Vou chamar <｜DSML｜function_calls>"), "Vou chamar ");
  assert.equal(textoCruVisivel("a <|tool"), "a ");
  assert.equal(textoCruVisivel("x <div>y</div>"), "x <div>y</div>", "html comum fica");
  assert.equal(textoCruVisivel("2 < 3 e isso é verdade desde sempre, sem tag nenhuma"), "2 < 3 e isso é verdade desde sempre, sem tag nenhuma", "'<' antigo sem tag fica");
  assert.equal(textoCruVisivel(undefined), "");
});

test("registrarPasso: o raciocínio ao vivo do parcial passa pela máscara de segredos", () => {
  const dir = mkdtempSync(join(tmpdir(), "passos-pensamento-"));
  try {
    registrarPasso(dir, "s1", { tipo: "inicio" });
    registrarPasso(dir, "s1", { tipo: "parcial", texto: "", pensamento: "a chave é sk-zqteste1234567890abcdef" }, { segredos: ["sk-zqteste1234567890abcdef"] });
    const parcial = lerPassos(dir, "s1", 0).eventos.find((e) => e.tipo === "parcial");
    assert.ok(parcial && !parcial.pensamento.includes("sk-zqteste1234567890abcdef"), JSON.stringify(parcial));
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

// O turno de 21 dez 2026 no gateway: o envio barrado esperando o "sim" (e o tool_call que o envolve) voltava ok:false e o painel
// contava "falharam". Agora o fim dos dois leva `sim` com o id do pedido. Nomes e ids inventados.
test("criarEsperas: a chamada barrada esperando o sim e o envelope dela levam o id do pedido; a próxima chamada, não", () => {
  let agora = 1000;
  const esperas = criarEsperas({ agora: () => agora, validade: 60_000 });
  const pedido = "0123456789abcdef", envio = "whatsapp_pessoa-x__acao_enviar_mensagem";
  const envelope = { toolName: "tool_call", params: { id: `mcp:whatsapp:${envio}` } };
  esperas.comecou("run-1", "tool_call");
  esperas.comecou("run-1", envio);
  esperas.barrou("run-1", envio, pedido);
  assert.equal(esperas.doFim("run-1", { toolName: envio }), pedido);
  assert.equal(esperas.doFim("run-1", envelope), pedido, "o envelope acha a de dentro pelo nome");
  assert.equal(esperas.doFim("run-1", envelope), null, "o envelope fecha a marca");
  assert.equal(esperas.doFim("run-2", { toolName: envio }), null, "outro run não herda");
  esperas.barrou("run-1", envio, pedido);
  esperas.comecou("run-1", envio);
  assert.equal(esperas.doFim("run-1", { toolName: envio }), null, "uma chamada nova da mesma tool apaga a marca");
  esperas.barrou("run-1", "outra_tool", pedido);
  agora += 60_001;
  assert.equal(esperas.doFim("run-1", { toolName: "outra_tool" }), null, "a marca vence");
  esperas.barrou(undefined, envio, pedido);
  assert.equal(esperas.doFim(undefined, { toolName: envio }), null, "sem run, nada se marca");
});

test("eventoDeTool: `sim` só vai no fim com erro, também no WhatsApp e no envelope; o resto do evento fica igual", () => {
  const pedido = "0123456789abcdef", envio = "whatsapp_pessoa-x__acao_enviar_mensagem";
  const barrado = eventoDeTool("fim", { toolName: envio, toolCallId: "c1", durationMs: 90, error: "barrado" }, { sim: pedido });
  assert.deepEqual([barrado.ok, barrado.sim, barrado.detalhe, barrado.saida], [false, pedido, undefined, undefined], "WhatsApp: nem pedido nem saída no arquivo");
  const env = eventoDeTool("fim", { toolName: "tool_call", toolCallId: "c0", durationMs: 120, error: "barrado", params: { id: `mcp:whatsapp:${envio}` } }, { sim: pedido });
  assert.equal(env.sim, pedido);
  const comum = eventoDeTool("fim", { toolName: "conta_x__criar_item", toolCallId: "c2", durationMs: 30, error: "barrado", params: { nome: "a" }, result: "" }, { sim: pedido });
  assert.equal(comum.sim, pedido);
  assert.equal(eventoDeTool("fim", { toolName: "conta_x__criar_item", toolCallId: "c3", durationMs: 30 }, { sim: pedido }).sim, undefined, "sem erro, sem sim");
  assert.equal(eventoDeTool("inicio", { toolName: envio, toolCallId: "c4" }, { sim: pedido }).sim, undefined, "o início não leva");
  const semSim = eventoDeTool("fim", { toolName: "conta_x__criar_item", toolCallId: "c5", durationMs: 30, error: "quebrou" });
  assert.equal("sim" in semSim, false, "erro de verdade fica como era");
});

test("perguntar_ao_agente: quando o chamado perguntou a outros, o caminho vai no detalhe depois do pedido (gateway e Claude Code)", () => {
  const params = { agente: "zq-b", pedido: "quanto falta?" };
  const resposta = "ZQ-B: 3 dias\n\n(Pelo caminho: ZQ-B perguntou ao ZQ-C; ZQ-C perguntou ao Revy.)";
  const fim = eventoDeTool("fim", { toolName: "brain_bia__perguntar_ao_agente", toolCallId: "d3", params, result: { content: [{ type: "text", text: NOTA_DA_RESPOSTA + resposta }] } }, { alvoDe: () => ({ ok: true, id: "zq-b", nome: "ZQ-B" }) });
  assert.equal(fim.rotulo, "Perguntei ao ZQ-B");
  assert.equal(fim.detalhe, "quanto falta? · ZQ-B perguntou ao ZQ-C; ZQ-C perguntou ao Revy");
  assert.equal(fim.saida, resposta, "a nota da resposta é só para o modelo");
  // Sem caminho, o detalhe segue só o pedido.
  assert.equal(eventoDeTool("fim", { toolName: "brain_bia__perguntar_ao_agente", toolCallId: "d4", params, result: "ZQ-B: 3 dias" }).detalhe, "quanto falta?");
  // A tool do Claude Code (MCP equipe) também é perguntar_ao_agente.
  assert.equal(rotuloDaTool("equipe__perguntar_ao_agente"), "Perguntando a um agente");
  assert.equal(eventoDeTool("inicio", { toolName: "mcp__equipe__perguntar_ao_agente", toolCallId: "d5", params }).rotulo, "Perguntei ao zq-b");
});

test("lerTurnoAtual: o turno curto depois de `mais` (resposta à mensagem do meio) volta junto do turno de antes", (t) => {
  const estado = mkdtempSync(join(tmpdir(), "passos-mais-")); t.after(() => rmSync(estado, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 1 });
  registrarPasso(estado, "s1", { tipo: "lida", id: "m1" }, { agora: 2 });
  registrarPasso(estado, "s1", { tipo: "fim" }, { agora: 3 });
  registrarPasso(estado, "s1", { tipo: "mais" }, { agora: 4 });
  registrarPasso(estado, "s1", { tipo: "inicio" }, { agora: 5 });
  assert.deepEqual(lerTurnoAtual(estado, "s1").eventos.map((e) => e.tipo), ["inicio", "lida", "fim", "mais", "inicio"]);
  registrarPasso(estado, "s1", { tipo: "fim" }, { agora: 6 });
  assert.deepEqual(lerTurnoAtual(estado, "s1").eventos, [], "acabado, nada a retomar");
});
