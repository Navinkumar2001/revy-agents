import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { snapshot } from './estado.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const AGORA = Date.parse('2026-10-10T15:00:00Z');
const MIN = 60 * 1000;
const TG = { TELEGRAM_BOT_TOKEN: '1:SEGREDO_TOKEN' };
const EMAIL = { ...TG, ALERTA_PARA: 'gustavo@exemplo.com', ALERTA_SMTP_HOST: 'smtp.exemplo.com', ALERTA_SMTP_USUARIO: 'agente@exemplo.com', ALERTA_SMTP_SENHA: 'SEGREDO_SENHA' };

// Pasta com git e a última rodada das rotinas `haMin` minutos atrás (null: nunca rodaram).
function raiz(t, haMin = 3) {
  const r = mkdtempSync(join(tmpdir(), 'saude-'));
  t.after(() => rmSync(r, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', r]);
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  if (haMin !== null) writeFileSync(join(r, '.git/brain-crons-estado.json'), JSON.stringify({ ultimaRodada: AGORA - haMin * MIN }));
  return r;
}

const pronto = async () => ({ json: async () => ({ ready: true, failing: [] }) });
const falhando = (...nomes) => async () => ({ json: async () => ({ ready: false, failing: nomes }) });
const caido = async () => { throw new Error('ECONNREFUSED 127.0.0.1:18789'); };

async function saude(t, { haMin, buscar = pronto, ambiente = EMAIL } = {}) {
  return (await snapshot({ raiz: raiz(t, haMin), agora: AGORA, buscar, ambiente })).saude;
}
const item = (s, id) => s.itens.find(i => i.id === id);
const resumoDe = s => s.itens.map(i => [i.id, i.estado, i.texto]);

test('saúde: tudo funcionando', async t => {
  const s = await saude(t);
  assert.equal(s.estado, 'ok');
  assert.equal(s.resumo, 'Tudo funcionando');
  assert.deepEqual(s.itens.map(i => [i.id, i.nome]), [['agente', 'Agente'], ['telegram', 'Telegram'], ['rotinas', 'Rotinas automáticas'], ['avisos', 'Avisos']]);
  assert.deepEqual(resumoDe(s), [
    ['agente', 'ok', 'Respondendo'],
    ['telegram', 'ok', 'Sem falha detectada'],
    ['rotinas', 'ok', 'Última verificação há 3 min'],
    ['avisos', 'ok', 'Ligados'],
  ]);
  assert.equal(item(await saude(t, { haMin: 0 }), 'rotinas').texto, 'Última verificação há menos de 1 min');
});

test('saúde: agente fora do ar deixa o Telegram sem informação', async t => {
  const s = await saude(t, { buscar: caido });
  assert.deepEqual(resumoDe(s).slice(0, 2), [
    ['agente', 'problema', 'Fora do ar. Avise o Gustavo.'],
    ['telegram', 'sem-informacao', 'Sem informação'],
  ]);
  assert.equal(s.estado, 'problema');
  assert.equal(s.resumo, 'Atenção: 1 problema');
  assert.equal(item(s, 'rotinas').estado, 'ok');
});

test('saúde: Telegram sem conexão com o agente respondendo', async t => {
  const s = await saude(t, { buscar: falhando('telegram') });
  assert.deepEqual(resumoDe(s).slice(0, 2), [
    ['agente', 'ok', 'Respondendo'],
    ['telegram', 'problema', 'Sem conexão com o Telegram. Avise o Gustavo.'],
  ]);
  assert.equal(s.resumo, 'Atenção: 1 problema');
});

test('saúde: agente iniciando ou com outra parte falhando fica em atenção', async t => {
  for (const buscar of [falhando(), falhando('startup-sidecars')]) {
    const s = await saude(t, { buscar });
    assert.deepEqual(resumoDe(s).slice(0, 2), [
      ['agente', 'atencao', 'Iniciando ou instável. Se continuar assim, avise o Gustavo.'],
      ['telegram', 'sem-informacao', 'Sem informação'],
    ]);
    assert.equal(s.estado, 'atencao');
    assert.equal(s.resumo, 'Atenção: 1 problema');
  }
  const os2 = await saude(t, { buscar: falhando('startup-sidecars', 'telegram') });
  assert.equal(item(os2, 'agente').estado, 'atencao');
  assert.equal(item(os2, 'telegram').estado, 'problema');
  assert.equal(os2.estado, 'problema');
  assert.equal(os2.resumo, 'Atenção: 2 problemas');
});

test('saúde: rotinas paradas mostram desde quando, no horário de São Paulo', async t => {
  const s = await saude(t, { haMin: 45 });
  assert.deepEqual(resumoDe(s)[2], ['rotinas', 'problema', 'Paradas desde 10/10, 11:15. Avise o Gustavo.']);
  assert.equal(s.resumo, 'Atenção: 1 problema');
});

test('saúde: rotinas que nunca rodaram', async t => {
  const s = await saude(t, { haMin: null });
  assert.deepEqual(resumoDe(s)[2], ['rotinas', 'atencao', 'Ainda não foram ligadas.']);
  assert.equal(s.estado, 'atencao');
  // Pasta sem git: não há onde ler a última rodada, e isso não derruba o snapshot.
  const semGit = mkdtempSync(join(tmpdir(), 'saude-sem-git-'));
  t.after(() => rmSync(semGit, { recursive: true, force: true }));
  const e = await snapshot({ raiz: semGit, agora: AGORA, buscar: pronto, ambiente: EMAIL });
  assert.equal(item(e.saude, 'rotinas').texto, 'Ainda não foram ligadas.');
});

test('saúde: avisos não configurados (sem email e sem grupo do Telegram)', async t => {
  for (const ambiente of [TG, { ...EMAIL, ALERTA_SMTP_SENHA: ' ' }]) {
    const s = await saude(t, { ambiente });
    assert.deepEqual(resumoDe(s)[3], ['avisos', 'atencao', 'Ainda não configurados.']);
    assert.equal(s.resumo, 'Atenção: 1 problema');
  }
});

test('saúde: os avisos ficam ligados com o grupo do Telegram, mesmo sem email', async t => {
  const r = raiz(t);
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true, telegram: { id: 1, grupo: -100, topicos: { alertas: 7 } } } }));
  const s = (await snapshot({ raiz: r, agora: AGORA, buscar: pronto, ambiente: TG })).saude;
  assert.deepEqual(resumoDe(s)[3], ['avisos', 'ok', 'Ligados']);
  // Telegram sem o tópico alertas e sem email: nada chega.
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true, telegram: { id: 1, grupo: -100 } } }));
  const sem = (await snapshot({ raiz: r, agora: AGORA, buscar: pronto, ambiente: TG })).saude;
  assert.deepEqual(resumoDe(sem)[3], ['avisos', 'atencao', 'Ainda não configurados.']);
});

