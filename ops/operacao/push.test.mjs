import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { PRESENCA_MS, avisoDaProposta, avisoDaPropostaPara, chavesVapid, criarPush, validarInscricao } from "./push.mjs";
import { arquivoConexao } from "../comum/caminhos.mjs";

const inscricao = (n = 1) => ({ endpoint: `https://push.exemplo.invalid/${n}`, keys: { p256dh: "BHx", auth: "aa" } });

function raiz(cliente, pessoas) {
  const r = mkdtempSync(join(tmpdir(), "push-fila-"));
  mkdirSync(join(r, "config"), { recursive: true });
  writeFileSync(join(r, "config", "cliente.json"), JSON.stringify(cliente));
  writeFileSync(join(r, "config", "pessoas.json"), JSON.stringify(Object.fromEntries(pessoas.map((p) => [p, {}]))));
  return r;
}

test("chaves VAPID: geradas uma vez e guardadas", () => {
  const raiz = mkdtempSync(join(tmpdir(), "push-"));
  const a = chavesVapid(raiz), b = chavesVapid(raiz);
  assert.equal(a.publicKey, b.publicKey);
  assert.ok(JSON.parse(readFileSync(arquivoConexao(raiz, "vapid"), "utf8")).privateKey);
});

test("inscrição só com https e chaves de tamanho certo", () => {
  assert.deepEqual(validarInscricao({ ...inscricao(), extra: 1 }), inscricao());
  for (const ruim of [{}, { endpoint: "http://x/1", keys: { p256dh: "a", auth: "b" } }, { endpoint: "https://x/1", keys: {} }, { endpoint: "https://x/1", keys: { p256dh: "a".repeat(300), auth: "b" } }]) {
    assert.throws(() => validarInscricao(ruim), /Inscrição de push inválida/);
  }
});

test("avisar: o aparelho com o painel visível não recebe, os outros sim; apaga a inscrição que morreu", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = mkdtempSync(join(tmpdir(), "push-"));
  const enviados = [];
  const push = criarPush({ raiz, abrirBanco: async () => banco, env: {}, enviar: async (i, corpo, o) => {
    if (i.endpoint.endsWith("/2")) throw Object.assign(new Error("sumiu"), { statusCode: 410 });
    enviados.push([i.endpoint, JSON.parse(corpo).titulo, o.vapidDetails.subject]);
  } });
  await push.inscrever("gustavo", inscricao(1));
  await push.inscrever("gustavo", inscricao(2));
  await push.inscrever("vanusa", inscricao(3));
  const agora = 10_000_000;
  await push.inscrever("gustavo", inscricao(4));
  // o celular (4) está com o painel na tela; o PC (1) não. Ping sem endpoint ou de outra pessoa não conta.
  await push.marcarPresenca("gustavo", inscricao(4).endpoint, agora);
  await push.marcarPresenca("gustavo", undefined, agora);
  await push.marcarPresenca("vanusa", inscricao(1).endpoint, agora);
  assert.equal(await push.avisar("gustavo", { titulo: "oi" }, { agora: agora + 1000 }), 1);
  assert.deepEqual(enviados, [["https://push.exemplo.invalid/1", "oi", "mailto:brain@localhost.invalid"]]);
  enviados.length = 0;
  assert.equal(await push.avisar("gustavo", { titulo: "oi" }, { agora: agora + PRESENCA_MS + 1 }), 2);
  assert.deepEqual(enviados.map((e) => e[0]).sort(), ["https://push.exemplo.invalid/1", "https://push.exemplo.invalid/4"]);
  assert.deepEqual((await banco.consultar("select endpoint from push_inscricoes order by endpoint")).rows.map((r) => r.endpoint), ["https://push.exemplo.invalid/1", "https://push.exemplo.invalid/3", "https://push.exemplo.invalid/4"]);
});

