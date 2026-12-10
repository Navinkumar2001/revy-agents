import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { adicionarPessoa, salvarPessoa, salvarAgentesDaPessoa } from './pessoas.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { arquivoAgentes, arquivoCrons, arquivoIntegracoes, arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';

const AGORA = Date.parse('2026-10-19T15:00:00Z');
async function fixture(t) {
 const raiz = await mkdtemp(join(tmpdir(), 'pessoas-')); t.after(() => rm(raiz, { recursive: true, force: true }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
 await writeFile(arquivoPessoas(raiz), JSON.stringify({
  gustavo: { dono: true, numero: '+5551900000009', telegram: { id: 1000000009 } },
  ana: { numero: '+5551900000001', telegram: { id: 1000000001 }, github: { usuario: 'SECRETO_EMAIL', id: 7, tokenId: 'SECRETO_TOKEN' }, liberado: [{ tool: 'linear__create_issue', modo: 'escrita', ate: '2026-10-18' }, { tool: 'linear__list_issues', modo: 'leitura' }] },
 }));
 await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ linear: { url: 'https://mcp.linear.app/mcp', login: 'oauth', tools: ['list_issues'] } }));
 return raiz;
}
async function subir(t, raiz, extra = {}) {
 const sync = [], consultas = [];
 const uso = { listar: async (filtro) => { consultas.push(filtro); return [{ pessoa: 'ana', tipo: 'tool', alvo: 'linear__list_issues', modo: 'leitura', resultado: 'ok', hash: 'a'.repeat(64), quando: '2026-10-19T14:00:00.000Z' }]; } };
 const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: a => { sync.push(a); return { status: 'ok' }; }, pausaSync: 0, uso, ...extra });
 await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
 const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
 const csrf = (await (await fetch(url + '/api/pessoas', { headers: auth })).json()).csrf;
 const post = (rota, corpo, h = { 'x-painel-csrf': csrf }) => fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) });
 return { url, auth, post, sync, consultas };
}

test('tela Pessoas: sessão, csrf e origem; página com o trilho aceso em Pessoas', async t => {
 const { url, auth, post } = await subir(t, await fixture(t));
 assert.equal((await fetch(url + '/api/pessoas')).status, 401);
 assert.equal((await post('/api/pessoas/salvar', {}, {})).status, 403);
 assert.equal((await post('/api/pessoas/salvar', {}, { 'x-painel-csrf': 'errado' })).status, 403);
 const html = await (await fetch(url + '/pessoas', { headers: auth })).text();
 assert.ok(html.includes('data-s="pessoas" aria-current="page"'));
 for (const a of ['/pessoas.js', '/pessoas.css']) assert.equal((await fetch(url + a, { headers: auth })).status, 200, a);
});

test('estado: papel, marca, exceções com validade e tools conhecidas, sem número nem token', async t => {
 const { url, auth } = await subir(t, await fixture(t));
 const d = await (await fetch(url + '/api/pessoas', { headers: auth })).json();
 assert.equal(d.hoje, '2026-10-19');
 assert.deepEqual(d.apps.map(a => [a.id, a.nome, a.tools]), [['linear:linear', 'Linear', ['linear__list_issues']]]);
 assert.deepEqual(d.pessoas.map(p => [p.id, p.papel, p.desenvolvedor, p.telegram]), [['ana', 'colaborador', false, true], ['gustavo', 'dono', false, true]]);
 assert.deepEqual(d.pessoas[0].liberado, [{ tool: 'linear__create_issue', modo: 'escrita', ate: '2026-10-18', vigente: false }, { tool: 'linear__list_issues', modo: 'leitura', ate: null, vigente: true }]);
 const texto = JSON.stringify(d);
 for (const segredo of ['SECRETO', '+5551', 'tokenId', 'usuario']) assert.ok(!texto.includes(segredo), segredo);
});

