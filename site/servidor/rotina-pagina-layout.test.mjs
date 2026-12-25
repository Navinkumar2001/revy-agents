// A página de uma rotina (/rotinas?id=) no navegador: horário, liga/desliga, últimas vezes, Detalhes e Apagar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { abrir, CHROME, EVENTO, itemNaFila, lerRotina, LOG_EVENTO, MOD_EVENTO, PR, semRolagem } from './rotinas-navegador.mjs';
import { filaEmMemoria } from '../../ops/rotinas/fila.mjs';
import { versaoDaRotina } from '../../ops/aprovacao/rotinas.mjs';
import { AGORA, CRONS, CRONS_RICAS } from './rotinas-fixture.mjs';

const opcoes = { skip: !CHROME, timeout: 60000 };
const pagina = (t, id, o = {}) => abrir(t, { ...o, caminho: `/rotinas?id=${id}` });
const marcados = (p) => p.locator('#dias [aria-pressed=true]').evaluateAll((ns) => ns.map((n) => n.textContent));

test('clicar no cartão abre a página; o voltar do navegador e o botão devolvem a lista, a vista e o foco', opcoes, async (t) => {
  const { p } = await abrir(t);
  await p.click('.rt-vistas [data-vista=dia]');
  for (const volta of [() => p.goBack(), () => p.click('#voltar')]) {
    await p.locator('.rt-cartao[data-rotina=r1]').click();
    assert.match(p.url(), /\/rotinas\?id=r1$/);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'nome');
    assert.equal(await p.locator('#lista').isVisible(), false);
    await volta();
    await p.locator('#lista').waitFor({ state: 'visible' });
    assert.match(p.url(), /\/rotinas$/);
    assert.equal(await p.locator('.rt-vistas [aria-pressed=true]').textContent(), 'Dia');
    assert.equal(await p.evaluate(() => document.activeElement.dataset.rotina), 'r1');
  }
});

test('aberta pelo endereço: Voltar vai para a lista; id que não existe cai na lista', opcoes, async (t) => {
  const a = await pagina(t, 'r1');
  await a.p.click('#voltar');
  assert.match(a.p.url(), /\/rotinas$/); assert.equal(await a.p.locator('#lista').isVisible(), true);
  const b = await pagina(t, 'nao-existe');
  assert.match(b.p.url(), /\/rotinas$/); assert.equal(await b.p.locator('#rotina').isVisible(), false);
});

test('a página diz a próxima vez, quem faz, o pedido e as últimas vezes; cena e ficha terminam na mesma linha', opcoes, async (t) => {
  const { p } = await pagina(t, 'regar', { agentes: { jardineiro: { nome: 'Jardineiro', personagem: 'vendas' } }, crons: [{ id: 'regar', pessoa: 'ana', agente: 'jardineiro', nome: 'Regar', horario: '0 9 * * 1-5', pedido: 'Regue tudo.' }],
    log: [{ quando: '2026-12-07T12:00:00.000Z', id: 'regar', pessoa: 'ana', conversa: '0a0a0a0a-1111-4222-8333-444444444444', erro: 'entrega falhou' }, { quando: '2026-12-04T12:00:00.000Z', id: 'regar', pessoa: 'ana', entregue: true }] });
  assert.deepEqual([await p.locator('#proxima-rotulo').textContent(), await p.locator('#proxima').textContent()], ['Próxima', 'Amanhã, 09:00']);
  assert.equal(await p.locator('#boneco').getAttribute('src'), '/personagens/vendas.png');
  assert.deepEqual([await p.locator('#conversar').textContent(), await p.locator('#conversar').getAttribute('href')], ['Conversar com Jardineiro', '/conversa?agente=jardineiro']);
  await p.locator('#pedido p', { hasText: 'Regue tudo.' }).waitFor();
  const vezes = p.locator('.rt-vez');
  assert.deepEqual(await vezes.evaluateAll((ns) => ns.map((n) => [n.tagName, n.textContent, n.dataset.marca])), [['A', 'Hoje7', 'falha'], ['DIV', 'sex4', 'ok']]);
  assert.equal(await vezes.first().getAttribute('href'), '/conversa?agente=jardineiro&abrir=0a0a0a0a-1111-4222-8333-444444444444');
  assert.equal(await p.locator('.rt-motivo').textContent(), 'Falhou: entrega falhou');
  const [cena, ficha] = await p.evaluate(() => ['.rt-cena', '.rt-ficha'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.top, b.bottom]; }));
  assert.deepEqual(cena, ficha);
});

