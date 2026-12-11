import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { abrirGateway, criarVoz, textoDaMensagem, chaveDaConversa, URL_GATEWAY, urlDoGateway, MINUTOS_POR_CHAMADA, ESPERA_DA_VOZ_MS, AINDA_PREPARANDO } from './voz.mjs';

const ENV = { GEMINI_API_KEY: 'gemini-falsa', OPENCLAW_GATEWAY_TOKEN: 'token-do-gateway-falso' };
const SESSAO = { voiceSessionId: 'vs-1', provider: 'google', transport: 'provider-websocket', protocol: 'google-live-bidi', clientSecret: 'token-de-uso-unico', websocketUrl: 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained', audio: { inputEncoding: 'pcm16', inputSampleRateHz: 16000, outputEncoding: 'pcm16', outputSampleRateHz: 24000 }, initialMessage: { setup: { model: 'models/gemini-3.8-live' } }, model: 'gemini-3.8-live', voice: 'Charon', expiresAt: 1 };

// Gateway falso: guarda cada pedido e responde pelo mapa { método: valor | função | Error }.
function gatewayFalso(respostas = {}) {
  const pedidos = [], ouvintes = new Set(), aoFechar = new Set();
  let aberto = true;
  const gw = {
    pedidos,
    async pedir(metodo, params, opcoes) {
      pedidos.push([metodo, params]);
      const r = respostas[metodo];
      if (r instanceof Error) throw r;
      return typeof r === 'function' ? r(params, opcoes) : (r ?? {});
    },
    ouvir: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
    aoFechar: (f) => { aoFechar.add(f); return () => aoFechar.delete(f); },
    fechar() { if (!aberto) return; aberto = false; [...aoFechar].forEach((f) => f()); },
    get aberto() { return aberto; },
    emitir: (ev) => [...ouvintes].forEach((f) => f(ev)),
    chamou: (m) => pedidos.filter(([x]) => x === m),
  };
  return gw;
}
const voz = (gw, extra = {}) => criarVoz({ env: ENV, conectar: async () => gw, ...extra });
const chat = (runId, state, message, errorMessage) => ({ type: 'event', event: 'chat', payload: { runId, state, message, errorMessage } });

test('textoDaMensagem pega text ou as partes de texto', () => {
  assert.equal(textoDaMensagem({ text: 'oi' }), 'oi');
  assert.equal(textoDaMensagem({ content: [{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }] }), 'a\n\nb');
  assert.equal(textoDaMensagem(null), '');
});

test('iniciar: só o que o navegador precisa sai daqui; o id da sessão do gateway e o token dele ficam', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const v = voz(gw);
  const conversa = randomUUID();
  const r = await v.iniciar({ pessoa: 'ana', conversa });
  assert.deepEqual(gw.chamou('talk.client.create')[0][1], { sessionKey: `agent:ana:explicit:${conversa}`, capabilities: ['voice-transcript'] });
  assert.equal(r.sessao.clientSecret, 'token-de-uso-unico');
  assert.equal(r.sessao.audio.inputSampleRateHz, 16000);
  assert.deepEqual(r.limites, { minutos: MINUTOS_POR_CHAMADA, silencioSegundos: 60 });
  const texto = JSON.stringify(r);
  assert.ok(!texto.includes('vs-1') && !texto.includes('token-do-gateway-falso') && !texto.includes('gemini-falsa'));
  await v.encerrarTodas();
});

test('iniciar: sem a chave do Gemini ou sem o token do gateway a voz não está ligada', async () => {
  for (const env of [{ OPENCLAW_GATEWAY_TOKEN: 'x' }, { GEMINI_API_KEY: 'x' }, { GEMINI_API_KEY: ' ', OPENCLAW_GATEWAY_TOKEN: 'x' }]) {
    const v = criarVoz({ env, conectar: async () => { throw new Error('não devia conectar'); } });
    assert.equal(v.estado().pronta, false);
    await assert.rejects(v.iniciar({ pessoa: 'ana', conversa: randomUUID() }), { status: 503 });
  }
});