test('salvar grava papel, marca e exceções em config/pessoas.json e passa pelo git', async t => {
 const raiz = await fixture(t); const { post, sync } = await subir(t, raiz);
 const r = await post('/api/pessoas/salvar', { pessoa: 'ana', papel: 'colaborador', desenvolvedor: true, liberado: [{ tool: ' linear__create_issue ', modo: 'escrita', ate: '2026-12-31' }, { tool: 'linear__list_issues', modo: 'leitura', ate: '' }] });
 assert.equal(r.status, 200);
 const d = await r.json();
 assert.equal(d.commit, 'ok');
 assert.equal(d.pessoa.desenvolvedor, true);
 assert.deepEqual(sync.map(s => s.apenas), [[relativo.pessoas]]);
 const gravado = JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8')).ana;
 assert.deepEqual(gravado.liberado, [{ tool: 'linear__create_issue', modo: 'escrita', ate: '2026-12-31' }, { tool: 'linear__list_issues', modo: 'leitura' }]);
 assert.equal(gravado.github.tokenId, 'SECRETO_TOKEN');
});

test('salvar recusa pessoa de fora, exceção inválida e tirar o último dono, sem gravar', async t => {
 const raiz = await fixture(t); const { post, sync } = await subir(t, raiz);
 const antes = await readFile(arquivoPessoas(raiz), 'utf8');
 const base = { papel: 'colaborador', desenvolvedor: false, liberado: [] };
 assert.equal((await post('/api/pessoas/salvar', { ...base, pessoa: 'bia' })).status, 404);
 assert.equal((await post('/api/pessoas/salvar', { ...base, pessoa: '../x' })).status, 404);
 const ruim = await post('/api/pessoas/salvar', { ...base, pessoa: 'ana', liberado: [{ tool: 'brain_gustavo__ler', modo: 'leitura' }] });
 assert.equal(ruim.status, 400);
 assert.match((await ruim.json()).erro, /não se libera por exceção/);
 assert.equal((await post('/api/pessoas/salvar', { ...base, pessoa: 'ana', liberado: [{ tool: 'linear__x', modo: 'tudo' }] })).status, 400);
 assert.equal((await post('/api/pessoas/salvar', { ...base, pessoa: 'gustavo' })).status, 400);
 assert.equal((await post('/api/pessoas/salvar', { ...base, pessoa: 'ana', desenvolvedor: 'sim' })).status, 400);
 assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes);
 assert.equal(sync.length, 0);
});

test('registro de uso: por pessoa cadastrada; banco fora vira 503 com a frase', async t => {
 const raiz = await fixture(t); const { url, auth, consultas } = await subir(t, raiz);
 const d = await (await fetch(url + '/api/pessoas/uso?pessoa=ana', { headers: auth })).json();
 assert.equal(d.uso[0].alvo, 'linear__list_issues');
 assert.deepEqual(consultas, [{ pessoa: 'ana', limite: 50 }]);
 assert.equal((await fetch(url + '/api/pessoas/uso?pessoa=bia', { headers: auth })).status, 404);
 const fora = await subir(t, raiz, { uso: { listar: async () => { throw Object.assign(new Error('Banco fora do ar. Avise o Gustavo.'), { status: 503 }); } } });
 const r = await fetch(fora.url + '/api/pessoas/uso?pessoa=ana', { headers: fora.auth });
 assert.equal(r.status, 503);
 assert.match((await r.json()).erro, /Banco fora do ar/);
});

test('adicionar pela tela: nome vira perfil sem acento, celular com DDD vira +55, repetido é recusado', async t => {
 const raiz = await fixture(t); const { post, sync } = await subir(t, raiz);
 const r = await post('/api/pessoas/adicionar', { nome: 'Vanusa Moinhos', celular: '(51) 900000099' });
 assert.equal(r.status, 200); const d = await r.json();
 assert.equal(d.pessoa.id, 'vanusa-moinhos'); assert.equal(d.pessoa.nome, 'Vanusa Moinhos'); assert.equal(d.pessoa.papel, 'colaborador');
 const registro = JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8'));
 assert.equal(registro['vanusa-moinhos'].numero, '+5551900000099');
 assert.ok(sync.some(s => s.apenas?.includes(relativo.pessoas)));
 assert.equal((await post('/api/pessoas/adicionar', { nome: 'Vanusa Moinhos', celular: '51 98033 0000' })).status, 409);
 assert.equal((await post('/api/pessoas/adicionar', { nome: 'Enio', celular: '(51) 900000099' })).status, 400, 'celular de outra pessoa');
 assert.equal((await post('/api/pessoas/adicionar', { nome: 'Enio', celular: '123' })).status, 400);
 assert.equal((await post('/api/pessoas/adicionar', { nome: '  ', celular: '51980330000' })).status, 400);
});

