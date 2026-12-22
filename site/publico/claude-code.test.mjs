import test from 'node:test';
import assert from 'node:assert/strict';
import { bolinha, corpoDoClaudeCode, ehClaudeCode, podeEnviar, rotaDaMensagem, rotaDeCancelar, textoDoLimite } from './claude-code.mjs';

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

test('corpoDoClaudeCode leva a conta só quando vem; usoDaConta dá a porcentagem de cada janela, sem número velho nem 0% inventado', async () => {
  const { corpoDoClaudeCode, usoDaConta } = await import('./claude-code.mjs');
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c', esforco: 'high', conta: 'trabalho' }), { texto: 'oi', conversa: 'c', esforco: 'high', conta: 'trabalho' });
  assert.deepEqual(corpoDoClaudeCode({ texto: 'oi', conversa: 'c' }), { texto: 'oi', conversa: 'c' });
  const janelas = { cincoHoras: { uso: 0.34, renovaEm: 100 }, seteDias: { uso: 0.651, renovaEm: 900 } };
  assert.deepEqual(usoDaConta({ nome: 'trabalho', limites: { janelas } }, 50), { nome: 'trabalho', cincoHoras: 34, semana: 65 });
  assert.deepEqual(usoDaConta({ nome: 'trabalho', limites: { janelas } }, 100), { nome: 'trabalho', cincoHoras: null, semana: 65 }, 'a janela de 5 horas já renovou');
  assert.deepEqual(usoDaConta({ nome: 'casa', limites: null }), { nome: 'casa', cincoHoras: null, semana: null });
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

test('bolinha: quem nunca entrou não lê "expirou"', () => {
  const b = bolinha({ estado: 'expirou', nunca: true });
  assert.equal(b.chave, 'expirou'); assert.equal(b.rotulo, 'ainda não entrou'); assert.match(b.dica, /Configurações/);
});

test('versões do Claude: o ref com versão usa a conta e a rota do Claude, vai no corpo e é achado no item dele', async () => {
  const { acharModelo, corpoDoClaudeCode, ehClaudeCode, usaConta } = await import('./claude-code.mjs');
  const lista = [{ ref: 'claude-code-deepseek' }, { ref: 'claude-code', versoes: [{ ref: 'claude-code:opus' }, { ref: 'claude-code:haiku' }] }];
  for (const ref of ['claude-code', 'claude-code:haiku']) { assert.ok(usaConta(ref) && ehClaudeCode(ref), ref); assert.equal(acharModelo(lista, ref), lista[1]); }
  assert.equal(usaConta('claude-code-deepseek'), false);
  for (const ref of ['claude-code:gpt', 'opus', null, undefined]) assert.equal(acharModelo(lista, ref), undefined, String(ref));
  assert.equal(corpoDoClaudeCode({ texto: 'a', conversa: 'b', modelo: 'claude-code:haiku' }).modelo, 'claude-code:haiku');
});
