// Telas Novo agente e Configurar no servidor de verdade; as escritas (POST) ficam numa rota interceptada, sem gateway.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoComposioContas, relativo } from '../../ops/comum/caminhos.mjs';
import { PROSPECCAO_PADRAO } from '../../ops/prospeccao/config.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { emMemoria } from '../../ops/aprovacao/autonomia-banco.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
// As variáveis da máquina que roda o teste acrescentariam contas (navegador); quem precisa delas passa `env`.
for (const v of ['TS_MCP_URL', 'PLAYWRIGHT_MCP_EXTENSION_TOKEN', 'BRAIN_NAVEGADOR', 'BRAIN_NAVEGADOR_PERFIL']) delete process.env[v];
const ROTINAS = { rotinas: [
  { id: 'r1', agente: 'financas', nome: 'Conferir faturas', quando: 'Todo dia às 18h', ligada: true },
  { id: 'r2', agente: 'financas', nome: 'Resumo do mês', quando: 'Dia 1 às 8h', ligada: false },
  { id: 'r3', agente: null, nome: 'Da Revy', quando: 'Todo dia às 7h', ligada: true },
] };

const FOTOS = process.env.AGENTE_FOTOS, ENV_CONTAS = { PLAYWRIGHT_MCP_EXTENSION_TOKEN: 'x' };
const aviso = (p, texto) => p.locator('.toast', { hasText: texto }).waitFor();
const partes = (posts) => posts.filter((x) => x.rota === 'parte').map((x) => x.corpo.dados);
async function subir(t, { caminho, largura = 1280, altura = 900, rotas, desenvolvedor = true, prospeccao = false, env, escuro = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'agente-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true, ...(desenvolvedor ? { desenvolvedor: true } : {}), ...(prospeccao ? { prospeccao: true } : {}) } }));
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  // gmail_x é de outra pessoa: o agente a guarda, mas ela não está nas opções que a Ana pode dar.
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'ana', apelido: 'pessoal' }, gmail_x: { toolkit: 'gmail', dona: 'bia', apelido: 'da Bia' } } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', papel: 'Contadora', grupo: 'Trabalho', faz: 'Cuida do dinheiro.', instrucoes: 'Só leia.', modelo: 'openclaw', contas: ['gmail_a', 'gmail_x', 'navegador'], criadoEm: '2026-12-01T00:00:00.000Z' },
    desenvolvedor: { nome: 'Desenvolvedor', personagem: 'trabalho', faz: 'Leva um pedido até a PR.', instrucoes: '', contas: [], criadoEm: '2026-12-02T00:00:00.000Z', esteira: { repos: [{ repo: 'gustavocardoso/x', projeto: 'x' }] } },
    vendas: { nome: 'Prospecção', personagem: 'prospeccao', faz: '', instrucoes: '', contas: [], criadoEm: '2026-12-03T00:00:00.000Z', prospeccao: {} } } })); // `repos` de antes de 11 dez: ignorado, sai no Salvar
  await mkdir(join(raiz, 'estado', 'marcas', 'composio'), { recursive: true });
  await writeFile(join(raiz, 'estado', 'marcas', 'composio', 'github.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" fill="#000"/></svg>');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, autonomia: emMemoria(), ...(env && { env }), agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura } });
  // O contexto fecha antes do servidor; as conexões abertas caem para o close não esperar.
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (escuro) await ctx.addInitScript(() => { localStorage.setItem('revy-tema', 'dark'); });
  const posts = [];
  for (const rota of ['criar', 'parte', 'apagar']) await ctx.route(`**/api/agentes/${rota}`, r => { posts.push({ rota, csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() }); r.fulfill({ json: { id: r.request().postDataJSON().id ?? 'vendas', ...(rota === 'apagar' ? { rotinasMovidas: 2 } : {}) } }); });
  await ctx.route('**/api/esteira/comandos', r => { posts.push({ rota: 'comandos', ordem: posts.length, csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() }); r.fulfill({ json: { ok: true } }); });
  await ctx.route('**/api/rotinas', r => r.fulfill({ json: ROTINAS }));
  await ctx.route('**/api/rotinas/ligar', r => { posts.push({ rota: 'ligar', corpo: r.request().postDataJSON() }); r.fulfill({ json: {} }); });
  await ctx.route('**/api/perfil/preferencias', r => { posts.push({ rota: 'preferencias', corpo: r.request().postDataJSON() }); r.fulfill({ json: {} }); });
  if (rotas) await rotas(ctx);
  const p = await ctx.newPage(); await p.goto(url + caminho);
  return { p, posts, url };
}

test('módulo desenvolvedor desligado: o Configurar do Desenvolvedor sem as etapas da esteira', { skip: !CHROME, timeout: 60000 }, async t => {
  const conf = await subir(t, { caminho: '/agente?id=desenvolvedor', desenvolvedor: false });
  await conf.p.waitForSelector('[data-af=nome]');
  assert.equal(await conf.p.locator('[data-af=nome]').inputValue(), 'Desenvolvedor');
  assert.equal(await conf.p.locator('#abre-esteira, .esteira-config').count(), 0);
});

test('Configurar: Salvar manda só o texto que mudou; a conta que sumiu aparece desconectada, com Reconectar e Tirar', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas' });
  await p.waitForSelector('[data-af=nome]');
  assert.equal(await p.locator('h1').textContent(), 'Configurar Finanças');
  assert.equal(await p.locator('a.voltar').getAttribute('href'), '/conversa?agente=financas');
  assert.equal(await p.locator('a.voltar').textContent(), 'Voltar para a conversa');
  assert.equal(await p.locator('a[aria-current=page]').getAttribute('data-s'), 'equipe');
  assert.deepEqual(await Promise.all(['nome', 'papel', 'grupo', 'faz', 'instrucoes'].map((c) => p.locator(`[data-af=${c}]`).getAttribute('maxlength'))), ['40', '20', '30', '160', '4000']);
  assert.equal(await p.locator('[data-af=instrucoes]').inputValue(), 'Só leia.');
  assert.equal(await p.locator('#salvar').isDisabled(), true); assert.equal(await p.locator('#salvar').textContent(), 'Salvo');
  // gmail_x é de outra pessoa: a regra única já o tira da lista; o navegador sumiu desta instalação.
  await p.locator('#app-navegador').click();
  const sumiu = p.locator('#dlg-contas li.desconectada');
  assert.equal(await sumiu.count(), 1); assert.match(await sumiu.textContent(), /Desconectada/);
  assert.equal(await sumiu.locator('[role=switch]').count(), 0);
  assert.equal(await sumiu.getByRole('link', { name: 'Reconectar' }).getAttribute('href'), '/conexoes');
  await sumiu.getByRole('button', { name: /^Tirar/ }).click();
  await p.locator('#app-navegador').waitFor({ state: 'detached' });
  assert.equal(await p.locator('dialog[open]').count(), 0, 'sem conta para mostrar, a janela fecha');
  await p.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Salvo'));
  await p.locator('[data-af=nome]').fill('Caixa');
  await p.locator('[data-af=faz]').fill('Cuida do dinheiro e das faturas.');
  assert.equal(await p.locator('#salvar').textContent(), 'Salvar');
  await p.locator('#salvar').click();
  await p.waitForFunction(() => document.querySelector('h1')?.textContent === 'Configurar Caixa');
  assert.equal(await p.title(), 'Configurar Caixa · Revy Agents');
  assert.equal(await p.getByRole('button', { name: 'Apagar Caixa' }).count(), 1);
  assert.deepEqual(partes(posts), [{ conta: 'navegador', ligada: false }, { nome: 'Caixa', faz: 'Cuida do dinheiro e das faturas.' }]);
  assert.ok(posts.every((x) => x.rota !== 'parte' || (x.csrf && x.corpo.id === 'financas')));
  assert.equal(await p.locator('#salvar').isDisabled(), true);
  assert.equal(await p.locator('[data-af=nome]').isDisabled(), false);
});

test('Configurar: rotina sem frase curta diz "Horário personalizado" e guarda o cron na dica', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: ctx => ctx.route('**/api/rotinas', r => r.fulfill({ json: { rotinas: [
    { id: 'r1', agente: 'financas', nome: 'Dia sim, dia não', quando: 'Horário personalizado', personalizado: true, horario: '0 8 */2 * *', ligada: true },
    { id: 'r2', agente: 'financas', nome: 'Conferir faturas', quando: 'Todo dia, às 18:00', horario: '0 18 * * *', ligada: true },
  ] } })) });
  await p.locator('#abre-rotinas').click();
  const quando = p.locator('#rotinas li small');
  assert.deepEqual(await quando.allTextContents(), ['Horário personalizado', 'Todo dia, às 18:00']);
  assert.equal(await quando.nth(0).getAttribute('title'), '0 8 */2 * *');
  assert.equal(await quando.nth(1).getAttribute('title'), null);
});

test('Configurar: rotinas do agente com liga/desliga e apagar com a confirmação das rotinas', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas' });
  assert.equal(await p.locator('#abre-rotinas small').textContent(), '1 ligada');
  await p.locator('#abre-rotinas').click();
  assert.equal(await p.locator('#rotinas li').count(), 2);
  assert.equal(await p.locator('#rotinas').textContent().then(x => x.includes('Da Revy')), false);
  await p.locator('#rotinas [role=switch]').nth(1).click();
  await p.waitForFunction(() => document.querySelectorAll('#rotinas [role=switch]')[1].getAttribute('aria-checked') === 'true');
  assert.equal(await p.locator('#abre-rotinas small').textContent(), '2 ligadas');
  assert.deepEqual(posts.find(x => x.rota === 'ligar').corpo, { id: 'r2', ligada: true });
  await p.keyboard.press('Escape');
  await p.getByRole('button', { name: 'Apagar Finanças' }).click();
  assert.equal(await p.locator('dialog.apagar[open]').count(), 1);
  assert.match(await p.locator('#apagar-texto').textContent(), /As 2 rotinas dele passam para a Revy, desligadas, e só voltam a rodar se você ligar\./);
  await p.locator('#apagar-sim').click();
  await p.waitForURL(u => u.pathname === '/');
  const { id, pedido, ...resto } = posts.find(x => x.rota === 'apagar').corpo;
  assert.equal(id, 'financas'); assert.match(pedido, /^[A-Za-z0-9-]{8,64}$/); assert.deepEqual(resto, {});
});

