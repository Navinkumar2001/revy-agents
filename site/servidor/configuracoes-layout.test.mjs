// Configurações no servidor de verdade (HTML, CSS, trilho e menu), com as rotas de cada passo trocadas por stubs no
// navegador: o assistente percorre Claude, DeepSeek, Composio, GitHub, Telegram e WhatsApp e termina no Resumo.
// FOTOS=<pasta> guarda os prints de cada tela em claro e escuro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
let navegador;
test.after(async () => { await navegador?.close(); });

// O estado que as rotas falsas devolvem; cada teste mexe nele conforme o passo avança.
function estadoInicial() {
  return {
    cfg: { claude: { disponivel: true, logado: true, dica: null, contas: [{ nome: 'pessoal', estado: 'logado', uso: 0.37 }] }, deepseek: { via: null }, composio: { ligada: false }, github: { gh: true, logado: false, conta: null, agentes: { ligado: false, conta: null } }, desktop: false, sessao: 'abc123', csrf: 'csrf-falso' },
    tg: { revy: true, configurado: false, bot: null, conectado: false, falta: null, sugestao: { nome: 'Revy', usuario: 'revy_ab12_bot' }, csrf: 'csrf-falso' },
    zap: { disponivel: true, situacao: 'desconectada', agentes: [], mensagens: 0 },
    pedidos: [],
  };
}

