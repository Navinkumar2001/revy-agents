// O aviso "Conecte um modelo" no topo da conversa, no app de desktop sem chave do gateway: com o Claude Code logado ele não
// aparece (nem na Revy nem no Desenvolvedor); sem login e sem chave, fica o texto de hoje. Servidor real, Claude Code falso.
// Fotos: AVISO_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { criarAgente } from './agente.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { AVISO_SEM_CHAVE_DOS_DOIS, CONECTE_PELO_APP } from '../../ops/agente/modelo.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.AVISO_FOTOS;
const sem = { skip: !CHROME, timeout: 60_000 };
const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'];
const OPCOES = { modelos: [{ ref: 'claude-code', nome: 'Claude', esforcos: ESFORCOS, padrao: 'high' }], contas: [], padrao: { modelo: 'claude-code', esforco: 'high' } };

async function subir(t, login, { claude = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'aviso-modelo-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  // O app de desktop liga o Claude no Chat sem shell (claudeSemTerminal).
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ ...(claude ? { claudeSemTerminal: true } : { terminal: false }), modulos: { desenvolvedor: true } }));
  const base = { personagem: 'trabalho', instrucoes: '', contas: [] };
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {
    financas: { ...base, nome: 'Finanças', faz: 'Fecha o mês', criadoEm: '2026-12-01T00:00:00Z' },
    desenvolvedor: { ...base, nome: 'Desenvolvedor', faz: 'Do pedido à PR', criadoEm: '2026-12-03T00:00:00Z', esteira: { etapas: { grill: true, produto: true, dev: true } } },
  } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const env = { BRAIN_SUPERVISOR: 'desktop' };
  const claudeCode = {
    estado: async () => ({ estado: login, dica: '' }), contas: async () => [], enviar: async () => ({ mensagem: 'feito', custo: null, modelo: 'claude-code', uso: null }),
    escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [],
  };
  const conversas = { donaDe: async () => 'ana', daPessoa: async () => null, registrar: async () => ({}), salvar: async (q, c) => ({ id: c.id, quando: new Date().toISOString() }), listar: async () => [], ocultar: async () => ({ ocultas: 0 }) };
  const s = criarServidor({ raiz, senha: 'x', env, agente: criarAgente({ raiz, env }), claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  return `http://127.0.0.1:${s.address().port}`;
}

let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, caminho, { login = 'logado', tema = 'light', claude = true } = {}) {
  const url = await subir(t, login, { claude });
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', reducedMotion: 'reduce', colorScheme: tema });
  t.after(() => ctx.close());
  await ctx.addInitScript((x) => { localStorage.setItem('revy-tema', x); }, tema);
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage();
  const erros = [];
  p.on('pageerror', (x) => erros.push(x.message));
  // A esteira sem card: só as opções do Novo pedido (o Claude), o resto responde vazio.
  await p.route('**/api/esteira/**', (rota) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify(new URL(rota.request().url()).pathname === '/api/esteira/opcoes' ? OPCOES : { cards: [] }) }));
  await p.goto(url + caminho);
  if (caminho !== '/') await p.locator('#workspace:not(.carregando)').waitFor();
  await p.waitForTimeout(300);
  return { p, erros };
}
// Na largura de 1440 e, com o nome terminado em -1440.png, também em 390.
const foto = async (p, nome) => {
  if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome) });
  if (!nome.endsWith('-1440.png')) return;
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
  await p.screenshot({ path: join(FOTOS, nome.replace('-1440.png', '-390.png')) });
  await p.setViewportSize({ width: 1440, height: 900 });
};

