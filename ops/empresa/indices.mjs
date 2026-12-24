// O `_indice.md` de cada pasta do workspace: uma linha por item. O lint cobra (ops/skills/lint.mjs), e quem grava arquivo novo pelo
// servidor (a conversa do Claude Code, a proposta aprovada, a esteira) chama `indexar`, que põe só o que falta: a linha que já está
// escrita nunca muda.
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { gravarAtomico } from "../comum/util.mjs";

// Pastas que exigem `_indice.md`. Skills/ fica de fora: o índice dela é o SKILLS.md.
export const COM_INDICE = ["Spaces", "Projects", "Resources", "Archives"];
export const DATADO = /^\d{4}-\d{2}-\d{2}/;
// Onde cada pasta é um projeto a linha é um link: é por ele que o índice sai sem os projetos que a pessoa ou o agente não vê (filtrarLinks).
const DE_PROJETOS = ["Projects", "Archives/projetos"];
const SLUG = /^[A-Za-z0-9][\w.-]*$/;

const cabeNaLinha = (nome) => !/[`\r\n]/.test(nome);
const precisaDeLinha = (nome) => !/^[._]/.test(nome) && !DATADO.test(nome);
/** Os itens da pasta que o índice dela tem de citar. */
export const itensDoIndice = (pasta) => readdirSync(pasta).filter(precisaDeLinha).sort();

/** O que o índice cita: nome -> número da linha. */
export function citadosNoIndice(texto) {
  const citados = new Map();
  texto.split(/\r?\n/).forEach((linha, i) => {
    const m = linha.match(/^\s*-\s*`([^`]+)`/);
    if (m) citados.set(m[1].replace(/\/$/, ""), i + 1);
    // Índice de projeto cita a pasta pelo link (`- [Nome](slug/INSTRUCOES.md)`).
    const link = linha.match(/^\s*-\s*\[[^\]]+\]\(([^)/]+)\/INSTRUCOES\.md\)/);
    if (link) citados.set(link[1], i + 1);
  });
  return citados;
}

// Põe a linha no fim do bloco da seção (cria a seção se faltar), antes das linhas em branco finais.
export function inserirNaSecao(linhas, secao, nova) {
  let i = linhas.findIndex((l) => l.trim() === secao);
  if (i < 0) { while (linhas.length && !linhas.at(-1).trim()) linhas.pop(); linhas.push("", secao, ""); i = linhas.length - 2; }
  let fim = i + 1;
  while (fim < linhas.length && !linhas[fim].startsWith("## ")) fim++;
  let ult = fim;
  while (ult > i + 1 && !linhas[ult - 1].trim()) ult--;
  if (ult === i + 1) { linhas.splice(i + 1, 0, "", nova); } else linhas.splice(ult, 0, nova);
  return linhas;
}

const tipo = (caminho) => { try { return lstatSync(caminho); } catch { return null; } };
function linhaDe(raiz, pasta, nome) {
  const ehPasta = tipo(join(raiz, pasta, nome))?.isDirectory() === true;
  return ehPasta && DE_PROJETOS.includes(pasta) && SLUG.test(nome) ? `- [${nome}](${nome}/INSTRUCOES.md)` : `- \`${nome}${ehPasta ? "/" : ""}\``;
}
function comLinha(pasta, texto, linha) {
  const fim = texto.includes("\r\n") ? "\r\n" : "\n";
  if (pasta === "Projects" && /^## Ativos\s*$/m.test(texto)) return inserirNaSecao(texto.split(/\r?\n/), "## Ativos", linha).join(fim);
  return `${texto}${!texto || texto.endsWith("\n") ? "" : fim}${linha}${fim}`;
}

/**
 * Põe nos índices o que falta para achar estes arquivos: em cada pasta do caminho, a linha do item; sem `_indice.md`, o arquivo nasce
 * com tudo o que há nela. `caminhos` são relativos à raiz. `pode(indice)`: false deixa aquele índice como está. `nota` entra na linha do
 * arquivo. Pasta que é link não é seguida. Devolve os índices que gravou.
 */
export function indexar(raiz, caminhos, { pode = () => true, nota = "" } = {}) {
  const mexidos = new Set();
  for (const caminho of caminhos) {
    const partes = caminho.split("/");
    if (!COM_INDICE.includes(partes[0])) continue;
    for (let i = 1; i < partes.length; i++) {
      const pasta = partes.slice(0, i).join("/"), nome = partes[i], indice = posix.join(pasta, "_indice.md"), arquivo = join(raiz, indice);
      if (partes[i - 1].startsWith(".") || !tipo(join(raiz, pasta))?.isDirectory()) break;
      if (!pode(indice)) continue;
      const atual = tipo(arquivo), final = (n) => linhaDe(raiz, pasta, n) + (nota && n === nome && i === partes.length - 1 ? ` — ${nota}` : "");
      if (!atual) {
        gravarAtomico(arquivo, [`# ${partes[i - 1]}`, "", ...itensDoIndice(join(raiz, pasta)).filter(cabeNaLinha).map(final), ""].join("\n"));
      } else {
        if (!atual.isFile() || !precisaDeLinha(nome) || !cabeNaLinha(nome)) continue;
        const texto = readFileSync(arquivo, "utf8");
        if (citadosNoIndice(texto).has(nome)) continue;
        gravarAtomico(arquivo, comLinha(pasta, texto, final(nome)));
      }
      mexidos.add(indice);
    }
  }
  return [...mexidos];
}

/** Tira do índice da pasta a linha de um item que saiu dela. Devolve o índice que gravou, ou null. */
export function tirarDoIndice(raiz, caminho) {
  const indice = posix.join(posix.dirname(caminho), "_indice.md"), arquivo = join(raiz, indice);
  if (!tipo(arquivo)?.isFile()) return null;
  const texto = readFileSync(arquivo, "utf8"), linha = citadosNoIndice(texto).get(posix.basename(caminho));
  if (!linha) return null;
  const linhas = texto.split("\n");
  linhas.splice(linha - 1, 1);
  gravarAtomico(arquivo, linhas.join("\n"));
  return indice;
}
