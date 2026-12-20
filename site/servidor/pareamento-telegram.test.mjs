// Pareamento da conta do dono com o bot da Revy: código aleatório, uso único, preso à sessão, só "/start <código>" exato.
// O Telegram é um `buscar` falso (getMe e getUpdates) e o gateway, `regenerar`/`reiniciar` falsos. Nada chama a rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cancelarPareamento, iniciarPareamento, linkDoPareamento, esperarPareamento, VALIDADE_MS } from './pareamento-telegram.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';

const REVY = '987654321:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const DONO_ID = 1000000009;

async function fixture(t, { dono = { dono: true }, env = `TELEGRAM_BOT_TOKEN=${REVY}\n`, cliente = {} } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'pareamento-')); t.after(() => { cancelarPareamento(raiz); return rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(join(raiz, '.env'), env);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify(cliente));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { telegram: { id: 1000000001 } }, dono }));
  return raiz;
}

// Telegram falso: getMe do bot da Revy e getUpdates com fila. Cada pedido de getUpdates vai para `pedidos`.
function telegram({ fila = [], rede = false, conflito = false } = {}) {
  const pedidos = [];
  const f = async (url) => {
    if (rede) throw new TypeError('fetch failed');
    if (/\/getMe$/.test(url)) return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 987654321, is_bot: true, username: 'revy_principal_bot' } }) };
    const u = new URL(url); pedidos.push({ offset: u.searchParams.get('offset') === null ? null : Number(u.searchParams.get('offset')), timeout: u.searchParams.get('timeout'), permitidos: u.searchParams.get('allowed_updates') });
    if (conflito) return { ok: false, status: 409, json: async () => ({ ok: false, error_code: 409 }) };
    const offset = Number(u.searchParams.get('offset') ?? 0);
    return { ok: true, status: 200, json: async () => ({ ok: true, result: f.fila.filter((a) => a.update_id >= offset) }) };
  };
  f.fila = fila; f.pedidos = pedidos;
  return f;
}
const msg = (update_id, text, extra = {}) => ({ update_id, message: { message_id: update_id, text, chat: { id: DONO_ID, type: 'private' }, from: { id: DONO_ID, is_bot: false }, ...extra } });
const gateway = () => { const ordem = []; return { ordem, regenerar: async () => { ordem.push('regenerar'); }, reiniciar: async () => { ordem.push('reiniciar'); return [{ nome: 'gateway', subiu: true }]; } }; };
const codigoDe = (link) => new URL(link).searchParams.get('start');
const esperar = (raiz, sessao, buscar, extra = {}) => esperarPareamento({ raiz, sessao, buscar, esperaMs: 30, ...gateway(), env: {}, ...extra });

test('parear: link do bot com código forte [A-Za-z0-9_-], validade de 5 min, QR só da sessão que pediu', async (t) => {
  const raiz = await fixture(t); const buscar = telegram();
  const r = await iniciarPareamento({ raiz, sessao: 's1', buscar });
  assert.equal(r.validadeMs, 5 * 60_000); assert.equal(VALIDADE_MS, 5 * 60_000);
  assert.match(r.link, /^https:\/\/t\.me\/revy_principal_bot\?start=[A-Za-z0-9_-]{43}$/);
  assert.equal(linkDoPareamento({ raiz, sessao: 's1' }), r.link);
  assert.equal(linkDoPareamento({ raiz, sessao: 's2' }), null);
  assert.ok(!JSON.stringify(r).includes(REVY));
  const outro = await iniciarPareamento({ raiz, sessao: 's1', buscar });
  assert.notEqual(codigoDe(outro.link), codigoDe(r.link));
  assert.equal(linkDoPareamento({ raiz, sessao: 's1' }), outro.link);
});

