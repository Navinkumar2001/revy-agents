import test from 'node:test';
import assert from 'node:assert/strict';
import { COLUNAS, agoraNaTrilha, colunaDaTarefa, decisoesEmLista, desdeQuando, faixaDeTempo, fotosDaTarefa, fraseDaTarefa, lugarNaFila, papeisDaTarefa, perguntaCurta, prDaTarefa, quemEntregou, tamanhoDaTarefa, tokensDaTarefa, trilhaDaTarefa } from './tarefa-forma.mjs';

const p = (...ids) => ids.map((id) => ({ id }));

test('cada tarefa cai em uma coluna só', () => {
  assert.deepEqual(COLUNAS.map((c) => c.id), ['fila', 'pm', 'designer', 'dev', 'reviewer', 'qa', 'voce', 'pronto']);
  const casos = [
    [{ estado: 'na-fila' }, 'fila'], [{ estado: 'estado-novo' }, 'fila'], [{ estado: 'grill', papeis: p('pm') }, 'pm'], [{ estado: 'produto', papeis: p('designer') }, 'designer'], [{ estado: 'fazendo', papeis: p('dev') }, 'dev'],
    [{ estado: 'fazendo', papeis: p('reviewer', 'seguranca') }, 'reviewer'], [{ estado: 'fazendo', papeis: p('seguranca') }, 'reviewer'], [{ estado: 'fazendo', papeis: p('qa') }, 'qa'], [{ estado: 'fazendo', papeis: p('papel-novo') }, 'dev'], [{ estado: 'fazendo' }, 'dev'],
    [{ estado: 'grill', papeis: p('pm'), esperandoVoce: true }, 'voce'], [{ estado: 'fazendo', papeis: p('dev'), acao: { tipo: 'responder' } }, 'voce'], [{ estado: 'na-fila', acao: { tipo: 'responder' } }, 'voce'],
    ...['spec-para-aprovar', 'travou', 'pr-pronta', 'conferir'].map((estado) => [{ estado }, 'voce']), [{ estado: 'feito', acao: { tipo: 'pr' } }, 'pronto'], [{ estado: 'cancelado' }, 'pronto'],
  ];
  for (const [c, coluna] of casos) assert.equal(colunaDaTarefa(c), coluna, JSON.stringify(c));
});

test('com o dono, a tarefa mostra quem a entregou; na fila e pronta, ninguém', () => {
  assert.deepEqual(papeisDaTarefa({ estado: 'pr-pronta', entregou: 'review', papeis: [] }), ['reviewer']);
  assert.deepEqual(papeisDaTarefa({ estado: 'pr-pronta', entregou: 'qa', papeis: [] }), ['qa']);
  assert.deepEqual(papeisDaTarefa({ estado: 'pr-pronta', entregou: null, papeis: [] }), ['dev']);
  // Terminada, o rosto dela: quem a entregou ou, cancelada antes disso, quem estava com ela.
  assert.deepEqual([quemEntregou({ estado: 'feito', entregou: 'review', etapa: 'pr' }), quemEntregou({ estado: 'feito', entregou: null, etapa: 'pr' }), quemEntregou({ estado: 'cancelado', entregou: null, etapa: 'design' })], ['reviewer', 'dev', 'designer']);
  assert.deepEqual(papeisDaTarefa({ estado: 'fazendo', papeis: p('reviewer', 'seguranca', '__proto__') }), ['reviewer', 'seguranca']);
  assert.deepEqual(papeisDaTarefa({ estado: 'na-fila', papeis: p('dev') }), []);
});

test('tempo só em faixa; sem ela, nada', () => {
  assert.equal(faixaDeTempo({ tipo: 'faixa', min: 15, max: 30 }), '15 a 30 min');
  assert.equal(faixaDeTempo({ tipo: 'faixa', min: 45, max: 180 }), '45 min a 3h');
  assert.equal(faixaDeTempo({ tipo: 'faixa', min: 90, max: 125 }), '1h30 a 2h05');
  for (const t of [null, undefined, { tipo: 'tamanho', tamanho: 'curta' }, { tipo: 'faixa', min: 0, max: 5 }, { tipo: 'faixa', min: 9, max: 5 }, { tipo: 'faixa' }]) assert.equal(faixaDeTempo(t), '');
  assert.equal(tamanhoDaTarefa({ tipo: 'tamanho', tamanho: 'curta' }), 'tarefa curta'); assert.equal(tamanhoDaTarefa({ tipo: 'tamanho', tamanho: 'x' }), '');
  assert.equal(desdeQuando(1000, 1000 + 7200e3), 'há 2 h'); assert.equal(desdeQuando('lixo'), '');
});

test('a frase: travada diz o motivo, parada pelo dono não', () => {
  assert.equal(fraseDaTarefa({ estado: 'travou', motivo: 'npm test falhou', progresso: { frase: 'Travou' } }), 'npm test falhou');
  assert.equal(fraseDaTarefa({ estado: 'travou', parado: true, motivo: 'interno', progresso: { frase: 'Parado por você' } }), 'Parado por você');
  assert.equal(fraseDaTarefa({ estado: 'cancelado', progresso: null }), 'Cancelada');
});

