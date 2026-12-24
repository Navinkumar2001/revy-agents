// A tela de voz e o botão Falar no navegador (peça 9, Task 7): desligado, ligado sem chave, chamada, aprovação, fechar, colaborador,
// 1440 e 390 px, movimento reduzido. Servidor real com `voz` falsa; o Google é falso por routeWebSocket e o microfone é o do Chrome
// (--use-fake-device-for-media-stream). Nada aqui chama a rede de verdade.
// Fotos: VOZ_FOTOS=<pasta> grava as imagens dos estados (1440 e 390).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { erro } from '../../ops/comum/util.mjs';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { fraseDaFalta, criarEntregaDeContexto, quadroDoErroDeIniciar, quadroDoErroDeMicrofone, maxDaLegenda, restanteTexto, MOTIVOS_DA_VOZ } from '../publico/voz-tela.js';

const CHROME = encontrarChrome();
const FOTOS = process.env.VOZ_FOTOS;
const T = Date.parse('2026-11-11T15:00:00Z'); // a hora do servidor de teste
const GOOGLE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
// A linha que o dono lê; o técnico (variável, .env, gateway) vai no "Detalhes" fechado, para quem instalou.
const NAO_PRONTA = 'A voz ainda não está pronta. Avise quem instalou o Revy Agents.';
const FALTA_CHAVE = 'Falta a chave do Gemini (GEMINI_API_KEY) no .env do servidor. Depois de colocar, reinicie o gateway e o painel.';
const ID_PEDIDO = 'a1b2c3d4e5f60718';
const TITULO = 'Responder o e-mail “Cronograma do Projeto Alfa”';

test('a frase do que falta, o mapa dos erros e as contas pequenas da tela', () => {
  const f = fraseDaFalta(['GEMINI_API_KEY']);
  assert.equal(f.status, 'Falta configurar a voz');
  assert.equal(f.texto, NAO_PRONTA);
  assert.equal(f.partes.map((p) => (typeof p === 'string' ? p : p.codigo)).join(''), FALTA_CHAVE);
  assert.deepEqual(f.partes.filter((p) => typeof p !== 'string'), [{ codigo: 'GEMINI_API_KEY' }]);
  // sem a lista, a frase fala da chave (o caso comum); o token do gateway entra quando é ele que falta
  assert.equal(fraseDaFalta([]).status, 'Falta configurar a voz');
  const token = fraseDaFalta(['OPENCLAW_GATEWAY_TOKEN']);
  assert.equal(token.status, 'Falta configurar a voz');
  assert.ok(token.partes.some((p) => p.codigo === 'OPENCLAW_GATEWAY_TOKEN'));
  const duas = fraseDaFalta(['GEMINI_API_KEY', 'OPENCLAW_GATEWAY_TOKEN']);
  assert.ok(duas.partes.filter((p) => typeof p !== 'string').length === 2);
  // o 503 de "o gateway recusou a sessão" vira a frase do gateway; as outras mensagens passam sem pilha
  assert.deepEqual(quadroDoErroDeIniciar('A conversa por voz não está disponível agora. Tente de novo em instantes.'), { estado: 'nao-pronta', sinal: 'reiniciar', status: 'Falta reiniciar o agente', texto: NAO_PRONTA, partes: ['O gateway ainda não carregou a voz. Reinicie o gateway.'] });
  assert.equal(quadroDoErroDeIniciar('O agente está iniciando. Tente de novo em um minuto.').texto, 'O agente está iniciando. Tente de novo em um minuto.');
  assert.equal(quadroDoErroDeIniciar('x'.repeat(500)).texto, 'Tente de novo em instantes.');
  // status e texto aparecem um sobre o outro: o status não repete o começo do texto
  const desligada = quadroDoErroDeIniciar('A conversa por voz não está ligada neste painel.');
  assert.equal(desligada.status, 'Falta ligar a voz');
  for (const q of [desligada, quadroDoErroDeIniciar('A conversa por voz não está disponível agora.'), fraseDaFalta([])]) assert.ok(!q.texto.startsWith(q.status), `"${q.status}" repete o texto`);
  assert.equal(quadroDoErroDeMicrofone({ name: 'NotAllowedError' }).status, 'O microfone está bloqueado');
  assert.equal(quadroDoErroDeMicrofone({ name: 'NotFoundError' }).status, 'Não achei um microfone');
  assert.equal(quadroDoErroDeMicrofone(new Error('qualquer')).status, 'Não consegui abrir o microfone');
  assert.equal(maxDaLegenda(true), 70); assert.equal(maxDaLegenda(false), 140);
  assert.equal(restanteTexto(45_000), '0:45'); assert.equal(restanteTexto(44_100), '0:45'); assert.equal(restanteTexto(0), '0:00');
  assert.deepEqual(Object.keys(MOTIVOS_DA_VOZ), ['teto', 'silencio', 'queda']);
});

test('contexto pré-carregado: a camada que chega antes da sessão espera na fila e sai na ordem de chegada quando ela abre', () => {
  const saiu = [];
  const e = criarEntregaDeContexto({ enviar: (m) => saiu.push(m) });
  e.chegou('rapida'); e.chegou(null); e.chegou('lenta');
  assert.deepEqual(saiu, []); assert.equal(e.esperando, 2);
  e.abrir();
  assert.deepEqual(saiu, ['rapida', 'lenta']);
  e.chegou('tardia'); // com a sessão aberta sai na hora
  assert.deepEqual(saiu, ['rapida', 'lenta', 'tardia']); assert.equal(e.esperando, 0);
});

// --- ambiente ---
async function esperar(condicao, ms = 8000) {
  const fim = Date.now() + ms;
  for (;;) {
    if (await condicao()) return;
    if (Date.now() > fim) throw new Error('a condição não veio a tempo');
    await new Promise((r) => setTimeout(r, 50));
  }
}

