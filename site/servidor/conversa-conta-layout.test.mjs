// O seletor de conta do Claude na Conversa: só com o Claude Code e o módulo ligado, a skill do chip leva à conta padrão
// dela, a escolha à mão ganha e vai no envio; 1440 e 390 px sem rolagem lateral. Servidor real, Claude Code falso.
// Fotos: CONTAS_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { gravarLimites, lerLimites } from '../../ops/claude-code/limites.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

// O seletor único do campo (seletor-modelo.mjs): os <select> viraram estado escondido; escolher é abrir o menu e tocar.
const abrirSeletor = async (p) => { if ((await p.locator('#seletor').getAttribute('aria-expanded')) !== 'true') await p.locator('#seletor').click(); await p.locator('#menu-modelo').waitFor({ state: 'visible' }); };
const escolherNoMenu = async (p, tipo, valor) => {
  await abrirSeletor(p); await p.locator(`#menu-modelo [data-${tipo}="${valor}"]`).click();
  if ((await p.locator('#seletor').getAttribute('aria-expanded')) === 'true') await p.keyboard.press('Escape');
};
const escolherConta = async (p, valor) => { await abrirSeletor(p); await p.locator(`#lista-contas [data-conta="${valor}"]`).click(); await p.keyboard.press('Escape'); };
const CHROME = encontrarChrome();
const FOTOS = process.env.CONTAS_FOTOS;
const sem = { skip: !CHROME, timeout: 90_000 };
const T = Date.parse('2026-12-07T15:00:00Z');
// { nome: { cinco, sete, lidoEm, renova?, estado?, falha? } }: o uso vem do arquivo de verdade, como no servidor; `falha`: a leitura nova dá erro.
const DUAS = { pessoal: { cinco: 0.34, sete: 0.65, lidoEm: T }, trabalho: { falha: true } };

const gravarUso = (raiz, conta, { cinco, sete, lidoEm, renova = lidoEm + 4 * 3_600_000 }) => gravarLimites(raiz, conta, { cincoHoras: { uso: cinco, renovaEm: renova }, seteDias: { uso: sete, renovaEm: lidoEm + 5 * 86_400_000 } }, lidoEm);
async function subir(t, { modulos, contas = DUAS, relogio = () => T }) {
  const raiz = await mkdtemp(join(tmpdir(), 'conversa-conta-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: Object.keys(contas).map((nome) => ({ nome })) }));
  await mkdir(join(raiz, 'Skills', 'relatorio'), { recursive: true });
  await writeFile(join(raiz, 'Skills', 'relatorio', 'SKILL.md'), '---\nname: relatorio\ndescription: Relatório do trabalho\nconta-claude: trabalho\n---\n\n# Relatório\n');
  await writeFile(join(raiz, 'SKILLS.md'), ['| Skill | Faz |', '|---|---|', '| `relatorio` | Relatório do trabalho |', ''].join('\n'));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const envios = [], leituras = [];
  for (const [nome, c] of Object.entries(contas)) if (c.lidoEm) gravarUso(raiz, nome, c);
  const claudeCode = {
    estado: async () => ({ estado: 'logado', dica: '' }),
    contas: async () => Object.entries(contas).map(([nome, c]) => ({ nome, estado: c.estado ?? 'logado', dica: '', limites: lerLimites(raiz)[nome] ?? null })),
    atualizarLimites: async (conta) => { leituras.push(conta); await new Promise((ok) => setTimeout(ok, 300)); if (contas[conta].falha) throw new Error('sem resposta'); gravarUso(raiz, conta, { cinco: 0.07, sete: 0.12, lidoEm: relogio() }); },
    enviar: async (a) => { envios.push(a); return { mensagem: 'feito', custo: null, modelo: 'claude-code', uso: null, conta: a.conta }; },
    escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => null, cancelar: () => true, falhas: () => [],
  };
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true };
  const conversas = { donaDe: async () => 'ana', registrar: async () => ({}), listar: async () => [], salvar: async (q, c) => ({ id: c.id, quando: new Date(T).toISOString() }) };
  const s = criarServidor({ raiz, senha: 'x', agora: relogio, env: {}, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => { s.closeAllConnections(); return new Promise((ok) => s.close(ok)); });
  return { url: `http://127.0.0.1:${s.address().port}`, envios, leituras, raiz };
}
let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, { modulos = { contasClaude: true }, largura = 1440, altura = 900, contas, relogio, tema = 'light' } = {}) {
  const srv = await subir(t, { modulos, contas, relogio });
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  await ctx.addInitScript((qual) => localStorage.setItem('revy-tema', qual), tema);
  const p = await ctx.newPage(); await p.clock.setFixedTime((relogio ?? (() => T))()); // a idade da leitura e o "já renovou" são contas da página
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  await p.goto(srv.url + '/conversa');
  await p.locator('#escolher-modelo option[value="claude-code"]').waitFor({ state: 'attached' });
  await escolherNoMenu(p, 'modelo', 'claude-code');
  return { ...srv, p, erros };
}
const linhas = (p) => p.locator('#lista-contas [data-conta]').evaluateAll((l) => l.map((b) => ({ nome: b.dataset.conta, marcada: b.getAttribute('aria-checked'), fala: b.getAttribute('aria-label') })));
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome) }); };

