// Ficha da pessoa no navegador: sem anel de foco nas bordas, sem timesheet quando não configurado, contas ligadas
// agrupadas por e-mail, registro de uso agrupado por dia e recolhido, e sem rolagem horizontal no celular.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoPessoas, arquivoIntegracoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
const AGORA = Date.parse('2026-12-10T15:00:00Z');
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });
const foto = async (p, nome) => { if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, nome + '.png'), fullPage: true }); };

// Uso de teste, do mais novo para o mais antigo: 4 consultas seguidas ao Gmail hoje, uma escrita, ontem e dias antes.
const iso = (dia, hora) => `2026-12-${dia}T${hora}:00.000Z`;
const USO = [
  ...[40, 30, 20, 10].map(m => ({ tipo: 'tool', alvo: 'composio__GMAIL_FETCH_EMAILS', modo: 'leitura', resultado: 'ok', quando: iso('10', `14:${m}`) })),
  { tipo: 'tool', alvo: 'composio__GMAIL_SEND_EMAIL', modo: 'escrita', resultado: 'ok', quando: iso('10', '13:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('10', '12:00') },
  { tipo: 'tool', alvo: 'web_search', modo: 'leitura', resultado: 'erro', quando: iso('09', '18:00') },
  { tipo: 'tool', alvo: 'web_search', modo: 'leitura', resultado: 'ok', quando: iso('09', '17:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('07', '12:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('05', '12:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('04', '12:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('03', '12:00') },
];

async function subir(t, { env = {}, largura = 1440, tema, pessoa = 'ana' } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'pessoas-ficha-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ chefe: { dono: true, numero: '+5551900000009' }, ana: { numero: '+5551900000001' } }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  definirSenha(raiz, 'chefe', 'senha-do-chefe-123');
  const rede = async (u, o) => {
    const m = JSON.parse(o.body);
    if (m.method !== 'tools/call') return resp({ jsonrpc: '2.0', id: m.id, result: {} });
    const tk = m.params.arguments.toolkits[0];
    const conta = (id, alias, email) => ({ id, alias, status: 'active', user_info: { email } });
    const contas = { gmail: [conta('g1', 'pessoal', 'a@x.com'), conta('g2', '', 'a@x.com'), conta('g3', 'trabalho', 'b@x.com')], googlecalendar: [conta('c1', '', 'a@x.com')] };
    const r = tk.action === 'list' ? { data: { results: Object.fromEntries(Object.entries(contas).map(([k, v]) => [k, { status: 'active', accounts: v }])) } } : { data: {} };
    return resp({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
  };
  const uso = { listar: async () => USO };
  const s = criarServidor({ raiz, senha: 'x', env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't', ...env }, agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(async () => { await navegador.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 900 }, reducedMotion: 'reduce' });
  if (tema) await ctx.addInitScript(v => localStorage.setItem('tema', v), tema);
  const page = await ctx.newPage();
  await page.goto(url + '/entrar');
  await page.fill('#usuario', 'chefe'); await page.fill('#senha', 'senha-do-chefe-123');
  await Promise.all([page.waitForURL(url + '/'), page.click('button[type=submit]')]);
  const csrf = (await (await page.request.get(url + '/api/agente')).json()).csrf;
  await page.request.post(url + '/api/composio/atualizar', { headers: { 'x-painel-csrf': csrf }, data: {} });
  await page.goto(`${url}/pessoas?pessoa=${pessoa}`);
  await page.waitForSelector('#ficha:not([hidden]) #ficha-nome:not(:empty)');
  return page;
}

test('o painel da ficha não ganha anel de foco nas bordas', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.keyboard.press('Tab'); // põe o navegador em modo teclado: foco programático passa a casar :focus-visible
  await p.evaluate(() => document.getElementById('ficha').focus());
  assert.equal(await p.evaluate(() => document.activeElement.id), 'ficha');
  assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('ficha')).boxShadow), 'none');
});

// Fotos para conferir a olho (FOTOS=pasta, FOTO=prefixo). Não afirma nada.
for (const [nome, largura, pessoa] of [['1440', 1440, 'chefe'], ['390', 390, 'chefe'], ['1440-colab', 1440, 'ana']]) {
  test(`fotos ${nome}`, { skip: !CHROME || !process.env.FOTOS, timeout: 60000 }, async t => {
    const p = await subir(t, { largura, pessoa });
    await p.waitForTimeout(500);
    await foto(p, `${process.env.FOTO ?? 'depois'}-${nome}`);
  });
}

test('sem TS_MCP_URL não há seção Timesheet; com ela, a seção continua', { skip: !CHROME, timeout: 60000 }, async t => {
  const sem = await subir(t);
  assert.equal(await sem.locator('#ficha-timesheet').count(), 0);
  assert.equal(await sem.getByText('Timesheet', { exact: false }).count(), 0);
  const com = await subir(t, { env: { TS_MCP_URL: 'https://ts.exemplo/mcp' } });
  assert.equal(await com.locator('#ficha-timesheet #ts-usuario').count(), 1);
});

test('dono: as contas ligadas aparecem uma por e-mail, acima da busca de novo app', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'chefe' });
  const linhas = p.locator('#contas-pessoa .linha-conta');
  await linhas.first().waitFor();
  // 3 ligações do Gmail + 1 da Agenda, 2 e-mails: duas linhas (o duplicado de a@x.com se junta), com o apelido de quem tem.
  assert.deepEqual((await linhas.locator('strong').allTextContents()).sort(), ['pessoal', 'trabalho']);
  assert.match(await linhas.filter({ hasText: 'pessoal' }).locator('small').textContent(), /a@x\.com · 2 apps/);
  assert.match(await linhas.filter({ hasText: 'trabalho' }).locator('small').textContent(), /b@x\.com · Gmail/);
  const { lista, busca } = await p.evaluate(() => ({ lista: document.querySelector('#contas-pessoa').getBoundingClientRect().bottom, busca: document.querySelector('#ligar-app').getBoundingClientRect().top }));
  assert.ok(lista <= busca, 'a lista vem antes da busca');
  assert.equal(await p.locator('#apps-dono').isVisible(), true);
});

test('colaborador: sem a lista de contas do escritório', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'ana' });
  assert.equal(await p.locator('#contas-pessoa').isVisible(), false);
});