// `voz` falsa: o servidor real chama estas funções nas rotas /api/agente/voz/*.
function vozFalsa({ pronta = true, falta = [], minutos = 10, silencio = 600, falhaIniciar = null, camadas = [], demoraFerramenta = null, demoraIniciar = false, jeito, nome } = {}) {
  const f = { chamadas: [], liberar: null };
  Object.assign(f, {
    aoEntregar() {}, encerrarTodas: async () => {},
    estado: () => ({ pronta, falta }),
    limites: () => ({ minutos, silencioSegundos: silencio }),
    async iniciar() {
      f.chamadas.push('iniciar');
      if (falhaIniciar) throw falhaIniciar;
      if (demoraIniciar) await new Promise(() => {});
      return { chamada: 'chamada-de-teste-1', sessao: { clientSecret: 'chave-falsa-teste', websocketUrl: GOOGLE, protocol: 'google-live-bidi', audio: {}, initialMessage: { setup: { model: 'modelo-falso' } }, model: 'modelo-falso' }, limites: { minutos, silencioSegundos: silencio }, camadas, ...(jeito && { jeito }), ...(nome && { nome }) };
    },
    async contexto() { f.chamadas.push('contexto'); return { fonte: 'Agenda', texto: 'Amanhã às 9h: revisão do cronograma.' }; },
    async ferramenta(p) { f.chamadas.push('ferramenta'); f.ultimaFerramenta = p; if (demoraFerramenta) await new Promise((ok) => { f.liberar = ok; }); return { resultado: 'Amanhã às 9h tem a revisão do cronograma.' }; },
    async fala(p) { f.chamadas.push('fala'); return { repetida: false, conversa: 'x' }; },
    async encerrar() { f.chamadas.push('encerrar'); return { encerrada: true }; },
  });
  return f;
}

// t.after roda na ordem do registro, e aqui a limpeza precisa ser ao contrário: página, servidor e só então a pasta.
// Com a pasta apagada antes, a página ia para /entrar e o servidor não fechava mais.
const limpezas = new WeakMap();
function aoFim(t, limpar) {
  if (!limpezas.has(t)) { const pilha = []; limpezas.set(t, pilha); t.after(async () => { while (pilha.length) await pilha.pop()(); }); }
  limpezas.get(t).push(limpar);
}

async function subir(t, { modulos = { voz: true }, voz, agente, env = {} }) {
  const raiz = await mkdtemp(join(tmpdir(), 'voz-layout-')); aoFim(t, () => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  const conversas = { donaDe: async () => null, registrar: async () => ({}), listar: async () => [] };
  const push = { avisar: async () => ({}), chavePublica: () => 'k' };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, conversas, push, voz, env, ...(agente && { agente }) });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); aoFim(t, () => { s.closeAllConnections(); return new Promise((ok) => s.close(ok)); });
  // a bia só vira colaboradora depois de entrar (o login dela exige ser dona na hora de gravar a senha)
  return { url: `http://127.0.0.1:${s.address().port}`, rebaixar: () => writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {} })) };
}

let navegadorUnico;
async function navegador(t) {
  navegadorUnico ??= await chromium.launch({ executablePath: CHROME, headless: true, args: ['--lang=pt-BR', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  return navegadorUnico;
}
test.after(async () => { await navegadorUnico?.close(); });

// Abre /conversa como `pessoa`. `relogio`: instala o relógio falso (true, ou a hora do navegador); `mic`: 'fake' | 'negado' | 'sem-worklet'.
async function abrir(t, { modulos = { voz: true }, pessoa = 'ana', voz = vozFalsa(), largura = 1440, altura = 900, reduzir = true, relogio = null, mic = 'fake', google = {}, pendentes = () => [], caminho = '/conversa', segurarWorklet = false, conversasDoBanco = null, agente = null, env = {} } = {}) {
  const { url, rebaixar } = await subir(t, { modulos, voz, agente, env });
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: pessoa, senha: `senha-da-${pessoa}-123` }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  if (pessoa === 'bia') await rebaixar();
  const ctx = await (await navegador(t)).newContext({ viewport: { width: largura, height: altura }, locale: 'pt-BR', reducedMotion: reduzir ? 'reduce' : 'no-preference' });
  aoFim(t, () => ctx.close());
  await ctx.addCookies([{ name: nome, value: valor, url }]);
  const p = await ctx.newPage();
  const estado = { pedidos: [], decididas: [], pendentesGets: 0, google: [], sockGoogle: [], fechados: [], conversa: null, lista: pendentes, falhaDecidir: null };
  await p.addInitScript(({ modo, segurar }) => {
    window.__gum = 0; window.__trilhas = [];
    const md = navigator.mediaDevices, orig = md?.getUserMedia?.bind(md);
    if (md) md.getUserMedia = async (c) => {
      window.__gum++;
      if (modo === 'negado') throw new DOMException('negado', 'NotAllowedError');
      const s = await orig(c); window.__trilhas.push(...s.getTracks()); return s;
    };
    if (modo === 'sem-worklet') delete window.AudioWorkletNode;
    // O worklet fica preso até o teste soltar: dá tempo de fechar a chamada no meio do preparo do áudio.
    if (segurar) {
      const orig = AudioWorklet.prototype.addModule;
      AudioWorklet.prototype.addModule = function (...a) { return new Promise((ok) => { window.__soltarWorklet = () => ok(orig.apply(this, a)); }); };
    }
  }, { modo: mic, segurar: segurarWorklet });
  p.on('request', (r) => { estado.pedidos.push(`${r.method()} ${new URL(r.url()).pathname}`); if (r.url().endsWith('/api/agente/voz/iniciar')) estado.conversa = r.postDataJSON().conversa; });
  // O sino do trilho também consulta esta rota (a cada 45 s): só a vigia da voz leva ?de=voz e entra na conta.
  await p.route('**/api/aprovacoes/pendentes*', (r) => { if (new URL(r.request().url()).searchParams.get('de') === 'voz') estado.pendentesGets++; r.fulfill({ json: { aprovacoes: estado.lista(estado.conversa) } }); });
  await p.route('**/api/aprovacoes/decidir', (r) => {
    const corpo = r.request().postDataJSON(); estado.decididas.push(corpo);
    if (estado.falhaDecidir) return r.fulfill({ status: 409, json: { erro: estado.falhaDecidir } });
    r.fulfill({ json: { aprovacao: { id: corpo.id, estado: corpo.decisao === 'aceitar' ? 'aceito' : 'recusado' } } });
  });
  if (conversasDoBanco) await p.route('**/api/conversas', (rota) => rota.fulfill({ json: { conversas: conversasDoBanco } }));
  // O Google falso: responde o setup e deixa o teste empurrar mensagens.
  await p.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    estado.sockGoogle.push(ws); estado.fechados.push(false);
    const i = estado.sockGoogle.length - 1;
    ws.onClose(() => { estado.fechados[i] = true; });
    ws.onMessage((m) => {
      const msg = JSON.parse(String(m));
      if (msg.realtimeInput) return;
      estado.google.push(msg);
      if (msg.setup && !google.semSetup) ws.send(JSON.stringify({ setupComplete: {} }));
    });
  });
  if (relogio) await p.clock.install({ time: relogio === true ? new Date() : new Date(relogio) });
  await p.goto(url + caminho);
  return { p, url, voz, estado, ctx, cookie: `${nome}=${valor}` };
}

