// Trace do turno e pílula de Memória na conversa, com servidor real e Chrome. Um turno de 36 s pelo caminho de verdade
// (eventos do motor no arquivo de passos -> painel ao vivo -> mensagem gravada): 4 chamadas ao modelo, 5 ferramentas,
// duas em paralelo, uma que falhou e uma espera. Claro e escuro, 1440 e 390. Fotos: TRACE_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registrarPasso } from '../../ops/agente/passos.mjs';

const CHROME = encontrarChrome();
const FOTOS = process.env.TRACE_FOTOS;
const sem = { skip: !CHROME, timeout: 120_000 };
const T = Date.parse('2026-12-17T15:00:00Z');
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let navegador;
test.after(async () => { await navegador?.close(); });
const foto = async (alvo, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await alvo.screenshot({ path: join(FOTOS, nome) }); };
const anotei = (texto) => ({ rotulo: 'Anotando uma preferência', ms: 12, ok: true, detalhe: texto, anotei: texto });
const BANCO = [
  { id: ID(1), titulo: 'Fechamento antigo', agente: 'financas', mensagens: [{ role: 'user', texto: 'fecha o mês' }, { role: 'assistant', texto: 'Fechei o mês: R$ 18.420,00 de entrada.', duracao: 21_000, passos: [{ rotulo: 'Lendo as anotações', ms: 1200, ok: true, detalhe: 'USER.md' }, { texto: 'Agora a planilha.', ok: true }, { rotulo: 'Olhando o Drive', ms: 6400, ok: true, detalhe: 'Fechamento 2026' }, { rotulo: 'Rodando um comando', ms: 2100, ok: false, detalhe: 'node somar.mjs' }] }] },
  { id: ID(2), titulo: 'Com três anotações', agente: 'financas', mensagens: [{ role: 'user', texto: 'daqui pra frente: sem emoji, curto e em reais' }, { role: 'assistant', texto: 'Combinado, vou responder assim daqui em diante.', passos: [anotei('prefere resposta curta, no máximo cinco linhas'), anotei('sem emoji nas respostas'), anotei('valores sempre em reais, com centavos')] }] },
  { id: ID(3), titulo: 'Com uma anotação', agente: 'financas', mensagens: [{ role: 'user', texto: 'sem tabela' }, { role: 'assistant', texto: 'Certo.', passos: [anotei('sem tabela, só lista')] }] },
];

// O turno de 36 s, em ms depois do começo. [evento, quando].
const S = (s) => Math.round(s * 1000);
function gravarTurno(estado, sessao, { parcial = false, etapa, erro = 'error: failed to push some refs' } = {}) {
  const ev = (e, s) => registrarPasso(estado, sessao, e, { agora: T + S(s) });
  const modelo = (n, de, ate, uso, texto) => {
    ev({ tipo: 'modelo', fase: 'inicio', id: `modelo-${n}`, desde: T + S(de) }, de);
    ev({ tipo: 'modelo', fase: 'fim', id: `modelo-${n}`, desde: T + S(de), ms: S(ate - de), ...uso }, ate);
    if (texto) ev({ tipo: 'texto', texto }, ate);
  };
  const tool = (id, rotulo, detalhe, de, ate, ok = true) => {
    ev({ tipo: 'passo', fase: 'inicio', id, tool: 'x', rotulo, detalhe }, de);
    return () => ev({ tipo: 'passo', fase: 'fim', id, tool: 'x', rotulo, ms: S(ate - de), desde: T + S(de), ok, saida: ok ? 'ok' : erro }, ate);
  };
  ev({ tipo: 'inicio' }, 0);
  if (etapa) ev({ tipo: 'etapa', etapa }, 0);
  modelo(1, 0.4, 3.4, { entrada: 12_400, saida: 310, cacheLido: 40_100 }, 'Vou ver as anotações e o que chegou hoje.');
  tool('a', 'Lendo as anotações', 'USER.md', 3.6, 4.5)();
  modelo(2, 4.7, 7.2, { entrada: 13_900, saida: 420, cacheLido: 38_000 }, 'Olho o e-mail e a agenda ao mesmo tempo.');
  const gmail = tool('b', 'Olhando o Gmail', 'is:unread newer_than:1d', 7.4, 16.3);
  const agenda = tool('c', 'Olhando a agenda', 'hoje, 17 dez', 7.5, 9.6);
  agenda(); gmail();
  modelo(3, 16.5, 18.0, { entrada: 14_800, saida: 260, cacheLido: 39_500 }, 'Subo o resumo para o repositório.');
  tool('d', 'Rodando um comando', 'git push origin resumo-do-dia', 18.2, 19.4, false)();
  if (parcial) { tool('e', 'Esperando as partes', '', 19.6, 25.6); return; } // a espera ainda roda
  tool('e', 'Esperando as partes', '2 de 2 partes voltaram', 19.6, 25.6)();
  modelo(4, 27.5, 35.6, { entrada: 13_100, saida: 1_190, cacheLido: 40_500 });
  ev({ tipo: 'resumo', ms: 36_000, chamadas: 4, ferramentas: 5, erros: 1, entrada: 54_200, saida: 2_180, cacheLido: 158_100, cacheEscrito: 0 }, 36);
  ev({ tipo: 'fim', ok: true }, 36);
}

