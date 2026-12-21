import test from 'node:test';
import assert from 'node:assert/strict';
import { turnoGravavel, turnoCortado, mensagemAoVivo, casarTurnos, rotuloDoTurno } from './turnos.mjs';
import { juntar, novoPassos } from './passos.mjs';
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

test('mensagemAoVivo: o passo que ainda roda entra com o tempo até agora; a duração é até agora', () => {
  const m = mensagemAoVivo(juntar(novoPassos(), EVENTOS.slice(0, 4)), T + 6100);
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
  const estado = juntar(novoPassos(), EVENTOS.slice(0, 4));
  const antes = JSON.stringify(estado);
  assert.equal(mensagemAoVivo(estado, T + 6100).etapa, 'dev');
  assert.equal(JSON.stringify(estado), antes);
});

// O card que leu a mensagem do dono no meio da etapa (o passo `lida` do rodarEtapa): o que ele fez antes fica numa parte, o resto
// com a fala que o turno ganhou.
test('turnoCortado: corta o turno onde ele leu cada mensagem; sem leitura, null', () => {
  const ler = (n, desde, rotulo) => [
    { t: desde, tipo: 'passo', fase: 'inicio', id: `p${n}`, rotulo },
    { t: desde + 1000, tipo: 'passo', fase: 'fim', id: `p${n}`, rotulo, ms: 1000, desde, ok: true },
  ];
  const eventos = [
    { t: T, tipo: 'inicio' }, { t: T + 5, tipo: 'etapa', etapa: 'dev' },
    ...ler(1, T + 100, 'Lendo a.md'), ...ler(2, T + 2000, 'Lendo b.md'),
    { t: T + 3100, tipo: 'lida', id: 'm1' },
    { t: T + 3200, tipo: 'texto', texto: 'Li 2 de 7.' },
    ...ler(3, T + 4000, 'Lendo c.md'),
    { t: T + 6000, tipo: 'fim' },
  ];
  assert.equal(turnoCortado({ desde: T, fim: T + 6000, eventos: EVENTOS }), null);
  const c = turnoCortado({ desde: T, fim: T + 6000, eventos });
  assert.equal(c.partes.length, 1);
  assert.equal(c.partes[0].id, 'm1');
  assert.deepEqual(c.partes[0].passos.map((p) => p.rotulo), ['Lendo a.md', 'Lendo b.md']);
  assert.equal(c.partes[0].etapa, 'dev');
  assert.equal(c.partes[0].desde, T + 100);
  assert.equal(c.partes[0].duracao, 2900);
  assert.deepEqual(c.resto.passos.map((p) => p.rotulo ?? p.texto), ['Li 2 de 7.', 'Lendo c.md']);
  assert.equal(c.resto.etapa, 'dev');
  assert.equal(c.resto.duracao, 6000);
});
