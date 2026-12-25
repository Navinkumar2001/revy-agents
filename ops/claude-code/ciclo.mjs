// Ciclo de uma conversa do Claude Code: uma branch e uma worktree por conversa.
//  - brain: worktree em <raiz>/.claude/worktrees/<id> (ignorada pelo git, para o git-sync não pegar trabalho pela metade).
//    Ao fim de cada mensagem que mudou algo: lint + skills:teste; passou, commita e junta na branch em que o checkout do
//    brain está agora (lida na hora, nunca `main` fixo); falhou, o commit fica só na branch da conversa, a causa volta uma vez
//    (nao-entrou.mjs) e toda mensagem seguinte tenta de novo. No lint só barra o erro que a conversa trouxe: o que a main já tinha
//    vai para o log, e a linha que falta num _indice.md o servidor escreve.
//  - outros repos: worktree em <reposDir>/.worktrees/<nome>/<id>; repo privado de uma conta de `repos.donos` (sem a lista: da
//    conta do gh do servidor), fora os só leitura e sem PR fixo: o servidor envia para a branch padrão; com conflito ou push
//    recusado, cai no PR rascunho. PR fixo e repo só leitura seguem só com o PR rascunho. Nunca merge. O Claude em si nunca
//    empurra (permissoes.mjs).
//  - repo só leitura (`repos.soLeitura`, config/cliente.json): worktree como os outros; o servidor empurra só para a URL
//    explícita do repo (o clone mantém pushurl inválido).
//  - agente que não vê todos os projetos: a worktree do brain só tem os dele (recorte.mjs), o `.git` dela não aponta para o git do
//    brain, e o servidor só commita o que ele pode gravar.
//  - acesso completo sempre (decisão do dono, 19 dez 2026): toda conversa escreve e o servidor commita e empurra; não há
//    mais modo só leitura nem o interruptor "Liberar escrita". Aprovação de sistemas externos segue nos hooks.
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, rmdirSync, writeFileSync, appendFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { TRAVAS_GIT, ambienteGit } from "./git-seguro.mjs";
import { cabeNo, padroesDoRecorte, podeGravar, porGitVazio, veDoRecorte } from "./recorte.mjs";
import { causasDoQueNaoEntrou, fraseDoQueNaoEntrou, notaDoQueNaoEntrou, tecnicoDoQueNaoEntrou, textoDoErro } from "./nao-entrou.mjs";
import { errosDo, errosNovos } from "../skills/lint.mjs";
import { indexar } from "../empresa/indices.mjs";
import { DA_CAIXA, tirarSobrasDaCaixa } from "./sandbox.mjs";
import { ambienteDeAutor, identidadeDe } from "../comum/identidade.mjs";
import { mensagemDeCommit } from "./commit.mjs";
import { conferirPR as conferirPRPadrao } from "./pr-existente.mjs";
import { navegadorDaConversa, navegadoresDoLugar } from "./navegadores.mjs";
import { citaSoLeitura, listaSoLeitura, nomeDaPasta, pastaSoLeitura, slugSoLeitura, urlSoLeitura } from "./so-leitura.mjs";
import { executar as executarPadrao } from "./proc.mjs";
import { ambienteDoFilho } from "./ambiente.mjs";
import { FALTOU_MEMORIA, comandoNoEscopo } from "./escopos.mjs";
import { ehSoLeitura } from "./trava.mjs";
import { pastaClaudeCode } from "../comum/caminhos.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { pegarTrava } from "../empresa/git-sync.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { podeMandarNaMain, repoRecebePush, repoValido } from "../esteira/config.mjs";
import { acharPadrao, criarRepoPrivado, estaVazio, ignorarInstalacao, semear, subirLfs, trazerOQueFalta } from "./repo-qualquer.mjs";

const DIA = 86_400_000;
// Repo grande: buscar, enviar e montar a worktree passam dos 2 min do `executar`.
const TEMPO_DE_REPO_GRANDE = 15 * 60_000;
// Mensagem do commit de um pedido parado no meio (`guardar`).
const PARADO = "Save work in progress";
export const DIAS_PARADA = 7;
const SEM_GH = "O GitHub CLI (gh) não está instalado neste computador. Instale de https://cli.github.com e rode `gh auth login`.";
const GH_SEM_LOGIN = "O GitHub CLI (gh) deste computador está sem login. Rode `gh auth login` nele.";
// Quantos arquivos novos não rastreados o descartarMudancas lista para o evento do card.
const MAX_NOVOS = 20;
// Nunca se empurra nessas (sem diferenciar maiúscula), nem na padrão do repo, nem no que o GitHub marca como protegida.
const PROTEGIDAS = ["main", "master", "develop", "trunk"];
// Branch local de uma conversa: a antiga claude/<8 hex> ou <prefixoBranch do cliente>/<assunto>-<8 hex>.
const LOCAL = /^(?:claude\/[0-9a-f]{8}|[a-z0-9][a-z0-9-]*\/[a-z0-9]+(?:-[a-z0-9]+)*)$/;
// Nome de branch remota aceitável: sem ":" (refspec), sem "..", sem espaço, sem começar com "-" ou "refs/".
const REMOTA = /^(?!-)(?!refs\/)(?!.*\.\.)(?!.*\/$)(?!.*\.lock$)[A-Za-z0-9._/-]+$/;

