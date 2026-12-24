// Ajustes (e o que ficou no Meu perfil) e a linha "Conversa por voz" no navegador (peça 9, Task 7b): resumo, formulário, salvar, só o dono com o módulo ligado,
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

// t.after roda na ordem do registro, e aqui a limpeza precisa ser ao contrário: página, servidor e só então a pasta.
// Com a pasta apagada antes, a página ia para /entrar e o servidor não fechava mais.
const limpezas = new WeakMap();
function aoFim(t, limpar) {
  if (!limpezas.has(t)) { const pilha = []; limpezas.set(t, pilha); t.after(async () => { while (pilha.length) await pilha.pop()(); }); }
  limpezas.get(t).push(limpar);
}

async function subir(t, { modulos = { voz: true }, voz } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'voz-perfil-')); aoFim(t, () => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos, ...(voz && { voz }) }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  const conversas = { donaDe: async () => null, registrar: async () => ({}), listar: async () => [] };
  const push = { avisar: async () => ({}), chavePublica: () => 'k' };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, conversas, push, env: {} });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); aoFim(t, () => { s.closeAllConnections(); return new Promise((ok) => s.close(ok)); });
  return { raiz, url: `http://127.0.0.1:${s.address().port}`, rebaixar: () => writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {} })) };
}
let navegadorUnico;
test.after(async () => { await navegadorUnico?.close(); });
async function abrir(t, { pessoa = 'ana', largura = 1440, altura = 900, rotas = {}, permissao, rota = '/ajustes#geral', fusoDoNavegador, ...opcoes } = {}) {
  const srv = await subir(t, opcoes);
  const e = await fetch(srv.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: pessoa, senha: `senha-da-${pessoa}-123` }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  if (pessoa === 'bia') await srv.rebaixar();
  navegadorUnico ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegadorUnico.newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: 'reduce', ...(fusoDoNavegador && { timezoneId: fusoDoNavegador }) });
  aoFim(t, () => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }]);
  if (permissao) await ctx.addInitScript((v) => { Object.defineProperty(Notification, 'permission', { get: () => v }); Notification.requestPermission = async () => v; }, permissao);
  const p = await ctx.newPage();
  const pedidos = []; p.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
  for (const [padrao, f] of Object.entries(rotas)) await p.route(padrao, f);
  await p.goto(srv.url + rota);
  await p.locator(rota === '/perfil' ? '#p-nome' : '.aj-folha .aj-cartao').first().waitFor();
  return { ...srv, p, pedidos, cookie: `${nome}=${valor}` };
}
const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const foto = async (p, nome) => { if (!FOTOS) return; mkdirSync(FOTOS, { recursive: true }); await p.screenshot({ path: join(FOTOS, nome), fullPage: true }); };

test('resumoDaVoz: nome, modo e voz numa linha; sem nome diz Sem nome', () => {
  const opcoes = { modos: [{ id: 'debochado', nome: 'Debochado' }, { id: 'direto', nome: 'Direto' }] };
  assert.equal(resumoDaVoz(VOZ, opcoes), 'Jarvis, debochado, voz Charon');
  assert.equal(resumoDaVoz({ ...VOZ, nome: '', modo: 'direto', voz: 'Kore' }, opcoes), 'Sem nome, direto, voz Kore');
});

