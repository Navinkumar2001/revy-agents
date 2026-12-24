// `revy entrar`: a pessoa prova que é dona da instalação pelo terminal do computador, e não por estar na mesma máquina.
//
//   docker compose exec -u root revy revy entrar             um endereço que abre o painel, uma vez, por 60 s
//   docker compose exec -u root revy revy entrar --codigo    outro código para criar a conta num servidor, por 24 h
//
// O root do container é a prova: só quem manda no Docker entra com ele. Os agentes rodam como `revy`, sem como virar root
// (cap_drop ALL e no-new-privileges), e um terminal de mentira eles fabricam com `script`. O hash fica numa pasta do root, que
// o painel só lê. Por isso a imagem copia este arquivo para fora de /app, que é do `revy`, e ele não importa nada de lá.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const PASTA_DO_ROOT = "/var/lib/revy";
export const COMANDO = "docker compose exec -u root revy revy entrar";
export const BILHETE_MS = 60_000, CODIGO_MS = 24 * 3_600_000;
export const hashDaProva = (texto) => createHash("sha256").update(texto).digest("hex");
export const novoBilhete = () => randomBytes(32).toString("base64url");

// 12 letras e números (60 bits), sem os que se confundem: quem digita O, I ou L acerta do mesmo jeito.
const LETRAS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const novoCodigo = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETRAS[randomInt(LETRAS.length)]).join("")).join("-");
export const normalizarCodigo = (texto) => String(texto ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1");

// O endereço na internet como o painel o conhece: há quem o cole com https:// e barra no fim.
export const limparDominio = (texto) => String(texto ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
export const enderecoDoBilhete = (origem, bilhete) => `${origem}/entrar/bilhete#${bilhete}`;
export const enderecoDoCodigo = (origem, codigo) => `${origem}/entrar/criar#${codigo}`;

const EN = {
  root: `This opens the dashboard as the owner, so it only works from outside the container:\n  ${COMANDO}`,
  terminal: "Run this in your own terminal: the address opens the dashboard.",
  parado: "The dashboard isn't answering yet. Wait a moment and try again.",
  bilhete: "Open this address within 60 seconds. It works once:",
  temConta: "This installation already has an account: sign in with it, or run this without --codigo.",
  semDominio: "There is no address on the internet here (REVY_DOMINIO), so no account is needed. Run this without --codigo.",
  codigo: "To create the account, open this address (good for 24 hours):",
  digitar: "Or type the code on that page:",
};
const PT = {
  root: `Isto abre o painel como dono, então só funciona de fora do container:\n  ${COMANDO}`,
  terminal: "Rode no seu próprio terminal: o endereço abre o painel.",
  parado: "O painel ainda não está respondendo. Espere um pouco e tente de novo.",
  bilhete: "Abra este endereço em até 60 segundos. Ele vale uma vez:",
  temConta: "Esta instalação já tem conta: entre com ela, ou rode sem o --codigo.",
  semDominio: "Aqui não há endereço na internet (REVY_DOMINIO), então não precisa de conta. Rode sem o --codigo.",
  codigo: "Para criar a conta, abra este endereço (vale 24 horas):",
  digitar: "Ou digite o código nessa página:",
};

function gravar(pasta, nome, texto) {
  const arquivo = join(pasta, nome);
  writeFileSync(`${arquivo}.novo`, `${hashDaProva(texto)}\n`, { mode: 0o644 });
  renameSync(`${arquivo}.novo`, arquivo);
}

// `podeCriar()`: o painel ainda aceita criar conta (true), já tem uma (false) ou não respondeu (null).
export async function entrar(args, { env = process.env, uid = process.getuid?.(), tty = process.stdout.isTTY, pasta = PASTA_DO_ROOT, idioma = "en", podeCriar, log = console.log }) {
  const t = idioma === "pt" ? PT : EN, dominio = limparDominio(env.REVY_DOMINIO), falhar = (texto) => { throw new Error(texto); };
  if (uid !== 0) falhar(t.root);
  const comCodigo = args.includes("--codigo");
  // O endereço não pode parar num registro de cron ou de CI. O código o instalador do servidor guarda para mostrar.
  if (!comCodigo && !tty) falhar(t.terminal);
  const semConta = await podeCriar();
  if (semConta === null) falhar(t.parado);
  if (comCodigo) {
    if (!semConta) falhar(t.temConta);
    if (!dominio) falhar(t.semDominio);
    const codigo = novoCodigo();
    gravar(pasta, "codigo", normalizarCodigo(codigo));
    return log(`${t.codigo}\n  ${enderecoDoCodigo(`https://${dominio}`, codigo)}\n${t.digitar} ${codigo}`);
  }
  const bilhete = novoBilhete();
  gravar(pasta, "bilhete", bilhete);
  // Sem conta, o endereço da internet não abre com bilhete: lá só aparece a tela de criar a conta.
  const origens = [`http://localhost:${env.REVY_PORTA || 8787}`, ...(dominio && !semConta ? [`https://${dominio}`] : [])];
  log(`${t.bilhete}\n${origens.map((o) => `  ${enderecoDoBilhete(o, bilhete)}`).join("\n")}`);
}

async function podeCriarNoPainel() {
  try {
    const { status } = await fetch("http://127.0.0.1:8787/entrar/criar", { redirect: "manual", signal: AbortSignal.timeout(5_000) });
    return status === 200 ? true : status === 404 ? false : null;
  } catch { return null; }
}
// O do workspace, se o root alcança; senão o pedido na instalação.
function idiomaDaqui(env) {
  try { return JSON.parse(readFileSync("/home/revy/brain/config/cliente.json", "utf8")).idioma; } catch { return env.REVY_IDIOMA; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  entrar(process.argv.slice(2), { idioma: idiomaDaqui(process.env), podeCriar: podeCriarNoPainel }).catch((e) => { console.error(e.message); process.exit(2); });
}
