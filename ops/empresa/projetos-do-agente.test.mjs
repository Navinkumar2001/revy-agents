import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { criarProjeto, podeVer, removerProjeto } from "./projetos.mjs";
import {
  agenteVe, ARQUIVO_PROJETOS_AGENTES, comAgente, definirAcesso, definirNoAgente, definirNoProjeto, ehRestrito, esquecerAgente, lerAcesso, projetosDoAgente, projetosFora,
} from "./projetos-do-agente.mjs";

const ficha = (nome, extra = {}) => ({ nome, personagem: "ideias", faz: "", instrucoes: "", contas: [], ...extra });
const DADOS = { descricao: "", icone: "", cor: "#112233", colaboradores: [], instrucoes: "" };
async function pasta(t, projetos = ["Obra", "Loja", "Horta"]) {
  const raiz = await mkdtemp(join(tmpdir(), "proj-ag-"));
  t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, "config"), { recursive: true });
  await writeFile(join(raiz, "config/pessoas.json"), JSON.stringify({ ana: { dono: true }, bia: {}, caio: {} }));
  await writeFile(join(raiz, "config/agentes.json"), JSON.stringify({ agentes: { zelador: ficha("Zelador"), corredor: ficha("Corredor"), constructor: ficha("Construtor"), fabrica: ficha("Fábrica", { esteira: {} }) } }));
  for (const nome of projetos) criarProjeto(raiz, { ...DADOS, nome });
  return raiz;
}
const regra = (raiz, texto) => writeFile(join(raiz, ARQUIVO_PROJETOS_AGENTES), typeof texto === "string" ? texto : JSON.stringify(texto));
const status = (s) => (e) => { assert.equal(e.status, s, e.message); return true; };

test("agente fora do arquivo vê todos; no arquivo, só os da lista; lista vazia, nenhum", async (t) => {
  const raiz = await pasta(t);
  assert.equal(projetosDoAgente(raiz, "zelador"), null);
  assert.equal(projetosDoAgente(raiz, "constructor"), null);
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.equal(agenteVe(raiz, "zelador", "Projects/obra/MEMORY.md"), true);
  assert.equal(agenteVe(raiz, "zelador", "Projects/loja/MEMORY.md"), false);
  assert.deepEqual(projetosFora(raiz, "zelador"), ["horta", "loja"]);
  assert.equal(agenteVe(raiz, "corredor", "Projects/loja/MEMORY.md"), true);
  definirAcesso(raiz, "zelador", []);
  assert.equal(agenteVe(raiz, "zelador", "obra"), false);
  assert.equal(agenteVe(raiz, "zelador", "MEMORY.md"), true);
  definirAcesso(raiz, "zelador", "todos");
  assert.equal(projetosDoAgente(raiz, "zelador"), null);
  assert.deepEqual(lerAcesso(raiz), {});
});

test("projeto novo não entra para o restrito, e projeto recriado com o mesmo slug também não", async (t) => {
  const raiz = await pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]);
  criarProjeto(raiz, { ...DADOS, nome: "Novidade" });
  assert.equal(agenteVe(raiz, "zelador", "novidade"), false);
  assert.equal(agenteVe(raiz, "corredor", "novidade"), true);
  await rm(join(raiz, "Projects/obra"), { recursive: true });
  const { slug, mexidos } = criarProjeto(raiz, { ...DADOS, nome: "Obra" });
  assert.equal(slug, "obra");
  assert.ok(mexidos.includes(ARQUIVO_PROJETOS_AGENTES));
  assert.equal(agenteVe(raiz, "zelador", "obra"), false);
});

test("arquivado segue a regra pelo slug, no caminho novo e no antigo", async (t) => {
  const raiz = await pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]);
  removerProjeto(raiz, "obra"); removerProjeto(raiz, "loja");
  for (const base of ["Archives/projetos", "Projects", "archives/PROJETOS"]) {
    assert.equal(agenteVe(raiz, "zelador", `${base}/obra/INSTRUCOES.md`), true, base);
    assert.equal(agenteVe(raiz, "zelador", `${base}/loja/INSTRUCOES.md`), false, base);
  }
});

