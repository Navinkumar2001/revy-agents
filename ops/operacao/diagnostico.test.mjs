import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import * as diagnostico from "./diagnostico.mjs";
import { arquivoIntegracoes, arquivoPessoas } from "../comum/caminhos.mjs";

function raiz(pessoas = { ana: {} }) {
  const r = mkdtempSync(join(tmpdir(), "diagnostico-"));
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify(pessoas));
  return r;
}

test("diagnóstico offline informa pré-condições sem credenciais ou dados privados", () => {
  const r = raiz({ ana: { numero: "+5551900000001" } });
  const d = diagnostico.diagnosticar(r, { ambiente: { OPENCLAW_GATEWAY_TOKEN: "ficticio", OPENCODE_API_KEY: "ficticio", BRAIN_DB_URL: "postgres://ficticio" } });
  assert.equal(d.pronto, true);
  assert.ok(d.verificacoes.some((v) => v.id === "dono" && v.estado === "pendente"));
  assert.doesNotMatch(JSON.stringify(d), /5551900000001|https:|ficticio|postgres:/);
  assert.equal(diagnostico.diagnosticar(r, { ambiente: { OPENCLAW_GATEWAY_TOKEN: "x", OPENCODE_API_KEY: "x" } }).pronto, false);
});

test("diagnóstico informa o Telegram (token e id do dono) sem exibir valores", () => {
  const achar = (d, id) => d.verificacoes.find((v) => v.id === id)?.estado;
  const sem = diagnostico.diagnosticar(raiz({ gustavo: { dono: true, telegram: null } }), { ambiente: {} });
  assert.equal(achar(sem, "TELEGRAM_BOT_TOKEN"), "pendente");
  assert.equal(achar(sem, "telegram-dono"), "pendente");
  const com = diagnostico.diagnosticar(raiz({ gustavo: { dono: true, telegram: { id: 1000000009 } } }), { ambiente: { TELEGRAM_BOT_TOKEN: "123:segredo-ficticio" } });
  assert.equal(achar(com, "TELEGRAM_BOT_TOKEN"), "ok");
  assert.equal(achar(com, "telegram-dono"), "ok");
  assert.doesNotMatch(JSON.stringify(com), /segredo-ficticio|1000000009/);
});

test("diagnóstico conta o grupo Brain do Telegram como canal de alerta, além do email", () => {
  const achar = (d, id) => d.verificacoes.find((v) => v.id === id);
  const telegram = { gustavo: { dono: true, telegram: { id: 1000000009, grupo: -1001, topicos: { alertas: 5 } } } };
  const AMB = { TELEGRAM_BOT_TOKEN: "123:segredo-ficticio" };
  assert.equal(achar(diagnostico.diagnosticar(raiz(telegram), { ambiente: AMB }), "alerta").estado, "ok");
  const sem = achar(diagnostico.diagnosticar(raiz({ gustavo: { dono: true, telegram: { id: 1000000009 } } }), { ambiente: AMB }), "alerta");
  assert.equal(sem.estado, "pendente");
  assert.match(sem.detalhe, /Telegram/);
  const email = { ALERTA_PARA: "g@exemplo.invalid", ALERTA_SMTP_HOST: "smtp.exemplo.invalid", ALERTA_SMTP_USUARIO: "b@exemplo.invalid", ALERTA_SMTP_SENHA: "x" };
  assert.equal(achar(diagnostico.diagnosticar(raiz(), { ambiente: email }), "alerta").estado, "ok");
});

test("diagnóstico distingue integração sem credencial e não executa serviço", () => {
  const r = raiz({ ana: { dono: true } });
  writeFileSync(arquivoIntegracoes(r), JSON.stringify({ plaud: { url: "${PLAUD_MCP_URL}", tools: ["listar_gravacoes"] } }));
  const d = diagnostico.diagnosticar(r, { ambiente: {} });
  assert.equal(d.pronto, false);
  assert.ok(d.verificacoes.some((v) => v.id === "PLAUD_MCP_URL" && v.estado === "pendente"));
  assert.deepEqual(readdirSync(join(r, "config")).sort(), ["integracoes.json", "pessoas.json"]);
});

