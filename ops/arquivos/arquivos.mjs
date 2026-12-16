// Gera PDF, HTML, Word, planilha, CSV e apresentação a partir de um conteúdo
// estruturado, com o design de Resources/design/tokens.json. Só escreve em
// privado/<pessoa>/arquivos/.
import { lerCliente } from "../comum/cliente.mjs";
import { comoRelatorio, htmlApresentacao } from "./apresentacao.mjs";
import { caminhoDe } from "./documentos.mjs";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, HeightRule, ImageRun, PageBreak, PageNumber, Packer, Paragraph, SectionType, ShadingType, Table, TableCell, TableLayoutType, TableOfContents, TableRow, TextRun, VerticalAlign, WidthType } from "docx";
import ExcelJS from "exceljs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import PptxGenJS from "pptxgenjs";

export const FORMATOS = ["pdf", "html", "docx", "xlsx", "csv", "pptx"];
const MAX_BYTES = 50 * 1024 * 1024;
const TEMPO_CHROME = 60_000;
const MAX_CARACTERES = 2_000_000;

const LIMITES = { titulo: 120, subtitulo: 200, data: 40, autor: 120, rodape: 120, secoes: 30, paragrafos: 50, itens: 100, texto: 5000, notas: 2000, colunas: 20, linhas: 2000, celula: 500, legenda: 200, barras: 30, validacoes: 10, valores: 30 };
const FORMATOS_CELULA = ["texto", "numero", "moeda", "porcentagem", "data"];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ehObjeto = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const semHash = (c) => c.replace("#", "");

let gasto = 0;
const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function texto(v, campo, max, { vazio = false } = {}) {
  if (typeof v !== "string") throw new Error(`${campo}: precisa ser texto`);
  v = v.replace(CONTROLE, "");
  gasto += v.length;
  if (gasto > MAX_CARACTERES) throw new Error("conteudo: passa de 2 milhões de caracteres");
  if (!vazio && !v.trim()) throw new Error(`${campo}: não pode ficar vazio`);
  if (v.length > max) throw new Error(`${campo}: passa de ${max} caracteres`);
  return v;
}

function lista(v, campo, max) {
  if (!Array.isArray(v)) throw new Error(`${campo}: precisa ser uma lista`);
  if (v.length > max) throw new Error(`${campo}: passa de ${max} itens`);
  return v;
}

function booleano(v, campo) {
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") throw new Error(`${campo}: precisa ser true ou false`);
  return v;
}

export const MODELOS = ["relatorio", "apresentacao"];
const AP = { detalhes: 4, linhas: 4, numeros: 4, colunas: 5, pares: 8, conclusao: 300, paragrafos: 3, itens: 8, texto: 700 };

// Objeto com campos de texto obrigatórios e opcionais, cada um com o seu limite.
function campos(x, campo, obrigatorios, opcionais = {}) {
  if (!ehObjeto(x)) throw new Error(`${campo}: precisa ser um objeto com ${Object.keys(obrigatorios).join(" e ")}`);
  const r = {};
  for (const [k, max] of Object.entries(obrigatorios)) r[k] = texto(x[k], `${campo}.${k}`, max).trim();
  for (const [k, max] of Object.entries(opcionais)) if (x[k] !== undefined) r[k] = texto(x[k], `${campo}.${k}`, max).trim();
  return r;
}

// Apresentação: cada seção é uma página 16:9 de tamanho fixo. O que não cabe volta como erro para o agente
// dividir em outra seção, em vez de sair cortado. Tabela longa continua sozinha na página seguinte.
const BLOCOS = ["tabela", "grafico", "numeros", "colunas", "pares", "preco", "foto", "fotoLado", "mosaico"];
const IMAGENS = { texto: 400, itens: 3, paragrafos: 2, mosaicoMin: 2, mosaicoMax: 4, bytes: 12 * 1024 * 1024 };

// Referência a uma imagem da pasta da empresa: só o caminho relativo e a legenda. O arquivo é aberto
// depois (resolverImagens), porque a validação não conhece a pasta.
function imagemRef(x, campo) {
  if (!ehObjeto(x)) throw new Error(`${campo}: precisa ser um objeto com arquivo (caminho da imagem na pasta da empresa) e legenda opcional`);
  const arquivo = texto(x.arquivo, `${campo}.arquivo`, 240).trim().replaceAll("\\", "/");
  if (arquivo.startsWith("/") || /^[A-Za-z]:/.test(arquivo) || /^[a-z][a-z0-9+.-]*:/i.test(arquivo)) throw new Error(`${campo}.arquivo: use o caminho relativo à pasta da empresa (como o brain__listar mostra), nunca um caminho completo nem um link`);
  if (arquivo.split("/").some((p) => p === "..")) throw new Error(`${campo}.arquivo: o caminho não pode subir de pasta (..); use o caminho a partir da pasta da empresa`);
  const ext = arquivo.slice(arquivo.lastIndexOf(".") + 1).toLowerCase();
  if (!Object.hasOwn(MIMES, ext)) throw new Error(`${campo}.arquivo: a imagem precisa ser ${Object.keys(MIMES).join(", ")}; esse formato não serve`);
  const r = { arquivo };
  if (x.legenda !== undefined) r.legenda = texto(x.legenda, `${campo}.legenda`, 120).trim();
  return r;
}
function conferirPaginas(secoes) {
  secoes.forEach((s, i) => {
    const n = `secoes[${i}]`, blocos = BLOCOS.filter((b) => s[b]);
    if (s.tipo === "divisoria") {
      if (!s.titulo) throw new Error(`${n}: divisória precisa de titulo`);
      if (blocos.length || s.paragrafos || s.itens || s.conclusao) throw new Error(`${n}: divisória leva só rotulo e titulo`);
      return;
    }
    if (blocos.length > 1) throw new Error(`${n}: uma página leva um bloco só (${blocos.join(" e ")}); divida em outra seção`);
    if (s.foto && (s.paragrafos || s.itens || s.conclusao)) throw new Error(`${n}: foto inteira leva só rotulo, titulo e a legenda da foto; para texto use fotoLado, ou outra seção`);
    if (s.fotoLado && s.conclusao) throw new Error(`${n}: foto com texto ao lado não leva conclusao; ponha a frase em um parágrafo`);
    if (s.mosaico && s.itens) throw new Error(`${n}: mosaico não leva itens; use um parágrafo`);
    const maxP = s.fotoLado ? IMAGENS.paragrafos : s.mosaico ? 1 : blocos.length ? 2 : AP.paragrafos;
    if ((s.paragrafos?.length ?? 0) > maxP) throw new Error(`${n}.paragrafos: até ${maxP} por página${blocos.length ? " com " + blocos[0] : ""}; divida em outra seção`);
    s.paragrafos?.forEach((p, j) => { if (s.fotoLado && p.length > IMAGENS.texto) throw new Error(`${n}.paragrafos[${j}]: ao lado da foto cabem até ${IMAGENS.texto} caracteres; corte ou use uma foto inteira e outra seção para o texto`); if (p.length > AP.texto) throw new Error(`${n}.paragrafos[${j}]: na apresentação, até ${AP.texto} caracteres; corte ou divida`); });
    const maxI = s.fotoLado ? IMAGENS.itens : blocos.length ? 4 : AP.itens;
    if ((s.itens?.length ?? 0) > maxI) throw new Error(`${n}.itens: até ${maxI} por página${blocos.length ? " com " + blocos[0] : ""}; divida em outra seção`);
  });
}

function colunaNumerica(linhas, j) {
  const vals = linhas.map((l) => l[j]).filter((v) => v !== "" && v !== null && v !== undefined);
  return vals.length > 0 && vals.every((v) => typeof v === "number");
}

