// Tela Equipe no servidor de verdade: cartões, contas só quando há, aside "Esperando você" e colaborador só com a Revy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoComposioContas, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registroEmMemoria, conferir } from '../../ops/aprovacao/aprovacao.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();

async function subir(t, { marcas = false, dono = true, largura = 1280, altura = 900, rotas, semear } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'equipe-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: {} }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  if (marcas) {
    await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'ana', apelido: 'pessoal' } } }));
    await mkdir(join(raiz, 'estado', 'marcas', 'composio'), { recursive: true }); await writeFile(join(raiz, 'estado', 'marcas', 'composio', 'gmail.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="red"/></svg>');
  }
  const aprovacoes = registroEmMemoria(); if (semear) await semear(aprovacoes);
  const s = criarServidor({ raiz, aprovacoes, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  if (!dono) await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: {} })); // rebaixada depois de entrar
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(async () => { await navegador.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura } });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (rotas) await rotas(ctx);
  const p = await ctx.newPage(); await p.goto(url + '/'); await p.waitForSelector('.equipe .ag');
  return p;
}

test('dono: dois cartões, Finanças sem .contas vazio, link para a conversa e aside vazio', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  assert.equal(await p.locator('.equipe a.ag:not(.novo)').count(), 2);
  assert.equal(await p.locator('h1#t-equipe').textContent(), 'Equipe');
  assert.equal(await p.locator('#t-espera').textContent(), 'Esperando você');
  const fin = p.locator('.ag', { hasText: 'Finanças' });
  assert.equal(await fin.getAttribute('href'), '/conversa?agente=financas');
  assert.equal(await fin.locator('.contas').count(), 0);
  assert.equal(await p.locator('.ag.novo').isVisible(), true);
  assert.equal(await p.locator('.ag.novo').getAttribute('href'), '/agentes/novo');
  await p.waitForFunction(() => document.getElementById('espera').textContent.includes('Nada esperando por você.'));
  assert.equal((await p.locator('#espera .nada').textContent()).trim(), 'Nada esperando por você.');
});

test('dono: cada cartão tem o botão Configurar, visível, focável e que leva a /agente?id=', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  for (const [nome, id] of [['Revy', 'revy'], ['Finanças', 'financas']]) {
    const b = p.getByRole('link', { name: `Configurar ${nome}` });
    assert.equal(await b.count(), 1);
    assert.equal(await b.isVisible(), true);
    assert.equal(await b.getAttribute('href'), `/agente?id=${id}`);
    await b.focus();
    assert.equal(await b.evaluate(e => e === document.activeElement), true);
  }
  // Engrenagem, não um sol: um contorno fechado com dentes em volta do furo, sem raios soltos.
  const icone = await p.getByRole('link', { name: 'Configurar Revy' }).locator('svg').evaluate((s) => ({ paths: [...s.querySelectorAll('path')].map((x) => x.getAttribute('d')), circulos: s.querySelectorAll('circle').length }));
  assert.equal(icone.paths.length, 1, 'um contorno só');
  assert.match(icone.paths[0], /[zZ]\s*$/, 'contorno fechado');
  assert.equal(icone.circulos, 1, 'o furo do meio');
  await p.getByRole('link', { name: 'Configurar Revy' }).click();
  await p.waitForURL('**/agente?id=revy');
  assert.equal(await p.locator('h1#t-config').textContent(), 'Configurar Revy');
});

test('colaborador: sem botão Configurar', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  assert.equal(await p.locator('.ag-config').count(), 0);
});

test('celular 390x844: .equipe em 2 colunas e o aside abaixo', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, altura: 844 });
  const colunas = await p.locator('.equipe').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length);
  assert.equal(colunas, 2);
  const { fundo, topo } = await p.evaluate(() => ({ fundo: document.querySelector('.equipe').getBoundingClientRect().bottom, topo: document.querySelector('aside').getBoundingClientRect().top }));
  assert.ok(topo > fundo, `aside (${topo}) abaixo de .equipe (${fundo})`);
});

test('colaborador: só o cartão da Revy', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  assert.equal(await p.locator('.equipe a.ag:not(.novo)').count(), 1);
  assert.equal(await p.locator('.ag').first().getAttribute('href'), '/conversa?agente=revy');
  assert.equal(await p.locator('.ag .faz').textContent(), 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.');
  assert.equal(await p.locator('.ag.novo').isHidden(), true);
});

