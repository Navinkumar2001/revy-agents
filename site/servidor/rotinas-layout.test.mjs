// A página /rotinas no navegador (peça 11): a semana de 5 dias, a ficha, 390 px, movimento reduzido e o menu com o módulo desligado.
// Servidor real com os dados falsos de rotinas-fixture.mjs; Chrome do PC pelo Playwright, no molde de memoria-layout.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoCrons } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { filaEmMemoria } from '../../ops/rotinas/fila.mjs';
import { AGORA, CRONS, CRONS_RICAS, CRONS_UMA_PESSOA, LOG, LOG_RICO, montarWorkspace } from './rotinas-fixture.mjs';

const CHROME = encontrarChrome();
// Um Chrome por arquivo e um contexto por teste: abrir o Chrome a cada teste era boa parte do tempo da checagem.
let navegador;
test.after(async () => { await navegador?.close(); });
const FOTOS = process.env.ROTINAS_FOTOS;
const EVENTO = {
  id: 'ev', pessoa: 'ana', nome: 'Review das PRs do caixa-de-ferramentas', pedido: 'Revise a PR em inglês e deixe um rascunho de review.', enviaPara: ['rotinas'],
  gatilho: { tipo: 'github', alvo: 'prs', consulta: 'repo:AcmeLabs/caixa-de-ferramentas review-requested:@me', semRascunho: true, semBot: true },
  executor: { tipo: 'claude-code', conta: 'trabalho', repo: 'AcmeLabs/caixa-de-ferramentas' },
  entrega: 'review',
};
const LOG_EVENTO = [
  ...LOG,
  { quando: '2026-12-07T13:10:00.000Z', id: 'ev', pessoa: 'ana', erro: 'leitura da fonte falhou' },
  { quando: '2026-12-07T13:20:00.000Z', id: 'ev', pessoa: 'ana', destino: 'rotinas', entregue: true },
];

// Um servidor, um Chrome, um contexto em Tóquio (hora calculada no fuso do navegador quebraria 09:00 e 07:30).
async function abrir(t, { modulos = { rotinas: true }, largura = 1440, agora = AGORA, crons, log, rotas = {}, caminho = '/rotinas', fila = filaEmMemoria() } = {}) {
  const opcoes = { modulos };
  if (crons !== undefined) opcoes.crons = crons;
  if (log !== undefined) opcoes.log = log;
  const raiz = montarWorkspace(t, opcoes);
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, fila, senha: 'x', agora: () => agora, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true, args: ['--lang=pt-BR'] });
  const contexto = await navegador.newContext({ viewport: { width: largura, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'pt-BR', reducedMotion: 'reduce' });
  t.after(async () => { await contexto.close(); s.closeAllConnections(); await new Promise((ok) => s.close(ok)); });
  await contexto.addCookies([{ name: nome, value: valor, url }]);
  const p = await contexto.newPage();
  // O relógio fixo para o Date.now() mas não os timers: nenhum teste espera pela releitura de 60 s.
  await p.clock.setFixedTime(new Date(agora));
  for (const [padrao, resposta] of Object.entries(rotas)) await p.route(padrao, (r) => r.fulfill(resposta));
  await p.goto(url + caminho);
  return { p, raiz, url, cookie: `${nome}=${valor}` };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const dentroDaTela = (p, sel) => p.locator(sel).first().evaluate((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.left >= 0 && b.right <= innerWidth; });
const escondido = (p, sel) => p.locator(sel).evaluate((n) => getComputedStyle(n).display === 'none');
const crons = (raiz) => JSON.parse(readFileSync(arquivoCrons(raiz), 'utf8'));
const lerRotina = (raiz, id) => crons(raiz).find((c) => c.id === id);
const MOD_EVENTO = { rotinas: true, rotinasEvento: true };
const PR = { titulo: "recruiters can edit a candidate's source", url: 'https://github.com/AcmeLabs/caixa-de-ferramentas/pull/519', github: { slug: 'AcmeLabs/caixa-de-ferramentas', numero: 519, autor: 'ana' } };
async function itemNaFila(fila, id, dados, estado, terminou, motivo = null, rotina = 'ev') {
  await fila.registrar(rotina, [{ id, resumo: {}, ...dados }], { estado: 'fila', agora: terminou - 1000 });
  await fila.tomar(rotina, id, terminou - 1000);
  await fila.concluir(rotina, id, { estado, motivo, agora: terminou });
}

test('desligado: /rotinas dá 404 e o item Rotinas some do trilho e do menu do perfil', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p, url, cookie } = await abrir(t, { modulos: {}, caminho: '/mapa' });
  assert.equal((await fetch(url + '/rotinas', { headers: { cookie } })).status, 404);
  assert.equal(await p.locator('a[data-s="rotinas"]').count(), 0);
});