test('saúde: consulta que quebra de qualquer jeito vira problema, nunca exceção', async t => {
  const quebrados = [
    () => { throw new TypeError('SEGREDO_SINCRONO'); },
    async () => ({ json: async () => { throw new SyntaxError('SEGREDO_JSON'); } }),
    async () => ({ json: async () => null }),
    async () => null,
  ];
  for (const buscar of quebrados) {
    const s = await saude(t, { buscar });
    assert.equal(item(s, 'agente').estado, 'problema');
    assert.equal(item(s, 'telegram').estado, 'sem-informacao');
    assert.ok(!JSON.stringify(s).includes('SEGREDO'));
  }
});

test('saúde: nenhum termo técnico chega à tela, em nenhum estado', async t => {
  const cenarios = [
    {},
    { buscar: caido },
    { buscar: falhando('telegram') },
    { buscar: falhando('startup-sidecars') },
    { buscar: falhando() },
    { haMin: 45 },
    { haMin: null },
    { ambiente: {} },
    { buscar: caido, haMin: 45, ambiente: {} },
  ];
  for (const cenario of cenarios) {
    const s = await saude(t, cenario);
    const texto = JSON.stringify(s).toLowerCase();
    for (const termo of ['readyz', 'gateway', 'sidecar', 'timer', '127.0.0.1', 'alerta_', 'cron', 'smtp', 'http', '18789', 'econnrefused', 'exemplo.com', 'segredo', 'detalhe', '.json', '.git'])
      assert.ok(!texto.includes(termo), `${termo} em ${texto}`);
    assert.equal(s.itens.length, 4);
    for (const i of s.itens) {
      assert.deepEqual(Object.keys(i), ['id', 'nome', 'estado', 'texto']);
      assert.ok(['ok', 'atencao', 'problema', 'sem-informacao'].includes(i.estado));
    }
  }
});

