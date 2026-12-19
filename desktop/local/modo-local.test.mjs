import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { garantirNode } from "./modo-local.mjs";

test("node.exe ao lado do app: criado uma vez, mantido, e refeito quando o app é trocado por uma versão nova", () => {
  const pasta = mkdtempSync(join(tmpdir(), "app-"));
  const exe = join(pasta, "Revy.exe");
  writeFileSync(exe, "versao 1");
  const node = garantirNode(exe);
  assert.equal(node, join(pasta, "node.exe"));
  assert.equal(readFileSync(node, "utf8"), "versao 1");
  assert.equal(garantirNode(exe), node);
  // O instalador apaga o Revy.exe e grava o novo: o link físico antigo ficaria com o conteúdo velho.
  rmSync(exe);
  writeFileSync(exe, "versao 2, maior");
  garantirNode(exe);
  assert.equal(readFileSync(node, "utf8"), "versao 2, maior");
  assert.equal(garantirNode(join(pasta, "node.exe")), join(pasta, "node.exe"));
});
