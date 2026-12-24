import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { acaoRotina, canalDaRotina, editavelDe, estadoEventos, estadoRotinas, resultadoDaExecucao, rotinasLigado } from './rotinas-tela.mjs';
import { AGORA, CRONS, LOG, montarWorkspace as ws } from './rotinas-fixture.mjs';
import { snapshot } from './estado.mjs';
import { criarServidor } from './server.mjs';
import { arquivoCrons, arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { consultarFontes } from '../../ops/rotinas/rodada.mjs';
import { filaEmMemoria } from '../../ops/rotinas/fila.mjs';
import { temporarioDe } from '../../ops/comum/util.mjs';

const CRU = JSON.stringify(CRONS, null, 2) + '\n';
const lista = (raiz) => JSON.parse(readFileSync(arquivoCrons(raiz), 'utf8'));
const EVENTO = {
  id: 'ev', pessoa: 'ana', nome: 'Review das PRs', pedido: 'revisar a PR', enviaPara: ['rotinas'],
  gatilho: { tipo: 'github', alvo: 'prs', consulta: 'repo:AcmeLabs/caixa-de-ferramentas review-requested:@me', semRascunho: true, semBot: true },
  executor: { tipo: 'claude-code', conta: 'trabalho', repo: 'AcmeLabs/caixa-de-ferramentas' },
  entrega: 'review',
};
const MOD_EVENTO = { rotinas: true, rotinasEvento: true };
const QUANDO_EVENTO = 'Quando pedirem seu review numa PR de AcmeLabs/caixa-de-ferramentas (sem rascunho e sem bot)';
const QUEM_EVENTO = 'Quem faz: Claude Code, conta trabalho, repo AcmeLabs/caixa-de-ferramentas';

test('rotinasLigado segue modulos.rotinas', (t) => {
  assert.equal(rotinasLigado(ws(t)), true);
  assert.equal(rotinasLigado(ws(t, { modulos: {} })), false);
});

test('estadoRotinas: dia, pessoas e a rotina de dia útil com a execução de hoje entregue', (t) => {
  const e = estadoRotinas(ws(t), { agora: AGORA });
  assert.equal(e.agora, '2026-12-07T15:00:00.000Z');
  assert.equal(e.dia, '2026-12-07');
  assert.equal(e.fuso, 'America/Sao_Paulo');
  assert.deepEqual(e.pessoas, [{ id: 'ana', nome: 'Ana' }, { id: 'bia', nome: 'Bia' }]);
  assert.deepEqual(e.rotinas.map((r) => r.id), ['r1', 'r2', 'r3', 'r4', 'r5']);
  assert.deepEqual(e.rotinas[0], {
    id: 'r1', pessoa: 'ana', agente: null, nome: 'Resumo do dia', horario: '0 9 * * 1-5', quando: 'De segunda a sexta, às 09:00',
    ligada: true, deUmaVez: false, canal: ['Telegram · tópico Rotinas'], proxima: '2026-12-08T12:00:00.000Z',
    vezesHoje: 1, hoje: [{ quando: '2026-12-07T12:00:00.000Z', estado: 'entregue' }],
    ultimas: [{ quando: '2026-12-07T12:00:20.000Z', resultado: 'entregue', texto: 'Mensagem entregue' }],
    historico: [{ quando: '2026-12-07T12:00:20.000Z', resultado: 'entregue' }],
    editavel: { hora: '09:00', dias: [1, 2, 3, 4, 5] },
  });
});

test('estadoRotinas: sem nome vale o id; destino vazio é quem pediu; resultados mais novos primeiro', (t) => {
  const r2 = estadoRotinas(ws(t), { agora: AGORA }).rotinas[1];
  assert.equal(r2.nome, 'r2');
  assert.equal(r2.quando, 'Todo dia, às 18:00');
  assert.deepEqual(r2.canal, ['Telegram · privado do dono']);
  assert.deepEqual(r2.hoje, [{ quando: '2026-12-07T21:00:00.000Z', estado: 'previsto' }]);
  assert.deepEqual(r2.ultimas, [
    { quando: '2026-12-06T21:00:30.000Z', resultado: 'nada', texto: 'Rodou, mas não tinha nada a avisar' },
    { quando: '2026-12-05T21:00:30.000Z', resultado: 'falha', texto: 'Falhou: entrega falhou' },
  ]);
  assert.deepEqual(r2.editavel, { hora: '18:00', dias: [0, 1, 2, 3, 4, 5, 6] });
});

test('estadoRotinas: mais de 12 vezes no dia vem sem a lista de hoje; execução com um destino que falhou é falha', (t) => {
  const r3 = estadoRotinas(ws(t), { agora: AGORA }).rotinas[2];
  assert.equal(r3.vezesHoje, 48);
  assert.equal(r3.hoje, null);
  assert.equal(r3.proxima, '2026-12-07T15:30:00.000Z');
  assert.deepEqual(r3.canal, ['Privado de Bia', 'Telegram · tópico Alertas']);
  assert.deepEqual(r3.ultimas, [{ quando: '2026-12-07T13:00:10.000Z', resultado: 'falha', texto: 'Falhou: entrega falhou' }]);
  assert.equal(r3.editavel, null);
});

test('estadoRotinas: lembrete de uma vez e rotina desligada', (t) => {
  const [, , , r4, r5] = estadoRotinas(ws(t), { agora: AGORA }).rotinas;
  assert.equal(r4.deUmaVez, true);
  assert.equal(r4.quando, 'Dia 7 de dezembro, às 14:30');
  assert.equal(r4.editavel, null);
  assert.deepEqual(r4.hoje, [{ quando: '2026-12-07T17:30:00.000Z', estado: 'previsto' }]);
  assert.equal(r5.ligada, false);
  assert.equal(r5.proxima, null);
  assert.deepEqual(r5.hoje, [{ quando: '2026-12-07T15:00:00.000Z', estado: 'desligada' }]);
  assert.deepEqual(r5.canal, ['Telegram · privado do dono', 'Destino inválido']);
  assert.deepEqual(r5.ultimas, []);
});

test('estadoRotinas: execução passada sem linha do log em até 60 min é sem registro', (t) => {
  const tarde = [{ quando: '2026-12-07T13:00:00.000Z', id: 'r1', destino: 'rotinas', entregue: true }];
  const r1 = estadoRotinas(ws(t, { log: tarde }), { agora: AGORA }).rotinas[0];
  assert.deepEqual(r1.hoje, [{ quando: '2026-12-07T12:00:00.000Z', estado: 'sem registro' }]);
  assert.equal(r1.ultimas.length, 1);
});

test('estadoRotinas: o horário igual a agora já é passado; um segundo antes, previsto', (t) => {
  const raiz = ws(t, { log: [] });
  assert.deepEqual(estadoRotinas(raiz, { agora: Date.parse('2026-12-07T12:00:00Z') }).rotinas[0].hoje, [{ quando: '2026-12-07T12:00:00.000Z', estado: 'sem registro' }]);
  assert.deepEqual(estadoRotinas(raiz, { agora: Date.parse('2026-12-07T11:59:59Z') }).rotinas[0].hoje, [{ quando: '2026-12-07T12:00:00.000Z', estado: 'previsto' }]);
});

test('estadoRotinas: dois horários na mesma hora; a linha das 09:30 não vira a das 09:00', (t) => {
  const crons = [{ id: 'd1', pessoa: 'ana', horario: '0,30 9 * * *', pedido: 'a', enviaPara: [] }];
  const log = [{ quando: '2026-12-07T12:30:10.000Z', id: 'd1', entregue: true }];
  assert.deepEqual(estadoRotinas(ws(t, { crons, log }), { agora: AGORA }).rotinas[0].hoje, [
    { quando: '2026-12-07T12:00:00.000Z', estado: 'sem registro' },
    { quando: '2026-12-07T12:30:00.000Z', estado: 'entregue' },
  ]);
});

test('resultadoDaExecucao: os textos exatos de cada erro e motivo', () => {
  const casos = [
    [[{ erro: 'horário inválido' }], 'falha', 'Falhou: horário inválido'],
    [[{ erro: 'pessoa não cadastrada' }], 'falha', 'Falhou: pessoa não cadastrada'],
    [[{ erro: 'projeto não encontrado' }], 'falha', 'Falhou: projeto não encontrado'],
    [[{ destino: 'rotinas', entregue: false, erro: 'entrega falhou' }], 'falha', 'Falhou: entrega falhou'],
    [[{ erro: 'consulta ao gateway falhou' }], 'falha', 'Falhou: consulta ao gateway falhou'],
    [[{ erro: 'leitura da fonte falhou' }], 'falha', 'Falhou: leitura da fonte falhou'],
    [[{ erro: 'gatilho inválido' }], 'falha', 'Falhou: gatilho inválido'],
    [[{ erro: 'executor inválido' }], 'falha', 'Falhou: executor inválido'],
    [[{ erro: 'entrega inválida' }], 'falha', 'Falhou: entrega inválida'],
    [[{ erro: 'fonte do GitHub só do dono: não lida' }], 'falha', 'Falhou: fonte do GitHub só do dono: não lida'],
    [[{ erro: 'item parou várias vezes' }], 'falha', 'Falhou: item parou várias vezes'],
    [[{ erro: 'outra coisa qualquer' }], 'falha', 'Falhou'],
    [[{ destino: 'a', entregue: true }, { destino: 'b', entregue: false, erro: 'entrega falhou' }], 'falha', 'Falhou: entrega falhou'],
    [[{ destino: 'a', entregue: true }, { destino: 'b', entregue: false, motivo: 'sem canal de entrega' }], 'entregue', 'Mensagem entregue'],
    [[{ entregue: false, motivo: 'nada a enviar' }], 'nada', 'Rodou, mas não tinha nada a avisar'],
    [[{ entregue: false, motivo: 'resposta vazia' }], 'sem entrega', 'Nada entregue (resposta vazia)'],
    [[{ destino: 'a', entregue: false, motivo: 'sem canal de entrega' }], 'sem entrega', 'Nada entregue (sem canal de entrega)'],
    [[{ entregue: false, motivo: 'motivo-livre' }], 'sem entrega', 'Nada entregue'],
  ];
  for (const [linhas, resultado, texto] of casos) assert.deepEqual(resultadoDaExecucao(linhas), { resultado, texto }, JSON.stringify(linhas));
});

test('config/crons.json corrompido: estado e ação dão 500 com o texto, e nada é gravado', (t) => {
  const raiz = ws(t, { crons: null });
  writeFileSync(arquivoCrons(raiz), '[{"id": ');
  const e500 = (e) => e.status === 500 && e.message === 'config/crons.json corrompido: restaure pelo git.';
  assert.throws(() => estadoRotinas(raiz, { agora: AGORA }), e500);
  assert.throws(() => acaoRotina(raiz, 'ligar', { id: 'r1', ligada: false }, { agora: AGORA }), e500);
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), '[{"id": ');
});

