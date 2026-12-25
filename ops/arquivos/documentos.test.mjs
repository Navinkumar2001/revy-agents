import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { dirname, join } from "node:path";
import ExcelJS from "exceljs";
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

// Corte com aviso: sem ele o agente somava as linhas que vieram e dava o total como se fosse o do arquivo inteiro.
const LIMITE = 60_000;
function pasta() {
  const r = raiz(), d = join(r, "privado", "ana", "arquivos");
  mkdirSync(d, { recursive: true });
  const planilha = async (nome, folhas) => {
    const wb = new ExcelJS.Workbook();
    for (const [n, linhas] of Object.entries(folhas)) { const ws = wb.addWorksheet(n); linhas.forEach((l, i) => { if (l) ws.getRow(i + 1).values = l; }); }
    await wb.xlsx.writeFile(join(d, nome));
  };
  return { ler: (n) => ler(r, `arquivos/${n}`), grava: (n, c) => writeFileSync(join(d, n), c), planilha };
}
// Tira o aviso do fim e devolve o que veio antes dele, para conferir que são linhas inteiras do original.
const semAviso = (t, aviso) => { assert.ok(t.endsWith(aviso), t.slice(-160)); return t.slice(0, -aviso.length); };

test("CSV de 5.000 linhas: corta em linha inteira e diz quantas vieram e qual é a última", async () => {
  const p = pasta(), linhas = Array.from({ length: 5000 }, (_, i) => `${i + 1},2026-12-01,cliente ${i + 1},${i * 3}`);
  for (const [nome, fim] of [["sem.csv", ""], ["com.csv", "\n"]]) {
    p.grava(nome, linhas.join("\n") + fim);
    const t = await p.ler(nome), n = Number(/vieram (\d+) linhas/.exec(t)?.[1]);
    assert.ok(n > 1500 && n < 2500, String(n));
    const corpo = semAviso(t, `\n(cortado: vieram ${n} linhas de 5000, até a linha ${n})`);
    assert.equal(corpo, linhas.slice(0, n).join("\n"));
    assert.ok(corpo.length <= LIMITE && corpo.length + linhas[n].length + 1 > LIMITE, "cabia mais uma linha");
  }
});

test("CSV: quebra dentro de aspas não separa linha; polegada solta e aspa sem fim não estragam a conta", async () => {
  const p = pasta(), enche = (l) => Array.from({ length: 3000 }, (_, i) => l(i + 1));
  const conta = async (linhas) => { p.grava("a.csv", linhas.join("\n")); const t = await p.ler("a.csv"), m = /\n\(cortado: vieram (\d+) linhas de (\d+), até a linha (\d+)\)$/.exec(t); assert.equal(t.slice(0, m.index), linhas.slice(0, m[1]).join("\n")); return [m[2], m[1] === m[3]]; };
  assert.deepEqual(await conta(enche((i) => `${i};"rua ""A""\nfundos ${i}, bloco ;";10`)), ["3000", true]);
  assert.deepEqual(await conta(enche((i) => `${i},cano de ${i === 7 ? '5" preto' : "ferro reforçado"},10`)), ["3000", true]);
  assert.deepEqual(await conta(enche((i) => `${i},${i === 9 ? '"sem fim' : "obra número tal"},10`)), ["3000", true]);
});

test("arquivo no limite ou abaixo dele sai como é, sem aviso; um caractere a mais já corta", async () => {
  const p = pasta(), linha = "a,b,1\r\n", cheio = linha.repeat(8571) + "xyz";
  assert.equal(cheio.length, LIMITE);
  for (const nome of ["cheio.csv", "cheio.txt", "cheio.md"]) { p.grava(nome, cheio); assert.equal(await p.ler(nome), cheio, nome); }
  p.grava("pequeno.csv", '\n"a";"b"\r\n\n1;2\n\n'); assert.equal(await p.ler("pequeno.csv"), '\n"a";"b"\r\n\n1;2\n\n');
  p.grava("mais.csv", `${cheio}!`); assert.equal(await p.ler("mais.csv"), `${linha.repeat(8570)}a,b,1\r\n(cortado: vieram 8571 linhas de 8572, até a linha 8571)`);
  p.grava("mais.txt", `${cheio}!`); assert.equal(await p.ler("mais.txt"), `${cheio}\n\n(cortado: vieram 60000 caracteres de 60001)`);
  await p.planilha("pequena.xlsx", { A: [["n", "v"], [1, 2], null, [3, 4]], B: [["x"]] });
  assert.equal(await p.ler("pequena.xlsx"), "[planilha A]\nn\tv\n1\t2\n3\t4\n\n[planilha B]\nx");
  const cabeca = "[planilha A]\n".length;
  await p.planilha("limite.xlsx", { A: [["b".repeat(30_000)], ["c".repeat(LIMITE - cabeca - 30_001)]] });
  const t = await p.ler("limite.xlsx"); assert.equal(t.length, LIMITE); assert.doesNotMatch(t, /cortado/);
});

