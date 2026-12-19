import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ambienteDosServicos, atalhosDoNpm, comandoDoServico, conferirPrimeiraAbertura, pastaPadrao, portasParaSubir, processosDoApp, trocarDeModo, trocarPortaDaUrl, voltaAoLocal } from "./logica-local.mjs";

const BOA = { nome: "Ana Souza", email: "ana@exemplo.com", senha: "uma-senha-boa", confirmacao: "uma-senha-boa", pasta: "C:\\Users\\ana\\Documents\\Revy" };

test("primeira abertura: tudo certo passa, e cada campo ruim diz o que fazer", () => {
  assert.deepEqual(conferirPrimeiraAbertura(BOA), { ok: true, erros: {} });
  const r = conferirPrimeiraAbertura({ nome: "  ", email: "ana@", senha: "curta", confirmacao: "outra", pasta: "relativa\\x" });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.erros).sort(), ["email", "nome", "pasta", "senha"]);
  assert.match(r.erros.senha, /10/);
  assert.equal(conferirPrimeiraAbertura({ ...BOA, confirmacao: "uma-senha-bo" }).erros.confirmacao, "As duas senhas não batem.");
});

test("a pasta padrão do workspace é Documentos\\Revy", () => {
  assert.equal(pastaPadrao("C:\\Users\\ana\\Documents"), join("C:\\Users\\ana\\Documents", "Revy"));
});

test("trocar a porta da URL do banco mantém usuário, senha e base", () => {
  assert.equal(trocarPortaDaUrl("postgres://brain:abc123@127.0.0.1:5434/brain", 5440), "postgres://brain:abc123@127.0.0.1:5440/brain");
});

test("portas: as do .env ficam se estão livres; a ocupada pula para a próxima livre e a URL do banco acompanha", async () => {
  const env = { PAINEL_PORT: "8787", BRAIN_GATEWAY_PORTA: "18800", BRAIN_DB_PORTA: "5434", BRAIN_DB_URL: "postgres://brain:x@127.0.0.1:5434/brain" };
  const tudoLivre = async () => true;
  assert.deepEqual(await portasParaSubir(env, { livre: tudoLivre }), { portas: { painel: 8787, gateway: 18800, banco: 5434 }, mudancas: {} });
  const ocupadas = new Set([8787, 8788, 5434]);
  const r = await portasParaSubir(env, { livre: async (p) => !ocupadas.has(p) });
  assert.deepEqual(r.portas, { painel: 8789, gateway: 18800, banco: 5435 });
  assert.deepEqual(r.mudancas, { PAINEL_PORT: "8789", BRAIN_DB_PORTA: "5435", BRAIN_DB_URL: "postgres://brain:x@127.0.0.1:5435/brain" });
});

test("o comando de cada serviço é o mesmo da tarefa agendada: servico.mjs rodar <nome> --raiz <workspace>", () => {
  const [cmd, args] = comandoDoServico("painel", { node: "C:\\Revy\\node.exe", motor: "C:\\Revy\\resources\\motor", workspace: "C:\\W" });
  assert.equal(cmd, "C:\\Revy\\node.exe");
  assert.deepEqual(args, [join("C:\\Revy\\resources\\motor", "ops", "operacao", "servico.mjs"), "rodar", "painel", "--raiz", "C:\\W"]);
});

