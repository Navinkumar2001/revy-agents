// App "WhatsApp" do catálogo da tela Conexões, que abre o cartão num diálogo, no servidor de verdade, com um serviço de mentira no lugar do Baileys: conectar → aviso →
// código → conectado → agentes (nenhum marcado) → pronto; e desconectar com o pedido à parte para apagar as mensagens.
// Com FOTOS=<pasta>, grava as telas (claro e escuro, 1440 e 390).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoPessoas, arquivoIntegracoes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { gravarSituacao } from '../../ops/conexoes/whatsapp-pessoal/comum.mjs';
import { lerAgentes } from '../../ops/agente/agentes.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const TOKEN = 'f'.repeat(64);
const resp = o => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(o) });

// O serviço do WhatsApp de mentira: atende como o de verdade (POST com o token) e anda de "qr" para "ligada" quando o teste manda.
async function servicoFalso(t, pasta, raiz) {
  const estado = { estado: 'parada', qr: null, final: null };
  const http = createServer(async (req, res) => {
    let corpo = ''; for await (const c of req) corpo += c;
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401).end('{}'); return; }
    const { pessoa } = JSON.parse(corpo || '{}');
    if (req.url === '/conectar') Object.assign(estado, { estado: 'qr', qr: '2@codigo-de-teste-que-muda,abc,def' });
    if (req.url === '/desconectar') { Object.assign(estado, { estado: 'parada', qr: null, final: null }); gravarSituacao(raiz, pessoa, null); }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(estado));
  });
  await new Promise(r => http.listen(0, '127.0.0.1', r)); t.after(() => { http.closeAllConnections(); return new Promise((r) => http.close(r)); });
  await mkdir(pasta, { recursive: true });
  await writeFile(join(pasta, 'servico.json'), JSON.stringify({ porta: http.address().port, token: TOKEN, pid: process.pid }));
  return { ler: () => estado, ligar: () => { Object.assign(estado, { estado: 'ligada', qr: null, final: '1234' }); gravarSituacao(raiz, 'ana', { final: '1234', desde: Date.now(), situacao: 'ligada' }); } };
}

