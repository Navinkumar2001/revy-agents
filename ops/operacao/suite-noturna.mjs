// Suíte noturna do motor: o workflow .github/workflows/suite-noturna.yml roda a suíte inteira (`node --test`) uma vez por
// noite no GitHub Actions, nunca na VPS (.github/workflows/README.md). Este módulo é o lado da VPS:
//
//   - `falhasDoTap`: lê a saída TAP da suíte e devolve "arquivo › teste" de cada falha. O workflow a chama para montar o
//     artifact pequeno (falhas.txt) que o card cita.
//   - `olharSuiteNoturna`: o passo do timer lento. Com o gh do servidor, olha a última execução terminada na main; vermelha
//     e ainda não tratada, abre UM card para o Desenvolvedor no repo do motor, pelo mesmo caminho do painel (conversa +
//     card no banco), já na fila: o tique da esteira abre o Grill quando a vaga do dono estiver livre.
//
// Nunca duplica: o run tratado fica em <git-dir do workspace>/brain-suite-noturna.json e, com um card "Suíte noturna
// vermelha" ainda aberto, não abre outro. Só age onde o deploy automático do motor roda (o brain-deploy.json do checkout
// do motor): o PC e as instalações dos amigos nunca abrem esse card. Nada aqui lança no caminho comum: o gh que falha só
// adia para a próxima rodada.
//
// À mão: node ops/operacao/suite-noturna.mjs falhas <saida.tap> [--raiz <pasta>]   (o que o workflow roda)
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { lerAgentes } from "../agente/agentes.mjs";
import { ehClaudeCodeOpencode } from "../agente/modelo.mjs";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { ambienteGit } from "../claude-code/git-seguro.mjs";
import { contaEfetiva, lerContas } from "../claude-code/contas.mjs";
import { executar as executarPadrao } from "../claude-code/proc.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { primeiroDono } from "../empresa/aprendizado.mjs";
import { registrar } from "../empresa/conversas.mjs";
import { criarCard, listarCards, mudar } from "../esteira/cards.mjs";
import { escolhaDoCard } from "../esteira/config.mjs";
import { projetoDoRepo } from "../esteira/pasta.mjs";
import { criarLeitorDoDeploy } from "./estado-do-deploy.mjs";

export const WORKFLOW = "suite-noturna.yml";
export const PREFIXO_DO_TITULO = "Suíte noturna vermelha";
export const ARQUIVO_DO_ESTADO = "brain-suite-noturna.json";
// O artifact de cada parte do workflow: suite-falhas-<parte>, com falhas.txt dentro.
export const PADRAO_DO_ARTIFACT = "suite-falhas-*";
// Vermelho de verdade. `cancelled` (alguém parou à mão) e `skipped` não abrem card.
const VERMELHAS = new Set(["failure", "timed_out", "startup_failure"]);
// Card nesses estados já saiu das mãos do Desenvolvedor: a próxima noite vermelha abre outro.
const FECHADOS = new Set(["feito", "cancelado", "conferir"]);
const MAX_NO_PEDIDO = 30;
const MAX_FALHAS = 200;

