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
import { GRAVADOR, analisarQuadros } from './gravador-de-quadros.mjs';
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

async function subir(t, { largura = 1440, altura = 900, escuro = false, parcial = false, caminho = '/conversa?agente=financas', antes, turno, agenteDaConversa = 'financas', idioma = 'pt', tecnico = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'trace-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado/openclaw', 'Projects', 'Spaces', 'privado/ana/agentes/financas', 'config/perfis']) await mkdir(join(raiz, d), { recursive: true });
  if (tecnico || idioma !== 'pt') await writeFile(join(raiz, 'config', 'perfis', 'ana.json'), JSON.stringify({ idioma, tecnico }));
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos: {} }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  // `teste-novo`: um agente que só existe nesta fixture. O cartão e o Trace saem do caminho comum, sem nada por nome de agente.
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { revy: { nome: 'Revy', personagem: 'revy', contas: 'todas' }, financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida das contas.', instrucoes: '', contas: [], criadoEm: '2026-12-01T00:00:00Z' }, 'teste-novo': { nome: 'Teste Novo', personagem: 'financas', faz: 'Agente criado agora.', instrucoes: '', contas: [], criadoEm: '2026-12-19T00:00:00Z' }, 'oficina-q7': { nome: 'Oficina Q7', personagem: 'trabalho', cor: '#2F9E6E', faz: 'Agente de id inventado.', instrucoes: '', contas: [], criadoEm: '2026-12-19T00:00:00Z' } } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const estado = join(raiz, 'estado', 'openclaw');
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => { if (turno) return turno(estado, a); gravarTurno(estado, a.conversa, { parcial }); await new Promise((ok) => setTimeout(ok, parcial ? 6000 : 2200)); return { mensagem: 'Hoje chegaram 14 e-mails e a agenda tem 3 reuniões. O push do resumo falhou: o repositório recusou.', custo: 0.25, modelo: a.escolha?.modelo, uso: null }; } };
  antes?.(estado);
  const conversas = { ocultar: async () => ({ ocultas: 0 }), donaDe: async () => 'ana', daPessoa: async (id) => ({ id, agente: BANCO.find((c) => c.id === id)?.agente ?? agenteDaConversa }), registrar: async () => ({}),
    salvar: async (q, c) => ({ id: c.id, quando: new Date(T).toISOString() }),
    listar: async (q, o = {}) => BANCO.filter((c) => c.agente === o.agente).map((c) => ({ ...c, quando: new Date(T).toISOString() })) };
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

// ---- 19 dez: cartão e Trace em toda resposta, de todo modelo, motor e agente. ----
// Gateway (DeepSeek ou Ember pelo OpenClaw): o fim da chamada ao modelo, o resumo e o `fim` saem de hooks que o OpenClaw não
// espera (llm_output, agent_end), então chegam ao arquivo de passos depois da resposta. Aqui eles são gravados 400 ms depois.
const DEPOIS_DA_RESPOSTA = 400;
function turnoDoGateway({ tool = false } = {}) {
  return async (estado, a) => {
    const t0 = Date.now(), ev = (e, ms) => registrarPasso(estado, a.conversa, e, { agora: t0 + ms });
    ev({ tipo: 'inicio' }, 0);
    ev({ tipo: 'modelo', fase: 'inicio', id: 'modelo-1', desde: t0 + 200 }, 200);
    if (tool) {
      ev({ tipo: 'modelo', fase: 'fim', id: 'modelo-1', desde: t0 + 200, ms: 1300, entrada: 30, saida: 20, cacheLido: 14_500 }, 1500);
      ev({ tipo: 'passo', fase: 'inicio', id: 'c1', tool: 'read', rotulo: 'Lendo as anotações', detalhe: 'USER.md' }, 1600);
      ev({ tipo: 'passo', fase: 'fim', id: 'c1', tool: '', rotulo: 'Lendo as anotações', ms: 1200, desde: t0 + 1600, ok: true, saida: 'ok' }, 2800);
      ev({ tipo: 'modelo', fase: 'inicio', id: 'modelo-2', desde: t0 + 2900 }, 2900);
    }
    await new Promise((ok) => setTimeout(ok, 1500));
    setTimeout(() => {
      const n = tool ? 2 : 1, de = tool ? 2900 : 200;
      ev({ tipo: 'modelo', fase: 'fim', id: `modelo-${n}`, desde: t0 + de, ms: 1600, entrada: 40, saida: 12, cacheLido: 15_000, cacheEscrito: 200 }, de + 1600);
      ev({ tipo: 'resumo', ms: de + 1700, chamadas: n, ferramentas: tool ? 1 : 0, erros: 0, entrada: tool ? 70 : 40, saida: tool ? 32 : 12, cacheLido: tool ? 29_500 : 15_000, cacheEscrito: 200 }, de + 1700);
      ev({ tipo: 'fim', ok: true }, de + 1700);
    }, DEPOIS_DA_RESPOSTA);
    return { mensagem: tool ? 'Li suas anotações: nada pendente.' : 'Oi! Em que posso ajudar?', modelo: 'opencode-go/deepseek-v4.1-flash', uso: null };
  };
}
const NOVO = '/conversa?agente=teste-novo';
async function mandar(r, texto) {
  await r.p.locator('#pedido').fill(texto);
  await r.p.locator('#enviar').click();
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.pending') && !document.querySelector('.cv-msg.digitando'), null, { timeout: 30_000 });
  return r.p.locator('.cv-msg.assistant').last();
}