test('parear: sem token 400; conta do dono já ligada 409; telegram oculto 409; sem dono 409; outra sessão com pareamento vivo 409', async (t) => {
  const buscar = telegram();
  await assert.rejects(iniciarPareamento({ raiz: await fixture(t, { env: 'X=1\n' }), sessao: 's', buscar }), (e) => e.status === 400);
  await assert.rejects(iniciarPareamento({ raiz: await fixture(t, { dono: { dono: true, telegram: { id: DONO_ID } } }), sessao: 's', buscar }), (e) => e.status === 409 && /já está ligada/.test(e.message));
  await assert.rejects(iniciarPareamento({ raiz: await fixture(t, { cliente: { ocultar: ['telegram'] } }), sessao: 's', buscar }), (e) => e.status === 409);
  const raiz = await fixture(t);
  await iniciarPareamento({ raiz, sessao: 's1', buscar });
  await assert.rejects(iniciarPareamento({ raiz, sessao: 's2', buscar }), (e) => e.status === 409);
  await assert.rejects(iniciarPareamento({ raiz: await fixture(t), sessao: 's', buscar: telegram({ rede: true }) }), (e) => e.status === 502);
});

test('o código vence em 5 min: a espera diz expirou e o QR some; depois outra sessão pode parear', async (t) => {
  const raiz = await fixture(t); let agora = 1_000_000; const relogio = () => agora;
  await iniciarPareamento({ raiz, sessao: 's1', buscar: telegram(), agora: relogio });
  agora += VALIDADE_MS - 1;
  assert.notEqual(linkDoPareamento({ raiz, sessao: 's1', agora: relogio }), null);
  agora += 1;
  assert.equal(linkDoPareamento({ raiz, sessao: 's1', agora: relogio }), null);
  assert.deepEqual(await esperar(raiz, 's1', telegram(), { agora: relogio }), { estado: 'expirou' });
  await iniciarPareamento({ raiz, sessao: 's2', buscar: telegram(), agora: relogio });
});

test('esperar sem mensagem: "esperando", pedindo só mensagens; sem pareamento ou de outra sessão: "expirou"', async (t) => {
  const raiz = await fixture(t); const buscar = telegram();
  assert.deepEqual(await esperar(raiz, 's1', buscar), { estado: 'expirou' });
  await iniciarPareamento({ raiz, sessao: 's1', buscar });
  assert.deepEqual(await esperar(raiz, 's2', buscar), { estado: 'expirou' });
  assert.deepEqual(await esperar(raiz, 's1', buscar), { estado: 'esperando' });
  assert.ok(buscar.pedidos.length >= 1); assert.equal(buscar.pedidos[0].permitidos, '["message"]');
});

test('só "/start <código>" exato em conversa privada vale; o resto é ignorado e a conta não é gravada', async (t) => {
  const raiz = await fixture(t); const buscar = telegram(); const antes = await readFile(arquivoPessoas(raiz), 'utf8');
  const { link } = await iniciarPareamento({ raiz, sessao: 's1', buscar }); const c = codigoDe(link);
  buscar.fila.push(
    msg(10, `/start ${c}x`), msg(11, `/start ${c.slice(0, -1)}`), msg(12, `/start  ${c}`), msg(13, `/start`), msg(14, c), msg(15, `start ${c}`),
    msg(16, `/start ${c} outra coisa`), msg(17, `/START ${c}`),
    msg(18, `/start ${c}`, { chat: { id: -100123, type: 'supergroup' } }),
    msg(19, `/start ${c}`, { from: { id: 555, is_bot: true } }),
    msg(20, `/start ${c}`, { chat: { id: 777, type: 'private' } }),
    { update_id: 21, edited_message: { text: `/start ${c}`, chat: { id: DONO_ID, type: 'private' }, from: { id: DONO_ID } } },
    { update_id: 22 }, { sem: 'id' },
  );
  assert.deepEqual(await esperar(raiz, 's1', buscar), { estado: 'esperando' });
  assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes);
  // o que foi lido foi confirmado: a próxima leitura começa depois do último
  assert.equal(buscar.pedidos.at(-1).offset, 23);
  assert.notEqual(linkDoPareamento({ raiz, sessao: 's1' }), null);
});