test('estado: diz o que falta, na ordem, sem devolver valor de variável', () => {
  const sem = (env) => criarVoz({ env }).estado();
  assert.deepEqual(sem({}), { pronta: false, falta: ['GEMINI_API_KEY', 'OPENCLAW_GATEWAY_TOKEN'] });
  assert.deepEqual(sem({ OPENCLAW_GATEWAY_TOKEN: 'token-falso' }), { pronta: false, falta: ['GEMINI_API_KEY'] });
  assert.deepEqual(sem({ GEMINI_API_KEY: 'chave-falsa-teste' }), { pronta: false, falta: ['OPENCLAW_GATEWAY_TOKEN'] });
  assert.deepEqual(sem({ GEMINI_API_KEY: '   ', OPENCLAW_GATEWAY_TOKEN: 'token-falso' }), { pronta: false, falta: ['GEMINI_API_KEY'] });
  const pronta = sem({ GEMINI_API_KEY: 'chave-falsa-teste', OPENCLAW_GATEWAY_TOKEN: 'token-falso' });
  assert.deepEqual(pronta, { pronta: true, falta: [] });
  for (const env of [{ GEMINI_API_KEY: 'chave-falsa-teste' }, { GEMINI_API_KEY: 'chave-falsa-teste', OPENCLAW_GATEWAY_TOKEN: 'token-falso' }]) {
    const texto = JSON.stringify(criarVoz({ env }).estado());
    assert.ok(!texto.includes('chave-falsa-teste') && !texto.includes('token-falso'));
  }
});

test('URL_GATEWAY aponta para a porta do gateway do motor', () => {
  assert.equal(URL_GATEWAY, 'ws://127.0.0.1:18789');
});

test('chaveDaConversa: só a conversa vira minúscula, a pessoa fica como veio', () => {
  assert.equal(chaveDaConversa('ana', 'ABC-DEF'), 'agent:ana:explicit:abc-def');
  assert.equal(chaveDaConversa('Ana', 'abc'), 'agent:Ana:explicit:abc');
});

test('iniciar: devolve inicio com a hora do servidor', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const v = voz(gw, { agora: () => 1_700_000_000_000 });
  const r = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  assert.equal(r.inicio, 1_700_000_000_000);
  await v.encerrarTodas();
});

test('fixa: sem iniciar, criarVoz nunca conecta nem pede o panorama', async () => {
  let conexoes = 0, panoramas = 0;
  const v = criarVoz({ env: ENV, conectar: async () => { conexoes++; return gatewayFalso(); }, panorama: () => { panoramas++; return []; } });
  v.estado(); v.limites(); await v.encerrarTodas();
  assert.equal(conexoes, 0);
  assert.equal(panoramas, 0);
});

test('iniciar: gateway fora do ar ou que recusa a sessão vira aviso sem detalhe técnico', async () => {
  const fora = criarVoz({ env: ENV, conectar: async () => { throw new Error('ECONNREFUSED 127.0.0.1:18789'); } });
  await assert.rejects(fora.iniciar({ pessoa: 'ana', conversa: randomUUID() }), (e) => e.status === 503 && !/ECONN|18789/.test(e.message));
  const gw = gatewayFalso({ 'talk.client.create': Object.assign(new Error('Talk provider not configured'), { codigo: 'UNAVAILABLE' }) });
  await assert.rejects(voz(gw).iniciar({ pessoa: 'ana', conversa: randomUUID() }), (e) => e.status === 503 && !/provider|Talk/.test(e.message));
  assert.equal(gw.aberto, false);
});

test('iniciar: catálogo aquecendo (retryable) tenta de novo', async () => {
  let vezes = 0;
  const gw = gatewayFalso({ 'talk.client.create': () => { if (++vezes < 3) throw Object.assign(new Error('warming'), { tentarDeNovo: true, detalhes: { retryAfterMs: 1 } }); return SESSAO; } });
  const v = voz(gw, { agendar: (f) => setTimeout(f, 0) });
  await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  assert.equal(vezes, 3);
  await v.encerrarTodas();
});

test('iniciar: o navegador desiste e o servidor para de tentar e fecha o gateway', async () => {
  let tentativas = 0;
  const gw = gatewayFalso({ 'talk.client.create': () => { tentativas++; throw Object.assign(new Error('warming'), { tentarDeNovo: true, detalhes: { retryAfterMs: 1 } }); } });
  const parar = new AbortController();
  const v = criarVoz({ env: ENV, conectar: async () => gw, agendar: (f) => { parar.abort(); setTimeout(f, 0); } });
  await assert.rejects(v.iniciar({ pessoa: 'ana', conversa: randomUUID(), sinal: parar.signal }), (e) => e?.name === 'AbortError');
  assert.equal(tentativas, 1);
  assert.equal(gw.aberto, false);
});