test('desligado: o /ajustes é o mesmo HTML, sem a linha Voz e sem pedir voz-perfil.js', sem, async (t) => {
  const desligado = await abrir(t, { modulos: {} });
  assert.equal(await desligado.p.locator('#voz-bloco').count(), 0);
  assert.ok(!desligado.pedidos.some((x) => x.includes('voz-perfil')));
  const ligado = await subir(t);
  const pegar = async (srv, cookie) => (await fetch(srv.url + '/ajustes', { headers: { cookie } })).text();
  const e = await fetch(ligado.url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookieLigado = e.headers.get('set-cookie').split(';')[0];
  assert.equal(await pegar(desligado, desligado.cookie), await pegar(ligado, cookieLigado));
  assert.equal((await fetch(desligado.url + '/voz-perfil.js', { headers: { cookie: desligado.cookie } })).status, 404);
});

test('colaborador: nada da linha Voz mesmo com o módulo ligado', sem, async (t) => {
  const r = await abrir(t, { pessoa: 'bia', voz: VOZ });
  assert.equal(await r.p.locator('#voz-bloco').count(), 0);
  assert.ok(!r.pedidos.some((x) => x.includes('voz-perfil')));
});

test('dono: resumo, Editar abre o formulário, Salvar grava e atualiza o resumo; Cancelar descarta', sem, async (t) => {
  const r = await abrir(t, { voz: VOZ });
  const { p } = r;
  await p.locator('#voz-resumo').waitFor();
  assert.equal(await p.locator('#voz-resumo').textContent(), 'Jarvis, debochado, voz Charon');
  assert.equal(await p.locator('#voz-janela').evaluate((d) => d.open), false);
  await foto(p, 'perfil-voz-resumo-1440.png');
  const antes = await p.locator('.aj-folha').evaluate((n) => n.getBoundingClientRect().height);
  await p.locator('#voz-editar').click();
  assert.equal(await p.locator('#voz-janela').evaluate((d) => d.open), true);
  assert.equal(await p.locator('.aj-folha').evaluate((n) => n.getBoundingClientRect().height), antes, 'o popup não mexe na página');
  assert.ok(await p.locator('#voz-janela').evaluate((d) => d.scrollHeight <= d.clientHeight), 'cabe sem rolar');
  assert.equal(await p.locator('input[name="v-modo"]').count(), 4);
  assert.equal(await p.locator('input[name="v-modo"]:checked').inputValue(), 'debochado');
  assert.ok(await semRolagem(p));
  await foto(p, 'perfil-voz-form-1440.png');
  // Cancelar descarta a edição
  await p.locator('#v-nome').fill('Outro');
  await p.locator('#voz-cancelar').click();
  assert.equal(await p.locator('#voz-resumo').textContent(), 'Jarvis, debochado, voz Charon');
  // Editar de novo, trocar e salvar
  await p.locator('#voz-editar').click();
  assert.equal(await p.locator('#v-nome').inputValue(), 'Jarvis');
  await p.locator('#v-nome').fill('Fênix');
  await p.locator('input[name="v-modo"][value="formal"]').check();
  await p.locator('#v-voz').selectOption('Kore');
  await p.locator('.voz-mais summary').click();
  await p.locator('input[name="v-pac"][value="paciente"]').check();
  await p.locator('input[name="v-sen"][value="alta"]').check();
  await p.locator('input[name="v-res"][value="normais"]').check();
  await p.getByLabel('E-mail').uncheck();
  await p.locator('#voz-form button[type="submit"]').click();
  await p.waitForFunction(() => document.querySelector('#voz-resumo').textContent === 'Fênix, formal, voz Kore');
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
  assert.equal(await r.p.locator('#voz-resumo').textContent(), 'Sem nome, direto, voz Charon');
});

test('perfil: sucesso vira aviso (toast) com role=status; erro e "Enviando" ficam na linha do crachá', sem, async (t) => {
  const { p } = await abrir(t, { rota: '/perfil' });
  const caixa = p.locator('#avisos');
  assert.equal(await caixa.getAttribute('role'), 'status');
  assert.equal(await caixa.getAttribute('aria-live'), 'polite');
  await p.locator('#p-nome').fill('Ana Maria'); await p.locator('#p-nome').blur();
  await p.locator('.toast').waitFor();
  assert.equal(await p.locator('.toast').textContent(), 'Nome salvo.');
  assert.equal(await p.locator('#cracha-msg').innerText(), '');
  const png = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 8; return c.toDataURL().split(',')[1]; }), 'base64'); // o enquadrar decodifica: precisa ser imagem de verdade
  await p.locator('#p-foto').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  // A foto passa pelo enquadrar; só o quadrado recortado sobe.
  await p.locator('#enquadrar[open] #enq-salvar').click();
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

