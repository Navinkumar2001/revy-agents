// Mapa no servidor de verdade com 15 agentes: os rostos do anel não se cruzam e a busca acha o agente pelo nome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoComposioContas, arquivoCronsLog, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { versaoDaRotina } from '../../ops/aprovacao/rotinas.mjs';
import { criarServidor } from './server.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const PERSONAGENS = ['carreira', 'trabalho', 'financas', 'prospeccao', 'ideias', 'atendimento', 'agenda', 'vendas', 'divulgacao'];

async function subir(t, { agentes = 14, largura = 1920, altura = 1000, rotinas, nomes = [], falhas = [], movimento = false, skills = [] } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'mapa-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true } }));
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: {} }));
  await writeFile(join(raiz, '.env'), 'x');
  const lista = {};
  for (let i = 0; i < agentes; i++) {
    const id = i === 0 ? 'financas' : 'agente' + i;
    lista[id] = { nome: nomes[i] ?? (i === 0 ? 'Finanças' : 'Agente ' + i), personagem: i === 0 ? 'financas' : PERSONAGENS[i % PERSONAGENS.length], faz: i === 0 ? 'Cuida do <dinheiro>.' : 'Faz coisas.', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' };
  }
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: lista }));
  // cinco rotinas sem agente (giram em volta da Revy, espalhadas) e uma por agente
  // solta-1 tem um horário que o descritor não sabe dizer ("Horário personalizado").
  const crons = [1, 2, 3, 4, 5].map(i => ({ id: 'solta-' + i, pessoa: 'ana', horario: i === 1 ? '0 8 */2 * *' : '0 8 * * *' }));
  for (const id of Object.keys(lista)) crons.push({ id: 'de-' + id, pessoa: 'ana', agente: id, horario: '0 9 * * *' });
  await writeFile(join(raiz, relativo.crons), JSON.stringify(rotinas ?? crons));
  if (skills.length) await writeFile(join(raiz, 'SKILLS.md'), ['| Skill | Faz |', '|---|---|', ...skills.map(s => `| \`${s}\` | Faz ${s} |`), ''].join('\n'));
  if (falhas.length) await writeFile(arquivoCronsLog(raiz), falhas.map(id => JSON.stringify({ quando: new Date(Date.now() - 3600000).toISOString(), id, pessoa: 'ana', destino: 'rotinas', entregue: false, erro: 'entrega falhou' })).join('\n') + '\n');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); let ctx; t.after(async () => { await ctx?.close(); s.closeAllConnections(); await new Promise(r => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: movimento ? 'no-preference' : 'reduce' });
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage(); await p.goto(url + '/mapa'); await p.waitForSelector('#nos-do-mapa li[data-id^="pessoa:"]', { state: 'attached' });
  await p.waitForFunction(() => document.querySelectorAll('#nos-do-mapa li[data-id^="pessoa:"][data-caixa]').length >= 1);
  await p.waitForTimeout(1500);
  return p;
}

const nums = v => v.split(' ').map(Number);
const caixas = p => p.evaluate(() => [...document.querySelectorAll('#nos-do-mapa li[data-id^="pessoa:"]')].map(li => ({ id: li.dataset.id, rosto: li.dataset.caixa, rotulo: li.dataset.rotulo })))
  .then(l => l.map(c => { const [x, y, r] = nums(c.rosto), [rx, ry, rw, rh] = c.rotulo ? nums(c.rotulo) : []; return { id: c.id, x, y, r, rotulo: c.rotulo ? { x: rx, y: ry, w: rw, h: rh } : null }; }));
const cruzaCaixas = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const cruzaCirculo = (b, c) => { const px = Math.max(b.x, Math.min(c.x, b.x + b.w)), py = Math.max(b.y, Math.min(c.y, b.y + b.h)); return Math.hypot(px - c.x, py - c.y) < c.r; };

