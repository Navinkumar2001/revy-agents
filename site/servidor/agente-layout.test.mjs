// Telas Novo agente e Configurar no servidor de verdade; as escritas (POST) ficam numa rota interceptada, sem gateway.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoComposioContas, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
const ROTINAS = { rotinas: [
  { id: 'r1', agente: 'financas', nome: 'Conferir faturas', quando: 'Todo dia às 18h', ligada: true },
  { id: 'r2', agente: 'financas', nome: 'Resumo do mês', quando: 'Dia 1 às 8h', ligada: false },
  { id: 'r3', agente: null, nome: 'Da Revy', quando: 'Todo dia às 7h', ligada: true },
] };

async function subir(t, { caminho, largura = 1280, altura = 900, rotas, desenvolvedor = true, env, escuro = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'agente-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true, ...(desenvolvedor ? { desenvolvedor: true } : {}) } }));
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  // gmail_x é de outra pessoa: o agente a guarda, mas ela não está nas opções que a Ana pode dar.
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'ana', apelido: 'pessoal' }, gmail_x: { toolkit: 'gmail', dona: 'bia', apelido: 'da Bia' } } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: 'Só leia.', modelo: 'openclaw', contas: ['gmail_a', 'gmail_x'], criadoEm: '2026-12-01T00:00:00.000Z' },
    desenvolvedor: { nome: 'Desenvolvedor', personagem: 'trabalho', faz: 'Leva um pedido até a PR.', instrucoes: '', contas: [], criadoEm: '2026-12-02T00:00:00.000Z', esteira: { repos: [{ repo: 'gacherubini/x', projeto: 'x' }] } } } }));
  await mkdir(join(raiz, 'Projects', 'x'), { recursive: true });
  await writeFile(join(raiz, 'Projects', 'x', 'INSTRUCOES.md'), '# x\n\nRepo: gacherubini/x\nChecagem: `npm test`\nPreparo: `npm ci`\n');
  await mkdir(join(raiz, 'estado', 'marcas', 'composio'), { recursive: true });
  await writeFile(join(raiz, 'estado', 'marcas', 'composio', 'github.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" fill="#000"/></svg>');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, ...(env && { env }), agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  // O navegador fecha antes do servidor; as conexões abertas caem para o close não esperar.
  t.after(async () => { await navegador.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura } });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (escuro) await ctx.addInitScript(() => { localStorage.setItem('revy-tema', 'dark'); });
  const posts = [];
  for (const rota of ['criar', 'salvar', 'apagar']) await ctx.route(`**/api/agentes/${rota}`, r => { posts.push({ rota, csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() }); r.fulfill({ json: { id: r.request().postDataJSON().id ?? 'vendas', ...(rota === 'apagar' ? { rotinasMovidas: 2 } : {}) } }); });
  await ctx.route('**/api/esteira/comandos', r => { posts.push({ rota: 'comandos', ordem: posts.length, csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() }); r.fulfill({ json: { ok: true } }); });
  await ctx.route('**/api/rotinas', r => r.fulfill({ json: ROTINAS }));
  await ctx.route('**/api/rotinas/ligar', r => { posts.push({ rota: 'ligar', corpo: r.request().postDataJSON() }); r.fulfill({ json: {} }); });
  if (rotas) await rotas(ctx);
  const p = await ctx.newPage(); await p.goto(url + caminho);
  return { p, posts, url };
}

test('Novo: ideia "Vendas" preenche, o cartão da prévia tem 160px e Criar manda personagem vendas e vai à conversa', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agentes/novo' });
  await p.waitForSelector('.agente-form .ideias-rapidas');
  assert.equal(await p.locator('h1').textContent(), 'Novo agente');
  assert.equal(await p.locator('#t-previa').textContent(), 'Prévia');
  assert.equal(await p.locator('a[aria-current=page]').getAttribute('data-s'), 'equipe');
  assert.equal(await p.locator('#criar').textContent(), 'Criar agente');
  assert.equal(await p.locator('#criar').isDisabled(), true);
  assert.equal(await p.locator('.previa .ag-av').evaluate(e => e.getBoundingClientRect().width), 160);
  await p.getByRole('button', { name: 'Acompanhar as vendas' }).click();
  assert.equal(await p.locator('#criar').textContent(), 'Criar Vendas');
  assert.equal(await p.locator('.previa .ag b').textContent(), 'Vendas');
  assert.equal(await p.locator('.previa .ag-av').evaluate(e => e.getBoundingClientRect().width), 160);
  await p.locator('#criar').click();
  await p.waitForURL(/\/conversa\?agente=vendas$/);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].rota, 'criar'); assert.ok(posts[0].csrf);
  assert.equal(posts[0].corpo.dados.nome, 'Vendas'); assert.equal(posts[0].corpo.dados.personagem, 'vendas');
});

