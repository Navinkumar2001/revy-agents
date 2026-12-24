// Orquestrador da esteira do Desenvolvedor: cria o card, roda cada etapa (um `claude` por etapa, pelo claudeCode.rodarEtapa),
// leva as perguntas ao dono e traz as respostas, e conclui a etapa. O estado durável fica no banco (cards.mjs); aqui só
// ficam, em memória, os processos vivos deste painel e as perguntas que esperam resposta.
// O `tique` é o despachante: tira da fila a etapa em segundo plano (Dev -> checagem -> PR), vigia as PRs fechadas no GitHub
// e, nas abertas, o CI e os comentários (vigiarPRs); o `recuperar` roda na subida do painel.
// Toda escrita que vem do fim de uma rodada passa o `despacho` dela: se outra rodada já é dona do card, nada muda (decisão 29).
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { lerAgentes } from "../agente/agentes.mjs";
import { ehClaudeCodeOpencode } from "../agente/modelo.mjs";
import { contaEfetiva, lerContas, pastaDaConta, prepararPastaDoOpencode } from "../claude-code/contas.mjs";
import { mensagemDeCommit, resumoDoTurno } from "../claude-code/commit.mjs";
import { lerLimites, limiteDaConta } from "../claude-code/limites.mjs";
import { esperarVaga } from "../claude-code/vagas.mjs";
import { PASTA_SUPERPOWERS } from "../claude-code/superpowers.mjs";
import { PASTA_SKILLS_DO_MOTOR, montarPluginDoMotor, temNoMotor } from "./skills-do-motor.mjs";
import { idiomaDaPessoa } from "../agente/idioma.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { mascarar, segredosPadrao } from "../comum/mascara.mjs";
import { fraseEm, motivoEm, perguntaEm, tx, txPergunta } from "../comum/texto.mjs";
import { erro, ehObjeto as objeto, gravarAtomico } from "../comum/util.mjs";
import { comMensagemPendente, criarCard as novoCard, desfazerResposta, evento, eventos, lerCard, listarCards, lugarNaFila, mudarComAntes, nasceuNoChat, reposUsados } from "./cards.mjs";
import { linkDoCard } from "./avisos.mjs";
import { criarNoAr } from "./no-ar.mjs";
import { arquivosQueFalharam, comandoParaRepetir, passouNaRepeticao, rodarNaBase, falhaSoDaBase, testesQueFalharam } from "./base.mjs";
import { FALTOU_MEMORIA } from "../claude-code/escopos.mjs";
import { bancoDaChecagem, checagemDoBrain, rodarChecagem } from "./checagem.mjs";
import { comandosDoCard, detectarComandos } from "./comandos.mjs";
import { marcaDoSpec, oQueFalta, faltaAlgo, jaFoiPorLeves, levesDoCommit, commitDaPR, ultimoFecho } from "./conferencia.mjs";
import { fraseDoAviso, linhasDosTestes, naoServeAqui } from "./ferramentas.mjs";
import { opcaoDoPedido, pedeRepoNovo, tratarRepoNovo } from "./repo-novo.mjs";
import { ESTEIRA_PADRAO, ETAPAS, MSG_REPO_RECUSADO, TICKETS_JUNTOS, ehOBrain, escolhaDoCard, esforcoDaEtapa, esforcosDoCard, nomeDoEsforco, modeloDaEtapa, podeMandarNaMain, qaBarrado, repoRecebePush, repoValido, reposDoPedido } from "./config.mjs";
import {
  COM_O_DONO, CONFERENCIAS, DA_REVISAO, EM_SEGUNDO_PLANO, EMBUTIDAS, NOME_DA_CONFERENCIA, SKILLS_DA_ETAPA, ehFecho, ligada, precisa, relatorioDaFala, semRelatorio, areaDoLote, blocoDeMensagens, desdeDaChecagem, lerCriterios, linguaDe, linhaDoEstado, loteAtual, pedidoDeContinuacao, lerDiscordancias, lerMarcador, lerQa, lerReview, lerTickets, mecanicoDoTicket, notaDeQuemNaoMuda, pedidoDaEtapa, pedidoDeRevisarTela,
  falasDoDono, pedeDesfazer, pendentes, pronta, respondidasEm, rodadaAnterior, seguinte, semDescartados, skillsDaEtapa, soResponde, reservaDoTitulo, tituloDaPr, tituloDoPedido, ultimoRetorno, voltaDoReview,
} from "./etapas.mjs";
import { assinaturaDaEtapa, avaliarVolta } from "./freios.mjs";
import { ESTADOS_COM_TROCA, NIVEIS, abaixo, assuntoDe, nivelDo, podeTrocarNivel, sensiveis } from "./nivel.mjs";
import { anexosDoCard, guardarAnexos, apagarPerfilQueSobrou, pastaDeTrabalho, pastasDoNavegador, projetoDoRepo, projetosComRepos, publicar } from "./pasta.mjs";
import { guardarReceita, pedidoDoRepo } from "./app-receita.mjs";
import { caminhosDoPlano, limparPlano, versaoDoPlano } from "./plano.mjs";
import { copiarFontes, verTela } from "./ver-tela.mjs";
import { ABRA_O_PLANO, PLANO_MUDOU, instrucoesDaEtapa, planoDoDono, textoDaEtapa, versaoVista } from "./plano-do-dono.mjs";
import { numeroDaPR } from "./vigia.mjs";
import { avaliarCI, separarComentarios } from "./vigia-regras.mjs";
import { cabeMais, medirRecursos } from "./recursos.mjs";
import { ENTRE_PARTIDAS, arquivoEmComum, arquivosDoPlano, cabeOutroCard, cardDaEspera, ehEspera, ESPERA, motivoDaEspera, tetoDeCards } from "./lugar.mjs";
import { situacaoAgora } from "./situacao.mjs";
import { repoUnico } from "./repo-unico.mjs";
import { FASES, LI, LINHAS, comecoDaRapida } from "./voz.mjs";

export const OUTRO_CARD = "Outro card está com você agora. Responda ou pare aquele primeiro.";
export const JA_RESPONDIDA = "Essa pergunta já foi respondida.";
export const PRAZO_DA_PERGUNTA = 30 * 60_000;
export const PERGUNTA_EXPIROU = "A pergunta expirou sem resposta. Clique em Retomar para reabrir a etapa.";
// Card sem repo: o painel pergunta (evento pergunta com id repo-<uuid>) e a resposta escolhe o repo antes do grill.
export const PERGUNTA_DO_REPO = "Em qual repo é este pedido?";
// O Parar do painel no card (o mesmo Parar de todo agente): o motivo marca o card parado pelo dono, que a tela mostra como
// "Parado" e não como "Travou". O card espera a próxima mensagem ou o Retomar, na mesma sessão.
export const PARADO_PELO_DONO = "Você parou o card.";
// O dono aprova escrevendo ("top", "tá ótimo, pode fazer"): só quando a mensagem inteira é um sim. Qualquer palavra fora daqui (um
// "só muda", um "mas", um "não") ou uma pergunta faz dela um pedido, que vai ao agente como sempre.
const SIM = new Set("sim ok okay okey blz beleza top show perfeito perfeita otimo otima excelente massa fechado fechou aprovo aprova aprovado aprovada aprovar gostei adorei amei bom boa pode manda bora segue".split(" "));
const JUNTO_DO_SIM = new Set("ta esta ficou muito bem demais assim isso e a o de da do agora ja ai entao tela plano fazer faz seguir mandar ver cara mano valeu obrigado obrigada tudo".split(" "));
export function ehUmSim(texto) {
  if (typeof texto !== "string" || texto.includes("?")) return false;
  const palavras = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return palavras.length <= 8 && palavras.some((p) => SIM.has(p)) && palavras.every((p) => SIM.has(p) || JUNTO_DO_SIM.has(p));
}
// A trava sem a skill de abertura fala com quem usa o painel: nada de VPS nem de comando.
export const faltaASkill = (nome) => `Falta a skill ${nome} para esta etapa. Atualize o app ou fale com quem o instalou.`;
// A fala que o Parar grava na conversa do card: o mesmo texto do Parar do chat (cartao.mjs o reconhece como parado).
const PARADO_NA_CONVERSA = "_Parado a pedido._";
// Quanto a etapa que abre espera a resposta entre etapas que ainda está sendo escrita.
const ESPERA_DA_RESPOSTA = 60_000;
const NADA_RODANDO = "Não há etapa rodando neste card.";
const PARADO_NA_MAIN = "_O envio para a main já estava acontecendo e não dá para cortar no meio: terminou, e nada mais roda neste card._";
const PREFIXO_DO_REPO = "repo-";
// O QA quer desfazer o que o dono pediu depois do plano: a esteira pergunta a ele (evento pergunta com id desfazer-<uuid>)
// em vez de devolver ao Dev em silêncio. O card espera travado; Retomar sem responder vale como Desfazer.
const PREFIXO_DESFAZER = "desfazer-";
export const MANTER = "Manter o que fiz";
export const DESFAZER = "Desfazer";
export const PERGUNTA_DESFAZER = "O conferente quer desfazer o que você pediu, porque o plano antigo dizia outra coisa. O que eu faço?";
const MOTIVO_DESFAZER = "O conferente quer desfazer o que você pediu. Escolha na pergunta: manter ou desfazer.";
// A pergunta de desfazer (no índice `i` dos eventos) já não vale quando o card seguiu depois dela: etapa nova ou Retomar.
const seguiuDepois = (lidos, i) => lidos.slice(i + 1).some((e) => e.tipo === "etapa" || e.tipo === "retomado");
// A pergunta de desfazer que ainda espera o dono: o card segue travado por ela, sem resposta e sem ter seguido. Senão null.
// É a que a tela e o Telegram mostram como pergunta aberta do card travado (site/servidor/esteira.mjs).
export function perguntaDeDesfazer(card, lidos) {
  if (card?.estado !== "travou" || !Array.isArray(lidos)) return null;
  const i = lidos.findLastIndex((e) => e.tipo === "pergunta" && String(e.dados?.id ?? "").startsWith(PREFIXO_DESFAZER));
  if (i < 0 || seguiuDepois(lidos, i) || lidos.slice(i + 1).some((e) => e.tipo === "resposta" && e.dados?.id === lidos[i].dados.id)) return null;
  return lidos[i];
}
const REPO_INVALIDO = "Escreva o repo como dono/nome.";
const REPO_NAO_ACHEI = "Não achei esse repo. Escreva o nome dele, dono/nome ou o link do GitHub. Para um repo novo, escreva criar e o nome.";
const REPO_REPETIDO = (slugs) => `Há mais de um repo com esse nome: ${slugs.join(", ")}. Escreva dono/nome.`;
// Nome solto na resposta ("meu-app"): procurado nos repos do card e do GitHub, nunca mandado ao gh.
const NOME_SOLTO = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;
const MAX_REPOS_NA_PERGUNTA = 6;
// O Claude marca a opção preferida com "(Recommended)" no rótulo; na conversa a marca não aparece.
const semRecomendada = (t) => t.replace(/\s*\((?:recommended|recomendad[oa])\)/gi, "");
// As respostas com a opção recomendada de cada pergunta, ou null se alguma não tem exatamente uma marcada.
export function recomendadas(perguntas) {
  if (!Array.isArray(perguntas) || !perguntas.length) return null;
  const respostas = {};
  for (const p of perguntas) {
    const marcadas = (p?.options ?? []).filter((o) => typeof o?.label === "string" && semRecomendada(o.label) !== o.label);
    if (marcadas.length !== 1 || typeof p.question !== "string") return null;
    respostas[p.question] = marcadas[0].label;
  }
  return respostas;
}
const CARD_CANCELADO = "Este card foi cancelado. Abra uma Nova conversa para mandar outro pedido.";
const CARD_LIMPO = "Este card terminou há mais de uma semana e o trabalho dele já foi guardado. Abra uma Nova conversa para mandar outro pedido.";
// Falas do agente no meio do trabalho que vão para a conversa: a primeira, e depois uma a cada 2 min, se curtas. O resto fica em
// "Ver passos". Resposta ao dono e fala final não esperam.
const ENTRE_FALAS = 2 * 60_000;
const LIMITE_FALA = 400;
const ESCREVEU_NO_MEIO = (idioma) => `[Painel: o dono escreveu enquanto você trabalha. Antes do próximo passo, responda a ele em texto, ${linguaDe(idioma).direto}. Se ele fez uma pergunta, responda primeiro a ela, direto, com os números do estado abaixo quando servirem. Se é um pedido, diga em uma ou duas frases o que entendeu e o que vai fazer. Depois siga o trabalho já contando com isso.]`;
const PAROU_PARA_OUVIR = "[Painel: o dono te interrompeu para ser ouvido. Largue o que estava fazendo. Antes de usar qualquer ferramenta, responda a ele em texto. Se ele fez uma pergunta, responda primeiro a ela, direto; se é um pedido, diga em uma ou duas frases o que entendeu e o que vai fazer. Depois faça o que ele pediu. Só volte ao trabalho de antes se o pedido dele não mudar isso; se ele pediu para parar, pare e espere.]";
// Sessões com o contexto conhecido guardadas, no máximo: o número da última chamada de cada uma, para a linha do estado.
const MAX_CONTEXTOS = 200;
// Vezes que o card parado reabre por uma mesma mensagem. Passou disso (o Dev acaba sem falar nada), a esteira avisa e desiste.
const MAX_REABERTURAS = 2;
// O despachante na hora espera isto antes de olhar a fila: o que mudou junto (o card na fila, a vaga solta) entra numa volta só.
const ESPERA_DA_FILA = 50;
// Conta do Claude com o login vencido: de quanto em quanto tempo o tique vê se ele voltou, e o teto da espera quando o login parece
// bom e as etapas seguem falhando por ele.
const ESPERA_DO_LOGIN = 5 * 60_000, TETO_DO_LOGIN = 2 * 3_600_000;
// Card em `fazendo` ou `grill` que nada neste processo toca é dado por perdido no segundo tique em que aparece assim, e não antes
// deste prazo: as rotas também chamam o tique, e dois seguidos cairiam no meio de uma troca de etapa.
const PRAZO_DO_PERDIDO = 30_000;
// A mensagem ao card na fila sem nada na frente não ganha linha: a etapa abre em segundos e a responde. Se ela não abrir neste
// prazo (o computador ocupado com outras conversas, uma corrida rara), a mensagem é respondida como a de quem espera.
export const PRAZO_DO_COMECO = 30_000;
// Última linha que o agente da resposta escreve quando o dono pediu para o card parado seguir.
const RETOMAR_NA_RESPOSTA = "[[RETOMAR]]";
// A última linha da resposta dada com o servidor numa fase quando o dono pediu trabalho: a mensagem fica para a etapa seguinte.
const PEDIDO_NA_RESPOSTA = "[[PEDIDO]]";
const PARADOS = ["pr-pronta", "conferir", "feito", "travou", "spec-para-aprovar"];
// Estados em que o card trabalha ou vai trabalhar sozinho: o Parar os segura em `travou` (parado pelo dono).
const ESTADOS_QUE_PARAM = ["fazendo", "grill", "na-fila"];
const JA_TEM_REPO = "Este card já tem repo.";
const SEM_REPO = "Escolha o repo do card antes.";
const SEM_VAGA = "Já há etapas demais rodando. Espere uma acabar.";
const MUDOU = "O card mudou; recarregue.";
const FECHANDO = "A etapa anterior deste card ainda está fechando. Tente de novo em instantes.";
// A resposta que bate nestes 409 fica gravada e espera a vaga (guardarAteAVaga).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ESPERA_A_VAGA = [OUTRO_CARD, SEM_VAGA, FECHANDO];
const CONFLITO_NA_MAIN = "A main mudou no mesmo lugar que este card e deu conflito. Vou arrumar e testar de novo. Quando ficar pronto, toque em Mandar na main outra vez.";
const SEM_MAIN = "Este repo não aceita envio direto na main.";
const NIVEL_FECHADO = "A mudança já está pronta. O nível não muda mais.";
// Card fechado (feito, no ar esperando a conferência, cancelado): o esforço não muda mais. Nos outros estados ele muda.
export const ESTADOS_COM_ESFORCO = Object.freeze(["grill", "spec-para-aprovar", "na-fila", "fazendo", "travou", "pr-pronta"]);
const ESFORCO_FECHADO = "Este card já terminou. O esforço não muda mais.";
const CONTA_FECHADA = "Este card já terminou. A conta não muda mais.";
const SEM_CONTA = "Esta tarefa não usa conta do Claude.";
const CONTA_SUMIU = "Essa conta não existe.";

// Por que a conta do card o segura: 'limite', 'login' ou null. Na fila o motivo diz; no card que travou, o evento `travou`
// guarda de qual conta era o login.
export function contaParada(card, lidos = []) {
  if (ehClaudeCodeOpencode(card.modelo)) return null;
  const conta = card.conta ?? "pessoal";
  if (card.estado === "na-fila") return card.motivo === `limite da conta ${conta}` ? "limite" : card.motivo === `login da conta ${conta} expirado` ? "login" : null;
  return card.estado === "travou" && lidos.findLast((e) => e.tipo === "travou")?.dados?.semLogin === conta ? "login" : null;
}
const NIVEL_SENSIVEL = (assunto) => `Este card mexe em ${assunto}. Ele precisa da conferência completa.`;
const NIVEL_SEM_LISTA = "Não consegui ver tudo o que este card mudou. Ele precisa pelo menos da conferência normal.";
const MAX_SENSIVEIS = 20;
// Repo sem testes detectáveis (comandosDoCard): o card segue como verde, com este aviso no card e a nota na PR.
export const SEM_TESTES = "Não achei testes automáticos neste repo: a checagem não rodou nada.";
// Ticket que não é o último e a volta não mexeu em nada que um teste cubra: a checagem segue verde sem rodar nada.
export const NADA_LIGADO = "Nenhum teste cobre o que esta volta mudou: a checagem não rodou nada. O último ticket roda os testes do card inteiro.";
const LIMITE_PEDIDO = 20_000;
const LIMITE_MENSAGEM = 4000;
const TETO_DA_REPETICAO_MS = 5 * 60_000;
// O gh da VPS roda o CI de novo (`gh run rerun --failed`, escopo workflow): conferido na VPS em 11 dez, portão da entrega 4.
export const RODAR_CI_DE_NOVO = true;
const SEM_RERUN = "O gh da VPS não tem permissão para rodar o CI de novo; a falha voltou direto ao Dev.";
const JA_DECIDIDO = "Esse comentário já foi decidido.";
const SEM_PR_PRONTA = "O card não está com a PR pronta. O comentário continua aqui; mande atender quando ele voltar.";
const COMENTARIOS_DEMAIS = "Os comentários desta PR passam do que o gh do servidor lê de uma vez: o vigia não lê esta PR.";
const DO_VIGIA = ["ci", "comentario", "conflito", "dono"]; // voltas de um card que já tem PR
// Texto de um comentário que vai ao Dev ou à mensagem: cortado para caber no LIMITE_MENSAGEM com o resto da frase.
const LIMITE_COMENTARIO = 3000;
const ALCANCE_MS = 60 * 60_000;
const COMENTARIOS_VISTOS = ["comentario-dono", "comentario-terceiro"];
const COMENTARIOS_DECIDIDOS = ["comentario-atendido", "comentario-ignorado"];
function numeroDoCard(numero) {
  const n = Number(numero);
  if (!Number.isInteger(n) || n <= 0) throw erro(400, "Card inválido.");
  return n;
}

// A pergunta do repo, no formato das perguntas do Claude. `slugs`: os repos já usados e os que o pedido nomeia, sem
// repetir; lista vazia vale (o formulário traz o campo Outro).
function perguntaDoRepo(slugs) {
  const vistos = new Set(), options = [];
  for (const s of slugs) {
    if (vistos.has(s.toLowerCase())) continue;
    vistos.add(s.toLowerCase());
    options.push({ label: s });
  }
  return { header: "Repo", question: PERGUNTA_DO_REPO, options, multiSelect: false };
}

// A resposta da pergunta do repo: dono/nome ou a URL do repo no GitHub. Outra coisa: null.
function repoDaResposta(texto) {
  if (typeof texto !== "string") return null;
  const t = texto.trim();
  const solto = repoValido(t);
  if (solto) return solto;
  const daUrl = /^(?:https?:\/\/)?(?:www\.)?github\.com\//i.test(t) ? reposDoPedido(t) : [];
  return daUrl.length === 1 ? daUrl[0] : null;
}

// Pastas de plugin do Claude Code (`<pasta da conta>/plugins/installed_plugins.json`), a mesma leitura do kit de skills do dono:
// registro sem installPath não conta, arquivo torto vale nenhum.
function pluginsInstalados(pastaConta) {
  try {
    const { plugins } = JSON.parse(readFileSync(join(pastaConta, "plugins", "installed_plugins.json"), "utf8"));
    return Object.values(plugins ?? {}).flatMap((rs) => (Array.isArray(rs) ? rs : [])).map((r) => r?.installPath).filter((p) => typeof p === "string" && p);
  } catch { return []; }
}

// `<base>/**/<nome>/SKILL.md`, sem descer em node_modules nem .git.
function achaNoPlugin(base, nome, fundo = 8) {
  let nivel = [base];
  for (let i = 0; i <= fundo && nivel.length; i++) {
    const proximo = [];
    for (const dir of nivel) {
      let itens;
      try { itens = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const d of itens) {
        if (!d.isDirectory() && !d.isSymbolicLink()) continue;
        if (d.name === "node_modules" || d.name === ".git") continue;
        const sub = join(dir, d.name);
        if (d.name === nome && existsSync(join(sub, "SKILL.md"))) return true;
        proximo.push(sub);
      }
    }
    nivel = proximo;
  }
  return false;
}

// Os lugares que o `claude` sem --restricted lê: as skills da pasta da conta (a extra liga a `skills` na da pessoal,
// contas.mjs), o superpowers do --plugin-dir e os plugins instalados na conta. Por último, as que vêm com o motor
// (vendor/esteira): a instalação nova não tem kit nem plugin. `motor: null` procura só nos lugares da pessoa.
// `pasta`: a pasta do Claude da etapa, quando não é a de uma conta (a do OpenCode, no card DeepSeek).
export function skillExiste(nome, { conta = "pessoal", home = homedir(), superpowers = PASTA_SUPERPOWERS, pasta = null, motor = PASTA_SKILLS_DO_MOTOR } = {}) {
  if (!pasta) try { pasta = pastaDaConta(conta, home); } catch { pasta = pastaDaConta("pessoal", home); }
  if (existsSync(join(pasta, "skills", nome, "SKILL.md"))) return true;
  if (existsSync(join(superpowers, "skills", nome, "SKILL.md"))) return true;
  if (pluginsInstalados(pasta).some((p) => achaNoPlugin(p, nome))) return true;
  return temNoMotor(nome, motor);
}

// As skills da etapa: `faltam` (em lugar nenhum) e `doMotor` (a pessoa não tem, o motor tem; vão à etapa num plugin só com
// elas). As EMBUTIDAS (vêm no binário) nunca são procuradas. `skills`: as que o nível do card usa, se não são todas.
export function procurarSkills(etapa, { conta, home, pasta, motor = PASTA_SKILLS_DO_MOTOR, skills = SKILLS_DA_ETAPA[etapa] ?? [], existe = skillExiste } = {}) {
  const semNaPessoa = skills.filter((n) => !EMBUTIDAS.includes(n) && !existe(n, { conta, home, pasta, motor: null }));
  const doMotor = semNaPessoa.filter((n) => temNoMotor(n, motor));
  return { faltam: semNaPessoa.filter((n) => !doMotor.includes(n)), doMotor };
}
export const skillsQueFaltam = (etapa, opcoes) => procurarSkills(etapa, opcoes).faltam;

const turno = (r) => resumoDoTurno(r?.textos?.length ? r.textos : [r?.texto]);
const textoDoResultado = (r) => turno(r).resposta;

// --resume de uma sessão que o Claude Code não acha: a etapa recomeça do zero, uma vez (probe na VPS e no PC).
const SEM_CONVERSA = /No conversation found/i;
const VIGIA_MS = 5 * 60_000;
const LIMITE_SEM_HORA = 30 * 60_000;
const noDeepseek = (card) => ehClaudeCodeOpencode(card?.modelo);
const ZERADOS = Object.freeze({ volta: 0, semProgresso: 0, falhas: Object.freeze({}) });
const SEM_DISCORDANCIA = "Não há discordância aberta sobre esse achado.";
// Nome simples de imagem dentro de prints/ (a rota do painel só serve esses).
const PRINT = /^[A-Za-z0-9_][A-Za-z0-9._-]*\.(?:png|jpe?g|webp)$/i;
const SECAO_DECISOES = "## Decisões do review";

// "C1", "C1 e C2", "C1, C2 e C3".
const emLista = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}` : xs[0] ?? "");

// Primeiro parágrafo do spec que não é título.
function primeiroParagrafo(texto) {
  return String(texto ?? "").replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !p.startsWith("#")) ?? "";
}

// Corpo da PR do card, em inglês e sem atribuição. `qa` e `review`: o texto do qa.md e do review.md, ou null quando a etapa
// não rodou. `seguranca`: o do seguranca.md, ou null; a PR diz só quantos achados ficaram, sem o texto deles: uma PR pública não
// pode ensinar onde o código é fraco. `decisoes`: os achados que o dono descartou ({ achado, texto }). `link`: o do card (sem ele, montado do domínio).
const daSeguranca = (x) => /^S\d/i.test(String(x?.achado ?? ""));
export function corpoDaPR(card, { spec = "", qa = null, review = null, seguranca = null, decisoes = [], checagem = null, link = "", dominio = "", privado = false } = {}) {
  const d = String(dominio ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const lidoQa = typeof qa === "string" ? lerQa(qa) : null;
  const resumo = lidoQa?.resumo.trim() || primeiroParagrafo(spec) || String(card?.pedido ?? card?.titulo ?? "").trim();
  const partes = ["## Summary", "", resumo, "", "## Acceptance criteria", ""];
  if (lidoQa) {
    for (const c of lidoQa.criterios) partes.push(`- [${c.passou ? "x" : " "}] C${c.numero} ${c.titulo}${c.evidencia ? ` — ${c.evidencia}` : ""}`);
    if (!lidoQa.criterios.length) partes.push("None listed in the QA report.");
  } else {
    const criterios = lerCriterios(spec);
    criterios.forEach((c, i) => {
      const [primeira, ...resto] = c.split("\n");
      partes.push(`${i + 1}. ${primeira}`, ...resto.map((l) => `   ${l}`));
    });
    if (!criterios.length) partes.push("None listed in the spec.");
    partes.push("", "QA was not run.");
  }
  partes.push("", "## Review", "");
  if (typeof review !== "string") partes.push("Review was not run.");
  else {
    const leves = lerReview(review).achados.filter((a) => !a.bloqueante).map((a) => `- ${a.id} ${a.local} — ${a.texto}`);
    const descartados = (decisoes ?? []).filter((x) => !daSeguranca(x)).map((x) => `- Dismissed by the owner: ${x.achado}${x.texto ? ` — ${x.texto}` : ""}`);
    partes.push(...(leves.length || descartados.length ? [...leves, ...descartados] : ["No findings."]));
  }
  if (typeof seguranca === "string") {
    // O texto da falha só vai a repo privado do dono: em repo público ele ensinaria o caminho a qualquer um.
    const achados = lerReview(seguranca, "seguranca").achados, n = achados.length;
    if (n && privado) partes.push("", "## Security review", "", "No open blocking findings.", "", ...achados.filter((a) => !a.bloqueante).map((a) => `- ${a.id} ${a.local} — ${a.texto}`));
    else partes.push("", "## Security review", "", n ? `No open blocking findings. ${n === 1 ? "1 finding is" : `${n} findings are`} recorded on the card.` : "No findings.");
  }
  partes.push("", "## Checks", "", ...linhasDosTestes(checagem));
  const prints = [...new Set((lidoQa?.criterios ?? []).flatMap((c) => c.prints).filter((p) => PRINT.test(p)))];
  if (prints.length) {
    partes.push("", "## Screenshots", "");
    if (d) {
      partes.push(`- [All screenshots (${prints.length})](https://${d}/card/${encodeURIComponent(card?.numero ?? "")}/prints)`);
      partes.push("", "Screenshots are removed 7 days after the card finishes.");
    } else partes.push(...prints.map((p) => `- ${p}`));
  }
  const doCard = String(link ?? "").trim() || (d && card?.conversa ? `https://${d}/conversa?abrir=${encodeURIComponent(card.conversa)}` : "");
  if (doCard) partes.push("", `Card: ${doCard}`);
  return partes.join("\n") + "\n";
}

// A última discordância do Dev e os achados dela que o dono ainda não decidiu.
export function discordanciasAbertas(lidos) {
  let i = -1;
  lidos.forEach((e, k) => { if (e.tipo === "discordancia") i = k; });
  if (i < 0) return [];
  const decididos = new Set(lidos.slice(i + 1).filter((e) => e.tipo === "decisao").map((e) => e.dados?.achado));
  return (lidos[i].dados?.achados ?? []).filter((a) => !decididos.has(a.achado));
}
export { pendentes };
// Os comentários de terceiros na PR que esperam o Atender ou o Ignorar.
export function comentariosAbertos(lidos) {
  const decididos = new Set(lidos.filter((e) => COMENTARIOS_DECIDIDOS.includes(e.tipo)).map((e) => e.dados?.id));
  return lidos.filter((e) => e.tipo === "comentario-terceiro" && !decididos.has(e.dados?.id)).map((e) => e.dados ?? {});
}
// O que a última checagem verde não rodou neste computador, nas frases que o dono já leu no card.
const oQueNaoRodouNaChecagem = (lidos) => (lidos.findLast((e) => e.tipo === "checagem" && e.dados?.ok === true)?.dados.avisos ?? []).map(fraseDoAviso);
// Os testes que a checagem rodou neste `commit`, com resultado verde: { comando, falhas, pulados } (as falhas são as da branch padrão e as
// que só passaram na segunda vez), ou null se nada rodou nele.
export function passouNaChecagem(lidos, commit) {
  const d = lidos.findLast((e) => e.tipo === "checagem")?.dados;
  if (!d?.ok || !d.comando || !commit || d.cabeca !== commit) return null;
  return { comando: d.comando, falhas: [...(d.base?.falhas ?? []), ...(d.instaveis ?? [])], pulados: d.pulados ?? 0 };
}
// Os eventos desde o último começo do Dev.
const desdeODev = (lidos) => lidos.slice(lidos.findLastIndex((e) => e.tipo === "etapa" && e.dados?.etapa === "dev") + 1);
// O Dev fechou, o código dele está no commit e a checagem não acabou (o painel reiniciou no meio): o evento `dev-fechou`, para a volta
// seguir dali em vez de abrir o Dev de novo (23 dez 2026: 12 a 19 min por reinício). Depois dele só vale o que o reinício deixa: o Parar,
// o que travou e o que voltou ao Dev são outra volta.
const DEPOIS_DO_DEV = ["etapa", "checagem", "volta", "respondeu", "parado", "travou", "retomado"];
const devFechado = (lidos) => { const e = lidos.findLast((x) => x.tipo === "dev-fechou" || DEPOIS_DO_DEV.includes(x.tipo)); return e?.tipo === "dev-fechou" ? e.dados : null; };
// Entrega nova em que o código ainda não mudou desde que ela começou, e o Dev ainda não foi avisado disso. Resposta a uma volta não conta:
// ela pode não pedir mudança.
const semTrabalho = (lidos) => !ultimoRetorno(lidos) && !lidos.slice(lidos.findLastIndex((e) => e.tipo === "subcard") + 1)
  .some((e) => e.tipo === "wip" || e.dados?.semMudanca || (["checagem", "dev-fechou"].includes(e.tipo) && e.dados?.mudou));
const SEM_MUDANCA = "[Painel: você encerrou e nenhum arquivo do código mudou nesta entrega. Ajudante aberto para quando você encerra, e o que ele não gravou se perde. Faça agora, nesta conversa, o que falta. Se a entrega não pede mudança no código, não mude nada: diga por quê em uma frase e encerre.]";
const decisoesDe = (lidos) => lidos.filter((e) => e.tipo === "decisao").map((e) => e.dados ?? {});
// Os achados que o dono descartou, no formato do review (o casamento é por local + texto, etapas.semDescartados).
const descartadosDe = (lidos) => decisoesDe(lidos).filter((x) => x.decisao === "descartar")
  .map((x) => ({ id: x.achado, bloqueante: true, local: x.local ?? "", texto: x.descricao ?? "" }));

// Os não bloqueantes do commit `cabeca` que o dono não descartou: [{ etapa, itens }].
const levesEmAberto = (card, lidos, ligadas, cabeca) => {
  const fora = descartadosDe(lidos);
  return levesDoCommit({ card, lidos, ligadas, cabeca }).map((l) => ({ ...l, itens: semDescartados(l.itens, fora) })).filter((l) => l.itens.length);
};
// O que sobrou da revisão na PR aberta, para o dono decidir (arrumar antes ou mandar assim): { commit, total, leves }, ou null.
export function sobrasDaPR(card, lidos, ligadas = ESTEIRA_PADRAO.etapas) {
  if (card.estado !== "pr-pronta") return null;
  const commit = commitDaPR(lidos), leves = levesEmAberto(card, lidos, ligadas, commit);
  const total = leves.reduce((n, l) => n + l.itens.length, 0);
  return total ? { commit, total, leves } : null;
}

// A foto do último começo novo da `etapa`, se desde ele só houve começos desta mesma etapa (nenhum Dev nem outra etapa). O Review e a
// Segurança são a mesma: rodam juntos, na mesma worktree.
function fotoAnterior(lidos, etapa) {
  const grupo = DA_REVISAO.includes(etapa) ? DA_REVISAO : [etapa];
  for (let i = lidos.length - 1; i >= 0; i--) {
    const e = lidos[i];
    if (e.tipo !== "etapa") continue;
    if (!grupo.includes(e.dados?.etapa)) return null;
    if (e.dados?.nova && Array.isArray(e.dados.foto)) return e.dados.foto;
  }
  return null;
}