test('estadoRotinas: no sábado a rotina de dia útil não roda hoje e mostra a próxima', (t) => {
  const r1 = estadoRotinas(ws(t), { agora: Date.parse('2026-12-05T15:00:00Z') }).rotinas[0];
  assert.equal(r1.vezesHoje, 0);
  assert.deepEqual(r1.hoje, []);
  assert.equal(r1.proxima, '2026-12-07T12:00:00.000Z');
});

test('estadoRotinas: sem config/crons.json, vazio; id ou pessoa fora do padrão fica de fora; horário inválido não derruba', (t) => {
  assert.deepEqual(estadoRotinas(ws(t, { crons: null, log: null }), { agora: AGORA }).rotinas, []);
  const e = estadoRotinas(ws(t, { crons: [{ id: 'X Y', pessoa: 'ana', horario: '0 9 * * *', pedido: 'a' }, { id: 'ok', pessoa: 'ana', horario: 'lixo', pedido: 'a' }] }), { agora: AGORA });
  assert.deepEqual(e.rotinas.map((r) => [r.id, r.horario, r.quando, r.vezesHoje, r.hoje, r.proxima, r.editavel]), [['ok', null, 'Horário inválido', 0, [], null, null]]);
});

test('estadoRotinas: pedido, texto livre do log e destino escrito à mão nunca saem', (t) => {
  const log = [...LOG, { quando: '2026-12-07T12:00:30.000Z', id: 'r1', entregue: false, erro: 'segredo-do-log', motivo: 'motivo-livre' }];
  const texto = JSON.stringify(estadoRotinas(ws(t, { log }), { agora: AGORA }));
  for (const proibido of ['resumir o dia', 'olhar a caixa', 'Lembrete: pagar', 'grupo Financeiro', 'segredo-do-log', 'motivo-livre']) assert.ok(!texto.includes(proibido), proibido);
});

