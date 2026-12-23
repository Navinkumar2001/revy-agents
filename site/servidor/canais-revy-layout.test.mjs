// Configurar da Revy: a seção Onde falar com, painéis Telegram e WhatsApp. As rotas do contrato (telegram, canal-whatsapp) ficam falsas: o servidor
// de verdade só serve a página e a sessão. Fotos de cada estado em AGENTE_FOTOS=<pasta>. Token, QR e códigos são falsos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
for (const v of ['TS_MCP_URL', 'PLAYWRIGHT_MCP_EXTENSION_TOKEN', 'BRAIN_NAVEGADOR', 'BRAIN_NAVEGADOR_PERFIL']) delete process.env[v];
const FOTOS = process.env.AGENTE_FOTOS;
const TOKEN = '987654321:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const QR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><path fill="#fff" d="M0 0h29v29H0z"/><path d="M4 4h7v7H4zM18 4h7v7h-7zM4 18h7v7H4zM14 14h3v3h-3zM12 22h3v3h-3z"/></svg>';
const BOT = { usuario: 'revy_k3f9_bot', link: 'https://t.me/revy_k3f9_bot' };
const LINK_PAR = 'https://t.me/revy_k3f9_bot?start=abc123';
const ZAP = {
  desligado: { estado: 'desligado', titulo: 'WhatsApp desligado', texto: 'A Revy ainda não responde por lá.' },
  conectado: { estado: 'conectado', titulo: 'WhatsApp conectado', texto: 'A Revy responde por lá.' },
  reconectando: { estado: 'reconectando', titulo: 'Reconectando', texto: 'A conexão caiu e o WhatsApp está tentando voltar. Em geral leva um minuto.' },
  desconectado: { estado: 'desconectado', titulo: 'WhatsApp desconectado', texto: 'O celular do chip saiu da conta. Leia um código novo para voltar.' },
  'fora-do-ar': { estado: 'fora-do-ar', titulo: 'WhatsApp fora do ar', texto: 'Não consegui falar com o WhatsApp agora. Verifique de novo em um minuto.' },
  expirou: { estado: 'expirou', titulo: 'O código expirou', texto: 'Gere outro e leia com o celular do chip.' },
};

