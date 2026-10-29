import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { SEM_BANCO, arquivosIndexaveis, atualizarIndice, buscar } from "./busca.mjs";
import { relativo } from "../comum/caminhos.mjs";

const ID1 = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "busca-"));
  const arquivos = {
    [relativo.pessoas]: JSON.stringify({ gustavo: { dono: true }, ana: {}, bia: {} }),
    "MEMORY.md": "# MEMORY.md\n\n- 2026-10-01: o escritório fecha às 18h.\n",
    "Spaces/_indice.md": "- `acme/` — cliente Moinhos\n",
    "Spaces/acme/MEMORY.md": "- 2026-10-02: o cliente aceita reunião só de manhã.\n- 2026-10-03: pagamento em quarenta dias.\n",
    "Projects/alfa/projeto.json": JSON.stringify({ nome: "Alfa", colaboradores: ["ana"] }),
    "Projects/alfa/MEMORY.md": "- fundação com sapatas corridas\n",
    "Projects/alfa/arquivos/medicao.csv": "item,valor\nconcreto usinado,1200\n",
    "Projects/_indice.md": "- `alfa/` — fundação\n",
    "privado/ana/ficha.md": "segredo da ana: sapatas\n",
    ".env": "SEGREDO=sapatas\n",
  };
  for (const [c, t] of Object.entries(arquivos)) {
    mkdirSync(dirname(join(r, c)), { recursive: true });
    writeFileSync(join(r, c), t);
  }
  const docx = zipSync({ "word/document.xml": strToU8('<w:document><w:body><w:p><w:r><w:t>Cláusula de reajuste anual do contrato</w:t></w:r></w:p></w:body></w:document>') });
  writeFileSync(join(r, "Projects/alfa/arquivos/contrato.docx"), docx);
  return r;
}

async function conversa(banco, id, pessoa, titulo, texto, oculta = false) {
  await banco.consultar("insert into conversas (id, pessoa, titulo, oculta) values ($1, $2, $3, $4)", [id, pessoa, titulo, oculta]);
  await banco.consultar("insert into mensagens (conversa, ordem, papel, texto) values ($1, 0, 'user', $2)", [id, texto]);
}

test("arquivosIndexaveis: só pasta da empresa, sem índice, sem oculto, sem privado", () => {
  const r = raiz();
  mkdirSync(join(r, "Spaces", ".git"), { recursive: true });
  writeFileSync(join(r, "Spaces", ".git", "x.md"), "x");
  const achados = arquivosIndexaveis(r);
  assert.ok(achados.includes("MEMORY.md") && achados.includes("Spaces/acme/MEMORY.md") && achados.includes("Projects/alfa/arquivos/contrato.docx"));
  assert.ok(!achados.some((c) => /_indice|privado|\.env|\.git|projeto\.json/.test(c)), achados.join());
});

test("índice: extrai docx, pula o que não mudou e tira o que sumiu", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = raiz();
  const a = await atualizarIndice({ raiz: r, banco, cabeca: "aaa" });
  assert.equal(a.pulado, false);
  assert.ok(a.indexados >= 5);
  const { rows } = await banco.consultar("select texto from busca_arquivos where caminho = 'Projects/alfa/arquivos/contrato.docx'");
  assert.match(rows[0].texto, /reajuste anual/);
  // Mesmo HEAD: nem varre.
  assert.deepEqual(await atualizarIndice({ raiz: r, banco, cabeca: "aaa" }), { pulado: true, indexados: 0, removidos: 0 });
  // HEAD novo, nada mudou nos arquivos: varre mas não extrai de novo.
  assert.equal((await atualizarIndice({ raiz: r, banco, cabeca: "bbb" })).indexados, 0);
  // Arquivo que sumiu sai; arquivo novo entra.
  rmSync(join(r, "Spaces/acme/MEMORY.md"));
  writeFileSync(join(r, "Resources-nota.md"), "ignorado");
  mkdirSync(join(r, "Resources"), { recursive: true });
  writeFileSync(join(r, "Resources", "novo.md"), "palavra rara zebrafish\n");
  const c = await atualizarIndice({ raiz: r, banco, cabeca: "ccc" });
  assert.equal(c.removidos, 1);
  assert.equal(c.indexados, 1);
  assert.equal((await banco.consultar("select 1 from busca_arquivos where caminho = 'Spaces/acme/MEMORY.md'")).rowCount, 0);
});

test("buscar: acha pela raiz da palavra, com caminho e linha", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = raiz();
  await atualizarIndice({ raiz: r, banco, cabeca: "a" });
  const saida = await buscar({ raiz: r, pessoa: "ana", abrirBanco: async () => banco, texto: "reuniões de manhã", onde: "empresa" });
  assert.match(saida, /Spaces\/acme\/MEMORY\.md \(linha 1\): .*reunião só de manhã/);
  const doc = await buscar({ raiz: r, pessoa: "ana", abrirBanco: async () => banco, texto: "reajuste" });
  assert.match(doc, /Projects\/alfa\/arquivos\/contrato\.docx: .*reajuste anual/);
  assert.doesNotMatch(doc, /linha/);
  const csv = await buscar({ raiz: r, pessoa: "ana", abrirBanco: async () => banco, texto: "concreto" });
  assert.match(csv, /medicao\.csv \(linha 2\)/);
});