test('15 agentes a 1920x1000: nenhum par de rostos vizinhos se cruza', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  const cs = await caixas(p);
  assert.equal(cs.length, 15);
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const d = Math.hypot(cs[i].x - cs[j].x, cs[i].y - cs[j].y);
    assert.ok(d >= cs[i].r + cs[j].r, `${cs[i].id} e ${cs[j].id} se cruzam: distância ${d.toFixed(1)} < ${(cs[i].r + cs[j].r).toFixed(1)}`);
  }
  // rótulos: nenhum par se cruza e nenhum cobre rosto (o próprio ou o de outro); o rótulo AGENTES também fica livre
  for (let i = 0; i < cs.length; i++) {
    if (cs[i].rotulo) for (let j = i + 1; j < cs.length; j++) if (cs[j].rotulo) assert.ok(!cruzaCaixas(cs[i].rotulo, cs[j].rotulo), `rótulos de ${cs[i].id} e ${cs[j].id} se cruzam`);
    if (cs[i].rotulo) for (const c of cs) assert.ok(!cruzaCirculo(cs[i].rotulo, c), `rótulo de ${cs[i].id} cobre o rosto de ${c.id}`);
  }
  const atributo = await p.locator('#mapa').getAttribute('data-anel');
  const [ax, ay, aw, ah] = atributo ? nums(atributo) : [-1e5, -1e5, 0, 0], anel = { x: ax, y: ay, w: aw, h: ah };
  for (const c of cs) { assert.ok(!cruzaCirculo(anel, c), `rótulo AGENTES cobre o rosto de ${c.id}`); assert.ok(!c.rotulo || !cruzaCaixas(anel, c.rotulo), `rótulo AGENTES cobre o rótulo de ${c.id}`); }
});

test('buscar "finan" seleciona pessoa:financas e a ficha liga para a conversa e a configuração', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.fill('#busca', 'finan');
  await p.waitForSelector('#ficha.on');
  assert.equal(await p.locator('#detalhe a[href="/conversa?agente=financas"]').count(), 1);
  assert.equal(await p.locator('#detalhe a[href="/agente?id=financas"]').count(), 1);
  assert.equal(await p.locator('#detalhe .ag-av img').getAttribute('src'), '/personagens/financas.png');
  assert.equal(Math.round((await p.locator('#detalhe .ag-av').boundingBox()).width), 96);
  assert.match(await p.locator('#detalhe').textContent(), /Cuida do <dinheiro>\./);
  assert.equal(await p.locator('#detalhe script, #detalhe dinheiro').count(), 0);
});

test('celular 390x844 com 15 agentes: rostos e rótulos ficam dentro do canvas', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t, { largura: 390, altura: 844 });
  const cs = await caixas(p);
  assert.equal(cs.length, 15);
  assert.ok(cs.every(c => !c.rotulo), 'com cordas de 30 px os nomes não cabem: só aparecem no foco');
  for (const c of cs) {
    assert.ok(c.x - c.r >= 0 && c.x + c.r <= 390, `rosto de ${c.id} fora do canvas: x ${c.x}`);
    if (c.rotulo) assert.ok(c.rotulo.x >= 0 && c.rotulo.x + c.rotulo.w <= 390, `rótulo de ${c.id} fora do canvas: x ${c.rotulo.x} largura ${c.rotulo.w}`);
  }
});

const rotinas = p => p.evaluate(() => [...document.querySelectorAll('#nos-do-mapa li[data-id^="cron:"][data-caixa]')].map(li => li.dataset.caixa))
  .then(l => l.map(c => { const [x, y, r] = nums(c); return { x, y, r }; }));