test('meu perfil: nome e foto da pessoa da sessão; foto só png, jpg ou webp', async t => {
 const raiz = await fixture(t); const { url, auth, post } = await subir(t, raiz);
 const p = await (await fetch(url + '/api/perfil', { headers: auth })).json();
 assert.deepEqual([p.id, p.nome, p.papel, p.foto], ['gustavo', 'Gustavo', 'dono', false]);
 assert.equal((await (await post('/api/perfil/salvar', { nome: 'Gustavo C.' })).json()).nome, 'Gustavo C.');
 assert.equal((await post('/api/perfil/salvar', { nome: '' })).status, 400);
 const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
 assert.equal((await (await post('/api/perfil/foto', { base64: png.toString('base64') })).json()).foto, true);
 const foto = await fetch(url + '/api/perfil/foto?pessoa=gustavo', { headers: auth });
 assert.equal(foto.headers.get('content-type'), 'image/png');
 assert.equal((await post('/api/perfil/foto', { base64: Buffer.from('GIF89a').toString('base64') })).status, 400);
 assert.equal((await (await post('/api/perfil/remover-foto', {})).json()).foto, false);
 assert.equal((await post('/api/perfil/senha', { atual: 'errada', nova: 'uma-senha-nova' })).status, 400);
 assert.equal((await (await fetch(url + '/api/pessoas', { headers: auth })).json()).pessoas.find(x => x.id === 'gustavo').nome, 'Gustavo C.');
});

test('apagar skill e rotina: só pelo POST com csrf; a pasta e a linha do SKILLS.md saem', async t => {
 const raiz = await fixture(t);
 await mkdir(join(raiz, 'Skills/anotar'), { recursive: true }); await writeFile(join(raiz, 'Skills/anotar/SKILL.md'), '# anotar');
 await writeFile(join(raiz, 'SKILLS.md'), '| Skill | Quando |\n|---|---|\n| `anotar` | "anota" |\n| `lint` | saúde |\n');
 await writeFile(arquivoCrons(raiz), JSON.stringify([{ id: 'c1', pessoa: 'gustavo', horario: '0 9 * * 1', pedido: 'x' }]));
 const { post } = await subir(t, raiz);
 assert.equal((await post('/api/skills/remover', { skill: 'anotar' }, {})).status, 403);
 assert.equal((await post('/api/skills/remover', { skill: 'anotar' })).status, 200);
 assert.ok(!(await readFile(join(raiz, 'SKILLS.md'), 'utf8')).includes('anotar'));
 await assert.rejects(readFile(join(raiz, 'Skills/anotar/SKILL.md')));
 assert.equal((await post('/api/skills/remover', { skill: 'anotar' })).status, 404);
 assert.equal((await post('/api/rotinas/remover', { id: 'c1' })).status, 200);
 assert.deepEqual(JSON.parse(await readFile(arquivoCrons(raiz), 'utf8')), []);
 assert.equal((await post('/api/rotinas/remover', { id: 'c1' })).status, 404);
});

test('tela Pessoas: salvar e adicionar não apagam timesheet de ninguém', async t => {
 const raiz = await fixture(t);
 await writeFile(arquivoPessoas(raiz), JSON.stringify({
  gustavo: { dono: true },
  ana: { numero: '+5551900000001', timesheet: { usuario: 'u@x.com', id: '11111111-2222-4333-8444-555555555555', tokenId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }, timesheetAcoes: true, extra: { a: 1 } },
 }));
 salvarPessoa(raiz, { pessoa: 'ana', papel: 'colaborador', desenvolvedor: false, liberado: [] }, AGORA);
 adicionarPessoa(raiz, { nome: 'Bia', celular: '(51) 90000-0002' }, AGORA);
 assert.deepEqual(lerPessoas(raiz).ana.timesheet, { usuario: 'u@x.com', id: '11111111-2222-4333-8444-555555555555', tokenId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' });
 assert.equal(lerPessoas(raiz).ana.timesheetAcoes, true);
});

// Timesheet por pessoa: login na ficha, token só no .env; reiniciar e gerarConfig são mocks (nada real reinicia).
const UID = '11111111-2222-4333-8444-555555555555';
async function comTimesheet(t) {
 const raiz = await fixture(t);
 await writeFile(join(raiz, '.env'), '# chaves\nOUTRA=1\n');
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, timesheet: { usuario: 'gustavo@x.com' } }, ana: { numero: '+5551900000001' } }));
 const chamadas = [];
 const s = await subir(t, raiz, { reiniciar: (nomes, o) => { chamadas.push(['reiniciar', nomes, o.raiz]); return []; }, gerarConfig: r => async () => { chamadas.push(['config', r]); } });
 return { raiz, chamadas, ...s };
}