test('ligado: Rotinas é a 4ª seção da barra, depois de Mapa, e não está no menu do perfil', { skip: !CHROME, timeout: 60000 }, async (t) => {
  for (const largura of [1890, 390]) {
    const { p } = await abrir(t, { largura });
    if (largura <= 760) { await p.click('#sb-abrir'); await p.waitForTimeout(350); }
    const item = p.locator('#trilho a[data-s="rotinas"]');
    assert.equal(await item.getAttribute('href'), '/rotinas');
    assert.equal(await item.getAttribute('aria-current'), 'page');
    assert.deepEqual(await p.locator('#trilho a').evaluateAll((as) => as.map((a) => a.dataset.s)), ['equipe', 'conexoes', 'mapa', 'rotinas']);
    assert.equal(await p.locator('#eu-menu a[data-s="rotinas"]').count(), 0);
    const caixa = await item.boundingBox(), trilho = await p.locator('#trilho').boundingBox();
    assert.ok(caixa.x >= trilho.x - 1 && caixa.x + caixa.width <= trilho.x + trilho.width + 1 && caixa.y + caixa.height <= trilho.y + trilho.height + 1, `cabe na barra a ${largura}px`);
    if (process.env.SHOT_PREFIX) {
      await p.screenshot({ path: `${process.env.SHOT_PREFIX}-trilho-${largura}.png` });
      await p.evaluate(() => localStorage.setItem('revy-tema', 'dark')); await p.reload(); await p.waitForTimeout(500);
      await p.screenshot({ path: `${process.env.SHOT_PREFIX}-trilho-escuro-${largura}.png` });
    }
  }
});

test('mapa com rotina desligada (módulo desligado): texto e etiqueta de desligada, ficha com "Desligada, não roda"', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { modulos: {}, caminho: '/mapa#rotinas' });
  await p.locator('button.linha[data-k="cron:r5"]').waitFor();
  assert.match(await p.locator('button.linha[data-k="cron:r5"] small').textContent(), /^Ana\. Desligada, não roda\. Última: /);
  assert.equal(await p.locator('button.linha[data-k="cron:r5"] .tag').textContent(), 'desligada');
  assert.match(await p.locator('button.linha[data-k="cron:r1"] small').textContent(), /Próxima: \S/);
  await p.locator('button.linha[data-k="cron:r5"]').click();
  const proxima = p.locator('dt', { hasText: /^Próxima$/ }).locator('xpath=following-sibling::dd[1]');
  assert.equal(await proxima.first().textContent(), 'Desligada, não roda');
});

const carta = (p, rotina, dia) => p.locator('.coluna' + (dia ? '[data-dia="' + dia + '"]' : '[data-quando="hoje"]') + ' .vez[data-rotina="' + rotina + '"]');

test('1440: cinco colunas (Hoje, Amanhã e os três dias seguintes), o título do dia e nenhuma linha do tempo', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#colunas .coluna').first().waitFor({ state: 'visible' });
  assert.equal(await p.locator('#colunas .coluna').count(), 5);
  assert.deepEqual(await p.locator('#colunas .coluna-nome').allTextContents(), ['Hoje', 'Amanhã', 'Quarta', 'Quinta', 'Sexta']);
  assert.equal(await p.locator('#rotinas-dia').textContent(), 'Segunda-feira, 7 de dezembro');
  assert.equal(await p.locator('#dias-faixa').textContent(), '7 a 11 de dezembro');
  const larguras = await p.locator('#colunas .coluna').evaluateAll((ns) => ns.map((n) => Math.round(n.getBoundingClientRect().width)));
  assert.ok(larguras.every((l) => l > 150 && Math.abs(l - larguras[0]) <= 2), JSON.stringify(larguras));
  for (const antigo of ['#grade', '#raias', '#lista-rotinas', '#nao-hoje', '.legenda', '#dica']) assert.equal(await p.locator(antigo).count(), 0, antigo);
  assert.equal(await semRolagem(p), true);
});

test('os cartões: hora de São Paulo, nome inteiro e frase só quando há o que dizer', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#colunas .coluna').first().waitFor({ state: 'visible' });
  // A hora é a de São Paulo, não a do navegador (Tóquio).
  assert.equal(await carta(p, 'r1').locator('.vez-hora').textContent(), '09:00');
  assert.equal(await carta(p, 'r1').getAttribute('data-estado'), 'entregue');
  assert.equal(await carta(p, 'r1').locator('.vez-frase').textContent(), 'Entregue');
  assert.equal(await carta(p, 'r2').getAttribute('data-estado'), 'previsto');
  assert.equal(await carta(p, 'r2').locator('.vez-frase').count(), 0);
  assert.equal(await carta(p, 'r5').getAttribute('data-ligada'), 'false');
  assert.equal(await carta(p, 'r5').locator('.vez-frase').textContent(), 'Desligada');
  assert.equal(await carta(p, 'r4').locator('.vez-frase').textContent(), 'Lembrete');
  // Dia que vem: nenhuma frase, e o lembrete de hoje não repete amanhã.
  assert.equal(await carta(p, 'r1', '2026-12-08').locator('.vez-frase').count(), 0);
  assert.equal(await carta(p, 'r4', '2026-12-08').count(), 0);
  // Manhã, Tarde e Noite dentro do dia.
  assert.deepEqual(await p.locator('.coluna[data-quando="hoje"] .parte').allTextContents(), ['Manhã', 'Tarde', 'Noite']);
});

test('a rotina que roda a cada 30 min vira uma faixa em cima, e o "Agora" só aparece na coluna de hoje', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#dia-todo .faixa').waitFor();
  assert.equal(await p.locator('#dia-todo .faixa[data-rotina="r3"] .faixa-hora').textContent(), 'A cada 30 min');
  assert.equal(await p.locator('.vez[data-rotina="r3"]').count(), 0);
  assert.equal(await p.locator('.coluna[data-quando="hoje"] .agora').count(), 1);
  assert.equal(await p.locator('.coluna:not([data-quando="hoje"]) .agora').count(), 0);
  assert.match(await p.locator('.agora').textContent(), /^Agora, 12:00$/);
  // O "Agora" fica entre o que já rodou (09:00) e o que falta (14:30).
  const y = (sel) => p.locator(sel).first().evaluate((n) => n.getBoundingClientRect().top);
  assert.ok(await y('.coluna[data-quando="hoje"] .vez[data-rotina="r1"]') < await y('.agora'));
  assert.ok(await y('.agora') < await y('.coluna[data-quando="hoje"] .vez[data-rotina="r4"]'));
});