async function subir(t, { largura = 1440, altura = 900, escuro = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'wpp-layout-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const pasta = join(raiz, 'fora-do-workspace');
  process.env.WHATSAPP_PESSOAL_PASTA = pasta; t.after(() => { delete process.env.WHATSAPP_PESSOAL_PASTA; });
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do dinheiro.', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' }, agenda: { nome: 'Agenda', personagem: 'agenda', faz: 'Marca e lembra.', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-02T00:00:00.000Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const servico = await servicoFalso(t, pasta, raiz);
  const rede = async (u, o) => { const m = JSON.parse(o.body); return resp({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? { content: [{ type: 'text', text: JSON.stringify({ data: {} }) }] } : {} }); };
  const s = criarServidor({ raiz, senha: 'x', agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: async () => {}, buscarContas: rede, buscarFontes: rede, buscarMarcas: async () => ({ ok: false, headers: new Headers() }), env: { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0], [nome, valor] = cookie.split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce', colorScheme: escuro ? 'dark' : 'light' }); t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  if (escuro) await ctx.addInitScript(() => localStorage.setItem('revy-tema', 'dark'));
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); p.erros = [];
  p.on('response', r => r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/api/') && p.erros.push(r.status() + ' ' + r.url()));
  p.on('pageerror', e => p.erros.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && p.erros.push(m.text()));
  await p.goto(url + '/conexoes');
  return { p, raiz, servico };
}

const foto = async (p, nome) => {
  if (!process.env.FOTOS) return;
  if (await p.locator('.wpp-secao').isVisible()) await p.locator('.wpp-secao').scrollIntoViewIfNeeded();
  await p.screenshot({ path: join(process.env.FOTOS, nome + '.png'), fullPage: true });
};

for (const [largura, altura] of [[1440, 900], [390, 844]]) {
  for (const escuro of [false, true]) {
    const sufixo = `${escuro ? 'escuro' : 'claro'}-${largura}`;
    test(`WhatsApp pessoal (${sufixo}): conectar, aviso, código, agentes sem marca, pronto e desconectar`, { skip: !CHROME, timeout: 90000 }, async t => {
      const { p, raiz, servico } = await subir(t, { largura, altura, escuro });
      // O WhatsApp é um app do catálogo: a frase diz que é o número da pessoa, e "Conectar" abre o diálogo direto no aviso.
      const app = p.locator('.catalogo .app-zap');
      await app.getByRole('button', { name: 'Conectar WhatsApp' }).waitFor();
      assert.equal(await app.locator('strong').textContent(), 'WhatsApp');
      assert.match(await app.locator('.app-desc').textContent(), /^Seu número/);
      assert.equal(await p.locator('.duas, aside:not(.sb), .loja > .wpp-secao, #tela .wpp-secao').count(), 0, 'o cartão não fica solto na página'); // .sb é a barra lateral do painel
      await foto(p, `1-desconectado-${sufixo}`);

      await app.getByRole('button', { name: 'Conectar WhatsApp' }).click();
      const dialogo = p.locator('#zap'), cartao = dialogo.locator('.wpp-secao');
      assert.equal(await dialogo.evaluate(d => d.open), true);
      assert.equal(await dialogo.locator('#t-zap').textContent(), 'WhatsApp');
      await cartao.locator('.wpp-aviso').waitFor();
      const aviso = await cartao.locator('.wpp-aviso').textContent();
      for (const trecho of [/não é oficial/, /desconectar ou bloquear o número/, /Nunca envio em massa/, /guardadas no seu servidor por 90 dias/]) assert.match(aviso, trecho);
      await foto(p, `2-aviso-${sufixo}`);

      await cartao.getByRole('button', { name: 'Entendi, mostrar o código' }).click();
      await cartao.locator('.wpp-qr svg').waitFor();
      assert.match(await cartao.locator('.wpp-passos').textContent(), /Aparelhos conectados/);
      await foto(p, `3-codigo-${sufixo}`);

      servico.ligar();
      await cartao.locator('.wpp-agentes').waitFor({ timeout: 8000 });
      assert.match(await cartao.locator('.wpp-estado').textContent(), /Conectado, final 1234/);
      const caixas = cartao.locator('.wpp-agente input');
      assert.equal(await caixas.count(), 3);
      for (let i = 0; i < 3; i++) assert.equal(await caixas.nth(i).isChecked(), false, 'nenhum agente vem marcado');
      await foto(p, `4-agentes-${sufixo}`);

      await cartao.locator('.wpp-agente', { hasText: 'Agenda' }).click();
      await cartao.getByRole('button', { name: 'Salvar' }).click();
      await cartao.getByText('Usado por Agenda.').waitFor();
      assert.deepEqual(lerAgentes(raiz).agenda.contas, ['whatsapp']);
      assert.deepEqual(lerAgentes(raiz).financas.contas, []);
      // No Mapa, o WhatsApp vira fonte, só com o final do número, ligada só à Agenda.
      const mapa = await p.evaluate(() => fetch('/api/estado', { cache: 'no-store' }).then(r => r.json()));
      assert.deepEqual(mapa.conexoes.find(f => f.id === 'whatsapp'), { id: 'whatsapp', nome: 'WhatsApp', estado: 'configurado', medicao: 'sem medição', nota: 'Seu número, final 1234' });
      assert.deepEqual(mapa.agentes.filter(a => a.contas.includes('whatsapp')).map(a => a.id), ['agenda']);
      await foto(p, `5-pronto-${sufixo}`);

      // Fechou: o app diz "Conectado", e o foco volta para ele; clicar abre o mesmo cartão, com Desconectar.
      await p.locator('#fechar-zap').click();
      const conectado = app.getByRole('button', { name: 'WhatsApp conectado: escolher agentes ou desconectar' });
      await conectado.waitFor();
      assert.equal(await conectado.textContent(), 'Conectado');
      // O foco volta no evento de fechar do diálogo, que vem depois do clique: espera por ele.
      await conectado.evaluate(b => new Promise((ok, falha) => { const ate = Date.now() + 5000, ver = () => (b.isConnected && b === document.activeElement ? ok() : Date.now() > ate ? falha(new Error('o foco volta ao app')) : setTimeout(ver, 20)); ver(); }));
      await conectado.click();
      await cartao.getByText('Usado por Agenda.').waitFor();
      await cartao.getByRole('button', { name: 'Desconectar' }).click();
      await foto(p, `6-desconectar-${sufixo}`);
      await cartao.getByRole('button', { name: 'Desconectar' }).click();
      await cartao.getByRole('button', { name: 'Conectar' }).waitFor();
      assert.deepEqual(lerAgentes(raiz).agenda.contas, []);
      await p.keyboard.press('Escape');
      await app.getByRole('button', { name: 'Conectar WhatsApp' }).waitFor();
      const depois = await p.evaluate(() => fetch('/api/estado', { cache: 'no-store' }).then(r => r.json()));
      assert.equal(depois.conexoes.some(f => f.id === 'whatsapp'), false, 'desconectado, sai do mapa');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nada passa da largura');
      assert.deepEqual(p.erros.filter(e => !e.includes('/marcas/composio/')), []);
    });
  }
}
