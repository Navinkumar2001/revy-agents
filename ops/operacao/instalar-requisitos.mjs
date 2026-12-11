// Confere o que a instalação local precisa e diz o que falta. Nunca instala nada.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { acharBash } from "./servico.mjs";
import { acharNpm } from "./instalar-runtime.mjs";

// `docker info` trava com o Docker Desktop ainda subindo; sem teto a instalação ficaria parada.
const TETO_MS = 15_000;

const COMO = Object.freeze({
  node: "Node 24 (>= 24.16): instale pelo nodejs.org ou pelo nvm (o motor tem .nvmrc)",
  npm: "o npm que vem com o Node: reinstale o Node pelo nodejs.org",
  git: "Git: git-scm.com",
  "git-bash": "Git Bash: vem no Git for Windows (git-scm.com)",
  docker: "Docker rodando: Docker Desktop no Windows e no macOS, Docker Engine no Linux",
  linger: "rode loginctl enable-linger $USER (pode pedir sua senha)",
});

function nodeServe(versao) {
  const [maior, menor] = String(versao).split(".").map(Number);
  return maior === 24 && menor >= 16;
}

function achouClaude({ plataforma, ambiente, existe }) {
  const win = plataforma === "win32";
  const caminho = win ? path.win32 : path.posix;
  const chave = Object.keys(ambiente).find((k) => k.toUpperCase() === "PATH");
  const nomes = win ? ["claude.exe", "claude.cmd", "claude"] : ["claude"];
  const pastas = (chave ? String(ambiente[chave] ?? "") : "").split(win ? ";" : ":").filter(Boolean);
  return pastas.some((pasta) => nomes.some((n) => existe(caminho.join(pasta, n))));
}

export function conferirRequisitos({ plataforma = process.platform, versaoNode = process.versions.node, executar = spawnSync, ambiente = process.env, existe = existsSync, node = process.execPath } = {}) {
  const faltas = [];
  const avisos = [];
  const falta = (item) => faltas.push({ item, como: COMO[item] });
  const roda = (cmd, args) => {
    try {
      return executar(cmd, args, { encoding: "utf8", timeout: TETO_MS, shell: false });
    } catch {
      return { status: 1 };
    }
  };

  if (!nodeServe(versaoNode)) falta("node");
  if (!acharNpm({ node, plataforma, existe })) falta("npm");
  if (roda("git", ["--version"]).status !== 0) falta("git");
  if (plataforma === "win32" && !acharBash({ ambiente, existe, plataforma })) falta("git-bash");
  if (roda("docker", ["info", "--format", "{{.ServerVersion}}"]).status !== 0) falta("docker");
  if (plataforma === "linux") {
    const usuario = ambiente.USER ?? ambiente.LOGNAME ?? "";
    const r = roda("loginctl", ["show-user", usuario, "--property=Linger"]);
    if (r.status !== 0 || !/^Linger=yes\s*$/m.test(String(r.stdout ?? ""))) falta("linger");
  }

  if (!achouClaude({ plataforma, ambiente, existe })) avisos.push("sem o Claude Code (claude), o Claude no Chat do painel não aparece");
  avisos.push("confira que o Docker abre no login; senão o banco não volta depois de reiniciar o computador");
  return { faltas, avisos };
}