// DESIGN.md: cor só para estado. A hora que ainda vai rodar hoje e a faixa do dia todo são texto comum.
test('cor só para estado: a hora prevista de hoje e a faixa do dia todo não usam âmbar', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#dia-todo .faixa').waitFor();
  const cor = (loc, prop = 'color') => loc.first().evaluate((n, x) => getComputedStyle(n)[x], prop);
  const ambar = await p.evaluate(() => [...['--amber', '--warn']].map((v) => { const s = document.createElement('span'); s.style.color = `var(${v})`; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }));
  const comum = await cor(carta(p, 'r2', '2026-12-08').locator('.vez-hora'));
  assert.equal(await carta(p, 'r2').getAttribute('data-estado'), 'previsto');
  assert.equal(await cor(carta(p, 'r2').locator('.vez-hora')), comum, 'a hora de hoje tem a cor da hora dos outros dias');
  const faixa = p.locator('#dia-todo .faixa[data-rotina="r3"]');
  assert.ok(!ambar.includes(await cor(faixa.locator('.faixa-hora'))), 'a frequência da faixa sem âmbar');
  const css = readFileSync(new URL('../publico/rotinas.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css.match(/\.faixa\{[^}]*\}/)[0], /--warn|--amber/, 'a faixa não puxa a cor de atenção');
  // Na ficha também: a próxima vez e o ícone não são estado.
  for (const sel of ['.ficha-ico', '.ficha-proxima b']) assert.doesNotMatch(css.match(new RegExp(sel.replace(/\./g, '\\.') + '\\{[^}]*\\}'))[0], /--warn|--amber/, sel);
});

test('a ficha diz o horário em palavras; o que não cabe numa frase diz "Horário personalizado" e guarda o cron na dica', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { crons: [...CRONS_RICAS, { id: 'r9', pessoa: 'ana', nome: 'Dia sim, dia não', horario: '0 8 */2 * *', pedido: 'olhar', enviaPara: [] }] });
  await carta(p, 'r9').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.locator('#ficha-quando').textContent(), 'Horário personalizado');
  assert.equal(await p.locator('#ficha-quando').getAttribute('title'), '0 8 */2 * *');
  await p.keyboard.press('Escape');
  await carta(p, 'agenda').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.locator('#ficha-quando').textContent(), 'Todo dia, às 07:00');
  assert.equal(await p.locator('#ficha-quando').getAttribute('title'), null, 'sem dica quando a frase já diz tudo');
});

test('dia sem nada: "Nada programado"', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { crons: [{ id: 'so-sabado', pessoa: 'ana', nome: 'Só no sábado', horario: '0 8 * * 6', pedido: 'x', enviaPara: [] }] });
  await p.locator('#colunas .coluna').first().waitFor({ state: 'visible' });
  assert.equal(await p.locator('#colunas .vazio').count(), 5);
  assert.equal(await p.locator('#colunas .vazio').first().textContent(), 'Nada programado');
  assert.equal(await p.locator('.agora').count(), 0);
});

test('‹ › e as setas do teclado andam um dia; "Voltar para hoje" só longe de hoje; dia que passou mostra o resultado de ultimas', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('#colunas .coluna').first().waitFor({ state: 'visible' });
  assert.equal(await escondido(p, '#dias-hoje'), true);
  await p.locator('#dias-depois').click();
  assert.equal(await p.locator('#dias-faixa').textContent(), '8 a 12 de dezembro');
  assert.deepEqual(await p.locator('#colunas .coluna-nome').allTextContents(), ['Amanhã', 'Quarta', 'Quinta', 'Sexta', 'Sábado']);
  assert.equal(await p.locator('#colunas .coluna[data-quando="hoje"]').count(), 0);
  assert.equal(await p.locator('.agora').count(), 0);
  assert.equal(await p.locator('#dias-hoje').isVisible(), true);
  await p.locator('#dias-hoje').click();
  assert.equal(await p.locator('#dias-faixa').textContent(), '7 a 11 de dezembro');
  assert.equal(await escondido(p, '#dias-hoje'), true);
  // Teclado: ← duas vezes chega em sábado 5; ali o r2 falhou (log), e ontem (6) não tinha nada a avisar.
  await p.keyboard.press('ArrowLeft');
  assert.equal(await p.locator('#colunas .coluna-nome').first().textContent(), 'Ontem');
  assert.equal(await carta(p, 'r2', '2026-12-06').locator('.vez-frase').textContent(), 'Nada a avisar');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await carta(p, 'r2', '2026-12-05').getAttribute('data-estado'), 'falha');
  assert.equal(await carta(p, 'r2', '2026-12-05').locator('.vez-frase').textContent(), 'Falhou');
  // Um dia que passou sem linha em ultimas fica sem frase, em vez de inventar uma.
  await p.keyboard.press('ArrowLeft');
  assert.equal(await carta(p, 'r2', '2026-12-04').count(), 1);
  assert.equal(await carta(p, 'r2', '2026-12-04').locator('.vez-frase').count(), 0);
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.locator('#colunas .coluna-nome').first().textContent(), 'Ontem');
  assert.equal(await semRolagem(p), true);
});