test("Excel de uma aba só: avisa no corte por tamanho e no de 2.000 linhas, com o número da linha na planilha", async () => {
  const p = pasta(), larga = "observação comprida da obra ".repeat(4).trim();
  await p.planilha("larga.xlsx", { Vendas: [["n", "obs"], ...Array.from({ length: 1500 }, (_, i) => [i + 2, larga])] });
  const t = await p.ler("larga.xlsx"), n = Number(/vieram (\d+) linhas/.exec(t)?.[1]);
  const corpo = semAviso(t, `\n(cortado: vieram ${n} linhas de 1501, até a linha ${n})`).split("\n");
  assert.equal(corpo.length, n + 1); assert.equal(corpo.at(-1), `${n}\t${larga}`);
  await p.planilha("longa.xlsx", { Vendas: Array.from({ length: 5000 }, (_, i) => [i + 1]) });
  assert.match(await p.ler("longa.xlsx"), /\n2000\n\(cortado: vieram 2000 linhas de 5000, até a linha 2000\)$/);
  // Linha em branco não vem no texto: o número da última é o da planilha, não a contagem.
  await p.planilha("furada.xlsx", { Vendas: Array.from({ length: 6000 }, (_, i) => (i % 2 ? null : [i + 1])) });
  assert.match(await p.ler("furada.xlsx"), /\n3999\n\(cortado: vieram 2000 linhas de 3000, até a linha 3999\)$/);
  // Poucas linhas espalhadas até lá embaixo cabem inteiras: nada foi cortado.
  await p.planilha("esparsa.xlsx", { Vendas: Object.assign(Array(9000).fill(null), { 0: ["a"], 8999: ["z"] }) });
  assert.equal(await p.ler("esparsa.xlsx"), "[planilha Vendas]\na\nz");
});

test("Excel de várias abas: a que não coube inteira vem até onde deu, e o fim diz quantas abas vieram", async () => {
  const p = pasta(), larga = "x".repeat(300), aba = (n) => Array.from({ length: n }, (_, i) => [i + 1, larga]);
  await p.planilha("abas.xlsx", { Jan: aba(100), Fev: aba(150), Mar: aba(5) });
  const t = await p.ler("abas.xlsx"), n = Number(/vieram (\d+) linhas/.exec(t)?.[1]);
  assert.ok(n > 80 && n < 150, String(n));
  assert.ok(t.endsWith(`\n(cortado: vieram ${n} linhas de 150, até a linha ${n})\n\n(cortado: vieram 2 planilhas de 3)`), t.slice(-160));
  assert.ok(t.length < LIMITE + 200);
});

test("Word, slides e linha gigante também dizem que foram cortados", async () => {
  const p = pasta(), paragrafo = (n) => `<w:p>${"p".repeat(n)}</w:p>`;
  p.grava("longo.docx", zipSync({ "word/document.xml": strToU8(paragrafo(70_000)) }));
  assert.match(await p.ler("longo.docx"), /^p{60000}\n\n\(cortado: vieram 60000 caracteres de 70000\)$/);
  const slides = (...tamanhos) => zipSync(Object.fromEntries(tamanhos.map((n, i) => [`ppt/slides/slide${i + 1}.xml`, strToU8(`<a:p>${"s".repeat(n)}</a:p>`)])));
  p.grava("tres.pptx", slides(20_000, 30_000, 20_000));
  assert.match(await p.ler("tres.pptx"), /s\n\n\(cortado: vieram 2 slides de 3\)$/);
  p.grava("um.pptx", slides(70_000));
  assert.match(await p.ler("um.pptx"), /^--- slide 1 ---\ns{59984}\n\n\(cortado: vieram 59984 caracteres de 70000, slide 1\)$/);
  p.grava("gigante.csv", `${"g".repeat(70_000)}\n1,2`);
  assert.match(await p.ler("gigante.csv"), /^g{60000}\n\(cortado: veio 1 linha de 2, e a linha 1 veio pela metade\)$/);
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
