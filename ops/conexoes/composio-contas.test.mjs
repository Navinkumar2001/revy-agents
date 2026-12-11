// Várias contas do mesmo app na Composio: dona por conta, migração, filtro por dono.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarLeituras, contasDoDono, ErroDeUso } from './composio-mcp.mjs';
import { contasAtivas, contasPorConta, removerConta, renomearConta, listarContas, lerContasSalvas, salvarContas } from './composio.mjs';
import { listarAtivas, lerDonas, reconciliar, sincronizarContas, contasPermitidas, contasDaEmpresa, registrarPendente, atualizarConta, validarApelido, apelidoLivre, contasDoColaborador } from './composio-donas.mjs';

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

test('listagem: uma entrada por conta ativa, com id, apelido e e-mail', async () => {
  const l = await contasPorConta(chamarLista());
  assert.deepEqual(l, [
    { toolkit: 'gmail', id: 'gmail_a', alias: 'Contato', conta: 'contato@x.com' },
    { toolkit: 'gmail', id: 'gmail_b', alias: 'Pessoal do Gustavo', conta: 'g@x.com' },
    { toolkit: 'googlecalendar', id: 'googlecalendar_p', alias: '', conta: 'agenda@x.com' },
  ]);
  assert.equal((await listarAtivas(chamarLista(), ['gmail'])).length, 2);
  // contasAtivas do motor continua uma entrada por app
  assert.deepEqual(await contasAtivas(chamarLista()), [{ toolkit: 'gmail', conta: 'contato@x.com, g@x.com' }, { toolkit: 'googlecalendar', conta: 'agenda@x.com' }]);
});

test('remover e renomear mexem numa conta só, pelo id', async () => {
  const chamadas = [];
  const chamar = async (n, a) => { chamadas.push(a); return {}; };
  await removerConta(chamar, 'gmail', 'gmail_b');
  await renomearConta(chamar, 'gmail', 'gmail_a', 'Novo');
  assert.deepEqual(chamadas, [{ toolkits: [{ name: 'gmail', action: 'remove', account_id: 'gmail_b' }] }, { toolkits: [{ name: 'gmail', action: 'rename', account_id: 'gmail_a', alias: 'Novo' }] }]);
  await assert.rejects(removerConta(chamar, 'gmail', ''), /inválida/);
  await assert.rejects(removerConta(chamar, 'gmail', 'a b'), /inválida/);
  await assert.rejects(removerConta(chamar, 'inventado', 'gmail_a'), /desconhecido/);
  await assert.rejects(removerConta(async () => ({ isError: true }), 'gmail', 'gmail_a'), /recusou/);
  assert.equal(chamadas.length, 2);
});

// ---- listarContas e a lista salva do painel ----
const raizComComposio = (cliente) => {
  const r = raiz();
  writeFileSync(join(r, 'config', 'integracoes.json'), JSON.stringify({ composio: { ativa: true, modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, tools: ['GMAIL_FETCH_EMAILS'] } }));
  if (cliente) writeFileSync(join(r, 'config', 'cliente.json'), JSON.stringify(cliente));
  return r;
};
const ENV = { COMPOSIO_MCP_URL: 'http://fake', COMPOSIO_MCP_TOKEN: 't' };
const rede = async (_url, o) => {
  const m = JSON.parse(o.body);
  const args = m.params?.arguments;
  const corpo = m.method === 'tools/call' ? { content: [{ type: 'text', text: JSON.stringify({ data: { results: Object.fromEntries(args.toolkits.filter(t => VIVAS[t.name]).map(t => [t.name, VIVAS[t.name]])) } }) }] } : {};
  return { ok: true, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: m.id, result: corpo }) };
};

test('listarContas desligado: uma entrada por app e nada em config/composio-contas.json', async () => {
  const r = raizComComposio();
  const l = await listarContas({ raiz: r, env: ENV, buscar: rede });
  assert.deepEqual(l.map((c) => Object.keys(c).sort()), [['conta', 'toolkit'], ['conta', 'toolkit']]);
  assert.equal(existsSync(join(r, 'config', 'composio-contas.json')), false);
});

