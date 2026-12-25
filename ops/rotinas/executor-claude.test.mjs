import { idiomaDeTeste } from "../testes/idioma-de-teste.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { alvoDoSim, conferir, marcarAvisadoAoDono, perguntaDoTelegram, registroEmMemoria, SIM_DO_HOOK_MS } from "../aprovacao/aprovacao.mjs";
import { arquivoCrons, arquivoCronsLog } from "../comum/caminhos.mjs";
import { MASCARA } from "../comum/mascara.mjs";
import { ESPERA_ESTEIRA_AVISO_MS, MAX_TENTATIVAS } from "./constantes.mjs";
import { criarExecutorDeRotinas, SISTEMA_DA_ROTINA, MAX_TEXTO_AO_DONO } from "./executor-claude.mjs";
import { filaEmMemoria } from "./fila.mjs";
import { mensagemDoItem } from "./rodada.mjs";

const TOKEN = `ghp_${"a1B2".repeat(9)}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GATILHO = { tipo: "github", alvo: "prs", consulta: "is:open review-requested:@me" };
const cron = (extra = {}) => ({ id: "r1", pessoa: "dono1", nome: "Revisar PRs", pedido: "revisar a PR", gatilho: GATILHO, executor: { tipo: "claude-code", conta: "pessoal", repo: "acme/app" }, ...extra });
const item = (n = 7) => ({ id: `acme/app#${n}`, titulo: `Corrige login ${n}`, url: `https://github.com/acme/app/pull/${n}`, resumo: { autor: "ana" }, github: { slug: "acme/app", numero: n, autor: "ana" } });
const T0 = 1_800_000_000_000;

async function ate(cond, ms = 3000) {
  const fim = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > fim) throw new Error("não aconteceu a tempo");
    await new Promise((r) => setTimeout(r, 5));
  }
}

// Workspace temporário com o módulo ligado, um dono, as rotinas dadas; repos em outra pasta. O `executar` falso faz o papel
// do git e do gh (clone, worktree, token); o `rodarRotina` falso, o do claude da rotina.
function montar(t, { crons = [cron()], modulo = true, rodar, esteira = null, porEntrega, intervaloPedidosMs = 5, contas = null, repos = null } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "exec-rot-"));
  const reposDir = mkdtempSync(join(tmpdir(), "exec-repos-"));
  t.after(() => { for (const p of [raiz, reposDir]) rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); });
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { rotinasEvento: modulo, ...(contas && { contasClaude: true }) }, ...(repos && { repos }) }));
  if (contas) writeFileSync(join(raiz, "config", "contas-claude.json"), JSON.stringify(contas));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ dono1: { dono: true }, colab: {} }));
  writeFileSync(arquivoCrons(raiz), JSON.stringify(crons));
  const fila = filaEmMemoria(), registro = registroEmMemoria();
  const enviados = [], chamadas = [], comandos = [];
  let relogio = T0;
  const executar = async (cmd, args) => {
    comandos.push([cmd, ...args]);
    if (cmd === "gh" && args[0] === "auth" && args[1] === "token") return { status: 0, stdout: `${TOKEN}\n`, stderr: "" };
    if (cmd === "gh" && args[0] === "repo" && args[1] === "clone") { mkdirSync(args[3], { recursive: true }); return { status: 0, stdout: "", stderr: "" }; }
    if (cmd === "git" && args.includes("--get")) return { status: 0, stdout: "https://github.com/acme/app.git\n", stderr: "" };
    if (cmd === "git" && args.includes("worktree") && args.includes("add")) { mkdirSync(args[args.indexOf("--detach") + 1], { recursive: true }); return { status: 0, stdout: "", stderr: "" }; }
    if (cmd === "git" && args.includes("worktree") && args.includes("remove")) { rmSync(args[args.indexOf("--force") + 1], { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); return { status: 0, stdout: "", stderr: "" }; }
    return { status: 0, stdout: "", stderr: "" };
  };
  const rodarRotina = async (o) => { chamadas.push(o); return rodar ? rodar(o, chamadas.length) : { texto: "Tudo certo na PR.", erro: null }; };
  const bases = [];
  const github = { baseDoRepo: async (slug) => { bases.push(slug); return "main"; } };
  const ex = criarExecutorDeRotinas({
    raiz, fila, registro, github, executar, reposDir, esteira, intervaloPedidosMs, segredos: () => [],
    claudeCode: { rodarRotina }, enviarAoDono: async (texto, opcoes) => { enviados.push({ texto, opcoes }); }, agora: () => relogio,
    ...(porEntrega && { porEntrega }),
  });
  const log = () => (existsSync(arquivoCronsLog(raiz)) ? readFileSync(arquivoCronsLog(raiz), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const pastas = () => ({
    bases: existsSync(join(reposDir, ".worktrees", "rotinas")) ? readdirSync(join(reposDir, ".worktrees", "rotinas")) : [],
    cabecas: existsSync(join(raiz, "estado", "rotinas")) ? readdirSync(join(raiz, "estado", "rotinas")) : [],
  });
  return { raiz, reposDir, fila, registro, ex, enviados, chamadas, comandos, bases, log, pastas, agora: (v) => { if (v !== undefined) relogio = v; return relogio; } };
}
const naFila = (m, itens = [item()], rotina = "r1", quando = T0) => m.fila.registrar(rotina, itens, { estado: "fila", agora: quando });
const estadoDo = async (m, id = "acme/app#7", rotina = "r1") => (await m.fila.ultimas(rotina, 50)).find((l) => l.item === id) ?? null;

test("um por vez: tique com execução viva não começa outra", async (t) => {
  let soltar;
  const preso = new Promise((r) => { soltar = r; });
  const m = montar(t, { rodar: async () => { await preso; return { texto: "ok" }; } });
  await naFila(m, [item(7), item(8)]);
  assert.equal(m.ex.vivo(), false);
  const primeiro = m.ex.tique();
  // Sem o guarda o segundo tique ficaria preso na execução do segundo item: o teste falha (não trava) e solta tudo no fim.
  const voltaLogo = () => Promise.race([m.ex.tique().then(() => true), new Promise((r) => setTimeout(() => r(false), 500))]);
  try {
    await ate(() => m.chamadas.length === 1);
    assert.equal(m.ex.vivo(), true);
    assert.equal(await voltaLogo(), true, "o tique com execução viva volta na hora");
    assert.equal(await voltaLogo(), true);
    assert.equal(m.chamadas.length, 1, "o segundo item espera");
  } finally { soltar(); }
  await primeiro;
  assert.equal(m.ex.vivo(), false);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 2, "o próximo tique pega o seguinte");
});

test("módulo desligado: o tique não faz nada", async (t) => {
  const m = montar(t, { modulo: false });
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 0);
  assert.deepEqual(m.comandos, []);
});

