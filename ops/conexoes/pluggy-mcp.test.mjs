import test from 'node:test';
import assert from 'node:assert/strict';
import { criarPluggy, criarServidor, TOOLS } from './pluggy-mcp.mjs';
import { precisaDeSim } from '../aprovacao/aprovacao.mjs';

const ENV = { PLUGGY_CLIENT_ID: 'cid-segredo', PLUGGY_CLIENT_SECRET: 'sec-segredo', PLUGGY_ITEM_Banco Exemplo: 'item-nu-1', PLUGGY_ITEM_XP: 'item-xp-1' };

// fetch falso: nenhuma chamada sai da máquina.
function falso({ authStatus = 200, cartao = true } = {}) {
  const chamadas = [];
  const buscar = async (url, o = {}) => {
    chamadas.push({ metodo: o.method ?? 'GET', url, cabecalhos: o.headers ?? {}, corpo: o.body ? JSON.parse(o.body) : null });
    const ok = j => ({ ok: true, status: 200, json: async () => j });
    if (url.endsWith('/auth')) return authStatus === 200 ? ok({ apiKey: 'chave-temporaria' }) : { ok: false, status: authStatus, json: async () => ({ message: 'corpo cru com sec-segredo' }) };
    if (url.includes('/accounts?')) return ok({ results: [{ id: 'conta-1', type: 'BANK', subtype: 'CHECKING_ACCOUNT' }, ...(cartao ? [{ id: 'conta-cartao', type: 'CREDIT', subtype: 'CREDIT_CARD', creditData: { balanceCloseDate: '2026-12-02', balanceDueDate: '2026-12-09' } }] : [])] });
    if (url.includes('/bills?')) return ok({ results: [
      { id: 'b0', dueDate: '2026-11-09T00:00:00.000Z', totalAmount: 800.5, totalAmountCurrencyCode: 'BRL' },
      { id: 'b2', dueDate: '2026-12-09T00:00:00.000Z', totalAmount: 1234.56, totalAmountCurrencyCode: 'BRL' },
      { id: 'b1', dueDate: '2026-10-09T00:00:00.000Z', totalAmount: 500, totalAmountCurrencyCode: 'BRL' },
    ] });
    if (url.includes('/investments?')) return ok({ results: [
      { id: 'i1', type: 'FIXED_INCOME', name: 'CDB', balance: 1000 },
      { id: 'i2', type: 'FIXED_INCOME', name: 'LCI', balance: 500.25 },
      { id: 'i3', type: 'EQUITY', name: 'PETR4', balance: 300 },
    ] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { buscar, chamadas };
}
const pl = (f, env = ENV) => criarPluggy({ env, buscar: f.buscar });

test('fatura: faz o POST /auth, usa só a conta de cartão e devolve as 2 faturas mais recentes', async () => {
  const f = falso();
  const r = await pl(f).fatura_Banco Exemplo({});
  const auth = f.chamadas[0];
  assert.equal(auth.metodo, 'POST');
  assert.deepEqual(auth.corpo, { clientId: 'cid-segredo', clientSecret: 'sec-segredo' });
  assert.ok(f.chamadas.slice(1).every(c => c.metodo === 'GET' && c.cabecalhos['X-API-KEY'] === 'chave-temporaria'));
  assert.ok(f.chamadas.some(c => c.url.includes('/bills?accountId=conta-cartao')));
  assert.deepEqual(r.faturas, [
    { vencimento: '2026-12-09', total: 1234.56, moeda: 'BRL' },
    { vencimento: '2026-11-09', total: 800.5, moeda: 'BRL' },
  ]);
  assert.equal(r.fecha, '2026-12-02');
});

test('investimentos: soma por classe e no total', async () => {
  const r = await pl(falso()).investimentos_xp({});
  assert.deepEqual(r.porClasse, { FIXED_INCOME: 1500.25, EQUITY: 300 });
  assert.equal(r.total, 1800.25);
});

test('a saída não leva id, apiKey nem segredo', async () => {
  const p = pl(falso());
  const texto = JSON.stringify([await p.fatura_Banco Exemplo({}), await p.investimentos_xp({})]);
  for (const proibido of ['conta-cartao', 'conta-1', 'item-nu-1', 'item-xp-1', 'chave-temporaria', 'segredo', '"b2"', '"i1"']) assert.ok(!texto.includes(proibido), proibido);
});

test('credencial ou item faltando: o erro nomeia a variável e nenhuma chamada sai', async () => {
  for (const [tool, falta] of [['fatura_Banco Exemplo', 'PLUGGY_ITEM_Banco Exemplo'], ['investimentos_xp', 'PLUGGY_ITEM_XP'], ['fatura_Banco Exemplo', 'PLUGGY_CLIENT_SECRET'], ['investimentos_xp', 'PLUGGY_CLIENT_ID']]) {
    const f = falso();
    const { [falta]: _, ...env } = ENV;
    await assert.rejects(pl(f, env)[tool]({}), new RegExp(falta));
    assert.equal(f.chamadas.length, 0);
  }
});

test('401 na autenticação: erro curto, sem o corpo da resposta nem o segredo', async () => {
  await assert.rejects(pl(falso({ authStatus: 401 })).fatura_Banco Exemplo({}), e => /Pluggy recusou \(401\)/.test(e.message) && !/segredo|corpo/.test(e.message));
});

test('sem conta de cartão no item: diz isso em vez de inventar fatura', async () => {
  await assert.rejects(pl(falso({ cartao: false })).fatura_Banco Exemplo({}), /cartão/);
});

test('só duas tools, sem argumento, todas de leitura; tool desconhecida é recusada', async () => {
  assert.deepEqual(Object.keys(TOOLS).sort(), ['fatura_Banco Exemplo', 'investimentos_xp']);
  const s = criarServidor(pl(falso()));
  assert.ok(s.listar().every(t => t.annotations.readOnlyHint === true));
  await assert.rejects(s.executar('pagar', {}), /não permitida/);
  await assert.rejects(s.executar('fatura_Banco Exemplo', 'x'), /não permitida/);
});

test('as tools da Pluggy não pedem "sim"', () => {
  for (const t of Object.keys(TOOLS)) assert.equal(precisaDeSim(`pluggy__${t}`, {}), null, t);
});
