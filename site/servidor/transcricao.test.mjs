import { test } from 'node:test';
import { dirname } from "node:path";
import assert from 'node:assert/strict';
import { MAX_AUDIO_BYTES, audioLigado, transcrever } from './transcricao.mjs';
import { arquivoPessoas } from "../../ops/comum/caminhos.mjs";

const AMBIENTE = { GROQ_API_KEY: 'chave-ficticia' };
const audio = (bytes = 2048) => Buffer.alloc(bytes, 7).toString('base64');
const groq = (corpo, ok = true) => async () => ({ ok, json: async () => corpo });
const recusaCom = (status, frase) => (err) => err.status === status && err.message === frase;

test('manda o áudio ao Groq com o modelo decidido, em português, e devolve o texto limpo', async () => {
  const pedidos = [];
  const buscar = async (url, opcoes) => { pedidos.push({ url, opcoes }); return { ok: true, json: async () => ({ text: '  quantas horas\n a Ana apontou  ' }) }; };
  const texto = await transcrever({ base64: audio(), tipo: 'audio/webm;codecs=opus' }, { ambiente: AMBIENTE, buscar });
  assert.equal(texto, 'quantas horas a Ana apontou');
  const [{ url, opcoes }] = pedidos;
  assert.equal(url, 'https://api.groq.com/openai/v1/audio/transcriptions');
  assert.equal(opcoes.headers.Authorization, 'Bearer chave-ficticia');
  assert.equal(opcoes.body.get('model'), 'whisper-large-v3-turbo');
  assert.equal(opcoes.body.get('language'), 'pt');
  assert.equal(opcoes.body.get('file').name, 'audio.webm');
  assert.equal(opcoes.body.get('file').size, 2048);
});

test('sem a chave no ambiente o áudio fica desligado e nada sai da máquina', async () => {
  assert.equal(audioLigado({}), false);
  assert.equal(audioLigado({ GROQ_API_KEY: ' ' }), false);
  assert.equal(audioLigado(AMBIENTE), true);
  let chamou = false;
  await assert.rejects(transcrever({ base64: audio(), tipo: 'audio/webm' }, { ambiente: {}, buscar: async () => { chamou = true; } }), recusaCom(503, 'A conversa por áudio ainda não foi ligada.'));
  assert.equal(chamou, false);
});

test('recusa formato, base64 e tamanho fora do esperado antes de chamar o Groq', async () => {
  let chamou = false;
  const opcoes = { ambiente: AMBIENTE, buscar: async () => { chamou = true; } };
  await assert.rejects(transcrever({ base64: audio(), tipo: 'text/html' }, opcoes), recusaCom(400, 'Formato de áudio não aceito.'));
  await assert.rejects(transcrever({ base64: audio(), tipo: undefined }, opcoes), recusaCom(400, 'Formato de áudio não aceito.'));
  await assert.rejects(transcrever({ base64: 'não é base64!', tipo: 'audio/ogg' }, opcoes), recusaCom(400, 'Áudio inválido.'));
  await assert.rejects(transcrever({ base64: { a: 1 }, tipo: 'audio/ogg' }, opcoes), recusaCom(400, 'Áudio inválido.'));
  await assert.rejects(transcrever({ base64: audio(100), tipo: 'audio/ogg' }, opcoes), recusaCom(400, 'Áudio curto demais. Grave de novo.'));
  await assert.rejects(transcrever({ base64: audio(MAX_AUDIO_BYTES + 1), tipo: 'audio/ogg' }, opcoes), recusaCom(413, 'Áudio longo demais. Grave até 2 minutos.'));
  assert.equal(chamou, false);
});