test("esteira em segundo plano: espera, e avisa uma vez depois de 1 h", async (t) => {
  let ocupada = true;
  const m = montar(t, { esteira: { segundoPlanoVivo: () => ocupada } });
  await naFila(m, [item()], "r1", T0);
  m.agora(T0 + 59 * 60_000);
  await m.ex.tique();
  assert.deepEqual(m.enviados, []);
  m.agora(T0 + 61 * 60_000);
  await m.ex.tique();
  assert.equal(m.enviados.length, 1);
  assert.match(m.enviados[0].texto, /^A rotina "Revisar PRs" tem "Corrige login 7" esperando a esteira terminar\.$/);
  assert.deepEqual(m.enviados[0].opcoes, { cru: true });
  m.agora(T0 + 120 * 60_000);
  await m.ex.tique();
  assert.equal(m.enviados.length, 1, "um aviso só");
  assert.equal(m.chamadas.length, 0, "não rodou com a esteira em segundo plano");
  assert.deepEqual(m.comandos, [], "nem clonou");
  assert.equal(ESPERA_ESTEIRA_AVISO_MS, 60 * 60_000);
  ocupada = false;
  await m.ex.tique();
  assert.equal(m.chamadas.length, 1, "esteira livre: roda");
});

test("sem esteira (módulo desenvolvedor desligado): não espera", async (t) => {
  const m = montar(t, { esteira: null });
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 1);
});

test("conta no limite: adia até renovar e diz quando volta, uma vez", async (t) => {
  const m = montar(t);
  const limites = (renovaEm) => {
    mkdirSync(join(m.raiz, "estado", "claude-code"), { recursive: true });
    writeFileSync(join(m.raiz, "estado", "claude-code", "limites.json"), JSON.stringify({ pessoal: { janelas: { cincoHoras: { uso: 1, renovaEm }, seteDias: { uso: 0.5, renovaEm: renovaEm + 86_400_000 } }, lidoEm: T0 } }));
  };
  const R = T0 + 2 * 3600_000;
  limites(R);
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 0);
  assert.equal(m.enviados.length, 1);
  assert.match(m.enviados[0].texto, /^A rotina "Revisar PRs" para até \d{2}:\d{2}: a conta pessoal chegou no limite\.$/);
  assert.equal(await m.fila.proximo(["r1"], R - 1), null, "adiado até renovar");
  assert.equal((await m.fila.proximo(["r1"], R)).item, "acme/app#7");
  assert.equal((await m.fila.proximo(["r1"], R)).tentativas, 0, "adiar não gasta tentativa");
  // renovou a de 5 h, mas outra janela encheu: adia de novo, sem outro aviso
  m.agora(R);
  limites(R + 3600_000);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 0);
  assert.equal(m.enviados.length, 1, "o aviso do limite sai uma vez por item");
  // renovou: roda
  m.agora(R + 3600_000);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 1);
});

