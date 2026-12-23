// O agente novo se apresenta na conversa: fala sozinho uma vez, pergunta com opções em cartão, propõe a rotina em cartão com
// Criar/Descartar. Servidor real (fila e agentes de verdade), agente falso. Foto: AGENTE_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas, arquivoCrons } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { usarFila, pendentes } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.AGENTE_FOTOS;
const sem = { skip: !CHROME, timeout: 60_000 };
const T = Date.parse('2026-12-12T15:00:00Z');
const bloco = (tipo, j) => '```' + tipo + '\n' + (typeof j === 'string' ? j : JSON.stringify(j)) + '\n```';
const SAUDACAO = `Oi, Ana! Eu trago as notícias de IA, mas quero acertar o formato logo de cara.\n\n${bloco('opcoes', { pergunta: 'Pra que você mais quer essas notícias?', opcoes: ['Acompanhar o mercado', 'Achar ideias de produto', 'Só curiosidade'] })}`;
const ROTINA = bloco('rotina', { nome: 'Notícias de IA', horario: '0 8 * * 1-5', pedido: 'Resumir as notícias de IA do dia' });

// `respostas`: o que o agente falso diz, por ordem de chamada (a primeira é a apresentação).
async function subir(t, { respostas, aviso }) {
  const raiz = await mkdtemp(join(tmpdir(), 'apresenta-layout-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  const base = { personagem: 'financas', contas: [], instrucoes: '' };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    noticias: { ...base, nome: 'Notícias', faz: 'Traz as notícias de IA', criadoEm: '2026-12-12T10:00:00.000Z', faltaSeApresentar: true },
    // Um agente de id inventado, sem nada de especial: ganha o mesmo que todo agente, sem lista de nomes.
    'zq-inventado-7': { ...base, nome: 'Inventado', faz: 'Nada em especial', criadoEm: '2026-12-02T10:00:00.000Z' },
    antigo: { ...base, nome: 'Antigo', faz: 'Já existia', criadoEm: '2026-12-01T10:00:00.000Z' },
  } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  usarFila(raiz, filaEmMemoria());
  const envios = [], guardadas = new Map();
  const agente = { estado: () => ({ dono: 'ana', disponivel: true, ...(aviso && { aviso }) }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => { envios.push(a); return { mensagem: respostas[Math.min(envios.length - 1, respostas.length - 1)], custo: null, modelo: a.escolha?.modelo, uso: null }; } };
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], enviar: async () => ({ mensagem: 'x', modelo: 'claude-code' }), escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [] };
  // O banco falso guarda o que o servidor registra e o que a página salva, para a segunda abertura achar a conversa.
  const conversas = { donaDe: async () => 'ana', daPessoa: async (id) => { const g = guardadas.get(id); return g ? { id, agente: g.agente ?? null } : null; },
    registrar: async (q, c) => { const antes = guardadas.get(c.id); guardadas.set(c.id, { ...c, titulo: 'Conversa', quando: new Date(T).toISOString(), mensagens: [...(antes?.mensagens ?? []), ...c.mensagens] }); return {}; },
    salvar: async (q, c) => { guardadas.set(c.id, { ...c, quando: new Date(T).toISOString() }); return { id: c.id }; },
    listar: async (q, o = {}) => [...guardadas.values()].filter((c) => (c.agente ?? null) === (o.agente && o.agente !== 'revy' ? o.agente : null)), ocultar: async () => ({}) };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  return { url: `http://127.0.0.1:${s.address().port}`, envios, raiz, guardadas };
}
let navegador;
test.after(async () => { await navegador?.close(); });
async function abrir(t, caminho, { respostas, aviso, largura = 1440, altura = 900, tema = 'claro' }) {
  const srv = await subir(t, { respostas, aviso });
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', colorScheme: 'light' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  const p = await ctx.newPage();
  if (tema === 'escuro') await p.addInitScript(() => localStorage.setItem('revy-tema', 'dark'));
  const erros = [], posts = [];
  p.on('pageerror', (e) => erros.push(e.message));
  p.on('request', (r) => { if (r.method() === 'POST') posts.push({ url: new URL(r.url()).pathname, corpo: JSON.parse(r.postData() || '{}') }); });
  await p.goto(srv.url + caminho);
  await p.locator('#workspace:not(.carregando)').waitFor();
  return { ...srv, p, erros, posts };
}
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome) }); };
const falas = (p) => p.locator('#conversa .cv-msg.assistant');

