import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { dirname, join } from "node:path";
import { gerarArquivo } from "./arquivos.mjs";
import { lerDocumento } from "./documentos.mjs";
import { linkOuPular } from "../testes/teste-fs.mjs";
import { arquivoPessoas } from "../comum/caminhos.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";

// Design fixo de teste (ops/arquivos/teste/design): o motor não depende do design de um cliente.
const DESIGN = join(raizDoMotor(), "ops", "arquivos", "teste", "design");
const MOTOR = raizDoMotor();
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const conteudo = {
  titulo: "Relatório Zeta",
  secoes: [{ titulo: "Resumo", paragrafos: ["Texto quebra-cabeça único"] }, { titulo: "Horas", tabela: { colunas: ["Projeto", "Horas"], linhas: [["Obra A", 120]] } }],
};

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "docs-"));
  cpSync(DESIGN, join(r, "Resources", "design"), { recursive: true });
  mkdirSync(join(r, "privado", "outra", "arquivos"), { recursive: true });
  writeFileSync(join(r, "privado", "outra", "arquivos", "x.txt"), "segredo");
  return r;
}
const ler = (r, caminho) => lerDocumento({ raiz: r, pessoa: "ana", caminho });

for (const formato of ["docx", "xlsx", "pptx", "csv", ...(existsSync(CHROME) ? ["pdf"] : [])]) {
  test(`lê ${formato} gerado`, async () => {
    const r = raiz();
    const g = await gerarArquivo({ raiz: r, pessoa: "ana", formato, conteudo });
    const t = await ler(r, g.relativo.replace(/^.*?(arquivos\/)/, "$1"));
    assert.match(t, /Obra A/);
    if (formato === "pdf") assert.match(t, /--- página 1 ---/);
    if (formato === "pptx") assert.match(t, /--- slide 1 ---/);
    if (formato === "docx") assert.match(t, /quebra-cabeça único/);
  });
}

test("recusa travessia, outra pessoa e symlink", async (t) => {
  const r = raiz();
  mkdirSync(join(r, "privado", "ana", "arquivos"), { recursive: true });
  if (!linkOuPular(t, () => symlinkSync(join(r, "privado", "outra", "arquivos", "x.txt"), join(r, "privado", "ana", "arquivos", "l.txt")))) return;
  for (const c of ["arquivos/../../outra/arquivos/x.txt", "arquivos/l.txt", "privado/outra/arquivos/x.txt", "../x", "/etc/passwd", "arquivos/", "Skills/../privado/outra/arquivos/x.txt"]) {
    await assert.rejects(ler(r, c), /fora do alcance|não existe/, c);
  }
});

test("empresa: lê Resources e recusa privado", async () => {
  const r = raiz();
  writeFileSync(join(r, "Resources", "n.txt"), "oi empresa");
  assert.equal(await ler(r, "Resources/n.txt"), "oi empresa");
});

test("limite de tamanho, truncamento e formato", async () => {
  const r = raiz();
  const d = join(r, "privado", "ana", "arquivos");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "grande.txt"), Buffer.alloc(20 * 1024 * 1024 + 1, "a"));
  await assert.rejects(ler(r, "arquivos/grande.txt"), /20 MB/);
  writeFileSync(join(d, "longo.txt"), "a".repeat(100_000));
  assert.ok((await ler(r, "arquivos/longo.txt")).length < 60_100);
  writeFileSync(join(d, "x.bin"), "x");
  await assert.rejects(ler(r, "arquivos/x.bin"), /não suportado/);
  writeFileSync(join(d, "ruim.docx"), "nao e zip");
  await assert.rejects(ler(r, "arquivos/ruim.docx"), /corrompido/);
  writeFileSync(join(d, "ruim.pdf"), "nao e pdf");
  await assert.rejects(ler(r, "arquivos/ruim.pdf"), /PDF/);
});

// Arquivo pequeno que, aberto, encheria a memória do servidor (chega como anexo de conversa ou de e-mail).
test("documento de fora feito para encher a memória é recusado ou lido sem estourar", { timeout: 60_000 }, async () => {
  const r = raiz(), d = join(r, "privado", "ana", "arquivos");
  mkdirSync(d, { recursive: true });
  const cheio = new Uint8Array(101 * 1024 * 1024).fill(32);
  writeFileSync(join(d, "bomba.docx"), zipSync({ "word/document.xml": cheio }));
  writeFileSync(join(d, "bomba.pptx"), zipSync({ "ppt/slides/slide1.xml": cheio }));
  writeFileSync(join(d, "bomba.xlsx"), zipSync({ "xl/workbook.xml": cheio }));
  for (const f of ["docx", "pptx", "xlsx"]) await assert.rejects(ler(r, `arquivos/bomba.${f}`), /grande demais depois de aberto/, f);
  // O que o leitor não usa não conta: um vídeo dentro da apresentação não impede a leitura.
  writeFileSync(join(d, "video.docx"), zipSync({ "word/document.xml": strToU8("<w:p>oi</w:p>"), "word/media/v.mp4": cheio }));
  assert.equal(await ler(r, "arquivos/video.docx"), "oi");
  writeFileSync(join(d, "tags.docx"), zipSync({ "word/document.xml": new Uint8Array(3 * 1024 * 1024).fill(60) }));
  const t0 = Date.now();
  await ler(r, "arquivos/tags.docx");
  assert.ok(Date.now() - t0 < 5000, "marcação sem fim não trava");
});

