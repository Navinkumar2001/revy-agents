import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ehOBrain } from "./config.mjs";
import { lerComandos } from "./pasta.mjs";

const TESTE_PADRAO = /no test specified/i;

// A resposta fica guardada por binário enquanto o processo vive: o spawnSync trava o event loop (até 10 s) e a checagem
// pergunta a cada volta do Dev. Um binário instalado depois só aparece depois de reiniciar o serviço.
const binarios = new Map();
export function binarioExiste(nome, { rodar = spawnSync } = {}) {
  if (binarios.has(nome)) return binarios.get(nome);
  let tem = false;
  try {
    const r = rodar(nome, ["--version"], { stdio: "ignore", timeout: 10000, shell: process.platform === "win32" });
    tem = !r.error && r.status === 0;
  } catch { /* sem o binário */ }
  binarios.set(nome, tem);
  return tem;
}

function lerPackage(pasta) {
  try {
    const j = JSON.parse(readFileSync(join(pasta, "package.json"), "utf8"));
    return j && typeof j === "object" && !Array.isArray(j) ? j : null;
  } catch { return null; }
}

const temMakeTest = (pasta) => {
  try { return /^test[ \t]*:/m.test(readFileSync(join(pasta, "Makefile"), "utf8")); } catch { return false; }
};

export function detectarComandos(pasta, { tem = binarioExiste } = {}) {
  const pkg = lerPackage(pasta);
  const teste = pkg?.scripts?.test;
  if (typeof teste === "string" && teste.trim() && !TESTE_PADRAO.test(teste)) {
    const tem_ = (f) => existsSync(join(pasta, f));
    const gerenciador = tem_("pnpm-lock.yaml") ? "pnpm" : tem_("yarn.lock") ? "yarn" : "npm";
    if (!tem(gerenciador)) return { erro: `O repo usa ${gerenciador}, que a VPS não tem.` };
    let preparo = "";
    if (tem_("package-lock.json") || tem_("npm-shrinkwrap.json")) preparo = "npm ci";
    else if (gerenciador === "pnpm") preparo = "pnpm install --frozen-lockfile";
    else if (gerenciador === "yarn") preparo = "yarn install --frozen-lockfile";
    else if (Object.keys(pkg.dependencies ?? {}).length || Object.keys(pkg.devDependencies ?? {}).length) preparo = "npm install";
    return { checagem: `${gerenciador} test`, preparo, origem: "package.json" };
  }
  if (temMakeTest(pasta)) {
    if (!tem("make")) return { erro: "O repo usa make, que a VPS não tem." };
    return { checagem: "make test", preparo: "", origem: "Makefile" };
  }
  return { semTestes: true };
}

export function comandosDoCard({ raiz, card, worktree, detectar = detectarComandos, brain }) {
  if (ehOBrain(card?.repo, brain === undefined ? {} : { brain })) return null;
  const cmds = lerComandos(raiz, card?.projeto);
  if (cmds.checagem) return { checagem: cmds.checagem, preparo: cmds.preparo, origem: "projeto" };
  if (!worktree) return null;
  return detectar(worktree);
}