// O card já está na fase de QA e Review: houve começo de QA ou Review, ou a PR, depois da última troca de ticket. O Dev
// então olha o card inteiro, mesmo depois de uma checagem vermelha.
// Por que a volta do Dev que retoma a sessão começa: "checagem" (a vermelha veio depois do último começo de etapa), "ticket"
// (o ticket anterior passou depois dele) ou null (outro retomar: reinício, limite, Retomar), que manda o pedido inteiro.
function continuacaoDe(lidos, retorno) {
  const comeco = lidos.findLastIndex((e) => e.tipo === "etapa");
  if (retorno?.origem === "checagem" && lidos.findLastIndex((e) => e.tipo === "volta" && e.dados?.origem === "checagem") > comeco) return "checagem";
  if (!retorno && lidos.findLastIndex((e) => e.tipo === "subcard") > comeco) return "ticket";
  return null;
}

function faseDeConferencia(lidos) {
  const desde = lidos.findLastIndex((e) => e.tipo === "subcard");
  return lidos.slice(desde + 1).some((e) => e.tipo === "pr" || (e.tipo === "etapa" && CONFERENCIAS.includes(e.dados?.etapa)));
}

// O qa.md, review.md ou design.html de antes de um começo novo da etapa vira <etapa>-volta-<volta>.<ext> (com -2, -3 se
// já existe): o arquivo velho não passa no pronta por uma rodada que não gravou nada. Devolve o destino, ou null.
function arquivarRelatorio(pasta, etapa, volta, ext = "md") {
  const atual = join(pasta, `${etapa}.${ext}`);
  if (!existsSync(atual)) return null;
  let destino = join(pasta, `${etapa}-volta-${volta}.${ext}`);
  for (let i = 2; existsSync(destino); i++) destino = join(pasta, `${etapa}-volta-${volta}-${i}.${ext}`);
  renameSync(atual, destino);
  return destino;
}

