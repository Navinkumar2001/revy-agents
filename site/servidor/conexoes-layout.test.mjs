// Tela Conexões no servidor de verdade: uma linha por conta, os rostos de quem usa, o painel de contas ao clicar e o catálogo de apps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoPessoas, arquivoIntegracoes, pastaConexoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });

async function subir(t, { dono = true, largura = 1280, altura = 900, linear = false, env = {}, contasFin = ['gmail_a'] } = {}) {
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
      ? { data: { results: { gmail: { status: 'active', accounts: [{ id: 'gmail_a', alias: 'pessoal', status: 'active', user_info: { email: 'a@x.com' } }, { id: 'gmail_b', alias: 'trabalho', status: 'active', user_info: { email: 'b@x.com' } }, { id: 'gmail_c', alias: '', status: 'active', user_info: { email: 'a@x.com' } }, { id: 'gmail_d', alias: '', status: 'active', user_info: { email: 'b@x.com' } }] } } } } : { data: {} };
    return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
  };
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), buscarApps: async () => { throw new Error('sem rede no teste'); }, env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't', ...env } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0], [nome, valor] = cookie.split('=');
  const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  await fetch(url + '/api/composio/atualizar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: '{}' });
  if (!dono) await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: {} })); // rebaixada depois de entrar
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(async () => { await navegador.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); p.erros = [];
  // As consultas /api/* do trilho e da página dão 403/503 para quem não é dono: esperado. Arquivo estático falho ou erro de script conta.
  p.on('response', r => r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/api/') && p.erros.push(r.status() + ' ' + r.url()));
  p.on('pageerror', e => p.erros.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && p.erros.push(m.text()));
  await p.goto(url + '/conexoes');
  p.raiz = raiz;
  return p;
}

const foto = async (p, nome) => { if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, nome + '.png') }); };

test('dono: uma entrada por e-mail (apelido, sem duplicata); o clique abre as ligações e o segundo fecha', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900 });
  assert.equal(await p.locator('h1').textContent(), 'Conexões');
  const entradas = p.locator('.conexoes-lista .linha-conta');
  await entradas.first().waitFor();
  // 4 ligações do Gmail, 2 e-mails: duas entradas, com o apelido de quem tem.
  assert.deepEqual((await entradas.locator('strong').allTextContents()).sort(), ['pessoal', 'trabalho']);
  const pessoal = entradas.filter({ hasText: 'pessoal' });
  assert.match(await pessoal.textContent(), /a@x\.com/);
  assert.equal(await pessoal.locator('.usam .ag-av').count(), 2);
  assert.equal(await pessoal.locator('.usam').getAttribute('title'), 'Usada por Revy, Finanças');
  assert.equal(await p.locator('.contas-app').count(), 0);
  assert.equal(await pessoal.getAttribute('aria-expanded'), 'false');
  await pessoal.focus(); await p.keyboard.press('Enter');
  await p.locator('.conta-painel .conta').waitFor();
  assert.equal(await pessoal.getAttribute('aria-expanded'), 'true');
  assert.equal(await p.locator('#' + await pessoal.getAttribute('aria-controls')).count(), 1);
  // Cada ligação é uma linha com o app; a repetida (sem apelido) não vira outra linha.
  assert.deepEqual(await p.locator('.conta-painel .conta .conta-cabeca strong').allTextContents(), ['Gmail']);
  assert.equal(await p.locator('.conta-painel .conta-repetida').count(), 1);
  assert.equal(await p.locator('.conta-painel [title]:not(button)').count(), 0, 'sem tooltip solto por cima das linhas');
  // O painel abre logo abaixo da própria entrada, sem cobri-la, e nada passa da largura da tela.
  const { ent, pan, outra } = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return { ent: r('.linha-conta[aria-expanded=true]'), pan: r('.conta-painel'), outra: r('.linha-conta[aria-expanded=false]') }; });
  assert.ok(pan.top >= ent.bottom, 'painel abaixo da entrada');
  assert.ok(outra.top >= pan.bottom, 'próxima entrada abaixo do painel');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await foto(p, 'conexoes-DEPOIS-1440');
  await pessoal.click();
  assert.equal(await p.locator('.conta-painel').count(), 0);
  assert.equal(await pessoal.getAttribute('aria-expanded'), 'false');
});