test('agente novo fala primeiro, uma vez: pedido escondido, cartão de opções, nada de mensagem do dono', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [SAUDACAO] });
  await r.p.locator('#conversa .cv-perg').waitFor();
  const envio = r.posts.find((x) => x.url === '/api/agente/mensagem');
  assert.equal(envio.corpo.apresentacao, true); assert.equal(envio.corpo.agente, 'noticias'); assert.equal(envio.corpo.texto, undefined);
  assert.equal(await r.p.locator('#conversa .cv-msg.user').count(), 0);
  assert.equal(await falas(r.p).count(), 1);
  // O bloco cru não aparece; a pergunta e as opções sim, e o campo livre continua.
  const texto = await r.p.locator('#conversa').innerText();
  assert.ok(!texto.includes('```') && !texto.includes('"opcoes"'));
  assert.match(texto, /Oi, Ana!/);
  assert.equal(await r.p.locator('.cv-perg-q').innerText(), 'Pra que você mais quer essas notícias?');
  assert.deepEqual(await r.p.locator('.cv-perg-txt').allTextContents(), ['Acompanhar o mercado', 'Achar ideias de produto', 'Só curiosidade']);
  assert.equal(await r.p.locator('.cv-perg-livre input').isVisible(), true);
  assert.match(r.envios[0].texto, /Traz as notícias de IA/);
  await foto(r.p, 'apresenta-saudacao-1440.png');
  // Segunda abertura: a conversa volta do histórico e ninguém fala de novo.
  await r.p.reload(); await r.p.locator('#workspace:not(.carregando)').waitFor();
  await falas(r.p).first().waitFor();
  assert.equal(r.envios.length, 1);
  assert.equal(await falas(r.p).count(), 1);
  assert.equal(JSON.parse(readFileSync(arquivoAgentes(r.raiz), 'utf8')).agentes.noticias.faltaSeApresentar, undefined);
  assert.deepEqual(r.erros, []);
});

test('Revy e agente que já existia não se apresentam', sem, async (t) => {
  const revy = await abrir(t, '/conversa', { respostas: ['x'] });
  const antigo = await abrir(t, '/conversa?agente=antigo', { respostas: ['x'] });
  await antigo.p.waitForTimeout(400);
  for (const r of [revy, antigo]) { assert.equal(r.envios.length, 0); assert.equal(r.posts.filter((x) => x.url.includes('/mensagem')).length, 0); assert.equal(await r.p.locator('#conversa .cv-msg').count(), 0); }
});

test('clicar numa opção manda a escolha como mensagem normal do dono; as outras opções travam', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [SAUDACAO, 'Anotado.'] });
  await r.p.locator('.cv-perg-opcao').first().waitFor();
  await r.p.locator('.cv-perg-opcao', { hasText: 'Achar ideias de produto' }).click();
  await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('Anotado.'));
  assert.equal(await r.p.locator('#conversa .cv-msg.user .cv-corpo').innerText(), 'Achar ideias de produto');
  assert.equal(r.posts.filter((x) => x.url === '/api/agente/mensagem').at(-1).corpo.texto, 'Achar ideias de produto');
  assert.match(await r.p.locator('.cv-perg.respondida .cv-perg-opcao.escolhida').innerText(), /Achar ideias de produto/);
  assert.equal(await r.p.locator('.cv-perg-opcao:disabled').count(), 3);
  assert.deepEqual(r.erros, []);
});

test('várias escolhas: marca, e um botão manda todas juntas', sem, async (t) => {
  const multi = `Quais fontes?\n\n${bloco('opcoes', { pergunta: 'Quais fontes você quer?', opcoes: ['Blogs', 'Papers', 'Redes'], varias: true })}`;
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [multi, 'ok'] });
  await r.p.locator('.cv-perg-opcao').first().waitFor();
  await r.p.locator('.cv-perg-opcao', { hasText: 'Blogs' }).click();
  await r.p.locator('.cv-perg-opcao', { hasText: 'Redes' }).click();
  assert.equal(await r.p.locator('.cv-perg-opcao[aria-pressed="true"]').count(), 2);
  await r.p.locator('.cv-perg-enviar').click();
  await r.p.waitForFunction(() => document.querySelector('#conversa .cv-msg.user'));
  assert.equal(await r.p.locator('#conversa .cv-msg.user .cv-corpo').innerText(), 'Blogs, Redes');
});