test('desligado: o seletor de conta não aparece e o envio não leva conta', sem, async (t) => {
  const r = await abrir(t, { modulos: {} });
  await r.p.locator('#seletor').waitFor();
  await abrirSeletor(r.p);
  assert.equal(await r.p.locator('#cc-conta').isVisible(), false);
  await r.p.keyboard.press('Escape');
  await r.p.locator('#pedido').fill('oi');
  await r.p.locator('#enviar').click();
  await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('feito'));
  assert.equal(r.envios[0].conta, 'pessoal');
  assert.deepEqual(r.erros, []);
});

for (const largura of [1440, 390]) {
  test(`ligado a ${largura} px: padrão pessoal com o uso, a skill leva à trabalho, a escolha à mão vai no envio`, sem, async (t) => {
    const r = await abrir(t, { largura });
    const sel = r.p.locator('#escolher-conta');
    await r.p.locator('#cc-conta:not([hidden])').waitFor({ state: 'attached' });
    await abrirSeletor(r.p);
    assert.equal(await sel.inputValue(), 'pessoal');
    assert.deepEqual(await sel.locator('option').allTextContents(), ['pessoal', 'trabalho']);
    assert.deepEqual(await linhas(r.p), [
      { nome: 'pessoal', marcada: 'true', fala: 'pessoal, 5 horas 34% usado, semana 65% usado' },
      { nome: 'trabalho', marcada: 'false', fala: 'trabalho, 5 horas sem leitura, semana sem leitura' },
    ]);
    assert.ok(await semRolagem(r.p));
    await foto(r.p, `conversa-conta-${largura}.png`);
    await r.p.keyboard.press('Escape');
    // A skill com conta-claude leva o seletor para a conta dela.
    await r.p.locator('#pedido').fill('/relat');
    await r.p.locator('#slash').waitFor();
    await r.p.keyboard.press('Enter');
    await r.p.waitForFunction(() => document.querySelector('#escolher-conta').value === 'trabalho');
    // A escolha à mão ganha da skill e é a que vai no envio.
    await escolherConta(r.p, 'pessoal');
    await r.p.locator('#pedido').fill('faça o relatório');
    await r.p.locator('#enviar').click();
    await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('feito'));
    assert.equal(r.envios[0].conta, 'pessoal');
    assert.equal(await sel.inputValue(), 'pessoal');
    assert.deepEqual(r.erros, []);
  });
}

test('a conta da skill vale no envio mesmo com o chip sumindo, e a conversa fica nela', sem, async (t) => {
  const r = await abrir(t);
  await r.p.locator('#cc-conta:not([hidden])').waitFor({ state: 'attached' });
  await r.p.locator('#pedido').fill('/relat');
  await r.p.locator('#slash').waitFor();
  await r.p.keyboard.press('Enter');
  await r.p.locator('#pedido').fill('faça o relatório');
  await r.p.locator('#enviar').click();
  await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('feito'));
  assert.equal(r.envios[0].conta, 'trabalho');
  assert.equal(await r.p.locator('#escolher-conta').inputValue(), 'trabalho');
});