test('módulo desenvolvedor desligado: sem a ideia "Desenvolver código" e o Configurar do Desenvolvedor sem as seções da esteira', { skip: !CHROME, timeout: 60000 }, async t => {
  const ligado = await subir(t, { caminho: '/agentes/novo' });
  await ligado.p.waitForSelector('.agente-form .ideias-rapidas');
  assert.equal(await ligado.p.getByRole('button', { name: 'Desenvolver código' }).count(), 1);
  const novo = await subir(t, { caminho: '/agentes/novo', desenvolvedor: false });
  await novo.p.waitForSelector('.agente-form .ideias-rapidas');
  assert.equal(await novo.p.getByRole('button', { name: 'Desenvolver código' }).count(), 0);
  assert.equal(await novo.p.getByRole('button', { name: 'Acompanhar as vendas' }).count(), 1);
  const conf = await subir(t, { caminho: '/agente?id=desenvolvedor', desenvolvedor: false });
  await conf.p.waitForSelector('.agente-form [data-af=nome]');
  assert.equal(await conf.p.locator('[data-af=nome]').inputValue(), 'Desenvolvedor');
  assert.equal(await conf.p.locator('.esteira-config').count(), 0);
});

test('Novo: erro do servidor aparece e o botão volta', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agentes/novo', rotas: async ctx => { await ctx.unroute('**/api/agentes/criar'); await ctx.route('**/api/agentes/criar', r => r.fulfill({ status: 409, json: { erro: 'Já existe um agente com esse nome.' } })); } });
  await p.waitForSelector('.agente-form');
  await p.locator('[data-af=nome]').fill('Finanças');
  await p.locator('#criar').click();
  await p.waitForSelector('.previa .erro');
  assert.equal(await p.locator('.previa .erro').textContent(), 'Já existe um agente com esse nome.');
  assert.equal(await p.locator('#criar').isDisabled(), false);
  assert.match(p.url(), /\/agentes\/novo$/);
});

test('Configurar: grade fechada, conta que sumiu fica .desconectada e não vai no salvar, toast Salvo', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas' });
  await p.waitForSelector('.agente-form [data-af=nome]');
  assert.equal(await p.locator('h1').textContent(), 'Configurar Finanças');
  assert.equal(await p.locator('a.voltar').getAttribute('href'), '/conversa?agente=financas');
  assert.equal(await p.locator('a.voltar').textContent(), '← Voltar para a conversa');
  assert.equal(await p.locator('a[aria-current=page]').getAttribute('data-s'), 'equipe');
  assert.equal(await p.locator('.retrato .ag-av').evaluate(e => e.getBoundingClientRect().width), 120);
  assert.equal(await p.locator('[data-af=nome]').getAttribute('maxlength'), '40');
  assert.equal(await p.locator('[data-af=faz]').getAttribute('maxlength'), '160');
  assert.equal(await p.locator('[data-af=personagens]').isVisible(), false);
  assert.equal(await p.locator('[data-af=instrucoes]').inputValue(), 'Só leia.');
  await p.locator('#trocar-p').click();
  assert.equal(await p.locator('[data-af=personagens]').isVisible(), true);
  assert.equal(await p.locator('#trocar-p').getAttribute('aria-expanded'), 'true');
  const sumiu = p.locator('li.desconectada');
  assert.equal(await sumiu.count(), 1);
  assert.match(await sumiu.textContent(), /Gmail · da Bia/);
  assert.equal(await sumiu.locator('.troca').count(), 0);
  assert.equal(await p.locator('#salvar').isDisabled(), true);
  await p.locator('[data-af=nome]').fill('Caixa');
  await p.locator('[data-af=faz]').fill('Cuida do dinheiro e das faturas.');
  await p.locator('#salvar').click();
  await p.waitForSelector('.toast');
  assert.equal(await p.locator('.toast').textContent(), 'Salvo');
  assert.equal(await p.locator('h1').textContent(), 'Configurar Caixa');
  assert.equal(await p.title(), 'Configurar Caixa · Revy');
  assert.equal(await p.locator('#apagar-abrir').textContent(), 'Apagar Caixa');
  const s = posts.find(x => x.rota === 'salvar');
  assert.equal(s.corpo.id, 'financas'); assert.ok(s.csrf);
  assert.deepEqual(s.corpo.dados.contas, ['gmail_a']);
  assert.equal(s.corpo.dados.faz, 'Cuida do dinheiro e das faturas.');
  assert.equal(s.corpo.dados.instrucoes, 'Só leia.');
  assert.equal(await p.locator('#salvar').isDisabled(), true);
  assert.equal(await p.locator('[data-af=nome]').isDisabled(), false);
});

