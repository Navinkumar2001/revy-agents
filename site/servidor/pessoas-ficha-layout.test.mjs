// Ficha da pessoa no navegador: sem anel de foco nas bordas, sem timesheet quando não configurado, contas ligadas
// agrupadas por e-mail, registro de uso agrupado por dia e recolhido, e sem rolagem horizontal no celular.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from './server.mjs';
import { arquivoPessoas, arquivoIntegracoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const AGORA = Date.parse('2026-12-10T15:00:00Z');
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });
const foto = async (p, nome) => { if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, nome + '.png'), fullPage: true }); };

// Uso de teste, do mais novo para o mais antigo: 4 consultas seguidas ao Gmail hoje, uma escrita, ontem e dias antes.
const iso = (dia, hora) => `2026-12-${dia}T${hora}:00.000Z`;
const USO = [
  ...[40, 30, 20, 10].map(m => ({ tipo: 'tool', alvo: 'composio__GMAIL_FETCH_EMAILS', modo: 'leitura', resultado: 'ok', quando: iso('10', `14:${m}`) })),
  { tipo: 'tool', alvo: 'composio__GMAIL_SEND_EMAIL', modo: 'escrita', resultado: 'ok', passou: 'sozinho', conta: 'Pessoal', destino: 'maria@x.com', quando: iso('10', '13:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('10', '12:00') },
  { tipo: 'tool', alvo: 'web_search', modo: 'leitura', resultado: 'erro', quando: iso('09', '18:00') },
  { tipo: 'tool', alvo: 'web_search', modo: 'leitura', resultado: 'ok', quando: iso('09', '17:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('07', '12:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('05', '12:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('04', '12:00') },
  { tipo: 'tool', alvo: 'brain__ler', modo: 'leitura', resultado: 'ok', quando: iso('03', '12:00') },
];

async function subir(t, { env = {}, largura = 1440, tema, pessoa = 'ana', aba = 'acesso', aprovacoes, pessoas } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'pessoas-ficha-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas ?? { chefe: { dono: true, numero: '+5551900000009' }, ana: { numero: '+5551900000001' } }));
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
  const s = criarServidor({ raiz, senha: 'x', env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't', ...env }, agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), ...(aprovacoes && { aprovacoes }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 900 }, reducedMotion: 'reduce' });
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  if (tema) await ctx.addInitScript(v => localStorage.setItem('tema', v), tema);
  const page = await ctx.newPage();
  await page.goto(url + '/entrar');
  await page.fill('#usuario', 'chefe'); await page.fill('#senha', 'senha-do-chefe-123');
  await Promise.all([page.waitForURL(url + '/'), page.click('button[type=submit]')]);
  const csrf = (await (await page.request.get(url + '/api/agente')).json()).csrf;
  await page.request.post(url + '/api/composio/atualizar', { headers: { 'x-painel-csrf': csrf }, data: {} });
  await page.goto(`${url}/pessoas?pessoa=${pessoa}&aba=${aba}`);
  await page.waitForSelector('#ficha:not([hidden]) #ficha-nome:not(:empty)');
  page.raiz = raiz;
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
    await p.setViewportSize({ width: largura, height: 2600 });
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

test('o registro de uso: por dia, recolhido, com as seguidas juntas e o detalhe na linha', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'ana', aba: 'atividade' });
  const linhas = p.locator('#uso .uso-linha');
  assert.match(await linhas.nth(1).innerText(), /Fez algo em \S+ · agiu sozinho/);
  assert.equal(await linhas.nth(1).locator('.uso-destino').textContent(), 'maria@x.com · Pessoal');
  await linhas.first().waitFor();
  assert.deepEqual(await p.locator('#uso .uso-dia h4').allTextContents(), ['Hoje', 'Ontem']);
  assert.equal(await linhas.count(), 5, 'só as 5 mais recentes');
  // 4 consultas seguidas ao mesmo app viram uma linha com a contagem; a escrita fica à parte.
  const gmail = linhas.filter({ hasText: 'Consultou' }).first();
  assert.match(await gmail.locator('summary').textContent(), /4 vezes/);
  assert.equal(await gmail.locator('.uso-detalhe li').count(), 4);
  assert.equal(await gmail.locator('.uso-detalhe').isVisible(), false, 'detalhe fechado');
  await gmail.locator('summary').click();
  assert.equal(await gmail.locator('.uso-detalhe').isVisible(), true);
  assert.match(await gmail.locator('.uso-detalhe').first().textContent(), /GMAIL_FETCH_EMAILS/);
  // Uma linha só por ação: nenhuma quebra em duas dentro do resumo no desktop.
  const alturas = await linhas.locator('summary').evaluateAll(l => l.map(s => s.getBoundingClientRect().height));
  assert.ok(alturas.every(h => h < 64), `linhas curtas: ${alturas}`);
  const mais = p.locator('#uso-mais');
  assert.equal(await mais.textContent(), 'Ver mais (4)');
  await mais.click();
  assert.equal(await linhas.count(), 9);
  assert.deepEqual(await p.locator('#uso .uso-dia h4').allTextContents(), ['Hoje', 'Ontem', '7 de dezembro', '5 de dezembro', '4 de dezembro', '3 de dezembro']);
  assert.equal(await mais.textContent(), 'Ver menos');
  await mais.click();
  assert.equal(await linhas.count(), 5);
  // Atualizar continua lendo de novo.
  await p.click('#uso-atualizar');
  await linhas.first().waitFor();
  assert.equal(await linhas.count(), 5);
});

test('celular de 390 px: a ficha não rola para o lado, com contas e registro abertos', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, pessoa: 'chefe' });
  await p.locator('#contas-pessoa .linha-conta').first().waitFor();
  const medir = () => p.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, largura: document.documentElement.clientWidth }));
  const acesso = await medir();
  assert.ok(acesso.rolagem <= acesso.largura, `acesso: scrollWidth ${acesso.rolagem} > ${acesso.largura}`);
  await p.click('#aba-atividade');
  await p.locator('#uso .uso-linha').first().waitFor();
  await p.locator('#uso-mais').click();
  for (const s of await p.locator('#uso .uso-linha summary').all()) await s.click();
  const { rolagem, largura } = await p.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, largura: document.documentElement.clientWidth }));
  assert.ok(rolagem <= largura, `scrollWidth ${rolagem} > ${largura}`);
  const fora = await p.evaluate(() => [...document.querySelectorAll('.ficha *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 ).map(e => e.tagName + '.' + e.className).slice(0, 5));
  assert.deepEqual(fora, []);
});

test('celular de 390 px: com mudança, a barra de salvar encosta no pé da tela (sem o vão da antiga barra de baixo)', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, pessoa: 'ana' });
  await p.locator('#chave-agir .chave-trilho').click();
  await p.evaluate(() => scrollTo(0, 0));
  const caixa = await p.locator('#barra').boundingBox(), vista = p.viewportSize();
  assert.ok(vista.height - (caixa.y + caixa.height) <= 4, `a barra termina em ${caixa.y + caixa.height}, a tela em ${vista.height}`);
});