test('aside: pedido pendente com Aceitar/Recusar/Abrir conversa, .cracha no cartão; decidir tira a linha', { skip: !CHROME, timeout: 60000 }, async t => {
  const decididos = [];
  const pedido = { id: 'ap1', agente: 'financas', caminho: 'telegram', titulo: 'Pagar a conta <b>de luz</b>?', criado: Date.now() - 120000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    let pendentes = [pedido];
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push({ csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() }); pendentes = []; r.fulfill({ json: { ok: true } }); });
  } });
  const fin = p.locator('a.ag', { hasText: 'Finanças' });
  assert.equal((await fin.locator('.cracha').textContent()).trim(), '1');
  assert.match(await fin.locator('.tag').textContent(), /espera você/);
  assert.equal(await p.locator('a.ag', { hasText: 'Revy' }).locator('.cracha').count(), 0);
  assert.match(await p.locator('a.ag', { hasText: 'Revy' }).locator('.tag').textContent(), /tudo certo/);
  assert.equal(await p.locator('a.ag', { hasText: 'Revy' }).locator('.faz').textContent(), 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.');
  // O CSP bloqueia style="...": tamanho do avatar e cor do estado têm de vir por CSSOM e classes.
  assert.equal(await fin.locator('.ag-av').evaluate(e => e.getBoundingClientRect().width), 160);
  assert.notEqual(await fin.locator('.tag').evaluate(e => getComputedStyle(e).color), await p.locator('a.ag', { hasText: 'Revy' }).locator('.tag').evaluate(e => getComputedStyle(e).color));
  const linha = p.locator('#espera .aviso');
  assert.equal(await linha.count(), 1);
  assert.equal(await linha.locator('p').textContent(), 'Pagar a conta <b>de luz</b>?'); // texto escapado
  assert.equal(await linha.locator('a.acao').getAttribute('href'), '/conversa');
  assert.deepEqual(await linha.locator('.acao').allTextContents(), ['Aceitar', 'Recusar', 'Abrir conversa'], 'o mesmo texto do sino e do cartão do quadro');
  await linha.locator('button[data-d=aceitar]').click();
  await p.waitForFunction(() => !document.querySelector('#espera .aviso'));
  assert.equal(decididos.length, 1);
  assert.deepEqual(decididos[0].corpo, { id: 'ap1', decisao: 'aceitar' });
  assert.ok(decididos[0].csrf);
  assert.equal(await fin.locator('.cracha').count(), 0);
  assert.match(await p.locator('#espera').textContent(), /Nada esperando por você/);
});

test('cartão da Revy mostra a marca baixada da conta (imagem /marcas/composio/gmail.svg)', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { marcas: true });
  const img = p.locator('a.ag', { hasText: 'Revy' }).locator('.contas .brand-chip image');
  assert.equal(await img.getAttribute('href'), '/marcas/composio/gmail.svg');
});

test('decisão que falha: a linha fica, os botões voltam e o erro aparece', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap2', agente: 'financas', caminho: 'telegram', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } }));
    await ctx.route('**/api/aprovacoes/decidir', r => r.fulfill({ status: 409, json: { erro: 'Esse pedido já foi decidido.' } }));
  } });
  await p.locator('#espera .aviso button[data-d=aceitar]').click();
  await p.locator('#espera .aviso .erro').waitFor();
  assert.equal(await p.locator('#espera .aviso .erro').textContent(), 'Esse pedido já foi decidido.');
  assert.equal(await p.locator('#espera .aviso').count(), 1);
  assert.equal(await p.locator('#espera .aviso button[data-d=aceitar]').isDisabled(), false);
});

test('aside: pedido feito na conversa do painel leva à conversa em vez de decidir por POST', { skip: !CHROME, timeout: 60000 }, async t => {
  let posts = 0;
  const pedido = { id: 'ap3', agente: 'financas', caminho: 'painel', sessao: 'sess-9', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { posts++; r.fulfill({ json: { ok: true } }); });
    await ctx.route('**/conversa**', r => r.fulfill({ contentType: 'text/html', body: '<title>conversa</title>' }));
  } });
  assert.equal(await p.locator('#espera .aviso a.acao').getAttribute('href'), '/conversa?abrir=sess-9');
  await p.locator('#espera .aviso button[data-d=aceitar]').click();
  await p.waitForURL(u => u.pathname === '/conversa' && u.search === '?abrir=sess-9&aprov=ap3&decisao=aceitar');
  assert.equal(posts, 0);
});

