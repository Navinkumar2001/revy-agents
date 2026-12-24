import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarLimitesProvedores, lerUsoOpencode, janelasDoClaude, URL_USO_OPENCODE, lerContaDoMenu, gravarContaDoMenu } from './limites-provedores.mjs';

const agora = Date.UTC(2026, 11, 17, 12, 0);
const h = 3_600_000;

test('lerUsoOpencode lê o formato do console (percent usado e resetsAt)', () => {
  const corpo = { usage: {
    rolling: { status: 'ok', percent: 3, resetsAt: new Date(agora + 4 * h).toISOString() },
    weekly: { status: 'ok', percent: 17, resetsAt: new Date(agora + 120 * h).toISOString() },
    monthly: { status: 'rate-limited', percent: 100, resetsAt: new Date(agora + 300 * h).toISOString() },
  } };
  assert.deepEqual(lerUsoOpencode(corpo, agora), [
    { id: 'sessao', uso: 0.03, renovaEm: agora + 4 * h },
    { id: 'semana', uso: 0.17, renovaEm: agora + 120 * h },
    { id: 'mes', uso: 1, renovaEm: agora + 300 * h },
  ]);
});

test('lerUsoOpencode aceita os nomes prováveis e resetInSec', () => {
  const corpo = { rolling5h: { usagePercent: 19.5, resetInSec: 7200 }, weekly: { usedPercent: '29.7', resetInSec: 3600 } };
  assert.deepEqual(lerUsoOpencode(corpo, agora), [
    { id: 'sessao', uso: 0.195, renovaEm: agora + 2 * h },
    { id: 'semana', uso: 0.297, renovaEm: agora + h },
  ]);
});

test('lerUsoOpencode descarta janela torta e devolve null sem nenhuma válida', () => {
  assert.deepEqual(lerUsoOpencode({ usage: { rolling: { percent: 150 }, weekly: { percent: 10 }, monthly: 'x' } }, agora), [{ id: 'semana', uso: 0.1, renovaEm: null }]);
  for (const ruim of [null, 'oi', [], {}, { usage: {} }, { type: 'error', error: { message: 'x' } }]) assert.equal(lerUsoOpencode(ruim, agora), null);
});

test('janelasDoClaude: janela que já renovou sai vencida, sem medida', () => {
  const reg = { janelas: { cincoHoras: { uso: 0.4, renovaEm: agora - h }, seteDias: { uso: 0.6, renovaEm: agora + 50 * h } } };
  assert.deepEqual(janelasDoClaude(reg, agora), [{ id: 'sessao', uso: null, renovaEm: agora - h, vencida: true }, { id: 'semana', uso: 0.6, renovaEm: agora + 50 * h }]);
  assert.equal(janelasDoClaude({ janelas: { cincoHoras: { uso: 2, renovaEm: agora } } }, agora), null);
  assert.equal(janelasDoClaude(undefined, agora), null);
});

function resposta(corpo, status = 200) { return { ok: status < 300, status, json: async () => corpo }; }
const corpoOk = { usage: { rolling: { status: 'ok', percent: 10, resetsAt: new Date(agora + h).toISOString() } } };

test('ler: OpenCode com chave só no cabeçalho; pedir o uso devolve o guardado, e só atualizar relê (depois de 30 s)', async () => {
  let t = agora; const pedidos = [];
  const buscar = async (url, op) => { pedidos.push({ url, op }); return resposta(corpoOk); };
  const lim = criarLimitesProvedores({ raiz: 'x', env: { OPENCODE_API_KEY: ' sk-teste ' }, buscar, agora: () => t, lerLimites: () => ({}), lerContas: () => ({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }] }) });
  const r = await lim.ler();
  assert.equal(pedidos[0].url, URL_USO_OPENCODE);
  assert.equal(pedidos[0].op.headers.authorization, 'Bearer sk-teste');
  assert.ok(pedidos[0].op.signal);
  assert.deepEqual(r.provedores.map((p) => p.id), ['claude', 'opencode']);
  assert.equal(JSON.stringify(r).includes('sk-teste'), false);
  t += 10_000; await lim.ler({ atualizar: true }); assert.equal(pedidos.length, 1);
  t += 25_000; await lim.ler({ atualizar: true }); assert.equal(pedidos.length, 2);
  // Uma aba aberta a noite toda repete a consulta: nenhuma leitura sai por causa dela.
  for (let i = 0; i < 8 * 60; i++) { t += 60_000; await lim.ler(); }
  assert.equal(pedidos.length, 2);
  assert.equal(lim.opencode().lidoEm, agora + 35_000, 'a idade é a da última leitura de verdade');
});

test('OpenCode: leitura que falha mantém o número e a hora de antes; a janela que já renovou sai vencida, sem número velho', async () => {
  let t = agora, fora = false;
  const lim = criarLimitesProvedores({ raiz: 'x', env: { OPENCODE_API_KEY: 'k' }, agora: () => t, lerLimites: () => ({}), lerContas: () => ({ contas: [] }),
    buscar: async () => (fora ? resposta({}, 503) : resposta(corpoOk)) });
  assert.deepEqual(lim.opencode(), { lidoEm: null }, 'com a chave e ainda sem leitura');
  await lim.ler();
  fora = true; t += 10 * 60_000;
  const [oc] = (await lim.ler({ atualizar: true })).provedores;
  assert.deepEqual(oc.contas[0], { conta: null, janelas: [{ id: 'sessao', uso: 0.1, renovaEm: agora + h }], lidoEm: agora });
  t += h;
  assert.deepEqual((await lim.ler()).provedores[0].contas[0].janelas, [{ id: 'sessao', uso: null, renovaEm: agora + h, vencida: true }]);
  assert.equal(criarLimitesProvedores({ raiz: 'x', env: {}, agora: () => t }).opencode(), null, 'sem a chave, não há OpenCode para ler');
});

