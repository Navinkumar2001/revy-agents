// Página do projeto: abas Memória e Pendências (peça 5). Servidor real com fila em memória e env explícito;
// Chrome do PC pelo Playwright, no molde de notificacoes-layout.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { propor, usarFila } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const AGORA = Date.parse('2026-10-29T15:00:00Z');
const VELHA = '- 2026-10-01 [responsável]: Ana';
const ATRASADO = '- 2026-10-01 [prazo · até 2026-10-15]: Entrega do estudo';
const NOTA = '- 2026-10-02: Cliente prefere resumo curto';

async function pagina(t, { modulos, largura = 1440, fonte = 'email' }) {
  const raiz = await mkdtemp(join(tmpdir(), 'memoria-layout-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const d of ['config', 'estado', 'Projects/projeto-alfa', 'Spaces/cliente-alfa']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true } }));
  await writeFile(join(raiz, 'Projects/_indice.md'), '# Projetos\n\n## Ativos\n\n## Encerrados\n');
  await writeFile(join(raiz, 'Projects/projeto-alfa/projeto.json'), JSON.stringify({ nome: 'Projeto Alfa', descricao: 'Projeto de teste', icone: 'A', cor: '#112233', cliente: 'cliente-alfa', colaboradores: [], skills: [], fontes: [] }));
  await writeFile(join(raiz, 'Projects/projeto-alfa/MEMORY.md'), `# Projeto Alfa\n\n${VELHA}\n${ATRASADO}\n${NOTA}\n`);
  await writeFile(join(raiz, 'MEMORY.md'), '# Casa\n\n- 2026-10-01 [regra]: Resumo sai às sextas\n');
  definirSenha(raiz, 'dono', 'senha-dono-12345');
  usarFila(raiz, filaEmMemoria());
  await propor(raiz, { pessoa: 'coleta', caminho: 'Projects/projeto-alfa/MEMORY.md', texto: 'Caio', tipo: 'responsável', fonte, substitui: VELHA, alcanceTotal: true, agora: AGORA });
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'senha-dono-12345' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const contexto = await navegador.newContext({ viewport: { width: largura, height: 900 } });
  t.after(async () => { await contexto.close(); await new Promise(ok => s.close(ok)); });
  await contexto.addCookies([{ name: nome, value: valor, url }]);
  const p = await contexto.newPage();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  const pedidos = [];
  p.on('request', r => pedidos.push(new URL(r.url()).pathname));
  await p.goto(url + '/projetos');
  await p.waitForSelector('.grade .proj');
  return { p, raiz, pedidos };
}
const abrirAlfa = async (p) => { await p.click('.proj[data-v=projeto-alfa]'); await p.waitForSelector('.tela:not(.esqueleto) .quadros'); };
const memoriaAlfa = raiz => readFile(join(raiz, 'Projects/projeto-alfa/MEMORY.md'), 'utf8');
const fechada = (p) => p.waitForFunction(() => !document.querySelector('dialog[open]'));

test('desligado: sem Regras da casa, projeto só com Instruções e Arquivos, e nada de memória é lido', { skip: !CHROME }, async t => {
  const { p, pedidos } = await pagina(t, { modulos: {} });
  assert.equal(await p.locator('[data-a=casa]').count(), 0);
  await abrirAlfa(p);
  assert.deepEqual(await p.locator('.quadro').evaluateAll(q => q.map(x => x.dataset.quadro)), ['instrucoes', 'arquivos']);
  assert.deepEqual(pedidos.filter(x => x.includes('/memoria')), []);
});

for (const largura of [1440, 390]) {
  test(`ligado a ${largura}px: o atrasado em destaque e o pedido com o de hoje ao lado do novo`, { skip: !CHROME }, async t => {
    const { p } = await pagina(t, { modulos: { memoriaProjetos: true }, largura });
    assert.equal(await p.locator('[data-a=casa]').count(), 1);
    await abrirAlfa(p);
    assert.equal(await p.locator('[data-quadro=pendencias] time.atraso').count(), 1);
    const pedido = p.locator('.quadro .pedido');
    assert.match(await pedido.textContent(), /Caio.*Hoje: Ana/s);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.CAPTURAS_MEMORIA) await p.screenshot({ path: join(process.env.CAPTURAS_MEMORIA, `projeto-${largura}.png`), fullPage: true });
  });
}

test('contagem sem jargão, pessoas pelo nome e o cliente na memória', { skip: !CHROME }, async t => {
  const { p, raiz } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, 'bia-souza': {} }));
  await writeFile(join(raiz, 'Spaces/cliente-alfa/MEMORY.md'), '# Cliente alfa\n\n- 2026-10-01 [contato]: Rita, 11 99999-0000\n');
  await p.reload(); await p.waitForSelector('.grade .proj');
  assert.match(await p.locator('.proj .abertas').textContent(), /^1pendência$/);
  await abrirAlfa(p);
  await p.click('[data-quadro=memoria] h2 button');
  assert.equal(await p.locator('#janela h3').textContent(), 'Do cliente Cliente alfa');
  await p.keyboard.press('Escape'); await fechada(p);
  await p.click('.titulo [data-a=editar]');
  await p.click('#janela [data-a=sub-pessoas]');
  assert.deepEqual(await p.locator('#janela .lista .t').allTextContents(), ['Bia Souza']);
  await p.click('#janela .chave');
  await p.click('#janela [data-a=sub-volta]');
  await p.click('#janela [form=f-editar]'); await fechada(p);
  await p.locator('.toast').waitFor();
  assert.equal(await p.locator('.toast-texto').textContent(), 'Salvo');
});