test('mensagem certa: grava o id do dono, regenera antes de reiniciar, confirma o offset e responde pronto; uso único', async (t) => {
  const raiz = await fixture(t); const buscar = telegram(); const g = gateway();
  const { link } = await iniciarPareamento({ raiz, sessao: 's1', buscar }); const c = codigoDe(link);
  buscar.fila.push(msg(40, 'oi'), msg(41, `/start ${c}`));
  const r = await esperarPareamento({ raiz, sessao: 's1', buscar, esperaMs: 30, ...g, env: {} });
  assert.deepEqual(r, { estado: 'pronto', mexidos: ['config/pessoas.json'] });
  assert.equal(lerPessoas(raiz).dono.telegram.id, DONO_ID);
  assert.equal(lerPessoas(raiz).ana.telegram.id, 1000000001);
  assert.deepEqual(g.ordem, ['regenerar', 'reiniciar']);
  assert.ok(buscar.pedidos.some((p) => p.offset === 42 && p.timeout === '0'), 'a mensagem do /start tem de ser confirmada');
  // uso único: o código morreu, e repetir a mensagem não faz nada
  assert.equal(linkDoPareamento({ raiz, sessao: 's1' }), null);
  assert.deepEqual(await esperar(raiz, 's1', buscar), { estado: 'expirou' });
  await assert.rejects(iniciarPareamento({ raiz, sessao: 's1', buscar }), (e) => e.status === 409);
});

test('conta que já é de outra pessoa do cadastro: 409, nada gravado e o código está gasto', async (t) => {
  const raiz = await fixture(t); const buscar = telegram(); const antes = await readFile(arquivoPessoas(raiz), 'utf8');
  const { link } = await iniciarPareamento({ raiz, sessao: 's1', buscar });
  buscar.fila.push(msg(1, `/start ${codigoDe(link)}`, { chat: { id: 1000000001, type: 'private' }, from: { id: 1000000001, is_bot: false } }));
  await assert.rejects(esperar(raiz, 's1', buscar), (e) => e.status === 409);
  assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes);
  assert.equal(linkDoPareamento({ raiz, sessao: 's1' }), null);
});

test('gateway recusou: o registro volta byte a byte, a config é gerada de novo e nada reinicia', async (t) => {
  const raiz = await fixture(t); const buscar = telegram(); const antes = await readFile(arquivoPessoas(raiz), 'utf8'); const ordem = []; let n = 0;
  const { link } = await iniciarPareamento({ raiz, sessao: 's1', buscar });
  buscar.fila.push(msg(1, `/start ${codigoDe(link)}`));
  await assert.rejects(esperarPareamento({ raiz, sessao: 's1', buscar, esperaMs: 30, env: {}, regenerar: async () => { ordem.push('regenerar'); if (!n++) throw new Error('recusou'); }, reiniciar: async () => { ordem.push('reiniciar'); return []; } }), (e) => e.status === 500);
  assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes); assert.deepEqual(ordem, ['regenerar', 'regenerar']);
});

test('gateway sem subir: pronto, com aviso', async (t) => {
  const raiz = await fixture(t); const buscar = telegram();
  const { link } = await iniciarPareamento({ raiz, sessao: 's1', buscar });
  buscar.fila.push(msg(1, `/start ${codigoDe(link)}`));
  const r = await esperarPareamento({ raiz, sessao: 's1', buscar, esperaMs: 30, env: {}, regenerar: async () => {}, reiniciar: async () => [{ nome: 'gateway', subiu: false }] });
  assert.equal(r.estado, 'pronto'); assert.match(r.aviso, /^Conta ligada, mas o gateway não subiu/);
});

test('outro leitor no bot (409 do Telegram) e rede fora viram erro claro; o pareamento segue vivo; o token não vai no erro', async (t) => {
  const raiz = await fixture(t);
  await iniciarPareamento({ raiz, sessao: 's1', buscar: telegram() });
  await assert.rejects(esperar(raiz, 's1', telegram({ conflito: true })), (e) => e.status === 409 && !e.message.includes(REVY));
  await assert.rejects(esperar(raiz, 's1', telegram({ rede: true })), (e) => e.status === 502 && !e.message.includes(REVY));
  assert.notEqual(linkDoPareamento({ raiz, sessao: 's1' }), null);
});