test('colaborador: contas da equipe por e-mail com caixa por app, "Pode agir sem aprovação" e sem a opção Dono; salva e grava', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'ana' });
  const lista = p.locator('#contas-equipe-lista');
  await lista.locator('.conta-caixa').first().waitFor();
  assert.equal(await p.locator('#contas-equipe').isVisible(), true);
  // dois e-mails; a@x.com tem Gmail (as duas ligações numa caixa) e Agenda; b@x.com, só Gmail. Nada marcado: ana não tem agentes.
  assert.deepEqual((await lista.locator('.linha-conta strong').allTextContents()).sort(), ['pessoal', 'trabalho']);
  const caixas = lista.locator('input[type=checkbox]');
  assert.equal(await caixas.count(), 3);
  assert.deepEqual(await caixas.evaluateAll(cs => cs.map(c => c.checked)), [false, false, false]);
  assert.equal(await p.locator('[data-papel=dono]').isVisible(), false, 'um dono por instalação');
  assert.equal(await p.locator('#chave-agir').isVisible(), true);
  assert.match(await p.locator('#agir-explica').textContent(), /sem o seu cartão/);
  await lista.locator('.linha-conta', { hasText: 'pessoal' }).locator('xpath=..').locator('.conta-caixa', { hasText: 'Gmail' }).click();
  await p.locator('#chave-agir .chave-trilho').click();
  assert.equal(await p.locator('#barra').isVisible(), true);
  await p.click('#salvar');
  // O "Salvo" é o aviso (toast), dentro da tela, mesmo com a ficha comprida: antes era uma linha no fim do cartão, fora da vista.
  const aviso = p.locator('.toast', { hasText: 'Salvo. O agente passa a seguir em alguns minutos.' });
  await aviso.waitFor();
  const caixa = await aviso.boundingBox(), vista = p.viewportSize();
  assert.ok(caixa.y >= 0 && caixa.y + caixa.height <= vista.height, `aviso na tela (${caixa.y}..${caixa.y + caixa.height})`);
  assert.equal(await p.locator('#salvo').count(), 0);
  const ficha = JSON.parse(await readFile(join(p.raiz, 'config', 'pessoas.json'), 'utf8')).ana;
  assert.deepEqual([ficha.contas, ficha.agirSemAprovacao], [['g1', 'g2'], true]);
  assert.equal(await p.locator('#agir-sem-aprovacao').isChecked(), true);
});

