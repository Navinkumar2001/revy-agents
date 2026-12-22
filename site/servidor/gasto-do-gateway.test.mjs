// O provedor por assinatura grava `cost.total: 0`: o gasto do turno no gateway sai dos tokens da transcrição, pela tabela do Consumo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { criarAgente } from './agente.mjs';
import { registrarPasso } from '../../ops/agente/passos.mjs';
import { gastoNoGateway } from '../../ops/agente/turno-no-gateway.mjs';
import { custoDaChamada } from '../../ops/operacao/consumo.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', OUTRA = CONVERSA.replace(/f$/, '0'), MODELO = 'opencode-go/deepseek-v4.1-flash';
const USO = { input: 1000, output: 500, cacheRead: 20_000, cacheWrite: 0, cost: { input: 0.00015, output: 0.0003, cacheRead: 0.00006, total: 0, totalOrigin: 'provider-billed' } };
const UMA = custoDaChamada(MODELO, USO);
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

function montar(t, entrada = 'ana') {
  const raiz = mkdtempSync(join(tmpdir(), 'gasto-gw-')), estado = join(raiz, 'gw'), dir = join(estado, 'agents', entrada, 'agent');
  mkdirSync(join(raiz, 'config')); mkdirSync(dir, { recursive: true }); writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  const db = new DatabaseSync(join(dir, 'openclaw-agent.sqlite'));
  db.exec(`create table session_windows (session_id text primary key, session_key text not null, status text, started_at integer, created_at integer not null, updated_at integer not null);
           create table transcript_events (session_id text not null, seq integer not null, event_json text, created_at integer not null, event_zstd blob, primary key (session_id, seq));`);
  t.after(() => { db.close(); rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  let seq = 0;
  const janela = (sessao, conversa = CONVERSA) => db.prepare('insert or ignore into session_windows values (?, ?, ?, ?, ?, ?)').run(sessao, `agent:${entrada}:explicit:${conversa}`, 'done', 1, 1, 1);
  const chamada = (usage = USO, { quando = Date.now(), sessao = CONVERSA, conversa = CONVERSA } = {}) => { janela(sessao, conversa); db.prepare('insert into transcript_events (session_id, seq, event_json, created_at) values (?, ?, ?, ?)').run(sessao, ++seq, JSON.stringify({ type: 'message', message: { role: 'assistant', provider: 'opencode-go', model: 'deepseek-v4.1-flash', usage, content: [] } }), quando); };
  const agente = (perguntar) => criarAgente({ raiz, perguntar, env: {}, estadoPassos: () => estado, gravarTempo: () => {}, segredos: () => [] });
  return { raiz, estado, chamada, agente };
}
const pedir = (ag, extra = {}) => ag.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', escolha: { modelo: MODELO }, ...extra });

test('custo 0 ou ausente: soma todas as chamadas do turno, também na sessão que virou no meio; as de antes e as de outra conversa não', async (t) => {
  for (const custo of [0, null]) {
    const m = montar(t);
    m.chamada(USO, { quando: Date.now() - 60_000 });
    const r = await pedir(m.agente(async () => { m.chamada(); m.chamada(); m.chamada(USO, { sessao: 'compactada' }); m.chamada(USO, { sessao: OUTRA, conversa: OUTRA }); return { texto: 'ok', custo, modelo: MODELO }; }));
    perto(r.custo, 3 * UMA);
  }
});

test('custo real maior que 0 vale como veio; sem transcrição ou sem preço, fica o que o gateway disse', async (t) => {
  const m = montar(t);
  assert.equal((await pedir(m.agente(async () => { m.chamada(); return { texto: 'ok', custo: 0.5, modelo: MODELO }; }))).custo, 0.5);
  assert.equal((await pedir(montar(t).agente(async () => ({ texto: 'ok', custo: 0, modelo: MODELO })))).custo, 0);
  assert.equal((await pedir(montar(t).agente(async () => 'ok'))).custo, null);
});

test('turno parado e turno que falhou depois de gastar também contam', async (t) => {
  const m = montar(t);
  const ag = m.agente((...a) => new Promise((_, nao) => { m.chamada(); a[3].addEventListener('abort', () => nao(Object.assign(new Error('x'), { name: 'AbortError' })), { once: true }); setTimeout(() => ag.cancelar({ conversa: CONVERSA, pessoa: 'ana' }), 5); }));
  const r = await pedir(ag);
  assert.equal(r.parado, true); perto(r.custo, UMA);
  const f = montar(t);
  await assert.rejects(pedir(f.agente(async () => { f.chamada(); throw new Error('caiu'); })), (e) => { perto(e.custo, UMA); return e.status === 502; });
});

test('a continuação e o turno curto da mensagem do meio entram na conta, estimados ou com custo real', async (t) => {
  for (const real of [0, 0.1]) {
    const m = montar(t);
    let n = 0;
    const perguntar = async (...a) => {
      n++; m.chamada();
      const meio = a[6]?.meio;
      if (n === 1) {
        meio.abrir({ enviar: async () => true, retirar: async () => false });
        assert.equal((await ag.mensagemNoMeio({ conversa: CONVERSA, pessoa: 'ana', texto: 'e o lint?' })).entregue, true);
        await meio.fechar();
      }
      return { texto: `fala ${n}`, custo: real, modelo: MODELO };
    };
    perguntar.ouveNoMeio = true;
    const ag = criarAgente({ raiz: m.raiz, perguntar, env: {}, estadoPassos: () => m.estado, gravarTempo: () => {}, segredos: () => [], intervaloDoMeio: 5,
      lerMeio: async ({ ids }) => new Map(ids.map((id) => [id, { conduzida: true }])) });
    registrarPasso(m.estado, CONVERSA, { tipo: 'inicio' });
    const r = await pedir(ag, { ouvirNoMeio: true });
    assert.ok(n > 1, 'houve mais de uma rodada');
    perto(r.custo, real ? n * real : n * UMA);
  }
});

test('resumo da conversa: estimado do mesmo jeito', async (t) => {
  const m = montar(t);
  perto((await m.agente(async () => { m.chamada(); return { texto: 'Objetivo: x.', custo: 0, modelo: MODELO }; }).resumir({ conversa: CONVERSA, pessoa: 'ana', escolha: { modelo: MODELO } })).custo, UMA);
});

test('gastoNoGateway: entrada torta, sem banco e chamada sem uso não derrubam; custo real da chamada vale', async (t) => {
  const m = montar(t);
  m.chamada(null); m.chamada({ ...USO, cost: { total: 0.2 } }); m.chamada();
  perto(await gastoNoGateway({ estado: m.estado, entrada: 'ana', conversa: CONVERSA, desde: 1 }), 0.2 + UMA);
  for (const x of [{ entrada: '../x' }, { entrada: 'zq' }, { conversa: 'x' }, { desde: NaN }]) assert.equal(await gastoNoGateway({ estado: m.estado, entrada: 'ana', conversa: CONVERSA, desde: 1, ...x }), null);
});