test('editavelDe: uma hora por dia, em qualquer combinação de dias da semana', () => {
  assert.deepEqual(editavelDe('0 9 * * 1-5'), { hora: '09:00', dias: [1, 2, 3, 4, 5] });
  assert.deepEqual(editavelDe('5 7 * * *'), { hora: '07:05', dias: [0, 1, 2, 3, 4, 5, 6] });
  assert.deepEqual(editavelDe('30 14 * * 0'), { hora: '14:30', dias: [0] });
  assert.deepEqual(editavelDe('0 9 * * 1-3,5'), { hora: '09:00', dias: [1, 2, 3, 5] });
  for (const h of ['*/30 * * * *', '0 9 * * 7', '0 9,12 * * *', '0 9 1 * *', '0 9 * * 5-2', '0 24 * * *', 'lixo', null]) assert.equal(editavelDe(h), null, String(h));
});

test('canalDaRotina: rótulos fixos', () => {
  const p = { ana: { dono: true }, bia: {}, 'joao-pedro': {} };
  assert.deepEqual(canalDaRotina({ pessoa: 'bia', enviaPara: [] }, p), ['Privado de Bia']);
  assert.deepEqual(canalDaRotina({ pessoa: 'ana' }, p), ['Telegram · privado do dono']);
  assert.deepEqual(canalDaRotina({ pessoa: 'ana', enviaPara: ['rotinas', 'alertas', 'dono', 'ana', 'joao-pedro', 'zeca', '+55 51 90000-0001', 'x@g.us'] }, p), [
    'Telegram · tópico Rotinas', 'Telegram · tópico Alertas', 'Telegram · privado do dono', 'Telegram · privado do dono',
    'Privado de Joao Pedro', 'Destino inválido', 'Destino inválido', 'Destino inválido',
  ]);
});

