import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { filaDe, propor, usarFila } from "../empresa/brain.mjs";
import { filaEmMemoria } from "../empresa/fila.mjs";
import { PREAMBULO } from "../aprovacao/crons.mjs";
import { lerAvisos } from "./avisos.mjs";
import { lerErros } from "../comum/erros.mjs";
import { alertasDasTarefas, avisarPorEmail, canaisDoHistorico, conferirPermissoes, entregaDoAmbiente, enviarAvisoDaSessao, entregarPeloTelegram, perguntarAoGateway, rodada } from "./timer.mjs";
import { agentesParaConfig, montarConfig } from "../agente/config.mjs";
import { lerIntegracoes } from "../conexoes/integracoes.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { relativo } from "../comum/caminhos.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(AQUI, "timer.mjs");
const GITATTRIBUTES = readFileSync(resolve(AQUI, "../../.gitattributes"), "utf8");
const GITIGNORE = readFileSync(resolve(AQUI, "../../.gitignore"), "utf8");
const HORA = 60 * 60 * 1000;

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function escrever(raiz, caminho, conteudo) {
  const alvo = join(raiz, caminho);
  mkdirSync(dirname(alvo), { recursive: true });
  writeFileSync(alvo, conteudo);
}

// Um remoto vazio e o clone do PC do brain, como em git-sync.test.mjs.
function montar() {
  const base = mkdtempSync(join(tmpdir(), "timer-"));
  const remoto = join(base, "remoto.git");
  git(base, "init", "-q", "--bare", "-b", "main", remoto);
  const pc = join(base, "pc");
  git(base, "clone", "-q", remoto, pc);
  git(pc, "config", "user.name", "teste");
  git(pc, "config", "user.email", "teste@exemplo.invalid");
  git(pc, "checkout", "-q", "-b", "main");
  escrever(pc, ".gitattributes", GITATTRIBUTES);
  escrever(pc, ".gitignore", GITIGNORE);
  escrever(pc, "RULES.md", "# RULES.md\n\n1. Regra um.\n");
  escrever(pc, "MEMORY.md", "# MEMORY.md\n\n- 2026-10-01: fato inicial.\n");
  escrever(pc, "config/identidade-git.json", JSON.stringify({ padrao: { nome: "dono-teste", email: "dono@exemplo.invalid" } }));
  git(pc, "add", "-A");
  git(pc, "commit", "-q", "-m", "inicial");
  git(pc, "push", "-q", "-u", "origin", "main");
  return { base, remoto, pc };
}

test("uma rodada expira a proposta velha, refaz a cópia e sobe o commit da pessoa, como o dono", async () => {
  const { pc, remoto } = montar();
  const agora = Date.parse("2026-10-09T12:00:00Z");
  escrever(pc, "privado/ana/memory/2026-10-09.md", "- 2026-10-09: prefere resposta curta.\n");
  escrever(pc, "privado/ana/RULES.md", "# cópia velha\n");
  usarFila(pc, filaEmMemoria());
  const velha = await propor(pc, { pessoa: "ana", caminho: "MEMORY.md", texto: "fato antigo", agora: agora - 73 * HORA });
  const recente = await propor(pc, { pessoa: "ana", caminho: "MEMORY.md", texto: "fato novo", agora: agora - HORA });

  const r = await rodada({ raiz: pc, agora });

  assert.deepEqual(r.expiradas.map((p) => p.id), [velha.id]);
  assert.equal(filaDe(pc).linhas.get(velha.id).estado, "expirada");
  assert.equal(filaDe(pc).linhas.get(recente.id).estado, "pendente");
  assert.equal(readFileSync(join(pc, "privado/ana/RULES.md"), "utf8"), readFileSync(join(pc, "RULES.md"), "utf8"));
  assert.equal(r.sync.status, "ok");
  assert.deepEqual(r.alertas, []);
  const commits = git(pc, "log", "--format=%an <%ae>|%cn|%s").split("\n");
  assert.ok(commits.includes("dono-teste <dono@exemplo.invalid>|dono-teste|Add privado/ana/memory/2026-10-09.md"), commits.join("\n"));
  assert.ok(commits.every((c) => !/agente|brain sync/.test(c)), commits.join("\n"));
  assert.equal(git(remoto, "rev-parse", "main"), git(pc, "rev-parse", "HEAD"));
  assert.equal(git(pc, "status", "--porcelain"), "");
});

test("proposta expirada avisa quem pediu", async () => {
  const { pc } = montar();
  const agora = Date.parse("2026-10-09T12:00:00Z");
  usarFila(pc, filaEmMemoria());
  const velha = await propor(pc, { pessoa: "ana", caminho: "MEMORY.md", texto: "fato antigo", agora: agora - 73 * HORA });
  const avisos = [];
  await rodada({ raiz: pc, agora, enviar: async (pessoa, texto) => avisos.push([pessoa, texto]) });
  const aviso = avisos.find(([pessoa, texto]) => pessoa === "ana" && texto.includes(velha.id));
  assert.ok(aviso, JSON.stringify(avisos));
  assert.match(aviso[1], /expirou/);
});

test("rodada sem banco não tenta avisar propostas nem vira alerta", async () => {
  const { pc } = montar();
  const bancoAntes = process.env.BRAIN_DB_URL;
  delete process.env.BRAIN_DB_URL;
  try {
    usarFila(pc, filaEmMemoria());
    const agora = Date.parse("2026-10-09T12:00:00Z");
    const p = await propor(pc, { pessoa: "ana", caminho: "MEMORY.md", texto: "fato novo", agora });
    const r = await rodada({ raiz: pc, agora });
    assert.ok(!r.alertas.some((a) => a.detalhe.startsWith("avisar-propostas")));
    assert.equal(filaDe(pc).linhas.get(p.id).avisadaEm, undefined);
    assert.equal(filaDe(pc).linhas.get(p.id).estado, "pendente");
  } finally {
    if (bancoAntes === undefined) delete process.env.BRAIN_DB_URL;
    else process.env.BRAIN_DB_URL = bancoAntes;
  }
});

test("um passo que lança vira alerta de erro e os outros passos rodam", async () => {
  const { pc, remoto } = montar();
  const agora = Date.parse("2026-10-09T12:00:00Z");
  escrever(pc, "privado/ana/memory/2026-10-09.md", "- 2026-10-09: fato.\n");
  escrever(pc, relativo.pessoas, "{ quebrado");
  usarFila(pc, filaEmMemoria());
  const velha = await propor(pc, { pessoa: "ana", caminho: "MEMORY.md", texto: "fato antigo", agora: agora - 73 * HORA });

  const r = await rodada({ raiz: pc, agora });

  const erro = r.alertas.find((a) => a.tipo === "erro");
  assert.ok(erro.detalhe.startsWith("sincronizar: "));
  assert.equal(erro.novo, true);
  assert.deepEqual(r.expiradas.map((p) => p.id), [velha.id]);
  assert.equal(r.sync.status, "ok");
  assert.equal(git(remoto, "rev-parse", "main"), git(pc, "rev-parse", "HEAD"));
});

test("se o próprio sync lança, o resultado traz sync com status erro", async () => {
  const base = mkdtempSync(join(tmpdir(), "timer-sem-git-"));
  const r = await rodada({ raiz: base });
  assert.deepEqual(r.expiradas, []);
  assert.deepEqual(r.sync, { status: "erro" });
  assert.ok(r.alertas.some((a) => a.tipo === "erro" && a.detalhe.startsWith("sync: ")));
});

test("CLI: uma rodada em repo limpo sai com 0 e imprime JSON", () => {
  const { pc } = montar();
  const r = spawnSync("node", [SCRIPT, "--raiz", pc], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const saida = JSON.parse(r.stdout);
  assert.equal(saida.sync.status, "limpo");
  assert.deepEqual(saida.alertas, []);
  assert.deepEqual(saida.expiradas, []);
});

test("CLI: alerta novo sai no stderr e o código é 2", () => {
  const { pc } = montar();
  escrever(pc, "privado/ana/memory/x.md", "tudo certo\n");
  escrever(pc, relativo.pessoas, "{ quebrado");
  const r = spawnSync("node", [SCRIPT, "--raiz", pc], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^ALERTA erro: sincronizar: /m);
  assert.equal(JSON.parse(r.stdout).alertas[0].tipo, "erro");
});

test("CLI: --a-cada abaixo de 30 segundos é erro de uso", () => {
  const r = spawnSync("node", [SCRIPT, "--a-cada", "5"], { encoding: "utf8", timeout: 10_000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /30/);
});

test("uma rodada com cron devido chama o perguntar falso como a pessoa do cron", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ ana: {} }));
  escrever(pc, relativo.crons, JSON.stringify([{ id: "c1", pessoa: "ana", horario: "0 8 * * *", pedido: "resumir as horas", enviaPara: [] }]));
  const chamadas = [];
  const perguntar = async (pessoa, pedido) => { chamadas.push([pessoa, pedido.replace(PREAMBULO, "")]); return "NADA A ENVIAR"; };
  const primeira = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar });
  assert.deepEqual(chamadas, []);
  assert.deepEqual(primeira.crons, { rodados: [], falhas: [], adiados: 0 });
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar });
  assert.deepEqual(chamadas, [["ana", "resumir as horas"]]);
  assert.equal(r.crons.rodados.length, 1);
  assert.deepEqual(r.crons.falhas, []);
});