const semRolagem = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const escondido = (p, sel) => p.locator(sel).evaluate((n) => getComputedStyle(n).display === 'none');
const dentroDaTela = (p, sel) => p.locator(sel).first().evaluate((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.left >= 0 && b.right <= innerWidth; });
const dado = (p) => p.locator('#voz-tela').getAttribute('data-estado');
const textos = (estado) => estado.google.map((m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text).filter(Boolean);
const trilhasFim = (p) => p.evaluate(() => window.__trilhas.length > 0 && window.__trilhas.every((t) => t.readyState === 'ended'));
const trilhasVivas = (p) => p.evaluate(() => window.__trilhas.length > 0 && window.__trilhas.some((t) => t.readyState === 'live'));
async function chamar(t, opcoes) {
  const r = await abrir(t, opcoes);
  await r.p.locator('#voz').click();
  await esperar(() => r.estado.google.some((m) => m.setup));
  await r.p.waitForFunction(() => document.querySelector('#voz-tela')?.dataset.estado === 'ouvindo');
  return r;
}
const pedidoDe = (conversa, extra = {}) => ({ id: ID_PEDIDO, sessao: conversa, titulo: TITULO, onde: 'Gmail, conta de teste', detalhes: [], criado: T + 5000, expira: T + 30 * 60_000, estado: 'pendente', decidido: null, rotina: false, caminho: null, ...extra });
const sem = { skip: !CHROME };

// --- desligado e colaborador ---
test('desligado: a Conversa não tem Falar, não pede nenhum voz* e não abre WebSocket', sem, async (t) => {
  const { p, estado } = await abrir(t, { modulos: {} });
  await p.locator('#pedido').waitFor();
  await p.locator('#workspace:not(.carregando)').waitFor();
  assert.equal(await p.locator('#voz').count(), 0);
  assert.equal(await p.locator('#voz-tela').count(), 0);
  assert.deepEqual(estado.pedidos.filter((x) => /\/voz[-.\/]/.test(x)), []);
  assert.equal(estado.sockGoogle.length, 0);
  assert.equal(await p.locator('link[href^="/voz.css?v="]').count(), 0);
});

test('colaborador (bia): sem Falar e nenhum voz* pedido, mesmo com o módulo ligado', sem, async (t) => {
  const { p, estado } = await abrir(t, { pessoa: 'bia' });
  await p.locator('#pedido').waitFor();
  await p.locator('#workspace:not(.carregando)').waitFor();
  assert.equal(await p.locator('#voz').count(), 0);
  assert.deepEqual(estado.pedidos.filter((x) => /\/voz[-.\/]/.test(x)), []);
});

// --- ligado ---
test('ligado, sem chave: Falar abre a tela "não pronta" com a frase da chave; nenhum iniciar, nenhum getUserMedia', sem, async (t) => {
  const { p, estado } = await abrir(t, { voz: vozFalsa({ pronta: false, falta: ['GEMINI_API_KEY'] }) });
  await p.locator('#voz').waitFor();
  await p.locator('#voz').click();
  assert.equal(await dado(p), 'nao-pronta');
  assert.equal(await p.locator('#voz-falta').textContent(), NAO_PRONTA);
  assert.equal(await p.locator('#voz-estado').textContent(), 'Falta configurar a voz');
  assert.equal(await p.locator('#voz-detalhes').evaluate((d) => d.open), false, 'Detalhes começa fechado');
  assert.equal(await p.locator('#voz-detalhes summary').textContent(), 'Detalhes');
  assert.equal(await p.locator('#voz-detalhes p').textContent(), FALTA_CHAVE);
  assert.equal(await p.locator('#voz-encerrar').textContent(), 'Fechar');
  assert.equal(await escondido(p, '#voz-orbe'), true);
  assert.equal(await p.evaluate(() => window.__gum), 0);
  assert.equal(estado.pedidos.filter((x) => x.endsWith('/voz/iniciar')).length, 0);
  assert.equal(estado.sockGoogle.length, 0);
  await p.keyboard.press('Escape');
  assert.equal(await escondido(p, '#voz-tela'), true);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'voz');
});

test('ligado, pronta: conecta, ouve, a ferramenta vai ao servidor e a resposta volta ao Google; Esc encerra e o foco volta ao Falar', sem, async (t) => {
  const { p, estado, voz } = await abrir(t, {});
  await p.locator('#voz').waitFor();
  assert.equal(await p.locator('link[href^="/voz.css?v="]').count(), 1);
  await p.locator('#voz').click();
  assert.equal(await p.locator('#voz-tela').getAttribute('data-estado'), 'conectando');
  await esperar(() => estado.google.some((m) => m.setup));
  await p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'ouvindo');
  assert.equal(await p.locator('#voz-estado').textContent(), 'Ouvindo');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'voz-encerrar');
  assert.equal(await p.evaluate(() => document.querySelector('main').inert), true);
  // fala da pessoa na legenda
  estado.sockGoogle[0].send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Tem alguma reunião amanhã cedo?' } } }));
  await p.waitForFunction(() => document.querySelector('#voz-legenda').textContent.includes('reunião'));
  // a consulta ao agente
  estado.sockGoogle[0].send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'chamada-1', name: 'openclaw_agent_consult', args: { question: 'agenda de amanhã' } }] } }));
  await esperar(() => voz.chamadas.includes('ferramenta'));
  await esperar(() => estado.google.some((m) => m.toolResponse));
  const resposta = estado.google.find((m) => m.toolResponse).toolResponse.functionResponses[0];
  assert.equal(resposta.id, 'chamada-1'); assert.equal(resposta.name, 'openclaw_agent_consult');
  assert.equal(resposta.response.resultado, 'Amanhã às 9h tem a revisão do cronograma.');
  assert.equal(voz.ultimaFerramenta.chamada, 'chamada-de-teste-1');
  await p.keyboard.press('Escape');
  await esperar(() => voz.chamadas.includes('encerrar'));
  assert.equal(await escondido(p, '#voz-tela'), true);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'voz');
  assert.equal(await p.evaluate(() => document.querySelector('main').inert), false);
});