// `app`: a página dentro do app de desktop (a ponte revyApp do preload, falsa, conta os cliques em p.estado via window.__dev).
async function subir(t, { largura = 1440, altura = 900, tema = 'light', dono = true, estado = estadoInicial(), hash = '', app = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'config-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, nome: 'Bruno Lima' } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarApps: async () => { throw new Error('sem rede'); }, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), env: {} });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0], [nome, valor] = cookie.split('=');
  if (!dono) await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: {} }));
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce' });
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (tema === 'light') await ctx.addInitScript(() => { try { localStorage.setItem('revy-tema', 'light'); } catch {} });
  else await ctx.addInitScript(() => { try { localStorage.setItem('revy-tema', 'dark'); } catch {} });
  if (app) await ctx.addInitScript(() => { window.__dev = 0; window.revyApp = { prepararDesenvolvedor: async () => { window.__dev++; return true; } }; });
  const json = (route, corpo, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
  const corpoDe = (route) => { try { return JSON.parse(route.request().postData() || '{}'); } catch { return {}; } };
  const e = estado;
  await ctx.route(/\/api\/configuracoes(\?|$)/, (r) => json(r, e.cfg));
  await ctx.route('**/api/perfil', (r) => json(r, { nome: 'Bruno Lima', papel: 'dono', csrf: 'csrf-falso' }));
  await ctx.route('**/api/estado', (r) => json(r, { conexoes: e.apps ?? [], composioLigada: e.cfg.composio.ligada }));
  await ctx.route('**/api/agentes/telegram?id=revy', (r) => (e.tg409 ? json(r, { erro: 'O Telegram está desligado.' }, 409) : json(r, e.tg)));
  await ctx.route('**/api/whatsapp-pessoal', (r) => json(r, e.zap));
  await ctx.route('**/api/claude-contas/adicionar', (r) => { e.pedidos.push(['adicionar', corpoDe(r)]); return json(r, { url: 'https://claude.ai/oauth/authorize?code=true' }); });
  // O login que termina sozinho (no PC): com e.claudeSozinho a espera devolve o fim e a conta logada; sem, vence o tempo.
  await ctx.route('**/api/claude-contas/esperar', async (r) => {
    const c = corpoDe(r); (e.esperas ??= []).push(c.nome);
    await new Promise(ok => setTimeout(ok, 300));
    if (!e.claudeSozinho) return json(r, { fim: false });
    e.cfg.claude.contas = [...e.cfg.claude.contas.filter(x => x.nome !== c.nome), { nome: c.nome, estado: 'logado', uso: 0 }]; e.cfg.claude.logado = true;
    return json(r, { fim: true, estado: { estado: 'logado' } });
  });
  await ctx.route('**/api/claude-contas/codigo', (r) => { const c = corpoDe(r); e.pedidos.push(['codigo', c]); e.cfg.claude.contas = [...e.cfg.claude.contas.filter(x => x.nome !== c.nome), { nome: c.nome, estado: 'logado', uso: 0 }]; return json(r, { estado: { estado: 'logado' } }); });
  await ctx.route('**/api/configuracoes/chave', (r) => { const c = corpoDe(r); e.pedidos.push(['chave', c]); if (c.chave === 'ruim-12345678') return json(r, { erro: 'O DeepSeek recusou a chave. Copie de novo e cole aqui.' }, 400); e.cfg.deepseek.via = c.provedor; return json(r, { ok: true, commit: 'ok' }); });
  await ctx.route('**/api/composio/ligar', (r) => { const c = corpoDe(r); e.pedidos.push(['composio', c]); e.cfg.composio.ligada = true; return json(r, { ok: true }); });
  await ctx.route('**/api/configuracoes/github/entrar', (r) => { e.pedidos.push(['github', corpoDe(r)]); return json(r, { codigo: 'WDJB-MJHT', url: 'https://github.com/login/device' }); });
  await ctx.route('**/api/configuracoes/github/esperar', async (r) => { await new Promise(ok => setTimeout(ok, 300)); if (!e.githubPronto) return json(r, { estado: 'esperando' }); e.cfg.github = { ...e.cfg.github, logado: true, conta: 'bruno-dev' }; return json(r, { estado: 'pronto', conta: 'bruno-dev' }); });
  // A conta GitHub dos agentes, pelo mesmo diálogo de Conexões: o login abre numa aba; ao voltar, a lista é relida.
  await ctx.route('**/api/fontes/entrar', (r) => { e.pedidos.push(['fontes', corpoDe(r)]); return json(r, { url: 'https://composio.example/login' }); });
  await ctx.route('**/api/composio/atualizar', (r) => { const c = corpoDe(r); e.pedidos.push(['atualizar', c]); if (c.toolkit === 'github') e.cfg.github.agentes = { ligado: true, conta: '@bruno-dev' }; return json(r, { contas: [] }); });
  await ctx.route('**/api/agentes/telegram/conectar', (r) => { const c = corpoDe(r); e.pedidos.push(['telegram', c]); e.tg = { ...e.tg, configurado: true, conectado: true, falta: 'pessoa', bot: { usuario: 'revy_bruno_ab12_bot' }, sugestao: null }; return json(r, { telegram: { usuario: 'revy_bruno_ab12_bot' }, falta: 'pessoa' }); });
  await ctx.route('**/api/agentes/telegram/parear', (r) => json(r, { link: 'https://t.me/revy_bruno_ab12_bot?start=c0d1g0', validadeMs: 600000 }));
  await ctx.route('**/api/agentes/telegram/parear/esperar', async (r) => { await new Promise(ok => setTimeout(ok, 300)); if (!e.tgPronto) return json(r, { estado: 'esperando' }); e.tg = { ...e.tg, falta: null }; return json(r, { estado: 'pronto' }); });
  const p = await ctx.newPage(); p.erros = [];
  p.on('pageerror', x => p.erros.push(x.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && p.erros.push(m.text()));
  // Os logins abrem outra aba: o teste só fecha.
  ctx.on('page', (nova) => { if (nova !== p) nova.close().catch(() => {}); });
  await p.goto(url + '/configuracoes' + hash);
  p.estado = e; p.url = url;
  return p;
}

const foto = async (p, nome) => { if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, nome + '.png'), fullPage: false }); };
const titulo = (p) => p.locator('#passo h2').first().innerText();
const placar = (p) => p.locator('.cx-conta').innerText();

test('sem hash abre no primeiro obrigatório que falta; placar e opcionais contam', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.locator('#passo h2').waitFor();
  assert.match(await titulo(p), /^OpenCode/);
  assert.equal(await placar(p), '1 de 4 prontos');
  assert.equal(await p.locator('.cx-passos [aria-current=step]').innerText(), 'OpenCode');
  assert.deepEqual(p.erros, []);
});

