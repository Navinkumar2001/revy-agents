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
// Saída: os códigos de SAIDA (--atualizar e --desinstalar só usam 0 e 1); no `senha` e no --desinstalar --apagar-dados,
// 2 também é "sem terminal" e 130 é Ctrl-C (a mensagem diz qual).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CONECTE_UM_MODELO, lerModelo, modeloDoConectado, provedoresConectados, salvarModelo } from "../agente/modelo.mjs";
import { comNaFrenteDoPath } from "../comum/ambiente-local.mjs";
import { arquivoModelo } from "../comum/caminhos.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { mascarar, segredosDoEnv, segredosDoProcesso } from "../comum/mascara.mjs";
import { lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { SAIDA_CANCELADO, SAIDA_SEM_TERMINAL } from "../comum/terminal.mjs";
import { lerSenhas, pedirSenhaNova } from "../pessoas/senha.mjs";
import { MAX_SAIDA, SAIDA, SEM_INSTALACAO, ambienteDaInstalacao, ateDarCerto, bancoDoWorkspace, dormirDeVerdade } from "./instalar-comum.mjs";
import { donoDoBancoNoDocker, exigirBancoDaqui, exigirNomesDaqui, exigirNomesGravados, mesmaPasta, recusaDaPasta, USE_OUTROS_NOMES } from "./instalar-donos.mjs";
import { atualizar, desinstalar } from "./instalar-manutencao.mjs";
import { idiomaDoInstalador, terminalNoIdioma } from "./instalar-idioma.mjs";
import { conferirRequisitos } from "./instalar-requisitos.mjs";
import { descreverRuntime, instalarRuntime, pastaDoRuntime, runtimeEmDia, versaoFixa } from "./instalar-runtime.mjs";
import {
  FaltaIdentidade, MODELO_WORKSPACE, anotarPastaDeAntes, copiarModelo, donoDaInstalacao, exigirMesmoWorkspace, garantirGit, gravarInstalacao, identidadeDoGit, prepararEnv, primeiroCommit, registrarDono,
} from "./instalar-workspace.mjs";
import { CONJUNTO_LOCAL, acharBash, instalar as instalarServicos, registros as registrosDosServicos } from "./servico.mjs";

export { SAIDA, bancoDoWorkspace };
export const FALTA_SENHA = "falta a senha: rode `node ops/operacao/instalar.mjs senha` no seu terminal e depois rode o instalar de novo";

const LINHAS_DO_ERRO = 20;
const TETO_CONFIG_MS = 180_000;

// `valor` dentro do prazo, ou false se ele falhar ou não chegar.
async function noPrazo(valor, ms) {
  let relogio;
  const acabou = new Promise((ok) => { relogio = setTimeout(ok, ms, false); });
  try { return await Promise.race([valor.catch(() => false), acabou]); } finally { clearTimeout(relogio); }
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
async function prepararWorkspace(ws, { motor, modelo, git, terminal, perguntar, livre, dono, log }) {
  anotarPastaDeAntes(motor, ws);
  copiarModelo(ws, { modelo });
  garantirGit(ws, { git });
  log(`workspace: ${ws}`);
  const identidade = await identidadeDoGit(ws, { git, terminal, perguntar });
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
  const { motor = raizDoMotor(), modelo, casa = homedir(), git, terminal = process.stdin.isTTY, perguntar, executar = spawnSync, livre, log = console.log, erro = console.error } = dep;
  const {
    requisitos = () => conferirRequisitos({ executar }),
    runtime = (opcoes) => instalarRuntime({ motor, executar, ...opcoes }),
    banco: abrirDoWorkspace = (alvo) => bancoDoWorkspace(alvo, { motor, executar }),
    validarConfig = (alvo) => validarConfigDoGateway(alvo, { motor, executar }),
    servicos = instalarServicos,
    registros = registrosDosServicos,
    donoDoBanco = (projeto) => donoDoBancoNoDocker(projeto, { executar }),
    esperar = esperarSaude,
  } = dep;
  const ws = resolve(workspace ?? lerInstalacao({ motor })?.workspace ?? join(casa, "brain"));
  const limpar = (texto) => mascarar(texto, [...segredosDoEnv(join(ws, ".env")), ...segredosDoProcesso()]);
  try {
    // Antes de tudo, para não deixar uma pasta pela metade. Workspace novo ganha os nomes do modelo.
    exigirMesmoWorkspace(motor, ws);
    const recusa = recusaDaPasta(motor, ws, { casa });
    if (recusa) {
      erro(recusa);
      return SAIDA.uso;
    }
    const nomesDe = existsSync(join(ws, "config", "cliente.json")) ? ws : (modelo ?? MODELO_WORKSPACE);
    // Trocar de nome só depois de desinstalar, e o do banco nem assim: o volume com os dados tem o nome de antes.
    const instalacao = lerInstalacao({ motor });
    exigirNomesGravados(instalacao, nomesDe, { ws, campos: instalacao?.desinstalado ? ["local", "projetoBanco"] : undefined, depois: "rode de novo; para trocar de nome, depois disso rode node ops/operacao/instalar.mjs --desinstalar" });
    if (nomesDe === ws && lerCliente(ws).local !== true) {
      throw new Error(`${join(ws, "config", "cliente.json")} não tem "local": true, e este instalador só faz instalação local. Não mexi em nada. ${USE_OUTROS_NOMES}`);
    }
    const jaRegistrados = exigirNomesDaqui(nomesDe, { motor, ws, casa, registros, instalando: true });

    const { faltas, avisos } = requisitos();
    if (faltas.length) {
      for (const { item, como } of faltas) erro(`falta ${item}: ${como}`);
      return SAIDA.faltaRequisito;
    }
    log("requisitos: ok");
    for (const aviso of avisos) log(`aviso: ${aviso}`);
    exigirBancoDaqui(nomesDe, { motor, ws, donoDoBanco, instalando: true }); // precisa do Docker, conferido acima

    // Com uma atualização cortada no meio, o runtime e o node_modules podem estar pela metade: quem sabe terminar é ela.
    const inacabada = instalacao?.atualizando === true;
    if (!inacabada) {
      // No Windows arquivo em uso não é substituído, e nos outros o gateway ficaria com metade da versão nova.
      if (jaRegistrados.some((r) => r.motor && mesmaPasta(r.motor, motor)) && !runtimeEmDia(motor)) {
        const qual = descreverRuntime(motor);
        erro(`o OpenClaw deste motor está ${qual === "ausente" ? qual : `na versão ${qual}`}, e o certo é ${versaoFixa(motor)}; os serviços estão registrados e podem estar usando a pasta. Não troquei nada: rode node ops/operacao/instalar.mjs --atualizar, que faz a troca e reinicia os serviços`);
        return SAIDA.erro;
      }
      const feito = runtime();
      log(`OpenClaw ${versaoFixa(motor)}: ${feito === "instalado" ? `instalado em ${pastaDoRuntime(motor)}` : "em dia"}`);
    }

    const { dono: slug, portas } = await prepararWorkspace(ws, { motor, modelo, git, terminal, perguntar, livre, dono, log });

    const banco = abrirDoWorkspace(ws);
    if (inacabada) {
      log("a atualização de antes parou no meio: termino ela primeiro");
      const migrar = async () => { await banco.subir(); await banco.migrar(); }; // o banco pode estar parado
      const codigo = await atualizar({ ...dep, peloInstalar: true, banco: () => ({ migrar }) });
      if (codigo !== SAIDA.ok) return codigo;
    }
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // Só na linha de comando a saída muda de idioma.
  const argv = process.argv.slice(2), ws = lerArgumentos(argv)?.workspace ?? lerInstalacao()?.workspace ?? join(homedir(), "brain");
  process.exitCode = await principal(argv, terminalNoIdioma(idiomaDoInstalador(resolve(ws))));
}
