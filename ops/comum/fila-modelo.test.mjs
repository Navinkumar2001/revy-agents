import test from 'node:test';
import assert from 'node:assert/strict';
import { tipoDe, destino, filtrarPorSkill, podeAprovar, quando, textoAprovada, linhasDoCaso, linhasDosCasos, agruparColheita, blocosDoDiff, contagemDoDiff } from './fila-modelo.mjs';
import { diferenca } from './diff.mjs';
import { relativo } from '../comum/caminhos.mjs';

test('tipo e destino de cada proposta', () => {
  assert.equal(tipoDe({ caminho: 'a.md', linha: 'x' }), 'linha');
  assert.equal(tipoDe({ tipo: 'edicao' }), 'edicao');
  assert.equal(tipoDe({ tipo: 'qualquer' }), 'linha');
  assert.equal(destino({ tipo: 'skill', nome: 'anotar' }), 'Skills/anotar/SKILL.md');
  assert.equal(destino({ tipo: 'cron', horario: '0 8 * * *' }), relativo.crons);
  assert.equal(destino({ tipo: 'edicao', caminho: 'Skills/x/SKILL.md' }), 'Skills/x/SKILL.md');
});
test('filtra pela pasta da skill, sem confundir prefixos', () => {
  const todas = [{ id: 1, caminho: 'Skills/anotar/SKILL.md' }, { id: 2, caminho: 'Skills/anotar-mais/SKILL.md' }, { id: 3, caminho: 'MEMORY.md' }, { id: 4, tipo: 'skill', nome: 'anotar' }, { id: 5, tipo: 'cron' }];
  assert.deepEqual(filtrarPorSkill(todas, 'anotar').map(p => p.id), [1, 4]);
  assert.equal(filtrarPorSkill(todas, null).length, 5);
});
test('edição de arquivo que mudou não pode ser aprovada', () => {
  assert.equal(podeAprovar({ tipo: 'edicao', mudou: true }), false);
  assert.equal(podeAprovar({ tipo: 'edicao', mudou: false }), true);
  assert.equal(podeAprovar({ caminho: 'a.md', mudou: true }), true);
});
test('caso completo vira linhas para o cartão e o rascunho', () => {
  const caso = { nome: 'fecha o mês', pedido: 'Quando a Acme fecha?', espera: { skill: 'fonte', ferramentas: ['brain__ler'], naoCitar: ['não sei'] } };
  assert.deepEqual(linhasDoCaso(caso), [
    'Caso: fecha o mês',
    'Pedido: Quando a Acme fecha?',
    'Espera: skill: fonte; ferramentas: brain__ler; naoCitar: não sei',
  ]);
  assert.deepEqual(linhasDosCasos([caso, caso]), [...linhasDoCaso(caso), ...linhasDoCaso(caso)]);
  assert.deepEqual(linhasDosCasos(undefined), []);
});
test('edição que mudou desde a proposta não se aprova', () => {
  assert.equal(podeAprovar({ tipo: 'edicao', mudou: true }), false);
  assert.equal(podeAprovar({ tipo: 'edicao', mudou: false }), true);
  assert.equal(podeAprovar({ caminho: 'a.md' }), true);
});
test('textos de data e de commit', () => {
  assert.equal(quando('nada'), '');
  assert.match(quando('2026-10-10T12:00:00Z'), /10\/10\/2026|10\/10\/26/);
  assert.equal(textoAprovada('ok'), 'Aprovada e commitada.'); assert.equal(textoAprovada('limpo'), 'Aprovada e commitada.'); assert.match(textoAprovada('offline'), /quando a rede voltar/); assert.match(textoAprovada('commitado'), /sai depois/);
  assert.match(textoAprovada('ocupado'), /commit sai depois \(ocupado\)/);
});

test('colheita agrupa por tipo e não perde linha desconhecida', () => {
  const g = agruparColheita([
    'Colheita da semana:',
    '1. Proposta de @gustavo (skill nova): demo-em-teste',
    '2. Erro repetido: agente/teto-tools, 40 vezes, 40 pessoas, 2026-10-18 a 2026-10-21',
    '3. Skill anotar: caso(s) senha não vira memória, outro falharam (ops/evals/r.json)',
    '4. Skill fonte: falhou (ops/evals/r.json)',
    '5. Na semana: 1 turno cortado',
    '6. Lint: a.md:3: algo',
    '(mais 2 achados do lint ficaram de fora)',
  ].join('\n'));
  assert.deepEqual(g.propostas, [{ pessoa: 'gustavo', tipo: 'skill nova', alvo: 'demo-em-teste' }]);
  assert.deepEqual(g.erros, [{ nome: 'agente/teto-tools', vezes: 40, pessoas: 40, periodo: '2026-10-18 a 2026-10-21' }]);
  assert.deepEqual(g.skills.map(s => s.casos), [['senha não vira memória', 'outro'], []]);
  assert.deepEqual(g.numeros, [{ valor: 1, rotulo: 'turno cortado' }]);
  assert.equal(g.lint.length, 1);
  assert.deepEqual(g.outros, ['(mais 2 achados do lint ficaram de fora)']);
});
test('diff em blocos: contexto curto, pulo dos iguais e dobra de remoção longa', () => {
  const antes = Array.from({ length: 30 }, (_, i) => `l${i}\n`).join('');
  const depois = 'l0\nl1\nl2\n' + Array.from({ length: 5 }, (_, i) => `l${i + 25}\n`).join('');
  const linhas = diferenca(antes, depois);
  assert.deepEqual(contagemDoDiff(linhas), { adicionadas: 0, removidas: 22 });
  const blocos = blocosDoDiff(linhas);
  assert.ok(blocos.length < 14, String(blocos.length));
  const dobra = blocos.find(b => b.tipo === 'dobra');
  assert.equal(dobra.rotulo, 'removida');
  assert.equal(blocos.filter(b => b.tipo === 'linha' && b.linha.tipo === 'removida').length, 4);
  assert.equal(blocosDoDiff(diferenca('a\nb\n', 'a\nb\n')).length, 1);
});