test('timesheet: login repetido em outra pessoa recusa com 409, sem gravar nem reiniciar', async t => {
 const { raiz, post, chamadas, sync } = await comTimesheet(t);
 const antes = await readFile(arquivoPessoas(raiz), 'utf8');
 const r = await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'Gustavo@X.com', token: 'abc' });
 assert.equal(r.status, 409);
 assert.equal((await r.json()).erro, 'Esse login do timesheet já é de Gustavo.');
 assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes);
 assert.equal(await readFile(join(raiz, '.env'), 'utf8'), '# chaves\nOUTRA=1\n');
 assert.deepEqual([chamadas, sync], [[], []]);
});

test('timesheet: grava login na ficha e token no .env, reinicia o gateway uma vez e só pessoas.json vai ao commit', async t => {
 const { raiz, post, chamadas, sync } = await comTimesheet(t);
 const r = await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'ana@x.com', token: 'segredo-123' });
 assert.equal(r.status, 200);
 const d = await r.json();
 assert.equal(d.commit, 'ok');
 assert.deepEqual(d.pessoa.timesheet, { usuario: 'ana@x.com' });
 assert.ok(!JSON.stringify(d).includes('segredo-123'));
 assert.deepEqual(chamadas, [['config', raiz], ['reiniciar', ['gateway'], raiz]]);
 assert.deepEqual(sync.map(s => s.apenas), [[relativo.pessoas]]);
 assert.equal(await readFile(join(raiz, '.env'), 'utf8'), '# chaves\nOUTRA=1\nTS_TOKEN_ANA=segredo-123\n');
 const ficha = JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8')).ana;
 assert.deepEqual(ficha.timesheet, { usuario: 'ana@x.com' });
 assert.ok(!JSON.stringify(ficha).includes('segredo-123'));
 // trocar o token regrava a linha no lugar; sem token o do .env fica; só dono
 await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'ana@x.com', token: 'novo' });
 assert.equal(await readFile(join(raiz, '.env'), 'utf8'), '# chaves\nOUTRA=1\nTS_TOKEN_ANA=novo\n');
 await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'ana@x.com' });
 assert.equal(await readFile(join(raiz, '.env'), 'utf8'), '# chaves\nOUTRA=1\nTS_TOKEN_ANA=novo\n');
 assert.equal((await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'nao-e-email' })).status, 400);
 assert.equal((await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'ana@x.com', id: 'x' })).status, 400);
 assert.equal((await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'ana@x.com', id: UID })).status, 200);
 assert.equal(lerPessoas(raiz).ana.timesheet.id, UID);
 assert.equal(chamadas.filter(c => c[0] === 'reiniciar').length, 4);
});

test('timesheet: usuario null tira o login e o token', async t => {
 const { raiz, post } = await comTimesheet(t);
 await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'ana@x.com', token: 'x1' });
 const r = await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: null });
 assert.equal(r.status, 200);
 assert.equal(lerPessoas(raiz).ana.timesheet, undefined);
 assert.equal(await readFile(join(raiz, '.env'), 'utf8'), '# chaves\nOUTRA=1\n');
});

test('timesheet: gerarConfig que falha devolve erro, não reinicia nem commita e deixa ficha e .env já gravados', async t => {
 const raiz = await fixture(t);
 await writeFile(join(raiz, '.env'), '# chaves\nOUTRA=1\n');
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { numero: '+5551900000001' } }));
 const chamadas = [];
 const { post, sync } = await subir(t, raiz, { reiniciar: () => { chamadas.push('reiniciar'); return []; }, gerarConfig: () => async () => { throw new Error('config não passou'); } });
 const r = await post('/api/pessoas/timesheet', { pessoa: 'ana', usuario: 'ana@x.com', token: 'segredo-9' });
 assert.ok(r.status >= 400, 'erro, não 200');
 assert.deepEqual(chamadas, [], 'não reinicia');
 assert.deepEqual(sync, [], 'não commita');
 // estado deixado: gravou antes de gerar a config; o dono repete o pedido para concluir
 assert.deepEqual(lerPessoas(raiz).ana.timesheet, { usuario: 'ana@x.com' });
 assert.equal(await readFile(join(raiz, '.env'), 'utf8'), '# chaves\nOUTRA=1\nTS_TOKEN_ANA=segredo-9\n');
});