test('app conectado sem lista de contas aparece como linha do app', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { linear: true });
  const l = p.locator('.conexoes-lista .linha', { hasText: 'Linear' });
  await l.waitFor();
  assert.equal(await l.locator('.tag').textContent(), 'conectado');
  assert.equal(await l.locator('.brand-chip').count(), 1);
  assert.equal(await p.locator('.conexoes-vazio').count(), 0);
});

test('navegador só do .env e timesheet entram na lista como os apps, com quem usa; sem TS_MCP_URL não há timesheet nem GitHub do brain', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900, env: { PLAYWRIGHT_MCP_EXTENSION_TOKEN: 'segredo-do-env', TS_MCP_URL: 'https://ts.exemplo/mcp?k=segredo-ts', GITHUB_TOKEN: 'ghp_segredo' }, contasFin: ['gmail_a', 'navegador', 'timesheet'] });
  const nav = p.locator('.conexoes-lista .linha', { hasText: 'Navegador' }), ts = p.locator('.conexoes-lista .linha', { hasText: 'Timesheet' });
  await nav.waitFor(); await ts.waitFor();
  assert.equal(await nav.locator('.tag').textContent(), 'conectado');
  assert.equal(await nav.locator('.brand-chip').count(), 1);
  assert.equal(await ts.locator('.brand-chip').count(), 1);
  assert.equal(await nav.locator('.usam').getAttribute('title'), 'Usada por Revy, Finanças');
  assert.equal(await ts.locator('.usam .ag-av').count(), 2);
  assert.equal(await p.locator('.conexoes-lista .linha', { hasText: /GitHub/i }).count(), 0);
  assert.doesNotMatch(await p.locator('.conexoes-lista').innerHTML(), /segredo/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await foto(p, 'conexoes-nav-ts-1440');
  await p.setViewportSize({ width: 390, height: 844 });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await foto(p, 'conexoes-nav-ts-390');
});

test('sem TS_MCP_URL e sem token do navegador a lista não ganha as duas linhas', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { env: { GITHUB_TOKEN: 'ghp_segredo' } });
  await p.locator('.conexoes-lista .linha').first().waitFor();
  assert.equal(await p.locator('.conexoes-lista .linha', { hasText: /Navegador|Timesheet|GitHub/ }).count(), 0);
});

test('desktop: Conectados em cima; catálogo curto em "Populares", pílulas de categoria e duas colunas', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900 });
  await p.locator('.conexoes-lista .linha').first().waitFor();
  await p.locator('.catalogo .app').first().waitFor();
  assert.equal(await p.locator('.loja-cabeca p').textContent(), 'Conecte as ferramentas que seus agentes usam.');
  const { lista, catalogo } = await p.evaluate(() => ({ lista: document.querySelector('.conexoes-lista').getBoundingClientRect().bottom, catalogo: document.querySelector('.catalogo').getBoundingClientRect().top }));
  assert.ok(catalogo > lista, 'catálogo abaixo da lista');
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
  assert.ok(Math.abs(a.top - b.top) < 1 && b.left > a.right, 'duas colunas');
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
  await p.locator('.conexoes-lista .linha').first().waitFor();
  await p.locator('.conexoes-lista .linha').first().click();
  await p.locator('.conta-painel .conta').first().waitFor();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'painel de contas sem rolagem lateral no celular');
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
  await p.locator('.app', { hasText: 'Slack' }).getByRole('button', { name: 'Conectar Slack' }).click();
  await p.locator('#ligar .ligar-cartao.espera').waitFor();
  assert.match(await p.locator('#ligar .ligar-cartao.espera strong').textContent(), /Entre no Slack/);
  assert.deepEqual(entradas, [{ id: 'slack', catalogo: true }]);
  await p.locator('#fechar-ligar').click();
  // "Adicionar personalizado": o endereço do servidor MCP.
  await p.locator('#personalizado').click();
  assert.equal(await p.locator('#ligar input[type=url]').evaluate(e => e === document.activeElement), true);
});

