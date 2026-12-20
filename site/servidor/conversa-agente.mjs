// A conversa de um agente do dono: a entrada dele no gateway. O modelo e o esforço não são do agente: valem os da
// conversa, escolhidos no seletor do chat como na Revy (o servidor recebe o que o navegador manda).
import { lerAgentes, tipoDoAgente, idDaEntrada, idValido, REVY } from '../../ops/agente/agentes.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { erro } from '../../ops/comum/util.mjs';

export function motorDoAgente(raiz, dono, agenteId) {
  const agentes = lerAgentes(raiz);
  if (!idValido(agenteId) || !Object.hasOwn(agentes, agenteId)) throw erro(404, 'Esse agente não existe mais.');
  // Agente com esteira (o Desenvolvedor) ou de Prospecção só roda no Claude Code: o servidor recusa o gateway para ele.
  // Prospecção só com o módulo ligado: desligado, o agente é comum aqui também, como na tela (estadoAgentes).
  const lido = tipoDoAgente(agentes[agenteId]), tipo = lido === 'prospeccao' && !moduloLigado('prospeccao', raiz) ? 'comum' : lido;
  return { agente: agenteId, entrada: idDaEntrada(dono, agenteId), ...(tipo !== 'comum' && { soClaudeCode: true }), ...(tipo === 'prospeccao' && { tipo }) };
}

// A Revy é o agente nulo no banco: 'revy' e null são o mesmo.
export const mesmoAgente = (gravado, pedido) => (gravado ?? REVY) === (pedido ?? REVY);

// Push de resposta pronta, igual para todo agente e para os dois motores: o nome do agente da conversa ("Revy respondeu").
// Sem agente é a Revy, com o nome do registro. Agente que sumiu ou registro ilegível: "O agente". O texto da resposta nunca vai
// na notificação (tela bloqueada).
export function avisoDeResposta(raiz, agenteId, conversa) {
  let nome = null;
  try { const a = lerAgentes(raiz)[agenteId ?? REVY]; nome = typeof a?.nome === 'string' && a.nome.trim() ? a.nome.trim() : null; } catch { /* registro ilegível */ }
  return { titulo: 'Resposta pronta', corpo: `${nome ?? 'O agente'} respondeu. Toque para ler.`, url: `/conversa?abrir=${encodeURIComponent(conversa)}`, tag: `resposta-${conversa}` };
}
