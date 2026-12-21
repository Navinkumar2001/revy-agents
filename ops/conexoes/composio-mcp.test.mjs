import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ferramentasDoAdaptador, criarLeituras, cacheEmDisco, contasDoDono, criarServidor, ErroDeUso } from './composio-mcp.mjs';

test('o adaptador nunca deixa o agente escolher um executor nem tool fora da lista', async () => {
  const chamadas = [];
  const tools = ['GMAIL_FETCH_EMAILS', 'GOOGLEDRIVE_FIND_FILE'];
  const leituras = criarLeituras({ tools, chamar: async (name, args) => {
    chamadas.push({ name, args });
    return { content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: Object.fromEntries(tools.map(t => [t, { input_schema: { type: 'object' }, description: 'Consulta' }])) } }) }] };
  } });
  assert.deepEqual((await leituras.listar()).map(t => t.name), tools);
  for (const name of ['GMAIL_SEND_EMAIL', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'COMPOSIO_REMOTE_BASH_TOOL', '__proto__']) await assert.rejects(leituras.executar(name, {}), /permitida/);
  assert.equal(chamadas.length, 1);
  await leituras.executar('GMAIL_FETCH_EMAILS', { query: 'is:unread' });
  assert.deepEqual(chamadas[1], { name: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: { tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'is:unread' } }], sync_response_to_workbench: false } });
  for (const t of ['COMPOSIO_REMOTE_BASH_TOOL', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'GOOGLESHEETS_EXECUTE_SQL']) assert.throws(() => criarLeituras({ tools: [t] }), /explícitas/, t);
});

test('escrita escolhida aparece marcada como ação com efeito', async () => {
  const tools = ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL'];
  const lista = await criarLeituras({ tools, chamar: async () => ({ content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: Object.fromEntries(tools.map(t => [t, { input_schema: { type: 'object' }, description: 'x' }])) } }) }] }) }).listar();
  assert.deepEqual(lista.map(t => [t.name, t.annotations.readOnlyHint, t.annotations.destructiveHint]), [['GMAIL_FETCH_EMAILS', true, false], ['GMAIL_SEND_EMAIL', false, true]]);
  assert.match(lista[1].description, /sim/);
});

test('tool sem definição fica de fora (com aviso uma vez) e as outras seguem listadas', async () => {
  const tools = ['GMAIL_FETCH_EMAILS', 'GMAIL_LIST_LABELS'];
  const avisos = [], velho = console.error; console.error = (m) => avisos.push(String(m));
  try {
    const leituras = criarLeituras({ tools, chamar: async () => ({ content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: { GMAIL_FETCH_EMAILS: { input_schema: { type: 'object' }, description: 'x' } } } }) }] }) });
    assert.deepEqual((await leituras.listar()).map(t => t.name), ['GMAIL_FETCH_EMAILS']);
    await leituras.listar();
  } finally { console.error = velho; }
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /GMAIL_LIST_LABELS/);
});

// Buscar as definições na rede custava 2,7 s em cada conversa nova (9 nov 2026): ficam 24 h em disco.
const DIA = 24 * 3600_000;
const resposta = (tools) => ({ content: [{ type: 'text', text: JSON.stringify({ data: { tool_schemas: Object.fromEntries(tools.map(t => [t, { input_schema: { type: 'object' }, description: `d-${t}` }])) } }) }] });
const memoria = (inicial = null) => { const c = { valor: inicial, gravou: 0 }; return { c, cache: { ler: () => c.valor, gravar: (v) => { c.valor = v; c.gravou++; } } }; };

test('lista guardada há menos de 24 h não vai à rede', async () => {
  const tools = ['GMAIL_FETCH_EMAILS', 'GOOGLEDRIVE_FIND_FILE'];
  const { c, cache } = memoria();
  let rede = 0;
  const chamar = async () => { rede++; return resposta(tools); };
  const primeira = await criarLeituras({ tools, chamar, cache, agora: () => 1000 }).listar();
  assert.equal(rede, 1); assert.equal(c.gravou, 1);
  const segunda = await criarLeituras({ tools, chamar, cache, agora: () => 1000 + DIA - 1 }).listar();
  assert.equal(rede, 1);
  assert.deepEqual(segunda, primeira);
});

