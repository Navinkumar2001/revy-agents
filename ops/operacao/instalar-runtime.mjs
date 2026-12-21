// OpenClaw numa versão fixa, instalado dentro do motor (runtime/, fora do git). A versão vem de package.json → brain.openclaw.
// Todo processo passa por `executar`; o npm roda como `node npm-cli.js`, sem shell.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join, posix, resolve, win32 } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { gravarAtomico, dormirParado } from "../comum/util.mjs";

export function versaoFixa(motor = raizDoMotor()) {
  return JSON.parse(readFileSync(join(motor, "package.json"), "utf8")).brain.openclaw;
}

// O app de desktop guarda o runtime na pasta de dados dele (BRAIN_RUNTIME): o motor vem dentro do app e é trocado a cada versão.
export function pastaDoRuntime(motor = raizDoMotor(), { env = process.env } = {}) {
  return env.BRAIN_RUNTIME ? resolve(env.BRAIN_RUNTIME) : join(motor, "runtime");
}

export function versaoDoRuntime(motor = raizDoMotor()) {
  return versaoNaPasta(pastaDoRuntime(motor));
}

function versaoNaPasta(pasta) {
  try {
    const { version } = JSON.parse(readFileSync(join(pasta, "node_modules", "openclaw", "package.json"), "utf8"));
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
  const p = plataforma === "win32" ? win32 : posix;
  const base = p.dirname(node);
  const caminho = plataforma === "win32"
    ? p.join(base, "node_modules", "npm", "bin", "npm-cli.js")
    : p.join(base, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
  return existe(caminho) ? caminho : null;
}

// `executar` pode devolver uma promessa (o app de desktop lê o log do npm enquanto ele roda, para a barra de progresso):
// aí rodarNpm também devolve uma promessa.
export function rodarNpm(args, { cwd, node = process.execPath, npm = acharNpm({ node }), executar = spawnSync } = {}) {
  if (!npm) throw new Error("npm não encontrado ao lado do Node");
  const r = executar(node, [npm, ...args], { cwd, encoding: "utf8", shell: false });
  return depois(r, (r) => ({ status: r.status, stderr: String(r.stderr ?? "") }));
}

const depois = (valor, fn) => (typeof valor?.then === "function" ? valor.then(fn) : fn(valor));

const apagar = (pasta) => rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });

// No Windows o antivírus examina os arquivos que o npm acabou de gravar, e uma janela aberta na pasta a segura: o rename
// falha com EPERM, EBUSY ou EACCES por uns segundos. O npm insiste até 60 s; aqui, até TENTATIVAS vezes, ESPERA_MS entre elas.
const PRESA = new Set(["EPERM", "EBUSY", "EACCES"]);
const TENTATIVAS = 10;
const ESPERA_MS = 1_000;

function renomearTeimoso(de, para, { renomear, dormir }) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return renomear(de, para);
    } catch (e) {
      if (!PRESA.has(e.code) || tentativa === TENTATIVAS) throw e;
      dormir(ESPERA_MS);
    }
  }
}

const PRESA_POR = (pasta, codigo) => `o sistema não deixou trocar a pasta ${pasta} (${codigo}), mesmo esperando uns segundos. A causa provável é o antivírus examinando os arquivos novos, ou uma janela aberta na pasta (Explorer, terminal, editor)`;

// Uma troca cortada entre os dois renames deixa o runtime em runtime.velho: ele volta antes de tudo. O que sobrou de outra
// tentativa sai.
function arrumarTroca(motor, opcoes) {
  const atual = pastaDoRuntime(motor);
  if (!existsSync(atual) && existsSync(`${atual}.velho`)) renomearTeimoso(`${atual}.velho`, atual, opcoes);
  apagar(`${atual}.velho`);
  apagar(`${atual}.novo`);
}