test('timesheet: quem não é dono leva recusa, nada é gravado nem reiniciado', async t => {
 const raiz = await fixture(t);
 await writeFile(join(raiz, '.env'), '# chaves\nOUTRA=1\n');
 const inicial = { gustavo: { dono: true }, ana: { dono: true, numero: '+5551900000001' }, bia: { numero: '+5551900000002' } };
 await writeFile(arquivoPessoas(raiz), JSON.stringify(inicial));
 const chamadas = [];
 const { url, sync } = await subir(t, raiz, { reiniciar: () => { chamadas.push('reiniciar'); return []; }, gerarConfig: () => async () => { chamadas.push('config'); } });
 definirSenha(raiz, 'ana', 'senha-da-ana-123'); // depois de subir: com senha por pessoa o login 'dono' deixa de valer
 const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
 const cookie = entrada.headers.get('set-cookie').split(';')[0];
 const csrf = (await (await fetch(url + '/api/pessoas', { headers: { cookie } })).json()).csrf;
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ ...inicial, ana: { numero: '+5551900000001' } })); // ana perde o papel com a sessão aberta
 const antes = await readFile(arquivoPessoas(raiz), 'utf8');
 const r = await fetch(url + '/api/pessoas/timesheet', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ pessoa: 'bia', usuario: 'bia@x.com', token: 'segredo-1' }) });
 assert.ok([403, 503].includes(r.status), `respondeu ${r.status}`);
 assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes);
 assert.equal(await readFile(join(raiz, '.env'), 'utf8'), '# chaves\nOUTRA=1\n');
 assert.deepEqual([chamadas, sync], [[], []]);
});

test('apps da Composio vêm do toolkit guardado, também os custom_*', async t => {
  const { estadoPessoas } = await import('./pessoas.mjs');
  const raiz = await mkdtemp(join(tmpdir(), 'apps-')); t.after(() => rm(raiz, { recursive: true, force: true })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', toolkits: { custom_rd_station_crm: ['CUSTOM_RD_STATION_CRM_DEALS_LIST'], gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  const apps = estadoPessoas(raiz).apps;
  assert.deepEqual(apps.map(a => [a.id, a.nome, a.tools]), [['composio:gmail', 'Gmail', ['composio__GMAIL_FETCH_EMAILS']], ['composio:custom_rd_station_crm', 'RD Station CRM', ['composio__CUSTOM_RD_STATION_CRM_DEALS_LIST']]]);
});

test('pessoas ligado: a lista de exceções não oferece apps da Composio', async t => {
  const { estadoPessoas } = await import('./pessoas.mjs');
  const raiz = await mkdtemp(join(tmpdir(), 'apps-lig-')); t.after(() => rm(raiz, { recursive: true, force: true })); await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } }, linear: { url: 'https://mcp.linear.app/mcp', login: 'oauth', tools: ['list_issues'] } }));
  assert.deepEqual(estadoPessoas(raiz, AGORA).apps.map(a => a.id), ['linear:linear']);
  await rm(join(raiz, 'config', 'cliente.json'));
  assert.deepEqual(estadoPessoas(raiz, AGORA).apps.map(a => a.id), ['composio:gmail', 'linear:linear']);
});

// /api/estado (só do dono): com o canal WhatsApp ativo cada pessoa diz se tem número válido; sem ele, nenhuma chave nova.
async function estadoComModulos(t, modulos) {
 const raiz = await mkdtemp(join(tmpdir(), 'pessoas-zap-')); t.after(() => rm(raiz, { recursive: true, force: true }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { numero: '+5551900000002' }, caio: { numero: 'sem-formato' } }));
 await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
 const pronto = async () => ({ json: async () => ({ ready: true, failing: [] }) });
 const { url, auth } = await subir(t, raiz, { buscar: pronto });
 return (await (await fetch(url + '/api/estado', { headers: auth })).json()).pessoas;
}

