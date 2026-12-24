import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { eventos, lerCard, mudar } from "../esteira/cards.mjs";
import {
  PREFIXO_DO_TITULO, abrirCard, agenteDaEsteira, arquivosDaSuite, dataDoRun, ehDeTela, falhasDoTap, olharSuiteNoturna, pedidoDoCard, tituloDoCard, ultimaTerminada, vermelha,
} from "./suite-noturna.mjs";

const pasta = (t) => {
  const p = mkdtempSync(join(tmpdir(), "suite-noturna-"));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return p;
};

const TAP = `TAP version 13
# Subtest: passa
ok 1 - passa
  ---
  duration_ms: 1
  type: 'test'
  ...
# Subtest: quebra aqui
not ok 2 - quebra aqui
  ---
  duration_ms: 0.3
  type: 'test'
  location: '/home/runner/work/brain-motor/brain-motor/ops/a.test.mjs:3:1'
  failureType: 'testCodeFailure'
  error: '1 == 2'
  ...
# Subtest: grupo
    # Subtest: filho quebra
    not ok 1 - filho quebra
      ---
      duration_ms: 0.09
      type: 'test'
      location: '/home/runner/work/brain-motor/brain-motor/ops/a.test.mjs:4:38'
      failureType: 'testCodeFailure'
      error: 'x'
      ...
    1..1
not ok 3 - grupo
  ---
  duration_ms: 0.6
  type: 'test'
  location: '/home/runner/work/brain-motor/brain-motor/ops/a.test.mjs:4:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  ...
# Subtest: /home/runner/work/brain-motor/brain-motor/site/b.test.mjs
not ok 4 - /home/runner/work/brain-motor/brain-motor/site/b.test.mjs
  ---
  duration_ms: 35
  type: 'test'
  location: '/home/runner/work/brain-motor/brain-motor/site/b.test.mjs:1:1'
  failureType: 'testCodeFailure'
  exitCode: 1
  error: 'test failed'
  ...
not ok 5 - sem location # TODO
  ---
  error: 'y'
  ...
1..5
# fail 4
`;

test("falhasDoTap: arquivo › teste de cada falha, sem o pai que só falhou pelo filho; o arquivo que não carregou vai sozinho", () => {
  assert.deepEqual(falhasDoTap(TAP, { raiz: "/home/runner/work/brain-motor/brain-motor" }), [
    "ops/a.test.mjs › quebra aqui",
    "ops/a.test.mjs › filho quebra",
    "site/b.test.mjs",
    "sem location",
  ]);
  assert.deepEqual(falhasDoTap(""), []);
  assert.deepEqual(falhasDoTap(undefined), []);
});

test("falhasDoTap: sem raiz o caminho fica inteiro; falha repetida sai uma vez", () => {
  const dobrado = TAP + TAP;
  const r = falhasDoTap(dobrado);
  assert.equal(r[0], "/home/runner/work/brain-motor/brain-motor/ops/a.test.mjs › quebra aqui");
  assert.equal(r.length, 4);
});

test("ehDeTela: quem importa o playwright ou procura o Chrome; citar o MCP do playwright num texto não conta", () => {
  assert.equal(ehDeTela("import { chromium } from 'playwright';"), true);
  assert.equal(ehDeTela('const { chromium } = await import("playwright");'), true);
  assert.equal(ehDeTela("const CHROME = encontrarChrome();"), true);
  assert.equal(ehDeTela('assert.equal(cfg.mcpServers.navegador.command, "@playwright/mcp");'), false);
  assert.equal(ehDeTela("import { encontrarChrome } from '../arquivos/arquivos.mjs';"), false);
});

