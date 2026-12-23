// O que o dono aprova: tudo o que o Dev recebe, num lugar só. O popup mostra este objeto, a versão é a marca dele inteiro e o sim vale para ela.
// Um texto novo no pedido do Dev ou das etapas seguintes entra em ONDE_FICA: ou o popup já o mostra (e ele entra aqui), ou nasce depois do sim, ou é
// frase do servidor. O teste (plano-do-dono.test.mjs) quebra quando falta.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pastaEsteira } from "../comum/caminhos.mjs";
import { falasDoDono, pendentes, textoDaVolta, ultimoRetorno } from "./etapas.mjs";
import { instrucoesDoProjeto } from "./pasta.mjs";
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
  conflitos: depois("os arquivos em conflito com a branch padrão"), testes: depois("os arquivos de teste que a checagem roda"), naoRodou: depois("o que a checagem não rodou aqui"),
  designAnterior: servidor("o caminho da tela de antes, só na etapa do Designer"), situacao: servidor("a PR e o deploy"), estado: servidor("a entrega e o contexto"), padrao: servidor("a branch padrão do repo"),
  etapa: servidor("a etapa"), motivo: servidor("por que a sessão continua"), ate: servidor("a última entrega do lote"), cardInteiro: servidor("o Dev olha o card todo"),
  segurancaAParte: servidor("há Segurança"), codigoAParte: servidor("há Review"),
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

/** { titulo, pedido: { texto, de, rotina? }, arquivos, anexos, instrucoes, falas, voltas }. `lidos`: os eventos do card, todos. Só lê: não cria a pasta. */
export function planoDoDono({ raiz, card, lidos }) {
  return {
    titulo: card.titulo, pedido: { texto: card.pedido ?? "", ...origemDoPedido(card, lidos) }, ...lerPlano(join(pastaEsteira(raiz), String(card.numero))),
    instrucoes: ler(instrucoesDoProjeto(raiz, card.projeto)), falas: oQueODonoDisse(lidos), voltas: textoDaVolta(ultimoRetorno(lidos)),
  };
}

/** A versão que o popup mostrou por último a esta pessoa, se ainda é a de agora; senão null. */
export function versaoVista({ raiz, card, lidos, pessoa = card.pessoa }) {
  const versao = lidos.findLast((e) => e.tipo === "plano-visto" && e.dados?.pessoa === pessoa)?.dados.versao;
  return versao && versao === versaoDoPlano(planoDoDono({ raiz, card, lidos })) ? versao : null;
}
export const ABRA_O_PLANO = (numero) => `Abra o plano da tarefa #${numero} para ler e aprovar.`;
