// A seção "Voz" do Meu perfil no navegador (peça 9, Task 7b): resumo, formulário, salvar, só o dono com o módulo ligado,
// 1440 e 390 px. Servidor real, workspace temporário, nada de rede. Fotos: VOZ_FOTOS=<pasta>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { resumoDaVoz } from '../publico/voz-perfil.js';

const CHROME = encontrarChrome();
const FOTOS = process.env.VOZ_FOTOS;
const T = Date.parse('2026-11-11T15:00:00Z');
const sem = { skip: !CHROME, timeout: 90_000 };
const VOZ = { nome: 'Jarvis', modo: 'debochado', voz: 'Charon', paciencia: 'normal', sensibilidade: 'normal', respostas: 'curtas', camadas: { agenda: true, email: true, projetos: true } };

async function subir(t, { modulos = { voz: true }, voz } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'voz-perfil-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos, ...(voz && { voz }) }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  const conversas = { donaDe: async () => null, registrar: async () => ({}), listar: async () => [] };
  const push = { avisar: async () => ({}), chavePublica: () => 'k' };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, conversas, push, env: {} });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => { s.closeAllConnections(); return new Promise((ok) => s.close(ok)); });
  return { raiz, url: `http://127.0.0.1:${s.address().port}`, rebaixar: () => writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {} })) };
}
let navegadorUnico;
test.after(async () => { await navegadorUnico?.close(); });
async function abrir(t, { pessoa = 'ana', largura = 1440, altura = 900, rotas = {}, ...opcoes } = {}) {
  const srv = await subir(t, opcoes);
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: pessoa, senha: `senha-da-${pessoa}-123` }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  if (pessoa === 'bia') await srv.rebaixar();
  navegadorUnico ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegadorUnico.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce' });
  t.after(() => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  const p = await ctx.newPage();
  const pedidos = []; p.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
  for (const [padrao, f] of Object.entries(rotas)) await p.route(padrao, f);
  await p.goto(srv.url + '/perfil');
  await p.locator('#p-nome').waitFor();
  return { ...srv, p, pedidos, cookie: `${nome}=${valor}` };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome), fullPage: true }); };

test('resumoDaVoz: nome, modo e voz numa linha; sem nome diz Sem nome', () => {
  const opcoes = { modos: [{ id: 'debochado', nome: 'Debochado' }, { id: 'direto', nome: 'Direto' }] };
  assert.equal(resumoDaVoz(VOZ, opcoes), 'Jarvis · Debochado · voz Charon');
  assert.equal(resumoDaVoz({ ...VOZ, nome: '', modo: 'direto', voz: 'Kore' }, opcoes), 'Sem nome · Direto · voz Kore');
});