test('saúde: o servidor repassa a consulta injetada e entrega o bloco em /api/estado', async t => {
  const { criarServidor } = await import('./server.mjs');
  const chamadas = [];
  const s = criarServidor({ raiz: raiz(t), senha: 'uma-senha', agora: () => AGORA, buscar: async url => { chamadas.push(url); return pronto(); } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'uma-senha' }) });
  const headers = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const estado = await (await fetch(url + '/api/estado', { headers })).json();
  assert.equal(chamadas.length, 1);
  assert.equal(estado.saude.itens[0].texto, 'Respondendo');
  const pagina = await (await fetch(url + '/', { headers })).text();
  // Saúde é aba do Painel, logo depois de Consumo.
  assert.ok(pagina.indexOf('data-s="consumo"') > 0 && pagina.indexOf('data-s="consumo"') < pagina.indexOf('data-s="saude"'));
});

test('saúde: Telegram sem token fica em atenção e sem pedir nada ao agente', async t => {
  const s = await saude(t, { ambiente: { ...EMAIL, TELEGRAM_BOT_TOKEN: ' ' } });
  assert.deepEqual(resumoDe(s)[1], ['telegram', 'atencao', 'Ainda não configurado. Avise o Gustavo.']);
  assert.equal(s.resumo, 'Atenção: 1 problema');
});

test('com o estado do Telegram conferido pelo painel, o item afirma o que foi lido', async () => {
  const { snapshot } = await import('./estado.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const raiz = mkdtempSync(join(tmpdir(), 'saude-canal-'));
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, telegram: { id: 1 } } }));
  const pronto = async () => ({ json: async () => ({ ready: true, failing: [] }) });
  const item = async (telegram, buscar = pronto) => (await snapshot({ raiz, buscar, ambiente: TG, telegram })).saude.itens.find(i => i.id === 'telegram');
  assert.deepEqual(await item({ conectado: true, bot: 'gustavo_bot', ultimoEnvio: null }), { id: 'telegram', nome: 'Telegram', estado: 'ok', texto: 'Conectado' });
  assert.deepEqual(await item({ conectado: true, bot: 'gustavo_bot', ultimoEnvio: '2026-10-10T14:00:00Z' }), { id: 'telegram', nome: 'Telegram', estado: 'ok', texto: 'Conectado. Último aviso enviado em 10/10, 11:00' });
  assert.deepEqual(await item({ conectado: false, bot: null, ultimoEnvio: null }), { id: 'telegram', nome: 'Telegram', estado: 'problema', texto: 'Sem resposta do Telegram. Avise o Gustavo.' });
  assert.equal((await item(undefined)).texto, 'Sem falha detectada');
  // Agente fora do ar manda: o que o painel leu antes não vale mais.
  assert.equal((await item({ conectado: true, bot: 'x', ultimoEnvio: null }, async () => { throw new Error('fora'); })).texto, 'Sem informação');
});

test('saúde: Telegram conectado mas sem o ID do dono cadastrado fica em atenção', async () => {
  const raizSemId = mkdtempSync(join(tmpdir(), 'saude-sem-id-'));
  mkdirSync(dirname(arquivoPessoas(raizSemId)), { recursive: true });
  writeFileSync(arquivoPessoas(raizSemId), JSON.stringify({ gustavo: { dono: true } }));
  const i = (await snapshot({ raiz: raizSemId, buscar: pronto, ambiente: TG, telegram: { conectado: true, bot: 'gustavo_bot', ultimoEnvio: null } })).saude.itens.find(x => x.id === 'telegram');
  assert.equal(i.estado, 'atencao');
  assert.equal(i.texto, 'Conectado, mas falta cadastrar o Telegram do Gustavo. Avise o Gustavo.');
  rmSync(raizSemId, { recursive: true, force: true });
});
