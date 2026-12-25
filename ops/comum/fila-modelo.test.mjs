import test from 'node:test';
import assert from 'node:assert/strict';
import { tipoDe, destino, filtrarPorSkill, podeAprovar, quando, textoAprovada, linhasDoCaso, linhasDosCasos, fatoSubstituido, agruparColheita, blocosDoDiff, contagemDoDiff, leituraDoFato, dataCurta, nomeDoDestino, resumoDaProposta } from './fila-modelo.mjs';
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

test('fatoSubstituido: texto e prazo do fato velho, sem via nem conferência', () => {
  assert.deepEqual(fatoSubstituido('- 2026-10-20 [prazo · até 2026-12-10 · timesheet]: entrega em 10/12 (via coleta) (conf. 2026-10-25)'), { texto: 'entrega em 10/12', ate: '2026-12-10' });
  assert.deepEqual(fatoSubstituido('- 2026-10-20 [responsável · timesheet]: Ana (via @bia)'), { texto: 'Ana', ate: null });
  assert.deepEqual(fatoSubstituido('- 2026-10-20: sem cabeça'), { texto: 'sem cabeça', ate: null });
  assert.equal(fatoSubstituido('lixo'), null);
});

test('leituraDoFato separa a linha da coleta em campos', () => {
  const f = leituraDoFato('- 2026-11-01 [prazo · até 2026-12-20 · Gmail "Re: obra" · link https://mail.google.com/mail/u/0/#inbox/a1 · não conferido]: entrega em 20/12 (via coleta)');
  assert.deepEqual(f, { data: '2026-11-01', tipo: 'prazo', ate: '2026-12-20', fonte: 'Gmail "Re: obra"', link: 'https://mail.google.com/mail/u/0/#inbox/a1', conferido: false, texto: 'entrega em 20/12' });
  const ruim = leituraDoFato('- 2026-11-01 [link javascript:alert(1)]: x');
  assert.deepEqual([ruim.link, ruim.fonte], [null, null]);
  assert.equal(leituraDoFato('lixo'), null);
});

test('resumoDaProposta: fato vira frase e itens legíveis, sem caminho nem URL crua', () => {
  const r = resumoDaProposta({ caminho: 'Projects/assuntos-dos-donos/MEMORY.md', linha: '- 2026-11-01 [regra · Gmail "Re: dúvida" · link https://mail.google.com/a]: Falta regra para a TPC (via coleta)' });
  assert.equal(r.titulo, 'Falta regra para a TPC');
  assert.equal(r.rotulo, 'Regra');
  assert.deepEqual(r.itens, [{ rotulo: 'Onde fica', valor: 'Assuntos dos donos' }, { rotulo: 'Fonte', valor: 'Gmail: Re: dúvida' }]);
  assert.deepEqual(r.link, { url: 'https://mail.google.com/a', texto: 'Abrir em Gmail' });
  const comQuem = resumoDaProposta({ caminho: 'Projects/assuntos-dos-donos/MEMORY.md', linha: '- 2026-11-01 [regra · Gmail "Re: dúvida" de Ana Souza (ana@obra.com.br) · link https://mail.google.com/a]: Falta regra (via coleta)' });
  assert.deepEqual(comQuem.itens, [{ rotulo: 'Onde fica', valor: 'Assuntos dos donos' }, { rotulo: 'De', valor: 'Ana Souza (ana@obra.com.br)' }, { rotulo: 'Fonte', valor: 'Gmail: Re: dúvida' }]);
  const avisos = resumoDaProposta({ caminho: 'MEMORY.md', linha: '- 2026-11-01 [prazo · até 2026-12-20]: x (via @ana)', substitui: '- 2026-10-01 [prazo]: velho (via coleta)', existentes: ['y'] });
  assert.deepEqual(avisos.itens.map(i => i.valor), ['20/12/2026', 'Memória da empresa', 'velho', 'já existe algo parecido']);
  assert.equal(resumoDaProposta({ caminho: 'a.md', linha: 'solta' }).titulo, 'solta');
  assert.equal(resumoDaProposta({ tipo: 'skill', nome: 'relatorio', quando: 'sexta' }).titulo, 'relatorio');
});

test('dataCurta e nomeDoDestino', () => {
  assert.equal(dataCurta('2026-12-20'), '20/12/2026');
  assert.equal(nomeDoDestino('Spaces/familia-moinhos/MEMORY.md'), 'Familia moinhos');
  assert.equal(nomeDoDestino('Skills/x/SKILL.md'), 'Skills/x/SKILL.md');
});

test('resumoDaProposta: texto de colaborador que imita metadados não vira link nem fonte', () => {
  const r = resumoDaProposta({ caminho: 'MEMORY.md', pessoa: 'ana', linha: '- 2026-12-04: [pendência · link https://x.example/a] clique aqui (via @ana)' });
  assert.equal(r.link, null);
  assert.ok(!r.itens.some(i => i.rotulo === 'Fonte' || i.rotulo === 'De' || i.rotulo === 'Prazo'));
  assert.equal(r.titulo, '[pendência · link https://x.example/a] clique aqui');
});
