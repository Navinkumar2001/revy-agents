// O que o app leva de outros projetos, com a versão fixa: recursos.mjs baixa, fontes.mjs junta o código-fonte.
export const MINGIT = {
  versao: "2.56.1.windows.2",
  url: "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip",
  sha256: "e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28",
};
// O embedded-postgres não traz o pg_dump, que faz o backup do dia: sai do pacote oficial da mesma versão.
export const POSTGRES = {
  url: "https://get.enterprisedb.com/postgresql/postgresql-16.16-3-windows-x64-binaries.zip",
  sha256: "aef2668e9caf7cb7106335b57b098cb400afe9796912a28f9404de0f5d075ac1",
  programas: ["pg_dump.exe", "pg_restore.exe"],
};

// Mac. O Postgres inteiro sai do pacote oficial (o mesmo de que o @embedded-postgres/darwin-* é feito; aquele não traz o
// pg_dump e perde os links das bibliotecas no npm). Serve às duas arquiteturas: o recursos.mjs separa a do dmg.
export const POSTGRES_MAC = {
  url: "https://get.enterprisedb.com/postgresql/postgresql-16.16-2-osx-binaries.zip",
  sha256: "62dc3fa615194baa4c9bbe270d7be36109be83a28282380d9f7b7927325cc829",
  programas: ["postgres", "initdb", "pg_ctl", "pg_dump", "pg_restore"],
  // plpython3, plperl e pltcl pedem o Python, o Perl e o Tcl da EnterpriseDB em /Library.
  semModulos: ["plpython3.dylib", "plperl.dylib", "pltcl.dylib"],
};
// O git do GitHub Desktop. O Mac limpo não tem git: /usr/bin/git só abre a janela das Command Line Tools.
const DUGITE = "https://github.com/desktop/dugite-native/releases/download/v2.56.1-1/dugite-native-v2.56.1-43cd244-macOS";
export const GIT_MAC = {
  versao: "2.56.1",
  arm64: { url: `${DUGITE}-arm64.tar.gz`, sha256: "50d3cc0c2370304a137f52083912607b458fd05b2e1fed323379a8d264b5582a" },
  x64: { url: `${DUGITE}-x64.tar.gz`, sha256: "4522e2bdcc52c8f205f5fe561d337a24fa0a16d190ac47eb85fcc09a5fdb9da4" },
};
// Do libexec/git-core ficam o git e os comandos dele. O Git Credential Manager (.NET, uns 90 MB) e o LFS saem: o login do
// GitHub é pelo gh, e o MinGit do Windows também não traz o LFS.
export const ficaNoGitDoMac = (nome) => (/^git(-|$)/.test(nome) && !/^git-(credential-manager|lfs)/.test(nome)) || nome === "mergetools";
// Este git não sabe se mudar de lugar (foi montado sem RUNTIME_PREFIX): o bin/git é este roteiro, que diz onde ele está.
export const ROTEIRO_DO_GIT = `#!/bin/sh
raiz="\${0%/*}/.."
export GIT_EXEC_PATH="$raiz/libexec/git-core" GIT_TEMPLATE_DIR="$raiz/share/git-core/templates"
export GIT_CONFIG_SYSTEM="\${GIT_CONFIG_SYSTEM:-$raiz/etc/gitconfig}"
exec "$raiz/libexec/git-core/git" "$@"
`;
// Código-fonte do que o dmg leva com licença GPL ou LGPL: o git (e as receitas do dugite-native) e a libiconv do Postgres.
export const FONTES_DO_MAC = [
  `https://github.com/git/git/archive/refs/tags/v${GIT_MAC.versao}.tar.gz`,
  "https://github.com/desktop/dugite-native/archive/refs/tags/v2.56.1-1.tar.gz",
  "https://ftp.gnu.org/gnu/libiconv/libiconv-1.19.tar.gz",
];

const MSYS = "https://repo.msys2.org/msys/sources/", MINGW = "https://repo.msys2.org/mingw/sources/mingw-w64-";
// Pacotes do MinGit com licença que pede o código-fonte (GPL, LGPL, MPL): nome em etc/package-versions.txt -> onde está o fonte.
const DO_MSYS = { bash: "bash", coreutils: "coreutils", diffutils: "diffutils", findutils: "findutils", gawk: "gawk", grep: "grep", sed: "sed", gmp: "gmp", mpfr: "mpfr", rebase: "rebase", libiconv: "libiconv", libintl: "gettext", libreadline: "readline", "gcc-libs": "gcc" };
const DO_MINGW = { "gettext-runtime": "gettext", libiconv: "libiconv", libidn2: "libidn2", libtasn1: "libtasn1", libunistring: "libunistring", libgcc: "gcc", "ca-certificates": "ca-certificates" };

// `pacotes`: o texto de etc/package-versions.txt; `runtime`: a saída do `uname -r` do MinGit (3.6.12-<commit>.x86_64).
// Lança se um pacote da lista sumiu: a lista mudou com o MinGit e precisa ser revista.
export function enderecosDosFontes({ pacotes, runtime }) {
  const versoes = new Map(pacotes.split(/\r?\n/).filter(Boolean).map((l) => l.trim().split(/\s+/)));
  const de = (mapa, prefixo, base) => Object.entries(mapa).map(([pacote, fonte]) => {
    const versao = versoes.get(prefixo + pacote);
    if (!versao) throw new Error(`o MinGit não lista mais o pacote ${prefixo + pacote}: reveja desktop/de-fora.mjs`);
    return `${base}${fonte}-${versao}.src.tar.zst`;
  });
  const commit = /-([0-9a-f]{7,40})\./.exec(runtime)?.[1], extra = /\.([0-9a-f]{7,40})-\d+$/.exec(versoes.get("mingw-w64-ucrt-x86_64-git-extra") ?? "")?.[1];
  if (!commit || !extra) throw new Error("não achei o commit do msys2-runtime ou do build-extra no MinGit");
  return [...new Set([
    `https://github.com/git-for-windows/git/archive/refs/tags/v${MINGIT.versao}.tar.gz`,
    `https://github.com/git-for-windows/msys2-runtime/archive/${commit}.tar.gz`,
    `https://github.com/git-for-windows/build-extra/archive/${extra}.tar.gz`,
    ...de(DO_MSYS, "", MSYS), ...de(DO_MINGW, "mingw-w64-ucrt-x86_64-", MINGW),
    // libintl-9.dll e libiconv-2.dll que vêm com o Postgres (LGPL).
    "https://ftp.gnu.org/gnu/gettext/gettext-0.19.8.tar.gz", "https://ftp.gnu.org/gnu/libiconv/libiconv-1.15.tar.gz",
  ])];
}