// Branch nova da conversa no padrão do dono (spec de 30 nov 2026): <prefixoBranch>/<assunto>-<8 hex do id>. Com 4,
// duas conversas de mesmo assunto e mesmo começo de id dividiriam a branch (o teste do portão pegou).
export function nomeDaBranch(titulo, conversa, prefixo = "claude") {
  const assunto = String(titulo ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "update";
  return `${prefixo}/${assunto}-${String(conversa).toLowerCase().slice(0, 8)}`;
}
const UUID_CONVERSA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGEM_DE_CAPTURA = /\.(png|jpe?g|webp)$/i;
const idCurto = (conversa) => String(conversa).toLowerCase().slice(0, 8);
const SEM_PROMPT = { GIT_TERMINAL_PROMPT: "0" };
// gh do servidor: ambiente por allowlist (sem GITHUB_TOKEN/GH_TOKEN do .env, que ganhariam do login do gh e não alcançam a
// org de terceiros) e fora da pasta do modelo; --repo vai sempre explícito (revisão final, I5).
const GH = ambienteGit(SEM_PROMPT);
// Hooks do repo e fsmonitor nunca rodam pelo servidor (o modelo pode ter gravado um): TRAVAS_GIT (git-seguro.mjs).
// Para onde o servidor pode empurrar: o remoto de fetch e o de push têm que ser o MESMO repo github.com/<dono>/<nome>, com
// <dono> em `donos` quando a lista existe (e o esperado, se a conversa sabe qual é). Remoto que cita um repo de `soLeitura`
// nunca passa: fecha o caminho "gravar o remoto do repo só leitura no .git/config".
// Âncora no começo: só https, ssh e scp-like do próprio github.com (sem âncora, ".../github.com/<dono>/x" em qualquer URL passava).
// `qualquerDono` (cards da esteira): qualquer dono, mas o `esperado` (o slug gravado no card) é obrigatório e fetch e push
// têm que ser ele; quem decide se o servidor pode empurrar é a permissão do gh (destinoPermitido).
const GITHUB = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i;
export function destinoDoRemoto(urlFetch, urlPush, esperado = null, { qualquerDono = false, soLeitura = [], donos = [] } = {}) {
  const ler = (u) => { const m = GITHUB.exec(String(u ?? "").trim()); return m ? { dono: m[1].toLowerCase(), nome: m[2].toLowerCase() } : null; };
  const f = ler(urlFetch), p = ler(urlPush);
  if (citaSoLeitura(urlFetch, soLeitura) || citaSoLeitura(urlPush, soLeitura)) return { ok: false, motivo: "é um repo só leitura" };
  if (!f || !p) return { ok: false, motivo: "o remoto não é um repo do GitHub" };
  if (qualquerDono) {
    const alvo = repoValido(esperado);
    if (!alvo) return { ok: false, motivo: "a conversa não sabe qual repo esperar" };
    const baixo = alvo.toLowerCase();
    if (`${f.dono}/${f.nome}` !== baixo || `${p.dono}/${p.nome}` !== baixo) return { ok: false, motivo: "o remoto não é o repo esperado desta conversa" };
    return { ok: true, slug: alvo };
  }
  const aceitos = (donos ?? []).map((d) => String(d).toLowerCase());
  if (aceitos.length && (!aceitos.includes(f.dono) || !aceitos.includes(p.dono))) return { ok: false, motivo: "o dono do remoto não está em repos.donos" };
  if (f.dono !== p.dono || f.nome !== p.nome) return { ok: false, motivo: "o remoto de push é outro repo" };
  if (esperado && String(esperado).toLowerCase() !== `${f.dono}/${f.nome}`) return { ok: false, motivo: "o remoto não é o repo esperado desta conversa" };
  return { ok: true, slug: `${f.dono}/${f.nome}` };
}
// Push da branch da conversa, nunca outra coisa: refspec explícito local:remota (ignora remote.origin.push que o modelo
// possa ter gravado). `remota` é a própria branch da conversa ou a head de uma PR existente do dono. Nunca --force.
// `destino`: origin, ou a URL explícita do repo só leitura.
export function argumentosDoPush({ local, remota, padrao, protegidas = [], destino = "origin" }) {
  if (!LOCAL.test(String(local))) throw new Error(`branch local inválida: ${local}`);
  if (!REMOTA.test(String(remota))) throw new Error(`branch remota inválida: ${remota}`);
  const baixa = String(remota).toLowerCase();
  if (PROTEGIDAS.includes(baixa) || baixa === String(padrao ?? "").toLowerCase() || protegidas.some((p) => String(p).toLowerCase() === baixa)) throw new Error(`branch protegida: ${remota}`);
  return ["push", "--no-verify", "-u", destino, `refs/heads/${local}:refs/heads/${remota}`];
}
// Push da branch da conversa direto na branch padrão de um repo pessoal: refspec explícito, nunca --force.
export function argumentosDoPushNaPadrao({ local, padrao, destino = "origin" }) {
  if (!LOCAL.test(String(local))) throw new Error(`branch local inválida: ${local}`);
  if (!REMOTA.test(String(padrao))) throw new Error(`branch remota inválida: ${padrao}`);
  return ["push", "--no-verify", destino, `refs/heads/${local}:refs/heads/${padrao}`];
}
const fim = (s, n = 1500) => String(s ?? "").trim().slice(-n);
const caminhosDoGit = (saida) => saida.split("\0").filter(Boolean);

// Portão do brain: o mesmo que `npm run skills:lint`, `npm run skills:teste` e `npm test`, chamado direto pelo node (npm.cmd não roda sem shell
// no Windows). Quem roda é o servidor, quando a conversa junta a worktree do workspace na main do brain; nenhum agente o roda à
// mão, nem em repo de código: no chat e na esteira vale só o teste da área (FIM_DO_TURNO em ops/agente/formato-da-fala.mjs).
// A worktree não tem node_modules: liga ao da raiz quando o package-lock.json é o mesmo, senão `npm ci` nela.
// Os dois testes que abrem o Chrome ficam para o `npm test` manual.
const SEM_PORTAO = ["site/servidor/notificacoes-layout.test.mjs", "site/servidor/arquivos.test.mjs"];
// O que o deploy (ops/operacao/deploy.mjs) aplica e reinicia; o resto o brain lê do disco.
const APLICADO_NO_DEPLOY = /^(?:ops\/|site\/|config\/|mcps\/|package(?:-lock)?\.json$)/;
function testesDoPortao(cwd) {
  const achar = (dir) => {
    let itens = []; try { itens = readdirSync(join(cwd, dir), { withFileTypes: true }); } catch { return []; }
    return itens.flatMap((i) => {
      const rel = `${dir}/${i.name}`;
      if (i.isDirectory()) return i.name === "node_modules" || i.name.startsWith(".") ? [] : achar(rel);
      return i.name.endsWith(".test.mjs") && !SEM_PORTAO.includes(rel) ? [rel] : [];
    });
  };
  return ["ops", "site", "Skills", "mcps", "tarefas"].flatMap(achar);
}
// `sinal` (o Parar do dono no chat): mata o lint ou os testes em curso e volta `{ ok: false, parado: true }`; nada é juntado.
// `soLint`: a conversa de quem não vê todos os projetos. O commit dela não leva código, e teste do workspace rodaria fora da caixa dela.
// `naBase(fn)`: roda `fn(pasta)` numa cópia da main de antes da conversa; com ela, erro de lint que já estava lá não barra (volta em
// `velhos`). Só é chamada quando o lint falha. `consertar(novos)`: o servidor tenta escrever o que falta; true pede outro lint.
export async function portaoPadrao({ cwd, raiz, motor = raizDoMotor(), executar = executarPadrao, sinal, escopo = {}, soLint = false, naBase = null, consertar = null }) {
  // Ambiente por allowlist: o lint/teste pode ser código que o modelo escreveu; não vê .env nem GH_TOKEN.
  // Lint e skills são do motor (a worktree do workspace não tem ops/) e leem a worktree pelo BRAIN_WORKSPACE.
  const ambiente = (onde) => ({ ...ambienteDoFilho(process.env), BRAIN_MOTOR: motor, BRAIN_WORKSPACE: onde });
  // Cada comando no scope dele (escopos.mjs). O sinal vai sempre: no tempo esgotado morre o grupo, não só o shell do scope.
  const noEscopo = async (bin, args, { tempo, onde = cwd }) => {
    const c = comandoNoEscopo({ bin, args, ambiente: ambiente(onde), ...escopo });
    if (!c.escopo) return executar(bin, args, { cwd: onde, tempo, ambiente: c.env, ...(sinal && { sinal }) });
    const corte = AbortSignal.any([...(sinal ? [sinal] : []), AbortSignal.timeout(tempo)]);
    corte.addEventListener("abort", c.parar, { once: true });
    try {
      const r = await executar(c.comando, c.args, { cwd: onde, tempo, ambiente: c.env, sinal: sinal ?? new AbortController().signal });
      const { semMemoria, saida } = c.lerFim({ codigo: r.status, saida: r.stderr });
      return { ...r, stderr: saida, semMemoria: semMemoria && !r.timeout && !sinal?.aborted };
    } finally { corte.removeEventListener("abort", c.parar); await c.parar(); }
  };
  const cortado = (r) => (sinal?.aborted ? { ok: false, parado: true, erro: "parado pelo dono" } : r?.semMemoria ? { ok: false, semMemoria: true, etapa: "out of memory", erro: FALTOU_MEMORIA } : null);
  async function passarNoLint() {
    const lintar = (onde) => noEscopo(process.execPath, [join(motor, "ops", "skills", "lint.mjs"), "--json"], { tempo: 300_000, onde });
    // Lint que quebrou é um erro como os outros: se quebra igual na main, não foi a conversa.
    const errosDe = (r) => { try { return errosDo(JSON.parse(r.stdout)); } catch { return [{ regra: "lint", chave: "lint|quebrou", mensagem: fim(r.stderr || r.stdout) || "não terminou" }]; } };
    let r = await lintar(cwd);
    if (cortado(r)) return cortado(r);
    if (r.status === 0) return { ok: true, velhos: [] };
    const antes = naBase ? await naBase(lintar) : null;
    if (cortado(antes)) return cortado(antes);
    // Sem a rodada da main (sem base, tempo esgotado), todo erro conta como novo.
    const velhos = antes && antes.status !== null ? errosDe(antes) : [];
    let novos = errosNovos(errosDe(r), velhos);
    if (novos.length && consertar && await consertar(novos)) {
      r = await lintar(cwd);
      if (cortado(r)) return cortado(r);
      novos = errosNovos(errosDe(r), velhos);
    }
    if (novos.length) return { ok: false, etapa: "lint", novos, erro: `lint falhou:\n${novos.map(textoDoErro).join("\n").slice(0, 4000)}` };
    return { ok: true, velhos };
  }
  const link = join(cwd, "node_modules");
  let criouLink = false;
  try {
    if (!soLint && raiz && !existsSync(link) && existsSync(join(raiz, "node_modules"))) {
      const lock = (d) => { try { return readFileSync(join(d, "package-lock.json"), "utf8"); } catch { return null; } };
      if (lock(cwd) !== null && lock(cwd) === lock(raiz)) {
        try { symlinkSync(join(raiz, "node_modules"), link, "junction"); criouLink = true; } catch (x) { return { ok: false, etapa: "node_modules", erro: `ligar node_modules falhou: ${x.message}` }; }
      } else {
        const r = await noEscopo(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"], { tempo: 300_000 });
        if (cortado(r)) return cortado(r);
        if (r.status !== 0) return { ok: false, etapa: "npm ci", erro: `npm ci falhou:
${fim(r.stdout || r.stderr)}` };
      }
    }
    if (cortado()) return cortado();
    const l = await passarNoLint();
    if (!l.ok) return l;
    const etapas = soLint ? [] : [
      ["skills:teste", [join(motor, "ops", "skills", "skills-qualidade.mjs"), "--estatico"], 300_000],
      ["npm test", ["--test", ...testesDoPortao(cwd)], 600_000],
    ];
    for (const [nome, args, tempo] of etapas) {
      if (cortado()) return cortado();
      const r = await noEscopo(process.execPath, args, { tempo });
      if (cortado(r)) return cortado(r);
      if (r.status !== 0) return { ok: false, etapa: nome, erro: `${nome} falhou:
${fim(r.stdout || r.stderr)}` };
    }
    return { ok: true, ...(l.velhos.length && { velhos: l.velhos }) };
  } finally {
    // O link é só do portão: sem ele, o próximo "git add -A" da conversa commitaria um symlink "node_modules" na main.
    if (criouLink) { try { unlinkSync(link); } catch { try { rmdirSync(link); } catch { /* já saiu */ } } }
  }
}

// `urlRepoTravado` e `conferirPR` são trocados nos testes (push num repositório local; PR fechada entre mensagens): com
// `urlRepoTravado`, todo repo só leitura empurra para ela; sem, para https://github.com/<slug>.git.
export function criarCiclo({ raiz, reposDir, executar = executarPadrao, agora = () => Date.now(), portao = portaoPadrao, tentativasTrava = 5, pausaTrava = 1000, verificarDestino, urlRepoTravado = null, conferirPR: conferir = conferirPRPadrao, env = process.env }) {
  // Lido a cada uso: o cliente.json pode mudar sem reiniciar o painel.
  const reposDoCliente = () => lerCliente(raiz).repos ?? { soLeitura: [], donos: [] };
  const soLeitura = () => listaSoLeitura(reposDoCliente().soLeitura);
  const pastaEstado = pastaClaudeCode(raiz);
  const arquivo = (conversa) => join(pastaEstado, `${String(conversa).toLowerCase()}.json`);
  const ler = (conversa) => { try { return JSON.parse(readFileSync(arquivo(conversa), "utf8")); } catch { return null; } };
  // `navegador`/`parado` são de quem os escolhe: quem grava depois de awaits (preparar, fechar) relê esses campos do disco,
  // senão uma escolha no meio de uma mensagem seria desfeita pela cópia velha (revisão final, I2).
  const gravar = (e, { liberacao = false } = {}) => {
    if (!liberacao) {
      const d = ler(e.conversa);
      for (const k of ["navegador", "parado"]) { if (d && k in d) e[k] = d[k]; else delete e[k]; }
    }
    gravarAtomico(arquivo(e.conversa), JSON.stringify(e, null, 2)); // meio arquivo perderia a branch da conversa
  };
  // `rede`: push/fetch precisam de credencial; o resto roda sem helper de credencial.
  // Todo git do servidor: hooks e fsmonitor desligados, e ambiente por allowlist (nada do .env).
  // GIT_LFS_SKIP_SMUDGE: sem credencial, o filtro do LFS derrubaria o `worktree add` e o merge; os arquivos vêm depois (trazerOQueFalta).
  const git = (cwd, args, env = {}, { rede = false, demora = rede, entrada } = {}) => executar("git", [...TRAVAS_GIT, ...(rede ? [] : ["-c", "credential.helper="]), ...args],
    { cwd, ambiente: ambienteGit({ ...SEM_PROMPT, GIT_LFS_SKIP_SMUDGE: "1", ...env }), ...(demora && { tempo: TEMPO_DE_REPO_GRANDE }), ...(entrada !== undefined && { entrada }) });
  // O gh do servidor. Sem ele instalado o spawn lança: volta como uma falha comum, com o que fazer.
  const gh = async (args, o) => {
    try { return await executar("gh", args, o); }
    catch (e) { if (e?.code === "ENOENT" && existsSync(o.cwd)) return { status: 127, stdout: "", stderr: SEM_GH }; throw e; }
  };
  async function exigir(cwd, args, env, opcoes) {
    const r = await git(cwd, args, env, opcoes);
    if (r.status !== 0) throw new Error(`git ${args[0]} falhou: ${fim(r.stderr || r.stdout, 400)}`);
    return r.stdout.trim();
  }

  // O .git de uma worktree é um ARQUIVO dentro da pasta de trabalho, onde o modelo grava (revisão final do sandbox, C1).
  // O servidor nunca o segue: o gitdir vem do clone principal, e todo git na worktree vai com GIT_DIR/GIT_WORK_TREE.
  const barra = (x) => String(x).replace(/\\/g, "/").replace(/\/+$/, "");
  async function gitdirDa(principal, wt) {
    const comum = resolve(principal, await exigir(principal, ["rev-parse", "--git-common-dir"]));
    const dir = join(comum, "worktrees", basename(wt));
    let aponta = "";
    try { aponta = readFileSync(join(dir, "gitdir"), "utf8").trim(); } catch { /* não é worktree deste clone */ }
    if (!aponta || barra(resolve(aponta)) !== barra(resolve(join(wt, ".git")))) throw new Error(`a worktree ${wt} não é do clone ${principal}`);
    return barra(dir);
  }
  const ponteiro = (e) => join(e.worktree, ".git");
  // Conversa de agente restrito: o .git é o que o servidor pôs, e não o que o turno deixou (a caixa do Claude Code pode trocá-lo, e o
  // turno pode ter sido cortado no meio). O que estiver no lugar sai sem ser lido.
  function reporPonteiro(e, { recorte = e.recorte } = {}) {
    if (recorte) return porGitVazio(ponteiro(e));
    rmSync(ponteiro(e), { recursive: true, force: true });
    writeFileSync(ponteiro(e), `gitdir: ${e.gitdir}\n`, { flag: "wx" });
  }
  function conferirPonteiro(e) {
    if (e.restrito) reporPonteiro(e);
    if (e.recorte) return;
    let atual = "";
    // lstat antes: um FIFO travaria o painel inteiro no open, e um link para /dev/zero encheria a memória (revisão final, I7).
    try { const f = ponteiro(e), s = lstatSync(f); if (s.isFile() && s.size < 4096) atual = readFileSync(f, "utf8").trim(); } catch { /* sumiu */ }
    const m = /^gitdir:\s*(.+)$/.exec(atual);
    if (!m || barra(resolve(e.worktree, m[1])) !== barra(e.gitdir)) throw new Error("o .git da worktree foi alterado: nada foi commitado nem empurrado.");
  }
  const naWorktree = (e) => ({ GIT_DIR: e.gitdir, GIT_WORK_TREE: e.worktree });
  // Conversa de agente restrito: o git do servidor não entra num repo que ele tenha criado na worktree (a config dele rodaria comando
  // fora da caixa), e todo comando respeita o recorte.
  const doRestrito = (e) => [...(e.restrito ? ["-c", "diff.ignoreSubmodules=all", "-c", "submodule.recurse=false"] : []), ...(e.recorte ? ["-c", "core.sparseCheckout=true", "-c", "core.sparseCheckoutCone=false"] : [])];
  const gitWt = (e, args, env = {}, opcoes) => git(e.worktree, [...doRestrito(e), ...args], { ...env, ...naWorktree(e) }, opcoes);
  async function exigirWt(e, args, env = {}, opcoes) {
    const r = await gitWt(e, args, env, opcoes);
    if (r.status !== 0) throw new Error(`git ${args[0]} falhou: ${fim(r.stderr || r.stdout, 400)}`);
    return r.stdout.trim();
  }

  // Deixa na worktree só o que o recorte mostra. null: o agente voltou a ver todos, e ela volta a ser uma worktree comum.
  async function recortar(e, recorte, { nova = false } = {}) {
    const padroes = join(e.gitdir, "info", "sparse-checkout");
    if (!recorte) {
      if (!e.recorte) return;
      writeFileSync(padroes, "/*\n");
      await exigirWt(e, ["read-tree", "-mu", "HEAD"]);
      rmSync(padroes, { force: true });
      delete e.recorte;
      reporPonteiro(e);
      return;
    }
    // A conversa de antes da perda já é recusada na rota (projeto-perdido.mjs): aqui é a segunda trava.
    if (!nova && !cabeNo(e.recorte, recorte)) throw new Error("esta conversa já teve projetos que o agente não vê mais; abra uma nova.");
    e.recorte = recorte;
    mkdirSync(dirname(padroes), { recursive: true });
    writeFileSync(padroes, padroesDoRecorte(recorte));
    reporPonteiro(e);
    await exigirWt(e, ["read-tree", "-mu", "HEAD"]);
  }
  // O que a caixa do Claude Code deixou na raiz da worktree, neste turno ou num que foi cortado.
  async function limparCaixa(e) {
    tirarSobrasDaCaixa(e.worktree, (await exigirWt(e, ["ls-files", "-z", "--", ...DA_CAIXA])).split("\0"));
  }
  // O que mudou na worktree recortada: o que o servidor commita e o que o agente não pode gravar (fica nela, fora do commit).
  // Link e repo dentro de pasta não entram.
  async function mudancasDoRecorte(e) {
    const st = await gitWt(e, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
    if (st.status !== 0) throw new Error(`git status falhou: ${fim(st.stderr || st.stdout, 400)}`);
    const comum = (f) => { try { return lstatSync(join(e.worktree, f)).isFile(); } catch (x) { return x.code === "ENOENT"; } };
    const podem = [], recusados = [];
    for (const f of st.stdout.split("\0").filter((l) => l.length > 3).map((l) => l.slice(3))) (podeGravar(raiz, e.recorte, f) && comum(f) ? podem : recusados).push(f);
    return { podem, recusados };
  }
  // Só os caminhos permitidos vão ao índice; o que está nele é conferido de novo antes do commit. O `--` depois do HEAD: sem ele, um
  // arquivo chamado HEAD na worktree faz o git recusar o comando, e nada seria commitado.
  async function commitarRecorte(e, mensagem) {
    const { podem, recusados } = await mudancasDoRecorte(e);
    if (podem.length) await exigirWt(e, ["--literal-pathspecs", "add", "-A", "--sparse", "--pathspec-from-file=-", "--pathspec-file-nul"], {}, { entrada: podem.join("\0") });
    const partes = (await exigirWt(e, ["diff", "--cached", "--raw", "--no-renames", "--no-abbrev", "-z", "HEAD", "--"])).split("\0").filter(Boolean);
    for (let i = 0; i < partes.length; i += 2) {
      const modo = partes[i].split(" ")[1];
      if (["100644", "100755", "000000"].includes(modo) && podeGravar(raiz, e.recorte, partes[i + 1])) continue;
      await exigirWt(e, ["read-tree", "HEAD"]);
      throw new Error(`o commit tinha um caminho que este agente não pode gravar (${partes[i + 1]}): nada foi commitado.`);
    }
    if (partes.length) await exigirWt(e, ["commit", "--no-verify", "-m", mensagem], ambienteDeAutor(identidadeDe(raiz, null)));
    return { sujo: partes.length > 0, recusados };
  }

  // Sem link para node_modules: o lint e o skills:teste só usam o node, e uma worktree que enxergasse o node_modules da raiz
  // deixaria o modelo gravar código que o painel e os timers carregam. (Worktrees antigas ainda têm o link: soltarLinks.)
  function soltarLinks(wt) {
    for (const nome of ["node_modules", "estado"]) { // "estado" só por herança de worktrees antigas
      const link = join(wt, nome);
      try { unlinkSync(link); } catch { try { rmdirSync(link); } catch { /* não era link */ } }
    }
  }

  async function ramoAtualDaRaiz() { return exigir(raiz, ["rev-parse", "--abbrev-ref", "HEAD"]); }

  // Repo sem commit nenhum: o servidor cria o primeiro na branch padrão, com a mesma conferência de destino de todo push.
  async function comecarRepo(e, principal, branch) {
    if (!REMOTA.test(e.padrao)) throw new Error(`branch padrão inválida: ${e.padrao}`);
    const alvo = { ...e, principal, branch };
    const dest = await (verificarDestino ?? ((x) => destinoPermitido(x, true, { noClone: true })))(alvo);
    if (!dest.ok) throw new Error(`O repo está vazio e não posso criar o primeiro commit nele. ${dest.erro}`);
    const slug = dest.slug ?? e.slug;
    await semear(git, principal, { padrao: e.padrao, nome: String(slug ?? e.nome).split("/").pop(), autor: ambienteDeAutor(identidadeDe(raiz, slug)) });
  }

  // repo: null (brain) ou { nome, repoTravado?, slug? } (`repoTravado`: repo só leitura). Devolve onde o Claude roda.
  // `pr`: { numero, head, url } já conferida (pr-existente.mjs) quando o dono cita uma PR dele na conversa liberada.
  // `card`: número do card da esteira (rodarEtapa). Fica gravado: a rota comum recusa a conversa dali em diante.
  // `etapa`: a do card que vai rodar; diz ao limparParadas o que fazer com o que ficar solto na worktree.
  // `slug`: o repo esperado quando `repo` é null (card do brain); o push do card confere o remoto contra ele.
  // `restrito`: o recorte de quem não vê todos os projetos (recorte.mjs), ou null. Só vale para a worktree do brain; a de outro repo é a comum.
  async function preparar({ conversa, repo = null, titulo = "", pr = null, card = null, slug = null, etapa = null, restrito = null }) {
    const id = idCurto(conversa);
    let e = ler(conversa) ?? { conversa: String(conversa).toLowerCase(), sessao: String(conversa).toLowerCase(), iniciada: false, criada: agora(), titulo: String(titulo).replace(/\s+/g, " ").trim().slice(0, 70) };
    if (e.nome !== undefined && repo && e.nome !== repo.nome) repo = { nome: e.nome, repoTravado: e.repoTravado }; // o repo fica fixo na conversa
    if (e.nome !== undefined && !repo) repo = e.nome === null ? null : { nome: e.nome, repoTravado: e.repoTravado };
    e.nome = repo?.nome ?? null; e.repoTravado = Boolean(repo?.repoTravado);
    const esperado = repo?.slug ?? slug;
    if (esperado && !e.slug) e.slug = esperado;
    if (card != null) e.card = card;
    if (etapa) e.etapa = etapa;
    if (!e.titulo) e.titulo = String(titulo).replace(/\s+/g, " ").trim().slice(0, 70);
    if (typeof e.pr === "string") { e.prAberta = e.pr; delete e.pr; } // estado antigo: e.pr era o link da PR rascunho
    e.ultima = agora();
    const eraRestrito = e.restrito === true;
    if (restrito) e.restrito = true; else delete e.restrito;
    const recorte = repo ? null : restrito;

    // Toda conversa tem worktree, inclusive a do repo só leitura. Escrita sempre ligada; `modoVisto` antigo "leitura" faz a nota
    // voltar uma vez, para a sessão retomada saber que agora edita.
    const escrita = true, modo = "escrita";
    delete e.escrita; delete e.escritaEm;
    const nota = !e.iniciada || e.modoVisto !== modo;
    e.modoVisto = modo;
    const principal = repo ? join(reposDir, repo.nome) : raiz;
    const wt = (repo ? join(reposDir, ".worktrees", repo.nome, id) : join(raiz, ".claude", "worktrees", id)).replace(/\\/g, "/");
    const branch = e.branch ?? nomeDaBranch(e.titulo, conversa, lerCliente(raiz).prefixoBranch);
    const nova = !existsSync(wt);
    if (nova) {
      mkdirSync(dirname(wt), { recursive: true });
      let base;
      // O repo só leitura é buscado pelo servidor antes (atualizarSoLeitura, com a config do clone conferida).
      if (repo) { if (!e.repoTravado) await git(principal, ["fetch", "origin"], {}, { rede: true }); e.padrao = await acharPadrao(git, principal, { rede: !e.repoTravado }); if (!e.repoTravado && await estaVazio(git, principal)) await comecarRepo(e, principal, branch); base = `origin/${e.padrao}`; const t = await git(principal, ["rev-parse", "--verify", base]); if (t.status !== 0) base = e.padrao; }
      else { const atual = await ramoAtualDaRaiz(); base = atual === "HEAD" ? await exigir(principal, ["rev-parse", "HEAD"]) : atual; e.padrao = atual; }
      const existe = (await git(principal, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])).status === 0;
      const semArquivos = recorte ? ["--no-checkout"] : []; // os arquivos entram já recortados
      await exigir(principal, ["worktree", "add", ...semArquivos, ...(existe ? [wt, branch] : ["-b", branch, wt, base])], {}, { demora: true });
      delete e.recorte;
      e.base = base;
    }
    e.cwd = wt; e.worktree = wt; e.branch = branch; e.principal = principal.replace(/\\/g, "/");
    e.gitdir = await gitdirDa(principal, wt);
    if (!repo) await recortar(e, recorte, { nova });
    else if (restrito || eraRestrito) reporPonteiro(e);
    if (!nova && (restrito || eraRestrito)) await limparCaixa(e);
    if (pr && !e.pr) await fixarPR(e, pr);
    const avanco = nova || pr ? { avancou: null } : await avancar(e);
    if (repo && !e.repoTravado) {
      // Submódulo e LFS: na worktree nova, na que andou e na que ficou sem eles da outra vez.
      if (nova || pr || avanco.avancou || e.faltas?.length) { e.faltas = await trazerOQueFalta(git, gitWt, e); if (!e.faltas.length) delete e.faltas; }
      await ignorarInstalacao(git, gitWt, e);
    }
    gravar(e);
    return { cwd: wt, ub: e.repoTravado, branch, primeira: !e.iniciada, escrita, nota, avancou: avanco.avancou, aviso: avanco.aviso ?? e.fora?.nota ?? null, estado: e };
  }

  // A worktree passa para a branch da PR (origin/<head>), mantendo o nome local da conversa. Só sem trabalho local: o que
  // já foi feito noutra branch não é levado para a PR de ninguém.
  async function fixarPR(e, pr) {
    if (e.nome === null) throw new Error("PR existente só vale para repo, não para o brain.");
    if (!e.repoTravado) await git(e.principal, ["fetch", "origin"], {}, { rede: true });
    const alvo = `origin/${pr.head}`;
    const local = Number((await gitWt(e, ["rev-list", "--count", `${e.base}..HEAD`])).stdout.trim()) || 0;
    const sujo = (await exigirWt(e, ["status", "--porcelain"])).length > 0;
    if (local || sujo) throw new Error(`esta conversa já tem trabalho na branch ${e.branch}: para trabalhar na PR #${pr.numero}, abra uma conversa nova.`);
    await exigirWt(e, ["checkout", "-q", "-B", e.branch, alvo]);
    e.pr = { numero: pr.numero, head: pr.head, url: pr.url };
    e.branchRemota = pr.head;
    e.base = alvo;
  }

  // Antes de cada mensagem: sem commit local nem mudança pendente, a worktree anda até o alvo (brain: a branch atual da
  // raiz; repos: origin/<padrão>, ou a branch da PR fixada). Com trabalho local, não mexe e o Claude é avisado.
  async function avancar(e) {
    let alvo;
    if (e.nome === null) {
      const atual = await ramoAtualDaRaiz();
      if (atual === "HEAD") return { avancou: false };
      alvo = atual;
    } else {
      if (!e.repoTravado) await git(e.principal, ["fetch", "origin"], {}, { rede: true });
      alvo = `origin/${e.branchRemota ?? e.padrao}`;
    }
    const conta = async (faixa) => Number((await gitWt(e, ["rev-list", "--count", faixa])).stdout.trim()) || 0;
    if (!(await conta(`HEAD..${alvo}`))) return { avancou: false };
    const local = await conta(`${alvo}..HEAD`);
    const sujo = e.recorte ? (await mudancasDoRecorte(e)).podem.length > 0 : (await exigirWt(e, ["status", "--porcelain"])).length > 0;
    // Com trabalho local a worktree não avança. O Claude não consegue integrar (o .git fica fora da caixa), então não se
    // pede rebase (revisão final, I3): na branch padrão nada a dizer (a da conversa empurra igual); na da PR, informar.
    if (local || sujo) return { avancou: false, aviso: e.branchRemota ? `${alvo} andou no GitHub e esta conversa tem trabalho local. Você não consegue integrar (o .git é do servidor): siga no pedido e avise o dono que a branch da PR andou.` : null };
    const m = await gitWt(e, ["merge", "--ff-only", alvo]);
    return m.status === 0 ? { avancou: true } : { avancou: false, aviso: `não consegui avançar até ${alvo}: ${fim(m.stderr || m.stdout, 200)}` };
  }

  function iniciou(conversa) { const e = ler(conversa); if (e) { e.iniciada = true; e.ultima = agora(); gravar(e); } }

  // Commit como o dono (identidade do repo em config/identidade-git.json), com o resumo que o Claude deu em inglês; nada
  // que cite Claude, agente ou painel (spec de 30 nov 2026).
  // Repo só leitura: o slug da lista cuja pasta é a da conversa (estado antigo não tem e.slug); fora da lista, nenhum.
  const slugSoLeituraDe = (e) => slugSoLeitura(e.slug, soLeitura()) ?? pastaSoLeitura(e.principal ?? join(reposDir, String(e.nome ?? "")), soLeitura())
    ?? soLeitura().find((s) => nomeDaPasta(s).toLowerCase() === String(e.nome ?? "").toLowerCase()) ?? null;
  const slugDe = (e) => (e.repoTravado ? slugSoLeituraDe(e) : e.slug ?? null);
  async function commitar(e, resumo, reserva = "") {
    conferirPonteiro(e);
    if (e.restrito) await limparCaixa(e);
    if (e.nome !== null && !e.repoTravado) await ignorarInstalacao(git, gitWt, e);
    if (e.recorte) {
      const r = await commitarRecorte(e, mensagemDeCommit(resumo, reserva));
      return { ...r, adiante: Number((await gitWt(e, ["rev-list", "--count", `${e.base}..HEAD`])).stdout.trim()) > 0, foraDoCommit: [] };
    }
    let sujo = (await exigirWt(e, ["status", "--porcelain"])).length > 0;
    let foraDoCommit = [];
    if (sujo) {
      await exigirWt(e, ["add", "-A"]);
      // Com navegador na conversa, o MCP grava captura de nome explícito na raiz do cliente (a worktree: o Claude Code
      // manda a worktree como root e ela vence o cwd do processo). Imagem nova fica fora do commit, solta na worktree. Só na raiz: asset novo em subpasta (public/og.png) segue no commit.
      if (navegador(e.conversa) !== "nenhum") {
        const novas = (await exigirWt(e, ["diff", "--cached", "--name-only", "--diff-filter=A", "-z"])).split("\0").filter((f) => IMAGEM_DE_CAPTURA.test(f) && !f.includes("/"));
        // `:(literal)`: o nome da captura não é glob (a*.png).
        if (novas.length) { await exigirWt(e, ["reset", "-q", "--", ...novas.map((n) => `:(literal)${n}`)]); foraDoCommit = novas; }
      }
      // Só imagens novas: nada ficou no índice, não há o que commitar.
      sujo = (await exigirWt(e, ["diff", "--cached", "--name-only"])).length > 0;
      // Junção aberta (trazerPadrao) resolvida do jeito que a branch já estava: nada no índice, e o commit dela ainda falta.
      if (sujo || (await juntando(e))) await exigirWt(e, ["commit", "--no-verify", "-m", mensagemDeCommit(resumo, reserva)], ambienteDeAutor(identidadeDe(raiz, slugDe(e))));
    } else if (await juntando(e)) {
      await exigirWt(e, ["commit", "--no-verify", "-m", mensagemDeCommit(resumo, reserva)], ambienteDeAutor(identidadeDe(raiz, slugDe(e))));
    }
    const base = e.base;
    const n = (await gitWt(e, ["rev-list", "--count", `${base}..HEAD`])).stdout.trim();
    return { sujo, adiante: Number(n) > 0, foraDoCommit };
  }

  const juntando = async (e) => (await gitWt(e, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"])).status === 0;
  const emConflito = async (e) => (await exigirWt(e, ["diff", "--name-only", "--diff-filter=U", "-z"])).split("\0").filter(Boolean);
  // Dos arquivos em conflito, os que ainda têm marcador do git ou sumiram sem decisão.
  const comMarcador = (e, arquivos) => arquivos.filter((f) => {
    try { return /^(<{7}|>{7})( |$)/m.test(readFileSync(join(e.worktree, f), "utf8")); } catch { return false; }
  });

  // Card com PR: se a padrão do origin andou e conflita com ele, deixa a junção aberta na worktree, para o Dev resolver os
  // arquivos e o servidor commitar (o Claude não commita). Sem conflito, não mexe em nada. `{ conflitos: [arquivos] }`.
  async function trazerPadrao({ conversa }) {
    let e = ler(conversa);
    if (!e?.branch || e.repoTravado) return { conflitos: [] };
    try {
      if (!e.worktree || !existsSync(e.worktree)) { await preparar({ conversa }); e = ler(conversa); }
      conferirPonteiro(e);
      if (await juntando(e)) return { conflitos: await emConflito(e) };
      if (!e.padrao) return { conflitos: [] };
      const alvo = `origin/${e.padrao}`;
      await git(e.principal, ["fetch", "origin"], {}, { rede: true });
      // Só pergunta se conflita: 0 junta limpo, 1 conflita.
      if ((await gitWt(e, ["merge-tree", "--write-tree", "HEAD", alvo])).status !== 1) return { conflitos: [] };
      const m = await gitWt(e, ["merge", "--no-verify", "--no-edit", alvo], ambienteDeAutor(identidadeDe(raiz, slugDe(e))));
      const conflitos = m.status === 0 ? [] : await emConflito(e);
      if (m.status !== 0 && !conflitos.length) { await gitWt(e, ["merge", "--abort"]); return { conflitos, erro: fim(m.stderr || m.stdout, 300) }; }
      return { conflitos };
    } catch (erro) { return { conflitos: [], erro: String(erro?.message ?? erro) }; }
  }

  // Merge da branch atual da raiz na worktree da conversa. `base`: o commit da raiz que ela passou a ter. Conflito: aborta e devolve o
  // erro (nada é juntado).
  async function trazerDaRaiz(e) {
    const alvo = await ramoAtualDaRaiz();
    // HEAD solto: juntarNoBrain explica.
    const m = alvo === "HEAD" ? { status: 0 } : await gitWt(e, ["merge", "--no-verify", "--no-edit", alvo], ambienteDeAutor(identidadeDe(raiz, null)));
    if (m.status === 0) return { ok: true, base: await exigirWt(e, ["merge-base", "HEAD", await exigir(raiz, ["rev-parse", "HEAD"])]) };
    const arquivos = await emConflito(e);
    await gitWt(e, ["merge", "--abort"]);
    return { ok: false, etapa: "merge", arquivos, erro: `conflito com ${alvo}: ${fim(m.stderr || m.stdout, 400)}` };
  }

  // Uma cópia inteira do brain num commit, feita pelo servidor, que sai em seguida: o lint olha tudo (a worktree recortada não o tem),
  // e na cópia não há link nem arquivo solto que o agente tenha deixado.
  async function naCopia(e, nome, ref, fn) {
    const wt = join(raiz, ".claude", "worktrees", `${nome}-${idCurto(e.conversa)}`);
    const tirar = async () => { await git(raiz, ["worktree", "remove", "--force", wt]); rmSync(wt, { recursive: true, force: true }); await git(raiz, ["worktree", "prune"]); };
    await tirar();
    try { await exigir(raiz, ["worktree", "add", "--detach", wt, ref], {}, { demora: true }); return await fn(wt); } finally { await tirar(); }
  }

  // Os erros novos são só linha de índice que falta para arquivo que a conversa criou? O servidor escreve o que falta, num commit na branch
  // dela. false: há outro erro, ou o agente não pode gravar naquele índice. Índice que a main tinha e a conversa apagou não renasce: as
  // linhas das pessoas sumiriam. `cwd`: a cópia em que o portão roda, na conversa recortada.
  async function consertarIndices(e, novos, base, cwd) {
    const postos = caminhosDoGit(await exigirWt(e, ["diff", "--name-only", "--diff-filter=A", "--no-renames", "-z", base, "HEAD"]));
    const criados = new Set();
    for (const n of novos) {
      const item = n.foraDoIndice ?? n.semIndice, dele = item ? postos.filter((f) => f === item || f.startsWith(`${item}/`)) : [];
      if (!dele.length || (n.semIndice && (await git(raiz, ["cat-file", "-e", `${base}:${item}/_indice.md`])).status === 0)) return false;
      for (const f of dele) criados.add(f);
    }
    const gravar = async (copia) => {
      const mexidos = indexar(copia, [...criados], { pode: (f) => !e.recorte || podeGravar(raiz, e.recorte, f) });
      if (!mexidos.length) return false;
      await exigir(copia, ["--literal-pathspecs", "add", "--", ...mexidos]);
      await exigir(copia, ["commit", "--no-verify", "-m", "Add missing index lines"], ambienteDeAutor(identidadeDe(raiz, null)));
      return (await gitWt(e, ["merge", "--no-verify", "--ff-only", await exigir(copia, ["rev-parse", "HEAD"])])).status === 0;
    };
    return e.recorte ? gravar(cwd) : naCopia(e, "indice", e.branch, gravar);
  }

  // Do commit da conversa à main do brain. { juntou: true, ... }, { parado } ou { etapa, erro, ... } (nao-entrou.mjs).
  async function entrarNoBrain(e, sinal) {
    // O portão olha o resultado da junção, não só a branch: traz o que entrou na branch da raiz para a worktree antes.
    const t = await trazerDaRaiz(e);
    if (!t.ok) return t;
    const conferir = (cwd, extra = {}) => portao({ cwd, raiz, executar, ...(sinal && { sinal }), ...extra,
      naBase: (fn) => naCopia(e, "base", t.base, fn), consertar: (novos) => consertarIndices(e, novos, t.base, cwd) });
    const p = e.recorte ? await naCopia(e, "portao", e.branch, (cwd) => conferir(cwd, { soLint: true })) : await conferir(e.worktree);
    if (p.velhos?.length) console.error(`Claude Code: o brain já tinha ${p.velhos.length} erro(s) de lint, que não barraram a conversa ${e.conversa}:\n${p.velhos.slice(0, 20).map(textoDoErro).join("\n")}`);
    return p.ok ? juntarNoBrain(e) : p;
  }

  // O que não entrou fica na branch, e o `fechar` de toda mensagem seguinte tenta de novo. A pessoa ouve cada causa uma vez.
  function naoEntrou(e, p) {
    const causas = causasDoQueNaoEntrou(p), ditas = e.fora?.causas ?? [];
    const vistos = (p.novos ?? []).filter((n) => !e.recorte || !n.arquivo || veDoRecorte(raiz, e.recorte, n.arquivo));
    e.fora = { causas, nota: notaDoQueNaoEntrou({ ...p, novos: vistos }, (p.novos?.length ?? 0) - vistos.length) };
    gravar(e);
    return { juntou: false, detalhe: `${p.erro} (branch ${e.branch})`, ...(causas.some((c) => !ditas.includes(c)) && { erro: fraseDoQueNaoEntrou(p), tecnico: tecnicoDoQueNaoEntrou({ ...p, novos: vistos }, e.branch) }) };
  }
  const entrou = (e) => { if (e.fora) { delete e.fora; gravar(e); } };

  async function juntarNoBrain(e) {
    const alvo = await ramoAtualDaRaiz();
    if (alvo === "HEAD") return { etapa: "detached HEAD", erro: "o checkout do brain está sem branch (HEAD solto)" };
    const gitDir = resolve(raiz, await exigir(raiz, ["rev-parse", "--git-dir"]));
    const trava = join(gitDir, "brain-sync.lock");
    let pegou = false;
    for (let i = 0; i < tentativasTrava && !(pegou = pegarTrava(trava, agora())); i++) await new Promise((ok) => setTimeout(ok, pausaTrava));
    if (!pegou) return { etapa: "git lock", erro: "o git do brain está ocupado (sincronização em andamento)" };
    try {
      const antes = String(await exigir(raiz, ["rev-parse", "HEAD"])).trim();
      const m = await git(raiz, ["merge", "--no-verify", "--no-edit", e.branch], ambienteDeAutor(identidadeDe(raiz, null)));
      if (m.status !== 0) {
        await git(raiz, ["merge", "--abort"]);
        return { etapa: "merge", erro: `não juntou em ${alvo}: ${fim(m.stderr || m.stdout, 400)}` };
      }
      // "Sobe na VPS" só quando a junção mexe no que o deploy aplica: código (repo único) ou config/ e mcps/ do workspace.
      // Skill, projeto e memória são lidos do disco e já valem.
      const mudados = (await git(raiz, ["diff", "--name-only", antes, "HEAD"])).stdout.split("\n").filter(Boolean);
      return { juntou: true, em: alvo, deploy: mudados.some((f) => APLICADO_NO_DEPLOY.test(f)) };
    } finally { rmSync(trava, { force: true }); }
  }

  // Antes de qualquer push: o remoto de verdade (fetch e push) e o que o gh do servidor diz do repo. O resultado fica na
  // conversa (e.visto); o remoto é conferido a cada push, porque o .git/config pode ter mudado.
  //  - conversa comum: repo PRIVADO e de uma conta de `repos.donos` (sem a lista: da conta do gh do servidor);
  //  - card da esteira (e.card): o remoto tem que ser o repo do card (e.slug), de qualquer dono, e o gh do servidor tem que
  //    poder escrever nele (ADMIN, MAINTAIN ou WRITE) com ele fora do arquivo. Público ou privado.
  // `fresco`: ignora o cache e.visto (o push na padrão confere a cada vez; um repo pode virar público ou perder o acesso no meio).
  // O remoto é lido no mesmo contexto do push (gitWt: GIT_DIR e GIT_WORK_TREE da worktree, depois de conferir o .git) e
  // com --all: o git resolve o destino do push pelo mesmo caminho, com a config da worktree, o includeIf da branch, o
  // insteadOf/pushInsteadOf e todos os url e pushurl. Toda linha tem que apontar para o mesmo repo (revisão da Task 6, I1).
  // Empurrar para a URL explícita não fecharia isso: o pushInsteadOf reescreve a URL explícita também.
  // Login da conta do gh do servidor (só quando `repos.donos` está vazio): o "dono" é quem instalou. Erro do gh: "" (recusa).
  let conta = null;
  async function contaDoGh() {
    if (conta) return conta;
    const g = await gh(["api", "user", "--jq", ".login"], { cwd: raiz, ambiente: GH });
    const login = g.status === 0 ? String(g.stdout).trim().toLowerCase() : "";
    if (login) conta = login;
    return login;
  }
  // `noClone`: o push sai do clone, sem worktree ainda (o primeiro commit de um repo vazio); o remoto é lido ali.
  async function destinoPermitido(e, fresco = false, { noClone = false } = {}) {
    const card = e.card != null;
    const recusa = (motivo) => ({ ok: false, erro: `Remoto não confere (${motivo}): commit ficou local em ${e.branch}.` });
    if (!noClone) try { conferirPonteiro(e); } catch (x) { return { ok: false, erro: x.message }; }
    const linhas = async (args) => { const r = await (noClone ? git(e.principal, args) : gitWt(e, args)); return r.status === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : []; };
    const fetches = await linhas(["remote", "get-url", "--all", "origin"]);
    const pushes = await linhas(["remote", "get-url", "--push", "--all", "origin"]);
    if (!fetches.length || !pushes.length) return recusa("o remoto não é um repo do GitHub");
    let d = null;
    for (const f of fetches) for (const p of pushes) {
      const x = destinoDoRemoto(f, p, e.slug, { qualquerDono: card, soLeitura: soLeitura(), donos: reposDoCliente().donos });
      if (!x.ok) return recusa(x.motivo);
      if (d && x.slug.toLowerCase() !== d.slug.toLowerCase()) return recusa("o remoto aponta para mais de um repo");
      d = x;
    }
    if (card && (fresco || e.visto !== d.slug)) {
      const g = await gh(["repo", "view", d.slug, "--json", "viewerPermission,isArchived"], { cwd: e.principal, ambiente: GH });
      let j = null; try { j = JSON.parse(g.stdout); } catch { /* sem resposta: trata como sem permissão */ }
      const alcance = { ok: g.status === 0 && j !== null && typeof j === "object", permissao: typeof j?.viewerPermission === "string" ? j.viewerPermission : null, arquivado: j?.isArchived === true };
      if (!repoRecebePush(alcance)) {
        if (alcance.ok && alcance.arquivado) return { ok: false, erro: `O repo ${d.slug} está arquivado no GitHub: commit ficou local em ${e.branch}.` };
        return { ok: false, erro: `O GitHub do servidor não pode empurrar para ${d.slug} (permissão: ${alcance.permissao || "desconhecida"}): commit ficou local em ${e.branch}.` };
      }
      e.visto = d.slug; if (!noClone) gravar(e);
    } else if (!card && (fresco || e.visto !== d.slug)) {
      const g = await gh(["repo", "view", d.slug, "--json", "isPrivate,owner"], { cwd: e.principal, ambiente: GH });
      let j = null; try { j = JSON.parse(g.stdout); } catch { /* sem resposta: trata como não permitido */ }
      const dono = String(j?.owner?.login ?? "").toLowerCase();
      const donos = (reposDoCliente().donos ?? []).map((x) => String(x).toLowerCase());
      const daConta = dono !== "" && (donos.length ? donos.includes(dono) : dono === await contaDoGh());
      if (g.status !== 0 || j?.isPrivate !== true || !daConta) return { ok: false, erro: `Repo público ou de terceiros: commit ficou local em ${e.branch}.` };
      e.visto = d.slug; if (!noClone) gravar(e);
    }
    return { ok: true, slug: d.slug };
  }

  // `entrega` (cards da esteira): PR pronta para review (sem --draft), com título e corpo do card; PR já aberta para a head é
  // reaproveitada e só tem o corpo atualizado. Sem `entrega`, o PR rascunho de sempre.
  async function abrirOuAtualizarPR(wt, e, resumo, entrega = null) {
    // Repo só leitura: só para a URL explícita; o clone segue sem push.
    const ub = e.repoTravado === true;
    if (!ub && (ehSoLeitura(wt, soLeitura()) || ehSoLeitura(e.principal, soLeitura()))) return { erro: "repo só leitura fora do fluxo liberado: não empurrei." };
    let repo;
    if (ub) {
      repo = slugSoLeituraDe(e);
      if (!repo) return { erro: "este repo saiu da lista só leitura (repos.soLeitura): não empurrei." };
    } else {
      const dest = await (verificarDestino ?? destinoPermitido)(e);
      if (!dest.ok) return { erro: dest.erro };
      // --repo com o slug conferido: sem ele o gh escolhe o repo pelos remotos (e prefere `upstream` a `origin`).
      repo = dest.slug ?? e.slug;
    }
    // PR existente: conferida de novo a cada push (pode ter sido fechada ou mergeada desde a última mensagem).
    if (e.pr) {
      const c = await conferir({ slug: repo, numero: e.pr.numero, executar });
      if (!c.ok) return { erro: `Não empurrei: ${c.motivo}.` };
    }
    const remota = e.branchRemota ?? e.branch;
    let args;
    try { args = argumentosDoPush({ local: e.branch, remota, padrao: e.padrao, destino: ub ? (urlRepoTravado ?? urlSoLeitura(repo)) : "origin" }); } catch (x) { return { erro: `Não empurrei (${x.message}).` }; }
    conferirPonteiro(e);
    const lfs = ub ? null : await subirLfs(gitWt, e);
    if (lfs) return { erro: lfs };
    const p = await gitWt(e, args, {}, { rede: true });
    if (p.status !== 0) {
      if (/rejected|non-fast-forward|fetch first/i.test(p.stderr)) return { erro: `A branch ${remota} andou no GitHub e tem commits que esta conversa não tem. Nada foi forçado: o trabalho ficou na branch local ${e.branch}. Integre à mão (git pull na branch) ou abra uma conversa nova a partir da PR.` };
      return { erro: `Não consegui empurrar a branch: ${fim(p.stderr, 300)}` };
    }
    const atualizar = async (url) => {
      if (!entrega) return { pr: url };
      const u = await gh(["pr", "edit", url, "--repo", repo, "--body", entrega.corpo], { cwd: e.principal, ambiente: GH });
      return u.status === 0 ? { pr: url } : { erro: `A branch foi empurrada, mas não consegui atualizar a PR ${url}: ${fim(u.stderr || u.stdout, 300)}` };
    };
    if (e.pr?.url) return atualizar(e.pr.url); // PR existente do dono, fixada na conversa
    if (e.prAberta && entrega) {
      // Cartão: a PR guardada pode ter sido mergeada ou fechada desde a última entrega; nesse caso abre-se outra.
      const estado = await estadoDaPR(e.prAberta);
      if (estado === "mergeada" || estado === "fechada") { delete e.prAberta; gravar(e); }
    }
    if (e.prAberta) return atualizar(e.prAberta);
    if (!repo) return { erro: `A branch foi empurrada, mas não sei em que repo abrir o PR: ${remota}.` };
    const lista = await gh(["pr", "list", "--repo", repo, "--head", remota, "--json", "url", "--jq", ".[0].url"], { cwd: e.principal, ambiente: GH });
    if (lista.status === 0 && lista.stdout.trim()) return atualizar(lista.stdout.trim());
    const titulo = entrega ? entrega.titulo : mensagemDeCommit(resumo);
    const c = await gh(["pr", "create", "--repo", repo, ...(entrega ? [] : ["--draft"]), "--base", e.padrao, "--head", remota, "--title", titulo, "--body", entrega ? entrega.corpo : ""], { cwd: e.principal, ambiente: GH });
    const url = c.stdout.trim().split("\n").pop();
    if (c.status !== 0 || (entrega && !/^https:\/\/\S+$/.test(url))) return { erro: `A branch foi empurrada, mas ${entrega ? "a PR" : "o PR rascunho"} falhou: ${fim(c.stderr || c.stdout, 300)}` };
    return { pr: url };
  }

  // Repo pessoal sem PR fixada: o commit da conversa vai direto para a padrão do origin (rebase se ela andou, nunca force).
  // Qualquer impedimento volta ao PR rascunho, com aviso.
  async function enviarNaPadrao(e, resumo, { semPR = false } = {}) {
    const dest = await (verificarDestino ?? ((x) => destinoPermitido(x, true)))(e);
    if (!dest.ok) return { erro: dest.erro };
    const volta = async (motivo, conflito = false) => {
      if (semPR) return { erro: `Não enviei para a ${e.padrao}: ${motivo}.`, ...(conflito && { conflito }) };
      const r = await abrirOuAtualizarPR(e.worktree, e, resumo);
      return r.pr ? { ...r, aviso: `Não enviei para a ${e.padrao}: ${motivo}. Abri o PR rascunho.` } : r;
    };
    if (!e.padrao) return volta("não sei qual é a branch padrão deste repo");
    const alvo = `origin/${e.padrao}`;
    await git(e.principal, ["fetch", "origin"], {}, { rede: true });
    if ((await git(e.principal, ["rev-parse", "--verify", "--quiet", alvo])).status !== 0) return volta(`não achei a branch padrão ${e.padrao} no GitHub`);
    const atras = Number((await gitWt(e, ["rev-list", "--count", `HEAD..${alvo}`])).stdout.trim()) || 0;
    if (atras > 0) {
      const rb = await gitWt(e, ["rebase", alvo], ambienteDeAutor(identidadeDe(raiz, slugDe(e))));
      if (rb.status !== 0) {
        const conflito = /CONFLICT/.test(rb.stdout + rb.stderr) || (await gitWt(e, ["diff", "--name-only", "--diff-filter=U"])).stdout.trim() !== "";
        const ab = await gitWt(e, ["rebase", "--abort"]);
        if (ab.status !== 0) return { erro: `Não consegui desfazer o rebase da conversa: ${fim(ab.stderr || ab.stdout, 200)}. Nada foi enviado.` };
        if (!conflito) return volta(`o rebase sobre a ${e.padrao} falhou: ${fim(rb.stderr || rb.stdout, 200)}`);
        // Conflito já resolvido numa junção (trazerPadrao): o rebase a desfaz e tropeça de novo; a junção comum passa.
        const m = semPR ? await gitWt(e, ["merge", "--no-verify", "--no-edit", alvo], ambienteDeAutor(identidadeDe(raiz, slugDe(e)))) : { status: 1 };
        if (m.status !== 0) {
          if (semPR) await gitWt(e, ["merge", "--abort"]);
          return volta(`a ${e.padrao} andou no GitHub com mudança que conflita com esta conversa`, true);
        }
      }
    }
    let args;
    try { args = argumentosDoPushNaPadrao({ local: e.branch, padrao: e.padrao }); } catch (x) { return { erro: `Não empurrei (${x.message}).` }; }
    conferirPonteiro(e);
    const lfs = await subirLfs(gitWt, e);
    if (lfs) return { erro: lfs };
    const p = await gitWt(e, args, {}, { rede: true });
    if (p.status !== 0) return volta(`o GitHub recusou o push na ${e.padrao}: ${fim(p.stderr, 200)}`);
    await git(e.principal, ["fetch", "origin"], {}, { rede: true });
    e.base = alvo; gravar(e);
    const commit = (await exigirWt(e, ["rev-parse", "--short=7", "HEAD"])).trim();
    return { main: e.padrao, commit };
  }

  // Cards da esteira (Desenvolvedor). O Claude nunca empurra: quem empurra e abre a PR é o servidor.
  // Commit do que restou na worktree do card; nunca empurra. `mudou` diz se a volta gerou commit.
  async function commitarCard({ conversa, resumo = "", titulo = "" }) {
    const e = ler(conversa);
    if (!e?.worktree) return { mudou: false };
    try {
      const antes = (await gitWt(e, ["rev-parse", "HEAD"])).stdout.trim();
      // Junção com marcador sobrando não vira commit: quem chama devolve os arquivos ao Dev.
      const conflitos = (await juntando(e)) ? comMarcador(e, await emConflito(e)) : [];
      if (conflitos.length) return { mudou: false, conflitos };
      await commitar(e, resumo, titulo);
      const depois = (await exigirWt(e, ["rev-parse", "HEAD"])).trim();
      // O que a limpeza guardou (guardarAntesDeTirar) nunca passou pela checagem: conta uma vez como mudança desta volta.
      const guardado = e.guardado === true;
      if (guardado) { delete e.guardado; gravar(e); }
      if (depois === antes && !guardado) return { mudou: false };
      return { mudou: true, commit: (await exigirWt(e, ["rev-parse", "--short=7", "HEAD"])).trim() };
    } catch (erro) { return { mudou: false, erro: String(erro?.message ?? erro) }; }
  }

  // Rodada do Dev que para no meio (limite da conta): o que ficou na worktree vira um commit "WIP: <título>", só local, para
  // a próxima volta começar de worktree limpa com o trabalho já commitado.
  async function salvarWip({ conversa, titulo = "" }) {
    const e = ler(conversa);
    if (!e?.worktree) return { mudou: false };
    try {
      const antes = (await gitWt(e, ["rev-parse", "HEAD"])).stdout.trim();
      if ((await juntando(e)) && comMarcador(e, await emConflito(e)).length) return { mudou: false };
      await commitar(e, `WIP: ${titulo}`, "WIP: work in progress");
      const depois = (await exigirWt(e, ["rev-parse", "HEAD"])).trim();
      if (depois === antes) return { mudou: false };
      return { mudou: true, commit: (await exigirWt(e, ["rev-parse", "--short=7", "HEAD"])).trim() };
    } catch (erro) { return { mudou: false, erro: String(erro?.message ?? erro) }; }
  }

  // Card parado por 7 dias perde a worktree na limparParadas; a branch fica, então o preparar a recria.
  async function comWorktree(e) {
    if (e.worktree && existsSync(e.worktree)) return e;
    try { await preparar({ conversa: e.conversa }); } catch (x) { throw new Error(`Não consegui recriar a worktree deste card: ${String(x?.message ?? x)}`); }
    return ler(e.conversa);
  }

  // Empurra a branch do card e abre a PR pronta (ou reaproveita a que já existe). Nunca merge, nunca enviarNaPadrao; no brain
  // vai pelo origin do brain, sem portão nem juntarNoBrain. Sem URL de PR volta { erro }: o card não vira pr-pronta.
  // `cabeca`: o commit que as conferências viram. Com ele, só ele vai para a PR: o que estiver solto na worktree não é commitado, e um
  // HEAD diferente volta como erro.
  async function entregarCard({ conversa, titulo, corpo, cabeca = null }) {
    let e = ler(conversa);
    if (!e?.branch) return { erro: "Não achei a worktree deste card." };
    try {
      e = await comWorktree(e);
      if (cabeca) {
        conferirPonteiro(e);
        const atual = await exigirWt(e, ["rev-parse", "HEAD"]);
        if (atual !== cabeca) return { erro: `O código do card mudou depois da última conferência (${cabeca.slice(0, 7)} virou ${atual.slice(0, 7)}): não abri a PR. Clique em Retomar para conferir de novo.` };
      } else await commitar(e, titulo);
      // Entrega fora do repo (pasta do card): sem commit além da base não há PR a abrir (o GitHub a recusa). Sem ler a
      // base (ref sumida), segue para a PR como antes: o erro do gh é melhor que um "sem mudança" que não se conferiu.
      const n = await gitWt(e, ["rev-list", "--count", `${e.base}..HEAD`]);
      if (n.status === 0 && n.stdout.trim() === "0") return { semMudanca: true };
      const r = await abrirOuAtualizarPR(e.worktree, e, titulo, { titulo: String(titulo), corpo: String(corpo ?? "") });
      if (!r.pr) return { erro: r.erro ?? "A PR não foi aberta." };
      if (r.pr !== e.prAberta) { e.prAberta = r.pr; gravar(e); }
      return { pr: r.pr };
    } catch (erro) { return { erro: String(erro?.message ?? erro) }; }
  }

  // QA e Review não mudam código (Review Focus 1 da entrega 2): o que deixarem em arquivo rastreado vai para um stash com o
  // `rotulo`, e o card segue com o código que passou na checagem. Arquivo novo não rastreado fica onde está: volta só a
  // lista (até 20 nomes) para o evento do card. `descartou` = algum arquivo rastreado tinha mudado.
  // `manter` (a foto do naoRastreados no começo da etapa): todo arquivo não rastreado que não estava nela é apagado do
  // worktree e volta em `apagados`; o que já estava fica. Assim nada que o QA ou o Review criem chega ao `git add -A` do
  // próximo commit nem à PR. Um arquivo que não sai vira `erro` (quem chama trava o card).
  async function descartarMudancas({ conversa, rotulo, manter = null }) {
    const e = ler(conversa);
    if (!e?.worktree) return { descartou: false, novos: [] };
    try {
      if (typeof rotulo !== "string" || !rotulo.trim()) throw new Error("rótulo do stash vazio");
      conferirPonteiro(e);
      const { rastreados, novos: antes } = await statusDaWorktree(e);
      if (rastreados) await exigirWt(e, ["stash", "push", "-m", rotulo.trim()], ambienteDeAutor(identidadeDe(raiz, slugDe(e))));
      // Relido depois do stash: um arquivo rastreado que o QA tirou do índice (git rm --cached) aparece como novo antes do
      // stash e volta a ser rastreado depois dele; só o que segue não rastreado pode sair.
      const novos = rastreados ? (await statusDaWorktree(e)).novos : antes;
      const apagados = [];
      if (Array.isArray(manter)) {
        const ficam = new Set(manter);
        const base = resolve(e.worktree);
        const falharam = [];
        for (const nome of novos) {
          if (ficam.has(nome)) continue;
          const alvo = resolve(base, nome);
          if (!alvo.startsWith(base + sep)) { falharam.push(nome); continue; }
          // Pasta (um repo git aninhado aparece inteiro como "dir/") não é apagada: falha e o card trava.
          try {
            const s = lstatSync(alvo);
            if (s.isFile() || s.isSymbolicLink()) { unlinkSync(alvo); apagados.push(nome); } else falharam.push(nome);
          } catch (x) { if (x?.code === "ENOENT") apagados.push(nome); else falharam.push(nome); }
        }
        if (falharam.length) throw new Error(`não consegui apagar do worktree: ${falharam.slice(0, 5).join(", ")}`);
      }
      const restam = novos.filter((n) => !apagados.includes(n));
      return { descartou: rastreados > 0, novos: restam.slice(0, MAX_NOVOS), ...(restam.length > MAX_NOVOS && { maisNovos: restam.length - MAX_NOVOS }), ...(apagados.length && { apagados }) };
    } catch (erro) { return { descartou: false, novos: [], erro: String(erro?.message ?? erro) }; }
  }

  // Arquivos rastreados mudados (quantos) e não rastreados (todos os caminhos, relativos à worktree).
  async function statusDaWorktree(e) {
    const st = await gitWt(e, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
    if (st.status !== 0) throw new Error(`git status falhou: ${fim(st.stderr || st.stdout, 400)}`);
    const partes = st.stdout.split("\0");
    let rastreados = 0;
    const novos = [];
    for (let i = 0; i < partes.length; i++) {
      const linha = partes[i];
      if (linha.length < 4) continue;
      const xy = linha.slice(0, 2);
      if (xy === "??") novos.push(linha.slice(3));
      else rastreados++;
      if (xy[0] === "R" || xy[0] === "C") i++; // o -z põe a origem do rename na entrada seguinte
    }
    return { rastreados, novos };
  }

  // A foto dos não rastreados do worktree do card, tirada no começo do QA e do Review (o descartarMudancas a recebe em
  // `manter`). null sem worktree ou se o git falhar: quem chama não começa a etapa.
  async function naoRastreados({ conversa }) {
    const e = ler(conversa);
    if (!e?.worktree) return null;
    try { conferirPonteiro(e); return (await statusDaWorktree(e)).novos; } catch { return null; }
  }

  // O HEAD do worktree do card (null sem worktree ou se o git falhar): a esteira compara o de antes e o de depois do QA e do
  // Review para saber se eles commitaram.
  async function cabecaDoCard({ conversa }) {
    const e = ler(conversa);
    if (!e?.worktree) return null;
    try { conferirPonteiro(e); return (await exigirWt(e, ["rev-parse", "HEAD"])).trim() || null; } catch { return null; }
  }

  // Os arquivos que o card mudou, do ponto em que saiu da branch padrão até o HEAD. null sem worktree ou se o git falhar.
  // Sem juntar renomeação: o nome antigo também conta, senão mover um arquivo o tiraria da lista.
  async function arquivosMudados({ conversa }) {
    const e = ler(conversa);
    if (!e?.worktree) return null;
    try {
      conferirPonteiro(e);
      const base = await exigirWt(e, ["merge-base", "HEAD", e.base ?? `origin/${e.padrao ?? "main"}`]);
      return (await exigirWt(e, ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"])).split("\0").filter(Boolean);
    } catch { return null; }
  }

  // Os mesmos arquivos com as linhas postas e tiradas, para a tela: [{ nome, mais, menos }] (null nas duas em arquivo binário), ou null.
  async function linhasMudadas({ conversa }) {
    const e = ler(conversa);
    if (!e?.worktree) return null;
    try {
      conferirPonteiro(e);
      const base = await exigirWt(e, ["merge-base", "HEAD", e.base ?? `origin/${e.padrao ?? "main"}`]);
      const saida = await exigirWt(e, ["diff", "--numstat", "--no-renames", "--no-ext-diff", "--no-textconv", "-z", base, "HEAD"]);
      return saida.split("\0").filter(Boolean).map((l) => { const [, mais, menos, nome] = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(l); return { nome, mais: mais === "-" ? null : Number(mais), menos: menos === "-" ? null : Number(menos) }; });
    } catch { return null; }
  }

  // Os arquivos que mudaram do commit `desde` até o HEAD do card. null se não deu para saber (sem worktree, commit que não existe
  // mais, git falhou): quem chama trata como "mudou tudo".
  async function arquivosEntre({ conversa, desde }) {
    const e = ler(conversa);
    if (!e?.worktree || !/^[0-9a-f]{7,64}$/.test(desde ?? "")) return null;
    try {
      conferirPonteiro(e);
      return (await exigirWt(e, ["diff", "--name-only", "--no-renames", "--no-ext-diff", "-z", desde, "HEAD"])).split("\0").filter(Boolean);
    } catch { return null; }
  }

  // O diff do card gravado em `arquivo`, para quem revisa sem terminal: o resumo por arquivo e o patch, do commit `desde` (ou do ponto
  // em que o card saiu da branch padrão) até o HEAD. Sem diff externo nem textconv: os dois rodam programa que o repo escolhe.
  async function diffDoCard({ conversa, desde = null, arquivo }) {
    const e = ler(conversa);
    if (!e?.worktree) return { erro: "não achei a worktree deste card" };
    try {
      if (desde !== null && !/^[0-9a-f]{7,64}$/.test(desde)) throw new Error("commit inválido");
      conferirPonteiro(e);
      const de = desde ?? await exigirWt(e, ["merge-base", "HEAD", e.base ?? `origin/${e.padrao ?? "main"}`]);
      rmSync(arquivo, { force: true });
      await exigirWt(e, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--patch-with-stat", `--output=${arquivo}`, de, "HEAD"]);
      if (!existsSync(arquivo)) throw new Error("o git não gravou o diff");
      return { ok: true };
    } catch (erro) { rmSync(arquivo, { force: true }); return { erro: String(erro?.message ?? erro) }; }
  }

  // O commit ainda faz parte do que está no worktree do card? false sem worktree ou se o git falhar.
  async function naBranch({ conversa, commit }) {
    const e = ler(conversa);
    if (!e?.worktree || !/^[0-9a-f]{7,64}$/.test(commit ?? "")) return false;
    try { conferirPonteiro(e); return (await gitWt(e, ["merge-base", "--is-ancestor", commit, "HEAD"])).status === 0; } catch { return false; }
  }

  // "Mandar na main" do card: só repo de dono liberado (cliente.esteira) e nunca um repo só leitura. Sem cair em PR rascunho:
  // qualquer impedimento volta como { erro }. Empurrou, a PR do card é fechada com um comentário.
  async function mandarNaPadrao({ conversa, cliente, resumo = "" }) {
    const RECUSA = { erro: "Este repo não aceita envio direto na main." };
    let e = ler(conversa);
    if (!e?.branch) return { erro: "Não achei a worktree deste card." };
    try { e = await comWorktree(e); } catch (x) { return { erro: x.message }; }
    if (e.repoTravado || ehSoLeitura(e.principal, soLeitura()) || ehSoLeitura(e.worktree, soLeitura())) return RECUSA;
    try {
      const dest = await (verificarDestino ?? ((x) => destinoPermitido(x, true)))(e);
      if (!dest.ok) return { erro: dest.erro };
      const slug = dest.slug ?? e.slug;
      if (!slug || !podeMandarNaMain(slug, cliente?.esteira)) return RECUSA;
      await commitar(e, resumo);
      const enviado = await enviarNaPadrao(e, resumo, { semPR: true });
      if (enviado.erro) return enviado;
      // O commit inteiro (40 caracteres) é o que o vigia do deploy compara com o que a VPS já baixou.
      const r = { ...enviado, commitInteiro: (await exigirWt(e, ["rev-parse", "HEAD"])).trim() };
      let pr = e.pr?.url ?? e.prAberta;
      if (!pr) {
        const l = await gh(["pr", "list", "--repo", slug, "--head", e.branchRemota ?? e.branch, "--json", "url", "--jq", ".[0].url"], { cwd: e.principal, ambiente: GH });
        if (l.status === 0 && l.stdout.trim()) pr = l.stdout.trim();
      }
      if (pr) {
        const f = await gh(["pr", "close", pr, "--repo", slug, "--comment", `Merged by push to ${e.padrao}.`], { cwd: e.principal, ambiente: GH });
        // Com os commits dela na main, o GitHub já a marcou como mergeada, e o close recusa. Só é falha se ela ficou aberta.
        if (f.status !== 0 && !["mergeada", "fechada"].includes(await estadoDaPR(pr))) return { ...r, aviso: `Enviei para a ${e.padrao}, mas não consegui fechar a PR: ${fim(f.stderr || f.stdout, 200)}` };
      }
      return r;
    } catch (erro) { return { erro: String(erro?.message ?? erro) }; }
  }

  // Estado da PR no GitHub. Erro do gh dá null: quem chama tenta de novo depois.
  async function estadoDaPR(pr) {
    const g = await gh(["pr", "view", String(pr), "--json", "state"], { cwd: raiz, ambiente: GH });
    if (g.status !== 0) return null;
    try { return { OPEN: "aberta", MERGED: "mergeada", CLOSED: "fechada" }[JSON.parse(g.stdout).state] ?? null; } catch { return null; }
  }

  // O que o card tem na branch dele já está na padrão do GitHub? { commit, main } ou null. É como se sabe que o push do Mandar na main saiu
  // quando o painel caiu antes de gravar. Sem conseguir perguntar ao origin, lança.
  async function entrouNaPadrao({ conversa }) {
    const e = ler(conversa);
    if (!e?.branch || !e.padrao) return null;
    const f = await git(e.principal, ["fetch", "origin"], {}, { rede: true });
    if (f.status !== 0) throw new Error(`git fetch falhou: ${fim(f.stderr, 200)}`);
    const h = await git(e.principal, ["rev-parse", "--verify", "--quiet", `refs/heads/${e.branch}`]);
    if (h.status !== 0) return null;
    const commit = h.stdout.trim();
    const dentro = await git(e.principal, ["merge-base", "--is-ancestor", commit, `origin/${e.padrao}`]);
    return dentro.status === 0 ? { commit, main: e.padrao } : null;
  }

  // Commit que a PR deixou na padrão (merge, squash ou rebase, tanto faz). Sem merge ou com o gh fora: null.
  async function mergeDaPR(pr) {
    const g = await gh(["pr", "view", String(pr), "--json", "state,mergeCommit"], { cwd: raiz, ambiente: GH });
    if (g.status !== 0) return null;
    try {
      const oid = JSON.parse(g.stdout).mergeCommit?.oid;
      return typeof oid === "string" && /^[0-9a-f]{40}$/i.test(oid) ? { commit: oid } : null;
    } catch { return null; }
  }

  // O gh da VPS enxerga o repo? (um repo só leitura de outra org, em geral, não)
  // Alcança e diz o que o destinoPermitido do card vai olhar (permissão e arquivado), mais privado e dono. `slug` é o
  // nameWithOwner do GitHub (a grafia de lá): é ele que o card grava e de que sai a pasta do clone. Slug que não passa em
  // `repoValido` não chega ao gh. `dica`: o gh falta ou está sem login; é o que o dono precisa ler.
  async function alcancaRepo(slug) {
    const pedido = repoValido(slug);
    if (!pedido) return { erro: "repo inválido" };
    const g = await gh(["repo", "view", pedido, "--json", "isPrivate,owner,viewerPermission,isArchived,nameWithOwner"], { cwd: raiz, ambiente: GH });
    if (g.status !== 0) {
      const motivo = fim(g.stderr || g.stdout, 300);
      const dica = motivo === SEM_GH ? SEM_GH : /gh auth login/.test(motivo) ? GH_SEM_LOGIN : null;
      return { erro: motivo || "o gh não alcança o repo", ...(dica && { dica }) };
    }
    let j = null; try { j = JSON.parse(g.stdout); } catch { /* resposta estranha: cai no erro abaixo */ }
    const nome = repoValido(j?.nameWithOwner);
    if (!nome) return { erro: "o gh não devolveu o nome do repo" };
    return { ok: true, privado: j.isPrivate === true, dono: typeof j.owner?.login === "string" ? j.owner.login : null, permissao: typeof j.viewerPermission === "string" && j.viewerPermission ? j.viewerPermission : null, arquivado: j.isArchived === true, slug: nome };
  }

  // Os repos em que a conta do gh pode dar push, do push mais recente ao mais antigo (dono/nome). Serve de opção na pergunta
  // do repo e para achar um repo só pelo nome. Nunca lança: sem gh, lista vazia.
  async function reposRecentes() {
    try {
      const g = await gh(["api", "user/repos?sort=pushed&per_page=100"], { cwd: raiz, ambiente: GH });
      if (g.status !== 0) return [];
      const lista = JSON.parse(g.stdout);
      return (Array.isArray(lista) ? lista : []).filter((r) => r?.permissions?.push === true && r.archived !== true).map((r) => repoValido(r.full_name)).filter(Boolean);
    } catch { return []; }
  }

  // Repo novo, sempre privado e na conta do gh do servidor. Só a esteira chama, depois do sim do dono com o nome à vista
  // (ops/esteira/repo-novo.mjs). { ok, slug }, { existe } ou { erro }.
  const contaDoGitHub = () => contaDoGh().catch(() => "");
  // `conta`: a do nome que ele aprovou; se o gh trocou de conta desde então, nada nasce.
  async function criarRepo({ nome, conta = null }) {
    try {
      const daqui = await contaDoGh();
      if (conta && String(daqui ?? "").toLowerCase() !== conta.toLowerCase()) return { erro: `O GitHub deste servidor agora é da conta ${daqui || "desconhecida"}, não ${conta}. Nenhum repo foi criado.` };
      return await criarRepoPrivado((args) => gh(args, { cwd: raiz, ambiente: GH }), { conta: daqui, nome });
    }
    catch (erro) { return { erro: String(erro?.message ?? erro) }; }
  }

  // Depois de cada mensagem. Nunca lança: o erro volta no resultado para o Claude/painel dizerem.
  // `resumo`: a linha "Commit: ..." que o Claude deu (commit.mjs); vira mensagem do commit e título da PR rascunho.
  // `sinal` (o Parar do dono com o turno fechando): corta o portão do brain, que pode levar minutos. O commit fica na branch da
  // conversa e nada é juntado (`parado`); o push e a PR dos outros repos são um passo só e terminam.
  async function fechar({ conversa, resumo = "", sinal }) {
    const e = ler(conversa);
    if (!e || !e.worktree) return { mudou: false };
    try {
      const { sujo, adiante, foraDoCommit, recusados = [] } = await commitar(e, resumo);
      // Avisa o dono: a imagem fica solta na worktree e some na limpeza de 7 dias, como o que o agente não pode gravar.
      const aviso = { ...(foraDoCommit.length && { foraDoCommit }), ...(recusados.length && { recusados }) };
      if (!sujo && !adiante) { entrou(e); return { mudou: false, ...aviso }; }
      let r;
      if (e.nome === null) {
        r = await entrarNoBrain(e, sinal);
        if (r.parado) return { mudou: true, ...aviso, parado: true, branch: e.branch };
        if (r.juntou) entrou(e); else r = naoEntrou(e, r);
      } else {
        r = e.repoTravado || e.pr ? await abrirOuAtualizarPR(e.worktree, e, resumo) : await enviarNaPadrao(e, resumo);
        if (r.pr && !e.pr) { e.prAberta = r.pr; gravar(e); }
      }
      return { mudou: true, ...aviso, ...r };
    } catch (erro) {
      const texto = String(erro?.message ?? erro);
      if (e.nome !== null) return { mudou: true, erro: texto };
      try { return { mudou: true, ...naoEntrou(e, { etapa: "git", erro: texto }) }; } catch { return { mudou: true, erro: fraseDoQueNaoEntrou({}), detalhe: texto }; }
    }
  }

  // Pedido parado no meio (botão Parar): o que o Claude já mexeu vira um commit só na branch da conversa, sem juntar,
  // empurrar nem abrir PR. Assim a limpeza de 7 dias não leva o trabalho, e a próxima mensagem junta tudo pelo `fechar`.
  async function guardar({ conversa }) {
    const e = ler(conversa);
    if (!e || !e.worktree) return { guardou: false };
    try {
      const { sujo, foraDoCommit, recusados = [] } = await commitar(e, PARADO);
      return { guardou: sujo, branch: e.branch, foraDoCommit, ...(recusados.length && { recusados }) };
    } catch (erro) { return { guardou: false, erro: String(erro?.message ?? erro) }; }
  }

  // A worktree vai sair com `--force`: o que está solto nela (Parar, `claude` que caiu) vira antes um commit só na branch da conversa,
  // como no `guardar`. O que o QA ou a revisão de um card deixou vai para um stash: a branch segue sendo o que passou na checagem.
  // Lança se não deu para guardar, e aí a worktree fica.
  async function guardarAntesDeTirar(e) {
    conferirPonteiro(e);
    const junta = await juntando(e);
    if (!junta && !(await exigirWt(e, ["status", "--porcelain"])).length) return;
    if (junta && comMarcador(e, await emConflito(e)).length) throw new Error("há conflito por resolver");
    if (e.card != null && ["qa", "review", "seguranca"].includes(e.etapa)) {
      await exigirWt(e, ["stash", "push", "-u", "-m", `card ${e.card} ${e.etapa} parado`], ambienteDeAutor(identidadeDe(raiz, slugDe(e))));
      return;
    }
    await commitar(e, PARADO);
    if (e.card != null) e.guardado = true;
  }

  // Worktree de conversa sem mensagem há 7 dias sai; a branch fica, com o que estava solto guardado nela.
  async function limparParadas() {
    const removidas = [];
    let nomes = []; try { nomes = readdirSync(pastaEstado).filter((n) => n.endsWith(".json")); } catch { return removidas; }
    for (const n of nomes) {
      let e; try { e = JSON.parse(readFileSync(join(pastaEstado, n), "utf8")); } catch { continue; }
      if (!e.worktree || agora() - (e.ultima ?? 0) < DIAS_PARADA * DIA) continue;
      if (existsSync(e.worktree)) {
        soltarLinks(e.worktree);
        try { await guardarAntesDeTirar(e); }
        catch (x) { console.error(`Claude Code: a worktree ${e.worktree} fica, não guardei o que há nela: ${x?.message ?? x}`); continue; }
        if (e.recorte) reporPonteiro(e, { recorte: null }); // sem ele o git não reconhece a worktree
        const r = await git(e.principal ?? raiz, ["worktree", "remove", "--force", e.worktree]);
        if (r.status !== 0) { if (e.recorte) reporPonteiro(e); continue; }
        delete e.recorte;
      }
      await git(e.principal ?? raiz, ["worktree", "prune"]);
      removidas.push(e.worktree);
      e.worktree = null; gravar(e);
    }
    return removidas;
  }

  // Navegador do Chat: gravado à parte e preservado pelo `gravar` (relê do disco). Sem escolha, ou com a de outro lugar
  // (VPS ou app de desktop: `env`), vale o padrão de onde o motor roda.
  const navegador = (conversa) => (UUID_CONVERSA.test(String(conversa)) ? navegadorDaConversa(ler(conversa)?.navegador, env) : "nenhum");
  function escolherNavegador({ conversa, id }) {
    if (!UUID_CONVERSA.test(String(conversa))) throw new Error("conversa inválida");
    if (!navegadoresDoLugar(env).some((n) => n.id === id)) throw new Error(`navegador desconhecido: ${id}`);
    const e = ler(conversa) ?? { conversa: String(conversa).toLowerCase(), sessao: String(conversa).toLowerCase(), iniciada: false, criada: agora() };
    e.navegador = id;
    gravar(e, { liberacao: true });
    return { id };
  }

  // Turno parado pelo botão: o flag fica no estado até a próxima mensagem da conversa lê-lo (e o apaga).
  function parou(conversa) { const e = ler(conversa); if (e) { e.parado = true; gravar(e, { liberacao: true }); } }
  function consumirParado(conversa) { const e = ler(conversa); if (!e?.parado) return false; delete e.parado; gravar(e, { liberacao: true }); return true; }
  return { preparar, fechar, guardar, commitarCard, salvarWip, trazerPadrao, descartarMudancas, naoRastreados, cabecaDoCard, arquivosMudados, linhasMudadas, arquivosEntre, diffDoCard, naBranch, entregarCard, mandarNaPadrao, estadoDaPR, entrouNaPadrao, mergeDaPR, alcancaRepo, reposRecentes, contaDoGitHub, criarRepo, parou, consumirParado, iniciou, limparParadas, navegador, escolherNavegador, estadoDe: ler };
}
