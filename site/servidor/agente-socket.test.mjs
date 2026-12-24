// O turno do chat pelo WebSocket do gateway (agente.mjs, perguntarPeloSocket): o mesmo pedido `agent` que o CLI manda, o
// Parar pelo chat.abort, a config gerada antes e as falhas com a frase que o painel já mostrava. Gateway falso: nada sai daqui.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abortarTurnoNoGateway, chaveDoTurno, criarAgente, enderecoDoGateway, ESCOPOS_DO_TURNO, perguntarPeloSocket } from './agente.mjs';
import { abrirGateway } from './voz.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const CONVERSA = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const ENTRADA = 'ana--zq-socket-17';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// O JSON final do `agent` (o mesmo que o CLI imprime com --json).
const FINAL = { runId: 'r', status: 'ok', summary: 'completed', result: { payloads: [{ text: 'Feito.' }], meta: { agentMeta: { costUsd: 0.0012, provider: 'opencode-go', model: 'deepseek-v4.1-flash', promptTokens: 1000, lastCallUsage: { cacheRead: 250 }, contextTokens: 200000 } } } };

// Gateway falso: grava cada pedido; `responder(method, params, opcoes)` decide a resposta (promessa). A consulta da chave
// (sessions.describe, sessaoDaChave) vai para `consultas`, com a resposta de `presa` (o id da sessão a que a chave está presa).
function gatewayFalso(responder, { presa = null } = {}) {
  const pedidos = [], conexoes = [], consultas = [];
  let fechado = 0;
  const conectar = async (o) => {
    conexoes.push(o);
    return {
      pedir: (method, params, opcoes = {}) => {
        if (method === 'sessions.describe') { consultas.push(params); return presa instanceof Error ? Promise.reject(presa) : Promise.resolve({ session: presa ? { key: params.key, sessionId: presa } : null }); }
        pedidos.push({ method, params, opcoes });
        return responder(method, params, opcoes);
      },
      fechar: () => { fechado++; },
      get aberto() { return true; },
    };
  };
  return { conectar, pedidos, conexoes, consultas, fechados: () => fechado };
}
const semEnv = () => ({});
const perguntar = (g, extra = {}) => perguntarPeloSocket('/raiz', { conectar: g.conectar, prepararConfig: async () => {}, env: { OPENCLAW_GATEWAY_TOKEN: 'tk' }, ler: semEnv, esperar: async () => {}, ...extra });