test('horário: 24 h em qualquer língua do navegador; dias livres; Desfazer volta e Salvar grava', opcoes, async (t) => {
  const { p, raiz } = await pagina(t, 'r1');
  assert.equal(await p.locator('#hora-h option').count(), 24);
  assert.equal(await p.locator('#hora-h option').last().textContent(), '23');
  assert.deepEqual(await marcados(p), ['seg', 'ter', 'qua', 'qui', 'sex']);
  assert.equal(await p.locator('#dias-nome').textContent(), 'Segunda a sexta');
  assert.equal(await p.locator('#salvar-barra').isVisible(), false);
  await p.click('#dias [data-semana="2"]'); await p.click('#dias [data-semana="4"]'); await p.selectOption('#hora-h', '07'); await p.selectOption('#hora-m', '30');
  assert.equal(await p.locator('#dias-nome').textContent(), '');
  assert.equal(lerRotina(raiz, 'r1').horario, '0 9 * * 1-5', 'nada grava antes do Salvar');
  await p.click('#desfazer');
  assert.deepEqual([await p.locator('#hora-h').inputValue(), (await marcados(p)).length, await p.locator('#salvar-barra').isVisible()], ['09', 5, false]);
  await p.click('#dias [data-semana="2"]'); await p.click('#dias [data-semana="4"]'); await p.selectOption('#hora-h', '07'); await p.selectOption('#hora-m', '30');
  const pedido = p.waitForRequest('**/api/rotinas/horario'); await p.click('#salvar');
  assert.deepEqual((await pedido).postDataJSON(), { id: 'r1', hora: '07:30', dias: [1, 3, 5] });
  await p.locator('#salvar-barra').waitFor({ state: 'hidden' });
  assert.equal(lerRotina(raiz, 'r1').horario, '30 7 * * 1,3,5');
  assert.equal(await p.locator('#proxima').textContent(), 'Quarta, 07:30');
  await p.click('#voltar');
  assert.deepEqual(await p.locator('.rt-cartao[data-rotina=r1]').evaluateAll((ns) => ns.map((n) => n.closest('.rt-coluna').dataset.dia)), ['2026-12-07', '2026-12-09', '2026-12-11']);
});

test('sem nenhum dia não dá para salvar; erro do servidor aparece e guarda o que a pessoa mudou', opcoes, async (t) => {
  const { p } = await pagina(t, 'r2', { rotas: { '**/api/rotinas/horario': { status: 409, contentType: 'application/json', body: '{"erro":"falhou de propósito"}' } } });
  for (let d = 0; d < 7; d += 1) await p.click(`#dias [data-semana="${d}"]`);
  assert.deepEqual([await p.locator('#salvar').textContent(), await p.locator('#salvar').isDisabled()], ['Escolha um dia', true]);
  await p.click('#dias [data-semana="3"]'); await p.click('#salvar');
  await p.locator('#erro', { hasText: 'Não deu para salvar o horário: falhou de propósito.' }).waitFor();
  assert.deepEqual(await marcados(p), ['qua']);
  assert.equal(await p.locator('#salvar').textContent(), 'Salvar');
});

test('uma leitura nova não apaga o horário que a pessoa está mudando', opcoes, async (t) => {
  const { p } = await pagina(t, 'r1');
  await p.click('#dias [data-semana="6"]');
  const lida = p.waitForResponse('**/api/rotinas'); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await lida;
  await p.waitForTimeout(100);
  assert.equal((await marcados(p)).includes('sáb'), true);
  assert.equal(await p.locator('#salvar-barra').isVisible(), true);
});

test('ligar e desligar grava, apaga a cena e mantém o foco; com erro, o interruptor volta', opcoes, async (t) => {
  const { p, raiz } = await pagina(t, 'r1');
  await p.focus('#ligada'); await p.keyboard.press('Space');
  await p.locator('#cena[data-desligada]').waitFor();
  assert.equal(lerRotina(raiz, 'r1').ligada, false);
  assert.equal(await p.locator('#proxima').textContent(), 'Desligada');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'ligada');
  const b = await pagina(t, 'r1', { rotas: { '**/api/rotinas/ligar': { status: 409, contentType: 'application/json', body: '{"erro":"falhou de propósito"}' } } });
  await b.p.click('#ligada');
  await b.p.locator('#erro', { hasText: 'Não deu para desligar: falhou de propósito.' }).waitFor();
  assert.equal(await b.p.locator('#ligada').getAttribute('aria-checked'), 'true');
});

test('lembrete de uma vez e horário fora do comum: em palavras, com Mudar pela conversa; o cron cru só na dica', opcoes, async (t) => {
  const a = await pagina(t, 'r4');
  assert.equal(await a.p.locator('#ligada').isVisible(), false);
  assert.equal(await a.p.locator('#horario').isVisible(), false);
  assert.equal(await a.p.locator('#quando-mudar').getAttribute('href'), '/conversa?de=rotinas');
  assert.equal(await a.p.locator('#proxima').textContent(), 'Hoje, 14:30');
  const b = await pagina(t, 'r9', { crons: [...CRONS_RICAS, { id: 'r9', pessoa: 'ana', nome: 'Dia sim, dia não', horario: '0 8 */2 * *', pedido: 'olhar', enviaPara: [] }] });
  assert.deepEqual([await b.p.locator('#quando').textContent(), await b.p.locator('#quando').getAttribute('title')], ['Horário personalizado', '0 8 */2 * *']);
});