// O nome fica embaixo do rosto: nenhuma caixa de nome cruza rotina, rosto (o próprio ou de outro) nem outro nome.
const nomesLimpos = async (p, rotinasEsperadas) => {
  const cs = await caixas(p), rs = await rotinas(p);
  assert.equal(rs.length, rotinasEsperadas, 'rotinas expostas na lista');
  const com = cs.filter(c => c.rotulo);
  for (const c of com) {
    for (const r of rs) assert.ok(!cruzaCirculo(c.rotulo, r), `nome de ${c.id} cai sobre a rotina em (${r.x}, ${r.y})`);
    for (const o of cs) assert.ok(!cruzaCirculo(c.rotulo, o), `nome de ${c.id} cobre o rosto de ${o.id}`);
    for (const o of com) if (o !== c) assert.ok(!cruzaCaixas(c.rotulo, o.rotulo), `nomes de ${c.id} e ${o.id} se cruzam`);
  }
  return com.length;
};

test('rotinas: com 15 agentes o anel aperta, nenhum nome cobre rotina ou rosto, a 1920 e a 390', { skip: !CHROME, timeout: 60000 }, async t => {
  await nomesLimpos(await subir(t), 19);
  await nomesLimpos(await subir(t, { largura: 390, altura: 844 }), 19);
});

test('com 6 e 8 agentes a 1920 os nomes aparecem embaixo dos rostos e não cobrem nada', { skip: !CHROME, timeout: 60000 }, async t => {
  for (const agentes of [5, 7]) {
    const p = await subir(t, { agentes });
    const visiveis = await nomesLimpos(p, agentes + 5);
    assert.ok(visiveis >= agentes - 1, `com ${agentes + 1} agentes quase todos os nomes aparecem (${visiveis})`);
    const cs = await caixas(p);
    for (const c of cs) if (c.rotulo) assert.ok(c.rotulo.y > c.y, `nome de ${c.id} fica abaixo do rosto`);
    const anel = await p.locator('#mapa').getAttribute('data-anel');
    assert.ok(anel, 'rótulo AGENTES aparece quando há vaga');
    const [ax, ay, aw, ah] = nums(anel);
    for (const c of cs) { assert.ok(!cruzaCirculo({ x: ax, y: ay, w: aw, h: ah }, c), `AGENTES cobre o rosto de ${c.id}`); if (c.rotulo) assert.ok(!cruzaCaixas({ x: ax, y: ay, w: aw, h: ah }, c.rotulo), `AGENTES cobre o nome de ${c.id}`); }
  }
});

// As rotinas do escritório do audit de UX: nomes longos, cinco em volta da Revy e duas de Finanças. Com o nome sempre à
// mostra, "Fila de pedidos da Ana" caía sobre "Caixa de entrada" e "Agenda da manhã" sobre o rosto da Revy.
const ROTINAS_LONGAS = [['agenda', 'Agenda da manhã'], ['almoco', 'Pausa do almoço'], ['conta', 'Pagar a conta de luz'], ['semana', 'Relatório da semana'], ['fila', 'Fila de pedidos da Ana'], ['caixa', 'Caixa de entrada', 'financas'], ['fatura', 'Conferir faturas', 'financas']]
  .map(([id, nome, agente]) => ({ id, nome, pessoa: 'ana', horario: '0 8 * * *', ...(agente && { agente }) }));
// Os nomes à mostra: o de cada nó da lista e o do centro, que o canvas guarda em data-centro.
const rotulos = p => p.evaluate(() => [...document.querySelectorAll('#nos-do-mapa li[data-rotulo]')].map(li => ({ id: li.dataset.id, caixa: li.dataset.rotulo }))
  .concat(document.getElementById('mapa').dataset.centro ? [{ id: 'centro', caixa: document.getElementById('mapa').dataset.centro }] : []))
  .then(l => l.map(({ id, caixa }) => { const [x, y, w, h] = nums(caixa); return { id, x, y, w, h }; }));

