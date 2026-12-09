import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { strFromU8, unzipSync } from "fflate";
import { encontrarChrome, gerarArquivo, htmlDoModelo, lerTokens } from "./arquivos.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";

// Design fixo de teste (ops/arquivos/teste/design): o motor não depende do design de um cliente.
const DESIGN = join(raizDoMotor(), "ops", "arquivos", "teste", "design");
const MOTOR = raizDoMotor();
const CHROME = encontrarChrome();

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "arquivos-"));
  cpSync(DESIGN, join(r, "Resources", "design"), { recursive: true });
  return r;
}

const conteudo = {
  titulo: "Relatório de Outubro",
  subtitulo: "Horas por projeto",
  secoes: [
    { titulo: "Resumo", paragrafos: ["Texto <b>com</b> tag & aspas \"x\"."], itens: ["um", "dois"] },
    { titulo: "Horas", tabela: { colunas: ["Projeto", "Horas"], linhas: [["Obra A", 120.5], ["Obra; \"B\"", 80], ["=SOMA(1)", 3]] }, grafico: { tipo: "barras", titulo: "Horas", rotulos: ["A", "B"], valores: [120.5, 80] } },
  ],
};

const rico = {
  titulo: "Relatório de Outubro",
  subtitulo: "Horas por projeto e próximos passos",
  data: "20 de outubro de 2026",
  autor: "Equipe do escritório",
  secoes: [
    { titulo: "Resumo", paragrafos: ["Resumo do mês."], itens: ["um", "dois"], notas: "Falar do resumo." },
    { titulo: "Horas", paragrafos: ["Horas apontadas."], tabela: { colunas: ["Projeto", "Horas", "Participação (%)", "Status"], total: true, linhas: [["Obra A", 120.5, 0.42, "Em andamento"], ["Obra B", 80, 0.3, "Concluído"], ["Obra C", 40, 0.28, "Aberto"]], validacoes: [{ coluna: "Status", valores: ["Aberto", "Em andamento", "Concluído"] }] }, grafico: { tipo: "barras", titulo: "Horas", rotulos: ["A", "B", "C"], valores: [120.5, 80, 40] } },
    { titulo: "Próximos passos", paragrafos: ["Fechar a medição."], quebraPagina: true },
    { titulo: "Riscos", paragrafos: ["Aprovação do cliente."] },
    { titulo: "Conclusão", paragrafos: ["Mês dentro do previsto."] },
  ],
};

const pptxConteudo = {
  titulo: "Reunião de Outubro",
  subtitulo: "Pauta e decisões",
  data: "20 de outubro de 2026",
  autor: "Equipe do escritório",
  secoes: [
    { titulo: "Resumo", paragrafos: ["Texto curto."], notas: "Falar do resumo." },
    { titulo: "Horas", grafico: { tipo: "barras", rotulos: ["A", "B"], valores: [10, 20] } },
    { titulo: "Fim", paragrafos: ["Encerrar."] },
  ],
};

const gerar = (r, formato, extra = {}) => gerarArquivo({ raiz: r, pessoa: "ana", formato, conteudo, ...extra });
const zipDe = (caminho) => unzipSync(new Uint8Array(readFileSync(caminho)));
const xml = (z, nome) => strFromU8(z[nome]);