test('trocar senha com campo vazio: o erro aparece no formulário, não no balão do navegador', sem, async (t) => {
  const { p } = await abrir(t, { rota: '/perfil' });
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

test('trocar senha: o erro fica embaixo do campo errado, também na senha curta e na repetição diferente', sem, async (t) => {
  const { p } = await abrir(t, { rota: '/perfil' });
  await p.click('#senha-abrir');
  const minimo = await p.locator('#senha-minimo').textContent();
  assert.match(minimo, /^Pelo menos \d+ letras ou números\.$/);
  const enviar = async (nova, conf) => { await p.fill('#s-atual', 'senha-da-ana-123'); await p.fill('#s-nova', nova); await p.fill('#s-conf', conf); await p.locator('#senha-form [type=submit]').click(); };
  const onde = () => p.evaluate(() => [document.querySelector('#senha-msg').previousElementSibling.id, document.activeElement.id, document.activeElement.getAttribute('aria-invalid')]);
  await enviar('abc', 'abc');
  assert.match(await p.locator('#senha-msg').textContent(), /precisa de pelo menos/);
  assert.deepEqual(await onde(), ['s-nova', 's-nova', 'true']);
  await enviar('uma-senha-nova-456', 'outra-senha-nova-456');
  assert.equal(await p.locator('#senha-msg').textContent(), 'As duas senhas novas não são iguais.');
  assert.deepEqual(await onde(), ['s-conf', 's-conf', 'true']);
  await enviar('uma-senha-nova-456', 'uma-senha-nova-456');
  await p.locator('.toast', { hasText: 'Senha trocada.' }).waitFor();
  assert.equal(await p.locator('#senha-form').isVisible(), false);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'senha-abrir', 'o foco volta para o botão');
});

const AVISOS = '/ajustes#notificacoes';
for (const [permissao, frase, botao] of [['default', /^Desligados/, true], ['granted', /^Ligados/, false], ['denied', /^Bloqueados/, false]]) {
  test(`avisos no celular com a permissão ${permissao}`, sem, async (t) => {
    const { p } = await abrir(t, { modulos: {}, permissao, rota: AVISOS });
    await p.locator('#aj-push .aj-txt span', { hasText: frase }).waitFor();
    assert.equal(await p.locator('#aj-push [data-a="push"]').isVisible(), botao);
  });
}

test('avisos no celular: ativar que falha diz isso e deixa o botão para tentar de novo', sem, async (t) => {
  const { p } = await abrir(t, { modulos: {}, permissao: 'default', rota: AVISOS, rotas: { '**/sw.js': (r) => r.abort() } });
  await p.click('#aj-push [data-a="push"]');
  await p.locator('#aj-push .aj-txt span', { hasText: 'Não consegui ativar agora. Tente de novo.' }).waitFor();
  assert.equal(await p.locator('#aj-push [data-a="push"]').isEnabled(), true);
});

test('Idioma: é a primeira preferência, e trocar deixa o painel em inglês', sem, async (t) => {
  const { p } = await abrir(t, { voz: VOZ });
  await p.locator('#voz-bloco').waitFor();
  const titulos = () => p.locator('.aj-folha .aj-cartao :is(.aj-txt b, h3)').allTextContents();
  assert.deepEqual(await titulos(), ['Idioma', 'Fuso horário', 'Tamanho do texto', 'Conversa por voz', 'Detalhes técnicos']);
  await p.click('#aj-abas a[href="#notificacoes"]');
  await p.locator('#aj-push').waitFor();
  assert.deepEqual((await titulos()).slice(0, 3), ['Neste aparelho', 'Sons', 'Horário de silêncio']);
  await p.click('#aj-abas a[href="#geral"]');
  await p.selectOption('[data-m="idioma"]', 'en');
  await p.locator('h1', { hasText: 'Settings' }).waitFor();
  await p.locator('#voz-bloco').waitFor();
  assert.equal(await p.locator('[data-m="idioma"]').inputValue(), 'en');
  assert.equal(await p.locator('#voz-resumo').textContent(), 'Jarvis, cheeky, voice Charon');
});

test('o perfil não mostra nem pede o uso, para o dono e para o colaborador', sem, async (t) => {
  for (const pessoa of ['ana', 'bia']) {
    const { p, pedidos } = await abrir(t, { pessoa, modulos: { voz: true, contasClaude: true }, rota: '/perfil' });
    await p.locator('#p-papel', { hasText: /\w/ }).waitFor();
    await p.waitForTimeout(400);
    // As preferências, a voz e as contas do Claude saíram daqui: nem na tela, nem pedidas.
    assert.equal(await p.locator('#grupos, #idioma, #fuso, #push-ligar, #sons-troca, #tec-troca, #voz-bloco, #contas-claude').count(), 0);
    assert.ok(!pedidos.some((x) => /voz-perfil|claude-contas/.test(x)));
    assert.doesNotMatch(await p.locator('main').innerText(), /US\$|Meu uso/);
    assert.ok(!pedidos.includes('/api/perfil/uso'));
    assert.equal(await p.locator('#p-papel').textContent(), pessoa === 'ana' ? 'Dono' : 'Colaborador');
  }
});

test('Fuso horário: o dono troca, a página volta com o novo e o do aparelho vem no topo; colaborador não vê a linha', sem, async (t) => {
  const { p, raiz } = await abrir(t, { fusoDoNavegador: 'Asia/Tokyo' });
  const campo = p.getByRole('combobox', { name: 'Fuso horário' });
  await campo.waitFor(); assert.equal(await campo.inputValue(), 'America/Sao_Paulo');
  assert.equal(await campo.locator('optgroup').first().getAttribute('label'), 'Deste aparelho');
  assert.equal(await campo.locator('optgroup').first().locator('option').getAttribute('value'), 'Asia/Tokyo');
  await foto(p, 'fuso-1440.png');
  await campo.selectOption('Europe/Lisbon');
  await p.waitForFunction(() => document.documentElement.dataset.fuso === 'Europe/Lisbon');
  assert.equal(await p.getByRole('combobox', { name: 'Fuso horário' }).inputValue(), 'Europe/Lisbon');
  assert.equal(JSON.parse(await readFile(join(raiz, 'config', 'cliente.json'), 'utf8')).fuso, 'Europe/Lisbon');
  await p.setViewportSize({ width: 390, height: 844 }); assert.ok(await semRolagem(p)); await foto(p, 'fuso-390.png');
  const bia = await abrir(t, { pessoa: 'bia' });
  await bia.p.locator('.aj-folha [data-m="idioma"]').waitFor();
  assert.equal(await bia.p.locator('[data-m="fuso"]').count(), 0);
});