test('o seletor lembra o último modelo do agente em outro aparelho; modelo que saiu cai no padrão', sem, async (t) => {
  const r = await abrir(t); // escolhe o Claude Code à mão: o servidor guarda por pessoa e agente
  await r.p.waitForFunction(async () => (await (await fetch('/api/perfil')).json()).escolhas?.revy?.modelo === 'claude-code');
  const cookies = await r.p.context().cookies();
  const outro = async () => { // "outro aparelho": contexto novo, sem o localStorage do primeiro
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', reducedMotion: 'reduce' });
    t.after(() => ctx.close()); await ctx.addCookies(cookies);
    const p = await ctx.newPage(); await p.goto(r.url + '/conversa');
    await p.locator('#escolher-modelo option[value="claude-code"]').waitFor({ state: 'attached' });
    return p;
  };
  const p2 = await outro();
  assert.equal(await p2.locator('#escolher-modelo').inputValue(), 'claude-code');
  await foto(p2, 'conversa-lembrada-1440.png');
  // O modelo lembrado saiu do ar: vale o padrão do agente, não um valor vazio.
  await p2.evaluate(async () => { const { csrf } = await (await fetch('/api/agente')).json(); await fetch('/api/perfil/preferencias', { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ escolha: { agente: 'revy', modelo: 'modelo-que-saiu', esforco: null } }) }); });
  const p3 = await outro();
  assert.notEqual(await p3.locator('#escolher-modelo').inputValue(), 'modelo-que-saiu');
  assert.notEqual(await p3.locator('#escolher-modelo').inputValue(), '');
  assert.deepEqual(r.erros, []);
});

