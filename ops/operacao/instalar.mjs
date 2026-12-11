#!/usr/bin/env node
// Instala o brain no computador de quem vai usar: confere os pré-requisitos, põe o OpenClaw no motor, cria o workspace,
// sobe o banco, valida a config do gateway, registra os serviços e espera tudo responder. Quem roda costuma ser um
// agente de código, sem terminal: nenhum passo fica esperando digitação, e cada parada tem código próprio (SAIDA).
// Rodar de novo continua de onde parou e não apaga nem regenera nada.
//
// Uso:
//   node ops/operacao/instalar.mjs [--workspace <pasta>] [--dono <nome>]
//       workspace: o da última vez neste motor, senão ~/brain; dono: o da última vez, senão o nome do git
//   node ops/operacao/instalar.mjs senha      pede a senha do painel, sem eco; só no terminal da pessoa
//   node ops/operacao/instalar.mjs --atualizar      leva o motor à tag estavel, aplica e reinicia o gateway e o painel
//   node ops/operacao/instalar.mjs --desinstalar    tira os serviços e ~/.openclaw-<perfil> e para o banco; os dados ficam
//       --apagar-dados: apaga também o workspace, o volume do banco e o instalacao.json; pede confirmação no terminal
//
// Saída: os códigos de SAIDA (--atualizar e --desinstalar só usam 0 e 1); no `senha`, 2 também é "sem terminal" e 130 é
// Ctrl-C (a mensagem diz qual).
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CONECTE_UM_MODELO, lerModelo, modeloDoConectado, provedoresConectados, salvarModelo } from "../agente/modelo.mjs";
import { ambienteLocal, comNaFrenteDoPath } from "../comum/ambiente-local.mjs";
import { abrir, comandoDeParar, comandoDeSubir, migrar, saude, urlDoBanco } from "../comum/banco.mjs";
import { arquivoModelo } from "../comum/caminhos.mjs";
import { containerDoBanco, lerCliente } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { mascarar, segredosDoEnv, segredosDoProcesso } from "../comum/mascara.mjs";
import { ambienteComRaizes, arquivoDaInstalacao, lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { SAIDA_CANCELADO, SAIDA_SEM_TERMINAL, lerEscondido } from "../comum/terminal.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { lerSenhas, pedirSenhaNova } from "../pessoas/senha.mjs";
import { puxarMotor } from "./deploy.mjs";
import { conferirRequisitos } from "./instalar-requisitos.mjs";
import { instalarRuntime, pastaDoRuntime, rodarNpm, versaoFixa } from "./instalar-runtime.mjs";
import {
  FaltaIdentidade, copiarModelo, donoDaInstalacao, exigirMesmoWorkspace, garantirGit, gravarInstalacao, identidadeDoGit, prepararEnv, primeiroCommit, registrarDono,
} from "./instalar-workspace.mjs";
import {
  CONJUNTO_LOCAL, acharBash, estado as estadoDosServicos, instalar as instalarServicos, parar as pararServicos, reiniciar as reiniciarServicos, remover as removerServicos,
} from "./servico.mjs";

export const SAIDA = Object.freeze({ ok: 0, erro: 1, uso: 2, faltaRequisito: 10, faltaSenha: 11, configInvalida: 12, semSaude: 13, faltaIdentidade: 14 });
export const FALTA_SENHA = "falta a senha: rode `node ops/operacao/instalar.mjs senha` no seu terminal e depois rode o instalar de novo";

const LINHAS_DO_ERRO = 20;
const MAX_SAIDA = 16 * 1024 * 1024; // o docker baixando a imagem passa do 1 MB padrão, e o spawnSync mataria o processo
const TETO_CONFIG_MS = 180_000;
const TETO_BANCO_MS = 60_000;
const TETO_PARAR_BANCO_MS = 120_000;
const TETO_GIT_MS = 120_000;
const SEM_INSTALACAO = "nada instalado neste motor: rode node ops/operacao/instalar.mjs";
const ABRA_O_DOCKER = "confira se o Docker está aberto";

// O fim do stderr de um processo, ou o que houver no lugar dele.
const ultimaLinha = (r) => String(r.stderr ?? "").split(/\r?\n/).filter((l) => l.trim()).pop() ?? r.error?.code ?? "sem detalhe";

// `valor` dentro do prazo, ou false se ele falhar ou não chegar.
async function noPrazo(valor, ms) {
  let relogio;
  const acabou = new Promise((ok) => { relogio = setTimeout(ok, ms, false); });
  try { return await Promise.race([valor.catch(() => false), acabou]); } finally { clearTimeout(relogio); }
}

const dormirDeVerdade = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Repete `conferir` até dar certo ou o prazo acabar. Confere ao menos uma vez e devolve a última resposta.
async function ateDarCerto(conferir, { limiteMs, passoMs, dormir }) {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const deu = await conferir();
    if (deu || Date.now() >= fim) return deu;
    await dormir(passoMs);
  }
}

