import test from 'node:test';
import assert from 'node:assert/strict';
import { bolinha, corpoDoClaudeCode, ehClaudeCode, podeEnviar, rotaDaMensagem, rotaDeCancelar } from './claude-code.mjs';

test('rota por modelo: Claude Code tem rota própria, o resto vai pelo agente', () => {
  assert.equal(rotaDaMensagem('claude-code'), '/api/claude-code/mensagem');
  assert.equal(rotaDaMensagem('anthropic/claude-opus-5-5'), '/api/agente/mensagem');
  assert.equal(rotaDeCancelar(true), '/api/claude-code/cancelar');
  assert.equal(rotaDeCancelar(false), '/api/agente/cancelar');
  assert.ok(ehClaudeCode('claude-code') && !ehClaudeCode('x'));
});

test('bolinha: um estado por classe, com rótulo e dica; desconhecido vale login expirou', () => {
  assert.deepEqual([bolinha({ estado: 'logado' }).classe, bolinha({ estado: 'logado' }).rotulo], ['cv-cc-logado', 'logado']);
  assert.equal(bolinha({ estado: 'expirou', dica: 'Login expirou: rode /login na VPS.' }).dica, 'Login expirou: rode /login na VPS.');
  assert.equal(bolinha({ estado: 'ausente' }).rotulo, 'binário ausente');
  for (const torto of [undefined, null, {}, { estado: 'sei lá' }]) { assert.equal(bolinha(torto).chave, 'expirou'); assert.match(bolinha(torto).dica, /\/login/); }
});

test('só logado envia; o corpo leva texto, conversa e esforço e nada do agente', () => {
  assert.equal(podeEnviar({ estado: 'logado' }), true);
  assert.equal(podeEnviar({ estado: 'expirou' }), false);
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', esforco: 'high', anexos: ['a'], skill: 's' }), { texto: 'oi', conversa: 'c', esforco: 'high' });
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c' }), { texto: 'oi', conversa: 'c' });
});