test('socket: manda o pedido agent do CLI (agente, sessão, chave explícita, modelo e esforço) e devolve texto, custo, modelo e uso', async () => {
  const g = gatewayFalso(async (method) => (method === 'agent' ? FINAL : null));
  const r = await perguntar(g)('ana', 'oi', CONVERSA, undefined, { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' }, ENTRADA);
  assert.deepEqual(r, { texto: 'Feito.', custo: 0.0012, modelo: 'opencode-go/deepseek-v4.1-flash', uso: { contexto: 1000, janela: r.uso.janela, cache: 0.25 } });
  assert.equal(g.conexoes[0].token, 'tk');
  assert.deepEqual(g.conexoes[0].scopes, [...ESCOPOS_DO_TURNO]);
  const [p] = g.pedidos;
  assert.equal(p.method, 'agent');
  assert.equal(p.opcoes.final, true);
  const { idempotencyKey, ...resto } = p.params;
  assert.match(idempotencyKey, /^[0-9a-f-]{36}$/);
  assert.deepEqual(resto, { message: 'oi', agentId: ENTRADA, sessionId: CONVERSA, sessionKey: `agent:${ENTRADA}:explicit:${CONVERSA}`, deliver: false, model: 'opencode-go/deepseek-v4.1-flash', thinking: 'max' });
  assert.equal(g.fechados(), 1, 'a conexão fecha no fim do turno');
});

test('socket: sem modelo escolhido não manda model nem thinking; sem entrada vale a pessoa', async () => {
  const g = gatewayFalso(async () => FINAL);
  await perguntar(g)('ana', 'oi', CONVERSA, undefined, { esforco: 'max' });
  assert.equal(g.pedidos[0].params.agentId, 'ana');
  assert.equal('model' in g.pedidos[0].params, false);
  assert.equal('thinking' in g.pedidos[0].params, false);
  assert.equal(chaveDoTurno('Ana--X', CONVERSA), `agent:ana--x:explicit:${CONVERSA}`, 'o agente em minúsculas, como o normalizeAgentId do OpenClaw');
});

test('socket: status que não é ok vira falha com a frase do gateway, como o CLI que saía com 1', async () => {
  const g = gatewayFalso(async () => ({ status: 'error', summary: 'opencode-go/x request failed\ndetalhe' }));
  await assert.rejects(perguntar(g)('ana', 'oi', CONVERSA, undefined, {}, ENTRADA), /^Error: opencode-go\/x request failed$/);
  assert.equal(g.fechados(), 1);
});

test('socket: Parar depois de aceito manda o chat.abort com o runId e a chave que o gateway deu, e rejeita como cancelado', async () => {
  let aceitar;
  const g = gatewayFalso((method, params, opcoes) => {
    if (method === 'chat.abort') return Promise.resolve({ aborted: true, runIds: [params.runId] });
    return new Promise((_, no) => {
      opcoes.aoAceitar({ status: 'accepted', runId: 'run-do-gateway', sessionKey: 'agent:ana--zq-socket-17:explicit:x', agentId: ENTRADA });
      opcoes.sinal.addEventListener('abort', () => no(Object.assign(new Error('cancelado'), { name: 'AbortError' })));
      aceitar = true;
    });
  });
  const ab = new AbortController();
  const indo = perguntar(g)('ana', 'oi', CONVERSA, ab.signal, {}, ENTRADA);
  for (let i = 0; i < 50 && !aceitar; i++) await esperar(2);
  ab.abort();
  await assert.rejects(indo, (e) => e.name === 'AbortError');
  const abort = g.pedidos.filter((p) => p.method === 'chat.abort');
  assert.deepEqual(abort.map((p) => p.params), [{ sessionKey: 'agent:ana--zq-socket-17:explicit:x', runId: 'run-do-gateway', agentId: ENTRADA }]);
  assert.equal(g.fechados(), 1);
});

test('socket: abort não confirmado tenta de novo, como o CLI, e para depois da última', async () => {
  const g = gatewayFalso((method, params, opcoes) => {
    if (method === 'chat.abort') return Promise.resolve({ aborted: false });
    return new Promise((_, no) => opcoes.sinal.addEventListener('abort', () => no(Object.assign(new Error('cancelado'), { name: 'AbortError' }))));
  });
  const ab = new AbortController();
  const indo = perguntar(g)('ana', 'oi', CONVERSA, ab.signal, {}, ENTRADA);
  await esperar(5);
  ab.abort();
  await assert.rejects(indo, (e) => e.name === 'AbortError');
  const abort = g.pedidos.filter((p) => p.method === 'chat.abort');
  assert.equal(abort.length, 5);
  assert.equal(abort[0].params.runId, g.pedidos[0].params.idempotencyKey, 'sem o aceite, o runId é a chave de idempotência');
});

test('socket: o teto do turno aborta no gateway e falha (não é Parar)', async () => {
  const g = gatewayFalso((method, params, opcoes) => {
    if (method === 'chat.abort') return Promise.resolve({ aborted: true });
    return new Promise((_, no) => opcoes.sinal.addEventListener('abort', () => no(Object.assign(new Error('cancelado'), { name: 'AbortError' }))));
  });
  const e = await perguntar(g, { tempoDoTurno: 20 })('ana', 'oi', CONVERSA, undefined, {}, ENTRADA).catch((x) => x);
  assert.notEqual(e.name, 'AbortError');
  assert.match(e.message, /a tempo/);
  assert.equal(g.pedidos.filter((p) => p.method === 'chat.abort').length, 1);
});

test('socket: a config do gateway é gerada antes do pedido; a falha dela chega como a do CLI e nada vai ao gateway', async () => {
  const ordem = [];
  const g = gatewayFalso(async (method) => { ordem.push(method); return FINAL; });
  await perguntar(g, { prepararConfig: async () => { await esperar(10); ordem.push('config'); } })('ana', 'oi', CONVERSA, undefined, {}, ENTRADA);
  assert.deepEqual(ordem, ['config', 'agent']);
  const g2 = gatewayFalso(async () => FINAL);
  await assert.rejects(perguntar(g2, { prepararConfig: async () => { throw new Error('falta OPENCODE_API_KEY para o modelo escolhido'); } })('ana', 'oi', CONVERSA, undefined, {}, ENTRADA), /falta OPENCODE_API_KEY/);
  assert.equal(g2.pedidos.length, 0);
  assert.equal(g2.fechados(), 1, 'a conexão que abriu em paralelo fecha');
});

// Relógio falso: `esperar` anda o relógio, nada dorme de verdade.
function relogio() {
  let t = 0;
  const esperas = [];
  return { agora: () => t, esperar: async (ms) => { esperas.push(ms); t += ms; }, esperas };
}
const subindo = () => Object.assign(new Error('gateway starting; retry shortly'), { codigo: 'UNAVAILABLE', tentarDeNovo: true });

test('socket: gateway reiniciando (porta fechada, depois "gateway starting") espera com espera crescente e o turno segue', async () => {
  const r = relogio(), g = gatewayFalso(async (method) => (method === 'agent' ? FINAL : null));
  let tentativas = 0;
  const conectar = async (o) => {
    tentativas++;
    if (tentativas <= 2) throw new Error('não consegui falar com o gateway'); // a porta ainda fechada
    if (tentativas <= 4) throw subindo(); // de pé, mas subindo
    return g.conectar(o);
  };
  const resposta = await perguntar(g, { conectar, ...r })('ana', 'oi', CONVERSA, undefined, {}, ENTRADA);
  assert.equal(resposta.texto, 'Feito.');
  assert.equal(tentativas, 5);
  assert.deepEqual(r.esperas, [500, 1000, 2000, 3000], 'a espera cresce');
  assert.equal(g.pedidos[0].method, 'agent');
});

test('socket: gateway que não sobe em 60 s vira "Gateway is still starting" (o painel diz que o agente está iniciando); recusa do gateway sai na hora, como veio', async () => {
  const r = relogio();
  let tentativas = 0;
  const parado = perguntarPeloSocket('/raiz', { conectar: async () => { tentativas++; throw subindo(); }, prepararConfig: async () => {}, env: { OPENCLAW_GATEWAY_TOKEN: 'tk' }, ler: semEnv, ...r });
  await assert.rejects(parado('ana', 'oi', CONVERSA, undefined, {}, ENTRADA), /^Error: Gateway is still starting: gateway starting; retry shortly$/);
  assert.ok(r.agora() <= 60_000 && r.agora() >= 45_000, `esperou ${r.agora()} ms`);
  assert.ok(tentativas >= 8);
  const fora = perguntarPeloSocket('/raiz', { conectar: async () => { throw new Error('não consegui falar com o gateway'); }, prepararConfig: async () => {}, env: { OPENCLAW_GATEWAY_TOKEN: 'tk' }, ler: semEnv, ...relogio() });
  await assert.rejects(fora('ana', 'oi', CONVERSA, undefined, {}, ENTRADA), /^Error: Gateway is still starting: não consegui falar com o gateway$/);
  const r2 = relogio();
  const recusa = perguntarPeloSocket('/raiz', { conectar: async () => { throw Object.assign(new Error('unauthorized'), { codigo: 'UNAUTHORIZED' }); }, prepararConfig: async () => {}, env: { OPENCLAW_GATEWAY_TOKEN: 'tk' }, ler: semEnv, ...r2 });
  await assert.rejects(recusa('ana', 'oi', CONVERSA, undefined, {}, ENTRADA), /^Error: unauthorized$/);
  assert.deepEqual(r2.esperas, [], 'token errado não espera');
});

test('socket: Parar durante a espera da subida sai na hora, sem mandar o turno', async () => {
  const ab = new AbortController(), g = gatewayFalso(async () => FINAL);
  let tentativas = 0;
  const conectar = async () => { tentativas++; throw subindo(); };
  // A espera de verdade só acaba com o Parar.
  const p = perguntar(g, { conectar, esperar: () => new Promise(() => {}), agora: () => 0 })('ana', 'oi', CONVERSA, ab.signal, {}, ENTRADA);
  await esperar(20);
  ab.abort();
  await assert.rejects(p, (e) => e.name === 'AbortError');
  assert.equal(tentativas, 1);
  assert.equal(g.pedidos.length, 0);
});

test('socket: porta e token como o gateway.sh vê; o ambiente vence o .env, vazio não vence', () => {
  const arquivo = () => ({ OPENCLAW_GATEWAY_TOKEN: 'do-arquivo', BRAIN_GATEWAY_PORTA: '18850' });
  assert.deepEqual(enderecoDoGateway('/r', {}, arquivo), { url: 'ws://127.0.0.1:18850', token: 'do-arquivo' });
  assert.deepEqual(enderecoDoGateway('/r', { OPENCLAW_GATEWAY_TOKEN: 'do-env', BRAIN_GATEWAY_PORTA: '' }, arquivo), { url: 'ws://127.0.0.1:18850', token: 'do-env' });
  assert.deepEqual(enderecoDoGateway('/r', {}, () => { throw new Error('sem .env'); }), { url: 'ws://127.0.0.1:18789', token: '' });
});

test('socket: abortar o turno que sobrou na sessão (retomada) manda o chat.abort pela chave; sem gateway, só devolve false', async () => {
  const g = gatewayFalso(async () => ({ aborted: true }));
  assert.equal(await abortarTurnoNoGateway({ raiz: '/r', entrada: ENTRADA, conversa: CONVERSA, conectar: g.conectar, env: { OPENCLAW_GATEWAY_TOKEN: 'tk' }, ler: semEnv }), true);
  assert.deepEqual(g.pedidos.map((p) => [p.method, p.params]), [['chat.abort', { sessionKey: `agent:${ENTRADA}:explicit:${CONVERSA}` }]]);
  assert.equal(g.fechados(), 1);
  assert.equal(await abortarTurnoNoGateway({ raiz: '/r', entrada: ENTRADA, conversa: CONVERSA, conectar: async () => { throw new Error('fora'); }, env: {}, ler: semEnv }), false);
});

// Pelo agente inteiro: o botão de parar continua virando "Parado a pedido" com o turno pelo socket.
test('socket: pelo criarAgente, cancelar aborta no gateway e a resposta volta como parada', async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'socket-raiz-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  const g = gatewayFalso((method, params, opcoes) => {
    if (method === 'chat.abort') return Promise.resolve({ aborted: true });
    return new Promise((_, no) => opcoes.sinal.addEventListener('abort', () => no(Object.assign(new Error('cancelado'), { name: 'AbortError' }))));
  });
  const agente = criarAgente({ raiz, perguntar: perguntar(g), env: {}, estadoPassos: () => raiz, gravarTempo: () => {} });
  const indo = agente.enviar({ texto: 'oi', conversa: CONVERSA, entrada: ENTRADA });
  for (let i = 0; i < 50 && !g.pedidos.length; i++) await esperar(2);
  assert.equal(agente.cancelar({ conversa: CONVERSA }), true);
  const r = await indo;
  assert.equal(r.parado, true);
  assert.equal(g.pedidos.filter((p) => p.method === 'chat.abort').length, 1);
});

