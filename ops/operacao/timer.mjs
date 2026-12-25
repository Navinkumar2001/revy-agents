#!/usr/bin/env node
// O que roda de tempos em tempos no PC do brain: refaz as cópias dos arquivos de
// entrada de cada perfil (sincronizar), gera de novo a config do gateway quando uma exceção de
// permissão venceu ou mudou (permissoes), copia as conversas do Telegram para o banco
// (historico), limpa a conversa parada há 2 h e compacta a de mais de 150 mil tokens
// (sessoes), expira as propostas sem resposta há 72 h
// (expirar), roda as tarefas que o workspace declara em config/tarefas.json (tarefas),
// commita e empurra o que estiver pendente (git-sync) e roda os crons
// aprovados que ficaram devidos (crons). Nesta ordem, para o commit já levar o
// que os dois primeiros passos mexeram.
//
// Uso:
//   node ops/operacao/timer.mjs [--raiz <dir>] [--parte rapida|lenta]   uma rodada (sem --parte, as duas)
//   node ops/operacao/timer.mjs --a-cada <segundos>  fica rodando (mínimo 30)
//
// Instalar isto como serviço (systemd, launchd ou Scheduled Task) é da instalação,
// não deste arquivo. O alerta sai no stderr, a rodada sai com 2 e, com ALERTA_* no
// ambiente (node --env-file=.env ops/operacao/timer.mjs), vai por email ao dono, uma vez
// por dia por alerta (ops/operacao/alerta.mjs). Timer parado quem percebe é ops/operacao/vigia.mjs.
import { execFile, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { agentesComBot, agentesParaConfig, montarConfig, pessoasComTokenDoTimesheet } from "../agente/config.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { lerCliente, moduloLigado } from "../comum/cliente.mjs";
import { limpar as limparEsteira } from "../esteira/pasta.mjs";
import { lerMcpsDoWorkspace } from "../agente/mcps-workspace.mjs";
import { lerIntegracoesComCatalogo } from "../conexoes/integracoes.mjs";
import { lerModelo } from "../agente/modelo.mjs";
import { liberacoesVencidas } from "../aprovacao/permissoes.mjs";
import { pathToFileURL } from "node:url";
import { alertar } from "./alerta.mjs";
import { backupLocal } from "./backup.mjs";
import { rodarTarefas } from "./tarefas.mjs";
import { abrir, bancoPreguicoso, migrar, urlDoBanco } from "../comum/banco.mjs";
import { estadoDoOpenClaw } from "./consumo.mjs";
import { configDoTelegram, enviarTelegram } from "../canal/telegram.mjs";
import { copiarHistorico as copiarConversas } from "../canal/historico.mjs";
import { alvoDaConversa, alvoDaPessoa, enviarAPessoaNoTelegram, enviarPeloBotDoAgente, telegramMultipessoaLigado } from "../canal/telegram-pessoas.mjs";
import { REVY, idDaEntrada, pessoaDaEntrada } from "../agente/agentes.mjs";
import { cuidarDasSessoes } from "../canal/sessoes.mjs";
import { noIdiomaDe, tx, txFrase } from "../comum/texto.mjs";
import { registrarAviso } from "./avisos.mjs";
import { contaDoZapDaEntrada, enviarWhatsapp, numeroParaEnvio, pessoasComWhatsapp, whatsappAtivo, whatsappLigado } from "../canal/whatsapp.mjs";
import { atualizarIndice } from "../empresa/busca.mjs";
import { acaoDoTitulo, registroNoBanco } from "../aprovacao/aprovacao.mjs";
import { avisarVencidos } from "../aprovacao/retomar-pedido.mjs";
import { varrerTodos } from "../agente/delegacao.mjs";
import { pedidoDeLiberar, perguntaDeLiberar, vinculosNoBanco } from "../aprovacao/rotinas.mjs";
import { avisoDaPropostaPara, criarPush } from "./push.mjs";
import { coletaDevida, devidos, diaDe, guardarColheita, lerFeitos, marcarFeito, primeiroDono, promocaoLigada, promoverMemorias, refletir } from "../empresa/aprendizado.mjs";
import { disparar as dispararSkillsSemanal } from "../skills/skills.mjs";
import { colherTudo, formatar } from "../empresa/colheita.mjs";
import { filaDe, pendentes, proporConfirmacoes, proporLimpeza } from "../empresa/brain.mjs";
import { sinaisNoBanco } from "../empresa/sinais.mjs";
import { expirar, temFila } from "../empresa/brain.mjs";
import { DESTINOS_DE_TOPICO, agenteDaRotina, exigirSemTelefone, lerCrons, marcarLenta, rodarDevidos, validarDestino } from "../aprovacao/crons.mjs";
import { registrarErro } from "../comum/erros.mjs";
import { usoNoBanco } from "./uso.mjs";
import { turnosNoBanco } from "../observabilidade/turnos.mjs";
import { sync } from "../empresa/git-sync.mjs";
import { chamarComposio } from "../conexoes/composio.mjs";
import { rotinasEventoDoTimer } from "../rotinas/rodada.mjs";
import { filaNoBanco } from "../rotinas/fila.mjs";
import { chatDasRotinas } from "../rotinas/no-chat.mjs";
import { criarConversas } from "../empresa/conversas.mjs";
import { criarGitHub } from "../rotinas/github.mjs";
import { enviarAceitos, vigiarAbertos } from "../rotinas/review.mjs";
import { contasDaEmpresa } from "../conexoes/composio-donas.mjs";
import { FONTES, adaptadorDe, contaDaColeta, lerChaves } from "../conexoes/fontes-coleta.mjs";
import { coletarFontes } from "../empresa/coleta-fontes.mjs";
import { coletaFontesLigada } from "../empresa/memoria-projetos.mjs";
import { chamarRevisor } from "../skills/scripts-checagem.mjs";
import { lerPessoas, sincronizar, textoDaResposta } from "../pessoas/pessoa.mjs";
import { raizDoWorkspace, raizDoMotor, ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { pessoasComConta } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { limparDoTimer, manterServico } from "../conexoes/whatsapp-pessoal/manter.mjs";
import { manterServico as manterProspeccao } from "../prospeccao/manter.mjs";
import { olharSuiteNoturna } from "./suite-noturna.mjs";

const INTERVALO_MINIMO_S = 30;
// O gateway.sh é do motor; roda com cwd no workspace e as duas raízes no ambiente.
const GATEWAY = () => scriptDoMotor("ops/agente/gateway.sh", { barra: true });

// Roda o pedido no perfil da pessoa, pelo gateway. Custa dinheiro: os testes injetam um falso.
// Com `agente` (rotina de um agente do dono) a entrada é pessoa--agente; sem ele, a Revy da pessoa.
// Uma rotina pode ler caixa de e-mail, mexer num repo e escrever o resumo: o padrão de 10 min do gateway cortou a de
// recrutamento no fim (15 dez). A rotina ganha 15 min pelo --timeout (que vale só nesta chamada); o processo, 1 min a mais.
// Teto de uma rotina no gateway (pedido do dono, 17 dez 2026: 15 min cortou a Rotina de trabalho; 30 min).
export const TEMPO_DA_ROTINA_S = 1800;
export function perguntarAoGateway(raiz, { executar = spawnSync } = {}) {
  return async (pessoa, pedido, sessao = randomUUID(), agente = REVY) => {
    const r = executar("bash", [GATEWAY(), "agent", "--agent", idDaEntrada(pessoa, agente), "--session-id", sessao, "--message", pedido, "--timeout", String(TEMPO_DA_ROTINA_S), "--json"], { cwd: raiz, env: ambienteComRaizes(raiz), encoding: "utf8", timeout: (TEMPO_DA_ROTINA_S + 60) * 1000, maxBuffer: 16 * 1024 * 1024 });
    if (r.status !== 0) {
      // A última linha do stderr é só "Help: ..."; a causa vem na linha "Reason:".
      const linhas = (r.stderr || "").trim().split("\n");
      // O gateway avisa o corte no stderr ou no stdout ("Request timed out before a response was generated", 17 dez 2026).
      if (r.error?.code === "ETIMEDOUT" || /timed out/i.test(`${r.stderr || ""}\n${r.stdout || ""}`)) throw new Error(`passou do tempo: a rotina não terminou em ${TEMPO_DA_ROTINA_S / 60} min`);
      throw new Error("o gateway não respondeu: " + (linhas.find((l) => l.includes("Reason:")) ?? linhas.pop()));
    }
    return textoDaResposta(JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))));
  };
}