test("uma rodada sem config/crons.json não chama o perguntar, mas avança o estado", async () => {
  const { pc } = montar();
  const perguntar = async () => { throw new Error("não devia chamar"); };
  const agora = Date.parse("2026-10-12T11:00:00Z");
  const r = await rodada({ raiz: pc, agora, perguntar });
  assert.deepEqual(r.crons, { rodados: [], falhas: [], adiados: 0 });
  assert.deepEqual(r.alertas, []);
  assert.equal(JSON.parse(readFileSync(join(pc, ".git/brain-crons-estado.json"), "utf8")).ultimaRodada, agora);
});

test("cron de pessoa fora do registro não chama o perguntar", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ ana: { numero: "+5511999990000" } }));
  escrever(pc, relativo.crons, JSON.stringify([{ id: "c1", pessoa: "ex", horario: "0 8 * * *", pedido: "x", enviaPara: [] }]));
  const perguntar = async () => { throw new Error("não devia chamar"); };
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar });
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar });
  assert.deepEqual(r.crons.falhas, [{ id: "c1", erro: "pessoa não cadastrada", causa: "pessoa removida" }]);
});

test("config/crons.json corrompido vira alerta de erro do passo crons", async () => {
  const { pc } = montar();
  escrever(pc, relativo.crons, "{ quebrado");
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar: async () => "" });
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar: async () => "" });
  assert.ok(r.alertas.some((a) => a.tipo === "erro" && a.detalhe.startsWith("crons: ")));
});

test("passo que lança vira uma linha no registro e a segunda rodada do dia não repete", async () => {
  const { pc } = montar();
  const agora = Date.parse("2026-10-09T12:00:00Z");
  escrever(pc, "privado/ana/memory/2026-10-09.md", "- 2026-10-09: fato.\n");
  escrever(pc, relativo.pessoas, "{ quebrado");
  await rodada({ raiz: pc, agora });
  await rodada({ raiz: pc, agora: agora + HORA });
  const erros = lerErros(pc, { mes: "2026-10" }).filter((e) => e.tipo === "sincronizar");
  assert.equal(erros.length, 1);
  assert.equal(erros[0].origem, "timer");
  assert.equal(erros[0].pessoa, null);
  assert.equal(erros[0].frase, "passo timer falhou");
  await rodada({ raiz: pc, agora: agora + 24 * HORA });
  assert.equal(lerErros(pc, { mes: "2026-10" }).filter((e) => e.tipo === "sincronizar").length, 2);
});

test("alerta do git-sync também vai para o registro, com o tipo do alerta", async () => {
  const base = mkdtempSync(join(tmpdir(), "timer-sem-git-"));
  await rodada({ raiz: base, agora: Date.parse("2026-10-09T12:00:00Z") });
  assert.ok(lerErros(base, { mes: "2026-10" }).some((e) => e.origem === "timer" && e.tipo === "sync"));
  const pc = montar().pc;
  escrever(pc, "privado/ana/memory/x.md", "token: " + "ghp_" + "a1B2".repeat(9) + "\n");
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-09T12:00:00Z") });
  const alerta = r.alertas.find((a) => a.tipo !== "erro");
  assert.ok(alerta, JSON.stringify(r.alertas));
  assert.ok(lerErros(pc, { mes: "2026-10" }).some((e) => e.tipo === alerta.tipo && e.frase === "git " + alerta.tipo));
});

test("cron que falha vira alerta com texto fixo, sem a mensagem do erro", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ ana: {} }));
  escrever(pc, relativo.crons, JSON.stringify([{ id: "c1", pessoa: "ana", horario: "0 8 * * *", pedido: "pedido secreto", enviaPara: [] }]));
  const perguntar = async () => { throw new Error("SEGREDO do gateway"); };
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar });
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar });
  assert.deepEqual(r.alertas, [{ tipo: "erro", detalhe: "cron c1: consulta ao gateway falhou", novo: true }]);
  assert.ok(!JSON.stringify(r.alertas).includes("SEGREDO"));
  assert.deepEqual(lerErros(pc, { mes: "2026-10" }).filter((e) => e.tipo === "cron").map((e) => e.origem), ["cron"]);
});

test("CLI: cron que falha sai com 2 e o alerta vai ao stderr", () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ ana: {} }));
  escrever(pc, relativo.crons, JSON.stringify([{ id: "c1", pessoa: "ex", horario: "* * * * *", pedido: "x", enviaPara: [] }]));
  const estado = join(pc, ".git/brain-crons-estado.json");
  writeFileSync(estado, JSON.stringify({ ultimaRodada: Date.now() - 5 * 60 * 1000 }));
  const r = spawnSync("node", [SCRIPT, "--raiz", pc], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /^ALERTA erro: cron c1: pessoa removida$/m);
});

test("cron sem canal, nada a enviar ou resposta vazia não gera alerta", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ ana: {} }));
  escrever(pc, relativo.crons, JSON.stringify(["x", "y", "z"].map((id) => ({ id, pessoa: "ana", horario: "0 8 * * *", pedido: id, enviaPara: [] }))));
  const respostas = { x: "tem novidade", y: "NADA A ENVIAR", z: "  " };
  const perguntar = async (_p, pedido) => respostas[pedido.replace(PREAMBULO, "")];
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar });
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar });
  assert.equal(r.crons.rodados.length, 3);
  assert.deepEqual(r.alertas, []);
});

test("orçamento gasto: os crons que não começaram rodam na rodada seguinte, uma vez só", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ ana: {} }));
  escrever(pc, relativo.crons, JSON.stringify(["a", "b", "c"].map((id) => ({ id, pessoa: "ana", horario: "0 8 * * *", pedido: id, enviaPara: [] }))));
  const chamadas = [];
  let t = 0;
  const perguntar = async (_p, pedido) => { chamadas.push(pedido.replace(PREAMBULO, "")); t += 3 * 60 * 1000; return "NADA A ENVIAR"; };
  const opcoes = { raiz: pc, perguntar, relogio: () => t, orcamentoCronsMs: 5 * 60 * 1000 };
  await rodada({ ...opcoes, agora: Date.parse("2026-10-12T10:30:00Z") });
  const r1 = await rodada({ ...opcoes, agora: Date.parse("2026-10-12T11:00:00Z") });
  assert.deepEqual(chamadas, ["a", "b"]);
  assert.equal(r1.crons.adiados, 1);
  const r2 = await rodada({ ...opcoes, agora: Date.parse("2026-10-12T11:05:00Z") });
  assert.deepEqual(chamadas, ["a", "b", "c"]);
  assert.equal(r2.crons.adiados, 0);
  await rodada({ ...opcoes, agora: Date.parse("2026-10-12T11:10:00Z") });
  assert.deepEqual(chamadas, ["a", "b", "c"]);
});

test("alerta da rodada vai por email uma vez por dia, com chave que não depende da mensagem da exceção", async () => {
  const { pc } = montar();
  const agora = Date.parse("2026-10-09T12:00:00Z");
  const enviados = [];
  const enviar = async (m) => enviados.push(m.assunto);
  const r1 = { alertas: [{ tipo: "erro", detalhe: "sync: falhou às 12:00:01", novo: true }, { tipo: "sem-push", detalhe: "sem conseguir falar com o remoto desde 2026-10-09T10:00:00.000Z", novo: true }] };
  const r2 = { alertas: [{ tipo: "erro", detalhe: "sync: falhou às 12:05:07", novo: true }, { tipo: "erro", detalhe: "cron c1: entrega falhou", novo: true }] };

  assert.deepEqual(await avisarPorEmail(pc, r1, { agora, enviar }), ["enviado", "enviado"]);
  assert.deepEqual(await avisarPorEmail(pc, r2, { agora: agora + 5 * 60 * 1000, enviar }), ["repetido", "enviado"]);
  assert.equal(enviados.length, 3);
  assert.deepEqual(await avisarPorEmail(pc, r1, { agora, ambiente: {} }), ["sem-canal", "sem-canal"]);
});

const PESSOAS_TG = { gustavo: { dono: true, telegram: { id: 111, grupo: -1002, topicos: { rotinas: 7, alertas: 9 } } } };