test('iniciar: o endereço do Google é validado e a query nunca chega ao navegador', async () => {
  const comChave = { ...SESSAO, websocketUrl: `${SESSAO.websocketUrl}?key=segredo` };
  const r = await voz(gatewayFalso({ 'talk.client.create': comChave })).iniciar({ pessoa: 'ana', conversa: randomUUID() });
  assert.equal(r.sessao.websocketUrl, SESSAO.websocketUrl);
  assert.ok(!JSON.stringify(r).includes('segredo'));
  for (const websocketUrl of ['https://generativelanguage.googleapis.com/ws/x', 'wss://evil.test/ws', 'wss://user:pass@generativelanguage.googleapis.com/ws/x', 'nao-e-url']) {
    const gw = gatewayFalso({ 'talk.client.create': { ...SESSAO, websocketUrl } });
    await assert.rejects(voz(gw).iniciar({ pessoa: 'ana', conversa: randomUUID() }), { status: 503 }, websocketUrl);
    assert.equal(gw.aberto, false, websocketUrl);
  }
});

test('esperador: eventos de chat sem dono não entram para sempre; o mais antigo é evictado e o mais novo resolve', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO, 'talk.client.toolCall': (p) => ({ runId: p.callId, agentId: 'ana', agentSessionKey: 'k' }) });
  const v = voz(gw);
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  for (let i = 0; i < 60; i++) gw.emitir(chat(`solto-${i}`, 'final', { text: `t${i}` }));
  // O mais antigo saiu do cap (50): sem evento novo, a consulta não resolve e segue preparando.
  const parar = new AbortController();
  const velho = v.ferramenta({ pessoa: 'ana', chamada, id: 'solto-0', nome: 'openclaw_agent_consult', args: {}, sinal: parar.signal });
  await new Promise((ok) => setTimeout(ok, 5));
  parar.abort();
  assert.deepEqual(await velho, { resultado: AINDA_PREPARANDO, depois: true });
  // O mais novo ficou guardado e resolve a consulta na hora.
  assert.deepEqual(await v.ferramenta({ pessoa: 'ana', chamada, id: 'solto-59', nome: 'openclaw_agent_consult', args: {} }), { resultado: 't59' });
  await v.encerrarTodas();
});

test('iniciar: sessão de outro tipo (webrtc, sem token) é recusada e fechada', async () => {
  const gw = gatewayFalso({ 'talk.client.create': { voiceSessionId: 'vs-9', provider: 'openai', transport: 'webrtc', clientSecret: 'x' } });
  await assert.rejects(voz(gw).iniciar({ pessoa: 'ana', conversa: randomUUID() }), { status: 503 });
  assert.equal(gw.chamou('talk.client.close').length, 1);
  assert.equal(gw.aberto, false);
});

test('ferramenta: a consulta roda o agente na sessão da conversa e devolve o texto do evento chat', async () => {
  const conversa = randomUUID();
  const gw = gatewayFalso({ 'talk.client.create': SESSAO, 'talk.client.toolCall': () => ({ runId: 'run-1', agentId: 'ana', agentSessionKey: 'agent:ana:explicit:x' }) });
  const v = voz(gw);
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa });
  const andamento = v.ferramenta({ pessoa: 'ana', chamada, id: 'call-1', nome: 'openclaw_agent_consult', args: { question: 'quantas horas?' } });
  await new Promise((ok) => setTimeout(ok, 5));
  gw.emitir(chat('outra-run', 'final', { text: 'não é esta' }));
  gw.emitir(chat('run-1', 'delta', { text: 'parcial' }));
  gw.emitir(chat('run-1', 'final', { content: [{ type: 'text', text: 'Foram 12 horas.' }] }));
  assert.deepEqual(await andamento, { resultado: 'Foram 12 horas.' });
  assert.deepEqual(gw.chamou('talk.client.toolCall')[0][1], { sessionKey: `agent:ana:explicit:${conversa}`, voiceSessionId: 'vs-1', callId: 'call-1', name: 'openclaw_agent_consult', args: { question: 'quantas horas?' } });
  await v.encerrarTodas();
});

