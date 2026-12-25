// O passo a passo de uma resposta na tela Monitor: nome da lista fechada, começo, duração e se deu certo. O conteúdo nunca sai.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registrarPasso } from "../agente/passos.mjs";
import { passosDoTurno } from "./passos-do-turno.mjs";

const T = Date.parse("2026-12-21T10:00:00Z");
const pasta = (t) => { const p = mkdtempSync(join(tmpdir(), "passos-do-turno-")); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); return p; };
const gravar = (estado, sessao, eventos) => { for (const [ms, e] of eventos) registrarPasso(estado, sessao, e, { agora: T + ms, segredos: [] }); };
const modelo = (id, desde, ms) => ({ tipo: "modelo", fase: "fim", id, desde: T + desde, ms, saida: 90 });
const passo = (id, rotulo, desde, ms, extra = {}) => [[desde, { tipo: "passo", fase: "inicio", id, tool: "x", rotulo, detalhe: "SEGREDO do pedido", ...(extra.skill && { skill: extra.skill }) }], [desde + ms, { tipo: "passo", fase: "fim", id, tool: "x", rotulo, desde: T + desde, ms, ok: true, saida: "SEGREDO da saída", ...extra }]];
const turno = (sessao, extra = {}) => ({ sessao, quando: new Date(T).toISOString(), duracao: 20_000, ...extra });

test("modelo e ferramentas na ordem em que começaram; só nome, começo, duração e ok", (t) => {
  const estado = pasta(t);
  gravar(estado, "s1", [[0, { tipo: "inicio" }], [0, { tipo: "pensamento", texto: "SEGREDO pensado" }], [5700, modelo("m1", 0, 5700)], ...passo("a", "Editando arquivos", 5700, 400), [6200, { tipo: "texto", texto: "SEGREDO dito" }], ...passo("b", "Lendo arquivos", 6300, 100, { ok: false }), [9000, modelo("m2", 6500, 2500)], [9000, { tipo: "fim" }]]);
  const r = passosDoTurno(estado, turno("s1"));
  assert.deepEqual(r, [
    { nome: "Pensando", tipo: "modelo", desde: 0, ms: 5700, ok: true },
    { nome: "Editando arquivos", tipo: "ferramenta", desde: 5700, ms: 400, ok: true },
    { nome: "Lendo arquivos", tipo: "ferramenta", desde: 6300, ms: 100, ok: false },
    { nome: "Pensando", tipo: "modelo", desde: 6500, ms: 2500, ok: true },
  ]);
  assert.doesNotMatch(JSON.stringify(r), /SEGREDO/);
});

test("o erro do passo que falhou só vai com `comErro`: o fim da saída, mascarado, até 300 caracteres", (t) => {
  const estado = pasta(t), longa = `${"começo ".repeat(200)}ghp_${"a1B2".repeat(9)}\nCannot find module 'x'`;
  gravar(estado, "s1", [[0, { tipo: "inicio" }], ...passo("a", "Rodando um comando", 10, 20, { ok: false, saida: longa }), ...passo("b", "Lendo arquivos", 40, 20), [90, { tipo: "fim" }]]);
  assert.deepEqual(passosDoTurno(estado, turno("s1")).map((p) => "erro" in p), [false, false]);
  const [a, b] = passosDoTurno(estado, turno("s1"), { comErro: true });
  assert.match(a.erro, /Cannot find module 'x'$/);
  assert.ok(a.erro.length <= 300, String(a.erro.length));
  assert.doesNotMatch(a.erro, /ghp_a1/);
  assert.equal("erro" in b, false);
});

test("nome fora da lista fechada não sai: agente chamado, skill e rótulo solto viram o nome da lista", (t) => {
  const estado = pasta(t);
  gravar(estado, "s1", [[0, { tipo: "inicio" }], ...passo("a", "Perguntei ao Jurídico", 1, 2), ...passo("b", "Não consegui perguntar ao Zé", 4, 2), ...passo("c", "Usando MINHA_TOOL", 7, 2), ...passo("d", "Lendo arquivos", 10, 2, { skill: "folha-da-fulana" }), [90, { tipo: "fim" }]]);
  assert.deepEqual(passosDoTurno(estado, turno("s1")).map((p) => p.nome), ["Perguntando a um agente", "Perguntando a um agente", "Trabalhando", "Seguindo um procedimento"]);
});