// Entrega pelo Telegram (ops/canal/telegram.mjs): "rotinas" e "alertas" vão aos tópicos do grupo, "dono" ao privado.
// Só liga com `telegram` em BRAIN_ENTREGA no ambiente do timer (ver entregaDoAmbiente): sem isso, como antes, a entrega fica
// registrada como não feita. Assim nenhuma rotina começa a mandar mensagem de verdade sem o dono ligar.
// Sem token ou sem `telegram` no dono, cada entrega lança "Telegram não configurado" e o cron registra a falha.
export function entregarPeloTelegram(raiz, { ambiente = process.env, buscar } = {}) {
  return async (destino, texto) => {
    const pessoas = lerPessoas(raiz);
    const para = validarDestino(destino, pessoas);
    const cfg = configDoTelegram(ambiente, pessoas);
    if (!cfg) throw new Error("Telegram não configurado");
    await enviarTelegram(cfg, { para, texto }, buscar ? { buscar } : undefined);
  };
}

// BRAIN_ENTREGA liga a entrega por canal (telegram, whatsapp ou os dois). Sem ela nenhuma rotina manda mensagem.
// Pessoa sem Telegram de dono recebe pelo WhatsApp, só com o canal ligado (ops/canal/whatsapp.mjs).
export function entregaDoAmbiente(raiz, { ambiente = process.env, buscar, enviarZap = enviarWhatsapp, estado = estadoDoOpenClaw() } = {}) {
  const canais = String(ambiente.BRAIN_ENTREGA ?? "").split(",").map((c) => c.trim());
  if (!canais.includes("telegram") && !canais.includes("whatsapp")) return undefined;
  return async (destino, texto) => {
    exigirSemTelefone(destino);
    const pessoas = lerPessoas(raiz);
    const d = String(destino ?? "").trim().toLowerCase();
    const slug = d === "dono" ? primeiroDono(raiz) : d;
    const pessoa = slug ? pessoas[slug] : undefined;
    // Com telegramMultipessoa (peça 4), quem tem id do Telegram recebe no próprio privado, antes do WhatsApp; o dono do bot e os tópicos (mesmo com pessoa de igual nome) seguem como sempre.
    if (canais.includes("telegram") && slug && d !== "dono" && !DESTINOS_DE_TOPICO.includes(d)) {
      const alvo = alvoDaPessoa(raiz, slug);
      if (alvo?.chat) return enviarAPessoaNoTelegram(raiz, alvo, texto, { ambiente, buscar });
    }
    if (pessoa && !pessoa.dono && canais.includes("whatsapp") && whatsappAtivo(raiz) && pessoasComWhatsapp({ [slug]: pessoa }).length) {
      return enviarZap({ chat: numeroParaEnvio(estado, pessoa.numero) }, texto, { raiz });
    }
    if (canais.includes("telegram")) return entregarPeloTelegram(raiz, { ambiente, buscar })(destino, texto);
    throw new Error(`destino "${String(destino ?? "").trim()}" sem canal de entrega`);
  };
}