test("esquecer: tira os aparelhos da pessoa, e só os dela", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const push = criarPush({ raiz: mkdtempSync(join(tmpdir(), "push-")), abrirBanco: async () => banco, env: {}, enviar: async () => {} });
  await push.inscrever("ana", inscricao(1)); await push.inscrever("ana", inscricao(2)); await push.inscrever("bia", inscricao(3));
  await push.esquecer("ana");
  assert.equal(await push.avisar("ana", { titulo: "x" }), 0);
  assert.equal(await push.avisar("bia", { titulo: "x" }), 1);
});

test("aviso de proposta: título curto, corpo que diz o que é, toque abre a fila", () => {
  const skill = avisoDaProposta({ id: "a", tipo: "skill", pessoa: "ana", nome: "relatorio-cliente", quando: "Toda sexta, relatório do cliente." });
  assert.deepEqual(skill, { titulo: "Skill nova: relatorio-cliente", corpo: "@ana · Toda sexta, relatório do cliente.", url: "/mapa?fila", tag: "proposta-a" });
  assert.equal(avisoDaProposta({ id: "b", tipo: "edicao", pessoa: "gustavo", caminho: "Skills/anotar/SKILL.md" }).titulo, "Edição na skill anotar");
  const linha = avisoDaProposta({ id: "c", pessoa: "bia", caminho: "Spaces/acme/MEMORY.md", linha: "- 2026-10-21: Silva só aceita reunião de manhã (via @bia)" });
  assert.deepEqual([linha.titulo, linha.corpo], ["Anotar na pasta de acme", "@bia: Silva só aceita reunião de manhã"]);
  assert.ok(avisoDaProposta({ id: "d", tipo: "skill", pessoa: "ana", nome: "x".repeat(80) }).titulo.length <= 45);
  assert.equal(avisoDaProposta({ id: "e", tipo: "desconhecido", pessoa: "ana" }).titulo, "Proposta de @ana");
});

test("aviso de proposta: sem abrir, igual ao de hoje; com abrir, ?fila=<id> e Ver mais", () => {
  const p = { id: "p 1", tipo: "linha", pessoa: "ana", caminho: "MEMORY.md", linha: "- 2026-12-04: a reunião passou para as 10h (via @ana)" };
  const hoje = avisoDaProposta(p);
  assert.equal(hoje.url, "/mapa?fila");
  assert.equal("verMais" in hoje, false);
  assert.deepEqual(avisoDaProposta(p, { abrir: true }), { ...hoje, url: "/mapa?fila=p%201", verMais: true });
});

test("avisoDaPropostaPara segue o predicado da fila de várias pessoas", () => {
  const p = { id: "p1", tipo: "linha", pessoa: "ana", caminho: "MEMORY.md", linha: "- 2026-12-04: x (via @ana)" };
  assert.deepEqual(avisoDaPropostaPara(raiz({ modulos: {} }, ["gustavo", "ana"]), p), avisoDaProposta(p));
  assert.deepEqual(avisoDaPropostaPara(raiz({ modulos: { fila: true } }, ["gustavo"]), p), avisoDaProposta(p));
  assert.equal(avisoDaPropostaPara(raiz({ modulos: { fila: true } }, ["gustavo", "ana"]), p).url, "/mapa?fila=p1");
});

const PL = { id: "x", tipo: "linha", pessoa: "bia", caminho: "Projects/alfa/MEMORY.md", linha: "- 2026-12-04 [prazo · até 2026-12-20]: Entregar a planta (via @bia)" };
test("aviso de linha sem a memória: igual ao de hoje", () => {
  assert.equal(avisoDaProposta(PL).titulo, "Anotar em MEMORY.md"); // fixa
  assert.deepEqual(avisoDaProposta(PL, { fatos: false }), avisoDaProposta(PL));
});

test("aviso de linha com a memória: tipo, projeto, prazo e quem", () => {
  const a = avisoDaProposta(PL, { fatos: true });
  assert.equal(a.titulo, "Prazo no projeto alfa");
  assert.equal(a.corpo, "Entregar a planta\n• Prazo: 20/12/2026\n• De: @bia");
  assert.equal(avisoDaProposta({ ...PL, tipo: "edicao" }, { fatos: true }).titulo, "Edição no projeto alfa");
});

