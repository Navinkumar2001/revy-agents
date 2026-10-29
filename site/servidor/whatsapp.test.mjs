import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerErros } from '../../ops/comum/erros.mjs';
import { criarServidor } from './server.mjs';
import { criarWhatsapp, lerSaida, TEXTOS } from './whatsapp.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

// PNG de 1x1: o painel só repassa imagem que é PNG de verdade.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const QR = 'data:image/png;base64,' + PNG;
const QR2 = 'data:image/png;base64,' + PNG.slice(0, -2) + 'g==';
const CHAVE = 'CHAVE-SECRETA-DO-FLUXO';
const TOKEN = 'TOKEN-SECRETO-DO-GATEWAY';
// Formas reais: `channels.status` lido do gateway 2026.9.9 (sem canal) e o resumo que o plugin do WhatsApp publica.
const SEM_CANAL = { ts: 1, channelOrder: [], channelLabels: {}, channelMeta: [], channels: {}, channelAccounts: {}, channelDefaultAccountId: {}, statusIssues: [] };
const canal = (resumo) => ({ ...SEM_CANAL, channelOrder: ['whatsapp'], channels: { whatsapp: { configured: true, running: true, lastError: null, ...resumo } }, channelAccounts: { whatsapp: [{ accountId: 'default', ...resumo }] }, channelDefaultAccountId: { whatsapp: 'default' } });
const DESLIGADO = canal({ linked: false, connected: false, self: { e164: null, jid: null, lid: null } });
const LIGADO = canal({ linked: true, connected: true, self: { e164: '+5551988887654', jid: '5551988887654@s.whatsapp.net', lid: null } });
const fora = () => Object.assign(new Error('Gateway not reachable at ws://127.0.0.1:18790 (ECONNREFUSED).'), { tipo: 'fora' });
const recusa = (mensagem) => Object.assign(new Error(mensagem), { tipo: 'pedido' });

async function subir(t, respostas = {}, { relogio = () => Date.now() } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'whatsapp-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(join(raiz, '.env'), '');
  const chamadas = [];
  const padrao = { 'channels.status': DESLIGADO, 'web.login.start': { qrDataUrl: QR, message: 'Scan this QR in WhatsApp → Linked Devices.', sessionKey: CHAVE }, 'web.login.wait': { connected: true, message: '✅ Linked! WhatsApp is ready.' }, 'channels.logout': { cleared: true, loggedOut: true } };
  const chamar = async (metodo, params, opcoes) => {
    chamadas.push({ metodo, params, opcoes });
    const r = Object.hasOwn(respostas, metodo) ? respostas[metodo] : padrao[metodo];
    return typeof r === 'function' ? r(params, opcoes) : r;
  };
  const whatsapp = criarWhatsapp({ raiz, chamar, agora: relogio });
  const s = criarServidor({ raiz, senha: 'x', agora: relogio, env: {}, whatsapp }); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const corpos = [];
  const entrar = async () => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const ler = async (caminho) => { const res = await fetch(url + caminho, { headers: { cookie } }); const texto = await res.text(); corpos.push(texto, JSON.stringify([...res.headers])); return { res, texto, json: () => JSON.parse(texto) }; };
    const csrf = (await ler('/api/whatsapp')).json().csrf;
    const post = async (caminho, extra = {}) => { const res = await fetch(url + caminho, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf, ...extra }, body: '{}' }); const texto = await res.text(); corpos.push(texto, JSON.stringify([...res.headers])); return { res, dados: JSON.parse(texto) }; };
    return { cookie, csrf, ler, post };
  };
  return { raiz, url, chamadas, corpos, entrar };
}