test('bloco de opções malformado aparece como texto, sem cartão', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [`Oi!\n\n${bloco('opcoes', '{"pergunta": "sem fim"')}`] });
  await falas(r.p).first().waitFor();
  assert.equal(await r.p.locator('.cv-perg').count(), 0);
  assert.match(await r.p.locator('#conversa').innerText(), /"pergunta": "sem fim"/);
  assert.deepEqual(r.erros, []);
});

test('proposta de rotina vira cartão na conversa: Criar aprova pela rota do sino e deixa o marcador, que sobrevive ao reload', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [SAUDACAO, `Pronto. Proponho esta rotina, de segunda a sexta às 8h.\n\n${ROTINA}`] });
  await r.p.locator('.cv-perg-opcao').first().waitFor();
  await r.p.locator('.cv-perg-opcao').first().click();
  const card = r.p.locator('.cv-rotina');
  await r.p.locator('.cv-rotina[data-estado="pendente"]').waitFor(); // nasce vazio, até o servidor dizer o estado
  assert.ok(!(await r.p.locator('#conversa').innerText()).includes('```'));
  assert.match(await card.innerText(), /Notícias de IA/);
  assert.match(await card.innerText(), /Resumir as notícias de IA do dia/);
  assert.match(await card.innerText(), /8/);
  assert.match(await card.innerText(), /Sugestão do agente. Confira antes de criar./);
  assert.equal(await card.locator('button').count(), 2);
  assert.deepEqual(await card.locator('button').allTextContents(), ['Criar', 'Descartar']);
  assert.equal((await pendentes(r.raiz)).length, 1);
  await foto(r.p, 'apresenta-rotina-1440.png');
  const id = (await pendentes(r.raiz))[0].id;
  await card.locator('button', { hasText: 'Criar' }).click();
  await r.p.locator('.cv-rotina-feita').waitFor();
  assert.equal(await r.p.locator('.cv-rotina-feita').innerText(), 'Rotina criada · Notícias de IA');
  assert.equal(await card.locator('button').count(), 0);
  assert.deepEqual(r.posts.find((x) => x.url === '/api/fila/aprovar').corpo, { id });
  assert.equal((await pendentes(r.raiz)).length, 0);
  assert.equal(JSON.parse(readFileSync(arquivoCrons(r.raiz), 'utf8')).filter((c) => c.agente === 'noticias').length, 1);
  await foto(r.p, 'apresenta-criada-1440.png');
  await r.p.reload(); await r.p.locator('#workspace:not(.carregando)').waitFor();
  await r.p.locator('.cv-rotina-feita').waitFor();
  assert.equal(r.envios.length, 2);
  assert.deepEqual(r.erros, []);
});

test('Descartar recusa pela rota do sino e o cartão vira nota; decidir no sino reflete na conversa ao voltar', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [SAUDACAO, `Proponho.\n\n${ROTINA}`] });
  await r.p.locator('.cv-perg-opcao').first().click();
  await r.p.locator('.cv-rotina button', { hasText: 'Descartar' }).click();
  await r.p.locator('.cv-rotina-nota').waitFor();
  assert.equal(await r.p.locator('.cv-rotina-nota').innerText(), 'Rotina não criada');
  assert.ok(r.posts.some((x) => x.url === '/api/fila/recusar'));
  assert.equal((await pendentes(r.raiz)).length, 0);
});