// Nenhum nome visível cruza um rosto ou outro nome, e nenhum sai do canvas.
const rotulosLimpos = async (p, largura, estado) => {
  await p.waitForTimeout(500);
  const rs = await rotulos(p), cs = await caixas(p);
  for (const r of rs) {
    assert.ok(r.x >= 0 && r.x + r.w <= largura, `a ${largura}, ${estado}: rótulo de ${r.id} sai do canvas: x ${r.x}, largura ${r.w}`);
    for (const c of cs) assert.ok(!cruzaCirculo(r, c), `a ${largura}, ${estado}: rótulo de ${r.id} cobre o rosto de ${c.id}`);
  }
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) assert.ok(!cruzaCaixas(rs[i], rs[j]), `a ${largura}, ${estado}: rótulos de ${rs[i].id} e ${rs[j].id} se cruzam`);
  return rs;
};

test('rotinas mostram o nome só no foco; os rótulos não se cruzam nem saem do canvas, a 1440 e a 390', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { agentes: 3, largura, altura, rotinas: ROTINAS_LONGAS });
    const rs = await rotulosLimpos(p, largura, 'repouso');
    assert.ok(rs.some(r => r.id.startsWith('fonte:')), `a ${largura}, as fontes têm nome`);
    assert.ok(rs.some(r => r.id === 'centro'), `a ${largura}, o centro tem nome`);
    assert.deepEqual(rs.filter(r => r.id.startsWith('cron:')).map(r => r.id), [], `a ${largura}, nenhuma rotina com nome fora do foco`);
    await p.locator('#nos-do-mapa li[data-id="cron:fila"] button').focus();
    await p.waitForFunction(() => document.querySelector('#nos-do-mapa li[data-id="cron:fila"][data-rotulo]'));
  }
});

test('passar o mouse, focar ou selecionar o agente das rotinas soltas: os nomes não se cruzam nem cobrem rostos, a 1440 e a 390', { skip: !CHROME, timeout: 120000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { agentes: 3, largura, altura, rotinas: ROTINAS_LONGAS });
    const dono = (await caixas(p)).find(c => c.id === 'pessoa:revy');
    assert.ok(dono, 'a Revy tem rosto no anel');
    await p.mouse.move(dono.x, dono.y);
    let rs = await rotulosLimpos(p, largura, 'hover');
    assert.deepEqual(rs.filter(r => r.id.startsWith('cron:')).map(r => r.id), [], `a ${largura}, o hover no agente não mostra o nome das rotinas`);
    await p.mouse.move(1, altura - 1);
    await p.locator('#nos-do-mapa li[data-id="pessoa:revy"] button').focus();
    rs = await rotulosLimpos(p, largura, 'foco');
    assert.deepEqual(rs.filter(r => r.id.startsWith('cron:')).map(r => r.id), [], `a ${largura}, o foco no agente não mostra o nome das rotinas`);
    await p.keyboard.press('Enter');
    await p.waitForSelector('#ficha.on');
    rs = await rotulosLimpos(p, largura, 'seleção');
    assert.ok(rs.some(r => r.id.startsWith('cron:')), `a ${largura}, com o agente selecionado as rotinas dele mostram o nome`);
  }
});

test('a busca ignora acento: "financas" acha Finanças', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.fill('#busca', 'financas');
  await p.waitForSelector('#ficha.on');
  assert.equal(await p.locator('#detalhe a[href="/conversa?agente=financas"]').count(), 1);
});