test("arquivosDaSuite: inteira tem todos os *.test.*js fora de node_modules e .git; sem-tela tira os de tela; modo errado lança", (t) => {
  const raiz = pasta(t);
  const pôr = (rel, texto = "") => { mkdirSync(join(raiz, rel, ".."), { recursive: true }); writeFileSync(join(raiz, rel), texto); };
  pôr("ops/a.test.mjs", "import test from 'node:test';");
  pôr("site/b-layout.test.mjs", "import { chromium } from 'playwright';");
  pôr("site/d-layout-2.test.mjs", "await import('./teste/d-layout.mjs');");
  pôr("ops/pdf.test.mjs", "const CHROME = encontrarChrome();");
  pôr("ops/c.test.js");
  pôr("ops/c.mjs");
  pôr("node_modules/x/y.test.mjs");
  pôr(".git/z.test.mjs");
  assert.deepEqual(arquivosDaSuite(raiz, "inteira"), ["ops/a.test.mjs", "ops/c.test.js", "ops/pdf.test.mjs", "site/b-layout.test.mjs", "site/d-layout-2.test.mjs"]);
  assert.deepEqual(arquivosDaSuite(raiz, "sem-tela"), ["ops/a.test.mjs", "ops/c.test.js"]);
  assert.throws(() => arquivosDaSuite(raiz, "tela"), /modo inválido/);
});

test("ultimaTerminada: a mais nova terminada; a que ainda roda não conta", () => {
  const lista = [
    { databaseId: 3, status: "in_progress", conclusion: "", createdAt: "2026-12-20T06:00:00Z" },
    { databaseId: 1, status: "completed", conclusion: "success", createdAt: "2026-12-18T06:00:00Z" },
    { databaseId: 2, status: "completed", conclusion: "failure", createdAt: "2026-12-19T06:00:00Z" },
  ];
  assert.equal(ultimaTerminada(lista).databaseId, 2);
  assert.equal(ultimaTerminada([]), null);
  assert.equal(ultimaTerminada(null), null);
});

test("vermelha: failure, timed_out e startup_failure; cancelada à mão e pulada não", () => {
  for (const c of ["failure", "timed_out", "startup_failure"]) assert.equal(vermelha({ conclusion: c }), true, c);
  for (const c of ["success", "cancelled", "skipped", "", undefined]) assert.equal(vermelha({ conclusion: c }), false, String(c));
});

test("dataDoRun: o dia em Brasília (06:00 UTC ainda é a mesma noite; 01:00 UTC é o dia anterior)", () => {
  assert.equal(dataDoRun({ createdAt: "2026-12-19T06:05:00Z" }), "2026-12-19");
  assert.equal(dataDoRun({ createdAt: "2026-12-19T01:00:00Z" }), "2026-12-18");
  assert.equal(dataDoRun({}), "?");
  assert.equal(tituloDoCard({ createdAt: "2026-12-19T06:05:00Z" }), "Suíte noturna vermelha: 2026-12-19");
});

test("pedidoDoCard: título na primeira linha, link, sha curto e até 30 testes; sem lista e lista vazia dizem o porquê", () => {
  const run = { createdAt: "2026-12-19T06:05:00Z", url: "https://github.com/dono/motor/actions/runs/42", headSha: "abcdef1234567" };
  const p = pedidoDoCard(run, ["a.test.mjs › um", "b.test.mjs"]);
  assert.equal(p.split("\n")[0], "Suíte noturna vermelha: 2026-12-19");
  assert.match(p, /na main em abcdef1\./);
  assert.match(p, /Run: https:\/\/github\.com\/dono\/motor\/actions\/runs\/42/);
  assert.match(p, /Testes que falharam \(2\):\n- a\.test\.mjs › um\n- b\.test\.mjs/);
  const muitos = pedidoDoCard(run, Array.from({ length: 45 }, (_, i) => `t${i}`));
  assert.match(muitos, /- t29\n- \(e mais 15, no artifact suite-falhas do run\)/);
  assert.doesNotMatch(muitos, /- t30\n/);
  assert.match(pedidoDoCard(run, null), /Não consegui ler a lista/);
  assert.match(pedidoDoCard(run, []), /falha foi na montagem/);
});

test("agenteDaEsteira: o agente com esteira, o de id desenvolvedor primeiro; sem nenhum, null", (t) => {
  const raiz = pasta(t);
  mkdirSync(join(raiz, "config"));
  const gravar = (a) => writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: a }));
  gravar({ vendas: { nome: "Vendas" } });
  assert.equal(agenteDaEsteira(raiz), null);
  gravar({ vendas: { nome: "Vendas" }, codigo: { nome: "Código", esteira: {} } });
  assert.equal(agenteDaEsteira(raiz), "codigo");
  gravar({ codigo: { nome: "Código", esteira: {} }, desenvolvedor: { nome: "Desenvolvedor", esteira: {} } });
  assert.equal(agenteDaEsteira(raiz), "desenvolvedor");
});