// --- o cliente do protocolo (voz.mjs, abrirGateway): o pedido que o gateway aceita antes de acabar ---
function SocketFalso() {
  const ouvintes = {}, enviados = [];
  return {
    enviados,
    addEventListener: (tipo, f) => { (ouvintes[tipo] ??= []).push(f); },
    send: (d) => enviados.push(JSON.parse(d)),
    close: () => {},
    emitir: (tipo, dado) => (ouvintes[tipo] ?? []).forEach((f) => f(dado)),
    responder(frame) { this.emitir('message', { data: JSON.stringify(frame) }); },
  };
}

test('abrirGateway: os escopos pedidos vão no connect; o pedido final ignora o "accepted" (vai ao aoAceitar) e resolve com o final', async () => {
  const s = SocketFalso();
  const aberto = abrirGateway({ token: 'tk', scopes: ESCOPOS_DO_TURNO, Socket: function () { return s; } });
  s.responder({ type: 'event', event: 'connect.challenge', payload: { nonce: 'n' } });
  assert.deepEqual(s.enviados[0].params.scopes, [...ESCOPOS_DO_TURNO]);
  s.responder({ type: 'res', id: s.enviados[0].id, ok: true, payload: {} });
  const gw = await aberto;
  const aceites = [];
  const pedido = gw.pedir('agent', { message: 'oi' }, { final: true, aoAceitar: (p) => aceites.push(p.runId) });
  const id = s.enviados[1].id;
  s.responder({ type: 'res', id, ok: true, payload: { status: 'accepted', runId: 'r1' } });
  s.responder({ type: 'res', id, ok: true, payload: { status: 'ok', runId: 'r1', result: { payloads: [] } } });
  assert.equal((await pedido).status, 'ok');
  assert.deepEqual(aceites, ['r1']);
  // Sem `final`, o "accepted" é a resposta (como a voz sempre usou).
  const comum = gw.pedir('talk.client.toolCall', {});
  s.responder({ type: 'res', id: s.enviados[2].id, ok: true, payload: { status: 'accepted', runId: 'r2' } });
  assert.equal((await comum).runId, 'r2');
  // Resposta de erro guarda o payload, para quem quiser a frase do gateway.
  const ruim = gw.pedir('agent', {}, { final: true });
  s.responder({ type: 'res', id: s.enviados[3].id, ok: false, error: { code: 'UNAVAILABLE', message: 'gateway draining' }, payload: { runId: 'r3' } });
  await assert.rejects(ruim, (e) => e.message === 'gateway draining' && e.payload.runId === 'r3');
  gw.fechar();
});