test("a chamada que esperou o sim não é falha; o envelope tool_call não aparece duas vezes", (t) => {
  const estado = pasta(t);
  gravar(estado, "s1", [[0, { tipo: "inicio" }],
    [1, { tipo: "passo", fase: "inicio", id: "env", tool: "tool_call", rotulo: "Mandando o e-mail" }], [2, { tipo: "passo", fase: "inicio", id: "a", tool: "gmail_send", rotulo: "Mandando o e-mail" }],
    [9, { tipo: "passo", fase: "fim", id: "a", tool: "gmail_send", rotulo: "Mandando o e-mail", desde: T + 2, ms: 7, ok: false, sim: "a1b2c3d4e5f60718", saida: "espere" }], [10, { tipo: "passo", fase: "fim", id: "env", tool: "tool_call", rotulo: "Mandando o e-mail", desde: T + 1, ms: 9, ok: false }],
    [90, { tipo: "fim" }]]);
  assert.deepEqual(passosDoTurno(estado, turno("s1"), { comErro: true }), [{ nome: "Mandando o e-mail", tipo: "ferramenta", desde: 2, ms: 7, ok: true }]);
});

test("a resposta cortada no meio: o que estava aberto vai até o fim dela, sem ok", (t) => {
  const estado = pasta(t);
  gravar(estado, "s1", [[0, { tipo: "inicio" }], [3000, modelo("m1", 0, 3000)], [3000, { tipo: "passo", fase: "inicio", id: "a", tool: "x", rotulo: "Rodando um comando" }]]);
  assert.deepEqual(passosDoTurno(estado, turno("s1", { duracao: 120_000, resultado: "falhou" })), [
    { nome: "Pensando", tipo: "modelo", desde: 0, ms: 3000, ok: true },
    { nome: "Rodando um comando", tipo: "ferramenta", desde: 3000, ms: 117_000, ok: false },
  ]);
  gravar(estado, "s2", [[0, { tipo: "inicio" }], [5, { tipo: "modelo", fase: "inicio", id: "m1", desde: T + 5 }]]);
  assert.deepEqual(passosDoTurno(estado, turno("s2", { duracao: 1005, resultado: "falhou" })), [{ nome: "Pensando", tipo: "modelo", desde: 5, ms: 1000, ok: false }]);
  assert.equal(passosDoTurno(estado, turno("s2", { duracao: 1005, resultado: "parado" }))[0].ok, true, "a pessoa parou: não é erro");
});

test("acha a resposta certa na conversa; sem ela no arquivo, ou sem arquivo, null", (t) => {
  const estado = pasta(t), H = 3_600_000;
  gravar(estado, "s1", [[0, { tipo: "inicio" }], ...passo("a", "Lendo arquivos", 1, 2), [9000, { tipo: "fim" }], [H, { tipo: "inicio" }], ...passo("b", "Editando arquivos", H + 1, 2), [H + 9000, { tipo: "fim" }]]);
  const nomes = (ms) => passosDoTurno(estado, turno("s1", { quando: new Date(T + ms).toISOString() }))?.map((p) => p.nome) ?? null;
  assert.deepEqual([nomes(-800), nomes(0), nomes(H + 300), nomes(5 * H)], [["Lendo arquivos"], ["Lendo arquivos"], ["Editando arquivos"], null]);
  assert.equal(passosDoTurno(estado, turno("nao-existe")), null);
  gravar(estado, "s3", [[0, { tipo: "inicio" }], [900, { tipo: "texto", texto: "oi" }], [1000, { tipo: "fim" }]]);
  assert.deepEqual(passosDoTurno(estado, turno("s3")), [], "a resposta está lá, só não teve passo");
});
