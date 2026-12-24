import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { filaDe, proporEdicao, pendentes, usarFila } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { lerErros } from '../../ops/comum/erros.mjs';
import { criarServidor } from './server.mjs';
import { CONECTE_UM_MODELO, CONECTE_PELO_APP, FALTA_CHAVE_PELO_APP } from '../../ops/agente/modelo.mjs';
import { arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { FIM_DO_TURNO, FORMATO_DA_FALA } from '../../ops/agente/formato-da-fala.mjs';
import { MARCA_DO_PAINEL, MARCA_DO_DONO } from '../publico/formato-do-painel.mjs';

const NOTA = '[Painel: pode usar markdown — títulos curtos, listas e tabelas para números. Comece pelo resumo em uma linha.]';
const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
async function fixture(t, { pessoas = { ana: { dono: true }, bia: {} } } = {}) {
 const raiz = await mkdtemp(join(tmpdir(), 'agente-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await mkdir(join(raiz, 'Skills/anotar'), { recursive: true });
 await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas));
 await writeFile(join(raiz, 'SKILLS.md'), '| Skill | Quando |\n|---|---|\n| `anotar` | anotar |\n');
 await writeFile(join(raiz, 'Skills/anotar/SKILL.md'), '# Anotar\n');
 await writeFile(join(raiz, 'MEMORY.md'), '# Fatos\n');
 usarFila(raiz, filaEmMemoria());
 return raiz;
}
// A Revy também recebe o formato do painel (opções e rotina) junto da mensagem, como todo agente: as notas abaixo são
// conferidas sem ele, e o teste de cima confere que ele vai.
const FORMATO = `${MARCA_DO_PAINEL}\n${FORMATO_DA_FALA}\n\n${FIM_DO_TURNO}\n\n${MARCA_DO_DONO}\n`;
const semFormato = (texto) => typeof texto === 'string' ? texto.replace(FORMATO, '') : texto;
async function subir(t, raiz, opcoes = {}) {
 const chamadas = [], sync = [];
 const perguntar = opcoes.perguntar ?? (async (...a) => { chamadas.push([a[0], semFormato(a[1]), ...a.slice(2)]); return 'Oi, dono.'; });
 const sincronizar = opcoes.sincronizar ?? ((a) => { sync.push(a); return { status: 'ok' }; });
 const s = criarServidor({ raiz, senha: 'x', agente: opcoes.agente ?? (await import('./agente.mjs')).criarAgente({ raiz, perguntar, env: opcoes.env ?? {} }), sincronizar, pausaSync: 0, env: { OPENCODE_API_KEY: 'chave-de-teste' } });
 await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
 const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
 const csrf = (await (await fetch(url + '/api/agente', { headers: auth })).json()).csrf;
 const post = (rota, corpo, h = { 'x-painel-csrf': csrf }) => fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) });
 const get = rota => fetch(url + rota, { headers: auth });
 return { url, auth, csrf, post, get, chamadas, sync, perguntar };
}

test('rotas novas recusam sem sessão, sem CSRF e com origem de fora', async t => {
 const raiz = await fixture(t); const { url, post, get } = await subir(t, raiz);
 for (const r of ['/api/agente', '/api/fila']) assert.equal((await fetch(url + r)).status, 401);
 for (const r of ['/api/agente/mensagem', '/api/fila/aprovar', '/api/fila/recusar']) {
  const semSessao = await fetch(url + r, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(semSessao.status, 401, r);
  assert.equal((await post(r, {}, {})).status, 403, r);
  assert.equal((await post(r, {}, { 'x-painel-csrf': (await (await get('/api/agente')).json()).csrf, origin: 'https://evil.invalid' })).status, 403, r);
 }
});

test('mensagem chega ao agente com perfil do dono, conversa e prefixo de skill', async t => {
 const raiz = await fixture(t); const { post, get, chamadas } = await subir(t, raiz);
 const estado = await (await get('/api/agente')).json();
 assert.deepEqual(estado.agente, { disponivel: true, dono: 'ana', donoNome: 'Ana', motivo: null, aviso: null });
 const r = await post('/api/agente/mensagem', { texto: 'Olá', conversa: CONVERSA });
 assert.equal(r.status, 200); const corpo = await r.json(); assert.equal(corpo.mensagem, 'Oi, dono.'); assert.deepEqual(corpo.escolha, { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' });
 assert.deepEqual(chamadas[0].slice(0, 3), ['ana', `${NOTA}\nOlá`, CONVERSA]); assert.ok(chamadas[0][3] instanceof AbortSignal);
 await post('/api/agente/mensagem', { texto: 'Melhore', conversa: CONVERSA, skill: 'anotar' });
 assert.equal(chamadas[1][1], `${NOTA}\n[Painel: o dono está com a skill \`anotar\` aberta, arquivo Skills/anotar/SKILL.md.]\n\nMelhore`);
 await post('/api/agente/mensagem', { texto: 'Anote isto', conversa: CONVERSA, skill: 'anotar', chamada: true });
 assert.equal(chamadas[2][1], `${NOTA}\n[Painel: o dono chamou a skill \`anotar\`. Siga Skills/anotar/SKILL.md.]\n\nAnote isto`);
});

// Agentes iguais: a Revy recebe o formato do painel como os outros; o limite de 4000 é do que o dono escreveu, não da instrução.
test('Revy: o pedido leva o formato do painel antes da mensagem; 4000 caracteres do dono passam, 4001 não', async t => {
 const raiz = await fixture(t), brutas = [];
 const { post } = await subir(t, raiz, { perguntar: async (...a) => { brutas.push(a[1]); return 'ok'; } });
 assert.equal((await post('/api/agente/mensagem', { texto: 'Olá', conversa: CONVERSA })).status, 200);
 assert.equal(brutas[0], `${NOTA}\n${FORMATO}Olá`);
 assert.equal((await post('/api/agente/mensagem', { texto: 'a'.repeat(4000), conversa: CONVERSA })).status, 200);
 assert.equal((await post('/api/agente/mensagem', { texto: 'a'.repeat(4001), conversa: CONVERSA })).status, 400);
 assert.equal(brutas.length, 2);
});

test('/api/skills/lista traz nome e descrição de cada skill do índice', async t => {
 const raiz = await fixture(t);
 await writeFile(join(raiz, 'Skills/anotar/SKILL.md'), '---\nname: anotar\ndescription: Anota preferência da pessoa.\n---\n# Anotar\n');
 const { get } = await subir(t, raiz);
 const r = await get('/api/skills/lista');
 assert.equal(r.status, 200); assert.deepEqual((await r.json()).skills, [{ nome: 'anotar', titulo: 'Anotar', descricao: 'Anota preferência da pessoa.' }]);
});

test('criação pelo painel: o agente recebe nome, horário e a tool a usar', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 const r = await post('/api/agente/mensagem', { texto: 'Resuma as horas', conversa: CONVERSA, criar: { tipo: 'rotina', nome: ' Resumo da semana ', horario: '0  17 * * 5' } });
 assert.equal(r.status, 200);
 assert.match(chamadas[0][1], /^\[Painel: pode usar markdown[^\n]*\n\[Painel: o dono quer criar a rotina "Resumo da semana", no horário cron `0 17 \* \* 5`.*propor_cron.*\]\n\nResuma as horas$/s);
 await post('/api/agente/mensagem', { texto: 'Serve para atas', conversa: CONVERSA, criar: { tipo: 'skill', nome: 'ata-de-reuniao' } });
 assert.match(chamadas[1][1], /^\[Painel: pode usar markdown[^\n]*\n\[Painel: o dono quer criar a skill `ata-de-reuniao`.*propor_skill.*\]\n\nServe para atas$/s);
});

test('criação inválida volta 400 e não chama o agente', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 const rotina = { tipo: 'rotina', nome: 'Resumo', horario: '0 8 * * 1-5' };
 for (const criar of ['rotina', [], { tipo: 'outra', nome: 'x' }, { ...rotina, nome: ' ' }, { ...rotina, nome: 'x'.repeat(61) }, { ...rotina, nome: 'um\ndois' }, { ...rotina, nome: 'a"b' }, { ...rotina, horario: '0 8 * *' }, { ...rotina, horario: undefined },
  { tipo: 'skill', nome: 'Com Espaço' }, { tipo: 'skill', nome: '../x' }, { tipo: 'skill', nome: 'a'.repeat(65) }, { tipo: 'skill', nome: 'anotar' }]) {
  const r = await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, criar }); assert.equal(r.status, 400, JSON.stringify(criar).slice(0, 60));
 }
 assert.equal(chamadas.length, 0);
});

test('mensagem inválida volta 400', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 for (const c of [{ texto: '', conversa: CONVERSA }, { texto: 'a'.repeat(4001), conversa: CONVERSA }, { texto: 5, conversa: CONVERSA }, { texto: 'sk-' + 'a'.repeat(30), conversa: CONVERSA },
  { texto: 'oi', conversa: 'x' }, { texto: 'oi', conversa: CONVERSA, skill: '../x' }, { texto: 'oi', conversa: CONVERSA, skill: 'inexistente' }]) {
  const r = await post('/api/agente/mensagem', c); assert.equal(r.status, 400, JSON.stringify(c).slice(0, 60));
 }
 assert.equal(chamadas.length, 0);
});

