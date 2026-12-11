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
//   node ops/operacao/instalar.mjs --atualizar
//   node ops/operacao/instalar.mjs --desinstalar [--apagar-dados]
//
// Saída: os códigos de SAIDA; no `senha`, 2 também é "sem terminal" e 130 é Ctrl-C (a mensagem diz qual).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CONECTE_UM_MODELO, lerModelo, modeloDoConectado, provedoresConectados, salvarModelo } from "../agente/modelo.mjs";
import { ambienteLocal, comNaFrenteDoPath } from "../comum/ambiente-local.mjs";
import { abrir, comandoDeSubir, migrar, saude, urlDoBanco } from "../comum/banco.mjs";
import { arquivoModelo } from "../comum/caminhos.mjs";
import { containerDoBanco, lerCliente } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { mascarar, segredosDoEnv, segredosDoProcesso } from "../comum/mascara.mjs";
import { ambienteComRaizes, lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { SAIDA_CANCELADO, SAIDA_SEM_TERMINAL } from "../comum/terminal.mjs";
import { lerSenhas, pedirSenhaNova } from "../pessoas/senha.mjs";
import { conferirRequisitos } from "./instalar-requisitos.mjs";
import { instalarRuntime, pastaDoRuntime, versaoFixa } from "./instalar-runtime.mjs";
import {
  FaltaIdentidade, copiarModelo, donoDaInstalacao, exigirMesmoWorkspace, garantirGit, gravarInstalacao, identidadeDoGit, prepararEnv, primeiroCommit, registrarDono,
} from "./instalar-workspace.mjs";
import { CONJUNTO_LOCAL, acharBash, instalar as instalarServicos } from "./servico.mjs";

export const SAIDA = Object.freeze({ ok: 0, erro: 1, uso: 2, faltaRequisito: 10, faltaSenha: 11, configInvalida: 12, semSaude: 13, faltaIdentidade: 14 });
export const FALTA_SENHA = "falta a senha: rode `node ops/operacao/instalar.mjs senha` no seu terminal e depois rode o instalar de novo";

const LINHAS_DO_ERRO = 20;
const MAX_SAIDA = 16 * 1024 * 1024; // o docker baixando a imagem passa do 1 MB padrão, e o spawnSync mataria o processo
const TETO_CONFIG_MS = 180_000;
const TETO_BANCO_MS = 60_000;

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

// O Postgres deste workspace, com a URL só do .env dele. `subir` volta quando o banco responde.
export function bancoDoWorkspace(workspace, { motor = raizDoMotor(), executar = spawnSync, abrirBanco = abrir, dormir = dormirDeVerdade, limiteMs = TETO_BANCO_MS, ambiente = process.env } = {}) {
  const comBanco = async (fazer) => {
    const banco = abrirBanco(urlDoBanco({ raiz: workspace, env: {} }));
    try { return await fazer(banco); } finally { await banco.fechar().catch(() => {}); }
  };
  const responde = () => comBanco(saude);
  return {
    saude: responde,
    migrar: () => comBanco((banco) => migrar(banco)),
    async subir() {
      const cliente = lerCliente(workspace);
      const { args, env } = comandoDeSubir({ workspace, projeto: cliente.projetoBanco });
      const r = executar("docker", args, { cwd: workspace, env: { ...ambienteDaInstalacao(workspace, { motor, ambiente }), ...env }, encoding: "utf8", maxBuffer: MAX_SAIDA, windowsHide: true });
      if (r.status !== 0) {
        const ultima = String(r.stderr ?? "").split(/\r?\n/).filter((l) => l.trim()).pop();
        throw new Error(`o docker não subiu o banco: ${ultima ?? r.error?.code ?? "sem detalhe"}`);
      }
      if (!(await ateDarCerto(responde, { limiteMs, passoMs: 2_000, dormir }))) {
        throw new Error(`o banco não respondeu em ${TETO_BANCO_MS / 1000} s: veja docker logs ${containerDoBanco(cliente)}`);
      }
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
  if (!instalacao) throw new Error("nada instalado neste motor: rode node ops/operacao/instalar.mjs");
  await pedirSenhaNova(instalacao.workspace, instalacao.dono, { ler });
  log(`senha de ${instalacao.dono} gravada; agora rode o instalar de novo`);
}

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
  erro(pedido ? "ainda não" : USO);
  return SAIDA.uso;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await principal(process.argv.slice(2));