test("validação recusa conteúdo ruim com mensagem clara", async () => {
  const r = raiz();
  const ruim = (c, re) => assert.rejects(gerarArquivo({ raiz: r, pessoa: "ana", formato: "html", conteudo: c }), re);
  await ruim(null, /conteudo/);
  await ruim({ secoes: [] }, /titulo/);
  await ruim({ titulo: "x".repeat(121), secoes: [] }, /120/);
  await ruim({ titulo: "x", secoes: "a" }, /secoes: precisa ser uma lista/);
  await ruim({ titulo: "x", secoes: [{ tabela: { colunas: ["a", "b"], linhas: [[1]] } }] }, /1 células e a tabela tem 2/);
  await ruim({ titulo: "x", secoes: [{ grafico: { tipo: "pizza", rotulos: ["a"], valores: [1] } }] }, /barras/);
  await ruim({ titulo: "x", secoes: [{ grafico: { tipo: "barras", rotulos: ["a"], valores: [1, 2] } }] }, /mesmo tamanho/);
  await ruim({ titulo: "x", secoes: [{ tabela: { colunas: ["a"], linhas: [[NaN]] } }] }, /número inválido/);
  await ruim({ titulo: "x", secoes: [{ tabela: { colunas: ["a"], linhas: [[1]], formatos: ["inventado"] } }] }, /formatos/);
  await ruim({ titulo: "x", secoes: [{ tabela: { colunas: ["a"], linhas: [[1]], validacoes: [{ coluna: "b", valores: ["x"] }] } }] }, /não existe/);
  await ruim({ titulo: "x", secoes: [], data: 1 }, /data: precisa ser texto/);
  await ruim({ titulo: "x", secoes: [{ quebraPagina: "sim" }] }, /quebraPagina: precisa ser true ou false/);
  await ruim({ titulo: "x", secoes: [{ notas: "x".repeat(2001) }] }, /2000/);
  await ruim({ titulo: "x", secoes: [{ tabela: { colunas: ["Taxa (%)"], formatos: ["porcentagem"], total: true, linhas: [[0.5]] } }] }, /somável/);
  await assert.rejects(gerarArquivo({ raiz: r, pessoa: "../x", formato: "html", conteudo }), /pessoa inválida/);
  await assert.rejects(gerarArquivo({ raiz: r, pessoa: "ana", formato: "exe", conteudo }), /formato inválido/);
});

test("html: capa, metadados, sumário, quebra e gráfico em svg", async () => {
  const r = raiz();
  const html = htmlDoModelo(rico, lerTokens(r));
  assert.match(html, /<header class="capa">/);
  assert.match(html, /20 de outubro de 2026 · Equipe do escritório/);
  assert.match(html, /<nav class="sumario"/);
  assert.match(html, /<section class="quebra" id="s3">/);
  assert.match(html, /@bottom-right\{content:"Página " counter\(page\) " de " counter\(pages\)/);
  assert.match(html, /<svg/);
  assert.match(html, /data:image\/png;base64/);
  assert.doesNotMatch(html, /https?:\/\//);
  const f = await gerar(r, "html");
  assert.match(readFileSync(f.caminho, "utf8"), /Relatório de Outubro/);
});

test("html: texto escapado, números à direita e CSP", () => {
  const html = htmlDoModelo(conteudo, lerTokens(raiz()));
  assert.match(html, /<td class="n">120,5<\/td>/);
  assert.match(html, /&lt;b&gt;com&lt;\/b&gt;/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /\u0001/);
});

test("csv: BOM, ponto e vírgula, escape e sem fórmula", async () => {
  const r = raiz();
  const f = await gerar(r, "csv");
  const t = readFileSync(f.caminho, "utf8");
  assert.ok(t.startsWith("﻿"));
  assert.match(t, /Projeto;Horas/);
  assert.match(t, /Obra A;120,5/);
  assert.match(t, /"Obra; ""B""";80/);
  assert.match(t, /'=SOMA\(1\);3/);
  await assert.rejects(gerarArquivo({ raiz: r, pessoa: "ana", formato: "csv", conteudo: { titulo: "x", secoes: [{ paragrafos: ["a"] }] } }), /precisa de ao menos uma seção com tabela/);
});

test("docx, xlsx e pptx saem como zip válido", async () => {
  const r = raiz();
  for (const formato of ["docx", "xlsx", "pptx"]) {
    const f = await gerar(r, formato);
    assert.equal(readFileSync(f.caminho).subarray(0, 2).toString(), "PK", formato);
    assert.ok(f.bytes > 1000, formato);
  }
});

test("docx: capa, sumário, cabeçalho, rodapé, tabela e quebra", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "docx", conteudo: rico });
  const z = zipDe(f.caminho);
  const doc = xml(z, "word/document.xml");
  assert.match(doc, /TOC \\h \\o &quot;1-1&quot;/);
  assert.match(doc, /w:tblHeader/);
  assert.match(doc, /w:tblGrid/);
  assert.match(doc, /w:fill="2E3D38"/);
  assert.match(doc, /w:fill="ECECEC"/);
  assert.match(doc, /Heading1/);
  assert.match(doc, /w:br w:type="page"/);
  assert.match(doc, /w:pageBreakBefore/);
  assert.match(doc, /Instrument Serif/);
  assert.match(xml(z, "word/header1.xml"), /RELATÓRIO DE OUTUBRO/);
  assert.match(xml(z, "word/header1.xml"), /<w:drawing>/);
  const rodape = xml(z, "word/footer1.xml");
  assert.match(rodape, />PAGE</);
  assert.match(rodape, />SECTIONPAGES</);
  assert.match(xml(z, "word/settings.xml"), /w:updateFields/);
  assert.ok(Object.keys(z).some((n) => n.startsWith("word/media/") && n.endsWith(".png")));
  assert.match(xml(z, "docProps/core.xml"), /Equipe do escritório/);
});