test('socket: chave presa à sessão da voz vai sem sessionId e entra nela; presa à própria conversa ou sem resposta, vai com o id', async () => {
  const chave = `agent:${ENTRADA}:explicit:${CONVERSA}`;
  const daVoz = gatewayFalso(async () => FINAL, { presa: '0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a' });
  await perguntar(daVoz)('ana', 'oi', CONVERSA, undefined, {}, ENTRADA);
  assert.deepEqual(daVoz.consultas, [{ key: chave, agentId: ENTRADA }]);
  assert.equal('sessionId' in daVoz.pedidos[0].params, false, 'sem sessionId o gateway não religa a chave');
  assert.equal(daVoz.pedidos[0].params.sessionKey, chave);
  for (const [nome, presa] of [['a própria', CONVERSA.toUpperCase()], ['nenhuma (conversa nova)', null], ['gateway sem a consulta', new Error('unknown method')]]) {
    const g = gatewayFalso(async () => FINAL, { presa });
    await perguntar(g)('ana', 'oi', CONVERSA, undefined, {}, ENTRADA);
    assert.equal(g.pedidos[0].params.sessionId, CONVERSA, nome);
  }
});

// --- O turno do chat que ouve o dono no meio (rodarPeloChat): chat.send, agent.wait e as mensagens conduzidas para dentro ---
// Gateway falso com eventos: `emitir(f)` manda um evento aos ouvintes; describe devolve a sessão de `sessao()` (custo somado).
function gatewayDoChat(responder, { sessao = () => null } = {}) {
  const pedidos = [], ouvintes = new Set();
  let fechado = 0;
  const conectar = async () => ({
    pedir: (method, params, opcoes = {}) => {
      pedidos.push({ method, params, opcoes });
      if (method === 'sessions.describe') return Promise.resolve({ session: sessao() });
      return responder(method, params, opcoes);
    },
    ouvir: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
    fechar: () => { fechado++; },
    get aberto() { return true; },
  });
  return { conectar, pedidos, emitir: (f) => { for (const o of [...ouvintes]) o(f); }, ouvintes, fechados: () => fechado };
}