test("registro corrompido não imprime conteúdo nem lança no diagnóstico", () => {
  const r = raiz();
  writeFileSync(arquivoPessoas(r), "{conteudo-privado-ficticio");
  const d = diagnostico.diagnosticar(r, { ambiente: {} });
  assert.equal(d.pronto, false);
  assert.ok(d.verificacoes.some((v) => v.id === "config" && v.estado === "erro"));
  assert.doesNotMatch(JSON.stringify(d), /conteudo-privado/);
});

test("MCP local responde sem modelo, conta, logs ou alteração do registro", () => {
  const r = raiz();
  const antes = readdirSync(join(r, "config"));
  const res = diagnostico.verificarMcp(r, "ana");
  assert.equal(res.estado, "ok");
  assert.ok(res.tools.includes("registrar_falha"));
  assert.deepEqual(readdirSync(join(r, "config")), antes);
});

test("CLI funciona sem .env e sai com pendências, sem vazar o ambiente", () => {
  const r = raiz();
  const res = spawnSync(process.execPath, [join(import.meta.dirname, "diagnostico.mjs"), "--json", "--mcp", "--raiz", r], { env: { PATH: process.env.PATH, SEGREDO_FICTICIO: "nao-expor-esta-string" }, encoding: "utf8" });
  assert.equal(res.status, 2, res.stderr);
  const d = JSON.parse(res.stdout);
  assert.ok(d.verificacoes.some((v) => v.id === "mcp:ana" && v.estado === "ok"));
  assert.doesNotMatch(res.stdout + res.stderr, /nao-expor-esta-string/);
});

test("instalação local avisa quando o runtime do OpenClaw não é o fixo", () => {
  const achar = (d) => d.verificacoes.find((v) => v.id === "openclaw-runtime");
  const motor = mkdtempSync(join(tmpdir(), "motor-"));
  writeFileSync(join(motor, "package.json"), JSON.stringify({ brain: { openclaw: "2026.9.6" } }));
  const local = raiz();
  mkdirSync(join(local, "config"), { recursive: true });
  writeFileSync(join(local, "config", "cliente.json"), JSON.stringify({ local: true }));
  const pendente = achar(diagnostico.diagnosticar(local, { ambiente: {}, motor }));
  assert.equal(pendente.estado, "pendente");
  assert.match(pendente.detalhe, /runtime ausente, fixo 2026\.9\.6: rode node ops\/operacao\/instalar\.mjs --atualizar/);
  mkdirSync(join(motor, "runtime", "node_modules", "openclaw"), { recursive: true });
  writeFileSync(join(motor, "runtime", "node_modules", "openclaw", "package.json"), JSON.stringify({ version: "2026.9.6" }));
  assert.match(achar(diagnostico.diagnosticar(local, { ambiente: {}, motor })).detalhe, /^runtime 2026\.9\.6 pela metade, fixo 2026\.9\.6: rode/);
  writeFileSync(join(motor, "runtime", ".completo"), "2026.9.6");
  assert.equal(achar(diagnostico.diagnosticar(local, { ambiente: {}, motor })).estado, "ok");
});

test("instalação que não é local não tem a linha openclaw-runtime", () => {
  const motor = mkdtempSync(join(tmpdir(), "motor-"));
  writeFileSync(join(motor, "package.json"), JSON.stringify({ brain: { openclaw: "2026.9.6" } }));
  const d = diagnostico.diagnosticar(raiz(), { ambiente: {}, motor });
  assert.equal(d.verificacoes.some((v) => v.id === "openclaw-runtime"), false);
});

// Um motor com o runtime em dia, para a linha openclaw-runtime não atrapalhar.
function motorEmDia(t) {
  const motor = mkdtempSync(join(tmpdir(), "diagnostico-motor-"));
  writeFileSync(join(motor, "package.json"), JSON.stringify({ brain: { openclaw: "2026.9.6" } }));
  mkdirSync(join(motor, "runtime", "node_modules", "openclaw"), { recursive: true });
  writeFileSync(join(motor, "runtime", "node_modules", "openclaw", "package.json"), JSON.stringify({ version: "2026.9.6" }));
  writeFileSync(join(motor, "runtime", ".completo"), "2026.9.6");
  return motor;
}