test('Configurar a Revy: sem botão Apagar e com o bloco de contas como os outros agentes', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const largura of [1440, 390]) {
    const { p } = await subir(t, { caminho: '/agente?id=revy', largura, altura: 1000 });
    await p.waitForSelector('[data-af=nome]');
    assert.equal(await p.locator('h1').textContent(), 'Configurar Revy');
    assert.equal(await p.getByRole('button', { name: /^Apagar/ }).count(), 0);
    await p.getByRole('button', { name: 'Gmail: 1 ligada' }).click();
    assert.equal(await p.locator('[data-c]').count(), 1);
    assert.equal(await p.locator('[data-c="gmail_a"]').getAttribute('aria-checked'), 'true');
    await p.keyboard.press('Escape');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${largura}: rolagem horizontal`);
    if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, `revy-ficha-${largura}.png`), fullPage: true });
  }
});

test('Configurar: id que não existe mostra a mensagem e o link para a Equipe', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=fantasma' });
  await p.waitForSelector('.nao-existe');
  assert.match(await p.locator('.nao-existe').textContent(), /Esse agente não existe mais\./);
  assert.equal(await p.locator('.nao-existe a').getAttribute('href'), '/');
});

test('Configurar o Desenvolvedor: as etapas ficam em "Como ele trabalha", sem Repos, e cada chave grava na hora, sem repos nem freios', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=desenvolvedor' });
  assert.equal(await p.locator('#abre-esteira small').textContent(), '7 ligadas');
  await p.locator('#abre-esteira').click();
  await p.getByRole('heading', { name: 'Como ele trabalha' }).waitFor();
  const nota = await p.locator('.es-nota').textContent();
  assert.match(nota, /qualquer comando/);
  assert.doesNotMatch(nota, /VPS|sandbox|shell/i, 'aviso em palavras do dono');
  // Cada etapa diz o que faz; os nomes das skills (ids) ficam em "Detalhes", fechado.
  assert.equal(await p.locator('.esteira-config .es-skills').count(), 0, 'sem lista de ids na linha da etapa');
  assert.equal(await p.locator('.esteira-config details.es-detalhes:not([open]) > summary').textContent(), 'Detalhes');
  assert.match(await p.locator('.esteira-config details.es-detalhes').textContent(), /grilling/);
  assert.equal(await p.getByText('grilling').isVisible(), false);
  assert.match(await p.locator('.esteira-config [data-etapa="grill"]').locator('xpath=..').textContent(), /entender o pedido/i);
  assert.equal(await p.getByRole('heading', { name: /Repos|Freios|Modelo/ }).count(), 0);
  assert.equal(await p.locator('.es-repo, [data-es-add], [data-es]').count(), 0);
  assert.equal(await p.getByRole('switch', { name: 'Testar' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Conferir' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Segurança' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Tela' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Tela' }).getAttribute('aria-checked'), 'true');
  assert.equal(await p.getByRole('switch', { name: 'Fazer' }).isDisabled(), false);
  assert.equal(await p.getByRole('switch', { name: 'Fazer' }).getAttribute('aria-checked'), 'true');
  assert.equal(await p.locator('.es-tag').count(), 0);
  assert.equal(await p.locator('[role=switch][data-etapa]').count(), 7);
  assert.equal(await p.locator('[role=switch][data-etapa]:disabled').count(), 0);
  await p.getByRole('switch', { name: 'Testar' }).click();
  await aviso(p, 'Salvo');
  const [{ esteira }, ...resto] = partes(posts);
  assert.deepEqual(resto, []);
  assert.equal(Object.hasOwn(esteira, 'repos'), false); assert.equal(Object.hasOwn(esteira, 'freios'), false);
  assert.equal(esteira.etapas.qa, false);
  assert.equal(esteira.etapas.design, true);
  assert.equal(await p.locator('#abre-esteira small').textContent(), '6 ligadas');
});

test('Configurar: a Prospecção mostra as quatro linhas e o Avançado fechado, só com o módulo, e o Desenvolvedor segue com "Como ele trabalha"', { skip: !CHROME, timeout: 90000 }, async t => {
  const rotas = ctx => ctx.route('**/api/prospeccao/vendas/config', r => r.fulfill({ json: { nichos: [], listas: { franquias: [], regiao: [], cidades: [], ignorar: [], persona: null }, textos: [], csrf: 'x' } }));
  const { p, posts } = await subir(t, { caminho: '/agente?id=vendas', prospeccao: true, rotas });
  await p.locator('#abre-prospeccao').click();
  await p.locator('#prospeccao h2').first().waitFor();
  assert.deepEqual(await p.locator('#prospeccao .pc-linha h2').allTextContents(), ['WhatsApp', 'Envio', 'Nichos', 'Preços']);
  assert.equal(await p.locator('#prospeccao .pc-av-abrir').getAttribute('aria-expanded'), 'false', 'o Avançado começa fechado');
  assert.equal(await p.locator('.esteira-config').count(), 0);
  assert.equal(await p.locator('#salvar-pc').isDisabled(), true);
  await p.keyboard.press('Escape');
  await p.fill('[data-af=faz]', 'Acha lojas.');
  await p.locator('#salvar').click();
  await aviso(p, 'Salvo');
  assert.deepEqual(partes(posts), [{ faz: 'Acha lojas.' }], 'o bloco da Prospecção só vai quando ele muda');
  await p.locator('#abre-prospeccao').click();
  await p.getByRole('switch', { name: 'Aprovar cada mensagem antes de sair' }).click();
  await p.locator('#salvar-pc').click();
  await p.waitForFunction(() => document.querySelector('#salvar-pc')?.disabled);
  const dados = partes(posts)[1];
  assert.deepEqual(Object.keys(dados), ['prospeccao']);
  assert.deepEqual(Object.keys(dados.prospeccao).sort(), Object.keys(PROSPECCAO_PADRAO).sort(), 'só o bloco: nichos, listas e textos têm rota própria');

  const dev = await subir(t, { caminho: '/agente?id=desenvolvedor', prospeccao: true });
  await dev.p.locator('#abre-esteira').waitFor();
  assert.equal(await dev.p.locator('#prospeccao, #abre-prospeccao').count(), 0);
  const desligado = await subir(t, { caminho: '/agente?id=vendas' });
  await desligado.p.waitForSelector('[data-af=nome]');
  assert.equal(await desligado.p.locator('#prospeccao, #abre-prospeccao').count(), 0);
});

test('Configurar: Modelo só nos agentes comuns; no Desenvolvedor ele é escolhido em cada pedido', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const [id, tem] of [['revy', 1], ['financas', 1], ['desenvolvedor', 0]]) {
    const { p } = await subir(t, { caminho: `/agente?id=${id}` });
    await p.locator('#abre-pessoas').waitFor();
    assert.equal(await p.locator('#abre-modelo').count(), tem, id);
    assert.equal(await p.locator('#abre-esteira').count(), tem ? 0 : 1, id);
  }
});

test('Configurar: a pessoa dona e a Revy mostram "Sempre ligado", sem chave que parece clicável', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const id of ['financas', 'revy']) {
    const { p } = await subir(t, { caminho: `/agente?id=${id}` });
    await p.locator('#abre-pessoas').click();
    const linha = p.locator('#quem-fala li').first();
    assert.equal(await linha.locator('[role=switch]').count(), 0);
    const fixo = linha.locator('.fixo');
    assert.equal(await fixo.textContent(), 'Sempre ligado');
    assert.equal(await fixo.getAttribute('title'), 'Sempre ligado para você');
  }
});

test('Configurar: contas especiais com nome claro, Navegador com a marca do Chrome', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=desenvolvedor', env: ENV_CONTAS });
  await p.locator('#apps [data-servico]').first().waitFor();
  assert.deepEqual(await p.locator('#apps [data-servico] > span:last-of-type').allTextContents(), ['Gmail', 'Navegador']);
  assert.equal(await p.locator('#app-navegador .brand-chip svg').count(), 1);
});

// Telegram de um agente qualquer: o mesmo painel da Revy (telegram-conexao.mjs), na janela que o botão da cena abre. As rotas do
// bot ficam falsas (o estado lembra o que conectar, parear e desconectar fizeram). Token, QR e código são falsos.
const TOKEN = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const QR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><path fill="#fff" d="M0 0h29v29H0z"/><path d="M4 4h7v7H4zM18 4h7v7h-7zM4 18h7v7H4zM14 14h3v3h-3z"/></svg>';
const BOT = { usuario: 'financas_k3f9_bot', link: 'https://t.me/financas_k3f9_bot' };
const LINK_PAR = 'https://t.me/financas_k3f9_bot?start=c0d1g0';
function botFalso({ bot = null, conectado = bot !== null, conectar = null, falta = null, faltaAoConectar = null, esperas = [], extra = {} } = {}) {
  const estado = { configurado: bot !== null, bot, conectado, falta, grupo: false, ...extra };
  const pedidos = [];
  const fila = [...esperas];
  const anotar = (rota, r) => pedidos.push({ rota, url: r.request().url(), csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON?.() ?? null });
  const rotas = async (ctx) => {
    await ctx.route((u) => u.pathname === '/api/agentes/telegram', (r) => { anotar('estado', r); r.fulfill({ json: { ...estado, sugestao: estado.bot ? null : { nome: 'Finanças', usuario: 'financas_k3f9_bot' }, csrf: 'x' } }); });
    await ctx.route((u) => u.pathname === '/api/agentes/telegram/qr', (r) => { anotar('qr', r); r.fulfill({ contentType: 'image/svg+xml', body: QR }); });
    await ctx.route('**/api/agentes/telegram/conectar', (r) => {
      anotar('conectar', r);
      if (conectar) return r.fulfill(conectar);
      Object.assign(estado, { configurado: true, bot: BOT, conectado: true, falta: faltaAoConectar });
      r.fulfill({ json: { telegram: { usuario: BOT.usuario }, ...(faltaAoConectar && { falta: faltaAoConectar }) } });
    });
    await ctx.route('**/api/agentes/telegram/desconectar', (r) => { anotar('desconectar', r); Object.assign(estado, { configurado: false, bot: null, conectado: null, falta: null }); r.fulfill({ json: { telegram: null } }); });
    await ctx.route('**/api/agentes/telegram/parear', (r) => { anotar('parear', r); r.fulfill({ json: { link: LINK_PAR, validadeMs: 300000 } }); });
    await ctx.route((u) => u.pathname === '/api/agentes/telegram/parear/qr', (r) => r.fulfill({ contentType: 'image/svg+xml', body: QR }));
    await ctx.route('**/api/agentes/telegram/parear/esperar', async (r) => {
      anotar('esperar', r);
      const e = fila.length ? fila.shift() : { estado: 'esperando' };
      if (e.estado === 'esperando') await new Promise((ok) => setTimeout(ok, 300));
      if (e.estado === 'pronto') estado.falta = null;
      r.fulfill({ json: e });
    });
  };
  return { pedidos, rotas };
}
const tgDe = async (p) => { await p.locator('#abre-telegram').click(); return p.locator('#dlg-canal #telegram'); };

test('Telegram de qualquer agente: o botão na cena abre o mesmo painel da Revy; Conectar mostra o BotFather, manda o token e fica conectado com o QR', { skip: !CHROME, timeout: 60000 }, async t => {
  // O servidor de antes mandava `quem` no estado; a tela não mostra essa lista nem se ela vier.
  const falso = botFalso({ extra: { quem: [{ pessoa: 'ana', nome: 'Ana', temTelegram: true }] } });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: falso.rotas });
  const tg = await tgDe(p);
  await tg.getByRole('heading', { name: 'Converse com Finanças pelo Telegram' }).waitFor();
  // Todo agente comum tem também o número próprio (WhatsApp), o mesmo painel da Revy; a janela mostra um canal de cada vez.
  assert.equal(await p.locator('#canais [data-canal]').count(), 2, 'Telegram e WhatsApp, como na Revy');
  assert.equal(await p.locator('#dlg-canal .canal:visible').count(), 1);
  // O texto não supõe gênero do agente.
  assert.doesNotMatch(await tg.textContent(), /\bdela\b|\bdele\b|\bela\b|\bele\b/);
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  const passos = tg.locator('.cn-passos > li');
  assert.equal(await passos.count(), 3);
  const botfather = tg.getByRole('link', { name: /BotFather/ });
  assert.equal(await botfather.getAttribute('href'), 'https://t.me/BotFather');
  assert.equal(await botfather.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await passos.nth(0).textContent(), /\/newbot/);
  assert.match(await passos.nth(1).textContent(), /Nome:\s*Finanças/);
  assert.match(await passos.nth(1).textContent(), /@ do bot:\s*financas_k3f9_bot/);
  assert.equal(await passos.nth(1).getByRole('button', { name: /^Copiar/ }).count(), 2);
  const campo = tg.getByLabel('Token que o BotFather mandou');
  assert.equal(await campo.getAttribute('type'), 'password');
  assert.equal(await campo.getAttribute('autocomplete'), 'off');
  assert.match(await tg.textContent(), /Conectar reinicia os agentes por alguns segundos\./);
  await campo.fill(TOKEN);
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  await tg.locator('.canal-selo', { hasText: 'Conectado' }).waitFor();
  assert.equal(await tg.getByRole('heading', { name: '@financas_k3f9_bot' }).count(), 1);
  const c = falso.pedidos.find((x) => x.rota === 'conectar');
  assert.deepEqual(c.corpo, { id: 'financas', token: TOKEN }); assert.ok(c.csrf);
  assert.ok(falso.pedidos.every((x) => !x.url.includes(TOKEN)), 'token em URL');
  assert.ok(falso.pedidos.filter((x) => x.rota === 'estado').every((x) => new URL(x.url).searchParams.get('id') === 'financas'));
  assert.equal(await tg.getByRole('link', { name: 't.me/financas_k3f9_bot' }).getAttribute('href'), 'https://t.me/financas_k3f9_bot');
  const qr = tg.locator('img.canal-qr');
  assert.match(await qr.getAttribute('src'), /^\/api\/agentes\/telegram\/qr\?id=financas&/);
  await p.waitForFunction(() => document.querySelector('#telegram img.canal-qr')?.naturalWidth > 0);
  assert.equal(await p.locator('.toast').textContent(), 'Conectado');
  assert.equal(await p.locator('#abre-telegram small').textContent(), 'Conectado', 'o botão da cena acompanha');
  // O token não fica na página: nem no campo (que sumiu), nem no HTML.
  assert.equal(await p.evaluate((tk) => document.documentElement.outerHTML.includes(tk) || [...document.querySelectorAll('input')].some((i) => i.value.includes(tk)), TOKEN), false);
  assert.doesNotMatch(await tg.textContent(), /Quem fala por ali|sem Telegram/);
});

test('Telegram de qualquer agente: sem a conta do dono, conectar já abre o pareamento pelo bot do agente (link, QR, Começar) e termina conectado', { skip: !CHROME, timeout: 60000 }, async t => {
  const falso = botFalso({ faltaAoConectar: 'pessoa', esperas: [{ estado: 'esperando' }, { estado: 'pronto' }] });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: falso.rotas });
  const tg = await tgDe(p);
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  await tg.getByLabel('Token que o BotFather mandou').fill(TOKEN);
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  await tg.getByRole('heading', { name: 'Agora diga quem é você' }).waitFor();
  assert.equal(await tg.getByRole('link', { name: 'Abrir no Telegram' }).getAttribute('href'), LINK_PAR);
  assert.match(await tg.locator('img.canal-qr').getAttribute('src'), /^\/api\/agentes\/telegram\/parear\/qr\?t=\d+$/);
  assert.equal(await tg.getByText('toque em Começar', { exact: false }).count(), 1);
  await tg.locator('.canal-selo', { hasText: 'Conectado' }).waitFor({ timeout: 15000 });
  assert.equal(falso.pedidos.find((x) => x.rota === 'parear').corpo.id, 'financas');
  assert.ok(falso.pedidos.filter((x) => x.rota === 'esperar').every((x) => x.corpo.id === 'financas'));
});

test('Telegram de qualquer agente: falta ligar você, código que expira e "Agora não"', { skip: !CHROME, timeout: 60000 }, async t => {
  const falso = botFalso({ bot: BOT, falta: 'pessoa', esperas: [{ estado: 'expirou' }] });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: falso.rotas });
  const tg = await tgDe(p);
  await tg.locator('.canal-selo', { hasText: 'Falta ligar você' }).waitFor();
  await tg.getByRole('button', { name: 'Ligar minha conta' }).click();
  await tg.getByRole('heading', { name: 'O código expirou' }).waitFor();
  await tg.getByRole('button', { name: 'Gerar outro código' }).click();
  await tg.getByRole('link', { name: 'Abrir no Telegram' }).waitFor();
  await tg.getByRole('button', { name: 'Agora não' }).click();
  await tg.getByRole('button', { name: 'Ligar minha conta' }).waitFor();
  assert.equal(falso.pedidos.filter((x) => x.rota === 'parear').length, 2);
});

test('Telegram de qualquer agente: token recusado (400) aparece no alerta do painel e o token continua no campo', { skip: !CHROME, timeout: 60000 }, async t => {
  const falso = botFalso({ conectar: { status: 400, json: { erro: 'Esse token não funcionou. Copie de novo a mensagem do BotFather.' } } });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: falso.rotas });
  const tg = await tgDe(p);
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  await tg.getByLabel('Token que o BotFather mandou').fill('123:ruim');
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  const alerta = tg.getByRole('alert').filter({ hasText: 'Esse token não funcionou' });
  await alerta.waitFor();
  assert.equal(await alerta.textContent(), 'Esse token não funcionou. Copie de novo a mensagem do BotFather.');
  assert.equal(await tg.getByLabel('Token que o BotFather mandou').inputValue(), '123:ruim');
  assert.equal(await tg.getByRole('button', { name: 'Conectar', exact: true }).isDisabled(), false);
  assert.equal(await tg.locator('.canal-selo', { hasText: /^Conectado$/ }).count(), 0);
});

test('Telegram de qualquer agente: Desconectar pede confirmação (diz o que para, com /deletebot) e só então faz o POST', { skip: !CHROME, timeout: 60000 }, async t => {
  const falso = botFalso({ bot: BOT });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: falso.rotas });
  const tg = await tgDe(p);
  await tg.locator('.canal-selo', { hasText: 'Conectado' }).waitFor();
  await tg.getByRole('button', { name: 'Desconectar' }).click();
  const dialogo = p.locator('dialog[open]:not(#dlg-canal)');
  assert.equal(await dialogo.count(), 1);
  const txt = await dialogo.textContent();
  assert.match(txt, /Finanças para de responder e de mandar avisos/); assert.match(txt, /\/deletebot/); assert.doesNotMatch(txt, /grupo/);
  await dialogo.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(await dialogo.count(), 0);
  assert.equal(falso.pedidos.some((x) => x.rota === 'desconectar'), false);
  await tg.getByRole('button', { name: 'Desconectar' }).click();
  await dialogo.getByRole('button', { name: 'Desconectar' }).click();
  await tg.getByRole('button', { name: 'Conectar', exact: true }).waitFor();
  const d = falso.pedidos.find((x) => x.rota === 'desconectar');
  assert.deepEqual(d.corpo, { id: 'financas' }); assert.ok(d.csrf);
  assert.equal(await dialogo.count(), 0);
  assert.equal(await p.locator('.toast').textContent(), 'Desconectado');
});

test('Telegram de qualquer agente: bot que o Telegram recusa mostra o aviso e "Trocar token" abre o campo', { skip: !CHROME, timeout: 60000 }, async t => {
  const falso = botFalso({ bot: BOT, conectado: false });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: falso.rotas });
  const tg = await tgDe(p);
  await tg.getByRole('heading', { name: 'O Telegram recusou o token de @financas_k3f9_bot' }).waitFor();
  assert.equal(await tg.locator('.canal-selo').textContent(), 'Token recusado');
  await tg.getByRole('button', { name: 'Trocar token' }).click();
  const campo = tg.getByLabel('Token que o BotFather mandou');
  assert.equal(await campo.getAttribute('type'), 'password');
  await campo.fill(TOKEN);
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  await tg.locator('.canal-selo', { hasText: 'Conectado' }).waitFor();
});

test('Telegram de qualquer agente: sem conseguir conferir o bot (conectado null), "Ligado, sem conferir", sem "Trocar token"', { skip: !CHROME, timeout: 60000 }, async t => {
  const falso = botFalso({ bot: BOT, conectado: null });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: falso.rotas });
  const tg = await tgDe(p);
  await tg.locator('.canal-selo', { hasText: 'Ligado, sem conferir' }).waitFor();
  assert.match(await tg.textContent(), /Não consegui conferir agora com o Telegram/);
  assert.equal(await tg.getByRole('button', { name: 'Trocar token' }).count(), 0);
  assert.doesNotMatch(await tg.textContent(), /recusou/);
  assert.equal(await tg.locator('img.canal-qr').count(), 1);
  assert.equal(await tg.getByRole('link', { name: 't.me/financas_k3f9_bot' }).count(), 1);
  assert.equal(await tg.getByRole('button', { name: 'Desconectar' }).count(), 1);
});

test('Telegram: a leitura que falha oferece "Tentar de novo"; com o módulo desligado (409 do servidor de verdade) o botão some', { skip: !CHROME, timeout: 60000 }, async t => {
  let vezes = 0;
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: async (ctx) => {
    await ctx.route((u) => u.pathname === '/api/agentes/telegram', (r) => (++vezes === 1 ? r.fulfill({ status: 500, json: { erro: 'falhou' } }) : r.fulfill({ json: { configurado: true, bot: BOT, conectado: true, falta: null, grupo: false, sugestao: null, csrf: 'x' } })));
    await ctx.route((u) => u.pathname === '/api/agentes/telegram/qr', (r) => r.fulfill({ contentType: 'image/svg+xml', body: QR }));
  } });
  const tg = await tgDe(p);
  await tg.getByRole('heading', { name: 'Não consegui ler o Telegram agora' }).waitFor();
  await tg.getByRole('button', { name: 'Tentar de novo' }).click();
  await tg.locator('.canal-selo', { hasText: 'Conectado' }).waitFor();
  const desligado = await subir(t, { caminho: '/agente?id=financas' });
  await desligado.p.waitForFunction(() => performance.getEntriesByType('resource').some((e) => new URL(e.name).pathname === '/api/agentes/telegram'));
  // Sem o Telegram, o botão dele some; fica o do WhatsApp, que todo agente comum pode ligar (como na Revy).
  await desligado.p.locator('#abre-telegram').waitFor({ state: 'hidden' });
  assert.equal(await desligado.p.locator('#abre-whatsapp').isVisible(), true);
});

test('Telegram a 390 e a 1440: sem rolagem horizontal no passo do BotFather nem conectado', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const largura of [390, 1440]) {
    const { p } = await subir(t, { caminho: '/agente?id=financas', largura, altura: 900, rotas: botFalso().rotas });
    const tg = await tgDe(p);
    await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
    const largo = () => p.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth, r: document.getElementById('telegram').getBoundingClientRect().right }));
    let m = await largo(); assert.ok(m.sw <= m.vw && m.r <= m.vw, `${largura}: passo do BotFather passa da tela`);
    await tg.getByLabel('Token que o BotFather mandou').fill(TOKEN);
    await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
    await tg.locator('.canal-selo', { hasText: 'Conectado' }).waitFor();
    m = await largo(); assert.ok(m.sw <= m.vw && m.r <= m.vw, `${largura}: conectado passa da tela`);
    // No celular o QR some (não dá para ler a própria tela) e fica o botão que abre o Telegram.
    assert.equal(await tg.locator('img.canal-qr').isVisible(), largura > 760);
    assert.equal(await tg.getByRole('link', { name: 'Abrir no Telegram' }).isVisible(), largura < 760);
  }
});

// ---- Espera: esqueleto nas telas que carregam e anel com a etapa em criar, salvar e apagar. ----
const segurar = () => { let soltar; const segura = new Promise((r) => { soltar = r; }); return { segura, soltar }; };
// A rota de andamento devolve a etapa que o teste escolher (`etapa.atual`).
const andamento = (ctx, etapa) => ctx.route((u) => u.pathname === '/api/agentes/andamento', (r) => r.fulfill({ json: { etapa: etapa.atual } }));
const vaza = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);

test('Espera: cada tela mostra o esqueleto, ocupada, até os dados chegarem; depois o conteúdo; erro tira o esqueleto; nada vaza a 390', { skip: !CHROME, timeout: 120000 }, async t => {
  const { p, url } = await subir(t, { caminho: '/perfil', largura: 390, altura: 844 });
  const TELAS = [
    ['/', '/api/agentes', '.eq-item'],
    ['/agentes/novo', '/api/agentes/opcoes', '#form'],
    ['/agente?id=financas', '/api/agentes', '#t-config', '.carrega[aria-busy=true] .osso'],
    ['/memoria', '/api/perfil/memoria', '#mem-titulo:visible, #erro:visible'],
    ['/conexoes', '/api/estado', '.catalogo .app:visible, #passo:visible', '#catalogo[aria-busy=true] > .osso-tela'],
    ['/pessoas', '/api/pessoas', '#elenco li'],
    ['/perfil', '/api/perfil', '#p-nome'],
  ];
  // O esqueleto é da primeira visita: com a leitura guardada (pegar-rapido.mjs) a tela abre já com os dados.
  // Limpa de uma imagem do painel, sem script: a barra da tela anterior ainda podia guardar o /api/perfil depois da limpeza, e o Meu
  // perfil abria pronto. Limpar por fora (Storage.clearDataForOrigin) prende o service worker, e a tela seguinte não abre.
  const esquecer = async () => { await p.goto(url + '/icone-192.png'); await p.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); }); };
  for (const [caminho, dados, pronto, osso = '.carrega[aria-busy=true] > .osso-tela'] of TELAS) {
    await esquecer();
    const { segura, soltar } = segurar(), pega = (u) => u.pathname === dados;
    await p.route(pega, async (r) => { await segura; await r.fallback(); });
    await p.goto(url + caminho, { waitUntil: 'commit' });
    // Falhou de vez em quando no CI sem dizer em qual tela: o erro leva a tela e o que ela mostrava.
    await p.locator(osso).first().waitFor().catch(async (e) => { throw new Error(`${caminho}: sem esqueleto em ${p.url()}: ${await p.evaluate(() => JSON.stringify({ ocupadas: document.querySelectorAll('[aria-busy=true]').length, guardado: [...document.querySelectorAll('.carrega')].map((x) => x.outerHTML.slice(0, 160)), texto: document.body?.innerText.slice(0, 300) }))}`, { cause: e }); });
    assert.equal(await vaza(p), false, `${caminho}: o esqueleto vaza a 390`);
    soltar();
    await p.locator(pronto).first().waitFor();
    assert.equal(await p.locator('.carrega[aria-busy=true]').count(), 0, `${caminho}: ficou ocupada`);
    assert.equal(await p.locator('.osso-tela:visible').count(), 0, `${caminho}: o esqueleto ficou`);
    await p.unroute(pega);
  }
  await esquecer();
  await p.route((u) => u.pathname === '/api/perfil', (r) => r.fulfill({ status: 500, json: { erro: 'O painel não respondeu.' } }));
  await p.goto(url + '/perfil');
  await p.locator('#erro').getByText('O painel não respondeu.').waitFor();
  assert.equal(await p.locator('.osso-tela:visible').count(), 0);
});

// O esqueleto tem o mesmo desenho da tela: a página não pula quando os dados chegam.
for (const largura of [1280, 390]) test(`Espera: o esqueleto do Configurar a ${largura} começa onde o personagem vai ficar`, { skip: !CHROME, timeout: 60000 }, async t => {
  const { segura, soltar } = segurar();
  const { p } = await subir(t, { caminho: '/perfil', largura, altura: largura === 390 ? 844 : 900, rotas: (ctx) => ctx.route((u) => u.pathname === '/api/agentes', async (r) => { await segura; await r.fallback(); }) });
  await p.goto(p.url().replace('/perfil', '/agente?id=financas'), { waitUntil: 'commit' });
  await p.locator('#config[aria-busy=true] .cf-osso.cena').waitFor();
  const caixa = (sel) => p.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
  const antes = await caixa('.cf-osso.cena');
  soltar();
  await p.locator('#boneco').waitFor();
  const depois = await caixa('#cena');
  assert.ok(antes.every((v, i) => Math.abs(v - depois[i]) <= 16), `esqueleto em ${antes}, personagem em ${depois}`);
});

test('Espera: Salvar no Configurar mostra o anel com a etapa e segura o Salvar até a resposta; o que se escreve no meio fica por salvar', { skip: !CHROME, timeout: 60000 }, async t => {
  const etapa = { atual: null }, { segura, soltar } = segurar();
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: async (ctx) => {
    await andamento(ctx, etapa);
    await ctx.route('**/api/agentes/parte', async (r) => { await segura; await r.fulfill({ json: { id: 'financas' } }); });
  } });
  await p.waitForSelector('[data-af=nome]');
  await p.locator('[data-af=faz]').fill('Cuida do dinheiro e das faturas.');
  await p.locator('#salvar').click();
  const regiao = p.locator('#espera');
  await regiao.getByText('Guardando o agente…').waitFor();
  assert.equal(await regiao.locator('.anel').isVisible(), true);
  etapa.atual = { chave: 'pasta', texto: 'Atualizando a pasta…' };
  await regiao.getByText('Atualizando a pasta…').waitFor();
  assert.equal(await p.locator('#salvar').isDisabled(), true);
  await p.locator('[data-af=instrucoes]').fill('Escrito enquanto gravava.');
  soltar();
  await p.locator('.toast').getByText('Salvo').waitFor();
  assert.equal(await regiao.locator('.anel').count(), 0);
  assert.equal(await p.locator('[data-af=instrucoes]').inputValue(), 'Escrito enquanto gravava.');
  assert.equal(await p.locator('#salvar').isDisabled(), false, 'o que entrou no meio ainda espera o Salvar');
});

test('Espera: Apagar mostra o anel e a etapa no diálogo até voltar à Equipe; com movimento reduzido o anel fica parado e visível', { skip: !CHROME, timeout: 60000 }, async t => {
  const etapa = { atual: null }, { segura, soltar } = segurar();
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: async (ctx) => {
    await andamento(ctx, etapa);
    await ctx.route('**/api/agentes/apagar', async (r) => { await segura; await r.fulfill({ json: { id: 'financas', rotinasMovidas: 2 } }); });
  } });
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.getByRole('button', { name: 'Apagar Finanças' }).click();
  await p.locator('#apagar-sim').click();
  const regiao = p.locator('#apagar-espera');
  await regiao.getByText('Apagando o agente…').waitFor();
  etapa.atual = { chave: 'reiniciar', texto: 'Reiniciando o gateway…' };
  await regiao.getByText('Reiniciando o gateway…').waitFor();
  const anel = await regiao.locator('.anel').evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { w: r.width, h: r.height, opacidade: Number(getComputedStyle(e.querySelector('.anel-arco')).opacity), animacoes: e.getAnimations({ subtree: true }).length };
  });
  assert.ok(anel.w > 0 && anel.h > 0 && anel.opacidade > 0, JSON.stringify(anel));
  assert.equal(anel.animacoes, 0);
  assert.equal(await p.locator('#apagar-sim').isDisabled(), true);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('dialog#apagar[open]').count(), 1, 'Esc não fecha enquanto apaga');
  soltar();
  await p.waitForURL((u) => u.pathname === '/');
});


test('Configurar: a chave Aprende com você começa desligada e grava na hora só ela; o Desenvolvedor também tem a chave', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas', escuro: true });
  const chave = p.getByRole('switch', { name: 'Aprende com você' });
  await chave.waitFor();
  assert.equal(await chave.getAttribute('aria-checked'), 'false');
  assert.equal(await p.locator('#notas').getAttribute('href'), '/memoria?agente=financas');
  await chave.click();
  assert.equal(await chave.getAttribute('aria-checked'), 'true');
  assert.equal(await p.evaluate(() => document.activeElement?.hasAttribute('data-aprende')), true);
  await aviso(p, 'Salvo');
  assert.deepEqual(partes(posts), [{ aprende: true }]);
  const dev = await subir(t, { caminho: '/agente?id=desenvolvedor' });
  assert.equal(await dev.p.getByRole('switch', { name: 'Aprende com você' }).getAttribute('aria-checked'), 'false');
});

test('Configurar: Papel e Grupo vêm preenchidos e salvam; a Revy não tem o campo Grupo', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas' });
  assert.equal(await p.getByLabel('Papel').inputValue(), 'Contadora');
  assert.equal(await p.getByLabel('Grupo').inputValue(), 'Trabalho');
  await p.getByLabel('Papel').fill('Analista'); await p.getByLabel('Grupo').fill('');
  await p.locator('#salvar').click();
  await aviso(p, 'Salvo');
  assert.deepEqual(partes(posts), [{ papel: 'Analista', grupo: '' }]);
  const revy = await subir(t, { caminho: '/agente?id=revy' });
  await revy.p.getByLabel('Papel').waitFor();
  assert.equal(await revy.p.getByLabel('Grupo').count(), 0);
});

// Novo agente (23 dez 2026): dois passos na mesma grade.
const passo2 = (p) => p.getByRole('button', { name: 'Contas e raciocínio' }).click();
const criarNo = async (p) => { if ((await p.locator('#criar').textContent()) === 'Avançar') await p.locator('#criar').click(); await p.locator('#criar').click(); };
const ENV_IA = { OPENCODE_API_KEY: 'x' };

// O desenho grande é o mesmo <img> de um personagem para o outro, e o navegador pinta o antigo até o novo chegar. A cada
// quadro: ou ele está escondido, ou é o do personagem marcado, já inteiro. `vigiar` anota o que fugir disso.
const vigiar = (p, grupo) => p.evaluate((grupo) => {
  window.__fora = [];
  const olhar = () => {
    const img = document.querySelector('#boneco'), id = document.querySelector(`${grupo} [aria-checked=true]`).dataset.v;
    const certo = img.complete && img.naturalWidth > 0 && new RegExp(`/${id}(-rosto)?\\.png$`).test(img.src);
    if (getComputedStyle(img).visibility !== 'hidden' && !certo) window.__fora.push(`desenho ${img.getAttribute('src')} (inteiro: ${img.complete}) com ${id} marcado`);
    if (!document.querySelector('#cena').classList.contains(`cor-${id}`)) window.__fora.push(`cor sem ser a de ${id}`);
  };
  const quadro = () => { olhar(); requestAnimationFrame(quadro); }; quadro();
  document.addEventListener('click', olhar);
}, grupo);
const chegou = (p, id) => p.waitForFunction((id) => { const i = document.querySelector('#boneco'); return i.complete && i.naturalWidth > 0 && getComputedStyle(i).visibility !== 'hidden' && i.src.endsWith(`/${id}.png`); }, id);
// Atraso desigual por personagem: quem foi pedido antes pode chegar depois.
const atrasar = (falhas = {}) => async (ctx) => {
  let n = 0;
  await ctx.route(/\/personagens\/[a-z]+\.png$/, async (r) => {
    const id = r.request().url().match(/([a-z]+)\.png$/)[1];
    if (falhas[id] > 0) { falhas[id] -= 1; return r.abort(); }
    await new Promise((ok) => setTimeout(ok, 60 + ((n += 1) * 173) % 420));
    await r.continue().catch(() => {});   // o navegador já desistiu deste
  });
};

test('Novo: o desenho grande nunca discorda da cor e do anel, com imagem lenta e cliques seguidos', { skip: !CHROME, timeout: 120000 }, async t => {
  const { p } = await subir(t, { caminho: '/agentes/novo', rotas: atrasar() });
  await p.locator('#form').waitFor(); await chegou(p, 'ideias');
  await vigiar(p, '#elenco');
  const todos = await p.locator('#elenco [data-v]').evaluateAll((bs) => bs.map((b) => b.dataset.v));
  assert.equal(todos.length, 18);
  for (const pausa of [0, 90, 500]) {
    for (const id of pausa ? todos : [...todos].reverse()) { await p.locator(`#elenco [data-v=${id}]`).click(); if (pausa) await p.waitForTimeout(pausa); }
    const ultimo = pausa ? todos.at(-1) : todos[0];
    await chegou(p, ultimo);
  }
  assert.deepEqual(await p.evaluate(() => [...new Set(window.__fora)]), []);
});

