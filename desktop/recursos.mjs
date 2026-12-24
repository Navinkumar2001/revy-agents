#!/usr/bin/env node
// Monta desktop/recursos/, o que o app do modo B leva em resources/ (o depois-de-empacotar.cjs copia):
//   motor/     o motor deste repo (arquivos do git, sem testes, desktop/, docs/, landing/ e entrar/) com o node_modules de produção
//   mingit/    Windows: o Git para Windows mínimo, com uma cópia do sh.exe (bash 5) chamada bash.exe
//   git/       Mac: o git do GitHub Desktop (dugite-native); o bash é o do sistema
//   postgres/  Windows: os binários do embedded-postgres, sem as DLLs do pgAdmin, e o pg_dump e o pg_restore da mesma
//              versão. Mac: os do pacote oficial, só da arquitetura deste Mac e só as bibliotecas que eles usam
//   npm/       o npm que baixa o Claude Code na primeira abertura (o Electron não traz npm), e o OpenClaw se o de openclaw/ falhar
//   openclaw/  o OpenClaw da versão fixa do motor já instalado, num tgz só, e a ficha dele (desktop/local/openclaw-pronto.mjs)
// Rodar de novo refaz o motor e o resto só se falta. No Mac o resultado é só da arquitetura do Node que roda o script
// (arquivo `arquitetura`): cada dmg sai de um Mac do seu tipo. Uso: npm run recursos (Windows e Mac)
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync, copyFileSync } from "node:fs";
import { isAbsolute, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assinarBinarios } from "./assinar-mac.mjs";
import { GIT_MAC, MINGIT, POSTGRES, POSTGRES_MAC, ROTEIRO_DO_GIT, ficaNoGitDoMac } from "./de-fora.mjs";
import { bibliotecasDe, lerMachO } from "./macho.mjs";
import { nomeDaFicha, nomeDoPacote, tarDoSistema } from "./local/openclaw-pronto.mjs";