for (const [nome, opcoes] of VARIANTES) test(`trace ${nome}: "oi" ao DeepSeek pelo gateway, num agente novo, tem o cartão com Ver passos e Trace, mesmo com o fim chegando depois da resposta`, sem, async (t) => {
  const r = await subir(t, { ...opcoes, caminho: NOVO, agenteDaConversa: 'teste-novo', turno: turnoDoGateway() });
  const msg = await mandar(r, 'oi');
  const card = msg.locator('.cv-cartao');
  await card.waitFor();
  assert.equal(await card.locator('.cv-cartao-frase').innerText(), '1 passo');
  assert.equal(await card.locator('.cv-cartao-trace').count(), 1);
  // O que vai para o banco: a chamada com início, tempo, tokens e cache, e o resumo; nenhum passo inventado.
  const gravada = r.posts.filter((x) => x.url === '/api/conversas/salvar').at(-1).corpo.mensagens.at(-1);
  assert.equal(gravada.passos, undefined);
  assert.deepEqual(gravada.trace.modelos.map(({ ms, entrada, saida, cacheLido, cacheEscrito }) => [ms, entrada, saida, cacheLido, cacheEscrito]), [[1600, 40, 12, 15_000, 200]]);
  assert.equal(gravada.trace.resumo.chamadas, 1);
  await msg.scrollIntoViewIfNeeded();
  await foto(opcoes.largura === 390 ? r.p : msg, `oi-linha-${nome}.png`);
  await card.locator('.cv-cartao-frase').click();
  const passo = card.locator('.cv-passo');
  await passo.first().waitFor();
  assert.deepEqual(await passo.locator('.cv-passo-nome').allInnerTexts(), ['Chamada ao modelo']);
  assert.equal(await passo.locator('.cv-passo-tempo').innerText(), '1,6 s');
  assert.equal(await passo.locator('.cv-passo-detalhe').innerText(), '15,2 mil de entrada (15 mil do cache), 12 de saída');
  await foto(opcoes.largura === 390 ? r.p : msg, `oi-passos-${nome}.png`);
  await card.locator('.cv-cartao-trace').click();
  const janela = r.p.locator('dialog.tr[open]');
  await janela.waitFor();
  assert.equal(await janela.locator('.tr-mae .tr-rotulo').innerText(), 'Teste Novo');
  assert.deepEqual(await janela.locator('.tr-rotulo').allInnerTexts(), ['Teste Novo', 'Chamada ao modelo']);
  assert.equal(await janela.locator('.tr-num', { hasText: 'Tokens' }).locator('dd').innerText(), '15,3 mil');
  assert.equal(await janela.locator('.tr-num', { hasText: 'cache' }).locator('dd').innerText(), '15 mil');
  assert.equal(await semRolagem(r.p), true);
  await foto(r.p, `oi-trace-${nome}.png`);
  assert.deepEqual(r.erros, []);
});