export function validarConteudo(c) {
  gasto = 0;
  if (!ehObjeto(c)) throw new Error("conteudo: precisa ser um objeto com titulo e secoes");
  const saida = { titulo: texto(c.titulo, "titulo", LIMITES.titulo).trim(), secoes: [] };
  if (c.subtitulo !== undefined) saida.subtitulo = texto(c.subtitulo, "subtitulo", LIMITES.subtitulo).trim();
  if (c.data !== undefined) saida.data = texto(c.data, "data", LIMITES.data).trim();
  if (c.autor !== undefined) saida.autor = texto(c.autor, "autor", LIMITES.autor).trim();
  if (c.rodape !== undefined) saida.rodape = texto(c.rodape, "rodape", LIMITES.rodape).trim();
  if (c.capa !== undefined) saida.capa = booleano(c.capa, "capa");
  if (c.sumario !== undefined) saida.sumario = booleano(c.sumario, "sumario");
  if (c.modelo !== undefined) {
    if (!MODELOS.includes(c.modelo)) throw new Error(`modelo: use ${MODELOS.map((m) => `"${m}"`).join(" ou ")}`);
    saida.modelo = c.modelo;
  }
  if (c.rotulo !== undefined) saida.rotulo = texto(c.rotulo, "rotulo", LIMITES.subtitulo).trim();
  if (c.detalhes !== undefined) saida.detalhes = lista(c.detalhes, "detalhes", AP.detalhes).map((d, j) => campos(d, `detalhes[${j}]`, { rotulo: 40, texto: 120 }));
  if (c.encerramento !== undefined) {
    const e = c.encerramento;
    if (!ehObjeto(e)) throw new Error("encerramento: precisa ser um objeto com titulo");
    saida.encerramento = campos(e, "encerramento", { titulo: 160 }, { nome: 80 });
    if (e.linhas !== undefined) saida.encerramento.linhas = lista(e.linhas, "encerramento.linhas", AP.linhas).map((l, j) => texto(l, `encerramento.linhas[${j}]`, 120).trim());
  }
  lista(c.secoes, "secoes", LIMITES.secoes).forEach((s, i) => {
    const n = `secoes[${i}]`;
    if (!ehObjeto(s)) throw new Error(`${n}: precisa ser um objeto`);
    const sec = {};
    if (s.titulo !== undefined) sec.titulo = texto(s.titulo, `${n}.titulo`, LIMITES.titulo).trim();
    if (s.quebraPagina !== undefined) sec.quebraPagina = booleano(s.quebraPagina, `${n}.quebraPagina`);
    else if (s.quebra !== undefined) sec.quebraPagina = booleano(s.quebra, `${n}.quebra`);
    if (s.notas !== undefined) sec.notas = texto(s.notas, `${n}.notas`, LIMITES.notas).trim();
    if (s.rotulo !== undefined) sec.rotulo = texto(s.rotulo, `${n}.rotulo`, 60).trim();
    if (s.tipo !== undefined) {
      if (s.tipo !== "divisoria") throw new Error(`${n}.tipo: só existe "divisoria"`);
      sec.tipo = s.tipo;
    }
    if (s.escuro !== undefined) sec.escuro = booleano(s.escuro, `${n}.escuro`);
    if (s.conclusao !== undefined) sec.conclusao = texto(s.conclusao, `${n}.conclusao`, AP.conclusao).trim();
    if (s.numeros !== undefined) sec.numeros = lista(s.numeros, `${n}.numeros`, AP.numeros).map((x, j) => {
      const r = campos(x, `${n}.numeros[${j}]`, { valor: 24, rotulo: 60 }, { detalhe: 160 });
      if (x.destaque !== undefined) r.destaque = booleano(x.destaque, `${n}.numeros[${j}].destaque`);
      return r;
    });
    if (s.colunas !== undefined) sec.colunas = lista(s.colunas, `${n}.colunas`, AP.colunas).map((x, j) => campos(x, `${n}.colunas[${j}]`, { titulo: 80 }, { rotulo: 40, texto: 300 }));
    if (s.pares !== undefined) sec.pares = lista(s.pares, `${n}.pares`, AP.pares).map((x, j) => campos(x, `${n}.pares[${j}]`, { termo: 60, texto: 240 }));
    if (s.preco !== undefined) {
      const p = s.preco;
      if (!ehObjeto(p)) throw new Error(`${n}.preco: precisa ser um objeto com linhas e total`);
      sec.preco = {
        linhas: lista(p.linhas ?? [], `${n}.preco.linhas`, AP.linhas).map((x, j) => campos(x, `${n}.preco.linhas[${j}]`, { rotulo: 80, valor: 40 })),
        total: campos(p.total, `${n}.preco.total`, { rotulo: 80, valor: 40 }),
      };
      if (p.nota !== undefined) sec.preco.nota = texto(p.nota, `${n}.preco.nota`, 240).trim();
    }
    if (s.paragrafos !== undefined) sec.paragrafos = lista(s.paragrafos, `${n}.paragrafos`, LIMITES.paragrafos).map((p, j) => texto(p, `${n}.paragrafos[${j}]`, LIMITES.texto));
    if (s.itens !== undefined) sec.itens = lista(s.itens, `${n}.itens`, LIMITES.itens).map((p, j) => texto(p, `${n}.itens[${j}]`, LIMITES.celula));
    if (s.tabela !== undefined) {
      const t = s.tabela;
      if (!ehObjeto(t)) throw new Error(`${n}.tabela: precisa ser um objeto com colunas e linhas`);
      const colunas = lista(t.colunas, `${n}.tabela.colunas`, LIMITES.colunas).map((k, j) => texto(k, `${n}.tabela.colunas[${j}]`, LIMITES.celula));
      if (!colunas.length) throw new Error(`${n}.tabela.colunas: precisa de ao menos uma coluna`);
      const linhas = lista(t.linhas, `${n}.tabela.linhas`, LIMITES.linhas).map((l, j) => {
        lista(l, `${n}.tabela.linhas[${j}]`, colunas.length);
        if (l.length !== colunas.length) throw new Error(`${n}.tabela.linhas[${j}]: tem ${l.length} células e a tabela tem ${colunas.length} colunas`);
        return l.map((v, k) => {
          if (typeof v === "number") {
            if (!Number.isFinite(v)) throw new Error(`${n}.tabela.linhas[${j}][${k}]: número inválido`);
            return v;
          }
          return texto(v, `${n}.tabela.linhas[${j}][${k}]`, LIMITES.celula, { vazio: true });
        });
      });
      sec.tabela = { colunas, linhas };
      if (t.legenda !== undefined) sec.tabela.legenda = texto(t.legenda, `${n}.tabela.legenda`, LIMITES.legenda).trim();
      if (t.formatos !== undefined) {
        const formatos = lista(t.formatos, `${n}.tabela.formatos`, LIMITES.colunas);
        if (formatos.length !== colunas.length) throw new Error(`${n}.tabela.formatos: tem ${formatos.length} formatos e a tabela tem ${colunas.length} colunas`);
        sec.tabela.formatos = formatos.map((f, j) => {
          if (!FORMATOS_CELULA.includes(f)) throw new Error(`${n}.tabela.formatos[${j}]: use ${FORMATOS_CELULA.join(", ")}`);
          return f;
        });
      }
      if (t.validacoes !== undefined) {
        sec.tabela.validacoes = lista(t.validacoes, `${n}.tabela.validacoes`, LIMITES.validacoes).map((v, j) => {
          const campo = `${n}.tabela.validacoes[${j}]`;
          if (!ehObjeto(v)) throw new Error(`${campo}: precisa ser um objeto com coluna e valores`);
          const coluna = typeof v.coluna === "number" ? v.coluna : texto(v.coluna, `${campo}.coluna`, LIMITES.celula);
          const indice = typeof coluna === "number" ? coluna : colunas.indexOf(coluna);
          if (!Number.isInteger(indice) || indice < 0 || indice >= colunas.length) throw new Error(`${campo}.coluna: "${coluna}" não existe nas colunas da tabela`);
          const valores = lista(v.valores, `${campo}.valores`, LIMITES.valores).map((x, k) => texto(x, `${campo}.valores[${k}]`, 60));
          if (!valores.length) throw new Error(`${campo}.valores: precisa de ao menos uma opção`);
          if (valores.some((x) => /[",\r\n]/.test(x))) throw new Error(`${campo}.valores: opção com vírgula ou aspas não é aceita`);
          if (valores.join(",").length > 220) throw new Error(`${campo}.valores: a lista passa de 220 caracteres`);
          return { coluna: indice, valores };
        });
      }
      if (t.total !== undefined) {
        sec.tabela.total = booleano(t.total, `${n}.tabela.total`);
        const formatos = formatosDaTabela(sec.tabela);
        if (sec.tabela.total && !colunas.some((_, j) => colunaNumerica(linhas, j) && formatos[j] !== "porcentagem")) throw new Error(`${n}.tabela.total: a tabela precisa de ao menos uma coluna numérica somável`);
      }
      // Na apresentação: linhas em negrito (subtotal), a última como resultado (faixa escura) e a nota de premissas.
      if (t.destaques !== undefined) sec.tabela.destaques = lista(t.destaques, `${n}.tabela.destaques`, LIMITES.linhas).map((x, j) => {
        if (!Number.isInteger(x) || x < 0 || x >= linhas.length) throw new Error(`${n}.tabela.destaques[${j}]: use o número da linha, de 0 a ${linhas.length - 1}`);
        return x;
      });
      if (t.resultado !== undefined) sec.tabela.resultado = booleano(t.resultado, `${n}.tabela.resultado`);
      if (t.nota !== undefined) sec.tabela.nota = texto(t.nota, `${n}.tabela.nota`, 600).trim();
    }
    if (s.grafico !== undefined) {
      const g = s.grafico;
      if (!ehObjeto(g)) throw new Error(`${n}.grafico: precisa ser um objeto`);
      if (g.tipo !== "barras" && g.tipo !== "linha") throw new Error(`${n}.grafico.tipo: use "barras" ou "linha"`);
      const rotulos = lista(g.rotulos, `${n}.grafico.rotulos`, LIMITES.barras).map((r, j) => texto(r, `${n}.grafico.rotulos[${j}]`, 60));
      const valores = lista(g.valores, `${n}.grafico.valores`, LIMITES.barras);
      if (!rotulos.length) throw new Error(`${n}.grafico.rotulos: precisa de ao menos um rótulo`);
      if (valores.length !== rotulos.length) throw new Error(`${n}.grafico: ${rotulos.length} rótulos e ${valores.length} valores; precisam ser do mesmo tamanho`);
      valores.forEach((v, j) => { if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${n}.grafico.valores[${j}]: precisa ser número`); });
      sec.grafico = { tipo: g.tipo, rotulos, valores };
      if (g.titulo !== undefined) sec.grafico.titulo = texto(g.titulo, `${n}.grafico.titulo`, LIMITES.titulo).trim();
      if (g.legenda !== undefined) sec.grafico.legenda = texto(g.legenda, `${n}.grafico.legenda`, LIMITES.legenda).trim();
    }
    if (s.foto !== undefined) sec.foto = imagemRef(s.foto, `${n}.foto`);
    if (s.fotoLado !== undefined) {
      sec.fotoLado = imagemRef(s.fotoLado, `${n}.fotoLado`);
      if (s.fotoLado.lado !== undefined) {
        if (s.fotoLado.lado !== "esquerda" && s.fotoLado.lado !== "direita") throw new Error(`${n}.fotoLado.lado: use "esquerda" ou "direita"`);
        sec.fotoLado.lado = s.fotoLado.lado;
      }
    }
    if (s.mosaico !== undefined) {
      const fotos = lista(s.mosaico, `${n}.mosaico`, IMAGENS.mosaicoMax);
      if (fotos.length < IMAGENS.mosaicoMin) throw new Error(`${n}.mosaico: precisa de ${IMAGENS.mosaicoMin} a ${IMAGENS.mosaicoMax} fotos; com uma só use foto ou fotoLado`);
      sec.mosaico = fotos.map((f, j) => imagemRef(f, `${n}.mosaico[${j}]`));
    }
    saida.secoes.push(sec);
  });
  if (saida.modelo === "apresentacao") conferirPaginas(saida.secoes);
  return saida;
}

const MIMES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const MIMES_FONTE = { woff2: ["font/woff2", "woff2"], woff: ["font/woff", "woff"], ttf: ["font/ttf", "truetype"], otf: ["font/otf", "opentype"] };

// Largura e altura de png, jpg ou webp lendo o cabeçalho; null se não reconhece.
export function dimensoesImagem(b) {
  const d = medir(b);
  return d && d.w > 0 && d.h > 0 ? d : null;
}

function medir(b) {
  try {
    if (b.subarray(1, 4).toString() === "PNG") return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i < b.length - 9;) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
        i += 2 + (m === 0xff || (m >= 0xd0 && m <= 0xd9) || m === 0x01 ? -1 : b.readUInt16BE(i + 2));
      }
    }
    if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") {
      const t = b.subarray(12, 16).toString();
      if (t === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
      if (t === "VP8L") { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
      if (t === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    }
  } catch { /* cabeçalho curto */ }
  return null;
}

const imagemUri = (arquivo, mime) => (existsSync(arquivo) ? `data:${mime};base64,${readFileSync(arquivo).toString("base64")}` : null);

export const FAMILIA = /^[A-Za-z][A-Za-z0-9 -]{0,39}$/, HEX = /^#[0-9A-Fa-f]{6}$/;
export const CORES_RESERVA = { verde: "#2E3D38", verdeMedio: "#4C665E", marrom: "#615142", marromEscuro: "#2C2216", laranja: "#CB6D31", fundo: "#ECECEC", superficie: "#FFFFFF", texto: "#0F0F0F", textoSecundario: "#7B7B7B", borda: "#E7E7E7" };

// Design neutro embutido: vale quando nem a pessoa nem a instalação têm tokens.json (instalação nova não dá erro).
export const TOKENS_PADRAO = Object.freeze({
  cores: Object.freeze({ verde: "#1F2A3A", verdeMedio: "#3E566B", marrom: "#4A4A4A", marromEscuro: "#1C1C1C", laranja: "#C8641E", fundo: "#EEF0F2", superficie: "#FFFFFF", texto: "#111111", textoSecundario: "#6B6B6B", borda: "#DDE0E3" }),
  fontes: Object.freeze({ texto: "Arial", titulo: "Georgia", tituloEstilo: "normal" }),
});

// Pasta do design da pessoa, dentro da área privada dela. Só o nome validado de pessoa entra no caminho.
export const pastaDoDesign = (raiz, pessoa) => join(raiz, "privado", pessoa, "design");
const PESSOA = /^[a-z][a-z0-9-]*$/;
// Realpath da pasta sai de privado/<pessoa>/ (link para fora não vale): devolve o caminho se for seguro, senão null.
function pastaSegura(raiz, pessoa) {
  if (typeof pessoa !== "string" || !PESSOA.test(pessoa)) return null;
  const pasta = pastaDoDesign(raiz, pessoa);
  if (!existsSync(join(pasta, "tokens.json"))) return null;
  try {
    const base = realpathSync(join(raiz, "privado", pessoa));
    const rel = relative(base, realpathSync(pasta));
    return rel === "design" ? pasta : null;
  } catch { return null; }
}

// Quem manda no design, nesta ordem: o da pessoa (privado/<pessoa>/design), o da instalação (Resources/design)
// e o padrão embutido. Um agente chamado em nome de uma pessoa nunca olha a pasta de outra.
export function lerTokens(raiz, pessoa) {
  const daPessoa = pastaSegura(raiz, pessoa);
  if (daPessoa) { try { return { ...lerTokensDe(raiz, daPessoa, true), origem: "pessoa" }; } catch { /* arquivo ilegível: cai para o próximo */ } }
  const pasta = join(raiz, "Resources", "design");
  if (existsSync(join(pasta, "tokens.json"))) return { ...lerTokensDe(raiz, pasta, false), origem: "instalacao" };
  return { ...lerTokensDe(raiz, null, false, TOKENS_PADRAO), origem: "padrao" };
}

// O tokens.json é editado à mão no repositório: campo fora do padrão cai no valor de reserva
// em vez de virar lixo no CSS, no ARGB da planilha ou na fonte do slide.
// `pessoal`: o logo e as fontes só valem dentro da pasta do design da pessoa.
function lerTokensDe(raiz, pasta, pessoal, dados) {
  const t = dados ?? JSON.parse(readFileSync(join(pasta, "tokens.json"), "utf8"));
  const dentro = (p) => { try { return !relative(realpathSync(pasta), realpathSync(p)).startsWith(".."); } catch { return false; } };
  const logoRel = typeof t.logo === "string" ? t.logo : "";
  const logoAbs = logoRel && pasta ? join(raiz, logoRel) : null;
  const tem = logoAbs && !logoRel.includes("..") && existsSync(logoAbs) && (!pessoal || dentro(logoAbs));
  const logo = tem ? logoAbs : null;
  const mime = tem ? MIMES[logo.slice(logo.lastIndexOf(".") + 1).toLowerCase()] : null;
  const fonte = (rel) => {
    if (!pasta || typeof rel !== "string" || rel.includes("..") || /^[\\/]/.test(rel)) return null;
    const p = join(pasta, rel), ext = p.slice(p.lastIndexOf(".") + 1).toLowerCase();
    const mf = MIMES_FONTE[ext];
    const uri = mf && (!pessoal || (existsSync(p) && dentro(p))) ? imagemUri(p, mf[0]) : null;
    return uri ? { uri, formato: mf[1] } : null;
  };
  const f = t.fontes ?? {}, e = t.espacamento ?? {};
  const familia = (v, reserva) => (FAMILIA.test(v ?? "") ? v : reserva);
  const passo = (v, reserva) => (Number.isInteger(v) && v >= 0 && v <= 80 ? v : reserva);
  const cor = (k) => (HEX.test(t.cores?.[k] ?? "") ? t.cores[k].toUpperCase() : CORES_RESERVA[k]);
  return {
    ...t,
    cores: Object.fromEntries(Object.keys(CORES_RESERVA).map((k) => [k, cor(k)])),
    fontes: {
      texto: familia(f.texto, "sans-serif"), titulo: familia(f.titulo, "serif"),
      tituloEstilo: f.tituloEstilo === "italic" ? "italic" : "normal",
      rotuloEspacamento: /^\d(?:\.\d{1,2})?em$/.test(f.rotuloEspacamento ?? "") ? f.rotuloEspacamento : "0.08em",
    },
    espacamento: { pagina: passo(e.pagina, 32), secao: passo(e.secao, 24), bloco: passo(e.bloco, 12) },
    logoArquivo: tem && mime ? logo : null,
    logoUri: tem && mime ? imagemUri(logo, mime) : null,
    logoDim: tem && mime ? dimensoesImagem(readFileSync(logo)) : null,
    marca: typeof t.marca === "string" && t.marca.trim() ? t.marca.trim().slice(0, 60) : null,
    fonteTexto: fonte(f.arquivos?.texto),
    fonteTitulo: fonte(f.arquivos?.titulo),
  };
}

// Abre as imagens das peças de foto e põe o data URI em `uri`. O caminho passa pelas regras do brain__ler
// (caminhoDe, a mesma do ler_documento): as pastas da empresa que esta pessoa pode ver e os anexos dela (arquivos/...), nunca privado/ de outra pessoa
// nem projeto alheio. Fora do alcance responde igual a "não achei", para não revelar que o arquivo existe.
// A mensagem de erro é para o agente repassar sem o caminho técnico ao usuário final.
export function resolverImagens(c, raiz, pessoa) {
  const abrir = (ref, campo) => {
    let real;
    try { real = caminhoDe(raiz, pessoa, ref.arquivo); }
    catch { throw new Error(`${campo}: não achei essa imagem na pasta da empresa ("${ref.arquivo}"). Use brain__listar para achar o nome certo, o arquivos/... do anexo se a pessoa mandou a foto no chat, ou troque a peça por uma sem foto. Ao usuário, diga só que não encontrou a foto, sem citar o caminho.`); }
    const b = readFileSync(real);
    if (b.length > IMAGENS.bytes) throw new Error(`${campo}: a imagem passa de ${IMAGENS.bytes / 1024 / 1024} MB; use uma versão menor`);
    if (!dimensoesImagem(b)) throw new Error(`${campo}: esse arquivo não é uma imagem que eu consiga abrir; use outra foto`);
    const ext = ref.arquivo.slice(ref.arquivo.lastIndexOf(".") + 1).toLowerCase();
    ref.uri = `data:${MIMES[ext]};base64,${b.toString("base64")}`;
  };
  c.secoes.forEach((s, i) => {
    if (s.foto) abrir(s.foto, `secoes[${i}].foto`);
    if (s.fotoLado) abrir(s.fotoLado, `secoes[${i}].fotoLado`);
    s.mosaico?.forEach((f, j) => abrir(f, `secoes[${i}].mosaico[${j}]`));
  });
}

const ehNumero = (v) => typeof v === "number";
const temCapa = (c) => c.capa ?? Boolean(c.data || c.autor);
const comSumario = (c) => c.sumario ?? (temCapa(c) && c.secoes.filter((s) => s.titulo).length >= 3);
const dataCapa = (c) => c.data ?? (temCapa(c) ? new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" }).format(new Date()) : undefined);

function dataBr(v) {
  const m = typeof v === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}

function fmt(v, formato) {
  if (!ehNumero(v)) return formato === "data" ? dataBr(v) : v;
  if (formato === "moeda") return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (formato === "porcentagem") return `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  return v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

function formatosDaTabela(t) {
  return t.colunas.map((_, j) => {
    if (t.formatos?.[j]) return t.formatos[j];
    const preenchidas = t.linhas.map((l) => l[j]).filter((v) => v !== "" && v !== null && v !== undefined);
    if (!preenchidas.length || !preenchidas.every(ehNumero)) return "texto";
    const cab = String(t.colunas[j]).toLowerCase();
    if (/%|percent|participa/.test(cab) && preenchidas.every((v) => v >= 0 && v <= 1)) return "porcentagem";
    if (/r\$|preço|preco|receita/.test(cab)) return "moeda";
    return "numero";
  });
}

function totaisTabela(t) {
  if (!t.total) return null;
  const formatos = formatosDaTabela(t);
  return t.colunas.map((_, j) => {
    if (formatos[j] === "porcentagem" || !colunaNumerica(t.linhas, j)) return null;
    const soma = t.linhas.reduce((s, l) => s + l[j], 0);
    return Math.round(soma * 1e6) / 1e6;
  });
}

const numerica = (formato) => formato === "numero" || formato === "moeda" || formato === "porcentagem";
const fmtEixo = (v) => v.toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) >= 10 ? 0 : 1 });

function svgGrafico(g, k) {
  const { texto: t, textoSecundario, borda, verdeMedio } = k.cores;
  if (g.tipo === "linha") {
    const largura = 640, altura = 240, esq = 54, dir = 26, topo = 22, base = 42;
    const min = Math.min(0, ...g.valores), max = Math.max(0, ...g.valores) || 1, faixa = max - min || 1;
    const px = (i) => esq + (i * (largura - esq - dir)) / Math.max(1, g.rotulos.length - 1);
    const py = (v) => topo + (1 - (v - min) / faixa) * (altura - topo - base);
    const ancora = (i) => (i === 0 ? "start" : i === g.rotulos.length - 1 ? "end" : "middle");
    const grade = [0, 0.25, 0.5, 0.75, 1].map((p) => {
      const y = topo + p * (altura - topo - base), v = max - p * faixa;
      return `<line x1="${esq}" y1="${y.toFixed(1)}" x2="${largura - dir}" y2="${y.toFixed(1)}" stroke="${borda}" stroke-width="1"/>`
        + `<text x="${esq - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="${textoSecundario}">${esc(fmtEixo(v))}</text>`;
    }).join("");
    const pontos = g.valores.map((v, i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(" ");
    const linha = `<polyline points="${pontos}" fill="none" stroke="${verdeMedio}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    const bolinhas = g.valores.map((v, i) => `<circle cx="${px(i).toFixed(1)}" cy="${py(v).toFixed(1)}" r="4" fill="${verdeMedio}"/>`).join("");
    const valores = g.valores.map((v, i) => `<text x="${px(i).toFixed(1)}" y="${(py(v) - 10).toFixed(1)}" text-anchor="${ancora(i)}" font-size="10" fill="${textoSecundario}">${esc(fmt(v))}</text>`).join("");
    const rotulos = g.rotulos.map((r, i) => `<text x="${px(i).toFixed(1)}" y="${altura - 18}" text-anchor="${ancora(i)}" font-size="10" fill="${t}">${esc(String(r).length > 14 ? `${String(r).slice(0, 13)}…` : r)}</text>`).join("");
    return `<svg viewBox="0 0 ${largura} ${altura}" width="100%" role="img" aria-label="${esc(g.titulo ?? "gráfico de linha")}">${grade}${linha}${bolinhas}${valores}${rotulos}</svg>`;
  }
  const maiorRotulo = Math.max(0, ...g.rotulos.map((r) => String(r).length));
  const largura = 640, linha = 30, margem = Math.min(220, Math.max(110, maiorRotulo * 6.4));
  const alturaPlot = g.rotulos.length * linha + 8, base = 26, h = alturaPlot + base;
  const min = Math.min(0, ...g.valores), max = Math.max(0, ...g.valores), faixa = max - min || 1;
  const plot = largura - margem - 80, zero = margem + ((0 - min) / faixa) * plot;
  const grade = [0, 0.25, 0.5, 0.75, 1].map((p) => {
    const x = margem + p * plot;
    const valor = min + p * faixa;
    return `<line x1="${x.toFixed(1)}" y1="4" x2="${x.toFixed(1)}" y2="${alturaPlot}" stroke="${borda}" stroke-width="1"/>`
      + `<text x="${x.toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="10" fill="${textoSecundario}">${esc(fmtEixo(valor))}</text>`;
  }).join("") + `<line x1="${zero.toFixed(1)}" y1="4" x2="${zero.toFixed(1)}" y2="${alturaPlot}" stroke="${textoSecundario}" stroke-width="1"/>`;
  const barras = g.rotulos.map((r, i) => {
    const v = g.valores[i], w = (Math.abs(v) / faixa) * plot;
    const x = v >= 0 ? zero : zero - w;
    const y = i * linha + 8;
    const ancora = v >= 0 ? "start" : "end";
    return `<text x="${(margem - 8).toFixed(1)}" y="${y + 12}" text-anchor="end" font-size="12" fill="${t}">${esc(r)}</text>`
      + `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(0.5, w).toFixed(1)}" height="18" fill="${verdeMedio}" rx="2"/>`
      + `<text x="${(v >= 0 ? x + w + 6 : x - 6).toFixed(1)}" y="${y + 12}" text-anchor="${ancora}" font-size="12" fill="${textoSecundario}">${esc(fmt(v))}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${largura} ${h}" width="100%" role="img" aria-label="${esc(g.titulo ?? "gráfico de barras")}"><title>${esc(g.titulo ?? "Gráfico de barras")}</title>${grade}${barras}</svg>`;
}

function tabelaHtml(t) {
  const formatos = formatosDaTabela(t);
  const cabeca = t.colunas.map((c, j) => `<th scope="col"${numerica(formatos[j]) ? ' class="n"' : ""}>${esc(c)}</th>`).join("");
  const corpo = t.linhas.map((l) => `<tr>${l.map((v, j) => `<td${numerica(formatos[j]) || ehNumero(v) ? ' class="n"' : ""}>${esc(fmt(v, formatos[j]))}</td>`).join("")}</tr>`).join("");
  const totais = totaisTabela(t);
  const pe = totais ? `<tfoot><tr>${totais.map((v, j) => (j === 0 ? "<td>Total</td>" : `<td${numerica(formatos[j]) ? ' class="n"' : ""}>${v === null ? "" : esc(fmt(v, formatos[j]))}</td>`)).join("")}</tr></tfoot>` : "";
  return `<table>${t.legenda ? `<caption>${esc(t.legenda)}</caption>` : ""}<thead><tr>${cabeca}</tr></thead><tbody>${corpo}</tbody>${pe}</table>`;
}

const cssTexto = (s) => String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/</g, "\\3C ").replace(/>/g, "\\3E ").replace(/\r?\n/g, " ");
const idSecao = (i) => `s${i + 1}`;

export function htmlDoModelo(conteudo, tokens) {
  const c = validarConteudo(conteudo);
  const k = tokens;
  const f = k.fontes, p = k.espacamento;
  const face = (nome, arq, estilo, peso) => (arq ? `@font-face{font-family:"${nome}";src:url(${arq.uri}) format("${arq.formato}");font-weight:${peso};font-style:${estilo}}` : "");
  const fonte = [face(f.texto, k.fonteTexto, "normal", "300 800"), face(f.titulo, k.fonteTitulo, f.tituloEstilo, "400")].filter(Boolean).join("\n");
  const secoes = c.secoes.map((s, i) => {
    const classes = [s.quebraPagina ? "quebra" : "", s.grafico && !s.tabela ? "com-grafico" : ""].filter(Boolean).join(" ");
    return [
    `<section${classes ? ` class="${classes}"` : ""} id="${idSecao(i)}">`,
    s.titulo ? `<h2>${`<span class="num">${String(i + 1).padStart(2, "0")}</span> `}${esc(s.titulo)}</h2>` : "",
    ...(s.paragrafos ?? []).map((t) => `<p>${esc(t)}</p>`),
    s.itens ? `<ul>${s.itens.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "",
    s.tabela ? tabelaHtml(s.tabela) : "",
    s.grafico ? `<figure>${s.grafico.titulo || s.grafico.legenda ? `<figcaption>${esc(s.grafico.titulo ?? s.grafico.legenda)}</figcaption>` : ""}${svgGrafico(s.grafico, k)}</figure>` : "",
    "</section>",
    ].join("");
  }).join("\n");
  const sumario = comSumario(c) ? `<nav class="sumario"><div class="rotulo">Sumário</div><ol>${c.secoes.map((s, i) => `<li><a href="#${idSecao(i)}"><span class="indice">${String(i + 1).padStart(2, "0")}</span><span>${esc(s.titulo ?? `Seção ${i + 1}`)}</span></a></li>`).join("")}</ol></nav>` : "";
  const meta = [dataCapa(c), c.autor].filter(Boolean).join(" · ");
  const tituloCorrente = cssTexto(c.titulo.toUpperCase());
  const dataCorrente = cssTexto(dataCapa(c) ?? "");
  const rodape = cssTexto((c.rodape ?? c.autor ?? c.titulo).toUpperCase());
  const capa = temCapa(c);
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.titulo)}</title>
<style>
${fonte}
@page{size:A4;margin:16mm;@top-left{content:"${tituloCorrente}";font:700 8pt "${f.texto}",sans-serif;color:${k.cores.textoSecundario};letter-spacing:${f.rotuloEspacamento}}@top-right{content:"${dataCorrente}";font:8pt "${f.texto}",sans-serif;color:${k.cores.textoSecundario}}@bottom-left{content:"${rodape}";font:8pt "${f.texto}",sans-serif;color:${k.cores.textoSecundario};letter-spacing:${f.rotuloEspacamento}}@bottom-right{content:"Página " counter(page) " de " counter(pages);font:8pt "${f.texto}",sans-serif;color:${k.cores.textoSecundario}}}
${capa ? "@page:first{margin:0;@top-left{content:none}@top-right{content:none}@bottom-left{content:none}@bottom-right{content:none}}" : ""}
*{box-sizing:border-box}
body{margin:0;background:${k.cores.fundo};color:${k.cores.texto};font:14.5px/1.6 "${f.texto}",system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;overflow-wrap:break-word}
.pagina{max-width:820px;margin:32px auto;background:${k.cores.superficie};box-shadow:0 18px 50px rgba(0,0,0,.08)}
header{background:${k.cores.verde};color:#fff;padding:${p.pagina * 1.4}px ${p.pagina * 2}px;position:relative}
header img{height:28px;width:auto;display:block;margin-bottom:${p.secao}px;filter:brightness(0) invert(1)}
header .topo{display:flex;justify-content:space-between;align-items:flex-start;gap:24px}
header .data{margin:0;font-size:10px;letter-spacing:${f.rotuloEspacamento};opacity:.7;white-space:nowrap}
header.capa{min-height:240mm;display:flex;flex-direction:column;justify-content:space-between;break-after:page}
header.capa img{height:40px;margin-bottom:0}
header.capa h1{font-size:46px;line-height:1.05;max-width:19ch;text-wrap:balance}
header.capa .sub{font-size:12px;opacity:.72;margin-top:14px}
h1{margin:0;font:${f.tituloEstilo} 400 34px/1.2 "${f.titulo}","Iowan Old Style",serif}
.sub{margin:8px 0 0;opacity:.8;text-transform:uppercase;letter-spacing:${f.rotuloEspacamento};font-size:11px}
main{padding:${p.pagina}px ${p.pagina * 2}px ${p.secao * 2}px;border-top:4px solid ${k.cores.laranja}}
header.capa + main{border-top:0;padding-top:${p.secao}px}
section{margin-top:${p.secao}px}
section.quebra{break-before:page}
section.com-grafico{break-inside:avoid}
h2{break-after:avoid;margin:0 0 ${p.bloco}px;font:${f.tituloEstilo} 400 26px/1.15 "${f.titulo}","Iowan Old Style",serif;color:${k.cores.marromEscuro}}
h2 .num{font:700 11px/1 "${f.texto}",sans-serif;font-style:normal;color:${k.cores.laranja};letter-spacing:${f.rotuloEspacamento};vertical-align:middle;margin-right:12px}
p{margin:0 0 ${p.bloco}px}
ul{margin:0 0 ${p.bloco}px;padding-left:20px}
li+li{margin-top:4px}
table{width:100%;border-collapse:collapse;margin:${p.bloco}px 0;font-size:13px}
caption{caption-side:top;text-align:left;font-size:11px;color:${k.cores.textoSecundario};padding:0 0 6px}
th{background:${k.cores.verde};color:#fff;text-align:left;padding:8px 10px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:${f.rotuloEspacamento}}
td{padding:8px 10px;border-bottom:1px solid ${k.cores.borda};vertical-align:top}
tbody tr:nth-child(even) td{background:${k.cores.fundo}}
tfoot td{font-weight:700;color:${k.cores.marrom};background:${k.cores.fundo};border-top:2px solid ${k.cores.verde}}
.n{text-align:right;font-variant-numeric:tabular-nums}
p,li{orphans:3;widows:3}
figure{margin:${p.bloco}px 0;break-inside:avoid;break-before:avoid}
figcaption{font-size:11px;text-transform:uppercase;letter-spacing:${f.rotuloEspacamento};color:${k.cores.textoSecundario};margin-bottom:6px}
.sumario{margin:${p.secao}px 0 0;padding:${p.secao}px 0 0;border-top:1px solid ${k.cores.borda}}
.rotulo{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:${f.rotuloEspacamento};color:${k.cores.laranja};margin-bottom:10px}
.sumario ol{list-style:none;margin:0;padding:0}
.sumario li{border-bottom:1px solid ${k.cores.borda}}
.sumario a{display:flex;gap:14px;padding:9px 0;color:${k.cores.texto};text-decoration:none}
.sumario .indice{font-size:10px;font-weight:700;color:${k.cores.laranja};letter-spacing:${f.rotuloEspacamento};padding-top:3px}
@media (max-width:720px){
.pagina{margin:0;box-shadow:none}
header{padding:24px 20px}
header .topo{flex-wrap:wrap;gap:12px}
header .data{white-space:normal;font-size:9px;line-height:1.4}
header.capa{min-height:70vh;padding:28px 20px 24px}
header.capa h1{font-size:34px;max-width:none}
h1{font-size:28px}
main{padding:24px 20px 32px}
h2{font-size:22px}
table{font-size:11px}
th,td{padding:6px 8px}
.sumario a{gap:10px}
}
@media print{body{background:#fff}.pagina{max-width:none;margin:0;box-shadow:none}header.capa{min-height:297mm;padding:32mm 24mm}section{margin-top:18px}h2{margin-bottom:8px}p{margin-bottom:8px}figure{margin:8px 0}figcaption{margin-bottom:4px}tr{break-inside:avoid}thead{display:table-header-group}.sumario{break-after:page}}
</style></head>
<body><div class="pagina">
<header${capa ? ' class="capa"' : ""}><div class="topo"><div>${k.logoUri ? `<img src="${k.logoUri}" alt="">` : ""}</div>${meta ? `<p class="data">${esc(meta)}</p>` : ""}</div><div class="titulo-capa"><h1>${esc(c.titulo)}</h1>${c.subtitulo ? `<p class="sub">${esc(c.subtitulo)}</p>` : ""}</div></header>
<main>
${sumario}
${secoes}
</main></div></body></html>
`;
}

const CAMINHOS_CHROME = {
  win32: [
    join(process.env.ProgramFiles ?? "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env.ProgramFiles ?? "C:\\Program Files", "Microsoft", "Edge", "Application", "msedge.exe"),
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ],
  linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"],
};

export function encontrarChrome() {
  const candidatos = [process.env.CHROME_PATH, ...(CAMINHOS_CHROME[process.platform] ?? [])].filter(Boolean);
  return candidatos.find((p) => existsSync(p)) ?? null;
}

function matarArvore(filho) {
  if (!filho.pid) return;
  try {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(filho.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-filho.pid, "SIGKILL");
  } catch { /* já saiu */ }
}

function rodarChrome(chrome, args) {
  return new Promise((ok, falha) => {
    // detached: o Chrome vira líder de grupo e o kill(-pid) derruba também os filhos.
    const filho = spawn(chrome, args, { stdio: "ignore", detached: true, windowsHide: true });
    const matar = () => matarArvore(filho);
    let estourou = false;
    const timer = setTimeout(() => { estourou = true; matar(); }, TEMPO_CHROME);
    filho.on("error", (e) => { clearTimeout(timer); falha(e); });
    filho.on("close", (codigo) => {
      clearTimeout(timer);
      matar();
      if (estourou) falha(new Error("PDF: o Chrome passou de 60 s e foi interrompido"));
      else if (codigo !== 0) falha(new Error(`PDF: o Chrome saiu com código ${codigo}`));
      else ok();
    });
  });
}

async function pdf(html) {
  const chrome = encontrarChrome();
  if (!chrome) throw new Error("PDF indisponível: Chrome não encontrado (CHROME_PATH)");
  const tmp = mkdtempSync(join(tmpdir(), "arquivo-pdf-"));
  try {
    const entrada = join(tmp, "entrada.html"), saida = join(tmp, "saida.pdf");
    writeFileSync(entrada, html);
    await rodarChrome(chrome, [
      "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
      `--user-data-dir=${join(tmp, "perfil")}`,
      "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost",
      `--print-to-pdf=${saida}`, pathToFileURL(entrada).href,
    ]);
    if (!existsSync(saida)) throw new Error("o Chrome não gerou o PDF");
    return readFileSync(saida);
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

const celulaCsv = (v) => {
  let s = ehNumero(v) ? String(v).replace(".", ",") : String(v);
  if (!ehNumero(v) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

// Separador ";" e decimal com vírgula: o Excel em português abre sem assistente.
function csv(c) {
  const blocos = c.secoes.filter((s) => s.tabela).map((s) => {
    const totais = totaisTabela(s.tabela);
    return [
      ...(s.titulo ? [celulaCsv(s.titulo)] : []),
      s.tabela.colunas.map(celulaCsv).join(";"),
      ...s.tabela.linhas.map((l) => l.map(celulaCsv).join(";")),
      ...(totais ? [totais.map((v, j) => celulaCsv(j === 0 ? "Total" : v === null ? "" : v)).join(";")] : []),
    ].join("\r\n");
  });
  if (!blocos.length) throw new Error("CSV precisa de ao menos uma seção com tabela");
  return Buffer.from("﻿" + blocos.join("\r\n\r\n") + "\r\n", "utf8");
}

const DOCX_LARGURA = 9412;
const DOCX_TIPO_LOGO = { png: "png", jpg: "jpg", jpeg: "jpg" };

function logoDocx(k, altura = 34) {
  const ext = k.logoArquivo?.slice(k.logoArquivo.lastIndexOf(".") + 1).toLowerCase();
  const type = DOCX_TIPO_LOGO[ext];
  if (!type || !k.logoDim) return null;
  const razao = k.logoDim.w / k.logoDim.h;
  const h = altura, w = Math.min(h * razao, altura * 4.7);
  return new ImageRun({ type, data: readFileSync(k.logoArquivo), transformation: { width: Math.round(w), height: Math.round(w / razao) } });
}

function largurasDocx(t) {
  const formatos = formatosDaTabela(t);
  const pesos = t.colunas.map((col, j) => {
    const maior = Math.max(String(col).length, ...t.linhas.map((l) => String(fmt(l[j], formatos[j])).length), 0);
    return Math.max(numerica(formatos[j]) ? 12 : 8, Math.min(44, maior));
  });
  const soma = pesos.reduce((a, b) => a + b, 0);
  const n = t.colunas.length;
  const minimo = Math.min(640, Math.floor(DOCX_LARGURA / n));
  let larguras = pesos.map((p) => Math.max(minimo, Math.round((p / soma) * DOCX_LARGURA)));
  const somaAtual = larguras.reduce((a, b) => a + b, 0);
  if (somaAtual > DOCX_LARGURA) {
    const escala = (DOCX_LARGURA - minimo * n) / (somaAtual - minimo * n);
    larguras = larguras.map((w) => Math.max(minimo, Math.floor(minimo + (w - minimo) * escala)));
  }
  const ajuste = DOCX_LARGURA - larguras.reduce((a, b) => a + b, 0);
  larguras[larguras.length - 1] += ajuste;
  return larguras;
}

function tabelaDocx(t, k, cor) {
  const formatos = formatosDaTabela(t);
  const larguras = largurasDocx(t);
  const vazia = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const linha = { style: BorderStyle.SINGLE, size: 4, color: cor("borda") };
  const celula = (v, j, cab, zebra, total = false) => new TableCell({
    width: { size: larguras[j], type: WidthType.DXA },
    borders: { top: vazia, bottom: cab || total ? { style: BorderStyle.SINGLE, size: 8, color: cor("verde") } : linha, left: vazia, right: vazia },
    shading: cab ? { type: ShadingType.CLEAR, fill: cor("verde"), color: "auto" } : zebra || total ? { type: ShadingType.CLEAR, fill: cor("fundo"), color: "auto" } : undefined,
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      alignment: numerica(formatos[j]) || ehNumero(v) ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { after: 0, line: 240 },
      children: [new TextRun({ text: v === null || v === undefined ? "" : String(fmt(v, formatos[j])), bold: cab || total, size: 19, color: cab ? "FFFFFF" : cor("texto"), font: k.fontes.texto, characterSpacing: cab ? 20 : 0 })],
    })],
  });
  const rows = [
    new TableRow({ tableHeader: true, cantSplit: true, children: t.colunas.map((x, j) => celula(x.toUpperCase(), j, true, false)) }),
    ...t.linhas.map((l, i) => new TableRow({ cantSplit: true, children: l.map((v, j) => celula(v, j, false, i % 2 === 1)) })),
  ];
  const totais = totaisTabela(t);
  if (totais) rows.push(new TableRow({ cantSplit: true, children: totais.map((v, j) => celula(j === 0 ? "Total" : v, j, false, false, true)) }));
  return new Table({
    width: { size: DOCX_LARGURA, type: WidthType.DXA },
    columnWidths: larguras,
    layout: TableLayoutType.FIXED,
    rows,
  });
}

async function docx(c, k) {
  const cor = (n) => semHash(k.cores[n]);
  const tracking = (size) => Math.round(parseFloat(k.fontes.rotuloEspacamento) * size * 10) || 0;
  const conteudo = [];
  const logo = logoDocx(k, 64);
  const capa = temCapa(c);
  const data = capa ? dataCapa(c) : c.data;
  const A4 = { width: 11906, height: 16838 };
  const semBorda = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  let capaTabela = null;
  if (capa) {
    const branco = { type: ShadingType.CLEAR, fill: "FFFFFF" };
    const verde = { type: ShadingType.CLEAR, fill: cor("verde") };
    const tituloCapa = [
      new Paragraph({ spacing: { before: 6000, after: 220 }, indent: { left: 900, right: 900 }, children: [new TextRun({ text: c.titulo, italics: k.fontes.tituloEstilo === "italic", size: 80, color: "FFFFFF", font: k.fontes.titulo })] }),
    ];
    if (c.subtitulo) tituloCapa.push(new Paragraph({ spacing: { after: 160 }, indent: { left: 900, right: 900 }, children: [new TextRun({ text: c.subtitulo.toUpperCase(), size: 20, color: cor("laranja"), characterSpacing: tracking(20), font: k.fontes.texto })] }));
    if (c.autor) tituloCapa.push(new Paragraph({ spacing: { after: 0 }, indent: { left: 900, right: 900 }, children: [new TextRun({ text: c.autor, size: 18, color: "FFFFFF", font: k.fontes.texto })] }));
    const topo = new TableRow({
      height: { value: 1600, rule: HeightRule.EXACT },
      cantSplit: true,
      children: [
        new TableCell({ width: { size: 900, type: WidthType.DXA }, shading: verde, borders: { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda }, margins: { top: 0, bottom: 0, left: 0, right: 0 }, children: [new Paragraph({ spacing: { after: 0 }, children: [] })] }),
        new TableCell({
          width: { size: 2200, type: WidthType.DXA }, shading: logo ? branco : verde,
          borders: { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda },
          margins: { top: 180, bottom: 180, left: 180, right: 180 }, verticalAlign: VerticalAlign.CENTER,
          children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 }, children: logo ? [logo] : [] })],
        }),
        new TableCell({
          width: { size: 8806, type: WidthType.DXA }, shading: verde,
          borders: { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda },
          margins: { top: 180, bottom: 180, left: 0, right: 0 }, verticalAlign: VerticalAlign.CENTER,
          children: [new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, indent: { right: 900 }, children: data ? [new TextRun({ text: data.toUpperCase(), size: 18, color: "FFFFFF", characterSpacing: tracking(18), font: k.fontes.texto })] : [] })],
        }),
      ],
    });
    const corpoCapa = new TableRow({
      height: { value: A4.height - 1640, rule: HeightRule.EXACT },
      cantSplit: true,
      children: [new TableCell({
        columnSpan: 3, shading: verde,
        borders: { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda },
        margins: { top: 0, bottom: 0, left: 0, right: 0 }, verticalAlign: VerticalAlign.TOP,
        children: tituloCapa,
      })],
    });
    capaTabela = new Table({
      width: { size: A4.width, type: WidthType.DXA },
      columnWidths: [900, 2200, 8806], layout: TableLayoutType.FIXED,
      borders: { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda, insideHorizontal: semBorda, insideVertical: semBorda },
      rows: [topo, corpoCapa],
    });
  } else {
    if (logo) conteudo.push(new Paragraph({ spacing: { after: 280 }, children: [logo] }));
    conteudo.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: c.titulo, italics: k.fontes.tituloEstilo === "italic", size: 56, color: cor("verde"), font: k.fontes.titulo })] }));
    if (c.subtitulo) conteudo.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: c.subtitulo.toUpperCase(), size: 18, color: cor("marrom"), characterSpacing: tracking(18), font: k.fontes.texto })] }));
    if (c.data) conteudo.push(new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: c.data, size: 16, color: cor("textoSecundario"), font: k.fontes.texto })] }));
    conteudo.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: cor("laranja"), space: 8 } }, children: [] }));
  }
  if (comSumario(c) && c.secoes.some((s) => s.titulo)) {
    conteudo.push(new Paragraph({ spacing: { before: 240, after: 180 }, children: [new TextRun({ text: "Sumário", italics: true, size: 36, color: cor("marromEscuro"), font: k.fontes.titulo })] }));
    conteudo.push(new TableOfContents("", { hyperlink: true, headingStyleRange: "1-1" }));
    conteudo.push(new Paragraph({ children: [new PageBreak()] }));
  }
  c.secoes.forEach((s, i) => {
    const quebra = i > 0 && s.quebraPagina;
    if (s.titulo) {
      conteudo.push(new Paragraph({
        heading: HeadingLevel.HEADING_1, pageBreakBefore: quebra, keepNext: true, spacing: { before: 380, after: 180, line: 260 },
        children: [
          new TextRun({ text: `${String(i + 1).padStart(2, "0")}  `, bold: true, size: 18, color: cor("laranja"), characterSpacing: tracking(18), font: k.fontes.texto }),
          new TextRun({ text: s.titulo, italics: k.fontes.tituloEstilo === "italic", size: 36, color: cor("marromEscuro"), font: k.fontes.titulo }),
        ],
      }));
    } else if (quebra) {
      conteudo.push(new Paragraph({ children: [new PageBreak()] }));
    }
    for (const t of s.paragrafos ?? []) conteudo.push(new Paragraph({ spacing: { after: 160, line: 276 }, children: [new TextRun({ text: t, size: 22, font: k.fontes.texto, color: cor("texto") })] }));
    for (const t of s.itens ?? []) conteudo.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 60, line: 276 }, children: [new TextRun({ text: t, size: 22, font: k.fontes.texto, color: cor("texto") })] }));
    if (s.tabela) {
      if (s.tabela.legenda) conteudo.push(new Paragraph({ keepNext: true, spacing: { after: 80 }, children: [new TextRun({ text: s.tabela.legenda, italics: true, size: 18, color: cor("textoSecundario"), font: k.fontes.texto })] }));
      conteudo.push(tabelaDocx(s.tabela, k, cor), new Paragraph({ spacing: { after: 120 }, children: [] }));
    }
    if (s.grafico) {
      if (s.grafico.titulo || s.grafico.legenda) conteudo.push(new Paragraph({ keepNext: true, spacing: { after: 80 }, children: [new TextRun({ text: s.grafico.titulo ?? s.grafico.legenda, bold: true, size: 20, color: cor("marrom"), font: k.fontes.texto })] }));
      const t = { colunas: ["Item", "Valor"], linhas: s.grafico.rotulos.map((r, j) => [r, s.grafico.valores[j]]) };
      conteudo.push(tabelaDocx(t, k, cor), new Paragraph({ spacing: { after: 120 }, children: [] }));
    }
  });
  const linhaRodape = { style: BorderStyle.SINGLE, size: 4, color: cor("borda"), space: 6 };
  const logoCabecalho = logoDocx(k, 24);
  const cabecalho = new Header({
    children: [new Paragraph({
      border: { bottom: linhaRodape }, spacing: { after: 0 },
      tabStops: [{ type: "right", position: DOCX_LARGURA }],
      children: [
        ...(logoCabecalho ? [logoCabecalho] : []),
        new TextRun({ text: "\t" }),
        new TextRun({ text: (c.rodape ?? c.titulo).toUpperCase(), size: 14, color: cor("textoSecundario"), characterSpacing: tracking(14), font: k.fontes.texto }),
      ],
    })],
  });
  const rodape = new Footer({
    children: [new Paragraph({
      tabStops: [{ type: "right", position: DOCX_LARGURA }], spacing: { before: 80, after: 0 },
      children: [
        new TextRun({ text: (c.rodape ?? c.titulo).toUpperCase(), size: 14, color: cor("textoSecundario"), characterSpacing: tracking(14), font: k.fontes.texto }),
        new TextRun({ text: "\tPágina ", size: 16, color: cor("textoSecundario"), font: k.fontes.texto }),
        new TextRun({ children: [PageNumber.CURRENT], size: 16, color: cor("textoSecundario"), font: k.fontes.texto }),
        new TextRun({ text: " de ", size: 16, color: cor("textoSecundario"), font: k.fontes.texto }),
        new TextRun({ children: [PageNumber.TOTAL_PAGES_IN_SECTION], size: 16, color: cor("textoSecundario"), font: k.fontes.texto }),
      ],
    })],
  });
  const secoes = [];
  if (capaTabela) secoes.push({ properties: { type: SectionType.NEXT_PAGE, page: { size: A4, margin: { top: 0, right: 0, bottom: 0, left: 0 } } }, children: [capaTabela] });
  secoes.push({
    properties: { type: SectionType.NEXT_PAGE, page: { size: A4, margin: { top: 1247, right: 1247, bottom: 1247, left: 1247 }, pageNumbers: { start: 1 } } },
    headers: { default: cabecalho }, footers: { default: rodape }, children: conteudo,
  });
  return Packer.toBuffer(new Document({
    title: c.titulo, subject: c.subtitulo, creator: c.autor ?? lerCliente().nome, lastModifiedBy: c.autor ?? lerCliente().nome, description: c.subtitulo,
    features: { updateFields: true },
    styles: {
      default: {
        document: { run: { font: k.fontes.texto, size: 22, color: cor("texto") }, paragraph: { spacing: { line: 276, after: 160 } } },
        heading1: { run: { font: k.fontes.titulo, size: 36, italics: k.fontes.tituloEstilo === "italic", color: cor("marromEscuro") }, paragraph: { spacing: { before: 380, after: 180 }, keepNext: true, outlineLevel: 0 } },
      },
      paragraphStyles: [{ id: "TOC1", name: "TOC 1", basedOn: "Normal", next: "Normal", run: { font: k.fontes.texto, size: 20, color: cor("texto") }, paragraph: { spacing: { after: 80 } } }],
    },
    sections: secoes,
  }));
}