test('Configurar: rotinas do agente com liga/desliga e apagar com a confirmação das rotinas', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas' });
  await p.waitForSelector('#rotinas .troca');
  assert.equal(await p.locator('#rotinas li').count(), 2);
  assert.equal(await p.locator('#rotinas').textContent().then(x => x.includes('Da Revy')), false);
  await p.locator('#rotinas .troca').nth(1).click();
  await p.waitForFunction(() => document.querySelectorAll('#rotinas .troca')[1].getAttribute('aria-checked') === 'true');
  assert.deepEqual(posts.find(x => x.rota === 'ligar').corpo, { id: 'r2', ligada: true });
  await p.getByRole('button', { name: 'Apagar Finanças' }).click();
  assert.equal(await p.locator('dialog.apagar[open]').count(), 1);
  assert.match(await p.locator('#apagar-texto').textContent(), /As 2 rotinas dele passam para a Revy\./);
  await p.locator('#apagar-sim').click();
  await p.waitForURL(u => u.pathname === '/');
  assert.deepEqual(posts.find(x => x.rota === 'apagar').corpo, { id: 'financas' });
});

test('Configurar a Revy: sem botão Apagar e sem bloco de contas', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=revy' });
  await p.waitForSelector('.agente-form [data-af=nome]');
  assert.equal(await p.locator('h1').textContent(), 'Configurar Revy');
  assert.equal(await p.getByRole('button', { name: /^Apagar/ }).count(), 0);
  assert.equal(await p.locator('[data-af=contas]').count(), 0);
});

test('Configurar: id que não existe mostra a mensagem e o link para a Equipe', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=fantasma' });
  await p.waitForSelector('.nao-existe');
  assert.match(await p.locator('.nao-existe').textContent(), /Esse agente não existe mais\./);
  assert.equal(await p.locator('.nao-existe a').getAttribute('href'), '/');
});