// Estado vivo das duas famílias de rota; cada teste parte de um cenário e as rotas lembram o que a pessoa fez.
function canais({ tg = {}, wa = {}, tg409 = false, wa404 = false, andamentos = [], esperasTg = [], ligar = null, conectarTg = null, qrs = [1], esperasZap = [], depoisDeLigar = 'desconectado', retomar = false, sairFalha = false } = {}) {
  const s = {
    tg: { revy: true, configurado: false, bot: null, conectado: null, falta: null, grupo: false, sugestao: { nome: 'Revy', usuario: 'revy_k3f9_bot' }, csrf: 'x', ...tg },
    wa: { ...ZAP.desligado, numero: null, csrf: 'y', ...wa },
  };
  const pedidos = [];
  const anotar = (rota, r) => pedidos.push({ rota, url: r.request().url(), csrf: r.request().headers()['x-painel-csrf'], corpo: r.request().method() === 'POST' ? r.request().postDataJSON?.() ?? null : null });
  let ligou = retomar;
  const filaAnd = [...andamentos], filaTg = [...esperasTg], filaQr = [...qrs], filaZap = [...esperasZap];
  const rotas = async (ctx) => {
    await ctx.route((u) => u.pathname === '/api/agentes/telegram', (r) => { anotar('tg-estado', r); if (tg409) return r.fulfill({ status: 409, json: { erro: 'O Telegram está desligado.' } }); r.fulfill({ json: s.tg }); });
    await ctx.route((u) => u.pathname === '/api/agentes/telegram/qr', (r) => r.fulfill({ contentType: 'image/svg+xml', body: QR }));
    await ctx.route('**/api/agentes/telegram/conectar', (r) => {
      anotar('tg-conectar', r);
      if (conectarTg) return r.fulfill(conectarTg);
      s.tg = { ...s.tg, configurado: true, bot: BOT, conectado: true, falta: 'pessoa', sugestao: null };
      r.fulfill({ json: { telegram: { usuario: BOT.usuario }, falta: 'pessoa' } });
    });
    await ctx.route('**/api/agentes/telegram/desconectar', (r) => { anotar('tg-desconectar', r); s.tg = { ...s.tg, configurado: false, bot: null, conectado: null, falta: null, sugestao: { nome: 'Revy', usuario: 'revy_k3f9_bot' } }; r.fulfill({ json: { telegram: null } }); });
    await ctx.route('**/api/agentes/telegram/parear', (r) => { anotar('tg-parear', r); r.fulfill({ json: { link: LINK_PAR, validadeMs: 300000 } }); });
    await ctx.route((u) => u.pathname === '/api/agentes/telegram/parear/qr', (r) => r.fulfill({ contentType: 'image/svg+xml', body: QR }));
    await ctx.route('**/api/agentes/telegram/parear/esperar', async (r) => {
      anotar('tg-esperar', r);
      const e = filaTg.length ? filaTg.shift() : { estado: 'esperando' };
      if (e.estado === 'esperando') await new Promise((ok) => setTimeout(ok, 400));
      if (e.estado === 'pronto') s.tg = { ...s.tg, falta: null };
      r.fulfill({ json: e });
    });
    await ctx.route((u) => u.pathname === '/api/canal-whatsapp', (r) => { anotar('wa-estado', r); if (wa404) return r.fulfill({ status: 404, json: { erro: 'nada' } }); r.fulfill({ json: s.wa }); });
    await ctx.route((u) => u.pathname === '/api/canal-whatsapp/ligar', (r) => {
      anotar('wa-ligar', r);
      if (ligar) return r.fulfill(ligar);
      s.wa = { ...s.wa, numero: '+5551999990000' }; ligou = true;
      r.fulfill({ json: { estado: 'ligando', etapa: 'instalando', texto: 'Instalando o WhatsApp. Pode levar alguns minutos.' } });
    });
    await ctx.route((u) => u.pathname === '/api/canal-whatsapp/andamento', (r) => {
      anotar('wa-andamento', r);
      const a = !ligou ? { estado: 'nada' } : filaAnd.length > 1 ? filaAnd.shift() : (filaAnd[0] ?? { estado: 'nada' });
      if (a.estado === 'pronto') s.wa = { ...ZAP[depoisDeLigar], numero: s.wa.numero, csrf: 'y' };
      r.fulfill({ json: a });
    });
    await ctx.route((u) => u.pathname === '/api/canal-whatsapp/conectar', (r) => { anotar('wa-conectar', r); r.fulfill({ json: { estado: 'qr', versao: filaQr[0] ?? 1, titulo: 'Leia o código', texto: '' } }); });
    await ctx.route((u) => u.pathname === '/api/canal-whatsapp/esperar', async (r) => {
      anotar('wa-esperar', r);
      await new Promise((ok) => setTimeout(ok, 300));
      const e = filaZap.length ? filaZap.shift() : null;
      if (!e) { filaQr.shift(); return r.fulfill({ json: { estado: 'qr', versao: filaQr[0] ?? 99, titulo: 'Leia o código', texto: '' } }); }
      if (e.estado === 'conectado') s.wa = { ...s.wa, ...ZAP.conectado };
      r.fulfill({ json: e });
    });
    await ctx.route((u) => u.pathname === '/api/canal-whatsapp/qr', (r) => r.fulfill({ contentType: 'image/svg+xml', body: QR }));
    await ctx.route((u) => u.pathname === '/api/canal-whatsapp/desconectar', (r) => { anotar('wa-desconectar', r); if (sairFalha) return r.fulfill({ json: ZAP['fora-do-ar'] }); s.wa = { ...s.wa, ...ZAP.desligado }; r.fulfill({ json: { ...ZAP.desligado, texto: 'A Revy não responde mais por lá.' } }); });
  };
  return { s, pedidos, rotas };
}

