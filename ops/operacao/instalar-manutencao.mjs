// --atualizar e --desinstalar da instalação local. A linha de comando é a do instalar.mjs.
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, parse, resolve } from "node:path";
import { containerDoBanco, lerCliente } from "../comum/cliente.mjs";
import { mascarar, segredosDoEnv, segredosDoProcesso } from "../comum/mascara.mjs";
import { arquivoDaInstalacao, lerInstalacao, raizDoMotor } from "../comum/raizes.mjs";
import { SAIDA_CANCELADO, SAIDA_SEM_TERMINAL, lerEscondido } from "../comum/terminal.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { pastaDoServico as pastaDoWhatsapp } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { puxarMotor } from "./deploy.mjs";
import { ABRA_O_DOCKER, SAIDA, SEM_INSTALACAO, ambienteDaInstalacao, bancoDoWorkspace, dormirDeVerdade, ultimaLinha } from "./instalar-comum.mjs";
import {
  apagarBancoNaMao, caminhoReal, contem, donoDoBancoNoDocker, donoDoPerfil, exigirBancoDaqui, exigirNomesDaqui, exigirNomesGravados, exigirPastasSeparadas, foraDeAlcance, pastaDoPerfil,
  situacaoDoBanco, temNomesGravados,
} from "./instalar-donos.mjs";
import { instalarRuntime, pastaDoRuntime, rodarNpm, runtimeEmDia, versaoFixa } from "./instalar-runtime.mjs";
import { nomesEscritos } from "./instalar-workspace.mjs";
import {
  CONJUNTO_LOCAL, dentroDeServico, estado as estadoDosServicos, parar as pararServicos, pausar as pausarServicos, registros as registrosDosServicos,
  reiniciar as reiniciarServicos, remover as removerServicos, retomar as retomarServicos, tirarTravaDoGit,
} from "./servico.mjs";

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

// Lança se a pasta do workspace não está onde foi instalada.
function exigirWorkspace(ws) {
  if (foraDeAlcance(ws)) throw new Error(`o workspace ${ws} está num disco que não responde: não mexi em nada. Ligue o disco e rode de novo`);
  if (!existsSync(ws)) {
    throw new Error(`o workspace ${ws} não está mais lá: não mexi em nada. Se você mudou a pasta de lugar, ponha de volta ali e rode de novo; se ela foi apagada de vez, rode node ops/operacao/instalar.mjs, que diz como seguir`);
  }
}

// O cliente.json desta instalação, com os nomes de serviço e de banco escritos nele e iguais aos anotados ao instalar.
function clienteDaInstalacao(instalacao) {
  const ws = resolve(instalacao.workspace);
  exigirWorkspace(ws);
  const cliente = lerCliente(ws);
  const nomes = nomesEscritos(ws);
  // Nomes que mudaram, "local" inclusive, são ditos campo a campo; o arquivo que sumiu ou não se lê cai na frase de baixo.
  if (lerJson(join(ws, "config", "cliente.json"))) exigirNomesGravados(instalacao, ws, { ws });
  if (cliente.local !== true || ["prefixoUnits", "rotuloMac", "projetoBanco"].some((campo) => nomes[campo] === undefined)) {
    throw new Error(`config/cliente.json de ${ws} falta ou não diz quais são os serviços e o banco desta instalação: não mexi em nada. Conserte o arquivo; se ele sumiu, rode node ops/operacao/instalar.mjs, que o recria`);
  }
  return cliente;
}

