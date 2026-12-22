// Passos do instalador local que criam o workspace do amigo a partir de modelos/workspace/: copiar o modelo, git,
// dono, identidade do git, .env mínimo, estado da instalação no motor e primeiro commit. Cada passo pode rodar de novo
// sem estragar o que já existe (spec de 11 dez, item 4 e R3). O instalar.mjs chama os passos em ordem.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { dirname, join, resolve } from "node:path";
import { arquivoDaInstalacao, lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { primeiraLivre, portaLivre } from "../comum/portas.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { definirVariavel, lerVariaveis } from "../comum/env-arquivo.mjs";
import { ambienteDeAutor, identidadeDe } from "../comum/identidade.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { definirPapel, donoDe, lerPessoas, registrar, sincronizar } from "../pessoas/pessoa.mjs";
import { slugDaPessoa } from "../pessoas/pessoa-base.mjs";

export const MODELO_WORKSPACE = join(raizDoMotor(), "modelos", "workspace");
// Os mesmos arquivos em inglês (só os de texto; o que falta aqui vem do modelo). Para outro idioma: outra pasta ao lado.
const NO_IDIOMA = (modelo, idioma) => `${modelo}-${idioma}`;

// No modelo o arquivo se chama gitignore: com o ponto ele valeria dentro do próprio motor.
const NOME_NA_COPIA = { gitignore: ".gitignore" };

const gitPadrao = (args, { cwd, env = process.env, timeout } = {}) => spawnSync("git", args, { cwd, env, timeout, encoding: "utf8" });

// Arquivos do modelo, relativos com "/".
function arquivosDoModelo(pasta, rel = "") {
  const lista = [];
  for (const e of readdirSync(pasta, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.isDirectory()) lista.push(...arquivosDoModelo(join(pasta, e.name), `${rel}${e.name}/`));
    else lista.push(`${rel}${e.name}`);
  }
  return lista;
}

// .gitignore que já existe: entram no fim só as linhas do modelo que faltam (linha vazia não conta).
function completarGitignore(destino, origem) {
  const atual = readFileSync(destino, "utf8");
  const tem = new Set(atual.split(/\r?\n/).map((l) => l.trim()));
  const faltam = readFileSync(origem, "utf8").split(/\r?\n/).filter((l) => l.trim() && !tem.has(l.trim()));
  if (!faltam.length) return;
  const eol = atual.includes("\r\n") ? "\r\n" : "\n";
  appendFileSync(destino, (atual && !atual.endsWith("\n") ? eol : "") + faltam.join(eol) + eol);
}

// Copia só o que falta: arquivo editado ou semeado no workspace fica. Devolve os criados (relativos, com "/").
// Idioma dos textos: o do cliente.json do workspace; na instalação nova, REVY_IDIOMA (pt ou en) ou o do modelo.
export function copiarModelo(workspace, { modelo = MODELO_WORKSPACE, pedido = process.env.REVY_IDIOMA?.trim() } = {}) {
  const criados = [], config = join(workspace, "config", "cliente.json"), novo = !existsSync(config);
  const escolhido = novo && ["pt", "en"].includes(pedido) ? pedido : null;
  const idioma = escolhido ?? lerCliente(novo ? modelo : workspace).idioma;
  for (const rel of arquivosDoModelo(modelo)) {
    const relDestino = NOME_NA_COPIA[rel] ?? rel;
    const traduzido = join(NO_IDIOMA(modelo, idioma), ...rel.split("/"));
    const origem = existsSync(traduzido) ? traduzido : join(modelo, ...rel.split("/"));
    const destino = join(workspace, ...relDestino.split("/"));
    if (existsSync(destino)) {
      if (relDestino === ".gitignore") completarGitignore(destino, origem);
      continue;
    }
    mkdirSync(dirname(destino), { recursive: true });
    copyFileSync(origem, destino);
    criados.push(relDestino);
  }
  if (escolhido) gravarAtomico(config, readFileSync(config, "utf8").replace(/"idioma": "\w+"/, `"idioma": "${escolhido}"`));
  return criados;
}

// Sem .git todo serviço do motor falha. Repositório local, sem remoto.
export function garantirGit(workspace, { git = gitPadrao } = {}) {
  if (existsSync(join(workspace, ".git"))) return false;
  const r = git(["init", "-q"], { cwd: workspace });
  if (r.status !== 0) throw new Error(`git init falhou: ${String(r.stderr ?? "").trim()}`);
  return true;
}

// Slug do dono (R3): o --dono ou o nome do git, pela mesma função do painel; nada aproveitável vira "dono".
export function donoDaInstalacao({ dono, nomeGit }) {
  return slugDaPessoa(dono ?? nomeGit) || "dono";
}

// O dono entra como um dono novo pelo painel: registrar, papel e sincronizar. O registro nunca é escrito à mão.
export function registrarDono(workspace, dono) {
  const registro = lerPessoas(workspace);
  const atual = donoDe(registro);
  if (atual === dono) return dono;
  if (atual) throw new Error(`este workspace já tem dono (${atual})`);
  if (!Object.hasOwn(registro, dono)) registrar(workspace, { pessoa: dono });
  definirPapel(workspace, dono, "dono");
  sincronizar(workspace);
  return dono;
}

export class FaltaIdentidade extends Error {
  constructor() {
    super('falta nome e e-mail do git: rode git config --global user.name "Seu Nome" e git config --global user.email voce@exemplo.com e rode o instalar de novo');
    this.name = "FaltaIdentidade";
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+$/;

function configDoGit(git, workspace, chave) {
  const r = git(["config", chave], { cwd: workspace });
  return r.status === 0 ? String(r.stdout ?? "").trim() : "";
}

// Pergunta com eco: nome e e-mail não são segredo.
async function perguntarNoTerminal(texto) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question(texto); } finally { rl.close(); }
}

// Quem assina os commits do workspace. config/identidade-git.json válido vale; senão o git config do amigo e, se faltar,
// a pergunta no terminal. Sem terminal não espera: lança FaltaIdentidade com o comando que resolve.
export async function identidadeDoGit(workspace, { git = gitPadrao, perguntar = perguntarNoTerminal, terminal = process.stdin.isTTY } = {}) {
  try { return identidadeDe(workspace); } catch { /* ausente ou inválido: monta abaixo */ }
  let nome = configDoGit(git, workspace, "user.name");
  let email = configDoGit(git, workspace, "user.email");
  if (!EMAIL.test(email)) email = "";
  if (!nome || !email) {
    if (!terminal) throw new FaltaIdentidade();
    if (!nome) nome = String(await perguntar("Seu nome (vai nos commits): ") ?? "").trim();
    if (!email) email = String(await perguntar("Seu e-mail (vai nos commits): ") ?? "").trim();
    if (!nome || !EMAIL.test(email)) throw new FaltaIdentidade();
  }
  gravarAtomico(join(workspace, "config", "identidade-git.json"), JSON.stringify({ padrao: { nome, email }, repos: {} }, null, 2) + "\n");
  return { nome, email };
}

const ORDEM_DO_ENV = ["OPENCLAW_GATEWAY_TOKEN", "BRAIN_DB_SENHA", "BRAIN_DB_URL", "BRAIN_DB_PORTA", "BRAIN_GATEWAY_PORTA", "PAINEL_PORT"];

// .env mínimo do item 4 da spec. Só cria o que falta: a senha do Postgres só vale na criação do volume, então segredo
// que existe nunca muda. Valores em hex e dígitos, seguros para o `. .env` do gateway.sh. PAINEL_SENHA e PAINEL_DONO
// ficam de fora. Devolve os nomes gerados (nunca os valores), as portas em uso e os avisos.
export async function prepararEnv(workspace, { livre = portaLivre, aleatorio = randomBytes } = {}) {
  const atual = lerVariaveis(workspace);
  const novos = {};
  const usadas = [];
  const porta = async (nome, inicio) => {
    const existe = /^\d+$/.test(atual[nome] ?? "");
    const valor = existe ? Number(atual[nome]) : await primeiraLivre(inicio, { livre, evitar: usadas });
    if (!existe) novos[nome] = String(valor);
    usadas.push(valor);
    return valor;
  };
  const portas = {};
  portas.gateway = await porta("BRAIN_GATEWAY_PORTA", 18800);
  portas.painel = await porta("PAINEL_PORT", 8787);
  const url = atual.BRAIN_DB_URL ? dadosDaUrl(atual.BRAIN_DB_URL) : null;
  const avisos = [];
  // A porta do banco e a da URL são a mesma: com a URL válida e sem BRAIN_DB_PORTA, a porta sai da URL, sem sorteio.
  const temPorta = /^\d+$/.test(atual.BRAIN_DB_PORTA ?? "");
  if (url && !temPorta) {
    novos.BRAIN_DB_PORTA = String(url.porta);
    usadas.push(url.porta);
    portas.banco = url.porta;
  } else {
    portas.banco = await porta("BRAIN_DB_PORTA", 5434);
    if (url && portas.banco !== url.porta) avisos.push(AVISO_PORTA);
  }
  if (!atual.OPENCLAW_GATEWAY_TOKEN) novos.OPENCLAW_GATEWAY_TOKEN = aleatorio(32).toString("hex");
  // Senha e URL do banco nunca podem discordar: a que existe dá a outra; as duas existindo e diferentes, nada muda.
  if (atual.BRAIN_DB_URL) {
    const daUrl = url?.senha ?? null;
    if (!atual.BRAIN_DB_SENHA && daUrl && SENHA_SEGURA.test(daUrl)) novos.BRAIN_DB_SENHA = daUrl;
    else if (daUrl === null || atual.BRAIN_DB_SENHA !== daUrl) avisos.push(AVISO_BANCO);
  } else {
    const senha = atual.BRAIN_DB_SENHA || (novos.BRAIN_DB_SENHA = aleatorio(24).toString("hex"));
    novos.BRAIN_DB_URL = `postgres://brain:${senha}@127.0.0.1:${portas.banco}/brain`;
  }
  const gerados = ORDEM_DO_ENV.filter((nome) => Object.hasOwn(novos, nome));
  for (const nome of gerados) definirVariavel(workspace, nome, novos[nome]);
  return { gerados, portas, avisos };
}

const AVISO_BANCO = "BRAIN_DB_SENHA e BRAIN_DB_URL não batem; confira o .env";
const SENHA_SEGURA = /^[A-Za-z0-9._~@+-]+$/; // o que o `. .env` do gateway.sh lê sem aspas
const AVISO_PORTA = "BRAIN_DB_PORTA e BRAIN_DB_URL não batem; confira o .env";

// Senha decodificada (null se vazia) e porta (5432 se a URL não traz) da URL do Postgres; URL inválida dá null.
function dadosDaUrl(url) {
  try {
    const u = new URL(url);
    return { senha: decodeURIComponent(u.password) || null, porta: Number(u.port || 5432) };
  } catch {
    return null;
  }
}

// Como ter nomes próprios: o cliente.json inteiro do modelo com outro nome. Só os quatro nomes não bastam: sem "local": true
// a instalação não seria local, e sem o resto os módulos ficariam desligados.
const NOMES_DE_EXEMPLO = { nome: "Ana", perfil: "ana", prefixoUnits: "ana-", rotuloMac: "dev.ana.", projetoBanco: "ana-banco", pastaDados: ".local/share/ana" };
export const COMO_TER_NOMES_PROPRIOS = `grave no config/cliente.json dele ${JSON.stringify({ ...lerJson(join(MODELO_WORKSPACE, "config", "cliente.json")), ...NOMES_DE_EXEMPLO })}, trocando "ana" por um nome só seu`;
export const NOMES_DA_INSTALACAO = Object.freeze(["local", "perfil", "prefixoUnits", "rotuloMac", "projetoBanco"]);

// Os nomes que o config/cliente.json de `pasta` traz escritos e válidos. O que falta não vira o padrão do lerCliente
// ("brain-", "brain-banco"), que pode ser o nome de outro brain deste computador.
export function nomesEscritos(pasta) {
  const cliente = lerCliente(pasta);
  const escrito = lerJson(join(pasta, "config", "cliente.json")) ?? {};
  return Object.fromEntries(NOMES_DA_INSTALACAO.filter((campo) => escrito[campo] !== undefined && escrito[campo] === cliente[campo]).map((campo) => [campo, cliente[campo]]));
}

// Um motor instala um workspace só (R1): lança se este já instala outro. No Windows c:\x e C:\X são a mesma pasta.
export function exigirMesmoWorkspace(motor, workspace, { plataforma = process.platform } = {}) {
  const atual = lerInstalacao({ motor });
  const comparavel = (p) => (plataforma === "win32" ? resolve(p).toLowerCase() : resolve(p));
  if (atual && comparavel(atual.workspace) !== comparavel(workspace)) {
    if (!existsSync(atual.workspace)) {
      throw new Error(`este motor já instala ${atual.workspace}, que não está mais lá. Se você mudou a pasta de lugar, ponha de volta ali e rode de novo sem --workspace; para instalar em outra, use outra cópia do motor, com nomes próprios no workspace dela: ${COMO_TER_NOMES_PROPRIOS}`);
    }
    // O --desinstalar sozinho guarda os dados e o instalacao.json: depois dele esta recusa continuaria.
    throw new Error(`este motor já instala ${atual.workspace}. Para trocar, rode node ops/operacao/instalar.mjs --desinstalar --apagar-dados, que apaga esse workspace e o banco dele; ou use outra cópia do motor, com nomes próprios no workspace dela: ${COMO_TER_NOMES_PROPRIOS}`);
  }
}

// O que o sistema põe sozinho numa pasta.
const DO_SISTEMA = [".DS_Store", "desktop.ini", "Thumbs.db"];

// A pasta tem algo além do config/cliente.json, que a pessoa pode criar antes para usar nomes próprios.
// `tolerar`: nomes na raiz que não contam, como o .env que a mensagem do banco manda pôr antes.
export function temOutrasCoisas(pasta, { tolerar = [] } = {}) {
  const entradas = (p) => (existsSync(p) ? readdirSync(p) : []).filter((nome) => !DO_SISTEMA.includes(nome));
  return entradas(pasta).some((nome) => nome !== "config" && !tolerar.includes(nome)) || entradas(join(pasta, "config")).some((nome) => nome !== "cliente.json");
}

// Anota se a pasta já tinha coisas da pessoa, antes de pôr o workspace nela: o --apagar-dados não apaga uma assim. Fica fora
// do alcance do lerInstalacao até o gravarInstalacao, porque a rodada pode parar no meio e o motor ainda não é deste workspace.
export function anotarPastaDeAntes(motor, workspace) {
  const arquivo = arquivoDaInstalacao(motor);
  const ws = resolve(workspace);
  if (lerInstalacao({ motor }) || lerJson(arquivo)?.preparando?.pasta === ws) return;
  gravarAtomico(arquivo, JSON.stringify({ preparando: { pasta: ws, jaTinhaConteudo: temOutrasCoisas(ws) } }, null, 2) + "\n");
}

// Estado da instalação no motor, com os nomes em uso: é por eles que o --desinstalar prova o que é desta instalação.
export function gravarInstalacao(motor, { workspace, dono }) {
  exigirMesmoWorkspace(motor, workspace);
  // A marca de atualização cortada, quem tira é a atualização, quando termina.
  const { atualizando, jaTinhaConteudo } = lerInstalacao({ motor }) ?? lerJson(arquivoDaInstalacao(motor))?.preparando ?? {};
  gravarAtomico(arquivoDaInstalacao(motor), JSON.stringify({ workspace: resolve(workspace), dono, ...nomesEscritos(workspace), jaTinhaConteudo, atualizando }, null, 2) + "\n");
}

const TETO_COMMIT_MS = 60_000;

// Primeiro commit, com o amigo como autor. Repositório que já tem HEAD fica como está. Sem assinatura e com prazo: com
// commit.gpgsign ligado o gpg abriria uma janela de senha, e quem instala pode ser um agente sem ninguém olhando.
export function primeiroCommit(workspace, { git = gitPadrao, identidade }) {
  if (git(["rev-parse", "--verify", "-q", "HEAD"], { cwd: workspace }).status === 0) return false;
  const env = { ...process.env, ...ambienteDeAutor(identidade) };
  for (const [passo, args] of [["add", ["add", "-A"]], ["commit", ["-c", "commit.gpgsign=false", "commit", "-q", "-m", "Create the workspace"]]]) {
    const r = git(args, { cwd: workspace, env, timeout: TETO_COMMIT_MS });
    if (r.status !== 0) throw new Error(`git ${passo} falhou: ${String(r.stderr ?? "").trim() || r.error?.code || "sem detalhe"}`);
  }
  return true;
}
