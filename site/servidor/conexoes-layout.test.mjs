// Tela Conexões no servidor de verdade: só o catálogo de apps, na largura toda; o que está ligado aparece como "Conectado".
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoPessoas, arquivoIntegracoes, pastaConexoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });

// `gh`: o que o `gh` do Desenvolvedor diria (falso: o teste nunca pergunta ao gh desta máquina). `githubAgentes`: a Composio
// tem uma conta GitHub ligada (o acesso dos agentes).
async function subir(t, { largura = 1280, altura = 900, linear = false, env = {}, contasFin = ['gmail_a'], gh = { gh: true, logado: false, conta: null }, githubAgentes = false, buscarApps = async () => { throw new Error('sem rede no teste'); }, ingles = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'conexoes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } }, ...(linear && { linear: { login: 'oauth', nome: 'Linear', url: 'https://mcp.linear.app/mcp', tools: ['ler'] } }) }));
  if (linear) { await mkdir(pastaConexoes(raiz), { recursive: true }); await writeFile(join(pastaConexoes(raiz), 'linear.json'), '{}'); }
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: '', modelo: 'claude', contas: contasFin, criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const rede = async (u, o) => {
    const m = JSON.parse(o.body);
    if (m.method !== 'tools/call') return resp({ jsonrpc: '2.0', id: m.id, result: {} });
    const r = m.params.arguments.toolkits[0].action === 'list'
      ? { data: { results: { gmail: { status: 'active', accounts: [{ id: 'gmail_a', alias: 'pessoal', status: 'active', user_info: { email: 'a@x.com' } }, { id: 'gmail_b', alias: 'trabalho', status: 'active', user_info: { email: 'b@x.com' } }, { id: 'gmail_c', alias: '', status: 'active', user_info: { email: 'a@x.com' } }, { id: 'gmail_d', alias: '', status: 'active', user_info: { email: 'b@x.com' } }] }, ...(githubAgentes && { github: { status: 'active', accounts: [{ id: 'github_a', alias: '', status: 'active', user_info: { login: 'bruno-dev' } }] } }) } } } : { data: {} };
    return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
  };
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, loginGithub: { estado: async () => gh, entrar: async () => ({}), esperar: async () => ({}) }, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), buscarApps, env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't', ...env } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0], [nome, valor] = cookie.split('=');
  const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  await fetch(url + '/api/composio/atualizar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: '{}' });
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' }); t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }, ...(ingles ? [{ name: 'painel_idioma', value: 'en', url }] : [])]);
  const p = await ctx.newPage(); p.erros = [];
  // As consultas /api/* do trilho e da página dão 403/503 para quem não é dono: esperado. Arquivo estático falho ou erro de script conta.
  p.on('response', r => r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/api/') && p.erros.push(r.status() + ' ' + r.url()));
  p.on('pageerror', e => p.erros.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && p.erros.push(m.text()));
  await p.goto(url + '/conexoes');
  p.raiz = raiz;
  return p;
}

const foto = async (p, nome) => { if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, nome + '.png') }); };

// A lista "Conectados" saiu da página (o Mapa mostra quem usa cada conta); o servidor segue mandando as ligações.
const estado = p => p.evaluate(() => fetch('/api/estado', { cache: 'no-store' }).then(r => r.json()));

test('navegador só do .env e timesheet seguem no estado, sem segredo; sem TS_MCP_URL não há timesheet nem GitHub do brain', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900, env: { PLAYWRIGHT_MCP_EXTENSION_TOKEN: 'segredo-do-env', TS_MCP_URL: 'https://ts.exemplo/mcp?k=segredo-ts', GITHUB_TOKEN: 'ghp_segredo' }, contasFin: ['gmail_a', 'navegador', 'timesheet'] });
  const e = await estado(p), txt = JSON.stringify(e.conexoes);
  assert.match(txt, /navegador/i); assert.match(txt, /timesheet/i); assert.doesNotMatch(txt, /github/i);
  assert.doesNotMatch(JSON.stringify(e), /segredo/);
  assert.equal(await p.locator('.conexoes-lista, #conectadas').count(), 0, 'sem a lista na página');
});