test('Configurar: desenho grande que falha é pedido de novo e, se não vier, aparece o rosto do mesmo personagem', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: atrasar({ chef: 1, viagem: 9 }) });
  await p.waitForSelector('[data-af=nome]'); await chegou(p, 'financas');
  await vigiar(p, '#dlg-personagem');
  const escolher = async (id) => { await p.locator('#trocar-p').click(); await p.locator(`#dlg-personagem [data-v=${id}]`).click(); };
  for (const [id, fica] of [['chef', 'chef'], ['viagem', 'viagem-rosto'], ['dados', 'dados']]) { await escolher(id); await chegou(p, fica); }
  assert.deepEqual(await p.evaluate(() => [...new Set(window.__fora)]), []);
});

test('Configurar: trocar o personagem com imagem lenta não deixa o desenho antigo na cor nova', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: atrasar() });
  await p.waitForSelector('[data-af=nome]'); await chegou(p, 'financas');
  await p.locator('#trocar-p').click(); await p.locator('#dlg-personagem [data-v=chef]').click();
  assert.equal(await p.evaluate(() => { const i = document.querySelector('#boneco'); return getComputedStyle(i).visibility === 'hidden' || i.complete; }), true, 'o desenho antigo ficou na tela');
  await chegou(p, 'chef');
});

