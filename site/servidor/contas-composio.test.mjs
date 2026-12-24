// Painel: várias contas por app, dona por conta. Dois donos e um colaborador; a Composio é um dublê.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoPessoas, arquivoIntegracoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { lerDonas } from '../../ops/conexoes/composio-donas.mjs';
import { visiveisPara } from './contas-composio.mjs';

const AGORA = Date.parse('2026-11-11T15:00:00Z');
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });

async function subir(t, { ligado = true, salva } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'contas-painel-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  if (salva) { await mkdir(join(raiz, 'estado', 'conexoes'), { recursive: true }); await writeFile(join(raiz, 'estado', 'conexoes', 'composio-contas.json'), JSON.stringify(salva)); } // lista de quando o módulo estava ligado
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true }, bia: {} }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const vivas = [{ id: 'gmail_empresa', alias: 'Contato' }, { id: 'gmail_antiga' }];
  const chamadas = [];
  const rede = async (u, o) => {
    const m = JSON.parse(o.body);
    if (m.method !== 'tools/call') return resp({ jsonrpc: '2.0', id: m.id, result: {} });
    if (m.params.name === 'COMPOSIO_SEARCH_TOOLS') return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: {} } }) }] } }); // descoberta em segundo plano: sem tools
    const a = m.params.arguments; chamadas.push(a.toolkits);
    const acao = a.toolkits[0].action;
    if (acao === 'list') {
      const r = { data: { results: { gmail: { status: 'active', accounts: vivas.map(v => ({ ...v, status: 'active', user_info: { email: `${v.id}@x.com` } })) } } } };
      return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
    }
    const r = acao === 'add' ? { data: { results: { gmail: { redirect_url: 'https://accounts.google.com/login' } } } } : { data: {} };
    return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
  };
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' } });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
    return { cookie, csrf, post: (rota, corpo = {}) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }), get: rota => fetch(url + rota, { headers: { cookie } }) };
  };
  return { raiz, entrar, vivas, chamadas };
}

test('visiveisPara: empresa e sem dona para todos; pessoal só para a dona', () => {
  const l = [{ id: 'a', dona: 'empresa' }, { id: 'b', dona: 'gustavo' }, { id: 'c', dona: 'ana' }, { id: 'd', dona: null }];
  assert.deepEqual(visiveisPara(l, 'ana').map(c => c.id), ['a', 'c', 'd']);
  assert.deepEqual(visiveisPara(l, 'gustavo').map(c => [c.id, c.meu]), [['a', false], ['b', true], ['d', false]]);
});

test('painel: a lista migra para "empresa"; a conta pessoal de um dono não aparece para o outro; colaborador é recusado', async t => {
  const { raiz, entrar, vivas, chamadas } = await subir(t);
  const gustavo = await entrar('gustavo', 'senha-do-gustavo-123'), ana = await entrar('ana', 'senha-da-ana-123');
  // migração automática ao atualizar: as duas contas que já estavam ligadas viram da empresa
  const l1 = (await (await gustavo.post('/api/composio/atualizar')).json()).contas;
  assert.deepEqual(l1.map(c => [c.id, c.dona, c.apelido]), [['gmail_empresa', 'empresa', 'Contato'], ['gmail_antiga', 'empresa', 'gmail_antiga@x.com']]);
  // Gustavo adiciona uma conta pessoal: o apelido vai como alias e a dona fica anotada
  chamadas.length = 0;
  const r = await gustavo.post('/api/composio/adicionar', { toolkit: 'gmail', apelido: 'Pessoal do Gustavo', pessoal: true });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, 'https://accounts.google.com/login');
  assert.deepEqual(chamadas, [[{ name: 'gmail', action: 'add', alias: 'Pessoal do Gustavo' }]]);
  assert.equal(lerDonas(raiz).pendentes[0].dona, 'gustavo');
  // a conta nasce na Composio e a lista seguinte casa a dona pelo apelido
  vivas.push({ id: 'gmail_pessoal', alias: 'Pessoal do Gustavo' });
  const vistoPorGustavo = (await (await gustavo.post('/api/composio/atualizar')).json()).contas;
  const vistoPorAna = (await (await ana.post('/api/composio/atualizar')).json()).contas;
  assert.deepEqual(vistoPorGustavo.map(c => [c.id, c.dona, c.meu]), [['gmail_empresa', 'empresa', false], ['gmail_antiga', 'empresa', false], ['gmail_pessoal', 'gustavo', true]]);
  assert.deepEqual(vistoPorAna.map(c => c.id), ['gmail_empresa', 'gmail_antiga']);
  // o estado da tela também: cada app lista as contas com apelido e dona
  const email = async p => (await (await p.get('/api/estado')).json()).conexoes.find(c => c.id === 'email');
  assert.deepEqual((await email(gustavo)).contas.map(c => [c.apelido, c.donaNome]), [['Contato', 'Da equipe'], ['gmail_antiga@x.com', 'Da equipe'], ['Pessoal do Gustavo', 'Gustavo']]);
  assert.deepEqual((await email(ana)).contas.map(c => c.donaNome), ['Da equipe', 'Da equipe']);
  assert.equal((await email(gustavo)).nota, 'via Composio · 3 contas');
  // Ana não mexe na conta pessoal do Gustavo (para ela a conta nem existe)
  assert.equal((await ana.post('/api/composio/renomear', { id: 'gmail_pessoal', apelido: 'Roubada' })).status, 404);
  assert.equal((await ana.post('/api/fontes/remover', { id: 'gmail', tipo: 'composio', conta: 'gmail_pessoal' })).status, 404);
  // apelido repetido no mesmo app é recusado
  assert.equal((await ana.post('/api/composio/adicionar', { toolkit: 'gmail', apelido: 'contato', pessoal: false })).status, 400);
  assert.equal((await ana.post('/api/composio/adicionar', { toolkit: 'inventado', apelido: 'X' })).status, 400);
});

