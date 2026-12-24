// O repositório do brain no GitHub tem todos os projetos: agente que não vê todos fica sem a conexão, sem a fonte de rotina e sem
// a rotina de evento que roda com o login do servidor. Sem remoto no GitHub, nada muda.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conexoesDaEntrada, lerConexoes, semGithub } from "./conexoes-da-entrada.mjs";
import { ARQUIVO_PROJETOS_AGENTES, definirAcesso } from "../empresa/projetos-do-agente.mjs";
import { criarProjeto } from "../empresa/projetos.mjs";
import { consultarFontes, rodarItensDoAgente } from "../rotinas/rodada.mjs";
import { criarExecutorDeRotinas } from "../rotinas/executor-claude.mjs";
import { CONSULTA_MS } from "../rotinas/constantes.mjs";
import { filaEmMemoria } from "../rotinas/fila.mjs";
import { registroEmMemoria } from "../aprovacao/aprovacao.mjs";

const COMPOSIO = { url: "${COMPOSIO_MCP_URL}", modo: "leitura", toolkits: { gmail: ["GMAIL_FETCH_EMAILS"], github: ["GITHUB_LIST_PULL_REQUESTS"] } };
const PR = { id: "acme/app#1", titulo: "PR 1", url: null, resumo: {}, github: { slug: "acme/app", numero: 1, autor: "x" } };
const T = 1_800_000_000_000;
function pasta(t, { remoto = "https://github.com/ana/brain.git", crons = [] } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "sem-gh-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  execFileSync("git", ["init", "-q", raiz]);
  if (remoto) execFileSync("git", ["-C", raiz, "remote", "add", "origin", remoto]);
  mkdirSync(join(raiz, "config"), { recursive: true });
  const gravar = (nome, v) => writeFileSync(join(raiz, "config", nome), JSON.stringify(v));
  const ficha = (nome) => ({ nome, personagem: "ideias", faz: "", instrucoes: "", contas: ["gmail_a", "github_a"] });
  gravar("pessoas.json", { ana: { dono: true }, bia: { agentes: ["zelador"], contas: ["github_a", "gmail_a"] } });
  gravar("agentes.json", { agentes: { zelador: ficha("Zelador"), corredor: ficha("Corredor") } });
  gravar("integracoes.json", { composio: COMPOSIO });
  gravar("composio-contas.json", { migrado: true, contas: { gmail_a: { toolkit: "gmail", dona: "empresa", apelido: "" }, github_a: { toolkit: "github", dona: "empresa", apelido: "" } } });
  gravar("cliente.json", { modulos: { rotinasEvento: true } });
  gravar("crons.json", crons);
  for (const nome of ["Obra", "Loja"]) criarProjeto(raiz, { nome, descricao: "", icone: "", cor: "#112233", colaboradores: [], instrucoes: "" });
  return raiz;
}
const contas = (raiz, a, p = "ana") => conexoesDaEntrada({ ...lerConexoes(raiz), p, a }).composio;

test("restrito perde só as contas do GitHub, para qualquer pessoa, e as tem de volta em Todos", (t) => {
  const raiz = pasta(t);
  assert.deepEqual(contas(raiz, "zelador"), ["github_a", "gmail_a"]);
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.deepEqual(contas(raiz, "zelador"), ["gmail_a"]);
  assert.deepEqual(contas(raiz, "zelador", "bia"), ["gmail_a"]);
  assert.deepEqual(contas(raiz, "corredor"), ["github_a", "gmail_a"]);
  assert.deepEqual(contas(raiz, "revy"), ["github_a", "gmail_a"]);
  definirAcesso(raiz, "zelador", "todos");
  assert.deepEqual(contas(raiz, "zelador"), ["github_a", "gmail_a"]);
});

test("brain fora do GitHub: nada muda; regra ilegível: fecha para todos menos a Revy", (t) => {
  const local = pasta(t, { remoto: null });
  definirAcesso(local, "zelador", ["obra"]);
  assert.deepEqual(contas(local, "zelador"), ["github_a", "gmail_a"]);
  const raiz = pasta(t);
  writeFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), "{ quebrado");
  assert.deepEqual(contas(raiz, "zelador"), ["gmail_a"]);
  assert.deepEqual(contas(raiz, "revy"), ["github_a", "gmail_a"]);
});

test("na corrente de pedidos, um restrito esperando já fecha o GitHub de quem responde", (t) => {
  const raiz = pasta(t);
  assert.equal(semGithub(raiz, []), false, "sem ninguém com lista, nada a conferir");
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.equal(semGithub(raiz, ["zelador", "revy"]), true);
  assert.equal(semGithub(raiz, ["corredor", "revy"]), false);
  assert.equal(semGithub(raiz, []), true, "sem saber quem pediu, fecha");
});

test("rotina com fonte no GitHub de agente restrito: a fonte não é lida e o que já estava na fila espera", async (t) => {
  const cron = (id, agente) => ({ id, pessoa: "ana", agente, nome: id, pedido: "revisar", enviaPara: [], ligada: true, gatilho: { tipo: "github", alvo: "prs", consulta: "is:open" } });
  const raiz = pasta(t, { crons: [cron("fechada", "zelador"), cron("aberta", "corredor")] });
  definirAcesso(raiz, "zelador", ["obra"]);
  const fila = filaEmMemoria(), lidas = [], pedidos = [];
  await consultarFontes({ raiz, agora: T, fila, ler: async (c) => { lidas.push(c.id); return []; } });
  assert.deepEqual(lidas, ["aberta"]);
  for (const id of ["fechada", "aberta"]) await fila.registrar(id, [PR], { estado: "fila", agora: T });
  const rodar = () => rodarItensDoAgente({ raiz, agora: T + CONSULTA_MS, fila, enviar: async () => {}, perguntar: async (_p, _m, _s, agente) => { pedidos.push(agente); return "NADA A ENVIAR"; } });
  await rodar();
  assert.deepEqual(pedidos, ["corredor"]);
  definirAcesso(raiz, "zelador", "todos");
  await rodar();
  assert.deepEqual(pedidos, ["corredor", "zelador"], "voltou a Todos: o item da fila anda");
});

test("rotina de evento no Claude Code de agente restrito não roda: ela usa o login do GitHub do servidor", async (t) => {
  const cron = (id, agente) => ({ id, pessoa: "ana", agente, nome: id, pedido: "revisar", enviaPara: [], ligada: true, gatilho: { tipo: "github", alvo: "prs", consulta: "is:open" }, executor: { tipo: "claude-code", conta: "pessoal", repo: "acme/app" } });
  const raiz = pasta(t, { crons: [cron("fechada", "zelador")] }), repos = mkdtempSync(join(tmpdir(), "sem-gh-repos-"));
  t.after(() => rmSync(repos, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  definirAcesso(raiz, "zelador", ["obra"]);
  const fila = filaEmMemoria(), comandos = [];
  await fila.registrar("fechada", [PR], { estado: "fila", agora: T });
  const ex = criarExecutorDeRotinas({ raiz, fila, registro: registroEmMemoria(), github: {}, reposDir: repos, segredos: () => [], agora: () => T, enviarAoDono: async () => {},
    executar: async (cmd, args) => { comandos.push([cmd, ...args]); return { status: 0, stdout: "", stderr: "" }; }, claudeCode: { rodarRotina: async () => { throw new Error("rodou"); } } });
  await ex.tique();
  assert.equal(comandos.some(([c]) => c === "gh"), false);
  assert.equal((await fila.ultimas("fechada", 5))[0].estado, "falhou");
});
