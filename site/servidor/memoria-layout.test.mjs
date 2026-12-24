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
  await p.waitForSelector('#cartoes .cartao');
  return { p, raiz, pedidos };
}
const cartao = (p, nome) => p.locator('#cartoes .cartao', { hasText: nome });
const memoriaAlfa = raiz => readFile(join(raiz, 'Projects/projeto-alfa/MEMORY.md'), 'utf8');

test('desligado: lista sem cartão da casa, projeto sem abas e com o formulário de hoje', { skip: !CHROME }, async t => {
  const { p, pedidos } = await pagina(t, { modulos: {} });
  assert.equal(await p.getByText('Regras e notas gerais').count(), 0);
  await cartao(p, 'Projeto Alfa').click();
  await p.waitForSelector('#form-tela:not([hidden])');
  await p.waitForSelector('#p-nome:not([value=""])');
  assert.equal(await p.locator('#abas').isHidden(), true);
  assert.equal(await p.locator('#painel-memoria').isHidden(), true);
  // O hidden vence o display das classes: nenhum elemento novo ocupa espaço com o módulo desligado.
  for (const id of ['casa-cab', 'cracha-meta', 'abas', 'painel-memoria', 'painel-pend']) {
    assert.equal(await p.locator('#' + id).evaluate(e => getComputedStyle(e).display), 'none', id);
  }
  assert.equal(await p.locator('#p-cor-hex').isVisible(), true);
  assert.equal(await p.locator('#colabs').isVisible(), true);
  assert.deepEqual(pedidos.filter(x => x.includes('/memoria')), []);
  // Arquivos de conhecimento fica onde está hoje: irmão depois de .colunas, com a largura do formulário.
  const lugar = await p.evaluate(() => {
    const e = document.getElementById('extras'), f = document.getElementById('form-proj');
    return { irmao: e.previousElementSibling?.classList.contains('colunas'), dentro: !!e.closest('#col-principal'), e: e.getBoundingClientRect().width, f: f.getBoundingClientRect().width };
  });
  assert.equal(lugar.irmao, true); assert.equal(lugar.dentro, false); assert.ok(Math.abs(lugar.e - lugar.f) < 2, JSON.stringify(lugar));
});

for (const largura of [1440, 390]) {
  test(`ligado a ${largura}px: cartão da casa primeiro; projeto abre em Pendências com o atrasado e o Hoje × Proposto`, { skip: !CHROME }, async t => {
    const { p } = await pagina(t, { modulos: { memoriaProjetos: true }, largura });
    const primeiro = p.locator('#cartoes .cartao').first();
    assert.match(await primeiro.textContent(), /⌂.*Casa Teste.*Regras e notas gerais/s);
    await cartao(p, 'Projeto Alfa').click();
    await p.waitForSelector('#abas button');
    assert.deepEqual(await p.locator('#abas button').allTextContents(), ['Instruções', 'Memória', 'Pendências (2)', 'Arquivos']);
    assert.equal(await p.locator('#abas [aria-selected=true]').textContent(), 'Pendências (2)');
    const conflito = p.locator('.fato.conflito');
    await conflito.waitFor();
    const lados = await conflito.locator('.lado').allTextContents();
    assert.match(lados[0], /Hoje.*Ana/s); assert.match(lados[1], /Proposto.*Caio/s);
    assert.match(await p.locator('#painel-pend').textContent(), /atrasado/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.CAPTURAS_MEMORIA) await p.screenshot({ path: join(process.env.CAPTURAS_MEMORIA, `pendencias-${largura}.png`), fullPage: true });
  });
}

test('projeto em palavras do dono: cliente e pessoas pelo nome, contagem sem jargão, salvar sem "(git: …)"', { skip: !CHROME }, async t => {
  const { p, raiz } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, 'bia-souza': {} }));
  await p.reload(); await p.waitForSelector('#cartoes .cartao');
  const contas = await cartao(p, 'Projeto Alfa').locator('.contas').textContent();
  assert.doesNotMatch(contas, /\d seu sim/, 'não "1 seu sim"');
  assert.match(contas, /1 pede seu sim/);
  await cartao(p, 'Projeto Alfa').click();
  await p.waitForSelector('#abas button');
  assert.equal(await p.locator('#cracha-meta').textContent(), 'Cliente alfa', 'sem o slug cliente-alfa');
  await p.locator('#abas button', { hasText: 'Instruções' }).click();
  assert.deepEqual(await p.locator('#colabs label').allTextContents(), ['Bia Souza']);
  await p.fill('#p-instr', 'Instrução nova.');
  await p.click('#salvar');
  await p.locator('.toast').waitFor();
  assert.equal(await p.locator('.toast-texto').textContent(), 'Projeto salvo.');
});

