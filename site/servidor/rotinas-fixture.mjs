// Dados falsos da tela de rotinas (peça 11): segunda, 7 dez 2026, 12:00 em São Paulo. Usado pelos testes do servidor e da página.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arquivoCrons, arquivoCronsLog, arquivoPessoas } from '../../ops/comum/caminhos.mjs';

export const AGORA = Date.parse('2026-12-07T15:00:00Z');
export const PESSOAS = { ana: { dono: true }, bia: {} };
export const CRONS = [
  { id: 'r1', pessoa: 'ana', nome: 'Resumo do dia', horario: '0 9 * * 1-5', pedido: 'resumir o dia', enviaPara: ['rotinas'] },
  { id: 'r2', pessoa: 'ana', horario: '0 18 * * *', pedido: 'olhar a caixa', enviaPara: [] },
  { id: 'r3', pessoa: 'bia', nome: 'Fila', horario: '*/30 * * * *', pedido: 'olhar a fila', enviaPara: ['bia', 'alertas'] },
  { id: 'r4', pessoa: 'ana', nome: 'Pagar a conta', horario: '30 14 7 12 *', pedido: 'Lembrete: pagar a conta', enviaPara: [] },
  { id: 'r5', pessoa: 'ana', nome: 'Almoço', horario: '0 12 * * *', pedido: 'lembrar do almoço', enviaPara: ['dono', 'grupo Financeiro'], ligada: false },
];
export const LOG = [
  { quando: '2026-12-05T21:00:30.000Z', id: 'r2', pessoa: 'ana', destino: 'ana', entregue: false, erro: 'entrega falhou' },
  { quando: '2026-12-06T21:00:30.000Z', id: 'r2', pessoa: 'ana', entregue: false, motivo: 'nada a enviar' },
  { quando: '2026-12-07T12:00:20.000Z', id: 'r1', pessoa: 'ana', destino: 'rotinas', entregue: true },
  { quando: '2026-12-07T13:00:10.000Z', id: 'r3', pessoa: 'bia', destino: 'bia', entregue: true },
  { quando: '2026-12-07T13:00:10.000Z', id: 'r3', pessoa: 'bia', destino: 'alertas', entregue: false, erro: 'entrega falhou' },
  { quando: '2026-12-07T13:05:00.000Z', tarefa: 'coleta', ok: true, ms: 10 },
];

export function montarWorkspace(t, { modulos = { rotinas: true }, crons = CRONS, log = LOG } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'rotinas-tela-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado']) mkdirSync(join(raiz, d), { recursive: true });
  writeFileSync(join(raiz, '.env'), '');
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify(PESSOAS));
  if (crons) writeFileSync(arquivoCrons(raiz), JSON.stringify(crons, null, 2) + '\n');
  if (log) writeFileSync(arquivoCronsLog(raiz), log.map((l) => JSON.stringify(l)).join('\n') + '\nnão é json\n');
  return raiz;
}

// Uma pessoa só (o painel de quem usa sozinho): a coluna do avatar some e o nome tem de aparecer inteiro.
export const CRONS_UMA_PESSOA = [
  { id: 'r1', pessoa: 'ana', nome: 'Resumo do dia', horario: '0 9 * * 1-5', pedido: 'resumir o dia', enviaPara: ['rotinas'] },
  { id: 'r2', pessoa: 'ana', nome: 'Emails de recrutamento e triagem de candidatos', horario: '0 18 * * *', pedido: 'olhar a caixa', enviaPara: [] },
  { id: 'r3', pessoa: 'ana', nome: 'Fila', horario: '*/30 * * * *', pedido: 'olhar a fila', enviaPara: ['alertas'] },
  { id: 'r4', pessoa: 'ana', nome: 'Pagar a conta', horario: '30 14 7 12 *', pedido: 'Lembrete: pagar a conta', enviaPara: [] },
  { id: 'r5', pessoa: 'ana', nome: 'Almoço', horario: '0 12 * * *', pedido: 'lembrar do almoço', enviaPara: ['dono'], ligada: false },
];