test('desligado: o /perfil é o mesmo HTML, sem a seção Voz e sem pedir voz-perfil.js', sem, async (t) => {
  const desligado = await abrir(t, { modulos: {} });
  assert.equal(await desligado.p.locator('#voz-bloco').count(), 0);
  assert.ok(!desligado.pedidos.some((x) => x.includes('voz-perfil')));
  const ligado = await subir(t);
  const pegar = async (srv, cookie) => (await fetch(srv.url + '/perfil', { headers: { cookie } })).text();
  const e = await fetch(ligado.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookieLigado = e.headers.get('set-cookie').split(';')[0];
  assert.equal(await pegar(desligado, desligado.cookie), await pegar(ligado, cookieLigado));
  assert.equal((await fetch(desligado.url + '/voz-perfil.js', { headers: { cookie: desligado.cookie } })).status, 404);
});

test('colaborador: nada de seção Voz mesmo com o módulo ligado', sem, async (t) => {
  const r = await abrir(t, { pessoa: 'bia', voz: VOZ });
  assert.equal(await r.p.locator('#voz-bloco').count(), 0);
  assert.ok(!r.pedidos.some((x) => x.includes('voz-perfil')));
});

test('dono: resumo, Editar abre o formulário, Salvar grava e atualiza o resumo; Cancelar descarta', sem, async (t) => {
  const r = await abrir(t, { voz: VOZ });
  const { p } = r;
  await p.locator('#voz-resumo').waitFor();
  assert.equal(await p.locator('#voz-resumo').textContent(), 'Jarvis · Debochado · voz Charon');
  assert.equal(await p.locator('#voz-form').evaluate((n) => getComputedStyle(n).display), 'none');
  await foto(p, 'perfil-voz-resumo-1440.png');
  await p.locator('#voz-editar').click();
  assert.equal(await p.locator('#voz-editar').evaluate((n) => getComputedStyle(n).display), 'none');
  assert.equal(await p.locator('input[name="v-modo"]').count(), 4);
  assert.equal(await p.locator('input[name="v-modo"]:checked').inputValue(), 'debochado');
  assert.ok(await semRolagem(p));
  await foto(p, 'perfil-voz-form-1440.png');
  // Cancelar descarta a edição
  await p.locator('#v-nome').fill('Outro');
  await p.locator('#voz-cancelar').click();
  assert.equal(await p.locator('#voz-resumo').textContent(), 'Jarvis · Debochado · voz Charon');
  // Editar de novo, trocar e salvar
  await p.locator('#voz-editar').click();
  assert.equal(await p.locator('#v-nome').inputValue(), 'Jarvis');
  await p.locator('#v-nome').fill('Fênix');
  await p.locator('input[name="v-modo"][value="formal"]').check();
  await p.locator('#v-voz').selectOption('Kore');
  await p.locator('#v-pac').selectOption('paciente');
  await p.locator('#v-sen').selectOption('alta');
  await p.locator('#v-res').selectOption('normais');
  await p.getByLabel('E-mail').uncheck();
  await p.locator('#voz-form button[type="submit"]').click();
  await p.waitForFunction(() => document.querySelector('#voz-resumo').textContent === 'Fênix · Formal · voz Kore');
  await p.locator('.toast', { hasText: 'Salvo. Vale a partir da próxima chamada.' }).waitFor();
  assert.equal(await p.locator('#voz-msg').textContent(), '');
  const arquivo = JSON.parse(await readFile(join(r.raiz, 'config', 'cliente.json'), 'utf8'));
  assert.deepEqual(arquivo.voz, { nome: 'Fênix', modo: 'formal', voz: 'Kore', paciencia: 'paciente', sensibilidade: 'alta', respostas: 'normais', camadas: { agenda: true, email: false, projetos: true } });
});

test('dono: nome fora da regra mostra o erro na seção e não grava', sem, async (t) => {
  const r = await abrir(t, { voz: VOZ });
  await r.p.locator('#voz-editar').click();
  await r.p.locator('#v-nome').fill('Jar<vis>');
  await r.p.locator('#voz-form button[type="submit"]').click();
  await r.p.waitForFunction(() => document.querySelector('#voz-msg').classList.contains('erro'));
  assert.match(await r.p.locator('#voz-msg').textContent(), /letras, espaço e hífen/);
  assert.equal(JSON.parse(await readFile(join(r.raiz, 'config', 'cliente.json'), 'utf8')).voz.nome, 'Jarvis');
});

test('celular 390 px: sem rolagem lateral, resumo e formulário', sem, async (t) => {
  const r = await abrir(t, { voz: VOZ, largura: 390, altura: 844 });
  await r.p.locator('#voz-resumo').waitFor();
  assert.ok(await semRolagem(r.p));
  await foto(r.p, 'perfil-voz-resumo-390.png');
  await r.p.locator('#voz-editar').click();
  assert.ok(await semRolagem(r.p));
  await foto(r.p, 'perfil-voz-form-390.png');
});

test('sem a chave voz no arquivo: o formulário abre com os padrões (sem nome, direto, Charon)', sem, async (t) => {
  const r = await abrir(t);
  await r.p.locator('#voz-resumo').waitFor();
  assert.equal(await r.p.locator('#voz-resumo').textContent(), 'Sem nome · Direto · voz Charon');
});

test('perfil: sucesso vira aviso (toast) com role=status; erro e "Enviando" ficam na linha do crachá', sem, async (t) => {
  const { p } = await abrir(t);
  const caixa = p.locator('#avisos');
  assert.equal(await caixa.getAttribute('role'), 'status');
  assert.equal(await caixa.getAttribute('aria-live'), 'polite');
  await p.locator('#p-nome').fill('Ana Maria'); await p.locator('#p-nome').blur();
  await p.locator('.toast').waitFor();
  assert.equal(await p.locator('.toast').textContent(), 'Nome salvo.');
  assert.equal(await p.locator('#cracha-msg').innerText(), '');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  await p.locator('#p-foto').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => document.querySelector('.toast')?.textContent === 'Foto trocada.');
  assert.equal(await p.locator('#cracha-msg').innerText(), '');
  await p.locator('#tirar-foto').click();
  await p.waitForFunction(() => document.querySelector('.toast')?.textContent === 'Foto tirada.');
  assert.equal(await p.locator('.toast').count(), 1);
  await p.locator('#p-foto').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  assert.equal(await p.locator('#cracha-msg').innerText(), 'Use uma foto png, jpg ou webp.');
  assert.equal(await p.locator('#cracha-msg').evaluate((e) => e.classList.contains('erro')), true);
  assert.equal(await semRolagem(p), true);
});