test("arquivo de regra quebrado, agente desconhecido e sem identidade fecham; a Revy e a esteira seguem vendo", async (t) => {
  const raiz = await pasta(t);
  for (const quebrado of ["{", "[]", '"x"', "null", '{"zelador":"todos"}', '{"Zelador":["obra"]}', '{"zelador":[1]}']) {
    await regra(raiz, quebrado);
    assert.equal(agenteVe(raiz, "zelador", "Projects/obra/x.md"), false, quebrado);
    assert.equal(agenteVe(raiz, "corredor", "obra"), false, quebrado);
    assert.equal(agenteVe(raiz, "revy", "obra"), true, quebrado);
    assert.equal(agenteVe(raiz, "fabrica", "obra"), true, quebrado);
    assert.throws(() => definirAcesso(raiz, "zelador", ["obra"]), status(409));
    assert.equal(readFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), "utf8"), quebrado);
  }
  await regra(raiz, {});
  for (const quem of ["fantasma", "", undefined, null, [], {}, 3, "__proto__", "toString"]) assert.equal(agenteVe(raiz, quem, "Projects/obra/x.md"), false, String(quem));
  await writeFile(join(raiz, "config/agentes.json"), "{");
  assert.equal(agenteVe(raiz, "zelador", "obra"), false);
  assert.equal(agenteVe(raiz, "revy", "obra"), true);
});

test("caixa, .., barra invertida, barra dupla e pasta solta não furam", async (t) => {
  const raiz = await pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]);
  await writeFile(join(raiz, "Projects/solta.md"), "x");
  for (const c of ["Projects/loja", "projects/LOJA/x.md", "Projects\\loja\\MEMORY.md", "/Projects//loja/x", "./Projects/./loja", "Projects/obra/../loja/x.md", "Spaces/../Projects/loja", "Projects/../Projects/loja", "Projects/solta.md", "Projects/nao-existe/x.md", "loja", "Resources/claude-projects/Loja/INSTRUCOES.md", "Resources/claude-projects/_indice.md", "Projects/_indice.md/x", null, 7, undefined]) {
    assert.equal(agenteVe(raiz, "zelador", c), false, String(c));
  }
  for (const c of ["Projects", "Projects/_indice.md", "Projects/OBRA/x.md", "projects\\obra", "obra", "RULES.md", "Spaces/loja/x.md", ""]) assert.equal(agenteVe(raiz, "zelador", c), true, c);
});

test("nome estranho do Windows e apelido 8.3 não abrem a pasta proibida", { skip: process.platform !== "win32" }, async (t) => {
  const raiz = await pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]);
  for (const c of ["Projects./loja/x", "Projects /loja", "Projects::$INDEX_ALLOCATION/loja", "Projects/loja./x", "PROJEC~1/loja/MEMORY.md"]) {
    if (c.includes("~") && !existsSync(join(raiz, "PROJEC~1"))) continue; // disco sem nome 8.3
    assert.equal(agenteVe(raiz, "zelador", c), false, c);
  }
});

test("link simbólico para projeto proibido, link quebrado e link para fora fecham", async (t) => {
  const raiz = await pasta(t);
  definirAcesso(raiz, "zelador", ["obra"]);
  await mkdir(join(raiz, "Spaces"), { recursive: true });
  const ligar = (alvo, onde) => symlink(alvo, join(raiz, onde), "junction");
  await ligar(join(raiz, "Projects/loja"), "Spaces/atalho");
  await ligar(join(raiz, "Projects/loja"), "Projects/obra/atalho");
  await ligar(join(raiz, "Projects/sumiu"), "Spaces/quebrado");
  await ligar(tmpdir(), "Spaces/fora");
  await ligar(join(raiz, "Projects/obra"), "Spaces/bom");
  for (const c of ["Spaces/atalho/MEMORY.md", "Spaces/atalho/novo/arquivo.md", "Projects/obra/atalho", "Spaces/quebrado/x.md", "Spaces/fora/x.md"]) assert.equal(agenteVe(raiz, "zelador", c), false, c);
  assert.equal(agenteVe(raiz, "zelador", "Spaces/bom/MEMORY.md"), true);
  assert.equal(agenteVe(raiz, "corredor", "Spaces/atalho/MEMORY.md"), true);
});