test('colaborador: sem o item Conexões no trilho, estado vazio honesto e nenhum erro de script', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  await p.locator('.conexoes-vazio').waitFor();
  // O 403 não é "nenhuma conta": a lista do escritório é do dono.
  assert.equal(await p.locator('.conexoes-vazio').textContent(), 'Só o dono vê as contas conectadas do escritório.');
  assert.equal(await p.getByText('Nenhuma conta conectada').count(), 0);
  assert.equal(await p.getByRole('button', { name: 'Tentar de novo' }).count(), 0);
  assert.equal(await p.locator('h1').textContent(), 'Conexões');
  assert.equal(await p.locator('#trilho a[href="/conexoes"]').count(), 0);
  await p.locator('.catalogo').waitFor({ state: 'hidden' });
  assert.deepEqual(p.erros, []);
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
});

test('conta sem dona: decide entre "Da equipe" e "Só minha", com a dica de cada uma; "Todos os donos" não existe mais', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900 });
  const arquivo = join(p.raiz, 'config', 'composio-contas.json'), d = JSON.parse(await readFile(arquivo, 'utf8'));
  for (const id of ['gmail_b', 'gmail_d']) d.contas[id].dona = null;
  await writeFile(arquivo, JSON.stringify(d));
  await p.reload();
  const pessoal = p.locator('.conexoes-lista .linha-conta').filter({ hasText: 'pessoal' });
  await pessoal.click();
  assert.match(await p.locator('.conta-painel .conta-dona').first().textContent(), /^Da equipe$/);
  await pessoal.click();
  await p.locator('.conexoes-lista .linha-conta').filter({ hasText: 'trabalho' }).click();
  const botoes = p.locator('.conta-painel .conta-decidir button');
  await botoes.first().waitFor();
  assert.deepEqual(await botoes.allTextContents(), ['Da equipe', 'Só minha']);
  assert.match(await botoes.nth(0).getAttribute('title'), /pessoas da equipe/);
  assert.match(await botoes.nth(1).getAttribute('title'), /Nunca sai de você, nem por um agente/);
  assert.equal(await p.getByText('Todos os donos').count(), 0);
  assert.equal(await p.locator('.conta-painel [title]:not(button)').count(), 0);
  await botoes.nth(0).click();
  await p.locator('.toast', { hasText: 'Agora é da equipe.' }).waitFor();
  assert.equal(await p.locator('.conta-painel .contas-msg').first().textContent(), '');
  assert.equal(JSON.parse(await readFile(arquivo, 'utf8')).contas.gmail_b.dona, 'empresa');
});

test('conta só minha: "Passar para a equipe" é botão, o renomear diz o que renomeia e a busca cabe', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 1440, altura: 900 });
  const arquivo = join(p.raiz, 'config', 'composio-contas.json'), d = JSON.parse(await readFile(arquivo, 'utf8'));
  for (const id of ['gmail_a', 'gmail_c']) d.contas[id].dona = 'ana';
  await writeFile(arquivo, JSON.stringify(d));
  await p.reload();
  await p.locator('.conexoes-lista .linha-conta').first().waitFor();
  const busca = p.locator('.catalogo-busca input');
  assert.equal(await busca.getAttribute('placeholder'), 'Buscar app');
  assert.ok(await busca.evaluate(e => { const c = getComputedStyle(e), m = document.createElement('canvas').getContext('2d'); m.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; return m.measureText(e.placeholder).width <= e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight); }), 'o placeholder cabe inteiro');
  await p.locator('.conexoes-lista .linha-conta').filter({ hasText: 'pessoal' }).click();
  const passar = p.locator('.conta-painel button', { hasText: 'Passar para a equipe' });
  assert.match(await passar.getAttribute('class'), /\bacao\b/, 'botão secundário, não link de texto');
  assert.ok((await passar.boundingBox()).height >= 32, 'alvo de toque de botão');
  await p.locator('.conta-painel .conta-icone[aria-label^="Renomear"]').click();
  const campo = p.locator('.conta-painel .conta-form.renomear input');
  await campo.waitFor();
  assert.equal(await campo.evaluate(e => e.labels?.[0]?.textContent), 'Apelido da conta');
  assert.equal(await campo.inputValue(), 'pessoal');
  assert.equal(await passar.isVisible(), false, 'com o renomear aberto, o "Passar para a equipe" sai do meio');
});

