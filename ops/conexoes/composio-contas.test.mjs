// Várias contas do mesmo app na Composio: dona por conta, migração, filtro por dono.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listarAtivas, lerDonas, reconciliar, sincronizarContas, contasPermitidas, contasDaEmpresa, registrarPendente, atualizarConta, validarApelido, apelidoLivre } from './composio-donas.mjs';

const raiz = (pessoas = { gustavo: { dono: true }, joao: { dono: true }, ana: {} }) => {
  const r = mkdtempSync(join(tmpdir(), 'contas-'));
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(join(r, 'config', 'pessoas.json'), JSON.stringify(pessoas));
  return r;
};
const envelope = (results) => ({ content: [{ type: 'text', text: JSON.stringify({ data: { results } }) }] });
const conta = (id, extra = {}) => ({ id, status: 'active', ...extra });
const VIVAS = {
  gmail: { status: 'active', accounts: [conta('gmail_a', { alias: 'Contato', user_info: { email: 'contato@x.com' } }), conta('gmail_b', { alias: 'Pessoal do Gustavo', user_info: { email: 'g@x.com' } }), { id: 'gmail_c', status: 'expired' }] },
  googlecalendar: { status: 'active', accounts: [conta('googlecalendar_p', { user_info: { summary: 'agenda@x.com' } })] },
  slack: { status: 'inactive', accounts: [] },
};
const chamarLista = (vivas = VIVAS) => async (nome, args) => { assert.equal(nome, 'COMPOSIO_MANAGE_CONNECTIONS'); return envelope(Object.fromEntries(args.toolkits.filter(t => vivas[t.name]).map(t => [t.name, vivas[t.name]]))); };

test('migração: contas já ligadas viram "empresa", e rodar de novo não muda nada', async () => {
  const r = raiz();
  const ativas = await listarAtivas(chamarLista(), ['gmail', 'googlecalendar', 'slack']);
  const primeira = sincronizarContas({ raiz: r, ativas, completa: true });
  assert.deepEqual(primeira.map(c => [c.id, c.dona, c.apelido]), [['gmail_a', 'empresa', 'Contato'], ['gmail_b', 'empresa', 'Pessoal do Gustavo'], ['googlecalendar_p', 'empresa', 'agenda@x.com']]);
  const antes = readFileSync(join(r, 'config', 'composio-contas.json'), 'utf8');
  const segunda = sincronizarContas({ raiz: r, ativas, completa: true });
  assert.deepEqual(segunda, primeira);
  assert.equal(readFileSync(join(r, 'config', 'composio-contas.json'), 'utf8'), antes);
  assert.equal(lerDonas(r).migrado, true);
  assert.doesNotMatch(antes, /@x\.com|token|secret/i); // nenhum e-mail nem segredo no arquivo
});

test('migração: listar um app só não fecha a migração, e as contas dos outros apps continuam virando "empresa"', async () => {
  const r = raiz();
  const ativas = await listarAtivas(chamarLista(), ['gmail', 'googlecalendar', 'slack']);
  sincronizarContas({ raiz: r, ativas: [] }); // um app sem conta nenhuma (era o caso do Gmail em 11 nov 2026)
  assert.equal(lerDonas(r).migrado, false);
  sincronizarContas({ raiz: r, ativas: ativas.filter(a => a.toolkit === 'googlecalendar') });
  sincronizarContas({ raiz: r, ativas: ativas.filter(a => a.toolkit === 'gmail') });
  assert.deepEqual(Object.values(lerDonas(r).contas).map(c => c.dona), ['empresa', 'empresa', 'empresa']);
  assert.equal(lerDonas(r).migrado, false);
  sincronizarContas({ raiz: r, ativas, completa: true });
  assert.equal(lerDonas(r).migrado, true);
});

test('conta nova depois da migração: com pendente casa pelo apelido e ganha a dona; sem pendente fica sem dona', async () => {
  const r = raiz();
  sincronizarContas({ raiz: r, ativas: [], completa: true });
  registrarPendente(r, { toolkit: 'gmail', apelido: 'Pessoal do Gustavo', dona: 'gustavo' });
  const ativas = await listarAtivas(chamarLista(), ['gmail', 'googlecalendar', 'slack']);
  const l = sincronizarContas({ raiz: r, ativas });
  assert.equal(l.find(c => c.id === 'gmail_b').dona, 'gustavo');
  assert.equal(l.find(c => c.id === 'gmail_a').dona, null);
  assert.equal(lerDonas(r).pendentes.length, 0);
  // Sem dona ninguém usa, nem dono.
  assert.deepEqual((await contasPermitidas(r, 'gustavo', 'googlecalendar')).map(c => c.id), []);
});