test('o navegador desistiu (sinal abortado): 499 e o pareamento segue vivo', async (t) => {
  const raiz = await fixture(t); const parar = new AbortController();
  await iniciarPareamento({ raiz, sessao: 's1', buscar: telegram() });
  const buscar = async (url, { signal }) => { parar.abort(); signal.throwIfAborted(); };
  await assert.rejects(esperarPareamento({ raiz, sessao: 's1', buscar, sinal: parar.signal, esperaMs: 30, env: {} }), (e) => e.status === 499);
  assert.notEqual(linkDoPareamento({ raiz, sessao: 's1' }), null);
});

test('cancelar (o bot mudou ou saiu) derruba o pareamento', async (t) => {
  const raiz = await fixture(t);
  await iniciarPareamento({ raiz, sessao: 's1', buscar: telegram() });
  cancelarPareamento(raiz);
  assert.equal(linkDoPareamento({ raiz, sessao: 's1' }), null);
  assert.deepEqual(await esperar(raiz, 's1', telegram()), { estado: 'expirou' });
});

// Bot de um agente qualquer (id inventado): o pareamento corre pelo token dele, TELEGRAM_BOT_TOKEN_<ID>, e grava a mesma conta do dono.
const AGENTE_TOKEN = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
async function comAgente(t, { bot = true } = {}) {
  const raiz = await fixture(t, { env: `TELEGRAM_BOT_TOKEN=${REVY}\n${bot ? `TELEGRAM_BOT_TOKEN_ZETA_9=${AGENTE_TOKEN}\n` : ''}` });
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { 'zeta-9': { nome: 'Zeta', personagem: 'financas', faz: 'x', instrucoes: '', contas: [], ...(bot && { telegram: { usuario: 'zeta_k3f9_bot', id: 123456789 } }) } } }));
  return raiz;
}
function telegramDoAgente() {
  const f = telegram();
  return Object.assign(async (url) => (/bot123456789:[^/]+\/getMe$/.test(url)
    ? { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 123456789, is_bot: true, username: 'zeta_k3f9_bot' } }) }
    : f(url)), { base: f });
}

test('parear pelo bot de um agente: link do bot dele, getUpdates com o token dele, a conta do dono gravada', async (t) => {
  const raiz = await comAgente(t); const buscar = telegramDoAgente(); const urls = [];
  const espia = async (url) => { urls.push(url); return buscar(url); };
  const r = await iniciarPareamento({ raiz, sessao: 's', buscar: espia, agente: 'zeta-9' });
  assert.match(r.link, /^https:\/\/t\.me\/zeta_k3f9_bot\?start=/);
  buscar.base.fila.push(msg(1, `/start ${codigoDe(r.link)}`));
  // a espera de outro agente não pega este pareamento
  assert.deepEqual(await esperar(raiz, 's', espia), { estado: 'expirou' });
  const fim = await esperar(raiz, 's', espia, { agente: 'zeta-9' });
  assert.equal(fim.estado, 'pronto');
  assert.ok(urls.filter((u) => u.includes('getUpdates')).every((u) => u.includes('/bot123456789:')), 'getUpdates só pelo bot do agente');
  assert.equal(lerPessoas(raiz).dono.telegram.id, DONO_ID);
});

test('parear pelo bot de um agente: sem bot 400 com o nome; agente que não existe 404; o cancelar de um agente não mexe no de outro', async (t) => {
  await assert.rejects(iniciarPareamento({ raiz: await comAgente(t, { bot: false }), sessao: 's', buscar: telegram(), agente: 'zeta-9' }), (e) => e.status === 400 && /Zeta/.test(e.message));
  await assert.rejects(iniciarPareamento({ raiz: await comAgente(t), sessao: 's', buscar: telegram(), agente: 'nao-tem' }), (e) => e.status === 404);
  const raiz = await comAgente(t);
  await iniciarPareamento({ raiz, sessao: 's', buscar: telegramDoAgente(), agente: 'zeta-9' });
  cancelarPareamento(raiz, 'revy');
  assert.ok(linkDoPareamento({ raiz, sessao: 's' }), 'cancelar o da Revy não derruba o do agente');
  cancelarPareamento(raiz, 'zeta-9');
  assert.equal(linkDoPareamento({ raiz, sessao: 's' }), null);
});