for (const [nome, opcoes] of VARIANTES) test(`trace ${nome}: DeepSeek pelo gateway com ferramenta mostra o passo da ferramenta e as duas chamadas no Trace`, sem, async (t) => {
  const r = await subir(t, { ...opcoes, caminho: NOVO, agenteDaConversa: 'teste-novo', turno: turnoDoGateway({ tool: true }) });
  const msg = await mandar(r, 'tem algo pendente?');
  const card = msg.locator('.cv-cartao');
  await card.waitFor();
  assert.equal(await card.locator('.cv-cartao-frase').innerText(), '1 passo');
  await card.locator('.cv-cartao-frase').click();
  await card.locator('.cv-passo').first().waitFor();
  assert.deepEqual(await card.locator('.cv-passo-nome').allInnerTexts(), ['Lendo as anotações']);
  await foto(opcoes.largura === 390 ? r.p : msg, `tool-passos-${nome}.png`);
  await card.locator('.cv-cartao-trace').click();
  const janela = r.p.locator('dialog.tr[open]');
  await janela.waitFor();
  assert.deepEqual(await janela.locator('.tr-rotulo').allInnerTexts(), ['Teste Novo', 'Chamada ao modelo', 'Lendo as anotações', 'Chamada ao modelo']);
  assert.equal(await janela.locator('.tr-num', { hasText: 'Chamadas ao modelo' }).locator('dd').innerText(), '2');
  await foto(r.p, `tool-trace-${nome}.png`);
  assert.deepEqual(r.erros, []);
});

// Resposta já gravada, de qualquer motor: a do Claude Code com DeepSeek ou Ember (usage zerado, só o tempo) e a do Claude
// (com tokens). E a de rotina, sem passos, que acha o turno só do modelo no arquivo do motor.
test('trace: resposta curta gravada do Claude Code (com e sem tokens) e de rotina sem passos ganham o cartão e o Trace', sem, async (t) => {
  const CC = { id: ID(6), titulo: 'Oi pelo Claude Code', agente: 'teste-novo', mensagens: [
    { role: 'user', texto: 'oi' }, { role: 'assistant', texto: 'Oi! (DeepSeek no Claude Code)', duracao: 2100, trace: { modelos: [{ ini: 100, ms: 1900 }], resumo: { ms: 2000, chamadas: 1, ferramentas: 0, erros: 0 } } },
    { role: 'user', texto: 'oi de novo' }, { role: 'assistant', texto: 'Oi! (Claude)', duracao: 2600, trace: { modelos: [{ ini: 150, ms: 2300, entrada: 4, cacheLido: 14_541, cacheEscrito: 200, saida: 148 }] } },
  ] };
  const ROTINA = { id: ID(7), titulo: 'Rotina das 8h', agente: 'teste-novo', mensagens: [{ role: 'user', texto: 'resumo do dia', quando: T - 1000 }, { role: 'assistant', texto: 'Nada novo hoje.', quando: T + 2500 }] };
  BANCO.push(CC, ROTINA); t.after(() => { BANCO.splice(BANCO.indexOf(CC), 1); BANCO.splice(BANCO.indexOf(ROTINA), 1); });
  const r = await subir(t, { caminho: `/conversa?agente=teste-novo&abrir=${ID(6)}`, agenteDaConversa: 'teste-novo', antes: (estado) => {
    const ev = (e, ms) => registrarPasso(estado, ID(7), e, { agora: T + ms });
    ev({ tipo: 'inicio' }, 0); ev({ tipo: 'modelo', fase: 'fim', id: 'modelo-1', desde: T + 300, ms: 1800, entrada: 50, saida: 30 }, 2100); ev({ tipo: 'resumo', ms: 2200, chamadas: 1, ferramentas: 0, erros: 0, entrada: 50, saida: 30 }, 2200); ev({ tipo: 'fim' }, 2200);
  } });
  const cartoes = r.p.locator('.cv-msg.assistant .cv-cartao');
  await cartoes.nth(1).waitFor();
  assert.deepEqual(await cartoes.locator('.cv-cartao-frase').allInnerTexts(), ['1 passo', '1 passo']);
  assert.equal(await r.p.locator('.cv-msg.assistant .cv-cartao-trace').count(), 2);
  await cartoes.nth(1).locator('.cv-cartao-frase').click();
  assert.equal(await cartoes.nth(1).locator('.cv-passo-detalhe').innerText(), '14,7 mil de entrada (14,5 mil do cache), 148 de saída');
  await cartoes.nth(0).locator('.cv-cartao-frase').click();
  assert.equal(await cartoes.nth(0).locator('.cv-passo-detalhe').count(), 0, 'sem tokens medidos, sem detalhe');
  await foto(r.p, 'gravadas-claude-code.png');
  await r.p.locator('.hist-titulo', { hasText: 'Rotina das 8h' }).click();
  const linha = r.p.locator('.cv-msg.assistant .cv-cartao');
  await linha.waitFor();
  assert.equal(await linha.locator('.cv-cartao-frase').innerText(), '1 passo');
  await linha.locator('.cv-cartao-trace').click();
  await r.p.locator('dialog.tr[open]').waitFor();
  assert.equal(await r.p.locator('dialog.tr .tr-num', { hasText: 'Tokens' }).locator('dd').innerText(), '80');
  assert.deepEqual(r.erros, []);
});

