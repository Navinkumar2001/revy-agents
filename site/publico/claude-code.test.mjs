import test from 'node:test';
import assert from 'node:assert/strict';
import { bolinha, corpoDoClaudeCode, ehClaudeCode, escritaNoChat, podeEnviar, rotaDaMensagem, rotaDeCancelar, textoDoLimite } from './claude-code.mjs';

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

test('escritaNoChat: um interruptor só, o rótulo diz o estado', () => {
  assert.deepEqual([escritaNoChat(false).ligada, escritaNoChat(false).rotulo, escritaNoChat(false).ligar], [false, 'Só leitura', true]);
  assert.deepEqual([escritaNoChat(true).ligada, escritaNoChat(true).rotulo, escritaNoChat(true).ligar], [true, 'Escrita liberada', false]);
  assert.equal(escritaNoChat(undefined).ligada, false);
});

// 7 dez 2026, 12h em São Paulo.
const AGORA = Date.UTC(2026, 11, 7, 15, 0);
const janela = (uso, renovaEm) => ({ uso, renovaEm });

test('textoDoLimite: mesmo dia mostra a hora; outro dia mostra o dia', () => {
  assert.equal(textoDoLimite({ janela: janela(0.34, Date.UTC(2026, 11, 8, 0, 0)), lidoEm: AGORA }, { rotulo: '5h', agora: AGORA }), '5h 34% · renova 21h');
  assert.equal(textoDoLimite({ janela: janela(0.34, Date.UTC(2026, 11, 8, 0, 30)), lidoEm: AGORA }, { rotulo: '5h', agora: AGORA }), '5h 34% · renova 21h30');
  assert.equal(textoDoLimite({ janela: janela(0.65, Date.UTC(2026, 11, 11, 15, 0)), lidoEm: AGORA }, { rotulo: '7d', agora: AGORA }), '7d 65% · renova 11 dez');
});

test('textoDoLimite: leitura com mais de uma hora avisa há quanto tempo', () => {
  const j = janela(0.34, Date.UTC(2026, 11, 8, 0, 0));
  assert.equal(textoDoLimite({ janela: j, lidoEm: AGORA - 2 * 3_600_000 }, { rotulo: '5h', agora: AGORA }), '5h 34% · renova 21h · lido há 2 h');
  assert.equal(textoDoLimite({ janela: j, lidoEm: AGORA - 3_600_000 }, { rotulo: '5h', agora: AGORA }), '5h 34% · renova 21h');
});

test('textoDoLimite: janela sem dado', () => {
  assert.equal(textoDoLimite({ janela: null, lidoEm: AGORA }, { rotulo: '5h', agora: AGORA }), '5h sem dado');
  assert.equal(textoDoLimite({ janela: janela(undefined, undefined) }, { rotulo: '7d', agora: AGORA }), '7d sem dado');
});