const MIN = 60_000;
const usoDaTela = (p) => p.locator('#lista-contas .cv-conta').evaluateAll((l) => l.map((c) => {
  const barras = [...c.querySelectorAll('.cv-conta-barra')];
  return { nome: c.querySelector('.cv-conta-nome').textContent, pct: [...c.querySelectorAll('.cv-conta-pct')].map((x) => x.textContent), estado: barras.map((b) => b.dataset.uso),
    cheio: barras.map((b) => Math.round(b.firstElementChild.getBoundingClientRect().width / b.getBoundingClientRect().width * 100)), cor: barras.map((b) => getComputedStyle(b.firstElementChild).backgroundColor) };
}));
const nadaCortado = (p) => p.locator('#menu-modelo').evaluate((m) => [...m.querySelectorAll('.cv-conta *, .cv-menu-versao, .cv-menu-titulo *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.className));

for (const [largura, tema] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
  test(`contas em 48%, 85% e 100%: barra neutra, âmbar e rosa, a ${largura} px no tema ${tema}`, sem, async (t) => {
    const r = await abrir(t, { largura, tema, contas: { pessoal: { cinco: 1, sete: 0.48, lidoEm: T - 5 * MIN }, trabalho: { cinco: 0.85, sete: 0.8, lidoEm: T - 2 * MIN } } });
    await abrirSeletor(r.p);
    const [pessoal, trabalho] = await usoDaTela(r.p);
    assert.deepEqual([pessoal.nome, pessoal.pct, pessoal.estado, pessoal.cheio], ['pessoal', ['100%', '48%'], ['cheio', 'ok'], [100, 48]]);
    assert.deepEqual([trabalho.nome, trabalho.pct, trabalho.estado, trabalho.cheio], ['trabalho', ['85%', '80%'], ['atencao', 'atencao'], [85, 80]]);
    assert.equal(new Set([...pessoal.cor, trabalho.cor[0]]).size, 3, 'três cores: rosa, neutra e âmbar');
    // C32: com várias contas vale a leitura mais antiga, no menu e no cartão da esquerda.
    assert.equal(await r.p.locator('#idade-contas').textContent(), 'Uso lido há 5 min');
    assert.deepEqual(await nadaCortado(r.p), []);
    assert.ok(await semRolagem(r.p));
    assert.doesNotMatch(await r.p.locator('body').innerText(), /Assinatura do Claude|Vale para o novo pedido|Vale para as próximas/);
    assert.equal(await r.p.locator('#nota-modelo').isVisible(), false);
    await foto(r.p, `menu-${largura}-${tema}.png`);
    if (largura === 1440) {
      await r.p.keyboard.press('Escape');
      await r.p.locator('[data-provedor=claude]').click();
      assert.equal(await r.p.locator('.lim-atualizar').getAttribute('title'), 'Atualizar (Lido há 5 min)');
      assert.equal(await r.p.locator('.lim-bloco.no-menu').count(), 1);
    }
    assert.deepEqual(r.leituras, [], 'leitura nova não é refeita');
    assert.deepEqual(r.erros, []);
  });
}

test('conta sem leitura e janela que já renovou: "sem leitura" e barra vazia, sem número velho', sem, async (t) => {
  const r = await abrir(t, { contas: { pessoal: { cinco: 0.99, sete: 0.48, lidoEm: T - 20 * MIN, renova: T - MIN, falha: true }, trabalho: { falha: true } } });
  await abrirSeletor(r.p);
  await r.p.waitForFunction(() => document.querySelector('#idade-contas').textContent === 'Uso lido há 20 min');
  const [pessoal, trabalho] = await usoDaTela(r.p);
  assert.deepEqual([pessoal.pct, pessoal.cheio], [['sem leitura', '48%'], [0, 48]]);
  assert.deepEqual([trabalho.pct, trabalho.cheio], [['sem leitura', 'sem leitura'], [0, 0]]);
  await foto(r.p, 'menu-sem-leitura.png');
});

test('um toque troca a conta com o menu aberto; só com o teclado: setas, espaço, Enter e Esc', sem, async (t) => {
  const r = await abrir(t, { contas: { pessoal: { cinco: 0.3, sete: 0.4, lidoEm: T }, trabalho: { cinco: 0.1, sete: 0.2, lidoEm: T } } });
  await abrirSeletor(r.p);
  await r.p.locator('[data-conta=trabalho]').click();
  assert.equal(await r.p.locator('#menu-modelo').isVisible(), true);
  assert.deepEqual((await linhas(r.p)).map((c) => c.marcada), ['false', 'true']);
  assert.equal(await r.p.locator('#lista-contas').getAttribute('role'), 'radiogroup');
  const foco = () => r.p.evaluate(() => Object.values(document.activeElement.dataset)[0]);
  assert.equal(await foco(), 'trabalho', 'o foco fica na conta escolhida');
  await r.p.keyboard.press('ArrowDown'); assert.equal(await foco(), 'pessoal');
  await r.p.keyboard.press('Space');
  assert.deepEqual((await linhas(r.p)).map((c) => c.marcada), ['true', 'false']);
  // Das contas para as versões, voltando com Shift+Tab: esforço, versões.
  await r.p.keyboard.press('Shift+Tab'); await r.p.keyboard.press('Shift+Tab');
  assert.equal(await foco(), 'claude-code:opus');
  await r.p.keyboard.press('ArrowRight'); await r.p.keyboard.press('Enter');
  assert.equal(await foco(), 'claude-code:sonnet');
  assert.equal(await r.p.locator('[data-versao="claude-code:sonnet"]').getAttribute('aria-checked'), 'true');
  await r.p.keyboard.press('Escape');
  assert.equal(await r.p.locator('#menu-modelo').isVisible(), false);
  assert.equal(await r.p.evaluate(() => document.activeElement.id), 'seletor');
  await r.p.locator('#pedido').fill('oi'); await r.p.locator('#enviar').click();
  await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('feito'));
  assert.equal(r.envios[0].conta, 'pessoal'); assert.equal(r.envios[0].modelo, 'claude-code:sonnet');
});

test('leitura nova com o menu aberto: número e idade mudam em até 1 minuto, o foco e o menu ficam', sem, async (t) => {
  let agora = T;
  const r = await abrir(t, { relogio: () => agora, contas: { pessoal: { cinco: 0.3, sete: 0.4, lidoEm: T - 12 * MIN }, trabalho: { cinco: 0.1, sete: 0.2, lidoEm: T - 12 * MIN } } });
  const p = await r.p.context().newPage(); // o relógio falso tem de vir antes da página: aqui os temporizadores também são dele
  await p.clock.install({ time: agora }); await p.goto(r.url + '/conversa');
  await p.locator('#lista-contas [data-conta]').first().waitFor({ state: 'attached' });
  await abrirSeletor(p);
  assert.equal(await p.locator('#idade-contas').textContent(), 'Uso lido há 12 min');
  await p.locator('[data-conta=trabalho]').focus();
  agora = T + MIN;
  gravarUso(r.raiz, 'pessoal', { cinco: 0.55, sete: 0.41, lidoEm: agora }); gravarUso(r.raiz, 'trabalho', { cinco: 0.11, sete: 0.21, lidoEm: agora });
  await p.clock.runFor(61_000);
  await p.waitForFunction(() => document.querySelector('[data-conta=pessoal] .cv-conta-pct').textContent === '55%');
  assert.match(await p.locator('#idade-contas').textContent(), /^Uso lido agora$/);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.conta), 'trabalho');
  assert.equal(await p.locator('#menu-modelo').isVisible(), true);
  assert.match(await p.locator('[data-provedor=claude]').getAttribute('aria-label'), /55% usado/);
  assert.deepEqual(r.leituras, []);
});