test('sem sessão, a página e todas as rotas do WhatsApp negam e nada chega ao agente', async t => {
  const { url, chamadas } = await subir(t);
  for (const caminho of ['/whatsapp', '/whatsapp.js', '/whatsapp.css']) assert.equal((await fetch(url + caminho, { redirect: 'manual' })).status, 302, caminho);
  for (const caminho of ['/api/whatsapp', '/api/whatsapp/qr']) assert.equal((await fetch(url + caminho, { redirect: 'manual' })).status, 401, caminho);
  for (const caminho of ['/api/whatsapp/conectar', '/api/whatsapp/esperar', '/api/whatsapp/desconectar']) {
    const r = await fetch(url + caminho, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': 'qualquer' }, body: '{}' });
    assert.equal(r.status, 401, caminho); assert.equal(r.headers.get('cache-control'), 'no-store');
  }
  assert.equal(chamadas.length, 0);
});

test('com sessão, a página abre; rota de escrita sem CSRF, com CSRF errado, com origem errada ou por GET nega', async t => {
  const { url, chamadas, entrar } = await subir(t); const { cookie, csrf, post } = await entrar(); chamadas.length = 0;
  for (const caminho of ['/whatsapp', '/whatsapp.js', '/whatsapp.css']) assert.equal((await fetch(url + caminho, { headers: { cookie } })).status, 200, caminho);
  for (const caminho of ['/api/whatsapp/conectar', '/api/whatsapp/esperar', '/api/whatsapp/desconectar']) {
    const semCsrf = await fetch(url + caminho, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(semCsrf.status, 403, caminho);
    assert.equal((await post(caminho, { 'x-painel-csrf': csrf.slice(0, -1) + (csrf.endsWith('A') ? 'B' : 'A') })).res.status, 403, caminho);
    assert.equal((await post(caminho, { origin: 'https://evil.invalid' })).res.status, 403, caminho);
    assert.equal((await fetch(url + caminho, { headers: { cookie } })).status, 405, caminho);
  }
  assert.equal((await post('/api/whatsapp/outra')).res.status, 404);
  assert.equal(chamadas.length, 0);
});

test('fluxo feliz: desconectado, gera o QR, o QR muda, conecta; chave e token nunca saem do servidor', async t => {
  process.env.OPENCLAW_GATEWAY_TOKEN = TOKEN; t.after(() => { delete process.env.OPENCLAW_GATEWAY_TOKEN; });
  const esperas = [{ connected: false, message: 'QR refreshed. Scan the latest code in WhatsApp → Linked Devices.', qrDataUrl: QR2 }, { connected: true, message: '✅ Linked! WhatsApp is ready.' }];
  const { chamadas, corpos, entrar } = await subir(t, { 'web.login.wait': () => esperas.shift() }); const { ler, post } = await entrar();
  const inicial = (await ler('/api/whatsapp')).json();
  assert.equal(inicial.estado, 'desconectado'); assert.equal(inicial.titulo, TEXTOS.desconectado.titulo);
  assert.equal((await ler('/api/whatsapp/qr')).res.status, 404);

  const qr = await post('/api/whatsapp/conectar');
  assert.equal(qr.res.status, 200); assert.equal(qr.res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(qr.dados, { estado: 'qr', ...TEXTOS.qr, versao: 1 });
  const imagem = await ler('/api/whatsapp/qr?v=1');
  assert.equal(imagem.res.status, 200); assert.equal(imagem.res.headers.get('content-type'), 'image/png'); assert.equal(imagem.res.headers.get('cache-control'), 'no-store');
  assert.ok(imagem.texto.startsWith('�PNG'));

  const renovado = await post('/api/whatsapp/esperar');
  assert.deepEqual(renovado.dados, { estado: 'qr', ...TEXTOS.qr, versao: 2 });
  const fim = await post('/api/whatsapp/esperar');
  assert.deepEqual(fim.dados, { estado: 'conectou', ...TEXTOS.conectou });
  assert.equal((await ler('/api/whatsapp/qr')).res.status, 404);

  const [inicio, espera1, espera2] = chamadas.filter(c => c.metodo.startsWith('web.login'));
  assert.deepEqual(inicio.params, { channel: 'whatsapp', timeoutMs: 30000 });
  assert.equal(espera1.params.channel, 'whatsapp'); assert.equal(espera1.params.sessionKey, CHAVE); assert.equal(espera1.params.currentQrDataUrl, QR);
  assert.equal(espera2.params.currentQrDataUrl, QR2);
  const tudo = corpos.join('\n');
  for (const proibido of [CHAVE, TOKEN, 'sessionKey', 'web.login', 'channels.', 'Linked', 'data:image', PNG.slice(0, 40)]) assert.ok(!tudo.includes(proibido), proibido);
});

test('QR que ninguém leu: continua esperando enquanto vale, depois expira e pede outro', async t => {
  let agora = Date.parse('2026-10-10T12:00:00Z'); let espera = { connected: false, message: 'Still waiting for the QR scan. Let me know when you’ve scanned it.' };
  const { chamadas, entrar } = await subir(t, { 'web.login.wait': () => espera }, { relogio: () => agora }); const { post, ler } = await entrar();
  await post('/api/whatsapp/conectar');
  assert.deepEqual((await post('/api/whatsapp/esperar')).dados, { estado: 'qr', ...TEXTOS.qr, versao: 1 });
  espera = { connected: false, message: 'The login QR expired. Ask me to generate a new one.' };
  assert.deepEqual((await post('/api/whatsapp/esperar')).dados, { estado: 'expirou', ...TEXTOS.expirou });
  assert.equal((await ler('/api/whatsapp/qr')).res.status, 404);
  // Sem fluxo aberto, esperar nem consulta o agente.
  const antes = chamadas.length; assert.equal((await post('/api/whatsapp/esperar')).dados.estado, 'expirou'); assert.equal(chamadas.length, antes);
  // O relógio do painel também encerra: três minutos depois do início o QR não vale mais.
  espera = { connected: false, message: 'Still waiting for the QR scan. Let me know when you’ve scanned it.' };
  await post('/api/whatsapp/conectar'); agora += 3 * 60000;
  const tarde = chamadas.length; assert.equal((await post('/api/whatsapp/esperar')).dados.estado, 'expirou'); assert.equal(chamadas.length, tarde);
});

test('agente fora do ar: a tela diz para avisar o Gustavo e o registro guarda só a frase fixa', async t => {
  const { raiz, corpos, entrar } = await subir(t, { 'channels.status': () => { throw fora(); }, 'web.login.start': () => { throw fora(); }, 'channels.logout': () => { throw fora(); } }); const { ler, post } = await entrar();
  const estado = (await ler('/api/whatsapp')).json();
  assert.equal(estado.estado, 'fora-do-ar'); assert.equal(estado.texto, 'O agente está fora do ar. Avise o Gustavo.');
  assert.deepEqual(lerErros(raiz), [], 'só olhar o estado não registra erro');
  assert.deepEqual((await post('/api/whatsapp/conectar')).dados, { estado: 'fora-do-ar', ...TEXTOS['fora-do-ar'] });
  assert.equal((await post('/api/whatsapp/desconectar')).dados.estado, 'fora-do-ar');
  const erros = lerErros(raiz);
  assert.deepEqual(erros.map(({ pessoa, origem, tipo, frase }) => ({ pessoa, origem, tipo, frase })), Array(2).fill({ pessoa: 'ana', origem: 'agente', tipo: 'whatsapp', frase: 'agente fora do ar no painel do WhatsApp' }));
  for (const proibido of ['ECONNREFUSED', '18790', 'ws://', 'Gateway']) assert.ok(!corpos.join('\n').includes(proibido), proibido);
});

test('resposta malformada do agente vira erro genérico, sem detalhe técnico', async t => {
  let inicio, espera = {}, estado = DESLIGADO;
  const { raiz, corpos, entrar } = await subir(t, { 'channels.status': () => estado, 'web.login.start': () => inicio, 'web.login.wait': () => espera }); const { ler, post } = await entrar();
  for (inicio of ['SEGREDO_TEXTO', null, [QR], { qrDataUrl: 123, message: 'SEGREDO_MSG' }, { message: 'WhatsApp login failed: SEGREDO_MSG' }]) {
    assert.deepEqual((await post('/api/whatsapp/conectar')).dados, { estado: 'erro', ...TEXTOS.erro }, JSON.stringify(inicio));
  }
  assert.ok(lerErros(raiz).length >= 5 && lerErros(raiz).every(e => e.frase === 'resposta inesperada no painel do WhatsApp'));
  assert.equal((await post('/api/whatsapp/esperar')).dados.estado, 'expirou');
  for (estado of ['SEGREDO_TEXTO', null, { channels: 'SEGREDO_TEXTO' }, { ...SEM_CANAL, channels: { whatsapp: 'SEGREDO_TEXTO' } }]) assert.deepEqual((await ler('/api/whatsapp')).json().estado, 'erro', JSON.stringify(estado));
  for (const proibido of ['SEGREDO', 'login failed', 'TypeError', 'Unexpected']) assert.ok(!corpos.join('\n').includes(proibido), proibido);
});

test('espera com resposta sem forma ou falha do agente encerra o fluxo', async t => {
  let espera;
  const { raiz, entrar } = await subir(t, { 'web.login.wait': () => espera() }); const { ler, post } = await entrar();
  await post('/api/whatsapp/conectar'); espera = () => ({ message: 'sem o campo connected' });
  assert.deepEqual((await post('/api/whatsapp/esperar')).dados, { estado: 'erro', ...TEXTOS.erro });
  assert.equal((await ler('/api/whatsapp/qr')).res.status, 404);
  await post('/api/whatsapp/conectar'); espera = () => { throw recusa('WhatsApp login failed: boom'); };
  assert.equal((await post('/api/whatsapp/esperar')).dados.estado, 'erro');
  await post('/api/whatsapp/conectar'); espera = () => ({ connected: false, message: 'QR refreshed.', qrDataUrl: 'data:image/png;base64,<svg onload=alert(1)>' });
  assert.equal((await post('/api/whatsapp/esperar')).dados.estado, 'erro');
  assert.ok(lerErros(raiz).every(e => e.origem === 'agente' && e.tipo === 'whatsapp' && !/boom|svg|QR refreshed/.test(e.frase)));
});

test('imagem que não é PNG em data URL é recusada e não fica guardada', async t => {
  let qrDataUrl;
  const { entrar } = await subir(t, { 'web.login.start': () => ({ qrDataUrl, message: 'Scan' }) }); const { ler, post } = await entrar();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64');
  // Quatro formas pelo servidor (o limite de tentativas é cinco); a lista inteira está no teste seguinte.
  for (qrDataUrl of ['data:image/svg+xml;base64,' + svg, 'data:image/png;base64,' + svg, 'data:image/png;base64,' + PNG + '"><script>', 'https://evil.invalid/qr.png']) {
    assert.deepEqual((await post('/api/whatsapp/conectar')).dados, { estado: 'erro', ...TEXTOS.erro }, qrDataUrl.slice(0, 60));
    assert.equal((await ler('/api/whatsapp/qr')).res.status, 404);
  }
});

test('data URL inválida: cada forma é recusada antes de virar imagem', async () => {
  const { pngDoQr } = await import('./whatsapp.mjs');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  for (const ruim of ['data:image/svg+xml;base64,' + svg, 'data:image/png;base64,' + svg, 'data:image/png;base64,' + PNG + '"><script>', 'data:text/html;base64,' + PNG, 'DATA:IMAGE/PNG;BASE64,' + PNG, 'https://evil.invalid/qr.png', 'javascript:alert(1)', 'data:image/png;base64,', ' ' + QR, QR + '\n', 'data:image/png;base64,' + 'A'.repeat(600000), 123, null, undefined, { qr: QR }]) assert.equal(pngDoQr(ruim), null, String(ruim).slice(0, 60));
  assert.deepEqual(pngDoQr(QR), Buffer.from(PNG, 'base64'));
});

test('limite de tentativas: cinco inícios em dez minutos, o sexto nem chega ao agente', async t => {
  let agora = Date.parse('2026-10-10T12:00:00Z');
  const { chamadas, entrar } = await subir(t, {}, { relogio: () => agora }); const { post } = await entrar();
  for (let i = 0; i < 5; i++) { assert.equal((await post('/api/whatsapp/conectar')).dados.estado, 'qr', String(i)); agora += 1000; }
  const sexta = await post('/api/whatsapp/conectar');
  assert.equal(sexta.res.status, 429); assert.deepEqual(sexta.dados, { erro: 'Muitas tentativas seguidas. Espere dez minutos antes de gerar outro código.' });
  assert.equal(chamadas.filter(c => c.metodo === 'web.login.start').length, 5);
  agora += 10 * 60000;
  assert.equal((await post('/api/whatsapp/conectar')).dados.estado, 'qr');
});

test('um fluxo por vez: pedido novo cancela o anterior, e outra sessão não lê o QR nem espera por ele', async t => {
  const sinais = [];
  const { url, chamadas, entrar } = await subir(t, { 'web.login.wait': (_p, o) => new Promise((_ok, falha) => { sinais.push(o.sinal); o.sinal.addEventListener('abort', () => falha(new Error('cancelado'))); }) });
  const a = await entrar(), b = await entrar();
  await a.post('/api/whatsapp/conectar');
  assert.equal((await b.ler('/api/whatsapp/qr')).res.status, 404, 'o QR é da sessão que pediu');
  const antes = chamadas.length; assert.equal((await b.post('/api/whatsapp/esperar')).dados.estado, 'expirou'); assert.equal(chamadas.length, antes);
  const pendente = a.post('/api/whatsapp/esperar');
  while (!sinais.length) await new Promise(r => setTimeout(r, 5));
  assert.equal((await b.post('/api/whatsapp/conectar')).dados.estado, 'qr');
  assert.equal(sinais[0].aborted, true);
  assert.equal((await pendente).dados.estado, 'expirou');
  assert.equal((await a.ler('/api/whatsapp/qr')).res.status, 404);
  assert.equal((await b.ler('/api/whatsapp/qr')).res.status, 200);
  // Sair do painel encerra o fluxo daquela sessão.
  const esperaDeB = b.post('/api/whatsapp/esperar');
  while (sinais.length < 2) await new Promise(r => setTimeout(r, 5));
  assert.equal((await fetch(url + '/sair', { method: 'POST', redirect: 'manual', headers: { cookie: b.cookie } })).status, 303);
  assert.equal(sinais[1].aborted, true);
  assert.equal((await esperaDeB).dados.estado, 'expirou');
});

test('estado: conectado mostra só o final do número; sem o canal instalado e sem conexão têm texto próprio', async t => {
  let estado = LIGADO;
  const { corpos, entrar } = await subir(t, { 'channels.status': () => estado }); const { ler } = await entrar(); corpos.length = 0;
  const ligado = (await ler('/api/whatsapp')).json();
  assert.equal(ligado.estado, 'conectado'); assert.equal(ligado.texto, 'O agente está usando o número com final 7654.');
  assert.ok(!corpos.join('\n').includes('98888')); assert.ok(!corpos.join('\n').includes('s.whatsapp.net'));
  estado = canal({ linked: true, connected: true, self: { e164: null, jid: null, lid: null } });
  assert.deepEqual((({ estado: e, titulo, texto }) => ({ estado: e, titulo, texto }))((await ler('/api/whatsapp')).json()), { estado: 'conectado', ...TEXTOS.conectado });
  estado = SEM_CANAL; assert.deepEqual((await ler('/api/whatsapp')).json().estado, 'indisponivel');
  estado = canal({ linked: true, connected: false }); assert.equal((await ler('/api/whatsapp')).json().estado, 'reconectando');
  estado = DESLIGADO; assert.equal((await ler('/api/whatsapp')).json().estado, 'desconectado');
});

test('conectar com o canal já ligado ou não instalado devolve o estado certo, sem QR', async t => {
  let inicio = { message: 'WhatsApp is already linked (+5551988887654). Say “relink” if you want a fresh QR.' }, estado = LIGADO;
  const { corpos, entrar } = await subir(t, { 'channels.status': () => estado, 'web.login.start': () => typeof inicio === 'function' ? inicio() : inicio }); const { post } = await entrar();
  assert.equal((await post('/api/whatsapp/conectar')).dados.estado, 'conectado');
  inicio = { connected: true, message: 'WhatsApp recovered the existing linked session (+5551988887654).' };
  assert.deepEqual((await post('/api/whatsapp/conectar')).dados, { estado: 'conectou', ...TEXTOS.conectou });
  // Mensagem real do gateway 2026.9.9 quando o plugin do WhatsApp não está instalado.
  inicio = () => { throw recusa('web login provider is not available'); }; estado = SEM_CANAL;
  assert.deepEqual((await post('/api/whatsapp/conectar')).dados, { estado: 'indisponivel', ...TEXTOS.indisponivel });
  assert.ok(!corpos.join('\n').includes('98888')); assert.ok(!corpos.join('\n').includes('provider'));
});

test('desconectar desloga o canal e encerra o fluxo aberto', async t => {
  let saida = { cleared: true, loggedOut: true };
  const { chamadas, entrar } = await subir(t, { 'channels.logout': () => saida, 'channels.status': LIGADO }); const { ler, post } = await entrar();
  await post('/api/whatsapp/conectar');
  assert.deepEqual((await post('/api/whatsapp/desconectar')).dados, { estado: 'desconectado', ...TEXTOS.desconectado });
  assert.deepEqual(chamadas.find(c => c.metodo === 'channels.logout').params, { channel: 'whatsapp' });
  assert.equal((await ler('/api/whatsapp/qr')).res.status, 404);
  // Se o agente diz que não limpou nada, a tela mostra o estado que ele informa, não o que o dono pediu.
  saida = { cleared: false };
  assert.equal((await post('/api/whatsapp/desconectar')).dados.estado, 'conectado');
  saida = 'SEGREDO';
  assert.deepEqual((await post('/api/whatsapp/desconectar')).dados, { estado: 'erro', ...TEXTOS.erro });
});

test('lerSaida separa agente fora do ar, pedido recusado e resposta malformada (saídas reais do CLI)', () => {
  const transporte = '{\n  "ok": false,\n  "error": {\n    "type": "gateway_transport_error",\n    "kind": "closed",\n    "message": "Gateway not reachable at ws://127.0.0.1:18999 (ECONNREFUSED)."\n  },\n  "gateway": { "url": "ws://127.0.0.1:18999" }\n}';
  const pedido = '{\n  "ok": false,\n  "error": {\n    "type": "gateway_request_error",\n    "code": "INVALID_REQUEST",\n    "message": "web login provider is not available",\n    "retryable": false\n  }\n}';
  assert.throws(() => lerSaida(1, transporte), e => e.tipo === 'fora');
  assert.throws(() => lerSaida(1, pedido), e => e.tipo === 'pedido' && /provider is not available/.test(e.message));
  assert.throws(() => lerSaida(1, ''), e => e.tipo === 'fora');
  assert.throws(() => lerSaida(0, 'nada de json'), e => e.tipo === 'malformado');
  assert.throws(() => lerSaida(0, '{"cortado":'), e => e.tipo === 'malformado');
  assert.deepEqual(lerSaida(0, 'aviso solto\n' + JSON.stringify(SEM_CANAL)), SEM_CANAL);
  assert.deepEqual(lerSaida(0, '{"connected":true,"message":"ok"}'), { connected: true, message: 'ok' });
});

test('os textos da tela não trazem termo técnico', () => {
  for (const [estado, { titulo, texto }] of Object.entries(TEXTOS)) assert.doesNotMatch(titulo + ' ' + texto, /gateway|sess[ãa]o|RPC|pareamento|token|JSON|porta|plugin|canal/i, estado);
});
