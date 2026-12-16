// O que o card do Quadro diz do lead: uma frase só, a primeira que servir, nesta ordem. A etapa ("na fila", "abordada"...)
// é o último recurso. Função pura: quem chama traz os envios abertos, as pendências abertas e a última mensagem do lead.
import { ROTULO_DA_ETAPA, devidoLembrete, motivoSemFollowUp } from "./etapas.mjs";

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * @param lead o lead (`canal`, `etapa`, `assumida`, `aguardandoDono`, `motivoPerda`, datas)
 * @param ctx `envios`: `[{ tipo, estado }]` do lead; `pendencias`: `[{ tipo }]` abertas do lead; `mensagens`: `[{ deMim }]`
 *   (só a última conta); `agora`: Date; `dias`: `PROSPECCAO.dias`
 */
export function estadoFino(lead, { envios = [], pendencias = [], mensagens = [], agora = new Date(), dias = {} } = {}) {
  if (lead.etapa === "perdido") return lead.motivoPerda === "pediu para parar" ? "Pediu para parar" : "Perdido";
  if (lead.assumida) return "Você assumiu";
  if (lead.aguardandoDono || pendencias.some((p) => p.tipo !== "envio")) return "Esperando você";
  if (mensagens.length && mensagens[mensagens.length - 1].deMim === false) return "Cliente respondeu";
  if (envios.some((e) => e.estado === "ensaio")) return "Ensaio: pronta para enviar";
  if (envios.some((e) => e.estado === "na-fila" || e.estado === "enviando")) return "Na fila de envio";
  const opcoes = { canal: lead.canal, dias: dias.lembrete ?? 1 };
  if (devidoLembrete(lead, agora, opcoes)) return "Lembrete hoje";
  if (devidoLembrete(lead, new Date(agora.getTime() + DIA_MS), opcoes)) return "Lembrete amanhã";
  if (motivoSemFollowUp(lead, agora) === "cedo") return "Follow-up amanhã";
  return ROTULO_DA_ETAPA[lead.etapa];
}
