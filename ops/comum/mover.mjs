#!/usr/bin/env node
// Move arquivos .mjs/.js de ops/ e site/ com `git mv` e reescreve todos os imports relativos
// que apontam para eles (e os imports dos próprios arquivos movidos).
//
// Uso:
//   node ops/comum/mover.mjs [--dry-run] [--sem-teste] [--raiz <dir>] <de> <para> [<de> <para> ...]
//
// Caminhos relativos à raiz do repo. Por padrão leva junto o `<nome>.test.mjs` ao lado
// (--teste-junto, ligado; --sem-teste desliga).
//
// Reescreve: `import/export ... from "x"`, `import "x"`, `import("x")` e
// `new URL("x", import.meta.url)`, só com especificador relativo (./ ou ../).
// Não reescreve strings de caminho (join(RAIZ, "ops", "x.mjs"), config, shell, docs): a
// seção "conferir à mão" do relatório lista onde elas aparecem.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ_PADRAO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PASTAS = ["ops", "site", "Skills"];  // Skills/*/scripts importam de ops/
const IGNORAR = ["node_modules", "site/publico/fonts", "site/publico/marcas", "ops/evals/resultados"];

const posix = (p) => p.split(sep).join("/");

// Especificador relativo entre aspas; `new URL` só vale seguido de `, import.meta.url`.
const RE_ESPEC = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|\bnew\s+URL\(\s*)(['"`])(\.\.?\/[^'"`\n$\\]*)\2/g;
// Caminho absoluto de navegador entre aspas (ex.: '/fila-modelo.mjs').
const RE_ABSOLUTO = /(['"`])(\/(?!\/)[^'"`\s$\\]*)\1/g;

function listar(raiz) {
  const achados = [];
  const andar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, e.name);
      const rel = posix(relative(raiz, abs));
      if (IGNORAR.some((i) => rel === i || rel.endsWith("/" + i) || rel.startsWith(i + "/"))) continue;
      if (e.isDirectory()) andar(abs);
      else if (/\.(mjs|js)$/.test(e.name)) achados.push(abs);
    }
  };
  for (const p of PASTAS) if (existsSync(join(raiz, p))) andar(join(raiz, p));
  return achados;
}

// Especificador novo de `alvoNovo` visto de `arquivoNovo`: POSIX, sempre com ./ ou ../.
export function especificador(arquivoNovo, alvoNovo) {
  const r = posix(relative(dirname(arquivoNovo), alvoNovo));
  return r.startsWith("../") ? r : "./" + r;
}

// Reescreve os especificadores de um arquivo. `mapa`: absoluto antigo -> absoluto novo.
export function reescrever(texto, antigo, mapa) {
  const novoArquivo = mapa.get(antigo) ?? antigo;
  const trocas = [];
  const saida = texto.replace(RE_ESPEC, (m, pre, q, espec, off) => {
    if (pre.startsWith("new") && !/^\s*,\s*import\.meta\.url/.test(texto.slice(off + m.length))) return m;
    const alvoAntigo = resolve(dirname(antigo), espec);
    const alvoNovo = mapa.get(alvoAntigo) ?? alvoAntigo;
    if (alvoNovo === alvoAntigo && novoArquivo === antigo) return m;
    const novo = especificador(novoArquivo, alvoNovo);
    if (novo === espec) return m;
    const ini = off + pre.length + 1;
    const iniLinha = texto.lastIndexOf("\n", ini - 1) + 1;
    let fimLinha = texto.indexOf("\n", ini);
    if (fimLinha < 0) fimLinha = texto.length;
    const linhaAntes = texto.slice(iniLinha, fimLinha).replace(/\r$/, "");
    const col = ini - iniLinha;
    trocas.push({
      linha: texto.slice(0, ini).split("\n").length,
      antes: linhaAntes.trim(),
      depois: (linhaAntes.slice(0, col) + novo + linhaAntes.slice(col + espec.length)).trim(),
    });
    return pre + q + novo + q;
  });
  return { texto: saida, trocas };
}

// Strings '/nome.mjs' (URL do navegador) cujo nome base bate com um arquivo movido.
function absolutos(texto, nomes) {
  const achados = [];
  for (const m of texto.matchAll(RE_ABSOLUTO)) {
    if (!nomes.has(basename(m[2]))) continue;
    achados.push({ linha: texto.slice(0, m.index).split("\n").length, texto: m[0] });
  }
  return achados;
}

function git(raiz, args) {
  return spawnSync("git", args, { cwd: raiz, encoding: "utf8" });
}

// Ocorrências textuais do caminho antigo em arquivos versionados (fora de Projects/ e docs/historico.md).
function conferirAMao(raiz, movimentos) {
  const padroes = new Set();
  for (const [de] of movimentos) {
    const rel = posix(relative(raiz, de));
    const nome = basename(rel);
    const partes = rel.split("/");
    padroes.add(rel);
    padroes.add(partes.map((p) => `"${p}"`).join(", "));
    padroes.add(partes.map((p) => `'${p}'`).join(", "));
    padroes.add(`"${nome}"`);
    padroes.add(`'${nome}'`);
  }
  const args = ["grep", "-n", "-I", "-F"];
  for (const p of padroes) args.push("-e", p);
  args.push("--", ".", ":(exclude)Projects", ":(exclude)docs/historico.md");
  const r = git(raiz, args);
  // Descarta linhas em que o caminho só aparece dentro de especificador relativo (esses o script já reescreve).
  const semEspec = (l) => l.replace(/^[^:]*:\d+:/, "").replace(RE_ESPEC, "");
  return (r.stdout || "").split("\n").map((l) => l.replace(/\r$/, ""))
    .filter((l) => l && [...padroes].some((p) => semEspec(l).includes(p)));
}

// Planeja e (sem dryRun) executa. Devolve o que foi feito para o relatório e para os testes.
export function mover({ raiz = RAIZ_PADRAO, pares, dryRun = false, testeJunto = true }) {
  raiz = resolve(raiz);
  const mapa = new Map();
  const juntar = (de, para) => {
    const a = resolve(raiz, de), b = resolve(raiz, para);
    if (!/\.(mjs|js)$/.test(a) || !/\.(mjs|js)$/.test(b)) throw new Error(`só .mjs/.js: ${de} -> ${para}`);
    if (!existsSync(a)) throw new Error(`não existe: ${de}`);
    if (existsSync(b)) throw new Error(`destino já existe: ${para}`);
    if (mapa.has(a)) throw new Error(`repetido: ${de}`);
    mapa.set(a, b);
  };
  for (const [de, para] of pares) juntar(de, para);
  if (testeJunto) {
    for (const [a, b] of [...mapa]) {
      const semExt = (p) => p.slice(0, -extname(p).length);
      const t = semExt(a) + ".test.mjs";
      if (!mapa.has(t) && existsSync(t)) mapa.set(t, semExt(b) + ".test.mjs");
    }
  }
  const destinos = [...mapa.values()];
  if (new Set(destinos).size !== destinos.length) throw new Error("dois arquivos com o mesmo destino");
  for (const d of destinos) if (existsSync(d)) throw new Error(`destino já existe: ${posix(relative(raiz, d))}`);

  const nomes = new Set([...mapa.keys()].map((a) => basename(a)));
  const reescritos = [];
  const urls = [];
  for (const arquivo of listar(raiz)) {
    const texto = readFileSync(arquivo, "utf8");
    const { texto: novo, trocas } = reescrever(texto, arquivo, mapa);
    const destino = mapa.get(arquivo) ?? arquivo;
    if (novo !== texto) reescritos.push({ arquivo, destino, novo, trocas });
    for (const a of absolutos(texto, nomes)) urls.push({ arquivo: posix(relative(raiz, destino)), ...a });
  }
  const conferir = conferirAMao(raiz, mapa);

  if (!dryRun) {
    for (const [de, para] of mapa) {
      mkdirSync(dirname(para), { recursive: true });
      const r = git(raiz, ["mv", posix(relative(raiz, de)), posix(relative(raiz, para))]);
      if (r.status !== 0) throw new Error(`git mv falhou em ${posix(relative(raiz, de))}: ${r.stderr}`);
    }
    for (const r of reescritos) writeFileSync(r.destino, r.novo);
  }
  const rel = (p) => posix(relative(raiz, p));
  return {
    dryRun,
    movidos: [...mapa].map(([de, para]) => ({ de: rel(de), para: rel(para) })),
    reescritos: reescritos.map((r) => ({ arquivo: rel(r.destino), trocas: r.trocas })),
    urls,
    conferir,
  };
}

export function formatar(res) {
  const L = [];
  L.push(res.dryRun ? "== dry-run: nada foi movido nem gravado ==" : "== feito ==");
  L.push("", `Movidos (${res.movidos.length}):`);
  for (const m of res.movidos) L.push(`  ${m.de} -> ${m.para}`);
  L.push("", `Reescritos (${res.reescritos.length}):`);
  for (const r of res.reescritos) {
    L.push(`  ${r.arquivo}: ${r.trocas.length}`);
    if (res.dryRun) for (const t of r.trocas) L.push(`    ${r.arquivo}:${t.linha}: ${t.antes} -> ${t.depois}`);
  }
  if (res.urls.length) {
    L.push("", "URLs absolutas do navegador com nome de arquivo movido (não alteradas):");
    for (const u of res.urls) L.push(`  ${u.arquivo}:${u.linha}: ${u.texto}`);
  }
  L.push("", `Conferir à mão (${res.conferir.length}): caminhos em texto que o script não reescreve`);
  for (const l of res.conferir) L.push(`  ${l}`);
  return L.join("\n");
}

function principal(argv) {
  let dryRun = false, testeJunto = true, raiz = RAIZ_PADRAO;
  const resto = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") dryRun = true;
    else if (a === "--sem-teste") testeJunto = false;
    else if (a === "--teste-junto") testeJunto = true;
    else if (a === "--raiz") raiz = resolve(argv[++i] ?? "");
    else resto.push(a);
  }
  if (!resto.length || resto.length % 2) {
    console.error("uso: node ops/comum/mover.mjs [--dry-run] [--sem-teste] [--raiz <dir>] <de> <para> [<de> <para> ...]");
    process.exit(2);
  }
  const pares = [];
  for (let i = 0; i < resto.length; i += 2) pares.push([resto[i], resto[i + 1]]);
  try {
    console.log(formatar(mover({ raiz, pares, dryRun, testeJunto })));
  } catch (e) {
    console.error(`erro: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  principal(process.argv.slice(2));
}