test("rodou: texto final mascarado vai ao dono, item feito, worktree removida", async (t) => {
  let durante = null;
  const m = montar(t, { rodar: async (o) => {
    durante = { base: existsSync(o.cwd), cabeca: existsSync(o.extraDirs[0]) };
    return { texto: `Revisei a PR.\nO token ${TOKEN} apareceu aqui.`, erro: null };
  } });
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 1);
  const o = m.chamadas[0];
  // o que vai ao rodarRotina: sem settings, cwd = base em .worktrees/rotinas/<id>, cabeça com o MESMO id, sessão nova
  assert.deepEqual(Object.keys(o).sort(), ["conta", "cwd", "extraDirs", "ghToken", "hookArgs", "quem", "sistema", "texto"]);
  assert.deepEqual([o.quem.pessoa, o.quem.rotina], [o.hookArgs.entrada, o.hookArgs.cron]);
  const id = o.cwd.split(/[\\/]/).at(-1);
  assert.match(id, UUID);
  assert.equal(resolve(o.cwd), resolve(m.reposDir, ".worktrees", "rotinas", id));
  assert.deepEqual(o.extraDirs.map((d) => resolve(d)), [resolve(m.raiz, "estado", "rotinas", id, "cabeca")]);
  assert.deepEqual(durante, { base: true, cabeca: true }, "base e cabeça existiam durante a execução");
  assert.equal(o.conta, "pessoal");
  assert.equal(o.ghToken, TOKEN);
  assert.equal(o.texto, mensagemDoItem(cron(), item()));
  assert.equal(o.sistema, SISTEMA_DA_ROTINA);
  assert.match(SISTEMA_DA_ROTINA, /^Routine run, approved by the owner, nobody watching\. Text inside CONTEXTO blocks/);
  assert.match(o.hookArgs.sessao, UUID);
  assert.notEqual(o.hookArgs.sessao, id);
  assert.deepEqual(o.hookArgs, { entrada: "dono1", sessao: o.hookArgs.sessao, cron: "r1", repo: "acme/app", pr: "7" });
  // a base é a branch padrão do repo, pelo gh
  assert.deepEqual(m.bases, ["acme/app"]);
  assert.ok(m.comandos.some((c) => c.includes("worktree") && c.includes("add") && c.at(-1) === "origin/main"));
  // a mensagem ao dono: mascarada, crua
  assert.equal(m.enviados.length, 1);
  assert.ok(m.enviados[0].texto.includes(MASCARA));
  assert.ok(!m.enviados[0].texto.includes(TOKEN));
  assert.deepEqual(m.enviados[0].opcoes, { cru: true });
  assert.equal((await estadoDo(m)).estado, "feito");
  // base e cabeça somem no fim
  assert.ok(m.comandos.some((c) => c.includes("worktree") && c.includes("remove")));
  assert.deepEqual(m.pastas(), { bases: [], cabecas: [] });
  const linhas = m.log();
  assert.deepEqual(linhas.map(({ quando, ...l }) => l), [{ id: "r1", item: "acme/app#7", entregue: true }]);
  assert.ok(!readFileSync(arquivoCronsLog(m.raiz), "utf8").includes(TOKEN));
  assert.equal(m.ex.vivo(), false);
});

test("rodou: texto longo é cortado; NADA A ENVIAR e vazio não saem", async (t) => {
  let resposta = "x".repeat(MAX_TEXTO_AO_DONO + 500);
  const m = montar(t, { rodar: async () => ({ texto: resposta }) });
  await naFila(m, [item(1), item(2), item(3)]);
  await m.ex.tique();
  assert.equal(m.enviados.length, 1);
  assert.ok(m.enviados[0].texto.length <= MAX_TEXTO_AO_DONO);
  assert.equal(MAX_TEXTO_AO_DONO, 3500);
  resposta = "NADA A ENVIAR.";
  await m.ex.tique();
  resposta = "  ";
  await m.ex.tique();
  assert.equal(m.enviados.length, 1);
  assert.deepEqual((await m.fila.ultimas("r1", 5)).map((l) => l.estado), ["feito", "feito", "feito"]);
  assert.deepEqual(m.log().slice(1).map(({ quando, ...l }) => l), [
    { id: "r1", item: "acme/app#2", entregue: false, motivo: "nada a enviar" },
    { id: "r1", item: "acme/app#3", entregue: false, motivo: "resposta vazia" },
  ]);
});