test('sem TS_MCP_URL e sem token do navegador o estado não ganha as duas ligações', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { env: { GITHUB_TOKEN: 'ghp_segredo' } });
  const c = (await estado(p)).conexoes;
  assert.doesNotMatch(JSON.stringify(c), /timesheet|github/i);
  assert.notEqual(c.find(x => x.id === 'navegador')?.estado, 'conectado', 'navegador sem token não conta como ligado');
});

test('desktop: só os apps, na largura toda; catálogo curto em "Populares", pílulas de categoria e várias colunas', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900 });
  await p.locator('.catalogo .app').first().waitFor();
  assert.equal(await p.locator('.loja-cabeca p').textContent(), 'Conecte as ferramentas que seus agentes usam.');
  assert.equal(await p.getByText('Conectados', { exact: true }).count(), 0, 'sem a lista Conectados');
  assert.equal(await p.locator('.duas, main aside').count(), 0, 'sem coluna do lado (a barra lateral do painel não conta)');
  // Vista padrão: Populares marcada, no máximo 12 apps, sem cabeçalhos; a página não vira uma lista infinita.
  const pilulas = p.locator('#pilulas .pilula');
  assert.equal(await pilulas.first().textContent(), 'Populares');
  assert.equal(await pilulas.first().getAttribute('aria-pressed'), 'true');
  assert.ok(await pilulas.count() > 5);
  const apps = p.locator('.catalogo .app');
  assert.ok(await apps.count() <= 12);
  assert.equal(await p.locator('.catalogo h3').count(), 0);
  assert.equal(await p.locator('.ver-todos').count(), 0);
  assert.ok(await p.evaluate(() => document.documentElement.scrollHeight) < 900 * 1.7, 'cerca de uma tela e meia');
  const [a, b] = await apps.evaluateAll(l => l.slice(0, 2).map(e => e.getBoundingClientRect()));
  assert.ok(Math.abs(a.top - b.top) < 1 && b.left > a.right, 'colunas lado a lado');
  // O catálogo vai até a borda direita da página (o padding do .casa), sem largura máxima.
  // E começa logo depois do menu lateral (264 px desde 3a2b99b): a largura toda é a que sobra ao lado dele.
  const { direita, esquerda, busca, catalogo } = await p.evaluate(() => {
    const cat = document.querySelector('.catalogo').getBoundingClientRect();
    return { direita: innerWidth - cat.right, esquerda: cat.left - document.getElementById('sb').getBoundingClientRect().right, catalogo: cat.width, busca: document.querySelector('.catalogo-topo').getBoundingClientRect().width };
  });
  assert.ok(direita <= 41, `catálogo esticado até a borda (sobra ${direita}px)`);
  assert.ok(esquerda >= 0 && esquerda <= 41, `catálogo logo depois do menu (sobra ${esquerda}px)`);
  assert.ok(busca >= catalogo - 1, `a fileira da busca ocupa a largura (${busca} de ${catalogo}px)`);
  // O Gmail da conta ligada aparece como conectado, sem botão.
  assert.equal(await p.locator('.app', { hasText: 'Gmail' }).locator('.app-ja').textContent(), 'Conectado');
  // Uma categoria: todos os dela, a pílula marcada e o foco nela.
  await pilulas.filter({ hasText: /^Documentos$/ }).click();
  assert.equal(await p.locator('#pilulas [aria-pressed=true]').textContent(), 'Documentos');
  assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Documentos');
  assert.ok((await p.locator('.catalogo .app strong').allTextContents()).includes('Dropbox'));
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(p.erros.filter(e => !/404|503/.test(e)), []);
});