test('acaoRotina ligar: desliga, religa igual ao que era e devolve a rotina projetada', (t) => {
  const raiz = ws(t);
  const r = acaoRotina(raiz, 'ligar', { id: 'r1', ligada: false }, { agora: AGORA });
  assert.deepEqual(r.mexidos, [relativo.crons]);
  assert.equal(r.rotina.ligada, false);
  assert.equal(r.rotina.proxima, null);
  assert.equal(lista(raiz)[0].ligada, false);
  acaoRotina(raiz, 'ligar', { id: 'r1', ligada: true }, { agora: AGORA });
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), CRU);
});

test('acaoRotina horario: troca para o que o formulário montou', (t) => {
  const r = acaoRotina(ws(t), 'horario', { id: 'r1', hora: '07:30', dias: 'todos' }, { agora: AGORA });
  assert.equal(r.rotina.horario, '30 7 * * *');
  assert.equal(r.rotina.quando, 'Todo dia, às 07:30');
  assert.deepEqual(r.rotina.editavel, { hora: '07:30', dias: [0, 1, 2, 3, 4, 5, 6] });
});

test('acaoRotina horario: dias soltos, em qualquer ordem; sem dia ou com dia que não existe dá 400', (t) => {
  const raiz = ws(t), mudar = (dias) => acaoRotina(raiz, 'horario', { id: 'r1', hora: '07:30', dias }, { agora: AGORA }).rotina;
  assert.equal(mudar([5, 1, 3, 1]).horario, '30 7 * * 1,3,5');
  assert.deepEqual(mudar([5, 1, 3]).editavel, { hora: '07:30', dias: [1, 3, 5] });
  assert.equal(mudar([1, 2, 3, 4, 5]).horario, '30 7 * * 1-5');
  assert.equal(mudar([6, 0, 1, 2, 3, 4, 5]).horario, '30 7 * * *');
  for (const dias of [[], [7], ['1'], [1.5], [null]]) assert.throws(() => mudar(dias), (e) => e.status === 400, JSON.stringify(dias));
});

test('estadoRotinas: agentes com rosto, a conversa de cada execução e o histórico só dos últimos 62 dias', (t) => {
  const log = [
    { quando: '2026-09-01T12:00:00.000Z', id: 'r1', pessoa: 'ana', entregue: true },
    { quando: '2026-12-04T12:00:00.000Z', id: 'r1', pessoa: 'ana', conversa: 'c0nversa-1234', entregue: true },
    { quando: '2026-12-03T12:00:00.000Z', id: 'r1', pessoa: 'ana', conversa: '"><b>', erro: 'x' },
  ];
  const e = estadoRotinas(ws(t, { log }), { agora: AGORA }), [r1, , r3] = e.rotinas;
  assert.deepEqual(e.agentes, [{ id: 'revy', nome: 'Revy', personagem: 'revy' }]);
  assert.deepEqual(r1.historico, [{ quando: '2026-12-03T12:00:00.000Z', resultado: 'falha' }, { quando: '2026-12-04T12:00:00.000Z', resultado: 'entregue' }]);
  assert.deepEqual(r1.ultimas.map((u) => u.conversa), ['c0nversa-1234', undefined, undefined]);
  assert.deepEqual(r3.historico, []);
});

test('acaoRotina: erros com status, na ordem id, valor, lembrete, e o arquivo intacto', (t) => {
  const raiz = ws(t);
  const casos = [
    ['ligar', { id: 'nao', ligada: false }, 404, 'Rotina não encontrada.'],
    ['ligar', { id: 7, ligada: false }, 404, 'Rotina não encontrada.'],
    ['ligar', { id: 'nao', ligada: 'x' }, 404, 'Rotina não encontrada.'],
    ['ligar', { id: 'r1', ligada: 'nao' }, 400, 'Pedido inválido.'],
    ['ligar', { id: 'r4', ligada: false }, 409, /lembrete de uma vez não desliga/],
    ['horario', { id: 'r1', hora: '25:00', dias: 'todos' }, 400, 'Horário inválido.'],
    ['horario', { id: 'r1', hora: '07:30', dias: 'feriados' }, 400, 'Horário inválido.'],
    ['horario', { id: 'r4', hora: '07:30', dias: 'todos' }, 409, /lembrete de uma vez muda pela conversa/],
    ['apagar', { id: 'r1' }, 404, 'Página não encontrada.'],
  ];
  for (const [acao, dados, status, msg] of casos) {
    assert.throws(() => acaoRotina(raiz, acao, dados, { agora: AGORA }),
      (e) => e.status === status && (typeof msg === 'string' ? e.message === msg : msg.test(e.message)), `${acao} ${JSON.stringify(dados)}`);
  }
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), CRU);
});