test('/api/estado: pessoa ganha whatsapp só com o canal ativo', async t => {
 for (const modulos of [{}, { whatsapp: false }]) {
  const pessoas = await estadoComModulos(t, modulos);
  assert.deepEqual(pessoas.map(p => p.id), ['ana', 'bia', 'caio']);
  for (const p of pessoas) assert.ok(!('whatsapp' in p), JSON.stringify(p));
 }
 const ativo = await estadoComModulos(t, { whatsapp: true });
 assert.deepEqual(ativo.map(p => [p.id, p.whatsapp]), [['ana', false], ['bia', true], ['caio', false]]);
 assert.ok(!JSON.stringify(ativo).includes('+5551'), 'o número não sai no /api/estado');
});

// /api/pessoas é o que a ficha lê: mesma regra do /api/estado, e o número nunca sai.
test('/api/pessoas: pessoa ganha whatsapp só com o canal ativo, lido a cada pedido', async t => {
 const raiz = await mkdtemp(join(tmpdir(), 'pessoas-zap-')); t.after(() => rm(raiz, { recursive: true, force: true }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { numero: '+5551900000002' }, caio: { numero: 'sem-formato' } }));
 const { url, auth } = await subir(t, raiz);
 const ler = async () => (await (await fetch(url + '/api/pessoas', { headers: auth })).json()).pessoas;
 for (const modulos of [{}, { whatsapp: false }]) {
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  for (const p of await ler()) assert.ok(!('whatsapp' in p), JSON.stringify(p));
 }
 await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { whatsapp: true } }));
 const ativo = await ler();
 assert.deepEqual(ativo.map(p => [p.id, p.whatsapp]), [['ana', false], ['bia', true], ['caio', false]]);
 assert.ok(!JSON.stringify(ativo).includes('+5551'));
});

test('/api/pessoas: sem o módulo nenhuma chave nova; com ele, telegramMultipessoa e telegramEditavel, sem o id', async t => {
  const raiz = await fixture(t); const { url, auth } = await subir(t, raiz);
  const ler = async () => (await (await fetch(url + '/api/pessoas', { headers: auth })).json());
  const sem = await ler();
  assert.ok(!('telegramMultipessoa' in sem)); for (const p of sem.pessoas) assert.ok(!('telegramEditavel' in p));
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { telegramMultipessoa: true } }));
  const com = await ler();
  assert.equal(com.telegramMultipessoa, true);
  assert.deepEqual(com.pessoas.map(p => [p.id, p.telegramEditavel]), [['ana', true], ['gustavo', false]]);
  assert.ok(!JSON.stringify(com).includes('1000000001'));
});
test('/api/pessoas/telegram: desligado 404 antes do csrf; ligado grava, troca e tira, e passa pelo git', async t => {
  const raiz = await fixture(t); const { post, sync } = await subir(t, raiz);
  assert.equal((await post('/api/pessoas/telegram', { pessoa: 'ana', id: '990000000002' }, {})).status, 404);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { telegramMultipessoa: true } }));
  assert.equal((await post('/api/pessoas/telegram', { pessoa: 'ana', id: '990000000002' }, {})).status, 403);
  const r = await post('/api/pessoas/telegram', { pessoa: 'ana', id: '990000000002' });
  assert.equal(r.status, 200); assert.equal((await r.json()).pessoa.telegram, true);
  assert.equal(lerPessoas(raiz).ana.telegram.id, 990000000002);
  assert.deepEqual(sync.map(s => s.apenas), [[relativo.pessoas]]);
  assert.equal((await post('/api/pessoas/telegram', { pessoa: 'ana', id: null })).status, 200);
  assert.equal(lerPessoas(raiz).ana.telegram, undefined);
});
test('salvar papel ou liberação com o módulo: a pessoa devolvida ainda traz telegramEditavel', async t => {
  const raiz = await fixture(t); const { post } = await subir(t, raiz);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { telegramMultipessoa: true } }));
  const d = await (await post('/api/pessoas/salvar', { pessoa: 'ana', papel: 'colaborador', desenvolvedor: false, liberado: [] })).json();
  assert.equal(d.pessoa.telegramEditavel, true);
  const g = await (await post('/api/pessoas/salvar', { pessoa: 'gustavo', papel: 'dono', desenvolvedor: false, liberado: [] })).json();
  assert.equal(g.pessoa.telegramEditavel, false);
});
test('/api/pessoas/telegram recusa sem gravar: dono do bot, id de outro, id torto, pessoa de fora', async t => {
  const raiz = await fixture(t); const { post } = await subir(t, raiz);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { telegramMultipessoa: true } }));
  const antes = await readFile(arquivoPessoas(raiz), 'utf8');
  assert.equal((await post('/api/pessoas/telegram', { pessoa: 'gustavo', id: '990000000009' })).status, 400);
  assert.equal((await post('/api/pessoas/telegram', { pessoa: 'ana', id: '1000000009' })).status, 409);
  for (const id of ['@ana', '-5', '1.5', '', '007', '1234567890123456', 990000000002]) assert.equal((await post('/api/pessoas/telegram', { pessoa: 'ana', id })).status, 400, String(id));
  assert.equal((await post('/api/pessoas/telegram', { pessoa: 'ze', id: '990000000005' })).status, 404);
  assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes);
});