test('Configurar o Desenvolvedor: duas seções antes do Salvar, Design ligado por padrão, comandos preenchidos e salvar em ordem', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=desenvolvedor' });
  await p.waitForSelector('.esteira-config .es-repo');
  assert.match(await p.locator('.es-nota').textContent(), /Roda com shell livre na VPS, sem sandbox\./);
  const ordem = await p.evaluate(() => {
    const sal = document.getElementById('salvar'), pos = (h) => [...document.querySelectorAll('h2')].find(x => x.textContent === h);
    return ['Como ele trabalha', 'Repos'].map(h => !!pos(h) && !!(pos(h).compareDocumentPosition(sal) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  assert.deepEqual(ordem, [true, true]);
  assert.equal(await p.getByRole('switch', { name: 'QA' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Review' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Segurança' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Design' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Design' }).getAttribute('aria-checked'), 'true');
  assert.equal(await p.getByRole('switch', { name: 'Código' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Código' }).getAttribute('aria-checked'), 'true');
  assert.equal(await p.locator('.es-tag').count(), 0);
  assert.equal(await p.locator('[role=switch][data-etapa]').count(), 7);
  assert.equal(await p.locator('[role=switch][data-etapa]:disabled').count(), 0);
  assert.equal(await p.locator('[data-es=checagem]').inputValue(), 'npm test');
  assert.equal(await p.locator('[data-es=preparo]').inputValue(), 'npm ci');
  assert.equal(await p.locator('#salvar').isDisabled(), true);
  await p.locator('[data-es=checagem]').fill('npm run check');
  assert.equal(await p.locator('#salvar').isDisabled(), false);
  await p.locator('#salvar').click();
  await p.waitForSelector('.toast');
  const s = posts.find(x => x.rota === 'salvar'), c = posts.find(x => x.rota === 'comandos');
  assert.equal(s.corpo.dados.esteira.repos[0].repo, 'gacherubini/x');
  assert.equal(s.corpo.dados.esteira.etapas.qa, true);
  assert.equal(s.corpo.dados.esteira.etapas.design, true);
  assert.deepEqual(c.corpo, { projeto: 'x', repo: 'gacherubini/x', checagem: 'npm run check', preparo: 'npm ci' });
  assert.ok(c.csrf); assert.ok(posts.indexOf(s) < posts.indexOf(c));
});

test('Configurar a Finanças e a Revy: sem as seções da esteira', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const id of ['revy', 'financas']) {
    const { p } = await subir(t, { caminho: `/agente?id=${id}` });
    await p.waitForSelector('.agente-form [data-af=nome]');
    assert.equal(await p.locator('.esteira-config').count(), 0);
    assert.equal(await p.getByRole('heading', { name: 'Freios' }).count(), 0);
  }
});

test('Configurar o Desenvolvedor: a esteira aparece sem modelo, comando que falha avisa', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=desenvolvedor', rotas: async ctx => { await ctx.unroute('**/api/esteira/comandos'); await ctx.route('**/api/esteira/comandos', r => r.fulfill({ status: 400, json: { erro: 'Sem permissão.' } })); } });
  await p.waitForSelector('.esteira-config .es-repo');
  await p.locator('[data-es=checagem]').fill('make');
  await p.locator('#salvar').click();
  await p.waitForSelector('#erro:not([hidden])');
  assert.equal(await p.locator('#erro').textContent(), 'Salvo, mas a checagem de x não foi gravada: Sem permissão.');
  // O modelo não é do agente: nenhum bloco nem botão dele na tela, e a esteira continua à vista.
  assert.equal(await p.locator('[data-m]').count(), 0);
  assert.equal(await p.getByRole('heading', { name: 'Modelo' }).count(), 0);
  assert.equal(await p.locator('.esteira-config').isVisible(), true);
});

test('Configurar: ocupa a largura toda em 1440 e 1920, cartões lado a lado, e em 390 não passa da tela', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const [largura, lado] of [[1920, true], [1440, true], [390, false]]) {
    const { p } = await subir(t, { caminho: '/agente?id=financas', largura, altura: 1000 });
    await p.waitForSelector('#quem-fala');
    const m = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const config = r('#config'), quem = r('#quem-fala');
      const bloco = (h) => [...document.querySelectorAll('.bloco,.af-bloco')].find(x => x.querySelector('h2')?.textContent === h).getBoundingClientRect();
      const eleE = bloco('Quem ele é'), contas = bloco('Contas que ele pode usar');
      return { vw: innerWidth, sw: document.documentElement.scrollWidth, cl: config.left, cr: config.right, quem: { l: quem.left, r: quem.right, t: quem.top },
        eleE: { l: eleE.left, r: eleE.right, t: eleE.top }, contas: { l: contas.left, t: contas.top }, campo: document.querySelector('[data-af=faz]').getBoundingClientRect().width };
    });
    assert.ok(m.sw <= m.vw, `${largura}: rolagem horizontal`);
    if (lado) {
      assert.ok(m.vw - m.cr <= 48, `${largura}: sobra ${m.vw - m.cr}px à direita`);
      assert.ok(m.campo > 400);
      assert.ok(new Set([m.eleE.l, m.contas.l, m.quem.l].map(Math.round)).size > 1, `${largura}: cartões não ficam lado a lado`);
      assert.ok(m.cr - m.cl > (largura === 1920 ? 1500 : 1100));
    } else {
      assert.equal(Math.round(m.quem.l), Math.round(m.eleE.l)); // uma coluna só
      assert.ok(m.quem.r <= m.vw);
    }
  }
});

