// O que o chat conta quando o dono pergunta de uma tarefa: há quanto tempo ela está onde está, quanto cada etapa trabalhou, quem a devolveu
// e por quê. Os tempos vão já calculados, porque quem lê é o modelo. Funções puras sobre o card e o diário de eventos.
import { cardDaEspera } from "./lugar.mjs";
import { emAndamento } from "./progresso.mjs";

// Na língua do dono: o modelo copia estas palavras para a resposta.
export const TEXTOS = Object.freeze({
  pt: {
    etapas: { grill: "entender o pedido (PM)", produto: "plano (PM)", design: "tela (Designer)", aprovacao: "aprovação do plano (dono)", dev: "código (Dev)", review: "revisão (Reviewer)", seguranca: "segurança (Segurança)", qa: "testes (QA)", pr: "PR (Dev)" },
    origens: { qa: "o QA", review: "a revisão", seguranca: "a Segurança", checagem: "os testes automáticos", ci: "os testes do GitHub", comentario: "um comentário na PR", conflito: "um conflito com a main", decisao: "a decisão do dono", dono: "o dono", equipe: "a equipe" },
    situacoes: { "spec-para-aprovar": "esperando o dono aprovar o plano", "pr-pronta": "PR pronta, esperando o dono", conferir: "no ar, esperando o dono conferir", feito: "terminada", cancelado: "cancelada" },
    niveis: { rapida: "rápida", normal: "normal", cuidadosa: "cuidadosa" },
    pergunta: "esperando a resposta do dono", pausada: "pausada pelo dono", travada: "travada, esperando o dono", rodando: "rodando agora", vaga: "na fila, esperando vaga",
    outra: (n) => `na fila: espera a tarefa #${n}, que mexe nos mesmos arquivos`, limite: (t) => `na fila: espera o limite de uso, que volta em ${t}`, vez: (n) => `${n}ª vez nesta etapa`, instante: "menos de 1 min", e: "e",
  },
  en: {
    etapas: { grill: "understanding the request (PM)", produto: "plan (PM)", design: "screen (Designer)", aprovacao: "plan approval (owner)", dev: "code (Dev)", review: "review (Reviewer)", seguranca: "security (Security)", qa: "tests (QA)", pr: "PR (Dev)" },
    origens: { qa: "QA", review: "the review", seguranca: "Security", checagem: "the automatic tests", ci: "the GitHub tests", comentario: "a comment on the PR", conflito: "a conflict with main", decisao: "the owner's decision", dono: "the owner", equipe: "the team" },
    situacoes: { "spec-para-aprovar": "waiting for the owner to approve the plan", "pr-pronta": "PR ready, waiting for the owner", conferir: "live, waiting for the owner to check it", feito: "done", cancelado: "canceled" },
    niveis: { rapida: "quick", normal: "normal", cuidadosa: "careful" },
    pergunta: "waiting for the owner's answer", pausada: "paused by the owner", travada: "stuck, waiting for the owner", rodando: "running now", vaga: "in the queue, waiting for a free slot",
    outra: (n) => `in the queue: waiting for task #${n}, which changes the same files`, limite: (t) => `in the queue: waiting for the usage limit, back in ${t}`, vez: (n) => `time number ${n} in this stage`, instante: "less than 1 min", e: "and",
  },
});
const MAX_VOLTAS = 5, MAX_ITENS = 5, MAX_ITEM = 300;
const ms = (v) => { const t = new Date(v ?? NaN).getTime(); return Number.isFinite(t) ? t : null; };

/** "12 min", "1 h 20 min", "2 d 3 h"; '' sem medida. */
export function duracao(valor, idioma = "pt") {
  if (!Number.isFinite(valor) || valor < 0) return "";
  const m = Math.round(valor / 60_000);
  if (m < 1) return (TEXTOS[idioma] ?? TEXTOS.pt).instante;
  if (m < 60) return `${m} min`;
  const [a, b, x, y] = m < 1440 ? [Math.floor(m / 60), m % 60, "h", "min"] : [Math.floor(m / 1440), Math.floor((m % 1440) / 60), "d", "h"];
  return `${a} ${x}${b ? ` ${b} ${y}` : ""}`;
}
const cortar = (t) => { const s = String(t ?? "").trim(); return s.length > MAX_ITEM ? `${s.slice(0, MAX_ITEM)}…` : s; };

/**
 * `etapas`: as da tela, com o `ms` que os processos de cada uma levaram (etapasDoCard). `pergunta`: há dúvida aberta. `parado`: o dono a pausou.
 * `modo`: { nivel, motivo } (modoDoCard). `limpar`: tira segredo do texto que veio de fora.
 */
export function relatoDoCard({ card, eventos = [], etapas = [], pergunta = false, parado = false, modo = null, limpar = (t) => t, idioma = "pt", agora = Date.now() }) {
  const T = TEXTOS[idioma] ?? TEXTOS.pt, tempo = (v) => duracao(v, idioma), nome = (etapa) => T.etapas[etapa] ?? etapa;
  const ha = (quando) => { const t = ms(quando); return t === null ? null : tempo(agora - t); };
  const rodando = ["grill", "fazendo"].includes(card.estado) && !pergunta;
  const abertas = rodando ? emAndamento(card, eventos) : [], atuais = abertas.length ? abertas : [card.etapa ?? "grill"];
  const comecos = (etapa) => eventos.filter((e) => e.tipo === "etapa" && e.dados?.etapa === etapa && e.dados.nova !== false);
  // Na fila, parada ou com o dono: desde o último fato do diário que não é aviso nem conta de tokens. Rodando: desde o começo desta rodada.
  const mudou = eventos.findLast((e) => !["andamento", "gasto", "aviso", "mensagem", "respondida"].includes(e.tipo))?.quando ?? card.atualizado ?? card.criado;
  const outro = card.estado === "na-fila" ? cardDaEspera(card.motivo) : null, volta = ms(card.retomarEm);
  const situacao = pergunta ? T.pergunta : card.estado === "travou" ? (parado ? T.pausada : T.travada) : T.situacoes[card.estado]
    ?? (card.estado !== "na-fila" ? T.rodando : outro ? T.outra(outro) : volta > agora ? T.limite(tempo(volta - agora)) : T.vaga);
  const desde = rodando ? atuais.map((e) => comecos(e).at(-1)?.quando).filter(Boolean).sort((a, b) => ms(a) - ms(b))[0] ?? card.criado : mudou;
  const voltas = eventos.filter((e) => e.tipo === "volta");
  return {
    situacao, ha: ha(desde), etapa_atual: atuais.map(nome).join(` ${T.e} `), ...(rodando && atuais.some((e) => comecos(e).length > 1) && { vez: T.vez(Math.max(...atuais.map((e) => comecos(e).length))) }),
    criada_ha: ha(card.criado),
    trabalho_por_etapa: etapas.filter((e) => e.ms > 0).map((e) => `${nome(e.etapa)}: ${tempo(e.ms)}`),
    devolvida: voltas.length ? { vezes: voltas.length, ultimas: voltas.slice(-MAX_VOLTAS).map((e) => ({ por: T.origens[e.dados?.conferentes?.join() === "seguranca" ? "seguranca" : e.dados?.origem] ?? T.origens.equipe, ha: ha(e.quando), motivos: (e.dados?.itens ?? []).slice(0, MAX_ITENS).map((i) => cortar(limpar(typeof i === "string" ? i : i?.texto ?? JSON.stringify(i)))) })) } : null,
    modo: modo && { nivel: T.niveis[modo.nivel] ?? modo.nivel, motivo: modo.motivo ?? null },
  };
}
