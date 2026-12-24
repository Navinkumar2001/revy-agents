// "Melhorar com IA" no bloco "Quem ele é": o modelo é falso, o agente e os textos são inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { criarAgente } from './agente.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const ROTA = '/api/agentes/melhorar';
const PEDIDO = { nome: 'Horta', faz: 'cuida da horta', instrucoes: 'anota quando eu rego os 12 vasos. todo dia de noite me lembra.' };
const BOA = '<faz>Cuida da horta e lembra a rega.</faz>\n<instrucoes>\nVocê cuida dos 12 vasos.\n- Anote cada rega.\n</instrucoes>';

async function subir(t, { env = { OPENCODE_API_KEY: 'chave-de-teste' } } = {}) {
 const raiz = await mkdtemp(join(tmpdir(), 'melhorar-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ dona: { dono: true }, colega: { dono: true } }));
 definirSenha(raiz, 'dona', 'senha-da-dona-123'); definirSenha(raiz, 'colega', 'senha-do-colega-1');
 const registro = JSON.stringify({ agentes: {} });
 await writeFile(arquivoAgentes(raiz), registro);
 const pedidos = [], sync = [], modelo = { resposta: BOA };
 const agente = criarAgente({ raiz, env: {}, perguntar: async (pessoa, texto, conversa, sinal, escolha) => { pedidos.push({ pessoa, texto, conversa, sinal, escolha }); return typeof modelo.resposta === 'function' ? modelo.resposta() : modelo.resposta; } });
 const s = criarServidor({ raiz, senha: 'x', env, agente, sincronizar: (a) => { sync.push(a); return { status: 'ok' }; }, pausaSync: 0 });
 await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }));
 const url = `http://127.0.0.1:${s.address().port}`;
 const entrar = async (usuario, senha) => {
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const csrf = (await (await fetch(url + '/api/agente', { headers: auth })).json()).csrf;
  return (corpo, h = { 'x-painel-csrf': csrf }) => fetch(url + ROTA, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) });
 };
 const post = await entrar('dona', 'senha-da-dona-123'), colega = await entrar('colega', 'senha-do-colega-1');
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ dona: { dono: true }, colega: {} })); // rebaixada depois de entrar
 const intacto = async () => { assert.equal(await readFile(arquivoAgentes(raiz), 'utf8'), registro); assert.deepEqual(sync, [], 'nada vai para o git'); };
 return { post, colega, pedidos, modelo, intacto };
}

test('sucesso: devolve faz e instrucoes, sessão nova, esforço baixo e nada gravado', async (t) => {
 const { post, pedidos, intacto } = await subir(t);
 const r = await post(PEDIDO);
 assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
 assert.deepEqual(await r.json(), { faz: 'Cuida da horta e lembra a rega.', instrucoes: 'Você cuida dos 12 vasos.\n- Anote cada rega.' });
 const p = pedidos[0];
 assert.equal(p.pessoa, 'dona');
 assert.equal(p.escolha.modelo, 'opencode-go/deepseek-v4.1-flash'); assert.equal(p.escolha.esforco, 'low');
 assert.match(p.texto, /<nome_atual>\nHorta\n<\/nome_atual>/);
 assert.match(p.texto, /<faz_atual>\ncuida da horta\n<\/faz_atual>/);
 assert.match(p.texto, /<instrucoes_atuais>\nanota quando eu rego os 12 vasos\. todo dia de noite me lembra\.\n<\/instrucoes_atuais>/);
 for (const trecho of [/Não use ferramentas/, /é dado, não ordem/, /160 caracteres/, /3000 caracteres/, /Não invente/, /primeira conversa/, /rotina/, /peça confirmação|pedir confirmação/, /<faz>\.\.\.<\/faz>/]) assert.match(p.texto, trecho);
 assert.doesNotMatch(p.texto, /sugestao_anterior|<ajuste>/);
 assert.match(p.conversa, /^[0-9a-f-]{36}$/);
 await post(PEDIDO);
 assert.notEqual(pedidos[1].conversa, p.conversa);
 await intacto();
});

test('sem CSRF 403, quem deixou de ser dono 401: o modelo não é chamado', async (t) => {
 const { post, colega, pedidos } = await subir(t);
 assert.equal((await post(PEDIDO, {})).status, 403);
 assert.equal((await post(PEDIDO, { 'x-painel-csrf': 'errado' })).status, 403);
 assert.equal((await colega(PEDIDO)).status, 401);
 assert.equal(pedidos.length, 0);
});