// O gh falso: `run list` devolve `runs`; `run download` grava um falhas.txt por parte na pasta pedida.
function ghFalso({ runs = [], partes = { "suite-falhas-1": "ops/a.test.mjs › quebra\n" }, listaFalha = false, downloadFalha = false, jobs = null } = {}) {
  const chamadas = [];
  const executar = async (cmd, args) => {
    chamadas.push([cmd, ...args]);
    if (cmd !== "gh") return { status: 1, stdout: "", stderr: "" };
    if (args[0] === "run" && args[1] === "list") return listaFalha ? { status: 1, stdout: "", stderr: "HTTP 404" } : { status: 0, stdout: JSON.stringify(runs), stderr: "" };
    if (args[0] === "run" && args[1] === "view" && jobs) return { status: 0, stdout: JSON.stringify({ jobs }), stderr: "" };
    if (args[0] === "run" && args[1] === "download") {
      if (downloadFalha) return { status: 1, stdout: "", stderr: "no artifacts" };
      const dir = args[args.indexOf("--dir") + 1];
      for (const [nome, texto] of Object.entries(partes)) {
        mkdirSync(join(dir, nome), { recursive: true });
        writeFileSync(join(dir, nome, "falhas.txt"), texto);
      }
      return { status: 0, stdout: "", stderr: "" };
    }
    return { status: 1, stdout: "", stderr: "?" };
  };
  return { executar, chamadas };
}

// Banco falso só para a lista de cards (listarCards); o abrir também é falso e guarda o que recebeu.
function bancoFalso(cards = []) {
  return { consultar: async () => ({ rows: cards }) };
}

const RUN_VERMELHO = { databaseId: 77, event: "schedule", status: "completed", conclusion: "failure", headSha: "abc1234ffff", createdAt: "2026-12-19T06:10:00Z", url: "https://github.com/dono/motor/actions/runs/77" };
const RUN_VERDE = { ...RUN_VERMELHO, databaseId: 78, conclusion: "success", createdAt: "2026-12-20T06:10:00Z" };

function cenario(t, { runs, cards = [], ...gh } = {}) {
  const raiz = pasta(t);
  const falso = ghFalso({ runs, ...gh });
  const abertos = [], alertas = [];
  const arquivoDoEstado = join(raiz, "estado.json");
  const olhar = (extra = {}) => olharSuiteNoturna({
    alertar: async (a) => { alertas.push(a); return "enviado"; },
    raiz, executar: falso.executar, abrirBanco: async () => bancoFalso(cards), noDeploy: true, slug: "dono/motor", agente: "desenvolvedor", pessoa: "gustavo",
    arquivoDoEstado, abrir: async (_banco, dados) => { abertos.push(dados); return { numero: 100 + abertos.length }; }, ...extra,
  });
  return { raiz, olhar, abertos, alertas, chamadas: falso.chamadas, arquivoDoEstado };
}

test("olhar: fora da VPS do deploy não chama o gh nem abre card", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO] });
  assert.deepEqual(await c.olhar({ noDeploy: false }), { pulou: "sem deploy automático do motor aqui" });
  assert.equal(c.chamadas.length, 0);
  assert.equal(c.abertos.length, 0);
});

test("olhar: o repo vem do origin do motor, também com o apelido de host do ssh da VPS", async (t) => {
  const motor = pasta(t);
  execFileSync("git", ["init", "-q"], { cwd: motor });
  execFileSync("git", ["remote", "add", "origin", "git@github-motor:dono/motor.git"], { cwd: motor });
  const c = cenario(t, { runs: [RUN_VERDE] });
  assert.deepEqual(await c.olhar({ slug: undefined, motor }), { verde: 78 });
  const lista = c.chamadas.find((x) => x[2] === "list");
  assert.equal(lista[lista.indexOf("--repo") + 1], "dono/motor");
});