test("xlsx: capa, filtro, painel congelado, formato e impressão", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "xlsx", conteudo: rico });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f.caminho);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["Resumo", "Horas", "Próximos passos", "Riscos", "Conclusão"]);
  const ws = wb.getWorksheet("Horas");
  let cabecalho = 0;
  ws.eachRow((row, n) => { if (row.getCell(1).value === "Projeto") cabecalho = n; });
  assert.ok(cabecalho > 1);
  assert.equal(ws.getRow(cabecalho).getCell(1).fill.fgColor.argb, "FF2E3D38");
  assert.equal(ws.getRow(cabecalho + 1).getCell(2).value, 120.5);
  // Coluna com decimal: duas casas fixas. "#,##0.##" deixava o ponto sobrando em número inteiro ("80.").
  assert.equal(ws.getRow(cabecalho + 1).getCell(2).numFmt, "#,##0.00");
  assert.equal(ws.getRow(cabecalho + 1).getCell(3).numFmt, "0.0%");
  const validacoes = Object.values(ws.dataValidations.model);
  assert.ok(validacoes.length >= 1);
  assert.ok(validacoes.every((v) => v.type === "list" && v.formulae[0] === '"Aberto,Em andamento,Concluído"'));
  assert.match(xml(zipDe(f.caminho), "xl/worksheets/sheet2.xml"), /<dataValidations count="1">/);
  assert.equal(ws.views[0].state, "frozen");
  assert.equal(ws.views[0].ySplit, cabecalho);
  assert.equal(ws.views[0].showGridLines, false);
  assert.equal(typeof ws.autoFilter, "string");
  assert.match(ws.autoFilter, /^A\d+:D\d+$/);
  assert.equal(ws.pageSetup.fitToWidth, 1);
  assert.equal(ws.pageSetup.printTitlesRow, `${cabecalho}:${cabecalho}`);
  assert.match(ws.headerFooter.oddFooter, /Página &P de &N/);
  assert.equal(ws.properties.tabColor.argb, "FF2E3D38");
  assert.ok(ws.model.merges.includes("A1:D1"));
});