test('lista velha ou sem uma das tools busca de novo; rede fora usa a velha', async () => {
  const tools = ['GMAIL_FETCH_EMAILS', 'GOOGLEDRIVE_FIND_FILE'];
  const { c, cache } = memoria();
  await criarLeituras({ tools: ['GMAIL_FETCH_EMAILS'], chamar: async () => resposta(['GMAIL_FETCH_EMAILS']), cache, agora: () => 0 }).listar();
  let rede = 0;
  const lista = await criarLeituras({ tools, chamar: async () => { rede++; return resposta(tools); }, cache, agora: () => 10 }).listar();
  assert.equal(rede, 1);
  assert.deepEqual(lista.map(t => t.name), tools);
  const velha = await criarLeituras({ tools, chamar: async () => { throw new Error('fora'); }, cache, agora: () => 10 + 2 * DIA }).listar();
  assert.deepEqual(velha.map(t => t.name), tools);
  assert.equal(c.gravou, 2);
});

test('cache vencido responde sem esperar a rede e renova uma vez só', async () => {
  const tools = ['GMAIL_FETCH_EMAILS'];
  const { c, cache } = memoria();
  await criarLeituras({ tools, chamar: async () => resposta(tools), cache, agora: () => 0 }).listar();
  let rede = 0, soltar;
  const presa = new Promise((ok) => { soltar = ok; });
  const l = criarLeituras({ tools, cache, agora: () => 2 * DIA, chamar: async () => { rede++; await presa; return resposta(tools); } });
  assert.equal((await Promise.all([l.listar(), l.listar()]))[0].length, 1);
  assert.equal(rede, 1);
  soltar(); await l.renovacao();
  assert.equal(c.valor.quando, 2 * DIA);
});

test('renovação que falha mantém o cache antigo', async () => {
  const tools = ['GMAIL_FETCH_EMAILS'];
  const { c, cache } = memoria();
  await criarLeituras({ tools, chamar: async () => resposta(tools), cache, agora: () => 0 }).listar();
  const l = criarLeituras({ tools, cache, agora: () => 2 * DIA, chamar: async () => { throw new Error('fora'); } });
  assert.equal((await l.listar()).length, 1);
  await l.renovacao();
  assert.equal(c.valor.quando, 0);
});

test('sem cache, a rede tem prazo', async () => {
  const l = criarLeituras({ tools: ['GMAIL_FETCH_EMAILS'], prazoMs: 20, chamar: () => new Promise(() => {}) });
  await assert.rejects(l.listar(), /não respondeu/);
});

test('cache em disco: grava em estado/, lê de volta e ignora arquivo corrompido', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'composio-cache-'));
  const arquivo = join(pasta, 'estado', 'cache', 'composio-definicoes.json');
  const disco = cacheEmDisco(arquivo);
  assert.equal(disco.ler(), null);
  disco.gravar({ quando: 1, definicoes: { X: { input_schema: {} } } });
  assert.deepEqual(cacheEmDisco(arquivo).ler(), { quando: 1, definicoes: { X: { input_schema: {} } } });
  writeFileSync(arquivo, '{quebrado');
  assert.equal(disco.ler(), null);
});

// Duas contas no mesmo app (os 2 Gmail do Gustavo): cada tool ganha o parâmetro `conta` com os rótulos; o `account` vai no MULTI_EXECUTE.
const contasGmail = [{ id: 'ca_aaa', apelido: 'pessoal1' }, { id: 'ca_bbb', apelido: 'pessoal2' }];
const sandbox = (tools, { contas = app => (app === 'gmail' ? contasGmail : null) } = {}) => {
  const chamadas = [];
  const chamar = async (name, args) => {
    chamadas.push({ name, args });
    if (name === 'COMPOSIO_GET_TOOL_SCHEMAS') return resposta(tools);
    const conta = args.tools[0].account;
    return { content: [{ type: 'text', text: JSON.stringify({ data: { de: conta } }) }] };
  };
  return { chamadas, leituras: criarLeituras({ tools, chamar, contas }) };
};

