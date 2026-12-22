import test from 'node:test';
import assert from 'node:assert/strict';
import { ehFalhaDoGateway, falhaDefinitiva, fraseDaFalhaDefinitiva, nomeDoModelo } from './falha-do-modelo.mjs';

// Os textos como cada motor os devolve (20 dez 2026): o OpenClaw sem e com o remendo do 410, o Claude Code e o corpo cru.
const OPENCLAW_410 = '⚠️ opencode-go/muse-ember-1.1-free request failed (request timed out, HTTP 410). This is usually temporary — try again shortly.';
const OPENCLAW_REMENDADO = '⚠️ opencode-go/muse-ember-1.1-free request failed (model not found, HTTP 410).';
const CLAUDE_CODE_410 = 'API Error: 410 {"error":{"message":"Model muse-ember-1.1-free has been deprecated. Use muse-ember-1.1 instead."}}';
const CRU_410 = '410 Model muse-ember-1.1-free has been deprecated. Use muse-ember-1.1 instead.';

test('4xx definitivo: 404 e 410 são modelo fora do ar; 401 e 403, acesso; 400, pedido', () => {
  for (const t of [OPENCLAW_410, OPENCLAW_REMENDADO, CLAUDE_CODE_410, CRU_410, 'API Error: 404 model_not_found']) assert.equal(falhaDefinitiva(t), 'fora', t);
  assert.equal(falhaDefinitiva('⚠️ opencode-go/x request failed (authentication failed, HTTP 401). Re-authenticate the provider and try again.'), 'acesso');
  assert.equal(falhaDefinitiva('API Error: 403 forbidden'), 'acesso');
  assert.equal(falhaDefinitiva('API Error: 400 {"error":{"message":"bad"}}'), 'pedido');
});

test('429, 5xx, rede e número solto no texto não são definitivos (o motor repete ou é outra falha)', () => {
  for (const t of [
    '⚠️ opencode-go/x request failed (rate limited, HTTP 429). This is usually temporary — try again shortly.',
    'API Error: 529 overloaded', 'API Error: 500 internal', '⚠️ opencode-go/x request failed (provider internal error, HTTP 503).',
    'fetch failed: ECONNRESET', 'O site respondeu HTTP 404 na página que o agente abriu', 'Tool crashed: ENOSPC', 'Error: file does not exist', '', null,
  ]) assert.equal(falhaDefinitiva(t), null, String(t));
});

test('o nome é o do seletor, para todo motor; fora dele, o da lista; sem nada, "modelo"', () => {
  const env = {};
  assert.equal(nomeDoModelo('opencode-go/muse-ember-1.1', env), 'Ember');
  assert.equal(nomeDoModelo('claude-code-ember', env), 'Ember');
  assert.equal(nomeDoModelo('opencode-go/deepseek-v4.1-flash', env), 'DeepSeek');
  assert.equal(nomeDoModelo('claude-code-deepseek', env), 'DeepSeek');
  assert.equal(nomeDoModelo('claude-code', env), 'Claude');
  assert.equal(nomeDoModelo('opencode-go/mimo-v2.6-flash', env), 'MiMo V2.6 Flash');
  assert.equal(nomeDoModelo('zq-modelo-inventado', env), 'modelo');
  assert.equal(nomeDoModelo(undefined, env), 'modelo');
});

test('frase de produto: diz o modelo que falhou e o que fazer; Claude só quando é o Claude', () => {
  assert.equal(fraseDaFalhaDefinitiva(OPENCLAW_410, 'opencode-go/muse-ember-1.1', {}), 'O Ember saiu do ar. Escolha outro no seletor.');
  assert.equal(fraseDaFalhaDefinitiva(CLAUDE_CODE_410, 'claude-code-ember', {}), 'O Ember saiu do ar. Escolha outro no seletor.');
  assert.equal(fraseDaFalhaDefinitiva('API Error: 404 model not found', 'claude-code', {}), 'O Claude saiu do ar. Escolha outro no seletor.');
  assert.match(fraseDaFalhaDefinitiva('API Error: 403 forbidden', 'claude-code-deepseek', {}), /^O DeepSeek recusou o acesso\./);
  assert.equal(fraseDaFalhaDefinitiva('API Error: 529 overloaded', 'claude-code-ember', {}), null);
  for (const f of [fraseDaFalhaDefinitiva(OPENCLAW_410, 'opencode-go/muse-ember-1.1', {}), fraseDaFalhaDefinitiva('API Error: 400 x', 'claude-code-deepseek', {})]) assert.doesNotMatch(f, /Claude|OpenClaw|OpenCode|HTTP|410|400/);
});

// Os textos do claude 2.1.354 quando a conta não tem o modelo pedido no --model.
test('Claude com versão: a frase diz qual falhou, também com o texto do próprio claude', () => {
  assert.equal(nomeDoModelo('claude-code:opus', {}), 'Claude Opus');
  assert.equal(nomeDoModelo('sonnet', {}), 'Claude Sonnet', 'o card roda perguntas, testes e revisão no alias');
  assert.equal(fraseDaFalhaDefinitiva('API Error: 404 model not found', 'claude-code:fable', {}), 'O Claude Fable saiu do ar. Escolha outro no seletor.');
  for (const t of ['API Error: 403 forbidden', "There's an issue with the selected model (claude-fable-5-2). It may not exist or you may not have access to it. Run /model to pick a different model.", 'Claude Fable is not available with the Claude Pro plan. If you have updated your subscription plan recently, run /logout and /login for the plan to take effect.']) {
    assert.match(fraseDaFalhaDefinitiva(t, 'claude-code:fable', {}), /^O Claude Fable recusou o acesso\..*escolha outro no seletor\.$/, t);
  }
});

test('o aviso do OpenClaw no lugar da fala é falha, não resposta', () => {
  assert.equal(ehFalhaDoGateway(OPENCLAW_410), true);
  assert.equal(ehFalhaDoGateway('⚠️ LLM request failed: provider rejected the request schema or tool payload.'), true);
  assert.equal(ehFalhaDoGateway('⚠️ Atenção: o relatório saiu com 2 erros.'), false);
  assert.equal(ehFalhaDoGateway('O pedido falhou ontem, request failed (HTTP 410) segundo o log.'), false);
});