async function subir(t, { largura = 1440, altura = 900, escuro = false, parcial = false, caminho = '/conversa?agente=financas', antes } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'trace-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado/openclaw', 'Projects', 'Spaces', 'privado/ana/agentes/financas']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos: {} }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { revy: { nome: 'Revy', personagem: 'revy', contas: 'todas' }, financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida das contas.', instrucoes: '', contas: [], criadoEm: '2026-12-01T00:00:00Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const estado = join(raiz, 'estado', 'openclaw');
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => { gravarTurno(estado, a.conversa, { parcial }); await new Promise((ok) => setTimeout(ok, parcial ? 6000 : 2200)); return { mensagem: 'Hoje chegaram 14 e-mails e a agenda tem 3 reuniões. O push do resumo falhou: o repositório recusou.', custo: 0.25, modelo: a.escolha?.modelo, uso: null }; } };
  antes?.(estado);
  const conversas = { ocultar: async () => ({ ocultas: 0 }), donaDe: async () => 'ana', daPessoa: async (id) => ({ id, agente: 'financas' }), registrar: async () => ({}),
    salvar: async (q, c) => ({ id: c.id, quando: new Date(T).toISOString() }),
    listar: async (q, o = {}) => (o.agente === 'financas' ? BANCO : []).map((c) => ({ ...c, quando: new Date(T).toISOString() })) };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, env: { OPENCODE_API_KEY: 'k' }, agente, conversas, estadoOpenClaw: estado, regenerarConfig: async () => {}, sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', timezoneId: 'America/Sao_Paulo' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  if (escuro) await ctx.addInitScript(() => { localStorage.setItem('revy-tema', 'dark'); });
  const p = await ctx.newPage();
  const erros = [], posts = [];
  p.on('pageerror', (x) => erros.push(x.message));
  p.on('request', (r) => { if (r.method() === 'POST') posts.push({ url: new URL(r.url()).pathname, corpo: JSON.parse(r.postData() || '{}') }); });
  await p.goto(url + caminho);
  await p.locator('#workspace:not(.carregando)').waitFor();
  return { p, erros, posts };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function mandarTurno(r) {
  await r.p.locator('#pedido').fill('o que chegou hoje? sobe o resumo');
  await r.p.locator('#enviar').click();
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.pending'), null, { timeout: 30_000 });
  await r.p.locator('.cv-msg.assistant:not(.digitando) .cv-cartao-trace').waitFor(); // o ao vivo some quando a resposta entra
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'));
}