test('painel: renomear e remover mexem numa conta só', async t => {
  const { entrar, chamadas } = await subir(t);
  const gustavo = await entrar('gustavo', 'senha-do-gustavo-123');
  await gustavo.post('/api/composio/atualizar');
  chamadas.length = 0;
  assert.equal((await gustavo.post('/api/composio/renomear', { id: 'gmail_empresa', apelido: 'Financeiro' })).status, 200);
  assert.deepEqual(chamadas, [[{ name: 'gmail', action: 'rename', account_id: 'gmail_empresa', alias: 'Financeiro' }]]);
  assert.equal((await (await gustavo.post('/api/composio/atualizar')).json()).contas.find(c => c.id === 'gmail_empresa').apelido, 'Contato'); // a Composio dublê não guarda o alias; o painel só a anotou
  chamadas.length = 0;
  assert.equal((await gustavo.post('/api/fontes/remover', { id: 'gmail', tipo: 'composio', conta: 'gmail_antiga' })).status, 200);
  assert.deepEqual(chamadas, [[{ name: 'gmail', action: 'remove', account_id: 'gmail_antiga' }]]);
});

test('painel: quem não é dono leva 403 em todas as rotas de contas', async t => {
  const { raiz, entrar } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // Ana perdeu o papel com a sessão aberta
  for (const [rota, corpo] of [['/api/composio/atualizar', {}], ['/api/composio/adicionar', { toolkit: 'gmail', apelido: 'X' }], ['/api/composio/renomear', { id: 'gmail_empresa', apelido: 'Y' }], ['/api/composio/dona', { id: 'gmail_empresa' }], ['/api/fontes/remover', { id: 'gmail', tipo: 'composio', conta: 'gmail_empresa' }], ['/api/fontes/entrar', { id: 'gmail' }]]) {
    { const st = (await ana.post(rota, corpo)).status; assert.ok([401, 403, 404].includes(st), rota + " " + st); }
  }
});

test('pessoas desligado: rotas novas dão 404 e a ficha da fonte não traz contas', async t => {
  const { raiz, entrar } = await subir(t, { ligado: false });
  const g = await entrar('gustavo', 'senha-do-gustavo-123');
  for (const rota of ['/api/composio/adicionar', '/api/composio/renomear', '/api/composio/dona']) assert.equal((await g.post(rota, {})).status, 404, rota);
  await g.post('/api/composio/atualizar');
  const fontes = (await (await g.get('/api/estado')).json()).conexoes;
  assert.ok(fontes.every(f => f.contas === undefined && f.toolkit === undefined));
  assert.equal(existsSync(join(raiz, 'config', 'composio-contas.json')), false);
});

test('pessoas ligado: a ficha do Gmail traz as contas com a dona', async t => {
  const { entrar } = await subir(t);
  const g = await entrar('gustavo', 'senha-do-gustavo-123');
  await g.post('/api/composio/atualizar');
  const email = (await (await g.get('/api/estado')).json()).conexoes.find(c => c.id === 'email');
  assert.equal(email.toolkit, 'gmail');
  assert.deepEqual(email.contas.map(c => [c.apelido, c.donaNome]), [['Contato', 'Da equipe'], ['gmail_antiga@x.com', 'Da equipe']]);
});

