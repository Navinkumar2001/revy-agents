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
