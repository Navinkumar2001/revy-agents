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