const SALVA = [{ toolkit: 'gmail', conta: 'a@x.com', id: 'gmail_empresa', apelido: 'Contato', dona: 'empresa' }, { toolkit: 'gmail', conta: 'g@x.com', id: 'gmail_pessoal', apelido: 'Pessoal', dona: 'gustavo' }];

test('pessoas desligado com lista salva por conta: a ficha segue por app e mantém removivel', async t => {
  const { entrar } = await subir(t, { ligado: false, salva: SALVA });
  const a = await entrar('ana', 'senha-da-ana-123');
  const fontes = (await (await a.get('/api/estado')).json()).conexoes;
  const email = fontes.find(f => f.id === 'email');
  assert.ok(fontes.every(f => f.contas === undefined && f.toolkit === undefined));
  assert.equal(email.removivel, true);
  assert.deepEqual(email.remocao, { tipo: 'composio', id: 'gmail' });
  assert.equal(email.nota, 'via Composio · a@x.com');
});

test('pessoas desligado: remover com conta responde 400 e a Composio não vê remoção', async t => {
  const { entrar, chamadas } = await subir(t, { ligado: false, salva: SALVA });
  const g = await entrar('gustavo', 'senha-do-gustavo-123');
  chamadas.length = 0;
  assert.equal((await g.post('/api/fontes/remover', { id: 'gmail', tipo: 'composio', conta: 'gmail_pessoal' })).status, 400);
  assert.deepEqual(chamadas, []);
});

test('pessoas ligado com lista salva por app (sem id): o painel atualiza sozinho, uma vez, e a ficha do Gmail traz as contas', async t => {
  const { entrar, chamadas } = await subir(t, { salva: [{ toolkit: 'gmail', conta: 'a@x.com' }] });
  const g = await entrar('gustavo', 'senha-do-gustavo-123');
  const listagens = () => chamadas.filter(c => c[0].action === 'list').length;
  const ficha = async () => (await (await g.get('/api/estado')).json()).conexoes.find(c => c.id === 'email');
  let email = await ficha();
  for (let i = 0; i < 50 && !email.contas; i++) { await new Promise(r => setTimeout(r, 40)); email = await ficha(); }
  assert.deepEqual(email.contas.map(c => c.apelido), ['Contato', 'gmail_antiga@x.com']);
  const feitas = listagens();
  assert.ok(feitas > 0);
  await ficha(); await ficha();
  assert.equal(listagens(), feitas, 'não consulta a Composio a cada pedido');
});

// ---- descoberta ao conectar (Task 3.2) ----
import { garantirCatalogo, lerCatalogo, salvarCatalogo } from '../../ops/conexoes/composio.mjs';
import { criarContasComposio } from './contas-composio.mjs';