test('Configurar: a pessoa dona e a Revy mostram "Sempre ligado" (cadeado), sem chave que parece clicável', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const id of ['financas', 'revy']) {
    const { p } = await subir(t, { caminho: `/agente?id=${id}` });
    await p.waitForSelector('#quem-fala .quem-linha');
    const linha = p.locator('#quem-fala .quem-linha').first();
    assert.equal(await linha.locator('.troca').count(), 0);
    assert.equal(await linha.locator('[role=switch]').count(), 0);
    const fixo = linha.locator('.fixo');
    assert.equal(await fixo.textContent(), 'Sempre ligado');
    assert.equal(await fixo.getAttribute('title'), 'Sempre ligado para você');
    assert.equal(await fixo.evaluate(e => getComputedStyle(e).cursor), 'default');
  }
});

const ENV_CONTAS = { GITHUB_TOKEN: 'x', PLAYWRIGHT_MCP_EXTENSION_TOKEN: 'x' };

test('Configurar: contas especiais com nome claro, Navegador com a marca do Chrome e GitHub em pastilha clara', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=desenvolvedor', env: ENV_CONTAS });
  await p.waitForSelector('[data-af=contas] li');
  const nomes = await p.locator('[data-af=contas] strong').allTextContents();
  assert.deepEqual(nomes, ['Gmail · pessoal', 'GitHub do brain', 'Navegador']);
  const chip = (nome) => p.locator('[data-af=contas] li', { hasText: nome }).locator('.brand-chip');
  assert.equal(await chip('Navegador').locator('svg').count(), 1);
  assert.equal(await chip('Navegador').textContent(), '');
  assert.equal(await chip('GitHub do brain').locator('img').count(), 1);
  assert.match(await chip('GitHub do brain').getAttribute('class'), /\blight\b/);
});

test('Configurar a 1850px: Contas e Rotinas começam na mesma altura, sem buraco, e o Salvar cabe na janela', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=desenvolvedor', largura: 1850, altura: 700, env: ENV_CONTAS });
  await p.waitForSelector('#rotinas');
  const caixa = (sel) => p.locator(sel).first().evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, b: r.bottom, w: r.width }; });
  const contas = await caixa('.af-bloco:has([data-af=contas])'), rotinas = await caixa('.bloco:has(#rotinas)'), quem = await caixa('.af-bloco:has(input[data-af=nome])'), retrato = await caixa('.bloco:has(.retrato)');
  assert.ok(retrato.x < contas.x, 'colunas lado a lado');
  assert.ok(Math.abs(retrato.y - contas.y) <= 1, 'topo das duas colunas alinhado');
  assert.ok(quem.y - retrato.b <= 24, 'Quem ele é logo abaixo do Personagem');
  assert.ok(rotinas.y - contas.b <= 24, 'Rotinas logo abaixo das Contas');
  await p.fill('[data-af=nome]', 'Outro nome');
  const salvar = await caixa('#barra-salvar');
  assert.ok(salvar.b <= 700, 'Salvar com mudança fica visível sem rolar');
  assert.equal(await p.locator('#salvar').isEnabled(), true);
  assert.match(await p.locator('.af-bloco:has(.es-nota) h2').first().textContent(), /Como ele trabalha/);
  assert.equal(await p.locator('.es-nota').evaluate(e => e.parentElement.classList.contains('af-bloco')), true);
});

test('Configurar a Revy a 1890px: Quem fala com ele sobe, sem buraco embaixo do Personagem', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=revy', largura: 1890, altura: 1000 });
  await p.waitForSelector('#quem-fala');
  const caixa = (sel) => p.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(); return { y: r.y, b: r.bottom }; });
  const retrato = await caixa('.bloco:has(.retrato)'), quem = await caixa('#quem-fala');
  assert.ok(quem.y - retrato.b <= 24, `buraco de ${quem.y - retrato.b}px`);
});

