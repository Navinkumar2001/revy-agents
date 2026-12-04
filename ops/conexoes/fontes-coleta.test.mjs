import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FONTES, lerChaves, gravarChave, adaptadorGmail, adaptadorDe, contaDaColeta, coletaDisponivel } from './fontes-coleta.mjs';

const raiz = () => mkdtempSync(join(tmpdir(), 'coleta-'));

test('lerChaves sem arquivo vale vazio e não cria o arquivo', () => {
  const r = raiz();
  assert.deepEqual(lerChaves(r), {});
  assert.equal(existsSync(join(r, 'config', 'coleta-fontes.json')), false);
});

test('gravarChave fixa ligadaEm na primeira vez e religar mantém', () => {
  const r = raiz();
  assert.deepEqual(gravarChave(r, 'email', true, '2026-11-01'), { mexidos: ['config/coleta-fontes.json'] });
  gravarChave(r, 'email', false, '2026-11-05');
  gravarChave(r, 'email', true, '2026-11-09');
  assert.deepEqual(lerChaves(r), { email: { ligada: true, ligadaEm: '2026-11-01' } });
  assert.throws(() => gravarChave(r, 'zap', true, '2026-11-01'));
});

test('FONTES usa os ids que nivelDaFonte conhece', () => {
  assert.deepEqual(Object.keys(FONTES).sort(), ['drive', 'email']);
});

const CONTAS = [
  { toolkit: 'gmail', dona: 'empresa', id: 'c1' },
  { toolkit: 'gmail', dona: 'ana', id: 'c2' },
  { toolkit: 'googledrive', dona: 'empresa', id: 'c3' },
];
test('contaDaColeta: sem conta escolhida não lê nada, mesmo com conta da empresa na lista', () => {
  assert.equal(contaDaColeta('email', { ligada: true }, CONTAS), null);
  assert.equal(contaDaColeta('email', undefined, CONTAS), null);
});
test('contaDaColeta: conta escolhida que não é da empresa é recusada', () => {
  assert.equal(contaDaColeta('email', { ligada: true, conta: 'c2' }, CONTAS), null);
});
test('contaDaColeta: conta escolhida de outro app é recusada', () => {
  assert.equal(contaDaColeta('email', { ligada: true, conta: 'c3' }, CONTAS), null);
});
test('contaDaColeta: conta escolhida que sumiu da lista é recusada; a certa passa', () => {
  assert.equal(contaDaColeta('email', { conta: 'c9' }, CONTAS), null);
  assert.equal(contaDaColeta('email', { conta: 'c1' }, CONTAS), 'c1');
});
test('coletaDisponivel: pede conta escolhida e válida, e leitor', () => {
  assert.equal(coletaDisponivel('email', CONTAS, { ligada: false }), false);
  assert.equal(coletaDisponivel('email', CONTAS, { conta: 'c2' }), false);
  assert.equal(coletaDisponivel('email', CONTAS, { conta: 'c1' }), true);
  assert.equal(coletaDisponivel('drive', CONTAS, { conta: 'c3' }), false); // drive sem leitor
});
test('gravarChave preserva a conta escolhida', () => {
  const r = raiz();
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(join(r, 'config', 'coleta-fontes.json'), JSON.stringify({ email: { ligada: false, conta: 'c1' } }));
  gravarChave(r, 'email', true, '2026-12-04');
  assert.deepEqual(lerChaves(r), { email: { ligada: true, ligadaEm: '2026-12-04', conta: 'c1' } });
});

// Formato fixado numa chamada real; todo o conteúdo abaixo é inventado.
const envelope = response => ({ content: [{ type: 'text', text: JSON.stringify({ successful: true, data: { results: [{ tool_slug: 'GMAIL_FETCH_EMAILS', response }] }, error: null }) }], isError: false });
const resposta = (messages, extra = {}) => envelope({ successful: true, data: { messages, ...extra } });