const FORMATO_EXCEL = { moeda: '"R$" #,##0.00', porcentagem: "0.0%", data: "dd/mm/yyyy", texto: "@" };

// "#,##0.##" deixa o ponto sobrando em número inteiro ("80.", e "0." no eixo do gráfico): coluna só de
// inteiros sai sem casa decimal, a que tem decimal sai com duas.
const formatoNumero = (valores) => (valores.filter(ehNumero).every((v) => Number.isInteger(Number(v))) ? "#,##0" : "#,##0.00");
const formatoExcel = (f, valores) => (f === "numero" ? formatoNumero(valores) : FORMATO_EXCEL[f] ?? "@");

function valorExcel(v, formato) {
  if (formato === "data" && typeof v === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }
  if (formato === "texto" && ehNumero(v)) return String(v);
  return v;
}

function tabelaDoGrafico(g) {
  return { colunas: ["Item", "Valor"], linhas: g.rotulos.map((r, j) => [r, g.valores[j]]) };
}

function largurasXlsx(tabelas, colunas) {
  return Array.from({ length: colunas }, (_, j) => {
    let maior = 10, numericaCol = false;
    for (const t of tabelas) {
      if (j >= t.colunas.length) continue;
      const formatos = formatosDaTabela(t);
      numericaCol = numericaCol || numerica(formatos[j]);
      maior = Math.max(maior, String(t.colunas[j]).length + 2);
      for (const l of t.linhas) maior = Math.max(maior, String(fmt(l[j], formatos[j])).length + 2);
    }
    return Math.min(Math.max(maior, numericaCol ? 14 : 10), 55);
  });
}