test('celular 390x844: tudo numa coluna, sem rolagem lateral', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, altura: 844 });
  await p.locator('.catalogo .app').first().waitFor();
  const [a, b] = await p.locator('.catalogo .app').evaluateAll(l => l.slice(0, 2).map(e => e.getBoundingClientRect()));
  assert.ok(b.top >= a.bottom - 1, 'uma coluna');
  assert.equal(await p.locator('.catalogo .app:visible').count(), 6, 'no celular, seis populares');
  assert.ok(await p.evaluate(() => document.documentElement.scrollHeight) < 844 * 1.8);
  // As pílulas rolam de lado dentro da fileira, não a página.
  assert.ok(await p.locator('#pilulas').evaluate(e => e.scrollWidth > e.clientWidth));
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('busca filtra o catálogo na hora; sem resultado, procura no catálogo completo; "Conectar" abre o login do app pelo catálogo', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900 });
  await p.locator('.catalogo .app').first().waitFor();
  await p.locator('#pilulas .pilula', { hasText: 'Design' }).click();
  await p.locator('#filtro').fill('drive');
  assert.equal(await p.locator('#pilulas [aria-pressed=true]').count(), 0, 'buscando, a pílula não vale');
  // Nome que começa com a palavra vem antes; o id também conta (pipedrive).
  assert.deepEqual(await p.locator('.catalogo .app strong').allTextContents(), ['Google Drive', 'OneDrive', 'Pipedrive']);
  await p.locator('#filtro').press('Escape');
  assert.equal(await p.locator('#pilulas [aria-pressed=true]').textContent(), 'Design', 'limpar a busca volta à pílula');
  assert.ok((await p.locator('.catalogo .app strong').allTextContents()).includes('Figma'));
  // Nada na lista: o botão leva à busca antiga (POST /api/fontes/buscar), dentro do diálogo.
  const buscas = [];
  await p.route('**/api/fontes/buscar', r => { buscas.push(JSON.parse(r.request().postData())); r.fulfill({ json: { achado: false, mensagem: 'Ainda não dá para conectar este app pelo painel.' } }); });
  await p.locator('#filtro').fill('pipefy');
  await p.locator('.catalogo-vazio').getByRole('button', { name: 'Procurar “pipefy” no catálogo completo' }).click();
  await p.locator('#ligar .ligar-cartao.vazio').waitFor();
  assert.deepEqual(buscas, [{ nome: 'pipefy' }]);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#ligar').evaluate(d => d.open), false);
  // "Conectar": o diálogo abre com o app e o servidor recebe só o id, marcado como do catálogo.
  const entradas = [];
  await p.route('**/api/fontes/entrar', r => { entradas.push(JSON.parse(r.request().postData())); r.fulfill({ json: { url: 'about:blank' } }); });
  await p.locator('#filtro').fill('');
  await p.locator('#pilulas .pilula', { hasText: 'Populares' }).click();
  const [aba] = await Promise.all([p.context().waitForEvent('page'), p.locator('.app', { hasText: 'Slack' }).getByRole('button', { name: 'Conectar Slack' }).click()]);
  await p.locator('#ligar .ligar-cartao.espera').waitFor();
  assert.match(await p.locator('#ligar .ligar-cartao.espera strong').textContent(), /Entre no Slack/);
  assert.deepEqual(entradas, [{ id: 'slack', catalogo: true }]);
  assert.equal(await aba.evaluate(() => window.opener === null), true, 'o site do login não alcança a aba do painel');
  await p.locator('#fechar-ligar').click();
  // "Adicionar personalizado": o endereço do servidor MCP.
  await p.locator('#personalizado').click();
  assert.equal(await p.locator('#ligar input[type=url]').evaluate(e => e === document.activeElement), true);
});

// A página pública da Composio, de onde sai o catálogo: `apps` é [slug, nome, categoria, descrição, com login pronto?].
const paginaDaComposio = apps => async () => ({ ok: true, text: async () => `<script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(apps.map(([slug, name, cat, short_description = '', pronto = true], id) => ({ id, documentId: slug, name, slug, short_description, categories: [cat], is_live: true, is_composio_managed: pronto, authentication_methods: [{ id: 1, method_type: 'oauth2' }] }))))}])</script>` });
const REDES = [['twitter', 'Twitter', 'social media', 'Twitter is a social platform.', false], ['linkedin', 'LinkedIn', 'social media'], ['instagram', 'Instagram', 'social media'], ['reddit', 'Reddit', 'social media'],
  ...Array.from({ length: 20 }, (_, i) => [`novo_${String.fromCharCode(97 + i)}`, `Novo ${i}`, 'crm', 'Novo is a sales tool. More.'])];