test("total: soma número no pé e deixa porcentagem em branco", async () => {
  const c = { titulo: "Totais", secoes: [{ titulo: "Horas", tabela: { colunas: ["Projeto", "Horas", "Participação (%)"], formatos: ["texto", "numero", "porcentagem"], total: true, linhas: [["A", 10, 0.4], ["B", 20, 0.6]] } }] };
  const r = raiz();
  const html = htmlDoModelo(c, lerTokens(r));
  assert.match(html, /<tfoot><tr><td>Total<\/td><td class="n">30<\/td><td class="n"><\/td><\/tr><\/tfoot>/);
  const fx = await gerarArquivo({ raiz: r, pessoa: "ana", formato: "xlsx", conteudo: c });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(fx.caminho);
  const ws = wb.getWorksheet("Horas");
  let total = 0;
  ws.eachRow((row, n) => { if (row.getCell(1).value === "Total") total = n; });
  assert.ok(total > 2);
  const soma = ws.getRow(total).getCell(2).value;
  assert.equal(soma.result, 30);
  assert.match(soma.formula, /^SUM\(B\d+:B\d+\)$/);
  // Vazia de verdade: "" virava string compartilhada, e visualizador que lê o índice como número mostrava 1300%.
  assert.equal(ws.getRow(total).getCell(3).value, null);
  assert.equal(ws.getRow(total).getCell(3).fill.fgColor.argb, ws.getRow(total).getCell(2).fill.fgColor.argb);
  const fd = await gerarArquivo({ raiz: r, pessoa: "ana", formato: "docx", conteudo: c });
  const doc = xml(zipDe(fd.caminho), "word/document.xml");
  assert.match(doc, /<w:t[^>]*>Total<\/w:t>/);
  assert.match(doc, /<w:t[^>]*>30<\/w:t>/);
  const fp = await gerarArquivo({ raiz: r, pessoa: "ana", formato: "pptx", conteudo: c });
  const z = zipDe(fp.caminho);
  const slides = Object.keys(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map((n) => xml(z, n)).join("");
  assert.match(slides, /Total/);
  assert.match(slides, /30/);
  const fc = await gerarArquivo({ raiz: r, pessoa: "ana", formato: "csv", conteudo: c });
  assert.match(readFileSync(fc.caminho, "utf8"), /Total;30/);
});

test("docx: limite de 6 colunas e larguras fecham em 9412", async () => {
  const colunas = Array.from({ length: 20 }, (_, i) => `Coluna ${i + 1}`);
  const larga = { titulo: "Larga", secoes: [{ titulo: "Tabela", tabela: { colunas, linhas: [colunas.map((_, i) => i + 1)] } }] };
  await assert.rejects(gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "docx", conteudo: larga }), /no máximo 6 colunas/);
  const seis = { titulo: "Larga", secoes: [{ titulo: "Tabela", tabela: { colunas: colunas.slice(0, 6), linhas: [colunas.slice(0, 6).map((_, i) => i + 1)] } }] };
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "docx", conteudo: seis });
  const doc = xml(zipDe(f.caminho), "word/document.xml");
  const larguras = [...doc.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(larguras.length, 6);
  assert.ok(larguras.every((w) => w > 0));
  assert.equal(larguras.reduce((a, b) => a + b, 0), 9412);
});

test("docx: capa verde em seção própria, logo em fundo branco e página 1 no conteúdo", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "docx", conteudo: rico });
  const doc = xml(zipDe(f.caminho), "word/document.xml");
  assert.match(doc, /w:fill="2E3D38"/);
  assert.match(doc, /w:fill="FFFFFF"/);
  assert.match(doc, /w:trHeight w:val="1600" w:hRule="exact"/);
  assert.ok((doc.match(/<w:sectPr/g) || []).length >= 2);
  assert.match(doc, /w:pgMar[^>]*w:top="0"/);
});