for (const tema of ['light', 'dark']) {
  test(`Claude logado sem chave (${tema}): a Revy e o Desenvolvedor abrem sem "Conecte um modelo"; só o Claude dá para escolher, os outros aparecem apagados com o aviso`, sem, async (t) => {
    const revy = await abrir(t, '/conversa', { tema });
    assert.equal(await revy.p.locator('#agente-motivo').isVisible(), false);
    assert.equal(await revy.p.locator('#escolher-modelo').inputValue(), 'claude-code');
    // Decisão do dono (20 dez): o que não roda fica no menu, apagado, com o aviso do que falta, e não pode ser escolhido.
    assert.deepEqual(await revy.p.locator('#escolher-modelo option').evaluateAll((os) => os.map((o) => [o.value, o.disabled])), [['opencode-go/deepseek-v4.1-flash', true], ['opencode-go/muse-ember-1.1', true], ['claude-code', false]]);
    await revy.p.locator('#seletor').click();
    const deepseek = revy.p.locator('#lista-modelos [data-modelo="opencode-go/deepseek-v4.1-flash"]');
    assert.equal(await deepseek.getAttribute('aria-disabled'), 'true');
    // DeepSeek e Ember usam a mesma chave: um aviso só, embaixo dos dois, fora dos itens.
    assert.equal(await deepseek.locator('.cv-menu-aviso').count(), 0);
    assert.deepEqual(await revy.p.locator('#lista-modelos .cv-menu-aviso').allInnerTexts(), [AVISO_SEM_CHAVE_DOS_DOIS]);
    await deepseek.click({ force: true });
    assert.equal(await revy.p.locator('#escolher-modelo').inputValue(), 'claude-code', 'clicar no apagado não troca');
    await foto(revy.p, `revy-menu-sem-chave-${tema}-1440.png`);
    await revy.p.keyboard.press('Escape');
    await foto(revy.p, `revy-claude-logado-${tema}-1440.png`);
    const dev = await abrir(t, '/conversa?agente=desenvolvedor', { tema });
    assert.equal(await dev.p.locator('#agente-motivo').isVisible(), false);
    await foto(dev.p, `desenvolvedor-claude-logado-${tema}-1440.png`);
    assert.deepEqual([...revy.erros, ...dev.erros], []);
  });
}

test('sem login e sem chave: o aviso de hoje, na Revy e no Desenvolvedor', sem, async (t) => {
  for (const [caminho, nome] of [['/conversa', 'revy'], ['/conversa?agente=desenvolvedor', 'desenvolvedor']]) for (const tema of ['light', 'dark']) {
    const r = await abrir(t, caminho, { login: 'ausente', tema });
    await r.p.locator('#agente-motivo').waitFor({ state: 'visible' });
    assert.equal(await r.p.locator('#agente-motivo').evaluate((n) => n.firstChild.textContent), CONECTE_PELO_APP);
    // O botão Conectar abre o assistente no passo do Claude: com o Claude no Chat, entrar nele tira o aviso.
    assert.equal(await r.p.locator('#agente-motivo a.agente-motivo-acao').innerText(), 'Conectar');
    assert.equal(await r.p.locator('#agente-motivo a.agente-motivo-acao').getAttribute('href'), '/configuracoes?passo=claude');
    await foto(r.p, `${nome}-sem-nada-${tema}-1440.png`);
  }
});

test('sem o Claude no Chat e sem chave: o Conectar abre o passo do DeepSeek', sem, async (t) => {
  const r = await abrir(t, '/conversa', { login: 'ausente', claude: false });
  await r.p.locator('#agente-motivo').waitFor({ state: 'visible' });
  const b = r.p.locator('#agente-motivo a.agente-motivo-acao');
  assert.equal(await b.getAttribute('href'), '/configuracoes?passo=deepseek');
  await Promise.all([r.p.waitForURL('**/configuracoes?passo=deepseek'), b.click()]);
  assert.deepEqual(r.erros, []);
});

test('na Equipe o aviso de modelo traz o botão que abre o passo que resolve; com o Claude logado não há aviso', sem, async (t) => {
  const { p, erros } = await abrir(t, '/', { login: 'expirou' });
  const botao = p.locator('#sem-modelo a.aviso-acao'); await botao.waitFor();
  assert.equal(await botao.getAttribute('href'), '/configuracoes?passo=claude');
  assert.ok((await botao.boundingBox()).height >= 44);
  await foto(p, 'equipe-sem-modelo-1440.png');
  await botao.click(); await p.waitForURL('**/configuracoes*');
  assert.deepEqual(erros, []);
  const logado = await abrir(t, '/', { login: 'logado' });
  assert.equal(await logado.p.locator('#sem-modelo').isVisible(), false);
});