test('Criar mostra o anel e "Criando…" até o servidor responder; se falhar, o botão volta e o erro aparece', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=zq-inventado-7', { respostas: [`Proponho.\n\n${ROTINA}`], tema: 'escuro' });
  await r.p.locator('#pedido').fill('quero as notícias'); await r.p.locator('#enviar').click();
  const card = r.p.locator('.cv-rotina'), sim = card.locator('.cv-rotina-sim');
  await sim.waitFor();
  let soltar, falhar = true;
  await r.p.route('**/api/fila/aprovar', async (rota) => { await new Promise((ok) => { soltar = ok; }); if (falhar) await rota.fulfill({ status: 503, contentType: 'application/json', body: '{"erro":"Não consegui criar agora."}' }); else await rota.continue(); });
  const clicar = async () => {
    await sim.click();
    await card.locator('.cv-rotina-sim[aria-busy="true"] .anel').waitFor();
    assert.equal(await sim.innerText(), 'Criando…');
    assert.equal(await card.locator('button:disabled').count(), 2);
    // Com o mouse em cima, o fundo segue claro: a letra escura continua legível.
    assert.ok(await sim.evaluate((b) => { const luz = (cor) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = cor; c.fillRect(0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data[0]; }; const e = getComputedStyle(b); return luz(e.backgroundColor) - luz(e.color) > 150; }), 'contraste');
    // Voltar à aba no meio não troca o cartão.
    await r.p.evaluate(() => dispatchEvent(new Event('focus'))); await r.p.waitForTimeout(200);
    assert.equal(await sim.innerText(), 'Criando…');
  };
  await clicar(); await foto(r.p, 'rotina-criando-1440.png'); soltar();
  await r.p.waitForFunction(() => document.querySelector('.cv-rotina-aviso')?.textContent === 'Não consegui criar agora.');
  assert.equal(await sim.innerText(), 'Criar'); assert.equal(await card.locator('button:disabled').count(), 0);
  falhar = false; await clicar(); soltar();
  await r.p.locator('.cv-rotina-feita').waitFor();
  assert.deepEqual(r.erros, []);
});

test('celular: cartões cabem na largura de 390', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [SAUDACAO, `Proponho.\n\n${ROTINA}`], largura: 390, altura: 844 });
  await r.p.locator('.cv-perg-opcao').first().waitFor();
  await foto(r.p, 'apresenta-saudacao-390.png');
  await r.p.locator('.cv-perg-opcao').first().click();
  await r.p.locator('.cv-rotina button').first().waitFor();
  await foto(r.p, 'apresenta-rotina-390.png');
  for (const sel of ['.cv-perg', '.cv-rotina']) { const caixa = await r.p.locator(sel).first().boundingBox(); assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= 390, `${sel} cabe`); }
  await r.p.locator('.cv-rotina button', { hasText: 'Criar' }).click();
  await r.p.locator('.cv-rotina-feita').waitFor();
  await foto(r.p, 'apresenta-criada-390.png');
});