test('socket (chat): o turno vai por chat.send com teto de 2 h, o modelo antes pelo sessions.patch, e o fim pelo agent.wait', async () => {
  let custo = 0.01;
  const g = gatewayDoChat(async (method, params) => {
    if (method === 'chat.send') return { runId: params.idempotencyKey, status: 'started' };
    if (method === 'agent.wait') { custo = 0.0142; return { status: 'ok', terminalReceipt: { effective: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' } }, terminalReply: { disposition: 'reply', text: 'Feito.' } }; }
    return {};
  }, { sessao: () => ({ key: 'k', sessionId: 's-1', estimatedCostUsd: custo, totalTokens: 1000, totalTokensFresh: true, contextTokens: 400000 }) });
  const abertos = [], fechados = [];
  const r = await perguntar(g, { tempoDoTurno: 9_000, tetoDoGateway: 7_200_000 })('ana', 'oi', CONVERSA, undefined, { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' }, ENTRADA,
    { meio: { abrir: (c) => abertos.push(c), fechar: () => fechados.push(1) } });
  assert.equal(r.texto, 'Feito.');
  assert.equal(r.modelo, 'opencode-go/deepseek-v4.1-flash');
  assert.ok(Math.abs(r.custo - 0.0042) < 1e-9, 'o custo é o que a sessão somou neste turno');
  const metodos = g.pedidos.map((p) => p.method);
  assert.deepEqual(metodos, ['sessions.describe', 'sessions.patch', 'chat.send', 'agent.wait', 'sessions.describe']);
  assert.deepEqual(g.pedidos[1].params, { key: `agent:${ENTRADA}:explicit:${CONVERSA}`, model: 'opencode-go/deepseek-v4.1-flash' });
  const envio = g.pedidos[2].params;
  assert.deepEqual({ ...envio, idempotencyKey: 'x' }, { sessionKey: `agent:${ENTRADA}:explicit:${CONVERSA}`, agentId: ENTRADA, message: 'oi', deliver: false, idempotencyKey: 'x', thinking: 'max', suppressCommandInterpretation: true, timeoutMs: 7_200_000 });
  assert.equal('sessionId' in envio, false, 'o chat.send vai pela chave: a sessão que o patch criou ou a que já existia');
  assert.equal(g.pedidos[3].params.runId, envio.idempotencyKey);
  assert.ok(g.pedidos[3].params.timeoutMs > 7_200_000, 'o agent.wait espera além do teto do gateway');
  assert.deepEqual(abertos, [], 'sem evento do turno, nada abre');
  assert.equal(fechados.length, 1, 'o fim avisa quem ouve, com a conexão ainda aberta');
  assert.equal(g.fechados(), 1);
});

test('socket (chat): turno que não acabou bem vira falha com a primeira linha do gateway; sem modelo, sem sessions.patch', async () => {
  const g = gatewayDoChat(async (method, params) => (method === 'chat.send' ? { runId: params.idempotencyKey, status: 'started' } : method === 'agent.wait' ? { status: 'timeout', error: 'Request timed out after 7200 s\nincrease agents.defaults.timeoutSeconds' } : {}));
  await assert.rejects(perguntar(g)('ana', 'oi', CONVERSA, undefined, {}, ENTRADA, { meio: {} }), /^Error: Request timed out after 7200 s$/);
  assert.equal(g.pedidos.some((p) => p.method === 'sessions.patch'), false);
});

test('socket (chat): `pending` do agent.wait não é o fim: logo depois de um Parar o turno espera o anterior fechar, e a resposta vem', async () => {
  const fins = [{ status: 'pending' }, { status: 'timeout', pendingError: true }, { status: 'ok', terminalReply: { text: '42.' } }];
  const g = gatewayDoChat(async (method, params) => (method === 'chat.send' ? { runId: params.idempotencyKey, status: 'started' } : method === 'agent.wait' ? fins.shift() : {}));
  assert.equal((await perguntar(g)('ana', 'quanto é 6 vezes 7?', CONVERSA, undefined, {}, ENTRADA, { meio: {} })).texto, '42.');
  const esperas = g.pedidos.filter((p) => p.method === 'agent.wait');
  assert.equal(esperas.length, 3); assert.equal(new Set(esperas.map((p) => p.params.runId)).size, 1, 'sempre o mesmo turno');
  assert.equal(g.pedidos.filter((p) => p.method === 'chat.send').length, 1, 'a pergunta não vai de novo');
});

test('socket (chat): parar com o turno ainda `pending` corta a espera', async () => {
  const g = gatewayDoChat(async (method, params) => (method === 'chat.send' ? { runId: params.idempotencyKey, status: 'started' } : method === 'agent.wait' ? { status: 'pending' } : {}));
  const parar = new AbortController();
  const turno = perguntar(g)('ana', 'oi', CONVERSA, parar.signal, {}, ENTRADA, { meio: {} });
  while (!g.pedidos.some((p) => p.method === 'agent.wait')) await esperar(1);
  parar.abort();
  await assert.rejects(turno);
  const n = g.pedidos.filter((p) => p.method === 'agent.wait').length;
  await esperar(600);
  assert.equal(g.pedidos.filter((p) => p.method === 'agent.wait').length, n);
});

test('socket (chat): o turno rodando abre o controle; a do meio vai por chat.send steer na mesma chave, e retirar é o chat.abort dela', async () => {
  let acabar;
  const fim = new Promise((r) => { acabar = r; });
  const g = gatewayDoChat(async (method, params) => {
    if (method === 'chat.send') return { runId: params.idempotencyKey, status: 'started' };
    if (method === 'agent.wait') return fim;
    if (method === 'chat.abort') return { aborted: true };
    return {};
  });
  let controle = null;
  const turno = perguntar(g)('ana', 'oi', CONVERSA, undefined, {}, ENTRADA, { meio: { abrir: (c) => { controle = c; } } });
  while (!g.pedidos.some((p) => p.method === 'agent.wait')) await esperar(1);
  const run = g.pedidos.find((p) => p.method === 'chat.send').params.idempotencyKey;
  g.emitir({ event: 'agent', payload: { runId: run, stream: 'run_status', data: { phase: 'preparing_context' } } });
  g.emitir({ event: 'agent', payload: { runId: 'outro', stream: 'lifecycle', data: { phase: 'start' } } });
  assert.equal(controle, null, 'preparando, ou turno de outra conversa: ainda não');
  g.emitir({ event: 'agent', payload: { runId: run, stream: 'lifecycle', data: { phase: 'start' } } });
  assert.ok(controle);
  assert.equal(await controle.enviar('e aí?', 'm-1'), true);
  assert.deepEqual(g.pedidos.at(-1), { method: 'chat.send', params: { sessionKey: `agent:${ENTRADA}:explicit:${CONVERSA}`, agentId: ENTRADA, message: 'e aí?', deliver: false, idempotencyKey: 'm-1', queueMode: 'steer', suppressCommandInterpretation: true }, opcoes: { timeoutMs: 30_000 } });
  assert.equal(await controle.retirar('m-1'), true);
  assert.deepEqual(g.pedidos.at(-1).params, { sessionKey: `agent:${ENTRADA}:explicit:${CONVERSA}`, runId: 'm-1' });
  acabar({ status: 'ok', terminalReply: { text: 'Pronto.' } });
  assert.equal((await turno).texto, 'Pronto.');
  assert.equal(await controle.enviar('tarde demais', 'm-2'), false, 'acabado o turno, nada mais vai a ele');
  assert.equal(g.ouvintes.size, 0, 'o ouvinte sai com o turno');
});