// O arquivo real da VPS (19 dez): o gateway da 2026.9.6 com o plugin anterior não gravava o fim da chamada ao modelo. O
// turno tem só inicio, a chamada aberta, o resumo (2,2 s, 1 chamada) e o fim, e o pensamento depois do fim. O cartão
// usa o resumo: "1 passo · tempo · Trace".
function turnoSemFimDaChamada() {
  return async (estado, a) => {
    const t0 = Date.now(), ev = (e, ms) => registrarPasso(estado, a.conversa, e, { agora: t0 + ms });
    ev({ tipo: 'inicio', run: 'r' }, 0);
    ev({ tipo: 'modelo', fase: 'inicio', id: 'modelo-1', desde: t0 + 1 }, 1);
    await new Promise((ok) => setTimeout(ok, 1500));
    ev({ tipo: 'resumo', ms: 2232, chamadas: 1, ferramentas: 0, erros: 0 }, 2233);
    ev({ tipo: 'fim', ok: true }, 2234);
    ev({ tipo: 'pensamento', texto: 'The user sent "teste" again...' }, 2242);
    return { mensagem: 'Teste recebido.', modelo: 'opencode-go/deepseek-v4.1-flash', uso: null };
  };
}
for (const [nome, opcoes] of VARIANTES) test(`trace ${nome}: "teste" ao DeepSeek com o arquivo real da VPS, sem o fim da chamada, tem cartão e Trace pelo resumo`, sem, async (t) => {
  const r = await subir(t, { ...opcoes, caminho: NOVO, agenteDaConversa: 'teste-novo', turno: turnoSemFimDaChamada() });
  const msg = await mandar(r, 'teste');
  const card = msg.locator('.cv-cartao');
  await card.waitFor();
  assert.equal(await card.locator('.cv-cartao-frase').innerText(), '1 passo');
  const gravada = r.posts.filter((x) => x.url === '/api/conversas/salvar').at(-1).corpo.mensagens.at(-1);
  assert.deepEqual(gravada.trace, { resumo: { ms: 2232, chamadas: 1, ferramentas: 0, erros: 0 } });
  await card.locator('.cv-cartao-frase').click();
  await card.locator('.cv-passo').first().waitFor();
  assert.deepEqual(await card.locator('.cv-passo-nome').allInnerTexts(), ['Chamada ao modelo']);
  assert.equal(await card.locator('.cv-passo-detalhe').innerText(), 'tempo do turno inteiro');
  await msg.scrollIntoViewIfNeeded();
  await foto(opcoes.largura === 390 ? r.p : msg, `sem-fim-passos-${nome}.png`);
  await card.locator('.cv-cartao-trace').click();
  const janela = r.p.locator('dialog.tr[open]');
  await janela.waitFor();
  assert.deepEqual(await janela.locator('.tr-rotulo').allInnerTexts(), ['Teste Novo', 'Chamada ao modelo']);
  assert.equal(await janela.locator('.tr-num', { hasText: 'Duração' }).locator('dd').innerText(), '2,2s');
  await foto(r.p, `sem-fim-trace-${nome}.png`);
  assert.deepEqual(r.erros, []);
});

