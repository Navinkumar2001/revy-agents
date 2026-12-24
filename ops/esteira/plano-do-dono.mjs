// O que o dono aprova: tudo o que o Dev recebe, num lugar só. O popup mostra este objeto, a versão é a marca dele inteiro e o sim vale para ela.
// Um texto novo no pedido do Dev ou das etapas seguintes entra em ONDE_FICA: ou o popup já o mostra (e ele entra aqui), ou nasce depois do sim, ou é
// frase do servidor. O teste (plano-do-dono.test.mjs) quebra quando falta.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { idiomaDaPessoa } from "../agente/idioma.mjs";
import { pastaEsteira } from "../comum/caminhos.mjs";
import { soVisivel } from "../comum/invisivel.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { nasceuNoChat } from "./cards.mjs";
import { CONFERENCIAS, falasDoDono, pendentes, textoDaVolta, ultimoRetorno } from "./etapas.mjs";
import { instrucoesDoProjeto, pastaDeTrabalho } from "./pasta.mjs";
import { lerPlano, versaoDoPlano } from "./plano.mjs";

// Os campos de pedidoDaEtapa e pedidoDeContinuacao (etapas.mjs), e os do card que eles leem. `plano`: a parte daqui em que o dono o lê.
const noPlano = (parte) => ({ plano: parte }), depois = (porque) => ({ depois: porque }), servidor = (porque) => ({ servidor: porque });
export const ONDE_FICA = Object.freeze({
  "card.titulo": noPlano("titulo"), "card.pedido": noPlano("pedido"),
  pasta: noPlano("arquivos"), anexos: noPlano("anexos"), instrucoes: noPlano("instrucoes"),
  mensagens: noPlano("falas"), falasDoDono: noPlano("falas"), retorno: noPlano("voltas"), falha: noPlano("voltas"),
  ticket: noPlano("arquivos"), tickets: noPlano("arquivos"),
  comandos: noPlano("instrucoes"), // o preparo: a linha dele nas instruções do projeto, ou o comando que o servidor achou no repo
  anterior: depois("o relatório da conferência de antes"), descartados: depois("os achados que o dono descartou"), diff: depois("o que o Dev mudou"),
  conflitos: depois("os arquivos em conflito com a branch padrão"), testes: depois("os arquivos de teste que a checagem roda"), naoRodou: depois("o que a checagem não rodou aqui"), passaram: depois("os testes que a checagem já passou neste commit"),
  designAnterior: servidor("o caminho da tela de antes, só na etapa do Designer"), situacao: servidor("a PR e o deploy"), estado: servidor("a entrega e o contexto"), padrao: servidor("a branch padrão do repo"),
  idioma: servidor("a língua em que o dono lê"), etapa: servidor("a etapa"), motivo: servidor("por que a sessão continua"), ate: servidor("a última entrega do lote"), cardInteiro: servidor("o Dev olha o card todo"),
  segurancaAParte: servidor("há Segurança"), codigoAParte: servidor("há Review"), ligadas: servidor("as etapas ligadas do agente"), abrirApp: servidor("o dono pediu, no botão, que a app abra num clique"),
  "card.nivel": servidor("o modo"), "card.tela": servidor("tem tela"), "card.tamanho": servidor("o tamanho"), "card.tipo": servidor("o tipo"), "card.subcard": servidor("a entrega da vez"),
  "card.exigePlano": servidor("nasceu no chat"), "card.origem": servidor("nasceu no chat"),
});

// De quem é o pedido, do evento que o card do chat grava ao nascer. Sem ele, foi escrito na tela.
function origemDoPedido(card, lidos) {
  const m = lidos.find((e) => e.tipo === "origem")?.dados;
  if (m?.rotina != null) return { de: "rotina", rotina: typeof m.nomeDaRotina === "string" ? m.nomeDaRotina : null };
  return { de: m?.conversa || card.origem ? "chat" : m || card.exigePlano != null ? "telegram" : "tela" };
}

