// Rotas /api/esteira/* do painel: módulo, dono, CSRF e o repasse dos erros do criarEsteira (falso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const UUID = '11111111-2222-4333-8444-555555555555';

async function fixture(t, { ligado = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'esteira-rotas-'));
  t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-1'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {} }));
  return raiz;
}

const esteiraFalsa = (chamadas, falhas = {}) => new Proxy({}, {
  get: (_, nome) => async (...args) => {
    chamadas.push([nome, ...args]);
    if (falhas[nome]) throw falhas[nome];
    return { numero: 1 };
  },
});

async function subir(t, { raiz, banco, esteira, ...mais }) {
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, banco, esteira, ...mais });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  return { s, url, entrar };
}

const post = (url, caminho, cab, csrf, corpo) => fetch(url + caminho, { method: 'POST', headers: { ...cab, 'content-type': 'application/json', ...(csrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
const bancoVazio = { consultar: async () => ({ rows: [] }) };

test('módulo desligado: as rotas dão 404 e o servidor não tem esteira', async (t) => {
  const raiz = await fixture(t, { ligado: false });
  const { s, url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal(s.esteira, null);
  assert.equal((await fetch(url + '/api/esteira/cards', { headers: dono })).status, 404);
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/criar', dono, csrf, {})).status, 404);
});

test('colaborador leva 403 nas leituras e nas escritas', async (t) => {
  const raiz = await fixture(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // rebaixada depois de entrar
  assert.equal((await fetch(url + '/api/esteira/cards', { headers: colab })).status, 403);
  assert.equal((await post(url, '/api/esteira/aprovar', colab, csrf, { numero: 1 })).status, 403);
});

test('criar: sem CSRF dá 403; com CSRF chama criarCard com o dono como pessoa', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { s, url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  assert.ok(s.esteira);
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const corpo = { agente: 'dev', repo: 'a/b', pedido: 'faça' };
  assert.equal((await post(url, '/api/esteira/criar', dono, null, corpo)).status, 403);
  assert.equal(chamadas.length, 0);
  const r = await post(url, '/api/esteira/criar', dono, csrf, corpo);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).card, { numero: 1 });
  assert.deepEqual(chamadas, [['criarCard', { pessoa: 'gustavo', agente: 'dev', repo: 'a/b', pedido: 'faça', conta: null }]]);
});

test('card de uma conversa que não é de card: 404', async (t) => {
  const raiz = await fixture(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal((await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).status, 404);
  assert.equal((await fetch(url + '/api/esteira/card?conversa=x', { headers: dono })).status, 400);
});

test('main: repassa o 403 da esteira e vira 409 num erro comum', async (t) => {
  const raiz = await fixture(t);
  const proibido = Object.assign(new Error('Este repo não aceita envio direto na main.'), { status: 403 });
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([], { mandarNaMain: proibido }) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r403 = await post(url, '/api/esteira/main', dono, csrf, { numero: 1 });
  assert.equal(r403.status, 403);
  assert.equal((await r403.json()).erro, 'Este repo não aceita envio direto na main.');
  const outra = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([], { mandarNaMain: new Error('git recusou') }) });
  const d2 = await outra.entrar('gustavo', 'senha-do-gustavo-1');
  const c2 = (await (await fetch(outra.url + '/api/agentes', { headers: d2 })).json()).csrf;
  const r409 = await post(outra.url, '/api/esteira/main', d2, c2, { numero: 1 });
  assert.equal(r409.status, 409);
  assert.equal((await r409.json()).erro, 'git recusou');
});

test('cards e esperando: esperandoVoce vale em aprovar, travou e pergunta aberta', async (t) => {
  const raiz = await fixture(t);
  const linha = (numero, estado, extra = {}) => ({ numero, agente: 'dev', pessoa: 'gustavo', repo: 'a/b', projeto: 'p', conta: 'pessoal', titulo: `T${numero}`, pedido: 'x', estado, etapa: 'grill', volta: 0, conversa: `00000000-0000-4000-8000-00000000000${numero}`, atualizado: '2026-12-10T00:00:00Z', ...extra });
  const linhas = [linha(1, 'spec-para-aprovar'), linha(2, 'travou', { motivo: 'm' }), linha(3, 'grill'), linha(4, 'grill'), linha(5, 'fazendo')];
  const banco = { consultar: async (sql, v) => {
    if (/from esteira_eventos/.test(sql)) {
      const n = v[0];
      return { rows: n === 3 ? [{ id: 1, card: 3, quando: 'q', tipo: 'pergunta', dados: { id: 'p1', perguntas: [] } }]
        : n === 4 ? [{ id: 1, card: 4, quando: 'q', tipo: 'pergunta', dados: { id: 'p1' } }, { id: 2, card: 4, quando: 'q', tipo: 'resposta', dados: { id: 'p1' } }] : [] };
    }
    const estados = v.find(Array.isArray);
    return { rows: linhas.filter((l) => !estados || estados.includes(l.estado)).map((l) => ({ ...l, sem_progresso: 0 })) };
  } };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const { cards } = await (await fetch(url + '/api/esteira/cards', { headers: dono })).json();
  assert.deepEqual(cards.map((c) => [c.numero, c.esperandoVoce]), [[1, true], [2, true], [3, true], [4, false], [5, false]]);
  const { itens } = await (await fetch(url + '/api/esteira/esperando', { headers: dono })).json();
  assert.deepEqual(itens.map((i) => [i.numero, i.tipo]), [[1, 'aprovar'], [2, 'travou'], [3, 'pergunta']]);
});

test('com o módulo ligado e sem esteira injetada, o servidor monta a real e a expõe em servidor.esteira', async (t) => {
  const raiz = await fixture(t);
  const claudeCode = { ciclo: { alcancaRepo: async () => ({ ok: true }) }, andamento: () => [] };
  const { s } = await subir(t, { raiz, banco: bancoVazio, esteira: undefined, claudeCode });
  assert.equal(typeof s.esteira.criarCard, 'function');
  assert.equal(typeof s.esteira.recuperar, 'function');
  assert.equal(typeof s.esteira.tique, 'function');
});
