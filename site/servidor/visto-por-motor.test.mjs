// Uma conversa que vai e volta entre os motores (o gateway e o Claude Code): cada um recebe, uma vez, o que foi dito com o outro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarClaudeCode } from './claude-code.mjs';
import { criarAgente, perguntarAoGateway, perguntarPeloSocket } from './agente.mjs';
import { MAX_TOTAL } from './historico-da-conversa.mjs';
import { criarVisto } from './visto-por-motor.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
function pasta(t) {
  const p = mkdtempSync(join(tmpdir(), 'visto-')); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  mkdirSync(join(p, 'config')); mkdirSync(join(p, 'estado')); writeFileSync(join(p, '.env'), ''); writeFileSync(arquivoPessoas(p), JSON.stringify({ ana: { dono: true } }));
  return p;
}
const vezes = (texto, parte) => texto.split(parte).length - 1;

// O painel inteiro que importa aqui: os dois motores sobre a mesma pasta, o banco (o que as rotas gravam) e as sessões, que
// sobrevivem ao reinício. `reiniciar` cria os motores de novo, como o painel que sobe.
function painel(t) {
  const raiz = pasta(t), banco = [], sessoes = new Map(), noClaude = [], noGateway = [], proximo = { claude: [], gateway: [] };
  let sessaoNoGateway = false, cc, gw;
  const ciclo = {
    estadoDe: (c) => sessoes.get(c) ?? null, preparar: async ({ conversa }) => { const iniciada = sessoes.get(conversa)?.iniciada ?? false; sessoes.set(conversa, { nome: null, iniciada }); return { cwd: '/w', branch: 'claude/x', ub: false, primeira: !iniciada, escrita: true }; },
    iniciou: (c) => { sessoes.get(c).iniciada = true; }, parou: () => {}, consumirParado: () => false, guardar: async () => ({ guardou: false }), fechar: async () => ({ mudou: false }), limparParadas: async () => [], navegador: () => 'nenhum',
  };
  const historico = async () => [...banco];
  const conectar = async () => ({ get aberto() { return true; }, fechar() {}, pedir: async (m, p) => {
    if (m === 'sessions.describe') return sessaoNoGateway ? { session: { sessionId: CONVERSA } } : { session: null };
    noGateway.push(p.message); sessaoNoGateway = true;
    const fazer = proximo.gateway.shift(); if (fazer) await fazer();
    return { status: 'ok', result: { payloads: [{ text: `gateway ${noGateway.length}` }], meta: { agentMeta: {} } } };
  } });
  const reiniciar = () => {
    cc = criarClaudeCode({ raiz, env: { OPENCODE_API_KEY: 'k' }, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: async () => ({ estado: 'logado', dica: '' }), ciclo, historico,
      rodar: async (o) => { noClaude.push(o.texto); const fazer = proximo.claude.shift(); const r = fazer ? await fazer(o) : null; o.aoSessao?.(); return { texto: `claude ${noClaude.length}`, erro: null, sessao: o.sessao, custo: 0, uso: null, ...r }; } });
    gw = criarAgente({ raiz, historico, gravarTempo: () => {}, estadoPassos: () => raiz, perguntar: perguntarPeloSocket(raiz, { conectar, prepararConfig: async () => {}, env: { OPENCLAW_GATEWAY_TOKEN: 'tk' }, ler: () => ({}), esperar: async () => {} }) });
  };
  reiniciar();
  const gravar = (texto, r) => banco.push({ papel: 'user', texto }, { papel: 'assistant', texto: r.mensagem });
  return {
    raiz, banco, proximo, noClaude, noGateway, reiniciar, esquecerGateway: () => { sessaoNoGateway = false; },
    claude: async (texto, extra = {}) => { const r = await cc.enviar({ texto, conversa: CONVERSA, pessoa: 'ana', ...extra }); gravar(texto, r); return noClaude.at(-1); },
    gateway: async (texto, extra = {}) => { const r = await gw.enviar({ texto, conversa: CONVERSA.toUpperCase(), pessoa: 'ana', escolha: { modelo: 'opencode-go/deepseek-v4.1-flash' }, ...extra }); gravar(texto, r); return { pedido: noGateway.at(-1), mensagem: r.mensagem }; },
  };
}

for (const modelo of ['claude-code', 'claude-code-deepseek', 'claude-code-ember']) {
  test(`ida e volta (${modelo} e gateway): cada motor recebe uma vez o que foi dito com o outro, também depois de reiniciar`, async (t) => {
    const p = painel(t), claude = (texto) => p.claude(texto, { modelo });
    assert.doesNotMatch(await claude('T1 orçamento 100'), /<historico>/);
    assert.equal(vezes((await p.gateway('T2 agora é 777')).pedido, 'T1 orçamento 100'), 1);
    p.reiniciar();
    const volta = await claude('T3 qual é?');
    assert.match(volta, /Pessoa: T2 agora é 777\nVocê: gateway 1/);
    assert.doesNotMatch(volta, /T1 orçamento/, 'o que ele já viu não volta');
    assert.equal(vezes(volta, 'T3 qual é?'), 1);
    assert.doesNotMatch(await claude('T4 segue'), /T2|T3|<historico>/, 'só uma vez');
    p.reiniciar();
    const g = await p.gateway('T5 e aí?');
    assert.match(g.pedido, /Pessoa: T3 qual é\?\nVocê: claude 2\nPessoa: T4 segue\nVocê: claude 3/);
    assert.doesNotMatch(g.pedido, /T1|T2/);
    assert.doesNotMatch(g.mensagem, /Retomei/, 'trocar de modelo não é retomada');
    assert.doesNotMatch((await p.gateway('T6 mais')).pedido, /T3|T4|T5|<historico>/);
  });
}