test('duas contas do mesmo app: cada tool oferece os dois rótulos; app sem contas fica como antes', async () => {
  const { leituras } = sandbox(['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL', 'GOOGLEDRIVE_FIND_FILE']);
  const lista = await leituras.listar();
  assert.deepEqual(lista.map(t => t.name), ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL', 'GOOGLEDRIVE_FIND_FILE']);
  assert.deepEqual(lista[0].inputSchema.properties.conta.enum, ['pessoal1', 'pessoal2']);
  assert.equal(lista[0].inputSchema.required, undefined);
  assert.deepEqual(lista[1].inputSchema.required, ['conta']);
  assert.deepEqual(lista[2].inputSchema, { type: 'object' });
});

test('leitura com conta escolhida usa só ela; sem escolha consulta as duas e marca a origem', async () => {
  const { leituras, chamadas } = sandbox(['GMAIL_FETCH_EMAILS']);
  await leituras.listar();
  await leituras.executar('GMAIL_FETCH_EMAILS', { query: 'x', conta: 'Pessoal2' });
  assert.deepEqual(chamadas.at(-1).args.tools, [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'x' }, account: 'ca_bbb' }]);
  const todas = await leituras.executar('GMAIL_FETCH_EMAILS', { query: 'x' });
  assert.deepEqual(JSON.parse(todas.content[0].text).contas.map(c => [c.conta, c.resultado.data.de]), [['pessoal1', 'ca_aaa'], ['pessoal2', 'ca_bbb']]);
  await assert.rejects(leituras.executar('GMAIL_FETCH_EMAILS', { conta: 'outra' }), ErroDeUso);
});

test('escrita com duas contas exige a escolha; com uma só usa ela; app sem contas não manda account', async () => {
  const { leituras, chamadas } = sandbox(['GMAIL_SEND_EMAIL', 'GOOGLEDRIVE_FIND_FILE']);
  await assert.rejects(leituras.executar('GMAIL_SEND_EMAIL', { to: 'a@b.c' }), /de qual sai/);
  await leituras.executar('GMAIL_SEND_EMAIL', { to: 'a@b.c', conta: 'pessoal1' });
  assert.equal(chamadas.at(-1).args.tools[0].account, 'ca_aaa');
  await leituras.executar('GOOGLEDRIVE_FIND_FILE', { q: 'x' });
  assert.deepEqual(chamadas.at(-1).args.tools, [{ tool_slug: 'GOOGLEDRIVE_FIND_FILE', arguments: { q: 'x' } }]);
  const uma = sandbox(['GMAIL_SEND_EMAIL'], { contas: () => [contasGmail[1]] });
  await uma.leituras.executar('GMAIL_SEND_EMAIL', { to: 'a@b.c' });
  assert.equal(uma.chamadas.at(-1).args.tools[0].account, 'ca_bbb');
});

function raizComAgentes(agentes) {
  const r = mkdtempSync(join(tmpdir(), 'agente-contas-'));
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(join(r, 'config', 'pessoas.json'), JSON.stringify({ gustavo: { dono: true } }));
  writeFileSync(join(r, 'config', 'composio-contas.json'), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'empresa', apelido: 'A' }, gmail_b: { toolkit: 'gmail', dona: 'empresa', apelido: 'B' } }, pendentes: [] }));
  if (agentes !== undefined) writeFileSync(join(r, 'config', 'agentes.json'), agentes);
  return r;
}
const semRede = async () => { throw new Error('sem rede'); };