for (const [nome, opcoes] of [['claro-desktop', {}], ['escuro-desktop', { escuro: true }], ['claro-390', { largura: 390, altura: 844 }], ['escuro-390', { largura: 390, altura: 844, escuro: true }]]) {
  test(`trace ${nome}: o turno ao vivo vira o botão Trace; a janela mostra números, a linha do tempo e a legenda`, sem, async (t) => {
    const r = await subir(t, opcoes);
    const celular = opcoes.largura === 390;
    await mandarTurno(r);
    const msg = r.p.locator('.cv-msg.assistant').last();
    await msg.scrollIntoViewIfNeeded();
    await foto(celular ? r.p : msg, `linha-${nome}.png`);
    // O que foi gravado com a mensagem: o início de cada passo e as chamadas, para o Trace depois de recarregar.
    const gravada = r.posts.filter((x) => x.url === '/api/conversas/salvar').at(-1).corpo.mensagens.at(-1);
    assert.deepEqual(gravada.passos.filter((p) => p.rotulo).map((p) => p.ini), [3600, 7400, 7500, 18_200, 19_600]);
    assert.equal(gravada.trace.modelos.length, 4);
    assert.equal(gravada.trace.resumo.cacheLido, 158_100);

    const botao = r.p.locator('.cv-msg.assistant:not(.digitando) .cv-cartao-trace');
    await botao.click();
    const janela = r.p.locator('dialog.tr[open]');
    await janela.waitFor();
    assert.deepEqual(await janela.locator('.tr-num dt').evaluateAll((l) => l.map((d) => (d.querySelector('.tr-longo') ?? d).textContent)), ['Duração', 'Custo', 'Tokens', 'Entrada em cache', 'Chamadas ao modelo', 'Chamadas de ferramenta', 'Erros']);
    assert.deepEqual(await janela.locator('.tr-num dd').allTextContents(), ['36s', 'US$ 0,25', '214 mil', '158 mil', '4', '5', '1']);
    assert.equal(await janela.locator('.tr-linha').count(), 9);
    assert.deepEqual(await janela.locator('.tr-lento').allTextContents(), ['Mais lento']);
    assert.equal(await janela.locator('.tr-linha.falhou .tr-rotulo').innerText(), 'Rodando um comando');
    // O comando aparece na linha, embaixo do rótulo; no celular (coluna de 148px) só no bloco aberto.
    const cmd = janela.locator('.tr-linha.falhou .tr-detalhe');
    assert.equal(await cmd.textContent(), 'git push origin resumo-do-dia');
    assert.equal(await cmd.isVisible(), !celular);
    if (!celular) assert.equal(await janela.locator('.tr-linha', { hasText: 'Olhando o Gmail' }).locator('.tr-detalhe').innerText(), 'is:unread newer_than:1d');
    assert.equal(await janela.locator('.tr-mae .tr-rotulo').innerText(), 'Finanças');
    assert.deepEqual(await janela.locator('.tr-marca').allInnerTexts(), ['0s', '10s', '20s', '30s']);
    // Os dois em paralelo se sobrepõem na faixa.
    const caixa = async (texto) => janela.locator('.tr-linha', { hasText: texto }).locator('.tr-barra').boundingBox();
    const [g, a] = [await caixa('Olhando o Gmail'), await caixa('Olhando a agenda')];
    assert.ok(a.x < g.x + g.width && a.x > g.x, 'a agenda começa dentro do Gmail');
    assert.equal(await semRolagem(r.p), true);
    if (celular) {
      const rola = await janela.locator('.tr-rola').evaluate((e) => [e.scrollWidth, e.clientWidth]);
      assert.ok(rola[0] > rola[1], 'a linha do tempo rola de lado dentro da folha');
      const fundo = await janela.locator('.tr-caixa').boundingBox();
      assert.ok(Math.abs(fundo.y + fundo.height - 844) <= 1, 'a folha encosta no pé da tela');
    }
    await foto(r.p, `janela-${nome}.png`);
    if (celular) {
      await janela.locator('.tr-rola').evaluate((e) => { e.scrollLeft = e.scrollWidth; });
      await foto(r.p, `janela-${nome}-rolada.png`);
      await janela.locator('.tr-rola').evaluate((e) => { e.scrollLeft = 0; });
    }
    // Ctrl+F vai para a busca; a busca filtra; Esc fecha e devolve o foco ao botão.
    await r.p.keyboard.press('Control+f');
    assert.equal(await r.p.evaluate(() => document.activeElement?.closest('.tr-busca') !== null), true);
    await r.p.keyboard.type('agenda');
    assert.deepEqual(await janela.locator('.tr-linha:visible .tr-rotulo').allInnerTexts(), ['Olho o e-mail e a agenda ao mesmo tempo.', 'Olhando a agenda']);
    if (!celular) await foto(r.p, `busca-${nome}.png`);
    await r.p.keyboard.press('Control+a'); await r.p.keyboard.type('nada disso');
    assert.equal(await janela.locator('.tr-vazio').isVisible(), true);
    await r.p.keyboard.press('Escape');
    await r.p.locator('dialog.tr').waitFor({ state: 'detached' });
    assert.equal(await r.p.evaluate(() => document.activeElement?.classList.contains('cv-cartao-trace')), true);
    assert.deepEqual(r.erros, []);
  });
}

