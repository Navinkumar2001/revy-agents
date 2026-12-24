// A regra "quais projetos cada agente vê" no MCP do brain, com o servidor de verdade (stdio), nos dois motores: no gateway quem
// pede vem no selo do plugin; no Claude Code, no ambiente do processo. Agentes inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CAMPO, selar } from "../agente/quem-chama.mjs";
import { pastaDasDelegacoes, sessaoDaDelegacao } from "../agente/delegacao.mjs";
import { URL_TESTE, bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { atualizarIndice } from "./busca.mjs";
import { definirNoProjeto } from "./projetos-do-agente.mjs";
import { criarProjeto } from "./projetos.mjs";

const SERVIDOR = join(dirname(fileURLToPath(import.meta.url)), "brain-mcp.mjs");
const SEGREDO = "quarenta e dois girassóis";
const ficha = (nome, extra = {}) => ({ nome, personagem: "ideias", faz: "", instrucoes: "", contas: [], ...extra });

function montar(t, { regra = { zelador: ["obra"] } } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "brain-mcp-proj-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 5 }));
  const grava = (rel, texto) => { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), typeof texto === "string" ? texto : JSON.stringify(texto)); };
  grava("config/pessoas.json", { ana: { dono: true }, bia: { agentes: ["zelador"] } });
  grava("config/agentes.json", { agentes: { zelador: ficha("Zelador"), corredor: ficha("Corredor"), fabrica: ficha("Fábrica", { esteira: { chat: true } }) } });
  grava("config/cliente.json", { modulos: { rotinasEvento: true, guardarSkill: true, prospeccao: true, desenvolvedor: true } });
  for (const nome of ["Obra", "Loja"]) criarProjeto(raiz, { nome, descricao: `sobre ${nome}`, icone: "", cor: "#112233", colaboradores: [], instrucoes: "" });
  grava("Projects/obra/MEMORY.md", "- a laje fica pronta em maio\n");
  grava("Projects/loja/MEMORY.md", `- ${SEGREDO}\n`);
  grava("Projects/loja/arquivos/planta.csv", `item,valor\n${SEGREDO},1\n`);
  grava("privado/ana/arquivos/recebido-2026-12-01-nota.txt", "nota");
  grava("config/crons.json", [
    { id: "c-dele", pessoa: "ana", agente: "zelador", horario: "0 8 * * *", pedido: "varrer a obra", enviaPara: [] },
    { id: "c-loja", pessoa: "ana", agente: "zelador", projeto: "loja", horario: "0 8 * * *", pedido: SEGREDO, enviaPara: [] },
    { id: "c-outro", pessoa: "ana", agente: "corredor", horario: "0 8 * * *", pedido: SEGREDO, enviaPara: [] },
    { id: "c-revy", pessoa: "ana", horario: "0 8 * * *", pedido: SEGREDO, enviaPara: [] },
  ]);
  if (regra !== null) grava("config/projetos-agentes.json", regra);
  return { raiz, grava };
}