test('ferramenta: resposta que chega antes de alguém esperar não se perde', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  gw.pedidos.push = gw.pedidos.push.bind(gw.pedidos);
  const v = voz(gw);
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  gw.pedir = async (m, p) => { gw.pedidos.push([m, p]); if (m === 'talk.client.toolCall') { gw.emitir(chat('run-2', 'final', { text: 'Rápida.' })); return { runId: 'run-2', agentId: 'ana', agentSessionKey: 'k' }; } return {}; };
  assert.deepEqual(await v.ferramenta({ pessoa: 'ana', chamada, id: 'c2', nome: 'openclaw_agent_consult', args: '{"question":"oi"}' }), { resultado: 'Rápida.' });
  await v.encerrarTodas();
});

test('ferramenta: falha do agente vira frase simples', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO, 'talk.client.toolCall': (p) => ({ runId: `run-${p.callId}`, agentId: 'ana', agentSessionKey: 'chave-do-agente' }) });
  const v = voz(gw);
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  const erroDoAgente = v.ferramenta({ pessoa: 'ana', chamada, id: 'a', nome: 'openclaw_agent_consult', args: {} });
  await new Promise((ok) => setTimeout(ok, 5));
  gw.emitir(chat('run-a', 'error', undefined, 'provider caiu: 503'));
  assert.deepEqual(await erroDoAgente, { erro: 'Não consegui consultar o agente agora.' });
  await v.encerrarTodas();
});

test('ferramenta: interromper não para o agente; a resposta vai escrita para a conversa', async () => {
  const conversa = randomUUID();
  const entregues = [];
  const gw = gatewayFalso({ 'talk.client.create': SESSAO, 'talk.client.toolCall': (p) => ({ runId: `run-${p.callId}`, agentId: 'ana', agentSessionKey: 'chave-do-agente' }) });
  const v = voz(gw);
  v.aoEntregar((x) => { entregues.push(x); });
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa });
  const parar = new AbortController();
  const cortada = v.ferramenta({ pessoa: 'ana', chamada, id: 'b', nome: 'openclaw_agent_consult', args: {}, sinal: parar.signal });
  await new Promise((ok) => setTimeout(ok, 5));
  parar.abort();
  assert.deepEqual(await cortada, { resultado: AINDA_PREPARANDO, depois: true });
  assert.equal(gw.chamou('chat.abort').length, 0);
  gw.emitir(chat('run-b', 'final', { text: 'Relatório pronto.' }));
  await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual(entregues, [{ pessoa: 'ana', conversa, texto: 'Relatório pronto.' }]);
  await v.encerrarTodas();
});

test('ferramenta: desligar no meio não para o agente; o gateway só fecha depois da resposta', async () => {
  const conversa = randomUUID();
  const entregues = [];
  const gw = gatewayFalso({ 'talk.client.create': SESSAO, 'talk.client.toolCall': () => ({ runId: 'run-p', agentId: 'ana', agentSessionKey: 'k' }) });
  const v = voz(gw);
  v.aoEntregar((x) => { entregues.push(x); });
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa });
  const andamento = v.ferramenta({ pessoa: 'ana', chamada, id: 'p', nome: 'openclaw_agent_consult', args: { question: 'prepara a proposta' } });
  await new Promise((ok) => setTimeout(ok, 5));
  await v.encerrar({ pessoa: 'ana', chamada });
  assert.deepEqual(await andamento, { resultado: AINDA_PREPARANDO, depois: true });
  assert.equal(v.ativas(), 0);
  assert.equal(gw.chamou('chat.abort').length, 0);
  assert.equal(gw.aberto, true);
  gw.emitir(chat('run-p', 'final', { text: 'Proposta pronta.' }));
  await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual(entregues, [{ pessoa: 'ana', conversa, texto: 'Proposta pronta.' }]);
  assert.equal(gw.aberto, false);
});