for (const [nome, opcoes] of [['claro', {}], ['escuro', { escuro: true }]]) {
  test(`memória ${nome}: a pílula diz quantas o agente salvou, fica recolhida e abre a lista`, sem, async (t) => {
    const r = await subir(t, opcoes);
    await r.p.locator('.hist-titulo', { hasText: 'Com três anotações' }).click();
    const pilula = r.p.locator('.cv-memoria');
    await pilula.waitFor();
    assert.equal(await pilula.locator('summary').innerText(), 'Memória: 3 salvas');
    assert.equal(await pilula.locator('ul').isVisible(), false);
    const msg = r.p.locator('.cv-msg.assistant').last();
    await foto(msg, `memoria-fechada-${nome}.png`);
    await pilula.locator('summary').click();
    assert.deepEqual(await pilula.locator('.cv-memoria-fato').allInnerTexts(), ['prefere resposta curta, no máximo cinco linhas', 'sem emoji nas respostas', 'valores sempre em reais, com centavos']);
    assert.deepEqual(await pilula.locator('.cv-memoria-salvo').allInnerTexts(), ['Salvo', 'Salvo', 'Salvo']);
    await foto(msg, `memoria-aberta-${nome}.png`);
    await r.p.locator('.hist-titulo', { hasText: 'Com uma anotação' }).click();
    await r.p.locator('.cv-memoria summary', { hasText: 'Memória: 1 salva' }).waitFor();
    // Mensagem antiga, sem início medido: o Trace desenha em sequência e diz isso.
    await r.p.locator('.hist-titulo', { hasText: 'Fechamento antigo' }).click();
    await r.p.locator('.cv-cartao-trace').click();
    const janela = r.p.locator('dialog.tr[open]');
    await janela.waitFor();
    assert.match(await janela.locator('.tr-nota').innerText(), /inícios não foram medidos/);
    assert.equal(await janela.locator('.tr-num dt').first().innerText(), 'Soma dos passos');
    await foto(r.p, `antigo-${nome}.png`);
    assert.deepEqual(r.erros, []);
  });
}

// ---- 19 dez: Trace em tudo. O turno ao vivo já abre o Trace (parcial, que se atualiza) e a resposta gravada sem passos
// (rotina, etapa da esteira) ganha o do turno que o motor gravou para a conversa. ----
const VARIANTES = [['claro-1440', {}], ['escuro-1440', { escuro: true }], ['claro-390', { largura: 390, altura: 844 }], ['escuro-390', { largura: 390, altura: 844, escuro: true }]];
for (const [nome, opcoes] of VARIANTES) test(`trace ao vivo ${nome}: o cartão do turno que roda tem o botão Trace; a janela diz "ao vivo" e mostra o passo que ainda roda`, sem, async (t) => {
  const r = await subir(t, { ...opcoes, parcial: true });
  await r.p.locator('#pedido').fill('o que chegou hoje?');
  await r.p.locator('#enviar').click();
  const botao = r.p.locator('.cv-msg.digitando .cv-cartao-trace');
  await botao.waitFor({ timeout: 8000 });
  await botao.click();
  const janela = r.p.locator('dialog.tr[open]');
  await janela.waitFor();
  assert.equal(await janela.locator('#tr-titulo').innerText(), 'Trace · ao vivo');
  assert.ok((await janela.locator('.tr-rotulo').allInnerTexts()).includes('Esperando as partes'), 'o passo aberto entra com o tempo até agora');
  await foto(r.p, `ao-vivo-${nome}.png`);
  await r.p.keyboard.press('Escape');
  assert.deepEqual(r.erros, []);
});

for (const [nome, opcoes] of VARIANTES) test(`trace de resposta gravada sem passos ${nome} (etapa ou rotina): o turno gravado para a conversa vira a linha com Trace`, sem, async (t) => {
  const SEM = { id: ID(4), titulo: 'Etapa do card', agente: 'financas', mensagens: [{ role: 'user', texto: 'faça', quando: T - 1000 }, { role: 'assistant', texto: 'Pronto: subi o resumo.', quando: T + 36_500 }] };
  BANCO.push(SEM); t.after(() => BANCO.splice(BANCO.indexOf(SEM), 1));
  const r = await subir(t, { ...opcoes, caminho: `/conversa?agente=financas&abrir=${ID(4)}`, antes: (estado) => gravarTurno(estado, ID(4), { etapa: 'dev' }) });
  const linha = r.p.locator('.cv-msg.assistant .cv-cartao');
  await linha.waitFor();
  assert.match(await linha.locator('.cv-cartao-frase').innerText(), /^Fazer · 5 passos/);
  await linha.locator('.cv-cartao-trace').click();
  const janela = r.p.locator('dialog.tr[open]');
  await janela.waitFor();
  assert.equal(await janela.locator('#tr-titulo').innerText(), 'Trace · Fazer');
  assert.equal(await janela.locator('.tr-linha').count(), 9);
  await foto(r.p, `gravada-sem-passos-${nome}.png`);
  await r.p.keyboard.press('Escape');
  await foto(r.p, `gravada-linha-${nome}.png`);
  assert.deepEqual(r.erros, []);
});

