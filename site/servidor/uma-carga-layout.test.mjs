// Um clique na barra é uma carga de documento só, também logo depois de um deploy, e nenhuma página junta módulos de duas
// versões. Em 24 dez 2026 cada tela pintava duas vezes depois de um deploy: abria do guardado e recarregava sozinha.
// O deploy é de mentira: um repasse na frente do painel troca todo `?v=` (e a versão do painel) por outro, e desfaz a troca
// no pedido, sem mexer em arquivo nenhum do repositório.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registroEmMemoria } from '../../ops/aprovacao/aprovacao.mjs';

const CHROME = encontrarChrome();
delete process.env.BRAIN_DB_URL;
const sem = { skip: !CHROME, timeout: 150_000 };
const TELAS = ['/mapa', '/rotinas', '/conexoes', '/conversa?agente=fin', '/conversa?agente=nut', '/'];

async function subir(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'uma-carga-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config')); await mkdir(join(raiz, 'estado')); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { rotinas: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const ag = (nome) => ({ nome, personagem: 'trabalho', faz: 'x', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-03T00:00:00Z' });
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { fin: ag('Fin'), nut: ag('Nut') } }));
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, aprovacoes: registroEmMemoria(), banco: { consultar: async () => ({ rows: [] }) }, buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }));

  let deploy = 0;
  const trocadas = new Map(); // versão de mentira -> { real, deploy }
  const trocar = (real) => {
    if (!deploy) return real;
    const falsa = createHash('sha256').update(`${real} ${deploy}`).digest('hex').slice(0, 12);
    trocadas.set(falsa, { real, deploy });
    return falsa;
  };
  const repasse = http.createServer((pedido, resposta) => {
    const caminho = pedido.url.replace(/\?v=([0-9a-f]{12})/, (tudo, v) => (trocadas.has(v) ? `?v=${trocadas.get(v).real}` : tudo));
    const cabecalhos = { ...pedido.headers, 'accept-encoding': 'identity' };
    const r = http.request({ host: '127.0.0.1', port: s.address().port, path: caminho, method: pedido.method, headers: cabecalhos }, (o) => {
      if (!/text|javascript|json/.test(o.headers['content-type'] ?? '')) { resposta.writeHead(o.statusCode, o.headers); return o.pipe(resposta); }
      const partes = []; o.on('data', (d) => partes.push(d)); o.on('end', () => {
        const corpo = Buffer.concat(partes).toString('utf8')
          .replace(/\?v=([0-9a-f]{12})/g, (_, v) => `?v=${trocar(v)}`)
          .replace(/data-versao="([0-9a-f]{12})"/g, (_, v) => `data-versao="${trocar(v)}"`)
          .replace(/"versao":"([0-9a-f]{12})"/g, (_, v) => `"versao":"${trocar(v)}"`);
        delete o.headers['content-length']; delete o.headers['transfer-encoding'];
        resposta.writeHead(o.statusCode, o.headers); resposta.end(corpo);
      });
    });
    r.on('error', () => resposta.destroy()); pedido.pipe(r);
  });
  await new Promise((ok) => repasse.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { repasse.closeAllConnections(); repasse.close(ok); }));
  const url = `http://localhost:${repasse.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { origin: url, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookies = e.headers.getSetCookie().map((c) => { const [k, ...v] = c.split(';')[0].split('='); return { name: k, value: v.join('='), url }; });
  return { url, cookies, publicar: () => ++deploy, deployDa: (endereco) => trocadas.get(new URL(endereco).searchParams.get('v'))?.deploy ?? 0 };
}

async function abrirPainel(t, srv) {
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true }); t.after(() => navegador.close());
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 800 } }); await ctx.addCookies(srv.cookies);
  // Cada documento que abre nesta aba entra na conta, mesmo o que recarrega logo em seguida.
  await ctx.addInitScript(() => { sessionStorage.setItem('cargas', Number(sessionStorage.getItem('cargas') || 0) + 1); });
  const p = await ctx.newPage(), erros = [];
  // "Transition was aborted/skipped…": o Chrome desistiu da animação entre duas telas; a tela abriu, e não é erro nosso.
  p.on('pageerror', (e) => { if (!/^Transition was /.test(e.message)) erros.push(e.message); });
  await p.goto(srv.url + '/');
  await p.waitForFunction(() => navigator.serviceWorker.controller);
  await p.locator('.sb-ag[data-id="nut"]').waitFor();
  return { p, erros };
}

// Clica no item da barra e devolve quantos documentos abriram e de que deploys são os scripts do que ficou na tela.
async function clicar(p, srv, destino) {
  await p.evaluate(() => sessionStorage.setItem('cargas', 0));
  await Promise.all([p.waitForURL(srv.url + destino, { waitUntil: 'load' }), p.locator(`.sb a[href="${destino}"]`).first().click()]);
  await p.waitForTimeout(1500); // a recarga sozinha vinha logo depois de abrir
  const { cargas, scripts } = await p.evaluate(() => ({
    cargas: Number(sessionStorage.getItem('cargas')),
    scripts: [...document.querySelectorAll('script[src*="?v="]'), ...document.querySelectorAll('link[rel="modulepreload"]')].map((n) => n.src || n.href)
      .concat(performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\.m?js\?v=/.test(n))),
  }));
  return { cargas, deploys: [...new Set(scripts.map(srv.deployDa))] };
}

// A tela guardada pelo service worker já é da versão nova?
const guardadasNovas = (p, telas) => p.waitForFunction(async (lista) => {
  const atual = (await (await fetch('/api/versao-painel', { cache: 'no-store' })).json()).versao;
  const cache = await caches.open('painel-v1-paginas');
  for (const tela of lista) { const r = await cache.match(new URL(tela, location.origin).href); if (!r || !(await r.text()).includes(`data-versao="${atual}"`)) return false; }
  return true;
}, telas, { polling: 500, timeout: 40_000 });

test('um clique na barra abre um documento só: na primeira vez, na repetida e logo depois de um deploy', sem, async (t) => {
  const srv = await subir(t), { p, erros } = await abrirPainel(t, srv);
  for (const volta of ['primeira', 'repetida']) for (const tela of TELAS) assert.deepEqual(await clicar(p, srv, tela), { cargas: 1, deploys: [0] }, `${volta}: ${tela}`);
  for (const n of [1, 2]) {
    srv.publicar();
    // A próxima pergunta da versão (a cada 10 s, ou na volta à aba) avisa o worker, que busca as telas por trás.
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await guardadasNovas(p, TELAS.filter((x) => x !== '/'));
    for (const tela of TELAS) assert.deepEqual(await clicar(p, srv, tela), { cargas: 1, deploys: [n] }, `deploy ${n}: ${tela}`);
  }
  assert.deepEqual(erros, []);
});

test('sem confirmação recente da versão (app parado durante o deploy), o clique vai à rede em vez de abrir a velha e recarregar', sem, async (t) => {
  const srv = await subir(t), { p } = await abrirPainel(t, srv);
  for (const tela of TELAS) await clicar(p, srv, tela);
  for (const [i, tela] of ['/mapa', '/rotinas', '/conversa?agente=fin'].entries()) {
    srv.publicar();
    await p.evaluate(() => caches.delete('painel-v1-versao'));
    assert.deepEqual(await clicar(p, srv, tela), { cargas: 1, deploys: [i + 1] }, tela);
  }
});