// O `buscar` falso grava cada chamada à Bot API; nenhuma rede de verdade.
function telegramFalso(pc, { token = "T0KEN", pessoas = PESSOAS_TG } = {}) {
  escrever(pc, relativo.pessoas, JSON.stringify(pessoas));
  const chamadas = [];
  const buscar = async (url, init) => { chamadas.push({ url, corpo: JSON.parse(init.body) }); return { ok: true, json: async () => ({ result: { message_id: chamadas.length } }) }; };
  const ambiente = token ? { TELEGRAM_BOT_TOKEN: token } : {};
  return { chamadas, entregar: entregarPeloTelegram(pc, { ambiente, buscar }) };
}

test("entrega pelo Telegram: rotinas e alertas vão ao tópico, dono e o slug do dono vão ao privado", async () => {
  const { pc } = montar();
  const { chamadas, entregar } = telegramFalso(pc);
  await entregar("rotinas", "resumo");
  await entregar("alertas", "caiu");
  await entregar("dono", "oi");
  await entregar("gustavo", "oi de novo");
  assert.deepEqual(chamadas.map((c) => c.corpo), [
    { chat_id: -1002, message_thread_id: 7, text: "resumo" },
    { chat_id: -1002, message_thread_id: 9, text: "caiu" },
    { chat_id: 111, text: "oi" },
    { chat_id: 111, text: "oi de novo" },
  ]);
  assert.match(chamadas[0].url, /\/botT0KEN\/sendMessage$/);
});

test("entrega pelo Telegram: JID de grupo, número e pessoa desconhecida são recusados sem chamar a API", async () => {
  const { pc } = montar();
  const { chamadas, entregar } = telegramFalso(pc);
  await assert.rejects(entregar("120363000000000001@g.us", "oi"), /número de telefone/);
  await assert.rejects(entregar("+5551999990000", "oi"), /número de telefone/);
  await assert.rejects(entregar("bia", "oi"), /desconhecido/);
  assert.deepEqual(chamadas, []);
});

test("entrega pelo Telegram: sem token ou sem telegram do dono, falha com 'Telegram não configurado'", async () => {
  const { pc } = montar();
  const { entregar: semToken } = telegramFalso(pc, { token: "" });
  await assert.rejects(semToken("rotinas", "oi"), /Telegram não configurado/);
  const { entregar: semTelegram } = telegramFalso(pc, { pessoas: { gustavo: { dono: true, telegram: null } } });
  await assert.rejects(semTelegram("rotinas", "oi"), /Telegram não configurado/);
});

test("rodada: entrega do cron sem Telegram configurado vira falha 'entrega falhou' do cron, sem derrubar a rodada", async () => {
  const { pc } = montar();
  const { entregar } = telegramFalso(pc, { token: "", pessoas: { gustavo: { dono: true, telegram: null } } });
  escrever(pc, relativo.crons, JSON.stringify([{ id: "c1", pessoa: "gustavo", horario: "0 8 * * *", pedido: "resumo", enviaPara: ["rotinas"] }]));
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar: async () => "x", enviar: entregar });
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar: async () => "resumo pronto", enviar: entregar });
  assert.deepEqual(r.crons.falhas, [{ id: "c1", destino: "rotinas", erro: "Telegram não configurado", causa: "entrega falhou" }]);
});

test("rodada: só BRAIN_ENTREGA=telegram liga a entrega; =whatsapp não liga mais nada", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify(PESSOAS_TG));
  escrever(pc, relativo.crons, JSON.stringify([{ id: "c1", pessoa: "gustavo", horario: "0 8 * * *", pedido: "resumo", enviaPara: ["rotinas"] }]));
  const antes = process.env.BRAIN_ENTREGA;
  const antesToken = process.env.TELEGRAM_BOT_TOKEN;
  const buscaAntes = globalThis.fetch;
  const chamadas = [];
  globalThis.fetch = async (url, init) => { chamadas.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ result: { message_id: 1 } }) }; };
  process.env.TELEGRAM_BOT_TOKEN = "T0KEN";
  try {
    process.env.BRAIN_ENTREGA = "whatsapp";
    await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar: async () => "x" });
    await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar: async () => "resumo pronto" });
    assert.deepEqual(chamadas, []);

    process.env.BRAIN_ENTREGA = "telegram";
    escrever(pc, relativo.crons, JSON.stringify([{ id: "c2", pessoa: "gustavo", horario: "0 9 * * *", pedido: "resumo", enviaPara: ["rotinas"], aprovadoEm: "2026-10-12T00:00:00Z" }]));
    await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:30:00Z"), perguntar: async () => "x" });
    const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T12:00:00Z"), perguntar: async () => "resumo pronto" });
    assert.deepEqual(r.crons.rodados, [{ id: "c2", pessoa: "gustavo", entregues: ["rotinas"] }]);
    assert.deepEqual(chamadas, [{ chat_id: -1002, message_thread_id: 7, text: "resumo pronto" }]);
  } finally {
    globalThis.fetch = buscaAntes;
    for (const [k, v] of [["BRAIN_ENTREGA", antes], ["TELEGRAM_BOT_TOKEN", antesToken]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test("rodada entrega a resposta do cron pelo enviar recebido, para enviaPara ou para quem pediu", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ ana: { numero: "+5551999990000" } }));
  escrever(pc, relativo.crons, JSON.stringify([{ id: "c1", pessoa: "ana", horario: "0 8 * * *", pedido: "resumo", enviaPara: [] }]));
  const envios = [];
  const enviar = async (destino, texto) => { envios.push([destino, texto]); };
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar: async () => "x", enviar });
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar: async () => "42 horas na semana", enviar });
  assert.deepEqual(envios, [["ana", "42 horas na semana"]]);
  assert.deepEqual(r.crons.rodados, [{ id: "c1", pessoa: "ana", entregues: ["ana"] }]);
});

// ---- permissões: exceção vencida sai da config do gateway ----

function registroComExcecao(ate) {
  const raiz = mkdtempSync(join(tmpdir(), "timer-perm-"));
  const estado = join(raiz, "estado");
  mkdirSync(estado);
  escrever(raiz, relativo.pessoas, JSON.stringify({ gustavo: { dono: true }, ana: { liberado: [{ tool: "linear__create_issue", modo: "escrita", ate }] } }));
  escrever(raiz, relativo.integracoes, JSON.stringify({ linear: { url: "https://mcp.linear.app/mcp", login: "oauth", tools: ["list_issues"] } }));
  return { raiz, estado };
}

test("permissões: config do gateway igual à que sairia agora não é gerada de novo", async () => {
  const { raiz, estado } = registroComExcecao("2026-12-31");
  const agora = Date.parse("2026-10-19T15:00:00Z");
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(montarConfig(lerPessoas(raiz), lerIntegracoes(raiz), undefined, {}, agora)));
  let geradas = 0;
  const r = await conferirPermissoes(raiz, { estado, regenerar: async () => { geradas++; } })(agora);
  assert.equal(geradas, 0);
  assert.deepEqual(r, { regenerada: false, vencidas: [] });
});

test("permissões: exceção que venceu desde a última geração faz o timer gerar a config de novo e avisar", async () => {
  const { raiz, estado } = registroComExcecao("2026-10-19");
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(montarConfig(lerPessoas(raiz), lerIntegracoes(raiz), undefined, {}, Date.parse("2026-10-19T15:00:00Z"))));
  let geradas = 0;
  const r = await conferirPermissoes(raiz, { estado, regenerar: async () => { geradas++; } })(Date.parse("2026-10-20T15:00:00Z"));
  assert.equal(geradas, 1);
  assert.deepEqual(r, { regenerada: true, vencidas: [{ pessoa: "ana", tool: "linear__create_issue", ate: "2026-10-19" }] });
});

test("permissões: sem config gerada (gateway nunca subiu) não faz nada", async () => {
  const { raiz, estado } = registroComExcecao("2026-10-01");
  let geradas = 0;
  const r = await conferirPermissoes(raiz, { estado, regenerar: async () => { geradas++; } })(Date.parse("2026-10-20T15:00:00Z"));
  assert.equal(geradas, 0);
  assert.equal(r.regenerada, false);
});

test("permissões: a rodada roda o passo e devolve o resultado; regenerar que falha vira alerta", async () => {
  const { pc } = montar();
  const r = await rodada({ raiz: pc, agora: Date.parse("2026-10-09T12:00:00Z"), permissoes: async () => ({ regenerada: true, vencidas: [] }) });
  assert.deepEqual(r.permissoes, { regenerada: true, vencidas: [] });
  const falha = await rodada({ raiz: pc, agora: Date.parse("2026-10-09T12:00:00Z"), permissoes: async () => { throw new Error("config inválida"); } });
  assert.ok(falha.alertas.some((a) => a.detalhe === "permissoes: config inválida"));
});