for (const ingles of [false, true]) test(`app sem login pronto na Composio (${ingles ? 'inglês' : 'português'}): a caixa diz antes o que falta, sem abrir aba; "Tentar mesmo assim" entra`, { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { buscarApps: paginaDaComposio(REDES), ingles }), entradas = []; let recusa = true, abas = 0;
  p.context().on('page', () => { abas++; });
  await p.route('**/api/fontes/entrar', r => { entradas.push(JSON.parse(r.request().postData())); recusa ? r.fulfill({ status: 409, json: { erro: 'A Composio não tem o app.' } }) : r.fulfill({ json: { url: 'about:blank' } }); });
  await p.locator('#filtro').fill('twitter');
  const conectar = p.getByRole('button', { name: `${ingles ? 'Connect' : 'Conectar'} X (Twitter)` }), caixa = p.locator('#ligar .ligar-cartao');
  await conectar.click();
  assert.equal(await caixa.locator('.ligar-falta').textContent(), ingles
    ? "X (Twitter) only connects through a developer app of your own, created on its site and added in Composio's dashboard."
    : 'X (Twitter) só conecta com um app de desenvolvedor seu, criado no site dele e cadastrado no painel da Composio.');
  const guia = caixa.getByRole('link', { name: ingles ? 'See how on Composio' : 'Ver como na Composio' });
  assert.deepEqual(await guia.evaluate(a => [a.href, a.target, a.rel]), ['https://docs.composio.dev/toolkits/twitter', '_blank', 'noopener noreferrer']);
  assert.equal(await guia.evaluate(a => a === document.activeElement), true);
  assert.notEqual(...await guia.evaluate(a => { const e = getComputedStyle(a); return [e.color, e.backgroundColor]; }), 'o texto do link se lê sobre o botão');
  assert.deepEqual([entradas.length, abas], [0, 0], 'nada antes da escolha');
  await foto(p, `x-${ingles ? 'en' : 'pt'}`);
  // Recusado: a mesma caixa, com o motivo embaixo.
  const tentar = caixa.getByRole('button', { name: ingles ? 'Try anyway' : 'Tentar mesmo assim' });
  await tentar.click();
  await p.locator('#ligar .ligar-msg.erro', { hasText: 'A Composio não tem o app.' }).waitFor();
  assert.equal(await guia.count(), 1);
  // Quem já cadastrou o próprio app entra como nos outros.
  recusa = false; await tentar.click();
  await p.locator('#ligar .ligar-cartao.espera').waitFor();
  assert.deepEqual(entradas, [{ id: 'twitter', catalogo: true }, { id: 'twitter', catalogo: true }]);
  // Achado só na busca do catálogo completo: a mesma caixa, e o login segue sem a marca de catálogo.
  await p.route('**/api/fontes/buscar', r => r.fulfill({ json: { achado: true, tipo: 'composio', id: 'strava', nome: 'Strava', selo: 'via Composio', semLogin: true } }));
  await p.locator('#fechar-ligar').click(); await p.locator('#filtro').fill('strava'); await p.locator('.catalogo-vazio button').click();
  await caixa.locator('.ligar-falta', { hasText: 'Strava' }).waitFor();
  await tentar.click(); await p.locator('#ligar .ligar-cartao.espera').waitFor();
  assert.deepEqual(entradas.at(-1), { id: 'strava' });
  assert.deepEqual(p.erros.filter(e => !/\/marcas\/composio\//.test(e)), [], 'sem rede, a logo não vem e vira a inicial');
});

test('painel em inglês: categorias, linhas e nomes em inglês, e a busca acha pelo que está na tela', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { ingles: true, largura: 1440 });
  await p.locator('.catalogo .app').first().waitFor();
  const pilulas = await p.locator('#pilulas .pilula').allTextContents();
  assert.deepEqual(pilulas.slice(0, 5), ['Popular', 'Communication', 'Productivity', 'Documents', 'Scheduling']);
  assert.equal(pilulas.at(-1), 'Other');
  assert.equal(await p.locator('.app', { hasText: 'Notion' }).locator('.app-desc').textContent(), 'Team notes, documents and databases');
  await p.locator('#pilulas .pilula', { hasText: /^Social media$/ }).click();
  assert.equal(await p.locator('.catalogo ul').getAttribute('aria-label'), 'Social media apps');
  const achar = async termo => { await p.locator('#filtro').fill(termo); return p.locator('.catalogo .app strong').allTextContents(); };
  assert.ok((await achar('mentions')).includes('X (Twitter)'));
  assert.ok((await achar('scheduling')).includes('Calendly'));
  assert.deepEqual(await achar('google photos'), ['Google Photos']);
  assert.equal(await p.locator('.catalogo h3').textContent(), 'Documents 1');
  // Nada em português na lista inteira.
  const { apps } = await p.evaluate(() => fetch('/api/composio/apps').then(r => r.json()));
  assert.deepEqual(apps.filter(a => /[^\x20-\x7e]/.test(a.nome + a.categoria + a.descricao)), []);
});