// ---- 19 dez: o bloco de trabalho (mockup aprovado, variante "por tarefa"). O turno ao vivo mostra o rosto do agente
// respirando, a frase do momento e o detalhe; sem falas, a lista simples; com falas, os grupos. Vale para todo agente: um id
// inventado, que só existe nesta fixture, ganha o mesmo bloco. Fotos em 1920, 1440 e 390, claro e escuro. ----
const LARGURAS = [['1920', { largura: 1920, altura: 1000 }], ['1440', {}], ['390', { largura: 390, altura: 844 }]];
const TEMAS = [['claro', {}], ['escuro', { escuro: true }]];
// Um turno que fica rodando até `soltar()`: os eventos entram de uma vez e o último passo segue aberto.
function turnoPreso(eventos, resposta) {
  let soltar; const preso = new Promise((ok) => { soltar = ok; });
  const turno = async (estado, a) => {
    const ev = (e) => registrarPasso(estado, a.conversa, e, { agora: Date.now() });
    for (const e of eventos) ev(e);
    await preso;
    const aberto = eventos.findLast((e) => e.tipo === 'passo' && e.fase === 'inicio');
    if (aberto) ev({ tipo: 'passo', fase: 'fim', id: aberto.id, tool: 'x', rotulo: aberto.rotulo, ms: 2400, desde: Date.now() - 2400, ok: true, saida: 'ok' });
    ev({ tipo: 'fim', ok: true });
    return { mensagem: resposta, modelo: a.escolha?.modelo, uso: null };
  };
  return { turno, soltar: () => soltar() };
}
const PASSO = (id, rotulo, detalhe, ok = true, saida = 'ok') => [{ tipo: 'passo', fase: 'inicio', id, tool: 'x', rotulo, detalhe }, ...(ok === null ? [] : [{ tipo: 'passo', fase: 'fim', id, tool: 'x', rotulo, ms: 1300, desde: Date.now() - 1300, ok, saida }])];