test('abrir o menu com leitura de 8 horas relê todas as contas logadas sozinho e diz "Lendo o uso…"', sem, async (t) => {
  const r = await abrir(t, { contas: { pessoal: { cinco: 0.99, sete: 0.4, lidoEm: T - 480 * MIN }, trabalho: { cinco: 0.5, sete: 0.2, lidoEm: T - 480 * MIN }, vencida: { cinco: 0.5, sete: 0.2, lidoEm: T - 480 * MIN, estado: 'sem-login' } } });
  // Entrar na conversa já abriu o menu uma vez. Volta tudo a 8 horas atrás e recarrega: com o menu fechado, ninguém lê.
  await r.p.waitForFunction(() => /^Uso lido/.test(document.querySelector('#idade-contas').textContent));
  for (const nome of ['pessoal', 'trabalho']) gravarUso(r.raiz, nome, { cinco: 0.99, sete: 0.4, lidoEm: T - 480 * MIN });
  r.leituras.length = 0;
  await r.p.reload(); await r.p.locator('#lista-contas [data-conta]').first().waitFor({ state: 'attached' }); await r.p.waitForTimeout(500);
  assert.deepEqual(r.leituras, [], 'fechado não lê');
  await abrirSeletor(r.p);
  await r.p.waitForFunction(() => document.querySelector('#idade-contas').textContent === 'Lendo o uso…');
  await r.p.waitForFunction(() => document.querySelector('[data-conta=trabalho] .cv-conta-pct').textContent === '7%');
  await r.p.waitForFunction(() => document.querySelector('#idade-contas').textContent !== 'Lendo o uso…');
  assert.deepEqual(r.leituras, ['pessoal', 'trabalho']);
  // O login vencido da conta escolhida continua avisado, junto das contas.
  assert.equal(await r.p.locator('#cc-estado').isVisible(), false);
  await r.p.locator('[data-conta=vencida]').click();
  await r.p.locator('#cc-estado').waitFor({ state: 'visible' });
  assert.equal(await r.p.locator('#menu-modelo').isVisible(), true);
});

for (const [largura, altura] of [[1440, 900], [390, 700]]) {
  test(`quatro contas cabem a ${largura}x${altura}, ou o menu rola por dentro`, sem, async (t) => {
    const uso = (cinco, sete) => ({ cinco, sete, lidoEm: T - 5 * MIN });
    const r = await abrir(t, { largura, altura, contas: { pessoal: uso(0.99, 0.48), trabalho: uso(0.2, 0.1), loja: uso(0.85, 0.62), 'cliente-obra-alfa': uso(0, 0.03) } });
    await abrirSeletor(r.p);
    const m = await r.p.locator('#menu-modelo').evaluate((e) => { const c = e.getBoundingClientRect(); return { topo: c.top, pe: c.bottom, esq: c.left, dir: c.right, lados: e.scrollWidth <= e.clientWidth }; });
    assert.ok(m.topo >= 52 && m.pe <= altura && m.esq >= 0 && m.dir <= largura && m.lados, JSON.stringify(m));
    await foto(r.p, `menu-quatro-${largura}.png`);
    await r.p.locator('[data-conta=cliente-obra-alfa]').click();
    assert.equal(await r.p.locator('#escolher-conta').inputValue(), 'cliente-obra-alfa');
    assert.ok(await r.p.locator('[data-conta=cliente-obra-alfa]').evaluate((b) => { const c = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)); }), 'a última conta fica à vista');
    assert.deepEqual(await nadaCortado(r.p), []);
    if (largura === 390) for (const alvo of ['.cv-menu-versao', '.cv-conta']) for (const h of await r.p.locator(`#menu-modelo ${alvo}`).evaluateAll((l) => l.map((b) => b.getBoundingClientRect().height))) assert.ok(h >= 44, `${alvo}: ${h}`);
    await foto(r.p, `menu-quatro-${largura}-fim.png`);
  });
}