test('catálogo: o campo de busca é uma pílula só, sem borda nem contorno no input de dentro', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900 });
  const campo = p.locator('.catalogo-busca input');
  await campo.waitFor();
  const estilo = async () => campo.evaluate(e => { const c = getComputedStyle(e); return { borda: ['Top', 'Right', 'Bottom', 'Left'].map(l => c['border' + l + 'Width']).join(' '), contorno: c.outlineStyle + ' ' + c.outlineWidth, sombra: c.boxShadow, fundo: c.backgroundColor, aparencia: c.appearance }; });
  const repouso = await estilo();
  assert.equal(repouso.borda, '0px 0px 0px 0px'); assert.match(repouso.contorno, /^(none|solid) 0px$/); assert.equal(repouso.sombra, 'none'); assert.equal(repouso.fundo, 'rgba(0, 0, 0, 0)');
  await foto(p, 'conexoes-busca-repouso');
  await campo.focus();
  const foco = await estilo();
  assert.equal(foco.borda, '0px 0px 0px 0px'); assert.match(foco.contorno, /^(none|solid) 0px$/); assert.equal(foco.sombra, 'none');
  // O foco aparece na pílula: borda contínua na cor de destaque.
  const pilula = await p.locator('.catalogo-busca').evaluate(e => { const c = getComputedStyle(e); return { estilo: c.borderTopStyle, cor: c.borderTopColor, fundo: c.backgroundColor }; });
  assert.equal(pilula.estilo, 'solid');
  await foto(p, 'conexoes-busca-foco');
  const laterais = await p.locator('.catalogo-busca > *').evaluateAll(l => l.map(e => { const c = getComputedStyle(e); return c.borderLeftWidth + '/' + c.borderRightWidth + '/' + c.outlineWidth; }));
  assert.equal(laterais[1], '0px/0px/0px');
  assert.equal(await campo.getAttribute('placeholder'), 'Buscar app');
  assert.ok(await campo.evaluate(e => { const c = getComputedStyle(e), m = document.createElement('canvas').getContext('2d'); m.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; return m.measureText(e.placeholder).width <= e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight); }), 'o placeholder cabe inteiro');
});

// Primeiro passo: sem Composio ligada a página mostra só o cartão "Ligue a Composio".
const semComposio = { env: { COMPOSIO_MCP_URL: '', COMPOSIO_MCP_TOKEN: '' } };

test('sem Composio: só o cartão "Ligue a Composio"; lista e catálogo escondidos; nenhum nome técnico', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { ...semComposio, largura, altura });
    const cartao = p.locator('.passo-composio');
    await cartao.waitFor();
    assert.equal(await cartao.locator('h2').textContent(), 'Ligue a Composio');
    assert.equal(await cartao.locator('ol li').count(), 4);
    assert.match(await cartao.locator('ol').innerText(), /Settings[\s\S]*Sessions & API Key[\s\S]*Copy[\s\S]*ck_/);
    assert.equal(await cartao.locator('input[type=url]').count(), 0, 'o endereço do MCP é fixo');
    assert.equal(await cartao.locator('input[type=password][autocomplete=off]').count(), 1);
    assert.equal(await cartao.locator('button[type=submit]').textContent(), 'Conferir e ligar');
    assert.equal(await p.locator('#tela').isVisible(), false, 'lista e catálogo escondidos');
    assert.ok(!(await p.locator('body').innerText()).includes('COMPOSIO_MCP'));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem lateral');
    // O WhatsApp fica ao lado do cartão da Composio na largura toda; no celular, embaixo.
    await p.locator('.passo .wpp-secao .wpp').waitFor();
    const [c, w] = await p.evaluate(() => ['.passo-composio', '.passo .wpp'].map(s => document.querySelector(s).getBoundingClientRect().toJSON()));
    if (largura === 1440) {
      assert.ok(Math.abs(c.top - w.top) < 1 && w.left > c.right, 'lado a lado');
      assert.ok(largura - w.right <= 41, 'esticado até a borda');
    } else assert.ok(w.top >= c.bottom, 'no celular, um embaixo do outro');
    await foto(p, `composio-passo-vazio-${largura}`);
    assert.deepEqual(p.erros, []);
  }
});

