#!/usr/bin/env node
// Deploy automático na VPS: o que entra na main sobe sozinho, sem SSH.
//
// Roda a cada minuto pelo systemd (`<prefixoUnits>deploy.timer`, `brain-deploy.timer` por padrão, gerado por `servico.mjs units`), numa unit própria:
// reiniciar o painel daqui não mata o próprio deploy. Cada rodada:
//
//   1. puxa: `fetch` e `merge --ff-only origin/<ramo>` no checkout da raiz, com a mesma trava do git-sync. Se não dá
//      para avançar sem rebase (commit local, arquivo sujo no caminho), não mexe: o git-sync da rodada lenta integra.
//      Pastas separadas, canal main: commit novo na main do motor espera `segurarMs` (10 min na VPS) antes de entrar no
//      checkout. O checkout não anda antes, porque timer e MCP leem o disco a cada vez. No começo da espera vai um aviso
//      para o Alertas; commit novo nesse meio (um revert) recomeça a contagem. O workspace não espera.
//      Com `esperarTestes` no cliente.json, em vez dos 10 min o commit espera o testes.yml verde no GitHub
//      (testes-do-github.mjs): vermelho ou não rodado não sobe, com um aviso por sha. "Publicar agora" libera em qualquer caso.
//   2. compara o HEAD com o último deploy (.git/brain-deploy.json). A primeira rodada só anota o HEAD.
//   3. decide pelo que mudou entre os dois (`planejar`):
//        painel     arquivo no fecho de imports de site/servidor/server.mjs (site/publico é lido do disco a cada pedido)
//        gateway    plugin, gateway.sh ou fecho dos MCPs que a config do gateway sobe
//        navegador  fecho de ops/operacao/navegador-vps.mjs; novnc: ops/operacao/novnc.sh
//        config/ ou fecho de ops/agente/config.mjs: gera a config do gateway de novo (`gateway.sh config validate`); o
//                   gateway relê o openclaw.json sozinho, sem restart
//        package-lock.json: `npm ci` e restart dos serviços em node
//        fecho de servico.mjs: gera as units, copia as que mudaram, `daemon-reload`, liga as novas
//      Timers (timer, vigia, backup...) rodam processo novo a cada vez: não há o que reiniciar.
//   4. com conversa em andamento no painel (.git/brain-painel-ocupado.json, ops/operacao/ocupado.mjs) e painel ou
//      gateway na lista (inclusive por mudança de unit, conferida num ensaio antes de copiar), espera a próxima
//      rodada sem copiar unit nem anotar o HEAD. Limite: turno do Telegram dentro do gateway não põe esse marcador,
//      então reiniciar o gateway pode cortar uma resposta do Telegram no meio.
//      Teto: quando só o servidor de um card trabalha (o marcador diz `cede`: commit, checagem, PR), o deploy que espera há mais de
//      TETO_ESPERA_CARD_MS segue, e o painel novo retoma o card da checagem. Um card atrás do outro não prende o deploy para sempre.
//      Busca no Maps aberta (prospeccao_buscas `rodando` ou `na-fila`, ops/prospeccao/busca.mjs) e o painel na lista:
//      também espera, do mesmo jeito. A busca roda dentro do painel; o restart a cortaria no meio. Teto: a busca que
//      começou (ou entrou na fila) há mais de TETO_ESPERA_BUSCA_MS não segura mais, e o painel novo a retoma da cidade
//      em que parou. Banco fora do ar ou sem URL: nada segura.
//   5. confere a sintaxe dos arquivos mudados e importa as entradas do painel e do navegador; falhou, nada reinicia, o
//      que roda segue como estava e o alerta vai para o tópico Alertas. O mesmo HEAD só é tentado de novo em 15 min.
//   6. reinicia, espera alguns segundos e confere `is-active`. Deu certo: só o journal registra; serviço que não voltou alerta.
//   7. com `voltarSozinho` no cliente.json (pastas separadas), o painel também tem de responder HTTP, e painel ou gateway que
//      não ficou de pé com motor novo faz o checkout voltar ao commit anterior: npm ci, units e config de novo, restart e aviso.
//      O commit desfeito fica em `voltou` e só sobe de novo com "Publicar agora". O banco não volta: `migrar` só olha as
//      migrações que o código traz e ignora as que o banco tem a mais, então o código anterior sobe.
//
// Uso:
//   node --env-file=.env ops/operacao/deploy.mjs            o que a unit chama
//   node --env-file=.env ops/operacao/deploy.mjs --plano    só diz o que faria do último deploy até o HEAD
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { pegarTrava } from "../empresa/git-sync.mjs";
import { alertar as alertarDeVerdade } from "./alerta.mjs";
import { arquivoDoMarcador, painelOcupado } from "./ocupado.mjs";
import { gerarUnits } from "./servico.mjs";
import { ambienteComRaizes, mesmaPasta, raizDoMotor, raizDoWorkspace } from "../comum/raizes.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { urlDoPainel } from "../comum/portas.mjs";
// Import em ciclo (estado-do-deploy importa SEGURAR_MS daqui): seguro, nenhum dos dois usa o outro ao carregar.
import { forcaAVolta, lerPedidoDePular, repoDoMotor } from "./estado-do-deploy.mjs";
import { ambienteGit } from "../claude-code/git-seguro.mjs";
import { testesDoCommit } from "./testes-do-github.mjs";