// Um dia cheio, para as fotos: várias vezes por dia, falha, desligada, lembrete, faixa e uma rotina só de sexta.
export const CRONS_RICAS = [
  { id: 'agenda', pessoa: 'ana', nome: 'Agenda da manhã', horario: '0 7 * * *', pedido: 'resumir a agenda', enviaPara: ['rotinas'] },
  { id: 'caixa', pessoa: 'ana', nome: 'Caixa de entrada', horario: '0 10 * * *', pedido: 'olhar a caixa', enviaPara: ['rotinas'] },
  { id: 'almoco', pessoa: 'ana', nome: 'Pausa do almoço', horario: '30 12 * * 1-5', pedido: 'lembrar do almoço', enviaPara: ['dono'], ligada: false },
  { id: 'agua', pessoa: 'ana', nome: 'Beber água', horario: '0 9,11,14,16 * * 1-5', pedido: 'lembrar de beber água', enviaPara: ['dono'] },
  { id: 'fila', pessoa: 'ana', nome: 'Fila de pedidos', horario: '*/30 * * * *', pedido: 'olhar a fila', enviaPara: ['alertas'] },
  { id: 'conta', pessoa: 'ana', nome: 'Pagar a conta de luz', horario: '30 14 9 12 *', pedido: 'Lembrete: pagar a conta de luz', enviaPara: [] },
  { id: 'semana', pessoa: 'ana', nome: 'Relatório da semana', horario: '0 17 * * 5', pedido: 'resumir a semana', enviaPara: ['rotinas'] },
  { id: 'noite', pessoa: 'ana', nome: 'Revisão do dia e planejamento do que fica para amanhã', horario: '30 21 * * *', pedido: 'revisar o dia', enviaPara: ['rotinas'] },
];
export const LOG_RICO = [
  { quando: '2026-12-07T10:00:15.000Z', id: 'agenda', pessoa: 'ana', destino: 'rotinas', entregue: true },
  { quando: '2026-12-07T13:00:12.000Z', id: 'caixa', pessoa: 'ana', destino: 'rotinas', entregue: false, erro: 'entrega falhou' },
  { quando: '2026-12-07T12:00:10.000Z', id: 'agua', pessoa: 'ana', destino: 'ana', entregue: true },
  { quando: '2026-12-07T14:00:10.000Z', id: 'agua', pessoa: 'ana', destino: 'ana', entregue: false, motivo: 'nada a enviar' },
  { quando: '2026-12-06T10:00:15.000Z', id: 'agenda', pessoa: 'ana', destino: 'rotinas', entregue: true },
  { quando: '2026-12-07T00:30:05.000Z', id: 'noite', pessoa: 'ana', destino: 'rotinas', entregue: true },
];

// Uma casa com nove agentes e um dia cheio: o "+N" da Semana e do Mês, e as fotos.
export const AGENTES_MUITOS = {
  prospeccao: { nome: 'Prospecção', personagem: 'prospeccao' }, dev: { nome: 'Desenvolvedor', personagem: 'trabalho' }, nutri: { nome: 'Nutricionista', personagem: 'carreira' },
  dinheiro: { nome: 'Finanças', personagem: 'financas' }, suporte: { nome: 'Suporte', personagem: 'atendimento' }, agenda: { nome: 'Agenda', personagem: 'agenda' }, posts: { nome: 'Divulgação', personagem: 'divulgacao' },
};
const muitas = (id, agente, nome, horario, extra = {}) => ({ id, pessoa: 'ana', ...(agente && { agente }), nome, horario, pedido: 'Olhe minha agenda, as tarefas abertas e as mensagens não lidas, e diga o que importa hoje em até cinco linhas.', enviaPara: ['rotinas'], ...extra });
export const CRONS_MUITOS = [
  muitas('manha', 'prospeccao', 'Prospecção da manhã', '0 8 * * 1-5'), muitas('trabalho', null, 'Dia de trabalho', '0 9 * * 1-5'), muitas('vagas', null, 'Emails de recrutamento', '0 18 * * *'),
  muitas('fecho', 'nutri', 'Fechamento do dia', '0 23 * * *'), muitas('revisa', 'dev', 'Revisar pedidos', '0 10 * * 1-5', { ligada: false }),
  muitas('planeja', 'agenda', 'Planejar o dia', '0 7 * * 1-5'), muitas('contas', 'dinheiro', 'Contas de hoje', '0 8 * * 1-5'), muitas('responde', 'suporte', 'Responder mensagens novas', '30 8,13 * * *'),
  muitas('posta', 'posts', 'Publicar no Instagram', '0 12 * * 1,3,5'), muitas('testes', 'dev', 'Ver testes quebrados', '0 15 * * 1-5'), muitas('fila', 'suporte', 'Fila de pedidos', '*/30 * * * *'),
];
export const LOG_MUITOS = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07'].flatMap((d) => [
  { quando: `${d}T11:00:10.000Z`, id: 'manha', pessoa: 'ana', entregue: true },
  { quando: `${d}T12:00:10.000Z`, id: 'trabalho', pessoa: 'ana', ...(d === '2026-12-04' ? { erro: 'entrega falhou' } : { entregue: true }) },
]);