test('conversa num motor só não leva nota nenhuma', async (t) => {
  const p = painel(t);
  await p.claude('a'); assert.doesNotMatch(await p.claude('b'), /<historico>/);
  const q = painel(t);
  await q.gateway('a'); assert.doesNotMatch((await q.gateway('b')).pedido, /<historico>/);
});

test('turno que falha: sem o modelo ter lido, a nota vai de novo; se ele chegou a trabalhar, não repete; o que falhou não vai ao outro motor', async (t) => {
  const p = painel(t);
  await p.claude('T1'); await p.gateway('T2 777');
  p.proximo.claude.push(async () => { throw new Error('não abriu'); });
  await assert.rejects(p.claude('T3 falha'));
  p.reiniciar();
  assert.match(await p.claude('T4'), /T2 777/);
  await p.gateway('T5 888');
  p.proximo.claude.push(async (o) => { o.aoEvento({ tipo: 'passo', id: 'x', rotulo: 'Lendo' }); return { erro: 'API Error: 500' }; });
  await assert.rejects(p.claude('T6 falha no meio'));
  assert.doesNotMatch(await p.claude('T7'), /T5 888/);
  p.proximo.gateway.push(async () => { throw new Error('caiu'); });
  await assert.rejects(p.gateway('T8 falha'));
  const g = (await p.gateway('T9')).pedido;
  assert.match(g, /T7/); assert.doesNotMatch(g, /T3 falha|T6 falha|T8 falha/);
});

test('turno parado pelo dono entra para o outro motor', async (t) => {
  const p = painel(t);
  await p.claude('T1'); await p.gateway('T2');
  p.proximo.claude.push(async () => { throw Object.assign(new Error('parado'), { cancelado: true }); });
  await p.claude('T3 apaga a planilha');
  assert.match((await p.gateway('T4')).pedido, /Pessoa: T3 apaga a planilha\nVocê: _Parado a pedido/);
});

test('mensagem do meio que o motor leu vai junto para o outro; a que ele não leu não', async (t) => {
  const p = painel(t);
  await p.claude('T1'); await p.gateway('T2');
  const meioAntes = [{ id: 'm1', texto: 'usa a planilha nova', anexos: [], quando: 1 }];
  await p.claude('T3', { ouvirNoMeio: true, meioAntes });
  assert.match((await p.gateway('T4')).pedido, /Pessoa: T3\nPessoa: usa a planilha nova\nVocê: claude 2/);
});

test('sessão que sumiu: vai o histórico inteiro, sem repetir o que faltava', async (t) => {
  const p = painel(t);
  await p.claude('T1'); await p.gateway('T2 777'); await p.claude('T3'); await p.gateway('T4 888');
  p.proximo.claude.push(async () => ({ erro: 'No conversation found with session ID' }));
  const c = await p.claude('T5');
  for (const x of ['T1', 'T2 777', 'T3', 'T4 888']) assert.equal(vezes(c, `Pessoa: ${x}\n`), 1, x);
  p.esquecerGateway();
  const g = await p.gateway('T6');
  assert.equal(vezes(g.pedido, 'Pessoa: T5\n'), 1); assert.equal(vezes(g.pedido, '<historico>'), 1);
  assert.match(g.mensagem, /Retomei/);
});

test('teto: uma longa temporada num motor não estoura a nota do outro, e as mais novas ficam', async (t) => {
  const p = painel(t);
  await p.claude('T1'); await p.gateway('T2');
  for (let i = 0; i < 30; i++) await p.claude(`n${i} ${'x'.repeat(1500)}`);
  const g = (await p.gateway('fim')).pedido;
  assert.ok(g.length < MAX_TOTAL + 3000, `pedido com ${g.length}`);
  assert.match(g, /Pessoa: n29 /); assert.doesNotMatch(g, /Pessoa: n0 /);
});

test('guardado em disco: segredo mascarado, id torto não vira caminho, arquivo estragado não derruba', (t) => {
  const raiz = pasta(t), v = criarVisto({ raiz });
  v.respondeu('claude', CONVERSA, [{ papel: 'user', texto: 'a chave é sk-segredo-123456789' }], ['sk-segredo-123456789']);
  assert.doesNotMatch(v.nota('gateway', CONVERSA), /sk-segredo/);
  assert.equal(v.nota('claude', CONVERSA), null);
  v.respondeu('claude', '../../fora', [{ papel: 'user', texto: 'x' }]); assert.equal(v.nota('gateway', '../../fora'), null);
  writeFileSync(join(raiz, 'estado', 'visto-por-motor', `${CONVERSA}.json`), '{');
  assert.equal(v.nota('gateway', CONVERSA), null);
  v.respondeu('claude', CONVERSA, [{ papel: 'user', texto: 'de novo' }]); assert.match(v.nota('gateway', CONVERSA), /de novo/);
});

test('pelo CLI do gateway a nota também vai antes do pedido', async (t) => {
  const { EventEmitter } = await import('node:events');
  let args;
  const gerar = (_c, a) => { args = a; const f = new EventEmitter(); f.stdout = new EventEmitter(); f.stderr = new EventEmitter(); setImmediate(() => { f.stdout.emit('data', Buffer.from('{"result":{"payloads":[{"text":"ok"}]}}')); f.emit('close', 0); }); return f; };
  await perguntarAoGateway(pasta(t), 'bash', { gerar, comando: ({ args: a }) => ({ comando: 'bash', args: a }) })('ana', 'oi', CONVERSA, null, null, 'ana', { doOutro: 'NOTA' });
  assert.equal(args[args.indexOf('--message') + 1], 'NOTA\n\noi');
});