test('a tela segue o estado: consultando o agente, falando, e a transcrição vai ao servidor', sem, async (t) => {
  const voz = vozFalsa({ demoraFerramenta: true });
  const { p, estado } = await chamar(t, { voz });
  const ws = () => estado.sockGoogle[0];
  ws().send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'c2', name: 'openclaw_agent_consult', args: {} }] } }));
  await p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'pensando');
  assert.equal(await p.locator('#voz-estado').textContent(), 'Consultando o agente…');
  voz.liberar();
  await p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'ouvindo');
  // áudio do assistente (silêncio de 0,1 s em PCM16 de 24 kHz): falando
  const pcm = Buffer.alloc(4800).toString('base64');
  ws().send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data: pcm, mimeType: 'audio/pcm;rate=24000' } }] }, outputTranscription: { text: 'Amanhã às 9h tem a revisão.' }, turnComplete: true } }));
  await p.waitForFunction(() => document.querySelector('#voz-legenda').textContent.includes('revisão'));
  await esperar(() => voz.chamadas.includes('fala'));
});

test('erros claros, sem pilha: microfone bloqueado, gateway sem voz e navegador sem suporte', sem, async (t) => {
  const negado = await abrir(t, { mic: 'negado' });
  await negado.p.locator('#voz').click();
  await negado.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'sem-suporte');
  assert.equal(await negado.p.locator('#voz-estado').textContent(), 'O microfone está bloqueado');
  assert.match(await negado.p.locator('#voz-falta').textContent(), /^Libere o microfone para este site/);
  assert.equal(await escondido(negado.p, '#voz-detalhes'), true, 'sem detalhe técnico, sem Detalhes');
  assert.equal(negado.estado.pedidos.filter((x) => x.endsWith('/voz/iniciar')).length, 0);

  const gateway = await abrir(t, { voz: vozFalsa({ falhaIniciar: erro(503, 'A conversa por voz não está disponível agora. Tente de novo em instantes.') }) });
  await gateway.p.locator('#voz').click();
  await gateway.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'nao-pronta');
  assert.equal(await gateway.p.locator('#voz-estado').textContent(), 'Falta reiniciar o agente');
  assert.equal(await gateway.p.locator('#voz-falta').textContent(), NAO_PRONTA);
  assert.equal(await gateway.p.locator('#voz-detalhes p').textContent(), 'O gateway ainda não carregou a voz. Reinicie o gateway.');
  assert.equal(await trilhasFim(gateway.p), true); // o microfone já tinha sido aberto: solta
  assert.equal(gateway.estado.sockGoogle.length, 0);

  const antigo = await abrir(t, { mic: 'sem-worklet' });
  await antigo.p.locator('#voz').click();
  assert.equal(await antigo.p.locator('#voz-estado').textContent(), 'Este navegador não conversa por voz');
  assert.equal(await antigo.p.evaluate(() => window.__gum), 0);
});

test('contexto pré-carregado: as camadas são pedidas antes do Google responder e entram na sessão só depois do setup', sem, async (t) => {
  const voz = vozFalsa({ camadas: ['pessoa', 'agenda'] });
  const r = await abrir(t, { voz, google: { semSetup: true } });
  await r.p.locator('#voz').click();
  await esperar(() => r.estado.google.some((m) => m.setup));
  await esperar(() => voz.chamadas.filter((x) => x === 'contexto').length === 2);
  await pausa();
  assert.deepEqual(textos(r.estado), []); // a sessão ainda não abriu: nada foi enviado
  r.estado.sockGoogle[0].send(JSON.stringify({ setupComplete: {} }));
  await esperar(() => textos(r.estado).length === 2);
  assert.ok(textos(r.estado).every((x) => x.includes('Amanhã às 9h: revisão do cronograma.') && x.startsWith('CONTEXTO')));
  assert.ok(r.estado.google.filter((m) => m.clientContent).every((m) => m.clientContent.turnComplete === false));
});

test('o jeito da voz vai antes das camadas, sem fechar o turno, e o status carrega o nome', { ...sem, timeout: 60_000 }, async (t) => {
  const voz = vozFalsa({ camadas: ['pessoa', 'agenda'], jeito: 'JEITO DA CONVERSA\nSeu nome é Jarvis.\nTom direto.', nome: 'Jarvis' });
  const r = await abrir(t, { voz, google: { semSetup: true } });
  await r.p.locator('#voz').click();
  await esperar(() => voz.chamadas.filter((x) => x === 'contexto').length === 2);
  await pausa();
  assert.deepEqual(textos(r.estado), []);
  r.estado.sockGoogle[0].send(JSON.stringify({ setupComplete: {} }));
  await esperar(() => textos(r.estado).length === 3);
  const t3 = textos(r.estado);
  assert.ok(t3[0].startsWith('JEITO DA CONVERSA') && t3[0].includes('Jarvis'));
  assert.ok(t3.slice(1).every((x) => x.startsWith('CONTEXTO')));
  assert.ok(r.estado.google.filter((m) => m.clientContent).every((m) => m.clientContent.turnComplete === false));
  await esperar(async () => /^Jarvis está /.test(await r.p.locator('#voz-estado').textContent()));
});

test('fixa: sem nome na resposta do iniciar, o status segue como hoje', { ...sem, timeout: 60_000 }, async (t) => {
  const voz = vozFalsa({ camadas: [] });
  const r = await abrir(t, { voz });
  await r.p.locator('#voz').click();
  await esperar(async () => ['Ouvindo', 'Falando'].includes(await r.p.locator('#voz-estado').textContent()));
});