test('sem Composio: erro do servidor aparece em role=status e a chave segue no campo; ligou: limpa a chave e mostra a tela normal', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { ...semComposio, largura, altura });
    let ligada = false, corpo = null;
    await p.route('**/api/composio/ligar', async r => {
      corpo = JSON.parse(r.request().postData());
      if (!ligada) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ erro: 'A Composio recusou o endereço ou a chave. Confira e cole de novo.' }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });
    await p.route('**/api/estado', async r => { const res = await r.fetch(); const j = await res.json(); if (ligada) j.composioLigada = true; await r.fulfill({ response: res, json: j }); });
    await p.reload();
    const cartao = p.locator('.passo-composio');
    await cartao.locator('input[type=password]').fill('ck_segredo');
    await cartao.locator('button[type=submit]').click();
    const msg = cartao.locator('[role=status]');
    await p.waitForFunction(() => /recusou/.test(document.querySelector('.passo-composio [role=status]')?.textContent || ''));
    assert.deepEqual(corpo, { url: 'https://connect.composio.dev/mcp', chave: 'ck_segredo' });
    assert.equal(await cartao.locator('input[type=password]').inputValue(), 'ck_segredo');
    await foto(p, `composio-passo-erro-${largura}`);
    ligada = true;
    await cartao.locator('button[type=submit]').click();
    await p.locator('#tela').waitFor({ state: 'visible' });
    assert.equal(await p.locator('.passo-composio').count(), 0);
    assert.ok(!(await p.content()).includes('ck_segredo'), 'chave não fica na página');
    await p.locator('#t-catalogo').waitFor();
    await foto(p, `composio-passo-depois-${largura}`);
  }
});

test('com Composio ligada o cartão não aparece', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.locator('.catalogo .app').first().waitFor();
  assert.equal(await p.locator('.passo-composio').count(), 0);
  assert.equal(await p.locator('#tela').isVisible(), true);
});

test('troca de página: avatar e limites já vêm na primeira tela, antes da rede responder', async (t) => {
  const p = await subir(t);
  const base = new URL(p.url()).origin, agora = Date.now();
  const limites = { provedores: [{ id: 'opencode', nome: 'OpenCode Go', contas: [{ conta: null, janelas: [{ id: 'sessao', uso: 0.24, renovaEm: agora + 3600e3 }, { id: 'semana', uso: 0.09, renovaEm: agora + 86400e3 }], lidoEm: agora }] }], agora };
  let atraso = 0;
  await p.route('**/api/limites', async (r) => { await new Promise((ok) => setTimeout(ok, atraso)); await r.fulfill({ contentType: 'application/json', body: JSON.stringify(limites) }); });
  await p.reload(); await p.waitForSelector('#limites .lim-botao');
  await p.waitForFunction(() => document.querySelector('.eu-av')?.textContent.trim());
  // Próxima página com a rede lenta: o que aparece antes dela responder é o guardado.
  atraso = 4000;
  await p.route('**/api/perfil', async (r) => { await new Promise((ok) => setTimeout(ok, 4000)); await r.continue(); });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' });
  const cedo = await p.evaluate(() => ({ limites: !document.getElementById('limites').hidden && document.querySelectorAll('#limites .lim-botao').length, avatar: document.querySelector('.eu-av').textContent.trim(), rotulo: document.querySelector('#limites .lim-rotulo')?.textContent }));
  assert.deepEqual(cedo, { limites: 1, avatar: 'A', rotulo: '24%' });
  assert.deepEqual(p.erros.filter((e) => !e.includes('/marcas/composio/')), []);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#limites .lim-tira i')).getPropertyValue('--usado').trim()), '24%');
});