// O que o dono disse na tarefa e o Dev lê: as falas depois do plano, as que esperam resposta e as da última etapa.
function oQueODonoDisse(lidos) {
  const etapa = lidos.findLastIndex((e) => e.tipo === "etapa"), esperam = new Set(pendentes(lidos).map((m) => m.id));
  const falas = falasDoDono(lidos), semData = new Set(falas.map((f) => f.replace(/^\[[^\]]*\] /, "")));
  const outras = lidos.filter((e, i) => e.tipo === "mensagem" && typeof e.dados?.texto === "string" && (i > etapa || esperam.has(e.dados.id))).map((e) => e.dados.texto.trim());
  return [...new Set(outras.filter((x) => x && !semData.has(x))), ...falas];
}

const ler = (arquivo) => { try { return arquivo ? readFileSync(arquivo, "utf8") : null; } catch { return null; } };

// No card do chat, o que a tela não desenha sai dos dois lados: daqui e do que a etapa recebe (textoDaEtapa e instrucoesDaEtapa). Os arquivos do
// plano já foram limpos quando a etapa os fechou (limparPlano).
const comoSeLe = (card) => (nasceuNoChat(card) ? (x) => (typeof x === "string" ? soVisivel(x) : x) : (x) => x);
export const textoDaEtapa = (card, texto) => comoSeLe(card)(texto);

/** { titulo, pedido: { texto, de, rotina? }, arquivos, anexos, instrucoes, falas, voltas }. `lidos`: os eventos do card, todos. Só lê: não cria a pasta. */
export function planoDoDono({ raiz, card, lidos }) {
  const lido = comoSeLe(card);
  return {
    titulo: lido(card.titulo), pedido: { texto: lido(card.pedido ?? ""), ...origemDoPedido(card, lidos) }, ...lerPlano(join(pastaEsteira(raiz), String(card.numero))),
    instrucoes: lido(ler(instrucoesDoProjeto(raiz, card.projeto))), falas: oQueODonoDisse(lidos).map(lido), voltas: lido(textoDaVolta(ultimoRetorno(lidos), idiomaDaPessoa(raiz, card.pessoa))),
  };
}

// As instruções do projeto podem mudar depois do sim, e a tarefa do chat vale pelo que o dono leu: o Aprovar guarda o texto delas no evento
// `aprovado`, e o Dev, quem confere e a checagem leem uma cópia na pasta do card. Ela é refeita do evento a cada leitura: a etapa que mexer
// nela não muda o que a seguinte recebe. O card que não nasceu no chat, o do modo rápido (sem plano) e as etapas do plano leem as do projeto.
const COPIA = "instrucoes-aprovadas.md";
export function instrucoesDaEtapa({ raiz, card, lidos, etapa }) {
  const aprovadas = nasceuNoChat(card) && card.exigePlano !== true && ["dev", ...CONFERENCIAS].includes(etapa) ? lidos.findLast((e) => e.tipo === "aprovado")?.dados?.instrucoes : undefined;
  if (aprovadas === undefined) return instrucoesDoProjeto(raiz, card.projeto);
  if (aprovadas === null) return null;
  const arquivo = join(pastaDeTrabalho(raiz, card.numero), COPIA);
  if (ler(arquivo) !== aprovadas) gravarAtomico(arquivo, aprovadas);
  return arquivo;
}

/** A versão que o popup mostrou por último a esta pessoa, se ainda é a de agora; senão null. `pessoa`: quem fala, que pode não ser a dona do card. */
export function versaoVista({ raiz, card, lidos, pessoa }) {
  const versao = pessoa && lidos.findLast((e) => e.tipo === "plano-visto" && e.dados?.pessoa === pessoa)?.dados.versao;
  return versao && versao === versaoDoPlano(planoDoDono({ raiz, card, lidos })) ? versao : null;
}
export const PLANO_MUDOU = "O plano mudou depois que você abriu. Leia de novo antes de aprovar.";
export const ABRA_O_PLANO = (numero) => `Abra o plano da tarefa #${numero} para ler e aprovar.`;