test('ferramenta: consulta longa; a voz avisa que segue preparando e a falha depois também chega escrita', async () => {
  const conversa = randomUUID();
  const entregues = [];
  const agendados = [];
  const gw = gatewayFalso({ 'talk.client.create': SESSAO, 'talk.client.toolCall': () => ({ runId: 'run-l', agentId: 'ana', agentSessionKey: 'k' }) });
  const v = voz(gw, { agendar: (f, ms) => { agendados.push([f, ms]); return agendados.length; }, desagendar: () => {} });
  v.aoEntregar((x) => { entregues.push(x); });
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa });
  const andamento = v.ferramenta({ pessoa: 'ana', chamada, id: 'l', nome: 'openclaw_agent_consult', args: {} });
  await new Promise((ok) => setTimeout(ok, 5));
  const [demorou] = agendados.find(([, ms]) => ms === ESPERA_DA_VOZ_MS);
  demorou();
  assert.deepEqual(await andamento, { resultado: AINDA_PREPARANDO, depois: true });
  gw.emitir(chat('run-l', 'error', undefined, 'provider caiu'));
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(entregues.length, 1);
  assert.equal(entregues[0].erro, true);
  assert.match(entregues[0].texto, /não consegui terminar/i);
  await v.encerrarTodas();
});

test('ferramenta: cancelar de propósito (pedido à voz) não manda nada para a conversa', async () => {
  const entregues = [];
  const gw = gatewayFalso({ 'talk.client.create': SESSAO, 'talk.client.toolCall': () => ({ runId: 'run-c', agentId: 'ana', agentSessionKey: 'k' }) });
  const v = voz(gw);
  v.aoEntregar((x) => { entregues.push(x); });
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  const parar = new AbortController();
  const andamento = v.ferramenta({ pessoa: 'ana', chamada, id: 'c', nome: 'openclaw_agent_consult', args: {}, sinal: parar.signal });
  await new Promise((ok) => setTimeout(ok, 5));
  parar.abort();
  await andamento;
  gw.emitir(chat('run-c', 'aborted'));
  await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual(entregues, []);
  await v.encerrarTodas();
});

test('ferramenta: tool desconhecida e id inválido não chegam ao gateway', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const v = voz(gw);
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  const r = await v.ferramenta({ pessoa: 'ana', chamada, id: 'x', nome: 'exec', args: {} });
  assert.ok(r.erro);
  await assert.rejects(v.ferramenta({ pessoa: 'ana', chamada, id: '../x', nome: 'openclaw_agent_consult', args: {} }), { status: 400 });
  assert.equal(gw.chamou('talk.client.toolCall').length, 0);
  await v.encerrarTodas();
});

test('fala: vai para a sessão do agente uma vez só por entryId e valida o que chega', async () => {
  const conversa = randomUUID();
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const v = voz(gw, { agora: () => 1234 });
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa });
  const a = await v.fala({ pessoa: 'ana', chamada, entryId: 'u1', role: 'user', texto: ' Oi, tudo bem? ' });
  assert.deepEqual(a, { repetida: false, conversa });
  assert.deepEqual(gw.chamou('talk.client.transcript')[0][1], { sessionKey: `agent:ana:explicit:${conversa}`, voiceSessionId: 'vs-1', entryId: 'u1', role: 'user', text: 'Oi, tudo bem?', timestamp: 1234 });
  assert.equal((await v.fala({ pessoa: 'ana', chamada, entryId: 'u1', role: 'user', texto: 'Oi, tudo bem?' })).repetida, true);
  assert.equal(gw.chamou('talk.client.transcript').length, 1);
  for (const ruim of [{ entryId: 'e', role: 'system', texto: 'x' }, { entryId: 'e', role: 'user', texto: '   ' }, { entryId: 'e e', role: 'user', texto: 'x' }, { entryId: 'e', role: 'user', texto: 'x'.repeat(9000) }]) {
    await assert.rejects(v.fala({ pessoa: 'ana', chamada, ...ruim }), { status: 400 });
  }
  await v.encerrarTodas();
});

test('encerrar fecha a sessão no gateway e a chamada deixa de existir; outra pessoa não a usa', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const v = voz(gw);
  const { chamada } = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  await assert.rejects(v.encerrar({ pessoa: 'bia', chamada }), { status: 404 });
  await assert.rejects(v.fala({ pessoa: 'bia', chamada, entryId: 'e', role: 'user', texto: 'x' }), { status: 404 });
  assert.deepEqual(await v.encerrar({ pessoa: 'ana', chamada }), { encerrada: true });
  assert.equal(gw.chamou('talk.client.close')[0][1].voiceSessionId, 'vs-1');
  assert.equal(gw.aberto, false);
  assert.equal(v.ativas(), 0);
  await assert.rejects(v.encerrar({ pessoa: 'ana', chamada }), { status: 404 });
});