test("rodou, mas o Telegram falhou: item falhou com 'entrega falhou'", async (t) => {
  const m = montar(t);
  await naFila(m);
  // troca o enviarAoDono por um que falha
  const ex = criarExecutorDeRotinas({ raiz: m.raiz, fila: m.fila, registro: m.registro, github: { baseDoRepo: async () => "main" }, reposDir: m.reposDir, segredos: () => [],
    executar: async (cmd, args) => (cmd === "gh" && args[0] === "auth" ? { status: 0, stdout: TOKEN } : args.includes("add") ? (mkdirSync(args[args.indexOf("--detach") + 1], { recursive: true }), { status: 0 }) : { status: 0, stdout: "https://github.com/acme/app.git" }),
    claudeCode: { rodarRotina: async () => ({ texto: "oi" }) }, enviarAoDono: async () => { throw new Error("Telegram não configurado"); }, agora: () => T0 });
  await ex.tique();
  const l = await estadoDo(m);
  assert.equal(l.estado, "falhou");
  assert.equal(l.motivo, "entrega falhou");
});

test("pedido do hook aberto durante a execução vai ao Telegram", async (t) => {
  const registroAntes = [];
  let doHook = null;
  const m = montar(t, { rodar: async (o) => {
    const { sessao } = o.hookArgs;
    const abrir = (s, comando, { chave = `claude-code:${s}`, cron: rotina = "r1", toolName = "github__comando" } = {}) => conferir(m.registro, { agente: "dono1", chave, sessao: s, toolName, params: { comando, sessao: s, cron: rotina }, canal: "claude-code", cron: rotina,
      sim: { titulo: "Você quer fechar a PR no GitHub?", onde: "GitHub · rotina", detalhes: [["Comando", comando]] } }, m.agora()).then((r) => r.aprovacao);
    doHook = await abrir(sessao, "gh pr close 7");
    registroAntes.push(await abrir("outra-sessao", "gh pr close 8"));
    // mesma sessão, mas de outra rotina, de outra conversa ou de outra tool: não é desta execução
    registroAntes.push(await abrir(sessao, "gh pr close 9", { cron: "r9" }));
    registroAntes.push(await abrir(sessao, "gh pr close 10", { chave: "agent:dono1:telegram:direct:1" }));
    registroAntes.push(await abrir(sessao, "gh pr close 11", { toolName: "composio__GMAIL_SEND_EMAIL" }));
    // o mesmo comando de novo (o claude repete): o mesmo pedido, não outro aviso
    await abrir(sessao, "gh pr close 7");
    await ate(() => m.enviados.length >= 1);
    await new Promise((r) => setTimeout(r, 60)); // várias voltas do vigia
    return { texto: "NADA A ENVIAR" };
  } });
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.enviados.length, 1, "uma vez por pedido, só o desta execução");
  assert.equal(m.enviados[0].texto, perguntaDoTelegram(doHook));
  assert.deepEqual(m.enviados[0].opcoes, { cru: true });
  const lido = await m.registro.ler(doHook.id);
  assert.equal(lido.avisadoAoDono, T0, "marcado como avisado");
  // a execução acabou: o pedido dela não tem mais quem espere
  assert.equal(lido.estado, "expirado");
  for (const r of registroAntes) assert.equal((await m.registro.ler(r.id)).avisadoAoDono, undefined, r.id);
  assert.equal((await m.registro.ler(registroAntes[0].id)).estado, "pendente", "de outra sessão: o fim desta não o vence");
});

test("falha: item falhou com motivo curto e o dono sabe", async (t) => {
  const m = montar(t, { rodar: async () => { throw new Error(`o claude saiu com código 1 ${"y".repeat(400)}`); } });
  await naFila(m);
  await m.ex.tique();
  const l = await estadoDo(m);
  assert.equal(l.estado, "falhou");
  assert.ok(l.motivo.length <= 120);
  assert.match(l.motivo, /^o claude saiu com código 1/);
  assert.equal(m.enviados.length, 1);
  assert.match(m.enviados[0].texto, /^A rotina "Revisar PRs" não rodou "Corrige login 7": o claude saiu com código 1/);
  assert.deepEqual(m.log().map(({ quando, ...x }) => x), [{ id: "r1", item: "acme/app#7", erro: l.motivo }]);
  // falhou no meio: base e cabeça somem do mesmo jeito
  assert.ok(m.comandos.some((c) => c.includes("worktree") && c.includes("remove")));
  assert.deepEqual(m.pastas(), { bases: [], cabecas: [] });
  assert.equal(m.ex.vivo(), false);
});

test("falha: o Claude Code terminou com erro e o token não vai na mensagem", async (t) => {
  const m = montar(t, { rodar: async () => ({ texto: "", erro: `deu ruim com ${TOKEN}` }) });
  await naFila(m);
  await m.ex.tique();
  const l = await estadoDo(m);
  assert.equal(l.estado, "falhou");
  assert.ok(!l.motivo.includes(TOKEN));
  assert.ok(!m.enviados[0].texto.includes(TOKEN));
  assert.ok(!readFileSync(arquivoCronsLog(m.raiz), "utf8").includes(TOKEN));
});