test('as setas do teclado não andam com a ficha aberta nem dentro de um campo', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await p.locator('.vez[data-rotina="r1"]').first().click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.locator('#dias-faixa').textContent(), '7 a 11 de dezembro');
});

test('teclado: Enter abre a ficha, Espaço liga/desliga sem perder o foco, Esc fecha e devolve o foco ao cartão', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p, raiz } = await abrir(t);
  await carta(p, 'r1').focus();
  await p.keyboard.press('Enter');
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.closest('#ficha-rotina') !== null), true);
  assert.equal(await p.locator('#ficha-ligada').getAttribute('aria-checked'), 'true');
  await p.locator('#ficha-ligada').focus();
  await p.keyboard.press('Space');
  await p.locator('#ficha-ligada[aria-checked="false"]').waitFor();
  await p.waitForFunction(() => document.querySelector('.coluna[data-quando="hoje"] .vez[data-rotina="r1"]')?.dataset.ligada === 'false');
  assert.equal(lerRotina(raiz, 'r1').ligada, false);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'ficha-ligada');
  assert.equal(await p.locator('dialog#ficha-rotina').evaluate((d) => d.open), true);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('dialog#ficha-rotina').evaluate((d) => d.open), false);
  await p.waitForFunction(() => document.activeElement?.matches('.coluna[data-quando="hoje"] .vez[data-rotina="r1"]'));
});

test('clique no cartão abre a ficha; trocar o horário grava, manda HH:MM e move o cartão', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p, raiz } = await abrir(t);
  await carta(p, 'r1').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  await p.locator('#ficha-hora-h').selectOption('07');
  await p.locator('#ficha-hora-m').selectOption('30');
  await p.locator('#ficha-dias').selectOption('todos');
  await p.locator('#ficha-salvar-horario').click();
  await p.locator('#ficha-quando', { hasText: 'Todo dia, às 07:30' }).waitFor();
  await p.locator('.toast', { hasText: 'Horário salvo. A próxima execução já segue o novo.' }).waitFor();
  // A ficha é um diálogo modal: o aviso tem de ficar por cima dele, não atrás do fundo borrado. Fora do diálogo tudo é inerte
  // (elementFromPoint não acha), então o teste olha a camada de cima: o contêiner do aviso é um popover aberto.
  assert.equal(await p.locator('dialog#ficha-rotina').evaluate((d) => d.matches(':modal')), true);
  assert.equal(await p.locator('#avisos').evaluate((c) => c.matches(':popover-open')), true, 'o aviso sobe para a camada de cima, acima da ficha');
  assert.doesNotMatch(await p.locator('#ficha-proxima').textContent(), /Horário salvo/);
  assert.equal(lerRotina(raiz, 'r1').horario, '30 7 * * *');
  await p.waitForFunction(() => document.querySelector('.coluna[data-quando="hoje"] .vez[data-rotina="r1"] .vez-hora')?.textContent === '07:30');
  assert.equal(await carta(p, 'r1').getAttribute('data-estado'), 'sem registro');
  assert.equal(await carta(p, 'r1', '2026-12-09').count(), 1);
});

test('a hora da ficha é de 24 horas, sem depender da língua do navegador', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { crons: [{ id: 'r6', pessoa: 'ana', nome: 'Às dezoito e dezessete', horario: '17 18 * * *', pedido: 'x', enviaPara: [] }] });
  await carta(p, 'r6').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.locator('#ficha-horario input[type="time"]').count(), 0);
  const horas = await p.locator('#ficha-hora-h option').allTextContents();
  assert.equal(horas.length, 24);
  assert.deepEqual([horas[0], horas[18], horas[23]], ['00', '18', '23']);
  // Passo de 5 minutos, mais o valor atual quando não é múltiplo de 5.
  const minutos = await p.locator('#ficha-hora-m option').allTextContents();
  assert.ok(minutos.includes('15') && minutos.includes('20') && minutos.includes('17'), minutos.join());
  assert.equal(await p.locator('#ficha-hora-h').inputValue(), '18');
  assert.equal(await p.locator('#ficha-hora-m').inputValue(), '17');
  assert.equal(await p.locator('#ficha-salvar-horario').isDisabled(), true);
  await p.locator('#ficha-hora-m').selectOption('45');
  assert.equal(await p.locator('#ficha-salvar-horario').isDisabled(), false);
});

test('a ficha: os campos de hora e dias têm espaço entre si, a mesma altura e o botão não encosta neles', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await carta(p, 'r1').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  const c = await p.evaluate(() => {
    const caixa = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height }; };
    return { h: caixa('#ficha-hora-h'), m: caixa('#ficha-hora-m'), dias: caixa('#ficha-dias'), botao: caixa('#ficha-salvar-horario') };
  });
  assert.ok(c.dias.l - c.m.r >= 12, 'hora e dias: ' + (c.dias.l - c.m.r) + ' px');
  assert.ok(c.m.l - c.h.r >= 4, 'hora e minuto: ' + (c.m.l - c.h.r) + ' px');
  assert.ok(Math.abs(c.h.h - c.dias.h) <= 1 && Math.abs(c.m.h - c.dias.h) <= 1, JSON.stringify(c));
  const cruza = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  assert.equal(cruza(c.botao, c.h) || cruza(c.botao, c.m) || cruza(c.botao, c.dias), false, JSON.stringify(c));
  // Se o botão não cabe na linha, vai para a de baixo, com folga.
  if (c.botao.t >= c.dias.b - 1) assert.ok(c.botao.t - c.dias.b >= 8, JSON.stringify(c));
  assert.equal(await semRolagem(p), true);
});

