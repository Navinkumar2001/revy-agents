// Design por pessoa: tema de PPTX, resumo, gravação só depois do sim e isolamento entre pessoas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import PptxGenJS from "pptxgenjs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { gerarArquivo, lerTokens } from "./arquivos.mjs";
import { contraste, coresDoDesign, designDoExemplo, guardarDesign, problemasDeContraste, temaDoPptx } from "./design.mjs";
import { lerDocumento } from "./documentos.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";

const LOGO = join(raizDoMotor(), "ops", "arquivos", "teste", "design", "logo.png");

function raiz() {
  const r = mkdtempSync(join(tmpdir(), "design-"));
  mkdirSync(join(r, "privado", "ana", "arquivos"), { recursive: true });
  mkdirSync(join(r, "privado", "beto", "arquivos"), { recursive: true });
  return r;
}

// PPTX de teste com tema próprio: troca o theme1.xml de um PPTX gerado de verdade e põe um logo no modelo de slide.
async function pptxDeTeste({ cores = { dk2: "1E2A5A", accent1: "D4145A", accent2: "F2A900" }, titulo = "Montserrat", texto = "Lato", logo = true } = {}) {
  const p = new PptxGenJS();
  p.defineSlideMaster({ title: "M", objects: logo ? [{ image: { path: LOGO, x: 0.3, y: 0.2, w: 1, h: 0.4 } }] : [] });
  p.addSlide({ masterName: "M" }).addText("Olá", { x: 1, y: 1, w: 3, h: 1 });
  const z = unzipSync(new Uint8Array(await p.write({ outputType: "nodebuffer" })));
  let xml = strFromU8(z["ppt/theme/theme1.xml"]);
  for (const [k, v] of Object.entries(cores)) xml = xml.replace(new RegExp(`(<a:${k}>)<a:srgbClr val="[0-9A-F]{6}"/>`), `$1<a:srgbClr val="${v}"/>`);
  xml = xml.replace(/(<a:majorFont><a:latin typeface=")[^"]*/, `$1${titulo}`).replace(/(<a:minorFont><a:latin typeface=")[^"]*/, `$1${texto}`);
  z["ppt/theme/theme1.xml"] = strToU8(xml);
  return Buffer.from(zipSync(z));
}
const poe = (r, pessoa, nome, bytes) => { writeFileSync(join(r, "privado", pessoa, "arquivos", nome), bytes); return `arquivos/${nome}`; };

test("tema do PPTX: cores e fontes vêm do XML e o logo óbvio do modelo de slide", async () => {
  const t = temaDoPptx(await pptxDeTeste());
  assert.equal(t.cores.dk2, "1E2A5A".replace(/^/, "#"));
  assert.equal(t.cores.accent1, "#D4145A");
  assert.equal(t.cores.lt1, "#FFFFFF");
  assert.deepEqual(t.fontes, { titulo: "Montserrat", texto: "Lato" });
  assert.equal(t.logo?.ext, "png");
  assert.equal(temaDoPptx(await pptxDeTeste({ logo: false })).logo, null);
});

test("cores do design: principal escura, destaque visível sobre ela, tudo com contraste", async () => {
  const { cores } = coresDoDesign(temaDoPptx(await pptxDeTeste()).cores);
  assert.equal(cores.verde, "#1E2A5A");
  assert.equal(cores.laranja, "#F2A900");
  assert.deepEqual(problemasDeContraste(cores), []);
  // tema com cor "escura" clara demais: escurece e avisa em vez de gerar página ilegível
  const claro = coresDoDesign({ dk1: "#888888", lt1: "#FFFFFF", dk2: "#99CCFF", lt2: "#EEEEEE", accent1: "#AAD4FF" });
  assert.ok(contraste(claro.cores.verde, "#FFFFFF") >= 4.5);
  assert.ok(claro.avisos.some((a) => /escureci/.test(a)));
  assert.deepEqual(problemasDeContraste(claro.cores), []);
});