test('Claude: a conta com o uso, e uma segunda conta pelo login e pelo código', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#claude' });
  await p.locator('.cx-conta-li').first().waitFor();
  assert.match(await p.locator('.cx-conta-li').first().innerText(), /pessoal[\s\S]*37% usado nas 5 horas/);
  assert.equal(await p.locator('.cx-conta-li .cx-barra i').first().evaluate(i => getComputedStyle(i).width !== '0px'), true, 'a barra tem largura');
  await foto(p, 'claude');
  await p.getByRole('button', { name: '+ Adicionar outra conta do Claude' }).click();
  await p.locator('#nome-nova').fill('Trabalho');
  await p.getByRole('button', { name: 'Abrir o login do Claude' }).click();
  await p.locator('#codigo-nova').waitFor();
  assert.deepEqual(p.estado.pedidos.at(-1), ['adicionar', { nome: 'trabalho' }]);
  await foto(p, 'claude-codigo');
  await p.locator('#codigo-nova').fill('codigo-do-claude');
  await p.getByRole('button', { name: 'Confirmar' }).click();
  await p.locator('.cx-conta-li', { hasText: 'trabalho' }).waitFor();
  assert.deepEqual(p.estado.pedidos.at(-1), ['codigo', { nome: 'trabalho', codigo: 'codigo-do-claude' }]);
  assert.equal(await p.locator('.cx-conta-li').count(), 2);
  assert.deepEqual(p.erros, []);
});

test('Claude no PC: o login termina sozinho, sem código; a tela segue e diz que conectou', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.cfg.claude.contas = [{ nome: 'pessoal', estado: 'expirou', uso: null }]; e.cfg.claude.logado = false;
  const p = await subir(t, { hash: '#claude', estado: e });
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await p.locator('#codigo-conta').waitFor();
  // O código é a reserva: o texto não promete um código e a tela mostra que está esperando.
  assert.match(await p.locator('.cx-conta-login').innerText(), /Se entrou direto, é só esperar[\s\S]*Esperando o login do Claude[\s\S]*Se o navegador mostrar um código, cole aqui/);
  await foto(p, 'claude-esperando');
  for (let i = 0; i < 60 && !p.estado.esperas?.includes('pessoal'); i++) await p.waitForTimeout(50);
  assert.ok(p.estado.esperas?.includes('pessoal'), 'a tela pediu a espera');
  p.estado.claudeSozinho = true;
  await p.getByText('Claude conectado.').waitFor();
  assert.equal(await p.locator('#codigo-conta').count(), 0, 'o campo do código some');
  assert.match(await p.locator('.cx-conta-li').first().innerText(), /pessoal/);
  assert.equal(await p.locator('.cx-conta-li .ponto.ok').count(), 1);
  assert.equal(p.estado.pedidos.some(([q]) => q === 'codigo'), false, 'nenhum código foi enviado');
  assert.equal(await placar(p), '1 de 4 prontos');
  await foto(p, 'claude-conectado');
  assert.deepEqual(p.erros, []);
});

test('Claude na VPS: com a espera vencendo, o código colado continua funcionando', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.cfg.claude.contas = [{ nome: 'pessoal', estado: 'expirou', uso: null }]; e.cfg.claude.logado = false;
  const p = await subir(t, { hash: '#claude', estado: e });
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await p.locator('#codigo-conta').waitFor();
  await new Promise(ok => setTimeout(ok, 800));
  assert.ok((p.estado.esperas?.length ?? 0) >= 2, 'a espera repete enquanto o login está aberto');
  await p.locator('#codigo-conta').fill('codigo-do-claude');
  await p.getByRole('button', { name: 'Confirmar' }).click();
  await p.locator('.cx-conta-li .ponto.ok').waitFor();
  assert.deepEqual(p.estado.pedidos.at(-1), ['codigo', { nome: 'pessoal', codigo: 'codigo-do-claude' }]);
  // Confirmado o código, a espera para.
  const depois = p.estado.esperas.length;
  await new Promise(ok => setTimeout(ok, 900));
  assert.ok(p.estado.esperas.length <= depois + 1, 'a espera parou');
  assert.deepEqual(p.erros, []);
});