// Ambiente dos filhos do instalador: o da instalação local, sem o perfil e a config que o shell apontar.
function ambienteDaInstalacao(workspace, { motor, ambiente }) {
  const env = ambienteLocal(workspace, { ambiente });
  for (const nome of ["BRAIN_PERFIL", "BRAIN_RAIZ", "BRAIN_CONFIG", "BRAIN_CONFIG_GERAR"]) delete env[nome];
  return ambienteComRaizes(workspace, { env, motor });
}

// O Postgres deste workspace, com a URL só do .env dele. `subir` volta quando o banco responde; `parar` guarda os dados, a
// não ser com `apagarVolume`.
export function bancoDoWorkspace(workspace, { motor = raizDoMotor(), executar = spawnSync, abrirBanco = abrir, dormir = dormirDeVerdade, limiteMs = TETO_BANCO_MS, ambiente = process.env } = {}) {
  const comBanco = async (fazer) => {
    const banco = abrirBanco(urlDoBanco({ raiz: workspace, env: {} }));
    try { return await fazer(banco); } finally { await banco.fechar().catch(() => {}); }
  };
  const responde = () => comBanco(saude);
  // Roda o compose deste workspace; se falha, lança `falhou` com o fim do que o docker disse.
  const compose = ({ args, env }, falhou, { timeout } = {}) => {
    const r = executar("docker", args, { cwd: workspace, env: { ...ambienteDaInstalacao(workspace, { motor, ambiente }), ...env }, encoding: "utf8", timeout, maxBuffer: MAX_SAIDA, windowsHide: true });
    if (r.status !== 0) throw new Error(`${falhou}: ${ultimaLinha(r)}`);
  };
  return {
    saude: responde,
    migrar: () => comBanco((banco) => migrar(banco)),
    async subir() {
      const cliente = lerCliente(workspace);
      compose(comandoDeSubir({ workspace, projeto: cliente.projetoBanco }), "o docker não subiu o banco");
      if (!(await ateDarCerto(responde, { limiteMs, passoMs: 2_000, dormir }))) {
        throw new Error(`o banco não respondeu em ${TETO_BANCO_MS / 1000} s: veja docker logs ${containerDoBanco(cliente)}`);
      }
    },
    parar({ apagarVolume = false } = {}) {
      const projeto = lerCliente(workspace).projetoBanco;
      const falhou = apagarVolume ? `o volume ${projeto}_dados não foi apagado` : "o banco não foi parado";
      try { compose(comandoDeParar({ workspace, projeto, apagarVolume }), falhou, { timeout: TETO_PARAR_BANCO_MS }); } catch (e) { throw new Error(`${e.message}; ${ABRA_O_DOCKER}`); }
    },
  };
}

// Gera a config do gateway no perfil desta instalação e a confere com o OpenClaw do motor. Devolve o resultado do processo.
export function validarConfigDoGateway(workspace, { motor = raizDoMotor(), executar = spawnSync, node = process.execPath, ambiente = process.env, bash = acharBash({ ambiente }) } = {}) {
  const script = join(motor, "ops", "agente", "gateway.sh").split(sep).join("/");
  const env = comNaFrenteDoPath(ambienteDaInstalacao(workspace, { motor, ambiente }), [dirname(node)]);
  return executar(bash, [script, "config", "validate"], { cwd: workspace, env, encoding: "utf8", timeout: TETO_CONFIG_MS, maxBuffer: MAX_SAIDA, windowsHide: true });
}

