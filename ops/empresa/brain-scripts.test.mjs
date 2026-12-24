import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { aprovar, pendentes, proporScript, recusar, rascunho, usarFila } from "./brain.mjs";
import { filaEmMemoria } from "./fila.mjs";
import { rodarCasos, estadoDosScripts } from "../skills/scripts.mjs";
import { relativo } from "../comum/caminhos.mjs";

const MD = "---\nname: calc\ndescription: contas\n---\n\nCorpo da skill.\n";
const CODIGO = 'const { entrada, responder } = await import(process.argv[2]);\nconst e = await entrada();\nresponder({ dobro: e.n * 2 });\n';
const CODIGO3 = 'const { entrada, ensaio, responder } = await import(process.argv[2]);\nconst e = await entrada();\nif (await ensaio()) responder({ faria: "dobrar" });\nelse responder({ dobro: e.n * 2 });\n';
const CASOS = [{ nome: "dobra", entrada: { n: 2 }, saida: { dobro: 4 } }];
const aprova = async () => JSON.stringify({ recomendacao: "aprovar", parecer: "sem achados" });
const passa = async () => ({ ok: true });

function raiz(pessoas = { ana: { dono: true }, bia: {}, dev: { desenvolvedor: true }, dd: { dono: true, desenvolvedor: true } }) {
  const r = mkdtempSync(join(tmpdir(), "brain-script-"));
  for (const [c, t] of Object.entries({ "Skills/calc/SKILL.md": MD, [relativo.pessoas]: JSON.stringify(pessoas) })) {
    mkdirSync(dirname(join(r, c)), { recursive: true });
    writeFileSync(join(r, c), t);
  }
  usarFila(r, filaEmMemoria());
  return r;
}
const propor = (r, extra = {}) => proporScript(r, { pessoa: "bia", skill: "calc", acao: "dobrar", nivel: 1, codigo: CODIGO, casos: CASOS, chamarModelo: aprova, rodarTestes: passa, ...extra });

test("checagem que falha: erro diz a etapa e nada entra na fila", async () => {
  const r = raiz();
  await assert.rejects(propor(r, { codigo: 'fetch("http://x")' }), /etapa código.*fetch/);
  await assert.rejects(propor(r, { rodarTestes: async () => ({ ok: false, saida: "boom" }) }), /etapa testes.*boom/);
  await assert.rejects(propor(r, { chamarModelo: async () => JSON.stringify({ recomendacao: "não aprovar", parecer: "lê env" }) }), /etapa revisão.*lê env/);
  await assert.rejects(propor(r, { skill: "nada" }), /não existe/);
  assert.equal((await pendentes(r)).length, 0);
});

test("script com nome ou texto que a tela não mostra é recusado", async () => {
  const r = raiz();
  await assert.rejects(() => propor(r, { codigo: CODIGO.replace("await entrada()", "await entrada(), \u3164 = 1") }), /não mostra/);
  assert.deepEqual(await pendentes(r), []);
});

test("nível 1: o dono aprova e os arquivos e o frontmatter são gravados", async () => {
  const r = raiz();
  const p = await propor(r);
  assert.equal(p.tipo, "script");
  assert.match(rascunho(p, r), /dobrar/);
  const f = await aprovar(r, p.id, { por: "ana" });
  assert.equal(f.estado, "aprovada");
  assert.equal(readFileSync(join(r, "Skills/calc/scripts/dobrar.mjs"), "utf8"), CODIGO);
  assert.deepEqual(JSON.parse(readFileSync(join(r, "Skills/calc/scripts/dobrar.casos.json"), "utf8")), CASOS);
  assert.equal(readFileSync(join(r, "Skills/calc/SKILL.md"), "utf8"), MD.replace("description: contas\n", 'description: contas\nscripts: [{"acao":"dobrar","nivel":1}]\n'));
});

test("trocar um script existente mexe só na linha scripts:", async () => {
  const r = raiz();
  writeFileSync(join(r, "Skills/calc/SKILL.md"), MD.replace("---\n\n", 'scripts: [{"acao":"outro","nivel":1}]\n---\n\n'));
  const p = await propor(r);
  await aprovar(r, p.id, { por: "ana" });
  assert.match(readFileSync(join(r, "Skills/calc/SKILL.md"), "utf8"), /^---\nname: calc\ndescription: contas\nscripts: \[\{"acao":"outro","nivel":1\},\{"acao":"dobrar","nivel":1\}\]\n---\n\nCorpo da skill\.\n$/);
});

