// Lê texto de PDF, Word, planilha, apresentação e texto puro. Dois alcances:
// `arquivos/...` é a área privada da pessoa; o resto é a pasta do brain, com as regras do `ler`.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import ExcelJS from "exceljs";
import { caminhoDaEmpresa, textoDe } from "../empresa/brain.mjs";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SAIDA = 60_000;
const MAX_LINHAS_PLANILHA = 2000;

function recusa() {
  return new Error("fora do alcance");
}

export function caminhoPrivado(raiz, pessoa, caminho) {
  const rel = caminho.trim().replaceAll("\\", "/");
  const partes = rel.split("/");
  if (partes.some((p) => !p || p === "." || p === ".." || p.startsWith(".") || /[\u0000-\u001f\u007f]/.test(p)) || partes.length < 2) throw recusa();
  const base = join(raiz, "privado", pessoa, "arquivos");
  const abs = join(raiz, "privado", pessoa, rel);
  if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error(`não existe: ${rel}`);
  const real = relative(realpathSync(base), realpathSync(abs));
  if (real.startsWith("..") || real === "") throw recusa();
  return abs;
}

export function caminhoDe(raiz, pessoa, caminho) {
  if (typeof caminho !== "string") throw recusa();
  return /^arquivos\//.test(caminho.trim().replaceAll("\\", "/")) ? caminhoPrivado(raiz, pessoa, caminho) : caminhoDaEmpresa(raiz, pessoa, caminho);
}

const decodificar = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// Texto de um XML do Office: um parágrafo (</w:p>, </a:p>) por linha.
function textoXml(xml) {
  return xml.replace(/<(?:w:tab|a:tab)\b[^>]*\/>/g, "\t").replace(/<\/(?:w:p|a:p)>|<(?:w:br|a:br)\b[^>]*\/>/g, "\n")
    .replace(/<[^>]+>/g, "").split("\n").map((l) => decodificar(l).trimEnd()).filter(Boolean).join("\n");
}

function abrirZip(buf) {
  try { return unzipSync(new Uint8Array(buf)); } catch { throw new Error("arquivo corrompido ou não é um documento Office"); }
}

function docx(buf) {
  const z = abrirZip(buf);
  if (!z["word/document.xml"]) throw new Error("arquivo corrompido: sem word/document.xml");
  return { paginas: [textoXml(strFromU8(z["word/document.xml"]))], rotulo: null };
}

function pptx(buf) {
  const z = abrirZip(buf);
  const nomes = Object.keys(z).map((n) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(n)).filter(Boolean).sort((a, b) => a[1] - b[1]);
  if (!nomes.length) throw new Error("arquivo corrompido: sem slides");
  return { paginas: nomes.map((m) => textoXml(strFromU8(z[m[0]]))), rotulo: "slide" };
}

async function xlsx(buf) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw new Error("planilha corrompida ou protegida"); }
  const paginas = wb.worksheets.map((ws) => {
    const linhas = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (linhas.length >= MAX_LINHAS_PLANILHA) return;
      const cel = [];
      for (let i = 1; i <= row.cellCount; i++) {
        const v = row.getCell(i).value;
        cel.push(v == null ? "" : String(v instanceof Date ? v.toISOString() : typeof v === "object" ? (v.result ?? v.text ?? v.richText?.map((r) => r.text).join("") ?? "") : v).replace(/[\t\r\n]+/g, " "));
      }
      linhas.push(cel.join("\t"));
    });
    return `[planilha ${ws.name}]\n${linhas.join("\n")}${ws.rowCount > MAX_LINHAS_PLANILHA ? `\n(cortado: ${MAX_LINHAS_PLANILHA} linhas de ${ws.rowCount})` : ""}`;
  });
  return { paginas, rotulo: null };
}

async function pdf(buf) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let doc;
  try {
    doc = await getDocument({ data: new Uint8Array(buf), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  } catch (e) {
    throw new Error(e?.name === "PasswordException" ? "PDF protegido por senha" : "PDF corrompido ou inválido");
  }
  const paginas = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      const c = await pg.getTextContent();
      let t = "";
      for (const it of c.items) t += it.str + (it.hasEOL ? "\n" : "");
      paginas.push(t.trim());
    }
  } finally { await doc.destroy(); }
  if (!paginas.some(Boolean)) throw new Error("PDF sem texto (provavelmente escaneado); peça a imagem das páginas");
  return { paginas, rotulo: "página" };
}

function cortar({ paginas, rotulo }) {
  const partes = [];
  let total = 0;
  let usadas = 0;
  for (let i = 0; i < paginas.length; i++) {
    const p = (rotulo ? `--- ${rotulo} ${i + 1} ---\n` : "") + paginas[i];
    if (total + p.length > MAX_SAIDA) {
      if (!usadas) { partes.push(p.slice(0, MAX_SAIDA)); usadas = 1; }
      break;
    }
    partes.push(p);
    total += p.length + 2;
    usadas++;
  }
  const saida = partes.join("\n\n");
  return usadas < paginas.length ? `${saida}\n\n(cortado: ${usadas} ${rotulo ? `${rotulo}s` : "partes"} de ${paginas.length})` : saida;
}

export async function lerDocumento({ raiz, pessoa, caminho }) {
  const abs = caminhoDe(raiz, pessoa, caminho);
  if (statSync(abs).size > MAX_BYTES) throw new Error("arquivo passa de 20 MB");
  const ext = abs.split(".").pop().toLowerCase();
  if (["csv", "txt", "md"].includes(ext)) return cortar({ paginas: [textoDe(raiz, pessoa, abs)], rotulo: null });
  const buf = readFileSync(abs);
  const leitores = { pdf, docx, xlsx, pptx };
  if (!leitores[ext]) throw new Error("formato não suportado (use pdf, docx, xlsx, pptx, csv, txt ou md)");
  return cortar(await leitores[ext](buf));
}
