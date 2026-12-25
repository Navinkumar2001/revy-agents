// Lê texto de PDF, Word, planilha, apresentação e texto puro. Dois alcances:
// `arquivos/...` é a área privada da pessoa; o resto é a pasta do brain, com as regras do `ler`.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import ExcelJS from "exceljs";
import { caminhoDaEmpresa, textoDe } from "../empresa/brain.mjs";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_DESCOMPRIMIDO = 100 * 1024 * 1024;
const MAX_CELULAS_MESCLADAS = 100_000;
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
  return xml.replace(/<(?:w:tab|a:tab)\b[^<>]*\/>/g, "\t").replace(/<\/(?:w:p|a:p)>|<(?:w:br|a:br)\b[^<>]*\/>/g, "\n")
    .replace(/<[^<>]+>/g, "").split("\n").map((l) => decodificar(l).trimEnd()).filter(Boolean).join("\n");
}

// Documento de fora: a primeira passada só soma o que o zip declara, a segunda descomprime o que `querer` pede. O fflate corta a
// parte no tamanho declarado, então declarar menos não passa do teto.
function abrirZip(buf, querer = () => true) {
  const dados = new Uint8Array(buf);
  let total = 0;
  try {
    unzipSync(dados, { filter: (f) => { if (querer(f.name)) total += f.originalSize; return false; } });
    if (total <= MAX_DESCOMPRIMIDO) return unzipSync(dados, { filter: (f) => querer(f.name) });
  } catch { throw new Error("arquivo corrompido ou não é um documento Office"); }
  throw new Error("arquivo grande demais depois de aberto");
}

function docx(buf) {
  const z = abrirZip(buf, (n) => n === "word/document.xml");
  if (!z["word/document.xml"]) throw new Error("arquivo corrompido: sem word/document.xml");
  return { paginas: [textoXml(strFromU8(z["word/document.xml"]))], rotulo: null };
}

const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;
function pptx(buf) {
  const z = abrirZip(buf, (n) => SLIDE.test(n));
  const nomes = Object.keys(z).map((n) => SLIDE.exec(n)).filter(Boolean).sort((a, b) => a[1] - b[1]);
  if (!nomes.length) throw new Error("arquivo corrompido: sem slides");
  return { paginas: nomes.map((m) => textoXml(strFromU8(z[m[0]]))), rotulo: "slide" };
}

// O ExcelJS cria um objeto por célula de cada intervalo (mescla, validação, nome): "A1:XFD1048576" num arquivo de 5 KB acabava com
// a memória. Para ler o texto só a mescla interessa, e até um teto de células.
const colunaDe = (l) => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
function semIntervaloEnorme(z) {
  let celulas = 0;
  const cabe = (tag) => {
    const m = /\sref="([A-Z]{1,3})(\d{1,7}):([A-Z]{1,3})(\d{1,7})"/.exec(tag);
    const area = m ? (Math.abs(colunaDe(m[3]) - colunaDe(m[1])) + 1) * (Math.abs(m[4] - m[2]) + 1) : Infinity;
    if (celulas + area > MAX_CELULAS_MESCLADAS) return "";
    celulas += area;
    return tag;
  };
  for (const n of Object.keys(z)) {
    if (/xl\/(?:workbook|worksheets\/)/.test(n)) z[n] = strToU8(strFromU8(z[n]).replace(/<mergeCell\b[^<>]*>/g, cabe).replace(/<(\/?)definedName\b/g, "<$1nome"));
  }
  return z;
}

async function xlsx(buf) {
  const wb = new ExcelJS.Workbook();
  const z = semIntervaloEnorme(abrirZip(buf));
  try { await wb.xlsx.load(Buffer.from(zipSync(z, { level: 0 })), { ignoreNodes: ["dataValidations"] }); } catch { throw new Error("planilha corrompida ou protegida"); }
  const tabelas = wb.worksheets.map((ws) => {
    const linhas = [];
    let tamanho = 0, total = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      total++;
      if (linhas.length >= MAX_LINHAS_PLANILHA || tamanho > MAX_SAIDA) return; // passou da saída: o resto seria cortado de todo jeito
      const cel = [];
      for (let i = 1; i <= row.cellCount; i++) {
        const v = row.getCell(i).value;
        cel.push(v == null ? "" : String(v instanceof Date ? v.toISOString() : typeof v === "object" ? (v.result ?? v.text ?? v.richText?.map((r) => r.text).join("") ?? "") : v).replace(/[\t\r\n]+/g, " "));
      }
      tamanho += linhas[linhas.push({ n: row.number, texto: cel.join("\t") }) - 1].texto.length + 1;
    });
    return { cabeca: `[planilha ${ws.name}]\n`, linhas, total };
  });
  return { tabelas };
}