test("rodada: o passo busca roda depois do sync e, se lança, vira alerta sem parar a rodada", async () => {
  const { pc } = montar();
  let chamadas = 0;
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), busca: async () => { chamadas++; } });
  assert.equal(chamadas, 1);
  const falha = await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:31:00Z"), busca: async () => { throw new Error("banco caiu"); } });
  assert.ok(falha.alertas.some((a) => a.detalhe === "busca: banco caiu"));
  assert.notEqual(falha.sync.status, "erro");
});

test("rodada dividida: a rápida roda rotinas, avisos e a cópia do histórico; a lenta faz o resto e marca a batida própria", async () => {
  const { rodada } = await import("./timer.mjs");
  const { ultimaLenta } = await import("../aprovacao/crons.mjs");
  const feitos = [];
  const base = { historico: async () => feitos.push("historico"), sessoes: async () => feitos.push("sessoes"), busca: async () => feitos.push("busca"), limpeza: undefined, rotinas: undefined, permissoes: async () => { feitos.push("permissoes"); return { regenerada: false, vencidas: [] }; } };
  const pc = (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "timer-parte-"));
  (await import("node:child_process")).execFileSync("git", ["init", "-q", pc]);
  const r = await rodada({ raiz: pc, parte: "rapida", ...base });
  assert.deepEqual(feitos, ["historico", "sessoes"]);
  assert.equal(r.sync.status, "limpo");
  assert.equal(ultimaLenta(pc), null);
  await rodada({ raiz: pc, parte: "lenta", agora: 1000, ...base });
  assert.deepEqual(feitos, ["historico", "sessoes", "permissoes", "busca"]);
  assert.equal(ultimaLenta(pc), 1000);
});

test("conferirPermissoes com pessoas ligado não regera quando nada mudou", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "timer-pessoas-"));
  const estado = join(raiz, "estado");
  mkdirSync(estado);
  escrever(raiz, relativo.pessoas, JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  escrever(raiz, relativo.integracoes, JSON.stringify({ composio: { url: "${COMPOSIO_MCP_URL}", headers: { Authorization: "Bearer ${COMPOSIO_MCP_TOKEN}" }, modo: "leitura", tools: ["GMAIL_FETCH_EMAILS"] } }));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ modulos: { pessoas: true } }));
  const AGORA = Date.parse("2026-10-19T15:00:00Z");
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(montarConfig(lerPessoas(raiz), lerIntegracoes(raiz), undefined, {}, AGORA, false, {}, [], { pessoas: true })));
  const r = await conferirPermissoes(raiz, { estado, regenerar: async () => { throw new Error("não devia regerar"); } })(AGORA);
  assert.equal(r.regenerada, false);
});

test("permissões: o token do timesheet vem do arquivo .env, não do ambiente da largada", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "timer-ts-"));
  const estado = join(raiz, "estado");
  mkdirSync(estado);
  escrever(raiz, relativo.pessoas, JSON.stringify({ gustavo: { dono: true }, ana: { timesheet: { usuario: "a@x.com" } } }));
  const AGORA = Date.parse("2026-10-19T15:00:00Z");
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(montarConfig(lerPessoas(raiz), {}, undefined, {}, AGORA)));
  const rodar = () => conferirPermissoes(raiz, { estado, regenerar: async () => { geradas++; } })(AGORA);
  let geradas = 0;
  writeFileSync(join(raiz, ".env"), "TS_MCP_URL=https://ts/mcp\n"); // login sem token: nada muda
  assert.equal((await rodar()).regenerada, false);
  writeFileSync(join(raiz, ".env"), "TS_MCP_URL=https://ts/mcp\nTS_TOKEN_ANA=segredo\n"); // token chegou só no arquivo
  assert.equal((await rodar()).regenerada, true);
  assert.equal(geradas, 1);
});

test("canaisDoHistorico segue o predicado a cada chamada", (t) => {
  const r = mkdtempSync(join(tmpdir(), "canais-"));
  mkdirSync(join(r, "config"), { recursive: true });
  const cliente = (modulos) => writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos }));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({ ana: { numero: "+5551900000002" } }));
  cliente({ whatsapp: true });
  assert.deepEqual(canaisDoHistorico(r), ["telegram", "whatsapp"]);
  cliente({});
  assert.deepEqual(canaisDoHistorico(r), ["telegram"]);
});

// ---- Entrega por canal (telegram, whatsapp ou os dois) ----
function raizDeEntrega({ whatsapp }) {
  const r = mkdtempSync(join(tmpdir(), "entrega-"));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: whatsapp ? { whatsapp: true } : {} }));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({
    ana: { dono: true, telegram: { id: 111, grupo: -1002, topicos: { rotinas: 7, alertas: 9 } } },
    bia: { numero: "+5551900000002" },
    carla: {},
  }));
  return r;
}
function buscarFalso() {
  const buscar = async (url, init) => { buscar.chamadas.push({ url, corpo: JSON.parse(init.body) }); return { ok: true, json: async () => ({ result: { message_id: 1 } }) }; };
  buscar.chamadas = [];
  return buscar;
}

test("entrega: BRAIN_ENTREGA vazia não entrega, como hoje", () => {
  assert.equal(entregaDoAmbiente(raizDeEntrega({ whatsapp: true }), { ambiente: {} }), undefined);
  assert.equal(entregaDoAmbiente(raizDeEntrega({ whatsapp: true }), { ambiente: { BRAIN_ENTREGA: "email" } }), undefined);
});

test("entrega só telegram com WhatsApp ativo: igual à de hoje, bia recusada com a mesma mensagem", async () => {
  const buscar = buscarFalso();
  const e = entregaDoAmbiente(raizDeEntrega({ whatsapp: true }), { ambiente: { BRAIN_ENTREGA: "telegram", TELEGRAM_BOT_TOKEN: "t" }, buscar });
  await assert.rejects(e("bia", "x"), /o Telegram só entrega ao dono/);
  await e("dono", "oi");
  assert.equal(buscar.chamadas.length, 1);
});

test("entrega telegram,whatsapp: bia pelo WhatsApp na forma anotada; dono e rotinas pelo Telegram", async () => {
  const estado = mkdtempSync(join(tmpdir(), "entrega-estado-"));
  writeFileSync(join(estado, "whatsapp-numeros.json"), JSON.stringify({ "+5551900000002": "+555100000002" }));
  const buscar = buscarFalso();
  const zaps = [];
  const e = entregaDoAmbiente(raizDeEntrega({ whatsapp: true }), { ambiente: { BRAIN_ENTREGA: "telegram,whatsapp", TELEGRAM_BOT_TOKEN: "t" }, buscar, estado, enviarZap: async (d, tx) => zaps.push([d.chat, tx]) });
  await e("bia", "oi"); await e("dono", "x"); await e("rotinas", "y");
  assert.deepEqual(zaps, [["+555100000002", "oi"]]);
  assert.equal(buscar.chamadas.length, 2);
});

test("entrega whatsapp com o módulo desligado, slug sem número ou telefone cru: lança sem enviar", async () => {
  const zaps = [];
  const amb = { BRAIN_ENTREGA: "whatsapp" };
  const enviarZap = async (d, tx) => zaps.push([d.chat, tx]);
  const desligado = entregaDoAmbiente(raizDeEntrega({ whatsapp: false }), { ambiente: amb, enviarZap });
  await assert.rejects(desligado("bia", "x"), /destino "bia" sem canal de entrega/);
  const ligado = entregaDoAmbiente(raizDeEntrega({ whatsapp: true }), { ambiente: amb, enviarZap });
  await assert.rejects(ligado("carla", "x"), /destino "carla" sem canal de entrega/);
  await assert.rejects(ligado("+5551900000002", "x"), /número de telefone/);
  assert.deepEqual(zaps, []);
});