// O painel nunca viu estas ferramentas: nem a do MCP inventado, nem a de um motor novo (sem `__`). Com os detalhes técnicos desligados
// o nome delas não aparece em lugar nenhum da página, rodando ou depois; ligados, aparece.
const INVENTADAS = ['mcp__lojinha__empacotar_pedido · 12', 'CarimbarNota · 9'], NOME_DELAS = /lojinha|empacotar|CarimbarNota/;
const tudoDaPagina = (p) => p.evaluate(() => document.body.innerText + [...document.querySelectorAll('#conversa *, dialog *')].flatMap((e) => ['title', 'aria-label'].map((a) => e.getAttribute(a) ?? '')).join(' ') + [...document.querySelectorAll('#conversa details, dialog *')].map((e) => e.textContent).join(' '));
for (const [idioma, textos] of [['pt', ['Trabalhando', 'Trabalhando…']], ['en', ['Working', 'Working…']]]) test(`ferramenta desconhecida (${idioma}): sem o nome dela ao vivo, na lista, depois e no Trace`, sem, async (t) => {
  const [feito, vivo] = textos, preso = turnoPreso([{ tipo: 'inicio' }, ...PASSO('a', 'Trabalhando', INVENTADAS[0]), ...PASSO('b', 'Trabalhando', INVENTADAS[1], null)], 'Pedido 12 pronto.');
  const r = await subir(t, { turno: preso.turno, idioma });
  await r.p.locator('#pedido').fill('empacota');
  await r.p.locator('#enviar').click();
  const bloco = r.p.locator('.cv-msg.digitando .cv-cartao.bt.ao-vivo');
  await bloco.locator('.cv-passo').nth(1).waitFor({ timeout: 8000 });
  assert.equal(await bloco.locator('.cv-cartao-frase').innerText(), vivo);
  assert.equal(await bloco.locator('.bt-det').isVisible(), false);
  assert.deepEqual(await bloco.locator('.cv-passo-nome').allInnerTexts(), [feito, vivo]);
  assert.doesNotMatch(await tudoDaPagina(r.p), NOME_DELAS);
  await foto(r.p, `desconhecida-viva-${idioma}.png`);
  preso.soltar();
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'), null, { timeout: 15_000 });
  await r.p.locator('.cv-msg.assistant .cv-cartao-trace').last().click();
  await r.p.locator('dialog.tr[open] .tr-linha').first().waitFor();
  assert.deepEqual(await r.p.locator('dialog.tr[open] .tr-filhos .tr-rotulo').allInnerTexts(), [feito, feito]);
  assert.doesNotMatch(await tudoDaPagina(r.p), NOME_DELAS);
  await foto(r.p, `desconhecida-trace-${idioma}.png`);
  assert.deepEqual(r.erros, []);
});
test('ferramenta desconhecida com os detalhes técnicos ligados: o nome aparece', sem, async (t) => {
  const preso = turnoPreso([{ tipo: 'inicio' }, ...PASSO('a', 'Trabalhando', INVENTADAS[0], null)], 'Pedido 12 pronto.');
  const r = await subir(t, { turno: preso.turno, tecnico: true });
  await r.p.locator('#pedido').fill('empacota');
  await r.p.locator('#enviar').click();
  await r.p.locator('.cv-msg.digitando .bt-det', { hasText: INVENTADAS[0] }).waitFor({ timeout: 8000 });
  preso.soltar();
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'), null, { timeout: 15_000 });
});

for (const [largura, tamanho] of LARGURAS) for (const [tema, cor] of TEMAS) test(`bloco ${largura} ${tema}: a Revy com poucos passos e sem falas trabalha com o rosto vivo, a frase e a lista simples`, sem, async (t) => {
  const preso = turnoPreso([{ tipo: 'inicio' }, ...PASSO('a', 'Olhando a agenda', 'domingo, 20 dez'), ...PASSO('b', 'Lendo o e-mail', 'não lidos · 9', null)], 'Amanhã você tem um almoço às 12h30 no Vila Nova. O contador pediu o extrato de novembro até segunda.');
  const r = await subir(t, { ...tamanho, ...cor, caminho: '/conversa', agenteDaConversa: null, turno: preso.turno });
  await r.p.locator('#pedido').fill('O que tenho amanhã?');
  await r.p.locator('#enviar').click();
  const bloco = r.p.locator('.cv-msg.digitando .cv-cartao.bt.ao-vivo');
  await bloco.locator('.cv-cartao-frase', { hasText: 'Lendo o e-mail…' }).waitFor({ timeout: 8000 });
  assert.equal(await bloco.locator('.bt-av.vivo .ag-av img').getAttribute('src'), '/personagens/revy-rosto.png');
  assert.equal(await bloco.locator('.bt-det').innerText(), 'não lidos · 9');
  assert.match(await bloco.locator('.cv-cartao-tempo').innerText(), /^\d+ s$/);
  // Aberto ao vivo, sem falas: a lista simples, sem grupos; o passo que roda brilha.
  await bloco.locator('.cv-passo').nth(1).waitFor();
  assert.equal(await bloco.locator('.bt-grupo').count(), 0);
  assert.deepEqual(await bloco.locator('.cv-passo-nome').allInnerTexts(), ['Olhando a agenda', 'Lendo o e-mail…']);
  assert.equal(await bloco.locator('.cv-passo.rodando .bt-brilho').count(), 1);
  assert.equal(await r.p.locator('.cv-msg.digitando .typing-dots').isVisible(), false, 'sem os três pontinhos soltos: eles ficam no rosto');
  assert.equal(await semRolagem(r.p), true);
  await foto(r.p, `bloco-revy-vivo-${largura}-${tema}.png`);
  preso.soltar();
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'), null, { timeout: 15_000 });
  const feito = r.p.locator('.cv-msg.assistant .cv-cartao.bt').last();
  await feito.waitFor();
  assert.equal(await feito.evaluate((e) => e.classList.contains('linha')), true);
  assert.equal(await feito.locator('.cv-cartao-frase').innerText(), '2 passos');
  assert.equal(await feito.locator('.bt-av.vivo').count(), 0, 'acabado, o rosto para');
  await foto(r.p, `bloco-revy-pronto-${largura}-${tema}.png`);
  assert.deepEqual(r.erros, []);
});