test('Novo: escolher personagem, escrever e criar manda o texto inteiro, a primeira frase no cartão e vai à conversa', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agentes/novo', env: ENV_IA });
  await p.locator('#form').waitFor();
  assert.equal(await p.locator('h1').textContent(), 'Novo agente');
  assert.equal(await p.locator('a[aria-current=page]').getAttribute('data-s'), 'equipe');
  assert.equal(await p.locator('#elenco [role=radio]').count(), 18);
  assert.equal(await p.locator('#elenco [data-v=revy]').count(), 0, 'a Revy é sempre o agente principal');
  await p.locator('#elenco [data-v=vendas]').click();
  assert.match(await p.locator('#boneco').getAttribute('src'), /vendas\.png$/);
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.locator('#elenco [aria-checked=true]').getAttribute('data-v'), 'divulgacao');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.v), 'divulgacao');
  await p.getByLabel('Nome').fill('Compras');
  await p.getByLabel('O que ele deve fazer?').fill('Cuida das compras da casa. Pergunta antes de gastar.\nNunca compra sozinho.');
  await criarNo(p);
  await p.waitForURL(/\/conversa\?agente=vendas$/); // o id vem da rota interceptada
  assert.ok(posts[0].csrf);
  const { pedido, ...corpo } = posts[0].corpo;
  assert.match(pedido, /^[A-Za-z0-9-]{8,64}$/);
  assert.deepEqual(corpo, { dados: { nome: 'Compras', personagem: 'divulgacao', faz: 'Cuida das compras da casa.', instrucoes: 'Cuida das compras da casa. Pergunta antes de gastar.\nNunca compra sozinho.', contas: [], aprende: true } }, 'sem mexer na IA, nada de escolha');
});