async function subir(t, { caminho = '/agente?id=revy', largura = 1440, altura = 1000, rotas, escuro = false, agentes = null, modulos = {} } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'canais-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true, ...modulos } }));
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  if (agentes) await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura } });
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise((r) => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (escuro) await ctx.addInitScript(() => { localStorage.setItem('revy-tema', 'dark'); });
  if (rotas) await rotas(ctx);
  const p = await ctx.newPage(); await p.goto(url + caminho);
  return { p };
}
const foto = async (p, nome, { pagina = false } = {}) => {
  if (!FOTOS) return;
  await mkdir(FOTOS, { recursive: true });
  await p.waitForTimeout(200);
  if (pagina) await p.screenshot({ path: join(FOTOS, `${nome}.png`), fullPage: true });
  else await p.locator('#onde-falar').screenshot({ path: join(FOTOS, `${nome}.png`) });
};
const tgP = (p) => p.locator('#telegram'), zapP = (p) => p.locator('#whatsapp');
const semRolagem = async (p, rotulo) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${rotulo}: rolagem horizontal`);

test('a seção é a primeira depois do título e tem os dois painéis, sem jargão', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais();
  const { p } = await subir(t, { rotas: c.rotas });
  await p.locator('#onde-falar').waitFor();
  assert.equal(await p.locator('#t-config + #onde-falar').count(), 1);
  assert.equal(await p.getByRole('heading', { name: 'Onde falar com Revy' }).count(), 1);
  assert.equal(await p.locator('#onde-falar .canal').count(), 2);
  assert.doesNotMatch(await p.locator('#onde-falar').textContent(), /módulo|plugin|gateway|\.env/i);
});

test('Telegram: caminho feliz inteiro (conectar, ligar a conta do dono por QR, conectado) sem token em URL nem na página', { skip: !CHROME, timeout: 90000 }, async (t) => {
  const c = canais({ esperasTg: [{ estado: 'esperando' }, { estado: 'pronto' }] });
  const { p } = await subir(t, { rotas: c.rotas });
  const tg = tgP(p);
  await foto(p, 'tg-1-sem-bot');
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  assert.equal(await tg.locator('.cn-passos > li').count(), 3);
  assert.match(await tg.locator('.cn-passos > li').nth(1).textContent(), /Nome:\s*Revy/);
  assert.match(await tg.locator('.cn-passos > li').nth(1).textContent(), /@ do bot:\s*revy_k3f9_bot/);
  assert.equal(await tg.getByRole('link', { name: /BotFather/ }).getAttribute('href'), 'https://t.me/BotFather');
  assert.equal(await p.evaluate(() => document.activeElement?.closest('#telegram h4') !== null), true, 'o foco foi para o passo novo');
  await tg.getByLabel('Token que o BotFather mandou').fill(TOKEN);
  await foto(p, 'tg-2-passos-botfather');
  await tg.getByRole('button', { name: 'Conectar', exact: true }).click();
  await tg.getByRole('heading', { name: 'Agora diga quem é você' }).waitFor();
  const cn = c.pedidos.find((x) => x.rota === 'tg-conectar');
  assert.deepEqual(cn.corpo, { id: 'revy', token: TOKEN }); assert.ok(cn.csrf);
  assert.ok(c.pedidos.every((x) => !x.url.includes(TOKEN)), 'token em URL');
  assert.equal(await tg.getByRole('link', { name: 'Abrir no Telegram' }).getAttribute('href'), LINK_PAR);
  await p.waitForFunction(() => document.querySelector('#telegram img.canal-qr')?.naturalWidth > 0);
  assert.match(await tg.locator('img.canal-qr').getAttribute('src'), /^\/api\/agentes\/telegram\/parear\/qr\?t=\d+$/);
  assert.equal(await tg.getByText('toque em Começar', { exact: false }).count(), 1);
  assert.equal(c.pedidos.find((x) => x.rota === 'tg-parear').corpo.id, 'revy');
  await foto(p, 'tg-3-parear-qr');
  await tg.locator('.canal-selo', { hasText: 'Conectado' }).waitFor({ timeout: 15000 });
  assert.ok(c.pedidos.filter((x) => x.rota === 'tg-esperar').length >= 2, 'a tela chama esperar de novo enquanto esperando');
  assert.equal(await tg.getByRole('heading', { name: '@revy_k3f9_bot' }).count(), 1);
  assert.equal(await tg.getByRole('button', { name: 'Trocar bot' }).count(), 1);
  assert.equal(await p.evaluate((tk) => document.documentElement.outerHTML.includes(tk) || [...document.querySelectorAll('input')].some((i) => i.value.includes(tk)), TOKEN), false);
  await foto(p, 'tg-4-conectado');
});

test('Telegram: estados (conectado, token recusado, sem conferir, falta a pessoa, grupo) e erros do servidor', { skip: !CHROME, timeout: 150000 }, async (t) => {
  const casos = [
    ['tg-conectado-grupo', { configurado: true, bot: BOT, conectado: true, grupo: true }, 'Conectado'],
    ['tg-recusado', { configurado: true, bot: BOT, conectado: false }, 'Token recusado'],
    ['tg-sem-conferir', { configurado: true, bot: BOT, conectado: null }, 'Ligado, sem conferir'],
    ['tg-falta-pessoa', { configurado: true, bot: BOT, conectado: true, falta: 'pessoa' }, 'Falta ligar você'],
    ['tg-bot-nulo', { configurado: true, bot: null, conectado: null }, 'Ligado, sem conferir'],
  ];
  for (const [nome, tg, selo] of casos) {
    const c = canais({ tg });
    const { p } = await subir(t, { rotas: c.rotas });
    await tgP(p).locator('.canal-selo', { hasText: selo }).waitFor();
    await foto(p, nome);
    if (nome === 'tg-recusado') {
      assert.equal(await tgP(p).getByRole('button', { name: 'Trocar token' }).count(), 1);
      assert.equal(await tgP(p).getByRole('button', { name: 'Trocar bot' }).count(), 0);
    }
    if (nome === 'tg-sem-conferir') assert.equal(await tgP(p).getByRole('button', { name: 'Trocar token' }).count(), 0);
    if (nome === 'tg-falta-pessoa') {
      await tgP(p).getByRole('button', { name: 'Ligar minha conta' }).click();
      await tgP(p).getByRole('link', { name: 'Abrir no Telegram' }).waitFor();
    }
  }
  for (const [status, erro, nome] of [[400, 'Esse token não funcionou. Copie de novo a mensagem do BotFather.', 'tg-erro-token'], [429, 'Muitas tentativas. Espere um minuto.', null]]) {
    const c = canais({ conectarTg: { status, json: { erro } } });
    const { p } = await subir(t, { rotas: c.rotas });
    await tgP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
    await tgP(p).getByLabel('Token que o BotFather mandou').fill('1:ruim');
    await tgP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
    await tgP(p).getByRole('alert').filter({ hasText: erro }).waitFor();
    assert.equal(await tgP(p).getByLabel('Token que o BotFather mandou').inputValue(), '1:ruim');
    assert.equal(await tgP(p).getByRole('button', { name: 'Conectar', exact: true }).isDisabled(), false);
    if (nome) await foto(p, nome);
  }
});

test('Telegram: código que expirou oferece "Gerar outro código"; Agora não volta', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais({ tg: { configurado: true, bot: BOT, conectado: true, falta: 'pessoa' }, esperasTg: [{ estado: 'expirou' }] });
  const { p } = await subir(t, { rotas: c.rotas });
  await tgP(p).getByRole('button', { name: 'Ligar minha conta' }).click();
  await tgP(p).getByRole('heading', { name: 'O código expirou' }).waitFor();
  await foto(p, 'tg-expirou');
  await tgP(p).getByRole('button', { name: 'Gerar outro código' }).click();
  await tgP(p).getByRole('link', { name: 'Abrir no Telegram' }).waitFor();
  assert.equal(c.pedidos.filter((x) => x.rota === 'tg-parear').length, 2);
  await tgP(p).getByRole('button', { name: 'Agora não' }).click();
  await tgP(p).getByRole('button', { name: 'Ligar minha conta' }).waitFor();
});

test('Telegram: Trocar bot e Desconectar com confirmação (diz o que para; com grupo, lembra do grupo)', { skip: !CHROME, timeout: 90000 }, async (t) => {
  const c = canais({ tg: { configurado: true, bot: BOT, conectado: true, grupo: true } });
  const { p } = await subir(t, { rotas: c.rotas });
  await tgP(p).getByRole('button', { name: 'Trocar bot' }).click();
  await tgP(p).getByRole('heading', { name: 'Trocar o bot' }).waitFor();
  assert.match(await tgP(p).textContent(), /coloque o bot novo nele/);
  await foto(p, 'tg-trocar-bot');
  await tgP(p).getByRole('button', { name: 'Cancelar' }).click();
  await tgP(p).getByRole('button', { name: 'Desconectar' }).click();
  const dlg = p.locator('dialog[open]');
  const txt = await dlg.textContent();
  assert.match(txt, /para de responder e de mandar avisos/); assert.match(txt, /grupo/);
  await foto(p, 'tg-desconectar-dialogo', { pagina: true });
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(c.pedidos.some((x) => x.rota === 'tg-desconectar'), false);
  await tgP(p).getByRole('button', { name: 'Desconectar' }).click();
  await p.locator('dialog[open]').getByRole('button', { name: 'Desconectar' }).click();
  await tgP(p).getByRole('button', { name: 'Conectar', exact: true }).waitFor();
  assert.deepEqual(c.pedidos.find((x) => x.rota === 'tg-desconectar').corpo, { id: 'revy' });
});

test('WhatsApp: caminho feliz (número, aviso do chip, andamento, QR que troca, conectado)', { skip: !CHROME, timeout: 120000 }, async (t) => {
  const c = canais({
    andamentos: [{ estado: 'ligando', etapa: 'gravando', texto: 'Guardando o número.' }, { estado: 'ligando', etapa: 'reiniciando', texto: 'Reiniciando a Revy.' }, { estado: 'pronto' }],
    qrs: [1, 2], esperasZap: [{ estado: 'qr', versao: 2, titulo: 'Leia o código', texto: '' }, { estado: 'conectado', titulo: 'WhatsApp conectado', texto: 'A Revy responde por lá.' }],
  });
  const { p } = await subir(t, { rotas: c.rotas });
  const z = zapP(p);
  await foto(p, 'zap-1-desligado');
  await z.getByRole('button', { name: 'Conectar', exact: true }).click();
  const campo = z.getByLabel(/Seu número/);
  await campo.pressSequentially('51999990000');
  assert.equal(await campo.inputValue(), '(51) 99999-0000');
  assert.match(await z.textContent(), /Use um chip só para Revy/); assert.match(await z.textContent(), /Nunca conecte aqui o seu WhatsApp pessoal/);
  assert.equal(await p.evaluate(() => document.activeElement === document.getElementById('zap-numero')), true, 'o foco fica no campo que se digita');
  await foto(p, 'zap-2-numero');
  await z.getByRole('button', { name: 'Continuar' }).click();
  await z.getByRole('heading', { name: 'Deixando o WhatsApp pronto' }).waitFor();
  const lig = c.pedidos.find((x) => x.rota === 'wa-ligar');
  assert.deepEqual(lig.corpo, { numero: '(51) 99999-0000', agente: 'revy' }); assert.ok(lig.csrf);
  assert.equal(await z.locator('[data-vivo][aria-live=polite]').count(), 1);
  assert.equal(await z.locator('.cn-etapas li').count(), 3);
  await foto(p, 'zap-3-andamento');
  await z.locator('img[data-qr]').waitFor({ timeout: 20000 });
  assert.match(await z.locator('img[data-qr]').getAttribute('src'), /^\/api\/canal-whatsapp\/qr\?agente=revy&v=[12]$/); // o falso troca de código em 300 ms
  assert.equal(await z.locator('.cn-passos > li').count(), 3);
  await p.waitForFunction(() => document.querySelector('#whatsapp img[data-qr]')?.naturalWidth > 0);
  await foto(p, 'zap-4-qr');
  await z.locator('.canal-selo', { hasText: 'Conectado' }).waitFor({ timeout: 20000 });
  assert.ok(c.pedidos.some((x) => x.rota === 'wa-esperar'));
  assert.match(await z.textContent(), /\+55 51 99999-0000/);
  assert.equal(await z.getByRole('button', { name: 'Trocar número' }).count(), 1);
  await foto(p, 'zap-5-conectado');
});

test('WhatsApp: o QR troca sozinho de código (versão nova na tela)', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais({ wa: { ...ZAP.desconectado, numero: '+5551999990000' }, qrs: [1, 2], esperasZap: [{ estado: 'qr', versao: 2, titulo: 'Leia o código', texto: '' }] });
  const { p } = await subir(t, { rotas: c.rotas });
  await zapP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
  await p.waitForFunction(() => document.querySelector('#whatsapp img[data-qr]')?.src.endsWith('v=2'), null, { timeout: 15000 });
});

test('WhatsApp: ao voltar com o andamento rodando a tela retoma; a falha mostra o erro e deixa tentar de novo', { skip: !CHROME, timeout: 90000 }, async (t) => {
  const c = canais({ andamentos: [{ estado: 'ligando', etapa: 'instalando', texto: 'Instalando o WhatsApp.' }, { estado: 'falhou', erro: 'A instalação não terminou.' }], wa: { numero: '+5551999990000' }, retomar: true });
  const { p } = await subir(t, { rotas: c.rotas });
  const z = zapP(p);
  await z.getByRole('heading', { name: 'Deixando o WhatsApp pronto' }).waitFor();
  assert.equal(await z.locator('.cn-etapas li.atual').textContent(), 'Preparando o WhatsApp');
  await foto(p, 'zap-retomar');
  await z.getByRole('alert').filter({ hasText: 'A instalação não terminou.' }).waitFor({ timeout: 15000 });
  assert.equal(await z.getByLabel(/Seu número/).inputValue(), '(51) 99999-0000');
  await foto(p, 'zap-falhou');
});

test('WhatsApp: número recusado (400) e muitas tentativas (429) mostram a frase do servidor e guardam o digitado', { skip: !CHROME, timeout: 60000 }, async (t) => {
  for (const [status, erro] of [[400, 'Esse número não parece de WhatsApp. Confira o DDD.'], [429, 'Muitos pedidos. Espere um minuto.']]) {
    const c = canais({ ligar: { status, json: { erro } } });
    const { p } = await subir(t, { rotas: c.rotas });
    await zapP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
    await zapP(p).getByLabel(/Seu número/).fill('(51) 99999-0000');
    await zapP(p).getByRole('button', { name: 'Continuar' }).click();
    await zapP(p).getByRole('alert').filter({ hasText: erro }).waitFor();
    assert.equal(await zapP(p).getByRole('button', { name: 'Continuar' }).isDisabled(), false);
    assert.equal(await zapP(p).getByLabel(/Seu número/).inputValue(), '(51) 99999-0000');
    if (status === 400) await foto(p, 'zap-erro-numero');
  }
});

test('WhatsApp: estados (conectado, reconectando, desconectado, fora do ar, expirou) e Desconectar com confirmação', { skip: !CHROME, timeout: 150000 }, async (t) => {
  for (const est of ['conectado', 'reconectando', 'desconectado', 'fora-do-ar', 'expirou']) {
    const c = canais({ wa: { ...ZAP[est], numero: '+5551999990000' } });
    const { p } = await subir(t, { rotas: c.rotas });
    await zapP(p).getByRole('heading', { level: 4 }).waitFor();
    await foto(p, `zap-estado-${est}`);
    const botoes = await zapP(p).locator('.canal-acoes button').allTextContents();
    if (est === 'conectado') assert.deepEqual(botoes, ['Trocar número', 'Desconectar']);
    if (est === 'desconectado') assert.equal(botoes[0], 'Conectar');
    if (est === 'expirou') assert.equal(botoes[0], 'Gerar outro código');
    if (est === 'fora-do-ar') assert.equal(botoes[0], 'Verificar de novo');
  }
  const c = canais({ wa: { ...ZAP.conectado, numero: '+5551999990000' } });
  const { p } = await subir(t, { rotas: c.rotas });
  await zapP(p).getByRole('button', { name: 'Desconectar' }).click();
  const dlg = p.locator('dialog[open]');
  assert.match(await dlg.textContent(), /para de responder por lá/); assert.match(await dlg.textContent(), /número fica guardado/);
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(c.pedidos.some((x) => x.rota === 'wa-desconectar'), false);
  await zapP(p).getByRole('button', { name: 'Desconectar' }).click();
  await p.locator('dialog[open]').getByRole('button', { name: 'Desconectar' }).click();
  await zapP(p).locator('.canal-selo', { hasText: 'Desligado' }).waitFor();
  await zapP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
  assert.equal(await zapP(p).getByLabel(/Seu número/).inputValue(), '(51) 99999-0000'); // o número ficou guardado
});

test('WhatsApp: se a saída falha, a tela diz que continua ligado e não mostra Desligado', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais({ wa: { ...ZAP.conectado, numero: '+5551999990000' }, sairFalha: true });
  const { p } = await subir(t, { rotas: c.rotas });
  await zapP(p).getByRole('button', { name: 'Desconectar' }).click();
  const dlg = p.locator('dialog[open]');
  await dlg.getByRole('button', { name: 'Desconectar' }).click();
  await dlg.locator('[data-erro]', { hasText: 'O WhatsApp continua ligado.' }).waitFor();
  assert.equal(await dlg.getByRole('button', { name: 'Desconectar' }).isDisabled(), false);
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(await zapP(p).locator('.canal-selo', { hasText: 'Desligado' }).count(), 0);
});

test('#whatsapp e #telegram levam ao painel e põem o foco nele', { skip: !CHROME, timeout: 60000 }, async (t) => {
  for (const alvo of ['whatsapp', 'telegram']) {
    const c = canais();
    const { p } = await subir(t, { caminho: `/agente?id=revy#${alvo}`, rotas: c.rotas, altura: 700 });
    await p.locator(`#${alvo} h4`).waitFor();
    await p.waitForFunction((a) => document.activeElement?.id === a, alvo);
  }
});