// De pé é o gateway dizer ready (a porta abre até 1 minuto antes), o painel responder e o banco atender, na mesma rodada.
export async function esperarSaude({ portaGateway, portaPainel, bancoOk, buscar = fetch, dormir = dormirDeVerdade, limiteMs = 240_000, passoMs = 3_000, tetoMs = 5_000 }) {
  const pedir = (porta, caminho) => buscar(`http://127.0.0.1:${porta}${caminho}`, { signal: AbortSignal.timeout(tetoMs) });
  const partes = {
    gateway: async () => (await (await pedir(portaGateway, "/readyz")).json()).ready === true,
    painel: async () => (await pedir(portaPainel, "/saude")).status === 200,
    banco: async () => bancoOk(),
  };
  let falta = [];
  const deu = await ateDarCerto(async () => {
    const respostas = await Promise.all(Object.entries(partes).map(async ([nome, conferir]) => [nome, await noPrazo(conferir(), tetoMs)]));
    falta = respostas.filter(([, ok]) => !ok).map(([nome]) => nome);
    return falta.length === 0;
  }, { limiteMs, passoMs, dormir });
  return deu ? { ok: true } : { ok: false, falta };
}

// Workspace do modelo, git, dono, estado da instalação, .env e primeiro commit. Devolve o dono e as portas.
async function prepararWorkspace(ws, { motor, modelo, git, terminal, livre, dono, log }) {
  copiarModelo(ws, { modelo });
  garantirGit(ws, { git });
  log(`workspace: ${ws}`);
  const identidade = await identidadeDoGit(ws, { git, terminal });
  // Rodar de novo sem --dono fica no dono gravado. Ele é deste workspace: o exigirMesmoWorkspace já passou.
  const slug = registrarDono(ws, donoDaInstalacao({ dono: dono ?? lerInstalacao({ motor })?.dono, nomeGit: identidade.nome }));
  gravarInstalacao(motor, { workspace: ws, dono: slug });
  log(`dono: ${slug}`);
  const { gerados, portas, avisos } = await prepararEnv(ws, { livre });
  log(gerados.length ? `.env: gerei ${gerados.join(", ")}` : ".env: nada a gerar");
  for (const aviso of avisos) log(`aviso: ${aviso}`);
  log(`portas: gateway ${portas.gateway}, painel ${portas.painel}, banco ${portas.banco}`);
  primeiroCommit(ws, { git, identidade });
  return { dono: slug, portas };
}

// O modelo já escolhido fica; sem escolha, grava o do provedor conectado. Devolve o primário, ou null sem nenhum.
function modeloInicial(ws) {
  if (existsSync(arquivoModelo(ws))) return lerModelo(ws).primary;
  const escolha = modeloDoConectado(lerVariaveis(ws));
  return escolha ? salvarModelo(ws, escolha).primary : null;
}

// O fim do que o gateway.sh disse, já mascarado; se não disse nada, o código.
function fimDaSaida(r, limpar) {
  const saida = [r.stdout, r.stderr].map((s) => String(s ?? "").trimEnd()).filter(Boolean).join("\n");
  if (!saida) return `gateway.sh config validate falhou sem dizer nada (${r.error?.code ?? r.status})`;
  return limpar(saida).split(/\r?\n/).slice(-LINHAS_DO_ERRO).join("\n");
}

// As opções que a pessoa passou, para repetir: nesta altura nada foi gravado, e sem elas a próxima rodada usaria o padrão.
function mesmasOpcoes({ ws, workspace, dono }) {
  const opcoes = [workspace !== undefined && `--workspace "${ws}"`, dono !== undefined && `--dono "${dono}"`].filter(Boolean);
  return opcoes.length ? ` com as mesmas opções: ${opcoes.join(" ")}` : "";
}

