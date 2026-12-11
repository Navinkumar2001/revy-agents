import test from 'node:test';
import assert from 'node:assert/strict';
import { faixaHtml, perguntaHtml, respostasDoFormulario } from './esteira-conversa.mjs';

const texto = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const PERGUNTAS = [
  { question: 'Qual abordagem?', header: 'Rota', multiSelect: false, options: [{ label: 'Nova rota', description: 'Cria /x' }, { label: 'Reusar', description: 'Usa /y' }] },
  { question: 'Quais telas?', header: 'Telas', multiSelect: true, options: [{ label: 'Lista', description: '' }, { label: 'Detalhe', description: '' }] },
];
const dados = (campos) => { const f = new FormData(); for (const [k, v] of campos) f.append(k, v); return f; };

test('faixaHtml: marca de cada etapa, a atual com aria-current e as puladas fora', () => {
  const html = faixaHtml([{ etapa: 'grill', estado: 'feita' }, { etapa: 'produto', estado: 'feita' }, { etapa: 'design', estado: 'pulada' }, { etapa: 'dev', estado: 'agora' }, { etapa: 'pr', estado: 'falta' }]);
  assert.equal(texto(html), '✓ Grill ✓ Spec ▸ Dev ○ PR');
  assert.match(html, /<li class="es-etapa agora" aria-current="step">/);
  assert.equal((html.match(/aria-current/g) ?? []).length, 1);
});

test('perguntaHtml: um grupo por pergunta, rádios, caixas e o campo Outro em cada', () => {
  const html = perguntaHtml({ id: 'q1', perguntas: PERGUNTAS });
  assert.equal((html.match(/<fieldset/g) ?? []).length, 2);
  assert.equal((html.match(/type="radio"/g) ?? []).length, 2);
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 2);
  assert.equal((html.match(/data-outro/g) ?? []).length, 2);
  assert.match(texto(html), /Rota Qual abordagem\? .*Nova rota.*Cria \/x/);
});

test('perguntaHtml: texto do modelo sai escapado', () => {
  const html = perguntaHtml({ id: '"><img src=x onerror=alert(1)>', perguntas: [{ question: '<script>x</script>', header: '<b>', options: [{ label: '"><img src=x>', description: '<i>d</i>' }] }] });
  assert.doesNotMatch(html, /<script|<img|<b>|<i>/);
});

test('respostasDoFormulario: rótulos marcados, múltipla com vírgula, Outro vale o texto livre', () => {
  assert.deepEqual(respostasDoFormulario(dados([['q0', 'Reusar'], ['q1', 'Lista'], ['q1', 'Detalhe']]), PERGUNTAS), { 'Qual abordagem?': 'Reusar', 'Quais telas?': 'Lista, Detalhe' });
  assert.deepEqual(respostasDoFormulario(dados([['q0', 'Reusar'], ['o0', '  Outra coisa  '], ['o1', 'Só a home']]), PERGUNTAS), { 'Qual abordagem?': 'Outra coisa', 'Quais telas?': 'Só a home' });
  assert.deepEqual(respostasDoFormulario(dados([['q0', 'Nova rota']]), PERGUNTAS), { 'Qual abordagem?': 'Nova rota' });
});