function raizTg({ multipessoa = false, whatsapp = false } = {}) {
  const r = mkdtempSync(join(tmpdir(), "entrega-tg-"));
  mkdirSync(join(r, "config"), { recursive: true }); mkdirSync(join(r, "estado"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: { ...(multipessoa && { telegramMultipessoa: true }), ...(whatsapp && { whatsapp: true }) } }));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({
    ana: { dono: true, telegram: { id: 990000000001, grupo: -1009900000001, topicos: { rotinas: 7, alertas: 9 } } },
    carla: {},
    jo: { dono: true, telegram: { id: 990000000003 } },
    lu: { telegram: { id: 990000000002 }, numero: "+5551900000002" },
  }));
  return r;
}
const chats = (buscar) => buscar.chamadas.map((c) => c.corpo.chat_id);
test("entrega com telegramMultipessoa desligado: lu recusada como hoje, jo vai ao privado do dono do bot (fixa)", async () => {
  const buscar = buscarFalso();
  const e = entregaDoAmbiente(raizTg(), { ambiente: { BRAIN_ENTREGA: "telegram", TELEGRAM_BOT_TOKEN: "t" }, buscar });
  await assert.rejects(e("lu", "x"), /o Telegram só entrega ao dono/);
  await e("jo", "x");
  assert.deepEqual(chats(buscar), [990000000001]);
});
test("entrega ligada: lu e jo no próprio chat; dono, ana e rotinas pelo caminho de hoje; carla recusada como hoje", async () => {
  const buscar = buscarFalso();
  const e = entregaDoAmbiente(raizTg({ multipessoa: true }), { ambiente: { BRAIN_ENTREGA: "telegram", TELEGRAM_BOT_TOKEN: "t" }, buscar });
  for (const d of ["lu", "jo", "ana", "dono", "rotinas"]) await e(d, "x");
  assert.deepEqual(chats(buscar), [990000000002, 990000000003, 990000000001, 990000000001, -1009900000001]);
  await assert.rejects(e("carla", "x"), /o Telegram só entrega ao dono/);
});
test("entrega ligada: pessoa com slug de tópico (rotinas, alertas) não captura o tópico", async () => {
  const r = raizTg({ multipessoa: true }), buscar = buscarFalso();
  const reg = JSON.parse(readFileSync(join(r, "config", "pessoas.json"), "utf8"));
  reg.rotinas = { telegram: { id: 990000000004 } }; reg.alertas = { telegram: { id: 990000000005 } };
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify(reg));
  const e = entregaDoAmbiente(r, { ambiente: { BRAIN_ENTREGA: "telegram", TELEGRAM_BOT_TOKEN: "t" }, buscar });
  await e("rotinas", "x"); await e("alertas", "y");
  assert.deepEqual(chats(buscar), [-1009900000001, -1009900000001]);
});
test("entrega ligada com os dois canais: lu, que tem id e número, recebe pelo Telegram", async () => {
  const buscar = buscarFalso(), zaps = [];
  const e = entregaDoAmbiente(raizTg({ multipessoa: true, whatsapp: true }), { ambiente: { BRAIN_ENTREGA: "telegram,whatsapp", TELEGRAM_BOT_TOKEN: "t" }, buscar, enviarZap: async (d, t) => zaps.push([d.chat, t]) });
  await e("lu", "oi");
  assert.deepEqual([chats(buscar), zaps], [[990000000002], []]);
});
test("entrega ligada com BRAIN_ENTREGA=whatsapp: lu segue pelo WhatsApp, como na peça 3", async () => {
  const zaps = [];
  const e = entregaDoAmbiente(raizTg({ multipessoa: true, whatsapp: true }), { ambiente: { BRAIN_ENTREGA: "whatsapp" }, enviarZap: async (d, t) => zaps.push([d.chat, t]), estado: mkdtempSync(join(tmpdir(), "est-")) });
  await e("lu", "oi");
  assert.deepEqual(zaps, [["+5551900000002", "oi"]]);
});
test("desligar sem reiniciar: a mesma função de entrega volta a recusar lu no pedido seguinte", async () => {
  const r = raizTg({ multipessoa: true }), buscar = buscarFalso();
  const e = entregaDoAmbiente(r, { ambiente: { BRAIN_ENTREGA: "telegram", TELEGRAM_BOT_TOKEN: "t" }, buscar });
  await e("lu", "x");
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  await assert.rejects(e("lu", "x"), /o Telegram só entrega ao dono/);
  assert.equal(buscar.chamadas.length, 1);
});
test("aviso da sessão: forma de hoje ao dono; pessoa no próprio chat; chat fora do cadastro não envia", async () => {
  const r = raizTg({ multipessoa: true }), buscar = buscarFalso();
  const enviar = enviarAvisoDaSessao(r, { ambiente: { TELEGRAM_BOT_TOKEN: "t" }, buscar });
  await enviar({ para: "dono", texto: "a" });
  await enviar({ canal: "telegram", pessoa: "ana", chat: "990000000001", texto: "b" });
  await enviar({ canal: "telegram", pessoa: "lu", chat: "990000000002", texto: "c" });
  await assert.rejects(enviar({ canal: "telegram", pessoa: "lu", chat: "990000000003", texto: "d" }), /fora do cadastro/);
  assert.deepEqual(chats(buscar), [990000000001, 990000000001, 990000000002]);
});
// Agentes nos canais: a conversa com o bot de um agente tem o aviso pelo mesmo bot. telegramMultipessoa desligado de propósito.
const TOKEN_FINANCAS = "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
function raizComBotDoAgente({ ligado = true } = {}) {
  const r = raizTg();
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: ligado ? { telegramAgentes: true } : {} }));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, telegram: { id: 990000000001 } }, lu: { telegram: { id: 990000000002 }, agentes: ["financas"] } }));
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes: { financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas", telegram: { usuario: "financas_bot", id: 7000000001 } } } }));
  writeFileSync(join(r, ".env"), `TELEGRAM_BOT_TOKEN_FINANCAS=${TOKEN_FINANCAS}\n`);
  return r;
}
test("aviso da sessão na conversa da colaboradora com o bot do agente: sai pela conta do agente ao chat dela, nunca ao privado do dono", async () => {
  const buscar = buscarFalso();
  const enviar = enviarAvisoDaSessao(raizComBotDoAgente(), { ambiente: { TELEGRAM_BOT_TOKEN: "999:REVY" }, buscar });
  await enviar({ canal: "telegram", pessoa: "lu", entrada: "lu--financas", chat: "990000000002", texto: "a" });
  assert.deepEqual(chats(buscar), [990000000002]);
  assert.ok(buscar.chamadas[0].url.includes(`/bot${TOKEN_FINANCAS}/`));
  assert.ok(!buscar.chamadas[0].url.includes("REVY"));
});
test("aviso da sessão do bot do agente falha fechado: bot fora do gateway, chat de outro ou entrada de outra pessoa não enviam por nenhum bot", async () => {
  const buscar = buscarFalso(), ambiente = { TELEGRAM_BOT_TOKEN: "999:REVY" };
  await assert.rejects(enviarAvisoDaSessao(raizComBotDoAgente({ ligado: false }), { ambiente, buscar })({ canal: "telegram", pessoa: "lu", entrada: "lu--financas", chat: "990000000002", texto: "a" }), /bot do agente desligado/);
  const enviar = enviarAvisoDaSessao(raizComBotDoAgente(), { ambiente, buscar });
  await assert.rejects(enviar({ canal: "telegram", pessoa: "lu", entrada: "lu--financas", chat: "990000000001", texto: "b" }), /fora do cadastro/);
  await assert.rejects(enviar({ canal: "telegram", pessoa: "lu", entrada: "ana--financas", chat: "990000000002", texto: "c" }), /fora do cadastro/);
  assert.equal(buscar.chamadas.length, 0);
});
test("aviso da sessão do WhatsApp segue pelo número, como na peça 3 (fixa)", async () => {
  const zaps = [];
  const enviar = enviarAvisoDaSessao(raizTg({ whatsapp: true }), { ambiente: {}, enviarZap: async (d, t) => zaps.push([d.chat, t]), estado: mkdtempSync(join(tmpdir(), "est-")) });
  await enviar({ canal: "whatsapp", numero: "+5551900000002", texto: "a" });
  assert.deepEqual(zaps, [["+5551900000002", "a"]]);
});

// Coleta das fontes (peça 5): o passo do timer lê só a conta escolhida em coleta-fontes.json.
const MODULOS_COLETA = { pessoas: true, memoriaProjetos: true, coletaFontes: true };
const LIGAR_EMAIL = (r, chave = { ligada: true, ligadaEm: "2026-10-01", conta: "c1" }, modulos = MODULOS_COLETA) => {
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "coleta-fontes.json"), JSON.stringify({ email: chave }));
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos }));
};
const RES = (restam) => ({ gravados: 0, propostos: 0, dosDonos: 0, recusados: 0, restam, filaCheia: false, mexidos: [] });
const T_COLETA = Date.parse("2026-11-02T12:00:00Z");
const GMAIL = (id, dona = "empresa", toolkit = "gmail") => ({ id, toolkit, dona });
const espiar = (extra = {}) => {
  const n = { composio: 0, contas: 0, adaptador: [], coletar: 0 };
  const deps = {
    chamarComposio: () => { n.composio++; return async () => ({}); },
    contasDaEmpresa: async () => { n.contas++; return [GMAIL("c1")]; },
    adaptadorDe: (id, { conta }) => { n.adaptador.push(conta); return { ler: async () => ({ itens: [] }) }; },
    coletarFontes: async () => { n.coletar++; return RES(false); },
    chamarModelo: async () => "[]",
    ...extra,
  };
  return { n, deps };
};

