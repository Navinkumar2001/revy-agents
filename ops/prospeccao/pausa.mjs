// Pausar e retomar a prospecção de um agente por fora do chat do agente: a rotina de horário da Revy chama isto pelas tools
// prospeccao_pausar e prospeccao_retomar. Efeito local (uma linha de prospeccao_controle), sem "sim". Pausado = nenhuma abertura
// nem lembrete sai; respostas a quem já conversa continuam (quem segura é o despacho).
import { lerAgentes, tipoDoAgente } from "../agente/agentes.mjs";
import { erro } from "../comum/util.mjs";
import { mudarControle } from "./controle.mjs";

/** `agente` é o id de um agente de prospecção. Devolve `{ agente, pausado }`; id que não é de prospecção é 404. */
export async function pausarAgente({ banco, raiz, agente, pausado }) {
  const agentes = lerAgentes(raiz);
  if (typeof agente !== "string" || !Object.hasOwn(agentes, agente) || tipoDoAgente(agentes[agente]) !== "prospeccao") {
    throw erro(404, "Esse agente não existe ou não é de prospecção.");
  }
  await mudarControle(banco, agente, (c) => ({ ...c, pausado: pausado === true }));
  return { agente, pausado: pausado === true };
}