test('abrir uma segunda chamada da mesma pessoa encerra a primeira', async () => {
  const gws = [gatewayFalso({ 'talk.client.create': SESSAO }), gatewayFalso({ 'talk.client.create': SESSAO })];
  let i = 0;
  const v = criarVoz({ env: ENV, conectar: async () => gws[i++] });
  const a = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  assert.equal(gws[0].aberto, false);
  assert.equal(v.ativas(), 1);
  await assert.rejects(v.encerrar({ pessoa: 'ana', chamada: a.chamada }), { status: 404 });
  await v.encerrarTodas();
});

test('teto: o servidor derruba a chamada sozinho depois do limite de minutos (mais uma folga)', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const agendados = [];
  const v = voz(gw, { agendar: (f, ms) => { agendados.push([f, ms]); return agendados.length; }, desagendar: () => {} });
  await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  const [disparar, ms] = agendados.at(-1);
  assert.ok(ms > MINUTOS_POR_CHAMADA * 60_000 && ms <= (MINUTOS_POR_CHAMADA + 2) * 60_000);
  disparar();
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(v.ativas(), 0);
  assert.equal(gw.aberto, false);
});

test('gateway que cai no meio encerra a chamada', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const v = voz(gw);
  await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  gw.fechar();
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(v.ativas(), 0);
});

// --- abrirGateway com um WebSocket falso ---
function SocketFalso() {
  const alvo = new EventTarget();
  const s = { enviados: [], fechado: false, url: null, addEventListener: (...a) => alvo.addEventListener(...a), send(d) { s.enviados.push(JSON.parse(d)); }, close() { s.fechado = true; alvo.dispatchEvent(new Event('close')); }, receber(obj) { alvo.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(obj) })); } };
  return s;
}

test('abrirGateway: responde ao desafio com connect (backend, token) e depois pede e recebe eventos', async () => {
  const s = SocketFalso();
  const aberto = abrirGateway({ token: 'tk', Socket: function (url) { s.url = url; return s; } });
  s.receber({ type: 'event', event: 'connect.challenge', payload: { nonce: 'n', ts: 1 } });
  const connect = s.enviados[0];
  assert.equal(s.url, 'ws://127.0.0.1:18789');
  assert.equal(connect.method, 'connect');
  assert.equal(connect.params.client.id, 'gateway-client');
  assert.equal(connect.params.client.mode, 'backend');
  assert.equal(connect.params.auth.token, 'tk');
  assert.equal(connect.params.minProtocol, 4);
  s.receber({ type: 'res', id: connect.id, ok: true, payload: { type: 'hello-ok' } });
  const gw = await aberto;
  const eventos = [];
  gw.ouvir((e) => eventos.push(e.event));
  const p = gw.pedir('talk.catalog', {});
  s.receber({ type: 'event', event: 'chat', payload: {} });
  s.receber({ type: 'res', id: s.enviados[1].id, ok: true, payload: { ok: 1 } });
  assert.deepEqual(await p, { ok: 1 });
  assert.deepEqual(eventos, ['chat']);
  const q = gw.pedir('talk.client.create', {});
  s.receber({ type: 'res', id: s.enviados[2].id, ok: false, error: { code: 'UNAVAILABLE', message: 'aquecendo', retryable: true, details: { retryAfterMs: 250 } } });
  await assert.rejects(q, (e) => e.codigo === 'UNAVAILABLE' && e.tentarDeNovo === true && e.detalhes.retryAfterMs === 250);
});

test('abrirGateway: token recusado rejeita; fechar rejeita os pedidos pendentes', async () => {
  const s = SocketFalso();
  const aberto = abrirGateway({ token: 'ruim', Socket: function () { return s; } });
  s.receber({ type: 'event', event: 'connect.challenge', payload: {} });
  s.receber({ type: 'res', id: s.enviados[0].id, ok: false, error: { code: 'UNAUTHORIZED', message: 'token' } });
  await assert.rejects(aberto, /token/);
  assert.equal(s.fechado, true);

  const s2 = SocketFalso();
  const ok = abrirGateway({ token: 'tk', Socket: function () { return s2; } });
  s2.receber({ type: 'event', event: 'connect.challenge', payload: {} });
  s2.receber({ type: 'res', id: s2.enviados[0].id, ok: true, payload: {} });
  const gw = await ok;
  const pendente = gw.pedir('x', {});
  gw.fechar();
  await assert.rejects(pendente);
  assert.equal(gw.aberto, false);
  await assert.rejects(abrirGateway({ token: '', Socket: function () { return SocketFalso(); } }), /OPENCLAW_GATEWAY_TOKEN/);
});