test('DeepSeek: escolhe onde tem, o link certo, chave recusada e depois ligada', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#deepseek' });
  await p.locator('#chave-ds').waitFor();
  assert.equal(await p.locator('#passo a.cx-abrir').getAttribute('href'), 'https://opencode.ai/auth');
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), true, 'Continuar só depois de ligar');
  await foto(p, 'deepseek');
  await p.getByRole('button', { name: 'Chave do DeepSeek' }).click();
  assert.equal(await p.locator('#passo a.cx-abrir').getAttribute('href'), 'https://platform.deepseek.com/api_keys');
  await p.locator('#chave-ds').fill('ruim-12345678');
  await p.getByRole('button', { name: 'Conferir' }).click();
  await p.locator('.cx-erro').waitFor();
  assert.match(await p.locator('.cx-erro').innerText(), /recusou a chave/);
  await p.locator('#chave-ds').fill('sk-boa-1234567890');
  await p.getByRole('button', { name: 'Conferir' }).click();
  await p.getByText('Chave ligada · DeepSeek direto').waitFor();
  assert.deepEqual(p.estado.pedidos.at(-1), ['chave', { provedor: 'deepseek', chave: 'sk-boa-1234567890' }]);
  assert.equal(await placar(p), '2 de 4 prontos');
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), false);
  assert.deepEqual(p.erros, []);
});

test('Composio: liga com o endereço fixo e sugere quatro apps, com o caminho para Conexões', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#composio' });
  await p.locator('#chave-composio').waitFor();
  assert.equal(await p.locator('#passo a.cx-abrir').getAttribute('href'), 'https://dashboard.composio.dev');
  await foto(p, 'composio');
  await p.locator('#chave-composio').fill('ck_chave_de_teste');
  await p.getByRole('button', { name: 'Conferir e ligar' }).click();
  await p.getByText('Composio ligada').waitFor();
  assert.deepEqual(p.estado.pedidos.at(-1), ['composio', { url: 'https://connect.composio.dev/mcp', chave: 'ck_chave_de_teste' }]);
  assert.deepEqual(await p.locator('#passo .app strong').allInnerTexts(), ['Gmail', 'Google Agenda', 'Google Drive', 'Notion']);
  assert.equal(await p.getByRole('link', { name: 'Ver todos em Conexões' }).getAttribute('href'), '/conexoes');
  await foto(p, 'composio-apps');
  await p.getByRole('button', { name: 'Conectar Gmail' }).click();
  assert.equal(await p.locator('#ligar').evaluate(d => d.open), true, 'abre o mesmo diálogo de ligar app da tela Conexões');
  assert.deepEqual(p.erros, []);
});

test('GitHub: o código de aparelho, o link para o GitHub e a espera até autorizar', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#github' });
  await p.getByRole('button', { name: 'Entrar no GitHub' }).click();
  await p.locator('.cx-codigo strong').waitFor();
  assert.equal(await p.locator('.cx-codigo strong').innerText(), 'WDJB-MJHT');
  assert.equal(await p.getByRole('link', { name: /Abrir github.com\/login\/device/ }).getAttribute('href'), 'https://github.com/login/device');
  await p.getByRole('link', { name: /Abrir github.com\/login\/device/ }).click();
  await p.getByText(/Esperando você autorizar/).waitFor();
  await foto(p, 'github');
  p.estado.githubPronto = true;
  await p.locator('#gh-dev').getByText('Conectado · bruno-dev').waitFor();
  // Só o Desenvolvedor: o GitHub ainda não está pronto, e a linha dos agentes diz o que falta.
  assert.equal(await placar(p), '1 de 4 prontos');
  assert.match(await p.locator('#gh-agentes').innerText(), /Ligue a Composio antes/);
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), true);
  assert.deepEqual(p.erros, []);
});

