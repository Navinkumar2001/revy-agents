import test from 'node:test';
import assert from 'node:assert/strict';
import { turnoGravavel, turnoAoVivo, casarTurnos, rotuloDoTurno } from './turnos.mjs';
import { montarTrace } from './trace.mjs';

const T = Date.parse('2026-12-18T17:00:00Z');
// Um turno de etapa como o rodarEtapa grava: inicio, etapa, chamada ao modelo, uma tool, outra chamada, fim.
const EVENTOS = [
  { t: T, tipo: 'inicio' },
  { t: T + 5, tipo: 'etapa', etapa: 'dev' },
  { t: T + 4000, tipo: 'modelo', id: 'm1', fase: 'fim', desde: T + 100, ms: 3900, entrada: 1200, saida: 300 },
  { t: T + 4100, tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Rodando um comando', detalhe: 'npm test' },
  { t: T + 9100, tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Rodando um comando', ms: 5000, desde: T + 4100, ok: false },
  { t: T + 12000, tipo: 'texto', texto: 'Os testes passam.' },
  { t: T + 12100, tipo: 'resumo', ms: 12100, chamadas: 2, entrada: 2400, saida: 500 },
  { t: T + 12100, tipo: 'fim' },
];

test('turnoGravavel: do turno lido do arquivo ao formato de uma mensagem gravada, que o Trace já sabe abrir', () => {
  const m = turnoGravavel({ desde: T, fim: T + 12100, eventos: EVENTOS });
  assert.equal(m.etapa, 'dev');
  assert.equal(m.duracao, 12100);
  assert.deepEqual(m.passos.filter((p) => !p.texto).map((p) => [p.rotulo, p.ms, p.ok, p.ini]), [['Rodando um comando', 5000, false, 4100]]);
  const t = montarTrace(m);
  assert.ok(t, 'abre o Trace');
  assert.equal(t.linhas.length, 2, 'a ferramenta e a chamada ao modelo');
  assert.equal(t.numeros.find((n) => n.chave === 'erros')?.valor, '1');
});

test('turnoGravavel: turno só com o modelo (sem ferramenta) também tem Trace; turno vazio não', () => {
  const so = [{ t: T, tipo: 'inicio' }, { t: T + 900, tipo: 'modelo', id: 'm1', fase: 'fim', desde: T + 10, ms: 890, entrada: 50, saida: 20 }, { t: T + 950, tipo: 'resumo', ms: 950, chamadas: 1 }, { t: T + 950, tipo: 'fim' }];
  assert.ok(montarTrace(turnoGravavel({ desde: T, fim: T + 950, eventos: so })));
  assert.equal(montarTrace(turnoGravavel({ desde: T, fim: T + 10, eventos: [{ t: T, tipo: 'inicio' }, { t: T + 10, tipo: 'fim' }] })), null);
});

test('turnoAoVivo: o passo que ainda roda entra com o tempo até agora; a duração é até agora', () => {
  const vivo = EVENTOS.slice(0, 4);
  const m = turnoAoVivo(vivo, T + 6100);
  assert.equal(m.duracao, 6100);
  const p = m.passos.find((x) => x.rotulo === 'Rodando um comando');
  assert.equal(p.ms, 2000);
  assert.equal(p.ini, 4100);
  const t = montarTrace(m);
  assert.ok(t.linhas.some((l) => l.rotulo === 'Rodando um comando'));
});

test('casarTurnos: cada resposta sem passos pega o turno que acabou logo antes dela; cada turno vale uma vez', () => {
  const msgs = [
    { role: 'user', texto: 'oi', quando: T - 1000 },
    { role: 'assistant', texto: 'a', quando: T + 12500 },
    { role: 'user', texto: 'de novo', quando: T + 60_000 },
    { role: 'assistant', texto: 'b', quando: T + 90_000, passos: [{ rotulo: 'x', ms: 1, ok: true }] },
    { role: 'assistant', texto: 'c', quando: T + 400_000 },
  ];
  const turnos = [{ desde: T, fim: T + 12100 }, { desde: T + 61_000, fim: T + 89_000 }, { desde: T + 100_000, fim: T + 101_000 }];
  assert.deepEqual([...casarTurnos(msgs, turnos)], [[1, 0], [4, 2]], 'a que já tem passos fica com os dela');
  assert.deepEqual([...casarTurnos([{ role: 'assistant', quando: T + 30 * 60_000 }], turnos)], [], 'turno de mais de 15 min antes não casa');
});

test('rotuloDoTurno: nome da etapa quando é etapa de card', () => {
  assert.equal(rotuloDoTurno({ etapa: 'dev' }), 'Fazer');
  assert.equal(rotuloDoTurno({}), 'Resposta');
});

test('casarTurnos: a última fala dita durante a etapa leva o Trace dela', () => {
  const msgs = [{ role: 'assistant', texto: 'começando', quando: T + 1000 }, { role: 'assistant', texto: 'pronto', quando: T + 11_000 }];
  assert.deepEqual([...casarTurnos(msgs, [{ desde: T, fim: T + 12_100 }])], [[1, 0]]);
});

test('mensagemAoVivo: não mexe no estado do cartão ao vivo', async () => {
  const { juntar, novoPassos } = await import('./passos.mjs');
  const { mensagemAoVivo } = await import('./turnos.mjs');
  const estado = juntar(novoPassos(), EVENTOS.slice(0, 4));
  const antes = JSON.stringify(estado);
  assert.equal(mensagemAoVivo(estado, T + 6100).etapa, 'dev');
  assert.equal(JSON.stringify(estado), antes);
});
