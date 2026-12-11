// --atualizar e --desinstalar da instalação local. A linha de comando é a do instalar.mjs.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { lerCliente } from "../comum/cliente.mjs";
import { mascarar, segredosDoEnv, segredosDoProcesso } from "../comum/mascara.mjs";
import { arquivoDaInstalacao, lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { lerEscondido } from "../comum/terminal.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { puxarMotor } from "./deploy.mjs";
import { ABRA_O_DOCKER, SAIDA, SEM_INSTALACAO, ambienteDaInstalacao, bancoDoWorkspace, dormirDeVerdade, ultimaLinha } from "./instalar-comum.mjs";
import { instalarRuntime, pastaDoRuntime, rodarNpm, versaoFixa } from "./instalar-runtime.mjs";
import { CONJUNTO_LOCAL, estado as estadoDosServicos, parar as pararServicos, reiniciar as reiniciarServicos, remover as removerServicos } from "./servico.mjs";

const TETO_GIT_MS = 120_000;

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
