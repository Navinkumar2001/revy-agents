import test from 'node:test';
import assert from 'node:assert/strict';
import { oQueMostrar } from './pilula-atualizacao.mjs';

test('sem novidade, nada', () => {
  assert.equal(oQueMostrar(), null);
  assert.equal(oQueMostrar({ base: 'aaa', atual: 'aaa' }), null);
  assert.equal(oQueMostrar({ base: 'aaa', atual: '' }), null, 'antes da primeira conferência');
  assert.equal(oQueMostrar({ base: '', atual: 'bbb' }), null, 'página sem versão (servidor antigo) não acusa mudança');
});

test('versão do servidor diferente da página: recarregar', () => {
  const m = oQueMostrar({ base: 'aaa', atual: 'bbb' });
  assert.equal(m.tipo, 'painel');
  assert.equal(m.texto, 'Nova versão');
  assert.equal(m.botao, 'Recarregar');
});

test('com o campo do chat preenchido, o painel novo espera', () => {
  assert.equal(oQueMostrar({ base: 'aaa', atual: 'bbb', digitando: true }), null);
});

test('app pronto vem antes do painel novo e aparece mesmo com o campo preenchido', () => {
  for (const digitando of [false, true]) {
    const m = oQueMostrar({ app: '0.3.3', base: 'aaa', atual: 'bbb', digitando });
    assert.equal(m.tipo, 'app');
    assert.equal(m.texto, 'Atualização pronta');
    assert.equal(m.botao, 'Reiniciar');
    assert.match(m.dica, /0\.3\.3/);
  }
});

test('app no Mac sem poder se trocar: Nova versão · Baixar', () => {
  const m = oQueMostrar({ app: '0.3.6', appAcao: 'baixar', base: 'aaa', atual: 'bbb' });
  assert.equal(m.tipo, 'app');
  assert.equal(m.texto, 'Nova versão');
  assert.equal(m.botao, 'Baixar');
  assert.match(m.dica, /0\.3\.6/);
  assert.equal(oQueMostrar({ app: '0.3.6', appAcao: 'outra' }).botao, 'Reiniciar');
});
