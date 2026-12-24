// As tarefas de uma conversa do chat do Desenvolvedor e os avisos que voltam para ela, prontos para a tela. Nada disto acorda o modelo
// nem é escrito na conversa: sai do card e do diário de eventos dele, então um reinício não repete nem perde aviso.
// Um aviso por fato: a tarefa criada, a dúvida, o plano para aprovar, a PR pronta, a que o dono mandou para a main e o que travou. Devolvida pela revisão não é aviso:
// aparece só na etapa da tarefa. Funções puras.
import { emAndamento } from "./progresso.mjs";

// Quem faz cada etapa, como o dono vê a equipe.
export const PAPEIS = Object.freeze({
  pm: "PM", designer: "Designer", dev: "Dev", reviewer: "Reviewer", seguranca: "Segurança", qa: "QA",
});
const DA_ETAPA = { grill: "pm", produto: "pm", aprovacao: "pm", design: "designer", dev: "dev", pr: "dev", review: "reviewer", seguranca: "seguranca", qa: "qa" };
const papel = (etapa) => { const id = DA_ETAPA[etapa]; return id ? { id, nome: PAPEIS[id] } : null; };
const FORA = ["feito", "cancelado", "pr-pronta", "conferir"];

// Quem está com a tarefa agora: um, ou dois com o Review e a Segurança juntos. Pronta ou encerrada, ninguém.
export function papeisDe(card, eventos = []) {
  if (FORA.includes(card.estado)) return [];
  const etapas = emAndamento(card, eventos).filter(Boolean);
  const lista = (etapas.length ? etapas : [card.etapa ?? "grill"]).map(papel).filter(Boolean);
  return lista.filter((p, i) => lista.findIndex((x) => x.id === p.id) === i);
}

// O que a tarefa espera do dono agora, ou null. `pergunta`: a aberta. `decidir`: há achado em discordância. `comentarios`: há comentário de terceiro.
export function acaoDe(card, { pergunta = null, parado = false, decidir = false, comentarios = false } = {}) {
  if (pergunta) return { tipo: "responder", pergunta };
  if (card.estado === "spec-para-aprovar") return { tipo: "aprovar" };
  if (card.estado === "travou") return { tipo: decidir ? "decidir" : "retomar", ...(parado && { parado: true }) };
  if (card.estado === "conferir") return { tipo: "conferir" };
  if (card.estado === "pr-pronta") return { tipo: comentarios ? "comentario" : "pr", ...(card.pr && { pr: card.pr }) };
  return null;
}

const DO_FATO = { "spec-para-aprovar": "plano", "pr-pronta": "pr-pronta", travou: "travou" };
const textoDasPerguntas = (e) => JSON.stringify((e.dados?.perguntas ?? []).map((p) => p?.question));

// Os avisos de um card, do mais velho ao mais novo. `aberto`: ainda espera o dono. `fechado`: quando ele respondeu a dúvida ou aprovou o
// plano. `id` não muda entre duas leituras: a tela não repete.
export function avisosDoCard(card, eventos, { pergunta = null, limpar = (t) => t } = {}) {
  const base = { numero: card.numero, titulo: card.titulo };
  const avisos = [{ ...base, id: `criada-${card.numero}`, tipo: "criada", quando: card.criado ?? null, aberto: false }];
  let etapa = null;
  const ultimoFato = eventos.findLast((e) => e.tipo === "fato");
  const respostas = new Map(eventos.filter((e) => e.tipo === "resposta").map((e) => [e.dados?.id, { ...e.dados, quando: e.quando }]));
  for (const e of eventos) {
    if (e.tipo === "etapa") etapa = e.dados?.etapa ?? etapa;
    if (e.tipo === "pergunta" && e.dados?.perguntas?.length) {
      // O painel reiniciou e o agente perguntou o mesmo de novo: é a mesma dúvida, com o id que recebe a resposta agora.
      const antes = avisos.findLast((a) => a.tipo === "duvida");
      const resposta = respostas.get(e.dados.id);
      const dela = { pergunta: { id: e.dados.id, perguntas: e.dados.perguntas }, aberto: pergunta?.id === e.dados.id, ...(resposta?.respostas && { respostas: resposta.respostas, fechado: resposta.quando }) };
      if (antes && !antes.respostas && antes.chave === textoDasPerguntas(e)) Object.assign(antes, dela);
      else avisos.push({ ...base, id: `duvida-${e.dados.id}`, tipo: "duvida", quando: e.quando, papel: papel(etapa ?? "grill"), chave: textoDasPerguntas(e), ...dela });
    }
    if (e.tipo === "aprovado") { const plano = avisos.findLast((a) => a.tipo === "plano"); if (plano) Object.assign(plano, { aprovado: true, fechado: e.quando }); }
    if (e.tipo === "main") avisos.push({ ...base, id: `main-${e.id}`, tipo: "na-main", quando: e.quando, aberto: false });
    const tipo = e.tipo === "fato" ? DO_FATO[e.dados?.estado] : null;
    if (tipo) {
      avisos.push({ ...base, id: `fato-${e.id}`, tipo, quando: e.quando, aberto: e === ultimoFato && card.estado === e.dados.estado,
        ...(tipo === "travou" && { papel: papel(etapa), motivo: limpar(e.dados.motivo ?? "") }), ...(tipo === "pr-pronta" && { pr: e.dados.pr ?? null }) });
    }
  }
  return avisos.map(({ chave: _, ...a }) => a);
}