test('409 do Telegram esconde o painel e o WhatsApp ocupa a largura; sem os dois, a seção some', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais({ tg409: true });
  const { p } = await subir(t, { rotas: c.rotas });
  await p.locator('#telegram').waitFor({ state: 'hidden' });
  await p.locator('#whatsapp h4').waitFor();
  const caixa = await p.locator('#whatsapp').boundingBox(), sec = await p.locator('#onde-falar').boundingBox();
  assert.ok(caixa.width >= sec.width - 2, `largura ${caixa.width} de ${sec.width}`);
  await foto(p, 'telegram-escondido');
  const nada = canais({ tg409: true, wa404: true });
  const d = await subir(t, { rotas: nada.rotas });
  await d.p.locator('#onde-falar').waitFor({ state: 'hidden' });
});

test('o formulário de Configurar não perde o que foi digitado enquanto os canais mudam', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais();
  const { p } = await subir(t, { rotas: c.rotas });
  await p.waitForSelector('.agente-form [data-af=nome]');
  await p.locator('.agente-form [data-af=nome]').fill('Revy Teste');
  await tgP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
  await zapP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
  assert.equal(await p.locator('.agente-form [data-af=nome]').inputValue(), 'Revy Teste');
  assert.equal(await p.locator('#salvar').isDisabled(), false);
});

