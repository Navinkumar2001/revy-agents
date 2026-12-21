import test from 'node:test';
import assert from 'node:assert/strict';
import { bolinha, corpoDoClaudeCode, corpoDoResumoClaudeCode, ehClaudeCode, podeEnviar, rotaDaMensagem, rotaDeCancelar, rotaDoResumo, textoDoLimite } from './claude-code.mjs';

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
  assert.equal(bolinha({ estado: 'ausente' }).rotulo, 'não instalado');
  // Sem dica do servidor, a dica padrão fala com o dono: sem VPS, sem binário, sem comando.
  for (const estado of ['logado', 'expirou', 'ausente']) assert.doesNotMatch(bolinha({ estado }).dica, /VPS|binário|\/login/, estado);
  for (const torto of [undefined, null, {}, { estado: 'sei lá' }]) { assert.equal(bolinha(torto).chave, 'expirou'); assert.match(bolinha(torto).dica, /login do Claude expirou/); }
});

test('só logado envia; o corpo leva texto, conversa, esforço, anexos e a skill (chamada, como no gateway)', () => {
  assert.equal(podeEnviar({ estado: 'logado' }), true);
  assert.equal(podeEnviar({ estado: 'expirou' }), false);
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', esforco: 'high', anexos: ['a'], skill: 's' }), { texto: 'oi', conversa: 'c', esforco: 'high', anexos: ['a'], skill: 's', chamada: true });
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', anexos: [] }), { texto: 'oi', conversa: 'c' });
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c' }), { texto: 'oi', conversa: 'c' });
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

// Os mesmos casos de contaEfetiva (ops/claude-code/contas.test.mjs): as duas regras não podem divergir.
test('contaDaConversa: escolhida > skill > projeto > padrão, e conta que sumiu vira aviso', async () => {
  const { contaDaConversa } = await import('./claude-code.mjs');
  const contas = [{ nome: 'pessoal' }, { nome: 'trabalho' }, { nome: 'casa' }], padrao = 'trabalho';
  assert.deepEqual(contaDaConversa({ contas, padrao, escolhida: 'casa', skill: 'trabalho', projeto: 'pessoal' }), { conta: 'casa', aviso: null });
  assert.deepEqual(contaDaConversa({ contas, padrao, skill: 'casa', projeto: 'trabalho' }), { conta: 'casa', aviso: null });
  assert.deepEqual(contaDaConversa({ contas, padrao, projeto: 'casa' }), { conta: 'casa', aviso: null });
  assert.deepEqual(contaDaConversa({ contas, padrao }), { conta: 'trabalho', aviso: null });
  assert.deepEqual(contaDaConversa({ contas, padrao, escolhida: '', skill: undefined, projeto: null }), { conta: 'trabalho', aviso: null });
  assert.deepEqual(contaDaConversa({ contas, padrao, escolhida: 'sumiu', skill: 'casa' }), { conta: 'casa', aviso: 'A conta sumiu não existe mais; usando casa.' });
  assert.deepEqual(contaDaConversa({ contas, padrao, escolhida: 'sumiu', skill: 'foi', projeto: 'casa' }), { conta: 'casa', aviso: 'A conta sumiu não existe mais; usando casa.' });
  assert.deepEqual(contaDaConversa({ contas: [{ nome: 'pessoal' }], padrao: 'sumiu' }), { conta: 'pessoal', aviso: 'A conta sumiu não existe mais; usando pessoal.' });
  assert.deepEqual(contaDaConversa({ contas: [{ nome: 'pessoal' }], padrao: 'pessoal', escolhida: 'sumiu' }), { conta: 'pessoal', aviso: 'A conta sumiu não existe mais; usando pessoal.' });
  assert.deepEqual(contaDaConversa({}), { conta: 'pessoal', aviso: null });
});

test('corpoDoClaudeCode leva a conta só quando vem; rotuloDaConta mostra o uso das janelas lidas', async () => {
  const { corpoDoClaudeCode, rotuloDaConta } = await import('./claude-code.mjs');
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', esforco: 'high', conta: 'trabalho' }), { texto: 'oi', conversa: 'c', esforco: 'high', conta: 'trabalho' });
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c' }), { texto: 'oi', conversa: 'c' });
  assert.equal(rotuloDaConta({ nome: 'trabalho', limites: { janelas: { cincoHoras: { uso: 0.34, renovaEm: 1 }, seteDias: { uso: 0.651, renovaEm: 2 } } } }), 'trabalho · 5 horas: 34% usado · semana: 65% usado');
  assert.equal(rotuloDaConta({ nome: 'casa', limites: null }), 'casa');
});

test('Claude Code (DeepSeek): é Claude Code (mesma rota), mas sem conta; o corpo leva o modelo só quando não é o de sempre', async () => {
  const { ehClaudeCode, usaConta, rotaDaMensagem, corpoDoClaudeCode } = await import('./claude-code.mjs');
  assert.ok(ehClaudeCode('claude-code-deepseek'));
  assert.equal(rotaDaMensagem('claude-code-deepseek'), '/api/claude-code/mensagem');
  assert.ok(usaConta('claude-code') && !usaConta('claude-code-deepseek'));
  assert.equal(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', modelo: 'claude-code-deepseek' }).modelo, 'claude-code-deepseek');
  assert.equal(Object.hasOwn(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', modelo: 'claude-code' }), 'modelo'), false);
});

test('Claude Code leva skill, projeto e resumo como o chat do agente; agente de id inventado vai junto', () => {
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', agente: 'zeta-inventado', skill: 'anotar', projeto: 'casa-lima', resumo: 'antes: x' }),
    { texto: 'oi', conversa: 'c', agente: 'zeta-inventado', skill: 'anotar', chamada: true, projeto: 'casa-lima', resumo: 'antes: x' });
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', skill: null, projeto: undefined, resumo: '' }), { texto: 'oi', conversa: 'c' });
});

test('resumir: Claude Code tem rota própria e leva conversa, agente, conta e modelo', () => {
  for (const ref of ['claude-code', 'claude-code-deepseek', 'claude-code-ember']) assert.equal(rotaDoResumo(ref), '/api/claude-code/resumir');
  assert.equal(rotaDoResumo('anthropic/claude-opus-5-5'), '/api/agente/resumir');
  assert.equal(rotaDoResumo(null), '/api/agente/resumir');
  assert.deepEqual(corpoDoResumoClaudeCode({ conversa: 'c', agente: 'zeta-inventado', conta: 'trabalho', modelo: 'claude-code' }), { conversa: 'c', agente: 'zeta-inventado', conta: 'trabalho' });
  assert.deepEqual(corpoDoResumoClaudeCode({ conversa: 'c', modelo: 'claude-code-ember' }), { conversa: 'c', modelo: 'claude-code-ember' });
});