test('fichas em palavras: a pessoa conta "Rotinas", e o horário personalizado guarda o cron na dica', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.goto(p.url().replace(/#.*$/, '') + '#pessoas'); await p.reload();
  await p.locator('button.linha[data-k="pessoa:ana"]').click();
  await p.waitForSelector('#ficha.on');
  const rotulos = await p.locator('#detalhe dt').allTextContents();
  assert.ok(rotulos.includes('Rotinas') && !rotulos.includes('Crons'), rotulos.join(', '));
  await p.locator('#nos-do-mapa li[data-id="cron:solta-1"] button, button.linha[data-k="cron:solta-1"]').first().evaluate(b => b.click());
  const quando = p.locator('#detalhe dt', { hasText: 'Quando' }).locator('xpath=following-sibling::dd[1]');
  await quando.waitFor();
  assert.equal(await quando.textContent(), 'Horário personalizado');
  assert.equal(await quando.getAttribute('title'), '0 8 */2 * *');
});

test('/mapa#pessoas: escolher uma pessoa mantém a ficha aberta depois da leitura seguinte', { skip: !CHROME, timeout: 60000 }, async t => {
  const p = await subir(t);
  await p.goto(p.url().replace(/#.*$/, '') + '#pessoas'); await p.reload();
  await p.locator('button.linha[data-k="pessoa:ana"]').click();
  await p.waitForSelector('#ficha.on');
  assert.match(await p.locator('#detalhe').textContent(), /ana/i);
  // A leitura roda a cada 5 s: espera a próxima sair, voltar e acabar de pintar (o #atualizar destrava no fim dela).
  const leitura = await p.waitForRequest(r => new URL(r.url()).pathname === '/api/estado', { timeout: 8000 });
  await leitura.response();
  await p.waitForFunction(() => !document.getElementById('atualizar').disabled);
  assert.equal(await p.locator('#ficha.on').count(), 1);
});

test('Mapa sem barra de abas: os endereços de Consumo, Saúde, Erros e Atividade abrem a seção; o menu leva a Ajustes', { skip: !CHROME, timeout: 90000 }, async t => {
  const p = await subir(t, { agentes: 3, largura: 1440, altura: 900 });
  assert.equal(await p.locator('#abas').count(), 0);
  assert.equal(await p.locator('nav[aria-label="Abas do painel"]').count(), 0);
  if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'mapa-1440.png') });
  // O menu do dono ficou curto: as quatro seções saíram dele (vão para a página Ajustes).
  await p.locator('#eu-botao').click();
  assert.equal(await p.locator('#eu-menu a[href="/ajustes"]').isVisible(), true);
  assert.equal(await p.locator('#eu-menu a[href^="/mapa#"]').count(), 0);
  await p.keyboard.press('Escape');
  await p.goto(p.url().replace(/#.*$/, '') + '#saude'); await p.reload();
  await p.waitForSelector('#painel.on');
  // Endereço direto (favorito antigo) abre a seção sem passar por nenhuma aba.
  for (const [id, titulo] of [['consumo', 'Consumo de hoje'], ['erros', 'Erros da semana'], ['atividade', 'Atividade recente'], ['saude', 'Saúde']]) {
    await p.goto(p.url().replace(/#.*$/, '') + '#' + id); await p.reload();
    await p.waitForSelector('#painel.on');
    assert.equal(await p.locator('#secao-titulo').textContent(), titulo);
  }
  if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'mapa-secao-direta-1440.png') });
});

// Os textos que o canvas desenha em 300 ms.
const textosDesenhados = p => p.evaluate(() => new Promise(ok => {
  const proto = CanvasRenderingContext2D.prototype, original = proto.fillText, vistos = new Set();
  proto.fillText = function (texto, ...resto) { vistos.add(String(texto)); return original.call(this, texto, ...resto); };
  setTimeout(() => { proto.fillText = original; ok([...vistos]); }, 300);
}));

test('nome de agente nunca sai cortado: o inteiro cabe ao lado ou em cima do rosto, ou some, a 1440 e a 390', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { agentes: 2, largura, altura, rotinas: ROTINAS_LONGAS, nomes: ['Finanças', 'Desenvolvedor'] });
    const textos = await textosDesenhados(p);
    assert.deepEqual(textos.filter(x => x.endsWith('…')), [], `a ${largura}, nenhum nome cortado`);
    assert.ok(textos.includes('Desenvolvedor'), `a ${largura}, o nome inteiro do Desenvolvedor acha lugar`);
    assert.ok(textos.includes('Finanças'), `a ${largura}, o nome da Finanças acha lugar antes do nome do centro`);
    await rotulosLimpos(p, largura, 'repouso');
  }
});