test('Esc enquanto o áudio carrega: nenhum WebSocket, nenhuma trilha viva e nenhuma consulta depois', sem, async (t) => {
  const r = await abrir(t, { segurarWorklet: true, relogio: true, pendentes: () => [] });
  await r.p.locator('#voz').click();
  await r.p.waitForFunction(() => window.__soltarWorklet); // o /iniciar já voltou e o worklet está preso
  assert.equal(await dado(r.p), 'conectando');
  await r.p.keyboard.press('Escape');
  await r.p.evaluate(() => window.__soltarWorklet());
  await pausa(); await pausa();
  assert.equal(r.estado.sockGoogle.length, 0, 'abriu WebSocket para uma chamada fechada');
  assert.equal(await trilhasFim(r.p), true);
  await r.p.clock.runFor(10_000); await estabilizar(r);
  assert.equal(r.estado.pendentesGets, 0);
});

test('Falar some em conversa só de leitura (Telegram) e volta numa conversa nova', sem, async (t) => {
  const lida = { id: '99999999-aaaa-bbbb-cccc-dddddddddddd', titulo: 'Conversa do Telegram', quando: new Date(T).toISOString(), canal: 'telegram', mensagens: [{ role: 'user', texto: 'oi' }, { role: 'assistant', texto: 'olá' }] };
  const r = await abrir(t, { conversasDoBanco: [lida] });
  await r.p.locator('#voz').waitFor();
  await r.p.locator('.hist-abrir').first().click();
  await r.p.locator('#voz').waitFor({ state: 'hidden' });
  await r.p.locator('#sb-nova').click();
  await r.p.locator('#voz').waitFor({ state: 'visible' });
});

test('iniciar que não responde em 30 s termina na tela de erro simples, sem WebSocket', { ...sem, timeout: 60_000 }, async (t) => {
  const r = await abrir(t, { voz: vozFalsa({ demoraIniciar: true }), relogio: true });
  await r.p.locator('#voz').click();
  await esperar(() => r.voz.chamadas.includes('iniciar'));
  await pausa();
  await r.p.clock.runFor(31_000);
  await r.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'nao-pronta');
  assert.equal(await r.p.locator('#voz-estado').textContent(), 'Não consegui conectar a voz');
  assert.equal(r.estado.sockGoogle.length, 0);
  assert.equal(await trilhasFim(r.p), true);
});

test('sair da página no meio da chamada avisa o servidor (keepalive, com o CSRF)', sem, async (t) => {
  const r = await chamar(t, {});
  await r.p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await esperar(() => r.voz.chamadas.includes('encerrar'));
  assert.equal(await trilhasFim(r.p), true);
});

// --- a conversa escrita e o turno de texto ---
test('fixa: a fala da chamada entra na conversa e o próximo save completo não a apaga', sem, async (t) => {
  const r = await chamar(t, { relogio: true, pendentes: () => [] });
  const salvos = [];
  await r.p.route('**/api/conversas/salvar', (rota) => { salvos.push(rota.request().postDataJSON()); rota.fulfill({ json: { id: 'x', quando: new Date(T).toISOString() } }); });
  r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Lembrar de comprar café' } } }));
  await esperar(() => r.voz.chamadas.includes('fala'));
  await r.p.keyboard.press('Escape');
  await r.p.locator('#voz-tela').waitFor({ state: 'hidden' });
  // Trocar de conversa passa pelo persistir(): o servidor recebe a lista inteira da conversa anterior.
  await r.p.locator('#sb-nova').click();
  await esperar(() => salvos.length > 0);
  const mensagens = salvos.flatMap((s) => s.mensagens ?? []);
  assert.ok(mensagens.some((m) => m.role === 'user' && m.texto === 'Lembrar de comprar café' && m.voz === true), JSON.stringify(mensagens));
});

test('barge-in: a consulta já enviada que o Google cancela liga o polling e a resposta atrasada sobrevive ao save', sem, async (t) => {
  const voz = vozFalsa({ demoraFerramenta: true });
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true };
  const r = await chamar(t, { voz, agente, relogio: true, pendentes: () => [], env: { OPENCODE_API_KEY: 'chave-falsa-teste' } });
  const conversa = r.estado.conversa;
  const entregue = { sim: false }, salvos = [];
  await r.p.route('**/api/conversas/salvar', (rota) => { salvos.push(rota.request().postDataJSON()); rota.fulfill({ json: { id: conversa, quando: new Date(T).toISOString() } }); });
  // A conversa do banco ganha a resposta escrita quando o agente termina, depois de a voz desistir.
  await r.p.route('**/api/conversas', (rota) => {
    if (rota.request().method() !== 'GET') return rota.fallback();
    rota.fulfill({ json: { conversas: [{ id: conversa, titulo: 'Voz', quando: new Date(T).toISOString(), mensagens: [
      { role: 'user', texto: 'Lembrar de comprar café', voz: true },
      ...(entregue.sim ? [{ role: 'assistant', texto: 'Relatório atrasado pronto.' }] : []),
    ] }] } });
  });
  r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Lembrar de comprar café' } } }));
  await esperar(() => voz.chamadas.includes('fala'));
  r.estado.sockGoogle[0].send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'barge', name: 'openclaw_agent_consult', args: {} }] } }));
  await esperar(() => voz.chamadas.includes('ferramenta'));
  // O Google manda o barge-in e o navegador para de esperar a consulta que já foi enviada.
  r.estado.sockGoogle[0].send(JSON.stringify({ toolCallCancellation: { ids: ['barge'] } }));
  await pausa();
  voz.liberar?.();
  await r.p.keyboard.press('Escape');
  await r.p.locator('#voz-tela').waitFor({ state: 'hidden' });
  await pausa();
  // O servidor só grava a resposta depois: o vigia de 15 s precisa buscá-la.
  entregue.sim = true;
  await r.p.clock.runFor(16_000);
  await r.p.waitForFunction(() => document.querySelector('#conversa').textContent.includes('Relatório atrasado pronto.'));
  // Um save completo depois (a próxima fala escrita) não pode apagar a resposta atrasada.
  await r.p.route('**/api/agente/mensagem', (rota) => rota.fulfill({ json: { mensagem: 'Certo.' } }));
  await r.p.locator('#pedido').fill('e o resto?');
  await r.p.locator('#chat-form').evaluate((f) => f.requestSubmit());
  await esperar(() => salvos.length > 0);
  const mensagens = salvos.flatMap((s) => s.mensagens ?? []);
  assert.ok(mensagens.some((m) => m.role === 'assistant' && m.texto === 'Relatório atrasado pronto.'), JSON.stringify(mensagens));
});