test('Novo: dá para ir a Contas e raciocínio sem escrever nada; sem nome, o Criar volta ao campo e avisa', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agentes/novo' });
  await passo2(p);
  assert.equal(await p.locator('#contas-abrir').isVisible(), true);
  await p.locator('#criar').click();
  assert.equal(await p.locator('#falta-nome').isVisible(), true);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'nome');
  assert.equal(posts.length, 0);
  await p.getByLabel('Nome').fill('X');
  assert.equal(await p.locator('#falta-nome').isVisible(), false);
  assert.equal(await p.getByLabel('Nome').getAttribute('aria-invalid'), null);
});

test('Novo: os dois passos têm títulos, campos e botão na mesma altura, com ou sem contas, em qualquer IA e largura', { skip: !CHROME, timeout: 120000 }, async t => {
  for (const largura of [1920, 1440, 1000, 390]) {
    const { p } = await subir(t, { caminho: '/agentes/novo', largura, env: ENV_IA });
    await p.locator('#form').waitFor();
    const medir = () => p.evaluate(() => {
      const y = (e) => Math.round(e.getBoundingClientRect().top + scrollY), passo = document.querySelector('.an-passo:not([hidden])');
      return { titulos: [...passo.querySelectorAll('.an-rotulo')].map(y), campos: [...passo.querySelectorAll('.an-elenco,.an-contas,#nome,#ias,#texto,#esforcos')].map(y), botao: y(document.querySelector('#criar')) };
    });
    const antes = await medir();
    assert.equal(antes.titulos.length, 3); assert.equal(antes.campos.length, 3);
    await passo2(p); assert.deepEqual(await medir(), antes, `${largura}: vazio`);
    await p.locator('#contas-abrir').click(); await p.locator('[data-c=gmail_a]').click(); await p.locator('#dlg-contas .an-ir').click();
    assert.deepEqual(await medir(), antes, `${largura}: com conta`);
    for (const ia of await p.locator('#ias [role=radio]:not([aria-disabled=true])').all()) { await ia.click(); assert.deepEqual(await medir(), antes, `${largura}: ${await ia.textContent()}`); }
    assert.equal(await vaza(p), false, `${largura}: rolagem lateral`);
  }
});