// Agentes de cada pessoa (entrega 6): grava, regenera e volta atrás se o gateway recusar.
async function comAgentes(t) {
 const raiz = await fixture(t);
 const ag = { nome: 'Finanças', personagem: 'financas', faz: 'x', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' };
 await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: ag, agenda: { ...ag, nome: 'Agenda', personagem: 'agenda' } } }));
 return raiz;
}

test('salvarAgentesDaPessoa grava a lista e regenera a config', async t => {
 const raiz = await comAgentes(t); let n = 0;
 const r = await salvarAgentesDaPessoa({ raiz, pessoa: 'ana', agentes: ['financas'], regenerar: async () => { n++; } });
 assert.equal(n, 1);
 assert.deepEqual(lerPessoas(raiz).ana.agentes, ['financas']);
 assert.deepEqual(r.pessoa.agentes, ['financas']); assert.deepEqual(r.mexidos, [relativo.pessoas]);
});

test('gateway recusou o acesso: config/pessoas.json volta byte a byte e a config é gerada de novo', async t => {
 const raiz = await comAgentes(t), antes = await readFile(arquivoPessoas(raiz), 'utf8'); let n = 0;
 await assert.rejects(salvarAgentesDaPessoa({ raiz, pessoa: 'ana', agentes: ['financas'], regenerar: async () => { n++; throw new Error('não'); } }),
  e => e.status === 500 && e.message === 'O gateway recusou a mudança; nada foi salvo.');
 assert.equal(n, 2);
 assert.deepEqual(JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8')), JSON.parse(antes));
});

test('gateway recusou o acesso: o que outra tela gravou nesse meio tempo fica', async t => {
 const raiz = await comAgentes(t);
 const regenerar = async () => { const p = JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8')); p.ana.desenvolvedor = true; await writeFile(arquivoPessoas(raiz), JSON.stringify(p)); throw new Error('não'); };
 await assert.rejects(salvarAgentesDaPessoa({ raiz, pessoa: 'ana', agentes: ['financas'], regenerar }), e => e.status === 500);
 const ana = lerPessoas(raiz).ana;
 assert.equal(ana.desenvolvedor, true); assert.equal(ana.agentes, undefined);
});

test('POST /api/pessoas/agentes: pessoa que não existe 404, dono grava e regenera', async t => {
 const raiz = await comAgentes(t); let n = 0;
 const { post } = await subir(t, raiz, { regenerarConfig: async () => { n++; } });
 assert.equal((await post('/api/pessoas/agentes', { pessoa: 'zé', agentes: [] })).status, 404);
 const ok = await post('/api/pessoas/agentes', { pessoa: 'ana', agentes: ['financas'] });
 assert.equal(ok.status, 200); assert.deepEqual((await ok.json()).pessoa.agentes, ['financas']); assert.equal(n, 1);
 assert.deepEqual(lerPessoas(raiz).ana.agentes, ['financas']);
});

test('acesso do dono: 400; pessoa que não existe: 404; formato errado: 400', async t => {
 const raiz = await comAgentes(t), regenerar = async () => {};
 await assert.rejects(salvarAgentesDaPessoa({ raiz, pessoa: 'gustavo', agentes: 'todos', regenerar }), e => e.status === 400 && e.message === 'O dono usa todos os agentes.');
 await assert.rejects(salvarAgentesDaPessoa({ raiz, pessoa: 'zé', agentes: [], regenerar }), e => e.status === 404);
 await assert.rejects(salvarAgentesDaPessoa({ raiz, pessoa: 'ana', agentes: 'financas', regenerar }), e => e.status === 400);
 await assert.rejects(salvarAgentesDaPessoa({ raiz, pessoa: 'ana', agentes: [1], regenerar }), e => e.status === 400);
});