test('duas mensagens ao mesmo tempo na mesma conversa: uma recebe 503', async t => {
 const raiz = await fixture(t); let liberar; const espera = new Promise(r => { liberar = r; });
 const { post } = await subir(t, raiz, { perguntar: async () => { await espera; return 'ok'; } });
 const a = post('/api/agente/mensagem', { texto: 'um', conversa: CONVERSA });
 await new Promise(r => setTimeout(r, 50));
 const b = await post('/api/agente/mensagem', { texto: 'dois', conversa: CONVERSA.toUpperCase() });
 assert.equal(b.status, 503); assert.equal((await b.json()).erro, 'Esta conversa ainda está respondendo. Aguarde ou abra outra.');
 liberar(); assert.equal((await a).status, 200);
 assert.equal((await post('/api/agente/mensagem', { texto: 'tres', conversa: CONVERSA })).status, 200);
});

test('conversas diferentes respondem ao mesmo tempo', async t => {
 const raiz = await fixture(t); let liberar; const espera = new Promise(r => { liberar = r; }); const abertas = [];
 const { post } = await subir(t, raiz, { perguntar: async (pessoa, texto, conversa) => { abertas.push(conversa); await espera; return `ok ${conversa}`; } });
 const ids = [CONVERSA, randomUUID(), randomUUID()];
 const pedidos = ids.map(conversa => post('/api/agente/mensagem', { texto: 'oi', conversa }));
 for (let i = 0; i < 100 && abertas.length < ids.length; i++) await new Promise(r => setTimeout(r, 20));
 assert.equal(abertas.length, ids.length);
 liberar();
 const respostas = await Promise.all(pedidos);
 assert.deepEqual(respostas.map(r => r.status), [200, 200, 200]);
 assert.deepEqual(await Promise.all(respostas.map(async r => (await r.json()).mensagem)), ids.map(id => `ok ${id}`));
});

test('gateway falho: 502 sem vazar texto nem erro, e registra erro fixo', async t => {
 const raiz = await fixture(t);
 for (const perguntar of [async () => { throw new Error('SEGREDO_GATEWAY'); }, async () => '  ']) {
  const { post } = await subir(t, raiz, { perguntar });
  const r = await post('/api/agente/mensagem', { texto: 'MINHA_FRASE', conversa: CONVERSA }); const corpo = await r.text();
  assert.equal(r.status, 502); assert.ok(corpo.includes('O agente não conseguiu responder. Tente novamente.'));
  assert.ok(!corpo.includes('SEGREDO_GATEWAY') && !corpo.includes('MINHA_FRASE'));
 }
 const log = JSON.stringify(lerErros(raiz, {})); assert.ok(log.length > 2); assert.ok(!log.includes('SEGREDO_GATEWAY') && !log.includes('MINHA_FRASE'));
});

test('modelo fora do ar (4xx definitivo do provedor): 502 com o nome do modelo escolhido, também quando o OpenClaw põe o aviso no lugar da fala', async t => {
 const raiz = await fixture(t);
 const ember = { modelo: 'opencode-go/muse-ember-1.1', esforco: 'max' };
 const aviso = '⚠️ opencode-go/muse-ember-1.1 request failed (model not found, HTTP 410).';
 for (const perguntar of [async () => { throw new Error(aviso); }, async () => ({ texto: aviso, custo: null, modelo: null }), async () => { throw new Error('410 Model muse-ember-1.1 has been deprecated. Use muse-ember-1.2 instead.'); }]) {
  const { post } = await subir(t, raiz, { perguntar });
  const r = await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, ...ember });
  assert.equal(r.status, 502); assert.equal((await r.json()).erro, 'O Ember saiu do ar. Escolha outro no seletor.');
 }
 // 429 e 5xx não mudam: o motor repete, e o que sobra é a frase de sempre, sem nome de modelo nem "Claude".
 const { post } = await subir(t, raiz, { perguntar: async () => { throw new Error('⚠️ opencode-go/muse-ember-1.1 request failed (rate limited, HTTP 429). This is usually temporary — try again shortly.'); } });
 const r = await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, ...ember });
 assert.equal(r.status, 502); assert.equal((await r.json()).erro, 'O agente não conseguiu responder. Tente novamente.');
});

test('gateway subindo ou parado: 503 dizendo que o agente está iniciando', async t => {
 const raiz = await fixture(t);
 for (const msg of ['Gateway not reachable at ws://127.0.0.1:18789 (ECONNREFUSED).', 'Gateway not reachable at ws://127.0.0.1:18789 (ETIMEDOUT).', 'Gateway is still starting (phase: waiting for Gateway health and identity).']) {
  const { post } = await subir(t, raiz, { perguntar: async () => { throw new Error(msg); } });
  const r = await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA });
  assert.equal(r.status, 503); assert.match((await r.json()).erro, /O agente está iniciando/);
 }
});

test('sem dono marcado: agente indisponível e aprovar devolve 503', async t => {
 const raiz = await fixture(t, { pessoas: { ana: {}, bia: {} } }); const { get, post } = await subir(t, raiz);
 const e = (await (await get('/api/agente')).json()).agente;
 assert.equal(e.disponivel, false); assert.equal(e.dono, null); assert.match(e.motivo, /dono/);
 assert.equal((await post('/api/fila/aprovar', { id: 'x' })).status, 503);
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA })).status, 503);
});

test('andamento mostra só o texto do dono; o gateway recebe a instrução do painel junto', async t => {
 const raiz = await fixture(t);
 const { criarAgente } = await import('./agente.mjs');
 const { comFormatoDoPainel } = await import('./apresentacao.mjs');
 let soltar, recebido;
 const ag = criarAgente({ raiz, perguntar: (pessoa, texto) => new Promise(ok => { recebido = texto; soltar = () => ok('Feito.'); }), env: {} });
 const turno = ag.enviar({ texto: comFormatoDoPainel('quanto falta fechar?'), conversa: CONVERSA });
 for (let i = 0; i < 100 && !soltar; i++) await new Promise(r => setTimeout(r, 10));
 assert.equal(ag.andamento()[0].texto, 'quanto falta fechar?');
 assert.match(recebido, /\[Instrução do painel, não é do dono\][\s\S]*\[Mensagem do dono\]\nquanto falta fechar\?$/);
 soltar(); await turno;
});

