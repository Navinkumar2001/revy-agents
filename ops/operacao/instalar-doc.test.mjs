// O INSTALAR.md é o roteiro que um agente de código segue no computador de outra pessoa: os comandos que ele cita têm de
// existir, os códigos de saída do instalador têm de estar todos explicados, e o texto não leva nome de dono.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { SAIDA } from "./instalar.mjs";

const arquivo = join(raizDoMotor(), "INSTALAR.md");
const texto = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : "";

test("o INSTALAR.md existe na raiz do motor", () => {
  assert.ok(existsSync(arquivo), arquivo);
});

test("todo node <arquivo> do INSTALAR.md existe no motor", () => {
  const citados = [...texto.matchAll(/node (ops\/[\w./-]+\.mjs)/g)].map(([, rel]) => rel);
  assert.ok(citados.length > 0, "nenhum comando node ops/...");
  for (const rel of citados) assert.ok(existsSync(join(raizDoMotor(), rel)), rel);
});

test("o INSTALAR.md cobre senha, chave, tag estável, atualizar, desinstalar e o perfil próprio", () => {
  for (const termo of ["instalar.mjs senha", "chave opencode-go", "chave anthropic", "checkout --detach estavel", "--atualizar", "--desinstalar", "--apagar-dados", "~/.openclaw-revy", "Telegram"]) {
    assert.ok(texto.includes(termo), termo);
  }
});

test("todo código de saída do instalador está explicado", () => {
  for (const [nome, codigo] of Object.entries(SAIDA)) if (codigo >= 10) assert.match(texto, new RegExp("`" + codigo + "`"), nome);
});

test("README.md e AGENTS.md apontam para o INSTALAR.md; nenhum nome de dono no texto", () => {
  for (const arq of ["README.md", "AGENTS.md"]) assert.match(readFileSync(join(raizDoMotor(), arq), "utf8"), /INSTALAR\.md/, arq);
  assert.doesNotMatch(texto, /gustavo|gustavo|vanusa|vanusa/i);
});

// O código do texto: cada linha de bloco cercado e cada trecho entre crases, com o que vem antes (para saber quem roda).
function trechosDeCodigo(md) {
  const trechos = [];
  const partes = md.split(/^```.*$/m);
  partes.forEach((parte, i) => {
    if (i % 2 === 1) {
      const antes = partes[i - 1].trim().split(/\r?\n/).slice(-3).join("\n");
      for (const linha of parte.split(/\r?\n/).filter((l) => l.trim())) trechos.push({ codigo: linha, antes });
    } else {
      for (const linha of parte.split(/\r?\n/)) for (const [, codigo] of linha.matchAll(/`([^`]+)`/g)) trechos.push({ codigo, antes: linha });
    }
  });
  return trechos;
}

test("nenhum comando do INSTALAR.md imprime o valor de variável de ambiente, o .env ou o log do gateway", () => {
  const trechos = trechosDeCodigo(texto);
  assert.ok(trechos.length > 50);
  const PERIGOS = [
    [/Get-ChildItem\s+Env:|\b(gci|ls|dir)\s+Env:/i, (c) => !/-ExpandProperty\s+Name|\)\.Name\b/.test(c)],
    [/(^|[|;&(]\s*)env\b/, (c) => !/^\s*env\s*\|\s*cut -d= -f1\b/.test(c)],
    [/\b(printenv|export -p|Get-Variable)\b/i, () => true],
    [/\b(echo|printf|Write-Host|Write-Output)\b[^|]*\$/i, () => true],
    [/\b(cat|type|Get-Content|gc|more|less|head|tail|grep|Select-String|notepad|code|nano|vi|vim)\b.*(\.env\b|brain-servico-)/i, () => true],
  ];
  for (const { codigo } of trechos) for (const [padrao, ruim] of PERIGOS) assert.ok(!(padrao.test(codigo) && ruim(codigo)), codigo);
});

test("todo sudo e todo enable-linger do INSTALAR.md vão para o terminal da pessoa", () => {
  const PESSOA = /terminal (dela|da pessoa)/;
  const comSenha = trechosDeCodigo(texto).filter(({ codigo }) => /(^|[\s;&|(])sudo\s|enable-linger/.test(codigo));
  assert.ok(comSenha.length > 0);
  for (const { codigo, antes } of comSenha) assert.match(antes, PESSOA, codigo);
});

// O guia em inglês é o mesmo roteiro: os mesmos comandos, na mesma ordem, e os mesmos códigos de saída.
test("docs/en/install.md traz os mesmos comandos e códigos do INSTALAR.md", () => {
  const ingles = readFileSync(join(raizDoMotor(), "docs", "en", "install.md"), "utf8");
  const blocos = (md) => [...md.matchAll(/^```(?:bash|powershell)\n([\s\S]*?)^```/gm)].map(([, b]) => b.replace(/\s+#.*$/gm, "").trim());
  assert.deepEqual(blocos(ingles), blocos(texto));
  for (const [nome, codigo] of Object.entries(SAIDA)) if (codigo >= 10) assert.match(ingles, new RegExp("`" + codigo + "`"), nome);
});