test('filtro por dono: a pessoal de um não aparece para o outro; empresa aparece para todos os donos; quem não é dono não vê nada', async () => {
  const r = raiz();
  sincronizarContas({ raiz: r, ativas: [], completa: true });
  registrarPendente(r, { toolkit: 'gmail', apelido: 'Pessoal do Gustavo', dona: 'gustavo' });
  registrarPendente(r, { toolkit: 'gmail', apelido: 'Contato', dona: 'empresa' });
  sincronizarContas({ raiz: r, ativas: await listarAtivas(chamarLista(), ['gmail', 'googlecalendar', 'slack']) });
  const ids = async (p, deps) => (await contasPermitidas(r, p, 'gmail', deps)).map(c => c.id);
  assert.deepEqual(await ids('gustavo'), ['gmail_a', 'gmail_b']);
  assert.deepEqual(await ids('joao'), ['gmail_a']);
  assert.deepEqual(await ids('ana'), []);
  assert.deepEqual(await ids('desconhecida'), []);
  // O mesmo resultado conferindo ao vivo na Composio.
  assert.deepEqual(await ids('joao', { chamar: chamarLista() }), ['gmail_a']);
  assert.deepEqual((await contasDaEmpresa(r, 'gmail')).map(c => c.id), ['gmail_a']);
});

test('apelido: validação e unicidade por app', () => {
  assert.equal(validarApelido('  Gmail   do João '), 'Gmail do João');
  for (const ruim of ['', '   ', 'x'.repeat(41), 'a<b']) assert.throws(() => validarApelido(ruim), /apelido/i);
  const r = raiz();
  atualizarConta(r, 'gmail_a', { toolkit: 'gmail', apelido: 'Contato', dona: 'empresa' });
  assert.throws(() => apelidoLivre(r, 'gmail', 'contato'), /Já existe/);
  assert.doesNotThrow(() => apelidoLivre(r, 'gmail', 'contato', 'gmail_a'));
  assert.doesNotThrow(() => apelidoLivre(r, 'googlecalendar', 'Contato'));
});

test('registro ausente nasce das contas do integracoes.json, da empresa e com o rótulo de apelido', () => {
  const r = raiz({ gustavo: { dono: true } });
  writeFileSync(join(r, 'config', 'integracoes.json'), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] },
    contas: [{ app: 'gmail', conta: 'ca_1', rotulo: 'pessoal' }, { app: 'gmail', conta: 'ca_2', rotulo: 'trabalho' }] } }));
  const d = lerDonas(r);
  assert.equal(d.migrado, false);
  assert.deepEqual(d.contas, { ca_1: { toolkit: 'gmail', dona: 'empresa', apelido: 'pessoal' }, ca_2: { toolkit: 'gmail', dona: 'empresa', apelido: 'trabalho' } });
  assert.equal(existsSync(join(r, 'config', 'composio-contas.json')), false, 'ler não grava');
  const l = sincronizarContas({ raiz: r, ativas: [{ toolkit: 'gmail', id: 'ca_1', alias: '', conta: 'a@x.com' }, { toolkit: 'gmail', id: 'ca_3', alias: '', conta: 'b@x.com' }] });
  assert.deepEqual(l.map(c => [c.id, c.dona, c.apelido]), [['ca_1', 'empresa', 'pessoal'], ['ca_3', 'empresa', 'b@x.com']]);
});
test('sem registro e sem contas no integracoes.json, o registro começa vazio', () => {
  assert.deepEqual(lerDonas(raiz()), { migrado: false, contas: {}, pendentes: [] });
});

test('reconciliar é puro e descarta pendente com mais de 24 h', () => {
  const antes = { migrado: true, contas: {}, pendentes: [{ toolkit: 'gmail', apelido: 'X', dona: 'gustavo', em: 0 }] };
  const { d, mudou } = reconciliar(antes, [{ toolkit: 'gmail', id: 'gmail_z', alias: 'X', conta: '' }], 25 * 3600_000);
  assert.equal(mudou, true);
  assert.equal(d.contas.gmail_z.dona, null);
  assert.equal(antes.pendentes.length, 1);
});