test('GitHub: um passo, dois acessos; pronto só com o Desenvolvedor e os agentes, e o Resumo diz qual falta', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.cfg.composio.ligada = true; e.cfg.github = { gh: true, logado: true, conta: 'bruno-dev', agentes: { ligado: false, conta: null } };
  const p = await subir(t, { hash: '#github', estado: e });
  await p.locator('#gh-agentes').waitFor();
  assert.deepEqual(await p.locator('.cx-gh b').allInnerTexts(), ['Desenvolvedor (código)', 'Agentes (ler e comentar)']);
  assert.match(await p.locator('#gh-dev').innerText(), /Conectado · bruno-dev/);
  assert.match(await p.locator('#gh-agentes').innerText(), /Falta conectar/);
  assert.equal(await p.locator('#gh-dev .ponto').getAttribute('class'), 'ponto ok');
  assert.equal(await p.locator('#gh-agentes .ponto').getAttribute('class'), 'ponto falta');
  assert.equal(await placar(p), '2 de 4 prontos');
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), true);
  await foto(p, 'github-falta-agentes');
  // O Resumo diz qual acesso falta.
  await p.evaluate(() => { location.hash = '#resumo'; });
  await p.locator('#l-github').waitFor();
  assert.match(await p.locator('#l-github').innerText(), /Falta o acesso dos agentes/);
  assert.equal(await p.locator('#l-github .acao').innerText(), 'Configurar');
  await p.locator('#l-github .acao').click();
  // Conectar os agentes abre o mesmo diálogo de Conexões, no GitHub da Composio.
  await p.getByRole('button', { name: 'Conectar o GitHub dos agentes' }).click();
  assert.equal(await p.locator('#ligar').evaluate(d => d.open), true);
  await p.getByText('Entre no GitHub na aba que abriu').waitFor();
  assert.deepEqual(p.estado.pedidos.find(([k]) => k === 'fontes'), ['fontes', { id: 'github', catalogo: true }]);
  await p.evaluate(() => dispatchEvent(new Event('focus')));
  await p.locator('#gh-agentes').getByText('Conectado · @bruno-dev').waitFor();
  assert.deepEqual(p.estado.pedidos.find(([k]) => k === 'atualizar'), ['atualizar', { toolkit: 'github' }]);
  assert.equal(await placar(p), '3 de 4 prontos');
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), false);
  assert.equal(await p.locator('.cx-passos [aria-current=step] .ponto').getAttribute('class'), 'ponto ok');
  await p.locator('#fechar-ligar').click();
  await foto(p, 'github-pronto');
  await p.evaluate(() => { location.hash = '#resumo'; });
  await p.locator('#l-github').waitFor();
  assert.match(await p.locator('#l-github').innerText(), /Conectado · bruno-dev/);
  assert.equal(await p.locator('#l-github .acao').innerText(), 'Mudar');
  assert.deepEqual(p.erros, []);
});

test('GitHub: só os agentes conectados (pela Composio), falta o Desenvolvedor', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.cfg.composio.ligada = true; e.cfg.github.agentes = { ligado: true, conta: '@bruno-dev' };
  const p = await subir(t, { hash: '#github', estado: e });
  await p.locator('#gh-agentes').getByText('Conectado · @bruno-dev').waitFor();
  assert.match(await p.locator('#gh-dev').innerText(), /Falta entrar/);
  await p.locator('#gh-dev').getByRole('button', { name: 'Entrar no GitHub' }).waitFor();
  assert.equal(await placar(p), '2 de 4 prontos');
  await p.evaluate(() => { location.hash = '#resumo'; });
  assert.match(await p.locator('#l-github').innerText(), /Falta o acesso do Desenvolvedor/);
  assert.deepEqual(p.erros, []);
});

test('GitHub sem o gh aqui: o Desenvolvedor é pelo terminal e não conta; os agentes bastam', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.cfg.github = { gh: false, logado: false, conta: null, agentes: { ligado: false, conta: null } };
  const p = await subir(t, { hash: '#github', estado: e });
  await p.locator('#gh-dev').getByText(/pelo terminal/).waitFor();
  assert.equal(await placar(p), '1 de 4 prontos');
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), true);
  e.cfg.composio.ligada = true; e.cfg.github.agentes = { ligado: true, conta: '@bruno-dev' };
  await p.reload();
  await p.locator('#gh-agentes').getByText('Conectado · @bruno-dev').waitFor();
  assert.equal(await placar(p), '3 de 4 prontos');
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), false);
});

test('GitHub dentro do app de desktop: sem o gh, o botão abre o Preparar o Desenvolvedor; com ele, o navegador dos testes', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.cfg.github = { gh: false, logado: false, conta: null, agentes: { ligado: false, conta: null } }; e.cfg.desktop = true;
  const p = await subir(t, { hash: '#github', estado: e, app: true });
  await p.getByText(/Falta o GitHub CLI neste computador. O app baixa/).waitFor();
  await foto(p, 'github-app-sem-gh');
  await p.getByRole('button', { name: 'Preparar o Desenvolvedor' }).click();
  assert.equal(await p.evaluate(() => window.__dev), 1);
  const e2 = estadoInicial(); e2.cfg.desktop = true;
  const p2 = await subir(t, { hash: '#github', estado: e2, app: true });
  await p2.getByText(/navegador que o Desenvolvedor usa para testar as telas/).waitFor();
  await foto(p2, 'github-app');
  // No navegador comum (sem a ponte do app) nada disso aparece, mesmo com desktop no estado.
  const p3 = await subir(t, { hash: '#github', estado: estadoInicial() });
  await p3.getByRole('button', { name: 'Entrar no GitHub' }).waitFor();
  assert.equal(await p3.getByRole('button', { name: 'Preparar o Desenvolvedor' }).count(), 0);
  assert.deepEqual([...p.erros, ...p2.erros, ...p3.erros], []);
});