// O aviso é da própria conversa, então não depende de BRAIN_ENTREGA. Com telegramMultipessoa vai ao privado de quem conversava, conferido contra o registro.
// Conversa com o bot de um agente (`entrada`): sai pelo mesmo bot, ao chat cadastrado da pessoa da entrada; sem a conta no gateway, lança.
export function enviarAvisoDaSessao(raiz, { ambiente = process.env, buscar, enviarZap = enviarWhatsapp, estado = estadoDoOpenClaw() } = {}) {
  return async ({ canal, numero, pessoa, entrada, chat, para, texto }) => {
    if (canal === "whatsapp" && entrada !== undefined) {
      // Conversa com o número de um agente: pela conta dele; sem ela no gateway, lança (nunca pelo número da Revy).
      const conta = pessoaDaEntrada(String(entrada)) === pessoa ? contaDoZapDaEntrada(raiz, String(entrada)) : null;
      if (!conta) throw new Error("conversa do WhatsApp de um agente fora do gateway");
      return enviarZap({ chat: numeroParaEnvio(estado, numero), conta }, texto, { raiz });
    }
    if (canal === "whatsapp") return enviarZap({ chat: numeroParaEnvio(estado, numero) }, texto, { raiz });
    if (canal === "telegram" && entrada !== undefined) {
      if (pessoaDaEntrada(String(entrada)) !== pessoa) throw new Error("conversa do Telegram fora do cadastro");
      return enviarPeloBotDoAgente(raiz, { entrada, chat }, texto, { ambiente, buscar });
    }
    if (canal === "telegram") {
      const alvo = alvoDaConversa(raiz, pessoa, chat);
      if (alvo?.chat) return enviarAPessoaNoTelegram(raiz, alvo, texto, { ambiente, buscar });
      if (alvo) return entregarPeloTelegram(raiz, { ambiente, buscar })("dono", texto);
      throw new Error("conversa do Telegram fora do cadastro");
    }
    return entregarPeloTelegram(raiz, { ambiente, buscar })(para, texto);
  };
}

// Conversa parada há 2 h limpa na hora (com aviso) e conversa de mais de 150 mil tokens compacta
// (ops/canal/sessoes.mjs). O aviso é da própria conversa, então não depende de BRAIN_ENTREGA: sai direto pelo canal dela.
// `so`, `chamar` e `registro`: o painel, que recomeça as conversas de quem perdeu um projeto sem travar o processo dele.
export function cuidarDasSessoesPeloGateway(raiz, { ambiente = process.env, buscar, so = null, chamar = null, registro } = {}) {
  return async (agora) => {
    const sqlite = await import("node:sqlite");
    const zlib = await import("node:zlib");
    const gateway = (...args) => {
      const r = spawnSync("bash", [GATEWAY(), ...args], { cwd: raiz, env: ambienteComRaizes(raiz), encoding: "utf8", timeout: 180_000 });
      if (r.status !== 0) throw new Error(`gateway ${args[0]} ${args[1]} falhou${r.signal ? ` (${r.signal}, tempo esgotado)` : ""}`);
    };
    const r = await cuidarDasSessoes({
      raiz, agora, pessoas: Object.keys(lerPessoas(raiz)), estado: estadoDoOpenClaw(),
      abrir: (a) => new sqlite.DatabaseSync(a, { readOnly: true }), descomprimir: zlib.zstdDecompressSync,
      so, chamar: chamar ?? (async (metodo, params) => gateway("gateway", "call", metodo, "--params", JSON.stringify(params), "--json")),
      canais: canaisDoHistorico(raiz),
      enviar: enviarAvisoDaSessao(raiz, { ambiente, buscar }),
      telegramPorPessoa: telegramMultipessoaLigado(raiz),
      registro: registro === undefined ? registroNoBanco(bancoPreguicoso({ raiz })) : registro,
    });
    // O que deu certo já foi feito; a falha vira alerta do passo (uma vez por dia), senão some no retorno.
    if (r.falhas.length) throw new Error(`${r.falhas.length} falha(s): ${r.falhas.map((f) => f.causa).join("; ").slice(0, 200)}`);
    return r;
  };
}

// Canais cujas conversas vão para o histórico: o Telegram sempre, o WhatsApp só com o canal ligado. Lido a cada passada.
export const canaisDoHistorico = (raiz) => (whatsappLigado(raiz) ? ["telegram", "whatsapp"] : ["telegram"]);

// Conversas do Telegram (e do WhatsApp, com o canal ligado) para o banco. Sem BRAIN_DB_URL o passo não roda (o diagnóstico aponta a falta);
// com ela e o banco fora, lança e vira alerta.
export function copiarHistorico(raiz) {
  return async () => {
    const url = urlDoBanco({ raiz });
    if (!url) return null;
    const banco = abrir(url);
    try {
      await migrar(banco);
      return await copiarConversas({ banco, estado: estadoDoOpenClaw(), pessoas: Object.keys(lerPessoas(raiz)), sinais: sinaisNoBanco(async () => banco), canais: canaisDoHistorico(raiz) });
    } finally {
      await banco.fechar().catch(() => {});
    }
  };
}

// Índice de busca da pasta e dos arquivos (ops/empresa/busca.mjs): só varre quando o HEAD do git mudou desde a
// última vez. Roda depois do git-sync, para o commit da rodada já estar no HEAD. Sem BRAIN_DB_URL não roda.
export function indexarBusca(raiz) {
  return async () => {
    const url = urlDoBanco({ raiz });
    if (!url) return null;
    const banco = abrir(url);
    try {
      await migrar(banco);
      return await atualizarIndice({ raiz, banco });
    } finally {
      await banco.fechar().catch(() => {});
    }
  };
}

// Rotina de agente do dono vira conversa no painel (ops/rotinas/no-chat.mjs): as conversas e a fila das rotinas no banco.
export function chatDoTimer(raiz, { abrirBanco = bancoPreguicoso({ raiz }) } = {}) {
  return chatDasRotinas({ raiz, conversas: criarConversas(abrirBanco), fila: filaNoBanco(abrirBanco) });
}