test('bloco: um agente de id inventado ganha o mesmo bloco, com o rosto dele, e as falas viram grupos que abrem e fecham', sem, async (t) => {
  const preso = turnoPreso([
    { tipo: 'inicio' }, { tipo: 'texto', texto: 'Entendendo o código.' }, ...PASSO('a', 'Lendo arquivos', 'site/publico/equipe.js'), ...PASSO('b', 'Procurando nos arquivos', '"paraCsv"'),
    { tipo: 'texto', texto: 'Testando.' }, ...PASSO('c', 'Rodando um comando', 'npm run lint', false, "41:7  error  'linhas' is assigned a value but never used"), ...PASSO('d', 'Rodando um comando', 'npm run lint', null),
  ], 'Pronto: o botão Exportar CSV está na Equipe.');
  const r = await subir(t, { caminho: '/conversa?agente=oficina-q7', agenteDaConversa: 'oficina-q7', turno: preso.turno });
  await r.p.locator('#pedido').fill('faz o botão de exportar');
  await r.p.locator('#enviar').click();
  const bloco = r.p.locator('.cv-msg.digitando .cv-cartao.bt.ao-vivo');
  await bloco.locator('.bt-grupo').nth(1).waitFor({ timeout: 8000 });
  assert.equal(await bloco.locator('.bt-av.vivo .ag-av img').getAttribute('src'), '/personagens/trabalho-rosto.png');
  // O comando vira frase de gente (resumo-comando.mjs): "npm run lint" é conferir o estilo; o cru fica no "ver comando".
  assert.equal(await bloco.locator('.cv-cartao-frase').innerText(), 'Conferindo o estilo do código…');
  const grupos = bloco.locator('.bt-grupo');
  assert.deepEqual(await grupos.locator(':scope > summary').allInnerTexts().then((l) => l.map((x) => x.replace(/\s+/g, ' ').trim())), ['Entendendo o código · 2 passos', 'Testando · 2 passos 1 falhou']);
  assert.deepEqual(await grupos.evaluateAll((l) => l.map((d) => d.open)), [false, true], 'só o grupo atual vem aberto');
  // O passo que falhou: pílula e "Ver erro" com a saída, só como texto.
  const erro = bloco.locator('.cv-passo.erro');
  assert.equal(await erro.locator('.bt-falhou').innerText(), 'falhou');
  await erro.locator('.cv-passo-saida > summary').click();
  assert.match(await erro.locator('.cv-passo-saida pre:not(.cv-passo-cmd)').innerText(), /never used/);
  assert.equal(await erro.locator('.cv-passo-saida pre.cv-passo-cmd').innerText(), '$ npm run lint');
  // Abrir o grupo feito e fechar o atual: a escolha fica nas leituras seguintes.
  await grupos.nth(0).locator(':scope > summary').click();
  await grupos.nth(1).locator(':scope > summary').click();
  await r.p.waitForTimeout(1600);
  assert.deepEqual(await bloco.locator('.bt-grupo').evaluateAll((l) => l.map((d) => d.open)), [true, false]);
  // Fechar o bloco inteiro deixa só a frase.
  await bloco.locator('.cv-cartao-topo').click();
  await bloco.locator('.cv-cartao-dentro').waitFor({ state: 'detached' });
  preso.soltar();
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'), null, { timeout: 15_000 });
  const feito = r.p.locator('.cv-msg.assistant .cv-cartao.bt').last();
  assert.equal(await feito.locator('.cv-cartao-frase').innerText(), '4 passos');
  assert.equal(await feito.locator('.cv-cartao-falhou').innerText(), '1 falhou');
  assert.deepEqual(r.erros, []);
});

