// Qual motor responde a conversa de um agente do dono: a entrada no gateway, a rota e o modelo com o esforço.
// O navegador não escolhe modelo nem esforço quando manda `agente`: vale o que está no registro do agente.
import { lerAgentes, idDaEntrada, idValido, REVY } from '../../ops/agente/agentes.mjs';
import { PADRAO_CONVERSA, CLAUDE_CODE, CLAUDE_CODE_DEEPSEEK } from '../../ops/agente/modelo.mjs';
import { erro } from '../../ops/comum/util.mjs';

const MOTORES = {
  openclaw: { rota: 'gateway', escolha: { modelo: PADRAO_CONVERSA.modelo, esforco: PADRAO_CONVERSA.esforco } },
  'claude-code': { rota: 'claude-code', escolha: { modelo: CLAUDE_CODE_DEEPSEEK.ref, esforco: 'high' } },
  claude: { rota: 'claude-code', escolha: { modelo: CLAUDE_CODE.ref, esforco: 'high' } },
};

export function motorDoAgente(raiz, dono, agenteId) {
  const agentes = lerAgentes(raiz);
  if (!idValido(agenteId) || !Object.hasOwn(agentes, agenteId)) throw erro(404, 'Esse agente não existe mais.');
  const agente = agentes[agenteId];
  const motor = MOTORES[agente.modelo] ?? MOTORES.openclaw;
  return { agente: agenteId, entrada: idDaEntrada(dono, agenteId), rota: motor.rota, escolha: { ...motor.escolha } };
}

// A Revy é o agente nulo no banco: 'revy' e null são o mesmo.
export const mesmoAgente = (gravado, pedido) => (gravado ?? REVY) === (pedido ?? REVY);