const SIM_VELHO_MS = 24 * 3600_000, INSISTIR_MS = 3600_000;
// O lado do timer das rotinas que não travam (ops/aprovacao/rotinas.mjs). Sem banco configurado não há vínculo:
// a rotina roda como antes e o gancho barra toda ação com efeito.
export function rotinasDoTimer(raiz, { enviar, abrirBanco = bancoPreguicoso({ raiz }) } = {}) {
  const vinculos = vinculosNoBanco(abrirBanco), registro = registroNoBanco(abrirBanco), push = criarPush({ raiz, abrirBanco });
  return {
    marcar: (sessao, c) => vinculos.marcar(sessao, c),
    // O que foi pulado vira um pedido "quer liberar?" por tool (sino do painel) e uma mensagem no Telegram.
    async encerrar(sessao, c) {
      const v = await vinculos.encerrar(sessao);
      const puladas = Array.isArray(v?.puladas) ? v.puladas : [];
      if (!puladas.length) return;
      const abertos = (await registro.listar(0)).filter((r) => r.tipo === "liberar" && r.cron === c.id && r.estado === "pendente").map((r) => r.tool);
      for (const tool of puladas) if (!abertos.includes(tool)) await registro.gravar(pedidoDeLiberar(c, tool));
      if (enviar) await enviar(c.pessoa, perguntaDeLiberar(c, puladas)).catch(() => {});
      await push.avisar(c.pessoa, { titulo: noIdiomaDe(c.pessoa, () => tx("Rotina pulou uma ação")), corpo: perguntaDeLiberar(c, puladas), url: "/conversa", tag: `liberar-${c.id}` }).catch(() => {});
    },
    // Rotina que parou esperando o "sim" de uma ação arriscada: aceito, o timer manda o "pode fazer" na
    // mesma sessão; recusado ou vencido, a rotina fica por isso.
    // O vínculo só sai depois que o gateway responde: com ele fora do ar, a rodada seguinte tenta de novo, por até uma hora.
    async retomar(perguntar, agora = Date.now()) {
      const retomadas = [];
      let falhou = null;
      for (const v of await vinculos.esperando()) {
        const a = await registro.ler(v.aguardando);
        if (a?.estado === "pendente") continue;
        if (a?.estado !== "aceito") { await vinculos.apagar(v.sessao); continue; }
        // A sessão mora na entrada do agente da rotina: a retomada precisa voltar a ela.
        let cron; try { cron = lerCrons(raiz).find((c) => c.id === v.cron); } catch { /* sem a lista, volta à Revy */ }
        const desde = a.retomadoDesde ?? agora;
        if (agora - a.decidido > SIM_VELHO_MS || agora - desde > INSISTIR_MS) {
          await vinculos.apagar(v.sessao);
          registrarAviso(raiz, { tipo: "alerta", titulo: cron?.nome || acaoDoTitulo(a.titulo), texto: tx`Você aprovou "${acaoDoTitulo(a.titulo)}", mas a rotina não conseguiu continuar a tempo. Não foi feito.`, agora });
          continue;
        }
        // A retomada roda no gateway, com terminal: a rotina que só lê não vai por ali.
        if (cron?.soLe === true) { await vinculos.apagar(v.sessao); continue; }
        // Outro processo usou ou venceu o pedido agora há pouco: a próxima rodada vê o estado novo.
        if (!(await registro.trocar({ ...a, retomado: agora, retomadoDesde: desde }, "aceito"))) continue;
        const { agente } = agenteDaRotina(raiz, cron ?? { pessoa: v.pessoa });
        try { await perguntar(v.pessoa, `Aprovado: ${acaoDoTitulo(a.titulo)}. Pode fazer e terminar a rotina.`, v.sessao, agente); }
        catch (e) {
          falhou ??= e;
          // Cortada por tempo já trabalhou meia hora: não repete.
          if (!/^passou do tempo/.test(e?.message ?? "")) continue;
        }
        // A rotina pode ter parado de novo, esperando outro "sim": esse vínculo fica.
        if ((await vinculos.daSessao(v.sessao))?.aguardando === v.aguardando) await vinculos.apagar(v.sessao);
        retomadas.push(v.cron);
      }
      if (falhou) throw falhou;
      return retomadas;
    },
  };
}

// Reflexão noturna, colheita semanal e promoção mensal (ops/empresa/aprendizado.mjs). Cada laço é marcado
// antes de rodar: se o modelo falhar, ele não se repete a cada minuto, volta no próximo período.
export async function lacosDeAprendizado({ raiz, agora = Date.now(), perguntar, enviar, abrirBanco = bancoPreguicoso({ raiz }), skillsSemanal = dispararSkillsSemanal }) {
  const quais = devidos(lerFeitos(raiz), agora, { promocao: promocaoLigada(raiz) }), feitos = [];
  const sinais = sinaisNoBanco(abrirBanco);
  if (quais.reflexao) {
    marcarFeito(raiz, "reflexao", agora);
    await refletir({ raiz, banco: await abrirBanco(), sinais, perguntar, agora });
    feitos.push("reflexao");
  }
  if (quais.skillsSemanal) {
    marcarFeito(raiz, "skillsSemanal", agora);
    skillsSemanal(raiz, { agora });
    feitos.push("skillsSemanal");
  }
  if (quais.colheita) {
    marcarFeito(raiz, "colheita", agora);
    await proporConfirmacoes(raiz, { agora }); // fatos de MEMORY.md com mais de 60 dias sem confirmar
    await proporLimpeza(raiz, { agora }).catch(() => {}); // linhas repetidas e arquivos parados há 90 dias (só propõe)
    const c = await colherTudo(raiz, { agora, sinais, pendentes: () => pendentes(raiz) });
    guardarColheita(raiz, c.candidatos, agora);
    const dono = primeiroDono(raiz);
    if (enviar && dono && c.candidatos.length) await enviar(dono, `${formatar(c)}\n\n${tx("Para aprovar propostas, responda com os números, por exemplo: 1, 3")}`);
    feitos.push("colheita");
  }
  if (quais.promocao) {
    marcarFeito(raiz, "promocao", agora);
    await promoverMemorias({ raiz, perguntar });
    feitos.push("promocao");
  }
  return feitos;
}