test('redesenho do polling preserva o marcador de voz nas falas transcritas', sem, async (t) => {
  const id = '11111111-aaaa-bbbb-cccc-dddddddddddd';
  const doBanco = [{ id, titulo: 'Conversa por voz', quando: new Date(T).toISOString(), mensagens: [{ role: 'user', texto: 'Lembrar de comprar café', voz: true }, { role: 'assistant', texto: 'Anotado.' }] }];
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true };
  const r = await abrir(t, { conversasDoBanco: doBanco, agente, relogio: true, env: { OPENCODE_API_KEY: 'chave-falsa-teste' } });
  const salvos = [];
  await r.p.route('**/api/conversas/salvar', (rota) => { salvos.push(rota.request().postDataJSON()); rota.fulfill({ json: { id, quando: new Date(T).toISOString() } }); });
  await r.p.route('**/api/agente/mensagem', (rota) => rota.fulfill({ json: { mensagem: 'Certo.' } }));
  await r.p.locator('.hist-abrir').first().click();
  await r.p.locator('#pedido').fill('e amanhã?');
  await r.p.locator('#chat-form').evaluate((f) => f.requestSubmit());
  await esperar(() => salvos.length > 0);
  const mensagens = salvos.flatMap((s) => s.mensagens ?? []);
  assert.ok(mensagens.some((m) => m.role === 'user' && m.texto === 'Lembrar de comprar café' && m.voz === true), JSON.stringify(mensagens));
});

test('fixa: Falar some enquanto um turno de texto responde e volta quando ele termina', sem, async (t) => {
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true };
  const r = await chamar(t, { relogio: true, pendentes: () => [], agente, env: { OPENCODE_API_KEY: 'chave-falsa-teste' } });
  await r.p.keyboard.press('Escape');
  await r.p.locator('#voz-tela').waitFor({ state: 'hidden' });
  await r.p.route('**/api/agente/mensagem', (rota) => setTimeout(() => rota.fulfill({ json: { mensagem: 'Certo.' } }), 500));
  await r.p.locator('#pedido').fill('oi');
  await r.p.locator('#chat-form').evaluate((f) => f.requestSubmit());
  await r.p.locator('#voz').waitFor({ state: 'hidden' });
  await r.p.locator('#voz').waitFor({ state: 'visible' });
});

// --- aprovação ---
// Espera as consultas que o relógio falso disparou de uma vez terminarem de chegar ao servidor.
const estabilizar = async (r) => { let antes = -1; while (antes !== r.estado.pendentesGets) { antes = r.estado.pendentesGets; await pausa(); } };
const pausa = () => new Promise((ok) => setTimeout(ok, 120));
// Uma volta da vigia: anda o relógio e espera a resposta chegar (a vigia não empilha consultas).
const consulta = async (r) => { const n = r.estado.pendentesGets; await r.p.clock.runFor(3100); await esperar(() => r.estado.pendentesGets > n); await pausa(); };
const dadosAprov = consulta;
async function comAprovacao(t, lista, opcoes = {}) {
  const r = await chamar(t, { relogio: true, pendentes: lista, ...opcoes });
  return r;
}

test('aprovação: o pedido da conversa aberta aparece no cartão e Aceitar decide e avisa a voz', sem, async (t) => {
  for (const forma of ['id', 'agente']) {
    const r = await comAprovacao(t, (id) => [pedidoDe(forma === 'id' ? id : `agent:ana:explicit:${id}`)]);
    await dadosAprov(r);
    await r.p.locator('#voz-aprovacao').waitFor({ state: 'visible' });
    assert.equal(await r.p.locator('#voz-aprov-acao').textContent(), TITULO);
    assert.equal(await r.p.locator('#voz-estado').textContent(), 'Esperando sua aprovação');
    assert.equal(await r.p.locator('#voz-tela').evaluate((n) => n.classList.contains('vz-esperando')), true);
    assert.match(await r.p.locator('.cv-aprov-aviso').textContent(), /Falar “sim” não aprova/);
    assert.equal(await r.p.evaluate(() => document.activeElement.id), 'voz-encerrar'); // o cartão não rouba o foco
    await r.p.locator('[data-decidir="aceitar"]').click();
    await esperar(() => r.estado.decididas.length === 1);
    assert.deepEqual(r.estado.decididas[0], { id: ID_PEDIDO, decisao: 'aceitar' });
    await esperar(() => textos(r.estado).includes(`Aprovado: ${TITULO}. Pode fazer.`));
    await r.p.locator('#voz-aprovacao').waitFor({ state: 'hidden' });
    assert.equal(await r.p.locator('#voz-legenda').textContent(), 'Aprovado. O agente continua.');
    assert.equal(await r.p.evaluate(() => document.activeElement.id), 'voz-encerrar');
    await r.p.clock.runFor(3100);
    assert.equal(await r.p.locator('#voz-legenda').textContent(), '');
  }
});

test('aprovação: Recusar manda a decisão e a frase de recusa; falar "sim" não decide nada', sem, async (t) => {
  const r = await comAprovacao(t, (id) => [pedidoDe(id)]);
  await dadosAprov(r);
  await r.p.locator('#voz-aprovacao').waitFor({ state: 'visible' });
  r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { inputTranscription: { text: 'sim, pode fazer' } } }));
  await r.p.waitForFunction(() => document.querySelector('#voz-legenda').textContent.includes('pode fazer') || true);
  await r.p.clock.runFor(100);
  assert.deepEqual(r.estado.decididas, []);
  await r.p.locator('[data-decidir="recusar"]').click();
  await esperar(() => r.estado.decididas.length === 1);
  assert.deepEqual(r.estado.decididas[0], { id: ID_PEDIDO, decisao: 'recusar' });
  await esperar(() => textos(r.estado).includes(`Recusei: ${TITULO}.`));
});

