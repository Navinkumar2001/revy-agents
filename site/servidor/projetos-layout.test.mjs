// Projeto aberto no celular, no servidor de verdade: as quatro abas cabem na faixa e a câmera do crachá não cobre a letra.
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

async function subir(t, { largura = 390, altura = 844, toque = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'projetos-layout-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado', 'Projects/loja-nova']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { memoriaProjetos: true } }));
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  await writeFile(join(raiz, 'Projects/_indice.md'), '# Projetos\n\n## Ativos\n\n- loja-nova\n\n## Encerrados\n');
  await writeFile(join(raiz, 'Projects/loja-nova/projeto.json'), JSON.stringify({ nome: 'Loja nova', descricao: 'Abertura da segunda loja', icone: 'W', cor: '#4ADE80', skills: [], fontes: [] }));
  await writeFile(join(raiz, 'Projects/loja-nova/INSTRUCOES.md'), '# Loja nova\n\nFalar com a Ana antes.\n');
  // dois prazos vencidos: a aba diz "Pendências (12)" no pior caso realista de dois dígitos
  await writeFile(join(raiz, 'Projects/loja-nova/MEMORY.md'), '# Loja nova\n\n' + Array.from({ length: 12 }, (_, i) => `- 2026-10-01 [prazo · até 2026-10-${String(i + 2).padStart(2, '0')}]: Entrega ${i + 1}\n`).join(''));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, agora: () => Date.parse('2026-12-10T15:00:00Z'), sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce', ...(toque && { isMobile: true, hasTouch: true }) });
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); await p.goto(url + '/projetos?projeto=loja-nova');
  await p.waitForSelector('#abas:not([hidden]) button');
  return p;
}

test('celular 390: as quatro abas do projeto cabem na faixa, sem rolar e sem cortar', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  assert.deepEqual(await p.locator('#abas button').allTextContents(), ['Instruções', 'Memória', 'Pendências (12)', 'Arquivos']);
  const { faixa, botoes, rola } = await p.evaluate(() => {
    const a = document.getElementById('abas'), r = a.getBoundingClientRect();
    return { faixa: { esq: r.left, dir: r.right }, botoes: [...a.querySelectorAll('button')].map(b => { const c = b.getBoundingClientRect(); return { esq: c.left, dir: c.right }; }), rola: a.scrollWidth - a.clientWidth };
  });
  assert.equal(rola, 0, 'a faixa não precisa rolar');
  for (const b of botoes) assert.ok(b.esq >= faixa.esq - .5 && b.dir <= faixa.dir + .5, `aba de ${b.esq} a ${b.dir} fora da faixa (${faixa.esq} a ${faixa.dir})`);
});

test('celular com toque: a câmera do crachá fica no canto, fora do miolo onde mora a letra', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { toque: true });
  assert.equal(await p.evaluate(() => matchMedia('(hover:none)').matches), true);
  const { ico, cam, fonte } = await p.evaluate(() => {
    const caixa = s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
    return { ico: caixa('.cracha-ico'), cam: caixa('.cracha-troca'), fonte: parseFloat(getComputedStyle(document.querySelector('.cracha-ico')).fontSize) };
  });
  // o miolo: um quadrado do tamanho da letra, no centro do crachá
  const miolo = { x: ico.x + (ico.w - fonte) / 2, y: ico.y + (ico.h - fonte) / 2, w: fonte, h: fonte };
  const cruza = cam.x < miolo.x + miolo.w && miolo.x < cam.x + cam.w && cam.y < miolo.y + miolo.h && miolo.y < cam.y + cam.h;
  assert.ok(!cruza, `câmera (${cam.x}, ${cam.y}, ${cam.w}) cobre o miolo da letra (${miolo.x}, ${miolo.y}, ${miolo.w})`);
  assert.equal(await p.locator('.cracha-troca').evaluate(e => getComputedStyle(e).opacity), '1', 'no toque a câmera fica à mostra');
});