test('layout: sem rolagem lateral, painéis iguais lado a lado e QR em fundo branco, a 390, 820 e 1440, claro e escuro', { skip: !CHROME, timeout: 300000 }, async (t) => {
  for (const escuro of [false, true]) {
    const tema = escuro ? 'escuro' : 'claro';
    for (const largura of [390, 820, 1440]) {
      const c = canais({ tg: { configurado: true, bot: BOT, conectado: true }, wa: { ...ZAP.conectado, numero: '+5551999990000' } });
      const { p } = await subir(t, { largura, escuro, rotas: c.rotas });
      await tgP(p).locator('.canal-selo', { hasText: 'Conectado' }).waitFor();
      await zapP(p).locator('.canal-selo', { hasText: 'Conectado' }).waitFor();
      await semRolagem(p, `${largura} ${tema} conectados`);
      const a = await tgP(p).boundingBox(), b = await zapP(p).boundingBox();
      if (largura >= 820) { assert.ok(Math.abs(a.y - b.y) < 1 && Math.abs(a.height - b.height) < 1, `${largura}: painéis desiguais (${a.height} x ${b.height})`); assert.ok(Math.abs(a.width - b.width) < 1); }
      else assert.ok(b.y > a.y + a.height, '390: painéis empilhados');
      assert.equal(await p.locator('#telegram img.canal-qr').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(255, 255, 255)');
      await foto(p, `layout-${largura}-${tema}-conectados`);
      if (largura !== 820) await foto(p, `pagina-${largura}-${tema}`, { pagina: true });
    }
    for (const largura of [390, 1440]) {
      const c = canais({ andamentos: [{ estado: 'ligando', etapa: 'gravando', texto: 'Guardando o número.' }, { estado: 'pronto' }], qrs: [1], tg: { configurado: true, bot: BOT, conectado: true, falta: 'pessoa' } });
      const { p } = await subir(t, { largura, escuro, rotas: c.rotas });
      await tgP(p).getByRole('button', { name: 'Ligar minha conta' }).click();
      await tgP(p).getByRole('link', { name: 'Abrir no Telegram' }).waitFor();
      await zapP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
      await zapP(p).getByLabel(/Seu número/).fill('51999990000');
      await semRolagem(p, `${largura} ${tema} formulário`);
      await foto(p, `layout-${largura}-${tema}-pareando-numero`);
      await zapP(p).getByRole('button', { name: 'Continuar' }).click();
      await zapP(p).getByRole('heading', { name: 'Deixando o WhatsApp pronto' }).waitFor();
      await semRolagem(p, `${largura} ${tema} andamento`);
      await foto(p, `layout-${largura}-${tema}-andamento`);
      await zapP(p).locator('img[data-qr]').waitFor({ timeout: 20000 });
      await semRolagem(p, `${largura} ${tema} qr`);
      await foto(p, `layout-${largura}-${tema}-qr`);
    }
  }
});

// ---- Um número por agente: o mesmo cartão em um agente de id inventado ----
const AG = 'zq-teste';
const FICHA_AG = { nome: 'Zq Teste', personagem: 'ideias', faz: 'anota ideias', instrucoes: '', contas: [] };
const doAgente = (opcoes = {}) => ({ caminho: `/agente?id=${AG}`, agentes: { [AG]: FICHA_AG, 'zq-esteira': { ...FICHA_AG, nome: 'Zq Esteira', esteira: {} } }, ...opcoes });
const REPETIDO = { estado: 'repetido', titulo: 'Esse chip já atende outro agente', texto: 'O chip que você leu já atende Revy, e um chip só atende um agente. Desconectei daqui. Leia o código com outro chip, ou desconecte Revy antes.' };

test('agente inventado: o cartão do WhatsApp aparece com o nome dele, e tudo vai com ?agente= e o id no corpo', { skip: !CHROME, timeout: 120000 }, async (t) => {
  const c = canais({ andamentos: [{ estado: 'ligando', etapa: 'gravando', texto: 'Guardando o número.' }, { estado: 'pronto' }], qrs: [1, 2], esperasZap: [{ estado: 'qr', versao: 2, titulo: 'Leia o código', texto: '' }, { estado: 'conectado', titulo: 'WhatsApp conectado', texto: 'O agente responde por lá.' }] });
  const { p } = await subir(t, doAgente({ rotas: c.rotas }));
  const z = zapP(p);
  await z.getByRole('heading', { level: 4 }).waitFor();
  assert.equal(await p.locator('#onde-falar .canal').count(), 2);
  assert.match(await z.textContent(), /Zq Teste ganha um número próprio/);
  await z.getByRole('button', { name: 'Conectar', exact: true }).click();
  assert.match(await z.textContent(), /Use um chip só para Zq Teste/);
  assert.match(await z.textContent(), /nem o chip de outro agente/);
  await z.getByLabel(/Seu número/).fill('51999990000');
  await z.getByRole('button', { name: 'Continuar' }).click();
  await z.getByRole('heading', { name: 'Deixando o WhatsApp pronto' }).waitFor();
  assert.match(await z.locator('.cn-etapas').textContent(), /Reiniciando Zq Teste/);
  await z.locator('img[data-qr]').waitFor({ timeout: 20000 });
  assert.match(await z.locator('img[data-qr]').getAttribute('src'), new RegExp(`^/api/canal-whatsapp/qr\\?agente=${AG}&v=[12]$`));
  await z.locator('.canal-selo', { hasText: 'Conectado' }).waitFor({ timeout: 20000 });
  const zap = c.pedidos.filter((x) => x.rota.startsWith('wa-'));
  assert.ok(zap.length >= 4);
  for (const x of zap) assert.equal(new URL(x.url).searchParams.get('agente') ?? x.corpo?.agente, AG, x.rota);
  for (const x of zap.filter((y) => y.corpo)) assert.equal(x.corpo.agente, AG, x.rota);
  assert.doesNotMatch(await p.locator('#onde-falar').textContent(), /módulo|plugin|gateway|\.env|\bela\b/i);
});

test('agente inventado: chip que já está em outro agente mostra quem tem e oferece conectar outro chip', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais({ wa: { ...REPETIDO, numero: '+5551999990000' } });
  const { p } = await subir(t, doAgente({ rotas: c.rotas }));
  const z = zapP(p);
  await z.locator('.canal-selo', { hasText: 'Número em outro agente' }).waitFor();
  assert.match(await z.textContent(), /já atende Revy/);
  assert.equal((await z.locator('.canal-acoes button').allTextContents())[0], 'Conectar outro chip');
  await z.getByRole('button', { name: 'Conectar outro chip' }).click();
  await z.locator('img[data-qr]').waitFor({ timeout: 20000 });
});