async function xlsx(c, k) {
  const wb = new ExcelJS.Workbook();
  wb.creator = c.autor ?? lerCliente().nome;
  wb.created = new Date();
  const usados = new Set();
  const graficos = [];
  const nomeAba = (s, i) => {
    const base = (s.titulo ?? `Seção ${i + 1}`).replace(/[\\/?*[\]:']/g, " ").trim().slice(0, 28) || `Seção ${i + 1}`;
    let nome = base, n = 2;
    while (usados.has(nome.toLowerCase())) nome = `${base.slice(0, 26)} ${n++}`;
    usados.add(nome.toLowerCase());
    return nome;
  };
  const base = { name: k.fontes.texto, size: 10, color: { argb: "FF" + semHash(k.cores.texto) } };
  if (!c.secoes.length) c = { ...c, secoes: [{}] };
  c.secoes.forEach((s, i) => {
    const nome = nomeAba(s, i);
    const ws = wb.addWorksheet(nome);
    ws.properties.tabColor = { argb: "FF" + semHash(k.cores.verde) };
    const principal = s.tabela ?? (s.grafico ? tabelaDoGrafico(s.grafico) : null);
    const doGrafico = s.tabela && s.grafico ? tabelaDoGrafico(s.grafico) : null;
    const tabelas = [principal, doGrafico].filter(Boolean);
    const colunas = Math.max(...tabelas.map((t) => t.colunas.length), 1);
    const larguras = largurasXlsx(tabelas, colunas);
    larguras.forEach((w, j) => { ws.getColumn(j + 1).width = w; });
    const titulo = ws.addRow([c.titulo]);
    titulo.height = 32;
    titulo.font = { name: k.fontes.titulo, italic: true, size: 18, color: { argb: "FF" + semHash(k.cores.verde) } };
    titulo.alignment = { vertical: "middle" };
    if (colunas > 1) ws.mergeCells(1, 1, 1, colunas);
    const sub = [c.subtitulo, c.data].filter(Boolean).join(" · ");
    if (sub) {
      const linha = ws.addRow([sub]);
      linha.font = { ...base, color: { argb: "FF" + semHash(k.cores.marrom) } };
      if (colunas > 1) ws.mergeCells(2, 1, 2, colunas);
    }
    ws.addRow([]).height = 6;
    if (s.titulo) {
      const linha = ws.addRow([s.titulo.toUpperCase()]);
      linha.font = { ...base, bold: true, size: 11, color: { argb: "FF" + semHash(k.cores.marrom) } };
      linha.getCell(1).border = { bottom: { style: "medium", color: { argb: "FF" + semHash(k.cores.laranja) } } };
      if (colunas > 1) ws.mergeCells(linha.number, 1, linha.number, colunas);
    }
    const larguraTexto = Math.max(colunas * 12, 24);
    for (const p of s.paragrafos ?? []) {
      const linha = ws.addRow([p]);
      linha.font = base;
      linha.alignment = { wrapText: true, vertical: "top" };
      linha.height = Math.min(120, 15 * Math.max(1, Math.ceil(p.length / larguraTexto)) + 6);
      if (colunas > 1) ws.mergeCells(linha.number, 1, linha.number, colunas);
    }
    for (const p of s.itens ?? []) {
      const linha = ws.addRow([`• ${p}`]);
      linha.font = base;
      linha.alignment = { wrapText: true, vertical: "top", indent: 1 };
      linha.height = Math.min(120, 15 * Math.max(1, Math.ceil(p.length / larguraTexto)) + 6);
      if (colunas > 1) ws.mergeCells(linha.number, 1, linha.number, colunas);
    }
    let linhaCabecalho = 0, ultimaLinha = 0, graficoLinha = 0, graficoFim = 0, auxInicio = 0, auxFim = 0, fimPrincipal = 0;
    tabelas.forEach((t, bi) => {
      const inicioTabela = ws.rowCount + 1;
      if (bi > 0) auxInicio = inicioTabela;
      ws.addRow([]).height = 6;
      if (bi > 0 && (s.grafico?.titulo || s.grafico?.legenda)) {
        const legenda = ws.addRow([s.grafico.titulo ?? s.grafico.legenda]);
        legenda.font = { ...base, italic: true, size: 9, color: { argb: "FF" + semHash(k.cores.textoSecundario) } };
        if (colunas > 1) ws.mergeCells(legenda.number, 1, legenda.number, colunas);
      }
      if (t.legenda) {
        const legenda = ws.addRow([t.legenda]);
        legenda.font = { ...base, italic: true, size: 9, color: { argb: "FF" + semHash(k.cores.textoSecundario) } };
        if (colunas > 1) ws.mergeCells(legenda.number, 1, legenda.number, colunas);
      }
      const formatos = formatosDaTabela(t);
      const numFmts = formatos.map((f, j) => formatoExcel(f, t.linhas.map((l) => l[j])));
      const cab = ws.addRow(t.colunas);
      const linhasCab = Math.max(1, ...t.colunas.map((x, j) => Math.ceil(String(x).length / Math.max(6, larguras[j] - 2))));
      cab.height = Math.max(24, 12 * linhasCab + 8);
      cab.eachCell((cel) => {
        cel.font = { name: k.fontes.texto, bold: true, size: 10, color: { argb: "FFFFFFFF" } };
        cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + semHash(k.cores.verde) } };
        cel.alignment = { vertical: "middle", wrapText: true };
        cel.border = { bottom: { style: "thin", color: { argb: "FF" + semHash(k.cores.verde) } } };
      });
      if (bi === 0) linhaCabecalho = cab.number;
      if (s.grafico && bi === (s.tabela ? 1 : 0)) graficoLinha = cab.number;
      t.linhas.forEach((l, n) => {
        const r = ws.addRow(l.map((v, j) => valorExcel(v, formatos[j])));
        const linhasCel = Math.max(1, ...l.map((v, j) => Math.ceil(String(fmt(v, formatos[j])).length / Math.max(8, larguras[j] - 2))));
        r.height = Math.max(19, 14 * linhasCel + 5);
        r.eachCell((cel, j) => {
          const f = formatos[j - 1];
          cel.font = { ...base, rightToLeft: false };
          cel.alignment = { vertical: "middle", wrapText: true, horizontal: numerica(f) ? "right" : "left" };
          cel.numFmt = numFmts[j - 1];
          cel.border = { bottom: { style: "hair", color: { argb: "FF" + semHash(k.cores.borda) } } };
          if (n % 2 === 1) cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + semHash(k.cores.fundo) } };
        });
      });
      const fimDados = cab.number + t.linhas.length;
      if (bi === 0) ultimaLinha = fimDados;
      if (s.grafico && bi === (s.tabela ? 1 : 0)) graficoFim = fimDados;
      const totais = totaisTabela(t);
      if (totais) {
        const primeira = cab.number + 1;
        const valores = totais.map((v, j) => {
          if (j === 0) return "Total";
          // Vazia de verdade: "" vira string compartilhada, e há visualizador que lê o índice dela como número.
          if (v === null) return null;
          const letra = ws.getColumn(j + 1).letter;
          return { formula: `SUM(${letra}${primeira}:${letra}${fimDados})`, result: v };
        });
        const r = ws.addRow(valores);
        r.height = 20;
        r.eachCell({ includeEmpty: true }, (cel, j) => {
          cel.font = { ...base, bold: true };
          cel.alignment = { vertical: "middle", horizontal: totais[j - 1] === null ? "left" : "right" };
          cel.numFmt = numFmts[j - 1];
          cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + semHash(k.cores.fundo) } };
          cel.border = { top: { style: "thin", color: { argb: "FF" + semHash(k.cores.verde) } }, bottom: { style: "thin", color: { argb: "FF" + semHash(k.cores.verde) } } };
        });
      }
      if (bi === 0) {
        for (const val of t.validacoes ?? []) {
          const col = val.coluna + 1;
          const inicio = cab.number + 1;
          const fim = Math.max(inicio, fimDados);
          ws.dataValidations.add(`${ws.getCell(inicio, col).address}:${ws.getCell(fim, col).address}`, {
            type: "list", allowBlank: true, formulae: [`"${val.valores.join(",")}"`],
            showErrorMessage: true, errorStyle: "stop", errorTitle: "Valor inválido", error: "Escolha uma opção da lista.",
            showInputMessage: true, promptTitle: t.colunas[val.coluna], prompt: val.valores.join(", "),
          });
        }
      }
      if (bi > 0) auxFim = ws.rowCount;
      if (bi === 0) fimPrincipal = ws.rowCount;
    });
    if (s.tabela && s.grafico && auxInicio && auxFim >= auxInicio) {
      for (let r = auxInicio; r <= auxFim; r++) ws.getRow(r).hidden = true;
    }
    if (principal) {
      if (ultimaLinha > linhaCabecalho) ws.autoFilter = { from: { row: linhaCabecalho, column: 1 }, to: { row: ultimaLinha, column: colunas } };
      ws.views = [{ state: "frozen", xSplit: colunas >= 4 ? 1 : 0, ySplit: linhaCabecalho, showGridLines: false }];
    } else {
      ws.views = [{ state: "frozen", ySplit: 1, showGridLines: false }];
      ws.getColumn(1).width = 60;
    }
    ws.pageSetup = {
      paperSize: 9, orientation: colunas > 6 ? "landscape" : "portrait",
      fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
      horizontalCentered: true,
      ...(linhaCabecalho ? { printTitlesRow: `${linhaCabecalho}:${linhaCabecalho}` } : {}),
    };
    ws.headerFooter = { oddHeader: `&L${c.titulo}&R${c.autor ?? ""}`, oddFooter: `&L${c.rodape ?? ""}&RPágina &P de &N` };
    if (s.grafico) graficos.push({ indice: i + 1, aba: nome, tipo: s.grafico.tipo, titulo: s.grafico.titulo ?? s.grafico.legenda, rotulos: s.grafico.rotulos, valores: s.grafico.valores, cabecalho: graficoLinha, primeira: graficoLinha + 1, ultima: graficoFim, ancora: s.tabela ? fimPrincipal : graficoFim });
  });
  let buffer = Buffer.from(await wb.xlsx.writeBuffer());
  if (graficos.length) buffer = adicionarGraficosXlsx(buffer, graficos, k);
  return buffer;
}