test("html: barras negativas usam o eixo zero e largura real", () => {
  const html = htmlDoModelo({ titulo: "Saldo", secoes: [{ titulo: "Variação", grafico: { tipo: "barras", rotulos: ["A", "B"], valores: [-10, 20] } }] }, lerTokens(raiz()));
  assert.match(html, /-10/);
  assert.match(html, /<line[^>]*stroke="#7B7B7B"/);
  const larguras = [...html.matchAll(/<rect[^>]*width="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.ok(larguras.length >= 2 && larguras.every((w) => w > 0));
});

test("xlsx: célula longa ganha altura de linha", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "xlsx", conteudo: { titulo: "Longo", secoes: [{ titulo: "Texto", tabela: { colunas: ["Item", "Detalhe"], linhas: [["A", "palavra ".repeat(20)]] } }] } });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f.caminho);
  const ws = wb.getWorksheet("Texto");
  let cabecalho = 0;
  ws.eachRow((row, n) => { if (row.getCell(1).value === "Item") cabecalho = n; });
  assert.ok(cabecalho > 0);
  assert.ok(ws.getRow(cabecalho + 1).height > 19);
});

test("caminho, slug e sem sobrescrever", async () => {
  const r = raiz();
  const a = await gerar(r, "html", { nome: "Relatório Ótimo / 2026!" });
  const b = await gerar(r, "html", { nome: "Relatório Ótimo / 2026!" });
  const c = await gerar(r, "html");
  assert.match(a.relativo, /^arquivos\/\d{4}-\d{2}-\d{2}-relatorio-otimo-2026\.html$/);
  assert.match(b.relativo, /relatorio-otimo-2026-2\.html$/);
  assert.match(c.relativo, /relatorio-de-outubro\.html$/);
  assert.equal(a.caminho, join(r, "privado", "ana", a.relativo));
  assert.equal(a.formato, "html");
  assert.equal(readdirSync(join(r, "privado", "ana", "arquivos")).length, 3);
});

test("pdf: capa, sumário, cabeçalho e número de página", { skip: !CHROME }, async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "pdf", conteudo: rico });
  assert.equal(readFileSync(f.caminho).subarray(0, 4).toString(), "%PDF");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(readFileSync(f.caminho)), useSystemFonts: true }).promise;
  assert.ok(pdf.numPages >= 3);
  const paginas = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    paginas.push((await page.getTextContent()).items.map((it) => it.str).join(" "));
  }
  assert.match(paginas[0], /Relatório de Outubro/);
  assert.match(paginas[0], /20 de outubro de 2026 · Equipe do escritório/i);
  assert.doesNotMatch(paginas[0], /Página 1 de/);
  assert.match(paginas[1], /SUMÁRIO/);
  assert.match(paginas[1], /Página 2 de \d+/);
  assert.match(paginas[1], /RELATÓRIO DE OUTUBRO/);
});

test("tool gerar_arquivo pelo MCP devolve a linha MEDIA", async () => {
  const r = raiz();
  mkdirSync(join(r, "fila"), { recursive: true });
  const p = spawn(process.execPath, [join(MOTOR, "ops", "empresa", "brain-mcp.mjs")], { env: { ...process.env, BRAIN_RAIZ: r, BRAIN_PESSOA: "ana" }, stdio: ["pipe", "pipe", "inherit"] });
  try {
    const resposta = new Promise((ok) => p.stdout.once("data", (d) => ok(JSON.parse(String(d)))));
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "gerar_arquivo", arguments: { formato: "csv", conteudo } } }) + "\n");
    const { result } = await resposta;
    assert.equal(result.isError, false);
    const m = result.content[0].text.match(/^MEDIA:(.+)$/m);
    assert.ok(m && existsSync(m[1]) && m[1].startsWith(join(r, "privado", "ana", "arquivos")));
  } finally {
    p.kill();
  }
});

test("pptx: tabela longa continua em outros slides sem perder linhas", async () => {
  const linhas = Array.from({ length: 40 }, (_, i) => [`L${i + 1}`, i]);
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "pptx", conteudo: { titulo: "T", secoes: [{ titulo: "Longa", tabela: { colunas: ["a", "b"], linhas } }] } });
  const z = zipDe(f.caminho);
  const slides = Object.keys(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  const xmlSlides = slides.map((n) => xml(z, n)).join("");
  assert.equal(slides.length, 1 + 3);
  assert.match(xmlSlides, /Longa \(cont\.\)/);
  assert.match(xmlSlides, /2E3D38/);
  for (const i of [1, 14, 15, 40]) assert.match(xmlSlides, new RegExp(`<a:t>L${i}</a:t>`));
});