test('Novo: contas entram e saem pela janela e pela etiqueta, com busca; a conta de outra pessoa não aparece', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agentes/novo', env: ENV_CONTAS });
  await p.getByLabel('Nome').fill('Compras'); await passo2(p);
  assert.equal((await p.locator('#contas-abrir').textContent()).trim(), 'Adicionar contas');
  await p.locator('#contas-abrir').click();
  assert.equal(await p.locator('[data-c=gmail_x]').count(), 0);
  await p.locator('#buscar').fill('gma');
  assert.equal(await p.locator('#contas [role=switch]').count(), 1);
  await p.locator('[data-c=gmail_a]').click();
  assert.equal(await p.locator('[data-c=gmail_a]').getAttribute('aria-checked'), 'true');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.c), 'gmail_a');
  await p.locator('#buscar').fill('zzz');
  assert.match(await p.locator('#contas').textContent(), /Nenhuma conta com esse nome/);
  await p.locator('#dlg-contas .an-ir').click();
  assert.equal(await p.locator('.an-conta').count(), 1);
  assert.equal((await p.locator('#contas-abrir').textContent()).trim(), 'Adicionar');
  await p.locator('.an-conta button').click();
  assert.equal(await p.locator('.an-conta').count(), 0);
  await p.locator('#contas-abrir').click(); await p.locator('[data-c=gmail_a]').click(); await p.locator('#dlg-contas .an-ir').click();
  await criarNo(p); await p.waitForURL(/\/conversa\?agente=/);
  assert.deepEqual(posts[0].corpo.dados.contas, ['gmail_a']);
});

test('Novo: ir a Conexões e voltar traz o que foi escrito, uma vez só', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, url } = await subir(t, { caminho: '/agentes/novo' });
  await p.getByLabel('Nome').fill('Compras'); await p.getByLabel('O que ele deve fazer?').fill('Compra pão.');
  await p.locator('#elenco [data-v=agenda]').click(); await passo2(p);
  await p.locator('#contas-abrir').click(); await p.locator('#conectar').click();
  await p.waitForURL(/\/conexoes/);
  await p.goto(url + '/agentes/novo'); await p.locator('#form').waitFor();
  assert.equal(await p.locator('#contas-abrir').isVisible(), true, 'volta no passo das contas');
  await p.locator('#voltar').click();
  assert.equal(await p.getByLabel('Nome').inputValue(), 'Compras');
  assert.equal(await p.getByLabel('O que ele deve fazer?').inputValue(), 'Compra pão.');
  assert.equal(await p.locator('#elenco [aria-checked=true]').getAttribute('data-v'), 'agenda');
  await p.reload(); await p.locator('#form').waitFor();
  assert.equal(await p.getByLabel('Nome').inputValue(), '');
});

test('Novo: IA com os esforços de cada uma; a que não tem chave fica apagada e diz o que falta; a escolha vai no Criar', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p, posts } = await subir(t, { caminho: '/agentes/novo', env: ENV_IA });
  await p.getByLabel('Nome').fill('Compras'); await passo2(p);
  assert.deepEqual(await p.locator('#ias [role=radio]').allTextContents(), ['DeepSeek', 'Ember', 'Claude']);
  assert.equal(await p.locator('#ias [aria-checked=true]').textContent(), 'DeepSeek');
  assert.deepEqual(await p.locator('#esforcos [role=radio]').allTextContents(), ['Nenhum', 'Baixo', 'Alto', 'Máximo']);
  assert.equal(await p.locator('#esforcos [aria-checked=true]').textContent(), 'Máximo');
  const claude = p.locator('#ias [role=radio]', { hasText: 'Claude' });
  if (await claude.getAttribute('aria-disabled') === 'true') {
    await claude.click(); await p.locator('.toast').getByText(/Falta entrar no Claude/).waitFor();
    assert.equal(await p.locator('#ias [aria-checked=true]').textContent(), 'DeepSeek');
  }
  await p.locator('#esforcos [role=radio]', { hasText: 'Baixo' }).click();
  await criarNo(p); await p.waitForURL(/\/conversa\?agente=/);
  assert.deepEqual(posts[0].corpo.escolha, { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'low' });
});

test('Novo: modelos prontos: Desenvolvedor e Prospecção só com o módulo; escolher preenche, e o Criar manda o tipo ou o modelo', { skip: !CHROME, timeout: 90000 }, async t => {
  const todos = await subir(t, { caminho: '/agentes/novo', prospeccao: true });
  await todos.p.locator('#moldes-abrir').click();
  assert.deepEqual((await todos.p.locator('.an-molde').allTextContents()).slice(0, 4), ['Desenvolvedor', 'Prospecção', 'Nutricionista', 'Secretária']);
  // Com todos os modelos, a janela mostra a lista inteira no computador e não rola de lado no celular.
  const lista = () => todos.p.locator('#moldes').evaluate((l) => ({ alto: l.scrollHeight - l.clientHeight, lado: l.scrollWidth - l.clientWidth, corta: [...l.children].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent) }));
  assert.deepEqual(await lista(), { alto: 0, lado: 0, corta: [] });
  await todos.p.setViewportSize({ width: 390, height: 844 });
  const cel = await lista();
  assert.equal(cel.lado, 0); assert.deepEqual(cel.corta, []);
  await todos.p.setViewportSize({ width: 1280, height: 900 });
  await todos.p.locator('.an-molde', { hasText: 'Desenvolvedor' }).click();
  assert.equal(await todos.p.locator('#dlg-moldes').evaluate((d) => d.open), false);
  assert.equal(await todos.p.evaluate(() => document.activeElement.id), 'nome');
  assert.equal(await todos.p.getByLabel('Nome').inputValue(), 'Desenvolvedor');
  assert.match(await todos.p.locator('#boneco').getAttribute('src'), /trabalho\.png$/);
  await passo2(todos.p);
  assert.equal(await todos.p.locator('#ias [aria-checked=true]').textContent(), 'Claude');
  assert.equal(await todos.p.locator('#versoes [role=radio]').count(), 4);
  await criarNo(todos.p); await todos.p.waitForURL(/\/conversa\?agente=/);
  assert.deepEqual(todos.posts[0].corpo.dados.esteira, {}); assert.equal('modelo' in todos.posts[0].corpo, false);
  assert.match(todos.posts[0].corpo.dados.faz, /até a PR/);

  const { p, posts } = await subir(t, { caminho: '/agentes/novo', desenvolvedor: false });
  await p.locator('#moldes-abrir').click();
  const nomes = await p.locator('.an-molde').allTextContents();
  assert.equal(nomes[0], 'Nutricionista'); assert.equal(nomes.includes('Desenvolvedor'), false); assert.equal(nomes.includes('Prospecção'), false);
  await p.locator('.an-molde', { hasText: 'Secretária' }).click();
  await passo2(p);
  // A Ana tem o Gmail e nenhuma agenda: o Gmail entra e a agenda aparece como o que falta conectar.
  assert.equal(await p.locator('.an-conta:not(.falta)').count(), 1);
  assert.equal(await p.locator('.an-conta.falta span:last-child').textContent(), 'Conectar Google Agenda');
  await criarNo(p); await p.waitForURL(/\/conversa\?agente=/);
  assert.equal(posts[0].corpo.modelo, 'secretaria'); assert.match(posts[0].corpo.dados.faz, /resumo da manhã/); assert.match(posts[0].corpo.dados.instrucoes, /Resumo da manhã/);
});