const refAba = (nome) => `'${String(nome).replace(/'/g, "''")}'`;

function chartXml(g, k) {
  const fonte = k.fontes.texto;
  const cor = semHash(k.cores.verdeMedio);
  const texto = semHash(k.cores.texto);
  const secundario = semHash(k.cores.textoSecundario);
  const marrom = semHash(k.cores.marrom);
  const borda = semHash(k.cores.borda);
  const ref = refAba(g.aba);
  const cat = `${ref}!$A$${g.primeira}:$A$${g.ultima}`;
  const val = `${ref}!$B$${g.primeira}:$B$${g.ultima}`;
  const formato = formatoNumero(g.valores);
  // Cópia dos rótulos e valores no próprio gráfico: visualizador que não recalcula a planilha (e as linhas
  // de apoio ficam ocultas) desenhava as barras sem o nome de cada uma.
  const pontos = (lista) => `<c:ptCount val="${lista.length}"/>${lista.map((v, j) => `<c:pt idx="${j}"><c:v>${esc(String(v))}</c:v></c:pt>`).join("")}`;
  const categorias = `<c:cat><c:strRef><c:f>${cat}</c:f><c:strCache>${pontos(g.rotulos)}</c:strCache></c:strRef></c:cat>`;
  const valores = `<c:val><c:numRef><c:f>${val}</c:f><c:numCache><c:formatCode>${formato}</c:formatCode>${pontos(g.valores)}</c:numCache></c:numRef></c:val>`;
  // Barras deitadas: o Excel põe a primeira categoria embaixo. maxMin a leva para cima, na ordem da tabela,
  // e crosses max devolve o eixo dos valores para baixo.
  const barras = g.tipo !== "linha";
  const titulo = g.titulo
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1400" b="1"><a:solidFill><a:srgbClr val="${marrom}"/></a:solidFill><a:latin typeface="${fonte}"/></a:defRPr></a:pPr><a:r><a:rPr lang="pt-BR" sz="1400" b="1"/><a:t>${esc(g.titulo)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    : "";
  const rotulos = `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="${secundario}"/></a:solidFill><a:latin typeface="${fonte}"/></a:defRPr></a:pPr><a:endParaRPr lang="pt-BR"/></a:p></c:txPr>`;
  const dados = `<c:dLbls><c:numFmt formatCode="${formato}" sourceLinked="0"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="${texto}"/></a:solidFill><a:latin typeface="${fonte}"/></a:defRPr></a:pPr><a:endParaRPr lang="pt-BR"/></a:p></c:txPr><c:dLblPos val="${g.tipo === "linha" ? "t" : "outEnd"}"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
  const inicioSerie = `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>${ref}!$B$${g.cabecalho}</c:f></c:strRef></c:tx><c:spPr>${g.tipo === "linha" ? `<a:ln w="28575"><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill></a:ln>` : `<a:solidFill><a:srgbClr val="${cor}"/></a:solidFill><a:ln><a:noFill/></a:ln>`}</c:spPr>`;
  const serie = g.tipo === "linha"
    ? `${inicioSerie}<c:marker><c:symbol val="circle"/><c:size val="6"/></c:marker>${dados}${categorias}${valores}<c:smooth val="0"/></c:ser>`
    : `${inicioSerie}<c:invertIfNegative val="0"/>${dados}${categorias}${valores}</c:ser>`;
  const tipo = g.tipo === "linha"
    ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${serie}<c:marker val="1"/><c:axId val="10"/><c:axId val="100"/></c:lineChart>`
    : `<c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:varyColors val="0"/>${serie}<c:gapWidth val="60"/><c:axId val="10"/><c:axId val="100"/></c:barChart>`;
  const eixos = `<c:catAx><c:axId val="10"/><c:scaling><c:orientation val="${barras ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${rotulos}<c:crossAx val="100"/><c:crosses val="${barras ? "max" : "autoZero"}"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx><c:valAx><c:axId val="100"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:majorGridlines/><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${rotulos}<c:crossAx val="10"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${titulo}<c:plotArea><c:layout/>${tipo}${eixos}</c:plotArea><c:plotVisOnly val="0"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>`;
}