test("PPTX inválido, zip bomb e arquivo que não é zip voltam como erro claro", async () => {
  assert.throws(() => temaDoPptx(Buffer.from("isto não é um pptx")), /não é um PPTX/);
  assert.throws(() => temaDoPptx(Buffer.from(zipSync({ "a.txt": strToU8("x") }))), /não tem modelo de slide/);
  const bomba = Buffer.from(zipSync({ "ppt/media/vazio.bin": new Uint8Array(40 * 1024 * 1024) }, { level: 9 }));
  assert.ok(bomba.length < 1024 * 1024);
  assert.throws(() => temaDoPptx(bomba), /grande ou comprimido demais/);
  const muitos = {};
  for (let i = 0; i < 3100; i++) muitos[`ppt/media/f${i}.txt`] = new Uint8Array(1);
  assert.throws(() => temaDoPptx(Buffer.from(zipSync(muitos))), /grande ou comprimido demais/);
});

test("design_do_exemplo: PPTX mostra o tema; PDF manda perguntar as cores; sem caminho mostra o que está em uso", async () => {
  const r = raiz();
  const pptx = poe(r, "ana", "recebido-2026-12-14-modelo.pptx", await pptxDeTeste());
  const saida = await designDoExemplo({ raiz: r, pessoa: "ana", caminho: pptx });
  assert.match(saida, /#1E2A5A/);
  assert.match(saida, /texto Lato, títulos Montserrat/);
  assert.match(saida, /Logo: tirado do modelo/);
  assert.match(saida, /guardar_design/);
  const pdf = poe(r, "ana", "recebido-2026-12-14-antigo.pdf", "%PDF-1.4 x");
  assert.match(await designDoExemplo({ raiz: r, pessoa: "ana", caminho: pdf }), /Não invente: pergunte/);
  assert.match(await designDoExemplo({ raiz: r, pessoa: "ana" }), /design padrão do sistema/);
  assert.match(await designDoExemplo({ raiz: r, pessoa: "ana", caminho: poe(r, "ana", "recebido-2026-12-14-logo.png", readFileSync(LOGO)) }), /Se for o logo/);
});

test("guardar_design: sem sim só mostra o resumo; com sim grava tokens, logo e o exemplo na área da pessoa", async () => {
  const r = raiz();
  const pptx = poe(r, "ana", "recebido-2026-12-14-modelo.pptx", await pptxDeTeste());
  const previa = guardarDesign({ raiz: r, pessoa: "ana", exemplo: pptx });
  assert.match(previa, /^PRÉVIA, nada foi guardado/);
  assert.ok(!existsSync(join(r, "privado", "ana", "design", "tokens.json")));
  assert.equal(lerTokens(r, "ana").origem, "padrao");
  // confirmar sem ter mostrado a mesma coisa não grava
  assert.throws(() => guardarDesign({ raiz: r, pessoa: "ana", exemplo: pptx, marca: "Outra", confirmado: true }), /mostre o resumo à pessoa/);
  assert.ok(!existsSync(join(r, "privado", "ana", "design", "tokens.json")));
  const feito = guardarDesign({ raiz: r, pessoa: "ana", exemplo: pptx, confirmado: true });
  assert.match(feito, /Design guardado/);
  const t = JSON.parse(readFileSync(join(r, "privado", "ana", "design", "tokens.json"), "utf8"));
  assert.equal(t.cores.verde, "#1E2A5A");
  assert.equal(t.fontes.texto, "Lato");
  assert.equal(t.logo, "privado/ana/design/logo.png");
  assert.ok(existsSync(join(r, "privado", "ana", "design", "logo.png")));
  assert.deepEqual(readdirSync(join(r, "privado", "ana", "arquivos", "exemplos")), ["modelo.pptx"]);
  assert.match(await lerDocumento({ raiz: r, pessoa: "ana", caminho: "arquivos/exemplos/modelo.pptx" }), /Olá/);
  // a prévia vale uma vez
  assert.throws(() => guardarDesign({ raiz: r, pessoa: "ana", exemplo: pptx, confirmado: true }), /mostre o resumo/);
  const k = lerTokens(r, "ana");
  assert.equal(k.origem, "pessoa");
  assert.ok(k.logoUri);
  // e a apresentação sai com o design dela
  const html = readFileSync((await gerarArquivo({ raiz: r, pessoa: "ana", formato: "html", conteudo: { modelo: "apresentacao", titulo: "X", secoes: [{ titulo: "A", paragrafos: ["b"] }] } })).caminho, "utf8");
  assert.match(html, /\.pg\.escuro\{background:#1E2A5A/);
  assert.match(html, /class="logo" src="data:image\/png/);
});

test("guardar_design: a prévia vence depois de uma hora e correção da pessoa entra no resumo", () => {
  const r = raiz();
  const pedido = { raiz: r, pessoa: "ana", cores: { verde: "#202020", laranja: "#FFB000" }, fontes: { texto: "Verdana" }, marca: "Casa Alfa" };
  assert.match(guardarDesign(pedido, 1000), /#202020/);
  assert.throws(() => guardarDesign({ ...pedido, confirmado: true }, 1000 + 61 * 60 * 1000), /mostre o resumo/);
  guardarDesign(pedido, 5000);
  guardarDesign({ ...pedido, confirmado: true }, 6000);
  const k = lerTokens(r, "ana");
  assert.equal(k.marca, "Casa Alfa");
  assert.equal(k.fontes.texto, "Verdana");
  assert.equal(k.cores.verde, "#202020");
  // corrigir só uma cor mantém o resto do que já estava guardado
  const novo = { raiz: r, pessoa: "ana", cores: { laranja: "#00FFAA" } };
  guardarDesign(novo, 7000); guardarDesign({ ...novo, confirmado: true }, 8000);
  const k2 = lerTokens(r, "ana");
  assert.equal(k2.cores.laranja, "#00FFAA");
  assert.equal(k2.cores.verde, "#202020");
  assert.equal(k2.marca, "Casa Alfa");
});

test("guardar_design valida cor, fonte, marca, tamanho e caminho antes de qualquer coisa", async () => {
  const r = raiz();
  const g = (p) => guardarDesign({ raiz: r, pessoa: "ana", ...p });
  assert.throws(() => g({}), /diga de onde vem o design/);
  assert.throws(() => g({ cores: { verde: "azul" } }), /#RRGGBB/);
  assert.throws(() => g({ cores: { verde: "#12345" } }), /#RRGGBB/);
  assert.throws(() => g({ cores: { verde: "#fff; x" } }), /#RRGGBB/);
  assert.throws(() => g({ cores: { rosa: "#FFFFFF" } }), /não existe/);
  assert.throws(() => g({ cores: [] }), /objeto/);
  assert.throws(() => g({ fontes: { texto: "a;b{}" } }), /nome de fonte/);
  assert.throws(() => g({ fontes: { texto: "x".repeat(41) } }), /nome de fonte/);
  assert.throws(() => g({ fontes: { tituloEstilo: "oblique" } }), /normal/);
  assert.throws(() => g({ marca: 5 }), /texto/);
  assert.throws(() => g({ cores: { verde: "#EEEEEE" } }), /não ficam legíveis/);
  assert.throws(() => g({ cores: { texto: "#FAFAFA" } }), /não ficam legíveis/);
  assert.throws(() => g({ logo: "arquivos/nao-existe.png" }), /não existe/);
  assert.throws(() => g({ logo: "Resources/design/logo.png" }), /só arquivos da sua pasta privada/);
  assert.throws(() => g({ logo: "../beto/arquivos/x.png" }), /só arquivos da sua pasta privada/);
  assert.throws(() => g({ logo: "arquivos/../../beto/arquivos/x.png" }), /fora do alcance/);
  assert.throws(() => g({ logo: poe(r, "ana", "falso.png", "não é imagem") }), /imagem png, jpg ou webp/);
  assert.throws(() => g({ logo: poe(r, "ana", "grande.png", Buffer.concat([readFileSync(LOGO), Buffer.alloc(5 * 1024 * 1024)])) }), /passa de 5 MB/);
  assert.throws(() => g({ exemplo: poe(r, "ana", "x.pdf", "%PDF-1.4") }), /só PPTX tem tema/);
  assert.throws(() => g({ exemplo: poe(r, "ana", "ruim.pptx", "texto") }), /não é um PPTX/);
  assert.throws(() => guardarDesign({ raiz: r, pessoa: "../beto", cores: { verde: "#202020" } }), /pessoa inválida/);
  assert.throws(() => guardarDesign({ raiz: r, pessoa: "Ana", cores: { verde: "#202020" } }), /pessoa inválida/);
  assert.ok(!existsSync(join(r, "privado", "ana", "design", "tokens.json")));
});

test("pessoa nunca lê nem grava o design de outra", async () => {
  const r = raiz();
  const dela = poe(r, "ana", "recebido-2026-12-14-logo.png", readFileSync(LOGO));
  const doBeto = poe(r, "beto", "recebido-2026-12-14-logo.png", readFileSync(LOGO));
  const pedido = (pessoa, logo) => ({ raiz: r, pessoa, cores: { verde: pessoa === "ana" ? "#202020" : "#003366" }, logo });
  guardarDesign(pedido("ana", dela)); guardarDesign({ ...pedido("ana", dela), confirmado: true });
  // beto não alcança o arquivo da ana, nem pelo caminho dela nem subindo pasta
  for (const caminho of [dela, "arquivos/../../ana/arquivos/recebido-2026-12-14-logo.png", "privado/ana/arquivos/recebido-2026-12-14-logo.png", "arquivos/../../ana/design/logo.png"]) {
    if (caminho === dela) continue;
    assert.throws(() => guardarDesign({ raiz: r, pessoa: "beto", cores: { verde: "#003366" }, logo: caminho }), /fora do alcance|só arquivos|não existe/);
  }
  await assert.rejects(designDoExemplo({ raiz: r, pessoa: "beto", caminho: "arquivos/../../ana/design/tokens.json" }), /fora do alcance|não existe/);
  guardarDesign(pedido("beto", doBeto)); guardarDesign({ ...pedido("beto", doBeto), confirmado: true });
  assert.equal(lerTokens(r, "ana").cores.verde, "#202020");
  assert.equal(lerTokens(r, "beto").cores.verde, "#003366");
  assert.equal(JSON.parse(readFileSync(join(r, "privado", "beto", "design", "tokens.json"), "utf8")).logo, "privado/beto/design/logo.png");
  assert.match(await designDoExemplo({ raiz: r, pessoa: "beto" }), /#003366/);
  assert.doesNotMatch(await designDoExemplo({ raiz: r, pessoa: "beto" }), /#202020/);
});

test("link simbólico na pasta do design apontando para fora não vale", { skip: process.platform === "win32" }, () => {
  const r = raiz();
  const fora = mkdtempSync(join(tmpdir(), "fora-"));
  mkdirSync(join(fora, "d"));
  writeFileSync(join(fora, "d", "tokens.json"), JSON.stringify({ cores: { verde: "#010101" } }));
  symlinkSync(join(fora, "d"), join(r, "privado", "ana", "design"));
  assert.equal(lerTokens(r, "ana").origem, "padrao");
});

// Pelo servidor MCP de verdade: a pessoa vem de BRAIN_PESSOA, nunca do pedido.
async function chamar(r, pessoa, chamadas) {
  const p = spawn(process.execPath, [join(raizDoMotor(), "ops", "empresa", "brain-mcp.mjs")], { env: { ...process.env, BRAIN_RAIZ: r, BRAIN_PESSOA: pessoa }, stdio: ["pipe", "pipe", "inherit"] });
  const linhas = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  try {
    const saidas = [];
    for (const [i, c] of chamadas.entries()) {
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i + 1, method: "tools/call", params: { name: c[0], arguments: c[1] } }) + "\n");
      saidas.push((JSON.parse((await linhas.next()).value)).result);
    }
    return saidas;
  } finally { p.kill(); }
}

test("MCP: guardar_design e design_do_exemplo, com o sim no meio, e a pessoa certa", async () => {
  const r = raiz();
  const pptx = poe(r, "ana", "recebido-2026-12-14-modelo.pptx", await pptxDeTeste());
  const [ver, previa, sem, feito] = await chamar(r, "ana", [
    ["design_do_exemplo", { caminho: pptx }],
    ["guardar_design", { exemplo: pptx }],
    ["guardar_design", { exemplo: pptx, confirmado: false }],
    ["guardar_design", { exemplo: pptx, confirmado: true }],
  ]);
  assert.match(ver.content[0].text, /#1E2A5A/);
  assert.match(previa.content[0].text, /^PRÉVIA/);
  assert.match(sem.content[0].text, /^PRÉVIA/);
  assert.match(feito.content[0].text, /Design guardado/);
  assert.equal(lerTokens(r, "ana").origem, "pessoa");
  assert.equal(lerTokens(r, "beto").origem, "padrao");
  const [alheio] = await chamar(r, "beto", [["guardar_design", { exemplo: pptx, confirmado: true }]]);
  assert.equal(alheio.isError, true);
  assert.equal(lerTokens(r, "beto").origem, "padrao");
});