test("a corrente vê só o que todos nela veem, e a Revy no meio não abre", async (t) => {
  const raiz = await pasta(t);
  definirAcesso(raiz, "zelador", ["obra", "loja"]);
  definirAcesso(raiz, "corredor", ["loja", "horta"]);
  const ve = (quem, s) => agenteVe(raiz, quem, s);
  assert.deepEqual(["obra", "loja", "horta"].map((s) => ve(["zelador", "revy", "corredor"], s)), [false, true, false]);
  assert.deepEqual(["obra", "loja", "horta"].map((s) => ve(["zelador", "revy"], s)), [true, true, false]);
  assert.equal(ehRestrito(raiz, ["revy"]), false);
  assert.equal(ehRestrito(raiz, ["revy", "zelador"]), true);
});

test("a regra da pessoa e a do agente valem juntas no podeVer", async (t) => {
  const raiz = await pasta(t, []);
  criarProjeto(raiz, { ...DADOS, nome: "Obra", colaboradores: ["bia"] });
  criarProjeto(raiz, { ...DADOS, nome: "Loja", colaboradores: ["bia"] });
  criarProjeto(raiz, { ...DADOS, nome: "Horta" });
  definirAcesso(raiz, "zelador", ["obra", "horta"]);
  const ve = (pessoa, agente) => comAgente(agente, () => ["obra", "loja", "horta"].map((s) => podeVer(raiz, pessoa, `Projects/${s}`)));
  assert.deepEqual(ve("bia", "zelador"), [true, false, false]);
  assert.deepEqual(ve("bia", "revy"), [true, true, false]);
  assert.deepEqual(ve("ana", "zelador"), [true, false, true]);
  assert.deepEqual(ve("caio", "corredor"), [false, false, false]);
  assert.deepEqual(ve("ana", undefined), [false, false, false]);
  assert.equal(podeVer(raiz, "ana", "Projects/loja"), true);
  // O contexto atravessa o await, e pedidos ao mesmo tempo não se misturam.
  const esperar = (agente, ms) => comAgente(agente, async () => { await new Promise((ok) => setTimeout(ok, ms)); return podeVer(raiz, "ana", "Projects/loja"); });
  assert.deepEqual(await Promise.all([esperar("zelador", 15), esperar("revy", 5), esperar("zelador", 1)]), [false, true, false]);
});

test("fixo não muda; agente ou projeto que não existe e mudança torta não gravam nada", async (t) => {
  const raiz = await pasta(t);
  definirAcesso(raiz, "corredor", ["obra"]);
  const antes = readFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), "utf8");
  for (const fixo of ["revy", "fabrica"]) {
    assert.throws(() => definirAcesso(raiz, fixo, []), status(409));
    assert.throws(() => definirNoAgente(raiz, fixo, []), status(409));
    assert.throws(() => definirNoProjeto(raiz, "obra", [{ agente: "zelador", ve: false }, { agente: fixo, ve: false }]), status(409));
  }
  for (const mudancas of [
    [{ agente: "zelador", ve: false }, { agente: "fantasma", ve: true }], [{ agente: "zelador", ve: false }, { agente: "zelador", ve: true }],
    [{ agente: "zelador", ve: false }, { agente: "corredor", ve: "sim" }], [{ agente: "zelador", ve: false }, null], "x", undefined,
  ]) assert.throws(() => definirNoProjeto(raiz, "obra", mudancas), status(400), JSON.stringify(mudancas));
  for (const slug of ["fantasma", "../obra", "_casa", "", null, "Obra"]) {
    assert.throws(() => definirNoProjeto(raiz, slug, [{ agente: "zelador", ve: false }]), status(400), String(slug));
    assert.throws(() => definirAcesso(raiz, "zelador", ["obra", slug]), status(400), String(slug));
    assert.throws(() => definirNoAgente(raiz, "zelador", [{ projeto: "obra", ve: false }, { projeto: slug, ve: true }]), status(400), String(slug));
  }
  assert.throws(() => definirAcesso(raiz, "zelador", "tudo"), status(400));
  assert.equal(readFileSync(join(raiz, ARQUIVO_PROJETOS_AGENTES), "utf8"), antes);
});