test('aside: pedido real de uma entrada do dono (ana--financas) aparece no cartão e na linha, com o rosto de Finanças', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { semear: reg => conferir(reg, { agente: 'ana--financas', chave: 'agent:ana--financas:main', sessao: 'sess-1', toolName: 'composio__GMAIL_SEND_EMAIL', params: { recipient_email: 'joao@x.com', subject: 'Oi', body: 'oi' } }, Date.now()) });
  await p.locator('#espera .aviso').waitFor();
  assert.equal(await p.locator('#espera .aviso').count(), 1);
  assert.match(await p.locator('#espera .aviso p').textContent(), /joao@x.com/);
  assert.equal(await p.locator('#espera .aviso strong').textContent(), 'Finanças');
  assert.equal(await p.locator('#espera .aviso').getAttribute('aria-label'), 'Pedido de Finanças');
  const fin = p.locator('a.ag', { hasText: 'Finanças' });
  assert.equal((await fin.locator('.cracha').textContent()).trim(), '1');
  assert.equal(await p.locator('a.ag', { hasText: 'Revy' }).locator('.cracha').count(), 0);
  const rosto = await p.locator('#espera .aviso .ag-av').innerHTML(), rostoCartao = await fin.locator('.ag-av').innerHTML();
  assert.ok(rosto.length > 0 && rostoCartao.length > 0);
});

test('aside: pedido de agente apagado mostra "Agente apagado" com o rosto da Revy', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap4', agente: 'sumiu', caminho: 'telegram', titulo: 'Pagar?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  await p.locator('#espera .aviso').waitFor();
  assert.equal(await p.locator('#espera .aviso strong').textContent(), 'Agente apagado');
  assert.equal(await p.locator('#espera .aviso .ag-av').getAttribute('data-p') ?? 'revy', await p.locator('a.ag', { hasText: 'Revy' }).locator('.ag-av').getAttribute('data-p') ?? 'revy');
});

test('aside: pedido de colaborador mostra "Ana pediu pelo Finanças: título" e Aceitar decide por POST mesmo com caminho painel', { skip: !CHROME, timeout: 60000 }, async t => {
  const decididos = [];
  const pedido = { id: 'ap9', agente: 'financas', pessoa: 'ana', aprovador: 'gustavo', caminho: 'painel', sessao: 'sess-ana', titulo: 'Enviar <i>e-mail</i>?', criado: Date.now() - 60000, expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => {
    let pendentes = [pedido];
    await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: pendentes } }));
    await ctx.route('**/api/aprovacoes/decidir', r => { decididos.push(r.request().postDataJSON()); pendentes = []; r.fulfill({ json: { ok: true } }); });
  } });
  const linha = p.locator('#espera .aviso');
  assert.equal(await linha.locator('p').textContent(), 'Ana pediu pelo Finanças: Enviar <i>e-mail</i>?');
  assert.equal(await linha.locator('.ag-av').count(), 1);
  await linha.locator('button[data-d=aceitar]').click();
  await p.waitForFunction(() => !document.querySelector('#espera .aviso'));
  assert.deepEqual(decididos, [{ id: 'ap9', decisao: 'aceitar' }]);
  assert.match(p.url(), /\/$/); // não navegou
});

test('aside: pedido de colaborador para agente apagado diz "Agente apagado"', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap8', agente: 'sumiu', pessoa: 'ana', aprovador: 'gustavo', caminho: 'telegram', titulo: 'X?', criado: Date.now(), expira: Date.now() + 3600000 };
  const p = await subir(t, { rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  assert.equal(await p.locator('#espera .aviso p').textContent(), 'Ana pediu pelo Agente apagado: X?');
});

test('colaborador: o próprio pedido mostra "Esperando Marta decidir" (o nome, não o id) e nenhum botão', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedido = { id: 'ap7', agente: 'revy', pessoa: 'ana', aprovador: 'dono-1', aprovadorNome: 'Marta', caminho: 'telegram', titulo: 'Enviar?', criado: Date.now(), expira: Date.now() + 3600000 };
  const p = await subir(t, { dono: false, rotas: async ctx => { await ctx.route('**/api/aprovacoes/pendentes', r => r.fulfill({ json: { aprovacoes: [pedido] } })); } });
  const linha = p.locator('#espera .aviso');
  assert.match(await linha.textContent(), /Esperando Marta decidir/);
  assert.doesNotMatch(await linha.textContent(), /dono-1/);
  assert.equal(await linha.locator('button').count(), 0);
});

test('Esperando você: card do Desenvolvedor vira "Aprovar spec: <título>" com link para a conversa, sem HTML do título', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000007';
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela <b>X</b>', tipo: 'aprovar', conversa }] } }));
  } });
  const item = p.locator('#espera a.card-esperando');
  assert.equal(await item.count(), 1);
  assert.equal(await item.locator('p').textContent(), 'Aprovar spec: Tela <b>X</b>');
  assert.equal(await item.getAttribute('href'), `/conversa?abrir=${conversa}`);
  assert.equal(await p.locator('#espera .nada').count(), 0);
});