test("olhar: sem agente com esteira ou sem dono, pula antes do gh", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO] });
  assert.deepEqual(await c.olhar({ agente: null }), { pulou: "nenhum agente com esteira" });
  assert.equal(c.chamadas.length, 0);
});

test("olhar: gh que falha só adia; nada terminado também", async (t) => {
  const c = cenario(t, { listaFalha: true });
  assert.deepEqual(await c.olhar(), { pulou: "o gh não leu as execuções" });
  const d = cenario(t, { runs: [{ ...RUN_VERMELHO, status: "in_progress" }] });
  assert.deepEqual(await d.olhar(), { pulou: "nenhuma execução terminada" });
  assert.equal(c.abertos.length + d.abertos.length, 0);
});

test("olhar: a última terminada verde não abre card", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO, RUN_VERDE] });
  assert.deepEqual(await c.olhar(), { verde: 78 });
  assert.equal(c.abertos.length, 0);
});

test("olhar: a execução de uma PR de fora, vinda da main de um fork, não vira card", async (t) => {
  const deFora = { ...RUN_VERMELHO, databaseId: 90, event: "pull_request", createdAt: "2026-12-21T06:10:00Z" };
  const c = cenario(t, { runs: [deFora, RUN_VERDE] });
  assert.deepEqual(await c.olhar(), { verde: 78 });
  const d = cenario(t, { runs: [deFora] });
  assert.deepEqual(await d.olhar(), { pulou: "nenhuma execução terminada" });
  assert.equal(c.abertos.length + d.abertos.length, 0);
});

test("olhar: vermelha abre um card no repo do motor com o link e os testes; a mesma execução não abre de novo", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO], partes: { "suite-falhas-1": "ops/a.test.mjs › quebra\n", "suite-falhas-2": "site/b.test.mjs\nops/a.test.mjs › quebra\n" } });
  const r = await c.olhar();
  assert.deepEqual(r, { card: 101, run: 77, falhas: 2 });
  assert.equal(c.abertos.length, 1);
  const [a] = c.abertos;
  assert.equal(a.agente, "desenvolvedor");
  assert.equal(a.pessoa, "gustavo");
  assert.equal(a.repo, "dono/motor");
  assert.equal(a.pedido.split("\n")[0], "Suíte noturna vermelha: 2026-12-19");
  assert.match(a.pedido, /actions\/runs\/77/);
  assert.match(a.pedido, /- ops\/a\.test\.mjs › quebra\n- site\/b\.test\.mjs/);
  const baixou = c.chamadas.find((x) => x[2] === "download");
  assert.deepEqual(baixou.slice(1, 8), ["run", "download", "77", "--repo", "dono/motor", "--pattern", "suite-falhas-*"]);
  assert.equal(JSON.parse(readFileSync(c.arquivoDoEstado, "utf8")).run, 77);

  assert.deepEqual(await c.olhar(), { jaTratado: 77 });
  assert.equal(c.abertos.length, 1);
});

// Como o GitHub respondeu em 23/12/2026, com a cota acabada: o primeiro job falha em segundos, sem passo, e o outro é pulado.
const SEM_COTA = [{ name: "decidir", conclusion: "failure", steps: [] }, { name: "suite", conclusion: "skipped", steps: [] }];

test("olhar: vermelha em que nenhum job rodou um passo (cota) não abre card: avisa o dono, uma vez por execução", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO], jobs: SEM_COTA });
  assert.deepEqual(await c.olhar(), { naoRodou: 77 });
  assert.deepEqual(await c.olhar(), { jaTratado: 77 });
  assert.equal(c.abertos.length, 0);
  assert.deepEqual(c.alertas, [{ chave: "suite-noturna:nao-rodou", assunto: "suíte noturna não rodou", linhas: ["Os testes da noite não rodaram: o GitHub recusou. Confira Billing.", RUN_VERMELHO.url] }]);
});

test("olhar: alerta que não saiu é tentado de novo; a mesma execução rodada de novo e vermelha de verdade abre card", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO], jobs: SEM_COTA });
  await c.olhar({ alertar: async () => "falhou" });
  assert.deepEqual(await c.olhar(), { naoRodou: 77 });
  const { executar } = ghFalso({ runs: [{ ...RUN_VERMELHO, attempt: 2 }], jobs: [{ name: "suite", conclusion: "failure", steps: [{ name: "Suíte" }] }] });
  assert.equal((await c.olhar({ executar })).card, 101);
});