test('lembrete de uma vez: sem interruptor e sem formulário de horário', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await carta(p, 'r4').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await escondido(p, '#ficha-liga-caixa'), true);
  assert.equal(await escondido(p, '#ficha-horario'), true);
  assert.equal(await p.locator('#ficha-so-conversa').isVisible(), true);
});

test('rotina e lembrete de um agente apagado: chegam desligados, a ficha diz de quem eram e o interruptor religa', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p, raiz } = await abrir(t);
  const arquivo = join(raiz, 'config', 'crons.json'), crons = JSON.parse(readFileSync(arquivo, 'utf8'));
  writeFileSync(arquivo, JSON.stringify(crons.map((c) => (['r1', 'r4'].includes(c.id) ? { ...c, ligada: false, veioDe: 'Zeca Inventado' } : c))));
  await p.reload();
  for (const id of ['r1', 'r4']) {
    await carta(p, id).click();
    await p.locator('dialog#ficha-rotina[open]').waitFor();
    assert.match(await p.locator('#ficha-liga-texto').textContent(), /^Desligada\..* Era do agente Zeca Inventado, que foi apagado\.$/);
    await p.locator('#ficha-ligada').click();
    await p.waitForFunction((x) => [...document.querySelectorAll('[data-rotina]')].some((e) => e.dataset.rotina === x && e.dataset.ligada === 'true'), id);
    assert.equal(lerRotina(raiz, id).ligada, undefined);
    await p.keyboard.press('Escape');
  }
});

test('erro ao salvar: a mensagem do servidor aparece e o interruptor volta', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { rotas: { '**/api/rotinas/ligar': { status: 409, contentType: 'application/json', body: '{"erro":"falhou de propósito"}' } } });
  await carta(p, 'r1').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  await p.locator('#ficha-ligada').click();
  await p.locator('#ficha-erro', { hasText: 'falhou de propósito' }).waitFor();
  assert.equal(await p.locator('#ficha-ligada').getAttribute('aria-checked'), 'true');
});

test('evento: sem rotina de evento ou com o módulo desligado, a tela fica como hoje, sem a seção nem o título No horário', { skip: !CHROME, timeout: 60000 }, async (t) => {
  for (const opcoes of [
    {},
    { modulos: { rotinas: true, rotinasEvento: true } },
    { crons: [...CRONS, EVENTO] },
  ]) {
    const { p } = await abrir(t, opcoes);
    await p.locator('#colunas .coluna').first().waitFor({ state: 'visible' });
    assert.equal(await escondido(p, '#eventos'), true);
    assert.equal(await escondido(p, '#horario-t'), true);
    assert.equal(await p.locator('#eventos-lista .faixa').count(), 0);
    assert.equal(await escondido(p, '#semana'), false);
    assert.equal(await semRolagem(p), true);
  }
});

