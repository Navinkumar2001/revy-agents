// A primeira fala do agente novo: o pedido escondido que o servidor manda no lugar do dono (nunca aparece como mensagem dele).
import { lerAgentes } from '../../ops/agente/agentes.mjs';
import { FORMATO_DA_FALA } from '../../ops/agente/formato-da-fala.mjs';
import { estadoAgentes } from './agentes.mjs';
import { nomeDe } from './perfil.mjs';
import { proporCron, pendentes } from '../../ops/empresa/brain.mjs';
import { descreverHorario, lerCrons, validarHorario } from '../../ops/aprovacao/crons.mjs';
import { lerBlocos } from '../publico/blocos.mjs';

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
    `Faça assim, em português, com tom natural e curto:
1. Cumprimente ${nomeDe(raiz, pessoa)} pelo nome e diga em uma ou duas frases o que você faz, pelo que ele escreveu.
2. Diga que quer acertar o formato logo de cara e faça UMA pergunta curta com opções (bloco opcoes). Se precisar, uma segunda pergunta depois que ele responder (por exemplo, o horário). No máximo duas perguntas.
3. Com as respostas, proponha UMA rotina com o bloco rotina e diga em uma frase o que ela faz e quando. Não crie nada além da proposta.`,
    '',
    FORMATO_DA_FALA,
  ].filter((x) => x !== '').join('\n\n');
}

// ---- proposta de rotina escrita na fala ----

const igual = (c, agente, r) => c.agente === agente && c.pedido === r.pedido && c.horario === r.horario;

// A fala do agente trouxe um bloco ```rotina: vira proposta pendente na fila (o sino a mostra e a conversa também), ligada ao agente.
// Nada é criado aqui: só o "Criar" do dono (a mesma aprovação do sino) cria. Bloco ruim, horário inválido ou proposta igual
// já pendente ou criada: não propõe. Nunca derruba a resposta.
export async function proporRotinaDaFala(raiz, pessoa, agente, fala, agora = Date.now()) {
  const { rotina } = lerBlocos(fala);
  if (!rotina) return null;
  try {
    const r = { ...rotina, horario: validarHorario(rotina.horario) };
    if ((await pendentes(raiz)).some((p) => p.tipo === 'cron' && p.pessoa === pessoa && igual(p, agente, r)) || lerCrons(raiz).some((c) => c.pessoa === pessoa && igual(c, agente, r))) return null;
    const p = await proporCron(raiz, { pessoa, horario: r.horario, pedido: r.pedido, ...(r.nome && { nome: r.nome }), agente, agora });
    return p.id;
  } catch { return null; }
}

// As rotinas deste agente para a conversa: as propostas ainda pendentes e as já criadas (a conversa casa pelo texto do bloco).
export async function rotinasDoAgente(raiz, pessoa, agente) {
  const doAgente = (c) => c.pessoa === pessoa && c.agente === agente;
  const quando = (c) => ({ quandoTexto: descreverHorario(c.horario) });
  return {
    pendentes: (await pendentes(raiz)).filter((p) => p.tipo === 'cron' && doAgente(p)).map((p) => ({ id: p.id, nome: p.nome ?? null, horario: p.horario, pedido: p.pedido, ...quando(p) })),
    criadas: lerCrons(raiz).filter(doAgente).map((c) => ({ id: c.id, nome: c.nome ?? null, horario: c.horario, pedido: c.pedido, ...quando(c) })),
  };
}