test("planilha com intervalo da folha inteira é lida, com a mescla pequena no lugar", { timeout: 60_000 }, async () => {
  const r = raiz();
  const g = await gerarArquivo({ raiz: r, pessoa: "ana", formato: "xlsx", conteudo });
  const d = join(r, "privado", "ana", "arquivos"), z = unzipSync(new Uint8Array(readFileSync(join(d, g.relativo.split(/[\\/]/).pop()))));
  const mudar = (n, f) => { z[n] = strToU8(f(strFromU8(z[n]))); };
  const TUDO = "A1:XFD1048576";
  const folha = Object.keys(z).find((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n) && strFromU8(z[n]).includes("<sheetData>"));
  mudar(folha, (x) => x.replace(/<mergeCells[\s\S]*?<\/mergeCells>/, "").replace("</sheetData>", `<row r="900"><c r="A900" t="inlineStr"><is><t>mesclada</t></is></c><c r="XFD900"/></row></sheetData><mergeCells count="2"><mergeCell ref="A900:B900"/><mergeCell ref="${TUDO}"/></mergeCells><dataValidations count="1"><dataValidation type="whole" sqref="${TUDO}"><formula1>1</formula1></dataValidation></dataValidations>`));
  mudar("xl/workbook.xml", (x) => x.replace(/<definedNames[\s\S]*?<\/definedNames>/, "").replace("</sheets>", `</sheets><definedNames><definedName name="x">Horas!$A$1:$XFD$1048576</definedName></definedNames>`));
  writeFileSync(join(d, "folha.xlsx"), zipSync(z));
  const t = await ler(r, "arquivos/folha.xlsx");
  assert.match(t, /mesclada\tmesclada/);
});

test("empresa: documento de projeto alheio é recusado como fora do alcance", async () => {
  const r = raiz();
  mkdirSync(join(r, "Projects", "alfa", "arquivos"), { recursive: true });
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: {}, bia: {} }));
  writeFileSync(join(r, "Projects", "alfa", "projeto.json"), JSON.stringify({ colaboradores: ["bia"] }));
  writeFileSync(join(r, "Projects", "alfa", "arquivos", "n.txt"), "sigilo");
  await assert.rejects(ler(r, "Projects/alfa/arquivos/n.txt"), /^Error: fora do alcance$/);
  const bia = await lerDocumento({ raiz: r, pessoa: "bia", caminho: "Projects/alfa/arquivos/n.txt" });
  assert.equal(bia, "sigilo");
});

test("empresa: ler_documento de _indice.md sai filtrado", async () => {
  const r = raiz();
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  mkdirSync(join(r, "Projects", "alfa"), { recursive: true });
  mkdirSync(join(r, "Archives", "projetos", "velho"), { recursive: true });
  writeFileSync(arquivoPessoas(r), JSON.stringify({ ana: {}, bia: {}, gab: { dono: true } }));
  writeFileSync(join(r, "Projects", "alfa", "projeto.json"), JSON.stringify({ colaboradores: ["bia"] }));
  writeFileSync(join(r, "Archives", "projetos", "velho", "projeto.json"), JSON.stringify({ colaboradores: ["bia"] }));
  writeFileSync(join(r, "Projects", "_indice.md"), "# P\n- [Alfa](alfa/INSTRUCOES.md): x\n- livre\n");
  writeFileSync(join(r, "Archives", "projetos", "_indice.md"), "# A\n- [Velho](velho/INSTRUCOES.md): x\n");
  for (const [c, nome] of [["Projects/_indice.md", "Alfa"], ["Archives/projetos/_indice.md", "Velho"]]) {
    assert.ok(!(await ler(r, c)).includes(nome), c);
    assert.ok((await lerDocumento({ raiz: r, pessoa: "bia", caminho: c })).includes(nome), c);
    assert.ok((await lerDocumento({ raiz: r, pessoa: "gab", caminho: c })).includes(nome), c);
  }
  assert.ok((await ler(r, "Projects/_indice.md")).includes("livre"));
});