test('ler: sem chave, o OpenCode fica de fora e nada é lido', async () => {
  let chamou = false;
  const lim = criarLimitesProvedores({ raiz: 'x', agora: () => agora, lerLimites: () => ({}), lerContas: () => ({ contas: [] }), env: {}, buscar: async () => { chamou = true; } });
  assert.deepEqual((await lim.ler()).provedores, []);
  assert.equal(chamou, false);
});

test('OpenCode: a primeira leitura depois de reiniciar falha e o item fica, sem leitura; a consulta da tela não relê, o atualizar sim', async () => {
  for (const falha of [async () => resposta({ type: 'error' }, 401), async () => resposta({ oi: 1 }), async () => { throw new Error('timeout'); }]) {
    let t = agora, fora = true, pedidos = 0;
    const lim = criarLimitesProvedores({ raiz: 'x', agora: () => t, lerLimites: () => ({}), lerContas: () => ({ contas: [] }), env: { OPENCODE_API_KEY: 'k' }, buscar: async () => { pedidos++; return fora ? falha() : resposta(corpoOk); } });
    const vazio = [{ id: 'opencode', nome: 'OpenCode Go', contas: [{ conta: null, janelas: [], lidoEm: null }] }];
    assert.deepEqual((await lim.ler()).provedores, vazio);
    fora = false; t += 60_000;
    assert.deepEqual((await lim.ler()).provedores, vazio);
    assert.equal(pedidos, 1, 'sem uso, a aba aberta não lê');
    assert.deepEqual((await lim.ler({ atualizar: true })).provedores[0].contas, [{ conta: null, janelas: [{ id: 'sessao', uso: 0.1, renovaEm: agora + h }], lidoEm: t }]);
  }
});

test('ler: Claude com a conta padrão primeiro, só contas registradas (sem leitura entra vazia), e some com o Claude Code desligado', async () => {
  const lerLimites = () => ({
    pessoal: { janelas: { cincoHoras: { uso: 0.1, renovaEm: agora + h } }, lidoEm: agora - 60_000 },
    trabalho: { janelas: { cincoHoras: { uso: 0.5, renovaEm: agora + h }, seteDias: { uso: 0.2, renovaEm: agora + 90 * h } }, lidoEm: agora },
    apagada: { janelas: { cincoHoras: { uso: 0.9, renovaEm: agora + h } }, lidoEm: agora },
    vazia: {},
  });
  const lerContas = () => ({ padrao: 'trabalho', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }, { nome: 'vazia' }] });
  const lim = criarLimitesProvedores({ raiz: 'x', env: {}, agora: () => agora, lerLimites, lerContas });
  const r = await lim.ler();
  assert.equal(r.provedores.length, 1);
  assert.equal(r.provedores[0].id, 'claude');
  assert.deepEqual(r.provedores[0].contas.map((c) => c.conta), ['trabalho', 'pessoal', 'vazia']);
  assert.deepEqual(r.provedores[0].contas[2].janelas, []);
  assert.equal(r.provedores[0].atualizavel, true);
  assert.deepEqual((await lim.ler({ claudeLigado: false })).provedores, []);
});

test('ler: conta sem leitura ainda aparece vazia (o cartão lê ao abrir); sem conta nenhuma, o Claude some', async () => {
  const lim = criarLimitesProvedores({ raiz: 'x', env: {}, agora: () => agora, lerLimites: () => ({}), lerContas: () => ({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }] }) });
  const [p] = (await lim.ler()).provedores;
  assert.equal(p.id, 'claude');
  assert.deepEqual(p.contas, [{ conta: 'pessoal', janelas: [], lidoEm: null }]);
  const sem = criarLimitesProvedores({ raiz: 'x', env: {}, agora: () => agora, lerLimites: () => ({}), lerContas: () => ({ padrao: 'pessoal', contas: [] }) });
  assert.deepEqual((await sem.ler()).provedores, []);
});

test('conta do menu: a escolhida, ou a padrão quando não há escolha ou a escolhida foi removida', async () => {
  const lerLimites = () => ({ pessoal: { janelas: { cincoHoras: { uso: 0.1, renovaEm: agora + h } }, lidoEm: agora }, pessoal1: { janelas: { cincoHoras: { uso: 0.7, renovaEm: agora + h } }, lidoEm: agora } });
  const lerContas = () => ({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'pessoal1' }] });
  const com = (menu) => criarLimitesProvedores({ raiz: 'x', env: {}, agora: () => agora, lerLimites, lerContas, lerMenu: () => menu }).ler().then((r) => r.provedores[0]);
  assert.equal((await com('pessoal1')).menu, 'pessoal1');
  assert.equal((await com('pessoal1')).padrao, 'pessoal');
  assert.equal((await com(null)).menu, 'pessoal');
  assert.equal((await com('apagada')).menu, 'pessoal');
});

test('gravarContaDoMenu e lerContaDoMenu usam estado/claude-code/limites-menu.json', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'limites-menu-'));
  try {
    assert.equal(lerContaDoMenu(raiz), null);
    gravarContaDoMenu(raiz, 'pessoal1');
    assert.equal(lerContaDoMenu(raiz), 'pessoal1');
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});