test("nível 3: dono e desenvolvedor, pessoas diferentes", async () => {
  const r = raiz();
  const p = await propor(r, { nivel: 3, codigo: CODIGO3, pessoa: "cai" });
  const a = await aprovar(r, p.id, { por: "ana" });
  assert.equal(a.estado, "pendente");
  assert.equal(a.aguardando, "desenvolvedor");
  assert.match(a.mensagem, /falta a aprovação do desenvolvedor/);
  assert.equal(a.aprovacoes[0].por, "ana");
  assert.equal(a.aprovacoes[0].papel, "dono");
  assert.deepEqual(a.mexidos, []);
  assert.equal(existsSync(join(r, "Skills/calc/scripts/dobrar.mjs")), false);
  await assert.rejects(aprovar(r, p.id, { por: "ana" }), /já aprovou/);
  await assert.rejects(aprovar(r, p.id, { por: "bia" }), /só é aprovado por um dono e por um desenvolvedor/);
  assert.equal((await pendentes(r)).length, 1);
  const f = await aprovar(r, p.id, { por: "dev" });
  assert.equal(f.estado, "aprovada");
  assert.equal(f.aprovacoes.length, 2);
  assert.equal(existsSync(join(r, "Skills/calc/scripts/dobrar.mjs")), true);
  assert.ok(f.mexidos.includes(relativo.scriptsSim));
  const [e] = estadoDosScripts(r, "calc");
  assert.deepEqual(e.aprovacao.por.map((a) => a.por), ["ana", "dev"]);
  assert.equal(e.aprovacao.proposta, p.id);
  assert.equal(e.bloqueio, null);
});

test("nível 3: as chaves vão na declaração, no rascunho e na versão aprovada", async () => {
  const r = raiz();
  const p = await propor(r, { nivel: 3, codigo: CODIGO3, pessoa: "cai", chaves: ["RD_TOKEN"] });
  assert.match(rascunho(p, r), /Chaves do .env que recebe: RD_TOKEN/);
  await aprovar(r, p.id, { por: "ana" });
  await aprovar(r, p.id, { por: "dev" });
  assert.match(readFileSync(join(r, "Skills/calc/SKILL.md"), "utf8"), /"chaves":\["RD_TOKEN"\]/);
  assert.deepEqual(estadoDosScripts(r, "calc")[0].aprovacao.chaves, ["RD_TOKEN"]);
  await assert.rejects(propor(r, { nivel: 2, chaves: ["RD_TOKEN"] }), /só o nível 3 recebe chaves/);
});

test("nível 3: quem é dono e desenvolvedor não conta duas vezes", async () => {
  const r = raiz();
  const p = await propor(r, { nivel: 3, codigo: CODIGO3, pessoa: "cai" });
  const a = await aprovar(r, p.id, { por: "dd" });
  assert.equal(a.estado, "pendente");
  assert.equal(a.aguardando, "dono ou desenvolvedor");
  await assert.rejects(aprovar(r, p.id, { por: "dd" }), /já aprovou/);
  assert.equal((await aprovar(r, p.id, { por: "dev" })).estado, "aprovada");
});

test("recusar tira o script da fila sem gravar", async () => {
  const r = raiz();
  const p = await propor(r);
  assert.equal((await recusar(r, p.id, { por: "ana", motivo: "não" })).estado, "recusada");
  assert.equal(existsSync(join(r, "Skills/calc/scripts")), false);
});

test("rodarCasos roda os casos de verdade no isolamento do nível", async () => {
  const r = raiz();
  assert.deepEqual(await rodarCasos(r, { skill: "calc", acao: "dobrar", nivel: 1, codigo: CODIGO, casos: CASOS, tempoMs: 20_000 }), { ok: true, saida: "" });
  const ruim = [{ nome: "dobra", entrada: { n: 2 }, saida: { dobro: 5 } }];
  const f = await rodarCasos(r, { skill: "calc", acao: "dobrar", nivel: 1, codigo: CODIGO, casos: ruim, tempoMs: 20_000 });
  assert.equal(f.ok, false);
  assert.match(f.saida, /dobra/);
});

test("casos inválidos ou grandes demais são recusados antes da checagem", async () => {
  const r = raiz();
  await assert.rejects(propor(r, { casos: [] }), /casos/);
  await assert.rejects(propor(r, { casos: [{ nome: "x", entrada: {} }] }), /saida ou erro/);
  await assert.rejects(propor(r, { casos: "não é json" }), /JSON/);
  await assert.rejects(propor(r, { casos: [{ nome: "x", entrada: {}, saida: "a".repeat(33000) }] }), /longo demais/);
  assert.equal((await propor(r, { casos: JSON.stringify(CASOS) })).casos.length, 1);
});

test("nível 3: script que não trata ensaio volta na etapa código", async () => {
  const r = raiz();
  await assert.rejects(propor(r, { nivel: 3, pessoa: "cai" }), /etapa código.*ensaio/);
});
