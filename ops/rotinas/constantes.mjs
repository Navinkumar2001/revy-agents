// Valores fixos das rotinas por evento, num lugar só.
import { VALIDADE_ESCOLHA_MS } from "../aprovacao/escolha-do-sim.mjs";
import { fuso } from "../comum/fuso.mjs";
export { GUARDA_MS as VALIDADE_REVIEW_MS } from "../aprovacao/aprovacao.mjs";

export const CONSULTA_MS = 15 * 60_000; // intervalo entre consultas de uma rotina (pedido do dono, 16 dez: 15 min)
// A fonte só é consultada em dia útil, das 8h às 19h da casa (pedido do dono, 16 dez): de noite e no fim de semana
// nada entra na fila. O "manda" e o envio do que já está pronto não dependem disso.
export const HORARIO_COMERCIAL = Object.freeze({ dias: [1, 2, 3, 4, 5], de: 8, ate: 19 });
export function dentroDoHorarioComercial(agora, h = HORARIO_COMERCIAL) {
  const partes = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: h.fuso ?? fuso(), weekday: "short", hour: "numeric", hourCycle: "h23" })
    .formatToParts(new Date(agora)).map((p) => [p.type, p.value]));
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(partes.weekday);
  const hora = Number(partes.hour);
  return h.dias.includes(dia) && hora >= h.de && hora < h.ate;
}
export const MAX_NOVOS_POR_LEITURA = 20; // itens novos que entram na fila por consulta; o resto entra na seguinte
export const FALHAS_PARA_AVISO = 3;
export const LEITURA_MS = 60_000; // teto de uma leitura de fonte
export const ORCAMENTO_EVENTOS_MS = 45_000; // teto da consulta de todas as rotinas numa rodada do timer
export const ORCAMENTO_AGENTE_MS = 90_000; // teto do executor agente por rodada (soma ao dos crons no timer oneshot)
export const MAX_TENTATIVAS = 3;
export const TRAVADO_MS = 35 * 60_000; // item agente rodando há mais que isso volta à fila (processo morto); acima do teto de 30 min da rotina
export const ESPERA_ESTEIRA_AVISO_MS = 60 * 60_000;
export const VALIDADE_ATRASADOS_MS = 24 * 3600_000;
// O pedido do review vale o mesmo que o registro guarda: um lugar só.
// (Reexportado de GUARDA_MS no topo.)
// A escolha do "qual?" vem do módulo comum (escolha-do-sim.mjs): um lugar só.
export const ESCOLHA_MS = VALIDADE_ESCOLHA_MS;
// "sim"/"não" solto só decide o review até este tempo depois do aviso dele ao dono (avisadoAoDono); "manda" depois disso pede confirmação.
// O event do envio do review é do dono (palavra no Telegram ou botão do painel), nunca do texto de terceiro. Lista fechada;
// qualquer outro valor vira COMMENT. É o único lugar que a define: aprovação, painel e envio ao GitHub importam daqui.
export const EVENTOS_DO_REVIEW = Object.freeze(["COMMENT", "APPROVE", "REQUEST_CHANGES"]);
export const eventoDoReview = (v) => (typeof v === "string" && EVENTOS_DO_REVIEW.includes(v) ? v : "COMMENT");
export const REVIEW_EM_PAUTA_MS = 30 * 60_000;
export const TEMPO_MAX_CLAUDE_MS = 30 * 60_000;
// O review espera o CI da cabeça da PR: com check ainda rodando, o item volta à fila e tenta de novo em ESPERA_CI_MS.
// Passado ESPERA_CI_MAX_MS desde que o item chegou, revisa assim mesmo e o review diz que o CI não tinha terminado.
export const ESPERA_CI_MS = 5 * 60_000;
export const ESPERA_CI_MAX_MS = 60 * 60_000;
export const MAX_DIFF_BYTES = 300_000;
export const MAX_ARQUIVOS_CABECA = 30;
export const MAX_ARQUIVO_BYTES = 100_000;
export const MAX_COMENTARIOS_NO_AVISO = 20;
export const MAX_TEXTO_COMENTARIO = 300;
export const MAX_CABECA_BYTES = 1_000_000; // soma dos arquivos da cabeça da PR gravados para o review (pr.diff à parte)
export const MAX_TEXTO_AO_DONO = 3500; // uma mensagem do executor das rotinas ao dono (Telegram corta em 4096)