test('listarContas ligado: uma entrada por conta, com dona, e fecha a migração', async () => {
  const r = raizComComposio({ modulos: { pessoas: true } });
  const l = await listarContas({ raiz: r, env: ENV, buscar: rede });
  assert.equal(l.length, 3);
  assert.ok(l.every((c) => c.id && c.dona === 'empresa'));
  assert.equal(lerDonas(r).migrado, true);
});

test('lerContasSalvas devolve id, apelido e dona só quando a entrada gravada os tem', () => {
  const r = raiz();
  salvarContas(r, [{ toolkit: 'gmail', conta: 'a@x.com' }, { toolkit: 'gmail', conta: 'b@x.com', id: 'gmail_b', apelido: 'B', dona: 'empresa' }]);
  assert.deepEqual(lerContasSalvas(r), [{ toolkit: 'gmail', conta: 'a@x.com' }, { toolkit: 'gmail', conta: 'b@x.com', id: 'gmail_b', apelido: 'B', dona: 'empresa' }]);
});

// ---- adaptador ----
const TOOLS = ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL'];
const esquemas = { content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: Object.fromEntries(TOOLS.map(t => [t, { input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: [] }, description: 'd' }])) } }) }] };
const montar = (cs) => {
  const chamadas = [];
  const chamar = async (nome, args) => { chamadas.push({ nome, args }); return nome === 'COMPOSIO_GET_TOOL_SCHEMAS' ? esquemas : { content: [{ type: 'text', text: JSON.stringify({ data: { results: [{ response: { data: { de: args.tools[0].account } } }] } }) }] }; };
  const l = criarLeituras({ tools: TOOLS, chamar, contas: async () => cs });
  return { l, chamadas, mcp: () => chamadas.filter(c => c.nome === 'COMPOSIO_MULTI_EXECUTE_TOOL') };
};

test('cada tool ganha o parâmetro conta (enum dos apelidos); escrita só exige com mais de uma conta; sem conta permitida a tool some', async () => {
  const { l } = montar([{ id: 'gmail_a', apelido: 'Contato' }, { id: 'gmail_b', apelido: 'Pessoal' }]);
  const [le, escreve] = await l.listar();
  assert.deepEqual(le.inputSchema.properties.conta.enum, ['Contato', 'Pessoal']);
  assert.deepEqual(le.inputSchema.required, []);
  assert.deepEqual(escreve.inputSchema.required, ['conta']);
  const [, escreveUma] = await montar([{ id: 'gmail_a', apelido: 'Contato' }]).l.listar();
  assert.deepEqual(escreveUma.inputSchema.required, []);
  assert.deepEqual(await montar([]).l.listar(), []);
});

test('apelidos repetidos no app ganham " (2)"', async () => {
  const { l } = montar([{ id: 'gmail_a', apelido: 'Contato' }, { id: 'gmail_b', apelido: 'contato' }]);
  assert.deepEqual((await l.listar())[0].inputSchema.properties.conta.enum, ['Contato', 'contato (2)']);
});

test('conta escolhida vira `account` (com o id) no MULTI_EXECUTE; o parâmetro não vai nos argumentos', async () => {
  const { l, mcp } = montar([{ id: 'gmail_a', apelido: 'Contato' }, { id: 'gmail_b', apelido: 'Pessoal' }]);
  await l.executar('GMAIL_FETCH_EMAILS', { query: 'x', conta: 'pessoal' });
  assert.deepEqual(mcp()[0].args.tools[0], { tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'x' }, account: 'gmail_b' });
  await assert.rejects(l.executar('GMAIL_FETCH_EMAILS', { conta: 'de outra pessoa' }), ErroDeUso);
  assert.equal(mcp().length, 1);
});

test('uma só conta permitida: usa ela sem o agente escolher', async () => {
  const { l, mcp } = montar([{ id: 'gmail_a', apelido: 'Contato' }]);
  await l.executar('GMAIL_SEND_EMAIL', { query: 'x' });
  assert.equal(mcp()[0].args.tools[0].account, 'gmail_a');
});

