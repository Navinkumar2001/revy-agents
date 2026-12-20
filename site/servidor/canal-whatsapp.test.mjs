import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerErros } from '../../ops/comum/erros.mjs';
import { criarServidor } from './server.mjs';
import { criarCanalWhatsapp, lerSaida, TEXTOS } from './canal-whatsapp.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { ambienteComRaizes } from '../../ops/comum/raizes.mjs';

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
const LIGADO = canal({ linked: true, connected: true, self: { e164: '+5551900000001', jid: '5551900000001@s.whatsapp.net', lid: null } });
const fora = () => Object.assign(new Error('Gateway not reachable at ws://127.0.0.1:18790 (ECONNREFUSED).'), { tipo: 'fora' });
const recusa = (mensagem) => Object.assign(new Error(mensagem), { tipo: 'pedido' });

async function subir(t, respostas = {}, { relogio = () => Date.now() } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'whatsapp-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, numero: '+5551933330000' } })); await writeFile(join(raiz, '.env'), ''); await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { whatsapp: true } }));
  const chamadas = [];
  const padrao = { 'channels.status': DESLIGADO, 'web.login.start': { qrDataUrl: QR, message: 'Scan this QR in WhatsApp → Linked Devices.', sessionKey: CHAVE }, 'web.login.wait': { connected: true, message: '✅ Linked! WhatsApp is ready.' }, 'channels.logout': { cleared: true, loggedOut: true } };
  const chamar = async (metodo, params, opcoes) => {
    chamadas.push({ metodo, params, opcoes });
    const r = Object.hasOwn(respostas, metodo) ? respostas[metodo] : padrao[metodo];
    return typeof r === 'function' ? r(params, opcoes) : r;
  };
  const canalWhatsapp = criarCanalWhatsapp({ raiz, chamar, agora: relogio });
  const s = criarServidor({ raiz, senha: 'x', agora: relogio, env: {}, canalWhatsapp, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: async () => { chamadas.push({ metodo: 'regenerar' }); }, reiniciar: () => { chamadas.push({ metodo: 'reiniciar' }); return [{ nome: 'gateway', subiu: true }]; } }); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const corpos = [];
  const entrar = async () => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const ler = async (caminho) => { const res = await fetch(url + caminho, { headers: { cookie } }); const texto = await res.text(); corpos.push(texto, JSON.stringify([...res.headers])); return { res, texto, json: () => JSON.parse(texto) }; };
    const csrf = (await ler('/api/canal-whatsapp')).json().csrf;
    const post = async (caminho, extra = {}) => { const res = await fetch(url + caminho, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf, ...extra }, body: '{}' }); const texto = await res.text(); corpos.push(texto, JSON.stringify([...res.headers])); return { res, dados: JSON.parse(texto) }; };
    return { cookie, csrf, ler, post };
  };
  return { raiz, url, chamadas, corpos, entrar };
}

