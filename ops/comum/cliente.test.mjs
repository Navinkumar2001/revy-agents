// config/cliente.json: nomes por VPS. Fixture em pasta temporária; nunca o config/cliente.json real, que o motor
// sozinho não tem.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { containerDoBanco, lerCliente, pastaNavegador, pastaNavegadorClaudeCode } from "./cliente.mjs";
import { lerErros } from "./erros.mjs";

const pastaVazia = () => mkdtempSync(join(tmpdir(), "cliente-"));
function pastaCom(cliente) {
  const raiz = pastaVazia();
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), typeof cliente === "string" ? cliente : JSON.stringify(cliente));
  return raiz;
}

test("sem cliente.json, padrões genéricos", () => {
  const c = lerCliente(pastaVazia());
  assert.equal(c.prefixoUnits, "brain-");
  assert.equal(c.projetoBanco, "brain-banco");
  assert.equal(c.canalMotor, "estavel");
  assert.equal(c.rotuloMac, "dev.brain.");
  assert.equal(c.pastaDados, ".local/share/brain");
  assert.equal(c.prefixoBranch, "claude");
  assert.equal(c.nome, "Brain");
  assert.equal(c.usuarioSsh, null);
});

test("cliente legado mantém banco, container e as duas pastas de navegador", () => {
  const c = lerCliente(pastaCom({ projetoBanco: "gustavo-banco", pastaDados: ".local/share/gustavo-brain" }));
  assert.equal(containerDoBanco(c), "gustavo-banco-banco-1");
  assert.equal(pastaNavegador(c, "/h"), posix.join("/h", ".local/share/gustavo-brain/navegador"));
  assert.equal(pastaNavegadorClaudeCode(c, "/h"), posix.join("/h", ".local/share/gustavo-brain/navegador-claude-code"));
});

test("canalMotor inválido registra e usa o padrão", () => {
  const erros = [];
  assert.equal(lerCliente(pastaCom({ canalMotor: "dev" }), { registrar: (_, e) => erros.push(e) }).canalMotor, "estavel");
  assert.equal(erros[0].tipo, "cliente-invalido");
  assert.equal(erros[0].origem, "agente");
});

test("campo de tipo errado vale o padrão e os outros continuam", () => {
  const erros = [];
  const c = lerCliente(pastaCom({ nome: "Escritório", prefixoUnits: 7, pastaDados: "../fora" }), { registrar: (_, e) => erros.push(e) });
  assert.equal(c.nome, "Escritório");
  assert.equal(c.prefixoUnits, "brain-");
  assert.equal(c.pastaDados, ".local/share/brain");
  assert.equal(erros.length, 2);
});

test("cliente.json que não é JSON não derruba: registra e vale tudo padrão", () => {
  const erros = [];
  const c = lerCliente(pastaCom("{ quebrado"), { registrar: (_, e) => erros.push(e) });
  assert.equal(c.prefixoUnits, "brain-");
  assert.equal(erros.length, 1);
});

test("com o registrarErro de verdade, cliente inválido grava no log do mês e não lança", () => {
  const raiz = pastaCom({ canalMotor: "dev" });
  assert.equal(lerCliente(raiz).canalMotor, "estavel");
  assert.equal(lerErros(raiz, { origem: "agente" }).filter((e) => e.tipo === "cliente-invalido").length, 1);
});