test("avisoDaPropostaPara segue memoriaProjetos a cada chamada e mantém o abrir da fila multipessoa", () => {
  const sem = avisoDaProposta(PL);
  assert.deepEqual(avisoDaPropostaPara(raiz({ modulos: {} }, ["dono", "ana"]), PL), sem);
  assert.equal(avisoDaPropostaPara(raiz({ modulos: { memoriaProjetos: true } }, ["dono"]), PL).titulo, "Prazo no projeto alfa");
  const as = avisoDaPropostaPara(raiz({ modulos: { fila: true, memoriaProjetos: true } }, ["dono", "ana"]), PL);
  assert.equal(as.titulo, "Prazo no projeto alfa");
  assert.equal(as.url, "/mapa?fila=x");
  assert.equal(as.verMais, true);
});

test("avisoDaProposta: rotina e script mostram o risco", () => {
  const um = avisoDaProposta({ id: "r", tipo: "cron", pessoa: "ana", riscos: ["Manda e-mail sozinha."] });
  assert.match(um.corpo, /Risco: Manda e-mail sozinha/);
  const varios = avisoDaProposta({ id: "s", tipo: "script", pessoa: "ana", caminho: "Skills/x/scripts/y.mjs", resumo: "Soma horas.", riscos: ["a", "b", "c"] });
  assert.match(varios.corpo, /Soma horas\. 3 riscos: a/);
  assert.equal(avisoDaProposta({ id: "t", tipo: "cron", pessoa: "ana" }).corpo, "@ana propôs uma rotina. Toque para revisar.");
});

test("avisos para o app de desktop: guarda o que saiu, devolve só os novos e recentes, da pessoa", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = mkdtempSync(join(tmpdir(), "push-"));
  const push = criarPush({ raiz, abrirBanco: async () => banco, env: {}, enviar: async () => {} });
  const agora = 50_000_000_000;
  // Primeira busca do app: só o ponto de partida, sem despejar nada.
  assert.deepEqual(await push.avisosDesde("ana", undefined, { agora }), { ultimo: "0", avisos: [] });
  // Sai sem nenhum aparelho inscrito e fica guardado do mesmo jeito.
  assert.equal(await push.avisar("ana", { titulo: "Velho", corpo: "x", url: "/conversa", tag: "a" }, { agora: agora - 2 * 3600_000 }), 0);
  await push.avisar("ana", { titulo: "Resposta pronta", corpo: "O agente respondeu.", url: "/conversa?abrir=c1", tag: "r-c1" }, { agora });
  await push.avisar("bia", { titulo: "De outra pessoa" }, { agora });
  const { ultimo, avisos } = await push.avisosDesde("ana", "0", { agora: agora + 1000 });
  assert.deepEqual(avisos.map((a) => [a.titulo, a.corpo, a.url, a.tag]), [["Resposta pronta", "O agente respondeu.", "/conversa?abrir=c1", "r-c1"]]);
  assert.equal(ultimo, avisos[0].id);
  assert.deepEqual(await push.avisosDesde("ana", ultimo, { agora: agora + 2000 }), { ultimo, avisos: [] });
  // Ponto que não é número ou à frente do banco: recomeça do último, sem avisos.
  assert.deepEqual(await push.avisosDesde("ana", "1; drop table push_avisos", { agora }), { ultimo, avisos: [] });
  assert.deepEqual(await push.avisosDesde("ana", "999999", { agora }), { ultimo, avisos: [] });
  // Mais de 7 dias some na próxima gravação.
  await push.avisar("ana", { titulo: "Bem depois" }, { agora: agora + 8 * 24 * 3600_000 });
  assert.deepEqual((await banco.consultar("select aviso->>'titulo' as t from push_avisos where pessoa = 'ana' order by id")).rows.map((r) => r.t), ["Bem depois"]);
});