test('Novo: modelo por cima do que a pessoa escreveu tem Desfazer; trocar de modelo sem mexer não', { skip: !CHROME, timeout: 60000 }, async t => {
  const { p } = await subir(t, { caminho: '/agentes/novo' });
  await p.getByLabel('Nome').fill('Meu agente');
  await p.locator('#moldes-abrir').click(); await p.locator('.an-molde', { hasText: 'Lembretes' }).click();
  assert.equal(await p.getByLabel('Nome').inputValue(), 'Lembretes');
  await p.getByRole('button', { name: 'Desfazer' }).click();
  assert.equal(await p.getByLabel('Nome').inputValue(), 'Meu agente');
  await p.getByLabel('Nome').fill('');
  await p.locator('#moldes-abrir').click(); await p.locator('.an-molde', { hasText: 'Lembretes' }).click();
  await p.locator('#moldes-abrir').click(); await p.locator('.an-molde', { hasText: 'Secretária' }).click();
  assert.equal(await p.getByLabel('Nome').inputValue(), 'Secretária');
  assert.equal(await p.getByRole('button', { name: 'Desfazer' }).count(), 0);
});

test('Novo: Melhorar com IA troca o texto no campo, tem Desfazer, e a frase curta da IA vai no Criar', { skip: !CHROME, timeout: 60000 }, async t => {
  const ia = iaFalsa();
  const { p, posts } = await subir(t, { caminho: '/agentes/novo', rotas: ia.rotas });
  const texto = p.getByLabel('O que ele deve fazer?');
  await botaoIa(p).click();
  await p.locator('.toast').waitFor();
  assert.equal(ia.pedidos.length, 0, 'sem nada escrito não chama a IA');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'texto');
  await p.getByLabel('Nome').fill('Nutricionista');
  await texto.fill('anota o que eu como. e avisa de noite');
  await botaoIa(p).click();
  await p.getByRole('button', { name: 'Desfazer' }).waitFor();
  assert.equal(await texto.inputValue(), SUGESTAO.instrucoes);
  assert.deepEqual(ia.pedidos[0].corpo, { nome: 'Nutricionista', faz: 'anota o que eu como.', instrucoes: 'anota o que eu como. e avisa de noite' });
  assert.ok(ia.pedidos[0].csrf);
  await p.getByRole('button', { name: 'Desfazer' }).click();
  assert.equal(await texto.inputValue(), 'anota o que eu como. e avisa de noite');
  await botaoIa(p).click();
  await p.waitForFunction((x) => document.getElementById('texto')?.value === x, SUGESTAO.instrucoes);
  await criarNo(p);
  await p.waitForURL(/\/conversa\?agente=/);
  const { dados } = posts.find((x) => x.corpo?.dados).corpo;
  assert.equal(dados.faz, SUGESTAO.faz); assert.equal(dados.instrucoes, SUGESTAO.instrucoes);
});

test('Novo: Melhorar com IA espera com o campo travado, cancela no mesmo botão e mostra o erro sem perder o texto', { skip: !CHROME, timeout: 60000 }, async t => {
  let soltar; const segura = new Promise((ok) => { soltar = ok; });
  const ia = iaFalsa({ segura }, { status: 502, json: { erro: 'O modelo não respondeu.' } });
  const { p } = await subir(t, { caminho: '/agentes/novo', rotas: ia.rotas, largura: 390 });
  const texto = p.getByLabel('O que ele deve fazer?');
  await texto.fill('cuida das compras');
  await botaoIa(p).click();
  await p.getByRole('button', { name: 'Cancelar' }).waitFor();
  assert.equal(await texto.evaluate((x) => x.readOnly), true);
  await p.getByRole('button', { name: 'Cancelar' }).click();
  soltar();
  assert.equal(await texto.evaluate((x) => x.readOnly), false);
  await botaoIa(p).click();
  await p.getByText('O modelo não respondeu.').waitFor();
  assert.equal(await texto.inputValue(), 'cuida das compras');
  assert.ok((await botaoIa(p).boundingBox()).height >= 44);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('Espera: Criar mostra o anel e a etapa do servidor com o formulário travado; a recusa tira o anel, mostra o erro e destrava', { skip: !CHROME, timeout: 60000 }, async t => {
  const etapa = { atual: null }, { segura, soltar } = segurar();
  const { p } = await subir(t, { caminho: '/agentes/novo', largura: 390, altura: 844, rotas: async (ctx) => {
    await andamento(ctx, etapa);
    await ctx.route('**/api/agentes/criar', async (r) => { await segura; await r.fulfill({ status: 500, json: { erro: 'O gateway recusou o agente novo; nada foi salvo.' } }); });
  } });
  await p.getByLabel('Nome').fill('Compras');
  await criarNo(p);
  const regiao = p.locator('#espera');
  assert.equal(await regiao.getAttribute('role'), 'status');
  await regiao.getByText('Guardando o agente…').waitFor();
  assert.equal(await regiao.locator('.anel').isVisible(), true);
  assert.equal(await p.locator('#aprende').isDisabled(), true);
  etapa.atual = { chave: 'validar', texto: 'Validando com o gateway…' };
  await regiao.getByText('Validando com o gateway…').waitFor();
  assert.equal(await vaza(p), false, 'o anel vaza a 390');
  soltar();
  await p.locator('#erro').getByText('O gateway recusou o agente novo; nada foi salvo.').waitFor();
  assert.equal(await regiao.textContent(), '');
  assert.equal(await p.locator('#criar').isDisabled(), false);
  assert.equal(await p.locator('#criar').textContent(), 'Criar Compras');
});

test('Novo: prints', { skip: !CHROME || !FOTOS, timeout: 180000 }, async t => {
  for (const [largura, altura, escuro] of [[1440, 860, false], [1440, 860, true], [390, 844, false]]) {
    const { p } = await subir(t, { caminho: '/agentes/novo', largura, altura, escuro, prospeccao: true, env: { ...ENV_IA, ...ENV_CONTAS } });
    const nome = `novo-${largura}-${escuro ? 'escuro' : 'claro'}`, foto = async (n) => { await p.waitForTimeout(500); await p.screenshot({ path: join(FOTOS, `${nome}-${n}.png`) }); };
    await p.locator('#form').waitFor(); await foto(1);
    await p.locator('#moldes-abrir').click(); await foto(2);
    await p.locator('.an-molde', { hasText: 'Secretária' }).click(); await passo2(p); await foto(3);
    await p.locator('#contas-abrir').click(); await foto(4);
  }
});

// "Melhorar com IA" (melhorar-texto.mjs): a rota do modelo é interceptada; `pedidos` guarda o que a tela mandou e `fila` as respostas na ordem.
const SUGESTAO = {
  faz: 'Conta as calorias do meu dia e me ajuda a chegar no shape que quero.',
  instrucoes: 'Quando eu mandar foto ou descrição de um prato, estime as calorias e as proteínas e diga o quanto confia na conta.\n\nTodo dia:\n- some o que comi e me mostre quanto falta para a meta\n- às 21h, resuma o dia em 3 linhas\n\nAntes de começar, pergunte meu peso, altura, objetivo e o que não como.\nNão prometa resultado e não troque orientação de nutricionista ou médico.\nSe eu pedir uma dieta muito restritiva, avise do risco.',
};
const SEGUNDA = { faz: 'Conta minhas calorias, curto e direto.', instrucoes: 'Seja breve.\n- me avise às 22h' };
const TEXTO = 'Conta calorias do meu dia e me ajuda a botar o shape';
function iaFalsa(...fila) {
  const pedidos = [];
  return { pedidos, rotas: (ctx) => ctx.route('**/api/agentes/melhorar', async (r) => {
    pedidos.push({ csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().postDataJSON() });
    const item = fila.length > 1 ? fila.shift() : fila[0] ?? { json: SUGESTAO };
    if (item.segura) await item.segura;
    await r.fulfill({ status: item.status ?? 200, json: item.json ?? SUGESTAO }).catch(() => {}); // cancelado: a rota já caiu
  }) };
}
const valores = (p) => p.locator('[data-af=faz], [data-af=instrucoes]').evaluateAll((l) => l.map((e) => e.value));
async function preencher(p) {
  await p.locator('[data-af=nome]').fill('Nutricionista');
  await p.locator('[data-af=faz]').fill(TEXTO);
  await p.locator('[data-af=instrucoes]').fill('');
}
const botaoIa = (p) => p.getByRole('button', { name: 'Melhorar com IA' });

const janelaIa = (p) => p.locator('#dlg-melhorar');
const pronta = (p) => janelaIa(p).getByRole('heading', { name: 'É isso que você quer?' }).waitFor();

test('Melhorar: usar a sugestão troca os dois textos e habilita o Salvar; Desfazer devolve o que havia, sem apagar o que veio depois', { skip: !CHROME, timeout: 60000 }, async t => {
  const ia = iaFalsa();
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas', rotas: ia.rotas });
  await preencher(p);
  await p.locator('[data-af=instrucoes]').fill('  seja direto\n');
  await botaoIa(p).click(); await pronta(p);
  assert.deepEqual(await valores(p), [TEXTO, '  seja direto\n'], 'a sugestão não mexe no texto');
  assert.equal(await p.locator('[data-ai=sug-instrucoes]').textContent(), SUGESTAO.instrucoes);
  assert.ok(ia.pedidos[0].csrf);
  assert.deepEqual(ia.pedidos[0].corpo, { nome: 'Nutricionista', faz: TEXTO, instrucoes: '  seja direto\n' });
  await p.getByRole('button', { name: 'Usar este texto' }).click();
  assert.deepEqual(await valores(p), [SUGESTAO.faz, SUGESTAO.instrucoes]);
  assert.equal(await p.locator('dialog[open]').count(), 0);
  const desfazer = p.locator('.toast').getByRole('button', { name: 'Desfazer' });
  await desfazer.click();
  assert.deepEqual(await valores(p), [TEXTO, '  seja direto\n']);
  await botaoIa(p).click(); await pronta(p);
  await p.getByRole('button', { name: 'Usar este texto' }).click();
  await p.locator('[data-af=faz]').fill('Outra coisa');
  await desfazer.click(); await aviso(p, 'O texto já mudou depois da troca.');
  assert.deepEqual(await valores(p), ['Outra coisa', SUGESTAO.instrucoes]);
  await p.locator('#salvar').click(); await aviso(p, 'Salvo');
  assert.deepEqual(partes(posts), [{ nome: 'Nutricionista', faz: 'Outra coisa', instrucoes: SUGESTAO.instrucoes }]);
});

test('Melhorar: descartar fecha, não mexe no texto e o foco volta ao botão; texto do modelo nunca vira HTML', { skip: !CHROME, timeout: 60000 }, async t => {
  const ia = iaFalsa({ json: { faz: '<img src=x onerror=alert(1)>', instrucoes: '<b>oi</b>' } });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: ia.rotas });
  await preencher(p);
  await botaoIa(p).click(); await pronta(p);
  assert.equal(await janelaIa(p).locator('img, b').count(), 0);
  await p.getByRole('button', { name: 'Descartar' }).click();
  assert.equal(await p.locator('dialog[open]').count(), 0);
  assert.deepEqual(await valores(p), [TEXTO, '']);
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'melhorar');
});