function raizLocal(env) {
  const r = raiz({ ana: { dono: true } });
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify({ local: true }));
  writeFileSync(join(r, ".env"), env);
  return r;
}

test("instalação local lê o .env do workspace, só os nomes, e não cobra o que é da VPS", () => {
  const motor = motorEmDia();
  const r = raizLocal("OPENCLAW_GATEWAY_TOKEN=token-ficticio-1\nOPENCODE_API_KEY=chave-ficticia-2\nBRAIN_DB_URL=postgres://u:senha-ficticia-3@127.0.0.1:5434/brain\n");
  const d = diagnostico.diagnosticar(r, { ambiente: {}, motor });
  const estados = Object.fromEntries(d.verificacoes.map((v) => [v.id, v.estado]));
  assert.equal(estados.OPENCLAW_GATEWAY_TOKEN, "ok");
  assert.equal(estados.OPENCODE_API_KEY, "ok");
  assert.equal(estados.BRAIN_DB_URL, "ok");
  for (const id of ["TELEGRAM_BOT_TOKEN", "telegram-dono", "BACKUP_DESTINO", "backup-nuvem", "alerta", "GROQ_API_KEY", "DEEPSEEK_API_KEY"]) assert.equal(id in estados, false, id);
  assert.doesNotMatch(JSON.stringify(d), /ficticio|ficticia|postgres:/);
  assert.equal(d.pronto, true);
});

test("instalação local sem modelo conectado: manda conectar, não marca pendente nem barra o pronto", () => {
  const motor = motorEmDia();
  const r = raizLocal("OPENCLAW_GATEWAY_TOKEN=token-ficticio-1\nBRAIN_DB_URL=postgres://u:s@127.0.0.1:5434/brain\n");
  const modelo = diagnostico.diagnosticar(r, { ambiente: {}, motor }).verificacoes.find((v) => v.id === "modelo");
  assert.equal(modelo.estado, "aviso");
  assert.match(modelo.detalhe, /Conecte um modelo/);
  assert.equal(diagnostico.diagnosticar(r, { ambiente: {}, motor }).verificacoes.some((v) => v.estado === "pendente" && /KEY|TOKEN/.test(v.id)), false);
});

test("instalação que não é local segue cobrando tudo, sem ler o .env", () => {
  const r = raiz({ ana: { dono: true } });
  writeFileSync(join(r, ".env"), "OPENCLAW_GATEWAY_TOKEN=token-ficticio-1\n");
  const d = diagnostico.diagnosticar(r, { ambiente: {} });
  assert.deepEqual(d.verificacoes.map((v) => v.id), ["config", "OPENCODE_API_KEY", "OPENCLAW_GATEWAY_TOKEN", "DEEPSEEK_API_KEY", "GROQ_API_KEY", "alerta", "BRAIN_DB_URL", "BACKUP_DESTINO", "backup-nuvem", "TELEGRAM_BOT_TOKEN", "pessoas", "dono", "telegram-dono"]);
  assert.equal(d.verificacoes.find((v) => v.id === "OPENCLAW_GATEWAY_TOKEN").estado, "pendente");
});

test("integração fora do ar aparece como pendente e não derruba o pronto", () => {
  const r = raiz({ ana: { numero: "+5551900000001" } });
  const ambiente = { OPENCLAW_GATEWAY_TOKEN: "x", OPENCODE_API_KEY: "x", BRAIN_DB_URL: "postgres://x" };
  const antes = diagnostico.diagnosticar(r, { ambiente });
  mkdirSync(join(r, "estado", "quedas"), { recursive: true });
  const agora = Date.now();
  writeFileSync(join(r, "estado", "quedas", "composio.json"), JSON.stringify({ nome: "composio", apps: ["gmail"], falhas: 2, desde: agora, ultima: agora }));
  const d = diagnostico.diagnosticar(r, { ambiente });
  assert.ok(d.verificacoes.some((v) => v.id === "integracao:composio" && v.estado === "pendente"));
  assert.equal(d.pronto, antes.pronto);
});