function drawingXml(id, linha) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${linha}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="5486400" cy="2743200"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id + 1}" name="Gráfico ${id}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
}

function adicionarGraficosXlsx(buffer, graficos, k) {
  const z = unzipSync(new Uint8Array(buffer));
  let tipos = strFromU8(z["[Content_Types].xml"]);
  graficos.forEach((g, n) => {
    const id = n + 1;
    z[`xl/charts/chart${id}.xml`] = strToU8(chartXml(g, k));
    z[`xl/drawings/drawing${id}.xml`] = strToU8(drawingXml(id, g.ancora ?? g.ultima));
    z[`xl/drawings/_rels/drawing${id}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${id}.xml"/></Relationships>`);
    const caminhoRels = `xl/worksheets/_rels/sheet${g.indice}.xml.rels`;
    let rels = z[caminhoRels] ? strFromU8(z[caminhoRels]) : `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    let rid = 1;
    while (rels.includes(`Id="rId${rid}"`)) rid++;
    rels = rels.replace("</Relationships>", `<Relationship Id="rId${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${id}.xml"/></Relationships>`);
    z[caminhoRels] = strToU8(rels);
    const caminhoAba = `xl/worksheets/sheet${g.indice}.xml`;
    let aba = strFromU8(z[caminhoAba]);
    if (!aba.includes("<drawing ")) {
      const pos = aba.includes("<extLst") ? aba.indexOf("<extLst") : aba.lastIndexOf("</worksheet>");
      aba = `${aba.slice(0, pos)}<drawing r:id="rId${rid}"/>${aba.slice(pos)}`;
      z[caminhoAba] = strToU8(aba);
    }
    if (!tipos.includes(`/xl/charts/chart${id}.xml`)) {
      tipos = tipos.replace("</Types>", `<Override PartName="/xl/charts/chart${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/><Override PartName="/xl/drawings/drawing${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    }
  });
  z["[Content_Types].xml"] = strToU8(tipos);
  return Buffer.from(zipSync(z, { level: 6 }));
}