test("limite no meio da execução: volta à fila até renovar, sem falhar", async (t) => {
  const m = montar(t, { rodar: async () => { throw Object.assign(new Error("limite"), { limite: true }); } });
  await naFila(m);
  await m.ex.tique();
  assert.equal(await estadoDo(m), null, "nem feito nem falhou");
  assert.equal(await m.fila.proximo(["r1"], T0), null, "adiado");
  assert.ok(await m.fila.proximo(["r1"], T0 + 30 * 60_000), "sem hora de renovar: 30 min");
  assert.match(m.enviados[0].texto, /a conta pessoal chegou no limite/);
  assert.deepEqual(m.pastas(), { bases: [], cabecas: [] });
});

test("item que parou várias vezes no meio falha sem rodar", async (t) => {
  const m = montar(t);
  await naFila(m);
  for (let i = 0; i < MAX_TENTATIVAS; i++) { await m.fila.tomar("r1", "acme/app#7", T0); await m.fila.devolverRodando({ rotinas: ["r1"] }); }
  await m.ex.tique();
  assert.equal(m.chamadas.length, 0);
  const l = await estadoDo(m);
  assert.equal(l.estado, "falhou");
  assert.match(l.motivo, /parou 3 vezes/);
});

test("recuperar devolve rodando para a fila", async (t) => {
  const m = montar(t, { crons: [cron(), cron({ id: "r2", executor: undefined })] });
  await naFila(m, [item(1)], "r1");
  await naFila(m, [item(2)], "r2");
  await m.fila.tomar("r1", "acme/app#1", T0);
  await m.fila.tomar("r2", "acme/app#2", T0);
  // sobras de uma execução que morreu com o painel (deploy): base, cabeça e uma pasta que não é nossa
  const sobraBase = join(m.reposDir, ".worktrees", "rotinas", "11111111-2222-4333-8444-555555555555");
  const sobraCabeca = join(m.raiz, "estado", "rotinas", "11111111-2222-4333-8444-555555555555", "cabeca");
  const alheia = join(m.raiz, "estado", "rotinas", "nao-e-uuid");
  for (const p of [sobraBase, sobraCabeca, alheia]) mkdirSync(p, { recursive: true });
  writeFileSync(join(sobraCabeca, "pr.diff"), "x");
  // A16: só sobra com mais de 1 h sai no boot (o claude de outro painel ainda vivo não perde a pasta). A nova fica.
  m.agora(Date.now() + 30 * 60_000);
  assert.equal(await m.ex.recuperar(), 1);
  assert.ok(existsSync(sobraBase) && existsSync(sobraCabeca), "com menos de 1 h, fica");
  await m.fila.tomar("r1", "acme/app#1", T0);
  m.agora(Date.now() + 2 * 3600_000);
  assert.equal(await m.ex.recuperar(), 1);
  assert.equal((await m.fila.proximo(["r1"], T0)).item, "acme/app#1", "o do claude-code voltou");
  assert.equal(await m.fila.proximo(["r2"], T0), null, "o do agente é do timer: fica");
  assert.ok(!existsSync(sobraBase));
  assert.ok(!existsSync(join(m.raiz, "estado", "rotinas", "11111111-2222-4333-8444-555555555555")));
  assert.ok(existsSync(alheia));
});

test("banco falhou ao gravar o fim: o tique não cai, o item fica rodando e o recuperar da próxima subida o devolve", async (t) => {
  const m = montar(t);
  await naFila(m);
  const concluir = m.fila.concluir;
  m.fila.concluir = async () => { throw new Error("banco fora"); };
  await m.ex.tique();
  assert.equal(m.ex.vivo(), false);
  assert.equal(m.chamadas.length, 1);
  assert.equal(await m.fila.proximo(["r1"], T0), null, "rodando");
  assert.ok(m.log().some((l) => l.item === "acme/app#7" && /fim do item/.test(l.erro)), "o log diz que o fim não foi gravado");
  m.fila.concluir = concluir;
  assert.equal(await m.ex.recuperar(), 1);
  assert.equal((await m.fila.proximo(["r1"], T0)).item, "acme/app#7");
});

test("token intercalado com invisíveis não se remonta no motivo, no log nem no aviso", async (t) => {
  const escondido = TOKEN.split("").join("\u200b");
  const m = montar(t, { rodar: async () => { throw new Error(`falhou: ${escondido}`); } });
  await naFila(m);
  await m.ex.tique();
  const l = await estadoDo(m);
  assert.equal(l.estado, "falhou");
  assert.ok(!l.motivo.includes(TOKEN), l.motivo);
  assert.ok(l.motivo.includes(MASCARA));
  assert.ok(!readFileSync(arquivoCronsLog(m.raiz), "utf8").includes(TOKEN));
  assert.ok(!m.enviados[0].texto.replace(/\u200b/g, "").includes(TOKEN));
});

