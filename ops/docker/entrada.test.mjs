import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerCliente } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { donoDe, lerPessoas } from "../pessoas/pessoa.mjs";
import { quemEntra } from "../pessoas/senha.mjs";
import { PEDIDOS_DO_APP } from "../operacao/servico.mjs";
import { ambienteDosServicos, atenderPedidos, criarSegredos, prepararWorkspace, restaurar, SERVICOS_DO_CONTAINER } from "./entrada.mjs";

function pasta(t) {
  const base = mkdtempSync(join(tmpdir(), "docker-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return base;
}

test("primeira subida: workspace pronto, dono com senha gerada, banco pela rede e chave de backup", async (t) => {
  const ws = join(pasta(t), "brain");
  const r = await prepararWorkspace(ws, { env: {}, senhaDoBanco: "abc123" });
  assert.equal(r.dono, "dono");
  assert.match(r.senhaNova, /^[A-Za-z0-9_-]{16,}$/);
  assert.ok(quemEntra(ws, "dono", r.senhaNova));
  const env = lerVariaveis(ws), cliente = lerCliente(ws);
  assert.equal(env.BRAIN_DB_URL, "postgres://brain:abc123@banco:5432/brain");
  assert.equal(env.PAINEL_PORT, "8787");
  assert.equal(Buffer.from(env.BACKUP_CHAVE, "base64").length, 32);
  assert.equal(env.BACKUP_DESTINO, "/backups");
  assert.ok(env.OPENCLAW_GATEWAY_TOKEN);
  assert.equal(cliente.local, true);
  assert.equal(cliente.terminal, true);
  assert.deepEqual([...cliente.ocultar], ["tela", "whatsapp"]);
  assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: ws, encoding: "utf8" }), "");
});

test("subir de novo não regenera nada; só a senha do banco acompanha a do volume", async (t) => {
  const ws = join(pasta(t), "brain");
  const primeira = await prepararWorkspace(ws, { env: { REVY_DONO: "Ana Lima", REVY_EMAIL: "ana@exemplo.com.br", REVY_SENHA: "uma-senha-boa" }, senhaDoBanco: "abc123" });
  assert.deepEqual(primeira, { dono: "ana-lima", senhaNova: null });
  const antes = lerVariaveis(ws);
  const segunda = await prepararWorkspace(ws, { env: { REVY_DONO: "Outro", REVY_SENHA: "outra-senha-boa" }, senhaDoBanco: "def456" });
  assert.deepEqual(segunda, { dono: "ana-lima", senhaNova: null });
  assert.equal(donoDe(lerPessoas(ws)), "ana-lima");
  assert.ok(quemEntra(ws, "ana-lima", "uma-senha-boa"));
  assert.ok(!quemEntra(ws, "ana-lima", "outra-senha-boa"));
  const depois = lerVariaveis(ws);
  assert.equal(depois.BRAIN_DB_URL, "postgres://brain:def456@banco:5432/brain");
  for (const nome of ["BACKUP_CHAVE", "OPENCLAW_GATEWAY_TOKEN"]) assert.equal(depois[nome], antes[nome], nome);
});

test("REVY_SENHA curta: diz o mínimo e não cria nada", async (t) => {
  const ws = join(pasta(t), "brain");
  await assert.rejects(prepararWorkspace(ws, { env: { REVY_SENHA: "curta" }, senhaDoBanco: "x" }), /REVY_SENHA.*10/);
  assert.equal(existsSync(ws), false);
});

test("na demo a dona é a da história, diga o que disser REVY_DONO", async (t) => {
  const r = await prepararWorkspace(join(pasta(t), "brain"), { env: { REVY_DEMO: "1", REVY_DONO: "Ana" }, senhaDoBanco: "x" });
  assert.equal(r.dono, "marina");
});

test("segredos: cria uma vez, legível para o Postgres, e não troca", (t) => {
  const p = pasta(t);
  criarSegredos(p);
  const senha = readFileSync(join(p, "banco"), "utf8");
  assert.match(senha, /^[0-9a-f]{48}$/);
  assert.equal(statSync(join(p, "banco")).mode & 0o777, 0o644);
  criarSegredos(p);
  assert.equal(readFileSync(join(p, "banco"), "utf8"), senha);
});

test("os serviços não recebem a senha do painel, e acham o Claude na casa", () => {
  const env = ambienteDosServicos({ PATH: "/usr/bin", REVY_SENHA: "segredo", REVY_PORTA: "8787" }, { ws: "/casa/brain", casa: "/casa" });
  assert.ok(!Object.values(env).includes("segredo"));
  assert.equal(env.PATH, "/casa/.local/bin:/usr/bin");
  assert.equal(env.BRAIN_SUPERVISOR, "docker");
  assert.equal(env.BRAIN_WORKSPACE, "/casa/brain");
});

test("o container roda os serviços do app e mais o backup, que confere se já tem o de hoje", () => {
  const nomes = SERVICOS_DO_CONTAINER({ ws: "/x" }).map((s) => s.nome);
  for (const n of ["painel", "gateway", "timer", "timer-lento", "vigia", "whatsapp-pessoal", "backup"]) assert.ok(nomes.includes(n), n);
});

test("pedidos: o de reinício só sai da pasta depois de atendido; o de subida, antes", async (t) => {
  const ws = pasta(t), p = join(ws, PEDIDOS_DO_APP), feitos = [];
  mkdirSync(p, { recursive: true });
  for (const n of ["gateway.reiniciar", "whatsapp-pessoal"]) writeFileSync(join(p, n), "");
  await atenderPedidos(ws, {
    reiniciar: async (nome) => { assert.ok(existsSync(join(p, "gateway.reiniciar"))); feitos.push(`reiniciar ${nome}`); },
    subir: (nome) => { feitos.push(`subir ${nome}`); return true; },
  });
  assert.deepEqual(feitos.sort(), ["reiniciar gateway", "subir whatsapp-pessoal"]);
  assert.deepEqual(readdirSync(p), []);
});

test("restaurar recusa antes de pedir a chave: Revy de pé, e instalação que já existe sem --substituir", async (t) => {
  const casa = pasta(t), ws = join(casa, "brain"), arquivo = join(casa, "x.gbb");
  writeFileSync(arquivo, "x");
  const base = { ws, casa, arquivo, pedirChave: () => assert.fail("pediu a chave"), log: () => {} };
  await assert.rejects(restaurar({ ...base, dePe: async () => true }), /docker compose stop revy/);
  await assert.rejects(restaurar({ ...base, arquivo: join(casa, "outro.gbb"), dePe: async () => false }), /não achei .*outro\.gbb/);
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), "{}");
  await assert.rejects(restaurar({ ...base, dePe: async () => false }), /--substituir/);
});