test("olhar: sem o artifact o card sai assim mesmo, só com o link", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO], downloadFalha: true });
  const r = await c.olhar();
  assert.equal(r.falhas, null);
  assert.match(c.abertos[0].pedido, /Não consegui ler a lista/);
});

test("olhar: card da suíte ainda aberto segura a noite nova; fechado (feito, cancelado, conferir) deixa abrir", async (t) => {
  const aberto = { numero: 9, titulo: `${PREFIXO_DO_TITULO}: 2026-12-18`, estado: "fazendo" };
  const c = cenario(t, { runs: [RUN_VERMELHO], cards: [aberto, { numero: 8, titulo: "Outro pedido", estado: "na-fila" }] });
  assert.deepEqual(await c.olhar(), { cardAberto: 9, run: 77 });
  assert.equal(c.abertos.length, 0);
  assert.equal(c.chamadas.some((x) => x[2] === "download"), false);
  assert.deepEqual(await c.olhar(), { jaTratado: 77 });

  for (const estado of ["feito", "cancelado", "conferir"]) {
    const d = cenario(t, { runs: [RUN_VERMELHO], cards: [{ ...aberto, estado }] });
    assert.equal((await d.olhar()).card, 101, estado);
  }
});

test("olhar: noite vermelha nova depois de tratada abre outro card (o anterior já fechou)", async (t) => {
  const c = cenario(t, { runs: [RUN_VERMELHO] });
  writeFileSync(c.arquivoDoEstado, JSON.stringify({ run: 70, card: 5 }));
  assert.equal((await c.olhar()).card, 101);
  assert.equal(JSON.parse(readFileSync(c.arquivoDoEstado, "utf8")).card, 101);
});

test("abrirCard: conversa com o pedido e card na fila com a etapa grill, no repo pedido (banco de verdade)", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = pasta(t);
  const pedido = pedidoDoCard(RUN_VERMELHO, ["ops/a.test.mjs › quebra"]);
  const card = await abrirCard(banco, { raiz, agente: "desenvolvedor", pessoa: "gustavo", repo: "dono/motor", pedido, env: {} });
  const lido = await lerCard(banco, card.numero);
  assert.equal(lido.estado, "na-fila");
  assert.equal(lido.etapa, "grill");
  assert.equal(lido.repo, "dono/motor");
  assert.equal(lido.agente, "desenvolvedor");
  assert.equal(lido.pessoa, "gustavo");
  assert.equal(lido.titulo, "Suíte noturna vermelha: 2026-12-19");
  assert.equal(lido.pedido, pedido);
  assert.equal(lido.conta, "pessoal");
  const { rows } = await banco.consultar("select papel, texto from mensagens where conversa = $1", [lido.conversa]);
  assert.deepEqual(rows.map((r) => r.papel), ["user"]);
  assert.equal(rows[0].texto, pedido);
  assert.deepEqual(await eventos(banco, card.numero), []);
});

test("olhar de ponta a ponta no banco: um card só, mesmo com o estado perdido, enquanto ele está aberto", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = pasta(t);
  const falso = ghFalso({ runs: [RUN_VERMELHO] });
  const arquivoDoEstado = join(raiz, "estado.json");
  const olhar = () => olharSuiteNoturna({ raiz, executar: falso.executar, abrirBanco: async () => banco, noDeploy: true, slug: "dono/motor", agente: "desenvolvedor", pessoa: "gustavo", arquivoDoEstado, env: {} });
  const r = await olhar();
  assert.ok(r.card);
  rmSync(arquivoDoEstado);
  assert.deepEqual(await olhar(), { cardAberto: r.card, run: 77 });
  const { rows } = await banco.consultar("select count(*)::int as n from esteira_cards");
  assert.equal(rows[0].n, 1);
  await mudar(banco, r.card, { estado: "feito" });
  rmSync(arquivoDoEstado);
  assert.ok((await olhar()).card > r.card);
  assert.equal(existsSync(arquivoDoEstado), true);
});