test('mapa (/api/estado): rotina desligada sai como desligada e sem próxima; a ligada como antes', async (t) => {
  const e = await snapshot({ raiz: ws(t, { modulos: {} }), agora: AGORA, buscar: async () => ({ json: async () => ({ ready: true, failing: [] }) }) });
  const r1 = e.crons.find((c) => c.id === 'r1'), r5 = e.crons.find((c) => c.id === 'r5');
  assert.equal(r5.status, 'desligada');
  assert.equal(r5.proxima, null);
  assert.equal(r1.status, 'agendado');
  assert.equal(r1.proxima, '2026-12-08T12:00:00.000Z');
  assert.ok(!('ligada' in r1) && !('ligada' in r5));
});

async function servidor(t, raiz, fila = filaEmMemoria()) {
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const sincronizados = [];
  const s = criarServidor({ raiz, fila, senha: 'x', agora: () => AGORA, sincronizar: (o) => { sincronizados.push(o.apenas); return { status: 'ok' }; }, pausaSync: 0, env: {} });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await fetch(url + '/api/pessoas', { headers: { cookie } })).json()).csrf;
  const post = (rota, corpo, extra = {}) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf, ...extra }, body: JSON.stringify(corpo) });
  return { url, cookie, post, sincronizados };
}

test('desligado: GET /api/rotinas e os POST novos dão 404 como hoje e nada é gravado', async (t) => {
  const raiz = ws(t, { modulos: {} });
  const { url, cookie, post, sincronizados } = await servidor(t, raiz);
  const api = await fetch(url + '/api/rotinas', { headers: { cookie } });
  assert.equal(api.status, 404);
  assert.deepEqual(await api.json(), { erro: 'Página não encontrada.' });
  assert.equal((await post('/api/rotinas/ligar', { id: 'r1', ligada: false })).status, 404);
  assert.equal((await post('/api/rotinas/horario', { id: 'r1', hora: '07:00', dias: 'todos' })).status, 404);
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), CRU);
  assert.deepEqual(sincronizados, []);
});

test('ligado: GET /api/rotinas devolve o estado com csrf e sem cache', async (t) => {
  const { url, cookie } = await servidor(t, ws(t));
  const r = await fetch(url + '/api/rotinas', { headers: { cookie } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const j = await r.json();
  assert.equal(typeof j.csrf, 'string');
  assert.deepEqual(j.rotinas.map((x) => x.id), ['r1', 'r2', 'r3', 'r4', 'r5']);
});

test('ligado: ligar e horario gravam, commitam só config/crons.json e devolvem a rotina', async (t) => {
  const raiz = ws(t);
  const { post, sincronizados } = await servidor(t, raiz);
  const a = await post('/api/rotinas/ligar', { id: 'r1', ligada: false });
  assert.equal(a.status, 200);
  const ja = await a.json();
  assert.equal(ja.commit, 'ok');
  assert.equal(ja.rotina.ligada, false);
  const b = await post('/api/rotinas/horario', { id: 'r2', hora: '19:15', dias: 'uteis' });
  assert.equal((await b.json()).rotina.horario, '15 19 * * 1-5');
  assert.deepEqual(sincronizados, [[relativo.crons], [relativo.crons]]);
  assert.equal(lista(raiz)[0].ligada, false);
  assert.equal(lista(raiz)[1].horario, '15 19 * * 1-5');
});

test('ligado: CSRF errado 403; lembrete 409 com a mensagem; id que não existe 404; nada gravado', async (t) => {
  const raiz = ws(t);
  const { post, sincronizados } = await servidor(t, raiz);
  assert.equal((await post('/api/rotinas/ligar', { id: 'r1', ligada: false }, { 'x-painel-csrf': 'errado' })).status, 403);
  const l = await post('/api/rotinas/ligar', { id: 'r4', ligada: false });
  assert.equal(l.status, 409);
  assert.match((await l.json()).erro, /lembrete de uma vez/);
  assert.equal((await post('/api/rotinas/horario', { id: 'nao', hora: '07:00', dias: 'todos' })).status, 404);
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), CRU);
  assert.deepEqual(sincronizados, []);
});

test('ligado: falha ao gravar vira 500 com texto fixo, sem o caminho do servidor', async (t) => {
  const raiz = ws(t);
  const { post } = await servidor(t, raiz);
  mkdirSync(temporarioDe(arquivoCrons(raiz)));
  const r = await post('/api/rotinas/ligar', { id: 'r1', ligada: false });
  assert.equal(r.status, 500);
  const corpo = await r.text();
  assert.deepEqual(JSON.parse(corpo), { erro: 'Não consegui gravar a rotina.' });
  assert.ok(!corpo.includes(raiz) && !corpo.includes('crons.json'), corpo);
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), CRU);
});