// runtime.novo toma o lugar de runtime, que vai para runtime.velho e depois sai. Arquivo preso que não solta vira uma frase
// que diz onde está o OpenClaw que funcionava; o resto sobe como veio.
function trocar(motor, opcoes) {
  const atual = pastaDoRuntime(motor);
  const [novo, velho] = [`${atual}.novo`, `${atual}.velho`];
  const tinha = existsSync(atual);
  try {
    if (tinha) renomearTeimoso(atual, velho, opcoes);
  } catch (e) {
    if (!PRESA.has(e.code)) throw e;
    throw new Error(`${PRESA_POR(atual, e.code)}. O OpenClaw de antes continua no lugar e funcionando. Feche o que estiver usando a pasta e rode o comando de novo`);
  }
  try {
    renomearTeimoso(novo, atual, opcoes);
  } catch (e) {
    let voltou = !tinha;
    if (tinha) try { renomearTeimoso(velho, atual, opcoes); voltou = true; } catch { /* fica em runtime.velho; o arrumarTroca o devolve */ }
    if (!PRESA.has(e.code)) throw e;
    const antes = !tinha ? "" : voltou
      ? " O OpenClaw de antes continua no lugar e funcionando."
      : ` O OpenClaw de antes ficou em ${velho} e volta para o lugar na próxima rodada.`;
    throw new Error(`${PRESA_POR(novo, e.code)}.${antes} Feche o que estiver usando a pasta e rode o comando de novo`);
  }
  apagar(velho);
}

// Com `forcar`, roda o npm mesmo em dia. O npm instala numa pasta ao lado, do zero (ele aceita um pacote cortado no meio
// se o package.json está lá), e ela só toma o lugar do runtime depois que ele termina: um npm que falha, uma ou várias
// vezes, não tira o runtime que funcionava. `renomear` e `dormir` são para os testes. Com `executar` que devolve promessa,
// devolve promessa.
export function instalarRuntime({ motor = raizDoMotor(), node, npm, executar, forcar = false, renomear = renameSync, dormir = dormirParado } = {}) {
  const fixa = versaoFixa(motor);
  arrumarTroca(motor, { renomear, dormir });
  if (!forcar && runtimeEmDia(motor)) return "em-dia";
  const novo = `${pastaDoRuntime(motor)}.novo`;
  const r = rodarNpm(["install", "--prefix", novo, "--no-fund", "--no-audit", "--save-exact", `openclaw@${fixa}`], { cwd: motor, node, npm, executar });
  return depois(r, (r) => {
    if (r.status !== 0) {
      apagar(novo);
      const ultima = r.stderr.split(/\r?\n/).filter((l) => l.trim()).pop() ?? "sem detalhe";
      throw new Error(`npm não instalou o OpenClaw ${fixa}: ${ultima}`);
    }
    gravarAtomico(join(novo, ".completo"), `${fixa}\n`);
    trocar(motor, { renomear, dormir });
    return "instalado";
  });
}

// O app de desktop do Windows traz o OpenClaw da versão fixa já instalado num arquivo só (`arquivo`, o node_modules
// empacotado pelo desktop/recursos.mjs): extrair leva segundos, e o npm, minutos. Vai para a mesma pasta ao lado e faz a
// mesma troca do npm. `extrair(arquivo, destino)` devolve promessa de { status, stderr }. Arquivo que não dá o OpenClaw
// da versão fixa inteiro lança sem tocar no runtime que havia: quem chama cai no npm.
export async function instalarDoPacote({ motor = raizDoMotor(), arquivo, extrair, renomear = renameSync, dormir = dormirParado } = {}) {
  const fixa = versaoFixa(motor);
  arrumarTroca(motor, { renomear, dormir });
  if (runtimeEmDia(motor)) return "em-dia";
  const novo = `${pastaDoRuntime(motor)}.novo`;
  mkdirSync(novo, { recursive: true });
  let r;
  try {
    r = await extrair(arquivo, novo);
  } catch (e) {
    r = { status: 1, stderr: String(e?.message ?? e) };
  }
  const veio = versaoNaPasta(novo);
  const falta = r.status !== 0
    ? (String(r.stderr ?? "").split(/\r?\n/).filter((l) => l.trim()).pop() ?? `saiu com ${r.status}`)
    : veio !== fixa ? `veio a versão ${veio ?? "nenhuma"}`
      : !existsSync(join(novo, "node_modules", ".bin", "openclaw")) ? "falta node_modules/.bin/openclaw" : null;
  if (falta) {
    apagar(novo);
    throw new Error(`o pacote não deu o OpenClaw ${fixa}: ${falta}`);
  }
  gravarAtomico(join(novo, ".completo"), `${fixa}\n`);
  trocar(motor, { renomear, dormir });
  return "instalado";
}
