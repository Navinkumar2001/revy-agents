import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conferir, decidir, ehRodar, registroEmMemoria } from "../aprovacao/aprovacao.mjs";
import { EXECUCOES_COM_SIM } from "../aprovacao/rotinas.mjs";
import { RECUSA, aprovadasDoScript, contarScript, executar, liberarScript, ponteDaPessoa, revogarScript, simDoScript } from "./scripts-execucao.mjs";
import { estadoDosScripts, registrarAprovacao } from "./scripts.mjs";
import { usarUso, usoEmMemoria } from "../operacao/uso.mjs";

function raizCom(decl, codigo) {
  const raiz = mkdtempSync(join(tmpdir(), "raiz-"));
  mkdirSync(join(raiz, "Skills", "demo", "scripts"), { recursive: true });
  writeFileSync(join(raiz, "Skills", "demo", "SKILL.md"), `---\nname: demo\nscripts: ${JSON.stringify(decl)}\n---\n`);
  writeFileSync(join(raiz, "Skills", "demo", "scripts", "a.mjs"), `const { entrada, ponte, responder } = await import(process.argv[2]);\n${codigo}\n`);
  return raiz;
}
const n1 = [{ acao: "a", nivel: 1 }];
const n2 = [{ acao: "a", nivel: 2, tools: ["timesheet__horas", "timesheet__lancar_horas"] }];
const n3 = [{ acao: "a", nivel: 3 }];

test("executar: devolve o JSON e registra o uso como leitura", async () => {
  const raiz = raizCom(n1, "const e = await entrada(); responder({ dobro: e.x * 2 });");
  const uso = usoEmMemoria(); usarUso(raiz, uso);
  const t = await executar(raiz, { pessoa: "ana", skill: "demo", acao: "a", entrada: { x: 3 } });
  assert.deepEqual(JSON.parse(t), { dobro: 6 });
  const [l] = await uso.daPessoa("ana");
  assert.deepEqual([l.alvo, l.tipo, l.modo, l.resultado], ["demo/a", "script", "leitura", "ok"]);
});

test("executar: erro do script e skill inexistente viram texto e uso", async () => {
  const raiz = raizCom(n1, "throw new Error('boom');");
  const uso = usoEmMemoria(); usarUso(raiz, uso);
  assert.match(await executar(raiz, { pessoa: "ana", skill: "demo", acao: "a", entrada: {} }), /^Erro no script: /);
  assert.match(await executar(raiz, { pessoa: "ana", skill: "nada", acao: "a", entrada: {} }), /Skill inexistente/);
  assert.deepEqual((await uso.daPessoa("ana")).map((l) => l.resultado).reverse(), ["erro", "barrado"]);
});

test("executar: saída grande é cortada", async () => {
  const raiz = raizCom(n1, "responder({ t: 'x'.repeat(50000) });");
  usarUso(raiz, usoEmMemoria());
  const t = await executar(raiz, { pessoa: "ana", skill: "demo", acao: "a", entrada: {} });
  assert.ok(t.length < 20_100 && /cortado/.test(t));
});

test("nível 2: ponte injetada responde; tool recusada vira erro e uso barrado", async () => {
  const raiz = raizCom(n2, "await entrada(); const h = await ponte('timesheet__horas', {}); responder({ h });");
  const uso = usoEmMemoria(); usarUso(raiz, uso);
  const ok = await executar(raiz, { pessoa: "ana", skill: "demo", acao: "a", entrada: {}, ponte: async () => [1, 2] });
  assert.deepEqual(JSON.parse(ok), { h: [1, 2] });
  const raiz2 = raizCom(n2, "await entrada(); await ponte('timesheet__lancar_horas', {}); responder({});");
  usarUso(raiz2, uso);
  const bloqueado = ponteDaPessoa(raiz2, "ana", { pessoas: { ana: { timesheet: {} } }, clienteTimesheet: async () => assert.fail("não deveria chamar") });
  assert.match(await executar(raiz2, { pessoa: "ana", skill: "demo", acao: "a", entrada: {}, ponte: bloqueado }), /Erro no script/);
  assert.equal((await uso.daPessoa("ana"))[0].resultado, "barrado");
});

