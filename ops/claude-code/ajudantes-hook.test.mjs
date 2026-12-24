import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPO_MAX_DO_TURNO_MS } from './tempo-do-turno.mjs';

const HOOK = fileURLToPath(new URL('./ajudantes-hook.mjs', import.meta.url));
const SESSAO = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';

function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'ajud-')); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); return p; }
const chamar = (dir, entrada, extra = []) => {
  const r = spawnSync(process.execPath, [HOOK, '--pasta', dir, ...extra], { input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada), encoding: 'utf8' });
  return { negou: r.status === 2, motivo: r.stderr.trim(), status: r.status };
};
const inicio = (id, extra = {}) => ({ hook_event_name: 'PreToolUse', session_id: SESSAO, tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'x', prompt: 'y' }, ...extra });
const fim = (id, evento = 'PostToolUse') => ({ hook_event_name: evento, session_id: SESSAO, tool_name: 'Agent', tool_use_id: id, tool_input: {} });

test('quatro ajudantes abertos: o quinto é negado com motivo; um termina e o próximo passa', (t) => {
  const dir = pasta(t);
  for (const id of ['a1', 'a2', 'a3', 'a4']) assert.equal(chamar(dir, inicio(id)).negou, false, id);
  const quinto = chamar(dir, inicio('a5'));
  assert.equal(quinto.negou, true);
  assert.equal(quinto.motivo, 'Já há 4 ajudantes rodando nesta conversa. Espere um terminar.');
  assert.equal(chamar(dir, fim('a2')).negou, false);
  assert.equal(chamar(dir, inicio('a6')).negou, false);
  // Ajudante que falhou também libera a vaga.
  assert.equal(chamar(dir, fim('a3', 'PostToolUseFailure')).negou, false);
  assert.equal(chamar(dir, inicio('a7')).negou, false);
});

test('a conta é por conversa: outra conversa abre os seus quatro', (t) => {
  const dir = pasta(t);
  for (const id of ['a1', 'a2', 'a3', 'a4']) chamar(dir, inicio(id));
  for (const id of ['b1', 'b2', 'b3', 'b4']) assert.equal(chamar(dir, inicio(id, { session_id: '8d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f' })).negou, false, id);
});

test('ajudante não abre outro ajudante (Agent ou Task com agent_id)', (t) => {
  const dir = pasta(t);
  for (const tool_name of ['Agent', 'Task']) {
    const r = chamar(dir, inicio('n1', { tool_name, agent_id: 'ag-1', agent_type: 'general-purpose' }));
    assert.equal(r.negou, true, tool_name);
    assert.equal(r.motivo, 'Ajudante não abre outro ajudante.');
  }
});

test('ajudante em segundo plano é negado: a resposta espera todos dentro do turno', (t) => {
  const r = chamar(pasta(t), inicio('bg', { tool_input: { description: 'x', prompt: 'y', run_in_background: true } }));
  assert.equal(r.negou, true);
  assert.match(r.motivo, /run_in_background/);
});

test('fork é negado mesmo sem run_in_background, e não ocupa vaga; os outros tipos passam', (t) => {
  const dir = pasta(t), de = (subagent_type) => ({ tool_input: { description: 'x', prompt: 'y', subagent_type } });
  for (const id of ['f1', 'f2', 'f3', 'f4', 'f5']) {
    const r = chamar(dir, inicio(id, de('fork')));
    assert.equal(r.negou, true);
    assert.match(r.motivo, /segundo plano.*general-purpose/);
  }
  for (const [id, tipo] of [['a1', 'general-purpose'], ['a2', 'Explore']]) assert.equal(chamar(dir, inicio(id, de(tipo))).negou, false, tipo);
});

test('vaga presa por um claude que morreu some depois do teto do turno; antes dele segue contando', (t) => {
  const dir = pasta(t);
  for (const id of ['a1', 'a2', 'a3', 'a4']) chamar(dir, inicio(id));
  const recente = new Date(Date.now() - 31 * 60_000);
  for (const f of readdirSync(join(dir, SESSAO))) utimesSync(join(dir, SESSAO, f), recente, recente);
  assert.equal(chamar(dir, inicio('a5')).negou, true, 'turno de 31 min ainda está vivo');
  const velho = new Date(Date.now() - TEMPO_MAX_DO_TURNO_MS - 60_000);
  for (const f of readdirSync(join(dir, SESSAO))) utimesSync(join(dir, SESSAO, f), velho, velho);
  assert.equal(chamar(dir, inicio('a5')).negou, false);
});

test('outra tool passa sem mexer na conta; entrada ilegível ou id estranho nega', (t) => {
  const dir = pasta(t);
  assert.equal(chamar(dir, { ...inicio('r1'), tool_name: 'Read' }).negou, false);
  assert.equal(chamar(dir, '{').negou, true);
  assert.equal(chamar(dir, inicio('../../x')).negou, true);
  assert.equal(chamar(dir, inicio('a1', { session_id: '../x' })).negou, true);
});

test('--limite troca o teto (etapa do card): seis passam, o sétimo é negado com o número dele', (t) => {
  const dir = pasta(t), seis = ['--limite', '6'];
  for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) assert.equal(chamar(dir, inicio(id), seis).negou, false, id);
  const setimo = chamar(dir, inicio('c7'), seis);
  assert.equal(setimo.negou, true);
  assert.equal(setimo.motivo, 'Já há 6 ajudantes rodando nesta conversa. Espere um terminar.');
  assert.equal(chamar(dir, fim('c1'), seis).negou, false);
  assert.equal(chamar(dir, inicio('c8'), seis).negou, false);
});

test('--limite ilegível nega todo ajudante (fail-closed), mas o fim ainda libera a vaga', (t) => {
  const dir = pasta(t);
  for (const [n, v] of ['0', '-1', 'abc', '6;x', '', '100'].entries()) {
    const r = chamar(dir, inicio(`x${n}`), ['--limite', v]);
    assert.equal(r.negou, true, v);
    assert.equal(r.motivo, 'ajudantes: limite ilegível.');
  }
  chamar(dir, inicio('ok'));
  assert.equal(chamar(dir, fim('ok'), ['--limite', 'abc']).negou, false);
  assert.deepEqual(readdirSync(join(dir, SESSAO)), []);
});