function largurasSlide(t) {
  const formatos = formatosDaTabela(t);
  const pesos = t.colunas.map((col, j) => {
    const maior = Math.max(String(col).length, ...t.linhas.map((l) => String(fmt(l[j], formatos[j])).length), 4);
    return Math.max(numerica(formatos[j]) ? 6 : 8, Math.min(40, maior));
  });
  const soma = pesos.reduce((a, b) => a + b, 0);
  const total = 11.93;
  return pesos.map((p) => (p / soma) * total);
}

function planoTexto(s) {
  const linhas = [
    ...(s.paragrafos ?? []).map((t) => ({ texto: t, item: false })),
    ...(s.itens ?? []).map((t) => ({ texto: t, item: true })),
  ];
  const estima = (l) => Math.max(1, Math.ceil(l.texto.length / 92)) + (l.item ? 0 : 0.5);
  const blocos = [];
  let atual = [], usado = 0;
  for (const l of linhas) {
    const n = estima(l);
    if (atual.length && usado + n > 13) { blocos.push(atual); atual = []; usado = 0; }
    atual.push(l);
    usado += n;
  }
  if (atual.length) blocos.push(atual);
  return { blocos, usado };
}

function paginasTabela(t, altura = 5.0) {
  const larguras = largurasSlide(t);
  const formatos = formatosDaTabela(t);
  const porLinha = (j) => Math.max(6, Math.floor((larguras[j] * 72) / (9.5 * 0.55)));
  const linhasDe = (l) => Math.max(1, ...l.map((v, j) => Math.ceil(String(fmt(v, formatos[j])).length / porLinha(j))));
  const paginas = [];
  let atual = [], usada = 0.35;
  for (const l of t.linhas) {
    const custo = 0.10 + 0.20 * linhasDe(l);
    if (atual.length && usada + custo > altura) { paginas.push(atual); atual = []; usada = 0.35; }
    atual.push(l);
    usada += custo;
  }
  if (atual.length || !paginas.length) paginas.push(atual);
  return paginas;
}

const alturaTabela = (t) => (t.legenda ? 4.8 : 5.0) - (t.total ? 0.4 : 0);

function contaSlides(s) {
  const texto = planoTexto(s).blocos.length;
  const tabela = s.tabela ? paginasTabela(s.tabela, alturaTabela(s.tabela)).length : 0;
  const grafico = s.grafico ? 1 : 0;
  return texto + tabela + grafico || 1;
}