test('agente de esteira: sem cartão do WhatsApp; com o módulo desligado, o 404 do servidor esconde o cartão', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const c = canais();
  const { p } = await subir(t, doAgente({ caminho: '/agente?id=zq-esteira', rotas: c.rotas, modulos: { desenvolvedor: true } }));
  await p.locator('#telegram h4').waitFor();
  assert.equal(await p.locator('#whatsapp').count(), 0);
  assert.equal(c.pedidos.some((x) => x.rota.startsWith('wa-') && x.corpo), false);
  const d = canais({ wa404: true });
  const sem = await subir(t, doAgente({ caminho: '/agente?id=zq-esteira', rotas: d.rotas }));
  await sem.p.locator('#telegram h4').waitFor();
  await sem.p.locator('#whatsapp').waitFor({ state: 'hidden' });
});

test('agente inventado: prints do cartão a 1440 e 390, claro e escuro', { skip: !CHROME || !FOTOS, timeout: 300000 }, async (t) => {
  for (const escuro of [false, true]) for (const largura of [1440, 390]) {
    const nome = (e) => `agente-${largura}-${escuro ? 'escuro' : 'claro'}-${e}`;
    const cenarios = [
      ['desligado', {}],
      ['conectado', { wa: { ...ZAP.conectado, texto: 'O agente está usando o número com final 4321.', numero: '+5551999990000' }, tg: { configurado: true, bot: BOT, conectado: true } }],
      ['repetido', { wa: { ...REPETIDO, numero: '+5551999990000' } }],
    ];
    for (const [estado, cen] of cenarios) {
      const c = canais(cen);
      const { p } = await subir(t, doAgente({ largura, escuro, rotas: c.rotas }));
      await zapP(p).getByRole('heading', { level: 4 }).waitFor();
      await semRolagem(p, nome(estado));
      await foto(p, nome(estado));
      if (estado === 'desligado') {
        await zapP(p).getByRole('button', { name: 'Conectar', exact: true }).click();
        await zapP(p).getByLabel(/Seu número/).fill('51999990000');
        await foto(p, nome('numero'));
        await zapP(p).getByRole('button', { name: 'Continuar' }).click();
        await zapP(p).locator('img[data-qr]').waitFor({ timeout: 20000 });
        await p.waitForFunction(() => document.querySelector('#whatsapp img[data-qr]')?.naturalWidth > 0);
        await foto(p, nome('qr'));
      }
    }
  }
});

test('só um canal vale nesta instalação: o texto não fala em ligar os dois', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const frase = (p) => p.locator('#onde-falar .canais-cab p');
  const dois = canais(); const a = await subir(t, doAgente({ rotas: dois.rotas }));
  await zapP(a.p).waitFor();
  assert.match(await frase(a.p).innerText(), /um canal ou os dois/);
  const sem = canais({ tg409: true }); const b = await subir(t, doAgente({ rotas: sem.rotas }));
  await tgP(b.p).waitFor({ state: 'hidden' });
  assert.equal(await frase(b.p).innerText(), `Ligue o WhatsApp para conversar com ${FICHA_AG.nome} pelo celular.`);
  const semZap = canais({ wa404: true }); const c = await subir(t, doAgente({ rotas: semZap.rotas }));
  await zapP(c.p).waitFor({ state: 'hidden' });
  assert.equal(await frase(c.p).innerText(), `Ligue o Telegram para conversar com ${FICHA_AG.nome} pelo celular.`);
});