// Caça de pisca (19 dez, noite): um turno inteiro, quadro a quadro, na Revy e num agente de id inventado. Os passos chegam, o
// agente fala no meio, um passo falha, a resposta entra e o bloco recolhe: nada some e volta, nada aparece duas vezes, quem
// está no fim continua no fim e nada cru (JSON, markdown, id) aparece.
for (const [quem, caminho, agenteDaConversa] of [['Revy', '/conversa', null], ['agente de id inventado', '/conversa?agente=oficina-q7', 'oficina-q7']]) for (const [largura, tamanho] of [['1440', {}], ['390', { largura: 390, altura: 844, escuro: true }]]) test(`bloco ${quem} ${largura}: o turno inteiro, do primeiro passo à resposta, sem pisca, sem pulo e sem repetir`, sem, async (t) => {
  const preso = turnoPreso([
    { tipo: 'inicio' }, { tipo: 'texto', texto: 'Olhando o que mudou.' }, ...PASSO('a', 'Lendo arquivos', 'site/publico/equipe.js'), ...PASSO('b', 'Rodando um comando', 'git diff --stat origin/main...HEAD | tail -30'),
    { tipo: 'texto', texto: 'Rodando os testes.' }, ...PASSO('c', 'Rodando um comando', 'node --test site/publico/a.test.mjs site/publico/b.test.mjs 2>&1 | tail -20', false, '✖ a.test.mjs › soma\n# fail 1'), ...PASSO('d', 'Rodando um comando', 'npm test', null),
  ], '**Pronto.** Um teste falhava por causa da soma; arrumei e os dois arquivos passam.');
  const r = await subir(t, { ...tamanho, caminho, agenteDaConversa, turno: preso.turno });
  await r.p.addInitScript(GRAVADOR); await r.p.reload(); await r.p.locator('#workspace:not(.carregando)').waitFor();
  await r.p.locator('#pedido').fill('confere os testes');
  await r.p.locator('#enviar').click();
  await r.p.locator('.cv-msg.digitando .cv-cartao.bt.ao-vivo .bt-grupo').nth(1).waitFor({ timeout: 8000 });
  await r.p.waitForTimeout(2200);
  preso.soltar();
  await r.p.waitForFunction(() => !document.querySelector('.cv-msg.digitando'), null, { timeout: 15_000 });
  await r.p.waitForTimeout(1500);
  const a = analisarQuadros(await r.p.evaluate(() => window.__quadros));
  assert.deepEqual(a.piscas, [], 'nada some e volta');
  assert.deepEqual(a.duplas, [], 'nada aparece duas vezes');
  assert.deepEqual(a.foraDoFim, [], 'quem está no fim continua no fim');
  assert.equal(a.cru, 0, 'sem JSON, markdown ou id cru');
  const feito = r.p.locator('.cv-msg.assistant:not(.digitando) .cv-cartao.bt');
  assert.equal(await feito.count(), 1);
  assert.equal(await feito.locator('.cv-cartao-frase').innerText(), '4 passos');
  assert.equal(await r.p.locator('.cv-msg.assistant:not(.digitando) .cv-corpo strong').innerText(), 'Pronto.');
  assert.equal(await semRolagem(r.p), true);
  assert.deepEqual(r.erros, []);
});