test('várias contas e nenhuma escolhida: a leitura consulta todas e marca a origem; a escrita exige a escolha', async () => {
  const { l, mcp } = montar([{ id: 'gmail_a', apelido: 'Contato' }, { id: 'gmail_b', apelido: 'Pessoal' }]);
  const r = await l.executar('GMAIL_FETCH_EMAILS', { query: 'x' });
  assert.deepEqual(mcp().map(c => c.args.tools[0].account), ['gmail_a', 'gmail_b']);
  const corpo = JSON.parse(r.content[0].text);
  assert.deepEqual(corpo.contas.map(c => c.conta), ['Contato', 'Pessoal']);
  assert.equal(corpo.contas[1].resultado.data.results[0].response.data.de, 'gmail_b');
  await assert.rejects(l.executar('GMAIL_SEND_EMAIL', { query: 'x' }), /mais de uma conta/);
  assert.equal(mcp().length, 2);
});

test('uma conta que falha na leitura de todas vira erro só dela; todas falhando recusa', async () => {
  const chamar = async (nome, args) => { if (nome !== 'COMPOSIO_MULTI_EXECUTE_TOOL') return esquemas; if (args.tools[0].account === 'gmail_b') return { isError: true }; return { content: [{ type: 'text', text: '{"data":{}}' }] }; };
  const l = criarLeituras({ tools: TOOLS, chamar, contas: async () => [{ id: 'gmail_a', apelido: 'A' }, { id: 'gmail_b', apelido: 'B' }] });
  const corpo = JSON.parse((await l.executar('GMAIL_FETCH_EMAILS', {})).content[0].text);
  assert.deepEqual(corpo.contas.map(c => Object.keys(c).sort().join()), ['conta,resultado', 'conta,erro']);
  const todas = criarLeituras({ tools: TOOLS, chamar: async (n) => n === 'COMPOSIO_GET_TOOL_SCHEMAS' ? esquemas : { isError: true }, contas: async () => [{ id: 'a', apelido: 'A' }, { id: 'b', apelido: 'B' }] });
  await assert.rejects(todas.executar('GMAIL_FETCH_EMAILS', {}), /recusou/);
});

test('sem lista de contas o adaptador continua o antigo: nada de `account`', async () => {
  const chamadas = [];
  const l = criarLeituras({ tools: TOOLS, chamar: async (n, a) => { chamadas.push(a); return esquemas; } });
  await l.executar('GMAIL_FETCH_EMAILS', { query: 'x' });
  assert.equal('account' in chamadas[0].tools[0], false);
});

test('conta fixa: manda sempre esse `account` e descarta o parâmetro conta', async () => {
  const chamadas = [];
  const l = criarLeituras({ tools: TOOLS, chamar: async (n, a) => { chamadas.push(a); return esquemas; }, conta: 'gmail_a' });
  await l.executar('GMAIL_FETCH_EMAILS', { query: 'x', conta: 'qualquer' });
  assert.deepEqual(chamadas[0].tools[0], { tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'x' }, account: 'gmail_a' });
});

test('contas assíncronas com [] escondem as tools do app; null mantém a tool sem conta', async () => {
  const chamar = async () => esquemas;
  const vazio = criarLeituras({ tools: TOOLS, chamar, contas: async (app) => app === 'gmail' ? [] : null });
  assert.deepEqual(await vazio.listar(), []);
  const nulo = criarLeituras({ tools: TOOLS, chamar, contas: async () => null });
  const lista = await nulo.listar();
  assert.equal(lista.length, 2);
  assert.equal('conta' in lista[0].inputSchema.properties, false);
  const sincrono = criarLeituras({ tools: TOOLS, chamar, contas: () => [{ id: 'gmail_a', apelido: 'A' }] });
  assert.deepEqual((await sincrono.listar())[0].inputSchema.properties.conta.enum, ['A']);
});

const ILEGIVEIS = ['{ quebrado', '[]', '{}', '"texto"', '{"contas": []}'];

test('registro ilegível: lerDonas lança erro 500 que nomeia o arquivo; ausente continua com a semente', () => {
  for (const conteudo of ILEGIVEIS) {
    const r = raiz();
    writeFileSync(join(r, 'config', 'composio-contas.json'), conteudo);
    assert.throws(() => lerDonas(r), e => e.status === 500 && /composio-contas\.json/.test(e.message), conteudo);
  }
  assert.deepEqual(lerDonas(raiz()), { migrado: false, contas: {}, pendentes: [] });
});