test('aprovação: pedido de outra conversa, de rotina ou de antes da chamada não aparece em três consultas', sem, async (t) => {
  const outra = '11111111-2222-3333-4444-555555555555';
  const r = await comAprovacao(t, (id) => [pedidoDe(outra), pedidoDe(id, { id: 'b1b2c3d4e5f60718', rotina: true }), pedidoDe(id, { id: 'c1b2c3d4e5f60718', criado: T - 1 })]);
  for (let i = 0; i < 3; i++) await consulta(r);
  assert.ok(r.estado.pendentesGets >= 3, `consultas: ${r.estado.pendentesGets}`);
  assert.equal(await escondido(r.p, '#voz-aprovacao'), true);
  assert.equal(await r.p.locator('#voz-tela').evaluate((n) => n.classList.contains('vz-esperando')), false);
});

test('aprovação com o relógio do navegador 10 min adiantado ou atrasado: o cartão aparece e a contagem usa a hora do servidor', sem, async (t) => {
  for (const desvio of [10 * 60_000, -10 * 60_000]) {
    const r = await comAprovacao(t, (id) => [pedidoDe(id)], { relogio: T + desvio });
    await dadosAprov(r);
    await r.p.locator('#voz-aprovacao').waitFor({ state: 'visible' });
    // 30 min de validade, contados na hora do servidor (pouco depois de T): ainda falta quase tudo
    assert.match(await r.p.locator('.cv-aprov-tempo').textContent(), /^expira em (29|30):\d\d$|^expira em 2[5-9]:\d\d$/);
  }
});

test('aprovação: a decisão que o servidor recusa mostra a frase simples e deixa os botões voltarem', sem, async (t) => {
  const r = await comAprovacao(t, (id) => [pedidoDe(id)]);
  r.estado.falhaDecidir = 'Esse pedido já foi respondido.';
  await dadosAprov(r);
  await r.p.locator('[data-decidir="aceitar"]').click();
  await r.p.locator('#chat-erro').waitFor({ state: 'visible' });
  assert.equal(await r.p.locator('#chat-erro').textContent(), 'Esse pedido já foi respondido.');
  assert.equal(await r.p.locator('[data-decidir="aceitar"]').isDisabled(), false);
  assert.deepEqual(textos(r.estado).filter((x) => /^Aprovado/.test(x)), []);
});

// --- fechar é fechar ---
async function tudoFechado(r, antes) {
  assert.equal(await r.p.locator('#voz-tela').evaluate((n) => n.hidden), true);
  await estabilizar(r);
  assert.ok(r.estado.fechados.length > 0);
  assert.ok(r.estado.fechados.every(Boolean), `WebSocket do Google aberto: ${r.estado.fechados}`);
  assert.equal(await trilhasFim(r.p), true, 'trilha do microfone viva');
  const gets = r.estado.pendentesGets;
  await r.p.clock.runFor(10_000); await estabilizar(r);
  assert.equal(r.estado.pendentesGets, gets, 'a vigia seguiu consultando');
  assert.ok(antes === undefined || gets >= antes);
}

test('fechar é fechar: depois do Esc, o WebSocket cai, as trilhas terminam e a vigia para', sem, async (t) => {
  const r = await chamar(t, { relogio: true, pendentes: () => [] });
  await consulta(r);
  assert.ok(r.estado.pendentesGets >= 1);
  assert.equal(await trilhasVivas(r.p), true);
  await r.p.keyboard.press('Escape');
  await tudoFechado(r);
  // o botão Encerrar fecha do mesmo jeito
  const e = await chamar(t, { relogio: true, pendentes: () => [] });
  await e.p.locator('#voz-encerrar').click();
  await tudoFechado(e);
});

test('fechar é fechar: no teto da chamada o aviso do último minuto aparece, tudo fecha e a Conversa diz o motivo', sem, async (t) => {
  const voz = vozFalsa({ minutos: 2, silencio: 3600 });
  const r = await chamar(t, { voz, relogio: true, pendentes: () => [] });
  assert.equal(await escondido(r.p, '#voz-teto'), true);
  await r.p.clock.runFor(65_000);
  assert.equal(await r.p.locator('#voz-teto').isVisible(), true);
  assert.match(await r.p.locator('#voz-teto').textContent(), /^Termina em 0:5\d$/);
  await r.p.clock.runFor(60_000);
  await tudoFechado(r);
  assert.equal(await r.p.locator('#chat-erro').textContent(), 'A conversa por voz chegou ao tempo máximo.');
  assert.equal(await r.p.evaluate(() => document.activeElement.id), 'voz');
  assert.ok(voz.chamadas.includes('encerrar'));
});

test('fechar é fechar: sem ninguém falar por `silencioSegundos`, a chamada cai com a frase do silêncio', sem, async (t) => {
  const r = await chamar(t, { voz: vozFalsa({ silencio: 5, minutos: 10 }), relogio: true, pendentes: () => [], mic: 'fake' });
  // o microfone falso do Chrome apita sozinho: tira o sinal da conta mudando o limite de nível via trilha desligada
  await r.p.evaluate(() => window.__trilhas.forEach((t) => { t.enabled = false; }));
  await r.p.clock.runFor(20_000);
  await tudoFechado(r);
  assert.equal(await r.p.locator('#chat-erro').textContent(), 'A conversa por voz terminou depois de um tempo sem fala.');
});

test('chamada morta no servidor: 404 na ferramenta fecha a tela como queda', sem, async (t) => {
  const r = await chamar(t, { relogio: true, pendentes: () => [] });
  await r.p.route('**/api/agente/voz/ferramenta', (rota) => rota.fulfill({ status: 404, json: { erro: 'A conversa por voz já terminou.' } }));
  r.estado.sockGoogle[0].send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'morta', name: 'openclaw_agent_consult', args: {} }] } }));
  await r.p.locator('#voz-tela').waitFor({ state: 'hidden' });
  assert.equal(await r.p.locator('#chat-erro').textContent(), MOTIVOS_DA_VOZ.queda);
  await tudoFechado(r);
});

test('fechar é fechar: o Google que cai no meio derruba a chamada com a frase da queda', sem, async (t) => {
  const r = await chamar(t, { relogio: true, pendentes: () => [] });
  r.estado.sockGoogle[0].close();
  await r.p.locator('#voz-tela').waitFor({ state: 'hidden' });
  assert.equal(await r.p.locator('#chat-erro').textContent(), MOTIVOS_DA_VOZ.queda);
  await tudoFechado(r);
});