test('sem sessão, a página e todas as rotas do WhatsApp negam e nada chega ao agente', async t => {
  const { url, chamadas } = await subir(t);
  for (const caminho of ['/canal-whatsapp', '/canal-whatsapp.js', '/canal-whatsapp.css']) assert.equal((await fetch(url + caminho, { redirect: 'manual' })).status, 302, caminho);
  for (const caminho of ['/api/canal-whatsapp', '/api/canal-whatsapp/qr', '/api/canal-whatsapp/andamento']) assert.equal((await fetch(url + caminho, { redirect: 'manual' })).status, 401, caminho);
  for (const caminho of ['/api/canal-whatsapp/ligar', '/api/canal-whatsapp/conectar', '/api/canal-whatsapp/esperar', '/api/canal-whatsapp/desconectar']) {
    const r = await fetch(url + caminho, { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': 'qualquer' }, body: '{}' });
    assert.equal(r.status, 401, caminho); assert.equal(r.headers.get('cache-control'), 'no-store');
  }
  assert.equal(chamadas.length, 0);
});

test('com sessão, a página antiga redireciona para a Revy; rota de escrita sem CSRF, com CSRF errado, com origem errada ou por GET nega', async t => {
  const { url, chamadas, entrar } = await subir(t); const { cookie, csrf, post } = await entrar(); chamadas.length = 0;
  const antiga = await fetch(url + '/canal-whatsapp', { headers: { cookie }, redirect: 'manual' });
  assert.equal(antiga.status, 302); assert.equal(antiga.headers.get('location'), '/agente?id=revy#whatsapp');
  for (const caminho of ['/canal-whatsapp.js', '/canal-whatsapp.css']) assert.equal((await fetch(url + caminho, { headers: { cookie } })).status, 404, caminho);
  for (const caminho of ['/api/canal-whatsapp/ligar', '/api/canal-whatsapp/conectar', '/api/canal-whatsapp/esperar', '/api/canal-whatsapp/desconectar']) {
    const semCsrf = await fetch(url + caminho, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(semCsrf.status, 403, caminho);
    assert.equal((await post(caminho, { 'x-painel-csrf': csrf.slice(0, -1) + (csrf.endsWith('A') ? 'B' : 'A') })).res.status, 403, caminho);
    assert.equal((await post(caminho, { origin: 'https://evil.invalid' })).res.status, 403, caminho);
    assert.equal((await fetch(url + caminho, { headers: { cookie } })).status, 405, caminho);
  }
  assert.equal((await post('/api/canal-whatsapp/outra')).res.status, 404);
  assert.equal(chamadas.length, 0);
});

test('fluxo feliz: desconectado, gera o QR, o QR muda, conecta; chave e token nunca saem do servidor', async t => {
  process.env.OPENCLAW_GATEWAY_TOKEN = TOKEN; t.after(() => { delete process.env.OPENCLAW_GATEWAY_TOKEN; });
  const esperas = [{ connected: false, message: 'QR refreshed. Scan the latest code in WhatsApp → Linked Devices.', qrDataUrl: QR2 }, { connected: true, message: '✅ Linked! WhatsApp is ready.' }];
  const { chamadas, corpos, entrar } = await subir(t, { 'web.login.wait': () => esperas.shift() }); const { ler, post } = await entrar();
  const inicial = (await ler('/api/canal-whatsapp')).json();
  assert.equal(inicial.estado, 'desconectado'); assert.equal(inicial.titulo, TEXTOS.desconectado.titulo);
  assert.equal((await ler('/api/canal-whatsapp/qr')).res.status, 404);

  const qr = await post('/api/canal-whatsapp/conectar');
  assert.equal(qr.res.status, 200); assert.equal(qr.res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(qr.dados, { estado: 'qr', ...TEXTOS.qr, versao: 1 });
  const imagem = await ler('/api/canal-whatsapp/qr?v=1');
  assert.equal(imagem.res.status, 200); assert.equal(imagem.res.headers.get('content-type'), 'image/png'); assert.equal(imagem.res.headers.get('cache-control'), 'no-store');
  assert.ok(imagem.texto.startsWith('�PNG'));

  const renovado = await post('/api/canal-whatsapp/esperar');
  assert.deepEqual(renovado.dados, { estado: 'qr', ...TEXTOS.qr, versao: 2 });
  const fim = await post('/api/canal-whatsapp/esperar');
  assert.deepEqual(fim.dados, { estado: 'conectou', ...TEXTOS.conectou });
  assert.equal((await ler('/api/canal-whatsapp/qr')).res.status, 404);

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
  await post('/api/canal-whatsapp/conectar');
  assert.deepEqual((await post('/api/canal-whatsapp/esperar')).dados, { estado: 'qr', ...TEXTOS.qr, versao: 1 });
  espera = { connected: false, message: 'The login QR expired. Ask me to generate a new one.' };
  assert.deepEqual((await post('/api/canal-whatsapp/esperar')).dados, { estado: 'expirou', ...TEXTOS.expirou });
  assert.equal((await ler('/api/canal-whatsapp/qr')).res.status, 404);
  // Sem fluxo aberto, esperar nem consulta o agente.
  const antes = chamadas.length; assert.equal((await post('/api/canal-whatsapp/esperar')).dados.estado, 'expirou'); assert.equal(chamadas.length, antes);
  // O relógio do painel também encerra: três minutos depois do início o QR não vale mais.
  espera = { connected: false, message: 'Still waiting for the QR scan. Let me know when you’ve scanned it.' };
  await post('/api/canal-whatsapp/conectar'); agora += 3 * 60000;
  const tarde = chamadas.length; assert.equal((await post('/api/canal-whatsapp/esperar')).dados.estado, 'expirou'); assert.equal(chamadas.length, tarde);
});

test('agente fora do ar: a tela diz para avisar quem instalou a Revy e o registro guarda só a frase fixa', async t => {
  const { raiz, corpos, entrar } = await subir(t, { 'channels.status': () => { throw fora(); }, 'web.login.start': () => { throw fora(); }, 'channels.logout': () => { throw fora(); } }); const { ler, post } = await entrar();
  const estado = (await ler('/api/canal-whatsapp')).json();
  assert.equal(estado.estado, 'fora-do-ar'); assert.match(estado.texto, /Avise quem instalou a Revy\.$/);
  // O título já diz "fora do ar": o corpo diz o que isso muda, sem repetir.
  assert.doesNotMatch(estado.texto, /fora do ar/);
  assert.deepEqual(lerErros(raiz), [], 'só olhar o estado não registra erro');
  assert.deepEqual((await post('/api/canal-whatsapp/conectar')).dados, { estado: 'fora-do-ar', ...TEXTOS['fora-do-ar'] });
  assert.equal((await post('/api/canal-whatsapp/desconectar')).dados.estado, 'fora-do-ar');
  const erros = lerErros(raiz);
  assert.deepEqual(erros.map(({ pessoa, origem, tipo, frase }) => ({ pessoa, origem, tipo, frase })), Array(2).fill({ pessoa: 'ana', origem: 'agente', tipo: 'canal-whatsapp', frase: 'agente fora do ar no painel do WhatsApp' }));
  for (const proibido of ['ECONNREFUSED', '18790', 'ws://', 'Gateway']) assert.ok(!corpos.join('\n').includes(proibido), proibido);
});

test('resposta malformada do agente vira erro genérico, sem detalhe técnico', async t => {
  let inicio, espera = {}, estado = DESLIGADO;
  const { raiz, corpos, entrar } = await subir(t, { 'channels.status': () => estado, 'web.login.start': () => inicio, 'web.login.wait': () => espera }); const { ler, post } = await entrar();
  for (inicio of ['SEGREDO_TEXTO', null, [QR], { qrDataUrl: 123, message: 'SEGREDO_MSG' }, { message: 'WhatsApp login failed: SEGREDO_MSG' }]) {
    assert.deepEqual((await post('/api/canal-whatsapp/conectar')).dados, { estado: 'erro', ...TEXTOS.erro }, JSON.stringify(inicio));
  }
  assert.ok(lerErros(raiz).length >= 5 && lerErros(raiz).every(e => e.frase === 'resposta inesperada no painel do WhatsApp'));
  assert.equal((await post('/api/canal-whatsapp/esperar')).dados.estado, 'expirou');
  for (estado of ['SEGREDO_TEXTO', null, { channels: 'SEGREDO_TEXTO' }, { ...SEM_CANAL, channels: { whatsapp: 'SEGREDO_TEXTO' } }]) assert.deepEqual((await ler('/api/canal-whatsapp')).json().estado, 'erro', JSON.stringify(estado));
  for (const proibido of ['SEGREDO', 'login failed', 'TypeError', 'Unexpected']) assert.ok(!corpos.join('\n').includes(proibido), proibido);
});

test('espera com resposta sem forma ou falha do agente encerra o fluxo', async t => {
  let espera;
  const { raiz, entrar } = await subir(t, { 'web.login.wait': () => espera() }); const { ler, post } = await entrar();
  await post('/api/canal-whatsapp/conectar'); espera = () => ({ message: 'sem o campo connected' });
  assert.deepEqual((await post('/api/canal-whatsapp/esperar')).dados, { estado: 'erro', ...TEXTOS.erro });
  assert.equal((await ler('/api/canal-whatsapp/qr')).res.status, 404);
  await post('/api/canal-whatsapp/conectar'); espera = () => { throw recusa('WhatsApp login failed: boom'); };
  assert.equal((await post('/api/canal-whatsapp/esperar')).dados.estado, 'erro');
  await post('/api/canal-whatsapp/conectar'); espera = () => ({ connected: false, message: 'QR refreshed.', qrDataUrl: 'data:image/png;base64,<svg onload=alert(1)>' });
  assert.equal((await post('/api/canal-whatsapp/esperar')).dados.estado, 'erro');
  assert.ok(lerErros(raiz).every(e => e.origem === 'agente' && e.tipo === 'canal-whatsapp' && !/boom|svg|QR refreshed/.test(e.frase)));
});

test('imagem que não é PNG em data URL é recusada e não fica guardada', async t => {
  let qrDataUrl;
  const { entrar } = await subir(t, { 'web.login.start': () => ({ qrDataUrl, message: 'Scan' }) }); const { ler, post } = await entrar();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64');
  // Quatro formas pelo servidor (o limite de tentativas é cinco); a lista inteira está no teste seguinte.
  for (qrDataUrl of ['data:image/svg+xml;base64,' + svg, 'data:image/png;base64,' + svg, 'data:image/png;base64,' + PNG + '"><script>', 'https://evil.invalid/qr.png']) {
    assert.deepEqual((await post('/api/canal-whatsapp/conectar')).dados, { estado: 'erro', ...TEXTOS.erro }, qrDataUrl.slice(0, 60));
    assert.equal((await ler('/api/canal-whatsapp/qr')).res.status, 404);
  }
});

test('data URL inválida: cada forma é recusada antes de virar imagem', async () => {
  const { pngDoQr } = await import('./canal-whatsapp.mjs');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  for (const ruim of ['data:image/svg+xml;base64,' + svg, 'data:image/png;base64,' + svg, 'data:image/png;base64,' + PNG + '"><script>', 'data:text/html;base64,' + PNG, 'DATA:IMAGE/PNG;BASE64,' + PNG, 'https://evil.invalid/qr.png', 'javascript:alert(1)', 'data:image/png;base64,', ' ' + QR, QR + '\n', 'data:image/png;base64,' + 'A'.repeat(600000), 123, null, undefined, { qr: QR }]) assert.equal(pngDoQr(ruim), null, String(ruim).slice(0, 60));
  assert.deepEqual(pngDoQr(QR), Buffer.from(PNG, 'base64'));
});

test('limite de tentativas: cinco inícios em dez minutos, o sexto nem chega ao agente', async t => {
  let agora = Date.parse('2026-10-10T12:00:00Z');
  const { chamadas, entrar } = await subir(t, {}, { relogio: () => agora }); const { post } = await entrar();
  for (let i = 0; i < 5; i++) { assert.equal((await post('/api/canal-whatsapp/conectar')).dados.estado, 'qr', String(i)); agora += 1000; }
  const sexta = await post('/api/canal-whatsapp/conectar');
  assert.equal(sexta.res.status, 429); assert.deepEqual(sexta.dados, { erro: 'Muitas tentativas seguidas. Espere dez minutos antes de gerar outro código.' });
  assert.equal(chamadas.filter(c => c.metodo === 'web.login.start').length, 5);
  agora += 10 * 60000;
  assert.equal((await post('/api/canal-whatsapp/conectar')).dados.estado, 'qr');
});

test('um fluxo por vez: pedido novo cancela o anterior, e outra sessão não lê o QR nem espera por ele', async t => {
  const sinais = [];
  const { url, chamadas, entrar } = await subir(t, { 'web.login.wait': (_p, o) => new Promise((_ok, falha) => { sinais.push(o.sinal); o.sinal.addEventListener('abort', () => falha(new Error('cancelado'))); }) });
  const a = await entrar(), b = await entrar();
  await a.post('/api/canal-whatsapp/conectar');
  assert.equal((await b.ler('/api/canal-whatsapp/qr')).res.status, 404, 'o QR é da sessão que pediu');
  const antes = chamadas.length; assert.equal((await b.post('/api/canal-whatsapp/esperar')).dados.estado, 'expirou'); assert.equal(chamadas.length, antes);
  const pendente = a.post('/api/canal-whatsapp/esperar');
  while (!sinais.length) await new Promise(r => setTimeout(r, 5));
  assert.equal((await b.post('/api/canal-whatsapp/conectar')).dados.estado, 'qr');
  assert.equal(sinais[0].aborted, true);
  assert.equal((await pendente).dados.estado, 'expirou');
  assert.equal((await a.ler('/api/canal-whatsapp/qr')).res.status, 404);
  assert.equal((await b.ler('/api/canal-whatsapp/qr')).res.status, 200);
  // Sair do painel encerra o fluxo daquela sessão.
  const esperaDeB = b.post('/api/canal-whatsapp/esperar');
  while (sinais.length < 2) await new Promise(r => setTimeout(r, 5));
  assert.equal((await fetch(url + '/sair', { method: 'POST', redirect: 'manual', headers: { cookie: b.cookie } })).status, 303);
  assert.equal(sinais[1].aborted, true);
  assert.equal((await esperaDeB).dados.estado, 'expirou');
});

test('estado: conectado mostra só o final do número; sem o canal instalado e sem conexão têm texto próprio', async t => {
  let estado = LIGADO;
  const { corpos, entrar } = await subir(t, { 'channels.status': () => estado }); const { ler } = await entrar(); corpos.length = 0;
  const ligado = (await ler('/api/canal-whatsapp')).json();
  assert.equal(ligado.estado, 'conectado'); assert.equal(ligado.texto, 'O agente está usando o número com final 0001.');
  assert.equal(ligado.numero, '+5551933330000');
  assert.ok(!corpos.join('\n').includes('5190000')); assert.ok(!corpos.join('\n').includes('s.whatsapp.net'));
  estado = canal({ linked: true, connected: true, self: { e164: null, jid: null, lid: null } });
  assert.deepEqual((({ estado: e, titulo, texto }) => ({ estado: e, titulo, texto }))((await ler('/api/canal-whatsapp')).json()), { estado: 'conectado', ...TEXTOS.conectado });
  estado = SEM_CANAL; assert.deepEqual((await ler('/api/canal-whatsapp')).json().estado, 'indisponivel');
  estado = canal({ linked: true, connected: false }); assert.equal((await ler('/api/canal-whatsapp')).json().estado, 'reconectando');
  estado = DESLIGADO; assert.equal((await ler('/api/canal-whatsapp')).json().estado, 'desconectado');
});

test('conectar com o canal já ligado ou não instalado devolve o estado certo, sem QR', async t => {
  let inicio = { message: 'WhatsApp is already linked (+5551900000001). Say “relink” if you want a fresh QR.' }, estado = LIGADO;
  const { corpos, entrar } = await subir(t, { 'channels.status': () => estado, 'web.login.start': () => typeof inicio === 'function' ? inicio() : inicio }); const { post } = await entrar();
  assert.equal((await post('/api/canal-whatsapp/conectar')).dados.estado, 'conectado');
  inicio = { connected: true, message: 'WhatsApp recovered the existing linked session (+5551900000001).' };
  assert.deepEqual((await post('/api/canal-whatsapp/conectar')).dados, { estado: 'conectou', ...TEXTOS.conectou });
  // Mensagem real do gateway 2026.9.9 quando o plugin do WhatsApp não está instalado.
  inicio = () => { throw recusa('web login provider is not available'); }; estado = SEM_CANAL;
  assert.deepEqual((await post('/api/canal-whatsapp/conectar')).dados, { estado: 'indisponivel', ...TEXTOS.indisponivel });
  assert.ok(!corpos.join('\n').includes('5190000')); assert.ok(!corpos.join('\n').includes('provider'));
});

test('desconectar desloga o canal e encerra o fluxo aberto', async t => {
  let saida = { cleared: true, loggedOut: true };
  const { raiz, chamadas, entrar } = await subir(t, { 'channels.logout': () => saida, 'channels.status': LIGADO }); const { ler, post } = await entrar();
  await post('/api/canal-whatsapp/conectar');
  // Desligar: desloga o chip e desliga o canal (cliente.json, config nova, gateway reiniciado), o número fica guardado.
  assert.deepEqual((await post('/api/canal-whatsapp/desconectar')).dados, { estado: 'desligado', ...TEXTOS.desligado, commit: 'ok' });
  assert.deepEqual(chamadas.find(c => c.metodo === 'channels.logout').params, { channel: 'whatsapp' });
  assert.deepEqual(chamadas.map(c => c.metodo).filter(m => ['regenerar', 'reiniciar'].includes(m)), ['regenerar', 'reiniciar']);
  assert.equal(JSON.parse(readFileSync(join(raiz, 'config', 'cliente.json'), 'utf8')).modulos.whatsapp, false);
  assert.equal(JSON.parse(readFileSync(arquivoPessoas(raiz), 'utf8')).ana.numero, '+5551933330000');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { whatsapp: true } }));
  assert.equal((await ler('/api/canal-whatsapp/qr')).res.status, 404);
  // Se o agente diz que não limpou nada, a tela mostra o estado que ele informa, não o que o dono pediu.
  saida = { cleared: false };
  assert.equal((await post('/api/canal-whatsapp/desconectar')).dados.estado, 'conectado');
  saida = 'SEGREDO';
  assert.deepEqual((await post('/api/canal-whatsapp/desconectar')).dados, { estado: 'erro', ...TEXTOS.erro });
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

// ---- Predicado: o canal só existe com whatsappAtivo (módulo ligado e alguém com número), lido a cada pedido ----

// Os dois itens de WhatsApp moram no menu do perfil (#eu-menu), não na barra do trilho.
const itensDoTrilho = (html) => [...(html.match(/<div class="eu-menu[\s\S]*?<hr>/)?.[0] ?? '').matchAll(/<a [^>]*data-s="([a-z-]+)"/g)].map((m) => m[1]);
const itemDoMenu = (html, s) => { const m = html.match(new RegExp(`<a [^>]*data-s="${s}"[^>]*>(<svg[\\s\\S]*?</svg>)([^<]*)</a>`)); return m && { icone: m[1], nome: m[2] }; };

// Painel com a configuração pedida: `modulos` no cliente.json e, com `numero`, a dona com número cadastrado.
async function subirPainel(t, { modulos, numero, extras = {} }) {
  const raiz = await mkdtemp(join(tmpdir(), 'canal-painel-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, ...(numero ? { numero: '+5551900000001' } : {}) } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const chamadas = [];
  const canalWhatsapp = criarCanalWhatsapp({ raiz, chamar: async (metodo, params) => { chamadas.push({ metodo, params }); return metodo === 'channels.status' ? DESLIGADO : { cleared: true }; } });
  const s = criarServidor({ raiz, senha: 'x', env: {}, canalWhatsapp, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: async () => { chamadas.push({ metodo: 'regenerar' }); }, reiniciar: () => { chamadas.push({ metodo: 'reiniciar' }); return [{ nome: 'gateway', subiu: true }]; }, ...extras }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0];
  const g = { get: (rota, opcoes = {}) => fetch(url + rota, { headers: { cookie }, ...opcoes }), pedir: (metodo, rota) => fetch(url + rota, { method: metodo, headers: { cookie }, body: metodo === 'POST' ? '{}' : undefined }) };
  return { g, raiz, chamadas, url, cookie };
}

test('desligado (módulo desligado, ou ligado sem número): o estado diz "desligado" sem chamar o gateway; QR, conectar e esperar dão 404', async (t) => {
  for (const cfg of [{ modulos: {}, numero: true }, { modulos: { whatsapp: true }, numero: false }]) {
    const { g, chamadas } = await subirPainel(t, cfg);
    const r = await g.get('/api/canal-whatsapp'), d = await r.json();
    assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.deepEqual({ ...d, csrf: undefined }, { estado: 'desligado', ...TEXTOS.desligado, numero: cfg.numero ? '+5551900000001' : null, csrf: undefined });
    assert.equal((await g.get('/api/canal-whatsapp/andamento')).status, 200);
    for (const [m, c] of [['GET', '/api/canal-whatsapp/qr'], ['POST', '/api/canal-whatsapp/conectar'], ['POST', '/api/canal-whatsapp/esperar']]) assert.equal((await g.pedir(m, c)).status, 404, m + ' ' + c);
    assert.equal(chamadas.length, 0);
    assert.ok(!(await (await g.get('/')).text()).includes('data-s="canal-whatsapp"'));
  }
});

test('os itens "WhatsApp da Revy" e Prospecção saíram do menu, com o canal ligado ou não; a página antiga redireciona o dono', async (t) => {
  for (const cfg of [{ modulos: { whatsapp: true }, numero: true }, { modulos: {}, numero: false }]) {
    const { g } = await subirPainel(t, cfg);
    const html = await (await g.get('/')).text();
    assert.ok(!itensDoTrilho(html).includes('canal-whatsapp')); assert.ok(!html.includes('data-canal-whatsapp'));
    assert.equal(itemDoMenu(html, 'whatsapp'), null, 'o número da prospecção se liga no Configurar do agente');
    const antiga = await g.get('/canal-whatsapp', { redirect: 'manual' });
    assert.equal(antiga.status, 302); assert.equal(antiga.headers.get('location'), '/agente?id=revy#whatsapp');
  }
});

test('liga e desliga sem reiniciar o painel: o pedido seguinte segue o cliente.json', async (t) => {
  const { g, raiz } = await subirPainel(t, { modulos: { whatsapp: true }, numero: true });
  assert.equal((await (await g.get('/api/canal-whatsapp')).json()).estado, 'desconectado');
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: {} }));
  assert.equal((await (await g.get('/api/canal-whatsapp')).json()).estado, 'desligado');
  assert.equal((await g.get('/api/canal-whatsapp/qr')).status, 404);
});

test('colaborador: com o predicado verdadeiro, página e API dão 403 e o gateway não é chamado', async (t) => {
  const { g, raiz, chamadas } = await subirPainel(t, { modulos: { whatsapp: true }, numero: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { numero: '+5551900000001' } }));
  for (const c of ['/canal-whatsapp', '/api/canal-whatsapp', '/api/canal-whatsapp/qr', '/api/canal-whatsapp/andamento']) assert.equal((await g.get(c)).status, 403, c);
  assert.equal(chamadas.length, 0);
});

test('a prospecção não muda: /whatsapp e /api/whatsapp/estado respondem como antes com o canal ligado', async (t) => {
  const prospeccao = { estado: async () => ({ whatsapp: 'conectado' }), qr: async () => null };
  const sob = async (modulos, numero) => {
    const raiz = await mkdtemp(join(tmpdir(), 'canal-prosp-')); t.after(() => rm(raiz, { recursive: true, force: true }));
    await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
    await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
    await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true, ...(numero ? { numero: '+5551900000001' } : {}) } }));
    definirSenha(raiz, 'ana', 'senha-da-ana-123');
    const s = criarServidor({ raiz, senha: 'x', env: {}, prospeccao }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
    const url = `http://127.0.0.1:${s.address().port}`;
    const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
    const cookie = e.headers.get('set-cookie').split(';')[0];
    const ler = async (c) => { const r = await fetch(url + c, { headers: { cookie } }); return [r.status, await r.text()]; };
    return { estado: await ler('/api/whatsapp/estado'), pagina: await ler('/whatsapp') };
  };
  const antes = await sob({}, false), depois = await sob({ whatsapp: true }, true);
  assert.equal(antes.estado[0], 200); assert.equal(antes.pagina[0], 200);
  assert.deepEqual(depois.estado, antes.estado);
  // A página da prospecção só ganha o item novo no trilho; o resto do corpo é o de antes.
  assert.equal(depois.pagina[1].replace(/<a href="\/canal-whatsapp"[^\n]*\n/, ''), antes.pagina[1]);
});

test('/canal-whatsapp fica fora do pré-carregamento', async (t) => {
  const { g } = await subirPainel(t, { modulos: {}, numero: false });
  const regras = await (await g.get('/especulacao.json')).json();
  const fora = regras.prerender[0].where.and[1].not.href_matches;
  assert.ok(fora.includes('/canal-whatsapp') && fora.includes('/canal-whatsapp\\?*'));
  assert.ok(fora.includes('/whatsapp'));
});

test('o gateway é chamado pelo script do motor, com as duas raízes no ambiente do filho', async () => {
  const fonte = (await import('node:fs')).readFileSync(new URL('./canal-whatsapp.mjs', import.meta.url), 'utf8');
  assert.ok(fonte.includes("scriptDoMotor('ops/agente/gateway.sh', { barra: true })") && fonte.includes('env: ambienteComRaizes(raiz)'));
  assert.equal(typeof ambienteComRaizes('/w').BRAIN_MOTOR, 'string');
});

test('colaborador com CSRF válido: ligar, conectar, esperar e desconectar dão 403 e o gateway não é chamado', async (t) => {
  const { url, cookie, raiz, g, chamadas } = await subirPainel(t, { modulos: { whatsapp: true }, numero: true });
  const csrf = (await (await g.get('/api/canal-whatsapp')).json()).csrf;
  chamadas.length = 0; // a leitura do estado, como dono, chamou o gateway; o que vale é o que vem depois
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { numero: '+5551900000001' } }));
  for (const rota of ['ligar', 'conectar', 'esperar', 'desconectar']) {
    const r = await fetch(`${url}/api/canal-whatsapp/${rota}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: '{}' });
    assert.equal(r.status, 403, rota);
  }
  assert.equal(chamadas.length, 0);
});

test('ligar pela tela: número normalizado, andamento até pronto, commit dos dois arquivos, e o estado passa a vir do gateway', async (t) => {
  const comandos = [];
  const comandoGateway = async (args) => { comandos.push(args); return { codigo: 0, stderr: '', stdout: args[0] === '--version' ? 'OpenClaw 2026.9.6 (eb377ac)' : args[1] === 'list' ? JSON.stringify({ plugins: [{ id: 'whatsapp', version: '2026.9.6', status: 'loaded' }] }) : '' }; };
  const sincronizadas = [];
  const { g, raiz, url, cookie, chamadas } = await subirPainel(t, { modulos: {}, numero: false, extras: { comandoGateway, sincronizar: (a) => { sincronizadas.push(a.apenas); return { status: 'ok' }; } } });
  const inicial = await (await g.get('/api/canal-whatsapp')).json();
  assert.equal(inicial.estado, 'desligado'); assert.equal(inicial.numero, null);
  assert.deepEqual(await (await g.get('/api/canal-whatsapp/andamento')).json(), { estado: 'nada' });
  const ligar = (corpo) => fetch(url + '/api/canal-whatsapp/ligar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': inicial.csrf }, body: JSON.stringify(corpo) });
  const ruim = await ligar({ numero: 'abc' }); assert.equal(ruim.status, 400); assert.match((await ruim.json()).erro, /^Número inválido/);
  assert.equal((await ligar({})).status, 400);
  const r = await ligar({ numero: '(51) 99999-0000' }), dados = await r.json();
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(dados.estado, 'ligando'); assert.ok(dados.etapa && dados.texto);
  let a; for (let n = 0; n < 200; n++) { a = await (await g.get('/api/canal-whatsapp/andamento')).json(); if (a.estado !== 'ligando') break; await new Promise((ok) => setTimeout(ok, 5)); }
  assert.deepEqual(a, { estado: 'pronto' });
  assert.deepEqual(sincronizadas, [['config/pessoas.json', 'config/cliente.json']]);
  assert.equal(JSON.parse(readFileSync(arquivoPessoas(raiz), 'utf8')).ana.numero, '+5551999990000');
  assert.equal(JSON.parse(readFileSync(join(raiz, 'config', 'cliente.json'), 'utf8')).modulos.whatsapp, true);
  assert.deepEqual(chamadas.map((c) => c.metodo).filter((m) => ['regenerar', 'reiniciar'].includes(m)), ['regenerar', 'reiniciar']);
  const depois = await (await g.get('/api/canal-whatsapp')).json();
  assert.equal(depois.estado, 'desconectado'); assert.equal(depois.numero, '+5551999990000');
  assert.ok(!JSON.stringify(comandos).includes('latest'));
});