test('390px: fonte longa do Proposto quebra dentro do cartão e o atrasado não é cortado', { skip: !CHROME }, async t => {
  const longa = 'Gmail "Troca de responsável" de Carla (carla@exemplo.test), 5 dez';
  const { p } = await pagina(t, { modulos: { memoriaProjetos: true }, largura: 390, fonte: longa });
  await cartao(p, 'Projeto Alfa').click();
  await p.locator('.fato.conflito').waitFor();
  const m = await p.evaluate(() => {
    const b = [...document.querySelectorAll('#painel-pend *')].filter(e => e.children.length === 0 && /atrasado/.test(e.textContent)).map(e => e.getBoundingClientRect());
    return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, direitas: b.map(r => r.right), esquerdas: b.map(r => r.left), n: b.length };
  });
  assert.ok(m.n >= 1, JSON.stringify(m));
  assert.ok(m.sw <= m.cw, JSON.stringify(m));
  assert.ok(m.direitas.every(d => d <= m.cw) && m.esquerdas.every(l => l >= 0), JSON.stringify(m));
});

test('Ficar com o proposto aprova; a linha velha vira substituída e a aba recarrega', { skip: !CHROME }, async t => {
  const { p, raiz, pedidos } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await cartao(p, 'Projeto Alfa').click();
  await p.locator('.fato.conflito .lado').nth(1).getByRole('button', { name: 'Ficar com este' }).click();
  await p.waitForFunction(() => document.querySelector('#abas [aria-selected=true]')?.textContent === 'Pendências (1)');
  assert.ok(pedidos.includes('/api/fila/aprovar'));
  const texto = await memoriaAlfa(raiz);
  assert.equal(texto.match(/substituído \d{4}-\d{2}-\d{2}/g)?.length, 1);
  assert.match(texto, /^- 2026-10-01 \[responsável · substituído [\d-]+\]: Ana$/m);
});

test("Novo fato: 'até 20/12' vira prazo com a data; grava e aparece em Prazos", { skip: !CHROME }, async t => {
  const { p, raiz } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await cartao(p, 'Projeto Alfa').click();
  await p.locator('#abas button', { hasText: 'Memória' }).click();
  await p.getByRole('button', { name: 'Novo fato' }).click();
  const pop = p.locator('.pop-novo');
  await pop.locator('input.pop-entrada[type=text]').fill('Entrega final até 20/12');
  assert.equal(await pop.locator('.pop-tipos [aria-checked=true]').textContent(), 'Prazo');
  assert.match(await pop.locator('.pop-data').textContent(), /20 de dezembro de \d{4}/);
  await pop.getByRole('button', { name: 'Adicionar prazo' }).click();
  await p.locator('.pop-novo').waitFor({ state: 'detached' });
  assert.match(await p.locator('#painel-memoria .grupo', { hasText: 'Prazos' }).textContent(), /Entrega final/);
  assert.match(await memoriaAlfa(raiz), /\[prazo · até \d{4}-12-20 · você\]: Entrega final$/m);
});

test('cartão da casa: regras e notas da raiz, Nova regra grava em MEMORY.md', { skip: !CHROME }, async t => {
  const { p, raiz } = await pagina(t, { modulos: { memoriaProjetos: true } });
  await p.locator('#cartoes .cartao').first().click();
  await p.waitForSelector('#casa-cab:not([hidden])');
  assert.equal(await p.locator('#casa-cab h1').textContent(), 'Casa Teste');
  assert.equal(await p.locator('#form-proj').isHidden(), true);
  assert.match(await p.locator('#painel-memoria').textContent(), /Resumo sai às sextas/);
  await p.getByRole('button', { name: 'Nova regra' }).click();
  await p.locator('.pop-novo input.pop-entrada[type=text]').fill('Avisar o cliente antes de cada entrega');
  await p.locator('.pop-novo').getByRole('button', { name: 'Adicionar regra' }).click();
  await p.locator('.pop-novo').waitFor({ state: 'detached' });
  assert.match(await p.locator('#painel-memoria').textContent(), /Avisar o cliente antes/);
  assert.match(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), /\[regra · você\]: Avisar o cliente antes de cada entrega$/m);
});