test('Telegram: o mesmo painel do Configurar dos agentes, já no BotFather (nome e @ com o dono), o token, o pareamento e o bot pareado', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#telegram' });
  const tg = p.locator('#passo #telegram.canal');
  await tg.locator('.cn-copias').waitFor();
  assert.equal(await tg.getByRole('link', { name: /Abra o BotFather/ }).getAttribute('href'), 'https://t.me/BotFather');
  assert.match(await tg.locator('.cn-passos > li').first().textContent(), /\/newbot/);
  assert.deepEqual(await tg.locator('.cn-copias code').allInnerTexts(), ['Revy do Bruno', 'revy_bruno_ab12_bot']);
  // Sem bot, o passo é o próprio pedido: não há "Cancelar" que volte para um painel vazio.
  assert.equal(await tg.getByRole('button', { name: 'Cancelar' }).count(), 0);
  await foto(p, 'telegram');
  await tg.getByLabel('Token que o BotFather mandou').fill('123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw');
  await tg.getByLabel('Token que o BotFather mandou').press('Enter');
  await tg.getByRole('heading', { name: 'Agora diga quem é você' }).waitFor();
  assert.deepEqual(p.estado.pedidos.at(-1), ['telegram', { id: 'revy', token: '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw' }]);
  assert.equal(await tg.getByRole('link', { name: 'Abrir no Telegram' }).getAttribute('href'), 'https://t.me/revy_bruno_ab12_bot?start=c0d1g0');
  p.estado.tgPronto = true;
  await tg.getByRole('heading', { name: '@revy_bruno_ab12_bot' }).waitFor();
  assert.equal(await p.getByRole('button', { name: 'Continuar' }).isDisabled(), false);
  assert.deepEqual(p.erros, []);
});

test('Telegram desligado nesta instalação (409): o passo diz isso, sem painel', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.tg409 = true;
  const p = await subir(t, { hash: '#telegram', estado: e });
  await p.getByText('O Telegram não está ligado neste painel.').waitFor();
  assert.equal(await p.locator('#passo #telegram').count(), 0);
  assert.deepEqual(p.erros.filter((x) => !/409/.test(x)), []);
});

test('Telegram: colar o token inteiro conecta sozinho', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#telegram' });
  const campo = p.locator('#passo #tg-token');
  await campo.waitFor();
  await campo.focus();
  await p.evaluate(() => { const i = document.getElementById('tg-token'); const d = new DataTransfer(); d.setData('text/plain', '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'); i.value = d.getData('text/plain'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); });
  await p.locator('#passo').getByRole('heading', { name: 'Agora diga quem é você' }).waitFor();
  assert.deepEqual(p.estado.pedidos.at(-1), ['telegram', { id: 'revy', token: '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw' }]);
});

test('WhatsApp: o mesmo cartão da tela Conexões dentro do passo', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#whatsapp' });
  await p.locator('#passo .wpp').waitFor();
  assert.equal(await p.locator('#passo .wpp-secao > h2').isVisible(), false, 'sem o título repetido');
  await p.locator('#passo').getByRole('button', { name: 'Conectar' }).click();
  await p.getByText(/Entendi, mostrar o código/).waitFor();
  await foto(p, 'whatsapp');
});