test('colaborador com outro dono: o papel é texto, não um rádio de uma opção só', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'ana' });
  assert.equal(await p.locator('.papeis').isVisible(), false, 'sem o grupo de rádio');
  assert.equal(await p.locator('#papel-texto').isVisible(), true);
  assert.match(await p.locator('#papel-texto').textContent(), /^Colaborador/);
});

test('dono: os dois papéis ficam como opção, sem a linha de texto', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'chefe' });
  assert.equal(await p.locator('.papeis').isVisible(), true);
  assert.equal(await p.locator('[data-papel=colaborador]').isVisible(), true);
  assert.equal(await p.locator('#papel-texto').isVisible(), false);
});

test('adicionar pessoa com campo vazio: o erro aparece no formulário, não no balão do navegador', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'ana' });
  await p.click('#abrir-novo');
  assert.equal(await p.locator('#novo').evaluate(f => f.noValidate), true, 'sem validação nativa');
  await p.locator('#novo [type=submit]').click();
  assert.equal(await p.locator('#novo-msg').textContent(), 'Preencha o nome.');
  assert.equal(await p.locator('#novo-msg').evaluate(n => n.classList.contains('erro')), true);
  assert.equal(await p.locator('#novo-nome').getAttribute('aria-invalid'), 'true');
  assert.equal(await p.locator('#novo-nome').evaluate(n => n === document.activeElement), true, 'o foco vai para o campo');
  await p.fill('#novo-nome', 'Bia');
  // Digitar no campo já tira a marca de erro e a mensagem, sem esperar o próximo envio.
  assert.equal(await p.locator('#novo-nome').getAttribute('aria-invalid'), null);
  assert.equal(await p.locator('#novo-msg').textContent(), '');
  await p.locator('#novo [type=submit]').click();
  assert.equal(await p.locator('#novo-msg').textContent(), 'Preencha o celular.');
  assert.equal(await p.locator('#novo-nome').getAttribute('aria-invalid'), null);
  assert.equal(await p.locator('#novo-cel').getAttribute('aria-invalid'), 'true');
});