// A instalação inteira. Devolve um código de SAIDA e nunca lança: o que falha vira uma linha sem segredo.
export async function instalar({ workspace, dono } = {}, dep = {}) {
  const { motor = raizDoMotor(), modelo, casa = homedir(), git, terminal = process.stdin.isTTY, executar = spawnSync, livre, log = console.log, erro = console.error } = dep;
  const {
    requisitos = () => conferirRequisitos({ executar }),
    runtime = () => instalarRuntime({ motor, executar }),
    banco: abrirDoWorkspace = (alvo) => bancoDoWorkspace(alvo, { motor, executar }),
    validarConfig = (alvo) => validarConfigDoGateway(alvo, { motor, executar }),
    servicos = instalarServicos,
    esperar = esperarSaude,
  } = dep;
  const ws = resolve(workspace ?? lerInstalacao({ motor })?.workspace ?? join(casa, "brain"));
  const limpar = (texto) => mascarar(texto, [...segredosDoEnv(join(ws, ".env")), ...segredosDoProcesso()]);
  try {
    exigirMesmoWorkspace(motor, ws); // antes de tudo, para não deixar uma pasta pela metade

    const { faltas, avisos } = requisitos();
    if (faltas.length) {
      for (const { item, como } of faltas) erro(`falta ${item}: ${como}`);
      return SAIDA.faltaRequisito;
    }
    log("requisitos: ok");
    for (const aviso of avisos) log(`aviso: ${aviso}`);

    const feito = runtime();
    log(`OpenClaw ${versaoFixa(motor)}: ${feito === "instalado" ? `instalado em ${pastaDoRuntime(motor)}` : "em dia"}`);

    const { dono: slug, portas } = await prepararWorkspace(ws, { motor, modelo, git, terminal, livre, dono, log });

    const banco = abrirDoWorkspace(ws);
    log("banco: subindo (na primeira vez baixa a imagem e leva alguns minutos)...");
    await banco.subir();
    await banco.migrar();
    log("banco: de pé e migrado");

    log(`modelo: ${modeloInicial(ws) ?? "nenhum conectado ainda"}`);

    const config = validarConfig(ws);
    if (config.status !== 0) {
      erro("config do gateway: recusada; as últimas linhas:");
      erro(fimDaSaida(config, limpar));
      return SAIDA.configInvalida;
    }
    log("config do gateway: válida");

    if (!Object.hasOwn(lerSenhas(ws), slug)) {
      erro(FALTA_SENHA);
      return SAIDA.faltaSenha;
    }

    const registrados = servicos({ raiz: ws, motor });
    const { prefixoUnits } = lerCliente(ws);
    log(`serviços: ${CONJUNTO_LOCAL.map((nome) => prefixoUnits + nome).join(", ")}`);
    for (const aviso of registrados.avisos) log(`aviso: ${aviso}`);

    log("esperando o gateway ficar pronto (leva de 1 a 2 minutos)...");
    const pronto = await esperar({ portaGateway: portas.gateway, portaPainel: portas.painel, bancoOk: banco.saude });
    if (!pronto.ok) {
      erro(`não ficou de pé: ${pronto.falta.join(", ")}; veja ${join(ws, ".git", "brain-servico-gateway.log")}`);
      return SAIDA.semSaude;
    }
    log(`pronto: painel em http://127.0.0.1:${portas.painel} (usuário ${slug})`);
    if (!provedoresConectados(lerVariaveis(ws)).length) log(CONECTE_UM_MODELO);
    return SAIDA.ok;
  } catch (e) {
    if (e instanceof FaltaIdentidade) {
      erro(e.message + mesmasOpcoes({ ws, workspace, dono }));
      return SAIDA.faltaIdentidade;
    }
    erro(limpar(e.message));
    return SAIDA.erro;
  }
}

// Pede a senha do painel para o dono desta instalação. Sem terminal ou com Ctrl-C, o erro do `ler` sobe com o código dele.
export async function definirSenhaDaInstalacao({ motor = raizDoMotor(), ler, log = console.log } = {}) {
  const instalacao = lerInstalacao({ motor });
  if (!instalacao) throw new Error(SEM_INSTALACAO);
  await pedirSenhaNova(instalacao.workspace, instalacao.dono, { ler });
  log(`senha de ${instalacao.dono} gravada; agora rode o instalar de novo`);
}

// ---- atualizar e desinstalar ----

// Máscara com os segredos lidos já: o desinstalar apaga o .env no caminho.
function mascaraDe(ws) {
  const segredos = [...segredosDoEnv(join(ws, ".env")), ...segredosDoProcesso()];
  return (texto) => mascarar(texto, segredos);
}