const msg = { messageId: 'm1', subject: 'Cronograma revisado', sender: 'Ana Teste <ana@exemplo.test>', messageText: 'Entrega do executivo em 15/12.', messageTimestamp: '2026-10-30T01:30:00Z', display_url: 'https://mail.google.com/mail/u/0/#all/FMfcgxInventado', preview: { body: 'prévia', subject: 'Cronograma revisado' } };
const ler = (chamar, p = {}) => adaptadorGmail({ chamar, conta: 'c1' }).ler({ desde: '2026-10-25', max: 5, ...p });

test('adaptadorGmail pede uma mensagem por chamada, só GMAIL_FETCH_EMAILS, e traduz', async () => {
  const chamadas = [];
  const chamar = async (name, args) => { chamadas.push([name, args]); return resposta([msg], { nextPageToken: 'tok2' }); };
  const r = await ler(chamar, { paginaToken: 'tok1', max: 1 });
  assert.equal(chamadas.length, 1);
  const [name, args] = chamadas[0];
  assert.equal(name, 'COMPOSIO_MULTI_EXECUTE_TOOL');
  assert.equal(args.tools[0].tool_slug, 'GMAIL_FETCH_EMAILS');
  const a = args.tools[0].arguments;
  for (const f of ['after:2026/10/25', '-category:promotions', '-category:social', '-in:chats', '-in:spam']) assert.ok(a.query.includes(f), f);
  assert.equal(a.max_results, 1);
  assert.equal(a.verbose, true);
  assert.equal(a.include_payload, false);
  assert.equal(a.page_token, 'tok1');
  assert.deepEqual(r, { itens: [{ id: 'm1', titulo: 'Cronograma revisado', texto: 'Entrega do executivo em 15/12.', data: '2026-10-29', url: 'https://mail.google.com/mail/u/0/#all/FMfcgxInventado', de: 'Ana Teste <ana@exemplo.test>' }], proximo: 'tok2' });
});

test('segue o nextPageToken, em sequência, até max ou até acabar', async () => {
  const tokens = [];
  const chamar = async (_, args) => {
    const a = args.tools[0].arguments;
    tokens.push(a.page_token ?? null);
    const n = tokens.length;
    return resposta([{ ...msg, messageId: `m${n}` }], n < 3 ? { nextPageToken: `t${n}` } : {});
  };
  const tres = await ler(chamar, { max: 5 });
  assert.deepEqual(tokens, [null, 't1', 't2']);
  assert.deepEqual(tres.itens.map(i => i.id), ['m1', 'm2', 'm3']);
  assert.equal(tres.proximo, null);
  tokens.length = 0;
  const dois = await ler(chamar, { max: 2 });
  assert.deepEqual(tokens, [null, 't1']);
  assert.equal(dois.itens.length, 2);
  assert.equal(dois.proximo, 't2');
});

test('url cai no link montado quando display_url falta ou não é https', async () => {
  const r = await ler(async () => resposta([{ ...msg, display_url: 'http://x' }]), { max: 1 });
  assert.equal(r.itens[0].url, 'https://mail.google.com/mail/u/0/#all/m1');
});

test('resposta só com data_preview ainda dá o item; sem data nem preview lança', async () => {
  const so = await ler(async () => envelope({ successful: true, data_preview: { messages: [msg] }, structure_info: {}, instruction: 'x' }), { max: 1 });
  assert.equal(so.itens.length, 1);
  assert.equal(so.itens[0].id, 'm1');
  await assert.rejects(ler(async () => envelope({ successful: true, structure_info: {}, instruction: 'x' })), /Composio não leu o Gmail/);
});