// --- o jeito da voz (peça 9, Task 7b) ---
import { MODOS, VOZES, AJUSTES_PADRAO, normalizarVoz, validarVoz, jeitoDaVoz, paramsDaVoz } from './voz.mjs';

test('jeitoDaVoz: cada modo tem o seu texto, e o nome entra só quando existe', () => {
  assert.deepEqual(Object.keys(MODOS), ['debochado', 'direto', 'parceiro', 'formal']);
  const textos = new Set();
  for (const modo of Object.keys(MODOS)) {
    const j = jeitoDaVoz({ ...AJUSTES_PADRAO, modo, nome: 'Jarvis' });
    assert.ok(j.startsWith('JEITO DA CONVERSA'), modo);
    assert.ok(j.includes('Jarvis'), modo);
    assert.ok(j.includes(MODOS[modo].texto), modo);
    textos.add(j);
  }
  assert.equal(textos.size, 4);
  assert.ok(jeitoDaVoz({ ...AJUSTES_PADRAO, modo: 'debochado' }).includes('ironia leve'));
  const sem = jeitoDaVoz({ ...AJUSTES_PADRAO, nome: '' });
  assert.ok(!/seu nome/i.test(sem));
  assert.ok(/seu nome é Jarvis/i.test(jeitoDaVoz({ ...AJUSTES_PADRAO, nome: 'Jarvis' })));
});

test('jeitoDaVoz: o tamanho das respostas entra no bloco e sem configuração vale o padrão neutro', () => {
  assert.notEqual(jeitoDaVoz({ ...AJUSTES_PADRAO, respostas: 'curtas' }), jeitoDaVoz({ ...AJUSTES_PADRAO, respostas: 'normais' }));
  assert.equal(jeitoDaVoz(undefined), jeitoDaVoz(AJUSTES_PADRAO));
  assert.equal(jeitoDaVoz(null), jeitoDaVoz(AJUSTES_PADRAO));
  assert.equal(AJUSTES_PADRAO.nome, '');
  assert.equal(AJUSTES_PADRAO.voz, 'Charon');
});

test('normalizarVoz: valor ruim cai no padrão daquele campo e os outros ficam', () => {
  const n = normalizarVoz({ nome: 'Jarvis', modo: 'sarcastico', voz: 'Puck', paciencia: 'paciente', sensibilidade: 'x', respostas: 3, camadas: { agenda: false, email: 'sim', projetos: true } });
  assert.deepEqual(n, { nome: 'Jarvis', modo: AJUSTES_PADRAO.modo, voz: 'Puck', paciencia: 'paciente', sensibilidade: 'normal', respostas: 'curtas', camadas: { agenda: false, email: true, projetos: true } });
  for (const ruim of [null, 5, 'x', [], undefined]) assert.deepEqual(normalizarVoz(ruim), AJUSTES_PADRAO);
  for (const nome of ['Ja<rvis', 'a'.repeat(31), '123', '---', 'Jar\nvis', 7]) assert.equal(normalizarVoz({ nome }).nome, '', String(nome));
  assert.equal(normalizarVoz({ nome: '  Ana-Lúcia Évora ' }).nome, 'Ana-Lúcia Évora');
});

test('validarVoz: lista fechada, nome limpo, nada de chave a mais', () => {
  const ok = { nome: ' Jarvis ', modo: 'parceiro', voz: 'Kore', paciencia: 'rapida', sensibilidade: 'alta', respostas: 'normais', camadas: { agenda: true, email: false, projetos: true } };
  assert.deepEqual(validarVoz(ok), { ...ok, nome: 'Jarvis' });
  assert.equal(validarVoz({ ...ok, nome: '' }).nome, '');
  const { nome, ...semNome } = ok;
  assert.equal(validarVoz(semNome).nome, '');
  const ruins = [{ modo: 'x' }, { voz: 'Zeca' }, { paciencia: 'lenta' }, { sensibilidade: 'm' }, { respostas: 'longas' }, { nome: 'a'.repeat(31) }, { nome: 'Jar<vis>' }, { nome: 'Jarvis1' }, { nome: 5 }, { camadas: { agenda: true, email: 'x', projetos: true } }, { camadas: { agenda: true, email: true } }, { camadas: { agenda: true, email: true, projetos: true, pessoa: false } }, { camadas: null }, { extra: 1 }];
  for (const r of ruins) assert.throws(() => validarVoz({ ...ok, ...r }), { status: 400 }, JSON.stringify(r));
  assert.throws(() => validarVoz(null), { status: 400 });
});