test('erro ao ler as contas: "Não consegui ler as contas agora" com Tentar de novo, sem o erro cru; ao ler, a lista volta', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.locator('.conexoes-lista .linha-conta').first().waitFor();
  let falhar = true;
  await p.route('**/api/estado', (r) => (falhar ? r.fulfill({ status: 500, json: { erro: 'connect ECONNREFUSED 127.0.0.1:5432' } }) : r.continue()));
  // Com a lista guardada da visita anterior (pegar-rapido.mjs), o erro da rede não a troca: fica a lista boa.
  await p.reload();
  await p.locator('.conexoes-lista .linha-conta').first().waitFor();
  await p.waitForTimeout(600);
  assert.equal(await p.locator('.conexoes-vazio.falhou').count(), 0, 'a lista guardada não vira erro');
  // Sem nada guardado (primeira visita), o erro aparece.
  await p.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
  await p.reload();
  const falha = p.locator('.conexoes-vazio.falhou');
  await falha.waitFor();
  assert.match(await falha.textContent(), /^Não consegui ler as contas agora\./);
  assert.equal(await p.getByText('Nenhuma conta conectada').count(), 0);
  assert.equal(await p.getByText('ECONNREFUSED').count(), 0);
  falhar = false;
  await falha.getByRole('button', { name: 'Tentar de novo' }).click();
  await p.locator('.conexoes-lista .linha-conta').first().waitFor();
  assert.equal(await p.locator('.conexoes-vazio').count(), 0);
  // O botão sumiu com a lista nova: o foco fica na lista, não no body.
  assert.equal(await p.evaluate(() => document.activeElement?.closest('.conexoes-lista') !== null), true, 'o foco fica na lista');
  await foto(p, 'conexoes-erro-lido');
  // Releitura em segundo plano (voltar à aba) que falha mantém a lista boa na tela.
  falhar = true;
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForTimeout(600);
  assert.equal(await p.locator('.conexoes-vazio.falhou').count(), 0, 'a lista boa não vira erro');
  assert.ok(await p.locator('.conexoes-lista .linha-conta').count() > 0);
});

// Primeiro passo: sem Composio ligada a página mostra só o cartão "Ligue a Composio".
const semComposio = { env: { COMPOSIO_MCP_URL: '', COMPOSIO_MCP_TOKEN: '' } };

test('sem Composio: só o cartão "Ligue a Composio"; lista e catálogo escondidos; nenhum nome técnico', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { ...semComposio, largura, altura });
    const cartao = p.locator('.passo-composio');
    await cartao.waitFor();
    assert.equal(await cartao.locator('h2').textContent(), 'Ligue a Composio');
    assert.equal(await cartao.locator('ol li').count(), 3);
    assert.equal(await cartao.locator('input[type=url]').count(), 1);
    assert.equal(await cartao.locator('input[type=password][autocomplete=off]').count(), 1);
    assert.equal(await cartao.locator('button[type=submit]').textContent(), 'Conferir e ligar');
    assert.equal(await p.locator('#tela').isVisible(), false, 'lista e catálogo escondidos');
    assert.equal(await p.locator('#conectadas .linha').count(), 0);
    assert.ok(!(await p.locator('body').innerText()).includes('COMPOSIO_MCP'));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem lateral');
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
    await cartao.locator('input[type=url]').fill('https://mcp.composio.dev/abc');
    await cartao.locator('input[type=password]').fill('ck_segredo');
    await cartao.locator('button[type=submit]').click();
    const msg = cartao.locator('[role=status]');
    await p.waitForFunction(() => /recusou/.test(document.querySelector('.passo-composio [role=status]')?.textContent || ''));
    assert.deepEqual(corpo, { url: 'https://mcp.composio.dev/abc', chave: 'ck_segredo' });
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
  await p.locator('.conexoes-lista .linha').first().waitFor();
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
  assert.deepEqual(cedo, { limites: 1, avatar: 'A', rotulo: '76%' });
  assert.deepEqual(p.erros.filter((e) => !e.includes('/marcas/composio/')), []);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#limites .lim-tira i')).getPropertyValue('--resta').trim()), '76%');
});

test('o texto do trilho tem a mesma cor na Equipe e nas Conexões', async (t) => {
  const p = await subir(t);
  const cor = () => p.evaluate(() => getComputedStyle(document.querySelector('.trilho a:not([aria-current])')).color);
  const aqui = await cor();
  await p.goto(new URL(p.url()).origin + '/'); await p.waitForSelector('.trilho a');
  assert.equal(await cor(), aqui);
});