// O comando que falhou e por quê (pedido de 19 dez: "Rodando um comando" falhou depois de 5 min e não dava para saber qual
// nem o erro). A etapa lida do motor traz a saída do passo que falhou; ela entra só como texto (uma saída com <img onerror>
// e <script> não roda nada).
const ERRO_HOSTIL = 'npm ERR! code ELIFECYCLE\n<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>\nError: Command failed after 5 min 52s';
for (const [nome, opcoes] of VARIANTES) test(`trace ${nome}: clicar no passo que falhou abre o comando inteiro e a saída do erro, só como texto`, sem, async (t) => {
  const SEM = { id: ID(5), titulo: 'Conferir do card', agente: 'financas', mensagens: [{ role: 'user', texto: 'confere', quando: T - 1000 }, { role: 'assistant', texto: 'Conferi: o push falhou.', quando: T + 36_500 }] };
  BANCO.push(SEM); t.after(() => BANCO.splice(BANCO.indexOf(SEM), 1));
  const r = await subir(t, { ...opcoes, caminho: `/conversa?agente=financas&abrir=${ID(5)}`, antes: (estado) => gravarTurno(estado, ID(5), { etapa: 'review', erro: ERRO_HOSTIL }) });
  const celular = opcoes.largura === 390;
  await r.p.locator('.cv-msg.assistant .cv-cartao-trace').click();
  const janela = r.p.locator('dialog.tr[open]');
  await janela.waitFor();
  // Os tokens de saída do resumo chegam pela rota da etapa (antes ela os tirava junto com a saída das ferramentas).
  assert.equal(await janela.locator('.tr-num', { hasText: 'Tokens' }).locator('dd').innerText(), '214 mil');
  const linha = janela.locator('.tr-linha.falhou');
  const botao = linha.locator('.tr-passo');
  assert.equal(await botao.getAttribute('aria-expanded'), 'false');
  // Clique na linha do tempo da linha também abre.
  await linha.locator('.tr-faixa').click({ position: { x: 5, y: 10 } });
  assert.equal(await botao.getAttribute('aria-expanded'), 'true');
  const bloco = linha.locator('.tr-det');
  await bloco.waitFor();
  assert.deepEqual(await bloco.locator('.tr-det-titulo').allInnerTexts(), ['COMANDO', 'SAÍDA DO ERRO']);
  const [comando, saida] = await bloco.locator('.tr-det-texto').allTextContents();
  assert.equal(comando, 'git push origin resumo-do-dia');
  assert.equal(saida, ERRO_HOSTIL);
  assert.equal(await bloco.locator('img, script').count(), 0, 'a saída não vira HTML');
  assert.equal(await r.p.evaluate(() => window.__xss), undefined);
  assert.equal(await semRolagem(r.p), true);
  const caixa = await bloco.boundingBox();
  assert.ok(caixa.x >= 0 && caixa.x + caixa.width <= (celular ? 390 : 1440) + 1, 'o bloco cabe na largura');
  // Passo que deu certo não traz saída (a rota só manda a do erro).
  await janela.locator('.tr-linha', { hasText: 'Lendo as anotações' }).locator('.tr-passo').click();
  assert.deepEqual(await janela.locator('.tr-linha', { hasText: 'Lendo as anotações' }).locator('.tr-det-titulo').allInnerTexts(), ['ARQUIVO']);
  await janela.locator('.tr-linha', { hasText: 'Lendo as anotações' }).locator('.tr-passo').click();
  await bloco.scrollIntoViewIfNeeded();
  await foto(r.p, `aberto-${nome}.png`);
  // Teclado: Enter fecha, Espaço abre de novo.
  await botao.focus(); await r.p.keyboard.press('Enter');
  assert.equal(await botao.getAttribute('aria-expanded'), 'false'); assert.equal(await bloco.isVisible(), false);
  await r.p.keyboard.press(' ');
  assert.equal(await botao.getAttribute('aria-expanded'), 'true');
  // A busca acha pelo comando.
  await r.p.keyboard.press('Control+f'); await r.p.keyboard.type('resumo-do-dia');
  assert.deepEqual(await janela.locator('.tr-linha:visible .tr-rotulo').allInnerTexts(), ['Rodando um comando']);
  assert.deepEqual(r.erros, []);
});
