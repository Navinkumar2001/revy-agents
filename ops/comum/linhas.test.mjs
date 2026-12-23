import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { raizDoMotor } from "./raizes.mjs";
import { aCadaLinha, linhaJson, linhas } from "./linhas.mjs";

const COLADO = "antes\u2028meio\u2029fim 👍";
const ler = async (pedacos) => { const r = []; for await (const l of linhas(Readable.from(pedacos))) r.push(l); return r; };

test("a linha acaba só no \\n, venha o texto partido onde vier", async () => {
  const msg = JSON.stringify({ a: COLADO }), bytes = Buffer.from(`${msg}\r\n\n${msg}\nfim`);
  assert.deepEqual(await ler([bytes]), [msg, "", msg, "fim"]);
  assert.deepEqual(await ler([...bytes].map((b) => Buffer.from([b]))), [msg, "", msg, "fim"], "byte a byte: o caractere não se parte");
  assert.deepEqual(await ler([`${msg}\n`]), [msg], "sem linha vazia no fim");
  assert.deepEqual(await ler([]), []);
});

test("aCadaLinha não espera uma resposta para ler a próxima linha", async () => {
  const vistas = [];
  let soltar;
  const presa = new Promise((r) => { soltar = r; });
  await aCadaLinha(Readable.from(["a\nb\n"]), async (l) => { vistas.push(l); await presa; });
  assert.deepEqual(vistas, ["a", "b"]);
  soltar();
});

test("linhaJson: uma linha para qualquer leitor, com o mesmo valor", () => {
  const l = linhaJson({ a: COLADO });
  assert.doesNotMatch(l, /[\u2028\u2029]/);
  assert.deepEqual(JSON.parse(l), { a: COLADO });
});

// Os servidores de verdade, por stdio: a chamada com o texto colado tem de ter resposta.
const INTEGRACOES = { app: { url: "https://mcp.test/mcp", login: "oauth", tools: ["ler_pagina"] }, composio: { url: "${COMPOSIO_URL}", modo: "leitura", toolkits: {} } };
const SERVIDORES = {
  "ops/empresa/brain-mcp.mjs": {},
  "ops/prospeccao/mcp.mjs": { PROSPECCAO_EXECUCAO: "1", PROSPECCAO_TOKEN: "x", PROSPECCAO_PORTA: "1" },
  "ops/conexoes/whatsapp-pessoal/mcp.mjs": {},
  "ops/conexoes/mcp-conexao.mjs": { CONEXAO: "app" },
  "ops/conexoes/composio-mcp.mjs": { COMPOSIO_URL: "http://127.0.0.1:1/mcp" },
  "ops/claude-code/teste/mcp-eco.mjs": {},
};
for (const [arquivo, env] of Object.entries(SERVIDORES)) test(`${arquivo}: U+2028 e U+2029 dentro da chamada não a deixam sem resposta`, { timeout: 60_000 }, async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "linhas-"));
  mkdirSync(join(raiz, "config"));
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ ana: { dono: true } }));
  writeFileSync(join(raiz, "config", "integracoes.json"), JSON.stringify(INTEGRACOES));
  const p = spawn(process.execPath, [join(raizDoMotor(), arquivo)], { env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, BRAIN_RAIZ: raiz, BRAIN_PESSOA: "ana", ...env }, stdio: ["pipe", "pipe", "pipe"] });
  t.after(() => p.kill());
  let erro = "";
  p.stderr.on("data", (d) => { erro += d; });
  p.stdin.end([1, 2].map((id) => `${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "nao_existe", arguments: { texto: COLADO } } })}\n`).join(""));
  const ids = [];
  for await (const l of linhas(p.stdout)) { ids.push(JSON.parse(l).id); if (ids.length === 2) break; }
  assert.deepEqual(ids.sort(), [1, 2], erro);
});

// Quem lê protocolo com o `readline` volta a ter o defeito. Ficam de fora a conversa no terminal (readline/promises), o validador (só recebe
// ids) e a ponte dos scripts (roda sem acesso a outro arquivo; quem escreve para ela usa linhaJson).
test("nenhum servidor lê o stdin com o readline", () => {
  const LIVRES = ["ops/agente/validador-config.mjs", "ops/skills/scripts-ponte.mjs"];
  const arquivos = ["ops", "site/servidor"].flatMap((d) => readdirSync(join(raizDoMotor(), d), { recursive: true }).map((f) => `${d}/${f.replaceAll("\\", "/")}`));
  const achados = arquivos.filter((f) => /\.mjs$/.test(f) && !/\.test\.mjs$|node_modules/.test(f) && /from ["']node:readline["']/.test(readFileSync(join(raizDoMotor(), f), "utf8")));
  assert.deepEqual(achados.sort(), LIVRES);
});