// git no motor sem pergunta de credencial nem espera sem fim: quem roda pode não ter terminal.
const gitDoMotor = (executar) => (args, { cwd }) => {
  const r = executar("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, encoding: "utf8", timeout: TETO_GIT_MS, windowsHide: true });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};

// Parar os serviços de dentro de um deles (o chat do painel, um comando do agente) derrubaria este processo no meio.
function exigirDeFora(ws, dentroDe) {
  const servico = dentroDe({ raiz: ws });
  if (servico) throw new Error(`este comando para os serviços e está rodando de dentro de um deles (${servico}): cairia junto, no meio. Não mexi em nada. Rode num terminal seu`);
}

// Depois de parar os serviços: um deles pode ter caído no meio de um commit.
function destravarGit(ws, { tirarTrava, log }) {
  if (tirarTrava({ raiz: ws })) log(`git do workspace: tirei a trava que um serviço deixou ao parar (${join(ws, ".git", "index.lock")})`);
}

// O código já puxado vira o que roda: dependências, runtime e migrações. `completa` é false quando só o runtime pode estar
// velho; `forcar` refaz o runtime sem confiar no que uma rodada cortada deixou.
async function trocarVersao(ws, { motor, completa, forcar, npm, runtime, abrirDoWorkspace, log }) {
  if (completa) {
    const r = npm(["ci"]);
    if (r.status !== 0) throw new Error(`npm ci falhou (${ultimaLinha(r)}), e sem ele o gateway e o painel podem não abrir`);
    log("npm ci: ok");
  }
  const feito = runtime({ forcar });
  log(`OpenClaw ${versaoFixa(motor)}: ${feito === "instalado" ? `instalado em ${pastaDoRuntime(motor)}` : "em dia"}`);
  if (!completa) return;
  try { await abrirDoWorkspace(ws).migrar(); } catch (e) { throw e.status === 503 ? new Error(`o banco não respondeu; ${ABRA_O_DOCKER}`) : e; }
  log("banco: migrado");
}

// Reinicia o gateway e o painel e, com `parados`, antes liga as tarefas que o pausar desligou. Devolve null se tudo voltou,
// senão { nomes, comando, causa } do que não voltou. Nunca lança.
async function voltarServicos(ws, { parados, retomar, reiniciar, ambiente }) {
  const servicos = ["gateway", "painel"];
  let desligadas = [];
  let caidos = servicos;
  let causa = "";
  try {
    if (parados) desligadas = retomar({ raiz: ws });
    caidos = (await reiniciar(servicos, { raiz: ws, ambiente })).filter((f) => !f.subiu).map((f) => f.nome);
  } catch (e) {
    causa = `. ${e.message}`;
  }
  const nomes = [...new Set([...desligadas, ...caidos])];
  if (!nomes.length) return null;
  // Tarefa desligada o reiniciar não liga; registrar de novo, sim.
  return desligadas.length ? { nomes, comando: "instalar", verbo: "religou", causa } : { nomes, comando: `reiniciar ${nomes.join(" ")}`, verbo: "reiniciou", causa };
}

const DESINSTALADA = "esta instalação foi desinstalada (--desinstalar), então não atualizei nada. O próximo passo é instalar de novo: rode node ops/operacao/instalar.mjs";

const SEM_SERVICOS = "serviços: nenhum registrado, então nada foi parado nem religado. Para terminar a instalação e registrá-los, rode node ops/operacao/instalar.mjs";

const naoVoltou = ({ nomes, comando, verbo, causa }) => `não ${verbo}: ${nomes.join(", ")}. Rode: node ops/operacao/servico.mjs ${comando}${causa}`;

// Leva o motor à tag `estavel` e aplica a versão nova. No Windows os serviços param antes da troca, porque arquivo em uso
// não é substituído, e voltam no fim, dê certo ou não. Com `peloInstalar`, é o instalar terminando uma rodada cortada, que pode
// ainda não ter serviço nenhum. Devolve um código de SAIDA e nunca lança.
export async function atualizar(dep = {}) {
  const {
    motor = raizDoMotor(), casa = homedir(), plataforma = process.platform, executar = spawnSync, ambiente = process.env, agora = Date.now(), log = console.log, erro = console.error,
    peloInstalar = false,
  } = dep;
  const {
    git = gitDoMotor(executar),
    npm = (args) => rodarNpm(args, { cwd: motor, executar }),
    runtime = (opcoes) => instalarRuntime({ motor, executar, ...opcoes }),
    banco: abrirDoWorkspace = (alvo) => bancoDoWorkspace(alvo, { motor, executar, ambiente }),
    reiniciar = reiniciarServicos, pausar = pausarServicos, retomar = retomarServicos, registros = registrosDosServicos, dentroDe = dentroDeServico, tirarTrava = tirarTravaDoGit,
  } = dep;
  const instalacao = lerInstalacao({ motor });
  if (!instalacao) {
    erro(SEM_INSTALACAO);
    return SAIDA.erro;
  }
  // Depois do --desinstalar o banco está parado e não há serviço: a migração falharia com um conselho errado. Quem tira a
  // marca é o instalar, que reescreve o instalacao.json.
  if (instalacao.desinstalado === true && !peloInstalar) {
    erro(DESINSTALADA);
    return SAIDA.erro;
  }
  const ws = resolve(instalacao.workspace);
  const limpar = mascaraDe(ws);
  const falhar = (frase) => {
    erro(limpar(frase));
    return SAIDA.erro;
  };
  try {
    clienteDaInstalacao(instalacao);
    const registrados = exigirNomesDaqui(ws, { motor, ws, casa, registros });
    const temServicos = registrados.length > 0;
    // Sem serviço (instalação que não terminou, ou depois do --desinstalar) a troca vale igual: só não há o que parar e religar.
    const semServicos = () => { if (!temServicos && !peloInstalar) log(SEM_SERVICOS); };
    exigirDeFora(ws, dentroDe);
    const limpo = ambienteDaInstalacao(ws, { motor, ambiente });
    const parar = plataforma === "win32" && temServicos;
    const voltar = async () => temServicos ? voltarServicos(ws, { parados: parar, retomar, reiniciar, ambiente: limpo }) : null;
    // Uma rodada anterior parou no meio: a tag pode já estar puxada com o resto por fazer, e as tarefas, desligadas. A marca
    // entra antes do git, para o corte logo depois de puxar não passar por "em dia"; se nada mudou, sai.
    const inacabada = instalacao.atualizando === true;
    anotarInstalacao(motor, { atualizando: true });
    const desmarcar = () => anotarInstalacao(motor, { atualizando: undefined });

    const resultado = puxarMotor({ git: (args) => git(args, { cwd: motor }), gitDir: join(motor, ".git"), canal: "estavel", agora });
    if (resultado !== "puxou" && resultado !== "em-dia") {
      if (!inacabada) desmarcar();
      if (!inacabada || !parar) return falhar(`não atualizei: ${resultado}`);
      const falta = await voltar();
      return falhar(`não atualizei: ${resultado}. ${falta ? `E ${naoVoltou(falta)}` : "Os serviços foram religados"}`);
    }
    log(resultado === "puxou" ? "motor: atualizado para a versão estável" : "motor: já está na versão estável");
    const completa = resultado === "puxou" || inacabada;
    const haTroca = completa || !runtimeEmDia(motor);
    const trocar = () => trocarVersao(ws, { motor, completa, forcar: inacabada, npm, runtime, abrirDoWorkspace, log });
    if (!haTroca) {
      await trocar();
      desmarcar();
      semServicos();
      return SAIDA.ok;
    }

    log(`se esta janela fechar antes do fim, rode node ops/operacao/instalar.mjs --atualizar de novo: ele termina a troca${temServicos ? " e liga os serviços" : ""}`);
    // Ctrl-C derruba o npm, mas não este processo, que ainda precisa religar os serviços.
    const segurar = () => {};
    process.on("SIGINT", segurar);
    let falha = null;
    let falta = null;
    try {
      try {
        if (parar) {
          pausar({ raiz: ws, ambiente: limpo });
          log("serviços: parados durante a troca");
          destravarGit(ws, { tirarTrava, log });
        }
        await trocar();
      } catch (e) {
        falha = e;
      }
      if (!falha || parar) falta = await voltar();
    } finally {
      process.off("SIGINT", segurar);
    }
    if (falha) {
      const onde = completa ? "o código novo já está no motor, mas a atualização parou" : "a atualização parou";
      const servicos = !parar ? "" : falta ? ` E ${naoVoltou(falta)}.` : " Os serviços foram religados.";
      return falhar(`${onde}: ${falha.message}.${servicos} Depois rode node ops/operacao/instalar.mjs --atualizar de novo`);
    }
    if (falta) return falhar(`o motor está atualizado, mas ${naoVoltou(falta)}`);
    if (temServicos) log("serviços: gateway e painel reiniciados");
    semServicos();
    for (const { rotulo, arquivo } of registrados) if (arquivo) log(`aviso: o arquivo do serviço ${rotulo}, ${arquivo}, está estragado; para refazer, rode node ops/operacao/servico.mjs instalar`);
    desmarcar();
    return SAIDA.ok;
  } catch (e) {
    return falhar(e.message);
  }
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

// null se a pessoa digitou `apagar`; senão a frase do motivo e o código de saída: 2 sem terminal, 130 no Ctrl-C, 1 no resto.
async function semConfirmacao(ler, comando) {
  try {
    return (await ler("Para apagar, digite apagar: ")) === "apagar" ? null : { frase: "não digitou apagar: nada foi apagado", codigo: SAIDA.erro };
  } catch (e) {
    if (e.codigo === "SEM_TERMINAL") return { frase: `sem terminal: rode \`${comando}\` no seu terminal; nada foi apagado`, codigo: SAIDA_SEM_TERMINAL };
    if (e.codigo === "CANCELADO") return { frase: "cancelado: nada foi apagado", codigo: SAIDA_CANCELADO };
    throw e;
  }
}

// Tira os serviços e o perfil do OpenClaw e para o banco. Com `apagarDados`, e só depois de a pessoa confirmar, apaga também
// o volume, o workspace e o instalacao.json. A pasta do perfil e o volume só saem se for provado que são daqui; sem isso
// ficam, a mensagem diz onde, e o resto segue. Para no primeiro passo que falha, diz o que já saiu e rodar de novo termina.
// Devolve um código de SAIDA e nunca lança.
export async function desinstalar({ apagarDados = false } = {}, dep = {}) {
  const { motor = raizDoMotor(), casa = homedir(), plataforma = process.platform, ambiente = process.env, executar = spawnSync, ler = lerEscondido, dormir = dormirDeVerdade, log = console.log, erro = console.error } = dep;
  const {
    parar = pararServicos, remover = removerServicos, estado = estadoDosServicos, registros = registrosDosServicos, dentroDe = dentroDeServico, apagar = apagarPasta,
    tirarTrava = tirarTravaDoGit,
    donoDoBanco = (projeto) => donoDoBancoNoDocker(projeto, { executar }),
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
    if (soFaltaApagar && foraDeAlcance(ws)) exigirWorkspace(ws);
    const cliente = soFaltaApagar ? null : clienteDaInstalacao(instalacao);
    const temNomes = temNomesGravados(instalacao);
    const volume = cliente && `${cliente.projetoBanco}_dados`;
    let banco = null;
    const perfil = cliente?.perfil ? pastaDoPerfil(casa, cliente.perfil) : null;
    // A sessão do WhatsApp pessoal mora fora do workspace (fica conectada no celular até alguém tirar): sai com os dados.
    const whatsapp = cliente && apagarDados ? pastaDoWhatsapp(ws, { casa, env: {} }) : null;
    const temWhatsapp = Boolean(whatsapp) && existsSync(whatsapp);
    if (perfil) {
      recusarLink(perfil);
      exigirPastasSeparadas(perfil, { motor, ws });
    }
    if (cliente) {
      exigirNomesDaqui(ws, { motor, ws, casa, registros });
      banco = exigirBancoDaqui(ws, { motor, ws, donoDoBanco });
      exigirDeFora(ws, dentroDe);
    }
    // Uma rodada que parou apagando o perfil já pode ter levado a config que prova de quem ele é.
    const doPerfil = perfil && donoDoPerfil(perfil, { motor });
    const apagaPerfil = Boolean(doPerfil) && temNomes && (doPerfil.dono === "daqui" || (instalacao.apagandoPerfil === true && doPerfil.config === "falta"));
    const bancoDaqui = () => !banco || situacaoDoBanco(banco, { motor, ws }) === "daqui";
    const apagaVolume = () => !banco || (temNomes && bancoDaqui());
    if (apagarDados) {
      exigirApagavel(ws, { motor, casa });
      if (instalacao.jaTinhaConteudo !== false) {
        const motivo = instalacao.jaTinhaConteudo ? "a pasta já tinha outras coisas antes da instalação" : "não está anotado se a pasta tinha outras coisas antes da instalação";
        const banco = cliente ? `; o banco sai com ${apagarBancoNaMao(cliente.projetoBanco)}` : "";
        throw new Error(`não apago ${ws}: ${motivo}. Nada foi apagado. Rode ${base}, sem o --apagar-dados, e depois apague à mão o que for do brain${banco}`);
      }
      for (const some of [ws, volume && apagaVolume() && `volume ${volume}`, arquivo, apagaPerfil && perfil, temWhatsapp && whatsapp]) if (some) log(`vai sumir: ${some}`);
      if (volume && banco?.semResposta) log(`volume ${volume}: o Docker não respondeu; só apago se der para saber que é desta instalação`);
      else if (volume && !apagaVolume()) log(`vai ficar: volume ${volume}`);
      if (doPerfil && !apagaPerfil) log(`vai ficar: ${perfil}`);
      if (lerVariaveis(ws).BACKUP_CHAVE) log("vai sumir: a BACKUP_CHAVE do .env. Os backups ficam, mas sem ela não abrem: guarde a chave antes");
      const recusa = await semConfirmacao(ler, comando);
      if (recusa) {
        erro(recusa.frase);
        return recusa.codigo;
      }
    }

    comecou = true;
    if (!soFaltaApagar) {
      await tirarServicos(ws, { motor, casa, plataforma, ambiente, prefixo: cliente.prefixoUnits, parar, remover, estado, dormir });
      fiz("serviços: removidos");
      if (!apagarDados) destravarGit(ws, { tirarTrava, log });

      if (!perfil) log("sem perfil no cliente.json: não apaguei nada do OpenClaw");
      else if (!doPerfil) log(`OpenClaw: ${perfil} já não existia`);
      else if (!apagaPerfil) log(`OpenClaw: ${perfil} ficou, porque não dá para provar que é desta instalação; se for, apague à mão`);
      else {
        anotarInstalacao(motor, { apagandoPerfil: true });
        await apagarInteira(perfil);
        anotarInstalacao(motor, { apagandoPerfil: undefined });
        fiz(`OpenClaw: apaguei ${perfil}`);
      }

      if (banco?.semResposta) banco = exigirBancoDaqui(ws, { motor, ws, donoDoBanco }); // os serviços levaram um tempo para sair
      if (banco?.semResposta) throw new Error(`${apagarDados ? `o volume ${volume} não foi apagado` : "o banco não foi parado"}: ${banco.semResposta}; ${ABRA_O_DOCKER}`);
      if (apagarDados ? apagaVolume() : bancoDaqui()) {
        abrirDoWorkspace(ws).parar({ apagarVolume: apagarDados });
        fiz(apagarDados ? `banco: apaguei o volume ${volume}` : "banco: parado");
      } else {
        const naMao = apagarDados ? `apague com ${apagarBancoNaMao(cliente.projetoBanco)}` : `pare com docker stop ${containerDoBanco(cliente)}`;
        log(`banco: não mexi no ${cliente.projetoBanco}, porque não dá para provar que é desta instalação; se for, ${naMao}`);
      }
    }
    if (!apagarDados) {
      anotarInstalacao(motor, { desinstalado: true });
      log(`ficaram: ${ws}, volume ${volume} e ${arquivo}; para apagar também: ${base} --apagar-dados`);
      return SAIDA.ok;
    }

    if (temWhatsapp) {
      await apagarInteira(whatsapp);
      fiz(`WhatsApp pessoal: apaguei ${whatsapp}`);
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