test('contasDoDono: agente que não é a Revy só enxerga as contas da sua lista', async () => {
  const r = raizComAgentes(JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: '', instrucoes: '', modelo: 'openclaw', contas: ['gmail_a', 'gmail_sumida'] } } }));
  const de = agente => contasDoDono({ raiz: r, pessoa: 'gustavo', agente, falante: 'gustavo', apps: ['gmail'], chamar: semRede });
  assert.deepEqual(await de('financas')('gmail'), [{ id: 'gmail_a', apelido: 'A' }]);
  assert.deepEqual(await de('apagado')('gmail'), []);
  assert.deepEqual((await de(undefined)('gmail')).map(c => c.id), ['gmail_a', 'gmail_b']);
});

test('contasDoDono: registro de agentes ilegível não libera conta ao agente', async () => {
  const r = raizComAgentes('{ quebrado');
  const contas = contasDoDono({ raiz: r, pessoa: 'gustavo', agente: 'financas', falante: 'gustavo', apps: ['gmail'], chamar: semRede });
  assert.deepEqual(await contas('gmail'), []);
});

test('sem BRAIN_PESSOA o adaptador não libera conta nenhuma', async () => {
  const r = raizComAgentes(undefined);
  assert.deepEqual(await contasDoDono({ raiz: r, pessoa: '', agente: 'financas', apps: ['gmail'], chamar: semRede })('gmail'), []);
  assert.deepEqual(await contasDoDono({ raiz: r, pessoa: '', apps: ['gmail'], chamar: semRede })('gmail'), []);
});

// Pessoas desligado (sem registro migrado): BRAIN_PESSOA agora vem preenchido, mas nada de rede nem de escrita e os rótulos
// do config/integracoes.json ficam como estão.
function raizSemPessoas(composio) {
  const r = mkdtempSync(join(tmpdir(), 'sem-pessoas-'));
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(join(r, 'config', 'pessoas.json'), JSON.stringify({ gustavo: { dono: true } }));
  writeFileSync(join(r, 'config', 'integracoes.json'), JSON.stringify({ composio: { modo: 'leitura', url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, tools: ['GMAIL_FETCH_EMAILS'], ...composio } }));
  return r;
}
test('pessoas desligado: a Revy do dono mantém as contas e os rótulos do config, sem rede e sem gravar', async () => {
  const r = raizSemPessoas({ contas: [{ app: 'gmail', conta: 'ca_aaa', rotulo: 'pessoal1' }, { app: 'gmail', conta: 'ca_bbb', rotulo: 'pessoal2' }] });
  const contas = contasDoDono({ raiz: r, pessoa: 'gustavo', falante: 'gustavo', apps: ['gmail'], chamar: semRede });
  assert.deepEqual(await contas('gmail'), [{ id: 'ca_aaa', apelido: 'pessoal1' }, { id: 'ca_bbb', apelido: 'pessoal2' }]);
  assert.equal(await contas('outlook'), null);
  assert.equal(existsSync(join(r, 'config', 'composio-contas.json')), false);
});
test('pessoas desligado: app sem conta listada no config fica na conta única (null) só para a Revy do dono', async () => {
  const r = raizSemPessoas({ tools: ['GMAIL_FETCH_EMAILS', 'GOOGLECALENDAR_FIND_EVENT'], contas: [{ app: 'gmail', conta: 'ca_aaa', rotulo: 'pessoal1' }] });
  const de = (agente, falante) => contasDoDono({ raiz: r, pessoa: 'gustavo', agente, falante, apps: ['gmail', 'googlecalendar'], chamar: semRede });
  assert.equal(await de(undefined, 'gustavo')('googlecalendar'), null);
  assert.deepEqual(await de(undefined, 'gustavo')('gmail'), [{ id: 'ca_aaa', apelido: 'pessoal1' }]);
  assert.deepEqual(await de('financas', 'gustavo')('googlecalendar'), []);
  assert.deepEqual(await de('revy', 'ana')('googlecalendar'), []);
  assert.deepEqual(await de('financas', 'ana')('googlecalendar'), []);
});
test('pessoas desligado e sem contas no config: a Revy do dono fica na conta única (null); agente, nada', async () => {
  const r = raizSemPessoas({});
  assert.equal(await contasDoDono({ raiz: r, pessoa: 'gustavo', apps: ['gmail'], chamar: semRede })('gmail'), null);
  assert.deepEqual(await contasDoDono({ raiz: r, pessoa: 'gustavo', agente: 'financas', falante: 'gustavo', apps: ['gmail'], chamar: semRede })('gmail'), []);
  assert.equal(existsSync(join(r, 'config', 'composio-contas.json')), false);
});