test('ficha da rotina no mapa: a ação e o botão de liberar em palavras, sem o nome cru da ferramenta', { skip: !CHROME, timeout: 60000 }, async t => {
  const base = { id: 'embalar', pessoa: 'ana', nome: 'Embalar', horario: '0 9 * * 1-5', pedido: 'embala os pedidos', enviaPara: ['rotinas'] }, EMAIL = 'composio__GMAIL_SEND_EMAIL';
  const p = await subir(t, { agentes: 2, rotinas: [{ ...base, versao: versaoDaRotina(base), acoes: [EMAIL, 'lojinha__empacotar_pedido'], arriscadas: { [EMAIL]: 5 } }] });
  await p.locator('#nos-do-mapa li[data-id="cron:embalar"] button').evaluate(b => b.click());
  await p.locator('#detalhe .rotina-faz li').first().waitFor();
  assert.deepEqual(await p.locator('#detalhe .rotina-faz li b').allTextContents(), ['Mandar um e-mail pelo Gmail', 'Empacotar pedido no lojinha']);
  const liberar = p.locator('#detalhe .liberar button');
  assert.equal(await liberar.textContent(), 'Liberar mandar um e-mail pelo Gmail');
  await liberar.click();
  assert.equal(await liberar.textContent(), 'Confirmar: mandar um e-mail pelo Gmail sem "sim"');
  assert.doesNotMatch(await p.locator('#detalhe').textContent(), /__|GMAIL_/);
});

test('rotina com falha mostra o nome no repouso, sem cobrir rosto nem outro nome, a 1440 e a 390', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { agentes: 2, largura, altura, rotinas: ROTINAS_LONGAS, nomes: ['Finanças', 'Desenvolvedor'], falhas: ['caixa'] });
    const rs = await rotulosLimpos(p, largura, 'repouso');
    assert.deepEqual(rs.filter(r => r.id.startsWith('cron:')).map(r => r.id), ['cron:caixa'], `a ${largura}, só a rotina com falha tem nome`);
  }
});

// Por 4 s, cada quadro do canvas: o instante e, por texto, o [x, y] onde ele foi desenhado. Quadro sem texto (outro
// requestAnimationFrame) fica de fora.
const quadrosDesenhados = p => p.evaluate(() => new Promise(ok => {
  const proto = CanvasRenderingContext2D.prototype, original = proto.fillText, raf = window.requestAnimationFrame, quadros = [];
  let atual = null;
  window.requestAnimationFrame = cb => raf.call(window, ms => { atual = new Map(); quadros.push([ms, atual]); cb(ms); });
  proto.fillText = function (texto, x, y, ...resto) { atual?.set(String(texto), [x, y]); return original.call(this, texto, x, y, ...resto); };
  setTimeout(() => { proto.fillText = original; window.requestAnimationFrame = raf; ok(quadros.filter(([, m]) => m.size).map(([ms, m]) => [ms, [...m]])); }, 4000);
}));

// Um nome pode trocar de lado (embaixo ou em cima do nó) quando o lado dele fica ocupado, mas não ir e voltar: com o
// lugar escolhido de novo a cada quadro, o nome pulava para cima e voltava para baixo a cada nó que passava.
// Roda com movimento (sem reducedMotion), porque é o giro da Esfera que move os nós.
test('Esfera girando: o nome de um nó não fica trocando de lado entre embaixo e em cima, a 1440 e a 390', { skip: !CHROME, timeout: 90000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { agentes: 5, largura, altura, rotinas: ROTINAS_LONGAS, movimento: true });
    await p.evaluate(() => document.querySelector('#vistas [data-v="esfera"]').click());   // a 390 o menu de vistas fica escondido
    await p.waitForTimeout(2500);
    const quadros = (await quadrosDesenhados(p)).map(([ms, q]) => ({ ms, q: new Map(q) }));
    assert.ok(quadros.length > 30, `a ${largura}, quadros amostrados: ${quadros.length}`);
    const lados = new Map();   // texto → instantes em que o nome visível desceu ou subiu de um quadro para o seguinte
    for (let i = 1; i < quadros.length; i++) for (const [texto, [, y]] of quadros[i].q) {
      const antes = quadros[i - 1].q.get(texto);
      if (antes && Math.abs(y - antes[1]) > 6) lados.set(texto, [...(lados.get(texto) ?? []), Math.round(quadros[i].ms)]);
    }
    // trocar de lado de novo em menos de 1 s é ir e voltar; antes do conserto a volta vinha uns 330 ms depois
    const vaiEVolta = [...lados].filter(([, ts]) => ts.some((ms, i) => i && ms - ts[i - 1] < 1000)).map(([texto, ts]) => `${texto} em ${ts.join(', ')} ms`);
    assert.deepEqual(vaiEVolta, [], `a ${largura}, nome que troca de lado e volta (${quadros.length} quadros)`);
  }
});

