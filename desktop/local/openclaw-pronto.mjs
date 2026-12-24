// O OpenClaw que vem pronto no app, em resources/openclaw/ (montado pelo recursos.mjs):
//   openclaw-<versão>.tgz    o node_modules que o npm instalaria na primeira abertura, num arquivo só
//   openclaw-<versão>.json   { versao, entradas }: quantas entradas o tgz tem, para a barra andar de verdade
// Extrair 30 mil arquivos de um tgz leva uns segundos; o npm leva minutos (baixa ~330 pacotes e grava cada um).
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const nomeDoPacote = (versao) => `openclaw-${versao}.tgz`;
export const nomeDaFicha = (versao) => `openclaw-${versao}.json`;

// O pacote da versão pedida em `pasta`, ou null (pasta sem ele, de outra versão, ou ficha estragada).
export function pacoteDaVersao(pasta, versao, { existe = existsSync, ler = (a) => readFileSync(a, "utf8") } = {}) {
  if (!pasta || !versao) return null;
  const arquivo = join(pasta, nomeDoPacote(versao));
  if (!existe(arquivo)) return null;
  try {
    const ficha = JSON.parse(ler(join(pasta, nomeDaFicha(versao))));
    return ficha.versao === versao ? { arquivo, entradas: Number(ficha.entradas) || 0 } : null;
  } catch {
    return null;
  }
}

// O tar do Windows (bsdtar, em System32 desde o Windows 10 1803). O do Git Bash, se viesse antes no PATH, não serve.
export const tarDoWindows = (env = process.env) => join(env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
// No Mac o tar também é o bsdtar, sempre em /usr/bin (um GNU tar do Homebrew não escreveria as linhas "x " no stderr).
export const tarDoSistema = (plataforma = process.platform) => (plataforma === "darwin" ? "/usr/bin/tar" : tarDoWindows());

// Um `extrair(arquivo, destino)` para o instalarDoPacote do motor. Com -v o bsdtar escreve uma linha "x <caminho>" por
// entrada no stderr: contadas contra `entradas`, dão a fração para `aoAndar`. Devolve promessa de { status, stderr }
// (stderr sem as linhas "x ", até 4000 caracteres).
export function extrairComTar({ tar = tarDoSistema(), entradas = 0, aoAndar = () => {}, gerar = spawn } = {}) {
  return (arquivo, destino) => new Promise((ok) => {
    let filho;
    try {
      filho = gerar(tar, ["-xvf", arquivo, "-C", destino], { shell: false, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) { ok({ status: 1, stderr: String(e?.message ?? e) }); return; }
    let resto = "", stderr = "", feitas = 0;
    const linha = (l) => {
      if (!l.trim()) return;
      if (l.startsWith("x ")) {
        feitas++;
        if (entradas > 0) try { aoAndar(Math.min(1, feitas / entradas)); } catch { /* a barra não derruba a extração */ }
      } else if (stderr.length < 4000) stderr += `${l}\n`;
    };
    filho.stderr.setEncoding("utf8");
    filho.stderr.on("data", (p) => {
      resto += p;
      const linhas = resto.split(/\r?\n/);
      resto = linhas.pop();
      for (const l of linhas) linha(l);
    });
    filho.on("error", (e) => ok({ status: 1, stderr: `${stderr}${e.message}\n` }));
    filho.on("close", (status) => { linha(resto); ok({ status, stderr }); });
  });
}