test('andamento leva o modelo e o esforço do turno, para a página recarregada reabrir como estava', async t => {
 const raiz = await fixture(t);
 const { criarAgente } = await import('./agente.mjs');
 let soltar;
 const ag = criarAgente({ raiz, perguntar: () => new Promise(ok => { soltar = () => ok('Feito.'); }), env: {} });
 const turno = ag.enviar({ texto: 'isso demora', conversa: CONVERSA, escolha: { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' } });
 for (let i = 0; i < 100 && !soltar; i++) await new Promise(r => setTimeout(r, 10));
 assert.deepEqual(ag.andamento().map(({ conversa, modelo, esforco }) => ({ conversa, modelo, esforco })), [{ conversa: CONVERSA, modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' }]);
 soltar(); await turno;
 // Sem escolha (o padrão do painel), os campos não aparecem.
 soltar = null; const outro = ag.enviar({ texto: 'isso demora', conversa: CONVERSA });
 for (let i = 0; i < 100 && !soltar; i++) await new Promise(r => setTimeout(r, 10));
 assert.deepEqual(Object.keys(ag.andamento()[0]).sort(), ['conversa', 'desde', 'texto']);
 soltar(); await outro;
});

test('PAINEL_DONO escolhe entre vários; sem .env fica indisponível', async t => {
 const raiz = await fixture(t, { pessoas: { ana: { dono: true }, bia: { dono: true } } });
 const { criarAgente } = await import('./agente.mjs');
 assert.equal(criarAgente({ raiz, perguntar: async () => 'x', env: {} }).estado().disponivel, false);
 assert.match(criarAgente({ raiz, perguntar: async () => 'x', env: {} }).estado().motivo, /PAINEL_DONO/);
 assert.equal(criarAgente({ raiz, perguntar: async () => 'x', env: { PAINEL_DONO: 'bia' } }).estado().dono, 'bia');
 assert.equal(criarAgente({ raiz, perguntar: async () => 'x', env: { PAINEL_DONO: 'zed' } }).estado().disponivel, false);
 const unico = await fixture(t);
 assert.match(criarAgente({ raiz: unico, env: {} }).estado().motivo, /\.env/);
 await writeFile(join(unico, '.env'), 'X=1'); assert.equal(criarAgente({ raiz: unico, env: {} }).estado().disponivel, true);
 assert.equal(criarAgente({ raiz: unico, env: {} }).estado().aviso, CONECTE_UM_MODELO);
 assert.equal(criarAgente({ raiz: unico, env: { OPENCODE_API_KEY: 'x' } }).estado().aviso, null);
 await assert.rejects(criarAgente({ raiz: unico, env: {} }).enviar({ texto: 'oi', conversa: randomUUID() }), (e) => e.status === 503 && e.message === CONECTE_UM_MODELO);
 assert.equal(criarAgente({ raiz: unico, env: {} }).cancelar({ conversa: randomUUID() }), false);
});

test('fila mostra atual/mudou, aprova edição, recusa, e detecta arquivo mudado', async t => {
 const raiz = await fixture(t); const { get, post, sync } = await subir(t, raiz);
 const p = await proporEdicao(raiz, { pessoa: 'ana', caminho: 'MEMORY.md', conteudo: '# Fatos\n- novo\n' });
 const primeira = await (await get('/api/fila')).json();
 let fila = primeira.pendentes;
 assert.equal(fila[0].atual, '# Fatos\n'); assert.equal(fila[0].mudou, false); assert.equal(fila[0].conteudo, '# Fatos\n- novo\n');
 const r = await post('/api/fila/aprovar', { id: p.id }); assert.equal(r.status, 200);
 const corpo = await r.json(); assert.equal(corpo.proposta.estado, 'aprovada'); assert.equal(corpo.commit, 'ok');
 assert.equal(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), '# Fatos\n- novo\n');
 assert.deepEqual(Object.keys(sync[0]).sort(), ['apenas', 'mensagem', 'raiz']); assert.equal(sync[0].mensagem, 'Update MEMORY.md'); assert.deepEqual(sync[0].apenas, ['MEMORY.md']); assert.equal(sync[0].raiz, raiz);
 const q = await proporEdicao(raiz, { pessoa: 'bia', caminho: 'MEMORY.md', conteudo: '# Outro\n' });
 await writeFile(join(raiz, 'MEMORY.md'), 'mexido\n');
 fila = (await (await get('/api/fila')).json()).pendentes; assert.equal(fila[0].mudou, true);
 const c = await post('/api/fila/aprovar', { id: q.id }); assert.equal(c.status, 409);
 assert.equal((await pendentes(raiz)).length, 1); assert.equal(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), 'mexido\n');
 assert.equal((await post('/api/fila/aprovar', { id: 'inexistente' })).status, 404);
 const z = await post('/api/fila/recusar', { id: q.id, motivo: 'não' }); assert.equal(z.status, 200);
 assert.equal((await z.json()).estado, 'recusada');
 assert.equal(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), 'mexido\n'); assert.equal((await pendentes(raiz)).length, 0);
});

test('sync que lança não desfaz a aprovação', async t => {
 const raiz = await fixture(t); const { post } = await subir(t, raiz, { sincronizar: () => { throw new Error('boom'); } });
 const p = await proporEdicao(raiz, { pessoa: 'bia', caminho: 'MEMORY.md', conteudo: '# Z\n' });
 const r = await post('/api/fila/aprovar', { id: p.id }); assert.equal(r.status, 200); assert.equal((await r.json()).commit, 'falhou');
 assert.equal(await readFile(join(raiz, 'MEMORY.md'), 'utf8'), '# Z\n');
});

test('/api/skills/chat não existe mais', async t => {
 const raiz = await fixture(t); const { post } = await subir(t, raiz);
 assert.equal((await post('/api/skills/chat', { skill: 'anotar' })).status, 404);
});

test('fechar a aba não para o agente; o botão de parar para e não vira falha registrada', async t => {
 const raiz = await fixture(t); const sinais = []; let liberar; const espera = new Promise(r => { liberar = r; });
 const perguntar = (pessoa, texto, conversa, sinal) => texto.endsWith('demora') ? new Promise((ok, falha) => { sinais.push(sinal); sinal.addEventListener('abort', () => falha(new Error('abortado'))); if (texto.endsWith('isso demora')) espera.then(() => ok('Feito.')); }) : Promise.resolve('Pronto.');
 const { url, auth, csrf, post, get } = await subir(t, raiz, { perguntar });
 const lenta = (texto, signal) => fetch(url + '/api/agente/mensagem', { method: 'POST', signal, headers: { ...auth, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ texto, conversa: CONVERSA }) });
 // A aba fecha no meio: o turno segue, aparece em andamento com a pergunta e termina sozinho.
 const fechou = new AbortController();
 const primeira = lenta('isso demora', fechou.signal).catch(e => e.name);
 for (let i = 0; i < 100 && !sinais.length; i++) await new Promise(r => setTimeout(r, 20));
 fechou.abort(); assert.equal(await primeira, 'AbortError');
 await new Promise(r => setTimeout(r, 50));
 assert.equal(sinais[0].aborted, false);
 const { andamento } = await (await get('/api/agente/andamento')).json();
 assert.deepEqual(andamento.map(a => [a.conversa, a.texto]), [[CONVERSA, 'isso demora']]);
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA })).status, 503);
 liberar();
 for (let i = 0; i < 100 && (await (await get('/api/agente/andamento')).json()).andamento.length; i++) await new Promise(r => setTimeout(r, 20));
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA })).status, 200);
 // O botão de parar corta o turno: a página recebe a resposta como parada e o agente fica livre.
 const segunda = lenta('outra demora');
 for (let i = 0; i < 100 && sinais.length < 2; i++) await new Promise(r => setTimeout(r, 20));
 assert.deepEqual(await (await post('/api/agente/cancelar', { conversa: CONVERSA })).json(), { cancelado: true });
 const parada = await segunda; assert.equal(parada.status, 200); assert.equal((await parada.json()).parado, true); assert.equal(sinais[1].aborted, true);
 assert.deepEqual(await (await post('/api/agente/cancelar', { conversa: CONVERSA })).json(), { cancelado: false });
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA })).status, 200);
 assert.deepEqual(readdirSync(join(raiz, 'estado')).filter(n => n.startsWith('erros-')), []);
});

