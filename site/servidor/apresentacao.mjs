// A primeira fala do agente novo: o pedido escondido que o servidor manda no lugar do dono (nunca aparece como mensagem dele).
import { idiomaDaPessoa } from '../../ops/agente/idioma.mjs';
import { lerAgentes, REVY } from '../../ops/agente/agentes.mjs';
import { FIM_DO_TURNO, FORMATO_DA_FALA } from '../../ops/agente/formato-da-fala.mjs';
import { estadoAgentes } from './agentes.mjs';
import { nomeDe } from './perfil.mjs';
import { executorDe } from '../../ops/rotinas/evento.mjs';
import { proporCron, pendentes, linhasDoEvento } from '../../ops/empresa/brain.mjs';
import { descreverHorario, lerCrons, validarHorario } from '../../ops/aprovacao/crons.mjs';
import { lerBlocos } from '../publico/blocos.mjs';
import { MARCA_DO_DONO, MARCA_DO_PAINEL, semFormatoDoPainel } from '../publico/formato-do-painel.mjs';

// O formato dos blocos só o painel entende (Telegram e WhatsApp mostrariam o JSON cru): vai só nas rotas do painel, junto da
// mensagem daquela vez, em conversa de agente. O que o painel grava como mensagem do dono continua sendo só o texto dele.
// semFormatoDoPainel desfaz: o que vira fala do dono (andamento, título, bolha) passa por ela.
export const comFormatoDoPainel = (texto) => `${MARCA_DO_PAINEL}\n${FORMATO_DA_FALA}\n\n${FIM_DO_TURNO}\n\n${MARCA_DO_DONO}\n${texto}`;
export { semFormatoDoPainel };

export function pedidoDeApresentacao(raiz, pessoa, id) {
  const a = lerAgentes(raiz)[id];
  const contas = (estadoAgentes(raiz, pessoa, id).agentes[0]?.contas ?? []).map((c) => c.apelido ? `${c.toolkit} (${c.apelido})` : c.toolkit);
  return [
    `[Painel: o dono ${nomeDe(raiz, pessoa)} acabou de criar você e abriu a primeira conversa. Ele ainda não escreveu nada: fale primeiro.]`,
    `Você é ${a.nome}.`,
    a.faz ? `O que você faz, nas palavras dele: ${a.faz}` : '',
    a.instrucoes ? `Instruções que ele deu:\n${a.instrucoes}` : '',
    contas.length ? `Contas conectadas a você: ${contas.join(', ')}.` : 'Você ainda não tem contas conectadas.',
    '',
    `Faça assim, em ${idiomaDaPessoa(raiz, pessoa) === 'en' ? 'inglês' : 'português'}, com tom natural e curto:
1. Cumprimente ${nomeDe(raiz, pessoa)} pelo nome e diga em uma ou duas frases o que você faz, pelo que ele escreveu.
2. Diga que quer acertar o formato logo de cara e faça UMA pergunta curta com opções (bloco opcoes). Se precisar, uma segunda pergunta depois que ele responder (por exemplo, o horário). No máximo duas perguntas.
3. Com as respostas, proponha UMA rotina com o bloco rotina e diga em uma frase o que ela faz e quando. Não crie nada além da proposta.`,
  ].filter((x) => x !== '').join('\n\n');
}

// ---- proposta de rotina escrita na fala ----

// A Revy é o agente sem `agente` na proposta e na rotina (validarAgenteDaRotina a grava assim).
const doMesmo = (c, agente) => (c.agente ?? REVY) === (agente ?? REVY);
const igual = (c, agente, r) => doMesmo(c, agente) && c.pedido === r.pedido && c.horario === r.horario;
// Texto que o agente leu (e-mail, página, mensagem de outra pessoa) pode induzir um bloco ```rotina: por isso há teto de propostas
// do agente esperando o dono, e a proposta nunca é criada sem o clique dele.
export const MAX_PROPOSTAS_ABERTAS = 2;

// A fala do agente trouxe blocos ```rotina: cada um vira proposta pendente na fila (o sino a mostra e a conversa também), ligada
// ao agente, até o teto. Nada é criado aqui: só o "Criar" do dono (a mesma aprovação do sino). Bloco ruim, horário inválido,
// proposta igual já pendente ou criada, ou teto cheio: não propõe. Nunca derruba a resposta.
export async function proporRotinaDaFala(raiz, pessoa, agente, fala, agora = Date.now()) {
  const { rotinas } = lerBlocos(fala);
  const ids = [];
  for (const rotina of rotinas) {
    try {
      const r = { ...rotina, horario: validarHorario(rotina.horario) };
      const abertas = (await pendentes(raiz)).filter((p) => p.tipo === 'cron' && p.pessoa === pessoa && doMesmo(p, agente));
      if (abertas.length >= MAX_PROPOSTAS_ABERTAS || abertas.some((p) => igual(p, agente, r)) || lerCrons(raiz).some((c) => c.pessoa === pessoa && igual(c, agente, r))) continue;
      ids.push((await proporCron(raiz, { pessoa, horario: r.horario, pedido: r.pedido, ...(r.nome && { nome: r.nome }), agente, agora })).id);
    } catch { /* proposta ruim: fica só o texto */ }
  }
  return ids;
}

// As rotinas deste agente para a conversa: as propostas ainda pendentes e as já criadas (a conversa casa pelo texto do bloco).
export async function rotinasDoAgente(raiz, pessoa, agente) {
  const doAgente = (c) => c.pessoa === pessoa && doMesmo(c, agente);
  let agentes = {};
  try { agentes = lerAgentes(raiz); } catch { /* registro ilegível: o cartão mostra o id do agente */ }
  const quando = (c) => (c.gatilho ? { evento: linhasDoEvento(c, agentes), executorTipo: executorDe(c).tipo } : { quandoTexto: descreverHorario(c.horario) });
  return {
    pendentes: (await pendentes(raiz)).filter((p) => p.tipo === 'cron' && doAgente(p)).map((p) => ({ id: p.id, nome: p.nome ?? null, horario: p.horario, pedido: p.pedido, ...quando(p) })),
    criadas: lerCrons(raiz).filter(doAgente).map((c) => ({ id: c.id, nome: c.nome ?? null, horario: c.horario, pedido: c.pedido, ...quando(c) })),
  };
}