// Agentes iguais: a Revy também recebe o bloco de pergunta com opções e o de rotina com o botão Criar. A rotina dela roda com
// shell, então o bloco só propõe: a fila ganha a proposta da Revy (sem agente) e só o Criar (a aprovação do sino) cria.
test('Revy: o bloco de opções vira cartão e o de rotina vira proposta com Criar, pela mesma aprovação do sino', sem, async (t) => {
  const pergunta = `Posso deixar isso automático.\n\n${bloco('opcoes', { pergunta: 'Que horas?', opcoes: ['7h', '8h', '9h'] })}`;
  const r = await abrir(t, '/conversa', { respostas: [pergunta, `Combinado.\n\n${ROTINA}`] });
  await r.p.locator('#pedido').fill('quero as notícias de IA todo dia');
  await r.p.locator('#enviar').click();
  await r.p.locator('#conversa .cv-perg').waitFor();
  assert.match(r.envios[0].texto, /```opcoes/, 'a Revy recebe o formato dos blocos');
  assert.equal(await r.p.locator('.cv-perg-q').innerText(), 'Que horas?');
  assert.deepEqual(await r.p.locator('.cv-perg-txt').allTextContents(), ['7h', '8h', '9h']);
  assert.ok(!(await r.p.locator('#conversa').innerText()).includes('```'));
  await foto(r.p, 'revy-opcoes-1440.png');
  await r.p.locator('.cv-perg-opcao', { hasText: '8h' }).click();
  const card = r.p.locator('.cv-rotina');
  await card.locator('button', { hasText: 'Criar' }).waitFor();
  assert.match(await card.innerText(), /Sugestão do agente. Confira antes de criar./);
  const fila = await pendentes(r.raiz);
  assert.equal(fila.length, 1); assert.equal(fila[0].agente, undefined, 'proposta da Revy');
  assert.equal(existsSync(arquivoCrons(r.raiz)) && readFileSync(arquivoCrons(r.raiz), 'utf8').includes('Resumir as notícias'), false, 'nada criado sem o Criar');
  await foto(r.p, 'revy-rotina-1440.png');
  await card.locator('button', { hasText: 'Criar' }).click();
  await r.p.locator('.cv-rotina-feita').waitFor();
  assert.deepEqual(r.posts.find((x) => x.url === '/api/fila/aprovar').corpo, { id: fila[0].id });
  const criadas = JSON.parse(readFileSync(arquivoCrons(r.raiz), 'utf8')).filter((c) => c.pedido === 'Resumir as notícias de IA do dia');
  assert.equal(criadas.length, 1); assert.equal(criadas[0].agente, undefined, 'rotina da Revy');
  assert.deepEqual(r.erros, []);
});

test('agente de id inventado: cartão de opções e de rotina como qualquer agente', sem, async (t) => {
  const r = await abrir(t, '/conversa?agente=zq-inventado-7', { respostas: [`Escolha.\n\n${bloco('opcoes', { pergunta: 'Qual?', opcoes: ['A', 'B'] })}\n\n${ROTINA}`] });
  await r.p.locator('#pedido').fill('oi');
  await r.p.locator('#enviar').click();
  await r.p.locator('#conversa .cv-perg').waitFor();
  await r.p.locator('.cv-rotina button', { hasText: 'Criar' }).waitFor();
  assert.equal((await pendentes(r.raiz))[0].agente, 'zq-inventado-7');
  assert.deepEqual(r.erros, []);
});

// Fotos da entrega (AGENTE_FOTOS=<pasta>): os cartões de opções e de rotina na conversa da Revy, claro e escuro, 1440 e 390.
test('fotos: Revy com o cartão de opções e o de rotina, claro e escuro, 1440 e 390', { ...sem, skip: !CHROME || !FOTOS, timeout: 120_000 }, async (t) => {
  for (const tema of ['claro', 'escuro']) for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const pergunta = `Posso deixar isso automático. Antes, um detalhe.\n\n${bloco('opcoes', { pergunta: 'Que horas você quer receber?', opcoes: ['7h', '8h', '9h'] })}`;
    const r = await abrir(t, '/conversa', { largura, altura, tema, respostas: [pergunta, `Combinado: de segunda a sexta, às 8h.\n\n${ROTINA}`] });
    await r.p.locator('#pedido').fill('quero as notícias de IA todo dia');
    await r.p.locator('#enviar').click();
    await r.p.locator('#conversa .cv-perg').waitFor();
    await foto(r.p, `revy-opcoes-${tema}-${largura}.png`);
    await r.p.locator('.cv-perg-opcao', { hasText: '8h' }).click();
    await r.p.locator('.cv-rotina button', { hasText: 'Criar' }).waitFor();
    await r.p.evaluate(() => { const c = document.getElementById('conversa'); c.scrollTo({ top: c.scrollHeight }); });
    await foto(r.p, `revy-rotina-${tema}-${largura}.png`);
    assert.deepEqual(r.erros, []);
  }
});

test('agente novo sem modelo nenhum: não pede a primeira fala, mostra um aviso só e a apresentação fica para depois', sem, async (t) => {
  const aviso = 'Conecte um modelo no passo DeepSeek ou no passo Claude de Configurações.';
  const r = await abrir(t, '/conversa?agente=noticias', { respostas: [SAUDACAO], aviso });
  await r.p.locator('#agente-motivo', { hasText: 'Conecte um modelo' }).waitFor();
  await r.p.waitForTimeout(500);
  assert.deepEqual(r.posts.filter((x) => x.url.endsWith('/mensagem')), []);
  assert.equal((await r.p.locator('body').innerText()).split('Conecte um modelo').length - 1, 1);
  assert.equal(JSON.parse(readFileSync(arquivoAgentes(r.raiz), 'utf8')).agentes.noticias.faltaSeApresentar, true);
});