test("pptx: célula longa aumenta o número de slides e a numeração fecha", async () => {
  const linhas = Array.from({ length: 12 }, (_, i) => [`L${i + 1}`, "texto ".repeat(24)]);
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "pptx", conteudo: { titulo: "T", secoes: [{ titulo: "Longa", tabela: { colunas: ["Item", "Detalhe"], linhas } }] } });
  const z = zipDe(f.caminho);
  const slides = Object.keys(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  assert.ok(slides.length >= 3);
  const xmlSlides = slides.map((n) => xml(z, n)).join("");
  assert.match(xmlSlides, new RegExp(`/ ${String(slides.length).padStart(2, "0")}`));
  for (const i of [1, 12]) assert.match(xmlSlides, new RegExp(`<a:t>L${i}</a:t>`));
});

test("html: título não fecha o bloco de estilo", () => {
  const html = htmlDoModelo({ titulo: "</style><script>x</script>", secoes: [] }, lerTokens(raiz()));
  assert.doesNotMatch(html, /<\/style><script/i);
  assert.match(html, /\\3C \/style\\3E /i);
});

test("html: capa e cabeçalho respondem ao celular", () => {
  const html = htmlDoModelo(rico, lerTokens(raiz()));
  assert.match(html, /@media \(max-width:720px\)/);
  assert.match(html, /header \.topo\{flex-wrap:wrap/);
  assert.match(html, /header \.data\{white-space:normal/);
  assert.match(html, /header\.capa h1\{[^}]*max-width:none/);
});

test("pptx: capa, agenda, notas, rodapé e gráfico nativo", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "pptx", conteudo: pptxConteudo });
  const z = zipDe(f.caminho);
  const slides = Object.keys(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  assert.equal(slides.length, 1 + 1 + 3);
  assert.match(xml(z, "ppt/slides/slide2.xml"), /Agenda/);
  assert.match(xml(z, "ppt/slides/slide3.xml"), /Instrument Serif/);
  assert.match(xml(z, "ppt/slides/slide3.xml"), /03 \/ 05/);
  const notas = Object.keys(z).filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n)).map((n) => xml(z, n)).join("");
  assert.match(notas, /Falar do resumo\./);
  assert.ok(Object.keys(z).some((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n)));
  assert.match(xml(z, Object.keys(z).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))), /barChart/);
});

test("html: gráfico de linha em svg e formatos de célula", () => {
  const html = htmlDoModelo({
    titulo: "Evolução",
    secoes: [{ titulo: "Meses", grafico: { tipo: "linha", rotulos: ["Jan", "Fev"], valores: [10, 25] }, tabela: { colunas: ["Item", "Valor", "Data"], linhas: [["A", 1234.5, "2026-10-20"]], formatos: ["texto", "moeda", "data"] } }],
  }, lerTokens(raiz()));
  assert.match(html, /<polyline/);
  assert.match(html, /R\$\s*1\.234,50/);
  assert.match(html, /20\/10\/2026/);
});

test("pptx: gráfico de linha usa o gráfico nativo do PowerPoint", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "pptx", conteudo: { titulo: "Linha", secoes: [{ titulo: "Evolução", grafico: { tipo: "linha", rotulos: ["Jan", "Fev"], valores: [10, 25] } }] } });
  const z = zipDe(f.caminho);
  const grafico = Object.keys(z).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n));
  assert.ok(grafico);
  assert.match(xml(z, grafico), /lineChart/);
});

test("pptx: rótulo do gráfico mantém os decimais", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "pptx", conteudo: { titulo: "Horas", secoes: [{ titulo: "Gráfico", grafico: { tipo: "barras", rotulos: ["A"], valores: [168.5] } }] } });
  const z = zipDe(f.caminho);
  const grafico = Object.keys(z).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n));
  assert.ok(grafico);
  assert.match(xml(z, grafico), /#,##0\.00/);
});