test('Resumo: Concluir leva à lista com Mudar e Configurar; #resumo abre direto', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '#fim' });
  await p.getByRole('button', { name: 'Concluir' }).click();
  await p.locator('#linhas li').first().waitFor();
  assert.equal(await p.locator('#wiz').isVisible(), false);
  assert.equal(await p.locator('#l-claude .acao').innerText(), 'Mudar');
  assert.equal(await p.locator('#l-deepseek .acao').innerText(), 'Configurar');
  assert.match(await p.locator('#l-claude').innerText(), /1 conta/);
  assert.match(await p.locator('#l-deepseek').innerText(), /^OpenCode/);
  const caixas = await p.locator('#linhas > li[id]').evaluateAll((ls) => ls.map((l) => { const r = l.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
  assert.equal(caixas.length, 6); assert.equal(new Set(caixas).size, 1, `todos do mesmo tamanho: ${caixas}`);
  assert.equal(await p.locator('#linhas .marca-logo path').count() >= 6, true, 'cada um com o logo');
  await foto(p, 'resumo');
  await p.locator('#l-deepseek .acao').click();
  assert.match(await titulo(p), /^OpenCode/);
});

test('?passo= abre direto no passo (o link do sino e do chat)', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { hash: '?passo=github' });
  await p.getByRole('button', { name: 'Entrar no GitHub' }).waitFor();
  assert.match(await titulo(p), /^GitHub/);
  assert.equal(new URL(p.page?.url?.() ?? await p.evaluate(() => location.href)).search, '');
});

test('tudo pronto: abre no Resumo', { skip: !CHROME, timeout: 60000 }, async t => {
  const e = estadoInicial(); e.cfg.deepseek.via = 'opencode-go'; e.cfg.composio.ligada = true; e.cfg.github = { gh: true, logado: true, conta: 'bruno-dev', agentes: { ligado: true, conta: '@bruno-dev' } };
  const p = await subir(t, { estado: e });
  await p.locator('#linhas li').first().waitFor();
  assert.equal(await placar(p), '4 de 4 prontos');
});

test('menu da pessoa: Configurações no grupo Avançado, marcado nesta página', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.locator('#eu-botao').click();
  const item = p.locator('#eu-menu a[data-s="configuracoes"]');
  await item.waitFor();
  assert.equal(await item.getAttribute('aria-current'), 'page');
  assert.equal(await item.getAttribute('href'), '/configuracoes');
  await foto(p, 'menu');
});

test('quem não é dono não abre a página', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { dono: false });
  assert.match(await p.locator('body').innerText(), /Só o dono vê as configurações/);
});

test('celular 390: os passos viram pílulas, tudo cabe na largura, claro e escuro', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const tema of ['light', 'dark']) {
    const p = await subir(t, { largura: 390, altura: 844, tema, hash: '#telegram' });
    await p.locator('#passo .cn-copias').waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'sem rolagem de lado');
    await foto(p, `telegram-390-${tema}`);
  }
});

// Só com FOTOS: cada tela em 1440 e 390, claro e escuro, para a revisão.
test('prints de cada passo', { skip: !CHROME || !process.env.FOTOS, timeout: 240000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) for (const tema of ['light', 'dark']) {
    const sufixo = `${largura}-${tema === 'light' ? 'claro' : 'escuro'}`;
    const e = estadoInicial(); e.cfg.claude.contas.push({ nome: 'trabalho', estado: 'logado', uso: 0.08 });
    const p = await subir(t, { largura, altura, tema, estado: e, hash: '#claude' });
    await p.locator('.cx-conta-li').first().waitFor(); await foto(p, `claude-${sufixo}`);
    await p.locator('.cx-passos [data-i="1"]').click(); await p.locator('#chave-ds').waitFor(); await foto(p, `deepseek-${sufixo}`);
    e.cfg.composio.ligada = true; await p.evaluate(() => { location.hash = '#composio'; location.reload(); });
    await p.locator('#passo .app').first().waitFor(); await foto(p, `composio-apps-${sufixo}`);
    await p.locator('.cx-passos [data-i="3"]').click(); await p.getByRole('button', { name: 'Entrar no GitHub' }).click(); await p.locator('.cx-codigo').waitFor(); await foto(p, `github-${sufixo}`);
    await p.locator('.cx-passos [data-i="4"]').click(); await p.locator('#passo .cn-copias').waitFor(); await foto(p, `telegram-${sufixo}`);
    await p.locator('.cx-passos [data-i="5"]').click(); await p.locator('#passo .wpp').waitFor(); await foto(p, `whatsapp-${sufixo}`);
    await p.evaluate(() => { location.hash = '#resumo'; }); await p.locator('#linhas li').first().waitFor(); await foto(p, `resumo-${sufixo}`);
    if (largura < 700) await p.locator('#sb-abrir').click();
    await p.locator('#eu-botao').click(); await p.locator('#eu-menu a[data-s="configuracoes"]').waitFor(); await foto(p, `menu-${sufixo}`);
  }
});