test('evento: Quando acontecer com o gatilho em palavras, o interruptor e as últimas execuções, sem controle de horário', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const fila = filaEmMemoria();
  await fila.gravarFonte('ev', { consultada: AGORA - 2 * 60000 });
  await itemNaFila(fila, 'AcmeLabs/caixa-de-ferramentas#519', PR, 'feito', Date.parse('2026-12-07T13:20:00.000Z'));
  const { p, raiz } = await abrir(t, { modulos: MOD_EVENTO, crons: [...CRONS, EVENTO], log: LOG_EVENTO, fila });
  const faixa = p.locator('#eventos .faixa[data-evento]');
  await faixa.waitFor({ state: 'visible' });
  assert.equal(await escondido(p, '#eventos'), false);
  assert.equal(await p.locator('#eventos-t').textContent(), 'Quando acontecer');
  assert.equal(await escondido(p, '#horario-t'), false);
  assert.equal(await p.locator('#horario-t').textContent(), 'No horário');
  const ordem = await p.evaluate(() => {
    const a = document.getElementById('eventos'), b = document.getElementById('colunas');
    return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  assert.equal(ordem, true, 'a seção de eventos fica acima da semana');
  assert.equal(await faixa.getAttribute('data-rotina'), 'ev');
  assert.equal(await faixa.locator('.faixa-hora').textContent(), 'A cada 15 min');
  assert.equal(await faixa.locator('.faixa-nome').textContent(), 'Review das PRs do caixa-de-ferramentas');
  assert.equal(await faixa.locator('.faixa-dias').textContent(), 'Quando pedirem seu review numa PR de AcmeLabs/caixa-de-ferramentas (sem rascunho e sem bot)');
  assert.equal(await faixa.locator('.faixa-ultima').textContent(), 'Em dia');
  assert.equal(await semRolagem(p), true);

  await faixa.click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.locator('#ficha-liga-rotulo').textContent(), 'Vigiar');
  assert.equal(await p.locator('#ficha-ligada').getAttribute('aria-checked'), 'true');
  assert.equal(await p.locator('#ficha-quem').textContent(), 'Rotina por evento · Claude Code, conta trabalho, repo AcmeLabs/caixa-de-ferramentas');
  assert.equal(await p.locator('#ficha-quando').textContent(), 'Quando pedirem seu review numa PR de AcmeLabs/caixa-de-ferramentas (sem rascunho e sem bot)');
  assert.equal(await p.locator('#ficha-proxima').textContent(), 'Olhou há 2 min.');
  assert.equal(await escondido(p, '#ficha-horario'), true);
  assert.equal(await p.locator('#ficha-so-conversa').isVisible(), true);
  await p.locator('#ficha-faz .pedido').waitFor();
  assert.equal(await p.locator('#ficha-faz .pedido').textContent(), EVENTO.pedido);
  assert.deepEqual(await p.locator('#ficha-canal li').allTextContents(), ['Telegram · tópico Rotinas']);
  const ultimas = p.locator('#ficha-ultimas li');
  assert.equal(await ultimas.count(), 2);
  assert.equal(await ultimas.nth(0).getAttribute('data-estado'), 'entregue');
  assert.equal(await ultimas.nth(0).locator('span').textContent(), "#519 recruiters can edit a candidate's source: review enviado");
  assert.equal(await ultimas.nth(0).locator('time').textContent(), 'hoje 10:20');
  const link = ultimas.nth(0).locator('.item-acoes a');
  assert.equal(await link.textContent(), 'Abrir no GitHub');
  assert.equal(await link.getAttribute('href'), 'https://github.com/AcmeLabs/caixa-de-ferramentas/pull/519');
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await ultimas.nth(1).getAttribute('data-estado'), 'falha');
  assert.equal(await ultimas.nth(1).locator('span').textContent(), 'Falhou: leitura da fonte falhou');
  assert.equal(await ultimas.nth(1).locator('time').textContent(), 'hoje 10:10');

  await p.locator('#ficha-ligada').click();
  await p.waitForFunction(() => document.querySelector('#eventos .faixa[data-evento]')?.dataset.ligada === 'false');
  assert.equal(lerRotina(raiz, 'ev').ligada, false);
  assert.equal(await p.locator('#ficha-ligada').getAttribute('aria-checked'), 'false');
  assert.match(await p.locator('#ficha-liga-texto').textContent(), /^Desligada\./);
  assert.equal(await p.locator('#ficha-proxima').textContent(), 'Parada: não está olhando.');
  assert.equal(await p.locator('#eventos .faixa[data-evento] .faixa-hora').textContent(), 'Parada');
  assert.equal(await p.locator('#eventos .faixa[data-evento] .faixa-ultima').textContent(), 'Desligada');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('dialog#ficha-rotina').evaluate((d) => d.open), false);
  // O foco volta à faixa no evento close da ficha, que chega um instante depois do Esc.
  await p.waitForFunction(() => document.activeElement?.matches('#eventos .faixa[data-evento]'), null, { timeout: 3000 });
});

test('evento: a última execução que falhou deixa a faixa rubra com a frase de ultimaFrase, e não "Em dia"', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const fila = filaEmMemoria();
  await itemNaFila(fila, 'AcmeLabs/caixa-de-ferramentas#530', { ...PR, github: { ...PR.github, numero: 530 }, url: 'https://github.com/AcmeLabs/caixa-de-ferramentas/pull/530' }, 'falhou', Date.parse('2026-12-07T13:30:00.000Z'), 'entrega falhou');
  const { p } = await abrir(t, { modulos: MOD_EVENTO, crons: [...CRONS, EVENTO], log: [], fila });
  const ult = p.locator('#eventos .faixa[data-evento] .faixa-ultima');
  await ult.waitFor({ state: 'visible' });
  assert.equal(await ult.getAttribute('data-estado'), 'falha');
  assert.equal(await ult.textContent(), 'Falhou hoje às 10:30');
});

test('evento: só rotinas de evento escondem "No horário" e as colunas vazias', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { modulos: MOD_EVENTO, crons: [EVENTO], log: [] });
  await p.locator('#eventos .faixa[data-evento]').waitFor({ state: 'visible' });
  assert.equal(await escondido(p, '#horario-t'), true);
  assert.equal(await escondido(p, '#colunas'), true);
  assert.equal(await escondido(p, '.dias-nav'), true);
  assert.equal(await escondido(p, '#dia-todo'), true);
  assert.equal(await escondido(p, '#semana'), false);
  assert.equal(await semRolagem(p), true);
});

test('evento: título da PR vira texto (nunca HTML) e só URL do GitHub vira link', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const fila = filaEmMemoria();
  const titulo = 'PR <img src=x onerror=alert(1)>';
  await itemNaFila(fila, 'a/b#1', { titulo, url: 'https://github.com/a/b/pull/1', github: { slug: 'a/b', numero: 1 } }, 'feito', Date.parse('2026-12-07T13:20:00.000Z'));
  await itemNaFila(fila, 'a/b#2', { titulo: 'sem link', url: 'https://evil.example/pr/2', github: { slug: 'a/b', numero: 2 } }, 'feito', Date.parse('2026-12-07T13:10:00.000Z'));
  const { p } = await abrir(t, { modulos: MOD_EVENTO, crons: [EVENTO], log: [], fila });
  await p.locator('#eventos .faixa[data-evento]').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  await p.locator('#ficha-ultimas li').nth(1).waitFor();
  assert.equal(await p.locator('#ficha-ultimas .item-acoes a').count(), 1);
  const link = p.locator('#ficha-ultimas .item-acoes a').first();
  assert.equal(await link.textContent(), 'Abrir no GitHub');
  assert.equal(await link.getAttribute('href'), 'https://github.com/a/b/pull/1');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await p.locator('#ficha-ultimas img').count(), 0);
  assert.equal(await p.locator('#ficha-ultimas li').nth(0).locator('span').textContent(), `#1 ${titulo}: review enviado`);
  assert.equal(await p.locator('#ficha-ultimas li').nth(1).locator('.item-acoes').count(), 0);
});