test("ponte: só leitura, só quem pode, só o listado", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "raiz-"));
  const chamadas = [];
  const clienteTimesheet = async (metodo, p) => { chamadas.push(p.name); return { content: [{ type: "text", text: '{"horas":8}' }] }; };
  const integracoes = { composio: { modo: "leitura", url: "${U}", headers: {}, tools: ["GMAIL_FETCH_EMAILS"] }, outra: { url: "${U}", tools: ["LISTAR", "ENVIAR"] } };
  const clienteIntegracao = (nome) => ({ executar: async (n) => { chamadas.push(`${nome}__${n}`); return { structuredContent: { ok: 1 } }; } });
  const pessoas = { ana: { timesheet: {} }, bia: { dono: true, timesheet: {} }, cris: {} };
  const ponte = (p) => ponteDaPessoa(raiz, p, { pessoas, integracoes, clienteTimesheet, clienteIntegracao });
  assert.deepEqual(await ponte("ana")("timesheet__horas", { mes: "2026-10" }), { horas: 8 });
  for (const [p, tool] of [["ana", "timesheet__lancar_horas"], ["ana", "timesheet__apagar"], ["cris", "timesheet__horas"], ["ana", "composio__GMAIL_FETCH_EMAILS"], ["bia", "composio__GMAIL_SEND_EMAIL"], ["bia", "naoexiste__x"], ["bia", "semseparador"], ["bia", "outra__ENVIAR"]]) {
    await assert.rejects(ponte(p)(tool, {}), new RegExp(RECUSA), `${p} ${tool}`);
  }
  assert.deepEqual(await ponte("bia")("composio__GMAIL_FETCH_EMAILS", {}), { ok: 1 });
  assert.deepEqual(chamadas, ["horas", "composio__GMAIL_FETCH_EMAILS"]);
});

test("ponte: sem URL ou token do timesheet no ambiente falha claro", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "raiz-"));
  await assert.rejects(ponteDaPessoa(raiz, "ana", { env: {}, pessoas: { ana: { timesheet: {} } } })("timesheet__horas", {}), /faltam TS_MCP_URL/);
});

const aprovacoes = [{ por: "vanusa", papel: "dono", quando: "2026-10-23T12:00:00.000Z" }, { por: "gustavo", papel: "dono+desenvolvedor", quando: "2026-10-23T12:01:00.000Z" }];
const aprovar = (raiz) => registrarAprovacao(raiz, "demo", "a", { proposta: "p1", aprovacoes, agora: Date.parse("2026-10-23T12:01:00Z") });
const rodar = (raiz) => { usarUso(raiz, usoEmMemoria()); return executar(raiz, { pessoa: "gustavo", skill: "demo", acao: "a", entrada: {} }); };

test("nível 3: sem aprovação da versão atual não roda nem pede sim", async () => {
  const raiz = raizCom(n3, "responder({ ok: true });");
  assert.equal(simDoScript(raiz, "demo", "a", {}), null);
  assert.match(await rodar(raiz), /não foi aprovada/);
  aprovar(raiz);
  assert.match(await rodar(raiz), /"ok": true/);
  writeFileSync(join(raiz, "Skills", "demo", "scripts", "a.mjs"), "// editado fora da fila\n");
  assert.match(await rodar(raiz), /não foi aprovada/);
});

test("nível 3: mudar as chaves declaradas também derruba a aprovação", () => {
  const raiz = raizCom(n3, "responder({});");
  aprovar(raiz);
  assert.ok(simDoScript(raiz, "demo", "a", {}));
  writeFileSync(join(raiz, "Skills", "demo", "SKILL.md"), `---\nname: demo\nscripts: ${JSON.stringify([{ acao: "a", nivel: 3, chaves: ["RD_TOKEN"] }])}\n---\n`);
  assert.equal(simDoScript(raiz, "demo", "a", {}), null);
  assert.equal(estadoDosScripts(raiz, "demo")[0].aprovacao, null);
});

test("nível 3: revogar corta até nova aprovação; só dono revoga", async () => {
  const raiz = raizCom(n3, "responder({});");
  aprovar(raiz);
  assert.throws(() => revogarScript(raiz, "demo", "a", { por: "ana", ehDono: (p) => p === "gustavo" }), /só um dono/);
  revogarScript(raiz, "demo", "a", { por: "gustavo", ehDono: (p) => p === "gustavo", agora: Date.parse("2026-10-24T09:00:00Z") });
  assert.match(await rodar(raiz), /revogado por @gustavo em 2026-10-24/);
  assert.equal(simDoScript(raiz, "demo", "a", {}), null);
  aprovar(raiz);
  assert.equal(estadoDosScripts(raiz, "demo")[0].bloqueio, null);
});