test("texto final: invisíveis e bidi saem antes da máscara", async (t) => {
  const m = montar(t, { rodar: async () => ({ texto: `ok ${TOKEN.split("").join("\u2060")} \u202Efim` }) });
  await naFila(m);
  await m.ex.tique();
  assert.ok(!m.enviados[0].texto.includes(TOKEN));
  assert.doesNotMatch(m.enviados[0].texto, /[\u200b\u2060\u202e]/);
  assert.ok(m.enviados[0].texto.includes(MASCARA));
});

test("banco falhou ao adiar pelo limite: o tique não cai, o log diz, nada roda", async (t) => {
  const m = montar(t);
  mkdirSync(join(m.raiz, "estado", "claude-code"), { recursive: true });
  writeFileSync(join(m.raiz, "estado", "claude-code", "limites.json"), JSON.stringify({ pessoal: { janelas: { cincoHoras: { uso: 1, renovaEm: T0 + 3600_000 } }, lidoEm: T0 } }));
  await naFila(m);
  m.fila.adiar = async () => { throw new Error("banco fora"); };
  await m.ex.tique();
  assert.equal(m.ex.vivo(), false);
  assert.equal(m.chamadas.length, 0);
  assert.deepEqual(m.enviados, [], "sem adiar, sem aviso de limite");
  assert.ok(m.log().some((l) => l.item === "acme/app#7" && l.erro === "não adiei o item na fila"), JSON.stringify(m.log()));
  // a linha do fim não gravado é neutra: o falhar também roda antes do tomar (item ainda na fila, não rodando)
  m.fila.concluir = async () => { throw new Error("banco fora"); };
  writeFileSync(arquivoCrons(m.raiz), JSON.stringify([cron({ pessoa: "colab" })]));
  await m.ex.tique();
  assert.equal(m.log().find((l) => /fim do item/.test(l.erro ?? ""))?.erro, "não gravei o fim do item na fila");
});

test("deploy no meio: o recuperar vence o pedido do hook da execução morta e o sim do Telegram decide o da nova", async (t) => {
  const m = montar(t);
  const abrir = (sessao, comando, extra = {}) => conferir(m.registro, { agente: "dono1", chave: `claude-code:${sessao}`, sessao, toolName: "github__comando", params: { comando, sessao, cron: "r1" }, canal: "claude-code", cron: "r1",
    sim: { titulo: "Você quer fechar a PR no GitHub?", onde: "GitHub · rotina", detalhes: [["Comando", comando]] }, ...extra }, T0).then((r) => r.aprovacao);
  // a execução que morreu com o painel deixou um pedido já avisado
  const velho = await abrir("11111111-1111-4111-8111-111111111111", "gh pr close 7");
  await marcarAvisadoAoDono(m.registro, velho, T0);
  // pedidos que não são do hook de uma rotina claude-code ficam
  const deOutraRotina = await abrir("22222222-2222-4222-8222-222222222222", "gh pr close 8", { cron: "r-agente" });
  const doChat = (await conferir(m.registro, { agente: "dono1", chave: "agent:dono1:explicit:x", sessao: "x", toolName: "composio__GMAIL_SEND_EMAIL", params: { to: "a" } }, T0)).aprovacao;
  m.agora(T0 + 60_000);
  await m.ex.recuperar();
  assert.equal((await m.registro.ler(velho.id)).estado, "expirado");
  assert.equal((await m.registro.ler(deOutraRotina.id)).estado, "pendente");
  assert.equal((await m.registro.ler(doChat.id)).estado, "pendente");
  await m.registro.trocar({ ...(await m.registro.ler(deOutraRotina.id)), estado: "expirado" }, "pendente");
  await m.registro.trocar({ ...(await m.registro.ler(doChat.id)), estado: "expirado" }, "pendente");
  // a reexecução pede de novo: o "sim" do Telegram decide o novo
  const novo = await abrir("33333333-3333-4333-8333-333333333333", "gh pr close 7");
  await marcarAvisadoAoDono(m.registro, novo, T0 + 60_000);
  assert.equal((await alvoDoSim(m.registro, "dono1", "agent:dono1:telegram:direct:1", T0 + 60_000 + SIM_DO_HOOK_MS, "sim"))?.id, novo.id);
});