// Leitura que falha não é "nada usado": "Não consegui ler agora." com Tentar de novo; o erro cru não aparece.
test('trocar senha com campo vazio: o erro aparece no formulário, não no balão do navegador', sem, async (t) => {
  const { p } = await abrir(t);
  await p.click('#senha-abrir');
  assert.equal(await p.locator('#senha-form').evaluate((f) => f.noValidate), true, 'sem validação nativa');
  await p.locator('#senha-form [type=submit]').click();
  assert.equal(await p.locator('#senha-msg').textContent(), 'Preencha a senha atual.');
  assert.equal(await p.locator('#senha-msg').evaluate((n) => n.classList.contains('erro')), true);
  assert.equal(await p.locator('#s-atual').getAttribute('aria-invalid'), 'true');
  assert.equal(await p.locator('#s-atual').evaluate((n) => n === document.activeElement), true);
  await p.fill('#s-atual', 'senha-da-ana-123');
  // Digitar no campo já tira a marca de erro e a mensagem, sem esperar o próximo envio.
  assert.equal(await p.locator('#s-atual').getAttribute('aria-invalid'), null);
  assert.equal(await p.locator('#senha-msg').textContent(), '');
  await p.locator('#senha-form [type=submit]').click();
  assert.equal(await p.locator('#senha-msg').textContent(), 'Preencha a senha nova.');
  assert.equal(await p.locator('#s-atual').getAttribute('aria-invalid'), null);
});

test('Meu uso: leitura que falha diz "Não consegui ler agora" com Tentar de novo; depois de ler, "Nada usado" é outra frase', sem, async (t) => {
  let falhar = true;
  const responder = (corpo) => (r) => (falhar ? r.fulfill({ status: 500, json: { erro: 'connect ECONNREFUSED 127.0.0.1:5432' } }) : r.fulfill({ json: corpo }));
  const { p } = await abrir(t, { modulos: {}, rotas: {
    '**/api/estado': responder({ consumo: { pessoas: [{ id: 'ana', hoje: { usd: 0, porModelo: [] } }] } }),
    '**/api/perfil/uso': responder({ mes: [] }),
  } });
  for (const id of ['#hoje-total', '#mes-total']) await p.locator(id, { hasText: 'Não consegui ler agora.' }).waitFor();
  assert.equal(await p.getByRole('button', { name: 'Tentar de novo' }).count(), 2);
  assert.equal(await p.getByText('ECONNREFUSED').count(), 0, 'o erro do servidor não vira texto da tela');
  assert.equal(await p.getByText(/Sem leitura/).count(), 0);
  // Tentar de novo pelo teclado e falhar de novo: o foco vai para o botão novo, não para o body.
  await p.locator('#hoje-total + .tentar').focus();
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.activeElement?.matches('#hoje-total + .tentar'), null, { timeout: 5000 });
  falhar = false;
  await p.getByRole('button', { name: 'Tentar de novo' }).first().click();
  await p.locator('#hoje-total', { hasText: 'Nada usado hoje.' }).waitFor();
  await p.locator('#mes-total', { hasText: 'Nada usado este mês.' }).waitFor();
  assert.equal(await p.getByRole('button', { name: 'Tentar de novo' }).count(), 0);
  await foto(p, 'perfil-uso-lido-1440.png');
});

test('Meu uso: /api/estado com 200 mas hoje: null (o servidor não leu o uso) também é "Não consegui ler agora"', sem, async (t) => {
  const { p } = await abrir(t, { modulos: {}, rotas: {
    '**/api/estado': (r) => r.fulfill({ json: { avisos: ['consumo: uso indisponível'], consumo: { pessoas: [{ id: 'ana', hoje: null }] } } }),
    '**/api/perfil/uso': (r) => r.fulfill({ json: { mes: [] } }),
  } });
  await p.locator('#hoje-total', { hasText: 'Não consegui ler agora.' }).waitFor();
  assert.equal(await p.locator('#hoje-total + .tentar').textContent(), 'Tentar de novo');
  assert.equal(await p.getByText(/Sem leitura|Nada usado hoje/).count(), 0, 'falha de leitura não parece vazio');
});

test('Meu uso do colaborador: sem a coluna Hoje (o consumo do dia é só do dono), nada de "sem leitura"', sem, async (t) => {
  const { p } = await abrir(t, { pessoa: 'bia', modulos: {}, rotas: { '**/api/perfil/uso': (r) => r.fulfill({ json: { mes: [] } }) } });
  await p.locator('#mes-total', { hasText: 'Nada usado este mês.' }).waitFor();
  await p.waitForFunction(() => document.getElementById('hoje-total').closest('.uso-col').hidden);
  assert.equal(await p.locator('#hoje-total').isVisible(), false);
  assert.equal(await p.getByText(/Sem leitura|Não consegui/).count(), 0);
});