test("estado dos scripts: quem aprovou, contagem e o que passa sozinho", () => {
  const raiz = raizCom(n3, "responder({});");
  aprovar(raiz);
  for (let i = 0; i < EXECUCOES_COM_SIM; i++) contarScript(raiz, "demo", "a");
  const [e] = estadoDosScripts(raiz, "demo");
  assert.equal(e.aprovadas, EXECUCOES_COM_SIM);
  assert.equal(e.passaSozinho, true);
  assert.deepEqual(e.aprovacao.por.map((a) => a.por), ["vanusa", "gustavo"]);
  assert.equal(e.aprovacao.proposta, "p1");
  assert.deepEqual(estadoDosScripts(raizCom(n1, ""), "demo"), [{ acao: "a", nivel: 1, tools: [], chaves: [] }]);
});

test("nível 3: pede sim até 5 execuções; liberação e versão do código", async () => {
  const raiz = raizCom(n3, "responder({});");
  const dono = { por: "gustavo", ehDono: (p) => p === "gustavo" };
  assert.throws(() => liberarScript(raiz, "demo", "a", dono), /não foi aprovada/);
  aprovar(raiz);
  assert.deepEqual(simDoScript(raiz, "demo", "a", { x: 1 }).detalhes.at(-1), ["Chaves", "nenhuma"]);
  assert.equal(simDoScript(raiz, "demo", "inexistente", {}), null);
  assert.throws(() => liberarScript(raiz, "demo", "a", dono), /faltam execuções aprovadas: 0 de 5/);
  for (let i = 0; i < EXECUCOES_COM_SIM - 1; i++) contarScript(raiz, "demo", "a");
  assert.ok(simDoScript(raiz, "demo", "a", {}));
  assert.throws(() => liberarScript(raiz, "demo", "a", { ...dono, por: "ana" }), /só um dono/);
  contarScript(raiz, "demo", "a");
  assert.equal(simDoScript(raiz, "demo", "a", {}), null); // depois de 5, passa sozinho (igual às rotinas)
  liberarScript(raiz, "demo", "a", dono);
  writeFileSync(join(raiz, "Skills", "demo", "scripts", "a.mjs"), "// outro código\n");
  assert.equal(simDoScript(raiz, "demo", "a", {}), null); // versão nova sem aprovação: barrada, sem cartão
  aprovar(raiz);
  assert.ok(simDoScript(raiz, "demo", "a", {}));
  assert.equal(aprovadasDoScript(raiz, "demo", "a"), 0);
  // níveis 1 e 2 nunca pedem sim
  assert.equal(simDoScript(raizCom(n1, ""), "demo", "a", {}), null);
  assert.equal(simDoScript(raizCom(n2, ""), "demo", "a", {}), null);
});

test("gancho: brain_<pessoa>__rodar de nível 3 vira pedido, passa uma vez após o sim; sem sim passa direto", async () => {
  assert.ok(ehRodar("brain_ana__rodar") && ehRodar("brain__rodar") && !ehRodar("brain_ana__ler"));
  const raiz = raizCom(n3, "responder({});");
  aprovar(raiz);
  const reg = registroEmMemoria();
  const chamada = { agente: "ana", chave: "k", sessao: "s", toolName: "brain_ana__rodar", params: { skill: "demo", acao: "a", entrada: {} }, sim: simDoScript(raiz, "demo", "a", {}) };
  const a = await conferir(reg, chamada, 1000);
  assert.equal(a.passa, false);
  assert.equal(a.aprovacao.titulo, "Ensaiar o script demo/a (primeira vez: não muda nada)");
  await decidir(reg, { id: a.aprovacao.id, agente: "ana", decisao: "aceitar" }, 1001);
  const b = await conferir(reg, chamada, 1002);
  assert.equal(b.passa, true);
  assert.equal((await conferir(reg, chamada, 1003)).passa, false);
  assert.equal((await conferir(reg, { ...chamada, sim: null }, 1004)).passa, true);
});