test('390px: fonte longa do pedido quebra dentro da janela', { skip: !CHROME }, async t => {
  const longa = 'Gmail "Troca de responsável" de Carla (carla@exemplo.test), 5 dez';
  const { p } = await pagina(t, { modulos: { memoriaProjetos: true }, largura: 390, fonte: longa });
  await abrirAlfa(p);
  await p.click('[data-quadro=memoria] h2 button');
  await p.locator('#janela .pedido').waitFor();
  const m = await p.evaluate(() => { const d = document.querySelector('#janela .cf-d-meio'); return { sw: d.scrollWidth, cw: d.clientWidth, pagina: document.documentElement.scrollWidth <= innerWidth }; });
  assert.ok(m.sw <= m.cw && m.pagina, JSON.stringify(m));
});

test('Ficar com o novo aprova; a linha velha vira substituída e a tela relê', { skip: !CHROME }, async t => {
  const { p, raiz, pedidos } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await abrirAlfa(p);
  await p.click('.quadro .pedido .sim');
  await p.waitForSelector('.quadro .pedido', { state: 'detached' });
  assert.ok(pedidos.includes('/api/fila/aprovar'));
  const texto = await memoriaAlfa(raiz);
  assert.equal(texto.match(/substituído \d{4}-\d{2}-\d{2}/g)?.length, 1);
  assert.match(texto, /^- 2026-10-01 \[responsável · substituído [\d-]+\]: Ana$/m);
});

test("Pendência 'até 20/12' vira prazo com a data e aparece na lista", { skip: !CHROME }, async t => {
  const { p, raiz } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await abrirAlfa(p);
  await p.click('[data-quadro=pendencias] h2 button');
  await p.fill('#janela .nova input', 'Entrega final até 20/12');
  await p.click('#janela .nova [type=submit]');
  await p.locator('#janela .lista .t', { hasText: 'Entrega final' }).waitFor();
  assert.match(await memoriaAlfa(raiz), /\[prazo · até \d{4}-12-20 · você\]: Entrega final$/m);
});

test('Regras da casa: mostra as da raiz e a nova grava em MEMORY.md', { skip: !CHROME }, async t => {
  const { p, raiz } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await p.click('[data-a=casa]');
  await p.waitForSelector('#janela textarea');
  assert.equal(await p.inputValue('#janela textarea'), 'Resumo sai às sextas');
  await p.fill('#janela textarea', 'Resumo sai às sextas\nAvisar o cliente antes de cada entrega');
  await p.click('[data-a=salvar-texto]'); await fechada(p);
  assert.match(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), /\[regra · você\]: Avisar o cliente antes de cada entrega$/m);
});
