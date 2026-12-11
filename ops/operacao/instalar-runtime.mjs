// OpenClaw numa versão fixa, instalado dentro do motor (runtime/, fora do git). A versão vem de package.json → brain.openclaw.
// Todo processo passa por `executar`; o npm roda como `node npm-cli.js`, sem shell.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { gravarAtomico } from "../comum/util.mjs";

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

// A versão que o npm terminou de instalar. O package.json do openclaw aparece antes das dependências dele: cortado ali, o
// runtime teria a versão nova e faltaria metade.
const marcaDeCompleto = (motor) => join(pastaDoRuntime(motor), ".completo");
const terminou = (motor, versao) => {
  try { return readFileSync(marcaDeCompleto(motor), "utf8").trim() === versao; } catch { return false; }
};

// O runtime é o da versão fixa e foi instalado até o fim.
export function runtimeEmDia(motor = raizDoMotor()) {
  const fixa = versaoFixa(motor);
  return versaoDoRuntime(motor) === fixa && terminou(motor, fixa);
}

// A versão que está em runtime/, para dizer à pessoa.
export function descreverRuntime(motor = raizDoMotor()) {
  const instalada = versaoDoRuntime(motor);
  return instalada && !terminou(motor, instalada) ? `${instalada} pela metade` : (instalada ?? "ausente");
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

const apagar = (pasta) => rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });

// Uma troca cortada entre os dois renames deixa o runtime em runtime.velho: ele volta antes de tudo. O que sobrou de outra
// tentativa sai.
function arrumarTroca(motor) {
  const atual = pastaDoRuntime(motor);
  if (!existsSync(atual) && existsSync(`${atual}.velho`)) renameSync(`${atual}.velho`, atual);
  apagar(`${atual}.velho`);
  apagar(`${atual}.novo`);
}

// Com `forcar`, roda o npm mesmo em dia. O npm instala numa pasta ao lado, do zero (ele aceita um pacote cortado no meio
// se o package.json está lá), e ela só toma o lugar do runtime depois que ele termina: um npm que falha, uma ou várias
// vezes, não tira o runtime que funcionava.
export function instalarRuntime({ motor = raizDoMotor(), node, npm, executar, forcar = false } = {}) {
  const fixa = versaoFixa(motor);
  arrumarTroca(motor);
  if (!forcar && runtimeEmDia(motor)) return "em-dia";
  const atual = pastaDoRuntime(motor);
  const novo = `${atual}.novo`;
  const r = rodarNpm(["install", "--prefix", novo, "--no-fund", "--no-audit", "--save-exact", `openclaw@${fixa}`], { cwd: motor, node, npm, executar });
  if (r.status !== 0) {
    apagar(novo);
    const ultima = r.stderr.split(/\r?\n/).filter((l) => l.trim()).pop() ?? "sem detalhe";
    throw new Error(`npm não instalou o OpenClaw ${fixa}: ${ultima}`);
  }
  gravarAtomico(join(novo, ".completo"), `${fixa}\n`);
  if (existsSync(atual)) renameSync(atual, `${atual}.velho`);
  try {
    renameSync(novo, atual);
  } catch (e) {
    renameSync(`${atual}.velho`, atual);
    throw e;
  }
  apagar(`${atual}.velho`);
  return "instalado";
}