const esquema = (slug, descricao = 'x') => [slug, { toolkit: 'gmail', description: descricao }];
// A Composio dublê: toda busca devolve o mesmo punhado de tools do gmail (leituras e escritas).
const dubleBusca = (contador = { n: 0 }) => async (nome) => {
  contador.n++;
  assert.equal(nome, 'COMPOSIO_SEARCH_TOOLS');
  return { structuredContent: { data: { tool_schemas: Object.fromEntries([esquema('GMAIL_FETCH_EMAILS'), esquema('GMAIL_LIST_LABELS'), esquema('GMAIL_SEND_EMAIL'), esquema('GMAIL_CREATE_EMAIL_DRAFT')]) } } };
};
const raizVazia = async t => { const raiz = await mkdtemp(join(tmpdir(), 'garantir-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 })); await mkdir(join(raiz, 'estado'), { recursive: true }); await mkdir(join(raiz, 'config'), { recursive: true }); return raiz; };

test('garantirCatalogo descobre leitura e escrita do app sem catálogo e não refaz o que já tem', async t => {
  const raiz = await raizVazia(t), c = { n: 0 };
  assert.deepEqual(await garantirCatalogo({ raiz, chamar: dubleBusca(c), toolkits: ['gmail'] }), ['gmail']);
  const cat = lerCatalogo(raiz);
  assert.deepEqual(cat.gmail.map(x => [x.slug, !!x.escrita]), [['GMAIL_CREATE_EMAIL_DRAFT', true], ['GMAIL_FETCH_EMAILS', false], ['GMAIL_LIST_LABELS', false], ['GMAIL_SEND_EMAIL', true]]);
  assert.ok(cat.gmail.some(x => x.slug === 'GMAIL_SEND_EMAIL' && x.escrita) && cat.gmail.some(x => x.slug === 'GMAIL_FETCH_EMAILS' && !x.escrita));
  assert.deepEqual(cat._escritas, ['gmail']);
  const antes = c.n; assert.ok(antes > 0);
  assert.deepEqual(await garantirCatalogo({ raiz, chamar: dubleBusca(c), toolkits: ['gmail'] }), []);
  assert.equal(c.n, antes); // nada refeito
  // Catálogo velho, só com leituras e sem _escritas: o app conta como ausente e ganha as escritas.
  salvarCatalogo(raiz, { gmail: [{ slug: 'GMAIL_FETCH_EMAILS' }] });
  assert.deepEqual(await garantirCatalogo({ raiz, chamar: dubleBusca(c), toolkits: ['gmail'] }), ['gmail']);
  assert.ok(lerCatalogo(raiz).gmail.some(x => x.slug === 'GMAIL_SEND_EMAIL' && x.escrita));
});

test('garantirCatalogo: falha num app não impede os outros', async t => {
  const raiz = await raizVazia(t);
  const chamar = async (n, a) => { if (JSON.stringify(a).includes('slack')) throw new Error('fora do ar'); return dubleBusca()(n); };
  assert.deepEqual(await garantirCatalogo({ raiz, chamar, toolkits: ['slack', 'gmail'] }), ['gmail']);
  assert.equal(lerCatalogo(raiz).slack, undefined);
});

test('forcar refaz o app pedido', async t => {
  const raiz = await raizVazia(t), c = { n: 0 };
  await garantirCatalogo({ raiz, chamar: dubleBusca(c), toolkits: ['gmail'] });
  const antes = c.n;
  assert.deepEqual(await garantirCatalogo({ raiz, chamar: dubleBusca(c), toolkits: ['gmail'], forcar: ['gmail'] }), ['gmail']);
  assert.ok(c.n > antes);
});

test('garantirCatalogo: busca de escritas que falha não marca o app e forcar parcial não encolhe a lista', async t => {
  const raiz = await raizVazia(t);
  const caiu = async () => { throw new Error('fora do ar'); };
  let k = 0; // as 5 primeiras buscas são as de leitura; as de escrita (depois) caem
  assert.deepEqual(await garantirCatalogo({ raiz, chamar: async (n, a) => (++k > 5 ? caiu() : dubleBusca()(n)), toolkits: ['gmail'] }), ['gmail']);
  // Todos os lotes de escrita caíram: nada de _escritas, para a próxima conexão tentar de novo.
  const parcial = lerCatalogo(raiz);
  assert.ok(!(parcial._escritas ?? []).includes('gmail'));
  await garantirCatalogo({ raiz, chamar: dubleBusca(), toolkits: ['gmail'] });
  assert.ok(lerCatalogo(raiz)._escritas.includes('gmail'));
  // Redescoberta forçada em que tudo cai não encolhe a lista de escritas já guardada.
  k = 0;
  await garantirCatalogo({ raiz, chamar: async (n, a) => (++k > 5 ? caiu() : dubleBusca()(n)), toolkits: ['gmail'], forcar: ['gmail'] });
  const depois = lerCatalogo(raiz);
  assert.ok(depois.gmail.some(x => x.slug === 'GMAIL_SEND_EMAIL' && x.escrita));
  assert.ok(depois._escritas.includes('gmail'));
});

test('atualizar com toolkit responde sem esperar a descoberta', async t => {
  const raiz = await raizVazia(t);
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  const lista = { data: { results: { gmail: { status: 'active', accounts: [{ id: 'gmail_a', status: 'active', user_info: { email: 'a@x.com' } }] } } } };
  const buscar = async (u, o) => { const m = JSON.parse(o.body); return resp({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? { content: [{ type: 'text', text: JSON.stringify(m.params.arguments.toolkits?.[0]?.action === 'list' ? lista : { data: {} }) }] } : {} }); };
  const chamadas = []; let solta;
  const garantir = args => { chamadas.push(args); return new Promise(r => { solta = r; }); }; // nunca termina sozinha
  const contas = criarContasComposio({ raiz, env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' }, buscar, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), ligado: () => false, garantir });
  const r = await Promise.race([contas.atualizar('gmail'), new Promise(ok => setTimeout(() => ok('preso'), 2000))]);
  assert.notEqual(r, 'preso'); assert.equal(r[0].toolkit, 'gmail');
  assert.equal(chamadas.length, 1); assert.deepEqual(chamadas[0].toolkits, ['gmail']); assert.deepEqual(chamadas[0].forcar, ['gmail']);
  solta([]);
  // Descoberta que falha não vira erro nem derruba o processo.
  const c2 = criarContasComposio({ raiz, env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' }, buscar, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), ligado: () => false, garantir: async () => { throw new Error('boom'); } });
  assert.equal((await c2.atualizar('gmail'))[0].toolkit, 'gmail');
  await new Promise(r => setTimeout(r, 20));
});