test('evento sem última execução: ficha diz Ainda não disparou.; a ficha de horário continua com o rótulo de horário', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { modulos: MOD_EVENTO, crons: [...CRONS, { ...EVENTO, id: 'ev2', nome: 'Evento novo', enviaPara: [] }], log: [] });
  await p.locator('#eventos .faixa[data-rotina="ev2"]').waitFor({ state: 'visible' });
  await p.locator('#eventos .faixa[data-rotina="ev2"]').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.locator('#ficha-proxima').textContent(), 'Ainda não olhou.');
  assert.equal(await p.locator('#ficha-ultimas li').textContent(), 'Ainda não disparou.');
  await p.locator('#ficha-canal li', { hasText: 'Telegram · privado do dono' }).waitFor();
  assert.deepEqual(await p.locator('#ficha-canal li').allTextContents(), ['Telegram · privado do dono']);
  await p.keyboard.press('Escape');
  await carta(p, 'r1').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  assert.equal(await p.locator('#ficha-liga-rotulo').textContent(), 'Rodar no horário');
  assert.equal(await p.locator('#ficha-conversa').textContent(), 'Mudar o pedido ou quem recebe pela conversa');
  assert.equal(await escondido(p, '#ficha-horario'), false);
});

test('390 px: faixa de evento com gatilho longo mantém a hora numa linha e o gatilho sem cruzar o nome', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { largura: 390, modulos: MOD_EVENTO, crons: [...CRONS, EVENTO], log: LOG_EVENTO });
  await p.locator('#eventos .faixa[data-evento]').waitFor({ state: 'visible' });
  const c = await p.evaluate(() => {
    const f = document.querySelector('#eventos .faixa[data-evento]');
    const caixa = (s) => { const b = f.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height }; };
    const hora = f.querySelector('.faixa-hora');
    return { hora: caixa('.faixa-hora'), nome: caixa('.faixa-nome'), dias: caixa('.faixa-dias'), fonte: parseFloat(getComputedStyle(hora).fontSize) };
  });
  assert.ok(c.hora.h <= c.fonte * 2, 'a hora ocupa uma linha só: ' + JSON.stringify(c.hora));
  const cruza = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  assert.equal(cruza(c.dias, c.nome), false, JSON.stringify(c));
  assert.equal(await semRolagem(p), true);
});

test('390 px: um dia por vez, uma tira com os 5 dias, sem rolagem lateral, e a ficha como folha de baixo', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t, { largura: 390 });
  await p.locator('#colunas .coluna[data-escolhido]').waitFor({ state: 'visible' });
  assert.equal(await semRolagem(p), true);
  assert.equal(await p.locator('#colunas .coluna').evaluateAll((ns) => ns.filter((n) => getComputedStyle(n).display !== 'none').length), 1);
  assert.equal(await p.locator('#dias-tira .tira-dia').count(), 5);
  assert.deepEqual(await p.locator('#dias-tira .tira-dia').allTextContents(), ['Hoje', 'Amanhã', 'qua 9', 'qui 10', 'sex 11']);
  await p.locator('#dias-tira .tira-dia').nth(1).click();
  assert.equal(await p.locator('#colunas .coluna[data-escolhido] .coluna-nome').textContent(), 'Amanhã');
  assert.equal(await p.locator('#dias-tira .tira-dia[aria-pressed="true"]').textContent(), 'Amanhã');
  assert.equal(await p.evaluate(() => document.activeElement.classList.contains('tira-dia')), true);
  await p.locator('#dias-tira .tira-dia').first().click();
  // Os cartões usam a largura toda.
  const larg = await carta(p, 'r1').evaluate((n) => n.getBoundingClientRect().width);
  assert.ok(larg > 270, String(larg));
  await carta(p, 'r1').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  const caixa = await p.locator('#ficha-rotina').boundingBox();
  assert.ok(caixa.width <= 390, JSON.stringify(caixa));
  assert.equal(await p.locator('#ficha-ligada').isVisible(), true);
  assert.equal(await semRolagem(p), true);
});

test('o "Agora" fica na tela de madrugada e perto da meia-noite, a 1440 e a 390', { skip: !CHROME, timeout: 60000 }, async (t) => {
  for (const [largura, agora, texto] of [[390, '2026-12-07T03:05:00.000Z', 'Agora, 00:05'], [390, '2026-12-08T02:50:00.000Z', 'Agora, 23:50'], [1440, '2026-12-08T02:50:00.000Z', 'Agora, 23:50']]) {
    const { p } = await abrir(t, { largura, agora: Date.parse(agora) });
    await p.locator('.agora').waitFor();
    assert.equal(await p.locator('.agora').textContent(), texto);
    assert.equal(await semRolagem(p), true, agora);
    assert.equal(await dentroDaTela(p, '.agora span'), true, agora + ' ' + largura);
  }
});