test("coletaDeFontesDoTimer: restam true não marca o dia; restam false marca", async () => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { coletaDevida, lerFeitos } = await import("../empresa/aprendizado.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc);
  const deps = (restam) => espiar({ coletarFontes: async () => RES(restam) }).deps;
  await coletaDeFontesDoTimer(pc, deps(true))(T_COLETA);
  assert.equal(coletaDevida(lerFeitos(pc), T_COLETA), true);
  await coletaDeFontesDoTimer(pc, deps(false))(T_COLETA);
  assert.equal(coletaDevida(lerFeitos(pc), T_COLETA), false);
  assert.equal(await coletaDeFontesDoTimer(pc, deps(false))(T_COLETA), null);
});

test("coletaDeFontesDoTimer: filaCheia não marca o dia e deixa uma linha no log", async (t) => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { coletaDevida, lerFeitos } = await import("../empresa/aprendizado.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc);
  const linhas = [];
  t.mock.method(console, "log", (l) => linhas.push(String(l)));
  t.mock.method(console, "error", (l) => linhas.push(String(l)));
  await coletaDeFontesDoTimer(pc, espiar({ coletarFontes: async () => ({ ...RES(false), filaCheia: true }) }).deps)(T_COLETA);
  assert.equal(coletaDevida(lerFeitos(pc), T_COLETA), true);
  assert.deepEqual(linhas.filter((l) => l.startsWith("coleta-fontes:")), ["coleta-fontes: fila cheia (10 propostas da coleta esperando), fonte não lida"]);
});

test("coletaDeFontesDoTimer: sem chave ligada não cria o cliente da Composio", async () => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { pc } = montar();
  const { n, deps } = espiar({ coletarFontes: async () => { throw new Error("não devia rodar"); } });
  assert.equal(await coletaDeFontesDoTimer(pc, deps)(T_COLETA), null);
  assert.equal(n.composio, 0);
});

test("coletaDeFontesDoTimer: chave ligada com cliente nulo lança", async () => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc);
  await assert.rejects(coletaDeFontesDoTimer(pc, { chamarComposio: () => null })(T_COLETA));
});

test("coletaDeFontesDoTimer: chave ligada sem conta escolhida devolve null e nada é lido", async () => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { coletaDevida, lerFeitos } = await import("../empresa/aprendizado.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc, { ligada: true, ligadaEm: "2026-10-01" });
  const { n, deps } = espiar();
  assert.equal(await coletaDeFontesDoTimer(pc, deps)(T_COLETA), null);
  assert.deepEqual(n, { composio: 0, contas: 0, adaptador: [], coletar: 0 });
  assert.equal(coletaDevida(lerFeitos(pc), T_COLETA), true);
});

test("coletaDeFontesDoTimer: conta escolhida que não é da empresa é recusada", async () => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc, { ligada: true, ligadaEm: "2026-10-01", conta: "c2" });
  // A lista traz a não-empresa de propósito: a recusa é do contaDaColeta, não do filtro.
  const { n, deps } = espiar({ contasDaEmpresa: async () => [GMAIL("c1"), GMAIL("c2", "ana")] });
  assert.equal(await coletaDeFontesDoTimer(pc, deps)(T_COLETA), null);
  assert.equal(n.adaptador.includes("c2"), false);
  assert.equal(n.coletar, 0);
});

test("coletaDeFontesDoTimer: conta escolhida de outro app é recusada", async () => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc, { ligada: true, ligadaEm: "2026-10-01", conta: "c3" });
  const { n, deps } = espiar({ contasDaEmpresa: async () => [GMAIL("c3", "empresa", "googledrive")] });
  assert.equal(await coletaDeFontesDoTimer(pc, deps)(T_COLETA), null);
  assert.equal(n.coletar, 0);
});

test("coletaDeFontesDoTimer: com conta escolhida válida, lê só ela, nunca a primeira da lista", async () => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc, { ligada: true, ligadaEm: "2026-10-01", conta: "c2" });
  const { n, deps } = espiar({ contasDaEmpresa: async () => [GMAIL("c1"), GMAIL("c2")] });
  await coletaDeFontesDoTimer(pc, deps)(T_COLETA);
  assert.deepEqual(n.adaptador, ["c2"]);
  assert.equal(n.coletar, 1);
});

test("rodada: coleta-fontes que lança vira alerta, não marca o dia e o passo seguinte roda", async () => {
  const { coletaDevida, lerFeitos } = await import("../empresa/aprendizado.mjs");
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc);
  let busca = 0;
  const { deps } = espiar({ coletarFontes: async () => { throw new Error("composio caiu"); } });
  const r = await rodada({ raiz: pc, agora: T_COLETA, coletaFontes: coletaDeFontesDoTimer(pc, deps), busca: async () => { busca++; } });
  assert.ok(r.alertas.some((a) => a.detalhe === "coleta-fontes: composio caiu"));
  assert.equal(busca, 1);
  assert.equal(coletaDevida(lerFeitos(pc), T_COLETA), true);
});

test("rodada lenta: sem coletaFontes ligada o passo não roda nem aparece no log; ligado, roda", async (t) => {
  const { pc } = montar();
  let chamadas = 0;
  const coletaFontes = async () => { chamadas++; return null; };
  const linhas = [];
  t.mock.method(console, "log", (l) => linhas.push(String(l)));
  t.mock.method(console, "error", (l) => linhas.push(String(l)));
  const rodarCom = async (modulos) => {
    writeFileSync(join(pc, "config", "cliente.json"), JSON.stringify({ modulos }));
    chamadas = 0;
    return { r: await rodada({ raiz: pc, agora: T_COLETA, parte: "lenta", coletaFontes }), chamadas };
  };
  mkdirSync(join(pc, "config"), { recursive: true });
  const off = await rodarCom({});
  assert.equal(off.chamadas, 0);
  assert.equal(JSON.stringify(off.r).includes("coleta-fontes"), false);
  assert.equal(linhas.some((l) => l.includes("coleta-fontes")), false);
  assert.equal((await rodarCom({ memoriaProjetos: true, coletaFontes: true })).chamadas, 0);
  assert.equal((await rodarCom(MODULOS_COLETA)).chamadas, 1);
});

// ---- tarefas do workspace (config/tarefas.json) no timer ----

test("rodada lenta sem config/tarefas.json: nada de tarefas no resultado, no estado, no log nem nos alertas", async () => {
  const { pc } = montar();
  const r = await rodada({ raiz: pc, parte: "lenta", agora: Date.parse("2026-12-05T12:00:00Z"), busca: async () => {} });
  assert.ok(!("tarefas" in r));
  assert.ok(!existsSync(join(pc, ".git", "brain-tarefas-estado.json")));
  assert.ok(!existsSync(join(pc, "estado", "crons.log")));
  assert.ok(!r.alertas.some((a) => /^tarefa/.test(a.detalhe)));
});

test("rodada lenta roda a tarefa devida antes do sync: o commit da rodada leva o que ela escreveu", async () => {
  const { pc } = montar();
  escrever(pc, "tarefas/escreve.mjs", 'import { mkdirSync, writeFileSync } from "node:fs";\nmkdirSync("Resources", { recursive: true });\nwriteFileSync("Resources/da-tarefa.md", "# Da tarefa\\n");\nconsole.log(JSON.stringify({ escritos: 1 }));\n');
  escrever(pc, "config/tarefas.json", JSON.stringify({ escreve: { arquivo: "tarefas/escreve.mjs", cada: "1h", env: [] } }));
  git(pc, "add", "-A"); git(pc, "commit", "-q", "-m", "tarefa"); git(pc, "push", "-q");
  const r = await rodada({ raiz: pc, parte: "lenta", agora: Date.parse("2026-12-05T12:00:00Z"), busca: async () => {} });
  assert.deepEqual(r.tarefas.falhas, []);
  assert.deepEqual(r.tarefas.rodadas.map((x) => [x.tarefa, x.ok, x.resumo]), [["escreve", true, { escritos: 1 }]]);
  assert.match(git(pc, "log", "-1", "--name-only", "--format=%an"), /dono-teste[\s\S]*Resources\/da-tarefa\.md/);
  assert.equal(git(pc, "status", "--porcelain", "--", "Resources"), "");
});