test('aprovação espera o sync assíncrono e tenta de novo enquanto a trava está ocupada', async t => {
 const raiz = await fixture(t); let chamadas = 0;
 const sincronizar = async () => { chamadas++; await new Promise(r => setTimeout(r, 5)); return { status: chamadas < 3 ? 'ocupado' : 'ok' }; };
 const { post } = await subir(t, raiz, { sincronizar });
 const p = await proporEdicao(raiz, { pessoa: 'bia', caminho: 'MEMORY.md', conteudo: '# Fatos\n- novo\n' });
 const r = await post('/api/fila/aprovar', { id: p.id }); assert.equal(r.status, 200);
 assert.equal((await r.json()).commit, 'ok'); assert.equal(chamadas, 3);
});

test('conversa de projeto: a nota do projeto entra antes do pedido, com a obra quando há', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 await mkdir(join(raiz, 'Projects/casa-lima'), { recursive: true });
 await writeFile(join(raiz, 'Projects/casa-lima/projeto.json'), JSON.stringify({ nome: 'Casa Lima', descricao: '', icone: 'C', cor: '#112233', obra: 'Obra Lima', colaboradores: [], criado: '2026-10-18' }));
 await mkdir(join(raiz, 'Projects/sem-obra'), { recursive: true });
 await writeFile(join(raiz, 'Projects/sem-obra/projeto.json'), JSON.stringify({ nome: 'Sem Obra', descricao: '', icone: 'S', cor: '#112233', obra: null, colaboradores: [], criado: '2026-10-18' }));
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto: 'casa-lima' })).status, 200);
 assert.equal(chamadas[0][1], `${NOTA}\n[Painel: esta conversa é do projeto "Casa Lima" (Projects/casa-lima/). Antes de responder, leia Projects/casa-lima/INSTRUCOES.md e use os arquivos em Projects/casa-lima/arquivos/ quando o pedido tocar neles. Fatos novos do projeto vão por brain__propor para Projects/casa-lima/MEMORY.md.]\n\noi`);
 await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto: 'sem-obra' });
 assert.ok(chamadas[1][1].includes('tocar neles. Fatos novos'));
 });

test('conversa de projeto com skills: a nota lista os nomes e manda abrir o SKILL.md', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 await mkdir(join(raiz, 'Projects/casa-lima'), { recursive: true });
 await writeFile(join(raiz, 'Projects/casa-lima/projeto.json'), JSON.stringify({ nome: 'Casa Lima', descricao: '', icone: 'C', cor: '#112233', obra: null, colaboradores: [], skills: ['anotar', 'resumo-manha'], criado: '2026-10-18' }));
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto: 'casa-lima' })).status, 200);
 assert.equal(chamadas[0][1], `${NOTA}\n[Painel: esta conversa é do projeto "Casa Lima" (Projects/casa-lima/). Antes de responder, leia Projects/casa-lima/INSTRUCOES.md e use os arquivos em Projects/casa-lima/arquivos/ quando o pedido tocar neles. Skills do projeto: \`anotar\`, \`resumo-manha\`. Quando o pedido tocar nelas, abra Skills/<nome>/SKILL.md na pasta da Revy. Fatos novos do projeto vão por brain__propor para Projects/casa-lima/MEMORY.md.]\n\noi`);
 const [nota] = chamadas[0][1].split('\n').filter(l => l.startsWith('[Painel: esta conversa'));
 assert.ok(nota.endsWith(']'), 'nota do projeto em uma linha só');
});

test('conversa de projeto com fontes: a nota lista tipo e url e manda consultar', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 await mkdir(join(raiz, 'Projects/casa-lima'), { recursive: true });
 await writeFile(join(raiz, 'Projects/casa-lima/projeto.json'), JSON.stringify({ nome: 'Casa Lima', descricao: '', icone: 'C', cor: '#112233', obra: null, colaboradores: [], fontes: [{ tipo: 'notion', url: 'https://www.notion.so/casa' }, { tipo: 'whatsapp', url: 'Casa Lima' }], criado: '2026-10-18' }));
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto: 'casa-lima' })).status, 200);
 assert.equal(chamadas[0][1], `${NOTA}\n[Painel: esta conversa é do projeto "Casa Lima" (Projects/casa-lima/). Antes de responder, leia Projects/casa-lima/INSTRUCOES.md e use os arquivos em Projects/casa-lima/arquivos/ quando o pedido tocar neles. Fontes do projeto: notion: https://www.notion.so/casa, whatsapp: Casa Lima. Consulte quando o pedido tocar nelas. Fatos novos do projeto vão por brain__propor para Projects/casa-lima/MEMORY.md.]\n\noi`);
 const [nota] = chamadas[0][1].split('\n').filter(l => l.startsWith('[Painel: esta conversa'));
 assert.ok(nota.endsWith(']'), 'nota do projeto em uma linha só');
});

test('projeto sem fontes: a nota fica idêntica à de hoje', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 await mkdir(join(raiz, 'Projects/casa-lima'), { recursive: true });
 await writeFile(join(raiz, 'Projects/casa-lima/projeto.json'), JSON.stringify({ nome: 'Casa Lima', descricao: '', icone: 'C', cor: '#112233', obra: null, colaboradores: [], criado: '2026-10-18' }));
 await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto: 'casa-lima' });
 assert.equal(chamadas[0][1], `${NOTA}\n[Painel: esta conversa é do projeto "Casa Lima" (Projects/casa-lima/). Antes de responder, leia Projects/casa-lima/INSTRUCOES.md e use os arquivos em Projects/casa-lima/arquivos/ quando o pedido tocar neles. Fatos novos do projeto vão por brain__propor para Projects/casa-lima/MEMORY.md.]\n\noi`);
});

