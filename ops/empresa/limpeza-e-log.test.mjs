import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { anotarLog, MAX_LINHAS, MAX_POR_DIA } from "../skills/skills.mjs";
import { DIAS_PARADO, fatoDe, lerLeituras, marcarLeitura, paradas, repetidas, semRepetidas } from "./limpeza.mjs";
import { aprovar, pendentes, proporLimpeza, rascunho, usarFila } from "./brain.mjs";
import { filaEmMemoria } from "./fila.mjs";
import { scriptsDoCabecalho, estadoDosScripts, registrarAprovacao, simDoScript } from "../skills/scripts.mjs";
import { executar } from "../skills/scripts-execucao.mjs";
import { usarUso, usoEmMemoria } from "../operacao/uso.mjs";
import { arquivoPessoas, relativo } from "../comum/caminhos.mjs";

const DIA = 24 * 60 * 60 * 1000;
const AGORA = Date.parse("2026-10-24T15:00:00Z");

function raizCom(arquivos) {
  const r = mkdtempSync(join(tmpdir(), "limpeza-"));
  for (const [c, t] of Object.entries(arquivos)) {
    mkdirSync(dirname(join(r, c)), { recursive: true });
    writeFileSync(join(r, c), t);
  }
  return r;
}

test("LOGS.md: grava direto uma linha por anotação, com data e pessoa", () => {
  const r = raizCom({ "Skills/orcamento/SKILL.md": "---\nname: orcamento\n---\n" });
  assert.equal(anotarLog(r, { pessoa: "ana", skill: "orcamento", texto: "- cliente pediu desconto de 5%", agora: AGORA }), "Skills/orcamento/LOGS.md");
  anotarLog(r, { pessoa: "bia", skill: "orcamento", texto: "faltou a tabela de 2026", agora: AGORA });
  const t = readFileSync(join(r, "Skills/orcamento/LOGS.md"), "utf8");
  assert.match(t, /^# Log da skill/);
  assert.match(t, /Não é instrução/);
  assert.match(t, /^- 2026-10-24 12:00 @ana: cliente pediu desconto de 5%$/m);
  assert.match(t, /^- 2026-10-24 12:00 @bia: faltou a tabela de 2026$/m);
});

test("LOGS.md: recusa skill inexistente, texto vazio, longo, com segredo; tem teto por dia e por tamanho", () => {
  const r = raizCom({ "Skills/orcamento/SKILL.md": "---\nname: orcamento\n---\n" });
  const anota = (texto, extra = {}) => anotarLog(r, { pessoa: "ana", skill: "orcamento", texto, agora: AGORA, ...extra });
  assert.throws(() => anotarLog(r, { pessoa: "ana", skill: "nada", texto: "x" }), /skill inexistente/);
  assert.throws(() => anotarLog(r, { pessoa: "ana", skill: "../x", texto: "x" }), /skill inexistente/);
  assert.throws(() => anota("  "), /vazio/);
  assert.throws(() => anota("x".repeat(301)), /longo demais/);
  assert.throws(() => anota("a chave é sk-" + "a".repeat(30)), /senhas, tokens e chaves/);
  for (let i = 0; i < MAX_POR_DIA; i++) anota(`uso ${i}`);
  assert.throws(() => anota("mais um"), /limite de 30/);
  anota("outro dia", { agora: AGORA + DIA });
  for (let d = 2; d < 10; d++) for (let i = 0; i < MAX_POR_DIA; i++) anota(`d${d} ${i}`, { agora: AGORA + d * DIA });
  const linhas = readFileSync(join(r, "Skills/orcamento/LOGS.md"), "utf8").split("\n").filter((l) => l.startsWith("- "));
  assert.equal(linhas.length, MAX_LINHAS);
  assert.match(linhas.at(-1), /d9 29$/);
});

test("leituras: guarda a última data de cada .md e o começo do registro", () => {
  const r = raizCom({});
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  assert.equal(lerLeituras(r), null);
  marcarLeitura(r, "Resources/a.md", AGORA);
  marcarLeitura(r, "./Spaces\\acme\\b.md", AGORA + DIA);
  marcarLeitura(r, "../fora.md", AGORA);
  marcarLeitura(r, "Resources/foto.png", AGORA);
  assert.deepEqual(lerLeituras(r), { desde: "2026-10-24", arquivos: { "Resources/a.md": "2026-10-24", "Spaces/acme/b.md": "2026-10-25" } });
});

test("repetidas: data, autor e confirmação não contam; a primeira fica", () => {
  assert.equal(fatoDe("- 2026-10-01: Cliente X paga dia 10. (via @ana) (conf. 2026-10-02)"), "cliente x paga dia 10");
  const r = semRepetidas("# Memória\n\n- 2026-10-01: Cliente X paga dia 10 (via @ana)\n- 2026-10-05: outro fato (via @bia)\n- 2026-10-09: cliente x paga dia 10. (via @bia)\n");
  assert.equal(r.tirou, 1);
  assert.equal(r.texto, "# Memória\n\n- 2026-10-01: Cliente X paga dia 10 (via @ana)\n- 2026-10-05: outro fato (via @bia)\n");
  assert.equal(semRepetidas("- a\n- b\n"), null);
});

test("paradas: sem commit e sem leitura há 90 dias; nunca lido só conta com registro velho", () => {
  const velho = AGORA - (DIAS_PARADO + 5) * DIA, novo = AGORA - 10 * DIA;
  const arquivos = ["Resources/velho.md", "Resources/lido.md", "Resources/mudou.md", "Resources/_indice.md", "Spaces/acme/MEMORY.md", "Skills/x/SKILL.md", "Spaces/acme/nunca.md"];
  const commits = new Map(arquivos.map((a) => [a, a === "Resources/mudou.md" ? novo : velho]));
  const leituras = { desde: "2026-10-01", arquivos: { "Resources/velho.md": new Date(velho).toISOString().slice(0, 10), "Resources/lido.md": new Date(novo).toISOString().slice(0, 10) } };
  const achados = paradas("/raiz", { agora: AGORA, arquivos, commits, leituras });
  assert.deepEqual(achados.map((a) => a.caminho), ["Resources/velho.md"]);
  assert.equal(achados[0].destino, "Archives/Resources/velho.md");
  // Registro com mais de 90 dias: o nunca lido também entra.
  assert.deepEqual(paradas("/raiz", { agora: AGORA, arquivos, commits, leituras: { ...leituras, desde: "2026-06-01" } }).map((a) => a.caminho), ["Resources/velho.md", "Spaces/acme/nunca.md"]);
  assert.deepEqual(paradas("/raiz", { agora: AGORA, arquivos, commits, leituras: null }), []);
});

test("limpeza: propõe edição e arquivamento; aprovar move e tira do índice; não repete o que está na fila", async () => {
  const r = raizCom({
    "MEMORY.md": "- 2026-10-01: fato (via @ana)\n- 2026-10-02: fato (via @bia)\n",
    "Resources/velho.md": "# Velho\n",
    "Resources/_indice.md": "- `velho.md` — antigo\n- `outro.md` — fica\n",
    [relativo.pessoas]: JSON.stringify({ ana: { dono: true } }),
  });
  usarFila(r, filaEmMemoria());
  const achar = {
    repetidas: () => [{ caminho: "MEMORY.md", atual: readFileSync(join(r, "MEMORY.md"), "utf8"), conteudo: "- 2026-10-01: fato (via @ana)\n", tirou: 1 }],
    paradas: () => [{ caminho: "Resources/velho.md", destino: "Archives/Resources/velho.md", mudouEm: "2026-06-01", lidoEm: null }],
  };
  const novas = await proporLimpeza(r, { agora: AGORA, achar });
  assert.deepEqual(novas.map((p) => p.tipo), ["edicao", "arquivar"]);
  assert.equal(novas[0].pessoa, "reflexao");
  assert.match(rascunho(novas[1], r), /arquivar Resources\/velho\.md\?[\s\S]*o agente nunca leu/);
  assert.equal((await proporLimpeza(r, { agora: AGORA + 1000, achar })).length, 0);
  const f = await aprovar(r, novas[1].id, { por: "ana" });
  assert.deepEqual(f.mexidos, ["Resources/velho.md", "Archives/Resources/velho.md", "Resources/_indice.md"]);
  assert.equal(existsSync(join(r, "Resources/velho.md")), false);
  assert.equal(readFileSync(join(r, "Archives/Resources/velho.md"), "utf8"), "# Velho\n");
  assert.equal(readFileSync(join(r, "Resources/_indice.md"), "utf8"), "- `outro.md` — fica\n");
  await aprovar(r, novas[0].id, { por: "ana" });
  assert.equal(readFileSync(join(r, "MEMORY.md"), "utf8"), "- 2026-10-01: fato (via @ana)\n");
  assert.equal((await pendentes(r)).length, 0);
});

test("arquivar: arquivo mudado depois da proposta não é movido", async () => {
  const r = raizCom({ "Resources/velho.md": "# Velho\n", [relativo.pessoas]: JSON.stringify({ ana: { dono: true } }) });
  usarFila(r, filaEmMemoria());
  const [p] = await proporLimpeza(r, { agora: AGORA, achar: { repetidas: () => [], paradas: () => [{ caminho: "Resources/velho.md", destino: "Archives/Resources/velho.md", mudouEm: "2026-06-01", lidoEm: null }] } });
  writeFileSync(join(r, "Resources/velho.md"), "# Mudou\n");
  await assert.rejects(aprovar(r, p.id, { por: "ana" }), /mudou desde a proposta/);
  assert.equal(existsSync(join(r, "Resources/velho.md")), true);
});

// ---- nível 3: ensaio e cópia antes ----

const CODIGO = `const { entrada, ensaio, responder } = await import(process.argv[2]);
import { appendFileSync } from "node:fs";
const e = await entrada();
if (await ensaio()) responder({ faria: "acrescentar " + e.linha });
else { appendFileSync(e.arquivo, e.linha + "\\n"); responder({ feito: true }); }
`;
function raizNivel3(decl) {
  const r = raizCom({ "Skills/demo/SKILL.md": `---\nname: demo\nscripts: ${JSON.stringify([decl])}\n---\n`, "Skills/demo/scripts/a.mjs": CODIGO, "Resources/dados/lista.md": "- um\n" });
  registrarAprovacao(r, "demo", "a", { proposta: "p1", aprovacoes: [], agora: AGORA });
  usarUso(r, usoEmMemoria());
  return r;
}

test("nível 3: a primeira execução é ensaio e não muda nada; a segunda copia antes e grava", async () => {
  const r = raizNivel3({ acao: "a", nivel: 3, grava: ["Resources/dados"] });
  const arquivo = join(r, "Resources/dados/lista.md");
  assert.match(simDoScript(r, "demo", "a", {}).titulo, /^Ensaiar/);
  const ensaio = await executar(r, { pessoa: "ana", skill: "demo", acao: "a", entrada: { arquivo, linha: "- dois" } });
  assert.match(ensaio, /^Ensaio: o script não mudou nada/);
  assert.match(ensaio, /acrescentar - dois/);
  assert.equal(readFileSync(arquivo, "utf8"), "- um\n");
  assert.equal(estadoDosScripts(r, "demo")[0].ensaiado, true);
  assert.deepEqual(simDoScript(r, "demo", "a", {}).detalhes.at(-1), ["Copia antes", "Resources/dados"]);
  const real = await executar(r, { pessoa: "ana", skill: "demo", acao: "a", entrada: { arquivo, linha: "- dois" }, agora: AGORA });
  assert.match(real, /"feito": true/);
  assert.match(real, /estado\/backups\/scripts\/demo-a\//);
  assert.equal(readFileSync(arquivo, "utf8"), "- um\n- dois\n");
  const copias = readdirSync(join(r, relativo.backups + "/scripts/demo-a"));
  assert.equal(copias.length, 1);
  assert.equal(readFileSync(join(r, relativo.backups + "/scripts/demo-a", copias[0], "1-dados", "lista.md"), "utf8"), "- um\n");
});

test("nível 3: guarda só as 5 últimas cópias", async () => {
  const r = raizNivel3({ acao: "a", nivel: 3, grava: ["Resources/dados"] });
  const arquivo = join(r, "Resources/dados/lista.md");
  await executar(r, { pessoa: "ana", skill: "demo", acao: "a", entrada: { arquivo, linha: "x" } });
  for (let i = 0; i < 7; i++) await executar(r, { pessoa: "ana", skill: "demo", acao: "a", entrada: { arquivo, linha: `- ${i}` }, agora: AGORA + i * 1000 });
  assert.equal(readdirSync(join(r, relativo.backups + "/scripts/demo-a")).length, 5);
});

test("grava: só no nível 3 e sem ..", () => {
  const md = (l) => `---\nscripts: ${l}\n---\n`;
  assert.deepEqual(scriptsDoCabecalho(md('[{"acao":"a","nivel":3,"grava":["Resources/x"]}]'))[0].grava, ["Resources/x"]);
  assert.throws(() => scriptsDoCabecalho(md('[{"acao":"a","nivel":2,"grava":["Resources/x"]}]')), /só o nível 3 declara grava/);
  assert.throws(() => scriptsDoCabecalho(md('[{"acao":"a","nivel":3,"grava":["../fora"]}]')), /sem "\.\."/);
});

test("limpeza: config/ e estado/ não são da empresa, como ops/", () => {
  const leituras = { desde: "2026-01-01", arquivos: {} };
  const velho = new Map([["config/Resources/a.md", 1], ["estado/Spaces/b.md", 1], ["ops/Resources/c.md", 1], ["Resources/ok.md", 1]]);
  const achados = paradas("/raiz", { agora: AGORA, arquivos: [...velho.keys()], commits: velho, leituras });
  assert.deepEqual(achados.map((a) => a.caminho), ["Resources/ok.md"]);
  const r = raizCom({ "config/MEMORY.md": "- a\n- a\n", "estado/LEARNINGS.md": "- b\n- b\n" });
  assert.deepEqual(repetidas(r, { arquivos: ["config/MEMORY.md", "estado/LEARNINGS.md"] }), []);
});