test("tarefa que falha vira alerta com o nome do cliente, um por tarefa por dia, e o sync roda", async () => {
  const { pc } = montar();
  escrever(pc, "config/cliente.json", JSON.stringify({ nome: "Teste" }));
  escrever(pc, "tarefas/falha.mjs", "process.exit(3);\n");
  escrever(pc, "config/tarefas.json", JSON.stringify({ falha: { arquivo: "tarefas/falha.mjs", cada: "15min", env: [] }, fora: { arquivo: "../fora.mjs", cada: "1h", env: [] } }));
  const agora = Date.parse("2026-12-05T12:00:00Z");
  const r = await rodada({ raiz: pc, parte: "lenta", agora, busca: async () => {} });
  const detalhes = r.alertas.filter((a) => a.tipo === "erro" && /^tarefa/.test(a.detalhe)).map((a) => a.detalhe).sort();
  assert.deepEqual(detalhes, ["tarefa falha (Teste): saiu com código 3", "tarefa fora (Teste): declaração inválida: arquivo fora do workspace"]);
  assert.notEqual(r.sync.status, "erro");
  const enviados = [];
  const enviar = async (m) => enviados.push(m.assunto);
  const so = { alertas: alertasDasTarefas(pc, r.tarefas) };
  assert.deepEqual(await avisarPorEmail(pc, so, { agora, enviar }), ["enviado", "enviado"]);
  assert.deepEqual(await avisarPorEmail(pc, so, { agora: agora + 15 * 60_000, enviar }), ["repetido", "repetido"]);
  assert.ok(enviados.includes("[brain] erro: tarefa falha (Teste): saiu com código 3"));
  assert.deepEqual(alertasDasTarefas(pc, null), []);
});

test("coletaDeFontesDoTimer: conta recusada deixa uma linha no log por dia e não lista as contas de novo no dia", async (t) => {
  const { coletaDeFontesDoTimer } = await import("./timer.mjs");
  const { pc } = montar();
  LIGAR_EMAIL(pc, { ligada: true, ligadaEm: "2026-10-01", conta: "c2" });
  const linhas = [];
  t.mock.method(console, "log", (l) => linhas.push(String(l)));
  const { n, deps } = espiar({ contasDaEmpresa: async () => { n.contas++; return [GMAIL("c1"), GMAIL("c2", "ana")]; } });
  for (const k of [0, 1, 2]) assert.equal(await coletaDeFontesDoTimer(pc, deps)(T_COLETA + k * 900000), null);
  assert.equal(n.contas, 1);
  assert.equal(linhas.filter((l) => l.startsWith("coleta-fontes:")).length, 1);
  assert.match(linhas.find((l) => l.startsWith("coleta-fontes:")), /conta escolhida não é uma conta da empresa desse app/);
  await coletaDeFontesDoTimer(pc, deps)(T_COLETA + 86400000);
  assert.equal(linhas.filter((l) => l.startsWith("coleta-fontes:")).length, 2);
  assert.equal(n.coletar, 0);
});

// ---- rotina por agente: o gateway recebe a entrada pessoa--agente ----
function agentesNoRegistro(pc, ids) {
  const agente = { nome: "Financas", personagem: "financas", faz: "", instrucoes: "", modelo: "openclaw", contas: [] };
  escrever(pc, relativo.agentes, JSON.stringify({ agentes: Object.fromEntries(ids.map((id) => [id, agente])) }));
}
const gatewayFalso = (chamadas) => (cmd, args) => { chamadas.push(args[args.indexOf("--agent") + 1]); return { status: 0, stdout: JSON.stringify({ result: { payloads: [{ text: "NADA A ENVIAR" }] } }), stderr: "" }; };

test("rotina com agente chama o gateway com --agent pessoa--agente; a de agente apagado chama a pessoa e avisa", async () => {
  const { pc } = montar();
  escrever(pc, relativo.pessoas, JSON.stringify({ gustavo: { dono: true } }));
  agentesNoRegistro(pc, ["financas"]);
  escrever(pc, relativo.crons, JSON.stringify([
    { id: "c1", pessoa: "gustavo", agente: "financas", horario: "0 8 * * *", pedido: "fechar o mês", enviaPara: [] },
    { id: "c2", pessoa: "gustavo", agente: "apagado", nome: "Conferir", horario: "0 8 * * *", pedido: "conferir", enviaPara: [] },
    { id: "c3", pessoa: "gustavo", horario: "0 8 * * *", pedido: "sem agente", enviaPara: [] },
  ]));
  const chamadas = [];
  const perguntar = perguntarAoGateway(pc, { executar: gatewayFalso(chamadas) });
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T10:30:00Z"), perguntar });
  await rodada({ raiz: pc, agora: Date.parse("2026-10-12T11:00:00Z"), perguntar });
  assert.deepEqual(chamadas, ["gustavo--financas", "gustavo", "gustavo"]);
  const { avisos } = lerAvisos(pc);
  assert.deepEqual(avisos.map((a) => a.texto), ['A rotina "Conferir" era do agente apagado, que não existe mais. Ela rodou com a Revy.']);
});

test("permissões: agentes.json quebrado não derruba o passo; a config sai sem agentes e o erro vai para o registro", async () => {
  const { raiz, estado } = registroComExcecao("2026-12-31");
  const agora = Date.parse("2026-10-19T15:00:00Z");
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(montarConfig(lerPessoas(raiz), lerIntegracoes(raiz), undefined, {}, agora)));
  escrever(raiz, "config/agentes.json", "{ quebrado");
  let geradas = 0;
  const r = await conferirPermissoes(raiz, { estado, regenerar: async () => { geradas++; } })(agora);
  assert.equal(geradas, 0);
  assert.deepEqual(r, { regenerada: false, vencidas: [] });
  const erros = lerErros(raiz, { mes: "2026-10" }).filter((e) => e.origem === "timer" && e.tipo === "config-agentes");
  assert.equal(erros.length, 1);
});

test("a rodada rápida mantém o serviço da prospecção, a lenta não; a falha vira erro do passo", async () => {
  const { pc } = montar();
  const chamadas = [];
  await rodada({ raiz: pc, parte: "rapida", prospeccao: { manter: () => chamadas.push("rapida") } });
  await rodada({ raiz: pc, parte: "lenta", prospeccao: { manter: () => chamadas.push("lenta") } });
  assert.deepEqual(chamadas, ["rapida"]);
  const r = await rodada({ raiz: pc, parte: "rapida", prospeccao: { manter: () => { throw new Error("sem unit"); } } });
  assert.ok(r.alertas.some((e) => /prospeccao: sem unit/.test(e.detalhe)));
});

test("rodada rápida avisa os pedidos de colaborador vencidos; a lenta não", async () => {
  const { pc } = montar();
  const agora = Date.parse("2026-10-09T12:00:00Z"), chamadas = [];
  const vencidos = async (quando) => { chamadas.push(quando); return []; };
  await rodada({ raiz: pc, agora, parte: "rapida", vencidos });
  await rodada({ raiz: pc, agora, parte: "lenta", vencidos });
  assert.deepEqual(chamadas, [agora]);
});

test("I7: a rodada rápida varre as delegações paradas de todas as pessoas, a lenta não; a falha vira erro do passo e não derruba a rodada", async () => {
  const { pc } = montar();
  const agora = Date.parse("2026-10-09T12:00:00Z"), chamadas = [];
  await rodada({ raiz: pc, agora, parte: "rapida", delegacoes: () => { chamadas.push("rapida"); return 0; } });
  await rodada({ raiz: pc, agora, parte: "lenta", delegacoes: () => { chamadas.push("lenta"); return 0; } });
  assert.deepEqual(chamadas, ["rapida"]);
  const r = await rodada({ raiz: pc, agora, parte: "rapida", delegacoes: () => { throw new Error("pasta ilegível"); } });
  assert.ok(r.alertas.some((e) => /delegacoes: pasta ilegível/.test(e.detalhe)));
});

test("rodada lenta: esteira-limpeza só com o módulo desenvolvedor ligado, só na lenta e antes do sync", async () => {
  const { pc } = montar();
  mkdirSync(join(pc, "config"), { recursive: true });
  const ordem = [];
  const esteiraLimpeza = async () => { ordem.push("limpeza"); };
  const base = { agora: Date.parse("2026-12-10T12:00:00Z"), busca: async () => {}, esteiraLimpeza };
  const comModulos = (modulos) => writeFileSync(join(pc, "config", "cliente.json"), JSON.stringify({ modulos }));
  comModulos({});
  await rodada({ raiz: pc, parte: "lenta", ...base });
  assert.deepEqual(ordem, []);
  comModulos({ desenvolvedor: true });
  await rodada({ raiz: pc, parte: "rapida", ...base });
  assert.deepEqual(ordem, []);
  // O sync da rodada lenta vê a pasta pendente: a limpeza precisa ter rodado antes.
  const lenta = await rodada({ raiz: pc, parte: "lenta", ...base, esteiraLimpeza: async () => { ordem.push("limpeza"); writeFileSync(join(pc, "marca-da-limpeza.md"), "x\n"); } });
  assert.deepEqual(ordem, ["limpeza"]);
  assert.equal(git(pc, "ls-files", "marca-da-limpeza.md"), "marca-da-limpeza.md");
  assert.notEqual(lenta.sync.status, "erro");
});