// Anota no instalacao.json o que ficou pela metade, para a próxima rodada continuar dali. Campo undefined some.
function anotarInstalacao(motor, campos) {
  gravarAtomico(arquivoDaInstalacao(motor), JSON.stringify({ ...lerInstalacao({ motor }), ...campos }, null, 2) + "\n");
}

// O cliente.json desta instalação, com os nomes de serviço e de banco escritos nele. Faltando um, o lerCliente daria o
// padrão ("brain-", "brain-banco"), e parar ou apagar por ele atingiria outro brain deste computador.
function clienteDaInstalacao(ws) {
  const cliente = lerCliente(ws);
  const escrito = lerJson(join(ws, "config", "cliente.json")) ?? {};
  if (cliente.local !== true || ["prefixoUnits", "rotuloMac", "projetoBanco"].some((campo) => escrito[campo] !== cliente[campo])) {
    throw new Error(`config/cliente.json de ${ws} falta ou não diz quais são os serviços e o banco desta instalação: não mexi em nada. Conserte o arquivo; se ele sumiu, rode node ops/operacao/instalar.mjs, que o recria`);
  }
  return cliente;
}

// git no motor sem pergunta de credencial nem espera sem fim: quem roda pode não ter terminal.
const gitDoMotor = (executar) => (args, { cwd }) => {
  const r = executar("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, encoding: "utf8", timeout: TETO_GIT_MS, windowsHide: true });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};

// O código já puxado vira o que roda: dependências, runtime, migrações e reinício. `completa` é false na rodada que não
// puxou nada; aí só um runtime trocado pede reinício.
async function aplicarVersao(ws, { motor, completa, npm, runtime, abrirDoWorkspace, reiniciar, ambiente, log }) {
  if (completa) {
    const r = npm(["ci"]);
    // Sem o node_modules este script nem abre: o conserto tem de ser o npm ci à mão.
    if (r.status !== 0) throw new Error(`npm ci falhou (${ultimaLinha(r)}); rode npm ci na pasta ${motor}`);
    log("npm ci: ok");
  }
  const feito = runtime();
  log(`OpenClaw ${versaoFixa(motor)}: ${feito === "instalado" ? `instalado em ${pastaDoRuntime(motor)}` : "em dia"}`);
  if (completa) {
    try { await abrirDoWorkspace(ws).migrar(); } catch (e) { throw e.status === 503 ? new Error(`o banco não respondeu; ${ABRA_O_DOCKER}`) : e; }
    log("banco: migrado");
  }
  if (!completa && feito !== "instalado") return;

  const servicos = ["gateway", "painel"];
  let falharam;
  let causa = "";
  try {
    const feitos = await reiniciar(servicos, { raiz: ws, ambiente: ambienteDaInstalacao(ws, { motor, ambiente }) });
    falharam = feitos.filter((f) => !f.subiu).map((f) => f.nome);
  } catch (e) {
    falharam = servicos;
    causa = `. ${e.message}`;
  }
  if (falharam.length) {
    throw Object.assign(new Error(`o motor está atualizado, mas não reiniciou: ${falharam.join(", ")}. Rode: node ops/operacao/servico.mjs reiniciar ${falharam.join(" ")}${causa}`), { soReiniciar: true });
  }
  log("serviços: gateway e painel reiniciados");
}

// Leva o motor à tag `estavel` e aplica a versão nova. Devolve um código de SAIDA e nunca lança.
export async function atualizar(dep = {}) {
  const { motor = raizDoMotor(), executar = spawnSync, ambiente = process.env, agora = Date.now(), log = console.log, erro = console.error } = dep;
  const {
    git = gitDoMotor(executar),
    npm = (args) => rodarNpm(args, { cwd: motor, executar }),
    runtime = () => instalarRuntime({ motor, executar }),
    banco: abrirDoWorkspace = (alvo) => bancoDoWorkspace(alvo, { motor, executar, ambiente }),
    reiniciar = reiniciarServicos,
  } = dep;
  const instalacao = lerInstalacao({ motor });
  if (!instalacao) {
    erro(SEM_INSTALACAO);
    return SAIDA.erro;
  }
  const ws = resolve(instalacao.workspace);
  const limpar = mascaraDe(ws);
  let completa = false;
  try {
    clienteDaInstalacao(ws);
    const resultado = puxarMotor({ git: (args) => git(args, { cwd: motor }), gitDir: join(motor, ".git"), canal: "estavel", agora });
    if (resultado !== "puxou" && resultado !== "em-dia") {
      erro(`não atualizei: ${resultado}`);
      return SAIDA.erro;
    }
    log(resultado === "puxou" ? "motor: atualizado para a versão estável" : "motor: já está na versão estável");
    // Com a tag já puxada por uma rodada que parou no meio, o git diz em-dia, mas o resto ainda falta.
    completa = resultado === "puxou" || instalacao.atualizando === true;
    if (completa) anotarInstalacao(motor, { atualizando: true });
    await aplicarVersao(ws, { motor, completa, npm, runtime, abrirDoWorkspace, reiniciar, ambiente, log });
    if (completa) anotarInstalacao(motor, { atualizando: undefined });
    return SAIDA.ok;
  } catch (e) {
    const parou = completa && !e.soReiniciar;
    erro(limpar(parou ? `o código novo já está no motor, mas a atualização parou: ${e.message}. Depois rode node ops/operacao/instalar.mjs --atualizar de novo` : e.message));
    return SAIDA.erro;
  }
}

const caminhoReal = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
const dobrarCaixa = (p) => (process.platform === "linux" ? p : p.toLowerCase());

// `filho` é `pai` ou está dentro dele, pelo caminho real.
function contem(pai, filho) {
  const rel = relative(dobrarCaixa(caminhoReal(pai)), dobrarCaixa(caminhoReal(filho)));
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

// Pasta que é link (ou junção): apagar tiraria só o link e deixaria os dados, ou iria parar em pasta que não é daqui.
function recusarLink(pasta) {
  if (lstatSync(pasta, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`não apago ${pasta}: é um link; tire o link e rode de novo`);
}

// Lança se apagar o workspace levaria mais do que ele.
export function exigirApagavel(ws, { motor, casa }) {
  if (!isAbsolute(ws)) throw new Error(`não apago ${ws}: o caminho não é absoluto`);
  recusarLink(resolve(ws));
  const real = caminhoReal(ws);
  if (parse(real).root === real || contem(real, motor) || contem(real, casa)) {
    throw new Error(`não apago ${ws}: é o motor, a sua pasta pessoal, a raiz do disco ou uma pasta que contém um deles; apague à mão o que for do brain`);
  }
}

// ~/.openclaw-<perfil>. Nunca outra pasta, seja qual for o texto do perfil.
export function pastaDoPerfil(casa, perfil) {
  const nome = `.openclaw-${perfil}`;
  const pasta = join(resolve(casa), nome);
  if (dirname(pasta) !== resolve(casa) || basename(pasta) !== nome) throw new Error(`perfil inválido: ${perfil}`);
  return pasta;
}

// Dois clones do motor criam workspaces com os mesmos nomes (vêm do modelo). O gateway.sh grava no perfil o caminho do
// plugin do motor que o usa: se é o de outro clone que ainda existe, o perfil, os serviços e o banco são dele.
function exigirPerfilDesteMotor(pasta, motor) {
  const FIM = "/ops/agente/plugin";
  const caminhos = lerJson(join(pasta, "openclaw.json"))?.plugins?.load?.paths;
  const donos = (Array.isArray(caminhos) ? caminhos : []).filter((p) => typeof p === "string" && p.endsWith(FIM)).map((p) => p.slice(0, -FIM.length)).filter((p) => existsSync(p));
  if (donos.length && !donos.some((p) => dobrarCaixa(caminhoReal(p)) === dobrarCaixa(caminhoReal(motor)))) {
    throw new Error(`${pasta} é da instalação do motor ${donos[0]}, com os mesmos nomes de serviço e de banco: não mexi em nada. Desinstale por lá`);
  }
}

// Apaga a pasta inteira. O `rm` olha cada entrada com lstat: de link e de junção sai só o link. Insiste porque o processo que
// acabou de morrer e o antivírus seguram arquivo por um instante.
const apagarPasta = (pasta) => rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });

// Tira os serviços e confere que saíram. No Windows o /End deixa vivo o gateway, que segura ~/.openclaw-<perfil>: as
// árvores morrem antes, e de novo depois, porque o agendador pode ter religado uma no meio.
async function tirarServicos(ws, { motor, casa, plataforma, ambiente, prefixo, parar, remover, estado, dormir }) {
  const limpo = ambienteDaInstalacao(ws, { motor, ambiente });
  const matar = () => { if (plataforma === "win32") parar(CONJUNTO_LOCAL, { raiz: ws, ambiente: limpo }); };
  matar();
  remover({ raiz: ws, casa });
  matar();
  for (let tentativa = 1; ; tentativa++) {
    const ficaram = estado({ raiz: ws }).filter((s) => s.instalada).map((s) => s.rotulo ?? prefixo + s.nome);
    if (!ficaram.length) return;
    if (tentativa === 10) throw new Error(`não removi ${ficaram.join(", ")}`);
    await dormir(1_000); // o launchd ainda lista por uns segundos o que já saiu
  }
}

// null se a pessoa digitou `apagar`; senão a frase do motivo.
async function semConfirmacao(ler, comando) {
  try {
    return (await ler("Para apagar, digite apagar: ")) === "apagar" ? null : "não digitou apagar: nada foi apagado";
  } catch (e) {
    if (e.codigo === "SEM_TERMINAL") return `sem terminal: rode \`${comando}\` no seu terminal; nada foi apagado`;
    if (e.codigo === "CANCELADO") return "cancelado: nada foi apagado";
    throw e;
  }
}

// Tira os serviços e o perfil do OpenClaw e para o banco. Com `apagarDados`, e só depois de a pessoa confirmar, apaga também
// o volume, o workspace e o instalacao.json. Para no primeiro passo que falha, diz o que já saiu e rodar de novo termina.
// Devolve um código de SAIDA e nunca lança.
export async function desinstalar({ apagarDados = false } = {}, dep = {}) {
  const { motor = raizDoMotor(), casa = homedir(), plataforma = process.platform, ambiente = process.env, executar = spawnSync, ler = lerEscondido, dormir = dormirDeVerdade, log = console.log, erro = console.error } = dep;
  const {
    parar = pararServicos, remover = removerServicos, estado = estadoDosServicos, apagar = apagarPasta,
    banco: abrirDoWorkspace = (alvo) => bancoDoWorkspace(alvo, { motor, executar, ambiente }),
  } = dep;
  const instalacao = lerInstalacao({ motor });
  if (!instalacao) {
    erro(SEM_INSTALACAO);
    return SAIDA.erro;
  }
  const ws = instalacao.workspace;
  const arquivo = arquivoDaInstalacao(motor);
  const limpar = mascaraDe(ws);
  const base = "node ops/operacao/instalar.mjs --desinstalar";
  const comando = apagarDados ? `${base} --apagar-dados` : base;
  // Uma rodada anterior já tirou tudo e parou apagando o workspace, talvez já sem o cliente.json e o .env.
  const soFaltaApagar = instalacao.apagando === true;
  if (soFaltaApagar && !apagarDados) {
    erro(`falta só apagar ${ws}: rode ${base} --apagar-dados`);
    return SAIDA.erro;
  }

  const feitos = [];
  const fiz = (frase) => { feitos.push(frase); log(frase); };
  const apagarInteira = async (pasta) => {
    try { await apagar(pasta); } catch (e) { throw new Error(`não apaguei ${pasta} por inteiro (${e.message}); feche o que estiver usando a pasta`); }
  };
  let comecou = false;
  try {
    const cliente = soFaltaApagar ? null : clienteDaInstalacao(ws);
    const volume = cliente && `${cliente.projetoBanco}_dados`;
    const perfil = cliente?.perfil ? pastaDoPerfil(casa, cliente.perfil) : null;
    if (perfil) {
      recusarLink(perfil);
      exigirPerfilDesteMotor(perfil, motor);
    }
    if (apagarDados) {
      exigirApagavel(ws, { motor, casa });
      for (const some of [ws, volume && `volume ${volume}`, arquivo, perfil]) if (some) log(`vai sumir: ${some}`);
      const recusa = await semConfirmacao(ler, comando);
      if (recusa) {
        erro(recusa);
        return SAIDA.erro;
      }
    }

    comecou = true;
    if (!soFaltaApagar) {
      await tirarServicos(ws, { motor, casa, plataforma, ambiente, prefixo: cliente.prefixoUnits, parar, remover, estado, dormir });
      fiz("serviços: removidos");

      if (!perfil) log("sem perfil no cliente.json: não apaguei nada do OpenClaw");
      else if (!existsSync(perfil)) log(`OpenClaw: ${perfil} já não existia`);
      else {
        await apagarInteira(perfil);
        fiz(`OpenClaw: apaguei ${perfil}`);
      }

      abrirDoWorkspace(ws).parar({ apagarVolume: apagarDados });
      fiz(apagarDados ? `banco: apaguei o volume ${volume}` : "banco: parado");
    }
    if (!apagarDados) {
      log(`ficaram: ${ws}, volume ${volume} e ${arquivo}; para apagar também: ${base} --apagar-dados`);
      return SAIDA.ok;
    }

    anotarInstalacao(motor, { apagando: true });
    await apagarInteira(ws);
    fiz(`workspace: apaguei ${ws}`);
    rmSync(arquivo, { force: true });
    log("pronto: desinstalado");
    return SAIDA.ok;
  } catch (e) {
    if (!comecou) {
      erro(limpar(e.message));
      return SAIDA.erro;
    }
    erro(`não terminei: ${limpar(e.message)}`);
    if (feitos.length) erro(`já feito: ${feitos.join("; ")}`);
    else if (!soFaltaApagar) erro("nenhum dado foi apagado");
    erro(`resolva isso e rode ${comando} de novo: ele continua de onde parou`);
    return SAIDA.erro;
  }
}

// ---- linha de comando ----

const USO = `uso: node ops/operacao/instalar.mjs [--workspace <pasta>] [--dono <nome>]
     node ops/operacao/instalar.mjs senha
     node ops/operacao/instalar.mjs --atualizar
     node ops/operacao/instalar.mjs --desinstalar [--apagar-dados]`;

// O que a linha de comando pediu: { acao, ...opcoes }, ou null se não é nenhuma das formas do USO.
function lerArgumentos(argv) {
  let lido;
  try {
    lido = parseArgs({
      args: argv, allowPositionals: true,
      options: { workspace: { type: "string" }, dono: { type: "string" }, atualizar: { type: "boolean" }, desinstalar: { type: "boolean" }, "apagar-dados": { type: "boolean" } },
    });
  } catch {
    return null;
  }
  const { values, positionals } = lido;
  const forma = [...positionals, ...Object.keys(values).sort().map((nome) => `--${nome}`)].join(" ");
  if (forma === "senha") return { acao: "senha" };
  if (forma === "--atualizar") return { acao: "atualizar" };
  if (["--desinstalar", "--apagar-dados --desinstalar"].includes(forma)) return { acao: "desinstalar", apagarDados: values["apagar-dados"] === true };
  if (!["", "--workspace", "--dono", "--dono --workspace"].includes(forma)) return null;
  // Valor vazio é variável de shell que não existia; "" viraria a pasta atual.
  if ([values.workspace, values.dono].some((v) => v !== undefined && !v.trim())) return null;
  return { acao: "instalar", workspace: values.workspace, dono: values.dono };
}

async function senhaPeloTerminal(dep) {
  const { erro = console.error } = dep;
  try {
    await definirSenhaDaInstalacao(dep);
    return SAIDA.ok;
  } catch (e) {
    if (e.codigo === "SEM_TERMINAL") {
      erro("sem terminal: rode `node ops/operacao/instalar.mjs senha` no seu terminal; a senha é pedida sem eco");
      return SAIDA_SEM_TERMINAL;
    }
    erro(e.message);
    return e.codigo === "CANCELADO" ? SAIDA_CANCELADO : SAIDA.erro;
  }
}

export async function principal(argv, dep = {}) {
  const { erro = console.error } = dep;
  const pedido = lerArgumentos(argv);
  if (pedido?.acao === "instalar") return instalar(pedido, dep);
  if (pedido?.acao === "senha") return senhaPeloTerminal(dep);
  if (pedido?.acao === "atualizar") return atualizar(dep);
  if (pedido?.acao === "desinstalar") return desinstalar(pedido, dep);
  erro(USO);
  return SAIDA.uso;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await principal(process.argv.slice(2));