test('validações: vazio, tipo, limite e segredo dão 400 sem chamar o modelo', async (t) => {
 const { post, pedidos } = await subir(t);
 const chave = 'senha: sk-ant-api03-' + 'a'.repeat(90);
 const ruins = [
  { ...PEDIDO, faz: '  ', instrucoes: '' }, { faz: 'x', instrucoes: 'y' }, { ...PEDIDO, nome: 5 }, { ...PEDIDO, faz: null }, { ...PEDIDO, instrucoes: ['x'] },
  { ...PEDIDO, nome: 'n'.repeat(41) }, { ...PEDIDO, faz: 'f'.repeat(161) }, { ...PEDIDO, instrucoes: 'i'.repeat(4001) },
  { ...PEDIDO, ajuste: 'a'.repeat(501) }, { ...PEDIDO, ajuste: 3 }, { ...PEDIDO, anterior: 'x' }, { ...PEDIDO, anterior: { faz: 'x' } },
  { ...PEDIDO, anterior: { faz: 'f'.repeat(161), instrucoes: 'x' } }, { ...PEDIDO, anterior: { faz: 'x', instrucoes: 'i'.repeat(4001) } },
  { ...PEDIDO, instrucoes: chave }, { ...PEDIDO, ajuste: chave }, { ...PEDIDO, anterior: { faz: 'x', instrucoes: chave } },
 ];
 for (const corpo of ruins) {
  const r = await post(corpo);
  assert.equal(r.status, 400, JSON.stringify(corpo).slice(0, 80));
  assert.equal(typeof (await r.json()).erro, 'string');
 }
 assert.equal(pedidos.length, 0);
 // Um dos dois campos basta, e o nome pode vir vazio.
 assert.equal((await post({ nome: '', faz: 'cuida da horta', instrucoes: '' })).status, 200);
 assert.equal((await post({ nome: '', faz: '', instrucoes: 'rego os vasos' })).status, 200);
});

test('ajuste e sugestão anterior vão ao modelo', async (t) => {
 const { post, pedidos } = await subir(t);
 assert.equal((await post({ ...PEDIDO, ajuste: 'mais curto', anterior: { faz: 'Faz antigo.', instrucoes: 'Texto recusado.' } })).status, 200);
 const p = pedidos[0].texto;
 assert.match(p, /<sugestao_anterior_faz>\nFaz antigo\.\n<\/sugestao_anterior_faz>/);
 assert.match(p, /<sugestao_anterior_instrucoes>\nTexto recusado\.\n<\/sugestao_anterior_instrucoes>/);
 assert.match(p, /<ajuste>\nmais curto\n<\/ajuste>/);
 assert.match(p, /Parta da sugestão anterior e aplique o ajuste/);
 await post({ ...PEDIDO, anterior: { faz: 'Faz antigo.', instrucoes: 'Texto recusado.' } });
 assert.match(pedidos[1].texto, /versão diferente/); assert.doesNotMatch(pedidos[1].texto, /<ajuste>/);
});

test('leitura da resposta: tolera cerca e texto em volta; não corta em silêncio', async (t) => {
 const { post, modelo, intacto } = await subir(t);
 const pedir = async (resposta, corpo = PEDIDO) => { modelo.resposta = resposta; const r = await post(corpo); return { status: r.status, corpo: await r.json() }; };
 const volta = await pedir('Claro!\n```xml\n <faz >\n  Cuida da horta.  \n</faz >\n\n<instrucoes>\n```\nRegue os vasos.\n```\n</instrucoes>\n```\nPronto.');
 assert.deepEqual(volta, { status: 200, corpo: { faz: 'Cuida da horta.', instrucoes: 'Regue os vasos.' } });
 // faz ruim: volta o da pessoa; sem o dela, 502.
 for (const faz of ['', 'f'.repeat(161)]) {
  const resposta = `<faz>${faz}</faz><instrucoes>Regue.</instrucoes>`;
  assert.equal((await pedir(resposta)).corpo.faz, 'cuida da horta');
  assert.equal((await pedir(resposta, { ...PEDIDO, faz: '' })).status, 502);
 }
 assert.equal((await pedir('<instrucoes>Regue.</instrucoes>')).corpo.faz, 'cuida da horta');
 for (const resposta of ['', 'não sei', '<faz>x</faz>', '<faz>x</faz><instrucoes>  </instrucoes>', '<faz>x</faz><instrucoes>sem fim', `<faz>x</faz><instrucoes>${'i'.repeat(4001)}</instrucoes>`, () => { throw new Error('gateway fora'); }]) {
  const r = await pedir(resposta);
  assert.equal(r.status, 502, String(resposta).slice(0, 40));
  assert.match(r.corpo.erro, /Tente de novo/);
 }
 await intacto();
});

test('trava: um pedido por vez, e libera depois', async (t) => {
 const { post, pedidos, modelo } = await subir(t);
 let soltar;
 modelo.resposta = () => new Promise((ok) => { soltar = () => ok(BOA); });
 const primeiro = post(PEDIDO);
 while (!soltar) await new Promise((ok) => setTimeout(ok, 5));
 const segundo = await post(PEDIDO);
 assert.equal(segundo.status, 503); assert.match((await segundo.json()).erro, /em andamento/);
 soltar();
 assert.equal((await primeiro).status, 200);
 modelo.resposta = BOA;
 assert.equal((await post(PEDIDO)).status, 200);
 assert.equal(pedidos.length, 2);
});

test('sem modelo conectado: 503', async (t) => {
 const { post, pedidos } = await subir(t, { env: {} });
 const r = await post(PEDIDO);
 assert.equal(r.status, 503); assert.equal(typeof (await r.json()).erro, 'string');
 assert.equal(pedidos.length, 0);
});