test("xlsx: coluna só de inteiros sai sem casa decimal; gráfico de barras na ordem da tabela e com os valores guardados", async () => {
  const conteudo = { titulo: "Horas", secoes: [{ titulo: "Equipe", tabela: { colunas: ["Pessoa", "Dias"], linhas: [["Ana", 4], ["Bia", 5]] }, grafico: { tipo: "barras", titulo: "Horas", rotulos: ["Obra A", "Obra B"], valores: [133.28, 50] } }] };
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "xlsx", conteudo });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f.caminho);
  const ws = wb.worksheets[0];
  let cabecalho = 0;
  ws.eachRow((row, n) => { if (row.getCell(1).value === "Pessoa") cabecalho = n; });
  assert.equal(ws.getRow(cabecalho + 1).getCell(2).numFmt, "#,##0");
  const grafico = xml(zipDe(f.caminho), "xl/charts/chart1.xml");
  // Primeira linha da tabela em cima, e o eixo de valores embaixo.
  assert.match(grafico, /<c:catAx><c:axId val="10"\/><c:scaling><c:orientation val="maxMin"\/>/);
  assert.match(grafico, /<c:crosses val="max"\/>/);
  // Rótulos e valores em cache: quem não recalcula a planilha ainda vê os nomes.
  assert.match(grafico, /<c:strCache><c:ptCount val="2"\/><c:pt idx="0"><c:v>Obra A<\/c:v><\/c:pt>/);
  assert.match(grafico, /<c:numCache><c:formatCode>[^<]*<\/c:formatCode><c:ptCount val="2"\/><c:pt idx="0"><c:v>133.28<\/c:v><\/c:pt>/);
  // Eixo sem o ponto sobrando ("50.").
  assert.doesNotMatch(grafico, /#,##0\.##/);
});

test("xlsx: formato explícito de moeda e data", async () => {
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "xlsx", conteudo: { titulo: "Financeiro", secoes: [{ titulo: "Valores", tabela: { colunas: ["Item", "Valor", "Data"], linhas: [["A", 1234.5, "2026-10-20"]], formatos: ["texto", "moeda", "data"] } }] } });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f.caminho);
  const ws = wb.getWorksheet("Valores");
  let cabecalho = 0;
  ws.eachRow((row, n) => { if (row.getCell(1).value === "Item") cabecalho = n; });
  assert.equal(ws.getRow(cabecalho + 1).getCell(2).numFmt, '"R$" #,##0.00');
  assert.ok(ws.getRow(cabecalho + 1).getCell(3).value instanceof Date);
  assert.equal(ws.getRow(cabecalho + 1).getCell(3).numFmt, "dd/mm/yyyy");
});

test("html e xlsx: linha de total soma só as colunas numéricas", async () => {
  const conteudo = { titulo: "Total", secoes: [{ titulo: "Horas", tabela: { colunas: ["Projeto", "Horas", "Participação (%)"], linhas: [["A", 10, 0.4], ["B", 20, 0.6]], total: true } }] };
  const html = htmlDoModelo(conteudo, lerTokens(raiz()));
  assert.match(html, /<tfoot>/);
  assert.match(html, />Total</);
  assert.match(html, />30</);
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "xlsx", conteudo });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f.caminho);
  const ws = wb.getWorksheet("Horas");
  let linhaTotal = 0;
  ws.eachRow((row, n) => { if (row.getCell(1).value === "Total") linhaTotal = n; });
  assert.ok(linhaTotal > 1);
  assert.equal(ws.getRow(linhaTotal).getCell(2).value.result, 30);
  assert.equal(ws.getRow(linhaTotal).getCell(3).value, null);
});

