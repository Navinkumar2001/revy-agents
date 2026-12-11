// OpenClaw numa versão fixa, instalado dentro do motor (runtime/, fora do git). A versão vem de package.json → brain.openclaw.
// Todo processo passa por `executar`; o npm roda como `node npm-cli.js`, sem shell.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";

export function versaoFixa(motor = raizDoMotor()) {
  return JSON.parse(readFileSync(join(motor, "package.json"), "utf8")).brain.openclaw;
}

export function pastaDoRuntime(motor = raizDoMotor()) {
  return join(motor, "runtime");
}

export function versaoDoRuntime(motor = raizDoMotor()) {
  try {
    const { version } = JSON.parse(readFileSync(join(pastaDoRuntime(motor), "node_modules", "openclaw", "package.json"), "utf8"));
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

export function acharNpm({ node = process.execPath, plataforma = process.platform, existe = existsSync } = {}) {
  const base = dirname(node);
  const caminho = plataforma === "win32"
    ? join(base, "node_modules", "npm", "bin", "npm-cli.js")
    : join(base, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
  return existe(caminho) ? caminho : null;
}

export function rodarNpm(args, { cwd, node = process.execPath, npm = acharNpm({ node }), executar = spawnSync } = {}) {
  if (!npm) throw new Error("npm não encontrado ao lado do Node");
  const r = executar(node, [npm, ...args], { cwd, encoding: "utf8", shell: false });
  return { status: r.status, stderr: String(r.stderr ?? "") };
}

export function instalarRuntime({ motor = raizDoMotor(), node, npm, executar } = {}) {
  const fixa = versaoFixa(motor);
  if (versaoDoRuntime(motor) === fixa) return "em-dia";
  const r = rodarNpm(["install", "--prefix", pastaDoRuntime(motor), "--no-fund", "--no-audit", "--save-exact", `openclaw@${fixa}`], { cwd: motor, node, npm, executar });
  if (r.status !== 0) {
    const ultima = r.stderr.split(/\r?\n/).filter((l) => l.trim()).pop() ?? "sem detalhe";
    throw new Error(`npm não instalou o OpenClaw ${fixa}: ${ultima}`);
  }
  return "instalado";
}