// Ícones de fonte e de skill: nenhum nome à mostra cai em cima de um (o do próprio nó não conta).
const icones = p => p.evaluate(() => [...document.querySelectorAll('#nos-do-mapa li[data-caixa]')].filter(li => /^(fonte|skill):/.test(li.dataset.id)).map(li => ({ id: li.dataset.id, caixa: li.dataset.caixa })))
  .then(l => l.map(({ id, caixa }) => { const [x, y, r] = nums(caixa); return { id, x, y, r }; }));
const longeDosIcones = async (p, largura, estado) => {
  await p.waitForTimeout(500);
  const rs = await rotulos(p), is = await icones(p);
  assert.ok(is.some(i => i.id.startsWith('fonte:')) && is.some(i => i.id.startsWith('skill:')), `a ${largura}, ${estado}: as fontes e as skills expõem a caixa`);
  const cobertos = rs.flatMap(r => is.filter(i => i.id !== r.id && cruzaCirculo(r, i)).map(i => `${r.id} sobre ${i.id}`));
  assert.deepEqual(cobertos, [], `a ${largura}, ${estado}: nome sobre ícone de fonte ou skill`);
};

test('nenhum nome cobre o ícone de uma fonte ou de uma skill: repouso, seleção e Esfera, a 1440 e a 390', { skip: !CHROME, timeout: 120000 }, async t => {
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const p = await subir(t, { agentes: 2, largura, altura, rotinas: ROTINAS_LONGAS, nomes: ['Finanças', 'Desenvolvedor'], skills: ['relatorio', 'resumo-da-semana', 'cobrar-faturas'] });
    await longeDosIcones(p, largura, 'repouso');
    await p.locator('#nos-do-mapa li[data-id="pessoa:revy"] button').focus();
    await p.keyboard.press('Enter');
    await p.waitForSelector('#ficha.on');
    await longeDosIcones(p, largura, 'seleção');
    await p.keyboard.press('Escape');
    await p.evaluate(() => document.querySelector('#vistas [data-v="esfera"]').click());
    await p.waitForTimeout(1500);
    await longeDosIcones(p, largura, 'Esfera');
  }
});

test('mapa: painel do app sem "Ferramentas", sem interruptor e sem rota /api/fontes/ligar', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../publico/app.js', import.meta.url), 'utf8');
  const server = await readFile(new URL('./server.mjs', import.meta.url), 'utf8');
  const fontes = await readFile(new URL('./fontes.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /ferramentasDoApp|painelFerramentas/);
  assert.doesNotMatch(app, /'Ferramentas/);
  assert.doesNotMatch(app, /\/api\/fontes\/ligar/);
  assert.doesNotMatch(server, /\/api\/fontes\/ligar|fontes\.ligar/);
  assert.doesNotMatch(fontes, /async function ligar|gravarIntegracoes/);
  assert.match(app, /contasDoApp\(item\)/);
  assert.match(app, /coletaDoApp\(item\)/);
});