test('uma pessoa só: todo nome de cartão aparece inteiro, sem corte nem reticências', { skip: !CHROME, timeout: 60000 }, async (t) => {
  for (const largura of [1440, 390]) {
    const { p } = await abrir(t, { largura, crons: CRONS_UMA_PESSOA });
    await p.locator('#colunas .coluna').first().waitFor({ state: 'visible' });
    assert.equal(await p.locator('.coluna[data-quando="hoje"] .vez').count() >= 3, true);
    const nomes = await p.locator('#colunas .vez-nome, #dia-todo .faixa-nome').evaluateAll((ns) => ns.filter((n) => n.offsetParent).map((n) => ({ t: n.textContent, w: n.getBoundingClientRect().width, sw: n.scrollWidth, cw: n.clientWidth, over: getComputedStyle(n).textOverflow })));
    assert.ok(nomes.length >= 4, JSON.stringify(nomes));
    for (const n of nomes) assert.ok(n.sw <= n.cw && n.w > 60 && n.over !== 'ellipsis', largura + ' ' + JSON.stringify(n));
    // O nome longo quebra em linhas em vez de ser cortado.
    const longo = p.locator('.coluna[data-quando="hoje"] .vez[data-rotina="r2"] .vez-nome');
    assert.equal(await longo.textContent(), 'Emails de recrutamento e triagem de candidatos');
    assert.ok(await longo.evaluate((n) => n.getBoundingClientRect().height > 20));
    assert.equal(await semRolagem(p), true);
  }
});

test('vazio e erro de leitura', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const a = await abrir(t, { crons: null });
  await a.p.locator('#rotinas-vazio').waitFor({ state: 'visible' });
  assert.equal(await a.p.locator('#rotinas-vazio a[href="/conversa?criar=rotina"]').count(), 1);
  assert.equal(await escondido(a.p, '#semana'), true);
  const b = await abrir(t, { rotas: { '**/api/rotinas': { status: 500, contentType: 'application/json', body: '{"erro":"x"}' } } });
  await b.p.locator('#rotinas-erro').waitFor({ state: 'visible' });
  assert.equal(await b.p.locator('#rotinas-erro').getAttribute('role'), 'alert');
  // A frase é nossa; o detalhe do servidor fica pequeno e cinza, não em vermelho como se fosse o recado.
  assert.equal(await b.p.locator('#rotinas-erro strong').textContent(), 'Não consegui ler as rotinas agora.');
  assert.equal(await b.p.locator('#rotinas-erro button').textContent(), 'Tentar de novo');
  const detalhe = await b.p.locator('#rotinas-erro-texto').evaluate((n) => {
    const cor = (v) => { const s = document.createElement('span'); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };
    const st = getComputedStyle(n);
    return { cor: st.color, cinza: cor('var(--muted)'), tamanho: parseFloat(st.fontSize), frase: parseFloat(getComputedStyle(n.previousElementSibling).fontSize) };
  });
  assert.equal(detalhe.cor, detalhe.cinza, 'detalhe em cinza');
  assert.ok(detalhe.tamanho < detalhe.frase, `detalhe menor que a frase (${detalhe.tamanho} < ${detalhe.frase})`);
  assert.equal(await escondido(b.p, '#semana'), true);
});

test('movimento reduzido: ficha, cartões e colunas sem animação nem transição', { skip: !CHROME, timeout: 60000 }, async (t) => {
  const { p } = await abrir(t);
  await carta(p, 'r1').click();
  await p.locator('dialog#ficha-rotina[open]').waitFor();
  const parados = await p.evaluate(() => [...document.querySelectorAll('#ficha-rotina, .vez, .coluna, .faixa, .seta')].map((n) => {
    const c = getComputedStyle(n);
    return c.animationName === 'none' && c.transitionDuration.split(',').every((d) => d.trim() === '0s');
  }));
  assert.ok(parados.length >= 4 && parados.every(Boolean), JSON.stringify(parados));
});

test('fotos (só com ROTINAS_FOTOS): semana real e rica, ficha, vazio e erro a 1440 e 390', { skip: !CHROME || !FOTOS }, async (t) => {
  mkdirSync(FOTOS, { recursive: true });
  const rico = { crons: CRONS_RICAS, log: LOG_RICO };
  for (const largura of [1440, 390]) {
    for (const [nome, opcoes] of [['real', { crons: CRONS_UMA_PESSOA }], ['rica', rico]]) {
      const { p } = await abrir(t, { largura, ...opcoes });
      await p.locator('#colunas .coluna').first().waitFor({ state: 'visible' });
      await p.screenshot({ path: join(FOTOS, 'semana-' + nome + '-' + largura + '.png'), fullPage: true });
      if (nome === 'rica') {
        await p.locator('.vez[data-rotina="caixa"]').first().click();
        await p.locator('dialog#ficha-rotina[open]').waitFor();
        await p.waitForTimeout(200);
        await p.screenshot({ path: join(FOTOS, 'ficha-' + largura + '.png') });
        await p.keyboard.press('Escape');
        await p.keyboard.press('ArrowLeft');
        await p.screenshot({ path: join(FOTOS, 'semana-rica-ontem-' + largura + '.png'), fullPage: true });
      }
    }
    const v = await abrir(t, { largura, crons: null });
    await v.p.locator('#rotinas-vazio').waitFor({ state: 'visible' });
    await v.p.screenshot({ path: join(FOTOS, 'vazio-' + largura + '.png'), fullPage: true });
    const e = await abrir(t, { largura, rotas: { '**/api/rotinas': { status: 500, contentType: 'application/json', body: '{"erro":"config/crons.json corrompido: restaure pelo git."}' } } });
    await e.p.locator('#rotinas-erro').waitFor({ state: 'visible' });
    await e.p.screenshot({ path: join(FOTOS, 'erro-' + largura + '.png'), fullPage: true });
  }
});
