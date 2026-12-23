import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chaveDosItens, distribuir, itensDoCard, linhaDeEtapa, resultadoDoQa, resultadoDoReview, seloDoBloco } from './bloco-servidor.mjs';

const T = (min) => `2026-12-19T20:${String(min).padStart(2, '0')}:00Z`, ms = (min) => Date.parse(T(min));
const MAIN = 'Os testes que falharam já falham na main; segui.';
const NADA = 'Nenhum teste cobre o que esta volta mudou: a checagem não rodou nada. O último ticket roda os testes do card inteiro.';
const SKILL = 'Falta a skill frontend-design na VPS; a etapa design roda sem ela.';

// O cenário do print do dono (card do Desenvolvedor no Fazer): QA com 1 de 8 falhando, a volta ao Dev, a checagem vermelha
// que já falha na main e o "nenhum teste cobre".
function cardDoPrint() {
  return {
    card: { numero: 12 },
    andamento: [
      { id: 1, texto: 'Testando como um usuário.', quando: T(10), etapa: true },
      { id: 2, texto: 'O teste achou 1 problema. Voltei para arrumar.', quando: T(21), etapa: true },
      { id: 3, texto: 'Rodando os testes do que mudou.', quando: T(31), etapa: true },
      { id: 4, texto: 'Um teste falhou. Voltei para arrumar.', quando: T(33), etapa: true },
      { id: 5, texto: 'Pronto para você ver.', quando: T(50), link: 'https://github.com/a/b/pull/9' },
      { id: 6, texto: 'Li. Já te respondo.', quando: T(51) },
    ],
    avisos: [{ texto: NADA, em: T(40), interno: true }, { texto: MAIN, em: T(33), interno: true }, { texto: SKILL, em: T(1), interno: false }],
    criterios: Array.from({ length: 8 }, (_, i) => ({ numero: i + 1, titulo: `critério ${i + 1}`, passou: i !== 4, evidencia: i === 4 ? 'o botão não abre' : 'ok' })),
    relatorios: { qa: T(20), review: null, rodadaQa: 1, rodadaReview: 0 },
    prints: ['c5.png'],
    arquivos: { review: '' },
  };
}

test('itens: só as linhas de etapa e os avisos internos entram no bloco; PR, Li. e aviso do dono ficam fora', () => {
  const itens = itensDoCard(cardDoPrint());
  assert.deepEqual(itens.map((x) => [x.tipo, x.texto]), [
    ['linha', 'Testando como um usuário.'],
    ['qa', 'Testes: 8 critérios, 1 falhou'],
    ['linha', 'O teste achou 1 problema. Voltei para arrumar.'],
    ['linha', 'Rodando os testes do que mudou.'],
    ['linha', 'Um teste falhou. Voltei para arrumar.'],
    ['aviso', MAIN],
    ['aviso', NADA],
  ]);
  assert.equal(itens.some((x) => x.texto === SKILL), false);
  assert.equal(itens.find((x) => x.tipo === 'qa').itens[0].titulo, 'C5 critério 5'); // a falha primeiro
});

test('itens: o relatório da Segurança entra na hora dele, com o selo, separado do Review', () => {
  const c = {
    achados: [], achadosSeguranca: [{ id: 'S1', bloqueante: true, local: 'a.js:1', texto: 'aberto' }],
    relatorios: { review: T(5), seguranca: T(6), rodadaReview: 1, rodadaSeguranca: 2 }, arquivos: { review: 'x', seguranca: 'x' },
    andamento: [{ id: 1, texto: 'Procurando falhas de segurança.', quando: T(4) }, { id: 2, texto: 'A conferência de segurança achou 1 problema. Voltei para arrumar.', quando: T(7) }],
  };
  assert.deepEqual(itensDoCard(c).map((x) => [x.id, x.tipo, x.texto, x.selo ?? '']), [
    ['l:1', 'linha', 'Procurando falhas de segurança.', ''],
    ['rv:1', 'review', 'Conferência: nada a corrigir', ''],
    ['sg:2', 'seguranca', 'Segurança: 1 problema para corrigir', 'segurança: 1 problema'],
    ['l:2', 'linha', 'A conferência de segurança achou 1 problema. Voltei para arrumar.', ''],
  ]);
});

test('itens: aviso repetido entra uma vez; aviso sem a marca (servidor antigo) pede o dono e fica de fora', () => {
  const c = { avisos: [{ texto: MAIN, em: T(1), interno: true }, { texto: MAIN, em: T(9), interno: true }, { texto: 'velho', em: T(2) }] };
  assert.deepEqual(itensDoCard(c).map((x) => x.texto), [MAIN]);
});