// Acrescenta a linha na seção de decisões do review do decisoes.md (cria a seção no fim se ela não existe).
function anotarDecisao(pasta, linha) {
  const arquivo = join(pasta, "decisoes.md");
  let texto = "";
  try { texto = readFileSync(arquivo, "utf8"); } catch { /* sem arquivo: nasce com a seção */ }
  const linhas = texto.replace(/\r\n/g, "\n").replace(/\n*$/, "").split("\n");
  let ini = linhas.findIndex((l) => l.trim() === SECAO_DECISOES);
  if (ini < 0) {
    if (linhas.length && linhas.at(-1) !== "") linhas.push("");
    linhas.push(SECAO_DECISOES);
    ini = linhas.length - 1;
  }
  let fim = linhas.findIndex((l, k) => k > ini && /^##\s/.test(l));
  if (fim < 0) fim = linhas.length;
  while (fim > ini + 1 && linhas[fim - 1].trim() === "") fim--;
  linhas.splice(fim, 0, ...(fim === ini + 1 ? ["", linha] : [linha]));
  writeFileSync(arquivo, linhas.join("\n").replace(/^\n+/, "") + "\n");
}

// As discordâncias do Dev (`Discordo de R<n>: ...` ou S<n>, na resposta final) que casam com um achado da revisão que voltou (ainda
// aberto, mesmo com uma checagem vermelha depois dele).
function discordanciasDe(resultado, retorno) {
  const review = voltaDoReview(retorno);
  if (!review) return [];
  const itens = Array.isArray(review.itens) ? review.itens : [];
  const final = resultado?.textos?.length ? resultado.textos.at(-1) : resultado?.texto;
  const vistos = new Set();
  const casadas = [];
  for (const d of lerDiscordancias(final)) {
    const item = itens.find((i) => String(i?.id ?? "").toUpperCase() === d.achado);
    // Um leve que o Dev deixou de lado não para o card.
    if (!item || item.bloqueante === false || vistos.has(d.achado)) continue;
    vistos.add(d.achado);
    casadas.push({ achado: d.achado, motivo: d.motivo, local: item.local ?? "", texto: item.texto ?? "" });
  }
  return casadas;
}

// A instalação das dependências (`preparo`) que falhou por causa do computador, não do repo: o que faltou, em palavras, ou null.
const SEM_REDE = /\b(?:ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ERR_SOCKET_TIMEOUT)\b/;
const SEM_DISCO = /\bENOSPC\b|no space left on device/i;
function faltouNoComputador(r) {
  if (r?.ok !== false || r.fase !== "preparo") return null;
  return SEM_DISCO.test(r.saida) ? "acabou o espaço em disco" : SEM_REDE.test(r.saida) ? "a internet ou o servidor de pacotes não respondeu" : null;
}

export function criarEsteira({
  raiz, banco, claudeCode, ciclo, sincronizar, conversas, agora = () => Date.now(), registrarPasso = () => {},
  durante = (fn) => fn(), limites = { ler: lerLimites }, checagem = { rodarChecagem, checagemDoBrain }, base = { rodarNaBase }, env = process.env, home = homedir(),
  segredos = segredosPadrao, prazoDaPergunta = PRAZO_DA_PERGUNTA, avisos = null, github = null, rodarCiDeNovo = RODAR_CI_DE_NOVO, deploy = null,
  detectar = detectarComandos, fotografar = verTela, vagas = null, recursos = medirRecursos, skillsDoMotor = PASTA_SKILLS_DO_MOTOR, matarOrfao = null,
  temporizador = { definir: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, limpar: (t) => clearTimeout(t) },
}) {
  // numero -> rodada viva { numero, etapa, comDono, parar, controle, despacho, encerrada }. Uma reserva da criação
  // (chave Symbol) conta como etapa com o dono trabalhando; a do tique (chave = número do card) segura a vaga dele
  // enquanto a checagem da base roda.
  // Avisa quando o commit de um card entrou em produção; sem o leitor do deploy não há o que olhar.
  const noAr = deploy ? criarNoAr({ banco, deploy, avisos, agora }) : null;
  const vivas = new Map();
  // Cards parados com uma resposta em andamento: um turno por card, e a mensagem que chega no meio espera ele acabar.
  const respondendoParado = new Set();
  // Cards com uma resposta entre etapas em curso (responderEntreEtapas): uma por vez. numero -> { id da mensagem, acabou }.
  const respondendoAgora = new Map();
  // A etapa que abre espera essa resposta entrar antes de ler as mensagens: sem isso ela via a mesma ainda aberta e respondia de
  // novo. Com teto: um turno de resposta preso não segura o card.
  async function esperarResposta(numero) {
    const emCurso = respondendoAgora.get(numero);
    if (!emCurso) return;
    let relogio;
    await Promise.race([emCurso.acabou, new Promise((ok) => { relogio = setTimeout(ok, ESPERA_DA_RESPOSTA); })]);
    clearTimeout(relogio);
  }
  // numero -> os turnos só de resposta (turnoDeResposta) que rodam agora: o Parar os corta.
  const respostasVivas = new Map();
  // Contexto (tokens) da última chamada de cada sessão do claude, enquanto o processo do painel vive: a volta que retoma a
  // sessão já começa sabendo. Sem número (DeepSeek manda zerado), a sessão não entra.
  const contextos = new Map();
  const guardarContexto = (sessao, n) => {
    if (!sessao || !Number.isFinite(n) || n <= 0) return;
    contextos.delete(sessao); contextos.set(sessao, n);
    while (contextos.size > MAX_CONTEXTOS) contextos.delete(contextos.keys().next().value);
  };
  // A linha do estado da rodada viva: ticket, etapa e contexto da sessão, se o Claude Code o contou.
  const estadoDa = (entrada) => linhaDoEstado({ ...entrada.posicao, contexto: contextos.get(entrada.sessao) });
  // numero -> processos `claude` do card que ainda não fecharam. Uma rodada encerrada sai de `vivas` na hora, mas o
  // processo só fecha depois: até lá, nada abre outra rodada do mesmo card (mesma sessão).
  const rodando = new Map();
  const fechando = (numero) => (rodando.get(numero) ?? 0) > 0;
  // numero -> última vez que o vigiarFechadas perguntou ao GitHub.
  const vigiados = new Map();
  // numero -> última leitura do vigiarPRs; repo -> { alcance, ate }: o alcancaRepo guardado por 1 h.
  const lidasPR = new Map();
  const alcances = new Map();
  const mandando = new Set();
  // numero -> a troca de nível em andamento (trocarNivel): a PR espera ela acabar antes de abrir.
  const trocas = new Map();
  // `numero:achado` com decisão em andamento (decidirAchado).
  const decidindo = new Set();
  // Cards com o dono que o recuperar não reabriu por falta de vaga: o tique os reabre quando a vaga dele fica livre.
  const presos = new Set();
  let tiqueVivo = null;
  // numero -> Map(id -> { resolver, timer, entrada }): as perguntas abertas de cada card.
  const perguntas = new Map();
  // Tudo que roda em segundo plano (rodadas, expirações): o `ocioso` espera acabar.
  const emVoo = new Set();
  const acompanhar = (p) => { emVoo.add(p); p.finally(() => emVoo.delete(p)); return p; };

  const esteiraDe = (agente) => lerAgentes(raiz)[agente]?.esteira ?? null;
  const freiosDe = (agente) => esteiraDe(agente)?.freios ?? ESTEIRA_PADRAO.freios;
  const ligadasDe = (agente) => esteiraDe(agente)?.etapas ?? ESTEIRA_PADRAO.etapas;
  // As etapas ligadas neste começo, gravadas no evento: a barra do card conta por elas, e não pelo Configurar de depois (progresso.mjs).
  const listaDasLigadas = (agente) => { const l = ligadasDe(agente); return ETAPAS.filter((e) => ligada(l, e)); };
  const temPergunta = (entrada) => [...(perguntas.get(entrada.numero)?.values() ?? [])].some((p) => p.entrada === entrada);
  const soltar = (entrada) => { if (vivas.get(entrada.numero) === entrada) { vivas.delete(entrada.numero); vagaLiberou(); } };
  // A vaga acabou de liberar: a rodada saiu (terminou, foi parada, cedeu a vez), o processo fechou ou a etapa com o dono parou
  // numa pergunta. Os presos (a resposta que esperou a vaga, o card que o recuperar não reabriu) tentam entrar na hora, sem
  // esperar o próximo tique. Quem entra segue a regra do reabrirPresos: uma etapa por vez com o dono.
  let reabrindo = null, reabrirDeNovo = false;
  function reabrirAgora() {
    if (reabrindo) { reabrirDeNovo = true; return reabrindo; }
    reabrindo = acompanhar((async () => {
      await null; // nunca no meio de quem soltou a vaga: depois que ele termina o que é síncrono
      try {
        // A vaga que liberou durante a volta ganha mais uma (no máximo 3): uma etapa que falha ao abrir também solta a vaga, e
        // sem o teto ela chamaria outra volta para sempre.
        for (let i = 0; i < 3 && (i === 0 || reabrirDeNovo) && presos.size; i++) { reabrirDeNovo = false; await reabrirPresos(); }
      } catch (e) { console.error(`esteira: não reabri os cards que esperavam a vaga: ${e?.message ?? e}`); }
      finally { reabrindo = null; }
    })());
    return reabrindo;
  }
  function vagaLiberou() { if (presos.size) reabrirAgora(); despertar(); }
  // A fila anda na hora: quando um card entra na fila ou uma vaga libera (a etapa acabou, o processo fechou, a resposta entre
  // etapas terminou), o despachante roda logo, sem esperar o relógio de 1 min, que fica de rede. `podeNaHora`: a conferência do
  // painel (módulo ligado, Acesso completo), ligada por ele depois do recuperar (naHora); sem ela, só o relógio despacha. Uma volta
  // por vez: o que pede outra no meio ganha mais uma (no máximo 3 seguidas, para um card que volta à fila na hora não girar
  // sozinho). As regras de vagas e freios são as do despachar; a reserva sem await entre a conferência e a ocupação vale com o tique
  // rodando junto.
  let podeNaHora = null, despertando = null, despertarDeNovo = false;
  // Cards que o despachante pegou e voltaram à fila com 409: só o tique os tenta de novo.
  const voltaram = new Set();
  function despertar() {
    if (!podeNaHora) return null;
    if (despertando) { despertarDeNovo = true; return despertando; }
    despertando = acompanhar((async () => {
      // Depois de quem chamou terminar o que é síncrono (soltar, o mudar que pôs o card na fila).
      await new Promise((ok) => { setTimeout(ok, ESPERA_DA_FILA).unref?.(); });
      try {
        for (let i = 0; i < 3 && (i === 0 || despertarDeNovo); i++) {
          despertarDeNovo = false;
          if (!podeNaHora?.()) break;
          await despacharFila(new Date(agora()), { naHora: true });
        }
      } catch (e) { console.error(`esteira: a fila não andou na hora: ${e?.message ?? e}`); }
      finally { despertando = null; }
    })());
    return despertando;
  }
  // O card que só espera o intervalo entre duas partidas entra quando ele acaba, sem esperar o relógio de 1 min.
  let daPartida = null;
  const despertarEm = (ms) => { if (podeNaHora) daPartida ??= temporizador.definir(() => { daPartida = null; despertar(); }, ms); };
  // Toda troca de estado do card passa por aqui: o aviso do Telegram sai quando o card ENTRA em pr-pronta ou travou (o estado de
  // antes vem do próprio UPDATE). O card já mudou; o envio não é esperado nem repetido, e a falha vira o evento aviso-falhou.
  const mudar = async (bancoDe, numero, campos, opcoes) => {
    const { calado, ...resto } = opcoes ?? {}; // calado: o card volta a pr-pronta sem novidade (só respondeu ao dono)
    const r = await mudarComAntes(bancoDe, numero, campos, { ...resto, fatos: !calado });
    if (!r) return null;
    // Entrou na fila: o despachante olha já.
    if (r.depois.estado === "na-fila" && r.antes !== "na-fila") despertar();
    if (avisos && !calado && r.antes !== r.depois.estado && (r.depois.estado === "pr-pronta" || r.depois.estado === "travou")) {
      acompanhar(Promise.resolve().then(() => avisos.depois(r.antes, r.depois)).then(
        (a) => (a?.erro ? anotar(numero, "aviso-falhou", { erro: a.erro }) : undefined),
        (e) => anotar(numero, "aviso-falhou", { erro: String(e?.message ?? e) })));
    }
    // Entrou em spec-para-aprovar: com `avisos.plano` (o do painel), o dono que toca o card pelo Telegram é avisado por lá.
    if (avisos?.plano && !calado && r.antes !== r.depois.estado && r.depois.estado === "spec-para-aprovar") {
      acompanhar(Promise.resolve().then(() => avisos.plano(r.depois)).then(
        (a) => (a?.erro ? anotar(numero, "aviso-falhou", { erro: a.erro }) : undefined),
        (e) => anotar(numero, "aviso-falhou", { erro: String(e?.message ?? e) })));
    }
    // Entrou em conferir: o dono é avisado com o que falta (o aviso do merge no ar sai pelo no-ar, como no feito).
    if (avisos?.dizer && !calado && r.antes !== r.depois.estado && r.depois.estado === "conferir") {
      acompanhar(Promise.resolve().then(() => avisos.dizer(`Conferir no ar: ${r.depois.titulo} (${r.depois.repo}): ${r.depois.motivo}`, r.depois.conversa, { evento: "conferir" })).then(
        (a) => (a?.erro ? anotar(numero, "aviso-falhou", { erro: a.erro }) : undefined),
        (e) => anotar(numero, "aviso-falhou", { erro: String(e?.message ?? e) })));
    }
    return r.depois;
  };
  const anotar = (numero, tipo, dados) => evento(banco, numero, tipo, dados).catch((e) => console.error(`esteira: evento ${tipo} do card ${numero} falhou: ${e.message}`));
  // A fala que responde ao dono vai também ao Telegram quando ele escreveu ao card por lá (`avisos.resposta`, só o do painel). Não é esperada.
  const responderNoTelegram = (card, fala) => {
    if (!avisos?.resposta) return;
    acompanhar(Promise.resolve().then(() => avisos.resposta(card, fala)).then(
      (a) => (a?.erro ? anotar(card.numero, "aviso-falhou", { erro: a.erro }) : undefined),
      (e) => anotar(card.numero, "aviso-falhou", { erro: String(e?.message ?? e) })));
  };
  // Linha de andamento na conversa do card: um evento, nunca uma mensagem (a tela só recebe as últimas mensagens).
  const dizer = (numero, chave, texto, extra = {}) => anotar(numero, "andamento", { chave, texto: mascarar(texto, segredos()), ...extra });
  // numero -> { nome, texto, desde, parar }: o que o servidor faz agora no card, entre um processo e outro. Some quando `fn` acaba ou
  // lança. `fn` recebe o sinal da fase: o Parar o aborta, também quando nenhuma rodada é dona da fase (a PR do Retomar).
  const fases = new Map();
  async function naFase(numero, nome, fn) {
    const f = { nome, texto: FASES[nome], desde: agora(), parar: new AbortController() };
    fases.set(numero, f);
    // Segura a publicação, que cortaria a fase no meio; uma que já espera há muito passa na frente (`cede`, ocupado.mjs).
    try { return await durante(() => fn(f.parar.signal), { cede: true }); } finally { if (fases.get(numero) === f) fases.delete(numero); }
  }
  // O sinal da rodada e o da fase juntos: qualquer um dos dois corta.
  const juntos = (...sinais) => { const s = sinais.filter(Boolean); return s.length > 1 ? AbortSignal.any(s) : s[0]; };
  // A conversa do card ganha o nome novo só se ainda tem o antigo (o dono pode ter renomeado). Nunca lança.
  const renomearConversa = async (card, de) => {
    try { await conversas.renomear?.(card.pessoa, card.conversa, card.titulo, { de }); }
    catch (e) { if (e?.status !== 404) console.error(`esteira: conversa do card ${card.numero} não mudou de nome: ${e?.message ?? e}`); }
  };
  const nomesDe = (anexos) => (anexos?.length ? { anexos: anexos.map((a) => ({ nome: basename(a) })) } : {});
  // true se a fala entrou: só ela vale como resposta ao dono.
  // `extra`: marcas da mensagem que a tela lê (`andamento`: fala do meio do trabalho, que o chat põe dentro do bloco de trabalho).
  // O que o painel mesmo escreve na conversa já entra na língua da pessoa. As marcas que a tela procura pelo texto ("_Parado a pedido._") não.
  const idiomaDe = (card) => idiomaDaPessoa(raiz, card?.pessoa);
  const painelDiz = (card, texto) => naConversa(card, "assistant", fraseEm(idiomaDe(card), texto));
  const naConversa = async (card, role, texto, anexos = [], extra = {}) => {
    try { await conversas.registrar(card.pessoa, { id: card.conversa, agente: card.agente, mensagens: [{ role, texto: mascarar(texto, segredos()), quando: agora(), ...nomesDe(anexos), ...extra }] }); return true; }
    catch (e) { console.error(`esteira: conversa do card ${card.numero} não gravou: ${e.message}`); return false; }
  };

  // As mensagens do dono dentro de uma rodada. `noPedido`: ids que foram no texto que abriu o processo. `espera`: chegaram antes de
  // ele abrir. `enviadas`: entraram no meio. `aLer`: enviadas que o modelo ainda não leu. `lidas`: lidas e sem resposta; a próxima
  // fala responde a todas. `dadas`: todas as que este processo já recebeu, para nenhuma ir duas vezes. `ouvindo`: a próxima fala
  // vai para a conversa mesmo sem mensagem. `interrompida`: o turno foi cortado, o que vier dele não é resposta. `turnoFechado`: o
  // último turno acabou e nada veio depois: o que está em `lidas` não foi lido. `ditas` e `falouEm`: o que já foi para a conversa e
  // quando. `gravando`: as falas em fila, na ordem.
  const ouvidos = () => ({
    noPedido: [], espera: [], enviadas: [], aLer: [], lidas: [], dadas: new Set(), ouvindo: false, interrompida: false, turnoFechado: false, ditas: new Set(), falouEm: null, gravando: null,
  });

  function mandar(entrada, m, jaNaHora = false) {
    const nota = notaDeQuemNaoMuda(entrada.etapa);
    if (jaNaHora) entrada.controle.interromper();
    const estado = estadoDa(entrada);
    // O id e o texto do dono vão junto: o rodarEtapa grava onde ele a leu e cobra a resposta dela (site/servidor/meio-do-turno.mjs).
    if (entrada.controle.enviar(`${m.texto}\n\n${jaNaHora ? PAROU_PARA_OUVIR : ESCREVEU_NO_MEIO(idiomaDe(entrada))}${nota}${estado ? `\n${estado}` : ""}`, m.id, m.texto) !== true) return false;
    if (jaNaHora) entrada.interrompida = true;
    entrada.dadas.add(m.id); entrada.enviadas.push(m); entrada.aLer.push(m.id);
    return true;
  }

  // A mensagem para a rodada viva do card, se houver: true se o processo já a tem. Com ele ainda abrindo, ela espera e entra quando
  // abrir. Pode ser chamada de novo com a mesma mensagem (antes e depois de gravar o evento): ela entra uma vez.
  // Quem ouve o dono na rodada viva do card: na revisão com dois lados, o primeiro que ainda não acabou.
  const quemOuve = (entrada) => (entrada?.par ? [entrada, entrada.par].find((x) => !x.fechado) ?? entrada : entrada);

  function oferecer(numero, m, jaNaHora = false) {
    const entrada = quemOuve(vivas.get(numero));
    if (!entrada?.dadas || entrada.encerrada) return false;
    if (entrada.dadas.has(m.id)) return true;
    if (entrada.controle) return mandar(entrada, m, jaNaHora);
    if (!entrada.espera.some((x) => x.id === m.id)) entrada.espera.push(m);
    return false;
  }

  // Grava a mensagem e a entrega a quem puder ler. O evento entra entre as duas ofertas: a rodada que nascer no meio ou o lê nos
  // eventos, ou recebe a segunda oferta.
  async function receber(numero, m, jaNaHora = false) {
    const entregue = oferecer(numero, m, jaNaHora);
    const dados = { id: m.id, texto: m.texto, entregue };
    // Já entregue, o erro de banco não vira erro para o dono: ele mandaria de novo o que o agente já leu.
    if (entregue) await anotar(numero, "mensagem", dados); else await evento(banco, numero, "mensagem", dados);
    return entregue || oferecer(numero, m, jaNaHora);
  }

  // Uma fala do agente na conversa, na ordem, com a marca das mensagens que ela responde. Se a conversa não gravou, elas seguem
  // sem resposta. Fala que não responde ninguém é andamento ("Rodando os testes."): vai marcada, e o chat a mostra no bloco.
  function falar(card, entrada, fala, ids) {
    entrada.ditas.add(fala);
    entrada.falouEm = agora();
    const antes = entrada.gravando;
    entrada.gravando = acompanhar((async () => {
      await antes;
      if (await naConversa(card, "assistant", fala, [], ids.length ? {} : { andamento: true })) { if (ids.length) { await anotar(card.numero, "respondida", { ids }); responderNoTelegram(card, fala); } }
      else { entrada.ditas.delete(fala); entrada.lidas.unshift(...ids); }
    })());
  }

  // Fala de andamento que pode ir agora. No Grill, nenhuma: ali ele conversa por perguntas.
  const podeContar = (entrada, fala) => entrada.etapa !== "grill" && fala.length <= LIMITE_FALA && !entrada.ditas.has(fala)
    && (entrada.falouEm === null || agora() - entrada.falouEm >= ENTRE_FALAS);

  // Os eventos do processo. A mensagem do meio do trabalho é lida quando o passo em curso acaba, ou no turno seguinte; a primeira
  // fala depois disso é a resposta.
  function ouvir(card, entrada, e) {
    if (entrada.encerrada) return;
    // Cada chamada da conversa principal traz o contexto que mandou ao modelo (subagente não vem aqui).
    if (e.tipo === "modelo" && e.fase === "fim") guardarContexto(entrada.sessao, (e.entrada ?? 0) + (e.cacheLido ?? 0) + (e.cacheEscrito ?? 0));
    const leu = () => entrada.lidas.push(...entrada.aLer.splice(0));
    const dizerSe = (texto, pode) => {
      // O relatório de quem revisa não é fala: vai para o arquivo, e a tela o mostra no bloco dela.
      const fala = turno({ texto: entrada.revisor ? semRelatorio(texto) : texto }).resposta;
      if (!fala || (!entrada.ouvindo && !entrada.lidas.length && !pode(fala))) return;
      entrada.ouvindo = false;
      falar(card, entrada, fala, entrada.lidas.splice(0));
    };
    // A resposta do turno curto que o rodarEtapa rodou para a mensagem lida e deixada sem resposta: vai sempre, como resposta a ela.
    if (e.tipo === "texto" && e.respostaAoMeio === true) {
      const fala = turno({ texto: e.texto }).resposta;
      if (fala && !entrada.ditas.has(fala)) falar(card, entrada, fala, (Array.isArray(e.ids) ? e.ids : []).filter((x) => typeof x === "string"));
      return;
    }
    if (e.tipo === "turno") {
      // A última fala do último turno é o `concluir` que grava; se ainda há mensagem por ler, vem outro turno e esta sairia perdida.
      if (e.texto) dizerSe(e.texto, (fala) => entrada.aLer.length > 0 && !entrada.ditas.has(fala));
      leu();
      entrada.interrompida = false; entrada.turnoFechado = true;
      return;
    }
    entrada.turnoFechado = false;
    if (entrada.interrompida) return;
    if (e.tipo === "passo" && e.fase === "fim") leu();
    else if (e.tipo === "texto") dizerSe(e.texto, (fala) => podeContar(entrada, fala));
  }

  // A última medida do computador (despacharFila), para o teto de cards; e o último card que partiu em segundo plano.
  let maquina = null, partida = null;
  // Quantos `claude` uma rodada usa: a revisão com os dois lados juntos conta dois até um deles acabar.
  const processosDe = (v) => (v.juntos && !v.fechado && !v.par?.fechado ? 2 : 1);
  const somaDos = (lista) => lista.reduce((s, v) => s + processosDe(v), 0);
  // Processos de outros cards que saíram de `vivas` e ainda não fecharam.
  const fechandoFora = (menos) => [...rodando.keys()].filter((n) => n !== menos && !vivas.has(n)).length;

  // Vagas: em segundo plano, até `freios.processos` processos e o teto de cards deste computador (tetoDeCards); com o dono, 1, que o
  // segundo plano não ocupa. A outra etapa com o dono parada numa pergunta cede a vaga (devolvida para quem chama encerrar);
  // trabalhando, recusa. Síncrona: quem chama ocupa a vaga sem await.
  function conferirVaga(numero, comDono, freios) {
    const outras = [...vivas.values()].filter((v) => v.numero !== numero);
    let ceder = [];
    if (comDono) {
      ceder = outras.filter((v) => v.comDono);
      if (ceder.some((v) => v.reserva || !temPergunta(v))) throw erro(409, OUTRO_CARD);
    }
    const resto = outras.filter((v) => !ceder.includes(v));
    // Sem vaga global a recusa sai antes de devolver `ceder`: quem chama só preempta com o retorno, então nunca mata outra rodada.
    if (vagas && vagas.livres() < 1) throw erro(409, SEM_VAGA);
    if (comDono ? freios.processos < 2 && resto.length > 0 : somaDos(resto) >= freios.processos || resto.filter((v) => !v.comDono).length >= tetoDeCards(maquina, freios.processos)) throw erro(409, SEM_VAGA);
    return ceder;
  }

  function fecharPerguntas(entrada) {
    const abertas = perguntas.get(entrada.numero);
    if (!abertas) return [];
    const ids = [];
    for (const [id, p] of abertas) {
      if (p.entrada !== entrada) continue;
      temporizador.limpar(p.timer);
      abertas.delete(id);
      ids.push(id);
      p.resolver(null);
    }
    if (!abertas.size) perguntas.delete(entrada.numero);
    return ids;
  }

  // Preempção, pergunta expirada ou cancelamento: a vaga sai na hora e o processo é abortado. O card não muda aqui.
  function encerrar(entrada, motivo) {
    if (entrada.encerrada) return [];
    entrada.encerrada = motivo;
    // Aborta antes de soltar as perguntas: a resposta null que elas recebem não vira um deny no stdin de quem já morre.
    entrada.parar.abort();
    soltar(entrada);
    return fecharPerguntas(entrada);
  }

  // Os arquivos do card no brain; o que não foi (brain ocupado, design.html fora do formato, erro) vira aviso no card.
  async function publicarNoBrain(card) {
    try {
      const r = await publicar(raiz, card, { sincronizar });
      if (r.commit === "pendente") await anotar(card.numero, "aviso", { texto: "O brain estava ocupado; os arquivos do card entram no próximo commit.", interno: true });
      for (const p of r.pulados ?? []) await anotar(card.numero, "aviso", { texto: `Não publiquei o ${p.arquivo} no brain: ${p.motivo}.`, interno: true });
    } catch (e) { await anotar(card.numero, "aviso", { texto: `Não publiquei os arquivos do card no brain: ${e.message}`, interno: true }); }
  }

  // `calado`: sem o aviso de "Travou" (quem trava manda outro aviso no lugar, como a pergunta de desfazer).
  // `semLogin`: a conta cujo login venceu, para a tela oferecer a troca (contaParada).
  async function travar(numero, motivo, despacho, extra = {}, { calado = false, semLogin = null } = {}) {
    const c = await mudar(banco, numero, { ...extra, estado: "travou", motivo }, { despacho, calado });
    if (c) await anotar(numero, "travou", { motivo, ...(semLogin && { semLogin }) });
    return c;
  }

  // Limite da assinatura: o card volta à fila para quando a janela renova, com a mesma sessão. Não conta como volta.
  // Sem `voltaEm` (o CLI nem sempre manda): a janela cheia que renova por último no limites.json da conta; sem nenhuma,
  // daqui a 30 min. Nunca null: com retomarEm null o tique tentaria de novo a cada volta do relógio.
  function quandoVolta(card, limite) {
    if (Number.isFinite(limite?.voltaEm)) return new Date(limite.voltaEm);
    const ms = agora();
    let registro = null;
    // O DeepSeek não usa a assinatura: a janela da conta não diz nada sobre ele.
    if (!noDeepseek(card)) try { registro = limites?.ler(raiz)?.[card.conta ?? "pessoal"] ?? null; } catch { /* sem registro */ }
    return new Date(limiteDaConta(registro, ms) ?? ms + LIMITE_SEM_HORA);
  }

  // Rodada do Dev que para (limite): o que está na worktree vira commit WIP local, para a próxima volta não perder nada.
  async function temWipSemChecagem(numero) {
    const lidos = await eventos(banco, numero);
    return lidos.slice(lidos.findLastIndex((e) => e.tipo === "checagem") + 1).some((e) => e.tipo === "wip");
  }

  async function guardarWip(card, despacho) {
    if (card.etapa !== "dev" || typeof ciclo.salvarWip !== "function" || ehOBrain(card.repo)) return;
    try {
      const r = await ciclo.salvarWip({ conversa: card.conversa, titulo: card.titulo });
      if (r?.mudou) await anotar(card.numero, "wip", { etapa: "dev", commit: r.commit ?? null });
      else if (r?.erro) await anotar(card.numero, "aviso", { texto: `Não consegui guardar o trabalho do Dev como WIP: ${mascarar(r.erro, segredos())}`, interno: true });
    } catch { /* o limite segue: o que ficou na worktree continua lá */ }
  }

  // O dono trocou a conta com a etapa rodando na outra: o limite e o login da antiga não seguram o card. Volta à fila na hora,
  // na mesma sessão (o histórico é um só para todas as contas, ops/claude-code/contas.mjs). null: a conta é a mesma.
  async function seTrocouDeConta(numero, usada, despacho) {
    const c = await lerCard(banco, numero);
    if (!c || c.despacho !== despacho || noDeepseek(c) || contaDe(c) === usada) return null;
    await guardarWip(c, despacho);
    const na = await mudar(banco, numero, { estado: "na-fila", retomarEm: null, motivo: null, retomar: true }, { despacho });
    if (na) await anotar(numero, "andamento", { texto: trocadaJa(contaDe(c)) });
    return na;
  }

  // `usada`: a conta em que o processo que parou rodava.
  async function porLimite(card, limite, despacho, usada = contaDe(card)) {
    const trocado = await seTrocouDeConta(card.numero, usada, despacho);
    if (trocado) return trocado;
    await guardarWip(card, despacho);
    const voltaEm = quandoVolta(card, limite);
    const motivo = noDeepseek(card) ? "limite do OpenCode" : `limite da conta ${card.conta ?? "pessoal"}`;
    const c = await mudar(banco, card.numero, { estado: "na-fila", retomarEm: voltaEm, motivo, retomar: true }, { despacho });
    if (c) await anotar(card.numero, "limite", { voltaEm: voltaEm?.toISOString() ?? null });
    return c;
  }

  // A resposta que a esteira deu no lugar do dono: a pergunta e a escolha viram falas, como na resposta dele.
  async function contarQueSeguiu(card, respostas) {
    for (const pergunta of Object.keys(respostas)) await naConversa(card, "assistant", perguntaEm(idiomaDe(card), pergunta));
    await painelDiz(card, LINHAS.semResposta(Math.round(prazoDaPergunta / 60_000), Object.values(respostas).map(semRecomendada)));
  }

  // Com o card rodando sozinho, o dono não está olhando: a pergunta vai ao Telegram. Uma falha de envio vira evento, como nos outros avisos.
  // Com `avisos.pergunta` (o do painel), ela vai também quando o dono toca o card pelo Telegram, com as opções, pelo bot do agente.
  function avisarPergunta(card, lista, emFundo) {
    const numero = card.numero;
    if (avisos?.pergunta) {
      acompanhar(Promise.resolve().then(() => avisos.pergunta(card, lista, { emFundo })).then(
        (a) => (a?.erro ? anotar(numero, "aviso-falhou", { erro: a.erro }) : undefined),
        (e) => anotar(numero, "aviso-falhou", { erro: String(e?.message ?? e) })));
    } else if (emFundo && avisos?.dizer) {
      const texto = lista.map((p) => txPergunta(p?.question)).filter(Boolean).join(" ");
      acompanhar(Promise.resolve().then(() => avisos.dizer(tx`Pergunta: ${card.titulo}: ${texto}`, card.conversa)).then(
        (a) => (a?.erro ? anotar(numero, "aviso-falhou", { erro: a.erro }) : undefined),
        (e) => anotar(numero, "aviso-falhou", { erro: String(e?.message ?? e) })));
    }
  }

  function aoPergunta(card, entrada, { id, perguntas: lista }) {
    if (entrada.encerrada || typeof id !== "string" || !id) return Promise.resolve(null);
    const numero = card.numero;
    const emFundo = EM_SEGUNDO_PLANO.includes(entrada.etapa);
    return new Promise((resolver) => {
      const abertas = perguntas.get(numero) ?? new Map();
      perguntas.set(numero, abertas);
      // Passou do prazo: o processo é encerrado. Com o dono, a resposta, quando vier, reabre a etapa com --resume (decisão 24).
      // Em segundo plano, nada reabre a etapa sozinho: o card trava (com o aviso) e o Retomar a começa de novo.
      const expirar = () => {
        const ids = encerrar(entrada, "expirou");
        acompanhar((async () => {
          for (const i of ids) await anotar(numero, "pergunta-expirou", { id: i });
          if (ids.length && emFundo) await travar(numero, PERGUNTA_EXPIROU, entrada.despacho, { etapa: entrada.etapa });
        })());
      };
      // Em segundo plano e com uma recomendada em cada pergunta, o prazo responde por ele, pelo mesmo caminho da resposta do dono:
      // vale a que gravar primeiro.
      const preferidas = emFundo ? recomendadas(lista) : null;
      const timer = temporizador.definir(() => {
        if (!preferidas) return expirar();
        acompanhar(entregarResposta({ numero, id, respostas: preferidas, automatica: true }).then(
          (r) => (r.entregue ? contarQueSeguiu(card, preferidas) : undefined),
          (e) => { if (e?.message !== JA_RESPONDIDA) { console.error(`esteira: não segui com a recomendada no card ${numero}: ${e?.message ?? e}`); expirar(); } }));
      }, prazoDaPergunta);
      abertas.set(id, { resolver, timer, entrada });
      // Parada na pergunta, a etapa com o dono cede a vaga (conferirVaga): a resposta que esperava por ela entra agora.
      if (entrada.comDono) vagaLiberou();
      acompanhar(anotar(numero, "pergunta", { id, perguntas: lista ?? [], ...(emFundo && { expiraEm: new Date(agora() + prazoDaPergunta).toISOString() }) }));
      avisarPergunta(card, lista ?? [], emFundo);
      try { registrarPasso(card.conversa, { tipo: "pergunta", id, perguntas: lista ?? [] }); } catch { /* sem passo, a pergunta segue no evento */ }
    });
  }

  // Um processo `claude` da etapa. O contador só baixa quando o rodarEtapa volta, isto é, quando o processo fechou.
  // `entrada.comNavegador` (QA de card com tela e Dev da rápida com tela): o Chromium próprio da etapa, com prints e perfil na
  // pasta do card (decisão 2 de 10 dez).
  // Cada processo com tokens informados (o resultado, ou o erro de um que falhou) grava o evento `gasto`, com a duração.
  async function umProcesso(card, etapa, entrada, { texto, sessao, primeira, pasta }) {
    // A vaga global é do processo: pega antes de contar a rodada e solta quando o rodarEtapa volta (processo fechado).
    const soltarVaga = vagas ? await esperarVaga(vagas, entrada.parar.signal) : null;
    rodando.set(card.numero, (rodando.get(card.numero) ?? 0) + 1);
    const navegador = entrada.comNavegador ? pastasDoNavegador(raiz, card.numero) : null;
    entrada.sessao = sessao;
    const desde = agora();
    let gasto = null;
    try {
      const r = await durante(() => claudeCode.rodarEtapa({
        card: { ...card, esforco: esforcoDaEtapa(card, etapa, { mecanico: entrada.mecanico === true }), modelo: modeloDaEtapa(card, etapa) }, etapa, texto: textoDaEtapa(card, texto), sessao, primeira, extraDirs: [pasta], sinal: entrada.parar.signal, ...(navegador && { navegador }),
        ...(entrada.pluginDoMotor && { pluginDirs: [entrada.pluginDoMotor] }),
        aoPergunta: (p) => aoPergunta(card, entrada, p),
        aoControle: (c) => {
          entrada.controle = c;
          for (const m of entrada.espera.splice(0)) if (!entrada.dadas.has(m.id)) mandar(entrada, m);
        },
        aoEvento: (e) => ouvir(card, entrada, e),
        // Na revisão há dois processos no mesmo card: cada pid vai num evento, com a sessão dele (matarOrfaoDoCard).
        aoProcesso: entrada.revisor ? ({ pid }) => { anotar(card.numero, "processo", { etapa, pid, sessao, despacho: entrada.despacho }); } : guardarPid(card.numero, entrada.despacho),
      }));
      gasto = r?.gasto ?? null;
      verLogin(card, r);
      guardarContexto(sessao, r?.uso?.contexto);
      return r;
    } catch (e) {
      gasto = e?.gasto ?? null;
      verLogin(card, e);
      throw e;
    } finally {
      if (gasto) await anotar(card.numero, "gasto", { etapa, ms: Math.max(0, Math.round(agora() - desde)), ...gasto });
      entrada.controle = null; entrada.rodou = true;
      const n = (rodando.get(card.numero) ?? 1) - 1;
      if (n > 0) rodando.set(card.numero, n); else rodando.delete(card.numero);
      soltarVaga?.();
      // Com ou sem vaga global: o card que esperava a vaga pode ser este mesmo, pulado enquanto o processo dele fechava (reabrirPresos).
      vagaLiberou();
    }
  }

  // Um processo da etapa, com o recomeço: a sessão que o --resume não acha dá lugar a uma nova, do zero, uma vez, e só se esta rodada
  // ainda é a dona do card. `recomeco`: o pedido inteiro da etapa. `trocarSessao(nova)`: grava a sessão nova; vazio, perdeu o card.
  // null: a rodada não é mais dona dele.
  async function comRecomeco(card, etapa, entrada, { texto, sessao, primeira, pasta, recomeco, trocarSessao = (nova) => mudar(banco, card.numero, { sessao: nova }, { despacho: entrada.despacho }) }) {
    let resultado;
    try { resultado = await umProcesso(card, etapa, entrada, { texto, sessao, primeira, pasta }); }
    catch (e) { if (primeira || entrada.encerrada || !SEM_CONVERSA.test(e?.message ?? "")) throw e; resultado = { erro: e.message }; }
    if (primeira || entrada.encerrada || !SEM_CONVERSA.test(resultado?.erro ?? "")) return resultado;
    const nova = randomUUID();
    if (!(await trocarSessao(nova))) return null;
    await anotar(card.numero, "aviso", { texto: `A sessão da etapa ${etapa} não abriu no Claude Code; a etapa recomeçou do zero, sem o histórico.`, interno: true });
    if (entrada.encerrada) return null;
    // O que o processo que não abriu tinha recebido vai de novo para este: o do pedido já está no `recomeco`.
    await entrada.gravando;
    const respondidas = respondidasEm(await eventos(banco, card.numero));
    Object.assign(entrada, { espera: [...entrada.enviadas, ...entrada.espera].filter((m) => !respondidas.has(m.id)), dadas: new Set(entrada.noPedido), enviadas: [], aLer: [],
      lidas: entrada.noPedido.filter((id) => !respondidas.has(id)), interrompida: false, turnoFechado: false });
    return umProcesso(card, etapa, entrada, { texto: recomeco ?? texto, sessao: nova, primeira: true, pasta });
  }

  function rodada(card, etapa, entrada, pedido) {
    return acompanhar((async () => {
      let resultado;
      try {
        resultado = await comRecomeco(card, etapa, entrada, pedido);
        if (!resultado) { fecharPerguntas(entrada); soltar(entrada); return; }
      } catch (e) {
        fecharPerguntas(entrada);
        soltar(entrada);
        if (entrada.encerrada) return;
        await entrada.gravando;
        if (e?.limite) { await porLimite(card, e.limite, entrada.despacho); return; }
        if (e?.semLogin && await seTrocouDeConta(card.numero, contaDe(card), entrada.despacho)) return;
        await travar(card.numero, e?.message ?? String(e), entrada.despacho, {}, { semLogin: e?.semLogin ? contaDe(card) : null });
        return;
      }
      fecharPerguntas(entrada);
      try { await concluir(card, etapa, resultado, entrada.despacho, entrada); }
      catch (e) { await travar(card.numero, `A etapa ${etapa} não fechou: ${e?.message ?? e}`, entrada.despacho).catch(() => {}); }
      finally { soltar(entrada); }
    })().catch((e) => console.error(`esteira: rodada do card ${card.numero} falhou: ${e?.message ?? e}`)));
  }

  // O que o processo novo precisa saber da pergunta em que o anterior parou (o painel reiniciou, ou ela expirou): a resposta que o
  // dono deu sem ninguém para receber; vencido o prazo, a recomendada; senão, perguntar de novo. `rodada`: os eventos desde o
  // começo da etapa que parou.
  async function recadosDaPergunta(card, rodada, retomar) {
    const recados = [];
    const respostaDe = (lidos, id) => lidos.find((e) => e.tipo === "resposta" && e.dados?.id === id)?.dados;
    const respondeu = (r) => recados.push(`O dono respondeu a pergunta que estava aberta: ${JSON.stringify(r.respostas)}. Siga com isso.`);
    for (const { dados } of rodada.filter((e) => e.tipo === "pergunta" && typeof e.dados?.id === "string")) {
      let r = respostaDe(rodada, dados.id);
      if (r) { if (rodada.some((e) => e.tipo === "resposta-guardada" && e.dados?.id === dados.id)) respondeu(r); continue; }
      if (!retomar) continue;
      const preferidas = Date.parse(dados.expiraEm) <= agora() ? recomendadas(dados.perguntas) : null;
      if (preferidas) {
        if (await evento(banco, card.numero, "resposta", { id: dados.id, respostas: preferidas, automatica: true })) {
          await contarQueSeguiu(card, preferidas);
          recados.push(`O dono não respondeu no prazo a pergunta que estava aberta. Siga com a recomendada: ${JSON.stringify(preferidas)}.`);
        } else if ((r = respostaDe(await eventos(banco, card.numero), dados.id))) respondeu(r);
        continue;
      }
      recados.push(`O painel reiniciou antes de o dono responder. Pergunte de novo, com AskUserQuestion: ${(dados.perguntas ?? []).map((p) => p?.question).filter(Boolean).join(" ")}`);
    }
    return recados.map((x) => `[Painel: ${x}]`).join("\n");
  }

  // As skills da etapa neste card: `abertura`, as que `faltam` e as que vêm do motor.
  function skillsPara(etapa, card) {
    const { abertura, skills } = skillsDaEtapa(etapa, card);
    return { abertura, ...procurarSkills(etapa, { skills, home, motor: skillsDoMotor, ...(noDeepseek(card) ? { pasta: prepararPastaDoOpencode(home) } : { conta: card.conta ?? "pessoal" }) }) };
  }
  // As mensagens do dono que uma etapa recebe ao abrir. `desde`: o começo da etapa anterior. `abertas`: os ids sem resposta.
  // `mensagens`: as que ela responde (as antigas, sem id, só desde `desde`), sem as que já vão dentro da volta (`naVolta`).
  // `respondidas`: o recado com as que um agente já respondeu entre as etapas (responderEntreEtapas), que vão só como contexto.
  function mensagensAoAbrir(lidos, desde, abertas, naVolta = []) {
    const mensagens = lidos.filter((e, i) => e.tipo === "mensagem" && typeof e.dados?.texto === "string"
      && (e.dados.id ? abertas.includes(e.dados.id) && !naVolta.includes(e.dados.id) : i > desde)).map((e) => e.dados.texto);
    const entre = new Set(lidos.slice(desde + 1).filter((e) => e.tipo === "respondida" && e.dados?.entreEtapas).flatMap((e) => e.dados.ids ?? []));
    const ja = lidos.slice(desde + 1).filter((e) => e.tipo === "mensagem" && entre.has(e.dados?.id) && typeof e.dados.texto === "string").map((e) => e.dados.texto);
    return { mensagens, respondidas: ja.length ? `[Painel: entre a etapa anterior e esta o dono escreveu isto, e ele já teve a resposta no chat. Não responda de novo; se pede alguma mudança, ela vale para esta etapa:\n${ja.map((x) => `- ${x}`).join("\n")}]` : "" };
  }

  // `texto`: o pedido no lugar do pedidoDaEtapa (resposta que reabre, motivo de etapa incompleta). `substituir`: a rodada
  // do próprio card que está concluindo e passa a vaga para a etapa seguinte. `dono`: o despacho dessa rodada; com ele,
  // toda escrita só vale se ela ainda é a dona do card (cancelado no meio do concluir não revive nem roda de novo).
  // O Review e a Segurança abrem pelo iniciarRevisao, que roda os dois na mesma rodada.
  async function iniciar(card, etapa, { retomar = false, texto = null, substituir = null, dono } = {}) {
    if (DA_REVISAO.includes(etapa)) return iniciarRevisao(card, { lados: [etapa], retomar, substituir, dono });
    const numero = card.numero;
    // Card sem repo espera a resposta da pergunta do repo (escolherRepo); nada roda antes dela.
    if (card.repo == null) throw erro(409, SEM_REPO);
    const atual = vivas.get(numero);
    if (atual && atual !== substituir) throw erro(409, "Este card já tem uma etapa rodando.");
    // O processo anterior do card (encerrado, mas ainda fechando) e um novo na mesma sessão nunca rodam juntos.
    if (fechando(numero)) throw erro(409, FECHANDO);
    const comDono = COM_O_DONO.includes(etapa);
    // Skills antes da vaga (leitura síncrona do disco): faltando a de abertura, o card trava sem encerrar outro card.
    // As skills são procuradas na pasta com que a etapa vai rodar: a da conta ou, no DeepSeek, a do OpenCode, preparada
    // como o rodarEtapa a prepara (o link de skills da pessoal nasce aí).
    // As que só o motor tem vão à etapa num plugin montado na pasta do card (umProcesso).
    const { abertura, faltam, doMotor } = skillsPara(etapa, card);
    if (abertura && faltam.includes(abertura)) {
      if (atual) soltar(atual);
      // A frase do card é para quem usa; a dica técnica fica no log.
      console.warn(`Esteira: card ${numero} travou sem a skill ${abertura} (etapa ${etapa}): não está na pasta da conta, no superpowers, nos plugins nem em vendor/esteira do motor. Com o kit de skills: sync.py link --set esteira.`);
      // Com a etapa que ia começar: o Retomar reabre ela, não a anterior.
      await travar(numero, faltaASkill(abertura), dono, { etapa });
      return null;
    }
    // Repo em esteira.qaBarrado (decisão 1 de 10 dez): todo caminho para o QA passa aqui, e o card trava antes da vaga e do
    // claude. Vale pela cadeia, pelo tique, pelo Retomar e pelo card que o recuperar devolveu à fila.
    const barrado = etapa === "qa" ? qaBarrado(card.repo, lerCliente(raiz).esteira) : null;
    if (barrado) {
      if (atual) soltar(atual);
      await travar(numero, barrado, dono, { etapa: "qa" });
      return null;
    }
    // Card do chat sem plano aprovado, venha de onde vier (fila, mensagem, Retomar): espera o dono em vez de abrir o Dev.
    if (etapa === "dev" && (await lerCard(banco, numero))?.exigePlano === true) {
      if (atual) soltar(atual);
      await mudar(banco, numero, { estado: "spec-para-aprovar", etapa: "aprovacao", motivo: null }, { despacho: dono });
      return null;
    }
    for (const outra of conferirVaga(numero, comDono, freiosDe(card.agente))) encerrar(outra, "preemptada");
    const entrada = { numero, etapa, pessoa: card.pessoa, comDono, parar: new AbortController(), controle: null, despacho: null, encerrada: null, ...ouvidos() };
    vivas.set(numero, entrada);
    let pego = null; // o despacho desta etapa, depois de gravado no card
    try {
      await esperarResposta(numero);
      // O esforço vem do banco agora: o dono pode ter trocado no meio do card (trocarEsforco) e o `card` que chegou aqui ser de
      // antes. A etapa que abre usa o novo; a que já roda segue com o dela.
      const lido = await lerCard(banco, numero);
      if (lido?.esforco && lido.esforco !== card.esforco) card = { ...card, esforco: lido.esforco };
      for (const n of faltam) await anotar(numero, "aviso", { texto: `Falta a skill ${n}; a etapa ${etapa} roda sem ela.` });
      try { entrada.pluginDoMotor = montarPluginDoMotor(doMotor, join(pastaDeTrabalho(raiz, numero), "skills-do-motor"), skillsDoMotor); }
      catch (e) {
        soltar(entrada);
        await travar(numero, `Não consegui preparar as skills desta etapa: ${e.message}`, dono, { etapa });
        return null;
      }
      // As mensagens do dono sem resposta (as antigas, sem id, só desde o começo da etapa anterior); no Dev, o que voltou
      // (checagem, QA, Review ou decisão do dono). A mensagem que já vai dentro da volta não entra de novo na lista.
      const lidos = await eventos(banco, numero);
      const desde = lidos.findLastIndex((e) => e.tipo === "etapa");
      const abertas = pendentes(lidos).map((m) => m.id);
      const comResposta = (r) => (r?.origem === "dono" && r.ids?.length && !r.ids.some((id) => abertas.includes(id)) ? { ...r, respondida: true } : r);
      let retorno = etapa === "dev" ? ultimoRetorno(lidos) : null;
      if (retorno) retorno = comResposta({ ...retorno, ...(retorno.pendente && { pendente: comResposta(retorno.pendente) }) });
      const naVolta = [...(retorno?.ids ?? []), ...(retorno?.pendente?.ids ?? [])];
      const { mensagens, respondidas } = mensagensAoAbrir(lidos, desde, abertas, naVolta);
      Object.assign(entrada, { noPedido: abertas, dadas: new Set(abertas), lidas: [...abertas] });
      // Começo novo do QA: a foto dos não rastreados do worktree; no fim, tudo que for novo desde ela sai.
      const conferencia = etapa === "qa";
      const visto = conferencia ? { commit: await cabecaDe(card), spec: marcaDoSpec(specDo(numero)) } : null;
      let foto = null, arquivado = null;
      if (conferencia && !retomar) {
        foto = await fotoDoWorktree(card, lidos, etapa);
        let falhou = foto ? null : "Não consegui listar os arquivos do worktree antes do QA.";
        // O qa.md da rodada anterior não vale para esta: fica guardado com o número da volta (o pronta não o acha).
        if (!falhou) {
          try { arquivado = arquivarRelatorio(pastaDeTrabalho(raiz, numero), etapa, card.volta ?? 0); }
          catch (e) { falhou = `Não consegui guardar o ${etapa}.md da rodada anterior: ${e.message}`; }
        }
        if (falhou) {
          soltar(entrada);
          await travar(numero, falhou, dono, { etapa });
          return null;
        }
      }
      // Começo novo do Design (Mudar a tela, ou o spec mudou): o design.html anterior sai do caminho e vira a base do novo.
      let designAnterior = null;
      if (etapa === "design" && !retomar) {
        try { designAnterior = arquivarRelatorio(pastaDeTrabalho(raiz, numero), "design", card.volta ?? 0, "html"); }
        catch (e) {
          soltar(entrada);
          await travar(numero, `Não consegui guardar o design.html da rodada anterior: ${e.message}`, dono, { etapa });
          return null;
        }
      }
      // Card que já tem PR: a padrão pode ter andado e conflitar com ele. A junção fica aberta no worktree para o Dev resolver.
      const junta = etapa === "dev" && card.pr ? await ciclo.trazerPadrao?.({ conversa: card.conversa }) : null;
      if (junta?.erro) console.error(`esteira: não conferi o conflito do card ${numero} com a padrão: ${junta.erro}`);
      const conflitos = junta?.conflitos ?? [];
      const bloco = await situacaoAgora({ card, lidos, deploy, agora: agora() });
      const despacho = randomUUID();
      const sessao = retomar && card.sessao ? card.sessao : randomUUID();
      const gravado = await mudar(banco, numero, { despacho, sessao, retomar: false, etapa, estado: comDono ? "grill" : "fazendo", motivo: null, retomarEm: null }, { despacho: dono });
      if (!gravado && dono !== undefined) { soltar(entrada); return null; }
      if (!gravado) throw erro(404, "Card não encontrado.");
      pego = despacho;
      await anotar(numero, "etapa", { etapa, despacho, nova: !retomar, ligadas: listaDasLigadas(card.agente), ...visto, ...(foto && { foto }), ...(arquivado && { arquivado: basename(arquivado) }) });
      if (conferencia && !retomar && !entrada.encerrada) await dizer(numero, etapa, LINHAS[etapa]);
      // O mesmo conflito pode levar mais de uma volta: a linha sai uma vez desde a última PR.
      const desdeAPR = lidos.slice(lidos.findLastIndex((e) => e.tipo === "pr") + 1);
      if (conflitos.length && !desdeAPR.some((e) => e.tipo === "andamento" && e.dados?.chave === "conflito")) await dizer(numero, "conflito", LINHAS.conflito);
      const recados = !comDono && lidos[desde]?.dados?.etapa === etapa ? await recadosDaPergunta(gravado, lidos.slice(desde + 1), retomar) : "";
      const anterior = conferencia ? await conferidoAntes(gravado, etapa, lidos, arquivado) : null;
      if (entrada.encerrada) {
        // Cancelado durante a preparação: o cancelamento pode ter gravado antes deste mudar, então grava de novo.
        if (entrada.encerrada === "cancelada") return mudar(banco, numero, { estado: "cancelado", despacho: null }, { despacho });
        return gravado;
      }
      entrada.despacho = despacho;
      entrada.comNavegador = gravado.tela === true && (etapa === "qa" || (etapa === "dev" && nivelDo(gravado) === "rapida" && !soResponde({ etapa, retorno, conflitos })));
      const pasta = pastaDeTrabalho(raiz, numero);
      // Só o QA usa os comandos (o preparo); a detecção no repo lê arquivos e pergunta pelo binário, então fica só nele.
      const instrucoes = instrucoesDaEtapa({ raiz, card: gravado, lidos, etapa });
      const cmds = etapa === "qa" ? comandosDoCard({ raiz, card: gravado, worktree: ciclo.estadoDe?.(gravado.conversa)?.worktree, detectar, instrucoes }) : null;
      const testes = etapa === "dev" ? testesDaChecagem(gravado, lidos) : null;
      const lote = loteDoCard(gravado);
      const doLote = lote.tickets.slice(lote.inicio, lote.fim);
      entrada.posicao = { etapa, ticket: lote.inicio + 1, ate: lote.fim, tickets: lote.tickets.length };
      // Lote só de tickets (Mecânico) roda em esforço médio. Só na volta do lote: respondendo ao QA, ao Review, ao dono ou a um
      // conflito, não.
      entrada.mecanico = etapa === "dev" && !faseDeConferencia(lidos) && !conflitos.length && retorno?.origem !== "dono"
        && doLote.length > 0 && doLote.every(mecanicoDoTicket);
      entrada.sessao = sessao;
      // As fontes da tela na pasta do card, que o Dev lê em qualquer caixa (o motor fica fora dela).
      if (etapa === "dev" && gravado.tela) {
        try { copiarFontes(pasta); } catch (e) { console.error(`esteira: fontes da tela do card ${numero} não copiadas: ${e?.message ?? e}`); }
      }
      const estado = estadoDa(entrada);
      const inicial = pedidoDaEtapa({
        card: gravado, etapa, pasta, comandos: cmds?.checagem ? { checagem: cmds.checagem, preparo: cmds.preparo } : null, mensagens, retorno,
        padrao: ciclo.estadoDe?.(gravado.conversa)?.padrao, designAnterior, anterior,
        instrucoes, anexos: anexosDoCard(raiz, numero), situacao: bloco,
        ...(etapa === "dev" && { cardInteiro: faseDeConferencia(lidos), conflitos, testes, ate: lote.fim }), estado, idioma: idiomaDe(gravado),
        falasDoDono: falasDoDono(lidos), naoRodou: oQueNaoRodouNaChecagem(lidos), passaram: etapa === "qa" ? passouNaChecagem(lidos, visto?.commit) : null,
        abrirApp: etapa === "qa" && pedidoDoRepo(raiz, gravado.repo) !== null,
        ligadas: ligadasDe(gravado.agente),
      });
      // Volta do Dev que retoma a sessão logo depois da checagem vermelha ou do ticket anterior da mesma área: só o que é novo.
      const continua = etapa === "dev" && retomar && card.sessao && !texto && !conflitos.length ? continuacaoDe(lidos, retorno) : null;
      let pedido = texto ?? (continua ? pedidoDeContinuacao({ card: gravado, motivo: continua, retorno, mensagens,
        ticket: doLote[0], tickets: doLote, ate: lote.fim, testes, estado, idioma: idiomaDe(gravado) }) : inicial);
      if (texto && mensagens.length) pedido += `\n\n${bloco}\n\n${blocoDeMensagens(etapa, mensagens, estado, idiomaDe(card))}`;
      const comRecados = (x) => [x, recados, respondidas].filter(Boolean).join("\n\n");
      const recomeco = texto ? `${inicial}\n\n${texto}` : inicial;
      rodada(gravado, etapa, entrada, { texto: comRecados(pedido), sessao, primeira: !(retomar && card.sessao), pasta, recomeco: comRecados(recomeco) });
      return gravado;
    } catch (e) {
      soltar(entrada);
      // O card já é desta etapa: quem chamou só tem o despacho de antes, e o `travar` dele não gravaria nada.
      if (pego) { await travar(numero, `Não consegui abrir a etapa ${etapa}: ${e?.message ?? e}`, pego, { etapa }); return null; }
      throw e;
    }
  }

  const cabecaDe = async (card) => (await ciclo.cabecaDoCard?.({ conversa: card.conversa })) ?? null;
  // Os não rastreados do worktree antes de uma conferência, ou null. Começo novo logo depois de uma sessão da mesma etapa que parou sem
  // limpar (erro, travou, Retomar): vale a foto dela, senão o que ela criou entraria na foto nova e chegaria à PR.
  async function fotoDoWorktree(card, lidos, etapa) {
    const foto = fotoAnterior(lidos, etapa) ?? (await ciclo.naoRastreados?.({ conversa: card.conversa }));
    return Array.isArray(foto) ? foto : null;
  }

  // A rodada anterior desta conferência, para esta olhar só o que mudou. null pede a conferência inteira: primeira rodada, card que
  // virou cuidadosa, relatório sumido, ou o commit dela fora da branch. `arquivado`: o relatório que este começo acabou de guardar.
  async function conferidoAntes(card, etapa, lidos, arquivado) {
    const antes = rodadaAnterior(lidos, etapa);
    const nome = antes?.arquivado === undefined ? arquivado : antes.arquivado;
    if (!antes || !nome) return null;
    const arquivo = join(pastaDeTrabalho(raiz, card.numero), basename(nome));
    if (!existsSync(arquivo) || !(await ciclo.naBranch?.({ conversa: card.conversa, commit: antes.commit }))) return null;
    return { ...antes, arquivo };
  }

  // Reaberturas por etapa incompleta desde o último começo novo (não retomado) desta etapa. No Dev, a volta que retoma a sessão
  // depois de uma checagem ou de um ticket da mesma área também começa a conta do zero.
  async function jaReabriu(numero, etapa) {
    const lidos = await eventos(banco, numero);
    let desde = -1;
    lidos.forEach((e, i) => {
      if ((e.tipo === "etapa" && e.dados?.etapa === etapa && e.dados?.nova) || (etapa === "dev" && (e.tipo === "checagem" || e.tipo === "subcard"))) desde = i;
    });
    return lidos.slice(desde + 1).filter((e) => e.tipo === "incompleta" && e.dados?.etapa === etapa).length > 1;
  }

  async function concluir(card, etapa, resultado, despacho, entrada = null) {
    const numero = card.numero;
    const dono = await mudar(banco, numero, {}, { despacho });
    if (!dono) return null;
    // A marca de respondida entra antes de o card mudar de estado: quem olhar o card parado já a vê.
    await entrada?.gravando;
    if (resultado?.limite) return porLimite(dono, resultado.limite, despacho, contaDe(card));
    if (resultado?.semLogin) {
      const trocado = await seTrocouDeConta(numero, contaDe(card), despacho);
      if (trocado) return trocado;
    }
    // `fraseDoPainel` (login expirado, chave recusada): o rodarEtapa já traz a frase do chat, que vai como está.
    if (resultado?.erro) return travar(numero, resultado.fraseDoPainel ? resultado.erro : `O Claude terminou com erro: ${resultado.erro}`, despacho, {}, { semLogin: resultado.semLogin ? contaDe(card) : null });
    const resposta = textoDoResultado(resultado);
    // A fala que já entrou na hora não entra de novo. A final responde às mensagens que ele recebeu e ainda não tinha respondido.
    if (resposta && !entrada?.ditas.has(resposta)) {
      const ids = entrada && !entrada.turnoFechado ? [...entrada.lidas, ...entrada.aLer] : [];
      if (await naConversa(dono, "assistant", resposta) && ids.length) { await anotar(numero, "respondida", { ids }); responderNoTelegram(dono, resposta); }
    }
    if (etapa === "dev") return concluirDev(dono, resultado, despacho, entrada);
    const conferencia = etapa === "qa";
    if (conferencia) {
      const parou = await limparDepoisDa(dono, etapa, despacho);
      if (parou !== undefined) return parou;
    }
    const pasta = pastaDeTrabalho(raiz, numero);
    if (dono.exigePlano === true) limparPlano(pasta);
    const p = pronta(etapa, pasta, { ligadas: ligadasDe(dono.agente), card: dono });
    if (!p.ok) {
      await anotar(numero, "incompleta", { etapa, motivo: p.motivo });
      // O que a etapa não conserta (spec com critério repetido no QA): trava de uma vez, sem reabrir.
      if (p.travar) return travar(numero, `A etapa ${etapa} não fechou: ${p.motivo}.`, despacho);
      if (await jaReabriu(numero, etapa)) return travar(numero, `A etapa ${etapa} não fechou duas vezes: ${p.motivo}.`, despacho);
      if (entrada?.encerrada) return null;
      return iniciar(dono, etapa, { retomar: true, substituir: entrada, dono: despacho, texto: `[Painel: a etapa ainda não fechou: ${p.motivo}. Termine o que falta antes de encerrar.]` });
    }
    if (conferencia) return fecharQa(dono, despacho, entrada, pasta);
    if (etapa === "design") {
      const revendo = await verATela(dono, despacho, entrada, pasta);
      if (revendo !== undefined) return revendo;
    }
    // O que o Grill decidiu e, se a próxima é o Dev (rápida), a entrada na fila dele: uma escrita só. O painel que cai no meio
    // ou reabre o Grill, ou acha o card na fila; nunca um card decidido e parado. O nível que o dono escolheu vale sobre o do Grill.
    const m = etapa === "grill" ? lerMarcador(readFileSync(join(pasta, "decisoes.md"), "utf8")) : null;
    // O nome curto que o Grill deu vira o título do card (e da conversa, logo abaixo).
    // No card do chat, quem escolhe o modo rápido, que pula a aprovação do plano, é o dono na tela: o do Grill vira normal.
    const doGrill = (c) => (c.exigePlano != null && m.nivel === "rapida" ? "normal" : m.nivel);
    const decidido = (c) => ({ ...(m && { tipo: m.tipo, tamanho: m.tamanho, tela: m.tela, nivel: c.nivel ?? doGrill(c) }), ...(m?.titulo && { titulo: m.titulo }) });
    const depoisDe = (c) => seguinte({ ...c, ...decidido(c), etapa }, ligadasDe(c.agente));
    const gravado = await sobreONivel(dono, despacho, (c) => ({
      ...decidido(c), ...(depoisDe(c) === "dev" && { estado: "na-fila", etapa: "dev", motivo: null, retomar: false, despacho: randomUUID() }),
    }));
    if (!gravado) return null;
    const atual = gravado.depois, prox = depoisDe(atual);
    if (atual.titulo !== gravado.antes.titulo) await renomearConversa(atual, gravado.antes.titulo);
    // Por que o Grill escolheu este nível: a linha do modo no card (modoDoCard, progresso.mjs). O nível que o dono já tinha escolhido fica.
    if (m?.porque && !gravado.antes.nivel) await anotar(numero, "nivel", { de: null, para: doGrill(gravado.antes), por: "grill", motivo: mascarar(m.porque, segredos()) });
    if (prox === "dev") await painelDiz(atual, comecoDaRapida(atual.titulo));
    await publicarNoBrain(atual);
    await anotar(numero, "concluida", { etapa });
    if (prox === "dev") return atual;
    if (prox === "aprovacao") return mudar(banco, numero, { estado: "spec-para-aprovar", etapa: "aprovacao" }, { despacho });
    if (COM_O_DONO.includes(prox)) {
      if (entrada?.encerrada) return null;
      try { return await iniciar(atual, prox, { substituir: entrada, dono: despacho }); }
      catch (e) { return travar(numero, `Não consegui abrir a etapa ${prox}: ${e.message}`, despacho); }
    }
    return atual;
  }

  // O Design desenha sem navegador: fechado o arquivo, o motor o fotografa e retoma a sessão uma vez para ele conferir o que fez.
  // O evento `viu-a-tela` impede a repetição (inclusive depois de um reinício); o fecho seguinte só refaz as fotos se a tela
  // mudou, para o QA comparar com a versão final. undefined: a etapa segue como fechada; outro valor é a resposta do concluir.
  async function verATela(card, despacho, entrada, pasta) {
    const numero = card.numero, design = caminhosDoPlano(pasta).design;
    const lidos = await eventos(banco, numero);
    const comeco = lidos.findLastIndex((e) => e.tipo === "etapa" && e.dados?.etapa === "design" && e.dados?.nova);
    const vistas = lidos.slice(comeco + 1).filter((e) => e.tipo === "viu-a-tela");
    let marca;
    try { marca = createHash("sha256").update(readFileSync(design)).digest("hex").slice(0, 16); } catch { return undefined; }
    if (vistas.some((e) => e.dados?.final) || vistas.at(-1)?.dados?.marca === marca) return undefined;
    const antes = new Set(pendentes(lidos).map((m) => m.id));
    let r;
    try { r = await fotografar({ pasta, sinal: entrada?.parar.signal }); }
    catch (e) { r = { ok: false, motivo: String(e?.message ?? e) }; }
    // Parado, cancelado ou de outra rodada no meio da foto: nada mais daqui.
    if (entrada?.encerrada || !(await mudar(banco, numero, {}, { despacho }))) return null;
    const final = vistas.length > 0;
    await anotar(numero, "viu-a-tela", { marca, arquivos: (r.arquivos ?? []).map((a) => basename(a)), ...(!r.ok && { motivo: r.motivo }), ...(final && { final }) });
    if (!r.ok || final) return undefined;
    // O dono escreveu enquanto a foto saía: a fala dele vale mais que a conferência.
    if (pendentes(await eventos(banco, numero)).some((m) => !antes.has(m.id))) return undefined;
    const texto = pedidoDeRevisarTela({ design, fotos: r.arquivos, ajuste: readdirSync(pasta).some((n) => /^design-volta-.*\.html$/.test(n)) });
    try { return await iniciar(card, "design", { retomar: true, substituir: entrada, dono: despacho, texto }); }
    catch (e) {
      console.warn(`esteira: card ${numero} seguiu sem conferir a tela: ${e?.message ?? e}`);
      return undefined;
    }
  }

  // Escreve com base no nível do card. Se outra escrita trocou o nível depois da leitura, lê de novo e refaz a conta.
  // `{ antes, depois }`, ou null se a rodada deixou de ser a dona do card.
  async function sobreONivel(card, despacho, campos) {
    for (let antes = card; antes; antes = await aindaDono(card.numero, despacho)) {
      const depois = await mudar(banco, card.numero, campos(antes), { despacho, nivelDe: antes });
      if (depois) return { antes, depois };
    }
    return null;
  }

  // Checagem do card na worktree dele: o portão do brain no workspace; nos outros, os comandos do comandosDoCard (a linha
  // Checagem do projeto, senão o que o repo tem). `{ travar }`: falta a ferramenta na VPS. Repo sem testes: verde sem rodar nada.
  // `sinal`: o da rodada (ou da reserva); cancelar o card mata a árvore do comando. `aoRodar`: só quando algo vai mesmo rodar.
  // O texto do spec.md do card ("" sem ele: um ticket só).
  function specDo(numero) {
    try { return readFileSync(join(pastaDeTrabalho(raiz, numero), "spec.md"), "utf8"); } catch { return ""; }
  }
  // Os tickets do spec e o lote que o Dev faz agora (loteAtual): do ticket `subcard` até `fim` (não entra), no máximo
  // `freios.ticketsJuntos` do agente. Sem "## Tickets", `tickets` é vazio e o lote é o card inteiro.
  function loteDoCard(card, spec = specDo(card.numero)) {
    const tickets = lerTickets(spec);
    return { tickets, ...loteAtual(tickets, card.subcard ?? 0, freiosDe(card.agente).ticketsJuntos ?? TICKETS_JUNTOS) };
  }
  // O commit desde o qual a checagem do Dev procura testes (desdeDaChecagem): o da última verde, num lote que não é o último.
  const desdeDoCard = (card, lidos) => {
    const { tickets, fim } = loteDoCard(card);
    return desdeDaChecagem(lidos, { tickets: tickets.length, fim });
  };
  // Os arquivos de teste que a checagem rodaria agora, pelo mesmo cálculo do checar, para o Dev saber o que não precisa rodar. null: o
  // repo não usa `node --test` com arquivos (brain, comando do projeto, outro runner) ou a conta falhou.
  function testesDaChecagem(card, lidos) {
    const worktree = ciclo.estadoDe?.(card.conversa)?.worktree;
    if (!worktree || ehOBrain(card.repo)) return null;
    let cmds;
    try { cmds = comandosDoCard({ raiz, card, worktree, detectar, desde: desdeDoCard(card, lidos), spec: specDo(card.numero), instrucoes: instrucoesDaEtapa({ raiz, card, lidos, etapa: "dev" }) }); } catch { return null; }
    if (cmds?.nadaLigado) return cmds.origem === "linguagens" ? null : [];
    if (!/^node --test\b/.test(cmds?.checagem ?? "")) return null;
    return cmds.checagem.split(/\s+/).filter((p) => /\.test\.[cm]?js$/.test(p));
  }
  // `desde`: o commit da última checagem verde (ticket que não é o último): só os testes do que mudou depois dela.
  async function checar(card, sinal, aoRodar = async () => {}, { desde = null, despacho = null } = {}) {
    const cwd = ciclo.estadoDe?.(card.conversa)?.worktree;
    if (!cwd) throw new Error("Não achei a worktree deste card.");
    if (ehOBrain(card.repo)) { await aoRodar(); return { comando: "brain gate", ...(await checagem.checagemDoBrain({ cwd, raiz, sinal })) }; }
    const cmds = comandosDoCard({ raiz, card, worktree: cwd, detectar, desde, spec: specDo(card.numero), instrucoes: instrucoesDaEtapa({ raiz, card, lidos: await eventos(banco, card.numero), etapa: "dev" }) });
    if (cmds.erro) return { travar: cmds.erro };
    // O que não roda neste computador (a linguagem que falta, submódulo ou LFS que não vieram): vai ao dono e à PR, nunca ao Dev.
    const faltas = ciclo.estadoDe?.(card.conversa)?.faltas ?? [], avisos = [...faltas, ...(cmds.avisos ?? [])], comAvisos = avisos.length ? { avisos } : {};
    if (cmds.semFerramenta) return { ok: true, semFerramenta: true, comando: null, saida: cmds.avisos.map(fraseDoAviso).join("\n"), assinatura: "", avisos };
    if (cmds.semTestes) return { ok: true, semTestes: true, comando: null, saida: SEM_TESTES, assinatura: "" };
    if (cmds.nadaLigado) return { ok: true, nadaLigado: true, comando: null, saida: NADA_LIGADO, assinatura: "" };
    await aoRodar();
    const doTeste = bancoDaChecagem(cwd, { env });
    const r = await checagem.rodarChecagem({ cwd, preparo: cmds.preparo, checagem: cmds.checagem, banco: doTeste, sinal, marca: despacho, aoProcesso: guardarPid(card.numero, despacho) });
    const feito = { comando: cmds.checagem, preparo: cmds.preparo, cwd, banco: doTeste, ...r, ...comAvisos };
    const falta = naoServeAqui(feito);
    return falta ? { ok: true, semFerramenta: true, comando: null, saida: fraseDoAviso(falta), assinatura: "", avisos: [...avisos, falta] } : feito;
  }
  // Poucos testes caíram: roda só eles mais uma vez, no código do card. Devolve `{ falhas }` se passaram, senão null.
  async function repetirNoCard(r, sinal, { numero, despacho }) {
    const de = comandoParaRepetir(r);
    if (!de) return null;
    try {
      const x = await checagem.rodarChecagem({ cwd: r.cwd, preparo: null, checagem: de.comando, banco: r.banco, tempoMs: TETO_DA_REPETICAO_MS, sinal, marca: despacho, aoProcesso: guardarPid(numero, despacho) });
      return passouNaRepeticao(x, de.nomes) ? { falhas: de.nomes } : null;
    } catch { return null; }
  }
  // A checagem do card falhou: roda na branch padrão do repo (origin/main, origin/master...) só os arquivos de teste que falharam (no `node --test`; senão o mesmo comando).
  // Devolve `{ falhas }` se a falha já existe lá, senão null. O banco é o mesmo da checagem do card: sem ele um teste cairia aqui e pularia lá.
  async function rodarNaBaseDoCard(card, r, sinal) {
    try {
      const arquivos = arquivosQueFalharam(r.linhasDeFalha ?? r.saida, r.comando);
      const b = await base.rodarNaBase({ repoDir: r.cwd, ref: `origin/${ciclo.estadoDe?.(card.conversa)?.padrao ?? "main"}`, comando: r.comando, preparo: r.preparo, sinal, buscar: true, rodar: (o) => checagem.rodarChecagem({ ...o, banco: r.banco }), arquivos });
      return falhaSoDaBase(r, b) ? { falhas: testesQueFalharam(b.linhasDeFalha ?? b.saida) } : null;
    } catch { return null; }
  }
  // Conta cujo login venceu -> { ate, espera }: o primeiro card trava com o aviso e os outros dela esperam na fila, em vez de travarem um a
  // um. Solta com uma etapa que passa nesta conta ou com o Retomar do dono.
  const semLogin = new Map();
  const contaDe = (card) => card.conta ?? "pessoal";
  function verLogin(card, r) {
    const conta = contaDe(card);
    if (r?.semLogin) { const antes = semLogin.get(conta), espera = antes ? Math.min(antes.espera * 2, TETO_DO_LOGIN) : ESPERA_DO_LOGIN; semLogin.set(conta, { ate: agora() + espera, espera }); }
    else if (r && !(r instanceof Error) && !r.erro && !noDeepseek(card)) semLogin.delete(conta);
  }
  // Vencida a espera, pergunta ao Claude Code: com o login de volta, um card só tenta (os outros esperam ele passar).
  async function esperaOLogin(card, ms) {
    const v = noDeepseek(card) ? null : semLogin.get(contaDe(card));
    if (!v) return false;
    if (ms < v.ate) return true;
    const login = await (async () => claudeCode.estado?.({ forcar: true, conta: contaDe(card) }))().catch(() => null);
    const fora = login?.estado === "expirou" || login?.estado === "ausente";
    v.ate = ms + (fora ? ESPERA_DO_LOGIN : v.espera);
    return fora;
  }
  // O pid do `claude` ou da checagem que o card tem em curso, para a subida seguinte achar o que o painel morto deixou (matarOrfaoDoCard).
  // Num scope do systemd não há pid: a subida para os scopes. Sem gravar, o card segue.
  const guardarPid = (numero, despacho) => ({ pid }) => { mudar(banco, numero, { pid }, { despacho }).catch(() => {}); };
  // Antes de reabrir o card: o processo dele que sobreviveu ao painel morre, senão dois mexeriam na mesma worktree. Só com a prova na
  // linha de comando (a sessão do claude, ou o despacho da checagem): pid reaproveitado fica. Devolve o pid que não morreu, ou null.
  // Na revisão são dois, cada um no evento `processo` dele.
  async function matarOrfaoDoCard({ numero, pid, sessao, despacho }) {
    if (!matarOrfao) return null;
    for (const { dados: p } of (await eventos(banco, numero)).filter((e) => e.tipo === "processo" && e.dados?.pid && e.dados.despacho === despacho)) {
      if ((await matarOrfao({ pid: p.pid, marca: p.sessao })) === "nao-morreu") return p.pid;
    }
    if (!pid) return null;
    const doClaude = await matarOrfao({ pid, marca: sessao });
    if (doClaude !== "outro" && doClaude !== "sem-pid") return doClaude === "nao-morreu" ? pid : null;
    return (await matarOrfao({ pid, marca: despacho, nome: "revy-checagem" })) === "nao-morreu" ? pid : null;
  }
  const aindaDono = (numero, despacho) => mudar(banco, numero, {}, { despacho });

  // A checagem não deu resposta por causa do computador, não do código: o Dev não tem o que consertar. O `wip` diz ao Retomar que o
  // código da volta segue sem checagem (temWipSemChecagem).
  async function travarSemChecagem(numero, motivo, despacho) {
    const c = await travar(numero, motivo, despacho);
    if (c) await anotar(numero, "wip", { etapa: "dev", parado: true });
    return c;
  }

  // Fim de uma volta do Dev: o commit e, com ele feito, o `dev-fechou` e o resto (depoisDoCommit).
  async function concluirDev(card, resultado, despacho, entrada) {
    const numero = card.numero;
    const commit = await naFase(numero, "commit", () => ciclo.commitarCard({ conversa: card.conversa, resumo: turno(resultado).resumo, titulo: card.titulo }));
    // Sem o commit, a checagem e o QA olhariam um worktree que o stash do QA ainda pode levar: o card para.
    if (commit?.erro) return travar(numero, `O commit da volta falhou: ${commit.erro}`, despacho);
    if (commit?.conflitos?.length) return devolver(card, "conflito", commit.conflitos, "ainda há conflito com a main", { despacho });
    // Entrega nova sem mudança: o Dev é avisado uma vez, na mesma sessão. Encerrou de novo sem mudar nada, é porque não precisava.
    if (!commit?.mudou && !entrada?.encerrada && semTrabalho(await eventos(banco, numero))) {
      await anotar(numero, "incompleta", { etapa: "dev", motivo: "nada mudou no código", semMudanca: true });
      return iniciar(card, "dev", { retomar: true, substituir: entrada, dono: despacho, texto: SEM_MUDANCA });
    }
    // Só a última fala: é nela que o Dev diz se discorda de um achado.
    const fechou = { mudou: commit?.mudou === true, final: mascarar(resultado?.textos?.length ? resultado.textos.at(-1) : resultado?.texto, segredos()) };
    await anotar(numero, "dev-fechou", fechou);
    return depoisDoCommit(card, fechou, despacho, entrada);
  }

  // Checagem, freios e, passando, a etapa seguinte do ticket (QA, Review) ou o fim dele. Toda escrita leva o despacho. A vaga segue com o
  // card durante a checagem (quem chamou só a solta quando isto volta). `fechou`: os dados do evento `dev-fechou`.
  async function depoisDoCommit(card, fechou, despacho, entrada) {
    const numero = card.numero;
    // O retorno que esta volta atendia é lido antes do evento da checagem: a verde o dá por atendido (S3).
    const retorno = ultimoRetorno(await eventos(banco, numero));
    const discorda = discordanciasDe({ texto: fechou.final }, retorno);
    // O dono só perguntou: nenhuma volta mudou o código desde a mensagem dele. O card volta a ser o que era, sem checagem.
    // O WIP de uma rodada que parou (limite, reinício) já é código novo que nunca passou por checagem: conta como mudança.
    const wipSemChecagem = await temWipSemChecagem(numero);
    const houveMudanca = fechou.mudou || wipSemChecagem;
    if (retorno?.origem === "dono" && houveMudanca) await anotar(numero, "mudou", {});
    const lidos = retorno?.origem === "dono" ? await eventos(banco, numero) : [];
    const desdeODono = lidos.slice(lidos.findLastIndex((e) => e.tipo === "volta" && e.dados?.origem === "dono") + 1);
    if (retorno?.origem === "dono" && !desdeODono.some((e) => e.tipo === "mudou")) {
      const antes = retorno.de === "feito" ? { estado: "feito", motivo: retorno.motivo ?? null, fim: new Date(agora()) }
        : retorno.de === "conferir" ? { estado: "conferir", motivo: retorno.motivo ?? null } : { estado: "pr-pronta", motivo: null };
      const c = await mudar(banco, numero, antes, { despacho, calado: true });
      if (c) await anotar(numero, "respondeu", {});
      return c;
    }
    if (!(await conferirSensiveis(card, despacho))) return null;
    if (discorda.length) {
      // O Dev discorda de achado do Review: sem checagem nesta volta; o card para até o dono decidir cada achado.
      const ids = discorda.map((a) => a.achado);
      const motivo = `O Dev discorda ${ids.length > 1 ? `dos achados ${emLista(ids)}` : `do achado ${ids[0]}`}. Decida no card.`;
      const c = await mudar(banco, numero, { estado: "travou", motivo }, { despacho });
      if (c) {
        await anotar(numero, "discordancia", { achados: discorda, volta: card.volta ?? 0 });
        await anotar(numero, "travou", { motivo });
      }
      return c;
    }
    // Lote que não é o último: a checagem roda só os testes do que mudou desde a última verde; o último olha o card inteiro.
    const lote = loteDoCard(card);
    const desde = desdeDoCard(card, await eventos(banco, numero));
    const r = await naFase(numero, "testes", async (sinal) => {
      const rodar = () => checar(card, juntos(entrada?.parar.signal, sinal), () => dizer(numero, "testes", LINHAS.testes), { desde, despacho });
      const primeira = await rodar();
      return faltouNoComputador(primeira) ? rodar() : primeira;
    });
    if (r.travar) return travar(numero, r.travar, despacho);
    if (r.semMemoria) return travarSemChecagem(numero, `${FALTOU_MEMORIA} Feche o que não usa no computador e retome o card.`, despacho);
    // O Dev não conserta a rede nem o disco: devolver a ele gastava três voltas e travava com um motivo que não era esse.
    const faltou = faltouNoComputador(r);
    if (faltou) return travarSemChecagem(numero, `Não consegui instalar as dependências do projeto: ${faltou}. Retome o card quando isso voltar.`, despacho);
    // Teste que falha às vezes (22 dez 2026: três voltas do Dev, 25 min cada, por três testes instáveis diferentes): os que caíram
    // rodam de novo, sozinhos. Passaram: segue como verde, com o aviso de quais foram.
    let instaveis = null;
    if (!r.ok && !ehOBrain(card.repo) && r.comando && r.cwd && !entrada?.parar.signal.aborted && !r.interrompida) {
      instaveis = await naFase(numero, "testes", (sinal) => repetirNoCard(r, juntos(entrada?.parar.signal, sinal), { numero, despacho }));
      if (instaveis) { r.ok = true; r.saida = ""; r.assinatura = ""; }
    }
    // Falha que a main também tem não é do card: confere contra origin/main e, se for só isso, segue como verde.
    let daBase = null;
    // A base também é teste rodando (no 21 dez levou 20 min): fica na fase, e o Parar a corta.
    if (!r.ok && !ehOBrain(card.repo) && r.comando && r.cwd && !entrada?.parar.signal.aborted && !r.interrompida) {
      daBase = await naFase(numero, "testes", (sinal) => rodarNaBaseDoCard(card, r, juntos(entrada?.parar.signal, sinal)));
      if (daBase) { r.ok = true; r.saida = ""; r.assinatura = ""; }
    }
    // A checagem pode levar até 20 min: quem perdeu o card nesse meio não grava nem o evento.
    if (!(await aindaDono(numero, despacho))) return null;
    const mudou = houveMudanca;
    // O HEAD que passou na checagem: o QA e o Review não podem mudá-lo.
    const cabeca = r.ok ? ((await ciclo.cabecaDoCard?.({ conversa: card.conversa })) ?? null) : null;
    await anotar(numero, "checagem", { ok: r.ok, saida: r.saida, assinatura: r.assinatura, comando: r.comando, volta: card.volta, mudou, ...(cabeca && { cabeca }), ...(r.semTestes && { semTestes: true }), ...(r.nadaLigado && { nadaLigado: true }), ...(r.semFerramenta && { semFerramenta: true }), ...(r.avisos?.length && { avisos: r.avisos }), ...(daBase && { base: { falhas: daBase.falhas } }), ...(instaveis && { instaveis: instaveis.falhas }), ...(r.pulados && { pulados: r.pulados }) });
    if (instaveis) await avisarSoNoCard(numero, `Passou na segunda vez; segui. Teste que falha às vezes: ${instaveis.falhas.join("; ").slice(0, 300)}`, { interno: true });
    if (daBase) await avisarSoNoCard(numero, "Os testes que falharam já falham na main; segui.", { interno: true });
    if (r.semTestes) await avisarSoNoCard(numero, SEM_TESTES, { interno: true });
    if (r.nadaLigado) await avisarSoNoCard(numero, NADA_LIGADO, { interno: true });
    for (const a of r.avisos ?? []) await avisarSoNoCard(numero, fraseDoAviso(a), { interno: false });
    if (!r.ok) await anotar(numero, "volta", { origem: "checagem", itens: [r.saida] });
    // Verde sem diff só conta como volta sem progresso quando o Dev respondia ao QA ou ao Review: a vermelha já conta pela
    // checagem, e a decisão do dono pode não pedir mudança nenhuma (contarProgresso false).
    const contarProgresso = retorno != null && retorno.origem !== "checagem" && retorno.contarProgresso !== false;
    const v = avaliarVolta(card, { ok: r.ok, mudou, assinatura: r.assinatura, contarProgresso }, freiosDe(card.agente));
    if (v.estado === "travou") {
      if (!r.ok) await dizer(numero, "testes-falharam", LINHAS.testesFalharam(false));
      const c = await mudar(banco, numero, { ...v.campos, estado: "travou", motivo: v.motivo }, { despacho });
      if (c) await anotar(numero, "freio", { motivo: v.motivo });
      return c;
    }
    if (!r.semTestes && !r.nadaLigado && !r.semFerramenta) await dizer(numero, r.ok ? "testes-passaram" : "testes-falharam", r.ok ? LINHAS.testesPassaram : LINHAS.testesFalharam());
    // Falhou: a próxima volta retoma a mesma sessão e recebe só a saída da checagem (o iniciar lê o último evento volta) e, na
    // fase de QA e Review, os itens da volta deles que ainda não fechou (ultimoRetorno). Sem a sessão, o recomeço manda tudo.
    if (v.estado === "dev") return mudar(banco, numero, { ...v.campos, estado: "na-fila", retomar: Boolean(card.sessao), motivo: null }, { despacho });
    // Passou: as entregas do lote ficam feitas, com o commit que passou (o quadro de entregas do card, entregas.mjs). A volta
    // que responde ao QA ou ao Review passa de novo pelo último lote: o leitor guarda o commit da primeira vez. Spec sem
    // entregas (o card rápida, que não tem Plano) é uma entrega só: a 0.
    const feitas = lote.tickets.length ? { de: lote.inicio, ate: lote.fim, total: lote.tickets.length } : { de: 0, ate: 1, total: 1 };
    await anotar(numero, "entregas", { ...feitas, ...(cabeca && { commit: cabeca }) });
    // Passou. Lote que não é o último fecha aqui, o card pula para o primeiro ticket depois dele e os freios zeram (I4); o
    // último segue para o QA e o Review, que olham todos os critérios, e os freios seguem contando até o Review passar.
    if (lote.tickets.length > lote.fim) {
      // Próximo lote todo da mesma área do que passou (a marca `(Área: x)` do spec): segue na mesma sessão, que já leu o spec e
      // o código dela.
      const area = areaDoLote(lote.tickets, lote);
      const prox = loteDoCard({ ...card, subcard: lote.fim });
      const mesma = area !== null && area === areaDoLote(prox.tickets, prox);
      const c = await mudar(banco, numero, { ...ZERADOS, subcard: lote.fim, etapa: "dev", estado: "na-fila", retomar: Boolean(card.sessao) && mesma, motivo: null }, { despacho });
      if (c) await anotar(numero, "subcard", { subcard: lote.fim });
      return c;
    }
    const atual = await mudar(banco, numero, v.campos, { despacho });
    if (!atual) return null;
    return seguir(atual, despacho, entrada);
  }

  // A trava, em toda volta do Dev: o card que mexe em arquivo sensível sobe para cuidadosa e não desce mais. Olha tudo o que ele
  // mudou desde a branch padrão, não só esta volta. Sem a lista (o git falhou), a rápida vira normal. false: perdeu o card.
  async function conferirSensiveis(card, despacho) {
    const numero = card.numero;
    const mudados = (await ciclo.arquivosMudados?.({ conversa: card.conversa })) ?? null;
    const arquivos = sensiveis(mudados ?? [], lerCliente(raiz).esteira?.sensivel);
    const minimo = arquivos.length ? "cuidadosa" : mudados ? null : "normal";
    if (!minimo) return true;
    const jaVale = (c) => c.nivelMinimo && !abaixo(c.nivelMinimo, minimo);
    const r = await sobreONivel(card, despacho, (c) => (jaVale(c) ? {} : { nivelMinimo: minimo, ...(abaixo(nivelDo(c), minimo) && { nivel: minimo }) }));
    if (!r) return false;
    if (jaVale(r.antes)) return true;
    const de = nivelDo(r.antes), para = nivelDo(r.depois);
    if (arquivos.length) await anotar(numero, "nivel", { de, para, por: "sensivel", arquivos: arquivos.slice(0, MAX_SENSIVEIS) });
    else if (de !== para) await anotar(numero, "nivel", { de, para, por: "sem-lista" });
    if (de !== para) await dizer(numero, "nivel", arquivos.length ? LINHAS.sensivel(assuntoDe(arquivos)) : LINHAS.semLista);
    return true;
  }

  // O que falta conferir no código que está na worktree do card agora (conferencia.mjs), com a `cabeca` dele. `semCommit`: há o que
  // conferir e o HEAD não foi lido.
  async function oQueConferir(card, lidos) {
    const ligadas = ligadasDe(card.agente), cabeca = await cabecaDe(card);
    const f = await oQueFalta({ card, lidos, ligadas, cabeca, spec: specDo(card.numero), arquivosEntre: async (desde) => (await ciclo.arquivosEntre?.({ conversa: card.conversa, desde })) ?? null });
    const pedidas = CONFERENCIAS.some((e) => precisa(card, e, ligadas));
    return { ...f, cabeca: pedidas ? cabeca : null, semCommit: pedidas && !cabeca };
  }

  // O código passou na checagem, ou uma conferência acabou: abre o que falta, na ordem (a revisão, com o Review e a Segurança
  // juntos; o QA; a PR), passando a vaga deste card. Quem decide são os eventos do card, então vale também para o que voltou da fila,
  // de um reinício ou de uma versão anterior do painel. Sem vaga ou com o processo anterior ainda fechando (409), o card espera na
  // fila nessa etapa. `retomar`: os lados que pararam no meio voltam na sessão deles. `daFila`: quem chamou é o despachante.
  async function seguir(card, despacho, entrada, { retomar = false, daFila = false } = {}) {
    if (entrada?.encerrada) return null;
    const lidos = await eventos(banco, card.numero);
    const f = await oQueConferir(card, lidos);
    if (f.semCommit) return travar(card.numero, "Não consegui ler o commit do worktree do card para conferir o código.", despacho);
    if (f.revisao.length) return abrirOuEsperar(card, f.revisao[0], despacho, entrada, { daFila, retomar, abrir: (o) => iniciarRevisao(card, { ...o, lados: f.revisao, retomar }) });
    const leves = levesPendentes(card, lidos, f.cabeca);
    if (f.reprovados.length) return devolverRevisao(card, f.reprovados, leves, despacho);
    if (leves.length && !jaFoiPorLeves(lidos)) return devolverLeves(card, leves, despacho);
    if (f.qa) return abrirOuEsperar(card, "qa", despacho, entrada, { daFila });
    return abrirPR(card, despacho, entrada);
  }

  async function abrirOuEsperar(card, prox, despacho, entrada, { daFila = false, retomar = false, abrir = (o) => iniciar(card, prox, o) } = {}) {
    if (entrada?.encerrada) return null;
    try { return await abrir({ substituir: entrada, dono: despacho }); }
    catch (e) {
      if (e?.status === 409) {
        // O despachante na hora não o pega de novo até o próximo tique: o que deu 409 agora daria de novo, em volta.
        if (daFila) voltaram.add(card.numero);
        return mudar(banco, card.numero, { estado: "na-fila", etapa: prox, retomar, motivo: null }, { despacho });
      }
      return travar(card.numero, `Não consegui abrir a etapa ${prox}: ${e.message}`, despacho);
    }
  }

  // A PR do card: corpo com o spec, o qa.md, o review.md, os achados descartados e a última checagem verde.
  // Os freios só zeram na primeira PR. Depois dela, as voltas do vigia (CI, comentários) e as de checagem, QA e Review que
  // vêm em seguida somam até travar ou até o Retomar: senão um CI vermelho giraria sem fim.
  // A fase começa antes de tudo: a troca de nível que já estava em andamento acaba e é lida aqui, e dali em diante é recusada.
  async function abrirPR(card, despacho, entrada = null) {
    const numero = card.numero;
    const r = await naFase(numero, "pr", async () => {
      await trocas.get(numero);
      const atual = await aindaDono(numero, despacho);
      if (!atual) return {};
      const lidos = await eventos(banco, numero);
      // O dono pode ter trocado o nível com a revisão rodando: o que ele passou a pedir ainda é devido.
      const f = await oQueConferir(atual, lidos);
      return f.semCommit || faltaAlgo(f) ? { falta: atual } : { fim: await entregarPR(atual, despacho, lidos, f.cabeca) };
    });
    return r.falta ? seguir(r.falta, despacho, entrada) : r.fim ?? null;
  }

  // `cabeca`: o commit que as conferências viram; a PR sai com ele ou não sai. null com todas desligadas.
  async function entregarPR(card, despacho, lidos, cabeca = null) {
    const numero = card.numero;
    const pasta = pastaDeTrabalho(raiz, numero);
    const ler = (nome) => { try { return readFileSync(join(pasta, nome), "utf8"); } catch { return null; } };
    const ligadas = ligadasDe(card.agente);
    // Card que virou rápida no caminho pode ter o qa.md de uma volta anterior: ele não fala do código desta PR.
    const comQa = ligada(ligadas, "qa") && (nivelDo(card) !== "rapida" || desdeODev(lidos).some((e) => e.tipo === "qa"));
    const checagemVerde = lidos.filter((e) => e.tipo === "checagem" && e.dados?.ok === true).at(-1)?.dados ?? null;
    // O endereço do painel (linha Card: e links dos prints) só vai a repo privado de um dono de donosMain: em repo público
    // ou de outra org ele publicaria o domínio do painel e o id do card. Sem saber (gh falhou), não vai.
    const painel = await soDoDono(card.repo);
    // Spec, qa.md e review.md vêm do modelo: nada de segredo do painel no corpo público da PR.
    const corpo = mascarar(corpoDaPR(card, {
      spec: ler("spec.md") ?? "",
      qa: comQa ? ler("qa.md") : null,
      review: ligada(ligadas, "review") ? ler("review.md") : null,
      seguranca: precisa(card, "seguranca", ligadas) || ultimoFecho(desdeODev(lidos), "seguranca") ? ler("seguranca.md") : null,
      decisoes: decisoesDe(lidos).filter((x) => x.decisao === "descartar"),
      checagem: checagemVerde,
      dominio: painel ? env?.PAINEL_DOMINIO : "",
      privado: painel === true,
      link: painel ? (linkDoCard(card.conversa, env) ?? "") : "",
    }), segredosPadrao());
    const e = await ciclo.entregarCard({ conversa: card.conversa, titulo: mensagemDeCommit(tituloDaPr(ler("spec.md") ?? "", reservaDoTitulo(card), card.repo)), corpo, ...(cabeca && { cabeca }) });
    // Entrega na pasta do card (site de exemplo, relatório): nada mudou no repo, então não há PR nem merge a esperar.
    if (e?.semMudanca) {
      const motivo = "entrega na pasta do card, sem mudança no repo";
      const c = await mudar(banco, numero, { ...ZERADOS, estado: "feito", motivo }, { despacho });
      if (c) {
        await anotar(numero, "feito", { motivo });
        await dizer(numero, "sem-pr", LINHAS.semPR(pasta));
      }
      return c;
    }
    if (!e?.pr) return travar(numero, e?.erro ?? "A PR não foi aberta.", despacho);
    const c = await mudar(banco, numero, { ...(card.pr ? {} : ZERADOS), estado: "pr-pronta", pr: e.pr, motivo: null }, { despacho });
    if (c) {
      await anotar(numero, "pr", { pr: e.pr, ...(cabeca && { commit: cabeca }) });
      await dizer(numero, "pr", LINHAS.prPronta, { link: e.pr });
    }
    return c;
  }

  // Depois do QA e da revisão: o que eles deixaram em arquivo rastreado vai para um stash, todo não rastreado novo desde a
  // foto do começo da etapa sai do worktree (nada disso chega à PR), e um commit deles trava o card. Sem a foto ou sem o
  // HEAD, trava também (fail closed). undefined = segue; senão, o que o concluir devolve.
  async function limparDepoisDa(card, etapa, despacho) {
    const numero = card.numero;
    const nome = etapa === "seguranca" ? "agente de Segurança" : NOME_DA_CONFERENCIA[etapa];
    const lidos = await eventos(banco, numero);
    const foto = lidos.findLast((e) => e.tipo === "etapa" && e.dados?.etapa === etapa && e.dados?.nova)?.dados?.foto;
    if (!Array.isArray(foto)) return travar(numero, `Não achei a lista dos arquivos do worktree do começo do ${nome}; não sei o que ele criou.`, despacho);
    const rotulo = `esteira ${numero} ${etapa} volta ${card.volta ?? 0}`;
    const d = await ciclo.descartarMudancas({ conversa: card.conversa, rotulo, manter: foto });
    // Sem o stash ou sem apagar o que ele criou, o worktree fica com o que não passou na checagem: não segue.
    if (d?.erro) return travar(numero, `Não consegui limpar o que o ${nome} deixou no worktree: ${d.erro}`, despacho);
    if (d?.descartou) await anotar(numero, "aviso", { texto: `O ${nome} mexeu no código; guardei num stash e segui com o código que passou na checagem.`, rotulo, interno: true });
    if (d?.apagados?.length) {
      const lista = d.apagados.slice(0, 20), mais = d.apagados.length - lista.length;
      await anotar(numero, "apagados", { etapa, arquivos: lista, mais, texto: `Apaguei do worktree os arquivos novos que o ${nome} criou: ${lista.join(", ")}${mais ? ` e mais ${mais}` : ""}.` });
    }
    if (d?.novos?.length) {
      const mais = d.maisNovos ? ` e mais ${d.maisNovos}` : "";
      await anotar(numero, "aviso", { texto: `Já havia arquivos novos no worktree antes do ${nome}; ficaram e entram no próximo commit do Dev: ${d.novos.join(", ")}${mais}.`, arquivos: d.novos, mais: d.maisNovos ?? 0, interno: true });
    }
    const verde = lidos.filter((e) => e.tipo === "checagem" && e.dados?.ok === true).at(-1)?.dados?.cabeca;
    const agoraEm = await ciclo.cabecaDoCard?.({ conversa: card.conversa });
    if (!verde || !agoraEm) return travar(numero, `Não consegui ler o HEAD do worktree do card para conferir se o ${nome} commitou.`, despacho);
    if (agoraEm !== verde) {
      return travar(numero, `O ${nome} fez commit no worktree do card; o código já não é o que passou na checagem. Volte o worktree com git reset --hard ${verde} e clique em Retomar.`, despacho);
    }
    return undefined;
  }

  // QA verde: todo critério passou (o pronta já conferiu que cada um do spec tem resultado e evidência). Senão, o card volta ao Dev
  // pelos freios.
  async function fecharQa(card, despacho, entrada, pasta) {
    const numero = card.numero;
    const { criterios } = lerQa(readFileSync(join(pasta, "qa.md"), "utf8"));
    const falhos = criterios.filter((c) => !c.passou);
    const lidos = await eventos(banco, numero);
    await anotar(numero, "barrou", { etapa: "qa", barrou: falhos.length > 0, criterios: criterios.length });
    if (!falhos.length) {
      const { commit = null, spec = null } = lidos.findLast((e) => e.tipo === "etapa" && e.dados?.etapa === "qa")?.dados ?? {};
      await anotar(numero, "qa", { criterios, ...(commit && { commit }), ...(spec && { spec }) });
      return seguir(card, despacho, entrada);
    }
    // A volta pede para desfazer e o dono falou depois do plano: decide ele, não o critério antigo.
    if (pedeDesfazer(falhos) && falasDoDono(lidos).length) return perguntarSeDesfaz(card, falhos, despacho);
    const ids = falhos.map((c) => `C${c.numero}`);
    return devolver(card, "qa", falhos, `QA: ${ids.length > 1 ? `critérios ${emLista(ids)} falharam` : `critério ${ids[0]} falhou`}`, { despacho });
  }

  // A revisão: o Review (código) e a Segurança, cada um no seu `claude`, sobre o mesmo commit. É uma rodada só do card (um despacho,
  // uma entrada em `vivas`, um Parar para os dois); o segundo lado fica em `entrada.par`. Cada lado grava o resultado dele nos eventos
  // assim que acaba, então a queda, o limite ou o Parar no meio de um não perde o do outro: quem volta roda só o que falta (seguir).
  // `lados`: ["review"], ["seguranca"] ou os dois. `retomar`: o lado que parou no meio volta na sessão dele.
  async function iniciarRevisao(card, { lados, retomar = false, substituir = null, dono } = {}) {
    const numero = card.numero;
    if (card.repo == null) throw erro(409, SEM_REPO);
    const atual = vivas.get(numero);
    if (atual && atual !== substituir) throw erro(409, "Este card já tem uma etapa rodando.");
    if (fechando(numero)) throw erro(409, FECHANDO);
    const skills = new Map(lados.map((etapa) => [etapa, skillsPara(etapa, card)]));
    for (const [etapa, { abertura, faltam }] of skills) {
      if (!abertura || !faltam.includes(abertura)) continue;
      if (atual) soltar(atual);
      console.warn(`Esteira: card ${numero} travou sem a skill ${abertura} (etapa ${etapa}).`);
      await travar(numero, faltaASkill(abertura), dono, { etapa });
      return null;
    }
    for (const outra of conferirVaga(numero, false, freiosDe(card.agente))) encerrar(outra, "preemptada");
    const parar = new AbortController();
    const lado = (etapa) => ({ numero, etapa, pessoa: card.pessoa, comDono: false, revisor: true, parar, controle: null, despacho: null, ...ouvidos() });
    const entrada = { ...lado(lados[0]), encerrada: null };
    entrada.par = lados[1] ? { ...lado(lados[1]), get encerrada() { return entrada.encerrada; } } : null;
    vivas.set(numero, entrada);
    let pego = null;
    const falhar = async (etapa, motivo, despacho) => { soltar(entrada); await travar(numero, motivo, despacho, { etapa }); return null; };
    try {
      await esperarResposta(numero);
      const lido = await lerCard(banco, numero);
      if (lido?.esforco && lido.esforco !== card.esforco) card = { ...card, esforco: lido.esforco };
      const pasta = pastaDeTrabalho(raiz, numero);
      for (const [etapa, { faltam, doMotor }] of skills) {
        for (const n of faltam) await anotar(numero, "aviso", { texto: `Falta a skill ${n}; a etapa ${etapa} roda sem ela.` });
        if (!doMotor.length) continue;
        try { (etapa === entrada.etapa ? entrada : entrada.par).pluginDoMotor = montarPluginDoMotor(doMotor, join(pasta, "skills-do-motor"), skillsDoMotor); }
        catch (e) { return falhar(etapa, `Não consegui preparar as skills desta etapa: ${e.message}`, dono); }
      }
      const lidos = await eventos(banco, numero);
      const cabeca = await cabecaDe(card);
      const foto = await fotoDoWorktree(card, lidos, entrada.etapa);
      if (!foto) return falhar(entrada.etapa, "Não consegui listar os arquivos do worktree antes da revisão.", dono);
      // Quem revisa não tem terminal: o diff do card vai pronto, num arquivo da pasta dele.
      const completo = join(pasta, "diff-completo.patch");
      const d = await ciclo.diffDoCard({ conversa: card.conversa, arquivo: completo });
      if (d?.erro) return falhar(entrada.etapa, `Não consegui preparar o diff do card para a revisão: ${mascarar(d.erro, segredos())}`, dono);
      const abertas = pendentes(lidos).map((m) => m.id);
      const doDono = mensagensAoAbrir(lidos, lidos.findLastIndex((e) => e.tipo === "etapa"), abertas);
      Object.assign(entrada, { noPedido: abertas, dadas: new Set(abertas), lidas: [...abertas] });
      const bloco = await situacaoAgora({ card, lidos, deploy, agora: agora() });
      const despacho = randomUUID();
      const sessoes = lados.map((etapa) => (retomar ? sessaoQueParou(card, lidos, etapa, cabeca) : null));
      const abrir = lados.map((etapa, i) => ({ retomada: Boolean(sessoes[i]), sessao: sessoes[i] ?? randomUUID() }));
      const gravado = await mudar(banco, numero, { despacho, sessao: abrir[0].sessao, retomar: false, etapa: entrada.etapa, estado: "fazendo", motivo: null, retomarEm: null }, { despacho: dono });
      if (!gravado && dono !== undefined) { soltar(entrada); return null; }
      if (!gravado) throw erro(404, "Card não encontrado.");
      pego = despacho;
      entrada.despacho = despacho;
      if (entrada.par) entrada.par.despacho = despacho;
      if (entrada.encerrada) {
        if (entrada.encerrada === "cancelada") return mudar(banco, numero, { estado: "cancelado", despacho: null }, { despacho });
        return gravado;
      }
      const lote = loteDoCard(gravado);
      const rodada = { card: gravado, lidos, cabeca, foto, completo, pasta, bloco, doDono, lote, spec: marcaDoSpec(specDo(numero)) };
      const os = [entrada, entrada.par].filter(Boolean).map((l, i) => ({ lado: l, ...abrir[i] }));
      acompanhar(rodarRevisao(rodada, os, entrada, despacho).catch((e) => console.error(`esteira: revisão do card ${numero} falhou: ${e?.message ?? e}`)));
      return gravado;
    } catch (e) {
      soltar(entrada);
      if (pego) { await travar(numero, `Não consegui abrir a revisão: ${e?.message ?? e}`, pego, { etapa: entrada.etapa }); return null; }
      throw e;
    }
  }

  // A sessão do lado que parou no meio (limite, reinício, Parar), se ainda vale: ele começou, não fechou, nenhuma outra etapa rodou
  // depois e o código é o mesmo. null: começa do zero. Card de versão anterior não tem a sessão no evento: vale a do card.
  function sessaoQueParou(card, lidos, etapa, cabeca) {
    const i = lidos.findLastIndex((e) => e.tipo === "etapa" && e.dados?.etapa === etapa);
    if (i < 0) return null;
    const { commit, sessao } = lidos[i].dados, depois = lidos.slice(i + 1);
    if ((commit && commit !== cabeca) || depois.some((e) => ehFecho(e, etapa) || (e.tipo === "etapa" && !DA_REVISAO.includes(e.dados?.etapa)))) return null;
    return depois.findLast((e) => e.tipo === "sessao" && e.dados?.etapa === etapa)?.dados.sessao ?? sessao ?? (card.etapa === etapa ? card.sessao : null) ?? null;
  }

  // Cabem os dois ao mesmo tempo? Pelas vagas de `claude` do painel, pelo freio de processos do agente (os outros cards contam) e pela
  // memória livre agora. Não cabendo, um roda depois do outro, com o mesmo resultado.
  async function cabemDois(card, entrada) {
    const r = await Promise.resolve(recursos()).catch(() => null);
    if (!cabeMais(r, 2)) return false;
    if (vagas && vagas.livres() < 2) return false;
    const outros = somaDos([...vivas.values()].filter((v) => v.numero !== card.numero)) + fechandoFora(card.numero);
    // Sem await daqui em diante: quem pergunta em seguida já conta os dois.
    entrada.juntos = outros + 2 <= freiosDe(card.agente).processos;
    return entrada.juntos;
  }

  async function rodarRevisao(rodada, os, entrada, despacho) {
    const { card } = rodada;
    const um = async (o) => {
      try { return { etapa: o.lado.etapa, ...(await rodarLado(rodada, o, entrada)) }; }
      catch (e) { return { etapa: o.lado.etapa, limite: e?.limite ?? null, semLogin: e?.semLogin === true, erro: e?.message ?? String(e) }; }
      finally { fecharPerguntas(o.lado); o.lado.fechado = true; await o.lado.gravando; }
    };
    try {
      const fins = [];
      if (os.length > 1 && (await cabemDois(card, entrada))) fins.push(...await Promise.all(os.map(um)));
      else for (const [i, o] of os.entries()) {
        const fim = await um({ ...o, depois: os.slice(i + 1).map((x) => x.lado.etapa) });
        fins.push(fim);
        // A conta parou: o outro lado pararia igual. Qualquer outra falha é só deste: o outro roda e o resultado dele fica.
        if (entrada.encerrada || fim.perdeu || fim.limite || fim.semLogin) break;
      }
      await fecharRevisao(card, fins, despacho, entrada);
    } catch (e) { await travar(card.numero, `A revisão não fechou: ${e?.message ?? e}`, despacho).catch(() => {}); }
    finally { soltar(entrada); }
  }

  // Um lado da revisão, do começo ao resultado gravado: `{}`, `{ limite }`, `{ erro, semLogin }` ou `{ perdeu }` (parado, ou o card já é
  // de outra rodada).
  async function rodarLado({ card, lidos, cabeca, foto, completo, pasta, bloco, doDono, lote, spec }, { lado, sessao, retomada, depois = [] }, principal) {
    const { numero } = card, { etapa, despacho } = lado, nome = NOME_DA_CONFERENCIA[etapa];
    if (lado.encerrada) return { perdeu: true };
    const daCabeca = lado === principal;
    // O relatório da rodada anterior não vale para esta: fica guardado com o número da volta (o pronta não o acha).
    let arquivado = null;
    if (!retomada) {
      try { arquivado = arquivarRelatorio(pasta, etapa, card.volta ?? 0); }
      catch (e) { return { erro: `Não consegui guardar o ${etapa}.md da rodada anterior: ${e.message}` }; }
    }
    const anterior = await conferidoAntes(card, etapa, lidos, arquivado);
    let novo = null;
    if (anterior) {
      novo = join(pasta, `diff-novo-${etapa}.patch`);
      const d = await ciclo.diffDoCard({ conversa: card.conversa, desde: anterior.commit, arquivo: novo });
      if (d?.erro) return { erro: `Não consegui preparar o diff do card para a revisão: ${mascarar(d.erro, segredos())}` };
    }
    // `depois`: a que espera esta acabar, quando as duas não rodam ao mesmo tempo (o tempo que falta soma as duas).
    await evento(banco, numero, "etapa", { etapa, despacho, nova: !retomada, ligadas: listaDasLigadas(card.agente), ...(depois.length && { depois }), sessao, commit: cabeca, spec, ...(!retomada && { foto }), ...(arquivado && { arquivado: basename(arquivado) }) });
    if (!retomada && !lado.encerrada) await dizer(numero, etapa, LINHAS[etapa]);
    lado.posicao = { etapa, ticket: lote.inicio + 1, ate: lote.fim, tickets: lote.tickets.length };
    lado.sessao = sessao;
    const ligadas = ligadasDe(card.agente);
    const pedido = [pedidoDaEtapa({
      card, etapa, pasta, mensagens: daCabeca ? doDono.mensagens : [], descartados: descartadosDe(lidos), padrao: ciclo.estadoDe?.(card.conversa)?.padrao,
      anterior, diff: { completo, novo }, segurancaAParte: precisa(card, "seguranca", ligadas), codigoAParte: precisa(card, "review", ligadas),
      instrucoes: instrucoesDaEtapa({ raiz, card, lidos, etapa }), anexos: anexosDoCard(raiz, numero), situacao: bloco, estado: estadoDa(lado), idioma: idiomaDe(card), falasDoDono: falasDoDono(lidos), naoRodou: oQueNaoRodouNaChecagem(lidos),
    }), daCabeca && doDono.respondidas].filter(Boolean).join("\n\n");
    const trocarSessao = async (nova) => {
      if (!(daCabeca ? await mudar(banco, numero, { sessao: nova }, { despacho }) : await aindaDono(numero, despacho))) return false;
      await evento(banco, numero, "sessao", { etapa, sessao: nova });
      return true;
    };
    let vez = { texto: pedido, sessao, primeira: !retomada };
    for (;;) {
      if (lado.encerrada) return { perdeu: true };
      const r = await comRecomeco(card, etapa, lado, { ...vez, pasta, recomeco: pedido, trocarSessao });
      if (!r || lado.encerrada || !(await aindaDono(numero, despacho))) return { perdeu: true };
      if (r.limite) return { limite: r.limite };
      if (r.erro) return { semLogin: r.semLogin === true, erro: r.fraseDoPainel ? r.erro : `O Claude terminou com erro: ${r.erro}` };
      const relatorio = relatorioDaFala(r.textos?.length ? r.textos : [r.texto]);
      if (relatorio) gravarAtomico(join(pasta, `${etapa}.md`), mascarar(relatorio, segredos()));
      await lado.gravando;
      const fala = semRelatorio(textoDoResultado(r)).trim();
      if (fala && !lado.ditas.has(fala)) {
        const ids = lado.turnoFechado ? [] : [...lado.lidas, ...lado.aLer];
        if (await naConversa(card, "assistant", fala) && ids.length) { await anotar(numero, "respondida", { ids }); responderNoTelegram(card, fala); }
      }
      const p = pronta(etapa, pasta, { ligadas, card });
      if (p.ok) break;
      await anotar(numero, "incompleta", { etapa, motivo: p.motivo });
      if (await jaReabriu(numero, etapa)) return { erro: `A etapa ${etapa} não fechou duas vezes: ${p.motivo}.` };
      vez = { texto: `[Painel: a etapa ainda não fechou: ${p.motivo}. Sua última mensagem precisa ser o relatório inteiro, com a seção ## Findings.]`, sessao: lado.sessao, primeira: false };
    }
    // Verde: zero bloqueante fora dos que o dono descartou. O resultado entra já, sem esperar o outro lado.
    const { achados } = lerReview(readFileSync(join(pasta, `${etapa}.md`), "utf8"), etapa);
    const itens = semDescartados(achados.filter((a) => a.bloqueante), descartadosDe(await eventos(banco, numero)));
    if (!(await aindaDono(numero, despacho))) return { perdeu: true };
    await anotar(numero, "barrou", { etapa, barrou: itens.length > 0, achados: achados.length });
    await evento(banco, numero, itens.length ? "reprovou" : etapa, { ...(itens.length && { etapa, itens }), achados, commit: cabeca, spec });
    return {};
  }

  // Os dois lados acabaram. Se um caiu, o card para por ele (o resultado do outro já está gravado); senão o seguir decide pelos eventos:
  // uma volta só ao Dev com os achados dos dois, o QA ou a PR.
  async function fecharRevisao(card, fins, despacho, entrada) {
    const { numero } = card;
    if (entrada.encerrada || fins.some((f) => f.perdeu)) return null;
    const dono = await aindaDono(numero, despacho);
    if (!dono) return null;
    const limite = fins.find((f) => f.limite);
    const caiu = fins.find((f) => f.erro && !f.limite);
    if (caiu) {
      const trocado = caiu.semLogin ? await seTrocouDeConta(numero, contaDe(card), despacho) : null;
      return trocado ?? travar(numero, caiu.erro, despacho, { etapa: caiu.etapa }, { semLogin: caiu.semLogin ? contaDe(card) : null });
    }
    if (limite) return porLimite(dono, limite.limite, despacho, contaDe(card));
    const parou = await limparDepoisDa(dono, entrada.etapa, despacho);
    if (parou !== undefined) return parou;
    return seguir(dono, despacho, entrada);
  }

  const levesPendentes = (card, lidos, cabeca) => levesEmAberto(card, lidos, ligadasDe(card.agente), cabeca);

  // A revisão passou, mas deixou leves: o Dev os corrige antes do QA e da PR, uma vez só por entrega. Não conta nos freios (um leve
  // nunca trava o card), e se o Dev não mudar nada o card segue. `daPR`: o dono pediu com a PR pronta (arrumarSobras): só sai de
  // pr-pronta, uma vez, e os freios zeram, porque quem pediu foi ele.
  async function devolverLeves(card, leves, despacho, { daPR = false } = {}) {
    const itens = leves.flatMap((l) => l.itens), conferentes = leves.map((l) => l.etapa);
    const c = await mudar(banco, card.numero, { ...(daPR && ZERADOS), etapa: "dev", retomar: false, estado: "na-fila", motivo: null }, { despacho, ...(daPR && { de: ["pr-pronta"] }) });
    if (!c) return null;
    await anotar(card.numero, "volta", { origem: "review", itens, conferentes, soLeves: true, contarProgresso: false });
    const quem = conferentes.join() === "seguranca" ? "seguranca" : "review";
    await dizer(card.numero, `${quem}-devolveu`, (quem === "seguranca" ? LINHAS.segurancaDevolveu : LINHAS.reviewDevolveu)(itens.length, true));
    return c;
  }

  // "Arrumar antes": os achados pequenos que sobraram na PR voltam ao Dev como na volta de cima, e a mesma PR é atualizada. `commit`:
  // o que o dono viu. Com o card fora de pr-pronta ou noutro commit, nada muda. O que sobrar depois pergunta de novo (jaFoiPorLeves).
  async function arrumarSobras({ numero, commit }) {
    const card = await exigirEstado(numero, ["pr-pronta"], "Este card não está com a PR pronta.");
    const lidos = await eventos(banco, card.numero);
    const sobras = sobrasDaPR(card, lidos, ligadasDe(card.agente));
    if (!sobras) throw erro(409, "Não há mais achados em aberto.");
    if (commit !== sobras.commit) throw erro(409, "A PR mudou desde que você viu. Confira de novo.");
    if (mandando.has(card.numero)) throw erro(409, "Este card já está indo para a main.");
    const c = await devolverLeves(card, sobras.leves, card.despacho ?? undefined, { daPR: true });
    if (!c) throw erro(409, MUDOU);
    return c;
  }

  // Uma volta ao Dev com os bloqueantes de todos que reprovaram este commit: conta uma vez nos freios. Os `leves` vão junto, porque
  // o Dev já está com o código aberto, mas não pesam no motivo nem nos freios.
  function devolverRevisao(card, reprovados, leves, despacho) {
    const itens = reprovados.flatMap((r) => r.itens), ids = itens.map((a) => a.id), conferentes = reprovados.map((r) => r.etapa);
    const motivo = `${emLista(conferentes.map((e) => NOME_DA_CONFERENCIA[e]))}: ${ids.length > 1 ? `achados ${emLista(ids)} bloqueantes` : `achado ${ids[0]} bloqueante`}`;
    const todos = [...itens, ...leves.flatMap((l) => l.itens)];
    const quem = DA_REVISAO.filter((e) => conferentes.includes(e) || leves.some((l) => l.etapa === e));
    return devolver(card, "review", todos, motivo, { despacho }, reprovados.map((r) => assinaturaDaEtapa(r.etapa, r.itens)), { conferentes: quem });
  }

  // A rede do QA que quer desfazer: o card trava na etapa dev com a volta do QA gravada (o Retomar a leva ao Dev, como
  // sempre) e uma pergunta ao dono. Não conta nos freios: quem decide é ele (decidirDesfazer). O aviso é a pergunta, com as
  // opções (como a de uma etapa em segundo plano), e não a linha de "Travou".
  async function perguntarSeDesfaz(card, falhos, despacho) {
    const numero = card.numero;
    // Sem quem mande a pergunta (avisos sem `pergunta` nem `dizer`), fica a linha de "Travou", como antes.
    const c = await travar(numero, MOTIVO_DESFAZER, despacho, { etapa: "dev", retomar: false }, { calado: Boolean(avisos?.pergunta || avisos?.dizer) });
    if (!c) return null;
    await anotar(numero, "volta", { origem: "qa", itens: falhos });
    const perguntas = [{
      header: "Desfazer?", question: PERGUNTA_DESFAZER, multiSelect: false, options: [
        { label: MANTER, description: "Fica o que você pediu; atualizo o plano para contar com isso." },
        { label: DESFAZER, description: "Volto ao plano antigo e desfaço o trabalho." },
      ],
    }];
    await anotar(numero, "pergunta", { id: `${PREFIXO_DESFAZER}${randomUUID()}`, painel: true, perguntas });
    avisarPergunta(c, perguntas, true);
    return c;
  }

  // A resposta à pergunta do perguntarSeDesfaz. Só vale com o card ainda travado por ela (o Retomar já decidiu). Manter: a
  // decisão do dono vai ao Dev, que atualiza o spec e não desfaz nada; a checagem e o QA rodam de novo (sem mudança no repo
  // não conta nos freios). Desfazer: o Retomar leva a volta do QA, como antes.
  async function decidirDesfazer({ numero, id, respostas }) {
    const card = await lerCard(banco, numero);
    if (!card) throw erro(404, "Card não encontrado.");
    const lidos = await eventos(banco, numero);
    const i = lidos.findLastIndex((e) => e.tipo === "pergunta" && e.dados?.id === id);
    if (i < 0) throw erro(400, "Essa pergunta não existe neste card.");
    if (card.estado !== "travou" || seguiuDepois(lidos, i)) throw erro(409, "Essa pergunta já não vale: o card já seguiu.");
    if (!(await evento(banco, numero, "resposta", { id, respostas }))) throw erro(409, JA_RESPONDIDA);
    const escolha = semRecomendada(String(Object.values(respostas).find((v) => typeof v === "string" && v.trim()) ?? "")).trim();
    if (/^(?:manter|mantenha|mant[ée]m|keep|leave)\b/i.test(escolha)) {
      const volta = lidos.findLast((e) => e.tipo === "volta" && e.dados?.origem === "qa")?.dados?.itens ?? [];
      const criterios = volta.map((c) => `C${c.numero}${c.titulo ? ` (${c.titulo})` : ""}`).join(", ");
      await anotar(numero, "volta", { origem: "decisao", contarProgresso: false, itens: [
        `[Painel: o QA reprovou ${criterios || "um critério"} pedindo para desfazer o trabalho, e o dono escolheu "${MANTER}".] ` +
          "Não desfaça nada. Atualize o spec.md: o critério que a fala dele contradiz sai como superado pelo dono, com a fala citada, e registre a decisão no decisoes.md com a data.",
      ] });
    }
    try { await retomar({ numero }); }
    catch (e) { await desfazerResposta(banco, numero, id).catch(() => {}); throw e; }
    return { entregue: true, reaberta: true };
  }

  // Volta devolvida pelo QA, pelo Review, pelo CI ou por comentário na PR: conta nos freios e o card volta ao Dev com os
  // itens (evento volta). Travado pelo freio, fica na etapa dev: o Retomar leva os mesmos itens ao Dev. `guarda`: as opções
  // do mudar (o despacho da rodada, ou o estado pr-pronta para o vigia). `conferentes`: quem reprovou na revisão (origem "review").
  async function devolver(card, origem, itens, motivo, guarda, assinatura = assinaturaDaEtapa(origem, itens), { conferentes = null } = {}) {
    const v = avaliarVolta(card, { ok: false, origem, assinatura }, freiosDe(card.agente));
    const travou = v.estado === "travou";
    const c = await mudar(banco, card.numero, { ...v.campos, etapa: "dev", retomar: false, estado: travou ? "travou" : "na-fila", motivo: travou ? v.motivo : motivo }, guarda);
    if (!c) return null;
    await anotar(card.numero, "volta", { origem, itens, ...(conferentes && { conferentes }) });
    const quem = conferentes?.join() === "seguranca" ? "seguranca" : origem;
    const linha = { qa: LINHAS.qaDevolveu, review: LINHAS.reviewDevolveu, seguranca: LINHAS.segurancaDevolveu }[quem];
    if (linha) await dizer(card.numero, `${quem}-devolveu`, linha(itens.length, !travou));
    if (travou) await anotar(card.numero, "freio", { motivo: v.motivo });
    return c;
  }

  // O último começo de etapa do card: se foi com este despacho (a sessão gravada é a dela) e se ficou pergunta sem resposta.
  async function situacao(numero, despacho) {
    const lidos = await eventos(banco, numero);
    let desde = -1, comecou = false;
    lidos.forEach((e, i) => { if (e.tipo === "etapa") { desde = i; comecou = e.dados?.despacho === despacho; } });
    const respondidas = new Set(lidos.filter((e) => e.tipo === "resposta").map((e) => e.dados?.id));
    const pergunta = lidos.slice(desde + 1).some((e) => e.tipo === "pergunta" && !respondidas.has(e.dados?.id));
    const dev = lidos.some((e) => e.tipo === "etapa" && e.dados?.etapa === "dev");
    return { comecou, pergunta, dev };
  }

  // O card que o tique pegou: abre a etapa. A reserva segura a vaga até aqui, e o finally sempre a solta.
  // Não há checagem prévia no refactor: rodaria a suíte inteira na VPS. A falha que já existe na main é vista depois, na
  // checagem do Dev, rodando só o arquivo que falhou em origin/main (rodarNaBaseDoCard).
  async function partir(card, etapa, reserva, dono) {
    try {
      if (reserva.encerrada) return;
      // Conferência na fila: abre a que falta agora (o nível pode ter mudado, ou o card vem de antes de uma troca de ordem). O QA que
      // parou no meio volta na sessão dele.
      if (CONFERENCIAS.includes(etapa) && !(etapa === "qa" && card.retomar)) { await seguir(card, dono, reserva, { retomar: card.retomar, daFila: true }); return; }
      const fechou = etapa === "dev" ? devFechado(await eventos(banco, card.numero)) : null;
      if (fechou) { await depoisDoCommit(card, fechou, dono, reserva); return; }
      await iniciar(card, etapa, { retomar: card.retomar, dono, substituir: reserva });
    } catch (e) {
      // Sem vaga (corrida rara): volta à fila. Outro erro: trava com o motivo.
      // O despachante na hora não o pega de novo até o próximo tique: o que deu 409 agora daria de novo, em volta.
      if (e?.status === 409) { voltaram.add(card.numero); await mudar(banco, card.numero, { estado: "na-fila" }, { despacho: dono }).catch(() => {}); }
      else await travar(card.numero, `Não consegui abrir a etapa ${etapa}: ${e?.message ?? e}`, dono).catch(() => {});
    } finally { soltar(reserva); }
  }

  // O título do card que roda ou espera antes deste em segundo plano, ou null.
  async function naFrenteDe(numero) {
    const outro = cardDaEspera((await lerCard(banco, numero))?.motivo);
    if (outro) return (await lerCard(banco, outro))?.titulo ?? null;
    const viva = [...vivas.values()].find((v) => !v.comDono && v.numero !== numero);
    if (viva) return (await lerCard(banco, viva.numero))?.titulo ?? null;
    const na = await listarCards(banco, { estados: ["na-fila"], fila: true }), eu = na.findIndex((c) => c.numero === numero);
    return na.find((c, i) => (eu < 0 ? c.numero < numero : i < eu) && !(c.retomarEm && new Date(c.retomarEm).getTime() > agora()))?.titulo ?? null;
  }

  // Card pronto ou concluído com mensagem sem resposta: volta ao Dev com elas. null se nada mudou. `emCurso`: a mensagem que um
  // turno de resposta já responde agora; ela não reabre o card.
  async function reabrirParaResponder(card, lidos, emCurso = null) {
    const vezes = (id) => lidos.filter((e) => e.tipo === "volta" && e.dados?.ids?.includes(id)).length;
    const abertas = pendentes(lidos).filter((m) => m.id !== emCurso), perdidas = abertas.filter((m) => vezes(m.id) >= MAX_REABERTURAS);
    if (perdidas.length) {
      await anotar(card.numero, "respondida", { ids: perdidas.map((m) => m.id), desistiu: true });
      await dizer(card.numero, "desisti", LI.desisti);
    }
    const restam = abertas.filter((m) => !perdidas.includes(m));
    return restam.length ? pedirAoDev(card, "dono", restam.map((m) => m.texto), restam.map((m) => m.id)) : null;
  }

  // Card parado que espera o dono (travado, plano para aprovar): diz uma vez que leu e o que falta dele.
  async function dizerOQueFalta(card, lidos) {
    // Travado: o dono recebe uma resposta de verdade (um agente que vê o card), nunca "toque em Retomar" sem resposta.
    // À parte: o turno leva minutos, e quem chama é o tique.
    if (card.estado === "travou") { responderAParte(card, lidos); return; }
    const chave = `li-parado-${pendentes(lidos).at(-1)?.id}`;
    if (lidos.some((e) => e.tipo === "andamento" && e.dados?.chave === chave)) return;
    await dizer(card.numero, chave, card.estado === "spec-para-aprovar" ? LI.plano : discordanciasAbertas(lidos).length ? LI.decidir : LI.travou);
  }

  const responderAParte = (card, lidos) => acompanhar(responderParado(card, lidos).catch((e) => console.error(`esteira: card ${card.numero} sem resposta: ${e?.message ?? e}`)));
  // Card que não tem processo rodando (travado): um turno só de resposta, com o card à vista (estado, motivo, eventos, pasta). Ele
  // não mexe em arquivo nem no repo. Se o dono pediu para seguir, a última linha do agente é RETOMAR_NA_RESPOSTA e o card retoma;
  // pergunta nunca retoma sozinha. Sem agente (falhou, limite, vazio), a resposta é a fixa: o motivo e o que dá para fazer.
  async function responderParado(card, lidos) {
    const abertas = pendentes(lidos);
    if (!abertas.length) return;
    if (respondendoParado.has(card.numero) || vivas.has(card.numero) || fechando(card.numero)) return;
    respondendoParado.add(card.numero);
    const ids = abertas.map((x) => x.id);
    // A vaga global, como a de uma etapa. Sem ela, a linha diz que leu (uma vez) e o tique tenta de novo (atenderParados).
    const soltarVaga = vagas ? vagas.tentar() : () => {};
    let solta = !soltarVaga;
    const soltarAVaga = () => { if (!solta) { solta = true; soltarVaga(); vagaLiberou(); } };
    try {
      if (!soltarVaga) {
        const chave = `li-${ids.at(-1)}`;
        if (!lidos.some((e) => e.tipo === "andamento" && e.dados?.chave === chave)) await dizer(card.numero, chave, LI.jaRespondo);
        return;
      }
      const pasta = pastaDeTrabalho(raiz, card.numero);
      const recentes = lidos.filter((e) => e.tipo !== "mensagem" && e.tipo !== "gasto").slice(-15)
        .map((e) => `- ${e.tipo}: ${mascarar(JSON.stringify(e.dados ?? {}), segredos()).slice(0, 300)}`).join("\n");
      const pedido = [
        `[Painel: o card "${card.titulo}" está travado e ninguém o executa agora. O dono escreveu no chat dele e precisa de uma resposta de verdade.]`,
        `Estado: ${card.estado}. Etapa: ${card.etapa ?? "?"}. Motivo: ${card.motivo ?? "(sem motivo gravado)"}.`,
        `Eventos recentes do card:\n${recentes}`,
        `A pasta do card (${pasta}) tem spec.md, decisoes.md e os relatórios; leia só o que precisar para responder.`,
        `O que o dono escreveu:\n${abertas.map((x) => `> ${x.texto}`).join("\n")}`,
        `Responda ${linguaDe(idiomaDe(card)).direto}, direto ao que ele escreveu, em texto simples e curto. Se ele perguntou o que aconteceu, explique o motivo sem jargão e diga o que dá para fazer. NÃO altere arquivos, NÃO faça commit, NÃO rode nada que mude o repo: este turno só responde.`,
        `Só se ele pediu claramente para continuar, tentar de novo ou retomar, termine a resposta com uma última linha contendo exatamente ${RETOMAR_NA_RESPOSTA}. Pergunta ou dúvida não retoma o card.`,
      ].join("\n\n");
      let fala = "", retomarAgora = false;
      let texto = await turnoDeResposta(card, pedido, pasta);
      soltarAVaga(); // antes do Retomar: a etapa que ele abre precisa dela
      // O dono parou a resposta: as mensagens dela não voltam a ser respondidas sozinhas; a próxima dele reabre a conversa.
      if (texto === null) { await anotar(card.numero, "respondida", { ids, parado: true }); return; }
      if (texto.endsWith(RETOMAR_NA_RESPOSTA)) { retomarAgora = true; texto = texto.slice(0, -RETOMAR_NA_RESPOSTA.length).trim(); }
      fala = mascarar(texto, segredos());
      if (!fala) fala = fraseEm(idiomaDe(card), LI.travouComMotivo(motivoEm(idiomaDe(card), card.motivo)));
      if (await naConversa(card, "assistant", fala)) {
        await anotar(card.numero, "respondida", { ids });
        responderNoTelegram(card, fala);
      }
      if (retomarAgora) {
        // O que ele escreveu vai junto (já está no chat): "pode continuar, mas troque X" leva o X para a etapa.
        try { await retomar({ numero: card.numero, texto: abertas.map((x) => x.texto).join("\n\n"), mostrar: false }); }
        catch (e) { await painelDiz(card, `Não consegui retomar agora: ${motivoEm(idiomaDe(card), String(e?.message ?? e))}`); }
      }
    } finally { soltarAVaga(); respondendoParado.delete(card.numero); }
    // A mensagem que chegou durante o turno: outra resposta, só se o card segue parado e há mensagem que esta não viu.
    const [atual, depois] = [await lerCard(banco, card.numero), await eventos(banco, card.numero)];
    if (atual?.estado === "travou" && pendentes(depois).some((x) => !ids.includes(x.id))) return responderParado(atual, depois);
  }

  // Um turno só de resposta, só leitura, numa sessão nova, com o card à vista no pedido. "" quando falha ou não diz nada; null
  // quando o dono o parou (Parar): quem chama não põe linha nenhuma no lugar.
  async function turnoDeResposta(card, pedido, pasta) {
    const controle = new AbortController();
    const doCard = respostasVivas.get(card.numero) ?? new Set();
    doCard.add(controle); respostasVivas.set(card.numero, doCard);
    try {
      const r = await claudeCode.rodarEtapa({
        card: { ...card, esforco: esforcoDaEtapa(card, "dev"), modelo: modeloDaEtapa(card, "dev") }, etapa: "resposta", texto: pedido, sessao: randomUUID(), primeira: true,
        extraDirs: [pasta], sinal: controle.signal, aoPergunta: () => {}, aoControle: () => {}, aoEvento: () => {},
      });
      if (controle.signal.aborted) return null;
      return String(r?.erro ? "" : (r?.texto ?? "")).trim();
    } catch (e) {
      if (controle.signal.aborted) return null;
      console.error(`esteira: resposta do card ${card.numero} falhou: ${e?.message ?? e}`); return "";
    } finally { doCard.delete(controle); if (!doCard.size && respostasVivas.get(card.numero) === doCard) respostasVivas.delete(card.numero); }
  }
  // Corta os turnos só de resposta do card (Parar). true se havia algum.
  function pararRespostas(numero) {
    const doCard = respostasVivas.get(numero);
    if (!doCard?.size) return false;
    for (const c of doCard) c.abort();
    return true;
  }

  // Mensagem com o card andando e nenhum processo para lê-la: o "Li. Já te respondo." só se cumpria na próxima etapa. Agora um
  // agente que vê o card responde já, só lendo. Vale também para o card que espera na fila atrás de outro: a resposta não toma a
  // vaga de quem está na frente (ele já roda; esta usa uma vaga livre do computador) e diz por que espera (`frente`). A resposta marca
  // a mensagem como respondida (`entreEtapas`): a próxima etapa a recebe como já respondida, para fazer o que ela pede sem responder
  // de novo. Enquanto ele roda, o despachante não abre a etapa deste card; quando acaba, a fila anda. Com o servidor fechando a
  // etapa (commit, testes, PR, main) ele também responde, dizendo o que roda e que o dono pode parar (21 dez 2026: a linha "Li.
  // Estou rodando os testes" ficou 13 min sem resposta). Com processo vivo ou abrindo, com o card no limite, sem vaga ou com outra
  // resposta em curso neste card, false: fica a linha de antes. Se o turno não rodar ou não disser nada, a `linha` (oQueEspera) vai
  // no fim: ele nunca fica sem nada. O Parar corta este turno (pararRespostas) e então nada vai.
  function responderEntreEtapas(card, m, linha, { frente = null } = {}) {
    const numero = card.numero;
    // A fase do servidor (testes, PR, main) também responde já: nenhum processo lê a mensagem até ela acabar, e ela pode levar 20 min.
    if (respondendoAgora.has(numero) || fechando(numero) || (vivas.has(numero) && !noServidor(numero))) return false;
    if (card.retomarEm && new Date(card.retomarEm).getTime() > agora()) return false;
    if (vagas && vagas.livres() < 1) return false;
    let acabou;
    respondendoAgora.set(numero, { id: m.id, acabou: new Promise((ok) => { acabou = ok; }) });
    acompanhar((async () => {
      let soltarVaga = null, faltou = true;
      try {
        const atual = await lerCard(banco, numero);
        const f = fase(numero);
        if (!atual || !(["fazendo", "grill", "na-fila"].includes(atual.estado) || f)) { faltou = false; return; }
        if (!pendentes(await eventos(banco, numero)).some((x) => x.id === m.id)) { faltou = false; return; }
        soltarVaga = vagas ? vagas.tentar() : () => {};
        if (!soltarVaga) return;
        const pasta = pastaDeTrabalho(raiz, numero);
        const naFila = atual.estado === "na-fila";
        const minutos = f ? Math.max(0, Math.round((agora() - f.desde) / 60_000)) : 0;
        const pedido = [
          `[Painel: o card "${atual.titulo}" está em andamento e nenhum agente o lê agora. O dono escreveu no chat dele e precisa de uma resposta já.]`,
          `Estado: ${atual.estado}. Etapa: ${atual.etapa ?? "?"}.`,
          ...(naFila ? [`O card espera na fila: a etapa ${atual.etapa ?? "dev"} ainda não começou${frente ? ` e começa assim que o card "${frente}" terminar` : " e começa assim que houver vaga"}. Diga isso a ele se couber.`] : []),
          ...(f ? [`Agora o servidor está ${f.texto[0].toLowerCase()}${f.texto.slice(1)} (${minutos ? `há ${minutos} min` : "começou agora"}); a etapa seguinte só abre depois. Diga isso a ele e que ele pode parar quando quiser: o botão Parar (ou Esc com a mensagem na tela) corta o que roda, e a mensagem dele reabre o card.`,
            `Se ele pede uma mudança ou um trabalho (não só uma pergunta), diga que ela entra no card logo depois disto e termine a resposta com uma última linha contendo exatamente ${PEDIDO_NA_RESPOSTA}. Pergunta não leva a marca.`] : []),
          `A pasta do card (${pasta}) tem spec.md, decisoes.md e os relatórios; leia só o que precisar para responder.`,
          `O que o dono escreveu:\n> ${m.texto}`,
          `Responda ${linguaDe(idiomaDe(atual)).direto}, direto ao que ele escreveu, em texto simples e curto. Se é uma pergunta, responda. Se é um pedido, diga que ele vai junto para a próxima etapa do card, que o faz. NÃO altere arquivos, NÃO faça commit, NÃO rode nada que mude o repo: este turno só responde.`,
        ].join("\n\n");
        let dita = await turnoDeResposta(atual, pedido, pasta);
        // Parado pelo dono: nem a resposta nem a linha de espera.
        if (dita === null) { faltou = false; return; }
        // Pedido de trabalho com o servidor numa fase: a mensagem segue sem resposta para a etapa seguinte a fazer (ou, com o card
        // pronto, o Dev que reabre por ela). A resposta de agora entra na conversa e conta para a tela (`respondida` sem ids).
        const pedeTrabalho = Boolean(f) && dita.endsWith(PEDIDO_NA_RESPOSTA);
        if (dita.endsWith(PEDIDO_NA_RESPOSTA)) dita = dita.slice(0, -PEDIDO_NA_RESPOSTA.length).trim();
        const fala = mascarar(dita, segredos());
        if (fala && (await naConversa(atual, "assistant", fala))) {
          faltou = false;
          await anotar(numero, "respondida", pedeTrabalho ? { ids: [], entreEtapas: true, pedido: m.id } : { ids: [m.id], entreEtapas: true });
          responderNoTelegram(atual, fala);
        }
      } finally {
        respondendoAgora.delete(numero); acabou(); soltarVaga?.();
        if (faltou) await dizer(numero, `li-${m.id}`, linha).catch(() => {});
        despertar();
      }
    })().catch((e) => console.error(`esteira: card ${numero} sem resposta: ${e?.message ?? e}`)));
    return true;
  }

  // A cada volta do despachante: o card que parou com mensagem sem resposta (ela chegou com a última fase acabando, o processo caiu
  // antes de falar, o painel reiniciou). Cancelado não entra. O card é lido antes dos eventos e a escrita leva o despacho dele: se
  // outra rodada respondeu no meio, nada muda.
  async function atenderParados() {
    for (const lido of await comMensagemPendente(banco, PARADOS)) {
      try {
        if (mandando.has(lido.numero)) continue;
        const card = await comAPRDeHoje(lido);
        if (!card || card.estado === "cancelado") continue;
        // O dono parou o card: nada responde sozinho. A mensagem que ficou vai junto na próxima dele, ou no Retomar.
        if (card.estado === "travou" && card.motivo === PARADO_PELO_DONO) continue;
        // Um turno já responde este card: a próxima volta vê o que sobrou.
        if (respondendoAgora.has(card.numero)) continue;
        const lidos = await eventos(banco, card.numero);
        if (!pendentes(lidos).length) continue;
        if (card.estado === "pr-pronta" || card.estado === "conferir" || card.estado === "feito") await reabrirParaResponder(card, lidos);
        else await dizerOQueFalta(card, lidos);
      } catch (e) { console.error(`esteira: mensagem do card ${lido.numero} ficou para a próxima volta: ${e?.message ?? e}`); }
    }
  }

  // A PR pode já ter sido mergeada ou fechada no GitHub sem o vigia ter visto: o card como ele está de verdade.
  async function comAPRDeHoje(card) {
    if (card.estado !== "pr-pronta" || !card.pr) return card;
    const naPagina = await ciclo.estadoDaPR(card.pr);
    if (naPagina !== "mergeada" && naPagina !== "fechada") return card;
    return (await fecharPelaPR(card, naPagina, new Date(agora()))) ?? (await lerCard(banco, card.numero));
  }

  async function despachar(t) {
    await atenderParados();
    voltaram.clear();
    await despacharFila(t);
  }

  // Os arquivos em que o card mexe, pelo que se sabe agora: os que o plano cita e os que a branch dele já mudou.
  async function arquivosDoCard(card) {
    const mudados = await Promise.resolve(ciclo.arquivosMudados?.({ conversa: card.conversa })).catch(() => null);
    return [...arquivosDoPlano(specDo(card.numero)), ...(Array.isArray(mudados) ? mudados : [])];
  }
  // Só para a tela: o que a branch do card mudou até agora, com as linhas. null sem worktree (card limpo ou que ainda não começou).
  async function arquivosMudados(numero) {
    const card = await lerCard(banco, numeroDoCard(numero));
    if (!card) throw erro(404, "Card não encontrado.");
    return (await Promise.resolve(ciclo.linhasMudadas?.({ conversa: card.conversa })).catch(() => null)) ?? null;
  }
  // O primeiro dos `outros` que mexe no mesmo arquivo do mesmo repo, ou null. `lidos`: o que esta volta da fila já leu, por card.
  async function quemEstaNoCaminho(card, outros, lidos) {
    const ler = async (numero) => {
      if (!lidos.has(numero)) { const c = numero === card.numero ? card : await lerCard(banco, numero); lidos.set(numero, { repo: String(c?.repo ?? "").toLowerCase(), arquivos: null, card: c }); }
      return lidos.get(numero);
    };
    const comArquivos = async (l) => (l.arquivos ??= await arquivosDoCard(l.card));
    const este = await ler(card.numero);
    for (const numero of outros) {
      const l = await ler(numero);
      if (este.repo && l.repo === este.repo && arquivoEmComum(await comArquivos(este), await comArquivos(l))) return numero;
    }
    return null;
  }

  // A fila anda por ordem de chegada (o número do card), ou na que o dono pôs (`ordem`, reordenar). Em segundo plano, o primeiro parte como sempre; os outros só com folga no
  // computador agora, um de cada vez. Dois que mexem no mesmo arquivo não andam juntos, e quem chegou depois não passa na frente de
  // quem espera: nem por falta de folga (`cheio`), nem por mexer no que ele vai mexer (`parados`).
  // `naHora`: a volta do despertar (a fila andou fora do relógio): o card que acabou de voltar com 409 espera o tique.
  async function despacharFila(t, { naHora = false } = {}) {
    const ms = t.getTime();
    const parados = [], arquivos = new Map();
    let cheio = null, medida; // cheio: por que nenhum outro card em segundo plano entra nesta volta (ESPERA)
    const esperar = async (card, motivo) => {
      if (card.motivo !== motivo) await mudar(banco, card.numero, { motivo }, { despacho: card.despacho ?? undefined, de: ["na-fila"] });
    };
    // O login expirado e o limite explicam mais que a fila: ficam.
    const segurar = (card) => (card.motivo == null || ehEspera(card.motivo) ? esperar(card, cheio) : null);
    for (const card of await listarCards(banco, { estados: ["na-fila"], fila: true })) {
      if (card.retomarEm && new Date(card.retomarEm).getTime() > ms) continue;
      if (naHora && voltaram.has(card.numero)) continue;
      if (vagas && vagas.livres() < 1) return;
      const etapa = card.etapa && card.etapa !== "aprovacao" ? card.etapa : "dev";
      const comDono = COM_O_DONO.includes(etapa), freios = freiosDe(card.agente);
      if (cheio && !comDono) { await segurar(card); continue; }
      const conta = card.conta ?? "pessoal";
      let registro = null;
      // O DeepSeek roda na chave do OpenCode: o limite da assinatura não o segura.
      if (!noDeepseek(card)) try { registro = limites?.ler(raiz)?.[conta] ?? null; } catch { /* sem registro: sem limite conhecido */ }
      const renova = limiteDaConta(registro, ms);
      if (renova !== null) {
        const voltaEm = new Date(renova);
        const c = await mudar(banco, card.numero, { retomarEm: voltaEm, motivo: `limite da conta ${conta}` }, { despacho: card.despacho ?? undefined, de: ["na-fila"] });
        if (c) await anotar(card.numero, "limite", { voltaEm: voltaEm.toISOString(), conta });
        continue;
      }
      if (await esperaOLogin(card, ms)) {
        await esperar(card, `login da conta ${conta} expirado`);
        continue;
      }
      const emFundo = () => [...vivas.values()].filter((v) => !v.comDono && v.numero !== card.numero).map((v) => v.numero);
      const andando = comDono ? [] : emFundo();
      if (!comDono) {
        const outro = await quemEstaNoCaminho(card, [...andando, ...parados], arquivos);
        if (outro) { await esperar(card, motivoDaEspera(outro)); parados.push(card.numero); continue; }
        if (andando.length) {
          if (medida === undefined) { medida = await Promise.resolve(recursos({ cpu: true })).catch(() => null); maquina = medida ?? maquina; }
          // Uma vaga de `claude` fica para o chat. Quem acabou de partir ainda não usa a memória que vai usar.
          const acabouDePartir = partida && partida.numero !== card.numero && ms - partida.em < ENTRE_PARTIDAS;
          if (andando.length + fechandoFora(card.numero) >= tetoDeCards(medida, freios.processos) || (vagas && vagas.livres() < 2)) cheio = ESPERA.lugar;
          else if (acabouDePartir) { cheio = ESPERA.partida; despertarEm(ENTRE_PARTIDAS - (ms - partida.em)); }
          else if (!cabeOutroCard(medida)) cheio = ESPERA.folga;
          if (cheio) { await segurar(card); continue; }
        }
      }
      // Daqui até a reserva não há await: a conferência das vagas e a ocupação são uma coisa só.
      const vivos = [...vivas.values()].filter((v) => v.numero !== card.numero);
      // Outro card partiu enquanto este era conferido (a volta do tique e a do despertar juntas): fica para a próxima volta.
      if (!comDono && emFundo().some((n) => !andando.includes(n))) { cheio = ESPERA.partida; await segurar(card); continue; }
      if (comDono ? freios.processos < 2 && vivos.length > 0 : somaDos(vivos) + fechandoFora(card.numero) >= freios.processos) { if (!comDono) { cheio = ESPERA.lugar; await segurar(card); } continue; }
      if (vivas.has(card.numero) || fechando(card.numero) || respondendoAgora.has(card.numero)) continue;
      // Etapa com o dono só entra com a vaga dele livre: o tique nunca tira o dono de outro card.
      if (comDono && vivos.some((v) => v.comDono)) continue;
      const reserva = { numero: card.numero, etapa, comDono, parar: new AbortController(), controle: null, despacho: null, encerrada: null, reserva: true };
      vivas.set(card.numero, reserva);
      const dono = randomUUID();
      let tomado = null;
      try {
        tomado = await mudar(banco, card.numero, { estado: comDono ? "grill" : "fazendo", despacho: dono, motivo: null, retomarEm: null }, { despacho: card.despacho ?? undefined, de: ["na-fila"] });
      } finally { if (!tomado || reserva.encerrada) soltar(reserva); }
      if (!tomado || reserva.encerrada) continue;
      reserva.despacho = dono;
      if (!comDono) partida = { numero: card.numero, em: ms };
      acompanhar(partir(tomado, etapa, reserva, dono));
    }
  }

  // Depois do merge: critério que o QA deixou pendente segura o card em `conferir` até o dono marcar Conferido.
  async function feitoOuConferir(numero, motivo) {
    const qa = (await eventos(banco, numero)).findLast((e) => e.tipo === "qa");
    const pendentes = (qa?.dados?.criterios ?? []).filter((c) => c?.pendente).map((c) => `C${c.numero}`);
    return pendentes.length ? { estado: "conferir", motivo: `Falta conferir no ar: ${pendentes.join(", ")}.` } : { estado: "feito", motivo };
  }

  // O código do card está na main. A receita do "Abrir o app" (app-receita.mjs) fica guardada para o repo antes de a pasta do card ser limpa.
  async function entrou(card, dados) {
    try { guardarReceita({ raiz, card, codigo: ciclo.estadoDe?.(card.conversa)?.worktree ?? null }); }
    catch (e) { console.error(`esteira: não guardei como abrir o app do card ${card.numero}: ${e?.message ?? e}`); }
    return anotar(card.numero, "entrou", { commit: dados.commit, repo: card.repo, por: dados.por });
  }

  // PR fechada sem merge cancela o card, menos quando quem a fechou foi o Mandar na main: durante o envio (`mandando`) o card é dele, e
  // depois de uma queda o código na main diz que ele foi. Sem conseguir conferir, o card fica como está.
  async function fecharPelaPR(card, estado, t) {
    let enviado = null;
    if (estado === "fechada") {
      try { enviado = (await ciclo.entrouNaPadrao?.({ conversa: card.conversa })) ?? null; }
      catch (e) { console.error(`esteira: não conferi se o card ${card.numero} entrou na main: ${e?.message ?? e}`); return null; }
    }
    if (mandando.has(card.numero)) return null;
    const fim = enviado ? await feitoOuConferir(card.numero, `enviado na ${enviado.main ?? "main"}`) : estado === "mergeada" ? await feitoOuConferir(card.numero, "merge no GitHub") : { estado: "cancelado", motivo: "PR fechada no GitHub" };
    const c = await mudar(banco, card.numero, { ...fim, fim: t }, { despacho: card.despacho ?? undefined, de: ["pr-pronta"] });
    if (c) {
      vigiados.delete(card.numero);
      await anotar(card.numero, fim.estado, { motivo: fim.motivo, pr: card.pr });
      // gh fora: o commit fica nulo e o card não espera deploy.
      if (enviado) await entrou(card, { commit: enviado.commit ?? null, por: "main" });
      if (estado === "mergeada") {
        const merge = await (async () => ciclo.mergeDaPR(card.pr))().catch(() => null);
        await entrou(card, { commit: merge?.commit ?? null, por: "pr" });
        if (!merge?.commit) await anotar(card.numero, "andamento", { chave: "entrou:sem-commit", texto: "Entrou na main." });
      }
    }
    return c;
  }

  // PR mergeada ou fechada no GitHub: o card sai de pr-pronta sozinho (senão a limpeza de 7 dias nunca o pega).
  // No máximo uma pergunta ao gh a cada 5 min por card; null (gh falhou) não muda nada.
  async function vigiarFechadas(quando = agora()) {
    const t = new Date(quando instanceof Date ? quando.getTime() : quando);
    const ms = t.getTime();
    const prontas = await listarCards(banco, { estados: ["pr-pronta"] });
    for (const n of vigiados.keys()) if (!prontas.some((c) => c.numero === n)) vigiados.delete(n);
    for (const card of prontas) {
      if (!card.pr || mandando.has(card.numero)) continue;
      const ultima = vigiados.get(card.numero);
      if (ultima !== undefined && ms - ultima < VIGIA_MS) continue;
      vigiados.set(card.numero, ms);
      try {
        const estado = await ciclo.estadoDaPR(card.pr);
        if (estado !== "mergeada" && estado !== "fechada") continue;
        await fecharPelaPR(card, estado, t);
      } catch (e) { console.error(`esteira: vigia da PR do card ${card.numero} falhou: ${e?.message ?? e}`); }
    }
  }

  // Só quem ainda está em pr-pronta, com o mesmo despacho, volta ao Dev pelo vigia ou pelo Atender.
  const naPR = (card) => ({ despacho: card.despacho ?? undefined, de: ["pr-pronta"] });
  const dadosDoComentario = (c) => ({ id: c.id, autor: c.autor, texto: c.texto, url: c.url, local: c.local ?? null });
  const textoDoComentario = (c) => {
    const s = String(c.texto ?? "").trim();
    return s.length > LIMITE_COMENTARIO ? `${s.slice(0, LIMITE_COMENTARIO)}…` : s;
  };

  // Repo privado de um dono de donosMain (config/cliente.json), pelo que o gh do servidor diz agora.
  async function soDoDono(repo) {
    if (typeof repo !== "string" || !repo) return false;
    const a = await alcanceDoRepo(repo, agora());
    if (a?.ok !== true || a.privado !== true || typeof a.dono !== "string") return false;
    return (lerCliente(raiz).esteira?.donosMain ?? []).some((d) => String(d).toLowerCase() === a.dono.toLowerCase());
  }

  async function alcanceDoRepo(repo, ms) {
    const guardado = alcances.get(repo);
    if (guardado && ms < guardado.ate) return guardado.alcance;
    let alcance;
    try { alcance = await ciclo.alcancaRepo(repo); } catch (e) { alcance = { erro: String(e?.message ?? e) }; }
    alcances.set(repo, { alcance, ate: ms + ALCANCE_MS });
    return alcance;
  }

  // PR aberta de um card pr-pronta (spec da entrega 4): comentários novos e o CI do commit da cabeça, no máximo uma leitura a
  // cada 5 min por card. Só lê o GitHub; a única escrita é o rerun dos jobs que falharam. Comentário de terceiro fica no
  // card esperando o Atender ou o Ignorar do dono: o texto dele não entra em pedido nenhum antes disso.
  async function vigiarPRs(quando = agora()) {
    if (!github) return;
    const ms = new Date(quando instanceof Date ? quando.getTime() : quando).getTime();
    const prontas = await listarCards(banco, { estados: ["pr-pronta"] });
    for (const n of lidasPR.keys()) if (!prontas.some((c) => c.numero === n)) lidasPR.delete(n);
    for (const card of prontas) {
      // Sem repo não há a quem perguntar: o alcance do gh nunca vê um slug nulo.
      if (!card.pr || card.repo == null || mandando.has(card.numero)) continue;
      const ultima = lidasPR.get(card.numero);
      if (ultima !== undefined && ms - ultima < VIGIA_MS) continue;
      lidasPR.set(card.numero, ms);
      try { await vigiarPR(card, ms); }
      catch (e) { console.error(`esteira: vigia do CI e dos comentários do card ${card.numero} falhou: ${e?.message ?? e}`); }
    }
  }

  // O aviso do vigia que se repetiria a cada leitura: só entra se o último aviso do card não é ele.
  async function avisarUmaVez(numero, texto) {
    const ultimo = (await eventos(banco, numero)).findLast((e) => e.tipo === "aviso")?.dados?.texto;
    if (ultimo !== texto) await anotar(numero, "aviso", { texto });
  }
  // O aviso que vale uma vez na vida do card (repo sem testes): não entra se o card já tem um aviso com o mesmo texto.
  // `extra.interno`: o aviso do que a esteira resolveu sozinha (voz.mjs, avisoInterno).
  async function avisarSoNoCard(numero, texto, extra = {}) {
    if (!(await eventos(banco, numero)).some((e) => e.tipo === "aviso" && e.dados?.texto === texto)) await anotar(numero, "aviso", { texto, ...extra });
  }

  async function vigiarPR(card, ms) {
    const numero = card.numero;
    if (!ehOBrain(card.repo)) {
      const alcance = await alcanceDoRepo(card.repo, ms);
      if (!alcance?.ok) return avisarUmaVez(numero, `O gh da VPS não alcança ${card.repo}: o vigia não lê esta PR.`);
    }
    // O slug de toda chamada ao gh sai da URL da PR, não do card.repo.
    const alvo = numeroDaPR(card.pr);
    if (!alvo) return;
    const pr = await github.lerPR(alvo);
    // Fechada ou mergeada: quem tira o card de pr-pronta é o vigiarFechadas.
    if (!pr || pr.estado !== "OPEN") return;
    // Sem a lista ou sem saber quem é o dono, nada é marcado como visto: a próxima leitura tenta de novo. Lista cortada no
    // teto do gh ({ erro }) vira aviso no card.
    const lista = await github.comentarios(alvo);
    if (!Array.isArray(lista)) return lista?.erro ? avisarUmaVez(numero, COMENTARIOS_DEMAIS) : undefined;
    const eu = await github.quemSouEu();
    if (!eu) return;
    const lidos = await eventos(banco, numero);
    if (mandando.has(numero)) return; // o dono o mandou para a main durante a leitura
    const vistos = new Set(lidos.filter((e) => COMENTARIOS_VISTOS.includes(e.tipo)).map((e) => e.dados?.id));
    const { doDono, deTerceiros } = separarComentarios(lista, { vistos, eu });
    for (const c of deTerceiros) {
      const dados = dadosDoComentario(c);
      await evento(banco, numero, "comentario-terceiro", dados);
      try { registrarPasso(card.conversa, { tipo: "comentario", ...dados }); } catch { /* sem passo, o comentário segue no evento */ }
    }
    if (doDono.length) {
      // Todos os comentários do dono desta leitura numa volta só; o CI fica para a próxima leitura. Só ficam vistos depois da
      // volta gravada: se outra escrita tirou o card de pr-pronta durante a leitura, nada é marcado e a próxima leitura com
      // a PR pronta os devolve.
      const itens = doDono.map((c) => `${c.local ? `${c.local} ` : ""}${textoDoComentario(c)} (${c.url})`);
      const c = await devolver(card, "comentario", itens, "comentário seu na PR", naPR(card), assinaturaDaEtapa("comentario", doDono.map((x) => x.id)));
      if (c) for (const x of doDono) await evento(banco, numero, "comentario-dono", dadosDoComentario(x));
      return;
    }
    const runs = await github.runsDoCommit({ slug: alvo.slug, branch: pr.branch, sha: pr.sha });
    if (!Array.isArray(runs)) return;
    const rerun = new Map(lidos.filter((e) => e.tipo === "ci-rerun" && e.dados?.sha === pr.sha).map((e) => [e.dados.id, e.dados.resultado]));
    const ci = avaliarCI({ runs, rerun, podeRodarDeNovo: rodarCiDeNovo });
    if (ci.acao === "rodar-de-novo") {
      for (const id of ci.ids) {
        const r = await github.rodarDeNovo({ slug: alvo.slug, id });
        await anotar(numero, "ci-rerun", { sha: pr.sha, id, resultado: r?.ok ? "ok" : "falhou" });
      }
      return;
    }
    if (ci.acao !== "voltar") return;
    const logs = [];
    for (const id of ci.ids) logs.push(await github.logDaFalha({ slug: alvo.slug, id }));
    // A leitura do log leva tempo: a PR mergeada ou fechada nesse meio não devolve o card.
    if ((await ciclo.estadoDaPR(card.pr)) !== "aberta" || mandando.has(numero)) return;
    if (!rodarCiDeNovo && !lidos.some((e) => e.tipo === "aviso" && e.dados?.texto === SEM_RERUN)) await anotar(numero, "aviso", { texto: SEM_RERUN });
    await anotar(numero, "ci-falhou", { sha: pr.sha, ids: ci.ids });
    await devolver(card, "ci", logs, "o CI quebrou de novo depois de uma nova tentativa", naPR(card), assinaturaDaEtapa("ci", logs));
  }

  // Só com a vaga do dono livre (nunca preempta), e só se o card segue em grill, com o mesmo dono e sem pergunta aberta
  // (com pergunta, quem reabre é a resposta). O card cuja resposta esperou a vaga reabre com ela, e entra também quando o
  // card com o dono está parado numa pergunta: a mesma regra de quem responde na hora (conferirVaga).
  async function reabrirPresos() {
    const donoOcupado = () => [...vivas.values()].some((v) => v.comDono);
    // Na ordem em que chegaram; com um lugar escolhido pelo dono, ele vale.
    const lidos = new Map(await Promise.all([...presos].map(async (n) => [n, await lerCard(banco, n)])));
    const naOrdem = [...presos];
    if ([...lidos.values()].some((c) => c?.ordem != null)) naOrdem.sort((a, b) => lugarNaFila(lidos.get(a) ?? { numero: a }) - lugarNaFila(lidos.get(b) ?? { numero: b }));
    // Quem esperou a vaga e a achou ocupada segura os de trás até o fim desta volta: ela pode liberar enquanto o próximo é lido, e ele
    // passaria na frente. A vaga que liberou no meio já pediu outra volta (reabrirAgora), que começa por quem é a vez.
    let naVez = false;
    for (const numero of naOrdem) {
      if (vivas.has(numero) || fechando(numero)) continue;
      const card = await lerCard(banco, numero);
      if (!card || card.estado !== "grill" || !card.despacho || !COM_O_DONO.includes(card.etapa)
        || (await situacao(numero, card.despacho)).pergunta) { presos.delete(numero); continue; }
      const espera = await respostasQueEsperam(numero);
      // Sem await daqui até a vaga do iniciar: a conferência vale.
      if (!espera && (naVez || donoOcupado())) { naVez = true; continue; }
      if (vivas.has(numero) || fechando(numero)) continue;
      const { texto = null } = espera ?? {};
      try { await iniciar(card, card.etapa, texto ? { retomar: true, texto, dono: card.despacho } : { retomar: card.retomar, dono: card.despacho }); presos.delete(numero); }
      catch (e) {
        if (e?.status === 409) continue;
        presos.delete(numero);
        console.error(`esteira: não reabri o card ${numero}: ${e?.message ?? e}`);
      }
    }
  }

  // O despachante: um tique por vez. Nunca rejeita (roda num relógio); o erro vai para o log.
  function tique(quando = agora()) {
    if (tiqueVivo) return tiqueVivo;
    const t = new Date(quando instanceof Date ? quando.getTime() : quando);
    tiqueVivo = acompanhar((async () => {
      try {
        await vigiarFechadas(t);
        await reabrirAgora();
        await noAr?.olhar();
        await recuperarPerdidos();
        await despachar(t);
        // Por último: o card que o vigia devolve à fila espera o próximo tique.
        await vigiarPRs(t);
      } catch (e) { console.error(`esteira: tique falhou: ${e?.message ?? e}`); }
      finally { tiqueVivo = null; }
    })());
    return tiqueVivo;
  }

  // Subida do painel: os cards que tinham etapa rodando ganham um despacho novo (a rodada antiga, se voltar, não grava).
  // Segundo plano volta à fila para o tique retomar; com o dono, espera a resposta ou reabre na hora, se houver vaga.
  async function recuperar() {
    const feito = { fila: [], esperando: [], reabertos: [], parados: [] };
    for (const card of await listarCards(banco, { estados: ["fazendo", "grill"], fila: true })) {
      if (!card.despacho || vivas.has(card.numero) || fechando(card.numero)) continue;
      await recuperarCard(card, feito);
    }
    return feito;
  }

  // `reserva`: a entrada que segura o card em `vivas` enquanto ele volta (recuperarPerdidos). Com outro card já com o dono, o Grill
  // dele espera a vaga em `presos`, sem tirar ninguém dela.
  async function recuperarCard(card, feito, reserva = null) {
    // O perfil do Chromium do QA que a etapa interrompida não apagou (S21).
    try { apagarPerfilQueSobrou(raiz, card.numero); } catch (e) { console.error(`esteira: perfil do navegador do card ${card.numero} não saiu: ${e?.message ?? e}`); }
    const sobrou = await matarOrfaoDoCard(card);
    if (sobrou) {
      await travar(card.numero, `O processo ${sobrou} deste card sobreviveu ao reinício do painel e não encerrou. Feche-o no computador e retome o card.`, card.despacho);
      feito.parados.push(card.numero);
      return;
    }
    const { comecou, pergunta } = await situacao(card.numero, card.despacho);
    // A sessão gravada só é a da etapa se ela começou com este despacho; senão vale o `retomar` que o card já tinha.
    const retomar = comecou || card.retomar === true;
    const novo = randomUUID();
    const comDono = card.estado === "grill" && COM_O_DONO.includes(card.etapa);
    if (!comDono) {
      // Reinício do servidor no meio do Dev: o que ficou no worktree vira WIP antes de a rodada ser retomada. No meio da checagem, não: o
      // trabalho dele já está no commit, e o que sobrou é o que os testes deixaram.
      if (card.etapa !== "dev" || !devFechado(await eventos(banco, card.numero))) await guardarWip(card, card.despacho);
      const c = await mudar(banco, card.numero, { estado: "na-fila", despacho: novo, retomar }, { despacho: card.despacho });
      if (c) { await anotar(card.numero, "recuperado", { etapa: card.etapa, retomar }); feito.fila.push(card.numero); }
      return;
    }
    const dono = await mudar(banco, card.numero, { despacho: novo, retomar }, { despacho: card.despacho });
    if (!dono) return;
    await anotar(card.numero, "recuperado", { etapa: card.etapa, retomar, pergunta });
    if (pergunta) { feito.esperando.push(card.numero); return; }
    if (reserva && [...vivas.values()].some((v) => v.comDono && v !== reserva)) { feito.parados.push(card.numero); presos.add(card.numero); return; }
    // A resposta que esperava a vaga quando o painel caiu vai no texto que reabre a etapa.
    const texto = (await respostasQueEsperam(card.numero))?.texto ?? null;
    try {
      if (await iniciar(dono, card.etapa, { ...(texto ? { retomar: true, texto } : { retomar }), dono: novo, substituir: reserva })) feito.reabertos.push(card.numero);
      else feito.parados.push(card.numero);
    } catch (e) {
      feito.parados.push(card.numero);
      if (e?.status === 409) presos.add(card.numero);
      else console.error(`esteira: não reabri o card ${card.numero}: ${e?.message ?? e}`);
    }
  }

  // Nada neste processo toca o card: nem rodada, processo fechando, fase do servidor, ida para a main, resposta, nem a espera da vaga.
  const semDono = (numero) => !vivas.has(numero) && !fechando(numero) && !fases.has(numero) && !mandando.has(numero) && !presos.has(numero)
    && !respondendoAgora.has(numero) && !respostasVivas.get(numero)?.size;
  // O card que ficou em `fazendo` ou `grill` sem dono (o banco caiu no fim da etapa, o recuperar da subida falhou): sem isto só um
  // reinício do painel o tirava dali. Volta pelo caminho do recuperar. A pergunta aberta espera a resposta, que reabre a etapa.
  const perdidos = new Map(); // numero -> { despacho, desde }: a primeira vez que o tique o viu assim
  async function recuperarPerdidos() {
    const cards = await listarCards(banco, { estados: ["fazendo", "grill"] });
    for (const n of perdidos.keys()) if (!cards.some((c) => c.numero === n)) perdidos.delete(n);
    for (const card of cards) {
      const numero = card.numero;
      if (card.repo == null || !card.despacho || !semDono(numero)) { perdidos.delete(numero); continue; }
      const visto = perdidos.get(numero);
      if (visto?.despacho !== card.despacho) { perdidos.set(numero, { despacho: card.despacho, desde: agora() }); continue; }
      if (agora() - visto.desde < PRAZO_DO_PERDIDO) continue;
      const comDono = card.estado === "grill" && COM_O_DONO.includes(card.etapa);
      if (comDono && (await situacao(numero, card.despacho)).pergunta) { perdidos.delete(numero); continue; }
      perdidos.delete(numero);
      // Sem await daqui até a reserva: a conferência vale, e quem chegar depois acha o card ocupado.
      if (!semDono(numero)) continue;
      const reserva = { numero, etapa: card.etapa, comDono, parar: new AbortController(), controle: null, despacho: null, encerrada: null, reserva: true };
      vivas.set(numero, reserva);
      try {
        console.error(`esteira: o card ${numero} estava em ${card.estado} sem ninguém; voltou`);
        await recuperarCard(card, { fila: [], esperando: [], reabertos: [], parados: [] }, reserva);
      } catch (e) { console.error(`esteira: não recuperei o card ${numero}: ${e?.message ?? e}`); }
      finally { soltar(reserva); }
    }
  }

  // Card com a PR pronta, ou já concluído, volta ao Dev com o que o dono quer. Concluído, o que ele mudar vira uma PR nova. Os freios zeram: quem pediu foi ele. Se a última sessão do card é
  // do Dev (ele acabou de responder), a conversa continua nela.
  // `ids`: as mensagens do dono que esses itens são.
  async function pedirAoDev(card, origem, itens, ids = []) {
    const c = await mudar(banco, card.numero, { ...ZERADOS, estado: "na-fila", etapa: "dev", motivo: null, retomarEm: null, fim: null, retomar: card.etapa === "dev" && Boolean(card.sessao) }, { despacho: card.despacho ?? undefined, de: [card.estado] });
    if (c) await anotar(card.numero, "volta", { origem, itens, de: card.estado, ...(ids.length && { ids }), ...(card.motivo && { motivo: card.motivo }) });
    return c;
  }

  // O dono conferiu no ar o que o QA deixou pendente: o card vai a feito.
  async function conferido(numero) {
    const card = await exigirEstado(numero, ["conferir"], "Este card não está esperando conferência.");
    const c = await mudar(banco, card.numero, { estado: "feito", motivo: "conferido no ar" }, { despacho: card.despacho ?? undefined, de: ["conferir"] });
    if (!c) throw erro(409, MUDOU);
    await anotar(card.numero, "conferido", {});
    return c;
  }

  async function mandarNaMain(numero) {
    const card = await exigirEstado(numero, ["pr-pronta"], "Este card não está com a PR pronta.");
    const cliente = lerCliente(raiz);
    if (!podeMandarNaMain(card.repo, cliente.esteira)) throw erro(403, SEM_MAIN);
    if (mandando.has(card.numero)) throw erro(409, "Este card já está indo para a main.");
    mandando.add(card.numero);
    try {
      const r = await naFase(card.numero, "main", () => ciclo.mandarNaPadrao({ conversa: card.conversa, cliente }));
      if (r?.conflito) {
        // A main mudou no mesmo lugar: o agente arruma sozinho e o dono manda de novo quando o card ficar pronto.
        const c = await pedirAoDev(card, "dono", ["Ele tocou em Mandar na main, mas a main mudou no mesmo lugar e deu conflito. Resolva o conflito."]);
        if (!c) throw erro(409, MUDOU);
        await painelDiz(card, CONFLITO_NA_MAIN);
        return c;
      }
      if (!r || r.erro) throw erro(409, r?.erro ?? "Não consegui mandar na main.");
      const c = await mudar(banco, card.numero, await feitoOuConferir(card.numero, `enviado na ${r.main ?? "main"}`), { despacho: card.despacho ?? undefined, de: ["pr-pronta"] });
      if (c) {
        await anotar(card.numero, "main", { main: r.main ?? null, commit: r.commit ?? null, ...(r.aviso && { aviso: r.aviso }) });
        await entrou(card, { commit: r.commitInteiro ?? null, por: "main" });
      }
      return c ?? (await lerCard(banco, card.numero));
    } finally { mandando.delete(card.numero); }
  }

  // O repo que o dono nomeou (já passado pelo repoValido) contra o gh do servidor: alcança e pode empurrar. O brain não
  // consulta. Devolve o nome que o gh dá ao repo (nameWithOwner): é ele que fica no card.
  async function conferirRepo(slug) {
    if (ehOBrain(slug)) return slug;
    const a = await ciclo.alcancaRepo(slug);
    if (!a?.ok) throw erro(400, a?.dica ?? `O gh da VPS não alcança ${slug}. Sem isso não sai PR.`);
    if (!repoRecebePush(a)) throw erro(400, MSG_REPO_RECUSADO(slug, a));
    return a.slug ?? slug;
  }

  // Avisos do repo escolhido: mais de um projeto do brain casa com ele, ou o QA dele é barrado (o card nasce, mas vai
  // travar ao chegar no QA).
  async function avisosDoRepo(card, outros) {
    if (outros.length) await anotar(card.numero, "aviso", { texto: `O repo ${card.repo} casa com mais de um projeto (${[card.projeto, ...outros].join(", ")}); usei ${card.projeto}.` });
    const barrado = ligada(ligadasDe(card.agente), "qa") ? qaBarrado(card.repo, lerCliente(raiz).esteira) : null;
    if (barrado) await anotar(card.numero, "aviso", { texto: barrado });
  }

  // O repo do card: o do corpo; senão, o único que o pedido nomeia ou o único que existe (repo-unico.mjs); senão, nenhum, e o card nasce com a pergunta do repo
  // no diário, sem vaga e sem grill. `conta`, `modelo` e `esforco` ficam no card até o fim; o DeepSeek não usa conta.
  // `origem`: a conversa do chat que pediu a tarefa (tarefas.mjs). Vários pedidos numa mensagem viram vários cards: sem a vaga com o dono,
  // o card nasce mesmo assim e o Grill dele começa quando ela liberar. `nivel`: o modo que o dono pediu; o Grill não o troca.
  async function criarCard({ pessoa, agente, repo = null, pedido, conta = null, modelo = null, esforco = null, anexos = [], origem = null, nivel = null, exigePlano = null, marca = null }) {
    if (typeof pessoa !== "string" || !pessoa) throw erro(400, "Pessoa inválida.");
    const esteira = typeof agente === "string" ? esteiraDe(agente) : null;
    if (!esteira) throw erro(400, "Este agente não tem esteira.");
    if (typeof pedido !== "string" || !pedido.trim() || pedido.length > LIMITE_PEDIDO) throw erro(400, "Pedido inválido.");
    if (conta !== null && conta !== undefined && (typeof conta !== "string" || !conta.trim())) throw erro(400, "Conta inválida.");
    if (origem !== null && (typeof origem !== "string" || !UUID.test(origem))) throw erro(400, "Conversa inválida.");
    if (nivel !== null && !NIVEIS.includes(nivel)) throw erro(400, "Nível inválido.");
    const escolha = escolhaDoCard({ modelo, esforco }, env);
    const semConta = ehClaudeCodeOpencode(escolha.modelo);
    let slug = null, opcoes = [], sozinho = false;
    if (repo !== null && repo !== undefined && !(typeof repo === "string" && !repo.trim())) {
      slug = repoValido(repo);
      if (!slug) throw erro(400, REPO_INVALIDO);
    } else {
      // dono/nome solto só conta com dono conhecido: o dos repos já usados ou um de donosMain.
      const usados = await reposUsados(banco, { agente });
      const conhecidos = [...usados.map((r) => r.split("/")[0]), ...(lerCliente(raiz).esteira?.donosMain ?? [])];
      const candidatos = reposDoPedido(pedido, { conhecidos });
      // Projeto novo: a primeira opção é criar o repo, com o nome à vista. "Projeto novo parecido com x/y" não vai parar no x/y.
      const criar = await opcaoDoPedido(pedido, ciclo);
      if (candidatos.length === 1 && !(criar.length && pedeRepoNovo(pedido))) slug = candidatos[0];
      else {
        const recentes = await reposRecentes();
        opcoes = [...criar, ...usados, ...candidatos, ...recentes.slice(0, MAX_REPOS_NA_PERGUNTA)];
        // Só um repo possível: começa nele e diz qual é. O gh que não o alcança volta à pergunta.
        const unico = criar.length ? null : repoUnico({ pedido, usados, candidatos, recentes, projetos: projetosComRepos(raiz) });
        if (unico) try { slug = await conferirRepo(unico); sozinho = true; } catch { /* a pergunta mostra as opções */ }
      }
    }
    if (slug && !sozinho) slug = await conferirRepo(slug);
    const { projeto, outros } = slug ? projetoDoRepo(raiz, slug) : { projeto: null, outros: [] };
    // Com repo, a vaga é conferida antes de criar e fica reservada até o grill ocupá-la: sem card nem conversa soltos no 409.
    let chave = slug ? Symbol("reserva") : null;
    if (chave) {
      try { conferirVaga(chave, true, esteira.freios); }
      catch (e) { if (!origem || e?.status !== 409 || !ESPERA_A_VAGA.includes(e.message)) throw e; chave = null; }
    }
    if (chave) {
      vivas.set(chave, { numero: chave, comDono: true, reserva: true });
    }
    let card;
    try {
      const escolhida = semConta ? { conta: null, aviso: null } : contaEfetiva({ registro: lerContas(raiz), escolhida: conta ?? undefined });
      // Sem o "No repo dono/nome:" do começo e cortado em palavra inteira; a conversa nasce com o mesmo nome.
      const titulo = tituloDoPedido(pedido, slug);
      const conversa = randomUUID();
      await conversas.registrar(pessoa, { id: conversa, agente, titulo, mensagens: [{ role: "user", texto: pedido, ...nomesDe(anexos) }] }, { titulo });
      // Com repo, já nasce com despacho: sem ele, o Grill que não abre não teria quem o travasse nem quem o recuperasse.
      card = await novoCard(banco, { agente, pessoa, repo: slug, projeto, conta: escolhida.conta, ...escolha, titulo, pedido, conversa, ...(slug && { despacho: randomUUID() }), ...(origem && { origem: origem.toLowerCase() }), ...(nivel && { nivel }), ...(exigePlano === true && { exigePlano }), ...(marca && { marca }) });
      guardarAnexos(raiz, card.numero, anexos);
      if (escolhida.aviso) await anotar(card.numero, "aviso", { texto: escolhida.aviso });
      if (sozinho) await dizer(card.numero, "unico-repo", LINHAS.unicoRepo(slug));
      if (slug) await avisosDoRepo(card, outros);
      else await evento(banco, card.numero, "pergunta", { id: `${PREFIXO_DO_REPO}${randomUUID()}`, painel: true, perguntas: [perguntaDoRepo(opcoes)] });
    } catch (e) {
      if (chave) vivas.delete(chave);
      throw e;
    }
    if (!chave) {
      if (slug) { presos.add(card.numero); reabrirAgora(); }
      return card;
    }
    vivas.delete(chave);
    // O card já existe: daqui em diante o erro fica nele, não na resposta (quem recebesse o erro pediria outra vez).
    try { return (await iniciar(card, "grill", { dono: card.despacho })) ?? (await lerCard(banco, card.numero)); }
    catch (e) {
      if (e?.status === 409 && ESPERA_A_VAGA.includes(e.message)) { presos.add(card.numero); return card; }
      console.error(`esteira: o Grill do card ${card.numero} não abriu: ${e?.message ?? e}`);
      // Nem o travar gravou (banco fora): o card segue em grill, com despacho, e o tique o reabre (recuperarPerdidos).
      try { return (await travar(card.numero, `Não consegui abrir a etapa grill: ${e?.message ?? e}`, card.despacho, { etapa: "grill" })) ?? (await lerCard(banco, card.numero)); }
      catch { return card; }
    }
  }

  const reposRecentes = async () => { try { return (await ciclo.reposRecentes?.()) ?? []; } catch { return []; } };
  // "meu-app" → "dono/meu-app": o nome, sem diferenciar maiúscula, nos repos já usados e nos que o gh alcança. Um só, vale.
  async function repoPeloNome(card, escrito) {
    const nome = typeof escrito === "string" ? escrito.trim().toLowerCase() : "";
    if (!NOME_SOLTO.test(nome)) return null;
    const achados = new Map();
    for (const slug of [...(await reposUsados(banco, { agente: card.agente })), ...(await reposRecentes())]) {
      if (slug.split("/")[1]?.toLowerCase() === nome) achados.set(slug.toLowerCase(), slug);
    }
    if (achados.size > 1) throw erro(400, REPO_REPETIDO([...achados.values()]));
    return [...achados.values()][0] ?? null;
  }

  // Repo novo (repo-novo.mjs): { slug } criado agora, { perguntou } (outra pergunta ficou no lugar desta) ou null. Um por vez no card.
  const criandoRepo = new Set();
  async function criarOuPerguntar(card, id, respostas, escrito) {
    const { numero } = card;
    if (criandoRepo.has(numero)) throw erro(409, JA_RESPONDIDA);
    criandoRepo.add(numero);
    try {
      const lidos = await eventos(banco, numero);
      if (lidos.some((e) => e.tipo === "resposta" && e.dados?.id === id)) throw erro(409, JA_RESPONDIDA);
      const r = await tratarRepoNovo({ escrito, aberta: lidos.find((e) => e.tipo === "pergunta" && e.dados?.id === id)?.dados, eventos: lidos, ciclo, ehSim: ehUmSim, anotar: (tipo, dados) => evento(banco, numero, tipo, dados) });
      if (r?.erro) throw erro(400, r.erro);
      if (!r?.pergunta) return r;
      if (!(await evento(banco, numero, "resposta", { id, respostas }))) throw erro(409, JA_RESPONDIDA);
      try { await evento(banco, numero, "pergunta", { id: `${PREFIXO_DO_REPO}${randomUUID()}`, painel: true, novo: true, perguntas: [r.pergunta] }); }
      catch (e) { await desfazerResposta(banco, numero, id).catch(() => {}); throw e; }
      if (avisos?.pergunta) acompanhar(Promise.resolve().then(() => avisos.pergunta(card, [r.pergunta], { emFundo: false })).catch(() => {}));
      return { perguntou: true };
    } finally { criandoRepo.delete(numero); }
  }

  // A resposta da pergunta do repo. Nada é gravado antes de o repo passar pelo gh e de a vaga com o dono ficar reservada:
  // o erro deixa a pergunta aberta. Depois, a resposta, o repo e o projeto entram no card e o grill abre.
  async function escolherRepo({ numero, id, respostas }) {
    const card = await lerCard(banco, numero);
    if (!card) throw erro(404, "Card não encontrado.");
    if (!(await eventos(banco, numero)).some((e) => e.tipo === "pergunta" && e.dados?.id === id)) throw erro(400, "Essa pergunta não existe neste card.");
    if (card.estado !== "grill" || card.repo != null) throw erro(409, JA_TEM_REPO);
    const valores = Object.values(respostas);
    const escrito = Object.hasOwn(respostas, PERGUNTA_DO_REPO) ? respostas[PERGUNTA_DO_REPO] : valores.length === 1 ? valores[0] : null;
    const novo = await criarOuPerguntar(card, id, respostas, escrito);
    if (novo?.perguntou) return { entregue: true };
    const pedido = novo?.slug ?? repoDaResposta(escrito) ?? (await repoPeloNome(card, escrito));
    if (!pedido) throw erro(400, REPO_NAO_ACHEI);
    const slug = await conferirRepo(pedido);
    const { projeto, outros } = projetoDoRepo(raiz, slug);
    // A reserva fica na chave do card (como a do tique): o iniciar a recebe em `substituir`. Duas respostas juntas: a
    // segunda acha a reserva da primeira.
    if (vivas.has(numero)) throw erro(409, JA_RESPONDIDA);
    try { conferirVaga(numero, true, freiosDe(card.agente)); }
    catch (e) {
      if (e?.status !== 409 || !ESPERA_A_VAGA.includes(e.message)) throw e;
      // Sem vaga: o repo fica gravado e o Grill começa quando ela liberar (reabrirPresos). A resposta nunca é recusada.
      if (!(await evento(banco, numero, "resposta", { id, respostas }))) throw erro(409, JA_RESPONDIDA);
      let comRepo;
      try { comRepo = await mudar(banco, numero, { repo: slug, projeto, despacho: randomUUID() }, { de: ["grill"] }); }
      catch (e2) { await desfazerResposta(banco, numero, id).catch(() => {}); throw e2; }
      if (!comRepo) { await desfazerResposta(banco, numero, id); throw erro(409, MUDOU); }
      await avisosDoRepo(comRepo, outros);
      return guardarAteAVaga(numero, id);
    }
    const reserva = { numero, etapa: "grill", comDono: true, parar: new AbortController(), controle: null, despacho: null, encerrada: null, reserva: true };
    vivas.set(numero, reserva);
    try {
      if (!(await evento(banco, numero, "resposta", { id, respostas }))) throw erro(409, JA_RESPONDIDA);
      // O despacho novo é o dono do grill: cancelado no meio, o iniciar não revive o card.
      const despacho = randomUUID();
      let comRepo;
      // O mudar que falha (banco fora) desfaz a resposta: a pergunta fica aberta e o card não fica preso em grill sem repo.
      try { comRepo = await mudar(banco, numero, { repo: slug, projeto, despacho }, { de: ["grill"] }); }
      catch (e) { await desfazerResposta(banco, numero, id).catch(() => {}); throw e; }
      if (!comRepo) {
        await desfazerResposta(banco, numero, id);
        throw erro(409, MUDOU);
      }
      await avisosDoRepo(comRepo, outros);
      let aberto = null;
      try { aberto = await iniciar(comRepo, "grill", { substituir: reserva, dono: despacho }); }
      catch (e) { await travar(numero, `Não consegui abrir a etapa grill: ${e?.message ?? e}`, despacho); }
      if (aberto) return { entregue: true, reaberta: true };
      const depois = await lerCard(banco, numero);
      return { entregue: true, reaberta: false, ...(depois?.estado === "travou" && { motivo: depois.motivo }) };
    } finally { soltar(reserva); }
  }

  // A resposta do dono, com a pergunta e a resposta gravadas como falas da conversa (senão a pergunta sumiria da tela ao ser
  // respondida). Anexo: copiado para o card e citado na última resposta; na do repo, quem o lista é o pedido do grill.
  async function responder({ numero, id, respostas, anexos = [] }) {
    numero = numeroDoCard(numero);
    if (typeof id !== "string" || !id || id.length > 200) throw erro(400, "Pergunta inválida.");
    if (!objeto(respostas)) throw erro(400, "Respostas inválidas.");
    const card = await lerCard(banco, numero);
    if (card?.estado === "cancelado") throw erro(409, CARD_CANCELADO);
    const copias = card ? guardarAnexos(raiz, numero, anexos) : [];
    const ultima = Object.keys(respostas).at(-1);
    const completas = copias.length && ultima !== undefined && !id.startsWith(PREFIXO_DO_REPO)
      ? { ...respostas, [ultima]: `${respostas[ultima]}\n\nAnexos (abra com Read): ${copias.join(", ")}` } : respostas;
    let r;
    try { r = await entregarResposta({ numero, id, respostas: completas }); }
    catch (e) {
      // O prazo respondeu antes dele: igual ao que ele escolheu, está feito; diferente, entra como mensagem.
      const dada = e?.message === JA_RESPONDIDA && card ? (await eventos(banco, numero)).find((x) => x.tipo === "resposta" && x.dados?.id === id && x.dados.automatica)?.dados.respostas : null;
      const ditas = Object.entries(respostas).filter(([, v]) => typeof v === "string" && v.trim());
      if (!dada || !ditas.length) throw e;
      if (!anexos.length && ditas.every(([p, v]) => semRecomendada(v) === semRecomendada(dada[p] ?? ""))) return { entregue: true };
      return mensagem({ numero, texto: ditas.map(([p, v]) => `Sobre "${p}": ${semRecomendada(v)}`).join("\n"), anexos });
    }
    const entradas = Object.entries(respostas).filter(([, v]) => typeof v === "string" && v.trim());
    for (const [i, [pergunta, resposta]] of entradas.entries()) {
      await naConversa(card, "assistant", perguntaEm(idiomaDe(card), pergunta));
      await naConversa(card, "user", perguntaEm(idiomaDe(card), semRecomendada(resposta)), i === entradas.length - 1 ? anexos : []);
    }
    if (r?.guardada && card) await dizer(numero, `li-${id}`, await linhaDaEspera(numero));
    return r;
  }

  // Duas respostas à mesma pergunta: a primeira grava o evento; a segunda bate no índice único e leva 409.
  // `automatica`: a da esteira, no prazo da pergunta.
  async function entregarResposta({ numero, id, respostas, automatica = false }) {
    if (typeof id !== "string" || !id || id.length > 200) throw erro(400, "Pergunta inválida.");
    if (!objeto(respostas)) throw erro(400, "Respostas inválidas.");
    if (id.startsWith(PREFIXO_DO_REPO)) return escolherRepo({ numero, id, respostas });
    if (id.startsWith(PREFIXO_DESFAZER)) return decidirDesfazer({ numero, id, respostas });
    let gravou;
    try { gravou = await evento(banco, numero, "resposta", { id, respostas, ...(automatica && { automatica }) }); }
    catch (e) { if (e?.code === "23503") throw erro(404, "Card não encontrado."); throw e; }
    if (!gravou) throw erro(409, JA_RESPONDIDA);
    const abertas = perguntas.get(numero);
    const viva = abertas?.get(id);
    if (viva) {
      abertas.delete(id);
      if (!abertas.size) perguntas.delete(numero);
      temporizador.limpar(viva.timer);
      viva.resolver({ answers: respostas });
      return { entregue: true };
    }
    // Pergunta que o card nunca fez: a resposta sai do registro.
    if (!(await eventos(banco, numero)).some((e) => e.tipo === "pergunta" && e.dados?.id === id)) {
      await desfazerResposta(banco, numero, id);
      throw erro(400, "Essa pergunta não existe neste card.");
    }
    // O processo já não espera esta pergunta (encerrado depois do prazo ou cedido a outro card): a etapa reabre com --resume.
    const texto = `Respostas: ${JSON.stringify(respostas)}`;
    if (vivas.has(numero) && !automatica) return entregar(numero, texto);
    const card = await lerCard(banco, numero);
    // Etapa em segundo plano: a pergunta expirada travou o card, ou o painel reiniciou. Quem reabre a etapa é o Retomar ou o tique, e
    // o pedido dela leva a resposta (recadosDaPergunta).
    if (!card || card.estado !== "grill" || !COM_O_DONO.includes(card.etapa)) {
      await anotar(numero, "resposta-guardada", { id });
      return { entregue: false };
    }
    let reaberto;
    // `dono`: o despacho lido aqui. Se outro despacho (cancelar, recuperar) pegou o card no meio, a etapa não revive.
    try { reaberto = await iniciar(card, card.etapa, { retomar: true, texto, dono: card.despacho ?? undefined }); }
    catch (e) {
      if (vivas.has(numero) && e?.status === 409 && e.message !== OUTRO_CARD) return entregar(numero, texto);
      // Sem vaga (outro card com o dono, vagas cheias, o processo anterior fechando): a resposta fica gravada e a etapa reabre
      // com ela quando a vaga liberar (reabrirPresos). Responder uma pergunta aberta nunca é recusado.
      if (e?.status === 409 && ESPERA_A_VAGA.includes(e.message)) return guardarAteAVaga(numero, id);
      await desfazerResposta(banco, numero, id);
      throw e;
    }
    if (reaberto) return { entregue: true, reaberta: true };
    // A etapa não reabriu (travou na conferência das skills): diz por quê, sem fingir que reabriu.
    const depois = await lerCard(banco, numero);
    return { entregue: true, reaberta: false, ...(depois?.estado === "travou" && { motivo: depois.motivo }) };
  }

  // A pergunta respondida sem vaga: o card entra quando ela liberar (reabrirPresos). Na do Grill, o texto da resposta vai no
  // pedido que reabre a etapa; na do repo, o Grill começa do zero.
  async function guardarAteAVaga(numero, id) {
    await anotar(numero, "resposta-guardada", { id, vaga: true });
    presos.add(numero);
    return { entregue: false, guardada: true };
  }

  // As respostas que esperaram a vaga desde o último começo de etapa: null sem nenhuma; senão `{ texto }`, o que reabre a
  // etapa (null quando só a do repo esperou).
  async function respostasQueEsperam(numero) {
    const lidos = await eventos(banco, numero);
    const rodada = lidos.slice(lidos.findLastIndex((e) => e.tipo === "etapa") + 1);
    const ids = new Set(rodada.filter((e) => e.tipo === "resposta-guardada" && e.dados?.vaga).map((e) => e.dados.id));
    if (!ids.size) return null;
    const respostas = rodada.filter((e) => e.tipo === "resposta" && ids.has(e.dados?.id) && !String(e.dados.id).startsWith(PREFIXO_DO_REPO))
      .map((e) => `Respostas: ${JSON.stringify(e.dados.respostas)}`);
    return { texto: respostas.length ? respostas.join("\n") : null };
  }

  // A linha que diz por que a resposta espera: o card que está com o dono agora, se há um.
  async function linhaDaEspera(numero) {
    const outro = [...vivas.values()].find((v) => v.comDono && v.numero !== numero && typeof v.numero === "number");
    const titulo = outro ? (await lerCard(banco, outro.numero))?.titulo : null;
    return titulo ? LI.atrasDe(titulo) : LI.jaComeco;
  }

  async function entregar(numero, texto) {
    return (await receber(numero, { id: randomUUID(), texto })) ? { entregue: true } : { entregue: false, guardada: true };
  }

  // A mensagem gravada que nenhum processo recebeu: o card pronto ou concluído reabre; nos outros estados ela espera, com uma linha
  // dizendo o quê. O estado pode mudar entre a leitura e a escrita: lê de novo. Respondida nesse meio, não há mais o que fazer.
  async function encaminhar(numero, m) {
    for (let i = 0; i < 5; i++) {
      const card = await lerCard(banco, numero);
      if (!card || card.estado === "cancelado") throw erro(409, CARD_CANCELADO);
      const emCurso = respondendoAgora.get(numero)?.id; // antes de ler: a que acabar no meio ainda conta como em curso
      const lidos = await eventos(banco, numero);
      if (!pendentes(lidos).some((x) => x.id === m.id)) return { entregue: true };
      if ((card.estado === "pr-pronta" || card.estado === "conferir" || card.estado === "feito") && !mandando.has(numero)) {
        if (!(await reabrirParaResponder(card, lidos, emCurso))) continue;
        const frente = await naFrenteDe(numero);
        if (frente) await dizer(numero, `li-${m.id}`, LI.atrasDe(frente));
        return { entregue: false, reaberta: true };
      }
      if (card.estado === "travou" || card.estado === "spec-para-aprovar") await dizerOQueFalta(card, lidos);
      else if (card.estado === "na-fila") return naFila(card, m);
      else {
        // A etapa deste card está abrindo (a reserva do despachante, ou o processo que ainda não começou): ela lê a mensagem no
        // pedido, ou logo que abrir, e responde em segundos. Uma linha agora seria uma segunda resposta, logo antes da de verdade.
        if (vaiLer(numero, m)) return { entregue: false, comecando: true };
        const linha = await oQueEspera(card);
        // A pergunta aberta (Grill) se responde no cartão dela: ali a linha já diz o que fazer. Fora disso, sem fase do servidor,
        // a resposta vem já, sem a linha.
        if (linha !== LI.pergunta && responderEntreEtapas(card, m, linha)) return { entregue: false, respondendo: true };
        await dizer(numero, `li-${m.id}`, linha);
      }
      return { entregue: false };
    }
    return { entregue: false };
  }

  // A rodada deste card vai ler a mensagem `m` sozinha: a reserva do despachante (o iniciar lê as pendentes depois do evento dela)
  // ou a rodada cujo processo ainda não abriu e já a tem (no pedido ou na espera). Com o processo já acabado, não: o que sobra é
  // o servidor fechando a etapa.
  function vaiLer(numero, m) {
    const e = quemOuve(vivas.get(numero));
    if (!e || e.encerrada || fase(numero)) return false;
    if (e.reserva) return typeof e.numero === "number";
    return !e.rodou && !e.controle && Boolean(e.dadas?.has(m.id) || e.espera?.some((x) => x.id === m.id));
  }

  // Mensagem ao card na fila. Sem nada na frente e com vaga, a etapa abre agora (o despachante na hora) e é ela quem responde, no
  // primeiro turno: nenhuma linha antes. Se ela não abrir no PRAZO_DO_COMECO, um agente que só lê responde. Com outro card na
  // frente, a espera é de verdade: esse agente responde já, dizendo por que espera, sem tomar a vaga de quem está na frente. No
  // limite da conta nada roda: fica a linha com a hora da volta, e a etapa responde quando abrir.
  async function naFila(card, m) {
    const numero = card.numero;
    const linha = await oQueEspera(card);
    if (card.retomarEm && new Date(card.retomarEm).getTime() > agora()) { await dizer(numero, `li-${m.id}`, linha); return { entregue: false }; }
    if (linha === LI.jaComeco && podeNaHora?.() && !(vagas && vagas.livres() < 1)) {
      despertar();
      const t = temporizador.definir(() => { acompanhar(comecouOuResponde(numero, m)); }, PRAZO_DO_COMECO);
      t?.unref?.();
      return { entregue: false, comecando: true };
    }
    // Nada na frente sem a fila na hora (ou sem vaga agora): a etapa abre no próximo tique e responde; a linha diz isso.
    const frente = linha === LI.jaComeco ? null : await naFrenteDe(numero);
    if (frente && responderEntreEtapas(card, m, linha, { frente })) return { entregue: false, respondendo: true };
    await dizer(numero, `li-${m.id}`, linha);
    return { entregue: false };
  }

  // O prazo do começo venceu: se a etapa abriu ou a mensagem já teve resposta, nada; senão ela vai pelo caminho de quem espera.
  async function comecouOuResponde(numero, m) {
    try {
      const card = await lerCard(banco, numero);
      if (!card || card.estado !== "na-fila" || vivas.has(numero)) return;
      if (!pendentes(await eventos(banco, numero)).some((x) => x.id === m.id)) return;
      const linha = await oQueEspera(card);
      if (card.retomarEm && new Date(card.retomarEm).getTime() > agora()) { await dizer(numero, `li-${m.id}`, linha); return; }
      // A etapa não abriu sem nada na frente: um agente responde (o que segura não se sabe daqui).
      if (!responderEntreEtapas(card, m, linha, { frente: await naFrenteDe(numero) })) await dizer(numero, `li-${m.id}`, linha);
    } catch (e) { console.error(`esteira: card ${numero} sem resposta: ${e?.message ?? e}`); }
  }

  async function oQueEspera(card) {
    const f = fase(card.numero);
    if (f) return LI.naFase(f.texto);
    if (card.estado === "na-fila") {
      if (card.retomarEm && new Date(card.retomarEm).getTime() > agora()) return LI.noLimite(card.retomarEm, agora());
      const frente = await naFrenteDe(card.numero);
      return frente ? LI.atrasDe(frente) : LI.jaComeco;
    }
    // No Grill a pergunta pode estar aberta sem processo nenhum: quem reabre a etapa é a resposta dela.
    if (card.estado === "grill" && (await situacao(card.numero, card.despacho)).pergunta) return LI.pergunta;
    return LI.jaRespondo;
  }

  async function mensagem({ numero, texto, agora: jaNaHora = false, anexos = [], pessoa = null }) {
    numero = numeroDoCard(numero);
    if (typeof texto !== "string" || !texto.trim() || texto.length > LIMITE_MENSAGEM) throw erro(400, "Texto inválido.");
    let card = await lerCard(banco, numero);
    if (!card) throw erro(404, "Card não encontrado.");
    // Cancelado, ou concluído e já limpo: não há mais trabalho para retomar. Recusa, em vez de guardar o que ninguém lê.
    if (card.estado === "cancelado") throw erro(409, CARD_CANCELADO);
    if (card.estado === "feito" && card.limpoEm) throw erro(409, CARD_LIMPO);
    // Com a pergunta do repo aberta, nada mais roda: o que o dono escreve no campo da conversa é a resposta dela.
    if (card.estado === "grill" && card.repo == null) {
      const aberta = (await eventos(banco, numero)).findLast((e) => e.tipo === "pergunta" && String(e.dados?.id ?? "").startsWith(PREFIXO_DO_REPO));
      if (aberta) {
        return responder({ numero, id: aberta.dados.id, respostas: { [aberta.dados.perguntas?.[0]?.question ?? PERGUNTA_DO_REPO]: texto.trim() }, anexos });
      }
    }
    // PR fechada no GitHub sem merge cancela o card: recusa como o cancelado. Com o card indo para a main, a mensagem entra e espera.
    if (!mandando.has(numero)) {
      card = await comAPRDeHoje(card);
      if (!card || card.estado === "cancelado") throw erro(409, CARD_CANCELADO);
    }
    const copias = guardarAnexos(raiz, numero, anexos);
    const completo = copias.length ? `${texto}\n\nAnexos (abra com Read):\n${copias.map((c) => `- ${c}`).join("\n")}` : texto;
    // Travado ou esperando aprovação também não há ninguém lendo: a mensagem vale pelo Retomar e pelo pedido de mudança. Com tela,
    // ela vai ao Design, que mexe no spec só se ela muda o que será feito; o Produto de novo só pelo botão Mudar o plano.
    // A mensagem não retoma: um agente que vê o card responde, e só retoma se ela pedir para seguir.
    // Exceção: o card que o PRÓPRIO dono parou (Parar) tem a etapa pela metade e a sessão guardada. A mensagem dele é a próxima fala
    // da mesma conversa: reabre a etapa na mesma sessão e o agente a lê e responde. Se não der para reabrir (achado aberto), cai na resposta.
    if (card.estado === "travou" && card.motivo === PARADO_PELO_DONO) {
      try { await retomar({ numero, texto: completo, fala: texto, anexos }); return { entregue: false, reaberta: true }; }
      catch (e) { if (!e?.status) throw e; }
    }
    if (card.estado === "travou") {
      const m = { id: randomUUID(), texto: completo };
      await naConversa(card, "user", texto, anexos);
      await evento(banco, numero, "mensagem", { id: m.id, texto: m.texto, entregue: false });
      responderAParte(card, await eventos(banco, numero));
      return { entregue: false, respondendo: true };
    }
    if (card.estado === "spec-para-aprovar") {
      // Um sim vale pelo Aprovar. Antes ele ia ao Design como pedido de mudança: a mesma tela era refeita e mostrada de novo.
      if (!anexos.length && ehUmSim(texto)) {
        // Card do chat: o sim escrito aqui só vale para o plano que o popup mostrou por último a quem o escreveu.
        const versao = nasceuNoChat(card) ? versaoVista({ raiz, card, lidos: await eventos(banco, numero), pessoa }) : undefined;
        if (versao === null) throw erro(409, ABRA_O_PLANO(numero));
        await aprovar(numero, { versao });
        await naConversa(card, "user", texto);
        return { entregue: false, reaberta: true, aprovado: true };
      }
      const etapa = existsSync(join(pastaDeTrabalho(raiz, numero), "design.html")) ? "design" : "produto";
      await pedirMudanca(numero, completo, { etapa, fala: texto, anexos });
      return { entregue: false, reaberta: true };
    }
    const m = { id: randomUUID(), texto: completo };
    // A pergunta aberta segura o agente: ele só lê a mensagem depois da resposta dela.
    const viva = vivas.get(numero), presa = jaNaHora !== true && viva && !viva.reserva && temPergunta(viva);
    // A fala do dono entra antes da entrega: a resposta nunca aparece acima da pergunta. `meio`: o id que o passo `lida` da etapa
    // leva, para a tela pôr a mensagem onde ele a leu (embaixo do que ele fez até ali), ao vivo e depois de recarregar.
    await naConversa(card, "user", texto, anexos, { meio: m.id });
    if (!(await receber(numero, m, jaNaHora === true))) {
      // Esc com o texto escrito e nenhum processo que o leia (fase do servidor, etapa abrindo): para o que roda e reabre com ela.
      if (jaNaHora === true && noServidorOuAbrindo(numero)) {
        const r = await pararEOuvir(numero);
        if (r.entregue) return { ...r, id: m.id };
      }
      return encaminhar(numero, m);
    }
    if (presa) await dizer(numero, `li-${m.id}`, LI.pergunta);
    return { entregue: true, id: m.id };
  }

  // A mensagem que já entrou na etapa é lida no próximo passo do agente. Passar na frente interrompe o turno para ele ler agora; o
  // recado vai junto porque o turno interrompido precisa de um novo para seguir. Sem etapa viva, não há o que interromper.
  // Sem processo que leia agora (o servidor roda os testes, abre a PR; a etapa abre; um agente só responde), o Esc é o Parar: corta
  // o que roda e a mensagem que espera reabre a etapa na mesma sessão, como a mensagem depois do Parar (pararEOuvir).
  async function passarNaFrente(numero) {
    numero = numeroDoCard(numero);
    if (!(await lerCard(banco, numero))) throw erro(404, "Card não encontrado.");
    const entrada = quemOuve(vivas.get(numero));
    if (!entrada?.controle || entrada.encerrada) return pararEOuvir(numero);
    // Sem await entre interromper e enviar.
    entrada.controle.interromper();
    const entregue = entrada.controle.enviar(PAROU_PARA_OUVIR) === true;
    if (entregue) { entrada.ouvindo = true; entrada.interrompida = true; }
    return { entregue };
  }

  // O Esc com a mensagem do dono esperando, sem processo que a leia: Parar e reabrir com ela (o `iniciar` a põe no pedido, que a
  // responde primeiro). Só com o card trabalhando (ESTADOS_QUE_PARAM): parado ou pronto, quem responde é o turno de resposta que
  // já roda, e cortá-lo deixaria a mensagem sem nada. `{ entregue: true }`: a tela mostra a fala cheia, com o "pensando" embaixo.
  async function pararEOuvir(numero) {
    const card = await lerCard(banco, numero);
    if (!card || !ESTADOS_QUE_PARAM.includes(card.estado) || !pendentes(await eventos(banco, numero)).length) return { entregue: false };
    // Na fila, a etapa ainda não começou: ela já vai ler a mensagem no pedido, sem nada para cortar.
    if (card.estado === "na-fila" && !podeParar(numero)) return { entregue: false };
    try { await parar(numero); } catch (e) { if (e?.status === 409) return { entregue: false }; throw e; }
    // Logo depois do Parar o processo cortado ainda fecha; o retomar espera por ele.
    try { await retomar({ numero, mostrar: false }); } catch (e) { if (!e?.status) throw e; return { entregue: false, parado: true }; }
    return { entregue: true, reaberta: true };
  }

  async function exigirEstado(numero, estados, frase) {
    const card = await lerCard(banco, numeroDoCard(numero));
    if (!card) throw erro(404, "Card não encontrado.");
    if (!estados.includes(card.estado)) throw erro(409, frase);
    return card;
  }

  // Aprovar e pedir mudança gravam só sobre o card que leram (o despacho lido troca de dono): dois cliques, ou aprovar e
  // pedir mudança juntos, e só um vale; o outro leva 409.
  // `versao`: a do plano que a pessoa leu. No card do chat, o que ela aprovou fica guardado com o sim: o texto das instruções do projeto.
  async function aprovar(numero, { versao } = {}) {
    const card = await exigirEstado(numero, ["spec-para-aprovar"], "Este card não está esperando aprovação.");
    const plano = nasceuNoChat(card) ? planoDoDono({ raiz, card, lidos: await eventos(banco, card.numero) }) : null;
    if (plano && versao !== undefined && versao !== versaoDoPlano(plano)) throw erro(409, PLANO_MUDOU);
    const c = await mudar(banco, card.numero, { estado: "na-fila", etapa: "dev", motivo: null, despacho: randomUUID(), ...(card.exigePlano != null && { exigePlano: false }) }, { despacho: card.despacho });
    if (!c) throw erro(409, MUDOU);
    await anotar(card.numero, "aprovado", plano ? { instrucoes: plano.instrucoes } : {});
    return c;
  }

  // O dono troca o nível até a primeira PR. A etapa que está rodando termina como começou; a seguinte já usa o novo. Uma troca por
  // vez em cada card, e nenhuma com a PR abrindo.
  function trocarNivel({ numero, nivel } = {}) {
    const n = numeroDoCard(numero);
    if (!NIVEIS.includes(nivel)) throw erro(400, "Nível inválido.");
    if (fase(n)?.nome === "pr") throw erro(409, NIVEL_FECHADO);
    const antes = trocas.get(n);
    const esta = (async () => { await antes; return gravarNivel(n, nivel); })();
    // Quem espera a troca só quer saber que ela acabou.
    const acabou = esta.then(() => {}, () => {});
    trocas.set(n, acabou);
    acabou.then(() => { if (trocas.get(n) === acabou) trocas.delete(n); });
    return esta;
  }

  // O dono do card troca o esforço; o modelo fica (trocar o modelo mexe com sessão e conta). A etapa que está rodando termina
  // como começou: o `iniciar` relê o esforço do card, e a próxima etapa ou rodada já usa o novo. `pessoa`: quem pede; card de
  // outra pessoa responde como card sumido.
  async function trocarEsforco({ numero, esforco, pessoa } = {}) {
    const n = numeroDoCard(numero);
    for (let i = 0; i < 5; i++) {
      const card = await lerCard(banco, n);
      if (!card || (pessoa !== undefined && card.pessoa !== pessoa)) throw erro(404, "Card não encontrado.");
      if (!ESTADOS_COM_ESFORCO.includes(card.estado)) throw erro(409, card.estado === "cancelado" ? CARD_CANCELADO : ESFORCO_FECHADO);
      if (typeof esforco !== "string" || !esforcosDoCard(card.modelo).includes(esforco)) throw erro(400, "Esforço indisponível para esse modelo.");
      if (card.esforco === esforco) return card;
      const c = await mudar(banco, n, { esforco }, { de: ESTADOS_COM_ESFORCO });
      if (!c) continue; // fechou depois da leitura: confere de novo
      await anotar(n, "andamento", { texto: `Esforço trocado para ${nomeDoEsforco(esforco)}; vale a partir da próxima etapa.`, de: card.esforco ?? null, para: esforco });
      return c;
    }
    throw erro(409, MUDOU);
  }

  // O dono do card troca a conta do Claude dele. A etapa que roda termina como começou; o que a conta antiga segurava (o limite
  // ou o login vencido) anda na hora, na mesma sessão. `pessoa`: quem pede; card de outra pessoa responde como card sumido.
  async function trocarConta({ numero, conta, pessoa } = {}) {
    const n = numeroDoCard(numero);
    for (let i = 0; i < 5; i++) {
      const card = await lerCard(banco, n);
      if (!card || (pessoa !== undefined && card.pessoa !== pessoa)) throw erro(404, "Card não encontrado.");
      if (noDeepseek(card)) throw erro(409, SEM_CONTA);
      if (!ESTADOS_COM_ESFORCO.includes(card.estado)) throw erro(409, card.estado === "cancelado" ? CARD_CANCELADO : CONTA_FECHADA);
      if (!lerContas(raiz).contas.some((c) => c.nome === conta)) throw erro(400, CONTA_SUMIU);
      if (contaDe(card) === conta) return card;
      const parada = contaParada(card, await eventos(banco, n));
      semLogin.delete(conta); // o dono a escolheu: tenta já, e a espera recomeça se ela falhar
      const c = await mudar(banco, n, { conta, ...(card.estado === "na-fila" && parada && { retomarEm: null, motivo: null }) }, { de: [card.estado] });
      if (!c) continue; // andou depois da leitura: confere de novo
      await anotar(n, "andamento", { texto: parada ? trocadaJa(conta) : `Conta trocada para ${conta}; vale a partir da próxima etapa.`, de: contaDe(card), para: conta });
      if (parada && c.estado === "travou") return retomar({ numero: n, mesmaSessao: true });
      if (parada) despertar();
      return c;
    }
    throw erro(409, MUDOU);
  }
  const trocadaJa = (conta) => `Conta trocada para ${conta}; sigo agora.`;

  async function gravarNivel(numero, nivel) {
    for (let i = 0; i < 5; i++) {
      const card = await lerCard(banco, numero);
      if (!card) throw erro(404, "Card não encontrado.");
      if (!podeTrocarNivel(card)) throw erro(409, card.estado === "cancelado" ? CARD_CANCELADO : NIVEL_FECHADO);
      if (card.nivelMinimo && abaixo(nivel, card.nivelMinimo)) {
        if (card.nivelMinimo !== "cuidadosa") throw erro(409, NIVEL_SEM_LISTA);
        throw erro(409, NIVEL_SENSIVEL(assuntoDe((await eventos(banco, numero)).find((e) => e.tipo === "nivel" && e.dados?.por === "sensivel")?.dados.arquivos)));
      }
      // O dono escolheu o modo rápido na tela: o card do chat não espera mais a aprovação. Se volta atrás, espera.
      const exigePlano = card.exigePlano == null || (nivel !== "rapida" && nivelDo(card) !== "rapida") ? card.exigePlano : nivel !== "rapida";
      if (card.nivel === nivel && card.exigePlano === exigePlano) return card;
      const c = await mudar(banco, numero, { nivel, ...(card.exigePlano !== exigePlano && { exigePlano }) }, { de: ESTADOS_COM_TROCA, nivelDe: card });
      if (!c) continue; // o estado ou o nível mudou depois da leitura: confere tudo de novo
      if (nivelDo(card) !== nivel) await anotar(numero, "nivel", { de: nivelDo(card), para: nivel, por: "dono" });
      return c;
    }
    throw erro(409, MUDOU);
  }

  // `etapa`: "produto" muda o spec (e passa de novo pelo Design, se o card tem tela); "design" muda a tela e, se o pedido muda o
  // que será feito, só a parte do spec que ele toca.
  // `fala` e `anexos`: o que entra na conversa quando o pedido veio do campo dela (`texto` leva também os caminhos dos anexos).
  async function pedirMudanca(numero, texto, { etapa = "produto", fala = texto, anexos = [] } = {}) {
    if (typeof texto !== "string" || !texto.trim() || fala.length > LIMITE_MENSAGEM) throw erro(400, "Texto inválido.");
    if (etapa !== "produto" && etapa !== "design") throw erro(400, "Etapa inválida.");
    const card = await exigirEstado(numero, ["spec-para-aprovar"], "Este card não está esperando aprovação.");
    if (etapa === "design" && !existsSync(join(pastaDeTrabalho(raiz, card.numero), "design.html"))) throw erro(400, "Este card não tem tela para mudar.");
    conferirVaga(card.numero, true, freiosDe(card.agente));
    const despacho = randomUUID();
    const dono = await mudar(banco, card.numero, { despacho }, { despacho: card.despacho });
    if (!dono) throw erro(409, MUDOU);
    await receber(card.numero, { id: randomUUID(), texto });
    await naConversa(card, "user", fala, anexos);
    return (await iniciar(dono, etapa, { dono: despacho })) ?? (await lerCard(banco, card.numero));
  }

  // Parar do painel: o mesmo Parar de todo agente. Corta a etapa viva e deixa o card esperando o dono, sem cancelar nada: a
  // worktree, a sessão e os arquivos ficam. O despacho troca antes do corte, então o fim da rodada cortada não grava nada.
  // Para quieto (sem o aviso de "Travou" no Telegram): foi o dono que parou. A próxima mensagem (ou o Retomar) reabre a etapa
  // na mesma sessão, como depois de um reinício do painel.
  // Vale em toda fase em que o card trabalha (21 dez 2026: nos testes do servidor o Parar não aparecia e a API dizia que nada
  // rodava): a etapa com o `claude`, a que abre (reserva do despachante), o card na fila, a fase do servidor (commit, testes e a
  // base, PR) e o turno só de resposta. O corte é o `parar` da rodada: mata o `claude` ou a árvore dos testes (checagem.mjs e
  // base.mjs ouvem o sinal). O que é um passo só do git ou do gh (o commit, o push e a PR) termina, porque cortar no meio deixaria
  // o repo pela metade; o que ele grava depois não vale, porque o despacho trocou. O Retomar abre a PR de novo (abrirOuAtualizarPR
  // acha a que já subiu). Indo para a main (pr-pronta, fase main), espera o envio, que leva segundos, e diz isso.
  async function parar(numero) {
    const card = await lerCard(banco, numeroDoCard(numero));
    if (!card) throw erro(404, "Card não encontrado.");
    if (card.estado === "cancelado") throw erro(409, "Este card já terminou.");
    const f = fase(card.numero);
    if (f?.nome === "main") return pararNaMain(card);
    if (!ESTADOS_QUE_PARAM.includes(card.estado)) {
      // Parado ou pronto: só um turno de resposta pode rodar. Ele para e o card fica como está.
      if (pararRespostas(card.numero)) return card;
      throw erro(409, card.estado === "feito" ? "Este card já terminou." : NADA_RODANDO);
    }
    const viva = vivas.get(card.numero);
    const { comecou } = await situacao(card.numero, card.despacho);
    const c = await mudar(banco, card.numero, { estado: "travou", motivo: PARADO_PELO_DONO, despacho: randomUUID(), retomar: comecou || card.retomar === true },
      { despacho: card.despacho ?? undefined, calado: true });
    if (!c) throw erro(409, MUDOU);
    // O trabalho feito até aqui fica na conversa: a tela põe o bloco da etapa (os passos que o motor já gravou) nesta fala, marcado
    // como parado, como no Parar do chat. Sem ela o bloco ao vivo sumia com os passos. Grava antes do corte: quando a tela vê a
    // etapa acabar e relê a conversa, a fala já está lá.
    await naConversa(c, "assistant", PARADO_NA_CONVERSA, [], { parado: true });
    // Parado depois do commit do Dev e antes de a checagem gravar: o que ele fez ainda não passou nos testes. A marca faz a próxima
    // volta contar como mudança (temWipSemChecagem), mesmo que o Dev retomado não mexa em mais nada.
    if (card.etapa === "dev" && (f ? f.nome === "commit" || f.nome === "testes" : viva?.rodou && !viva.controle)) await anotar(card.numero, "wip", { etapa: "dev", parado: true });
    if (viva && vivas.get(card.numero) === viva) encerrar(viva, "parada");
    f?.parar.abort();
    pararRespostas(card.numero);
    await anotar(card.numero, "parado", { etapa: card.etapa, ...(f && { fase: f.nome }) });
    return c;
  }

  // O dono muda a vez de um card que ainda espera: `lugar` é "primeira", "ultima" ou { antesDe: numero }. Só troca a ordem em que a fila
  // anda; quem já roda não para, e as conferências de sempre (memória, mesmo arquivo, limite) seguem valendo.
  async function reordenar({ numero, lugar } = {}) {
    numero = numeroDoCard(numero);
    const esperam = (await listarCards(banco, { estados: ["na-fila", "grill"], fila: true })).filter((c) => c.estado === "na-fila" || presos.has(c.numero));
    const card = esperam.find((c) => c.numero === numero);
    if (!card) { if (await lerCard(banco, numero)) throw erro(409, "Este card não está na fila."); throw erro(404, "Card não encontrado."); }
    const outros = esperam.filter((c) => c.numero !== numero).map(lugarNaFila);
    let ordem;
    if (lugar === "primeira") ordem = outros.length ? outros[0] - 1 : lugarNaFila(card);
    else if (lugar === "ultima") ordem = outros.length ? outros.at(-1) + 1 : lugarNaFila(card);
    else {
      const alvo = objeto(lugar) ? esperam.find((c) => c.numero === lugar.antesDe && c.numero !== numero) : null;
      if (!alvo) throw erro(400, "Lugar na fila inválido.");
      const i = outros.indexOf(lugarNaFila(alvo));
      ordem = i > 0 ? (outros[i - 1] + outros[i]) / 2 : outros[i] - 1;
    }
    const c = await mudar(banco, numero, { ordem }, { de: ["na-fila", "grill"] });
    if (!c) throw erro(409, MUDOU);
    await anotar(numero, "ordem", { ordem });
    despertar();
    return c;
  }

  // "Mandar na main" é um push e o fechamento da PR: não tem meio seguro. O Parar espera ele acabar (no máximo 2 min) e diz o que houve.
  // `mandando` cobre também a gravação do "feito", que vem depois da fase: sem ela o Parar lia o card ainda como PR pronta.
  async function pararNaMain(card) {
    for (let i = 0; i < 1200 && (mandando.has(card.numero) || fase(card.numero)?.nome === "main"); i++) await new Promise((ok) => setTimeout(ok, 100));
    const c = (await lerCard(banco, card.numero)) ?? card;
    await painelDiz(c, PARADO_NA_MAIN);
    return c;
  }

  async function cancelar(numero) {
    const card = await lerCard(banco, numeroDoCard(numero));
    if (!card) throw erro(404, "Card não encontrado.");
    if (card.estado === "feito" || card.estado === "cancelado") throw erro(409, "Este card já terminou.");
    const viva = vivas.get(card.numero);
    if (viva) encerrar(viva, "cancelada");
    // A fase do servidor (testes, base) e o turno de resposta também param: nada do card segue rodando depois do Cancelar.
    if (fase(card.numero)?.nome !== "main") fase(card.numero)?.parar.abort();
    pararRespostas(card.numero);
    // Sem despacho: o fim de qualquer rodada antiga não grava mais nada.
    const c = await mudar(banco, card.numero, { estado: "cancelado", despacho: null, motivo: "cancelado pelo dono" });
    await anotar(card.numero, "cancelado", {});
    return c;
  }

  // O dono decide um achado de que o Dev discordou. Decidido o último da discordância, o card volta ao Dev com as decisões
  // (a volta não conta nos freios). Dois cliques no mesmo achado: o despacho lido troca de dono e só um vale.
  async function decidirAchado({ numero, achado, decisao, texto = "" }) {
    numero = numeroDoCard(numero);
    if (decisao !== "manter" && decisao !== "descartar") throw erro(400, "Decisão inválida.");
    if (typeof achado !== "string" || !/^[RS]\d+$/i.test(achado.trim())) throw erro(400, "Achado inválido.");
    if (texto == null) texto = "";
    if (typeof texto !== "string" || texto.length > LIMITE_MENSAGEM) throw erro(400, "Texto inválido.");
    const id = achado.trim().toUpperCase();
    // Dois cliques no mesmo achado ao mesmo tempo: o segundo leva 409 aqui, antes de ler qualquer coisa.
    const chave = `${numero}:${id}`;
    if (decidindo.has(chave)) throw erro(409, SEM_DISCORDANCIA);
    decidindo.add(chave);
    try {
      const card = await lerCard(banco, numero);
      if (!card) throw erro(404, "Card não encontrado.");
      if (card.estado !== "travou") throw erro(409, SEM_DISCORDANCIA);
      const alvo = discordanciasAbertas(await eventos(banco, numero)).find((a) => a.achado === id);
      if (!alvo) throw erro(409, SEM_DISCORDANCIA);
      const despacho = randomUUID();
      const dono = await mudar(banco, numero, { despacho }, { despacho: card.despacho ?? undefined, de: ["travou"] });
      if (!dono) throw erro(409, SEM_DISCORDANCIA);
      const volta = card.volta ?? 0;
      const nota = texto.trim().replace(/\s+/g, " ");
      // O evento vem logo depois do mudar guardado: quem ler os eventos a partir daqui já vê o achado decidido.
      await evento(banco, numero, "decisao", { achado: id, decisao, texto: nota, local: alvo.local, descricao: alvo.texto, volta });
      anotarDecisao(pastaDeTrabalho(raiz, numero), `- ${id} (volta ${volta}): ${decisao === "manter" ? "mantido" : "descartado"}.${nota ? ` ${nota}` : ""}`);
      await publicarNoBrain(dono);
      // Relido depois do evento: com dois achados decididos ao mesmo tempo, quem gravou por último vê zero aberto, e só o
      // dono do despacho atual devolve o card.
      const lidos = await eventos(banco, numero);
      if (discordanciasAbertas(lidos).length || !(await aindaDono(numero, despacho))) return (await lerCard(banco, numero)) ?? dono;
      // A última: o Dev recebe cada decisão desta discordância, com o achado que ela fecha.
      const desta = decisoesDe(lidos.slice(lidos.findLastIndex((e) => e.tipo === "discordancia") + 1));
      const itens = desta.map((x) => `${x.achado} (${x.local} — ${x.descricao}): ${x.decisao === "manter" ? "mantido; corrija" : "descartado; não corrija"}.${x.texto ? ` ${x.texto}` : ""}`);
      await anotar(numero, "volta", { origem: "decisao", itens, contarProgresso: false });
      const c = await mudar(banco, numero, { estado: "na-fila", etapa: "dev", motivo: null, retomar: false }, { despacho });
      return c ?? (await lerCard(banco, numero));
    } finally { decidindo.delete(chave); }
  }

  // A volta do vigia (CI ou comentário) desde a última PR que travou pelo freio: o Retomar a leva de novo ao Dev.
  function voltaDoVigiaTravada(lidos) {
    const desde = lidos.findLastIndex((e) => e.tipo === "pr");
    const i = lidos.findLastIndex((e, k) => k > desde && e.tipo === "volta" && DO_VIGIA.includes(e.dados?.origem));
    return i >= 0 && lidos.slice(i).some((e) => e.tipo === "freio") ? lidos[i] : null;
  }

  // A PR é o que falta: o Dev fechou com a checagem verde, depois do último começo dele e da última volta, no último lote do spec, e
  // nada falta conferir no código que está na worktree; o card travou depois (ao abrir a PR). O Retomar tenta só a PR (C13).
  // Travado pelo freio depois de uma volta do vigia, não: o Dev precisa rodar com o que voltou.
  async function soFaltaAPR(card, lidos) {
    if (!EM_SEGUNDO_PLANO.includes(card.etapa) || voltaDoVigiaTravada(lidos)) return false;
    const comeco = lidos.findLastIndex((e) => e.tipo === "etapa" && e.dados?.etapa === "dev");
    if (comeco < 0) return false;
    const ini = Math.max(comeco, lidos.findLastIndex((e) => e.tipo === "volta"));
    if (!lidos.slice(ini + 1).some((e) => e.tipo === "checagem" && e.dados?.ok === true)) return false;
    // Sem spec: um ticket só. O último lote acaba no último ticket.
    const { tickets, fim } = loteDoCard(card);
    if (tickets.length > fim) return false;
    const f = await oQueConferir(card, lidos);
    return !f.semCommit && !faltaAlgo(f);
  }

  // [Retomar] de um card travado: os freios zeram. Etapa em segundo plano volta à fila (o tique a começa); com o dono, abre
  // na hora. Com discordância aberta, o dono decide os achados antes.
  // `mesmaSessao`: a troca de conta segue a conversa da etapa (trocarConta).
  async function retomar({ numero, texto = "", fala = null, anexos = [], mostrar = true, mesmaSessao = false }) {
    numero = numeroDoCard(numero);
    if (texto == null) texto = "";
    if (typeof texto !== "string" || (fala ?? texto).length > LIMITE_MENSAGEM) throw erro(400, "Texto inválido.");
    const card = await exigirEstado(numero, ["travou"], "Só um card travado pode ser retomado.");
    const lidos = await eventos(banco, numero);
    if (discordanciasAbertas(lidos).length) throw erro(409, "Decida os achados primeiro.");
    const etapa = card.etapa && card.etapa !== "aprovacao" ? card.etapa : "grill";
    const comDono = !EM_SEGUNDO_PLANO.includes(etapa);
    if (comDono) conferirVaga(numero, true, freiosDe(card.agente));
    semLogin.delete(contaDe(card)); // ele acabou de entrar de novo, ou a etapa falha e a espera recomeça
    const pr = !comDono && (await soFaltaAPR(card, lidos));
    const despacho = randomUUID();
    const campos = comDono || pr
      ? { ...ZERADOS, despacho, ...(pr && { estado: "fazendo", motivo: null }) }
      // Parado pelo dono no meio da etapa: volta na mesma sessão (o `retomar` que o parar guardou). Travado, começa de novo.
      : { ...ZERADOS, despacho, estado: "na-fila", etapa, motivo: null, retomar: mesmaSessao ? Boolean(card.sessao) : card.motivo === PARADO_PELO_DONO && card.retomar === true, retomarEm: null };
    const c = await mudar(banco, numero, campos, { despacho: card.despacho ?? undefined, de: ["travou"] });
    if (!c) throw erro(409, MUDOU);
    // A volta do vigia que a checagem verde já dava por atendida (o Dev não mudou nada): vai de novo, para o Dev recebê-la.
    const doVigia = !pr && etapa === "dev" ? voltaDoVigiaTravada(lidos) : null;
    if (doVigia && !ultimoRetorno(lidos)) await anotar(numero, "volta", doVigia.dados);
    if (texto.trim()) {
      await receber(numero, { id: randomUUID(), texto: texto.trim() });
      if (mostrar) await naConversa(c, "user", (fala ?? texto).trim(), anexos);
    }
    await anotar(numero, "retomado", { etapa, ...(pr && { pr: true }) });
    if (pr) {
      // A PR que lança (corpo, leitura, gh) não deixa o card em fazendo sem rodada: trava com o motivo.
      try { return (await abrirPR(c, despacho)) ?? (await lerCard(banco, numero)); }
      catch (e) { return (await travar(numero, `Não consegui abrir a PR: ${e?.message ?? e}`, despacho)) ?? (await lerCard(banco, numero)); }
    }
    if (!comDono) return c;
    // Logo depois do Parar o processo cortado ainda fecha (alguns segundos): a mensagem espera por ele em vez de voltar com erro.
    for (let i = 0; i < 150 && fechando(numero); i++) await new Promise((ok) => setTimeout(ok, 100));
    return (await iniciar(c, etapa, { retomar: true, dono: despacho })) ?? (await lerCard(banco, numero));
  }

  // [Atender] e [Ignorar] de um comentário de terceiro que o vigia gravou. Dois cliques ao mesmo tempo: o segundo leva 409 aqui;
  // depois, o evento gravado responde pelo 409.
  async function decidirComentario(numero, id, decidir) {
    numero = numeroDoCard(numero);
    if (typeof id !== "string" || !id || id.length > 200) throw erro(400, "Comentário inválido.");
    const chave = `${numero}:comentario:${id}`;
    if (decidindo.has(chave)) throw erro(409, JA_DECIDIDO);
    decidindo.add(chave);
    try {
      const card = await lerCard(banco, numero);
      if (!card) throw erro(404, "Card não encontrado.");
      const lidos = await eventos(banco, numero);
      if (lidos.some((e) => COMENTARIOS_DECIDIDOS.includes(e.tipo) && e.dados?.id === id)) throw erro(409, JA_DECIDIDO);
      const comentario = lidos.find((e) => e.tipo === "comentario-terceiro" && e.dados?.id === id)?.dados;
      if (!comentario) throw erro(404, "Este card não tem esse comentário.");
      return await decidir(card, comentario);
    } finally { decidindo.delete(chave); }
  }

  // Só com a PR pronta (decisão do dono): o card volta ao Dev com o comentário. Em outro estado, ou se o card saiu de
  // pr-pronta no meio, 409 sem gravar nada: o comentário segue pendente até a PR ficar pronta de novo. Nunca vai como
  // mensagem a uma etapa viva (o QA e o Review não mudam código).
  function atenderComentario({ numero, id } = {}) {
    return decidirComentario(numero, id, async (card, c) => {
      if (card.estado !== "pr-pronta") throw erro(409, SEM_PR_PRONTA);
      const item = `${c.autor}${c.local ? ` em ${c.local}` : ""}: ${textoDoComentario(c)} (${c.url})`;
      const v = await devolver(card, "comentario", [item], `comentário de ${c.autor} que você mandou atender`, naPR(card), assinaturaDaEtapa("comentario", [id]));
      if (!v) throw erro(409, SEM_PR_PRONTA);
      await evento(banco, card.numero, "comentario-atendido", { id });
      return v;
    });
  }

  function ignorarComentario({ numero, id } = {}) {
    return decidirComentario(numero, id, async (card) => {
      await evento(banco, card.numero, "comentario-ignorado", { id });
      return card;
    });
  }

  // Os comentários de terceiros que esperam o Atender ou o Ignorar.
  async function comentariosPendentes(numero) {
    return comentariosAbertos(await eventos(banco, numeroDoCard(numero))).map(dadosDoComentario);
  }

  // Espera as rodadas e expirações em segundo plano (testes e desligamento).
  async function ocioso() { while (emVoo.size) await Promise.allSettled([...emVoo]); }

  const vivo = (numero) => vivas.has(Number(numero));
  // Algum `claude` da esteira em segundo plano (rodada sem o dono, ou processo de card ainda fechando): o executor das rotinas
  // por evento (ops/rotinas/executor-claude.mjs) espera, para não ter dois `claude` longos ao mesmo tempo (OOM de 7 dez).
  const segundoPlanoVivo = () => [...vivas.values()].some((v) => !v.comDono) || [...rodando.keys()].some((n) => !vivas.has(n));
  const fase = (numero) => fases.get(Number(numero)) ?? null;
  // O servidor trabalha no card sem processo que leia mensagem: a fase dele (commit, testes, PR, main) ou o fim de uma rodada cujo
  // `claude` já fechou (o concluir ainda roda).
  function noServidor(numero) {
    if (fase(numero)) return true;
    const e = quemOuve(vivas.get(Number(numero)));
    return Boolean(e && !e.reserva && !e.encerrada && e.rodou && !e.controle);
  }
  const noServidorOuAbrindo = (numero) => noServidor(numero) || Boolean(vivas.get(Number(numero))?.reserva) || Boolean(respostasVivas.get(Number(numero))?.size);
  // O card tem o que parar agora: a etapa ou a fase do servidor, a etapa que abre ou espera na fila, ou um turno só de resposta.
  // A tela mostra o Parar por isto quando nenhum `claude` do card está na lista de andamento (a fase do servidor, a fila).
  const podeParar = (numero, card = null) => {
    const n = Number(numero);
    return Boolean(fase(n) || vivas.has(n) || respostasVivas.get(n)?.size || (card && ESTADOS_QUE_PARAM.includes(card.estado)));
  };
  // O painel liga a fila na hora depois do recuperar (site/servidor/esteira.mjs, ligarDespachante); `pode` diz se ele pode
  // despachar agora (módulo ligado, Acesso completo). null desliga: só o relógio despacha.
  const naHora = (pode) => { podeNaHora = typeof pode === "function" ? pode : null; if (podeNaHora) despertar(); };
  const perguntaAberta = (numero) => [...(perguntas.get(Number(numero))?.keys() ?? [])];

  return {
    criarCard, iniciar, concluir, responder, mensagem, passarNaFrente, reordenar, parar, aprovar, pedirMudanca, cancelar, decidirAchado, retomar, tique, vigiarFechadas, vigiarPRs, recuperar,
    mandarNaMain, arrumarSobras, conferido, trocarNivel, trocarEsforco, trocarConta, atenderComentario, ignorarComentario, comentariosPendentes, ocioso, vivo, segundoPlanoVivo, fase, podeParar, perguntaAberta, naHora, arquivosMudados,
  };
}