test('fontes demais ou longas: o trecho corta em ~500 caracteres e no máximo 5 fontes', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 await mkdir(join(raiz, 'Projects/muitas'), { recursive: true });
 await writeFile(join(raiz, 'Projects/muitas/projeto.json'), JSON.stringify({ nome: 'Muitas', descricao: '', icone: 'M', cor: '#112233', obra: null, colaboradores: [], fontes: Array.from({ length: 8 }, (_, i) => ({ tipo: 'web', url: `https://curta${i}.com` })), criado: '2026-10-18' }));
 await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto: 'muitas' });
 assert.ok(chamadas[0][1].includes('web: https://curta4.com'), 'a quinta entra');
 assert.ok(!chamadas[0][1].includes('curta5'), 'a sexta não entra');
 const longa = i => 'https://' + i + 'x'.repeat(291);
 await mkdir(join(raiz, 'Projects/longas'), { recursive: true });
 await writeFile(join(raiz, 'Projects/longas/projeto.json'), JSON.stringify({ nome: 'Longas', descricao: '', icone: 'L', cor: '#112233', obra: null, colaboradores: [], fontes: [0, 1, 2].map(i => ({ tipo: 'web', url: longa(i) })), criado: '2026-10-18' }));
 await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto: 'longas' });
 assert.ok(chamadas[1][1].includes(longa(0)), 'a primeira entra');
 assert.ok(!chamadas[1][1].includes(longa(1)), 'a segunda já estoura o teto');
 assert.ok(chamadas[1][1].split(' Fontes do projeto: ')[1].split('. Consulte')[0].length <= 500);
});

test('projeto que não existe volta 400 e não chama o agente', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 for (const projeto of ['nao-existe', '../x', 5, '']) assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, projeto })).status, 400);
 assert.equal(chamadas.length, 0);
});

test('criação de rotina dentro de projeto pede propor_cron com o projeto', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 await mkdir(join(raiz, 'Projects/casa-lima'), { recursive: true });
 await writeFile(join(raiz, 'Projects/casa-lima/projeto.json'), JSON.stringify({ nome: 'Casa Lima', descricao: '', icone: 'C', cor: '#112233', obra: null, colaboradores: [], criado: '2026-10-18' }));
 const r = await post('/api/agente/mensagem', { texto: 'Resuma a obra', conversa: CONVERSA, criar: { tipo: 'rotina', nome: 'Resumo da obra', horario: '0 17 * * 5' }, projeto: 'casa-lima' });
 assert.equal(r.status, 200);
 const pedido = chamadas[0][1];
 assert.match(pedido, /propor_cron[^\n]*projeto: "casa-lima"/);
 assert.ok(pedido.indexOf('[Painel: esta conversa é do projeto') < pedido.indexOf('[Painel: o dono quer criar a rotina'));
 await post('/api/agente/mensagem', { texto: 'Fora de projeto', conversa: CONVERSA, criar: { tipo: 'rotina', nome: 'Resumo', horario: '0 8 * * 1-5' } });
 assert.doesNotMatch(chamadas[1][1], /projeto:/);
});

test('pessoa da sessão: estado do perfil dela, que precisa ser dono; uma resposta por vez para cada pessoa', async t => {
 const raiz = await fixture(t, { pessoas: { ana: { dono: true }, bia: { dono: true }, caio: {} } });
 const { criarAgente } = await import('./agente.mjs');
 const soltar = {}; const perguntar = (pessoa) => new Promise(ok => { soltar[pessoa] = () => ok(`oi, ${pessoa}`); });
 const agente = criarAgente({ raiz, perguntar, env: {} });
 assert.equal(agente.estado('bia').dono, 'bia');
 assert.equal(agente.estado('caio').disponivel, false); assert.match(agente.estado('caio').motivo, /caio não é dono/);
 const daAna = agente.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
 await assert.rejects(agente.enviar({ texto: 'de novo', conversa: CONVERSA, pessoa: 'ana' }), /respondendo/);
 const daBia = agente.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'bia' });
 await new Promise(r => setImmediate(r)); soltar.ana(); soltar.bia();
 assert.equal((await daAna).mensagem, 'oi, ana'); assert.equal((await daBia).mensagem, 'oi, bia');
});

test('botão de navegador: a nota vai junto; "meu" pelo túnel vira o PC do escritório; valor estranho é 400', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 const { post, chamadas } = await subir(t, raiz);
 assert.equal((await post('/api/agente/mensagem', { texto: 'abre o site', conversa: CONVERSA, navegador: 'escritorio' })).status, 200);
 assert.match(chamadas.at(-1)[1], /\[Navegador: se usar o navegador, quem pediu acompanha só pelo painel\./);
 assert.equal((await post('/api/agente/mensagem', { texto: 'abre', conversa: CONVERSA, navegador: 'meu' })).status, 200);
 assert.match(chamadas.at(-1)[1], /\[Navegador: quem pediu está diante do Chrome/);
 assert.equal((await post('/api/agente/mensagem', { texto: 'abre', conversa: CONVERSA, navegador: 'outro' })).status, 400);
});

test('modelo da conversa: vai ao gateway; Claude no teto do mês volta ao DeepSeek e avisa; modelo sem chave é 400', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 const env = { ANTHROPIC_API_KEY: 'k', OPENCODE_API_KEY: 'k' }, chamadas = [], registros = [];
 let claudeMes = 0;
 const perguntar = async (...a) => { chamadas.push(a); return { texto: 'ok', custo: 0.002, modelo: a[4]?.modelo }; };
 const gastos = { resumo: async () => ({ mes: claudeMes, claudeMes, conversa: 0 }), registrar: async r => registros.push(r) };
 const s = criarServidor({ raiz, senha: 'x', env, gastos, agente: (await import('./agente.mjs')).criarAgente({ raiz, perguntar, env }) });
 await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const cookie = (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) })).headers.get('set-cookie').split(';')[0];
 const estado = await (await fetch(url + '/api/agente', { headers: { cookie } })).json();
 assert.deepEqual(estado.padrao, { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' });
 const post = corpo => fetch(url + '/api/agente/mensagem', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': estado.csrf }, body: JSON.stringify({ texto: 'oi', conversa: CONVERSA, ...corpo }) });
 const r1 = await (await post({ modelo: 'anthropic/claude-haiku-5-5', esforco: 'low' })).json();
 assert.deepEqual(chamadas.at(-1)[4], { modelo: 'anthropic/claude-haiku-5-5', esforco: 'low' }); assert.equal(r1.custo, 0.002); assert.equal(r1.aviso, undefined);
 assert.deepEqual(registros.at(-1), { pessoa: 'ana', conversa: CONVERSA, modelo: 'anthropic/claude-haiku-5-5', custo: 0.002 });
 claudeMes = 100;
 const r2 = await (await post({ modelo: 'anthropic/claude-haiku-5-5', esforco: 'low' })).json();
 assert.deepEqual(chamadas.at(-1)[4], { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' }); assert.match(r2.aviso, /teto de US\$ 100/);
 assert.equal((await post({ modelo: 'anthropic/claude-nada' })).status, 400);
});
test('só o Claude conectado: o padrão é o Sonnet; no teto ou com o banco fora recusa em vez de responder com o Claude; nenhum conectado pede para conectar', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 const chamadas = [];
 let resumo = async () => ({ mes: 100, claudeMes: 100, conversa: 0 });
 const perguntar = async (...a) => { chamadas.push(a); return { texto: 'ok', custo: 0, modelo: a[4]?.modelo }; };
 const gastos = { resumo: (...a) => resumo(...a), registrar: async () => {} };
 const subirCom = async env => {
  const s = criarServidor({ raiz, senha: 'x', env, gastos, agente: (await import('./agente.mjs')).criarAgente({ raiz, perguntar, env }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const cookie = (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) })).headers.get('set-cookie').split(';')[0];
  const estado = await (await fetch(url + '/api/agente', { headers: { cookie } })).json();
  const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': estado.csrf }, body: JSON.stringify(corpo) });
  return { estado, post };
 };
 const { estado, post } = await subirCom({ ANTHROPIC_API_KEY: 'k' });
 assert.deepEqual(estado.padrao, { modelo: 'anthropic/claude-sonnet-5-5', esforco: 'high' });
 const noTeto = await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA });
 assert.equal(noTeto.status, 429); assert.equal((await noTeto.json()).erro, 'O Claude chegou ao teto de US$ 100 deste mês.');
 resumo = async () => { throw new Error('banco fora'); };
 const semBanco = await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA });
 assert.equal(semBanco.status, 503); assert.equal((await semBanco.json()).erro, 'Não consegui conferir o gasto do Claude (banco fora do ar).');
 assert.equal(chamadas.length, 0);
 const nenhum = await subirCom({});
 assert.equal(nenhum.estado.padrao, null);
 const semModelo = await nenhum.post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA });
 assert.equal(semModelo.status, 503); assert.equal((await semModelo.json()).erro, CONECTE_UM_MODELO);
 const melhorar = await nenhum.post('/api/projetos/melhorar', { texto: 'instruções' });
 assert.equal(melhorar.status, 503); assert.equal((await melhorar.json()).erro, CONECTE_UM_MODELO);
});
test('app de desktop sem chave do gateway: com o Claude Code logado o topo não avisa e o turno do gateway diz que falta só a chave', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ claudeSemTerminal: true }));
 const env = { BRAIN_SUPERVISOR: 'desktop' };
 const subirCom = async login => {
  const claudeCode = { estado: async () => ({ estado: login, dica: '' }), andamento: () => [], falhas: () => [] };
  const s = criarServidor({ raiz, senha: 'x', env, claudeCode, agente: (await import('./agente.mjs')).criarAgente({ raiz, env }) });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const cookie = (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) })).headers.get('set-cookie').split(';')[0];
  const estado = await (await fetch(url + '/api/agente', { headers: { cookie } })).json();
  const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': estado.csrf }, body: JSON.stringify(corpo) });
  return { estado, post };
 };
 const logado = await subirCom('logado');
 // O seletor só traz o Claude (sem chave, DeepSeek e Ember não aparecem); o topo fica limpo no agente comum e no Desenvolvedor.
 assert.deepEqual(logado.estado.modelos.map(m => m.ref), ['claude-code']);
 assert.equal(logado.estado.agente.aviso, null); assert.equal(logado.estado.agente.avisoSoClaudeCode, null);
 const melhorar = await logado.post('/api/projetos/melhorar', { texto: 'instruções' });
 assert.equal(melhorar.status, 503); assert.equal((await melhorar.json()).erro, FALTA_CHAVE_PELO_APP);
 const mensagem = await logado.post('/api/agente/mensagem', { texto: 'oi', conversa: randomUUID() });
 assert.equal(mensagem.status, 503); assert.equal((await mensagem.json()).erro, FALTA_CHAVE_PELO_APP);
 // Sem login e sem chave: nada roda, o texto de hoje.
 const ausente = await subirCom('ausente');
 assert.equal(ausente.estado.agente.aviso, CONECTE_PELO_APP); assert.equal(ausente.estado.agente.avisoSoClaudeCode, CONECTE_PELO_APP);
 const semNada = await ausente.post('/api/projetos/melhorar', { texto: 'instruções' });
 assert.equal((await semNada.json()).erro, CONECTE_PELO_APP);
 // Um seletor por tipo (agentes iguais): os três nomes em todo tipo, só o Claude roda, e cada um leva o aviso do topo dele.
 for (const [tipo, s] of Object.entries(logado.estado.seletores)) {
  assert.deepEqual(s.modelos.map(m => [m.nome, m.disponivel]), [['DeepSeek', false], ['Ember', false], ['Claude', true]], tipo);
  assert.equal(s.padrao.modelo, 'claude-code', tipo); assert.equal(s.aviso, null, tipo);
 }
 assert.deepEqual(Object.keys(ausente.estado.seletores), ['comum', 'desenvolvedor', 'prospeccao']);
 for (const s of Object.values(ausente.estado.seletores)) assert.equal(s.aviso, CONECTE_PELO_APP);
});