test("tirar quem estava em Todos deixa os outros projetos; as mudanças dos dois lados se somam", async (t) => {
  const raiz = await pasta(t);
  const r = definirNoProjeto(raiz, "loja", [{ agente: "zelador", ve: false }, { agente: "corredor", ve: true }]);
  assert.deepEqual(r, { arquivo: ARQUIVO_PROJETOS_AGENTES, virouEscolhidos: ["zelador"] });
  assert.deepEqual(lerAcesso(raiz), { zelador: ["horta", "obra"] });
  assert.deepEqual(definirNoAgente(raiz, "zelador", [{ projeto: "loja", ve: true }, { projeto: "horta", ve: false }]).virouEscolhidos, []);
  assert.deepEqual(lerAcesso(raiz), { zelador: ["loja", "obra"] });
  definirNoProjeto(raiz, "obra", [{ agente: "zelador", ve: false }]);
  assert.deepEqual(lerAcesso(raiz), { zelador: ["loja"] });
  assert.equal(definirNoProjeto(raiz, "obra", [{ agente: "zelador", ve: false }]).arquivo, null);
});

test("agente apagado sai do arquivo", async (t) => {
  const raiz = await pasta(t);
  assert.equal(esquecerAgente(raiz, "zelador"), null);
  definirAcesso(raiz, "zelador", ["obra"]);
  assert.equal(esquecerAgente(raiz, "zelador"), ARQUIVO_PROJETOS_AGENTES);
  assert.equal(projetosDoAgente(raiz, "zelador"), null);
});

// Dois processos no mesmo arquivo, cada um tirando e pondo o seu: nada do outro se perde.
test("duas escritas ao mesmo tempo, em processos diferentes, não se apagam", async (t) => {
  const nomes = Array.from({ length: 12 }, (_, i) => `Projeto ${String.fromCharCode(97 + i)}`);
  const raiz = await pasta(t, nomes);
  definirAcesso(raiz, "zelador", []); definirAcesso(raiz, "corredor", []);
  const modulo = pathToFileURL(join(import.meta.dirname, "projetos-do-agente.mjs")).href;
  const rodar = (codigo) => new Promise((ok, no) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", `import * as m from ${JSON.stringify(modulo)}; const raiz = ${JSON.stringify(raiz)}; ${codigo}`], { stdio: ["ignore", "ignore", "pipe"] });
    let erros = ""; p.stderr.on("data", (d) => { erros += d; }); p.on("close", (c) => (c === 0 ? ok() : no(new Error(erros))));
  });
  const letras = [..."abcdefghijkl"];
  await Promise.all([
    rodar(`for (const l of "abcdef") m.definirNoProjeto(raiz, "projeto-" + l, [{ agente: "zelador", ve: true }]);`),
    rodar(`for (const l of "ghijkl") m.definirNoAgente(raiz, "zelador", [{ projeto: "projeto-" + l, ve: true }]);`),
    rodar(`for (const l of "abcdefghijkl") m.definirNoAgente(raiz, "corredor", [{ projeto: "projeto-" + l, ve: true }]);`),
  ]);
  const todos = letras.map((l) => `projeto-${l}`);
  assert.deepEqual(lerAcesso(raiz), { corredor: todos, zelador: todos });
  assert.equal(existsSync(join(raiz, "estado/projetos-agentes.lock")), false);
});