test('itens: linha sem a marca `etapa` (servidor antigo) se reconhece pelo texto', () => {
  assert.equal(linhaDeEtapa({ texto: 'Rodando os testes do que mudou.' }), true);
  assert.equal(linhaDeEtapa({ texto: 'A revisão achou 2 problemas.' }), true);
  assert.equal(linhaDeEtapa({ texto: 'Está no ar.' }), false);
  assert.equal(linhaDeEtapa({ texto: 'Li. Já te respondo.' }), false);
});

test('itens: a linha da fase viva fica de fora até a fase acabar', () => {
  const c = { andamento: [{ id: 1, texto: 'Rodando os testes do que mudou.', quando: T(5), etapa: true }], fase: { nome: 'testes', texto: 'Rodando os testes', desde: ms(5) } };
  assert.deepEqual(itensDoCard(c), []);
  assert.equal(itensDoCard(c, { fase: null }).length, 1);
});

test('distribuir: cada item vai para o último bloco começado antes dele; antes de todos, para o primeiro', () => {
  const itens = itensDoCard(cardDoPrint());
  // QA às 20:05, Fazer às 20:22 (a volta), Fazer de novo às 20:35.
  const { porBloco, soltos } = distribuir(itens, [{ inicio: ms(5) }, { inicio: ms(22) }, { inicio: ms(35) }]);
  assert.deepEqual(soltos, []);
  assert.deepEqual(porBloco.map((l) => l.map((x) => x.texto)), [
    ['Testando como um usuário.', 'Testes: 8 critérios, 1 falhou', 'O teste achou 1 problema. Voltei para arrumar.'],
    ['Rodando os testes do que mudou.', 'Um teste falhou. Voltei para arrumar.', MAIN],
    [NADA],
  ]);
  assert.deepEqual(distribuir(itens, [{ inicio: ms(59) }]).porBloco[0].length, itens.length);
});

test('distribuir: sem bloco nenhum, os itens ficam soltos (nada se perde); bloco sem início não recebe nada', () => {
  const itens = itensDoCard(cardDoPrint());
  assert.equal(distribuir(itens, []).soltos.length, itens.length);
  const r = distribuir(itens, [{ inicio: NaN }, { inicio: ms(0) }]);
  assert.deepEqual([r.porBloco[0].length, r.porBloco[1].length], [0, itens.length]);
});

test('distribuir: a mesma linha duas vezes seguidas no mesmo bloco entra uma vez', () => {
  const l = (id, min) => ({ id, tipo: 'linha', texto: 'Rodando os testes do que mudou.', ms: ms(min) });
  assert.equal(distribuir([l(1, 3), l(2, 4)], [{ inicio: ms(0) }]).porBloco[0].length, 1);
});

test('selo do bloco recolhido: o resultado ruim mais novo; verde não tem selo', () => {
  const { porBloco } = distribuir(itensDoCard(cardDoPrint()), [{ inicio: ms(5) }, { inicio: ms(22) }, { inicio: ms(35) }]);
  assert.deepEqual(porBloco.map(seloDoBloco), ['testes: 1 falhou', 'testes falharam', '']);
  assert.equal(seloDoBloco([{ tipo: 'qa', ruim: false, selo: '' }]), '');
});

test('QA e Review: frases, singular e plural', () => {
  assert.equal(resultadoDoQa([{ passou: true }, { passou: true }]).texto, 'Testes: 2 de 2 passaram');
  assert.equal(resultadoDoQa([{ passou: false }, { passou: false }, { passou: true }]).texto, 'Testes: 3 critérios, 2 falharam');
  assert.equal(resultadoDoQa([]), null);
  assert.equal(resultadoDoReview([], true).texto, 'Conferência: nada a corrigir');
  assert.equal(resultadoDoReview([], false), null);
  assert.equal(resultadoDoReview([{ bloqueante: true }, { bloqueante: false }]).texto, 'Conferência: 1 problema para corrigir');
  assert.equal(resultadoDoReview([{ bloqueante: false }]).texto, 'Conferência: nada grave, 1 observação');
});

test('chave dos itens muda só quando o que se mostra muda', () => {
  const a = itensDoCard(cardDoPrint()), b = itensDoCard(cardDoPrint());
  assert.equal(chaveDosItens(a), chaveDosItens(b));
  assert.notEqual(chaveDosItens(a), chaveDosItens(a.slice(1)));
});