test('sinais: pergunta refeita logo depois e turno cortado viram sinal; recusar no cartão também', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 const gravados = [];
 const perguntar = async (p, texto, c, sinal) => { if (texto.includes('demora')) await new Promise((ok, falha) => sinal.addEventListener('abort', () => falha(new Error('x')))); return 'ok'; };
 const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, sinais: { registrar: async x => gravados.push(x) }, agente: (await import('./agente.mjs')).criarAgente({ raiz, perguntar, env: {} }) });
 await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const cookie = (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) })).headers.get('set-cookie').split(';')[0];
 const { csrf } = await (await fetch(url + '/api/agente', { headers: { cookie } })).json();
 const post = (texto, sinal) => fetch(url + '/api/agente/mensagem', { method: 'POST', signal: sinal, headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ texto, conversa: CONVERSA }) });
 await post('quantas horas a Carla fez na obra Moinhos?');
 await post('quantas horas a carla fez na moinhos');
 assert.equal(gravados[0].tipo, 'reformulada'); assert.equal(gravados[0].pessoa, 'ana');
 const pedido = post('isso demora muito');
 await new Promise(r => setTimeout(r, 150));
 await fetch(url + '/api/agente/cancelar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ conversa: CONVERSA }) });
 const parado = await pedido;
 assert.equal(parado.status, 200);
 assert.equal((await parado.json()).parado, true);
 assert.ok(gravados.some(g => g.tipo === 'cortado'));
});

test('/api/empresa abre arquivo .md da pasta da empresa e recusa o resto', async t => {
 const raiz = await fixture(t);
 const { get, url } = await subir(t, raiz);
 const ok = await get('/api/empresa?caminho=' + encodeURIComponent('MEMORY.md'));
 assert.equal(ok.status, 200);
 assert.match(ok.headers.get('content-type'), /^text\/plain/);
 assert.equal(await ok.text(), '# Fatos\n');
 assert.equal((await get('/api/empresa?caminho=Skills/anotar/SKILL.md')).status, 200);
 for (const ruim of ['../config/pessoas.json', relativo.pessoas, '../MEMORY.md', 'Skills/../../x.md', '/etc/passwd', 'ops/pessoas.md', 'nao-existe.md', '']) {
  assert.equal((await get('/api/empresa?caminho=' + encodeURIComponent(ruim))).status, 404, ruim);
 }
 assert.equal((await fetch(url + '/api/empresa?caminho=MEMORY.md')).status, 401);
});

test('/api/agente devolve exemplos de pedido das skills que a pessoa vê', async t => {
 const raiz = await fixture(t);
 await writeFile(join(raiz, 'Skills/anotar/SKILL.md'), '---\nname: anotar\n---\n\n## Exemplos de pedido\n- "Anota que o Silva prefere manhã."\n\n## Aprendizados\n');
 const { get } = await subir(t, raiz);
 const corpo = await (await get('/api/agente')).json();
 assert.deepEqual(corpo.exemplos, [{ skill: 'anotar', texto: 'Anota que o Silva prefere manhã.' }]);
});