test('o texto das seções da barra tem a mesma cor na Equipe e nas Conexões', async (t) => {
  const p = await subir(t);
  const cor = () => p.evaluate(() => getComputedStyle(document.querySelector('#trilho a:not([aria-current])')).color);
  const aqui = await cor();
  await p.goto(new URL(p.url()).origin + '/'); await p.waitForSelector('#trilho a');
  assert.equal(await cor(), aqui);
});

test('barra lateral: "Agentes" tem o mesmo tamanho em Conexões, Equipe, Mapa e na conversa', { skip: !CHROME, timeout: 90000 }, async t => {
  const p = await subir(t);
  const base = new URL(p.url()).origin, tamanhos = {};
  for (const rota of ['/conexoes', '/pessoas', '/', '/conversa']) {
    await p.goto(base + rota); await p.locator('#sb-agentes-t').waitFor();
    tamanhos[rota] = await p.locator('#sb-agentes-t').evaluate((e) => getComputedStyle(e).fontSize);
  }
  assert.equal(new Set(Object.values(tamanhos)).size, 1, JSON.stringify(tamanhos));
});

for (const largura of [1440, 390]) {
  test(`limites a ${largura} px: o OpenCode Go com o uso de cada janela`, { skip: !CHROME, timeout: 90000 }, async (t) => {
    const p = await subir(t, { largura });
    const base = new URL(p.url()).origin, agora = Date.now();
    const janelas = [{ id: 'sessao', uso: 0.24, renovaEm: agora + 3600e3 }, { id: 'semana', uso: 0.45, renovaEm: agora + 86400e3 }];
    const limites = { provedores: [{ id: 'opencode', nome: 'OpenCode Go', contas: [{ conta: null, janelas, lidoEm: agora }] }], agora };
    await p.route('**/api/limites', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(limites) }));
    const abrirCartao = async () => { await p.reload(); if (largura < 760) await p.locator('#sb-abrir').click(); await p.waitForSelector('#limites .lim-botao'); await p.locator('#limites .lim-botao').click(); await p.locator('#lim-cartao').waitFor(); };
    await abrirCartao();
    const botao = () => p.locator('#limites .lim-botao');
    assert.equal(await p.locator('#limites .lim-rotulo').textContent(), '45%');
    assert.match(await botao().getAttribute('aria-label'), /^OpenCode Go: 45% usado \(semana\)/);
    const cartao = await p.locator('#lim-cartao').innerText();
    assert.match(cartao, /OpenCode Go/); assert.doesNotMatch(cartao, /livre/);
    assert.match(cartao, /5 horas\s*24%/); assert.match(cartao, /Semana\s*45%/);
    await p.waitForTimeout(900); await foto(p, `limites-${largura}`);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });
}

test('limites: a primeira leitura do OpenCode falhou e o item fica na barra; abrir tenta de novo e diz que não deu; Atualizar traz o número', { skip: !CHROME, timeout: 90000 }, async (t) => {
  const p = await subir(t), agora = Date.now();
  let fora = true;
  const conta = () => (fora ? { conta: null, janelas: [], lidoEm: null } : { conta: null, janelas: [{ id: 'sessao', uso: 0.24, renovaEm: agora + 3600e3 }], lidoEm: agora });
  await p.route(/\/api\/limites(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ provedores: [{ id: 'opencode', nome: 'OpenCode Go', contas: [conta()] }], agora }) }));
  await p.reload(); await p.waitForSelector('#limites .lim-botao');
  assert.equal(await p.locator('#limites .lim-rotulo').textContent(), '–');
  assert.match(await p.locator('#limites .lim-botao').getAttribute('aria-label'), /sem leitura recente/);
  await p.locator('#limites .lim-botao').click();
  await p.locator('#lim-cartao .lim-lido.erro').waitFor();
  assert.match(await p.locator('#lim-cartao').innerText(), /Ainda sem leitura[\s\S]*Não consegui ler/);
  fora = false;
  await p.locator('#lim-cartao .lim-atualizar').click();
  await p.waitForFunction(() => document.querySelector('#limites .lim-rotulo').textContent === '24%');
  assert.match(await p.locator('#lim-cartao').innerText(), /5 horas\s*24%/);
  assert.equal(await p.locator('#lim-cartao .lim-lido').count(), 0);
});

