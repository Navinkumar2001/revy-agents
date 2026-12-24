#!/usr/bin/env node
// Monta desktop/recursos/, o que o instalador do modo B leva em resources/ (o depois-de-empacotar.cjs copia):
//   motor/     o motor deste repo (arquivos do git, sem testes, desktop/, docs/, landing/ e entrar/) com o node_modules de produção
//   mingit/    o Git para Windows mínimo, com uma cópia do sh.exe (bash 5) chamada bash.exe
//   postgres/  os binários do embedded-postgres, sem as DLLs do pgAdmin, e o pg_dump e o pg_restore da mesma versão
//   npm/       o npm que baixa o Claude Code na primeira abertura (o Electron não traz npm), e o OpenClaw se o de openclaw/ falhar
//   openclaw/  o OpenClaw da versão fixa do motor já instalado, num tgz só, e a ficha dele (desktop/local/openclaw-pronto.mjs)
// Rodar de novo refaz o motor e o resto só se falta. Uso: npm run recursos (só no Windows; no Mac não faz nada)
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MINGIT, POSTGRES } from "./de-fora.mjs";
import { nomeDaFicha, nomeDoPacote, tarDoWindows } from "./local/openclaw-pronto.mjs";

const DESKTOP = dirname(fileURLToPath(import.meta.url));
const REPO = join(DESKTOP, "..");
const SAIDA = join(DESKTOP, "recursos");
const FORA_DO_MOTOR = [/^desktop\//, /^docs\//, /^landing\//, /^entrar\//, /\.test\.mjs$/, /^\.github\//];

const passo = (t) => console.log(`recursos: ${t}`);

// O tar do Windows (bsdtar) abre zip; o do Git Bash, se vier antes no PATH, não.
const TAR = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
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
  cpSync(join(DESKTOP, "node_modules", "npm"), pasta, { recursive: true });
}

// O OpenClaw como o app instalaria na primeira abertura (o mesmo npm, a mesma linha), num tgz. Os módulos nativos dele vêm
// prontos para win32-x64 (N-API), então o Node que roda este script serve. Os .map (uns 6 mil arquivos que nada lê para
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
  const tar = tarDoWindows();
  execFileSync(tar, ["-czf", pacote, "-C", montando, "."], { stdio: ["ignore", "ignore", "ignore"] });
  const entradas = execFileSync(tar, ["-tzf", pacote], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean).length;
  writeFileSync(ficha, `${JSON.stringify({ versao, entradas })}\n`);
  rmSync(montando, { recursive: true, force: true });
  passo(`openclaw: ${entradas} entradas`);
}

// O modo local só existe no Windows (MinGit e Postgres windows-x64). No Mac o app é só a janela do servidor: nada a montar.
if (process.platform !== "win32") {
  passo("fora do Windows não há modo local: nada a preparar");
  process.exit(0);
}
mkdirSync(SAIDA, { recursive: true });
await mingit();
await postgres();
npm();
openclaw();
if (!process.argv.includes("--sem-motor")) motor();
passo(`pronto (versão do app ${JSON.parse(readFileSync(join(DESKTOP, "package.json"), "utf8")).version})`);