// Permissões por pessoa (ops/aprovacao/permissoes.mjs): a config do gateway é gerada por ops/agente/gateway.sh a cada
// comando, e o gateway relê o openclaw.json sozinho quando o arquivo muda (reload "hybrid", o padrão).
// Este passo compara as tools de cada perfil na config em uso com as que sairiam agora; se diferem
// (exceção venceu, ou o painel mudou papel ou exceção), roda `gateway.sh config validate`, que gera de
// novo e valida, sem subir outro gateway. O navegador fica fora da comparação: ele depende de um token
// do .env que o timer pode não ter carregado. Sem config gerada (gateway nunca subiu), nada a fazer.
// O gancho do plugin já barra a exceção vencida antes disso; aqui é a config que alcança.
const semNavegador = (lista = []) => lista.filter((t) => !/^playwright/i.test(t));
const toolsDosPerfis = (config) => JSON.stringify(Object.entries(config?.agents?.entries ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, e]) => [p, semNavegador(e.tools?.allow), semNavegador(e.tools?.deny)]));

// Argumentos, ambiente e prazo do `gateway.sh config validate`, iguais para a variante síncrona (timer) e a assíncrona (painel).
function validarConfigDoGateway(raiz) {
  return { args: [GATEWAY(), "config", "validate"], opcoes: { cwd: raiz, env: ambienteComRaizes(raiz), encoding: "utf8", timeout: 120_000 } };
}
const falhaDaConfig = (saida) => new Error("a config nova do gateway não passou: " + ((saida || "").trim().split("\n").pop() ?? ""));

export function gerarConfigPeloGateway(raiz) {
  return async () => {
    const { args, opcoes } = validarConfigDoGateway(raiz);
    const r = spawnSync("bash", args, opcoes);
    if (r.status !== 0) throw falhaDaConfig(r.stderr || r.stdout);
  };
}

// Mesma coisa sem travar o processo: o painel atende outros pedidos enquanto o gateway valida (até 120 s).
// Com `validador` (ops/operacao/validador.mjs), o painel gera a config como o `config validate` gera (`gateway.sh
// --so-config`: o mesmo arquivo, trocado no mesmo momento) e valida pelo validador aberto, sem subir o CLI: uns 8 s viram
// menos de 2 (VPS, 21 dez 2026). Config e .env iguais aos da última validação aceita: não valida de novo. Validador
// indisponível, ou a config mudou entre validar e conferir: valida pelo CLI, como antes. `rodar` roda o gateway.sh (testes).
const rodarGateway = (raiz) => (args) => new Promise((resolve, reject) => {
  const { opcoes } = validarConfigDoGateway(raiz);
  execFile("bash", [GATEWAY(), ...args], opcoes, (erro, stdout, stderr) => erro ? reject(falhaDaConfig(stderr || stdout || erro.message)) : resolve());
});
export function gerarConfigPeloGatewayAssincrono(raiz, { validador = null, rodar = rodarGateway(raiz) } = {}) {
  const pelaCli = () => rodar(["config", "validate"]);
  if (!validador) return pelaCli;
  return async () => {
    await rodar(["--so-config"]);
    if (validador.jaValidada()) return;
    try { await validador.validar(); }
    catch (e) {
      if (e.recusada) throw falhaDaConfig(e.message);
      console.warn(`Painel: validando a config pelo CLI (${e.message})`);
      return pelaCli();
    }
    if (!validador.jaValidada()) return pelaCli();
  };
}

// O token vem do arquivo .env (o processo guarda o .env da largada); a URL cai no ambiente se o arquivo não a tem.
function comTokenNoArquivo(raiz, pessoas) {
  const arquivo = lerVariaveis(raiz);
  return pessoasComTokenDoTimesheet(pessoas, arquivo, arquivo.TS_MCP_URL ?? process.env.TS_MCP_URL);
}

export function conferirPermissoes(raiz, { estado = estadoDoOpenClaw(), regenerar = gerarConfigPeloGateway(raiz) } = {}) {
  return async (agora = Date.now()) => {
    const pessoas = lerPessoas(raiz);
    const vencidas = liberacoesVencidas(pessoas, agora);
    const arquivo = join(estado, "openclaw.json");
    if (!existsSync(arquivo)) return { regenerada: false, vencidas };
    const atual = JSON.parse(readFileSync(arquivo, "utf8"));
    const agentes = agentesParaConfig(raiz, (err, onde) => registrarErro(raiz, { origem: "timer", tipo: `config-${onde}`, frase: `config gerada sem ${onde}: ${err.message}`, agora, unico: true }));
    // O token do bot do agente também vem do arquivo .env, como o do timesheet.
    const comBot = agentesComBot(agentes, lerVariaveis(raiz), (frase) => registrarErro(raiz, { origem: "timer", tipo: "config-bot-repetido", frase, agora, unico: true }));
    const nova = montarConfig(pessoas, lerIntegracoesComCatalogo(raiz), lerModelo(raiz), {}, agora, false, lerMcpsDoWorkspace(raiz), [], lerCliente(raiz).modulos, undefined, lerCliente(raiz).terminal, agentes, comTokenNoArquivo(raiz, pessoas), comBot, { comWhatsapp: pessoasComConta(raiz) });
    if (toolsDosPerfis(atual) === toolsDosPerfis(nova)) return { regenerada: false, vencidas };
    await regenerar();
    return { regenerada: true, vencidas };
  };
}