test('números do turno para a barra de contexto: lidos do JSON do gateway e devolvidos na resposta', async t => {
 const { usoDoTurno, criarAgente } = await import('./agente.mjs');
 const json = { result: { meta: { agentMeta: { promptTokens: 42000, costUsd: 0.03, lastCallUsage: { input: 5000, cacheRead: 37000, cacheWrite: 0 }, contextBudgetStatus: { contextTokenBudget: 400000 }, contextTokens: 999 } } } };
 assert.deepEqual(usoDoTurno(json), { contexto: 42000, janela: 400000, cache: 37000 / 42000 });
 // Sem orçamento, a janela vem de contextTokens; campo ausente ou estranho vira null.
 assert.deepEqual(usoDoTurno({ result: { meta: { agentMeta: { promptTokens: 10, contextTokens: 200000 } } } }), { contexto: 10, janela: 200000, cache: null });
 // Sem janela no gateway, a janela declarada do modelo escolhido vira o denominador da barra.
 assert.deepEqual(usoDoTurno({ result: { meta: { agentMeta: { promptTokens: 42000 } } } }, 400000), { contexto: 42000, janela: 400000, cache: null });
 // A janela que veio do gateway vence a declarada.
 assert.deepEqual(usoDoTurno({ result: { meta: { agentMeta: { promptTokens: 10, contextTokens: 200000 } } } }, 400000), { contexto: 10, janela: 200000, cache: null });
 // A barra mede até a compactação: janela maior que 400 mil aparece como 400 mil.
 assert.deepEqual(usoDoTurno({ result: { meta: { agentMeta: { promptTokens: 10, contextTokens: 1000000 } } } }), { contexto: 10, janela: 400000, cache: null });
 assert.deepEqual(usoDoTurno({}), { contexto: null, janela: null, cache: null });
 assert.deepEqual(usoDoTurno({ result: { meta: { agentMeta: { promptTokens: -1, lastCallUsage: { cacheRead: 'x' } } } } }), { contexto: null, janela: null, cache: null });
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 const uso = { contexto: 42000, janela: 400000, cache: 0.88 };
 const agente = criarAgente({ raiz, perguntar: async () => ({ texto: 'ok', custo: 0.01, modelo: 'opencode-go/deepseek-v4.1-flash', uso }), env: {} });
 assert.deepEqual((await agente.enviar({ texto: 'oi', conversa: CONVERSA })).uso, uso);
 // O falso que devolve só texto não tem números.
 assert.equal((await criarAgente({ raiz, perguntar: async () => 'ok', env: {} }).enviar({ texto: 'oi', conversa: CONVERSA })).uso, null);
});

test('resumir: pede o resumo na mesma sessão e devolve o texto com custo e uso', async t => {
 const raiz = await fixture(t);
 const uso = { contexto: 360000, janela: 400000, cache: 0.9 }, chamadas = [];
 const perguntar = async (...a) => { chamadas.push(a); return { texto: '  Objetivo: fechar a folha.  ', custo: 0.004, modelo: 'opencode-go/deepseek-v4.1-flash', uso }; };
 const { post } = await subir(t, raiz, { perguntar });
 const r = await post('/api/agente/resumir', { conversa: CONVERSA });
 assert.equal(r.status, 200);
 const corpo = await r.json();
 assert.equal(corpo.resumo, 'Objetivo: fechar a folha.'); assert.equal(corpo.custo, 0.004); assert.deepEqual(corpo.uso, uso);
 assert.equal(chamadas[0][0], 'ana'); assert.equal(chamadas[0][2], CONVERSA);
 assert.match(chamadas[0][1], /resumo/i); assert.match(chamadas[0][1], /Não use ferramentas/);
 assert.deepEqual(chamadas[0][4], { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' });
 assert.equal((await post('/api/agente/resumir', { conversa: 'x' })).status, 400);
 assert.equal((await post('/api/agente/resumir', { conversa: CONVERSA }, {})).status, 403);
});

test('conversa que continua outra: o primeiro envio leva o resumo como nota; resumo grande ou com segredo é 400', async t => {
 const raiz = await fixture(t); const { post, chamadas } = await subir(t, raiz);
 assert.equal((await post('/api/agente/mensagem', { texto: 'e agora?', conversa: CONVERSA, resumo: 'Objetivo: fechar a folha.' })).status, 200);
 assert.equal(chamadas[0][1], `${NOTA}\n[Painel: esta conversa continua outra. Resumo: Objetivo: fechar a folha.]\n\ne agora?`);
 for (const resumo of ['a'.repeat(8001), 'sk-' + 'a'.repeat(30), 5, '  ']) assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, resumo })).status, 400, String(resumo).slice(0, 20));
 assert.equal(chamadas.length, 1);
});

test('cancelar: a resposta volta como parada, não como erro, e a próxima mensagem leva a nota', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 const { criarAgente } = await import('./agente.mjs');
 const pedidos = [];
 const perguntar = async (p, texto, c, sinal) => { pedidos.push(texto); if (texto.includes('demora')) await new Promise((ok, falha) => sinal.addEventListener('abort', () => falha(new Error('x')))); return 'ok'; };
 const agente = criarAgente({ raiz, perguntar, env: {} });
 const primeiro = agente.enviar({ texto: 'isso demora', conversa: CONVERSA, escolha: { modelo: 'm1' } });
 await new Promise(r => setTimeout(r, 30));
 assert.equal(agente.cancelar({ conversa: CONVERSA }), true);
 assert.deepEqual(await primeiro, { mensagem: '_Parado a pedido._', parado: true, custo: null, modelo: 'm1' });
 await agente.enviar({ texto: 'continua', conversa: CONVERSA });
 assert.match(pedidos.at(-1), /\[Painel: o turno anterior foi parado pelo dono no meio\. Este aviso é só contexto: faça o que a mensagem abaixo pede\. [^\]]*\]\n\n[^]*continua/);
 await agente.enviar({ texto: 'de novo', conversa: CONVERSA });
 assert.doesNotMatch(pedidos.at(-1), /turno anterior foi parado/);
});

test('aborto da conexão (sem o botão) continua 499 e não deixa nota', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), 'x');
 const { criarAgente } = await import('./agente.mjs');
 const pedidos = [];
 const perguntar = async (p, texto, c, sinal) => { pedidos.push(texto); if (texto.includes('demora')) await new Promise((ok, falha) => sinal.addEventListener('abort', () => falha(new Error('x')))); return 'ok'; };
 const agente = criarAgente({ raiz, perguntar, env: {} });
 const conexao = new AbortController();
 const primeiro = agente.enviar({ texto: 'isso demora', conversa: CONVERSA, sinal: conexao.signal });
 await new Promise(r => setTimeout(r, 30));
 conexao.abort();
 await assert.rejects(primeiro, e => e.status === 499);
 await agente.enviar({ texto: 'continua', conversa: CONVERSA });
 assert.doesNotMatch(pedidos.at(-1), /turno anterior foi parado/);
});

test('a resposta do agente sai mascarada: valor do .env vira •••', async t => {
 const raiz = await fixture(t);
 const { criarAgente } = await import('./agente.mjs');
 const agente = criarAgente({ raiz, perguntar: async () => 'a senha é valor-secreto-123 ok', env: {}, segredos: () => ['valor-secreto-123'] });
 const { post } = await subir(t, raiz, { agente });
 const r = await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA });
 assert.equal(r.status, 200);
 const corpo = await r.json();
 assert.equal(corpo.mensagem, 'a senha é ••• ok');
});

test('andamento traz o agente do turno; sem agente (ou a Revy) o campo não aparece', async t => {
 const raiz = await fixture(t);
 const { criarAgente } = await import('./agente.mjs');
 let soltar;
 const ag = criarAgente({ raiz, perguntar: () => new Promise(ok => { soltar = () => ok('Feito.'); }), env: {} });
 const turno = ag.enviar({ texto: 'demora', conversa: CONVERSA, agente: 'financas', entrada: 'ana--financas' });
 for (let i = 0; i < 100 && !soltar; i++) await new Promise(r => setTimeout(r, 10));
 assert.equal(ag.andamento()[0].agente, 'financas');
 soltar(); await turno;
 soltar = null; const revy = ag.enviar({ texto: 'demora', conversa: CONVERSA, agente: 'revy' });
 for (let i = 0; i < 100 && !soltar; i++) await new Promise(r => setTimeout(r, 10));
 assert.equal('agente' in ag.andamento()[0], false);
 soltar(); await revy;
});