test("xlsx: gráfico nativo, dados do gráfico e relação de desenho", async () => {
  const c = { titulo: "Gráfico", secoes: [{ titulo: "Horas", tabela: { colunas: ["Projeto", "Horas"], linhas: [["A", 10], ["B", 20]], total: true }, grafico: { tipo: "barras", titulo: "Horas por projeto", rotulos: ["A", "B"], valores: [10, 20] } }] };
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "xlsx", conteudo: c });
  const z = zipDe(f.caminho);
  const chart = xml(z, "xl/charts/chart1.xml");
  assert.match(chart, /<c:barChart>/);
  assert.match(chart, /'Horas'!\$A\$\d+:\$A\$\d+/);
  assert.match(chart, /Horas por projeto/);
  assert.match(xml(z, "xl/drawings/drawing1.xml"), /<c:chart r:id="rId1"\/>/);
  assert.match(xml(z, "xl/worksheets/_rels/sheet1.xml.rels"), /drawing1\.xml/);
  assert.match(xml(z, "xl/worksheets/sheet1.xml"), /<drawing r:id="rId1"\/>/);
  assert.match(xml(z, "[Content_Types].xml"), /drawingml\.chart\+xml/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f.caminho);
  const ws = wb.getWorksheet("Horas");
  let item = false, valor = false, numero = false, oculta = false, linhaTotal = 0;
  ws.eachRow((row, n) => {
    if (row.getCell(1).value === "Item" && row.getCell(2).value === "Valor") { item = true; oculta = row.hidden === true; }
    if (row.getCell(1).value === "Total" && row.getCell(2).value?.result === 30) { valor = true; linhaTotal = n; }
    if (row.getCell(1).value === "A" && row.getCell(2).value === 10 && row.getCell(2).numFmt === "#,##0") numero = true;
  });
  assert.ok(item && valor && numero && oculta);
  assert.match(xml(z, "xl/drawings/drawing1.xml"), new RegExp(`<xdr:row>${linhaTotal}</xdr:row>`));
});

test("xlsx: gráfico de linha também sai nativo", async () => {
  const c = { titulo: "Linha", secoes: [{ titulo: "Evolução", grafico: { tipo: "linha", rotulos: ["Jan", "Fev"], valores: [10, 25] } }] };
  const f = await gerarArquivo({ raiz: raiz(), pessoa: "ana", formato: "xlsx", conteudo: c });
  const z = zipDe(f.caminho);
  const chart = Object.keys(z).find((n) => /^xl\/charts\/chart\d+\.xml$/.test(n));
  assert.ok(chart);
  assert.match(xml(z, chart), /<c:lineChart>/);
});

test("tokens editados à mão não quebram a geração; logo jpg usa o mime e a proporção reais", async () => {
  const { dimensoesImagem } = await import("./arquivos.mjs");
  const r = raiz();
  const arq = join(r, "Resources", "design", "tokens.json");
  const t = JSON.parse(readFileSync(arq, "utf8"));
  // jpg 200x50 mínimo: SOI + SOF0
  const sof = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 50, 0, 200, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  assert.deepEqual(dimensoesImagem(sof), { w: 200, h: 50 });
  writeFileSync(join(r, "Resources", "design", "logo.jpg"), sof);
  writeFileSync(arq, JSON.stringify({ ...t, cores: { ...t.cores, verde: "#112233", laranja: "fora do padrão" }, fontes: { ...t.fontes, titulo: "Times New Roman", tituloEstilo: "normal" }, logo: "Resources/design/logo.jpg" }));
  const k = lerTokens(r);
  assert.equal(k.cores.laranja, "#CB6D31");
  assert.match(k.logoUri, /^data:image\/jpeg;base64,/);
  assert.deepEqual(k.logoDim, { w: 200, h: 50 });
  const html = htmlDoModelo(conteudo, k);
  assert.match(html, /#112233/);
  assert.match(html, /header img\{height:28px;width:auto/);
  const a = await gerar(r, "html");
  assert.ok(existsSync(a.caminho));
  assert.ok((await gerar(r, "pptx")).bytes > 0);
});