test("ambiente dos serviços: o app vira o node, o bash e o git são os do MinGit, OpenClaw e Claude Code da pasta de dados", () => {
  const e = ambienteDosServicos({ Path: "C:\\Windows", ELECTRON_NO_ATTACH_CONSOLE: "1", BRAIN_RAIZ: "C:\\outro", BRAIN_PERFIL: "outro" }, {
    node: "C:\\Revy\\node.exe", motor: "C:\\M", workspace: "C:\\W", mingit: "C:\\G", runtime: "C:\\D\\openclaw", claude: "C:\\D\\claude-code\\claude.exe", bin: "C:\\D\\bin",
    gh: "C:\\D\\gh\\bin", ghConfig: "C:\\D\\gh-config", navegadores: "C:\\D\\navegadores",
  });
  assert.equal(e.GH_CONFIG_DIR, "C:\\D\\gh-config");
  assert.equal(e.PLAYWRIGHT_BROWSERS_PATH, "C:\\D\\navegadores");
  assert.equal(e.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(e.BRAIN_SUPERVISOR, "desktop");
  assert.equal(e.BRAIN_MOTOR, "C:\\M");
  assert.equal(e.BRAIN_WORKSPACE, "C:\\W");
  assert.equal(e.BRAIN_RAIZ, undefined);
  assert.equal(e.BRAIN_PERFIL, undefined);
  assert.equal(e.BRAIN_RUNTIME, "C:\\D\\openclaw");
  assert.equal(e.BRAIN_BASH, join("C:\\G", "usr", "bin", "bash.exe"));
  assert.equal(e.CLAUDE_CODE_GIT_BASH_PATH, e.BRAIN_BASH);
  assert.equal(e.CLAUDE_BIN, "C:\\D\\claude-code\\claude.exe");
  assert.equal(e.Path, ["C:\\Revy", "C:\\D\\bin", "C:\\D\\gh\\bin", join("C:\\G", "cmd"), join("C:\\G", "usr", "bin"), "C:\\Windows"].join(";"));
  assert.equal(Object.keys(e).filter((k) => k.toUpperCase() === "PATH").length, 1);
});

test("varredura do Sair: o node.exe do app, o MinGit e a pasta de dados; nunca o Postgres, o próprio app nem o node do sistema", () => {
  const lista = [
    { ProcessId: 1, ExecutablePath: "C:\\Users\\a\\AppData\\Local\\Programs\\Revy\\node.exe" },
    { ProcessId: 2, ExecutablePath: "C:\\Users\\a\\AppData\\Local\\Programs\\Revy\\Revy.exe" },
    { ProcessId: 3, ExecutablePath: "C:\\Users\\a\\AppData\\Local\\Programs\\Revy\\resources\\mingit\\usr\\bin\\sh.exe" },
    { ProcessId: 4, ExecutablePath: "C:\\Users\\a\\AppData\\Local\\Programs\\Revy\\resources\\postgres\\bin\\postgres.exe" },
    { ProcessId: 5, ExecutablePath: "C:\\Users\\a\\AppData\\Roaming\\Revy\\claude-code\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe" },
    { ProcessId: 6, ExecutablePath: "C:\\Program Files\\nodejs\\node.exe" },
    { ProcessId: 7, ExecutablePath: "C:\\Users\\a\\AppData\\Local\\Programs\\Revy\\resources\\mingit-outro\\x.exe" },
    { ProcessId: 8, ExecutablePath: null },
  ];
  const pastas = { mingit: "C:\\Users\\a\\AppData\\Local\\Programs\\Revy\\resources\\mingit", dados: "C:/Users/a/AppData/Roaming/Revy" };
  assert.deepEqual(processosDoApp(lista, { ...pastas, node: "C:\\Users\\a\\AppData\\Local\\Programs\\Revy\\node.exe" }), [1, 3, 5]);
  assert.deepEqual(processosDoApp(lista, { ...pastas, node: null }), [3, 5]);
});

test("npm e npx pelo nome: o node do app rodando o npm de dentro dele, no cmd e no bash", () => {
  const a = atalhosDoNpm({ node: "C:\\Revy\\node.exe", npm: "C:\\Revy\\resources\\npm\\bin\\npm-cli.js" });
  assert.deepEqual(Object.keys(a).sort(), ["npm", "npm.cmd", "npx", "npx.cmd"]);
  assert.equal(a["npm.cmd"], '@"C:\\Revy\\node.exe" "C:\\Revy\\resources\\npm\\bin\\npm-cli.js" %*\r\n');
  assert.match(a["npx.cmd"], /npx-cli\.js" %\*/);
  assert.equal(a.npm, '#!/bin/sh\nexec "C:/Revy/node.exe" "C:/Revy/resources/npm/bin/npm-cli.js" "$@"\n');
});

test("trocar de modo: desliga antes de gravar modo null e só então mostra a escolha; falha no desligar não prende a pessoa", async () => {
  const passos = [];
  let config = { modo: "local", workspace: "C:\\Revy", dono: "ana", endereco: "http://127.0.0.1:8787", janela: { x: 1 } };
  const gravar = (m) => { passos.push(["gravar", m]); config = { ...config, ...m }; };
  await trocarDeModo({ desligar: async () => { passos.push(["desligar"]); }, gravar, abrirModo: () => passos.push(["modo"]) });
  assert.deepEqual(passos, [["desligar"], ["gravar", { modo: null, endereco: null }], ["modo"]]);
  assert.deepEqual(config, { modo: null, workspace: "C:\\Revy", dono: "ana", endereco: null, janela: { x: 1 } }, "workspace e dono ficam");
  const log = [];
  passos.length = 0;
  await trocarDeModo({ desligar: async () => { throw new Error("banco não parou"); }, gravar, abrirModo: () => passos.push(["modo"]), log: (l) => log.push(l) });
  assert.deepEqual(passos.map((p) => p[0]), ["gravar", "modo"]);
  assert.match(log[0], /banco não parou/);
});

test("voltar ao modo local: workspace da última vez de pé religa sem preparar; faltando algo, prepara", () => {
  const ws = join("C:", "Users", "ana", "Documents", "Revy");
  const tudo = new Set([join(ws, "config", "cliente.json"), join(ws, ".env")]);
  const existe = (p) => tudo.has(p);
  assert.equal(voltaAoLocal({ workspace: ws, dono: "ana" }, existe), "religar");
  assert.equal(voltaAoLocal({ workspace: ws, dono: "ana" }, (p) => p !== join(ws, ".env")), "preparar");
  assert.equal(voltaAoLocal({ workspace: ws, dono: "ana" }, (p) => p !== join(ws, "config", "cliente.json")), "preparar");
  assert.equal(voltaAoLocal({ workspace: ws }, existe), "preparar");
  assert.equal(voltaAoLocal({ dono: "ana" }, existe), "preparar");
  assert.equal(voltaAoLocal(undefined, existe), "preparar");
});