const DESKTOP = dirname(fileURLToPath(import.meta.url));
const REPO = join(DESKTOP, "..");
const SAIDA = join(DESKTOP, "recursos");
const FORA_DO_MOTOR = [/^desktop\//, /^docs\//, /^landing\//, /^entrar\//, /\.test\.mjs$/, /^\.github\//];

const passo = (t) => console.log(`recursos: ${t}`);

// O tar do Windows e o do Mac (bsdtar) abrem zip; o do Git Bash, se vier antes no PATH, não.
const TAR = tarDoSistema();
const MAC = process.platform === "darwin";
async function baixarZip(nome, { url, sha256 }) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${nome}: ${r.status}`);
  const zip = Buffer.from(await r.arrayBuffer());
  const hash = createHash("sha256").update(zip).digest("hex");
  if (hash !== sha256) throw new Error(`${nome} com sha256 errado: ${hash}`);
  const arquivo = join(SAIDA, `${nome}.zip`);
  writeFileSync(arquivo, zip);
  return arquivo;
}

async function mingit() {
  const pasta = join(SAIDA, "mingit");
  if (existsSync(join(pasta, "usr", "bin", "bash.exe"))) return passo("mingit já está");
  passo("baixando o MinGit");
  const arquivo = await baixarZip("mingit", MINGIT);
  rmSync(pasta, { recursive: true, force: true });
  mkdirSync(pasta, { recursive: true });
  execFileSync(TAR, ["-xf", arquivo, "-C", pasta]);
  rmSync(arquivo);
  // O serviço do gateway roda `exec bash ...` e o Claude Code quer um bash.exe: o sh.exe do MinGit é o bash 5.
  copyFileSync(join(pasta, "usr", "bin", "sh.exe"), join(pasta, "usr", "bin", "bash.exe"));
}

async function gitDoMac() {
  const pasta = join(SAIDA, "git");
  if (existsSync(join(pasta, "bin", "git"))) return passo("git já está");
  passo("baixando o git");
  const arquivo = await baixarZip("git", GIT_MAC[process.arch]);
  rmSync(pasta, { recursive: true, force: true });
  mkdirSync(pasta, { recursive: true });
  execFileSync(TAR, ["-xzf", arquivo, "-C", pasta]);
  rmSync(arquivo);
  const nucleo = join(pasta, "libexec", "git-core");
  for (const nome of readdirSync(nucleo)) if (!ficaNoGitDoMac(nome)) rmSync(join(nucleo, nome), { recursive: true, force: true });
  rmSync(join(pasta, "bin"), { recursive: true, force: true });
  mkdirSync(join(pasta, "bin"));
  writeFileSync(join(pasta, "bin", "git"), ROTEIRO_DO_GIT);
  chmodSync(join(pasta, "bin", "git"), 0o755);
}

// O zip oficial serve às duas arquiteturas e tem a mesma biblioteca copiada com até três nomes (eram links): fica uma cópia de
// cada, só da arquitetura deste Mac, e os outros nomes voltam a ser links, relativos.
async function postgresDoMac() {
  const pasta = join(SAIDA, "postgres");
  if (POSTGRES_MAC.programas.every((f) => existsSync(join(pasta, "bin", f)))) return passo("postgres já está");
  passo("baixando o Postgres");
  const arquivo = await baixarZip("postgres-oficial", POSTGRES_MAC);
  const tudo = join(SAIDA, "postgres-aberto"), novo = join(SAIDA, "postgres-montando");
  for (const p of [tudo, novo, pasta]) rmSync(p, { recursive: true, force: true });
  mkdirSync(tudo, { recursive: true });
  execFileSync(TAR, ["-xf", arquivo, "-C", tudo, "--strip-components", "1", ...POSTGRES_MAC.programas.map((f) => `pgsql/bin/${f}`), "pgsql/lib", "pgsql/share/postgresql", "pgsql/server_license.txt"]);
  rmSync(arquivo);
  for (const p of ["bin", join("lib", "postgresql"), "share"]) mkdirSync(join(novo, p), { recursive: true });
  cpSync(join(tudo, "share", "postgresql"), join(novo, "share", "postgresql"), { recursive: true });
  copyFileSync(join(tudo, "server_license.txt"), join(novo, "server_license.txt"));
  const modulos = readdirSync(join(tudo, "lib", "postgresql")).filter((f) => f.endsWith(".dylib") && !POSTGRES_MAC.semModulos.includes(f)).map((f) => join("lib", "postgresql", f));
  const programas = POSTGRES_MAC.programas.map((f) => join("bin", f));
  const bibliotecas = bibliotecasDe([...programas, ...modulos].map((f) => join(tudo, f)), join(tudo, "lib"));
  for (const f of [...programas, ...modulos]) soDestaArquitetura(join(tudo, f), join(novo, f));
  const jaFoi = new Map(); // conteúdo -> nome
  for (const nome of bibliotecas) {
    const hash = createHash("sha256").update(readFileSync(join(tudo, "lib", nome))).digest("hex");
    if (jaFoi.has(hash)) symlinkSync(jaFoi.get(hash), join(novo, "lib", nome));
    else { jaFoi.set(hash, nome); soDestaArquitetura(join(tudo, "lib", nome), join(novo, "lib", nome)); }
  }
  rmSync(tudo, { recursive: true, force: true });
  renameSync(novo, pasta);
  passo(`postgres: ${modulos.length} módulos e ${bibliotecas.length} bibliotecas`);
}

function soDestaArquitetura(de, para) {
  const fatias = lerMachO(readFileSync(de)) ?? [];
  if (!fatias.some((f) => f.arch === process.arch)) throw new Error(`${de} não tem ${process.arch}`);
  if (fatias.length === 1) copyFileSync(de, para);
  else execFileSync("lipo", [de, "-thin", process.arch === "x64" ? "x86_64" : "arm64", "-output", para]);
  chmodSync(para, 0o755);
}

function motor() {
  const pasta = join(SAIDA, "motor");
  passo("copiando o motor");
  rmSync(pasta, { recursive: true, force: true });
  const arquivos = execFileSync("git", ["ls-files", "-z"], { cwd: REPO, encoding: "utf8" }).split("\0").filter(Boolean).filter((a) => !FORA_DO_MOTOR.some((r) => r.test(a)));
  for (const rel of arquivos) {
    const de = join(REPO, ...rel.split("/"));
    if (!existsSync(de)) continue;
    const para = join(pasta, ...rel.split("/"));
    mkdirSync(dirname(para), { recursive: true });
    copyFileSync(de, para);
  }
  passo(`motor: ${arquivos.length} arquivos; instalando as dependências de produção`);
  // npm.cmd só roda pelo shell no Windows; a linha é fixa, sem nada de fora.
  const r = spawnSync("npm ci --omit=dev --no-fund --no-audit", { cwd: pasta, stdio: "inherit", shell: true });
  if (r.status !== 0) throw new Error("npm ci do motor falhou");
}

async function postgres() {
  const pasta = join(SAIDA, "postgres");
  if (["pg_ctl.exe", ...POSTGRES.programas].every((f) => existsSync(join(pasta, "bin", f)))) return passo("postgres já está");
  passo("copiando o Postgres");
  const origem = join(DESKTOP, "node_modules", "@embedded-postgres", "windows-x64", "native");
  cpSync(origem, pasta, { recursive: true, filter: (de) => !/[\\/](wx[^\\/]*\.dll|testplug\.dll)$/i.test(de) });
  passo("baixando o pg_dump");
  const arquivo = await baixarZip("postgres-oficial", POSTGRES);
  execFileSync(TAR, ["-xf", arquivo, "-C", pasta, "--strip-components", "1", ...POSTGRES.programas.map((f) => `pgsql/bin/${f}`)]);
  rmSync(arquivo);
}

function npm() {
  const pasta = join(SAIDA, "npm");
  if (existsSync(join(pasta, "bin", "npm-cli.js"))) return passo("npm já está");
  passo("copiando o npm");
  // Os links de .bin ficam relativos: sem o verbatim o Node os troca pelo caminho absoluto desta máquina.
  cpSync(join(DESKTOP, "node_modules", "npm"), pasta, { recursive: true, ...(MAC && { verbatimSymlinks: true }) });
}

// Link que sai da pasta (ou não chega a lugar nenhum) faz o codesign recusar o app inteiro sem dizer qual é.
function conferirLinks(pasta) {
  const raiz = realpathSync(pasta);
  for (const f of readdirSync(pasta, { recursive: true, withFileTypes: true })) {
    if (!f.isSymbolicLink()) continue;
    const link = join(f.parentPath, f.name), destino = readlinkSync(link);
    if (isAbsolute(destino) || !existsSync(link) || !realpathSync(link).startsWith(`${raiz}/`)) throw new Error(`link que o app não pode levar: ${link} -> ${destino}`);
  }
}

// O OpenClaw como o app instalaria na primeira abertura (o mesmo npm, a mesma linha), num tgz. Os módulos nativos dele vêm
// prontos para a plataforma do Node que roda este script (N-API), e ele serve. Os .map (uns 6 mil arquivos que nada lê para
// rodar) ficam de fora: menos arquivo para gravar. Extrair o tgz na primeira abertura leva segundos; o npm, minutos.
function openclaw() {
  const pasta = join(SAIDA, "openclaw");
  const versao = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).brain.openclaw;
  const [pacote, ficha] = [join(pasta, nomeDoPacote(versao)), join(pasta, nomeDaFicha(versao))];
  if (existsSync(pacote) && existsSync(ficha)) return passo(`openclaw ${versao} já está`);
  passo(`instalando o OpenClaw ${versao}`);
  rmSync(pasta, { recursive: true, force: true }); // a versão de antes não vai junto
  const montando = join(SAIDA, "openclaw-montando");
  rmSync(montando, { recursive: true, force: true });
  mkdirSync(montando, { recursive: true });
  const r = spawnSync(process.execPath, [join(DESKTOP, "node_modules", "npm", "bin", "npm-cli.js"), "install", "--prefix", montando, "--no-fund", "--no-audit", "--save-exact", `openclaw@${versao}`], {
    cwd: montando, stdio: "inherit",
  });
  if (r.status !== 0) throw new Error(`npm não instalou o OpenClaw ${versao}`);
  let mapas = 0;
  const tirarMapas = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) tirarMapas(p);
      else if (e.name.endsWith(".map")) { rmSync(p); mapas++; }
    }
  };
  tirarMapas(montando);
  passo(`openclaw: ${mapas} .map fora; empacotando`);
  mkdirSync(pasta, { recursive: true });
  if (MAC) assinarBinarios(montando);
  const tar = TAR;
  // COPYFILE_DISABLE: sem ele o tar do Mac guarda os atributos de cada arquivo num "._nome" ao lado.
  execFileSync(tar, ["-czf", pacote, "-C", montando, "."], { stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, COPYFILE_DISABLE: "1" } });
  const entradas = execFileSync(tar, ["-tzf", pacote], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean).length;
  writeFileSync(ficha, `${JSON.stringify({ versao, entradas })}\n`);
  rmSync(montando, { recursive: true, force: true });
  passo(`openclaw: ${entradas} entradas`);
}

if (process.platform !== "win32" && !MAC) {
  passo("só há modo local no Windows e no Mac: nada a preparar");
  process.exit(0);
}
mkdirSync(SAIDA, { recursive: true });
if (MAC) {
  const marca = join(SAIDA, "arquitetura");
  const antes = existsSync(marca) ? readFileSync(marca, "utf8").trim() : null;
  if (antes && antes !== process.arch) { rmSync(SAIDA, { recursive: true, force: true }); mkdirSync(SAIDA, { recursive: true }); }
  writeFileSync(marca, `${process.arch}\n`);
}
await (MAC ? gitDoMac() : mingit());
await (MAC ? postgresDoMac() : postgres());
npm();
openclaw();
if (!process.argv.includes("--sem-motor")) motor();
if (MAC) for (const p of ["git", "postgres", "npm", "motor"].filter((p) => existsSync(join(SAIDA, p)))) {
  conferirLinks(join(SAIDA, p));
  const { total, assinados } = assinarBinarios(join(SAIDA, p));
  passo(`${p}: ${total} binários, ${assinados} assinados aqui`);
}
passo(`pronto (versão do app ${JSON.parse(readFileSync(join(DESKTOP, "package.json"), "utf8")).version})`);