test('registro ilegível: sincronizarContas e os escritores não mexem nos bytes do arquivo', async () => {
  const r = raiz(), arquivo = join(r, 'config', 'composio-contas.json');
  writeFileSync(arquivo, '{ quebrado à mão');
  const ativas = await listarAtivas(chamarLista(), ['gmail']);
  assert.throws(() => sincronizarContas({ raiz: r, ativas, completa: true }), /composio-contas\.json/);
  assert.throws(() => registrarPendente(r, { toolkit: 'gmail', apelido: 'X', dona: 'empresa' }), /composio-contas\.json/);
  assert.throws(() => atualizarConta(r, 'gmail_a', { dona: 'gustavo' }), /composio-contas\.json/);
  await assert.rejects(contasPermitidas(r, 'gustavo', 'gmail', { chamar: chamarLista() }), /composio-contas\.json/);
  assert.equal(readFileSync(arquivo, 'utf8'), '{ quebrado à mão');
});

test('adaptador por dono: com o registro ilegível não escreve nada e fecha (sem contas, sem tools)', async () => {
  const r = raiz(), arquivo = join(r, 'config', 'composio-contas.json');
  writeFileSync(arquivo, '{ quebrado');
  let chamou = 0;
  const contas = contasDoDono({ raiz: r, pessoa: 'gustavo', apps: ['gmail'], chamar: async (...a) => { chamou++; return chamarLista()(...a); } });
  assert.deepEqual(await contas('gmail'), []);
  assert.equal(readFileSync(arquivo, 'utf8'), '{ quebrado');
  assert.equal(chamou, 0);
});

test('adaptador por dono: registro migrado serve só o que a pessoa pode usar', async () => {
  const r = raiz();
  writeFileSync(join(r, 'config', 'composio-contas.json'), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'empresa', apelido: 'Contato' }, gmail_b: { toolkit: 'gmail', dona: 'joao', apelido: 'Do Joao' } }, pendentes: [] }));
  const contas = pessoa => contasDoDono({ raiz: r, pessoa, apps: ['gmail'], chamar: chamarLista() });
  assert.deepEqual(await contas('gustavo')('gmail'), [{ id: 'gmail_a', apelido: 'Contato' }]);
  assert.deepEqual(await contas('ana')('gmail'), []);
});

// ---- Dois portões (11 dez 2026) ----
const agentesDoisPortoes = { revy: { contas: 'todas' }, financas: { contas: ['ca_equipe', 'ca_minha', 'timesheet'] }, vendas: { contas: ['ca_vendas'] }, outro: { contas: ['ca_outro'] } };
const donasDoisPortoes = { ca_equipe: 'empresa', ca_minha: 'chefe', ca_vendas: 'empresa', ca_outro: 'empresa', ca_sem: null };

test('contasDoColaborador: sem `contas` na ficha vale a união dos agentes dele, só as da equipe', () => {
  assert.deepEqual(contasDoColaborador({ agentes: ['financas', 'vendas'] }, agentesDoisPortoes, donasDoisPortoes), ['ca_equipe', 'ca_vendas']);
  assert.deepEqual(contasDoColaborador({ agentes: 'todos' }, agentesDoisPortoes, donasDoisPortoes), ['ca_equipe', 'ca_outro', 'ca_vendas']);
  assert.deepEqual(contasDoColaborador({}, agentesDoisPortoes, donasDoisPortoes), []);
});

test('contasDoColaborador: lista explícita vale como está ([] é nenhuma) e "Só minha" nunca entra', () => {
  assert.deepEqual(contasDoColaborador({ agentes: ['financas'], contas: [] }, agentesDoisPortoes, donasDoisPortoes), []);
  assert.deepEqual(contasDoColaborador({ agentes: ['financas'], contas: ['ca_vendas', 'ca_minha', 'ca_sem', 'ca_sumida'] }, agentesDoisPortoes, donasDoisPortoes), ['ca_vendas']);
  assert.deepEqual(contasDoColaborador({ agentes: ['financas'] }, agentesDoisPortoes, {}), [], 'sem donas, nenhuma');
  assert.deepEqual(contasDoColaborador({ contas: ['CA_EQUIPE', 'Ca_Vendas'] }, agentesDoisPortoes, donasDoisPortoes), [], 'id com outra caixa não casa');
});