test('paramsDaVoz: voz, silêncio e sensibilidade pelos mapas fixos', () => {
  assert.deepEqual(paramsDaVoz({ ...AJUSTES_PADRAO, paciencia: 'rapida', sensibilidade: 'baixa', voz: 'Orus' }), { voice: 'Orus', silenceDurationMs: 500, vadThreshold: 0.7 });
  assert.deepEqual(paramsDaVoz({ ...AJUSTES_PADRAO, paciencia: 'normal', sensibilidade: 'normal' }), { voice: 'Charon', silenceDurationMs: 800, vadThreshold: 0.5 });
  assert.deepEqual(paramsDaVoz({ ...AJUSTES_PADRAO, paciencia: 'paciente', sensibilidade: 'alta' }), { voice: 'Charon', silenceDurationMs: 1400, vadThreshold: 0.3 });
  assert.deepEqual(VOZES, ['Charon', 'Puck', 'Kore', 'Fenrir', 'Aoede', 'Orus']);
});

test('iniciar sem a chave voz: o talk.client.create é o de hoje e o jeito é o neutro', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const v = voz(gw, { ajustes: () => null });
  const conversa = randomUUID();
  const r = await v.iniciar({ pessoa: 'ana', conversa });
  assert.deepEqual(gw.chamou('talk.client.create')[0][1], { sessionKey: `agent:ana:explicit:${conversa}`, capabilities: ['voice-transcript'] });
  assert.equal(r.jeito, jeitoDaVoz(AJUSTES_PADRAO));
  assert.ok(!('nome' in r));
  await v.encerrarTodas();
});

test('iniciar com ajustes: voice, silenceDurationMs e vadThreshold vão ao gateway, e o nome e o jeito voltam', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const cfg = { ...AJUSTES_PADRAO, nome: 'Jarvis', modo: 'debochado', voz: 'Puck', paciencia: 'paciente', sensibilidade: 'baixa' };
  const v = voz(gw, { ajustes: () => cfg });
  const conversa = randomUUID();
  const r = await v.iniciar({ pessoa: 'ana', conversa });
  assert.deepEqual(gw.chamou('talk.client.create')[0][1], { sessionKey: `agent:ana:explicit:${conversa}`, capabilities: ['voice-transcript'], voice: 'Puck', silenceDurationMs: 1400, vadThreshold: 0.7 });
  assert.equal(r.nome, 'Jarvis');
  assert.equal(r.jeito, jeitoDaVoz(cfg));
  await v.encerrarTodas();
});

test('iniciar pula as camadas desligadas e passa a lista ao panorama; pessoa sempre vai', async () => {
  const gw = gatewayFalso({ 'talk.client.create': SESSAO });
  const todas = ['pessoa', 'projetos', 'agenda', 'email'].map((id) => ({ id, promessa: Promise.resolve({ fonte: id, texto: id }) }));
  let recebido;
  const v = voz(gw, { ajustes: () => ({ ...AJUSTES_PADRAO, camadas: { agenda: false, email: false, projetos: true } }), panorama: (p) => { recebido = p; return todas; } });
  const r = await v.iniciar({ pessoa: 'ana', conversa: randomUUID() });
  assert.deepEqual(r.camadas, ['pessoa', 'projetos']);
  assert.deepEqual(recebido.camadas, { agenda: false, email: false, projetos: true });
  await v.encerrarTodas();
  const gw2 = gatewayFalso({ 'talk.client.create': SESSAO });
  const v2 = voz(gw2, { panorama: () => todas });
  assert.deepEqual((await v2.iniciar({ pessoa: 'ana', conversa: randomUUID() })).camadas, ['pessoa', 'projetos', 'agenda', 'email']);
  await v2.encerrarTodas();
});

test('urlDoGateway segue BRAIN_GATEWAY_PORTA', () => {
  assert.equal(urlDoGateway({ BRAIN_GATEWAY_PORTA: '18801' }), 'ws://127.0.0.1:18801');
  assert.equal(urlDoGateway({}), URL_GATEWAY);
});