async function pptx(c, k) {
  const cor = (n) => semHash(k.cores[n]);
  const p = new PptxGenJS();
  p.layout = "LAYOUT_WIDE";
  p.title = c.titulo;
  p.subject = c.subtitulo;
  p.author = c.autor ?? lerCliente().nome;
  p.theme = { headFontFace: k.fontes.titulo, bodyFontFace: k.fontes.texto };
  const M = 0.7, W = 13.333 - M * 2;
  const razaoLogo = k.logoDim ? k.logoDim.w / k.logoDim.h : 1;
  const temAgenda = c.secoes.filter((s) => s.titulo).length >= 3;
  const total = 1 + (temAgenda ? 1 : 0) + c.secoes.reduce((n, s) => n + contaSlides(s), 0);
  let numero = 1;
  const capa = p.addSlide();
  capa.background = { color: cor("verde") };
  if (k.logoArquivo && k.logoDim) {
    const h = 0.45, w = Math.min(h * razaoLogo, 3.2), alt = w / razaoLogo;
    capa.addShape("rect", { x: M - 0.12, y: 0.55, w: w + 0.24, h: alt + 0.24, fill: { color: "FFFFFF" }, line: { color: "FFFFFF" } });
    capa.addImage({ path: k.logoArquivo, x: M, y: 0.67, w, h: alt });
  }
  const data = c.data ?? new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  if (data) capa.addText(data.toUpperCase(), { x: 9.0, y: 0.75, w: 3.63, h: 0.3, align: "right", fontFace: k.fontes.texto, fontSize: 10, color: "FFFFFF", charSpacing: 2, margin: 0 });
  capa.addText(c.titulo, { x: M, y: 3.95, w: W, h: 1.9, fontFace: k.fontes.titulo, italic: true, fontSize: c.titulo.length > 60 ? 36 : 44, color: "FFFFFF", valign: "bottom", margin: 0, fit: "shrink" });
  if (c.subtitulo) capa.addText(c.subtitulo.toUpperCase(), { x: M, y: 6.05, w: W, h: 0.4, fontFace: k.fontes.texto, fontSize: 13, color: cor("laranja"), charSpacing: 3, margin: 0 });
  if (c.autor) capa.addText(c.autor, { x: M, y: 6.55, w: W, h: 0.25, fontFace: k.fontes.texto, fontSize: 10, color: "FFFFFF", margin: 0 });
  const novoSlide = (titulo, kicker) => {
    const sl = p.addSlide();
    numero++;
    sl.background = { color: cor("superficie") };
    if (k.logoArquivo && k.logoDim) {
      const h = 0.3, w = Math.min(h * razaoLogo, 1.9);
      sl.addImage({ path: k.logoArquivo, x: 13.333 - M - w, y: 0.42, w, h: w / razaoLogo });
    }
    sl.addText(kicker, { x: M, y: 0.38, w: 8, h: 0.24, fontFace: k.fontes.texto, fontSize: 9, bold: true, color: cor("laranja"), charSpacing: 2, margin: 0 });
    sl.addText(titulo, { x: M, y: 0.64, w: W - 1.5, h: 0.75, fontFace: k.fontes.titulo, italic: true, fontSize: titulo.length > 70 ? 22 : titulo.length > 45 ? 26 : 30, color: cor("marromEscuro"), valign: "middle", margin: 0, fit: "shrink" });
    sl.addText((c.rodape ?? c.titulo).toUpperCase(), { x: M, y: 7.14, w: W - 1.2, h: 0.18, fontFace: k.fontes.texto, fontSize: 8, color: cor("textoSecundario"), charSpacing: 1, margin: 0 });
    sl.addText(`${String(numero).padStart(2, "0")} / ${String(total).padStart(2, "0")}`, { x: 13.333 - M - 0.8, y: 7.14, w: 0.8, h: 0.18, align: "right", fontFace: k.fontes.texto, fontSize: 8, color: cor("textoSecundario"), margin: 0 });
    return sl;
  };
  if (temAgenda) {
    const agenda = novoSlide("Agenda", "VISÃO GERAL");
    agenda.addText(c.secoes.map((s, i) => ({ text: `${String(i + 1).padStart(2, "0")}   ${s.titulo ?? `Seção ${i + 1}`}`, options: { breakLine: true, paraSpaceAfter: 10 } })), {
      x: M, y: 1.8, w: W, h: 4.8, fontFace: k.fontes.texto, fontSize: 16, color: cor("texto"), valign: "top", margin: 0,
    });
  }
  c.secoes.forEach((s, i) => {
    const titulo = s.titulo ?? `Seção ${i + 1}`;
    const kicker = `SEÇÃO ${String(i + 1).padStart(2, "0")}`;
    let notasPendentes = Boolean(s.notas);
    const anotar = (sl) => { if (notasPendentes) { sl.addNotes(s.notas); notasPendentes = false; } };
    const { blocos } = planoTexto(s);
    if (!blocos.length && !s.tabela && !s.grafico) novoSlide(titulo, kicker);
    blocos.forEach((bloco, n) => {
      const sl = novoSlide(n === 0 ? titulo : `${titulo} (cont.)`, kicker);
      anotar(sl);
      const carga = bloco.reduce((soma, l) => soma + Math.max(1, Math.ceil(l.texto.length / 92)) + (l.item ? 0 : 0.5), 0);
      const runs = bloco.map((l) => ({ text: l.texto, options: { bullet: l.item, breakLine: true, paraSpaceAfter: l.item ? 6 : 10 } }));
      sl.addText(runs, { x: M, y: 1.7, w: W, h: 5.0, valign: "top", fontFace: k.fontes.texto, fontSize: carga > 11 ? 15 : 16, color: cor("texto"), margin: 0 });
    });
    if (s.tabela) {
      const formatos = formatosDaTabela(s.tabela);
      const cabeca = s.tabela.colunas.map((x) => ({ text: x.toUpperCase(), options: { bold: true, color: "FFFFFF", fill: { color: cor("verde") }, fontFace: k.fontes.texto, fontSize: 9, margin: 0.04 } }));
      const totais = totaisTabela(s.tabela);
      const paginas = paginasTabela(s.tabela, alturaTabela(s.tabela));
      let deslocamento = 0;
      paginas.forEach((linhasPag, pagina) => {
        const sl = novoSlide(pagina === 0 ? titulo : `${titulo} (cont.)`, kicker);
        if (pagina === 0) anotar(sl);
        if (pagina === 0 && s.tabela.legenda) sl.addText(s.tabela.legenda, { x: M, y: 1.48, w: W, h: 0.22, fontFace: k.fontes.texto, fontSize: 10, italic: true, color: cor("textoSecundario"), margin: 0 });
        const corpo = linhasPag.map((l, n) => l.map((v, j) => ({
          text: String(fmt(v, formatos[j])),
          options: { align: numerica(formatos[j]) ? "right" : "left", fontFace: k.fontes.texto, fontSize: 9.5, color: cor("texto"), fill: { color: (n + deslocamento) % 2 === 1 ? cor("fundo") : "FFFFFF" }, margin: 0.04 },
        })));
        if (pagina === paginas.length - 1 && totais) corpo.push(totais.map((v, j) => ({
          text: j === 0 ? "Total" : v === null ? "" : String(fmt(v, formatos[j])),
          options: { bold: true, align: j === 0 ? "left" : numerica(formatos[j]) ? "right" : "left", fontFace: k.fontes.texto, fontSize: 9.5, color: cor("texto"), fill: { color: cor("fundo") }, margin: 0.04 },
        })));
        sl.addTable([cabeca, ...corpo], {
          x: M, y: pagina === 0 && s.tabela.legenda ? 1.8 : 1.68, w: W,
          colW: largurasSlide(s.tabela), fontSize: 9.5, fontFace: k.fontes.texto, valign: "middle",
          border: { type: "solid", pt: 0.5, color: cor("borda") }, autoPage: false,
        });
        deslocamento += linhasPag.length;
      });
    }
    if (s.grafico) {
      const sl = novoSlide(titulo, kicker);
      anotar(sl);
      if (s.grafico.legenda) sl.addText(s.grafico.legenda, { x: M, y: 1.45, w: W, h: 0.22, fontFace: k.fontes.texto, fontSize: 10, italic: true, color: cor("textoSecundario"), margin: 0 });
      const linha = s.grafico.tipo === "linha";
      const comum = {
        x: M, y: s.grafico.legenda ? 1.78 : 1.7, w: W, h: 5.0,
        showTitle: Boolean(s.grafico.titulo), title: s.grafico.titulo, titleFontFace: k.fontes.texto, titleFontSize: 14, titleColor: cor("marromEscuro"), titleAlign: "left",
        showLegend: false, showValue: true, dataLabelFontSize: 9, dataLabelColor: cor("texto"),
        dataLabelFontFace: k.fontes.texto, dataLabelFormatCode: formatoNumero(s.grafico.valores),
        chartColors: [cor("verdeMedio")],
        catAxisLabelFontFace: k.fontes.texto, catAxisLabelFontSize: 10, catAxisLabelColor: cor("texto"),
        valAxisLabelFontFace: k.fontes.texto, valAxisLabelFontSize: 10, valAxisLabelColor: cor("textoSecundario"), valAxisLabelFormatCode: "#,##0",
        valGridLine: { color: cor("borda"), style: "solid", size: 0.5 },
        catGridLine: { style: "none" },
      };
      const opcoes = linha
        ? { ...comum, lineSize: 2.5, lineDataSymbol: "circle", lineDataSymbolSize: 7, dataLabelPosition: "t" }
        : { ...comum, barDir: "bar", barGapWidthPct: 55, dataLabelPosition: "outEnd" };
      sl.addChart(linha ? p.charts.LINE : p.charts.BAR, [{ name: s.grafico.titulo ?? "Valor", labels: s.grafico.rotulos, values: s.grafico.valores }], opcoes);
    }
  });
  return Buffer.from(await p.write({ outputType: "nodebuffer" }));
}


const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "arquivo";
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export async function gerarArquivo({ raiz, pessoa, formato, conteudo, nome }) {
  if (typeof pessoa !== "string" || !/^[a-z][a-z0-9-]*$/.test(pessoa)) throw new Error("pessoa inválida");
  if (!FORMATOS.includes(formato)) throw new Error(`formato inválido: use ${FORMATOS.join(", ")}`);
  if (nome !== undefined && (typeof nome !== "string" || nome.length > 120)) throw new Error("nome: precisa ser texto de até 120 caracteres");
  const c = validarConteudo(conteudo);
  const maxColunas = formato === "pptx" ? 5 : ["pdf", "docx", "html"].includes(formato) ? 6 : LIMITES.colunas;
  c.secoes.forEach((s, i) => {
    if (s.tabela && s.tabela.colunas.length > maxColunas) throw new Error(`secoes[${i}].tabela: ${formato} aceita no máximo ${maxColunas} colunas`);
  });
  const k = lerTokens(raiz, pessoa);
  let dados;
  if (c.modelo === "apresentacao" && (formato === "pdf" || formato === "html")) {
    resolverImagens(c, raiz, pessoa);
    const html = htmlApresentacao(c, k);
    dados = formato === "pdf" ? await pdf(html) : Buffer.from(html, "utf8");
  } else {
    // Relatório A4 e os outros formatos: as peças da apresentação viram itens e parágrafos.
    const r = comoRelatorio(c);
    if (formato === "html") dados = Buffer.from(htmlDoModelo(r, k), "utf8");
    else if (formato === "pdf") dados = await pdf(htmlDoModelo(r, k));
    else if (formato === "csv") dados = csv(r);
    else if (formato === "docx") dados = await docx(r, k);
    else if (formato === "xlsx") dados = await xlsx(r, k);
    else dados = await pptx(r, k);
  }
  if (dados.length > MAX_BYTES) throw new Error("o arquivo passa de 50 MB");
  const pasta = join(raiz, "privado", pessoa, "arquivos");
  mkdirSync(pasta, { recursive: true });
  const base = `${hoje()}-${slug(nome?.trim() || c.titulo)}`;
  for (let n = 1; ; n++) {
    const arquivo = `${base}${n > 1 ? `-${n}` : ""}.${formato}`;
    try {
      writeFileSync(join(pasta, arquivo), dados, { flag: "wx" });
      return { caminho: join(pasta, arquivo), relativo: `arquivos/${arquivo}`, bytes: dados.length, formato };
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
}

// Usadas pelo modelo de apresentação (apresentacao.mjs).
export { esc, fmt, formatosDaTabela, totaisTabela, numerica, ehNumero, svgGrafico };
