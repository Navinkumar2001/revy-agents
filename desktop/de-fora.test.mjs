import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MINGIT, ROTEIRO_DO_GIT, enderecosDosFontes, ficaNoGitDoMac } from "./de-fora.mjs";

const MINGW = "mingw-w64-ucrt-x86_64-";
const PACOTES = [...["bash 5.3.020-1", "coreutils 9.0-1", "diffutils 3.12-1", "findutils 4.11.0-2", "gawk 5.4.2-1", "grep 1~3.12-1", "sed 4.10-1", "gmp 6.3.0-2", "mpfr 4.2.2-1", "rebase 4.6.6-1", "libiconv 1.19.1-1", "libintl 0.22.5-1", "libreadline 8.3.006-2", "gcc-libs 16.2.0-1"],
  ...["gettext-runtime 1.0-1", "libiconv 1.19.1-1", "libidn2 2.3.8-5", "libtasn1 4.21.0-2", "libunistring 1.5-1", "libgcc 16.2.0-7", "ca-certificates 20261123-1", "git-extra 1.1.729.489bfc71c-1"].map((l) => MINGW + l)];

test("cada programa GPL do MinGit tem o fonte da versão exata, e pacote que sumiu para a publicação", () => {
  const enderecos = enderecosDosFontes({ pacotes: PACOTES.join("\r\n"), runtime: "3.6.12-d25c02bd.x86_64\n" });
  for (const parte of ["git/archive/refs/tags/v2.56.1.windows.2.tar.gz", "msys2-runtime/archive/d25c02bd.tar.gz", "build-extra/archive/489bfc71c.tar.gz", "/bash-5.3.020-1.src.tar.zst", "/readline-8.3.006-2.src.tar.zst", "/mingw-w64-gcc-16.2.0-7.src.tar.zst"]) {
    assert.equal(enderecos.filter((e) => e.endsWith(parte)).length, 1, parte);
  }
  assert.throws(() => enderecosDosFontes({ pacotes: PACOTES.slice(1).join("\n"), runtime: "3.6.12-d25c02bd.x86_64" }), /bash/);
  assert.throws(() => enderecosDosFontes({ pacotes: PACOTES.join("\n"), runtime: "3.6.12" }), /commit/);
});

test("a versão do MinGit é a mesma no endereço, nos avisos de licença e no workflow que publica os fontes", () => {
  const raiz = join(import.meta.dirname, "..");
  assert.ok(MINGIT.url.includes(`/v${MINGIT.versao}/`));
  assert.ok(readFileSync(join(raiz, "THIRD_PARTY_NOTICES.md"), "utf8").includes(`MinGit ${MINGIT.versao}`));
  const workflow = readFileSync(join(raiz, ".github", "workflows", "desktop-release.yml"), "utf8");
  assert.match(workflow, /node fontes\.mjs/);
  assert.match(workflow, /test -f "saida\/Revy-\$\{V\}-codigo-fonte-de-terceiros\.tar"/);
});

test("git do Mac: ficam o git e os comandos dele; saem o gerenciador de senhas em .NET e o LFS; o roteiro acha a pasta sozinho", () => {
  const nomes = ["git", "git-remote-https", "git-submodule", "mergetools", "git-credential-osxkeychain", "git-credential-manager", "git-credential-manager.deps.json", "git-lfs", "System.IO.dll", "libcoreclr.dylib", "createdump", "uninstall.sh", "pt-BR"];
  assert.deepEqual(nomes.filter(ficaNoGitDoMac), ["git", "git-remote-https", "git-submodule", "mergetools", "git-credential-osxkeychain"]);
  assert.match(ROTEIRO_DO_GIT, /^#!\/bin\/sh\nraiz="\$\{0%\/\*\}\/\.\."\n/);
  assert.match(ROTEIRO_DO_GIT, /exec "\$raiz\/libexec\/git-core\/git" "\$@"/);
});