test("buscar: projeto alheio, privado e .env ficam fora; o dono vê o projeto", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = raiz();
  await atualizarIndice({ raiz: r, banco, cabeca: "a" });
  const abrirBanco = async () => banco;
  assert.match(await buscar({ raiz: r, pessoa: "ana", abrirBanco, texto: "sapatas" }), /Projects\/alfa\/MEMORY\.md/);
  const bia = await buscar({ raiz: r, pessoa: "bia", abrirBanco, texto: "sapatas" });
  assert.match(bia, /^Não achei/);
  assert.doesNotMatch(bia, /alfa|privado|SEGREDO/);
  assert.match(await buscar({ raiz: r, pessoa: "gustavo", abrirBanco, texto: "sapatas" }), /Projects\/alfa\/MEMORY\.md/);
  assert.doesNotMatch(await buscar({ raiz: r, pessoa: "gustavo", abrirBanco, texto: "sapatas" }), /privado|\.env/);
});

test("buscar: conversas, cada um as suas e o dono todas; conversa oculta fica fora", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = raiz();
  await atualizarIndice({ raiz: r, banco, cabeca: "a" });
  await conversa(banco, ID1, "ana", "Orçamento", "quanto custa a fundação do galpão?");
  await conversa(banco, ID2, "bia", "Outra", "fundação do prédio da Bia", false);
  await conversa(banco, "33333333-3333-4333-8333-333333333333", "ana", "Apagada", "fundação escondida", true);
  const abrirBanco = async () => banco;
  const ana = await buscar({ raiz: r, pessoa: "ana", abrirBanco, texto: "fundação", onde: "conversas" });
  assert.match(ana, /conversa "Orçamento" \(\d{4}-\d{2}-\d{2}\)/);
  assert.doesNotMatch(ana, /Bia|Outra|Apagada/);
  const dono = await buscar({ raiz: r, pessoa: "gustavo", abrirBanco, texto: "fundação", onde: "conversas" });
  assert.match(dono, /Orçamento.*ana\)/);
  assert.match(dono, /Outra.*bia\)/);
  assert.doesNotMatch(dono, /Apagada/);
});

test("buscar: no máximo 10 trechos, sem resultado diz que não achou, texto vazio é erro", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = raiz();
  for (let i = 0; i < 15; i++) {
    mkdirSync(join(r, "Resources"), { recursive: true });
    writeFileSync(join(r, "Resources", `n${i}.md`), "lembrete sobre o guindaste\n");
  }
  await atualizarIndice({ raiz: r, banco, cabeca: "a" });
  const abrirBanco = async () => banco;
  const muitos = await buscar({ raiz: r, pessoa: "ana", abrirBanco, texto: "guindaste" });
  assert.equal(muitos.split("\n").length, 10);
  assert.match(await buscar({ raiz: r, pessoa: "ana", abrirBanco, texto: "xyzinexistente" }), /^Não achei/);
  await assert.rejects(() => buscar({ raiz: r, pessoa: "ana", abrirBanco, texto: "  " }), /texto/);
  await assert.rejects(() => buscar({ raiz: r, pessoa: "ana", abrirBanco, texto: "a", onde: "tudo" }), /onde/);
});

test("buscar: índice nunca feito é montado na primeira busca", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const r = raiz();
  assert.match(await buscar({ raiz: r, pessoa: "ana", abrirBanco: async () => banco, texto: "quarenta dias" }), /Spaces\/acme\/MEMORY\.md/);
});

test("buscar: banco fora do ar responde com frase, sem lançar", async () => {
  const fora = async () => { throw Object.assign(new Error("Banco fora do ar. Avise o Gustavo."), { status: 503 }); };
  assert.equal(await buscar({ raiz: raiz(), pessoa: "ana", abrirBanco: fora, texto: "qualquer" }), SEM_BANCO);
});

test("arquivosIndexaveis: config/ e estado/ nunca entram no índice, nem com arquivo de nome permitido", () => {
  const r = raiz();
  for (const c of ["config/pessoas.json", "config/MEMORY.md", "config/Skills/x/SKILL.md", "estado/MEMORY.md", "estado/conexoes/senhas.json", "estado/leituras.json", "estado/Resources/nota.md"]) {
    mkdirSync(dirname(join(r, c)), { recursive: true });
    writeFileSync(join(r, c), "segredo\n");
  }
  const achados = arquivosIndexaveis(r);
  assert.ok(achados.length > 0);
  assert.ok(!achados.some((c) => /^(config|estado|ops)\//.test(c)), achados.join());
});