test('Melhorar: Gerar outra manda a sugestão anterior e o ajuste, pelo botão e pelo Enter', { skip: !CHROME, timeout: 60000 }, async t => {
  const ia = iaFalsa({ json: SUGESTAO }, { json: SEGUNDA }, { json: SUGESTAO });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: ia.rotas });
  await preencher(p);
  await botaoIa(p).click(); await pronta(p);
  const ajuste = p.getByLabel('O que mudar?');
  await ajuste.fill('Mais curto, e me avise às 22h');
  await p.getByRole('button', { name: 'Gerar outra' }).click();
  await p.locator('[data-ai=sug-faz]', { hasText: SEGUNDA.faz }).waitFor();
  assert.deepEqual(ia.pedidos[1].corpo, { nome: 'Nutricionista', faz: TEXTO, instrucoes: '', ajuste: 'Mais curto, e me avise às 22h', anterior: SUGESTAO });
  await ajuste.press('Enter');
  await p.locator('[data-ai=sug-faz]', { hasText: SUGESTAO.faz }).waitFor();
  assert.deepEqual(ia.pedidos[2].corpo, { nome: 'Nutricionista', faz: TEXTO, instrucoes: '', anterior: SEGUNDA });
  assert.deepEqual(await valores(p), [TEXTO, '']);
});

test('Melhorar: sem nada escrito, diz o que escrever e leva o foco a "O que faz", sem chamar a IA', { skip: !CHROME, timeout: 60000 }, async t => {
  const ia = iaFalsa();
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: ia.rotas });
  for (const c of ['faz', 'instrucoes']) await p.locator(`[data-af=${c}]`).fill('');
  await botaoIa(p).click();
  await aviso(p, 'Escreva primeiro o que ele vai fazer, do seu jeito.');
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.af), 'faz');
  assert.equal(await p.locator('dialog[open]').count(), 0);
  assert.equal(ia.pedidos.length, 0);
});

test('Melhorar: o erro mostra a frase do servidor, mantém o texto e a sugestão que já havia, e deixa tentar de novo', { skip: !CHROME, timeout: 60000 }, async t => {
  const ia = iaFalsa({ status: 502, json: { erro: 'O modelo não respondeu. Tente de novo.' } }, { json: SUGESTAO }, { status: 503, json: { erro: 'A IA está ocupada.' } });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: ia.rotas });
  await preencher(p);
  await botaoIa(p).click();
  await janelaIa(p).getByRole('alert').getByText('O modelo não respondeu. Tente de novo.').waitFor();
  assert.deepEqual(await valores(p), [TEXTO, '']);
  await p.getByRole('button', { name: 'Tentar de novo' }).click(); await pronta(p);
  await p.getByRole('button', { name: 'Gerar outra' }).click();
  await janelaIa(p).getByRole('alert').getByText('A IA está ocupada.').waitFor();
  assert.equal(await p.locator('[data-ai=sug-faz]').textContent(), SUGESTAO.faz);
  assert.equal(await p.getByRole('button', { name: 'Usar este texto' }).isVisible(), true);
});

test('Melhorar: cancelar e Esc no meio descartam a resposta atrasada', { skip: !CHROME, timeout: 60000 }, async t => {
  const a = segurar(), c = segurar();
  const ia = iaFalsa({ segura: a.segura }, { segura: c.segura });
  const { p } = await subir(t, { caminho: '/agente?id=financas', rotas: ia.rotas });
  await preencher(p);
  const nada = async () => { await p.waitForTimeout(200); assert.equal(await p.locator('dialog[open]').count(), 0); assert.deepEqual(await valores(p), [TEXTO, '']); };
  await botaoIa(p).click();
  await janelaIa(p).getByText('Reescrevendo o seu texto.', { exact: true }).waitFor();
  await p.getByRole('button', { name: 'Cancelar' }).and(p.locator('[data-ai=cancelar]')).click();
  a.soltar(); await nada();
  await botaoIa(p).click(); await p.keyboard.press('Escape');
  c.soltar(); await nada();
});

test('Melhorar a 390: espera e sugestão sem rolagem lateral, com alvos de 44px e o texto longo rolando na caixa', { skip: !CHROME, timeout: 60000 }, async t => {
  const { segura, soltar } = segurar();
  const ia = iaFalsa({ segura, json: { faz: 'a'.repeat(160), instrucoes: `${'palavralonga'.repeat(30)}\n${'- item da lista\n'.repeat(60)}` } });
  const { p } = await subir(t, { caminho: '/agente?id=financas', largura: 390, altura: 844, rotas: ia.rotas });
  await preencher(p);
  const alto = async (l) => (await l.boundingBox()).height;
  await botaoIa(p).click();
  assert.equal(await vaza(p), false, 'espera');
  soltar(); await pronta(p);
  assert.equal(await vaza(p), false, 'sugestão');
  for (const nome of ['Usar este texto', 'Gerar outra', 'Descartar']) assert.ok(await alto(p.getByRole('button', { name: nome })) >= 44, nome);
  const longo = await p.locator('[data-ai=sug-instrucoes]').evaluate((e) => ({ h: e.clientHeight, sh: e.scrollHeight, sw: e.scrollWidth, w: e.clientWidth, tab: e.tabIndex }));
  assert.ok(longo.h <= 360 && longo.sh > longo.h && longo.sw <= longo.w && longo.tab === 0, JSON.stringify(longo));
});

// "Age sozinho" com o servidor de verdade: a senha de quem pede liga, a errada não, e o limite de tentativas aparece na pergunta.
test('Configurar: Age sozinho nasce desligado, só liga com a senha e desliga na hora; a tela de criar não oferece', { skip: !CHROME, timeout: 60000 }, async t => {
  const pedidos = [], rotas = async (ctx) => { await ctx.route('**/api/agentes/autonomia', (r) => { pedidos.push(r.request().postDataJSON()); r.continue(); }); };
  const { p, posts } = await subir(t, { caminho: '/agente?id=financas', largura: 1440, altura: 1000, rotas });
  const chave = p.locator('[data-sozinho]'), dlg = p.locator('#dlg-certeza'), senha = p.locator('#cf-senha'), na = (v) => p.waitForFunction((x) => document.querySelector('[data-sozinho]')?.getAttribute('aria-checked') === x, v);
  await chave.waitFor(); await na('false');
  await chave.click(); await dlg.locator('[data-nao]').click();
  await chave.click(); await p.keyboard.press('Escape'); await na('false');
  await chave.click(); await dlg.locator('[data-sim]').click();
  assert.equal(await dlg.isVisible(), true, 'sem senha não envia'); assert.deepEqual(pedidos, []);
  await senha.fill('errada'); await dlg.locator('[data-sim]').click();
  await dlg.getByText('Senha errada.').waitFor(); await na('false');
  await senha.fill('senha-da-ana-123'); await p.keyboard.press('Enter'); await na('true');
  assert.equal(await dlg.isVisible(), false);
  await p.locator('#sb .sb-so').waitFor();
  await p.reload(); await na('true');
  await chave.click(); await na('false');
  assert.equal(await dlg.isVisible(), false, 'desligar não pergunta nem pede senha');
  await p.locator('#sb .sb-so').waitFor({ state: 'detached' });
  assert.deepEqual(pedidos, [{ id: 'financas', autonomia: 'sozinho', senha: 'errada' }, { id: 'financas', autonomia: 'sozinho', senha: 'senha-da-ana-123' }, { id: 'financas', autonomia: 'pergunta' }]);
  assert.deepEqual(partes(posts), []);
  await chave.click();
  for (let i = 0; i < 5; i++) { await senha.fill('errada'); await dlg.locator('[data-sim]').click(); await p.waitForFunction((n) => document.querySelector('#dlg-certeza [data-sim]')?.disabled === false && n, true); }
  await senha.fill('senha-da-ana-123'); await dlg.locator('[data-sim]').click();
  await dlg.getByText('Muitas tentativas. Aguarde um minuto e tente de novo.').waitFor(); await na('false');
  const novo = await subir(t, { caminho: '/agentes/novo' });
  await novo.p.locator('main button').first().waitFor();
  assert.equal(await novo.p.locator('[data-sozinho]').count(), 0);
  assert.doesNotMatch(await novo.p.locator('main').textContent(), /Age sozinho/);
});