// Proposta nova avisa o dono uma vez, mesmo com o painel fechado.
function avisarPropostas(raiz) {
  return async () => {
    if (!urlDoBanco({ raiz })) return { avisadas: 0 };
    const fila = filaDe(raiz);
    const lista = (await fila.pendentes()).filter((p) => !p.avisadaEm);
    if (!lista.length) return { avisadas: 0 };
    const donos = Object.entries(lerPessoas(raiz)).filter(([, p]) => p?.dono === true).map(([nome]) => nome);
    if (!donos.length) return { avisadas: 0 };
    const push = criarPush({ raiz, abrirBanco: bancoPreguicoso({ raiz }) });
    let avisadas = 0;
    for (const p of lista) {
      for (const dono of donos) {
        await push.avisar(dono, avisoDaPropostaPara(raiz, p)).catch(() => {});
      }
      await fila.marcarAvisada(p.id);
      avisadas++;
    }
    return { avisadas };
  };
}

// Coleta de fatos das fontes ligadas (email etc.), uma vez por dia a partir das 3h. Só marca o dia quando
// a fila não encheu no meio (restam e filaCheia false); sem nenhuma fonte com conta escolhida nem cria o cliente da Composio.
// A coleta grava na memória compartilhada: lê só a conta escolhida para a fonte em coleta-fontes.json, e só se ela
// ainda é da empresa e do app. Sem conta escolhida, não lê nada.
// Chave com conta e cliente fora de leitura lança e vira alerta; fonte sem adaptador é pulada.
// A rodada cria o passo de novo a cada 15 minutos, então o dia em que a conta foi recusada fica aqui, por raiz, fonte e conta.
const CONTA_RECUSADA = new Map();
export function coletaDeFontesDoTimer(raiz, deps = {}) {
  const { chamarComposio: criarCliente = chamarComposio, contasDaEmpresa: contasEmpresa = contasDaEmpresa, adaptadorDe: criarAdaptador = adaptadorDe, coletarFontes: coletar = coletarFontes, chamarModelo = chamarRevisor } = deps;
  return async (agora) => {
    if (!coletaDevida(lerFeitos(raiz), agora)) return null;
    const chaves = lerChaves(raiz);
    const ligadas = Object.keys(FONTES).filter((id) => chaves[id]?.ligada && typeof chaves[id]?.conta === "string");
    if (!ligadas.length) return null;
    const chamar = criarCliente({ raiz });
    if (!chamar) throw new Error("Composio não está em modo leitura");
    const adaptadores = {};
    for (const id of ligadas) {
      const marca = `${raiz}|${id}|${chaves[id].conta}`;
      if (CONTA_RECUSADA.get(marca) === diaDe(agora)) continue;
      const conta = contaDaColeta(id, chaves[id], await contasEmpresa(raiz, FONTES[id].toolkit, { chamar }));
      if (!conta) {
        CONTA_RECUSADA.set(marca, diaDe(agora));
        console.log(`coleta-fontes: parada em ${id}, a conta escolhida não é uma conta da empresa desse app; escolha outra no painel`);
        continue;
      }
      const a = criarAdaptador(id, { chamar, conta });
      if (a) adaptadores[id] = a;
    }
    if (!Object.keys(adaptadores).length) return null;
    const r = await coletar({ raiz, hoje: diaDe(agora), adaptadores, chamarModelo, agora });
    if (r.filaCheia) console.log("coleta-fontes: fila cheia (10 propostas da coleta esperando), fonte não lida");
    if (!r.restam && !r.filaCheia) marcarFeito(raiz, "coletaFontes", agora);
    if (r.mexidos.length) sync({ raiz, agora, mensagem: "Add facts from connected sources", apenas: r.mexidos });
    return r;
  };
}

// Apaga as pastas dos cards acabados há mais de 7 dias. O sync da rodada, logo depois, leva as remoções ao commit.
export function esteiraLimpezaDoTimer(raiz) {
  const abrirBanco = bancoPreguicoso({ raiz });
  return async (agora) => limparEsteira(raiz, await abrirBanco(), new Date(agora), { sincronizar: () => ({ status: "limpo" }) });
}

// Só onde o deploy automático do motor roda (a VPS): o próprio olharSuiteNoturna confere e pula no resto.
export function suiteNoturnaDoTimer(raiz, motor) {
  const abrirBanco = bancoPreguicoso({ raiz });
  return async () => {
    const r = await olharSuiteNoturna({ raiz, motor, abrirBanco });
    if (r.card) console.log(`suite-noturna: card ${r.card} aberto para o run ${r.run}`);
    return r;
  };
}

// Cada passo tem o próprio try/catch: um que lança vira alerta e não impede o seguinte.
// `parte` divide a rodada em duas (decisão de 24 out 2026): "rapida", a cada minuto, só o que alguém
// espera (rotina no horário, rotina retomada depois do "sim", aviso de proposta nova) e a cópia das
// conversas do Telegram para o painel (decisão de 24 out 2026, à noite: aparecer em até 1 min) e o cuidado delas
// (limpar a parada há 2 h, compactar a grande); "lenta",
// a cada 15 minutos, o resto. "tudo" faz as duas, na ordem de sempre.
// Falha de tarefa do workspace (config/tarefas.json) vira alerta com o nome do cliente; a chave do dia é por tarefa.
export const alertasDasTarefas = (raiz, r) => (r?.falhas ?? []).map((f) => ({ tipo: "erro", detalhe: `tarefa ${f.tarefa} (${lerCliente(raiz).nome}): ${f.causa}`, novo: true }));
export const PARTES = ["tudo", "rapida", "lenta"];
// Os passos do review da rotina por evento usam o mesmo registro de pedidos e o gh do servidor; o teste injeta outros.
function reviewsDoTimer(raiz, enviar, acao) {
  const registro = registroNoBanco(bancoPreguicoso({ raiz }));
  const github = criarGitHub();
  return (agora) => acao({ registro, github, enviar, agora });
}
// O gateway só sobe com o .env do workspace e o gateway.sh do motor. Sem os dois (pasta de teste), a rodada não mexe
// nas sessões nem nas permissões do gateway.
const temGateway = (motor, workspace) => existsSync(join(workspace, ".env")) && existsSync(join(motor, "ops", "agente", "gateway.sh"));
// O registro de uso (90 dias) e o de respostas (400 dias), cada um com a sua retenção: a falha de um não segura o outro.
export async function limparRegistros(abrirBanco) {
  const falha = (await Promise.allSettled([usoNoBanco(abrirBanco), turnosNoBanco(abrirBanco)].map((r) => r.limparAntigos()))).find((r) => r.status === "rejected");
  if (falha) throw falha.reason;
}