test('dono: a ficha fica como era, sem contas da equipe nem "agir sem aprovação"', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { pessoa: 'chefe' });
  await p.locator('#contas-pessoa .linha-conta').first().waitFor();
  assert.equal(await p.locator('#contas-equipe').isVisible(), false);
  assert.equal(await p.locator('#chave-agir').isVisible(), false);
  assert.equal(await p.locator('[data-papel=dono]').isVisible(), true);
});

test('celular de 390 px: a lista de contas da equipe não rola para o lado', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, pessoa: 'ana' });
  await p.locator('#contas-equipe-lista .conta-caixa').first().waitFor();
  const { rolagem, largura } = await p.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, largura: document.documentElement.clientWidth }));
  assert.ok(rolagem <= largura, `scrollWidth ${rolagem} > ${largura}`);
});

test('colaborador com "agir sem aprovação": a ficha lista, só para ler, o que ele confirmou sem o dono', { skip: !CHROME, timeout: 60000 }, async t => {
  const { registroEmMemoria, avaliarChamada, decidir } = await import('../../ops/aprovacao/aprovacao.mjs');
  // hora real: as outras rotas do painel leem os pedidos com Date.now(), e um pedido antigo venceria
  const agora = Date.now(), aprovacoes = registroEmMemoria(), pessoas = { chefe: { dono: true, numero: '+5551900000009' }, ana: { numero: '+5551900000001', agirSemAprovacao: true } };
  const envio = (subject) => ({ toolName: 'composio_ana--financas__GMAIL_SEND_EMAIL', params: { recipient_email: 'x@y.com', subject } });
  const a = await avaliarChamada(aprovacoes, { entrada: 'ana', pessoas, agentes: {}, chamada: { chave: 'k1', sessao: 's', ...envio('A') } }, agora - 120_000);
  await decidir(aprovacoes, { id: a.aprovacao.id, pessoa: 'ana', decisao: 'aceitar' }, agora - 110_000);
  await avaliarChamada(aprovacoes, { entrada: 'ana', pessoas, agentes: {}, chamada: { chave: 'k2', sessao: 's', ...envio('B') } }, agora - 60_000);
  const p = await subir(t, { pessoa: 'ana', aba: 'atividade', aprovacoes, pessoas });
  const linhas = p.locator('#sozinha-lista .pedido');
  await linhas.first().waitFor();
  assert.equal(await linhas.count(), 2);
  assert.deepEqual(await linhas.locator('.res').allTextContents(), ['Esperando a pessoa', 'Confirmou']);
  assert.match(await linhas.first().textContent(), /pela Revy/);
  assert.equal(await p.locator('#sozinha button:not(#sozinha-atualizar)').count(), 0, 'só leitura: sem Aceitar nem Recusar');
  assert.match(await p.locator('#agir-explica').textContent(), /scripts que rodam um programa no computador onde o Revy Agents está/);
  const dono = await subir(t, { pessoa: 'chefe', aba: 'atividade', aprovacoes, pessoas });
  assert.equal(await dono.locator('#sozinha').isVisible(), false);
});

test('Atividade: a linha começa com o rosto do agente, na cor dele, e o selo diz o tipo; sem agente anotado, fica a marca do app', { skip: !CHROME, timeout: 60000 }, async t => {
  USO.unshift({ tipo: 'tool', alvo: 'composio__GMAIL_SEND_EMAIL', modo: 'escrita', resultado: 'ok', agente: 'revy', quando: iso('10', '14:50') });
  t.after(() => { USO.shift(); });
  const p = await subir(t, { pessoa: 'ana', aba: 'atividade' });
  const linhas = p.locator('#uso .uso-linha');
  await linhas.first().waitFor();
  assert.equal(await linhas.first().locator('.rosto.tom-revy img').getAttribute('src'), '/personagens/revy-rosto.png');
  assert.equal(await linhas.first().locator('.tipo-escrita').count(), 1);
  assert.match(await linhas.first().textContent(), /Fez algo em Gmail/);
  assert.equal(await linhas.nth(1).locator('.brand-chip').count(), 1);
});