test('rotina de um agente apagado: diz de quem era e religa', opcoes, async (t) => {
  const { p, raiz } = await abrir(t);
  const arquivo = join(raiz, 'config', 'crons.json');
  writeFileSync(arquivo, JSON.stringify(JSON.parse(readFileSync(arquivo, 'utf8')).map((c) => (['r1', 'r4'].includes(c.id) ? { ...c, ligada: false, veioDe: 'Zeca Inventado' } : c))));
  for (const id of ['r1', 'r4']) {
    await p.goto(p.url().replace(/\/rotinas.*/, `/rotinas?id=${id}`));
    await p.locator('#origem', { hasText: 'Era do agente Zeca Inventado, que foi apagado.' }).waitFor();
    await p.click('#ligada'); await p.locator('#cena:not([data-desligada])').waitFor();
    assert.equal(lerRotina(raiz, id).ligada, undefined);
  }
});

test('evento: gatilho em palavras, quando olhou, sem horário; título de terceiro é texto e só URL do GitHub vira link', opcoes, async (t) => {
  const fila = filaEmMemoria(), titulo = 'PR <img src=x onerror=alert(1)>';
  await fila.gravarFonte('ev', { consultada: AGORA - 2 * 60000 });
  await itemNaFila(fila, 'a/b#1', { ...PR, titulo, url: 'https://github.com/a/b/pull/1', github: { slug: 'a/b', numero: 1 } }, 'feito', Date.parse('2026-12-07T13:20:00.000Z'));
  await itemNaFila(fila, 'a/b#2', { titulo: 'sem link', url: 'https://evil.example/pr/2', github: { slug: 'a/b', numero: 2 } }, 'feito', Date.parse('2026-12-07T13:15:00.000Z'));
  const { p, raiz } = await pagina(t, 'ev', { modulos: MOD_EVENTO, crons: [...CRONS, EVENTO], log: LOG_EVENTO, fila });
  assert.equal(await p.locator('#proxima').textContent(), 'Olhou há 2 min');
  assert.equal(await p.locator('#horario').isVisible(), false);
  assert.match(await p.locator('#quando').textContent(), /AcmeLabs\/caixa-de-ferramentas/);
  const itens = p.locator('.rt-itens li');
  assert.equal(await itens.count(), 3);
  assert.deepEqual(await itens.locator('a').evaluateAll((ns) => ns.map((n) => [n.textContent, n.href, n.rel, n.target])), [[`#1 ${titulo}: review enviado`, 'https://github.com/a/b/pull/1', 'noopener noreferrer', '_blank']]);
  assert.equal(await p.locator('.rt-itens img').count(), 0);
  await p.click('#ligada'); await p.locator('#cena[data-desligada]').waitFor();
  assert.equal(lerRotina(raiz, 'ev').ligada, false);
});

test('Detalhes: de quem é, para onde vai e as ações; Apagar pede confirmação e volta para a lista', opcoes, async (t) => {
  const { p, raiz } = await abrir(t);
  await p.locator('.rt-cartao[data-rotina=r1]').first().click();
  await p.locator('#pedido p').waitFor(); await p.click('#detalhes-abrir');
  assert.deepEqual(await p.locator('#detalhes h3').allTextContents(), ['De quem é', 'Para onde vai', 'Ações com efeito']);
  assert.match(await p.locator('#detalhes').textContent(), /Telegram · tópico Rotinas/);
  await p.click('#apagar'); await p.click('#apagar-nao');
  assert.ok(lerRotina(raiz, 'r1'));
  await p.click('#apagar'); await p.click('#apagar-sim');
  await p.locator('#lista').waitFor({ state: 'visible' });
  assert.equal(lerRotina(raiz, 'r1'), undefined);
  assert.equal(await p.locator('.rt-cartao[data-rotina=r1]').count(), 0);
});

test('Detalhes: a ação sai em palavras, também a da ferramenta que o painel não conhece', opcoes, async (t) => {
  const base = { id: 'embalar', pessoa: 'ana', nome: 'Embalar', horario: '0 9 * * 1-5', pedido: 'embala os pedidos', enviaPara: ['rotinas'] };
  const { p } = await pagina(t, 'embalar', { crons: [{ ...base, versao: versaoDaRotina(base), acoes: ['composio__GMAIL_SEND_EMAIL', 'lojinha__empacotar_pedido'] }] });
  await p.click('#detalhes-abrir');
  assert.deepEqual(await p.locator('#detalhes li b').allTextContents(), ['Mandar um e-mail pelo Gmail', 'Empacotar pedido no lojinha']);
  assert.doesNotMatch(await p.locator('#detalhes').textContent(), /__|GMAIL_/);
});

test('390 px: a página cabe na tela, com e sem a barra de salvar', opcoes, async (t) => {
  const { p } = await pagina(t, 'r2', { largura: 390 });
  assert.equal(await semRolagem(p), true);
  await p.click('#dias [data-semana="6"]');
  const b = await p.locator('#salvar-barra').boundingBox();
  assert.ok(b.x >= 0 && b.x + b.width <= 390);
  assert.equal(await semRolagem(p), true);
});