const textoPuro = (texto) => ({ paginas: [texto], rotulo: null });

// As linhas de um CSV; a quebra dentro de um campo entre aspas não separa linha. Guarda só as que podem caber e conta o resto.
function csv(texto, comAspas = true) {
  if (texto.length <= MAX_SAIDA) return textoPuro(texto);
  const linhas = [];
  let de = 0, tamanho = 0, total = 0, dentro = false;
  const fechar = (ate) => {
    total++;
    if (tamanho <= MAX_SAIDA) tamanho += linhas[linhas.push({ n: total, texto: texto.slice(de, ate) }) - 1].texto.length + 1;
    de = ate + 1;
  };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === "\n" && !dentro) fechar(i);
    else if (c !== '"' || !comAspas) continue;
    else if (!dentro) dentro = i === de || ",;\t".includes(texto[i - 1]); // aspa no meio do campo (cano de 5") é texto
    else if (texto[i + 1] === '"') i++;
    else dentro = false;
  }
  if (dentro) return csv(texto, false); // aspa que nunca fecha: vale a quebra de linha
  if (de < texto.length) fechar(texto.length);
  return { tabelas: [{ cabeca: "", linhas, total }] };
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

// O corte sempre diz, no fim, quanto veio e de quanto: sem isso o agente trata o pedaço como o arquivo inteiro.
const avisoDeCorte = (veio, unidade, total, resto = "") => `(cortado: ${veio === 1 ? "veio" : "vieram"} ${veio} ${unidade}${veio === 1 ? "" : "s"} de ${total}${resto})`;

function cortar({ paginas, rotulo }) {
  const partes = [];
  let total = 0;
  for (let i = 0; i < paginas.length; i++) {
    const cabeca = rotulo ? `--- ${rotulo} ${i + 1} ---\n` : "", p = cabeca + paginas[i];
    if (total + p.length > MAX_SAIDA) {
      if (!i) partes.push(p.slice(0, MAX_SAIDA), avisoDeCorte(MAX_SAIDA - cabeca.length, "caractere", paginas[i].length, rotulo ? `, ${rotulo} 1` : ""));
      if (paginas.length > 1) partes.push(avisoDeCorte(i || 1, rotulo, paginas.length));
      break;
    }
    partes.push(p);
    total += p.length + 2;
  }
  return partes.join("\n\n");
}

// Planilha e CSV: só linhas inteiras. `n` é o número da linha no arquivo; `total`, quantas ele tem (`linhas` traz só as que podem caber).
function cortarTabelas(tabelas) {
  const partes = [];
  let usado = 0;
  for (const { cabeca, linhas, total } of tabelas) {
    let texto = cabeca, k = 0;
    const cabe = (s) => usado + texto.length + s.length <= MAX_SAIDA;
    for (; k < linhas.length; k++) {
      const linha = (k ? "\n" : "") + linhas[k].texto;
      if (!cabe(linha)) break;
      texto += linha;
    }
    const encheu = k < linhas.length || !cabe("");
    if (encheu && !k && partes.length) break;
    if (!k && linhas.length) texto += `${linhas[0].texto.slice(0, MAX_SAIDA - cabeca.length)}\n${avisoDeCorte(1, "linha", total, `, e a linha ${linhas[0].n} veio pela metade`)}`;
    else if (k < total) texto += `\n${avisoDeCorte(k, "linha", total, `, até a linha ${linhas[k - 1].n}`)}`;
    partes.push(texto);
    usado += texto.length + 2;
    if (encheu) break;
  }
  if (partes.length < tabelas.length) partes.push(avisoDeCorte(partes.length, "planilha", tabelas.length));
  return partes.join("\n\n");
}

export async function lerDocumento({ raiz, pessoa, caminho }) {
  const abs = caminhoDe(raiz, pessoa, caminho);
  if (statSync(abs).size > MAX_BYTES) throw new Error("arquivo passa de 20 MB");
  const ext = abs.split(".").pop().toLowerCase();
  const leitores = { pdf, docx, xlsx, pptx }, textos = { csv, txt: textoPuro, md: textoPuro };
  if (!leitores[ext] && !textos[ext]) throw new Error("formato não suportado (use pdf, docx, xlsx, pptx, csv, txt ou md)");
  const lido = textos[ext] ? textos[ext](textoDe(raiz, pessoa, abs)) : await leitores[ext](readFileSync(abs));
  return lido.tabelas ? cortarTabelas(lido.tabelas) : cortar(lido);
}