// Ordem do restart: o painel por último, que é por onde o dono acompanha.
const ORDEM = ["gateway", "navegador", "novnc", "painel"];
const EM_NODE = ["gateway", "navegador", "painel"];
const REPETIR_FALHA_MS = 15 * 60 * 1000;
const AVISAR_ESPERA_MS = 2 * 60 * 60 * 1000;
// Um push na main do motor não tem revisão no GitHub (repo privado no plano grátis não protege branch): fica esse
// tempo à vista no Alertas antes de virar produção.
export const SEGURAR_MS = 10 * 60 * 1000;
// Uma busca de 10 cidades leva de 70 a 100 min. Passado isto desde o início dela, o deploy segue (ela é retomada).
export const TETO_ESPERA_BUSCA_MS = 2 * 60 * 60 * 1000;
// O mesmo teto para o card que está na checagem. Conta da primeira espera, mesmo que outro commit chegue no meio.
export const TETO_ESPERA_CARD_MS = TETO_ESPERA_BUSCA_MS;

// ---- fecho de imports ----
// Só caminhos relativos: pacote do node_modules muda pelo package-lock. O plugin do gateway importa por
// `join(MOTOR, "ops", ...)` e por `modulo("x/y.mjs")` (ops/agente/plugin/index.js); os dois entram também.
const IMPORTS = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"']+)\1/g;
const MODULO_DO_PLUGIN = /\bmodulo\(\s*["']([^"']+)["']\s*\)/g;
const JOIN_MOTOR = /\bjoin\(\s*MOTOR\s*((?:,\s*["'][^"']+["']\s*)+)\)/g;
const MCP_DO_GATEWAY = /\$\{BRAIN_MOTOR\}\/(ops\/[^"'`\s]+\.mjs)/g;

const lerTexto = (arquivo) => readFileSync(arquivo, "utf8");

// Os arquivos (relativos à raiz do motor, com /) que as entradas carregam, elas incluídas. Arquivo que não existe fica de fora.
export function fecho(motor, entradas, { ler = lerTexto } = {}) {
  const vistos = new Set();
  const fila = [...entradas];
  while (fila.length) {
    const rel = posix.normalize(fila.pop());
    if (vistos.has(rel) || rel.startsWith("..")) continue;
    let texto;
    try {
      texto = ler(join(motor, rel));
    } catch {
      continue;
    }
    vistos.add(rel);
    if (!/\.(mjs|js|cjs)$/.test(rel)) continue;
    const pasta = posix.dirname(rel);
    for (const m of texto.matchAll(IMPORTS)) fila.push(posix.join(pasta, m[2]));
    for (const m of texto.matchAll(MODULO_DO_PLUGIN)) fila.push(posix.join("ops", m[1]));
    for (const m of texto.matchAll(JOIN_MOTOR)) fila.push(posix.join(...[...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1])));
  }
  return vistos;
}

// O que o processo do gateway carrega: o script, o plugin e os servidores MCP que a config manda subir.
export function entradasDoGateway(motor, { ler = lerTexto, workspace = motor } = {}) {
  let config = "";
  try {
    config = ler(join(motor, "ops", "agente", "config.mjs"));
  } catch {
    // sem config.mjs: só o plugin
  }
  const mcps = [...new Set([...config.matchAll(MCP_DO_GATEWAY)].map((m) => m[1]))].sort();
  // openclaw-remendo.mjs: o gateway.sh o roda na subida (os remendos do dist do OpenClaw só valem depois de reiniciar).
  return ["ops/agente/gateway.sh", "ops/agente/openclaw-remendo.mjs", "ops/agente/plugin/index.js", "ops/agente/plugin/estado.js", "ops/agente/plugin/openclaw.plugin.json", "ops/agente/plugin/package.json", ...mcps,
    "config/mcps.json", ...mcpsDoWorkspace(workspace, ler)];
}

// MCPs declarados em config/mcps.json (ops/agente/mcps-workspace.mjs): o arquivo e o código deles também sobem com o
// gateway. Aqui só se acha o caminho; quem valida é a geração da config.
function mcpsDoWorkspace(raiz, ler) {
  try {
    const dado = JSON.parse(ler(join(raiz, "config", "mcps.json")));
    return Object.values(dado ?? {}).map((m) => m?.arquivo).filter((a) => typeof a === "string" && a.trim()).map((a) => posix.normalize(a.split("\\").join("/"))).sort();
  } catch {
    return [];
  }
}

// O que fazer com esta lista de arquivos mudados. Lê os arquivos da árvore atual (o HEAD novo).
// `workspace`: de onde vêm config/mcps.json e os MCPs que ele declara (mesma pasta do motor quando é um repo só).
export function planejar(motor, mudados, { ler = lerTexto, workspace = motor } = {}) {
  const lista = new Set(mudados);
  const toca = (conjunto) => [...lista].some((f) => conjunto.has(f));
  const npm = lista.has("package-lock.json");
  const servicos = {
    // Os MCPs do workspace e o que eles importam, lidos no workspace: com pastas separadas o fecho do motor não os acha.
    gateway: new Set([...fecho(motor, entradasDoGateway(motor, { ler, workspace }), { ler }), "config/mcps.json", ...fecho(workspace, mcpsDoWorkspace(workspace, ler), { ler })]),
    navegador: fecho(motor, ["ops/operacao/navegador-vps.mjs"], { ler }),
    novnc: fecho(motor, ["ops/operacao/novnc.sh"], { ler }),
    painel: fecho(motor, ["site/servidor/server.mjs"], { ler }),
  };
  const reiniciar = ORDEM.filter((n) => (npm && EM_NODE.includes(n)) || toca(servicos[n]));
  // Com o gateway reiniciando, o gateway.sh já gera a config ao subir.
  const configDoGateway = !reiniciar.includes("gateway") && ([...lista].some((f) => f.startsWith("config/")) || toca(fecho(motor, ["ops/agente/config.mjs"], { ler })));
  const units = toca(fecho(motor, ["ops/operacao/servico.mjs"], { ler }));
  // O WhatsApp pessoal só reinicia se estiver de pé (try-restart): sem ninguém conectado ele fica parado.
  const tentar = [
    ...(npm || toca(fecho(motor, ["ops/conexoes/whatsapp-pessoal/servico.mjs"], { ler })) ? ["whatsapp-pessoal"] : []),
    // Idem a prospecção: o try-restart não sobe serviço parado.
    ...(npm || toca(fecho(motor, ["ops/prospeccao/servico.mjs"], { ler })) ? ["prospeccao"] : []),
  ];
  const checar = [...lista].filter((f) => /\.(mjs|js)$/.test(f) && reiniciar.some((n) => servicos[n].has(f))).sort();
  // Importar de verdade pega o export que sumiu, que o --check não vê. Só as entradas com guarda de `main`.
  const importar = [["painel", "site/servidor/server.mjs"], ["navegador", "ops/operacao/navegador-vps.mjs"]].filter(([n]) => reiniciar.includes(n)).map(([, f]) => f);
  return { npm, reiniciar, configDoGateway, units, checar, importar, tentar };
}

// Serviço sob demanda com a unit mudada também é reiniciado (se estiver de pé): sem isto ele seguiria com o MemoryMax velho.
export function tentarComUnits(tentar, mudadas, prefixo) {
  const sobDemanda = ["whatsapp-pessoal", "prospeccao"].filter((n) => (mudadas ?? []).includes(`${prefixo}${n}.service`));
  return [...new Set([...(tentar ?? []), ...sobDemanda])];
}

// ---- units ----
// As units saem do código que acabou de chegar, num processo novo. Este processo carregou o servico.mjs de antes do
// pull: gerar com ele regravava a unit velha (7 dez 2026, a da prospecção perdeu o EnvironmentFile no deploy que
// trazia o template novo) e a mudança só pegava no deploy seguinte.
export function gerarUnitsDoCheckout({ motor, workspace, saida, node = process.execPath, executar = executarDeVerdade }) {
  const script = "import(process.env.BRAIN_DEPLOY_MODULO).then((m) => m.gerarUnits(JSON.parse(process.env.BRAIN_DEPLOY_ARGS))).then((feitos) => process.stdout.write(JSON.stringify(feitos))).catch((e) => { console.error(e?.message ?? e); process.exit(1); })";
  const env = { ...process.env, BRAIN_DEPLOY_MODULO: pathToFileURL(join(motor, "ops", "operacao", "servico.mjs")).href, BRAIN_DEPLOY_ARGS: JSON.stringify({ motor, workspace, saida, node }) };
  const r = executar(node, ["-e", script], { cwd: motor, env, timeout: 60_000 });
  if (r.status !== 0) throw new Error(`gerar as units falhou: ${ultimaLinha(r)}`);
  return JSON.parse(r.stdout);
}

// Gera as units numa pasta temporária e copia para `destino` só as que mudaram. Nova: liga (o .timer quando há,
// senão o .service), como `comandosSystemd`. Mudada: .timer reinicia o timer; .service de serviço sempre de pé volta
// na lista `reiniciar`; .service de timer não pede nada (a próxima rodada já usa a nova).
// `soVer`: ensaio, só devolve o que mudaria, sem copiar nem chamar o systemctl (o deploy usa para decidir se espera).
// `motor` é o checkout que o deploy atualiza; `workspace`, a pasta dos dados (as units rodam nela).
export function sincronizarUnits({ motor, workspace = raizDoWorkspace(), destino, node = process.execPath, executar, gerar = gerarUnits, soVer = false }) {
  const temp = mkdtempSync(join(tmpdir(), "brain-units-"));
  try {
    const feitos = gerar({ motor, workspace, saida: temp, node, executar });
    const r = { novas: [], mudadas: [], reiniciar: [] };
    const copiar = [];
    for (const f of feitos) {
      const temTimer = f.arquivos.some((a) => a.endsWith(".timer"));
      let nova = false;
      for (const a of f.arquivos) {
        const alvo = join(destino, basename(a));
        const texto = readFileSync(a, "utf8");
        const antigo = existsSync(alvo) ? readFileSync(alvo, "utf8") : null;
        if (antigo === texto) continue;
        copiar.push(a);
        if (antigo === null) nova = true;
        else {
          r.mudadas.push(basename(a));
          if (a.endsWith(".service") && !temTimer) r.reiniciar.push(f.nome);
        }
      }
      if (nova) r.novas.push(basename(f.arquivos.find((a) => a.endsWith(".timer")) ?? f.arquivos[0]));
    }
    if (!copiar.length || soVer) return r;
    mkdirSync(destino, { recursive: true });
    for (const a of copiar) copyFileSync(a, join(destino, basename(a)));
    const systemctl = (...args) => {
      const s = executar("systemctl", ["--user", ...args], {});
      if (s.status !== 0) throw new Error(`systemctl --user ${args.join(" ")} falhou: ${ultimaLinha(s)}`);
    };
    systemctl("daemon-reload");
    for (const u of r.novas) systemctl("enable", "--now", u);
    for (const u of r.mudadas.filter((m) => m.endsWith(".timer"))) systemctl("restart", u);
    return r;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// ---- buscas da prospecção ----
// As buscas no Maps abertas no banco do workspace: `[{ id, estado, desde }]`, `desde` = início ou, na fila, a criação.
// O banco entra por import dinâmico: um node_modules quebrado não pode impedir o deploy de subir (e rodar o npm ci).
// Sem URL, banco fora do ar ou sem a tabela: lista vazia.
export async function buscasAbertasNoBanco({ workspace, banco = null } = {}) {
  let proprio = null;
  try {
    if (!banco) {
      const { abrir, urlDoBanco } = await import("../comum/banco.mjs");
      const url = urlDoBanco({ raiz: workspace });
      if (!url) return [];
      banco = proprio = abrir(url);
    }
    const { rows } = await banco.consultar("select id, estado, coalesce(inicio, criada) as desde from prospeccao_buscas where estado in ('rodando', 'na-fila') order by id");
    return rows.map((r) => ({ id: Number(r.id), estado: r.estado, desde: new Date(r.desde).toISOString() }));
  } catch {
    return [];
  } finally {
    await proprio?.fechar().catch(() => {});
  }
}

// ---- rodada ----
function executarDeVerdade(comando, args, { cwd, env, timeout = 120_000 } = {}) {
  const r = spawnSync(comando, args, { cwd, env: env ?? process.env, encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? (r.error ? r.error.message : "") };
}

const ultimaLinha = (r) => ((r.stderr || r.stdout || "").trim().split("\n").pop() || `código ${r.status}`).slice(0, 300);

function lerEstado(arquivo) {
  try {
    return JSON.parse(readFileSync(arquivo, "utf8"));
  } catch {
    return {};
  }
}

// Avança a raiz até origin/<ramo> se der sem rebase. Devolve o que aconteceu, em uma palavra.
// `travado`: quem chama já está com a trava do git (pastas separadas: guardar o mexido e puxar vão juntos).
function puxar({ gitDir, git, agora, travado = false, podeAvancar = () => true }) {
  if (existsSync(join(gitDir, "brain-sync-pausado"))) return "pausado";
  if (existsSync(join(gitDir, "rebase-merge")) || existsSync(join(gitDir, "rebase-apply")) || existsSync(join(gitDir, "MERGE_HEAD"))) return "git-no-meio";
  const ramo = git(["symbolic-ref", "--short", "HEAD"]);
  if (ramo.status !== 0) return "sem-ramo";
  const trava = join(gitDir, "brain-sync.lock");
  if (!travado && !pegarTrava(trava, agora)) return "git-ocupado";
  try {
    if (git(["fetch", "-q", "origin"]).status !== 0) return "offline";
    const alvo = `origin/${ramo.stdout.trim()}`;
    if (git(["rev-parse", "-q", "--verify", `refs/remotes/${alvo}`]).status !== 0) return "sem-remoto";
    if (!(Number(git(["rev-list", "--count", `HEAD..${alvo}`]).stdout.trim()) > 0)) return "em-dia";
    const sha = git(["rev-parse", alvo]).stdout.trim();
    if (!podeAvancar(sha)) return "segurando";
    return git(["merge", "--ff-only", "-q", sha]).status === 0 ? "puxou" : "espera-o-git-sync";
  } finally {
    if (!travado) rmSync(trava, { force: true });
  }
}

// Motor por canal (config/cliente.json, canalMotor): `main` segue a main como hoje; `estavel` vai até a tag
// `estavel` e para nela (o checkout fica destacado na tag).
// `recusado(sha)`: o commit que já derrubou um serviço e foi desfeito (só o canal estavel usa; no main é o podeAvancar).
export function puxarMotor({ git, gitDir, canal, agora, travado = false, podeAvancar, recusado = () => false }) {
  if (canal !== "estavel") return puxar({ gitDir, git, agora, travado, podeAvancar });
  if (existsSync(join(gitDir, "brain-sync-pausado"))) return "pausado";
  if (git(["fetch", "-q", "--force", "origin", "tag", "estavel"]).status !== 0) return "offline";
  const tag = git(["rev-parse", "-q", "--verify", "estavel^{commit}"]).stdout.trim();
  if (!tag) return "sem-remoto";
  if (git(["rev-parse", "HEAD"]).stdout.trim() === tag) return "em-dia";
  if (recusado(tag)) return "segurando";
  return git(["checkout", "-q", "--detach", "estavel"]).status === 0 ? "puxou" : "espera-o-git-sync";
}

// Pastas separadas, canal main: commit local ou checkout fora da main travaria o deploy em silêncio (o git-sync não
// cuida do motor). Os commits locais vão para <pastaPatches>/<data>-commits (format-patch) e o motor volta a
// origin/main. Sem desvio, null.
// `alvo`: para onde voltar, em vez de origin/main (que pode estar sem teste ou ter derrubado o painel); com ele não puxa nada.
export function realinharComMain({ git, pastaPatches, agora = Date.now(), alvo = null }) {
  if (!alvo && git(["fetch", "-q", "origin"]).status !== 0) return null;
  if (git(["rev-parse", "-q", "--verify", "refs/remotes/origin/main"]).status !== 0) return null;
  const ramo = git(["symbolic-ref", "-q", "--short", "HEAD"]).stdout.trim();
  const commits = Number(git(["rev-list", "--count", "origin/main..HEAD"]).stdout.trim()) || 0;
  if (ramo === "main" && (!commits || git(["rev-parse", "HEAD"]).stdout.trim() === alvo)) return null;
  let pasta = null;
  if (commits) {
    pasta = join(pastaPatches, `${new Date(agora).toISOString().slice(0, 16).replace(":", "-")}-commits`);
    mkdirSync(pasta, { recursive: true });
    const r = git(["format-patch", "-q", "-o", pasta, "origin/main..HEAD"]);
    if (r.status !== 0) throw new Error(`git format-patch falhou: ${ultimaLinha(r)}`);
  }
  const r = git(["checkout", "-q", "-B", "main", alvo ?? "origin/main"]);
  if (r.status !== 0) throw new Error(`git checkout -B main ${alvo ?? "origin/main"} falhou: ${ultimaLinha(r)}`);
  return { commits, pasta };
}

// Pastas separadas: o motor da VPS é só cópia do oficial. O que foi mexido nele (arquivo novo e binário inclusive;
// o ignorado, como node_modules, fica) vai para um .patch em `pastaPatches` e o checkout volta ao HEAD.
export function guardarMexido({ git, pastaPatches, agora = Date.now() }) {
  const status = git(["status", "--porcelain"]);
  if (status.status !== 0 || !status.stdout.trim()) return null;
  const passo = (args) => {
    const r = git(args);
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} falhou: ${ultimaLinha(r)}`);
    return r.stdout;
  };
  passo(["add", "-A"]);
  const quantos = passo(["diff", "--cached", "--name-only", "-z", "HEAD"]).split("\0").filter(Boolean).length;
  const patch = passo(["diff", "--cached", "--binary", "HEAD"]);
  mkdirSync(pastaPatches, { recursive: true });
  const base = new Date(agora).toISOString().slice(0, 16).replace(":", "-");
  let arquivo = join(pastaPatches, `${base}.patch`);
  for (let i = 2; existsSync(arquivo); i++) arquivo = join(pastaPatches, `${base}-${i}.patch`);
  writeFileSync(arquivo, patch);
  passo(["reset", "-q", "--hard", "HEAD"]);
  passo(["clean", "-fdq"]);
  return { arquivo, quantos };
}

// O aviso do commit que não sobe por causa dos testes (`testes`: testes-do-github.mjs).
function avisoDosTestes(sha, { estado, jobs = [], link }) {
  const curto = sha.slice(0, 7), falhou = estado === "falhou";
  return {
    chave: `deploy:testes:${estado}:${sha}`,
    assunto: falhou ? `deploy ${curto}: os testes falharam` : `deploy ${curto}: os testes não rodaram`,
    linhas: [
      falhou ? `Falhou no GitHub: ${jobs.join(", ")}.` : "O GitHub não rodou os testes deste commit (cota, pagamento ou fora do ar).",
      link,
      "Não subiu: o que estava no ar continua.",
      falhou ? `Corrija na main: commit novo recomeça. "Publicar agora", no card, sobe assim mesmo.` : `"Publicar agora", no card, libera. Sem card, rode os testes de novo no GitHub.`,
    ].filter(Boolean),
  };
}

// O painel está vivo? Qualquer resposta HTTP serve (até 500 ou o login). Sem resposta em ~35 s, não.
export async function painelResponde({ url = urlDoPainel(), dormir, tentativas = 12 }) {
  for (let i = 0; i < tentativas; i++) {
    if (i) await dormir(3000);
    try {
      await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      return true;
    } catch { /* ainda subindo, ou caiu */ }
  }
  return false;
}

export async function rodarDeploy({
  raiz,
  workspace = raizDoWorkspace(),
  mesma = mesmaPasta(),
  pastaPatches = join(homedir(), "motor-patches"),
  agora = Date.now(),
  executar = executarDeVerdade,
  alertar,
  destinoUnits = join(homedir(), ".config", "systemd", "user"),
  ocupado = (arquivo) => painelOcupado(arquivo),
  buscasAbertas = (workspace) => buscasAbertasNoBanco({ workspace }),
  esperarMs = 8000,
  dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  node = process.execPath,
  gerar = gerarUnitsDoCheckout,
  soPlano = false,
  segurarMs = 0,
  painelResponde: responde = () => painelResponde({ dormir }),
}) {
  // `raiz` é o checkout do motor. Trava, estado e fecho são dele; o workspace o deploy só observa (quem puxa e
  // empurra os dados é o git-sync). Num repo só (`mesma`), o workspace é a própria raiz e tudo é como antes.
  const motor = resolve(raiz);
  const ws = mesma ? motor : resolve(workspace);
  alertar ??= (o) => alertarDeVerdade(ws, { ...o, agora });
  const gitDir = pastaDeEstado(motor);
  const arquivo = join(gitDir, "brain-deploy.json");
  const estado = lerEstado(arquivo);
  const quando = new Date(agora).toISOString();
  const gravar = (novo) => gravarAtomico(arquivo, JSON.stringify(novo, null, 2) + "\n");
  const gitEm = (cwd) => (args) => executar("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  const git = gitEm(motor), gitWs = gitEm(ws);
  const cliente = lerCliente(ws);

  // Espera do motor novo (ver o topo). `estado.segurando` guarda o commit que está esperando e desde quando.
  // "Publicar agora" do dono (arquivo à parte, que esta rodada só lê): libera o sha que está segurando.
  let comecouEspera = null, esperaTestes = null;
  const pular = lerPedidoDePular(gitDir);
  const gh = (args) => {
    try {
      const r = executar("gh", args, { cwd: motor, env: ambienteGit(), timeout: 15_000 });
      return r.status === 0 ? JSON.parse(r.stdout) : null;
    } catch {
      return null;
    }
  };
  const recusado = (sha) => estado.voltou?.sha === sha && !forcaAVolta(pular, estado.voltou);
  const podeAvancar = (sha) => {
    if (estado.voltou?.sha === sha) return !recusado(sha);
    if (cliente.esperarTestes) {
      if (pular?.sha === sha) return true;
      const s = estado.segurando?.sha === sha ? estado.segurando : { sha, desde: quando };
      const testes = testesDoCommit({ sha, slug: repoDoMotor({ motor, executar }), antes: s.testes, desde: s.desde, agora, gh });
      if (testes.estado === "verde") return true;
      esperaTestes = { ...s, testes };
      return false;
    }
    if (!segurarMs) return true;
    if (estado.segurando?.testes) { // a chave foi desligada com um commit esperando: volta a valer a hora
      estado.segurando = { sha: estado.segurando.sha, desde: estado.segurando.desde };
      gravar(estado);
    }
    if (estado.segurando?.sha === sha) return pular?.sha === sha || agora - Date.parse(estado.segurando.desde) >= segurarMs;
    comecouEspera = { sha, desde: quando };
    return false;
  };

  let puxou = "nao-puxou";
  if (!soPlano && mesma) puxou = puxar({ gitDir, git, agora });
  else if (!soPlano) {
    const trava = join(gitDir, "brain-sync.lock");
    if (!pegarTrava(trava, agora)) puxou = "git-ocupado";
    else {
      let mexido = null, desvio = null;
      try {
        mexido = guardarMexido({ git, pastaPatches, agora });
        puxou = puxarMotor({ git, gitDir, canal: cliente.canalMotor, agora, travado: true, podeAvancar, recusado });
        if (cliente.canalMotor === "main" && puxou !== "offline") {
          // Commit que ainda não pode subir não entra por aqui: o desvio volta para o que está no ar.
          const passou = ["em-dia", "puxou", "espera-o-git-sync"].includes(puxou);
          const alvo = !cliente.esperarTestes && !estado.voltou ? null : passou ? git(["rev-parse", "origin/main"]).stdout.trim() : estado.motor;
          desvio = realinharComMain({ git, pastaPatches, agora, alvo });
          if (desvio) puxou = "realinhou";
        }
      } finally {
        rmSync(trava, { force: true });
      }
      const linhas = [
        mexido && `${mexido.quantos} arquivo(s) em ${mexido.arquivo}`,
        desvio?.commits && `${desvio.commits} commit(s) local(is) em ${desvio.pasta}`,
        desvio && !desvio.commits && "checkout estava fora da main",
      ].filter(Boolean);
      if (linhas.length) await alertar({ chave: "motor-mexido", assunto: `${cliente.nome}: motor mexido`, linhas: [...linhas, "motor voltou ao oficial"] });
    }
  }
  if (comecouEspera) {
    estado.segurando = comecouEspera;
    gravar(estado);
    const vem = git(["log", "--format=%s", "-n", "10", `HEAD..${comecouEspera.sha}`]).stdout.trim().split("\n").filter(Boolean);
    await alertar({
      chave: `deploy:segura:${comecouEspera.sha}`,
      assunto: `${cliente.nome}: motor sobe em ${Math.round(segurarMs / 60_000)} min`,
      linhas: [...vem.map((a) => `- ${a}`), `Commit ${comecouEspera.sha.slice(0, 7)} na main. Para não subir: revert na main antes disso; commit novo recomeça a contagem.`],
    });
  }
  if (esperaTestes) {
    const { sha, testes, avisou = [] } = esperaTestes;
    if (testes.estado !== "rodando" && !avisou.includes(testes.estado) && (await alertar(avisoDosTestes(sha, testes))) !== "falhou") esperaTestes.avisou = [...avisou, testes.estado];
    estado.segurando = esperaTestes;
    gravar(estado);
  }
  const head = git(["rev-parse", "HEAD"]).stdout.trim();
  if (!head) return { status: "sem-head", puxou };
  const headWs = mesma ? null : gitWs(["rev-parse", "HEAD"]).stdout.trim() || null;
  // Motor ainda esperando continua esperando quando o workspace sobe antes dele.
  const ainda = {
    ...(estado.segurando && estado.segurando.sha !== head && { segurando: estado.segurando }),
    ...(estado.voltou && estado.motor === head && { voltou: estado.voltou }),
  };
  const anotar = (extra = {}) => ({ motor: head, ...(headWs ? { workspace: headWs } : {}), quando, ...ainda, ...extra });
  if (!estado.motor) {
    if (!soPlano) gravar(anotar());
    return { status: "inicio", puxou, sha: head };
  }
  const motorMudou = estado.motor !== head;
  const wsMudou = !!headWs && !!estado.workspace && estado.workspace !== headWs;
  if (!motorMudou && !wsMudou) {
    // Workspace novo nesta pasta (antes era um repo só): só passa a anotar.
    if (headWs && !estado.workspace && !soPlano) gravar(anotar());
    return { status: "em-dia", puxou };
  }
  // Chave do que se tenta aplicar: o HEAD do motor, e o do workspace quando são pastas separadas.
  const chave = headWs ? `${head}+${headWs}` : head;
  if (!soPlano && estado.falhou?.sha === chave && agora - Date.parse(estado.falhou.quando) < REPETIR_FALHA_MS) return { status: "falhou-antes", puxou, motivo: estado.falhou.motivo };

  const nomes = (g, de, para) => {
    const diff = g(["diff", "--name-only", "-z", de, para]);
    // O último deploy sumiu do histórico (força na main): vale como se tudo tivesse mudado.
    return (diff.status === 0 ? diff.stdout : g(["ls-files", "-z"]).stdout).split("\0").filter(Boolean);
  };
  const doMotor = motorMudou ? nomes(git, estado.motor, head) : [];
  // Do workspace só interessa o que o motor carrega: config/* e os MCPs de config/mcps.json, com o que eles importam.
  const declarados = fecho(ws, mcpsDoWorkspace(ws, lerTexto));
  const doWorkspace = wsMudou ? nomes(gitWs, estado.workspace, headWs).filter((f) => f.startsWith("config/") || declarados.has(f)) : [];
  const mudados = [...new Set([...doMotor, ...doWorkspace])];
  const plano = planejar(motor, mudados, { workspace: ws });
  if (soPlano) return { status: "plano", de: estado.motor, para: head, mudados: mudados.length, ...plano };

  const curto = head.slice(0, 7);
  const assuntos = motorMudou ? git(["log", "--format=%s", "-n", "5", `${estado.motor}..${head}`]).stdout.trim().split("\n").filter(Boolean) : [];

  // Unit mudada de serviço sempre de pé também reinicia: entra na conta de "ocupado" antes de copiar qualquer coisa.
  let previaUnits = { reiniciar: [] };
  if (plano.units) {
    try {
      previaUnits = sincronizarUnits({ motor, workspace: ws, destino: destinoUnits, node, executar, gerar, soVer: true });
    } catch { /* o erro de verdade aparece na cópia, mais abaixo */ }
  }
  if (plano.npm || [...plano.reiniciar, ...previaUnits.reiniciar].some((n) => n === "painel" || n === "gateway")) {
    // O painel marca a ocupação no .git do workspace (site/servidor/server.mjs): é lá que se olha.
    const o = ocupado(arquivoDoMarcador(pastaDeEstado(ws)));
    const primeira = estado.esperando?.primeira ?? estado.esperando?.quando ?? quando;
    if (o.ocupado && !(o.cede && agora - Date.parse(primeira) >= TETO_ESPERA_CARD_MS)) {
      const esperando = estado.esperando?.sha === chave ? estado.esperando : { sha: chave, quando, ...(estado.esperando && { primeira }) };
      const { aplicando: _velho, ...resto } = estado; // rastro de um deploy que morreu no meio
      gravar({ ...resto, esperando });
      if (agora - Date.parse(esperando.quando) >= AVISAR_ESPERA_MS) {
        await alertar({ chave: `deploy:esperando:${head}`, assunto: `deploy ${curto} esperando o painel`, linhas: [`Há conversa em andamento no painel desde ${o.desde ?? "?"}; o deploy de ${curto} espera ela terminar para reiniciar.`] });
      }
      return { status: "esperando", puxou, sha: head, desde: o.desde ?? null };
    }
  }
  // Busca no Maps rodando no painel (ver o topo): o HEAD não é anotado, e a próxima rodada tenta de novo.
  let buscasVencidas = [];
  if ([...plano.reiniciar, ...previaUnits.reiniciar].includes("painel")) {
    const abertas = await buscasAbertas(ws);
    const recentes = abertas.filter((b) => !(agora - Date.parse(b.desde) >= TETO_ESPERA_BUSCA_MS));
    if (recentes.length) return { status: "esperando-busca", puxou, sha: head, buscas: recentes.map((b) => b.id), desde: recentes[0].desde };
    buscasVencidas = abertas.map((b) => b.id);
  }

  const falhar = async (motivo) => {
    gravar({ motor: estado.motor, ...(estado.workspace ? { workspace: estado.workspace } : {}), quando: estado.quando, ...(estado.caidos ? { caidos: estado.caidos } : {}), ...ainda, falhou: { sha: chave, quando, motivo } });
    await alertar({ chave: `deploy:falhou:${head}`, assunto: `deploy ${curto} não subiu`, linhas: [motivo, "O que estava rodando continua como estava. Corrija na main; o deploy tenta de novo sozinho."] });
    return { status: "falhou", puxou, sha: head, motivo };
  };

  // Quem acompanha o card lê isto: o deploy começou e ainda não terminou. Falha ao gravar nunca impede o deploy.
  try {
    gravar({ ...estado, aplicando: { sha: chave, desde: quando } });
  } catch { /* só perde o aviso de "subindo agora" */ }

  const npmCi = () => executar("npm", ["ci", "--no-audit", "--no-fund"], { cwd: motor, timeout: 15 * 60 * 1000 });
  const gerarConfig = () => executar("bash", [join(motor, "ops", "agente", "gateway.sh"), "config", "validate"], { cwd: ws, env: ambienteComRaizes(ws, { motor }) });
  const systemctl = (...args) => executar("systemctl", ["--user", ...args], {}).status === 0;
  const unit = (n) => `${cliente.prefixoUnits}${n}.service`;
  // Reinicia, espera e devolve quem não ficou de pé.
  const subir = async (reiniciar, tentar) => {
    const naoReiniciou = reiniciar.filter((n) => !systemctl("restart", unit(n)));
    for (const n of tentar) systemctl("try-restart", unit(n));
    if (reiniciar.length) await dormir(esperarMs);
    const caidos = reiniciar.filter((n) => naoReiniciou.includes(n) || !systemctl("is-active", "--quiet", unit(n)));
    // is-active segundos depois do restart ainda não prova o painel: ele pode morrer ao abrir a porta e o systemd o subir em laço.
    if (cliente.voltarSozinho && reiniciar.includes("painel") && !caidos.includes("painel") && !(await responde())) caidos.push("painel");
    return caidos;
  };
  // Serviço que já estava caído e este deploy não reiniciou segue na lista até voltar.
  const seguemCaidos = (reiniciados) => (Array.isArray(estado.caidos) ? estado.caidos : []).filter((n) => ORDEM.includes(n) && !reiniciados.includes(n) && !systemctl("is-active", "--quiet", unit(n)));

  if (plano.npm) {
    const r = npmCi();
    if (r.status !== 0) return falhar(`npm ci falhou: ${ultimaLinha(r)}`);
  }
  for (const f of plano.checar) {
    const r = executar(node, ["--check", f], { cwd: motor });
    if (r.status !== 0) return falhar(`${f} não passou no node --check: ${ultimaLinha(r)}`);
  }
  for (const f of plano.importar) {
    const r = executar(node, ["-e", "import(process.env.BRAIN_DEPLOY_MODULO).then(() => process.exit(0), (e) => { console.error(e?.message ?? e); process.exit(1); })"], { cwd: motor, env: { ...process.env, BRAIN_DEPLOY_MODULO: pathToFileURL(join(motor, f)).href }, timeout: 60_000 });
    if (r.status !== 0) return falhar(`${f} não carrega: ${ultimaLinha(r)}`);
  }

  let units = { novas: [], mudadas: [], reiniciar: [] };
  if (plano.units) {
    try {
      units = sincronizarUnits({ motor, workspace: ws, destino: destinoUnits, node, executar, gerar });
    } catch (e) {
      return falhar(`units: ${e.message}`);
    }
  }
  if (plano.configDoGateway) {
    const r = gerarConfig();
    if (r.status !== 0) return falhar(`a config nova do gateway não passou: ${ultimaLinha(r)}`);
  }

  const reiniciar = ORDEM.filter((n) => plano.reiniciar.includes(n) || units.reiniciar.includes(n));
  const caidos = await subir(reiniciar, tentarComUnits(plano.tentar, units.mudadas, cliente.prefixoUnits));
  const linhaDoLog = (nomes) => `Log na VPS: ${nomes.map((n) => join(pastaDeEstado(ws), `brain-servico-${n}.log`)).join(", ")}. O conserto entra como commit novo na main do motor.`;

  // Volta o motor ao último commit que subiu. O que já estava caído antes não conta: o commit anterior também não o levantava.
  if (cliente.voltarSozinho && !mesma && motorMudou && caidos.some((n) => ["painel", "gateway"].includes(n) && !estado.caidos?.includes(n))) {
    const anterior = estado.motor, para = anterior.slice(0, 7), voltou = { sha: head, quando };
    // Anotado antes de mexer: se o processo morrer no meio, a próxima rodada não puxa o commit ruim de novo.
    gravar({ motor: anterior, ...(estado.workspace && { workspace: estado.workspace }), quando: estado.quando, ...ainda, voltou, caidos, aplicando: { sha: chave, desde: quando } });
    const passo = (nome, r) => { if (r.status !== 0) throw new Error(`${nome} falhou: ${ultimaLinha(r)}`); };
    let motivo = null, subidos = reiniciar, depois = caidos;
    try {
      passo("git reset", git(["reset", "-q", "--hard", anterior]));
      const p = planejar(motor, doMotor, { workspace: ws });
      if (p.npm) passo("npm ci", npmCi());
      const u = plano.units || p.units ? sincronizarUnits({ motor, workspace: ws, destino: destinoUnits, node, executar, gerar }) : { mudadas: [], reiniciar: [] };
      subidos = ORDEM.filter((n) => [...reiniciar, ...p.reiniciar, ...u.reiniciar].includes(n));
      if (p.configDoGateway && !subidos.includes("gateway")) passo("a config do gateway", gerarConfig());
      depois = await subir(subidos, tentarComUnits([...plano.tentar, ...p.tentar], u.mudadas, cliente.prefixoUnits));
      if (depois.length) motivo = `${depois.join(", ")} não está de pé`;
    } catch (e) {
      motivo = e.message;
    }
    // Vale o que ficou no disco: se nem o git voltou, é o commit ruim, e a próxima rodada não tenta tudo de novo.
    const parados = [...seguemCaidos(subidos), ...depois];
    gravar(anotar({ motor: git(["rev-parse", "HEAD"]).stdout.trim() || head, voltou, ...(parados.length && { caidos: parados }) }));
    const migracoes = doMotor.filter((f) => f.startsWith("ops/comum/banco/migracoes/")).map((f) => basename(f));
    await alertar({
      chave: `deploy:voltou:${head}:${quando}`,
      assunto: motivo ? `deploy ${curto}: a volta para ${para} falhou` : `deploy ${curto} desfeito: voltei para ${para}`,
      linhas: [
        `Depois do deploy de ${curto}, ${caidos.join(", ")} não está de pé.`,
        motivo ? `Tentei voltar para ${para} e não deu: ${motivo}. Parei aqui.` : `Voltei para ${para} e está de pé. ${curto} não sobe de novo sozinho; commit novo sobe.`,
        ...assuntos.map((a) => `- ${a}`),
        migracoes.length && `O banco não volta: se já rodou, ficou com ${migracoes.join(", ")}.`,
        linhaDoLog(caidos),
      ].filter(Boolean),
    });
    return { status: motivo ? "caiu" : "voltou", puxou, sha: head, voltouPara: anterior, caidos, ...(motivo && { motivo }) };
  }

  // Aplicado mesmo com serviço caído: tentar de novo o mesmo HEAD não ajuda, o conserto vem num commit novo.
  const parados = [...seguemCaidos(reiniciar), ...caidos];
  gravar(anotar(parados.length ? { caidos: parados } : {}));
  const feito = [
    reiniciar.length && `reiniciei ${reiniciar.join(", ")}`,
    plano.npm && "rodei npm ci",
    units.novas.length && `liguei ${units.novas.join(", ")}`,
    units.mudadas.length && `atualizei ${units.mudadas.join(", ")}`,
    plano.configDoGateway && "gerei a config do gateway",
  ].filter(Boolean);
  if (caidos.length) {
    await alertar({ chave: `deploy:caiu:${head}`, assunto: `deploy ${curto}: ${caidos.join(", ")} não voltou`, linhas: [`Depois do deploy de ${curto}, ${caidos.join(", ")} não está de pé.`, ...assuntos.map((a) => `- ${a}`), linhaDoLog(caidos)] });
  }
  // Deploy que deu certo não alerta: eram vários por dia no tópico Alertas e no sino, abafando o que importa.
  // Fica só no journal (a linha JSON do fim deste arquivo, com `feito`).
  return { status: caidos.length ? "caiu" : "ok", puxou, sha: head, de: estado.motor, feito, caidos, ...(buscasVencidas.length && { buscasVencidas }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.platform !== "linux") {
    console.error("deploy automático só na VPS (Linux, systemd --user)");
    process.exit(0);
  }
  const raiz = raizDoMotor();
  try {
    const r = await rodarDeploy({ raiz, soPlano: process.argv.includes("--plano"), segurarMs: SEGURAR_MS });
    // Rodada sem novidade não enche o log: uma por minuto.
    if (!(r.status === "em-dia" && ["em-dia", "offline", "segurando"].includes(r.puxou))) console.log(JSON.stringify({ quando: new Date().toISOString(), ...r }));
    process.exit(["falhou", "caiu", "voltou"].includes(r.status) ? 2 : 0);
  } catch (e) {
    console.error(`deploy: ${e.message}`);
    process.exit(1);
  }
}