export async function rodada({ raiz, motor = raiz, agora = Date.now(), parte = "tudo", perguntar = perguntarAoGateway(raiz), enviar = entregaDoAmbiente(raiz), orcamentoCronsMs, relogio, historico = copiarHistorico(raiz), sessoes = temGateway(motor, raiz) && urlDoBanco({ raiz }) ? cuidarDasSessoesPeloGateway(raiz) : undefined, busca = indexarBusca(raiz), backup = lerCliente(raiz).local === true ? (agora) => backupLocal({ raiz, agora }) : undefined, limpeza = urlDoBanco({ raiz }) ? () => limparRegistros(bancoPreguicoso({ raiz })) : undefined, rotinas = urlDoBanco({ raiz }) ? rotinasDoTimer(raiz, { enviar }) : undefined, vencidos = urlDoBanco({ raiz }) ? (quando) => avisarVencidos({ registro: registroNoBanco(bancoPreguicoso({ raiz })), raiz, agora: quando }) : undefined, delegacoes = () => varrerTodos(raiz), permissoes = temGateway(motor, raiz) ? conferirPermissoes(raiz) : undefined, coletaFontes = coletaDeFontesDoTimer(raiz), tarefas = (agora) => rodarTarefas(raiz, { agora }), esteiraLimpeza = urlDoBanco({ raiz }) ? esteiraLimpezaDoTimer(raiz) : undefined, whatsappPessoal = urlDoBanco({ raiz }) ? { manter: () => manterServico(raiz), limpar: limparDoTimer(bancoPreguicoso({ raiz })) } : undefined, prospeccao = urlDoBanco({ raiz }) ? { manter: () => manterProspeccao(raiz) } : undefined, chat = urlDoBanco({ raiz }) ? chatDoTimer(raiz) : undefined, rotinasEvento = urlDoBanco({ raiz }) ? rotinasEventoDoTimer(raiz, { enviar, perguntar, rotinas, cadastrada: (pessoa) => Boolean(lerPessoas(raiz)[pessoa]), chat }) : undefined, reviewsEnviar = urlDoBanco({ raiz }) ? reviewsDoTimer(raiz, enviar, enviarAceitos) : undefined, reviewsVigia = urlDoBanco({ raiz }) ? reviewsDoTimer(raiz, enviar, vigiarAbertos) : undefined, suiteNoturna = urlDoBanco({ raiz }) ? suiteNoturnaDoTimer(raiz, motor) : undefined }) {
  const erros = [];
  const passo = async (nome, fn, valorSeFalhar) => {
    try {
      return await fn();
    } catch (err) {
      erros.push({ tipo: "erro", detalhe: `${nome}: ${err.message}`, novo: true });
      registrarErro(raiz, { origem: "timer", tipo: nome, frase: "passo timer falhou", agora, unico: true });
      return valorSeFalhar;
    }
  };
  const lenta = parte !== "rapida", rapida = parte !== "lenta";
  if (lenta) await passo("sincronizar", () => sincronizar(raiz));
  const perm = lenta && permissoes ? await passo("permissoes", () => permissoes(agora), null) : null;
  if (rapida) await passo("historico", historico);
  // Depois da cópia, para o painel já ter a conversa antes de o gateway limpá-la.
  if (rapida && sessoes) await passo("sessoes", () => sessoes(agora));
  const expiradas = lenta && temFila(raiz) ? await passo("expirar", () => expirar(raiz, { agora }), []) : [];
  // Quem propôs precisa saber; a proposta antiga já traz o motivo (sem casos).
  for (const p of expiradas) {
    if (!enviar) break;
    const aviso = noIdiomaDe(p.pessoa, () => (p.motivo ? tx`Sua proposta ${p.id} expirou: ${txFrase(p.motivo)}` : tx`Sua proposta ${p.id} expirou sem resposta do dono.`));
    await enviar(p.pessoa, aviso).catch(() => {});
  }
  if (rapida && temFila(raiz)) {
    await passo("avisar-propostas", avisarPropostas(raiz), null);
  }
  // Tarefas do workspace antes do sync, para o commit da rodada já levar o que elas mexeram.
  const deTarefas = lenta && tarefas ? await passo("tarefas", () => tarefas(agora), null) : null;
  erros.push(...alertasDasTarefas(raiz, deTarefas));
  // Antes do sync: as remoções da limpeza entram no commit da rodada.
  if (lenta && esteiraLimpeza && moduloLigado("desenvolvedor", raiz)) await passo("esteira-limpeza", () => esteiraLimpeza(agora));
  const resultado = lenta ? await passo("sync", () => sync({ raiz, agora }), { status: "erro" }) : { status: "limpo", commits: [], retidos: [], alertas: [] };
  if (lenta) await passo("busca", busca);
  // A suíte noturna do motor ficou vermelha no GitHub Actions: um card para o Desenvolvedor (ops/operacao/suite-noturna.mjs).
  if (lenta && suiteNoturna && moduloLigado("desenvolvedor", raiz)) await passo("suite-noturna", () => suiteNoturna(agora));
  if (rapida && whatsappPessoal) await passo("whatsapp-pessoal", () => whatsappPessoal.manter());
  if (lenta && whatsappPessoal) await passo("whatsapp-pessoal-limpar", () => whatsappPessoal.limpar(agora));
  if (rapida && prospeccao) await passo("prospeccao", () => prospeccao.manter());
  if (lenta && limpeza) await passo("limpeza", limpeza);
  // Instalação local: o backup do dia, na primeira rodada depois das 2h30 com o computador ligado. A falha vira alerta da rodada.
  const copia = lenta && backup ? await passo("backup", () => backup(agora), null) : null;
  if (copia?.status === "falhou") erros.push({ tipo: "erro", detalhe: `backup: ${copia.causa}`, novo: true });
  if (rapida && rotinas) await passo("retomar", () => rotinas.retomar(perguntar));
  // Pedido de colaborador que o dono deixou vencer: a pessoa recebe o aviso uma vez (ops/aprovacao/retomar-pedido.mjs).
  if (rapida && vencidos) await passo("vencidos", () => vencidos(agora));
  // Delegação a agente que ficou parada (o gateway reiniciou, o processo morreu): dá o pedido como falho e avisa a pessoa, sem esperar ela delegar de novo.
  if (rapida && delegacoes) await passo("delegacoes", () => delegacoes(agora));
  // Antes do aprendizado, para a colheita da noite já ver as propostas.
  if (lenta && coletaFontes && coletaFontesLigada(raiz)) await passo("coleta-fontes", () => coletaFontes(agora));
  if (lenta && rotinas) await passo("aprendizado", () => lacosDeAprendizado({ raiz, agora, perguntar, enviar }));
  if (lenta) marcarLenta(raiz, agora);
  const crons = rapida ? await passo("crons", () => rodarDevidos({ raiz, agora, perguntar, enviar, cadastrada: (pessoa) => Boolean(lerPessoas(raiz)[pessoa]), orcamentoMs: orcamentoCronsMs, relogio, rotinas, chat }), { rodados: [], falhas: [], adiados: 0 }) : { rodados: [], falhas: [], adiados: 0 };
  // Rotinas por evento: a consulta das fontes (a cada ~5 min por rotina) roda na rápida, atrás do módulo.
  if (rapida && rotinasEvento && moduloLigado("rotinasEvento", raiz)) await passo("rotinas-evento", () => rotinasEvento(agora));
  // Review da rotina por evento: envia o que o dono aceitou na rápida e vigia os rascunhos abertos na lenta, atrás do módulo.
  if (rapida && reviewsEnviar && moduloLigado("rotinasEvento", raiz)) await passo("reviews-enviar", () => reviewsEnviar(agora));
  if (lenta && reviewsVigia && moduloLigado("rotinasEvento", raiz)) await passo("reviews-vigia", () => reviewsVigia(agora));
  // Cron que falhou também é alerta: só o id e a causa (texto fixo). A mensagem do erro segue só em `crons.falhas`, no JSON da rodada.
  // O registro de erros já recebeu a falha do próprio executor (origem cron).
  for (const f of crons.falhas) {
    const id = /^[\w-]{1,40}$/.test(f.id) ? f.id : "?";
    erros.push({ tipo: "erro", detalhe: `cron ${id}: ${f.causa}`, novo: true });
  }
  // O alerta se repete a cada rodada enquanto durar: o registro guarda uma vez por dia.
  for (const a of resultado.alertas ?? []) registrarErro(raiz, { origem: "timer", tipo: a.tipo, frase: ({ segredo: "git segredo", conflito: "git conflito", "sem-push": "git sem-push" })[a.tipo] ?? "git falhou", agora, unico: true });
  return { expiradas, sync: resultado, crons, ...(perm ? { permissoes: perm } : {}), ...(deTarefas ? { tarefas: deTarefas } : {}), alertas: [...(resultado.alertas ?? []), ...erros] };
}