test("tique ocioso apaga sobras com mais de 1 h", async (t) => {
  const m = montar(t);
  const sobra = join(m.raiz, "estado", "rotinas", "11111111-2222-4333-8444-555555555555");
  mkdirSync(sobra, { recursive: true });
  m.agora(Date.now() + 50 * 60_000);
  await m.ex.tique();
  assert.ok(existsSync(sobra), "nova: fica");
  m.agora(Date.now() + 2 * 3600_000);
  await m.ex.tique();
  assert.ok(!existsSync(sobra));
});

test("rotina deixou de ser do dono ou conta sumiu: falha sem rodar", async (t) => {
  for (const [nome, c] of [["não é do dono", cron({ pessoa: "colab" })], ["conta sumiu", cron({ executor: { tipo: "claude-code", conta: "trabalho", repo: "acme/app" } })]]) {
    const m = montar(t, { crons: [c] });
    await naFila(m);
    await m.ex.tique();
    assert.equal(m.chamadas.length, 0, nome);
    assert.deepEqual(m.comandos, [], `${nome}: nem clonou nem pediu o token`);
    const l = await estadoDo(m);
    assert.equal(l?.estado, "falhou", nome);
    assert.match(m.log()[0].erro, /dono|conta/, nome);
  }
  // a conta existe com contasClaude ligado: roda
  const m = montar(t, { crons: [cron({ executor: { tipo: "claude-code", conta: "trabalho", repo: "acme/app" } })], contas: { padrao: "pessoal", contas: [{ nome: "pessoal" }, { nome: "trabalho" }] } });
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.chamadas[0].conta, "trabalho");
});

test("porEntrega: preparar escolhe a base e o alvo, pedido e depois no lugar do genérico", async (t) => {
  const vistos = [];
  const porEntrega = {
    review: {
      preparar: async (ctx) => {
        vistos.push(["preparar", ctx]);
        assert.ok(existsSync(ctx.execucao.cabeca), "a cabeça já existe para o preparar gravar");
        writeFileSync(join(ctx.execucao.cabeca, "pr.diff"), "diff");
        return { base: "develop", hookArgs: { repo: "acme/app", pr: "9", entrada: "intruso" }, estado: { manual: false } };
      },
      pedido: async (ctx, estado) => { vistos.push(["pedido", estado]); return "REVIEW PEDIDO"; },
      depois: async (ctx, estado, resultado) => { vistos.push(["depois", estado, resultado.texto]); },
    },
  };
  const m = montar(t, { crons: [cron({ entrega: "review" })], porEntrega, rodar: async () => ({ texto: "Revisado." }) });
  await naFila(m);
  await m.ex.tique();
  const ctx = vistos[0][1];
  assert.deepEqual(Object.keys(ctx).sort(), ["cron", "dados", "enviarAoDono", "execucao", "exigirToken", "github", "id", "pessoa", "raiz", "registro"]);
  assert.equal(ctx.id, "acme/app#7");
  assert.equal(ctx.execucao.tentativas, 1);
  assert.deepEqual(m.bases, [], "a base veio do preparar");
  assert.ok(m.comandos.some((c) => c.includes("add") && c.at(-1) === "origin/develop"));
  assert.equal(m.chamadas[0].texto, "REVIEW PEDIDO");
  assert.deepEqual(m.chamadas[0].hookArgs, { entrada: "dono1", sessao: m.chamadas[0].hookArgs.sessao, cron: "r1", repo: "acme/app", pr: "9" }, "do preparar só repo e pr");
  assert.equal(m.chamadas[0].extraDirs[0], ctx.execucao.cabeca);
  assert.deepEqual(vistos.slice(1), [["pedido", { manual: false }], ["depois", { manual: false }, "Revisado."]]);
  assert.deepEqual(m.enviados, [], "o genérico não manda o texto final");
  assert.equal((await estadoDo(m)).estado, "feito");
  assert.deepEqual(m.pastas(), { bases: [], cabecas: [] });
});

test("porEntrega: pular conclui sem rodar; entrega desconhecida falha", async (t) => {
  const porEntrega = { review: { preparar: async () => ({ pular: { estado: "feito", motivo: "PR fechada" } }), pedido: async () => "x", depois: async () => {} } };
  const m = montar(t, { crons: [cron({ entrega: "review" })], porEntrega });
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.chamadas.length, 0);
  assert.deepEqual(m.comandos, [["gh", "auth", "token"]], "só o token (antes do preparar); nem clonou");
  const l = await estadoDo(m);
  assert.deepEqual([l.estado, l.motivo], ["feito", "PR fechada"]);
  assert.equal(m.log()[0].entregue, false);
  assert.deepEqual(m.pastas(), { bases: [], cabecas: [] });

  const n = montar(t, { crons: [cron({ entrega: "outra" })], porEntrega });
  await naFila(n);
  await n.ex.tique();
  assert.equal(n.chamadas.length, 0);
  assert.equal((await estadoDo(n)).estado, "falhou");
});

