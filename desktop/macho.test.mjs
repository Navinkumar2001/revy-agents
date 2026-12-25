import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binariosEm, bibliotecasDe, lerMachO } from "./macho.mjs";
import { assinarBinarios } from "./assinar-mac.mjs";

// Um Mach-O só com cabeçalho e as bibliotecas pedidas.
function machO(arch, dylibs = []) {
  const comandos = dylibs.map((d) => {
    const nome = Buffer.from(`${d}\0`), b = Buffer.alloc(24 + Math.ceil(nome.length / 8) * 8);
    b.writeUInt32LE(0x0c, 0); b.writeUInt32LE(b.length, 4); b.writeUInt32LE(24, 8); nome.copy(b, 24);
    return b;
  });
  const c = Buffer.alloc(32);
  c.writeUInt32LE(0xfeedfacf, 0); c.writeUInt32LE(arch === "x64" ? 0x01000007 : 0x0100000c, 4); c.writeUInt32LE(dylibs.length, 16);
  return Buffer.concat([c, ...comandos, Buffer.alloc(8)]);
}
function fat(...fatias) {
  const c = Buffer.alloc(8 + 20 * fatias.length);
  c.writeUInt32BE(0xcafebabe, 0); c.writeUInt32BE(fatias.length, 4);
  let o = c.length;
  fatias.forEach((f, i) => { c.writeUInt32BE(o, 8 + 20 * i + 8); c.writeUInt32BE(f.length, 8 + 20 * i + 12); o += f.length; });
  return Buffer.concat([c, ...fatias]);
}

test("lê a arquitetura e as bibliotecas, de uma fatia só ou de duas; o que não é Mach-O dá null", () => {
  assert.deepEqual(lerMachO(machO("arm64", ["@rpath/liba.dylib", "/usr/lib/libSystem.B.dylib"])), [{ arch: "arm64", dylibs: ["@rpath/liba.dylib", "/usr/lib/libSystem.B.dylib"] }]);
  assert.deepEqual(lerMachO(fat(machO("x64"), machO("arm64"))).map((f) => f.arch), ["x64", "arm64"]);
  assert.equal(lerMachO(Buffer.from("#!/bin/sh\nexec outra coisa bem comprida aqui\n")), null);
  const java = Buffer.alloc(64); java.writeUInt32BE(0xcafebabe, 0); java.writeUInt32BE(52, 4);
  assert.equal(lerMachO(java), null, "um .class do Java começa igual ao fat");
});

test("bibliotecas do Postgres: as diretas e as das bibliotecas, sem as do sistema; a que falta para a montagem", () => {
  const disco = { [join("bin", "postgres")]: machO("arm64", ["@rpath/libb.dylib", "/usr/lib/libpam.dylib"]), [join("lib", "libb.dylib")]: machO("arm64", ["@loader_path/liba.dylib"]), [join("lib", "liba.dylib")]: machO("arm64", ["@rpath/libb.dylib"]) };
  const ler = (p) => { if (!disco[p]) throw new Error("ENOENT"); return disco[p]; };
  assert.deepEqual(bibliotecasDe([join("bin", "postgres")], "lib", { ler }), ["liba.dylib", "libb.dylib"]);
  delete disco[join("lib", "liba.dylib")];
  assert.throws(() => bibliotecasDe([join("bin", "postgres")], "lib", { ler }), /libb\.dylib precisa de liba\.dylib/);
});

test("assina só o binário sem assinatura válida, e o codesign que falha para a montagem", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "macho-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(pasta, "sub"));
  writeFileSync(join(pasta, "assinado"), machO("arm64"));
  writeFileSync(join(pasta, "sub", "nu.node"), fat(machO("x64"), machO("arm64")));
  writeFileSync(join(pasta, "leia.txt"), "texto que não é programa nenhum, só para constar");
  assert.deepEqual(binariosEm(pasta).sort(), [join(pasta, "assinado"), join(pasta, "sub", "nu.node")]);
  const chamadas = [];
  const rodar = (args) => { chamadas.push(args); return { status: args[0] === "--verify" && args.at(-1).endsWith("nu.node") ? 1 : 0 }; };
  assert.deepEqual(assinarBinarios(pasta, { rodar }), { total: 2, assinados: 1 });
  assert.deepEqual(chamadas.filter((a) => a[0] === "--force").map((a) => a.at(-1)), [join(pasta, "sub", "nu.node")]);
  assert.throws(() => assinarBinarios(pasta, { rodar: () => ({ status: 1, stderr: "negado" }) }), /não assinou .*negado/);
});