test('a Revy de colaborador não recebe conta, mesmo com BRAIN_PESSOA do dono', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: ['gmail_equipe'] } });
  const revy = contasDoDono({ raiz: r, pessoa: 'chefe', agente: 'revy', falante: 'ana', apps: ['gmail'], chamar: semRede });
  assert.deepEqual(await ids(revy), []);
});

test('entrada que a regra nega não espera a Composio: Revy de colaborador devolve [] mesmo com a rede fora', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'] } });
  writeFileSync(join(r, 'config', 'composio-contas.json'), JSON.stringify({ migrado: false, contas: {}, pendentes: [] }));
  const revy = contasDoDono({ raiz: r, pessoa: 'chefe', agente: 'revy', falante: 'ana', apps: ['gmail'], chamar: semRede });
  assert.deepEqual(await ids(revy), []);
});

test('estado ilegível: registro de agentes, de pessoas, de donas ou integracoes.json fecha (nenhuma conta)', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true } });
  writeFileSync(join(r, 'config', 'agentes.json'), '{ quebrado');
  assert.deepEqual(await ids(doFalante(r, 'chefe')), []);
  const r2 = raizDoisPortoes({ chefe: { dono: true } });
  writeFileSync(join(r2, 'config', 'composio-contas.json'), '{ quebrado');
  assert.deepEqual(await ids(doFalante(r2, 'chefe')), []);
  const r3 = raizDoisPortoes({ chefe: { dono: true } });
  writeFileSync(join(r3, 'config', 'pessoas.json'), '{ quebrado');
  assert.deepEqual(await ids(doFalante(r3, 'chefe')), []);
  const r4 = raizDoisPortoes({ chefe: { dono: true } });
  writeFileSync(join(r4, 'config', 'integracoes.json'), '{ quebrado');
  assert.deepEqual(await ids(doFalante(r4, 'chefe')), []);
});

test('BRAIN_SO_LEITURA: o adaptador do colaborador descarta a tool de escrita', () => {
  const tools = ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL'];
  assert.deepEqual(ferramentasDoAdaptador(tools, true), ['GMAIL_FETCH_EMAILS']);
  assert.deepEqual(ferramentasDoAdaptador(tools, false), tools);
});

// ---- Dois portões no adaptador: BRAIN_FALANTE (11 dez 2026) ----
function raizDoisPortoes(pessoas) {
  const r = mkdtempSync(join(tmpdir(), 'dois-portoes-'));
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(join(r, 'config', 'pessoas.json'), JSON.stringify(pessoas));
  writeFileSync(join(r, 'config', 'composio-contas.json'), JSON.stringify({ migrado: true, pendentes: [], contas: {
    gmail_equipe: { toolkit: 'gmail', dona: 'empresa', apelido: 'Equipe' },
    gmail_equipe2: { toolkit: 'gmail', dona: 'empresa', apelido: 'Equipe 2' },
    gmail_minha: { toolkit: 'gmail', dona: 'chefe', apelido: 'Minha' },
  } }));
  const financas = { nome: 'Finanças', personagem: 'financas', faz: '', instrucoes: '', modelo: 'openclaw', contas: ['gmail_equipe', 'gmail_equipe2', 'gmail_minha'] };
  writeFileSync(join(r, 'config', 'agentes.json'), JSON.stringify({ agentes: { financas } }));
  return r;
}
const ids = async (contas) => (await contas('gmail')).map(c => c.id);
const doFalante = (r, falante, agente = 'financas') => contasDoDono({ raiz: r, pessoa: 'chefe', agente, falante, apps: ['gmail'], chamar: semRede });