test('a pergunta vira botões só quando cabe neles', () => {
  const acao = (perguntas) => ({ tipo: 'responder', pergunta: { id: 'x', perguntas } }), op = (...l) => l.map((label) => ({ label }));
  assert.deepEqual(perguntaCurta(acao([{ question: 'Q?', options: op('Sim', 'Não') }])).opcoes.map((o) => o.rotulo), ['Sim', 'Não']);
  for (const l of [[], [{ question: 'Q?', options: op('a', 'b', 'c', 'd') }], [{ question: 'Q?', options: op('a'), multiSelect: true }], [{ question: 'Q?', options: [{ label: 'a', description: 'muda muito' }] }], [{ question: 'Q?', options: op('x'.repeat(40)) }], [{ question: 'A?', options: op('a') }, { question: 'B?', options: op('b') }]]) assert.equal(perguntaCurta(acao(l)), null);
  assert.equal(perguntaCurta({ tipo: 'aprovar' }), null); assert.equal(perguntaCurta(null), null);
});

test('mover na fila: cada pedido no formato da rota, e null quando ela já está lá', () => {
  const f = [4, 7, 9], v = (n, para) => lugarNaFila(f, n, para);
  assert.deepEqual([v(4, 'primeira'), v(9, 'primeira')], [null, 'primeira']);
  assert.deepEqual([v(4, 'sobe'), v(9, 'sobe')], [null, { antesDe: 7 }]);
  assert.deepEqual([v(4, 'desce'), v(7, 'desce'), v(9, 'desce')], [{ antesDe: 9 }, 'ultima', null]);
  assert.deepEqual([v(9, 4), v(4, 7), v(4, null), v(9, null), v(5, 'sobe'), v(4, 5)], [{ antesDe: 4 }, null, 'ultima', null, null, null]);
});

test('a trilha: esperando a aprovação o anel é do Plano e a Tela já está feita; as puladas somem', () => {
  const e = (etapa, estado) => ({ etapa, estado });
  assert.deepEqual(trilhaDaTarefa({ estado: 'spec-para-aprovar', etapa: 'aprovacao', papeis: p('pm'), etapas: [e('grill', 'feita'), e('produto', 'feita'), { ...e('design', 'feita'), ms: 9 }, e('aprovacao', 'agora'), e('dev', 'falta'), e('qa', 'pulada')] }).map((x) => [x.nome, x.papel, x.estado, x.ms]), [['Entender', 'pm', 'feita', null], ['Plano', 'pm', 'agora', null], ['Tela', 'designer', 'feita', 9], ['Código', 'dev', 'falta', null]]);
  assert.deepEqual(trilhaDaTarefa({ estado: 'fazendo', etapa: 'review', papeis: p('reviewer', 'seguranca'), etapas: [e('review', 'agora'), e('seguranca', 'agora')] }).map((x) => x.estado), ['agora', 'agora']);
  assert.deepEqual(trilhaDaTarefa(null), []);
  assert.equal(agoraNaTrilha({ estado: 'travou', parado: true }), 'pausada'); assert.equal(agoraNaTrilha({ estado: 'spec-para-aprovar' }), 'com você'); assert.equal(agoraNaTrilha({ estado: 'fazendo', progresso: { corrigindo: true } }), 'corrigindo');
});

test('tokens, PR e decisões', () => {
  const g = (entrada, cacheLido = 0) => ({ entrada, cacheLido, cacheEscrito: 0, saida: 0 });
  assert.deepEqual([g(999), g(12_400), g(1_000_000), g(120_000, 1_780_000), null, { entrada: 1 }].map((x) => tokensDaTarefa(x)?.novos), ['999', '12 mil', '1 mi', '120 mil', undefined, undefined]);
  assert.deepEqual([g(40_000, 919_000), g(5)].map((x) => tokensDaTarefa(x).relidos), ['919 mil', null], 'o relido do cache não entra na soma');
  assert.deepEqual(prDaTarefa('https://github.com/a/b/pull/12'), { numero: 12, url: 'https://github.com/a/b/pull/12' });
  for (const u of [null, 'javascript:alert(1)', 'http://github.com/a/b/pull/1', 'https://github.com.x.io/a/b/pull/1', 'https://github.com/a/b/issues/1']) assert.equal(prDaTarefa(u), null);
  assert.deepEqual(decisoesEmLista('# Decisões\n- **Uma** `só`\n2. Outra\ntexto\n<!-- esteira {} -->'), ['Uma só', 'Outra']); assert.deepEqual(decisoesEmLista('só texto'), []);
});

test('fotos do teste: na ordem do critério, com nome de gente; com o relatório, o que falhou vem primeiro', () => {
  const prints = ['c10-erros-senha.png', 'c2-lista.png', 'page-1.png', 'c23-arrastando-pela-alca.png'];
  assert.deepEqual(fotosDaTarefa({ prints }).map((f) => [f.texto, f.titulo, f.passou]), [['Lista', '', null], ['Erros senha', '', null], ['Arrastando pela alca', '', null], ['Page 1', '', null]]);
  const criterios = [{ numero: 2, titulo: 'Lista os clientes', passou: true, prints: ['page-1.png'] }, { numero: 23, titulo: 'Arrasta no funil', passou: false, prints: [] }, null];
  assert.deepEqual(fotosDaTarefa({ prints, criterios }).map((f) => [f.nome, f.titulo, f.passou]), [['c23-arrastando-pela-alca.png', 'Arrasta no funil', false], ['c2-lista.png', 'Lista os clientes', true], ['page-1.png', 'Lista os clientes', true], ['c10-erros-senha.png', '', null]]);
  assert.deepEqual(fotosDaTarefa({}), []); assert.deepEqual(fotosDaTarefa(null), []);
});