test('texto puro mantém <endereço>; HTML perde as tags; sem texto usa a prévia', async () => {
  const puro = await ler(async () => resposta([{ ...msg, messageText: 'Fale com  Ana <ana@exemplo.test>\n\nobrigado' }]), { max: 1 });
  assert.equal(puro.itens[0].texto, 'Fale com Ana <ana@exemplo.test> obrigado');
  const html = await ler(async () => resposta([{ ...msg, messageText: '<div>Olá&nbsp;<b>Beto</b></div><style>x{}</style>' }]), { max: 1 });
  assert.equal(html.itens[0].texto, 'Olá Beto');
  const previa = await ler(async () => resposta([{ ...msg, messageText: '', preview: { body: '<p>Oi <a href="#">Cris</a></p>', subject: 's' } }]), { max: 1 });
  assert.equal(previa.itens[0].texto, 'Oi Cris');
});

test('isError da Composio e falha interna lançam', async () => {
  await assert.rejects(ler(async () => ({ isError: true, content: [] })));
  await assert.rejects(ler(async () => envelope({ successful: false })));
});

test('adaptadorDe: gmail para email, null para drive', () => {
  assert.ok(adaptadorDe('email', { chamar: async () => {}, conta: 'gmail_x' }).ler);
  assert.equal(adaptadorDe('email', { chamar: async () => {} }), null); // sem conta da empresa, sem leitor
  assert.equal(adaptadorDe('drive', {}), null);
});

// Forma real (conferida em 1 nov 2026 com larger:2M, max_results 1): vem em `data`, com nextPageToken e resultSizeEstimate.
test('forma real: data com messages, nextPageToken e resultSizeEstimate segue normal', async () => {
  const r = await ler(async () => resposta([msg], { nextPageToken: 'tok9', resultSizeEstimate: 201 }), { max: 1 });
  assert.equal(r.proximo, 'tok9');
  assert.equal(r.incompleta, undefined);
});

test('data_preview sem token ou sem mensagem volta incompleta e mantém a posição pedida', async () => {
  const previa = d => envelope({ successful: true, data_preview: d, structure_info: {}, instruction: 'x' });
  const semToken = await ler(async () => previa({ messages: [msg] }), { max: 5, paginaToken: 'pos' });
  assert.equal(semToken.incompleta, true);
  assert.equal(semToken.proximo, 'pos');
  const semMsg = await ler(async () => previa({ messages: [], nextPageToken: 'x' }), { max: 5, paginaToken: 'pos' });
  assert.deepEqual([semMsg.incompleta, semMsg.proximo, semMsg.itens.length], [true, 'pos', 0]);
  const comToken = await ler(async () => previa({ messages: [msg], nextPageToken: 'tk' }), { max: 1 });
  assert.equal(comToken.incompleta, undefined);
  assert.equal(comToken.proximo, 'tk');
});

test('prévia que repete o token volta incompleta e mantém a posição', async () => {
  const previa = envelope({ successful: true, data_preview: { messages: [msg], nextPageToken: 'pos' } });
  let chamadas = 0;
  const r = await ler(async () => { if (++chamadas > 20) throw new Error('LIMITE DO TESTE'); return previa; }, { max: 5, paginaToken: 'pos' });
  assert.deepEqual([r.incompleta, r.proximo, r.itens.length, chamadas], [true, 'pos', 1, 1]);
});

test('resposta completa que repete o token continua encerrando sem incompleta', async () => {
  const r = await ler(async () => resposta([msg], { nextPageToken: 'pos' }), { max: 5, paginaToken: 'pos' });
  assert.deepEqual([r.incompleta, r.proximo], [undefined, null]);
});

test('adaptadorGmail sem conta lança em vez de cair na conta padrão da Composio', () => {
  assert.throws(() => adaptadorGmail({ chamar: async () => ({}) }), /conta da empresa obrigatória/);
  assert.throws(() => adaptadorGmail({ chamar: async () => ({}), conta: '' }), /conta da empresa obrigatória/);
});

test('contaDaColeta com lista de contas inválida devolve null', () => {
  assert.equal(contaDaColeta('email', { conta: 'c1' }, null), null);
  assert.equal(contaDaColeta('email', { conta: 'c1' }, undefined), null);
  assert.equal(contaDaColeta('email', { conta: 'c1' }, {}), null);
});