test('BRAIN_FALANTE: o dono fica com todas as contas do agente, "Só minha" inclusive', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: ['gmail_equipe'] } });
  assert.deepEqual(await ids(doFalante(r, 'chefe')), ['gmail_equipe', 'gmail_equipe2', 'gmail_minha']);
});

test('BRAIN_FALANTE ausente ou vazio num agente: nenhuma conta (falha fechada); na Revy do dono, as dele', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: ['gmail_equipe'] } });
  assert.deepEqual(await ids(doFalante(r, undefined)), []);
  assert.deepEqual(await ids(doFalante(r, '')), []);
  const revy = contasDoDono({ raiz: r, pessoa: 'chefe', apps: ['gmail'], chamar: semRede });
  assert.deepEqual(await ids(revy), ['gmail_equipe', 'gmail_equipe2', 'gmail_minha']);
});

test('dois portões: id com outra caixa ou de outro app não passa', async () => {
  const caixa = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: ['GMAIL_EQUIPE', 'Gmail_Equipe2'] } });
  assert.deepEqual(await ids(doFalante(caixa, 'ana')), []);
  const outroApp = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: ['gmail_equipe'] } });
  assert.deepEqual(await doFalante(outroApp, 'ana')('notion'), [], 'a conta do Gmail não vira conta do Notion');
});

test('BRAIN_FALANTE: o colaborador só vê a conta do agente que está na ficha dele e é da equipe', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: ['gmail_equipe', 'gmail_minha'] } });
  assert.deepEqual(await ids(doFalante(r, 'ana')), ['gmail_equipe']);
});

test('BRAIN_FALANTE: "Só minha" não chega ao colaborador nem pela união de antes; [] na ficha é nenhuma', async () => {
  const semLista = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'] } });
  assert.deepEqual(await ids(doFalante(semLista, 'ana')), ['gmail_equipe', 'gmail_equipe2']);
  const vazia = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: [] } });
  assert.deepEqual(await ids(doFalante(vazia, 'ana')), []);
});

test('BRAIN_FALANTE: agente não liberado, Revy, pessoa de fora ou registro ilegível não veem conta', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true }, ana: { contas: ['gmail_equipe'] } });
  assert.deepEqual(await ids(doFalante(r, 'ana')), [], 'financas não é dela');
  assert.deepEqual(await ids(doFalante(r, 'ana', undefined)), [], 'Revy de colaborador');
  assert.deepEqual(await ids(doFalante(r, 'ze')), []);
  const liberada = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'] } }), contas = doFalante(liberada, 'ana');
  writeFileSync(join(liberada, 'config', 'pessoas.json'), '{ quebrado'); // ficha lida a cada chamada: quebrada, fecha
  assert.deepEqual(await ids(contas), []);
});

test('contasDoDono passa o falante à regra', async () => {
  const r = raizDoisPortoes({ chefe: { dono: true }, ana: { agentes: ['financas'], contas: ['gmail_equipe2'] } });
  assert.deepEqual(await ids(doFalante(r, 'ana')), ['gmail_equipe2']);
});

// Modo busca (BRAIN_COMPOSIO_BUSCA=1, o chat do Claude Code): duas tools no lugar das dos apps, a mesma lista e a mesma execução.
const rpc = (responder) => { let id = 0; return (method, params) => responder({ jsonrpc: '2.0', id: ++id, method, params }); };

test('modo busca: instrução com os apps da entrada, duas tools e app sem conta fora', async () => {
  // O Drive não tem conta liberada: some da lista, da instrução e do enum.
  const { leituras } = sandbox(['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL', 'GOOGLEDRIVE_FIND_FILE', 'GITHUB_LIST_ISSUES'], { contas: app => (app === 'gmail' ? contasGmail : app === 'googledrive' ? [] : null) });
  const pedir = rpc(criarServidor({ leituras, busca: true }));
  const ini = await pedir('initialize', {});
  assert.match(ini.result.instructions, /github, gmail\./);
  const { result: { tools } } = await pedir('tools/list', {});
  assert.deepEqual(tools.map(t => t.name), ['buscar_ferramenta', 'usar_ferramenta']);
  assert.deepEqual(tools[0].inputSchema.properties.app.enum, ['github', 'gmail']);
  assert.equal(await criarServidor({ leituras, busca: true })({ method: 'notifications/initialized' }), null);
});

