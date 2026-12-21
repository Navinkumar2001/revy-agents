import test from 'node:test';
import assert from 'node:assert/strict';
import { ACHADOS_PADRAO, BUSCAR, MAX_ACHADOS, USAR, appsDaLista, buscarFerramentas, ferramentasDaBusca, instrucoesDaBusca } from './composio-busca.mjs';

const tool = (name, description = name, leitura = true) => ({ name, description, inputSchema: { type: 'object', properties: { q: { type: 'string' } } }, annotations: { readOnlyHint: leitura, destructiveHint: !leitura } });
const LISTA = [
  tool('GMAIL_FETCH_EMAILS', 'Somente leitura. Fetch emails from the inbox'),
  tool('GMAIL_SEND_EMAIL', 'Ação com efeito: pede o "sim" da pessoa antes. Send an email', false),
  tool('GMAIL_LIST_LABELS', 'Somente leitura. List labels'),
  tool('GITHUB_LIST_REPOSITORY_ISSUES', 'Somente leitura. List issues in a repository'),
  tool('GITHUB_CREATE_AN_ISSUE', 'Ação com efeito: pede o "sim" da pessoa antes. Create an issue', false),
  tool('GOOGLECALENDAR_EVENTS_LIST', 'Somente leitura. Lists calendar events'),
];

test('busca: palavra no nome vem antes de palavra só na descrição; plural acha singular', () => {
  const r = buscarFerramentas(LISTA, { consulta: 'send email' });
  assert.equal(r.achadas[0].ferramenta, 'GMAIL_SEND_EMAIL');
  assert.equal(r.achadas[0].efeito, 'pede sim');
  assert.deepEqual(r.achadas[0].parametros, LISTA[1].inputSchema);
  assert.equal(buscarFerramentas(LISTA, { consulta: 'issues' }).achadas[0].ferramenta, 'GITHUB_CREATE_AN_ISSUE');
  assert.deepEqual(buscarFerramentas(LISTA, { consulta: 'list issues' }).achadas.map((a) => a.ferramenta).slice(0, 1), ['GITHUB_LIST_REPOSITORY_ISSUES']);
  assert.equal(buscarFerramentas(LISTA, { consulta: 'fetch emails' }).achadas[0].efeito, 'leitura');
});

test('busca: o app corta a lista; sem palavra, as do app; nada casou leva a dica', () => {
  assert.deepEqual(buscarFerramentas(LISTA, { consulta: 'list', app: 'github' }).achadas.map((a) => a.ferramenta), ['GITHUB_LIST_REPOSITORY_ISSUES']);
  assert.deepEqual(buscarFerramentas(LISTA, { consulta: '', app: 'GMAIL' }).achadas.map((a) => a.ferramenta).sort(), ['GMAIL_FETCH_EMAILS', 'GMAIL_LIST_LABELS', 'GMAIL_SEND_EMAIL']);
  const nada = buscarFerramentas(LISTA, { consulta: 'zzzz' });
  assert.deepEqual(nada.achadas, []); assert.match(nada.dica, /inglês/);
  // Só o que a lista da entrada tem: app fora dela não devolve nada.
  assert.deepEqual(buscarFerramentas(LISTA, { consulta: 'email', app: 'outlook' }).achadas, []);
});

test('busca: limite padrão, teto e app pelo mapa do adaptador', () => {
  const muitas = Array.from({ length: 30 }, (_, i) => tool(`GITHUB_LIST_X${i}`, 'List'));
  assert.equal(buscarFerramentas(muitas, { consulta: 'list' }).achadas.length, ACHADOS_PADRAO);
  assert.equal(buscarFerramentas(muitas, { consulta: 'list', limite: 99 }).achadas.length, MAX_ACHADOS);
  assert.equal(buscarFerramentas(muitas, { consulta: 'list', limite: 0 }).achadas.length, 1);
  assert.equal(buscarFerramentas(muitas, { consulta: 'list', app: 'codigo' }, () => 'codigo').achadas.length, ACHADOS_PADRAO);
});

test('tools do modo busca: duas, com os apps na descrição e no enum; sem app, nenhuma e sem instrução', () => {
  const apps = appsDaLista(LISTA);
  assert.deepEqual(apps, ['github', 'gmail', 'googlecalendar']);
  const [b, u] = ferramentasDaBusca(apps);
  assert.deepEqual([b.name, u.name], [BUSCAR, USAR]);
  assert.deepEqual(b.inputSchema.properties.app.enum, apps);
  assert.match(b.description, /github, gmail, googlecalendar/);
  assert.equal(b.annotations.readOnlyHint, true); assert.equal(u.annotations.readOnlyHint, false);
  assert.deepEqual(u.inputSchema.required, ['ferramenta', 'argumentos']);
  assert.deepEqual(ferramentasDaBusca([]), []);
  assert.equal(instrucoesDaBusca([]), null);
  assert.match(instrucoesDaBusca(apps), /github, gmail, googlecalendar.*buscar_ferramenta.*usar_ferramenta/);
});