function avisar(r) {
  for (const a of r.alertas) if (a.novo) console.error(`ALERTA ${a.tipo}: ${a.detalhe}`);
}

// Erro de passo e de cron repete a cada rodada com a mensagem da exceção, que pode variar:
// a chave do dia é só o que vem antes dela. Alerta do git tem detalhe estável e vai inteiro.
export async function avisarPorEmail(raiz, r, { agora = Date.now(), enviar, ambiente } = {}) {
  const resultados = [];
  for (const a of r.alertas) {
    const chave = `timer:${a.tipo}:${a.tipo === "erro" ? a.detalhe.split(": ")[0] : a.detalhe}`;
    resultados.push(await alertar(raiz, { chave, assunto: `${a.tipo}: ${a.detalhe}`, linhas: [`${a.tipo}: ${a.detalhe}`, "Um aviso por dia enquanto durar. Detalhe: node ops/comum/erros.mjs listar"], agora, enviar, ambiente }));
  }
  return resultados;
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (nome) => {
    const i = process.argv.indexOf(nome);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const raiz = resolve(arg("--raiz") ?? raizDoWorkspace());

  if (process.argv.includes("--a-cada")) {
    const segundos = Number(arg("--a-cada"));
    if (!Number.isFinite(segundos) || segundos < INTERVALO_MINIMO_S) {
      console.error(`uso: timer.mjs --a-cada <segundos> (mínimo ${INTERVALO_MINIMO_S})`);
      process.exit(1);
    }
    // A espera só começa depois que a rodada termina: duas nunca se sobrepõem.
    for (;;) {
      try {
        const r = await rodada({ raiz, motor: raizDoMotor() });
        avisar(r);
        await avisarPorEmail(raiz, r);
        if (r.sync.status !== "limpo" || r.alertas.length || r.expiradas.length || r.permissoes?.regenerada) console.log(JSON.stringify(r));
      } catch (err) {
        console.error(`ALERTA erro: rodada: ${err.message}`);
      }
      await esperar(segundos * 1000);
    }
  } else {
    const parte = arg("--parte") ?? "tudo";
    if (!PARTES.includes(parte)) { console.error(`uso: timer.mjs --parte ${PARTES.join("|")}`); process.exit(1); }
    const r = await rodada({ raiz, motor: raizDoMotor(), parte });
    console.log(JSON.stringify(r));
    avisar(r);
    await avisarPorEmail(raiz, r);
    process.exit(r.alertas.length ? 2 : 0);
  }
}
