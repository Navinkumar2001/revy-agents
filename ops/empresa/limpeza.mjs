// Limpeza semanal da pasta da empresa: acha o que propor, não mexe em nada (quem propõe é
// proporLimpeza em ops/empresa/brain.mjs, na colheita de segunda).
//   repetidas   linha de MEMORY.md ou LEARNINGS.md que repete outra do mesmo arquivo (data, autor e
//               confirmação não contam); a proposta tira as repetidas e mantém a primeira
//   paradas     .md de Resources/ ou Spaces/ sem commit e sem leitura do agente há DIAS_PARADO dias;
//               a proposta move para Archives/, no mesmo caminho
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { gravarAtomico } from "../comum/util.mjs";
import { relativo, arquivoLeituras } from "../comum/caminhos.mjs";

// ---- Registro de leituras ----
// Última leitura de cada arquivo da pasta da empresa pelo agente (brain__ler), para a limpeza semanal
// (abaixo) saber o que ninguém abre. Fica em estado/leituras.json, fora do git: muda a cada leitura.
// `desde` marca o começo do registro; antes de 90 dias dele, "nunca lido" não quer dizer nada.
// Vários processos (um MCP por pessoa) gravam o mesmo arquivo; perder uma data numa corrida não importa.
export const ARQUIVO_LEITURAS = relativo.leituras;

export function lerLeituras(raiz) {
  try {
    const j = JSON.parse(readFileSync(arquivoLeituras(raiz), "utf8"));
    if (j && typeof j.desde === "string" && j.arquivos && typeof j.arquivos === "object") return j;
  } catch { /* sem registro ainda */ }
  return null;
}

export function marcarLeitura(raiz, caminho, agora = Date.now()) {
  try {
    const rel = posix.normalize(String(caminho ?? "").replace(/\\/g, "/")).replace(/^\.\//, "");
    if (!rel.endsWith(".md") || rel.startsWith("..") || rel.startsWith("/")) return;
    const hoje = new Date(agora).toISOString().slice(0, 10);
    const atual = lerLeituras(raiz) ?? { desde: hoje, arquivos: {} };
    if (atual.arquivos[rel] === hoje) return;
    gravarAtomico(arquivoLeituras(raiz), JSON.stringify({ ...atual, arquivos: { ...atual.arquivos, [rel]: hoje } }) + "\n");
  } catch { /* registrar a leitura nunca atrapalha a leitura */ }
}

// ---- Limpeza ----
export const DIAS_PARADO = 90;
export const MAX_POR_TIPO = 10;
const DIA = 24 * 60 * 60 * 1000;

// O fato sem o que muda de uma cópia para outra: "- 2026-10-01: X (via @ana) (conf. 2026-10-02)" -> "x".
export const fatoDe = (linha) => linha
  .replace(/^\s*-\s*/, "")
  .replace(/^\d{4}-\d{2}-\d{2}:\s*/, "")
  .replace(/\s*\((via @[^)]*|conf\. [^)]*)\)/g, "")
  .toLowerCase().replace(/\s+/g, " ").replace(/[.;!\s]+$/, "").trim();

// O texto sem as linhas repetidas, ou null se não há repetida.
export function semRepetidas(texto) {
  const vistos = new Set();
  let tirou = 0;
  const linhas = texto.split("\n").filter((l) => {
    if (!/^\s*-\s+\S/.test(l)) return true;
    const f = fatoDe(l);
    if (!f) return true;
    if (vistos.has(f)) { tirou++; return false; }
    vistos.add(f);
    return true;
  });
  return tirou ? { texto: linhas.join("\n"), tirou } : null;
}

const git = (raiz, args) => execFileSync("git", args, { cwd: raiz, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const arquivosNoGit = (raiz) => git(raiz, ["ls-files", "-z", "--", "*.md"]).split("\0").filter(Boolean);
const daEmpresa = (rel) => !/^(privado|ops|config|estado|docs|site|node_modules)\//.test(rel) && !rel.split("/").some((p) => p.startsWith("."));

export function repetidas(raiz, { arquivos = arquivosNoGit(raiz) } = {}) {
  const achados = [];
  for (const rel of arquivos.filter(daEmpresa).filter((r) => /(^|\/)(MEMORY|LEARNINGS)\.md$/.test(r) && !r.startsWith("Archives/"))) {
    let texto;
    try { texto = readFileSync(join(raiz, rel), "utf8"); } catch { continue; }
    const r = semRepetidas(texto);
    if (r) achados.push({ caminho: rel, atual: texto, conteudo: r.texto, tirou: r.tirou });
  }
  return achados.slice(0, MAX_POR_TIPO);
}

// Último commit de cada arquivo, numa passada só do log.
function ultimoCommit(raiz) {
  const datas = new Map();
  let quando = null;
  for (const l of git(raiz, ["log", "--format=@%cI", "--name-only", "--", "Resources", "Spaces"]).split("\n")) {
    if (l.startsWith("@")) quando = Date.parse(l.slice(1));
    else if (l && !datas.has(l)) datas.set(l, quando);
  }
  return datas;
}

export function paradas(raiz, { agora = Date.now(), arquivos = arquivosNoGit(raiz), commits = ultimoCommit(raiz), leituras = lerLeituras(raiz) } = {}) {
  if (!leituras) return [];
  const limite = agora - DIAS_PARADO * DIA;
  const registroVelho = Date.parse(leituras.desde) <= limite;
  return arquivos
    .filter((rel) => /^(Resources|Spaces)\//.test(rel) && daEmpresa(rel) && !/(^|\/)(_indice|MEMORY|LEARNINGS)\.md$/.test(rel))
    .filter((rel) => {
      const mudou = commits.get(rel);
      if (!Number.isFinite(mudou) || mudou > limite) return false;
      const lido = leituras.arquivos[rel];
      return lido ? Date.parse(lido) <= limite : registroVelho;
    })
    .slice(0, MAX_POR_TIPO)
    .map((rel) => ({ caminho: rel, destino: posix.join("Archives", rel), mudouEm: new Date(commits.get(rel)).toISOString().slice(0, 10), lidoEm: leituras.arquivos[rel] ?? null }));
}