test('falha do Groq vira frase fixa, sem a chave nem o corpo do erro', async () => {
  const frase = 'Não foi possível transcrever agora. Escreva a mensagem.';
  const pedido = { base64: audio(), tipo: 'audio/ogg' };
  await assert.rejects(transcrever(pedido, { ambiente: AMBIENTE, buscar: async () => { throw new Error('ECONNRESET chave-ficticia'); } }), recusaCom(502, frase));
  await assert.rejects(transcrever(pedido, { ambiente: AMBIENTE, buscar: groq({ error: { message: 'invalid key chave-ficticia' } }, false) }), recusaCom(502, frase));
  await assert.rejects(transcrever(pedido, { ambiente: AMBIENTE, buscar: groq({ nada: true }) }), recusaCom(502, frase));
  await assert.rejects(transcrever(pedido, { ambiente: AMBIENTE, buscar: async () => ({ ok: true, json: async () => { throw new Error('não é json'); } }) }), recusaCom(502, frase));
});

test('transcrição vazia pede para gravar de novo e texto enorme é cortado', async () => {
  const pedido = { base64: audio(), tipo: 'audio/ogg' };
  await assert.rejects(transcrever(pedido, { ambiente: AMBIENTE, buscar: groq({ text: '   ' }) }), recusaCom(422, 'Não entendi o áudio. Grave de novo ou escreva.'));
  assert.equal((await transcrever(pedido, { ambiente: AMBIENTE, buscar: groq({ text: 'a'.repeat(9000) }) })).length, 4000);
});

// A rota do painel: mesma proteção das outras rotas de escrita, e só o texto volta.
async function subir(t, audio) {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { criarServidor } = await import('./server.mjs');
  const raiz = mkdtempSync(join(tmpdir(), 'painel-audio-'));
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), '{}');
  const s = criarServidor({ raiz, senha: 'x', env: {}, audio, buscar: async () => { throw new Error('sem rede no teste'); } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const inicio = await (await fetch(url + '/api/agente', { headers: auth })).json();
  const post = (corpo, h = { 'x-painel-csrf': inicio.csrf }, sessao = auth) => fetch(url + '/api/agente/audio', { method: 'POST', headers: { ...sessao, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) });
  return { inicio, post };
}

test('painel: a rota de áudio exige sessão e o CSRF deste painel', async t => {
  const chamadas = [];
  const { post } = await subir(t, { ligado: () => true, transcrever: async (d) => { chamadas.push(d); return 'texto'; } });
  const corpo = { audio: audio(), tipo: 'audio/webm' };
  assert.equal((await post(corpo, { 'x-painel-csrf': 'errado' })).status, 403);
  assert.equal((await post(corpo, undefined, {})).status, 401);
  const csrfCerto = (await subir(t, { ligado: () => true, transcrever: async () => 'x' })).inicio.csrf;
  assert.equal((await post(corpo, { 'x-painel-csrf': csrfCerto })).status, 403);
  assert.deepEqual(chamadas, []);
});

test('painel: devolve só o texto, sem cache, e diz à página se o áudio está ligado', async t => {
  const chamadas = [];
  const { inicio, post } = await subir(t, { ligado: () => true, transcrever: async (d) => { chamadas.push(d); return 'quantas horas hoje'; } });
  assert.equal(inicio.audio, true);
  const r = await post({ audio: audio(), tipo: 'audio/webm' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { texto: 'quantas horas hoje' });
  assert.deepEqual(chamadas, [{ base64: audio(), tipo: 'audio/webm' }]);
  assert.equal((await subir(t, { ligado: () => false, transcrever: async () => '' })).inicio.audio, false);
});

test('painel: aceita áudio maior que o limite das outras rotas e repassa a recusa da transcrição', async t => {
  const tamanhos = [];
  const { post } = await subir(t, { ligado: () => true, transcrever: async (d) => { tamanhos.push(d.base64.length); return transcrever(d, { ambiente: {} }); } });
  const r = await post({ audio: audio(600 * 1024), tipo: 'audio/webm' });
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { erro: 'A conversa por áudio ainda não foi ligada.' });
  assert.ok(tamanhos[0] > 262144);
  assert.equal((await post({ audio: audio(MAX_AUDIO_BYTES * 2), tipo: 'audio/webm' })).status, 413);
});