test('modo busca: buscar devolve o esquema com a conta; usar roda pela execução de sempre', async () => {
  const { leituras, chamadas } = sandbox(['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL', 'GOOGLEDRIVE_FIND_FILE']);
  const pedir = rpc(criarServidor({ leituras, busca: true }));
  const achou = JSON.parse((await pedir('tools/call', { name: 'buscar_ferramenta', arguments: { consulta: 'send email' } })).result.content[0].text);
  assert.equal(achou.achadas[0].ferramenta, 'GMAIL_SEND_EMAIL');
  assert.deepEqual(achou.achadas[0].parametros.properties.conta.enum, ['pessoal1', 'pessoal2']);
  await pedir('tools/call', { name: 'usar_ferramenta', arguments: { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: { to: 'a@b.c', conta: 'pessoal2' } } });
  assert.deepEqual(chamadas.at(-1), { name: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: { to: 'a@b.c' }, account: 'ca_bbb' }], sync_response_to_workbench: false } });
  // A regra das contas segue: escrita com duas contas sem escolha volta o erro de uso.
  const semConta = await pedir('tools/call', { name: 'usar_ferramenta', arguments: { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: { to: 'a@b.c' } } });
  assert.equal(semConta.result.isError, true); assert.match(semConta.result.content[0].text, /de qual sai/);
});

test('modo busca: nada fora da lista da entrada, nem executor, nem a tool direta', async () => {
  const { leituras, chamadas } = sandbox(['GMAIL_FETCH_EMAILS', 'GOOGLEDRIVE_FIND_FILE'], { contas: app => (app === 'googledrive' ? [] : null) });
  const pedir = rpc(criarServidor({ leituras, busca: true }));
  const antes = chamadas.length;
  for (const [name, args, erro] of [
    ['usar_ferramenta', { ferramenta: 'COMPOSIO_MULTI_EXECUTE_TOOL', argumentos: {} }, /não está nas conexões/],
    ['usar_ferramenta', { ferramenta: 'GOOGLEDRIVE_FIND_FILE', argumentos: {} }, /não está nas conexões/], // app sem conta liberada
    ['usar_ferramenta', { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: {} }, /não está nas conexões/],
    ['usar_ferramenta', { ferramenta: 'GMAIL_FETCH_EMAILS', argumentos: [] }, /argumentos/],
    ['usar_ferramenta', null, /ferramenta/],
    ['GMAIL_FETCH_EMAILS', {}, /buscar_ferramenta/],
  ]) {
    const r = await pedir('tools/call', { name, arguments: args });
    assert.equal(r.result.isError, true, name); assert.match(r.result.content[0].text, erro);
  }
  assert.equal(chamadas.filter(c => c.name === 'COMPOSIO_MULTI_EXECUTE_TOOL').length, 0);
  assert.ok(chamadas.length - antes <= 1); // no máximo a busca das definições
});

test('sem o modo busca o protocolo segue o de antes: uma tool por ação, sem instrução', async () => {
  const { leituras, chamadas } = sandbox(['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL']);
  const pedir = rpc(criarServidor({ leituras }));
  const ini = await pedir('initialize', {});
  assert.equal(ini.result.instructions, undefined);
  assert.deepEqual((await pedir('tools/list', {})).result.tools.map(t => t.name), ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL']);
  await pedir('tools/call', { name: 'GMAIL_FETCH_EMAILS', arguments: { conta: 'pessoal1' } });
  assert.equal(chamadas.at(-1).args.tools[0].account, 'ca_aaa');
  const fora = await pedir('tools/call', { name: 'buscar_ferramenta', arguments: { consulta: 'x' } });
  assert.equal(fora.result.isError, true);
  assert.deepEqual((await pedir('outro', {})).error.code, -32601);
});