test('Esperando você: comentário pendente na PR vira "Comentário na PR: <título>" com link para a conversa', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000007';
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela <b>X</b>', tipo: 'comentario', conversa }] } }));
  } });
  const item = p.locator('#espera a.card-esperando');
  assert.equal(await item.count(), 1);
  assert.equal(await item.locator('p').textContent(), 'Comentário na PR: Tela <b>X</b>');
  assert.equal(await item.getAttribute('href'), `/conversa?abrir=${conversa}`);
});
test('Esperando você: card com tela vira "Aprovar spec e tela: <título>"; sem tela fica "Aprovar spec"', { skip: !CHROME, timeout: 60000 }, async t => {
  const conversa = '00000000-0000-4000-8000-000000000007';
  const p = await subir(t, { rotas: async ctx => {
    await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela de contas', tipo: 'aprovar', comTela: true, conversa }, { numero: 8, titulo: 'Só a API', tipo: 'aprovar', comTela: false, conversa: conversa.replace(/7$/, '8') }] } }));
  } });
  const itens = p.locator('#espera a.card-esperando p');
  await itens.first().waitFor();
  assert.deepEqual(await itens.allTextContents(), ['Aprovar spec e tela: Tela de contas', 'Aprovar spec: Só a API']);
});

test('módulo desligado: /api/esteira/esperando dá 404 e a Equipe desenha sem erro no console', { skip: !CHROME, timeout: 60000 }, async t => {
  const erros = [];
  const p = await subir(t, { rotas: async ctx => { ctx.on('page', pg => pg.on('pageerror', e => erros.push(e.message))); } });
  assert.equal(await p.locator('.equipe a.ag:not(.novo)').count(), 2);
  assert.equal(await p.locator('#espera .nada').textContent(), 'Nada esperando por você.');
  assert.deepEqual(erros, []);
});

// "Esperando você" é um painel com borda e fundo, ao lado dos cartões, nos três tamanhos; o vazio e a lista cabem sem rolagem lateral.
const CONVERSA = '00000000-0000-4000-8000-000000000007';
const comItens = { rotas: async ctx => { await ctx.route('**/api/esteira/esperando', r => r.fulfill({ json: { itens: [{ numero: 7, titulo: 'Tela de contas', tipo: 'aprovar', conversa: CONVERSA }, { numero: 8, titulo: 'Qual repositório?', tipo: 'pergunta', conversa: CONVERSA.replace(/7$/, '8') }] } })); } };
for (const [largura, altura] of [[1440, 900], [1920, 1080], [390, 844]]) {
  for (const [estado, opcoes] of [['vazio', {}], ['lista', comItens]]) {
    test(`Esperando você em painel, ${estado}, a ${largura} px`, { skip: !CHROME, timeout: 60000 }, async t => {
      const p = await subir(t, { ...opcoes, largura, altura });
      const painel = p.locator('aside.lado-espera');
      await painel.waitFor();
      if (estado === 'lista') await p.locator('#espera a.card-esperando').first().waitFor(); else await p.locator('#espera .vazio').waitFor();
      const c = await painel.evaluate(e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return { borda: s.borderTopWidth, raio: parseFloat(s.borderTopLeftRadius), fundo: s.backgroundColor, x: r.left, w: r.width, topo: r.top, rolagem: document.documentElement.scrollWidth - innerWidth }; });
      assert.equal(c.borda, '1px'); assert.ok(c.raio >= 12); assert.notEqual(c.fundo, 'rgba(0, 0, 0, 0)');
      assert.ok(c.rolagem <= 0, 'sem rolagem lateral');
      assert.ok(c.x + c.w <= largura + 0.5, 'painel dentro da tela');
      if (largura >= 1440) assert.ok(c.x > largura / 2, 'painel à direita dos cartões');
      if (estado === 'lista') {
        assert.equal(await p.locator('#espera-n').textContent(), '2');
        const links = await p.locator('#espera a.card-esperando').evaluateAll(l => l.map(a => a.getAttribute('href')));
        assert.deepEqual(links, [`/conversa?abrir=${CONVERSA}`, `/conversa?abrir=${CONVERSA.replace(/7$/, '8')}`]);
        assert.match(await p.locator('#espera a.card-esperando').first().textContent(), /Abrir conversa/);
      } else {
        assert.equal(await p.locator('#espera-n').isHidden(), true);
        assert.match(await p.locator('#espera .vazio').textContent(), /Nada esperando por você\./);
      }
      if (largura === 1440 && process.env.FOTOS) { await p.waitForTimeout(1200); await p.screenshot({ path: join(process.env.FOTOS, `equipe-${estado}-1440.png`) }); }
    });
  }
}