test('Desenvolvedor: cada repo em linhas alinhadas, Tirar no fim da linha e Adicionar repo como botão', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=desenvolvedor', largura: 1850 });
  await p.waitForSelector('.es-repo');
  const x = (sel) => p.locator(`.es-repo ${sel}`).evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right }; });
  const repo = await x('[data-es=repo]'), projeto = await x('[data-es=projeto]'), conta = await x('[data-es=conta]'), tirar = await x('[data-tirar]'), checagem = await x('[data-es=checagem]'), preparo = await x('[data-es=preparo]');
  assert.ok(tirar.x >= conta.r, 'Tirar depois da última coluna');
  assert.ok(tirar.r >= conta.r && tirar.r > projeto.r, 'Tirar no fim');
  assert.equal(checagem.x, repo.x); assert.equal(preparo.x, projeto.x);
  assert.ok(checagem.y > repo.y);
  const borda = await p.locator('[data-es-add]').evaluate(e => getComputedStyle(e).borderTopWidth);
  assert.equal(borda, '1px');
});

test('Configurar o Desenvolvedor: com mudança, o Salvar vira uma barra no pé que não cobre nenhum campo', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=desenvolvedor', largura: 1850, altura: 700 });
  await p.waitForSelector('.es-repo');
  await p.fill('[data-af=nome]', 'Outro nome');
  await p.locator('[data-es=checagem]').scrollIntoViewIfNeeded();
  const r = await p.evaluate(() => { const b = document.getElementById('barra-salvar').getBoundingClientRect(), c = document.querySelector('[data-es=checagem]').getBoundingClientRect(); return { bt: b.top, bb: b.bottom, bw: b.width, cb: c.bottom, ct: c.top, vh: innerHeight, cw: document.getElementById('config').getBoundingClientRect().width }; });
  assert.ok(r.bb <= r.vh && r.bw > r.cw * 0.9, 'barra de largura toda, dentro da janela');
  assert.ok(r.cb <= r.bt || r.ct >= r.bb, 'a barra não cobre o campo Checagem');
});

// Um espaço só entre todos os cartões (o mesmo da coluna ao lado), nas duas colunas, nas seções de largura toda e até o Salvar.
async function menorEspaco(p) {
  return p.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    const caixas = [...document.querySelectorAll('.config .bloco, .config .af-bloco, #barra-salvar')].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { n: e.querySelector('h2')?.textContent ?? e.id, t: r.top, b: r.bottom, l: r.left, r: r.right }; });
    const gaps = [];
    for (const x of caixas) {
      const acima = caixas.filter((a) => a !== x && a.b <= x.t + 1 && a.l < x.r - 1 && a.r > x.l + 1).sort((a, b) => b.b - a.b)[0];
      if (acima) gaps.push({ de: acima.n, para: x.n, gap: Math.round(x.t - acima.b) });
    }
    return gaps;
  });
}

test('Configurar a 1850px: cartões e Salvar com pelo menos 16px entre si, Desenvolvedor e Revy', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const id of ['desenvolvedor', 'revy']) {
    const { p } = await subir(t, { caminho: `/agente?id=${id}`, largura: id === 'revy' ? 1890 : 1850, altura: 900, env: ENV_CONTAS });
    await p.waitForSelector('#quem-fala');
    await p.fill('[data-af=nome]', 'Outro nome');
    const gaps = await menorEspaco(p);
    assert.ok(gaps.length >= 3, `${id}: mediu ${gaps.length} pares`);
    for (const g of gaps) assert.ok(g.gap >= 16 && g.gap <= 40, `${id}: ${g.de} -> ${g.para} a ${g.gap}px`);
  }
});

test('Desenvolvedor: sem a seção Freios, e o salvar não manda freios (ficam no padrão ou no gravado)', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=desenvolvedor' });
  await p.waitForSelector('.esteira-config .es-repo');
  assert.equal(await p.getByRole('heading', { name: 'Freios' }).count(), 0);
  assert.equal(await p.locator('[data-freio]').count(), 0);
  await p.fill('[data-af=nome]', 'Outro nome');
  await p.locator('#salvar').click();
  await p.waitForFunction(() => document.querySelector('.toast, #erro:not([hidden])'));
  const corpo = posts.find((x) => x.rota === 'salvar').corpo;
  assert.equal(Object.hasOwn(corpo.dados.esteira, 'freios'), false);
});