test('o tempo do turno é medido, e falha ao gravar não muda a resposta', async t => {
 const raiz = await fixture(t);
 const { criarAgente } = await import('./agente.mjs');
 const gravados = [];
 const perguntar = async () => 'Oi, dono.';
 for (const gravarTempo of [(r, tempo) => gravados.push(tempo), () => { throw new Error('disco cheio'); }]) {
  const agente = criarAgente({ raiz, perguntar, env: {}, gravarTempo, estadoPassos: () => join(raiz, 'estado', 'nao-existe') });
  const { post } = await subir(t, raiz, { agente });
  const r = await post('/api/agente/mensagem', { texto: 'Olá', conversa: CONVERSA });
  assert.equal(r.status, 200); assert.equal((await r.json()).mensagem, 'Oi, dono.');
 }
 assert.equal(gravados.length, 1);
 assert.deepEqual(Object.keys(gravados[0]).sort(), ['chamadas', 'procuras', 'subidaMs', 'turnoMs']);
});

test('carregar o módulo do agente não puxa o pg (o painel não depende do banco para subir)', async () => {
 const { spawnSync } = await import('node:child_process');
 const gancho = "data:text/javascript,export async function resolve(s,c,n){ if(s==='pg') throw new Error('pg carregado'); return n(s,c); }";
 const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { register } from 'node:module'; register(${JSON.stringify(gancho)}); await import('./site/servidor/agente.mjs');`], { encoding: 'utf8', cwd: join(import.meta.dirname, '..', '..') });
 assert.equal(r.status, 0, r.stderr.slice(-300));
});

// As skills propostas numa conversa do painel (módulo guardarSkill): só as da pessoa dona da conversa; a sessão sozinha não basta.
async function subirSkillsDaConversa(t, { modulo = true, pessoas = { ana: { dono: true }, bia: { dono: true }, caio: {} }, donaDaConversa = 'bia' } = {}) {
 const raiz = await fixture(t, { pessoas });
 if (modulo) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { guardarSkill: true } }));
 for (const p of ['ana', 'bia']) definirSenha(raiz, p, `senha-${p}-12345`);
 const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, conversas: { donaDe: async () => donaDaConversa } });
 await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const entrar = async (usuario) => {
  const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha: `senha-${usuario}-12345` }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return (rota) => fetch(url + rota, { headers: { cookie } });
 };
 const sessao = randomUUID();
 const skill = (pessoa, extra = {}) => ({ id: `2026-12-15-${pessoa}${Math.random().toString(16).slice(2, 8)}`, tipo: 'skill', pessoa, caminho: 'Skills/x/SKILL.md', nome: `skill-${pessoa}`, quando: 'quando fizer x', conteudo: '# X\n', casos: [], estado: 'pendente', criadaEm: '2026-12-15T10:00:00.000Z', conversa: `agent:${pessoa}:explicit:${sessao}`, sessao, ...extra });
 return { raiz, entrar, sessao, skill, inserir: (p) => filaDe(raiz).inserir(p) };
}

test('skills da conversa: uuid inválido leva 400 e módulo desligado leva 404', async t => {
 const { entrar } = await subirSkillsDaConversa(t);
 const get = await entrar('bia');
 assert.equal((await get('/api/fila/skills?conversa=nao-e-uuid')).status, 400);
 assert.equal((await get('/api/fila/skills')).status, 400);
 const off = await subirSkillsDaConversa(t, { modulo: false }); const getOff = await off.entrar('bia');
 assert.equal((await getOff(`/api/fila/skills?conversa=${off.sessao}`)).status, 404);
});

test('skills da conversa: sem sessão responde 401 como /api/fila', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { guardarSkill: true } }));
 const { url } = await subir(t, raiz);
 assert.equal((await fetch(`${url}/api/fila/skills?conversa=${randomUUID()}`)).status, 401);
});

test('skills da conversa: a dona vê as próprias, a de outra pessoa na mesma sessão não aparece', async t => {
 const c = await subirSkillsDaConversa(t);
 const propria = c.skill('bia'), alheia = c.skill('ana', { nome: 'skill-alheia' }), semConversa = c.skill('bia', { nome: 'so-sessao', conversa: undefined });
 for (const p of [propria, alheia, semConversa]) await c.inserir(p);
 const bia = await c.entrar('bia');
 const corpo = await (await bia(`/api/fila/skills?conversa=${c.sessao.toUpperCase()}`)).json();
 assert.deepEqual(corpo.skills.map(s => s.nome).sort(), ['skill-bia', 'so-sessao']);
 const s = corpo.skills.find(x => x.nome === 'skill-bia');
 assert.deepEqual(Object.keys(s).sort(), ['conteudo', 'criado', 'estado', 'id', 'nome', 'podeAprovar', 'quando']);
 assert.equal(s.criado, Date.parse('2026-12-15T10:00:00.000Z')); assert.equal(s.podeAprovar, true);
});

test('skills da conversa: dono de fora vê as da dona da conversa, não as dele; colaborador de fora leva 404', async t => {
 const c = await subirSkillsDaConversa(t);
 await c.inserir(c.skill('bia')); await c.inserir(c.skill('ana', { nome: 'skill-ana' }));
 const ana = await c.entrar('ana');
 assert.deepEqual((await (await ana(`/api/fila/skills?conversa=${c.sessao}`)).json()).skills.map(s => s.nome), ['skill-bia']);
 // ana perde o papel de dono com a sessão aberta: a conversa não é dela, então 404
 await writeFile(arquivoPessoas(c.raiz), JSON.stringify({ ana: {}, bia: { dono: true } }));
 assert.equal((await ana(`/api/fila/skills?conversa=${c.sessao}`)).status, 404);
});

test('skills da conversa: colaborador dono da conversa vê a própria, sem poder aprovar; resolvida volta com o estado', async t => {
 const c = await subirSkillsDaConversa(t, { donaDaConversa: 'bia' });
 const pendente = c.skill('bia', { nome: 'a-pendente' }), feita = c.skill('bia', { nome: 'b-feita', estado: 'aprovada', resolvidaEm: '2026-12-15T11:00:00.000Z' });
 await c.inserir(pendente); await c.inserir(feita);
 const bia = await c.entrar('bia');
 await writeFile(arquivoPessoas(c.raiz), JSON.stringify({ ana: { dono: true }, bia: {} }));
 const corpo = await (await bia(`/api/fila/skills?conversa=${c.sessao}`)).json();
 assert.deepEqual(corpo.skills.map(s => [s.nome, s.estado, s.podeAprovar]).sort(), [['a-pendente', 'pendente', false], ['b-feita', 'aprovada', false]]);
});

test('skills da conversa: dono vê resolvida com podeAprovar falso; banco fora da fila vira 503', async t => {
 const c = await subirSkillsDaConversa(t);
 await c.inserir(c.skill('bia', { estado: 'recusada' }));
 const bia = await c.entrar('bia');
 const s = (await (await bia(`/api/fila/skills?conversa=${c.sessao}`)).json()).skills[0];
 assert.equal(s.estado, 'recusada'); assert.equal(s.podeAprovar, false);
 usarFila(c.raiz, { daConversa: async () => { throw Object.assign(new Error('banco fora'), { status: 503 }); } });
 assert.equal((await bia(`/api/fila/skills?conversa=${c.sessao}`)).status, 503);
});