// O GitHub são dois acessos à mesma conta (o do Desenvolvedor e o dos agentes, pela Composio). Aqui o app mostra o mesmo
// estado do passo GitHub de Configurações e leva até lá, em vez de abrir um segundo login.
// As logos dos apps não existem no teste (sem rede): o 404 delas não conta como erro da tela.
const errosDaTela = (...ps) => ps.flatMap(p => p.erros).filter(e => !/\/marcas\/composio\//.test(e));
const appGithub = async (p) => {
  await p.locator('.catalogo .app').first().waitFor();
  await p.locator('#filtro').fill('github');
  const app = p.locator('.catalogo .app', { has: p.locator('strong', { hasText: /^GitHub$/ }) });
  await app.waitFor();
  return app;
};

test('GitHub: nada conectado, o app leva ao passo GitHub de Configurações (não abre outro login)', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440 });
  const app = await appGithub(p);
  const link = app.getByRole('link', { name: 'Conectar GitHub: Desenvolvedor e agentes' });
  assert.equal(await link.getAttribute('href'), '/configuracoes#github');
  assert.equal(await app.getByRole('button').count(), 0, 'sem o botão que abre o login da Composio');
  await foto(p, 'conexoes-github-nada');
  assert.deepEqual(errosDaTela(p), []);
});

test('GitHub: só o Desenvolvedor, o app diz que faltam os agentes e pede para completar', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, gh: { gh: true, logado: true, conta: 'bruno-dev' } });
  const app = await appGithub(p);
  assert.equal(await app.locator('.app-desc').textContent(), 'Falta: agentes');
  assert.equal(await app.locator('.app-desc').evaluate(e => e.scrollWidth <= e.clientWidth), true, 'cabe sem reticências');
  assert.equal(await app.getByRole('link', { name: 'Completar GitHub: Desenvolvedor e agentes' }).getAttribute('href'), '/configuracoes#github');
  await foto(p, 'conexoes-github-meio');
  assert.deepEqual(errosDaTela(p), []);
});

test('GitHub: só os agentes pela Composio, falta o Desenvolvedor; os dois, "Conectado" com o mesmo link', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, githubAgentes: true });
  const app = await appGithub(p);
  assert.equal(await app.locator('.app-desc').textContent(), 'Falta: Desenvolvedor');
  assert.equal(await app.locator('.app-conectar').innerText(), 'Completar');
  const p2 = await subir(t, { largura: 1440, githubAgentes: true, gh: { gh: true, logado: true, conta: 'bruno-dev' } });
  const app2 = await appGithub(p2);
  const ja = app2.getByRole('link', { name: 'GitHub conectado: ver o Desenvolvedor e os agentes' });
  assert.equal(await ja.textContent(), 'Conectado');
  assert.equal(await ja.getAttribute('href'), '/configuracoes#github');
  assert.equal(await app2.locator('.app-ja').evaluate(e => getComputedStyle(e).textDecorationLine), 'none');
  await foto(p2, 'conexoes-github-pronto');
  // O mesmo estado na leitura do assistente: os dois lugares dizem a mesma coisa. (Com contas por pessoa, a lista da
  // Composio guarda só o e-mail; o GitHub não tem, e o nome que aparece é o do `gh`.)
  const cfg = await p2.evaluate(() => fetch('/api/configuracoes', { cache: 'no-store' }).then(r => r.json()));
  assert.deepEqual(cfg.github, { gh: true, logado: true, conta: 'bruno-dev', agentes: { ligado: true, conta: null } });
  assert.deepEqual(errosDaTela(p, p2), []);
});

test('GitHub sem o gh aqui (VPS): os agentes bastam para o app aparecer conectado', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, altura: 844, githubAgentes: true, gh: { gh: false, logado: false, conta: null } });
  const app = await appGithub(p);
  assert.equal(await app.locator('.app-ja').textContent(), 'Conectado');
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'sem rolagem de lado');
  await foto(p, 'conexoes-github-390');
  assert.deepEqual(errosDaTela(p), []);
});