test('ligado: horário fora dos formatos do formulário só muda pela conversa', async (t) => {
  const raiz = ws(t);
  const { post, sincronizados } = await servidor(t, raiz);
  const r = await post('/api/rotinas/horario', { id: 'r3', hora: '07:30', dias: 'todos' });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { erro: 'Este horário só muda pela conversa.' });
  assert.equal(lista(raiz)[2].horario, '*/30 * * * *');
  assert.deepEqual(sincronizados, []);
});

test('ligado: config/crons.json corrompido dá 500 com o texto na API', async (t) => {
  const raiz = ws(t);
  const { url, cookie, post } = await servidor(t, raiz);
  writeFileSync(arquivoCrons(raiz), '[{"id": ');
  const r = await fetch(url + '/api/rotinas', { headers: { cookie } });
  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), { erro: 'config/crons.json corrompido: restaure pelo git.' });
  assert.equal((await post('/api/rotinas/ligar', { id: 'r1', ligada: false })).status, 500);
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), '[{"id": ');
});

test('ligado: quem deixou de ser dono com a sessão aberta leva 401 e nada muda', async (t) => {
  const raiz = ws(t);
  const { url, cookie, post } = await servidor(t, raiz);
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ bia: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/api/rotinas', { headers: { cookie } })).status, 401);
  assert.equal((await post('/api/rotinas/ligar', { id: 'r1', ligada: false })).status, 401);
  assert.equal((await post('/api/rotinas/horario', { id: 'r1', hora: '07:00', dias: 'todos' })).status, 401);
  assert.equal(readFileSync(arquivoCrons(raiz), 'utf8'), CRU);
});