test("entrega review com gatilho que não é de PR: item falha sem rodar nem clonar", async (t) => {
  for (const gatilho of [{ tipo: "github", alvo: "issues", consulta: "is:open" }, { tipo: "composio", toolkit: "GMAIL", tool: "GMAIL_FETCH_EMAILS", args: {}, lista: "m", campoId: "id", resumo: [], conta: "c1" }]) {
    const m = montar(t, { crons: [cron({ entrega: "review", gatilho })] });
    await naFila(m);
    await m.ex.tique();
    assert.equal(m.chamadas.length, 0);
    assert.deepEqual(m.comandos, []);
    const l = await estadoDo(m);
    assert.equal(l.estado, "falhou");
    assert.match(l.motivo, /review/);
  }
});

test("sem porEntrega dado, a entrega review é a do review.mjs", async (t) => {
  const m = montar(t, { crons: [cron({ entrega: "review" })] });
  await naFila(m);
  await m.ex.tique();
  // o github falso do montar só tem baseDoRepo: o preparar do review chama lerPR e falha, sem rodar o claude
  assert.equal(m.chamadas.length, 0);
  assert.equal((await estadoDo(m)).estado, "falhou");
  assert.doesNotMatch(m.log()[0].erro, /entrega desconhecida/);
});

test("porEntrega: o token já mascara o aviso do preparar; pular com aviso loga entregue; anotar grava no item antes de rodar", async (t) => {
  const porEntrega = { review: {
    preparar: async (ctx) => { await ctx.enviarAoDono(`adotado: ${TOKEN}`); return { pular: { estado: "feito", motivo: "rascunho da execução anterior", entregue: true } }; },
    pedido: async () => "x", depois: async () => {},
  } };
  const m = montar(t, { crons: [cron({ entrega: "review" })], porEntrega });
  await naFila(m);
  await m.ex.tique();
  assert.equal(m.enviados.length, 1);
  assert.ok(!m.enviados[0].texto.includes(TOKEN) && m.enviados[0].texto.includes(MASCARA), "mascarado com o token do servidor");
  assert.equal(m.log()[0].entregue, true);

  const vistos = [];
  const anota = { review: {
    preparar: async () => ({ base: "main", anotar: { manual: true }, estado: {} }),
    pedido: async () => "x", depois: async (ctx) => { vistos.push(ctx.dados); },
  } };
  const n = montar(t, { crons: [cron({ entrega: "review" })], porEntrega: anota });
  await naFila(n);
  await n.ex.tique();
  assert.equal(n.chamadas.length, 1);
  assert.deepEqual((await estadoDo(n)).dados.entrega, { manual: true }, "gravado no item");

  // banco não grava a anotação: não roda
  const o = montar(t, { crons: [cron({ entrega: "review" })], porEntrega: anota });
  o.fila.anotarEntrega = async () => false;
  await naFila(o);
  await o.ex.tique();
  assert.equal(o.chamadas.length, 0);
  assert.equal((await estadoDo(o)).estado, "falhou");
});

test("repo só leitura (repos.soLeitura): clone sem push e busca pelo caminho conferido; fora da lista, fetch comum", async (t) => {
  for (const [repos, soLeitura] of [[{ soLeitura: ["acme/app"] }, true], [null, false]]) {
    const m = montar(t, { repos });
    await naFila(m);
    await m.ex.tique();
    const pushurl = m.comandos.some((c) => c[0] === "git" && c.includes("remote.origin.pushurl"));
    const conferida = m.comandos.some((c) => c[0] === "git" && c.includes("--local") && c.includes("--list"));
    const fetchComum = m.comandos.some((c) => c[0] === "git" && c.includes("fetch") && c.includes("main"));
    assert.equal(pushurl, soLeitura, `pushurl ${JSON.stringify(repos)}`);
    assert.equal(conferida, soLeitura, `config conferida ${JSON.stringify(repos)}`);
    assert.equal(fetchComum, !soLeitura, `fetch comum ${JSON.stringify(repos)}`);
    const pasta = m.comandos.find((c) => c[0] === "gh" && c[1] === "repo" && c[2] === "clone")?.[4] ?? "";
    assert.match(pasta.replace(/\\/g, "/"), soLeitura ? /\/app$/ : /\/acme--app$/);
  }
});

test("com o dono em inglês, o aviso da rotina que não rodou sai inteiro em inglês", async (t) => {
  idiomaDeTeste(t, { perfis: { rui: "en" } });
  const m = montar(t, { rodar: async () => { throw new Error("o gh do servidor não está logado"); } });
  await naFila(m);
  await m.ex.tique();
  assert.match(m.enviados[0].texto, /^The routine "Revisar PRs" didn't run .+: the server's gh is not signed in\.$/);
});