// Um servidor só para o teste, como no gateway: uma conexão, várias chamadas.
function abrir(t, raiz, env = {}, pessoa = "ana") {
  const limpo = { ...process.env, BRAIN_DB_URL: "postgres://x:y@127.0.0.1:1/z", BRAIN_DB_ESQUEMA: "", BRAIN_MCP_SO: "", BRAIN_MCP_AGENTE: "", BRAIN_MCP_CHAVE: "" };
  const p = spawn(process.execPath, [SERVIDOR], { env: { ...limpo, BRAIN_RAIZ: raiz, BRAIN_PESSOA: pessoa, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => p.kill());
  const espera = new Map();
  let resto = "", id = 0;
  p.stdout.on("data", (d) => { resto += d; const linhas = resto.split("\n"); resto = linhas.pop(); for (const l of linhas.filter(Boolean)) { const m = JSON.parse(l); espera.get(m.id)?.(m.result ?? m.error); espera.delete(m.id); } });
  const pedir = (method, params = {}) => new Promise((ok) => { espera.set(++id, ok); p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  const crua = async (name, args) => (await pedir("tools/call", { name, arguments: args })).content[0].text;
  const como = (entrada, sessao = "s1") => (name, args = {}) => crua(name, selar(raiz, args, { entrada, sessao, tool: name }));
  return { pedir, crua, como };
}

test("gateway: o agente lê, lista e propõe só no que vê; a Revy e quem está em Todos seguem iguais", async (t) => {
  const { raiz } = montar(t), { como } = abrir(t, raiz);
  const zelador = como("ana--zelador");
  assert.match(await zelador("ler", { caminho: "Projects/obra/MEMORY.md" }), /laje/);
  for (const caminho of ["Projects/loja/MEMORY.md", "projects/LOJA/memory.md", "Projects\\loja\\MEMORY.md", "Projects/obra/../loja/MEMORY.md", "/Projects/loja/MEMORY.md", "Projects/./loja//MEMORY.md"]) {
    for (const tool of ["ler", "ler_documento"]) assert.doesNotMatch(await zelador(tool, { caminho }), new RegExp(SEGREDO), `${tool} ${caminho}`);
  }
  // Proibido e inexistente respondem igual, em toda tool que recebe projeto ou caminho.
  const igual = async (tool, com) => assert.equal((await zelador(tool, com("loja"))).replaceAll("loja", "X"), (await zelador(tool, com("nuvem"))).replaceAll("nuvem", "X"), tool);
  await igual("ler", (p) => ({ caminho: `Projects/${p}/MEMORY.md` }));
  await igual("ler", (p) => ({ caminho: `Projects/${p}/projeto.json` }));
  await igual("ler_documento", (p) => ({ caminho: `Projects/${p}/arquivos/planta.csv` }));
  await igual("listar", (p) => ({ pasta: `Projects/${p}` }));
  await igual("propor", (p) => ({ caminho: `Projects/${p}/MEMORY.md`, texto: "um fato novo" }));
  await igual("propor_edicao", (p) => ({ caminho: `Projects/${p}/MEMORY.md`, conteudo: "outro" }));
  await igual("propor_arquivo", (p) => ({ arquivo: "arquivos/recebido-2026-12-01-nota.txt", projeto: p }));
  await igual("propor_cron", (p) => ({ horario: "0 8 * * *", pedido: "ver", projeto: p }));
  await igual("gerar_arquivo", (p) => ({ formato: "html", conteudo: { modelo: "apresentacao", titulo: "x", secoes: [{ titulo: "y", foto: { arquivo: `Projects/${p}/arquivos/a.png` } }] } }));
  assert.match(await zelador("ler", { caminho: "Projects/loja/MEMORY.md" }), /não existe: Projects\/loja\/MEMORY\.md/);
  for (const pasta of ["Projects", ""]) assert.doesNotMatch(await zelador("listar", { pasta }), /loja/i);
  assert.match(await zelador("listar", { pasta: "Projects" }), /obra/i);
  for (const caminho of ["Projects/_indice.md", "Projects/_INDICE.md", "projects/_Indice.MD"]) {
    for (const tool of ["ler", "ler_documento"]) assert.doesNotMatch(await zelador(tool, { caminho }), /loja/i, `${tool} ${caminho}`);
  }
  assert.match(await zelador("propor_edicao", { caminho: "Projects/_indice.md", conteudo: "# Projects\n" }), /fora do alcance/);
  for (const outro of ["ana", "ana--corredor", "ana--fabrica"]) {
    assert.match(await como(outro)("ler", { caminho: "Projects/loja/MEMORY.md" }), new RegExp(SEGREDO), outro);
    assert.match(await como(outro)("listar", { pasta: "Projects" }), /loja/i, outro);
  }
});

test("gateway: sem selo, com selo inventado, de outra pessoa ou de outra tool, nada de projeto sai", async (t) => {
  const { raiz } = montar(t), { crua } = abrir(t, raiz);
  const caminho = "Projects/obra/MEMORY.md", bom = selar(raiz, { caminho }, { entrada: "ana", sessao: "s", tool: "ler" });
  assert.match(await crua("ler", bom), /laje/);
  const [corpo, assinatura] = bom[CAMPO].split("."), forjado = Buffer.from(JSON.stringify(["ana", "s", "ler"])).toString("base64url");
  const ruins = {
    "sem selo": { caminho }, "entrada escrita pelo modelo": { caminho, entrada: "ana", agente: "revy", sessao: "s" },
    "assinatura inventada": { caminho, [CAMPO]: `${forjado}.${"A".repeat(43)}` }, "sem assinatura": { caminho, [CAMPO]: forjado }, "não é texto": { caminho, [CAMPO]: { entrada: "ana" } },
    "corpo trocado": { caminho, [CAMPO]: `${Buffer.from(JSON.stringify(["ana", "z", "ler"])).toString("base64url")}.${assinatura}` },
    "de outra tool": selar(raiz, { caminho }, { entrada: "ana", sessao: "s", tool: "listar" }), "de outra pessoa": selar(raiz, { caminho }, { entrada: "bia", sessao: "s", tool: "ler" }),
    "sem entrada": selar(raiz, { caminho }, { sessao: "s", tool: "ler" }), "agente que não existe": selar(raiz, { caminho }, { entrada: "ana--fantasma", sessao: "s", tool: "ler" }),
  };
  assert.ok(corpo);
  for (const [nome, args] of Object.entries(ruins)) assert.doesNotMatch(await crua("ler", args), /laje/, nome);
  // O que não é de projeto segue respondendo.
  assert.match(await crua("listar", {}), /Projects\//);
});

test("arquivo da regra quebrado fecha os agentes e a Revy segue; a mudança vale na próxima tool, sem reiniciar", async (t) => {
  const { raiz, grava } = montar(t, { regra: "{ quebrado" }), { como, crua } = abrir(t, raiz);
  const le = (entrada, p) => como(entrada)("ler", { caminho: `Projects/${p}/MEMORY.md` });
  assert.match(await le("ana--zelador", "obra"), /não existe/);
  assert.match(await le("ana--corredor", "obra"), /não existe/);
  assert.match(await le("ana", "loja"), new RegExp(SEGREDO));
  assert.match(await le("ana--fabrica", "loja"), new RegExp(SEGREDO));
  grava("config/projetos-agentes.json", {});
  assert.match(await le("ana--zelador", "loja"), new RegExp(SEGREDO));
  // Ninguém com lista: o servidor é o de antes da regra, com ou sem selo.
  assert.match(await crua("ler", { caminho: "Projects/loja/MEMORY.md" }), new RegExp(SEGREDO));
  definirNoProjeto(raiz, "loja", [{ agente: "zelador", ve: false }]);
  assert.match(await le("ana--zelador", "loja"), /não existe/);
  assert.match(await le("ana--zelador", "obra"), /laje/);
  definirNoProjeto(raiz, "loja", [{ agente: "zelador", ve: true }]);
  assert.match(await le("ana--zelador", "loja"), new RegExp(SEGREDO));
});

test("rotinas: o agente restrito vê só as dele, sem as de projeto que não vê, e não muda a de outro", async (t) => {
  const { raiz } = montar(t), { como } = abrir(t, raiz), zelador = como("ana--zelador");
  const lista = await zelador("crons");
  assert.match(lista, /c-dele/);
  assert.doesNotMatch(lista, new RegExp(`c-loja|c-outro|c-revy|${SEGREDO}`));
  for (const id of ["c-loja", "c-outro", "c-revy"]) assert.match(await zelador("propor_cron", { horario: "0 9 * * *", pedido: "x", id }), /rotina a mudar não existe/, id);
  assert.match(await como("ana")("crons"), /c-outro[\s\S]*c-revy/);
});

// Um pedido em andamento, na forma que delegar grava: `esperando` é a corrente até quem chamou `alvo`.
const CHAVE = "agent:ana--zelador:explicit:3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
function pedidoEntreAgentes({ raiz, grava }, esperando, alvo, chave = CHAVE) {
  const ids = esperando.map((_, i) => `0000000${i + 1}-1111-4222-8333-444444444444`), sessao = sessaoDaDelegacao(chave, alvo);
  const rel = (p) => `estado/delegacoes/ana/agentes/${alvo}/${p}`;
  assert.ok(pastaDasDelegacoes(raiz, "ana", alvo));
  grava(rel(`${ids.at(-1)}.pedido.json`), { pessoa: "ana", agente: alvo, sessao, chave, pedido: "x", quem: esperando.at(-1), pai: ids.at(-2) ?? null, via: alvo, corrente: { id: "a".repeat(32), esperando, ancestrais: ids.slice(0, -1) } });
  grava(rel(`sessoes/${sessao}.chave`), chave);
  return { sessao, arquivo: rel(`${ids.at(-1)}.pedido.json`) };
}

test("pedido a outro agente: quem responde vê só o que todos da corrente veem, a Revy chamada inclusive", async (t) => {
  const m = montar(t, { regra: { zelador: ["obra"], corredor: ["loja"] } }), { como } = abrir(t, m.raiz);
  const le = (entrada, sessao, p) => como(entrada, sessao)("ler", { caminho: `Projects/${p}/MEMORY.md` });
  // Direto, a Fábrica e a Revy veem tudo; chamadas pelo zelador, só a obra.
  for (const alvo of ["revy", "fabrica"]) {
    const { sessao, arquivo } = pedidoEntreAgentes(m, ["zelador"], alvo), entrada = `ana--${alvo}`;
    assert.match(await le(entrada, sessao, "obra"), /laje/, alvo);
    assert.match(await le(entrada, sessao, "loja"), /não existe/, alvo);
    // Sem o pedido em disco não dá para saber quem começou: fecha.
    rmSync(join(m.raiz, arquivo));
    assert.match(await le(entrada, sessao, "obra"), /não existe/, alvo);
  }
  // zelador → Revy → corredor: o corredor vê a loja, o zelador não; sobra nada dos dois.
  const { sessao } = pedidoEntreAgentes(m, ["zelador", "revy"], "corredor");
  assert.match(await le("ana--corredor", sessao, "loja"), /não existe/);
  assert.match(await le("ana--corredor", sessao, "obra"), /não existe/);
  assert.match(await le("ana--corredor", "conversa-direta", "loja"), new RegExp(SEGREDO));
  // As tarefas são de todos os projetos: a pedido do zelador a Fábrica não as mostra.
  const fab = pedidoEntreAgentes(m, ["zelador"], "fabrica");
  assert.match(await como("ana--fabrica", fab.sessao)("tarefa_listar"), /aqui as tarefas não aparecem/);
});

test("colaborador: valem as duas regras juntas, a da pessoa e a do agente", async (t) => {
  const { raiz, grava } = montar(t, { regra: { zelador: ["obra", "loja"] } });
  grava("Projects/obra/projeto.json", { nome: "Obra", colaboradores: ["bia"] });
  const { como } = abrir(t, raiz, {}, "bia"), le = (entrada, p) => como(entrada)("ler", { caminho: `Projects/${p}/MEMORY.md` });
  assert.match(await le("bia--zelador", "obra"), /laje/);
  assert.doesNotMatch(await le("bia--zelador", "loja"), new RegExp(SEGREDO));
  grava("config/projetos-agentes.json", { zelador: ["loja"] });
  assert.match(await le("bia--zelador", "obra"), /não existe/);
  assert.doesNotMatch(await le("bia--zelador", "loja"), new RegExp(SEGREDO));
  assert.match(await le("bia", "obra"), /laje/);
});

test("Claude Code: quem pede vem do ambiente do processo, e o selo ou os argumentos não o trocam", async (t) => {
  const { raiz } = montar(t), { crua, como } = abrir(t, raiz, { BRAIN_MCP_SO: "rotina", BRAIN_MCP_AGENTE: "zelador" });
  for (const lista of [await crua("crons", {}), await como("ana")("crons"), await crua("crons", { entrada: "ana", agente: "revy" })]) {
    assert.match(lista, /c-dele/);
    assert.doesNotMatch(lista, new RegExp(`c-loja|c-outro|c-revy|${SEGREDO}`));
  }
  assert.match(await crua("propor_cron", { horario: "0 8 * * *", pedido: "ver", projeto: "loja" }), /projeto não encontrado/);
});

// Toda tool do MCP do brain está aqui, com o que ela faz com projeto. Tool nova quebra o teste até alguém dizer o que ela devolve:
// "regra" recebe ou devolve algo de projeto e é chamada abaixo pedindo o projeto proibido; "fora" não lê nem devolve nada dele.
const alvo = (args) => ({ regra: args });
const TOOLS = {
  ler: alvo({ caminho: "Projects/loja/MEMORY.md" }), ler_documento: alvo({ caminho: "Projects/loja/arquivos/planta.csv" }), listar: alvo({ pasta: "Projects/loja" }), buscar: alvo({ texto: "girassóis" }),
  propor: alvo({ caminho: "Projects/loja/MEMORY.md", texto: SEGREDO.slice(0, 20) }), propor_edicao: alvo({ caminho: "Projects/loja/MEMORY.md", conteudo: "x" }),
  propor_arquivo: alvo({ arquivo: "arquivos/recebido-2026-12-01-nota.txt", projeto: "loja" }), propor_cron: alvo({ horario: "0 8 * * *", pedido: "x", projeto: "loja" }), crons: alvo({}),
  gerar_arquivo: alvo({ formato: "html", conteudo: { modelo: "apresentacao", titulo: "x", secoes: [{ titulo: "y", foto: { arquivo: "Projects/loja/arquivos/planta.csv" } }] } }),
  design_do_exemplo: alvo({ caminho: "Projects/loja/arquivos/planta.csv" }), guardar_design: alvo({ exemplo: "Projects/loja/arquivos/planta.csv" }), rodar: alvo({ skill: "x", acao: "y" }),
  perguntar_ao_agente: "fora", aprender: "fora", anotar_log: "fora", propor_skill: "fora", recusou_skill: "fora", propor_script: "fora", registrar_falha: "fora",
  prospeccao_estado: "fora", prospeccao_parar: "fora", prospeccao_pedir: "fora", prospeccao_respostas: "fora", prospeccao_pausar: "fora", prospeccao_retomar: "fora",
};
test("varredura: toda tool do MCP está classificada, e nenhuma mostra o projeto que o agente não vê", { skip: semBanco }, async (t) => {
  const { raiz } = montar(t), banco = await bancoDeTeste(t, { migrado: true });
  await atualizarIndice({ raiz, banco, cabeca: "x" });
  await banco.consultar("insert into conversas (id, pessoa, titulo, agente) values ('11111111-1111-4111-8111-111111111111', 'ana', 'da Revy', null)");
  await banco.consultar("insert into mensagens (conversa, ordem, papel, texto) values ('11111111-1111-4111-8111-111111111111', 0, 'user', $1)", [SEGREDO]);
  const { pedir, como } = abrir(t, raiz, { BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema });
  const nomes = (await pedir("tools/list")).tools.map((x) => x.name);
  // As tarefa_* passam todas pelo mesmo ponto, e a de nome novo também: são de todos os projetos.
  const deTarefa = nomes.filter((n) => n.startsWith("tarefa_")), novas = nomes.filter((n) => !deTarefa.includes(n) && !Object.hasOwn(TOOLS, n));
  assert.ok(deTarefa.length > 5);
  for (const n of deTarefa) assert.match(await como("ana--zelador")(n, { titulo: "x", tarefa: 1, texto: "x", numero: 1, resposta: "x" }), /aqui as tarefas não aparecem|falta "/, n);
  assert.deepEqual(novas, [], "tool nova no MCP do brain: ponha em TOOLS o que ela devolve de projeto, e passe-a pela regra (projetos-do-agente.mjs)");
  // As da prospecção não existem em toda instalação.
  assert.deepEqual(Object.keys(TOOLS).filter((n) => !nomes.includes(n) && !n.startsWith("prospeccao_")), [], "tool que saiu do MCP");
  for (const [nome, o] of Object.entries(TOOLS)) {
    if (o === "fora") continue;
    const saida = await como("ana--zelador")(nome, o.regra);
    assert.doesNotMatch(saida, new RegExp(`${SEGREDO}|da Revy|sobre Loja`), nome);
  }
  // O mesmo pedido, de quem vê tudo, mostra: a varredura acima não passa por falta de dado.
  assert.match(await como("ana")("buscar", { texto: SEGREDO }), /Projects\/loja[\s\S]*da Revy/);
  assert.match(await como("ana")("ler", { caminho: "Projects/loja/MEMORY.md" }), new RegExp(SEGREDO));
});