test('página: desligado, /rotinas 404 e sem item Rotinas no trilho; ligado, 200 e o trilho em /rotinas', async (t) => {
  const off = await servidor(t, ws(t, { modulos: {} }));
  assert.equal((await fetch(off.url + '/rotinas', { headers: { cookie: off.cookie } })).status, 404);
  const homeOff = await (await fetch(off.url + '/', { headers: { cookie: off.cookie } })).text();
  assert.doesNotMatch(homeOff, /data-s="rotinas"|mapa#rotinas/);
  const on = await servidor(t, ws(t));
  const pag = await fetch(on.url + '/rotinas', { headers: { cookie: on.cookie } });
  assert.equal(pag.status, 200);
  assert.match(await pag.text(), /href="\/rotinas" data-s="rotinas" aria-current="page"/);
  assert.match(await (await fetch(on.url + '/', { headers: { cookie: on.cookie } })).text(), /href="\/rotinas" data-s="rotinas"/);
  assert.doesNotMatch(await (await fetch(on.url + '/', { headers: { cookie: on.cookie } })).text(), /mapa#rotinas/);
});

test('página: quem deixou de ser dono vai de /rotinas para a entrada', async (t) => {
  const raiz = ws(t);
  const { url, cookie } = await servidor(t, raiz);
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ bia: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/rotinas', { headers: { cookie }, redirect: 'manual' })).status, 302);
});

test('horário que o descritor não sabe dizer: Rotinas e Mapa mandam personalizado, e a tela põe o cron na dica', async (t) => {
  const crons = [...CRONS, { id: 'r9', pessoa: 'ana', nome: 'Dia sim, dia não', horario: '0 8 */2 * *', pedido: 'olhar', enviaPara: [] }];
  const raiz = ws(t, { crons });
  const tela = estadoRotinas(raiz, { agora: AGORA }).rotinas;
  assert.equal(tela.find((r) => r.id === 'r9').personalizado, true);
  assert.equal('personalizado' in tela.find((r) => r.id === 'r1'), false);
  const mapa = (await snapshot({ raiz, agora: AGORA, buscar: async () => ({ json: async () => ({ ready: true, failing: [] }) }) })).crons;
  assert.equal(mapa.find((c) => c.id === 'r9').personalizado, true);
  assert.equal('personalizado' in mapa.find((c) => c.id === 'r1'), false);
});

test('estadoRotinas não lista rotina de evento', (t) => {
  const crons = [...CRONS, { id: 'ev', pessoa: 'ana', pedido: 'p', enviaPara: [], gatilho: { tipo: 'github', alvo: 'prs', consulta: 'x' } }];
  const ids = estadoRotinas(ws(t, { crons }), { agora: AGORA }).rotinas.map((r) => r.id);
  assert.equal(ids.includes('ev'), false);
  assert.deepEqual(ids, ['r1', 'r2', 'r3', 'r4', 'r5']);
});

test('estadoEventos: separa as de evento com gatilho e executor em palavras; olhou e últimas vêm da fila e o log só dá os erros', async (t) => {
  const log = [
    ...LOG,
    { quando: '2026-12-07T12:50:00.000Z', id: 'ev', pessoa: 'ana', destino: 'rotinas', entregue: true },
    { quando: '2026-12-07T13:00:00.000Z', id: 'ev', pessoa: 'ana', erro: 'leitura da fonte falhou' },
  ];
  const raiz = ws(t, { modulos: MOD_EVENTO, crons: [...CRONS, EVENTO], log });
  const fila = filaEmMemoria();
  await fila.gravarFonte('ev', { consultada: AGORA - 2 * 60000 });
  await fila.registrar('ev', [
    { id: 'AcmeLabs/caixa-de-ferramentas#519', titulo: "recruiters can edit a candidate's source", url: 'https://github.com/AcmeLabs/caixa-de-ferramentas/pull/519', resumo: {}, github: { slug: 'AcmeLabs/caixa-de-ferramentas', numero: 519, autor: 'ana' } },
    { id: 'outra#1', titulo: 'Título perigoso <img src=x onerror=alert(1)>', url: 'https://evil.example/pr/1', resumo: {} },
  ], { estado: 'fila', agora: AGORA - 30 * 60000 });
  await fila.tomar('ev', 'AcmeLabs/caixa-de-ferramentas#519', AGORA - 20 * 60000);
  await fila.concluir('ev', 'AcmeLabs/caixa-de-ferramentas#519', { estado: 'feito', agora: Date.parse('2026-12-07T13:20:00.000Z') });
  await fila.tomar('ev', 'outra#1', AGORA - 20 * 60000);
  await fila.concluir('ev', 'outra#1', { estado: 'falhou', motivo: 'x', agora: Date.parse('2026-12-07T13:10:00.000Z') });
  const e = estadoRotinas(raiz, { agora: AGORA });
  assert.deepEqual(e.rotinas.map((r) => r.id), ['r1', 'r2', 'r3', 'r4', 'r5']);
  assert.equal('eventos' in e, false);
  const eventos = await estadoEventos(raiz, { fila, agora: AGORA });
  assert.deepEqual(eventos, [{
    id: 'ev', pessoa: 'ana', agente: null, nome: 'Review das PRs', quando: QUANDO_EVENTO, quem: QUEM_EVENTO, ligada: true,
    olhou: new Date(AGORA - 2 * 60000).toISOString(),
    ultimas: [
      { quando: '2026-12-07T13:20:00.000Z', resultado: 'entregue', texto: "#519 recruiters can edit a candidate's source: review enviado", url: 'https://github.com/AcmeLabs/caixa-de-ferramentas/pull/519' },
      { quando: '2026-12-07T13:10:00.000Z', resultado: 'falha', texto: 'Título perigoso <img src=x onerror=alert(1)>: falhou' },
      { quando: '2026-12-07T13:00:00.000Z', resultado: 'falha', texto: 'Falhou: leitura da fonte falhou' },
    ],
  }]);
  assert.ok(!JSON.stringify(eventos).includes('evil.example'));
  assert.equal(eventos[0].ultimas.some((u) => u.quando === '2026-12-07T12:50:00.000Z'), false);
});

test('estadoEventos: até 7 últimas da rotina de evento; nome vazio cai no id; desligada sai desligada', async (t) => {
  const fila = filaEmMemoria();
  const cron = { ...EVENTO, nome: undefined, ligada: false };
  for (let i = 0; i < 9; i++) {
    const id = `a/b#${i}`;
    await fila.registrar('ev', [{ id, titulo: `PR ${i}`, url: null, resumo: {} }], { estado: 'fila', agora: AGORA - 100000 + i });
    await fila.tomar('ev', id, AGORA - 100000 + i);
    await fila.concluir('ev', id, { estado: 'feito', agora: Date.UTC(2026, 11, 7, 10, i) });
  }
  const [ev] = await estadoEventos(ws(t, { modulos: MOD_EVENTO, crons: [...CRONS, cron], log: [] }), { fila, agora: AGORA });
  assert.equal(ev.nome, 'ev');
  assert.equal(ev.ligada, false);
  assert.equal(ev.ultimas.length, 7);
  assert.equal(ev.ultimas[0].quando, '2026-12-07T10:08:00.000Z');
  assert.equal(ev.ultimas[6].quando, '2026-12-07T10:02:00.000Z');
});

test('estadoEventos: com o módulo rotinasEvento desligado, é vazio e a tela fica como hoje', async (t) => {
  const eventos = await estadoEventos(ws(t, { crons: [...CRONS, EVENTO] }), { fila: filaEmMemoria(), agora: AGORA });
  assert.deepEqual(eventos, []);
  assert.deepEqual(estadoRotinas(ws(t, { crons: [...CRONS, EVENTO] }), { agora: AGORA }).rotinas.map((r) => r.id), ['r1', 'r2', 'r3', 'r4', 'r5']);
});

test('acaoRotina: ligar e desligar vale para a rotina de evento; horário nela dá 409', (t) => {
  const raiz = ws(t, { modulos: MOD_EVENTO, crons: [...CRONS, EVENTO] });
  const desligada = acaoRotina(raiz, 'ligar', { id: 'ev', ligada: false }, { agora: AGORA });
  assert.deepEqual(desligada.mexidos, [relativo.crons]);
  assert.equal(desligada.rotina.id, 'ev');
  assert.equal(desligada.rotina.ligada, false);
  assert.equal(desligada.rotina.quando, QUANDO_EVENTO);
  assert.equal(lista(raiz).find((c) => c.id === 'ev').ligada, false);
  assert.throws(() => acaoRotina(raiz, 'horario', { id: 'ev', hora: '07:30', dias: 'todos' }, { agora: AGORA }),
    (e) => e.status === 409 && e.message === 'Rotina por evento não tem horário.');
  assert.equal(lista(raiz).find((c) => c.id === 'ev').horario, undefined);
  const ligada = acaoRotina(raiz, 'ligar', { id: 'ev', ligada: true }, { agora: AGORA });
  assert.equal(ligada.rotina.ligada, true);
  assert.equal('ligada' in lista(raiz).find((c) => c.id === 'ev'), false);
});

test('rotina de evento desligada: a rodada para de consultar; religada, consulta de novo', async (t) => {
  const raiz = ws(t, { modulos: MOD_EVENTO, crons: [...CRONS, EVENTO], log: [] });
  acaoRotina(raiz, 'ligar', { id: 'ev', ligada: false }, { agora: AGORA });
  const fila = filaEmMemoria();
  let leituras = 0;
  const ler = async () => { leituras++; return []; };
  await consultarFontes({ raiz, agora: AGORA, fila, ler });
  assert.equal(leituras, 0);
  assert.equal(await fila.fonte('ev'), null);
  acaoRotina(raiz, 'ligar', { id: 'ev', ligada: true }, { agora: AGORA });
  await consultarFontes({ raiz, agora: AGORA, fila, ler });
  assert.equal(leituras, 1);
  assert.equal((await fila.fonte('ev')).baseFeita, true);
});

test('ligado: GET /api/rotinas traz eventos com olhou da fila; POST ligar grava e devolve o evento completo; horario nela dá 409', async (t) => {
  const raiz = ws(t, { modulos: MOD_EVENTO, crons: [...CRONS, EVENTO] });
  const fila = filaEmMemoria();
  await fila.gravarFonte('ev', { consultada: AGORA - 2 * 60000 });
  const { url, cookie, post } = await servidor(t, raiz, fila);
  const j = await (await fetch(url + '/api/rotinas', { headers: { cookie } })).json();
  assert.deepEqual(j.eventos.map((e) => e.id), ['ev']);
  assert.equal(j.eventos[0].quando, QUANDO_EVENTO);
  assert.equal(j.eventos[0].olhou, new Date(AGORA - 2 * 60000).toISOString());
  const a = await post('/api/rotinas/ligar', { id: 'ev', ligada: false });
  assert.equal(a.status, 200);
  const ja = await a.json();
  assert.equal(ja.rotina.ligada, false);
  assert.equal(ja.rotina.olhou, new Date(AGORA - 2 * 60000).toISOString());
  assert.deepEqual(ja.rotina.ultimas, []);
  assert.equal(lista(raiz).find((c) => c.id === 'ev').ligada, false);
  const h = await post('/api/rotinas/horario', { id: 'ev', hora: '07:30', dias: 'todos' });
  assert.equal(h.status, 409);
  assert.deepEqual(await h.json(), { erro: 'Rotina por evento não tem horário.' });
});

test('estadoRotinas: rotina no painel grava abertura e entrega com horários diferentes; a mesma conversa é uma execução entregue', (t) => {
  const log = [
    { quando: '2026-12-07T12:00:59.000Z', id: 'r1', pessoa: 'ana', conversa: 'c-1', noPainel: true },
    { quando: '2026-12-07T12:07:03.000Z', id: 'r1', pessoa: 'ana', destino: 'ana', entregue: true, conversa: 'c-1' },
  ];
  const r1 = estadoRotinas(ws(t, { log }), { agora: AGORA }).rotinas.find((r) => r.id === 'r1');
  assert.deepEqual(r1.hoje, [{ quando: '2026-12-07T12:00:00.000Z', estado: 'entregue' }]);
  assert.deepEqual(r1.ultimas, [{ quando: '2026-12-07T12:00:59.000Z', resultado: 'entregue', texto: 'Mensagem entregue' }]);
});

test('resultadoDaExecucao: tempo esgotado e conversa que não abriu têm texto próprio', () => {
  assert.deepEqual(resultadoDaExecucao([{ erro: 'passou do tempo e foi cortada' }]), { resultado: 'falha', texto: 'Falhou: passou do tempo e foi cortada' });
  assert.deepEqual(resultadoDaExecucao([{ erro: 'conversa da rotina não abriu' }]), { resultado: 'falha', texto: 'Falhou: conversa da rotina não abriu' });
});