// --- teclado ---
test('o Tab fica dentro da tela e a página de trás está inerte', sem, async (t) => {
  const r = await chamar(t, { relogio: true, pendentes: (id) => [pedidoDe(id)] });
  await dadosAprov(r);
  await r.p.locator('#voz-aprovacao').waitFor({ state: 'visible' });
  const ordem = [];
  for (let i = 0; i < 4; i++) { await r.p.keyboard.press('Tab'); ordem.push(await r.p.evaluate(() => document.activeElement.dataset.decidir || document.activeElement.id)); }
  assert.deepEqual(ordem, ['aceitar', 'recusar', 'voz-encerrar', 'aceitar']);
  await r.p.keyboard.press('Shift+Tab');
  assert.equal(await r.p.evaluate(() => document.activeElement.id), 'voz-encerrar');
});

// --- layout ---
for (const [largura, altura] of [[1440, 900], [390, 844]]) {
  test(`${largura} px: sem rolagem lateral, [hidden] esconde, nada animado com movimento reduzido, tudo dentro da tela`, sem, async (t) => {
    const r = await abrir(t, { largura, altura, pendentes: (id) => [pedidoDe(id, { titulo: 'Responder o e-mail “Cronograma do Projeto Alfa” para toda a equipe do projeto e marcar a revisão' })], relogio: true });
    assert.equal(await semRolagem(r.p), true, 'conversa');
    assert.equal(await dentroDaTela(r.p, '#voz'), true);
    assert.equal(await escondido(r.p, '#voz-tela'), true);
    await r.p.locator('#voz').click();
    await esperar(() => r.estado.google.some((m) => m.setup));
    await r.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'ouvindo');
    r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Tem alguma reunião amanhã cedo, e como está a tarde da quinta no Projeto Alfa e no Projeto Beta?' } } }));
    await r.p.clock.runFor(3100);
    await r.p.locator('#voz-aprovacao').waitFor({ state: 'visible' });
    assert.equal(await semRolagem(r.p), true, 'tela');
    for (const sel of ['#voz-encerrar', '#voz-aprovacao', '[data-decidir="aceitar"]', '[data-decidir="recusar"]', '#voz-estado']) assert.equal(await dentroDaTela(r.p, sel), true, sel);
    for (const sel of ['#voz-teto', '#voz-falta', '#voz-detalhes', '#voz-sinal']) assert.equal(await escondido(r.p, sel), true, sel);
    assert.equal(await r.p.locator('#voz-tela').evaluate((n) => n.getAnimations({ subtree: true }).length), 0);
    // nada fica cortado embaixo: o Encerrar termina dentro da altura
    assert.equal(await r.p.locator('#voz-encerrar').evaluate((n) => n.getBoundingClientRect().bottom <= innerHeight), true);
  });
}

// --- fotos (só com VOZ_FOTOS) ---
test('fotos dos estados do mockup', { skip: !CHROME || !FOTOS }, async (t) => {
  mkdirSync(FOTOS, { recursive: true });
  for (const [largura, altura] of [[1440, 900], [390, 844]]) {
    const foto = (r, nome) => r.p.screenshot({ path: join(FOTOS, `${nome}-${largura}.png`) });
    const sala = { largura, altura, relogio: true };
    // botão, conectando (sem setup), ouvindo, pensando, falando, aprovação, aprovado, último minuto, fim
    let r = await abrir(t, { ...sala, google: { semSetup: true } });
    await r.p.locator('#voz').waitFor(); await r.p.locator('#workspace:not(.carregando)').waitFor(); await pausa();
    await foto(r, 'botao');
    await r.p.locator('#voz').click(); await esperar(() => r.estado.google.some((m) => m.setup));
    await foto(r, 'conectando');
    r = await chamar(t, { ...sala, voz: vozFalsa({ demoraFerramenta: true, minutos: 2, silencio: 3600 }), pendentes: (id) => [pedidoDe(id)] });
    r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Tem alguma reunião amanhã cedo?' } } }));
    await r.p.waitForFunction(() => document.querySelector('#voz-legenda').textContent.includes('reunião')); await foto(r, 'ouvindo');
    r.estado.sockGoogle[0].send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'c9', name: 'openclaw_agent_consult', args: {} }] } }));
    await r.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'pensando');
    r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { outputTranscription: { text: 'Vou olhar sua agenda de amanhã.' } } }));
    await r.p.waitForFunction(() => document.querySelector('#voz-legenda').textContent.includes('agenda')); await foto(r, 'pensando');
    r.voz.liberar();
    await r.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'ouvindo');
    const longo = Buffer.alloc(24000 * 2 * 20).toString('base64');
    r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data: longo, mimeType: 'audio/pcm;rate=24000' } }] }, outputTranscription: { text: 'Amanhã às 9h tem a revisão do cronograma do Projeto Alfa.' } } }));
    await r.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'falando'); await foto(r, 'falando');
    r.estado.sockGoogle[0].send(JSON.stringify({ serverContent: { interrupted: true } }));
    await r.p.clock.runFor(3100);
    await r.p.locator('#voz-aprovacao').waitFor({ state: 'visible' }); await foto(r, 'aprovacao');
    await r.p.locator('[data-decidir="aceitar"]').click(); await r.p.locator('#voz-aprovacao').waitFor({ state: 'hidden' }); await foto(r, 'aprovado');
    await r.p.clock.runFor(60_000); await foto(r, 'ultimo-minuto');
    await r.p.clock.runFor(70_000); await foto(r, 'fim');
    r = await abrir(t, { ...sala, voz: vozFalsa({ pronta: false, falta: ['GEMINI_API_KEY'] }) });
    await r.p.locator('#voz').click(); await foto(r, 'falta-chave');
    r = await abrir(t, { ...sala, voz: vozFalsa({ falhaIniciar: erro(503, 'A conversa por voz não está disponível agora. Tente de novo em instantes.') }) });
    await r.p.locator('#voz').click(); await r.p.waitForFunction(() => document.querySelector('#voz-tela').dataset.estado === 'nao-pronta'); await foto(r, 'sem-gateway');
    r = await abrir(t, { ...sala, mic: 'sem-worklet' });
    await r.p.locator('#voz').click(); await foto(r, 'sem-suporte');
    r = await abrir(t, { ...sala, mic: 'negado' });
    await r.p.locator('#voz').click(); await r.p.waitForFunction(() => document.querySelector('#voz-estado').textContent.includes('bloqueado')); await foto(r, 'microfone-negado');
  }
});
