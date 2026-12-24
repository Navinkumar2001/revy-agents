// Lê o cabeçalho de um binário do Mac (Mach-O, de uma arquitetura ou "fat"), para o recursos.mjs levar só as bibliotecas que
// o Postgres usa e o empacotamento conferir e assinar cada binário. Puro: roda e tem teste em qualquer sistema.
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import { basename, join } from "node:path";

const FAT = 0xcafebabe, MACHO64 = 0xfeedfacf;
const ARQUITETURAS = { 0x01000007: "x64", 0x0100000c: "arm64" };
const DYLIB = new Set([0x0c, 0x18, 0x1f]); // LOAD_DYLIB, LOAD_WEAK_DYLIB, REEXPORT_DYLIB (sem o bit LC_REQ_DYLD)

// [{ arch, dylibs }] de cada fatia, ou null se não é Mach-O de 64 bits. (0xcafebabe também abre um .class do Java: lá o
// "número de fatias" é a versão do Java, sempre acima de 40.)
export function lerMachO(b) {
  if (b.length < 32) return null;
  let inicios = [0];
  if (b.readUInt32BE(0) === FAT) {
    const n = b.readUInt32BE(4);
    if (n < 1 || n > 8 || b.length < 8 + 20 * n) return null;
    inicios = Array.from({ length: n }, (_, i) => b.readUInt32BE(8 + 20 * i + 8));
  }
  const fatias = [];
  for (const o of inicios) {
    if (b.length < o + 32 || b.readUInt32LE(o) !== MACHO64) return null;
    const dylibs = [];
    let p = o + 32;
    for (let i = b.readUInt32LE(o + 16); i > 0 && p + 8 <= b.length; i--) {
      const [comando, tamanho] = [b.readUInt32LE(p) & 0x7fffffff, b.readUInt32LE(p + 4)];
      if (tamanho < 8) return null;
      if (DYLIB.has(comando)) dylibs.push(b.toString("utf8", p + b.readUInt32LE(p + 8), p + tamanho).split("\0")[0]);
      p += tamanho;
    }
    fatias.push({ arch: ARQUITETURAS[b.readUInt32LE(o + 4)] ?? "outra", dylibs });
  }
  return fatias;
}

function pareceMachO(arquivo) {
  const fd = openSync(arquivo, "r");
  try {
    const b = Buffer.alloc(8);
    if (readSync(fd, b, 0, 8, 0) < 8) return false;
    return b.readUInt32LE(0) === MACHO64 || (b.readUInt32BE(0) === FAT && b.readUInt32BE(4) <= 8);
  } finally { closeSync(fd); }
}

// Todo Mach-O dentro de `pasta` (links simbólicos não contam: o alvo já entra).
export function binariosEm(pasta) {
  const achados = [];
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) andar(p);
      else if (e.isFile() && lstatSync(p).size > 32 && pareceMachO(p)) achados.push(p);
    }
  };
  andar(pasta);
  return achados;
}

// Os nomes das bibliotecas que `programas` carregam de `lib` (por @rpath ou @loader_path), direto ou por outra biblioteca.
// Lança se uma delas não está lá: o programa morreria ao abrir no Mac da pessoa.
export function bibliotecasDe(programas, lib, { ler = readFileSync } = {}) {
  const precisa = new Set(), fila = [...programas];
  while (fila.length) {
    const arquivo = fila.pop();
    for (const { dylibs } of lerMachO(ler(arquivo)) ?? []) {
      for (const nome of dylibs.filter((d) => d.startsWith("@")).map((d) => basename(d))) {
        if (precisa.has(nome)) continue;
        precisa.add(nome);
        const caminho = join(lib, nome);
        try { ler(caminho); } catch { throw new Error(`${basename(arquivo)} precisa de ${nome}, que não está em ${lib}`); }
        fila.push(caminho);
      }
    }
  }
  return [...precisa].sort();
}