test("permissões: o bot do agente vem do arquivo .env; config em uso que já tem a conta não é gerada de novo", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "timer-bot-"));
  const estado = join(raiz, "estado");
  mkdirSync(estado);
  escrever(raiz, relativo.pessoas, JSON.stringify({ dono: { dono: true, telegram: { id: 1 } }, ana: { telegram: { id: 2 }, agentes: ["financas"] } }));
  escrever(raiz, "config/cliente.json", JSON.stringify({ modulos: { telegramAgentes: true } }));
  const agente = { nome: "Financas", personagem: "financas", faz: "", instrucoes: "", modelo: "openclaw", contas: [] };
  escrever(raiz, relativo.agentes, JSON.stringify({ agentes: { financas: { ...agente, telegram: { usuario: "financas_k3f9_bot", id: 777 } } } }));
  writeFileSync(join(raiz, ".env"), "TELEGRAM_BOT_TOKEN_FINANCAS=123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");
  const AGORA = Date.parse("2026-12-11T15:00:00Z");
  const emUso = montarConfig(lerPessoas(raiz), {}, undefined, {}, AGORA, false, {}, [], { telegramAgentes: true }, undefined, true, agentesParaConfig(raiz), [], ["financas"]);
  assert.ok(emUso.channels.telegram.accounts["agente-financas"]);
  writeFileSync(join(estado, "openclaw.json"), JSON.stringify(emUso));
  const rodar = () => conferirPermissoes(raiz, { estado, regenerar: async () => { throw new Error("não devia regerar"); } })(AGORA);
  assert.equal((await rodar()).regenerada, false);
  // Dois agentes com o mesmo bot: a config leva um só, e o aviso vai para o registro de erros, sem o token.
  escrever(raiz, relativo.agentes, JSON.stringify({ agentes: { financas: { ...agente, telegram: { usuario: "financas_k3f9_bot", id: 777 } }, vendas: { ...agente, nome: "Vendas", telegram: { usuario: "vendas_k3f9_bot", id: 777 } } } }));
  writeFileSync(join(raiz, ".env"), "TELEGRAM_BOT_TOKEN_FINANCAS=123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\nTELEGRAM_BOT_TOKEN_VENDAS=123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");
  await conferirPermissoes(raiz, { estado, regenerar: async () => {} })(AGORA);
  const erros = lerErros(raiz, { mes: "2026-12" }).filter((e) => e.origem === "timer" && e.tipo === "config-bot-repetido");
  assert.equal(erros.length, 1);
  assert.match(erros[0].frase, /vendas/);
  assert.ok(!JSON.stringify(erros).includes("AAAAAAAAAA"));
});

test("rodada: o passo rotinas-evento roda na rápida, só com o módulo ligado, e não na lenta", async () => {
  const { rodada } = await import("./timer.mjs");
  const pc = mkdtempSync(join(tmpdir(), "timer-evento-"));
  execFileSync("git", ["init", "-q", pc]);
  const chamadas = [];
  const espiao = async (agora) => { chamadas.push(agora); };
  const base = { historico: undefined, sessoes: undefined, busca: async () => {}, limpeza: undefined, rotinas: undefined, permissoes: undefined, delegacoes: undefined, vencidos: undefined, rotinasEvento: espiao };
  await rodada({ raiz: pc, agora: 5, parte: "rapida", ...base });
  assert.deepEqual(chamadas, [], "módulo desligado");
  mkdirSync(join(pc, "config"), { recursive: true });
  writeFileSync(join(pc, "config", "cliente.json"), JSON.stringify({ modulos: { rotinasEvento: true } }));
  await rodada({ raiz: pc, agora: 6, parte: "lenta", ...base });
  assert.deepEqual(chamadas, []);
  await rodada({ raiz: pc, agora: 7, parte: "rapida", ...base });
  assert.deepEqual(chamadas, [7]);
  const falha = await rodada({ raiz: pc, agora: 8, parte: "rapida", ...base, rotinasEvento: async () => { throw new Error("fonte"); } });
  assert.ok(falha.alertas.some((a) => /rotinas-evento: fonte/.test(a.detalhe)));
});

test("timer: reviews-enviar na rápida, reviews-vigia na lenta, só com o módulo", async () => {
  const pc = mkdtempSync(join(tmpdir(), "timer-reviews-"));
  execFileSync("git", ["init", "-q", pc]);
  const chamadas = [];
  const espiaoEnviar = async (agora) => { chamadas.push(["enviar", agora]); };
  const espiaoVigia = async (agora) => { chamadas.push(["vigia", agora]); };
  const base = { historico: undefined, sessoes: undefined, busca: async () => {}, limpeza: undefined, rotinas: undefined, permissoes: undefined, delegacoes: undefined, vencidos: undefined, rotinasEvento: async () => {}, reviewsEnviar: espiaoEnviar, reviewsVigia: espiaoVigia };
  await rodada({ raiz: pc, agora: 5, parte: "rapida", ...base });
  await rodada({ raiz: pc, agora: 6, parte: "lenta", ...base });
  assert.deepEqual(chamadas, [], "módulo desligado");
  mkdirSync(join(pc, "config"), { recursive: true });
  writeFileSync(join(pc, "config", "cliente.json"), JSON.stringify({ modulos: { rotinasEvento: true } }));
  await rodada({ raiz: pc, agora: 7, parte: "rapida", ...base });
  assert.deepEqual(chamadas, [["enviar", 7]]);
  await rodada({ raiz: pc, agora: 8, parte: "lenta", ...base });
  assert.deepEqual(chamadas, [["enviar", 7], ["vigia", 8]]);
  const falha = await rodada({ raiz: pc, agora: 9, parte: "rapida", ...base, reviewsEnviar: async () => { throw new Error("envio"); } });
  assert.ok(falha.alertas.some((a) => /reviews-enviar: envio/.test(a.detalhe)));
  const falhaVigia = await rodada({ raiz: pc, agora: 10, parte: "lenta", ...base, reviewsVigia: async () => { throw new Error("vigia"); } });
  assert.ok(falhaVigia.alertas.some((a) => /reviews-vigia: vigia/.test(a.detalhe)));
});

test("gateway que corta a rotina por tempo e avisa no stdout vira 'passou do tempo', não falha do gateway", async () => {
  const { pc } = montar();
  const executar = () => ({ status: 1, stdout: "Request timed out before a response was generated. Please try again.", stderr: "Error: agent run failed" });
  await assert.rejects(perguntarAoGateway(pc, { executar })("gustavo", "rotina"), /^Error: passou do tempo: a rotina não terminou em 30 min$/);
});

// Um número por agente: o aviso da sessão do WhatsApp de um agente sai pela conta dele, nunca pelo número da Revy.
function raizComNumeroDoAgente({ ligado = true } = {}) {
  const r = raizTg({ whatsapp: true });
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true, numero: "+5551900000001" }, lu: { numero: "+5551900000002", agentes: ["zq-teste"] } }));
  writeFileSync(join(r, "config", "agentes.json"), JSON.stringify({ agentes: { "zq-teste": { nome: "Zq Teste", personagem: "ideias", faz: "", instrucoes: "", contas: [], ...(ligado ? { whatsapp: true } : {}) } } }));
  return r;
}
test("aviso da sessão no número de um agente: sai com a conta dele; fora do gateway ou entrada de outra pessoa, nada sai", async () => {
  const zaps = [], estado = mkdtempSync(join(tmpdir(), "est-"));
  const enviarZap = async (d, t) => zaps.push([d.chat, d.conta, t]);
  await enviarAvisoDaSessao(raizComNumeroDoAgente(), { ambiente: {}, enviarZap, estado })({ canal: "whatsapp", numero: "+5551900000002", pessoa: "lu", entrada: "lu--zq-teste", texto: "a" });
  assert.deepEqual(zaps, [["+5551900000002", "agente-zq-teste", "a"]]);
  await assert.rejects(enviarAvisoDaSessao(raizComNumeroDoAgente({ ligado: false }), { ambiente: {}, enviarZap, estado })({ canal: "whatsapp", numero: "+5551900000002", pessoa: "lu", entrada: "lu--zq-teste", texto: "b" }), /fora do gateway/);
  await assert.rejects(enviarAvisoDaSessao(raizComNumeroDoAgente(), { ambiente: {}, enviarZap, estado })({ canal: "whatsapp", numero: "+5551900000002", pessoa: "ana", entrada: "lu--zq-teste", texto: "c" }), /fora do gateway/);
  assert.equal(zaps.length, 1);
});
test("canaisDoHistorico: o WhatsApp entra também com só o número de um agente ligado", () => {
  const r = raizComNumeroDoAgente();
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ modulos: {} }));
  assert.deepEqual(canaisDoHistorico(r), ["telegram", "whatsapp"]);
});
