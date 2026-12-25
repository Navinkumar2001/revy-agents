import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { atenderPedidos, garantirNode, gravarAcesso } from "./modo-local.mjs";

test("node.exe ao lado do app: criado uma vez, mantido, e refeito quando o app é trocado por uma versão nova", () => {
  const pasta = mkdtempSync(join(tmpdir(), "app-"));
  const exe = join(pasta, "Revy.exe");
  writeFileSync(exe, "versao 1");
  const node = garantirNode(exe, "win32");
  assert.equal(node, join(pasta, "node.exe"));
  assert.equal(readFileSync(node, "utf8"), "versao 1");
  assert.equal(garantirNode(exe, "win32"), node);
  // O instalador apaga o Revy.exe e grava o novo: o link físico antigo ficaria com o conteúdo velho.
  rmSync(exe);
  writeFileSync(exe, "versao 2, maior");
  garantirNode(exe, "win32");
  assert.equal(readFileSync(node, "utf8"), "versao 2, maior");
  assert.equal(garantirNode(join(pasta, "node.exe"), "win32"), join(pasta, "node.exe"));
});

test("pedidos de subida do motor: cada arquivo vira um subir e é apagado; pasta que não existe não é erro", () => {
  const ws = mkdtempSync(join(tmpdir(), "ws-"));
  const subidos = [];
  const supervisor = { subir: (n) => { subidos.push(n); return n === "whatsapp-pessoal"; } };
  assert.deepEqual(atenderPedidos(ws, supervisor), []);
  const pasta = join(ws, "estado", "servicos-pedidos");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "whatsapp-pessoal"), "");
  writeFileSync(join(pasta, "outro"), "");
  assert.deepEqual(atenderPedidos(ws, supervisor), ["whatsapp-pessoal"]);
  assert.deepEqual(subidos.sort(), ["outro", "whatsapp-pessoal"]);
  assert.deepEqual(readdirSync(pasta), []);
  rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
});

test("Acesso completo: grava terminal e o Claude sem terminal no cliente.json, mantendo o resto", () => {
  const ws = mkdtempSync(join(tmpdir(), "ws-"));
  mkdirSync(join(ws, "config"));
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ nome: "Revy", terminal: false, modulos: { desenvolvedor: true } }));
  assert.equal(gravarAcesso(ws, true), true);
  let c = JSON.parse(readFileSync(join(ws, "config", "cliente.json"), "utf8"));
  assert.deepEqual(c, { nome: "Revy", terminal: true, claudeSemTerminal: true, modulos: { desenvolvedor: true } });
  assert.equal(gravarAcesso(ws, true), false); // nada mudou
  gravarAcesso(ws, false);
  c = JSON.parse(readFileSync(join(ws, "config", "cliente.json"), "utf8"));
  assert.equal(c.terminal, false);
  assert.equal(c.claudeSemTerminal, true);
  rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
});