// TAP do `node --test`: cada `not ok N - nome`, em qualquer nível, com o arquivo do `location:` do bloco YAML dele. Pai que só
// falhou porque um filho falhou (failureType subtestsFailed) sai: o filho já diz. Caminho relativo a `raiz`, com barra normal.
export function falhasDoTap(saida, { raiz = null } = {}) {
  const linhas = String(saida ?? "").split(/\r?\n/);
  const itens = [];
  for (let i = 0; i < linhas.length; i++) {
    const m = /^(\s*)not ok \d+ - (.+?)(?: # .*)?$/.exec(linhas[i]);
    if (!m) continue;
    const recuo = m[1].length;
    let arquivo = null, tipo = null;
    for (let j = i + 1; j < linhas.length; j++) {
      const l = linhas[j];
      if (l.trim() && l.search(/\S/) <= recuo) break;
      const loc = /^\s*location: '(.+?):\d+:\d+'\s*$/.exec(l);
      if (loc && !arquivo) arquivo = loc[1].replace(/\\\\/g, "\\");
      const ft = /^\s*failureType: '(\w+)'\s*$/.exec(l);
      if (ft && !tipo) tipo = ft[1];
    }
    if (tipo === "subtestsFailed") continue;
    const nome = m[2].replace(/\\\\/g, "\\").replace(/\\#/g, "#").trim();
    const curto = (f) => {
      const rel = raiz ? relative(raiz, f) : "";
      return (rel && !rel.startsWith("..") ? rel : f).replace(/\\/g, "/");
    };
    arquivo = arquivo ? curto(arquivo) : null;
    // O arquivo inteiro que falhou (não carregou, saiu com erro): o nome é o próprio caminho, e vai uma vez só.
    const n = nome.replace(/\\/g, "/");
    const mesmo = arquivo && (n === arquivo || n.endsWith(`/${arquivo}`) || arquivo.endsWith(`/${n}`) || curto(nome) === arquivo);
    const linha = !arquivo ? nome : mesmo ? arquivo : `${arquivo} › ${nome}`;
    if (!itens.includes(linha)) itens.push(linha);
  }
  return itens.slice(0, MAX_FALHAS);
}

// A execução que conta: a mais nova já terminada (a que ainda roda espera a próxima rodada do timer).
export function ultimaTerminada(lista) {
  const terminadas = (Array.isArray(lista) ? lista : []).filter((r) => r?.status === "completed" && r.databaseId);
  terminadas.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return terminadas[0] ?? null;
}

export const vermelha = (run) => VERMELHAS.has(String(run?.conclusion ?? ""));

// A data do run no fuso de Brasília (a noite em que ele rodou), AAAA-MM-DD.
export function dataDoRun(run) {
  const d = new Date(run?.createdAt ?? NaN);
  if (Number.isNaN(d.getTime())) return "?";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export const tituloDoCard = (run) => `${PREFIXO_DO_TITULO}: ${dataDoRun(run)}`;

export function pedidoDoCard(run, falhas) {
  const lista = Array.isArray(falhas) ? falhas : null;
  const sha = String(run?.headSha ?? "").slice(0, 7);
  const partes = [
    tituloDoCard(run),
    "",
    `A suíte inteira do motor (node --test) ficou vermelha no GitHub Actions, na main${sha ? ` em ${sha}` : ""}.`,
    `Run: ${run?.url ?? "(sem link)"}`,
    "",
  ];
  if (!lista) partes.push("Não consegui ler a lista de testes que falharam: ela está no artifact suite-falhas do run.");
  else if (!lista.length) partes.push("Nenhum teste aparece como falho: a falha foi na montagem (banco, Chromium, npm) ou no tempo. Veja o log do run.");
  else {
    partes.push(`Testes que falharam (${lista.length}):`);
    for (const f of lista.slice(0, MAX_NO_PEDIDO)) partes.push(`- ${f}`);
    if (lista.length > MAX_NO_PEDIDO) partes.push(`- (e mais ${lista.length - MAX_NO_PEDIDO}, no artifact suite-falhas do run)`);
  }
  partes.push("", "Conserte o que quebrou. Para conferir antes da próxima noite: Actions > suite-noturna > Run workflow (.github/workflows/README.md). Nunca rode a suíte inteira na VPS.");
  return partes.join("\n");
}

const abertoDaSuite = (c) => !FECHADOS.has(c.estado) && String(c.titulo ?? "").startsWith(PREFIXO_DO_TITULO);

// O Desenvolvedor: o agente com esteira (o de id "desenvolvedor" primeiro, se houver mais de um).
export function agenteDaEsteira(raiz) {
  const comEsteira = Object.entries(lerAgentes(raiz)).filter(([, a]) => a?.esteira).map(([id]) => id);
  return comEsteira.includes("desenvolvedor") ? "desenvolvedor" : (comEsteira[0] ?? null);
}

// O card pelo caminho do criarCard da esteira (ops/esteira/esteira.mjs): a conversa com o pedido como primeira mensagem,
// conta e modelo do padrão, o projeto do repo. Em vez de abrir o Grill aqui (o timer não roda `claude`), o card vai para a
// fila com a etapa grill: o tique do painel o abre como abriria o card que o dono criou.
export async function abrirCard(banco, { raiz, agente, pessoa, repo, pedido, env = process.env }) {
  const escolha = escolhaDoCard({}, env);
  const conta = ehClaudeCodeOpencode(escolha.modelo) ? null : contaEfetiva({ registro: lerContas(raiz) }).conta;
  const { projeto } = projetoDoRepo(raiz, repo);
  const titulo = pedido.trim().split(/\r?\n/)[0].trim().slice(0, 70);
  const conversa = randomUUID();
  await registrar(banco, pessoa, { id: conversa, agente, titulo, mensagens: [{ role: "user", texto: pedido }] });
  const card = await criarCard(banco, { agente, pessoa, repo, projeto, conta, ...escolha, titulo, pedido, conversa });
  return (await mudar(banco, card.numero, { estado: "na-fila" }, { de: ["grill"] })) ?? card;
}

const lerEstado = (arquivo) => lerJson(arquivo, {}) ?? {};

// O dono/nome do origin do motor, como o painel lê para o "Está no ar": vale também o apelido de host do ssh
// (git@github-motor:dono/nome.git, o da VPS), que o slugDoRemote da esteira não aceita.
async function slugDoMotor(motor) {
  try { return await criarLeitorDoDeploy({ motor }).repo(); } catch { return null; }
}

function deployDoMotor(motor) {
  try { return existsSync(join(pastaDeEstado(motor), "brain-deploy.json")); } catch { return false; }
}

// Os falhas.txt de cada parte, baixados para uma pasta temporária. null: o gh não baixou (o card sai só com o link).
async function falhasDoRun({ gh, slug, id }) {
  const pasta = mkdtempSync(join(tmpdir(), "suite-noturna-"));
  try {
    const r = await gh(["run", "download", String(id), "--repo", slug, "--pattern", PADRAO_DO_ARTIFACT, "--dir", pasta], { tempo: 120_000 });
    if (!r) return null;
    const achadas = [];
    const andar = (dir) => {
      for (const nome of readdirSync(dir)) {
        const p = join(dir, nome);
        if (statSync(p).isDirectory()) andar(p);
        else if (nome === "falhas.txt") achadas.push(...readFileSync(p, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
      }
    };
    andar(pasta);
    return [...new Set(achadas)];
  } catch { return null; } finally { rmSync(pasta, { recursive: true, force: true }); }
}

function ghDe(executar) {
  return async (args, extra = {}) => {
    try {
      const r = await executar("gh", args, { ambiente: ambienteGit({ GIT_TERMINAL_PROMPT: "0" }), ...extra });
      return r.status === 0 ? r : null;
    } catch { return null; }
  };
}

// Uma olhada. Devolve o que fez ({ pulou }, { verde }, { jaTratado }, { cardAberto }, { card }), para o log e os testes.
// `motor`/`slug`/`noDeploy`/`agente`/`pessoa` vêm do ambiente; os testes passam os seus.
export async function olharSuiteNoturna({
  raiz, motor = raiz, abrirBanco, executar = executarPadrao, env = process.env,
  slug, noDeploy, agente, pessoa, arquivoDoEstado, abrir = abrirCard,
}) {
  // Na ordem, e só o necessário: fora da VPS do deploy, nada além de um existsSync.
  if (!(noDeploy ?? deployDoMotor(motor))) return { pulou: "sem deploy automático do motor aqui" };
  slug ??= await slugDoMotor(motor);
  if (!slug) return { pulou: "o motor não tem origin no GitHub" };
  agente ??= agenteDaEsteira(raiz);
  if (!agente) return { pulou: "nenhum agente com esteira" };
  pessoa ??= primeiroDono(raiz);
  if (!pessoa) return { pulou: "sem dono" };
  arquivoDoEstado ??= join(pastaDeEstado(raiz), ARQUIVO_DO_ESTADO);
  const gh = ghDe(executar);
  const r = await gh(["run", "list", "--repo", slug, "--workflow", WORKFLOW, "--branch", "main", "--limit", "10", "--json", "databaseId,status,conclusion,headSha,createdAt,url"]);
  let lista = null;
  try { lista = r ? JSON.parse(r.stdout) : null; } catch { lista = null; }
  if (!Array.isArray(lista)) return { pulou: "o gh não leu as execuções" };
  const run = ultimaTerminada(lista);
  if (!run) return { pulou: "nenhuma execução terminada" };
  if (!vermelha(run)) return { verde: run.databaseId };
  const estado = lerEstado(arquivoDoEstado);
  if (estado.run === run.databaseId) return { jaTratado: run.databaseId };
  const banco = await abrirBanco();
  const aberto = (await listarCards(banco, { agente })).find(abertoDaSuite);
  if (aberto) {
    gravarAtomico(arquivoDoEstado, JSON.stringify({ run: run.databaseId, card: aberto.numero, quando: new Date().toISOString() }) + "\n");
    return { cardAberto: aberto.numero, run: run.databaseId };
  }
  const falhas = await falhasDoRun({ gh, slug, id: run.databaseId });
  const card = await abrir(banco, { raiz, agente, pessoa, repo: slug, pedido: pedidoDoCard(run, falhas), env });
  gravarAtomico(arquivoDoEstado, JSON.stringify({ run: run.databaseId, card: card.numero, quando: new Date().toISOString() }) + "\n");
  return { card: card.numero, run: run.databaseId, falhas: falhas?.length ?? null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [comando, arquivo] = process.argv.slice(2);
  const i = process.argv.indexOf("--raiz");
  const raiz = i > 0 ? resolve(process.argv[i + 1]) : process.cwd();
  if (comando !== "falhas" || !arquivo) {
    console.error("uso: suite-noturna.mjs falhas <saida.tap> [--raiz <pasta>]");
    process.exit(1);
  }
  const texto = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : "";
  for (const l of falhasDoTap(texto, { raiz })) console.log(l);
}
