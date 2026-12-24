// Tela Equipe: a Revy primeiro, as contas que sumiram do registro somem do agente, e só o dono lê a rota.
import { ligarRotina } from '../../ops/aprovacao/rotinas.mjs';
import { PROSPECCAO_PADRAO } from '../../ops/prospeccao/config.mjs';
import { ESTEIRA_PADRAO } from '../../ops/esteira/config.mjs';
import { AVISO_SEM_CHAVE_DOS_DOIS } from '../../ops/agente/modelo.mjs';
import { definirCor } from '../../ops/agente/agentes.mjs';
import { registroEmMemoria } from '../../ops/aprovacao/aprovacao.mjs';
import { emMemoria } from '../../ops/aprovacao/autonomia-banco.mjs';
import { lerAvisos } from '../../ops/operacao/avisos.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { estadoAgentes, comUltimas, opcoesDoAgente, baixarMarcasDosModelos, aplicarAgente, etapaDoPedido } from './agentes.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { arquivoCrons } from '../../ops/comum/caminhos.mjs';
import { arquivoAgentes, arquivoComposioContas, arquivoPessoas, arquivoIntegracoes } from '../../ops/comum/caminhos.mjs';
import { nomeDaConta } from '../publico/nomes-contas.mjs';
import { salvarContas } from '../../ops/conexoes/composio.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

async function fixture(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'agentes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'gustavo', 'senha-do-gustavo-1');
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: {
    gmail_a: { toolkit: 'gmail', dona: 'empresa', apelido: 'Caixa' },
    gmail_b: { toolkit: 'gmail', dona: 'ana', apelido: 'Da Ana' },
    notion_c: { toolkit: 'notion', dona: 'gustavo', apelido: 'Meu' },
  } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    vendas: { nome: 'Vendas', personagem: 'vendas', faz: 'x', instrucoes: '', modelo: 'claude', contas: ['gmail_a', 'sumiu'], criadoEm: '2026-12-02T00:00:00.000Z' },
    agenda: { nome: 'Agenda', personagem: 'agenda', faz: '', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-01T00:00:00.000Z' },
  } }));
  return raiz;
}

test('a Revy vem primeiro, os outros por criadoEm; conta sumida do registro some; Revy lista as contas do dono', async (t) => {
  const e = estadoAgentes(await fixture(t), 'gustavo');
  assert.deepEqual(e.agentes.map((a) => a.id), ['revy', 'agenda', 'vendas']);
  assert.equal(e.agentes[0].revy, true);
  assert.equal(e.agentes[1].revy, false);
  assert.deepEqual(e.agentes[2].contas, [{ id: 'gmail_a', toolkit: 'gmail', apelido: 'Caixa' }]);
  assert.deepEqual(e.agentes[0].contas.map((c) => c.id), ['gmail_a', 'notion_c', 'navegador', 'timesheet']);
  assert.deepEqual(Object.keys(e.agentes[2]).sort(), ['aprende', 'contas', 'faz', 'grupo', 'id', 'nome', 'papel', 'personagem', 'quem', 'revy', 'telegram', 'tipo']);
  assert.equal(e.agentes[2].telegram, null);
});

test('agente não-Revy mantém o navegador; a conta github de ficha antiga não aparece', async (t) => {
  const raiz = await fixture(t);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'dev', faz: '', instrucoes: '', modelo: 'claude', contas: ['github', 'navegador', 'gmail_a'], criadoEm: '2026-12-01T00:00:00.000Z' } } }));
  const dev = estadoAgentes(raiz, 'gustavo').agentes.find((a) => a.id === 'dev');
  assert.deepEqual(dev.contas, [{ id: 'gmail_a', toolkit: 'gmail', apelido: 'Caixa' }, { id: 'navegador', toolkit: 'navegador', apelido: '' }]);
});

test('GET /api/agentes: dono lê; colaborador recebe 403', async (t) => {
  const raiz = await fixture(t);
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  assert.equal((await fetch(url + '/api/agentes')).status, 401);
  const colab = await entrar('ana', 'senha-da-ana-123'), dono = await entrar('gustavo', 'senha-do-gustavo-1');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // rebaixada depois de entrar
  assert.equal((await fetch(url + '/api/agentes', { headers: colab })).status, 401);
  const r = await fetch(url + '/api/agentes', { headers: dono });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  const d = await r.json();
  assert.equal(d.agentes[0].id, 'revy'); assert.ok(d.csrf);
});

test('comUltimas: junta a última de cada agente; banco fora, lento ou sem função deixa a lista igual', async () => {
  const lista = [{ id: 'revy' }, { id: 'x' }];
  const ultima = { quando: '2026-12-13T10:00:00.000Z', texto: 'oi', minha: true };
  assert.deepEqual(await comUltimas(lista, async () => ({ revy: ultima })), [{ id: 'revy', ultima }, { id: 'x', ultima: null }]);
  const sem = [{ id: 'revy', ultima: null }, { id: 'x', ultima: null }];
  assert.deepEqual(await comUltimas(lista, async () => { throw Object.assign(new Error('fora'), { status: 503 }); }), sem);
  assert.deepEqual(await comUltimas(lista, undefined), sem);
  const t0 = Date.now();
  assert.deepEqual(await comUltimas(lista, () => new Promise(() => {}), 50), sem);
  assert.ok(Date.now() - t0 < 1000, 'não espera o banco');
});

test('GET /api/agentes: devolve ultima por agente (só quando/texto/minha) e abre igual com o banco fora', async (t) => {
  const raiz = await fixture(t);
  const chamadas = [];
  const conversas = { ultimasPorAgente: async (p) => { chamadas.push(p); return { vendas: { quando: '2026-12-13T10:00:00.000Z', texto: 'Fechado', minha: false } }; } };
  const subir = async (opcoes) => {
    const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, ...opcoes });
    await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }));
    const url = `http://127.0.0.1:${s.address().port}`;
    const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'gustavo', senha: 'senha-do-gustavo-1' }) });
    return { url, cookie: entrada.headers.get('set-cookie').split(';')[0] };
  };
  const a = await subir({ conversas });
  const d = await (await fetch(a.url + '/api/agentes', { headers: { cookie: a.cookie } })).json();
  assert.deepEqual(chamadas, ['gustavo']);
  assert.deepEqual(d.agentes.find((x) => x.id === 'vendas').ultima, { quando: '2026-12-13T10:00:00.000Z', texto: 'Fechado', minha: false });
  assert.equal(d.agentes.find((x) => x.id === 'agenda').ultima, null);
  // Um agente só (tela Configurar) não consulta conversa.
  await (await fetch(a.url + '/api/agentes?id=vendas', { headers: { cookie: a.cookie } })).json();
  assert.equal(chamadas.length, 1);
  // Banco que falha: 200 e ultima null em todos.
  const b = await subir({ conversas: { ultimasPorAgente: async () => { throw new Error('fora'); } } });
  const r = await fetch(b.url + '/api/agentes', { headers: { cookie: b.cookie } });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).agentes.every((x) => x.ultima === null));
});

test('a ficha do agente e a memória abrindo aquecem o validador da config; a lista e quem não é dono, não', async (t) => {
  const raiz = await fixture(t);
  let aquecidas = 0;
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, validador: { aquecer: () => { aquecidas++; } } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  await fetch(url + '/api/agentes', { headers: dono });
  assert.equal(aquecidas, 0);
  await fetch(url + '/api/agentes/opcoes', { headers: colab });
  assert.equal(aquecidas, 0);
  for (const rota of ['/api/agentes?id=vendas', '/api/agentes/opcoes', '/api/perfil/memoria']) assert.equal((await fetch(url + rota, { headers: dono })).status, 200, rota);
  assert.equal(aquecidas, 3);
});

test('opcoesDoAgente: contas do dono e personagens, mais os modelos prontos', async (t) => {
  const raiz = await fixture(t);
  const o = opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' });
  assert.ok(['lembretes', 'secretaria'].every((id) => o.modelos.some((m) => m.id === id)));
  assert.deepEqual(o.marcas, {});
  const vistos = [], rede = async (url) => { vistos.push(url); return { ok: true, headers: new Headers({ 'content-type': 'image/svg+xml' }), arrayBuffer: async () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') }; };
  await baixarMarcasDosModelos({ raiz, env: {}, buscar: rede });
  assert.equal(vistos.length, 0);
  for (let i = 0; i < 2; i++) await baixarMarcasDosModelos({ raiz, env: { COMPOSIO_MCP_URL: 'http://fake' }, buscar: rede });
  assert.equal(new Set(vistos).size, vistos.length);
  assert.ok(!vistos.some((u) => u.endsWith('timesheet')));
  assert.equal(opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }).marcas.excel, '/marcas/composio/excel.svg');
  assert.deepEqual(o.contas.map((c) => c.id), ['gmail_a', 'notion_c']);
  assert.deepEqual(Object.keys(o.contas[0]).sort(), ['apelido', 'id', 'marca', 'toolkit']);
  assert.ok(o.personagens.includes('revy'));
  const com = opcoesDoAgente({ raiz, env: { OPENCODE_API_KEY: 'k' }, pessoa: 'gustavo' });
  assert.ok(!com.contas.some((c) => c.id === 'github'));
});

test('GET /api/agentes/opcoes: só o dono', async (t) => {
  // O token e o endereço da máquina que roda o teste acrescentariam contas.
  for (const v of ['TS_MCP_URL', 'PLAYWRIGHT_MCP_EXTENSION_TOKEN', 'BRAIN_NAVEGADOR', 'BRAIN_NAVEGADOR_PERFIL']) { const antes = process.env[v]; delete process.env[v]; t.after(() => { if (antes !== undefined) process.env[v] = antes; }); }
  const raiz = await fixture(t);
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const colab = await entrar('ana', 'senha-da-ana-123'), dono = await entrar('gustavo', 'senha-do-gustavo-1');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/api/agentes/opcoes', { headers: colab })).status, 401);
  const r = await fetch(url + '/api/agentes/opcoes', { headers: dono });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  const d = await r.json();
  assert.deepEqual(d.contas.map((c) => c.id), ['gmail_a', 'notion_c']); assert.ok(['lembretes', 'secretaria'].every((id) => d.modelos.some((m) => m.id === id))); assert.ok(d.modelos.every((m) => m.nome && m.faz && m.instrucoes)); assert.ok(d.csrf);
});

// Criar, salvar e apagar (aplicarAgente), com um regenerar falso.
const novo = { nome: 'Finanças', personagem: 'financas', faz: 'cuida do caixa', instrucoes: 'x', modelo: 'claude', contas: [] };
async function oficina(t) {
  const raiz = await fixture(t);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true } }));
  await mkdir(join(raiz, 'privado', 'gustavo'), { recursive: true });
  return raiz;
}
const regenera = () => { const f = async () => { f.n++; }; f.n = 0; return f; };

test('criar grava, sincroniza e regenera', async (t) => {
  const raiz = await oficina(t), regenerar = regenera();
  const r = await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar });
  assert.equal(r.id, 'financas');
  assert.equal(existsSync(join(raiz, 'privado/gustavo/agentes/financas/AGENTE.md')), true);
  assert.equal(regenerar.n, 1);
});

test('gateway recusou: o arquivo volta', async (t) => {
  const raiz = await oficina(t), antes = readFileSync(arquivoAgentes(raiz), 'utf8');
  await assert.rejects(aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: async () => { throw new Error('não'); } }),
    (e) => e.status === 500 && e.message === 'O gateway recusou o agente novo; nada foi salvo.');
  assert.equal(readFileSync(arquivoAgentes(raiz), 'utf8'), antes);
  assert.equal(existsSync(join(raiz, 'privado/gustavo/agentes/financas')), false);
});

test('o dono desliga o Age sozinho no meio de um salvar que o gateway recusa: a volta do arquivo não religa', async (t) => {
  const raiz = await oficina(t), autonomia = emMemoria(), { id, agente } = await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() }), q = { agente: id, nascido: agente.criadoEm };
  await autonomia.ligar(q, 'gustavo');
  await assert.rejects(aplicarAgente({ raiz, acao: 'salvar', id, dados: { ...novo, faz: 'Outra.', autonomia: 'sozinho' }, regenerar: async () => { await autonomia.desligar(q, 'gustavo'); throw new Error('não'); } }));
  assert.equal((await autonomia.estado([q])).ligados.size, 0);
  assert.doesNotMatch(readFileSync(arquivoAgentes(raiz), 'utf8'), /autonomia|sozinho/);
});

test('apagar passa as rotinas para a Revy desligadas, com o nome de quem eram, e religar funciona', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  await writeFile(arquivoCrons(raiz), JSON.stringify([{ id: 'a', agente: 'financas' }, { id: 'b' }]));
  const r = await aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: regenera() });
  assert.equal(r.rotinasMovidas, 1);
  const lista = () => JSON.parse(readFileSync(arquivoCrons(raiz), 'utf8'));
  assert.deepEqual(lista(), [{ id: 'a', ligada: false, veioDe: novo.nome }, { id: 'b' }]);
  assert.equal(r.mexidos.length, 2);
  ligarRotina(raiz, 'a', true);
  assert.deepEqual(lista(), [{ id: 'a', veioDe: novo.nome }, { id: 'b' }]);
});

test('dois criar iguais em paralelo: um 200 e um 409', async (t) => {
  const raiz = await oficina(t);
  const r = await Promise.allSettled([1, 2].map(() => aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() })));
  assert.deepEqual(r.map((x) => x.status === 'fulfilled' ? 200 : x.reason.status).sort(), [200, 409]);
});

test('instruções acima de 4000: 400', async (t) => {
  const raiz = await oficina(t);
  await assert.rejects(aplicarAgente({ raiz, acao: 'criar', dados: { ...novo, instrucoes: 'x'.repeat(4001) }, regenerar: regenera() }), (e) => e.status === 400);
});

test('apagar tira o id da lista das pessoas; lista que esvazia perde o campo; "todos" fica', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: ['financas'] }, bia: { agentes: ['financas', 'x'] }, caio: { agentes: 'todos' } }));
  const r = await aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: regenera() });
  const p = JSON.parse(readFileSync(arquivoPessoas(raiz), 'utf8'));
  assert.deepEqual(p.ana, {}); assert.deepEqual(p.bia, { agentes: ['x'] }); assert.equal(p.caio.agentes, 'todos');
  assert.ok(r.mexidos.includes('config/pessoas.json'));
});

test('apagar sem ninguém com acesso não mexe em config/pessoas.json', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  const r = await aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: regenera() });
  assert.equal(r.mexidos.includes('config/pessoas.json'), false);
});

test('apagar com o gateway recusando devolve config/pessoas.json', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: ['financas'] } }));
  const antes = readFileSync(arquivoPessoas(raiz), 'utf8');
  await assert.rejects(aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: async () => { throw new Error('não'); } }), (e) => e.status === 500);
  assert.equal(readFileSync(arquivoPessoas(raiz), 'utf8'), antes);
});

test('estadoAgentes: quem usa cada agente, com nome e canais; a Revy, todos', async (t) => {
  const raiz = await oficina(t);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, numero: '+5551900000009', telegram: { id: 1000000009 } }, ana: { agentes: ['agenda'], telegram: { id: 5 } }, bia: {} }));
  const e = estadoAgentes(raiz, 'gustavo'), por = (id) => e.agentes.find((a) => a.id === id).quem;
  assert.deepEqual(por('agenda'), [{ pessoa: 'ana', nome: 'Ana', canais: ['telegram'] }, { pessoa: 'gustavo', nome: 'Gustavo', canais: ['whatsapp', 'telegram'] }]);
  assert.deepEqual(por('revy').map((q) => q.pessoa), ['ana', 'bia', 'gustavo']);
});

test('opcoesDoAgente: timesheet só aparece em contas com TS_MCP_URL', async (t) => {
  const raiz = await fixture(t);
  assert.ok(!opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }).contas.some((c) => c.id === 'timesheet'));
  assert.ok(!opcoesDoAgente({ raiz, env: { TS_MCP_URL: '  ' }, pessoa: 'gustavo' }).contas.some((c) => c.id === 'timesheet'));
  const c = opcoesDoAgente({ raiz, env: { TS_MCP_URL: 'https://ts.exemplo/mcp' }, pessoa: 'gustavo' }).contas.find((x) => x.id === 'timesheet');
  assert.deepEqual(c, { id: 'timesheet', toolkit: 'timesheet', apelido: 'login de quem fala', marca: null });
});

test('conta com a marca baixada leva o caminho da marca; sem o SVG, nada', async (t) => {
  const raiz = await fixture(t);
  await mkdir(join(raiz, 'estado', 'marcas', 'composio'), { recursive: true }); await writeFile(join(raiz, 'estado', 'marcas', 'composio', 'gmail.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const revy = estadoAgentes(raiz, 'gustavo').agentes[0];
  assert.equal(revy.contas.find((c) => c.id === 'gmail_a').marca, '/marcas/composio/gmail.svg');
  assert.equal(Object.hasOwn(revy.contas.find((c) => c.id === 'notion_c'), 'marca'), false);
});

test('estadoAgentes com id volta só esse agente, com as instruções; id que não existe é 404', async (t) => {
  const raiz = await fixture(t);
  const e = estadoAgentes(raiz, 'gustavo', 'vendas');
  assert.deepEqual(e.agentes.map((a) => a.id), ['vendas']);
  assert.equal(e.agentes[0].instrucoes, '');
  assert.throws(() => estadoAgentes(raiz, 'gustavo', 'fantasma'), (x) => x.status === 404 && x.message === 'Esse agente não existe mais.');
});

test('gateway recusou: o registro volta e a config é gerada de novo (duas chamadas)', async (t) => {
  const raiz = await oficina(t); let n = 0;
  await assert.rejects(aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: async () => { n++; throw new Error('não'); } }), (e) => e.status === 500);
  assert.equal(n, 2);
});

test('apagar: o gateway recusou, a pasta do agente continua e a mensagem é de apagar', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  await writeFile(join(raiz, 'privado/gustavo/agentes/financas/nota.txt'), 'meu trabalho');
  await assert.rejects(aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: async () => { throw new Error('não'); } }),
    (e) => e.status === 500 && /apagar/.test(e.message));
  assert.equal(existsSync(join(raiz, 'privado/gustavo/agentes/financas/nota.txt')), true);
  assert.ok(JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes.financas);
});

test('apagar recusado: só as rotinas movidas voltam; o que foi escrito nesse meio tempo fica', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  await writeFile(arquivoCrons(raiz), JSON.stringify([{ id: 'a', agente: 'financas' }, { id: 'b' }, { id: 'c', agente: 'financas', ligada: false }]));
  let primeira = true;
  const regenerar = async () => {
    if (primeira) { primeira = false; await writeFile(arquivoCrons(raiz), JSON.stringify([...JSON.parse(readFileSync(arquivoCrons(raiz), 'utf8')), { id: 'nova' }])); }
    throw new Error('não');
  };
  await assert.rejects(aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar }), (e) => e.status === 500);
  assert.deepEqual(JSON.parse(readFileSync(arquivoCrons(raiz), 'utf8')), [{ id: 'a', agente: 'financas' }, { id: 'b' }, { id: 'c', ligada: false, agente: 'financas' }, { id: 'nova' }]);
});

test('criar com o nome de um agente apagado não herda as conversas dele: o id é novo, e o nome repetido segue recusado', async (t) => {
  const raiz = await oficina(t), criar = (usados) => aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera(), usados });
  // Apagado antes de o registro anotar os apagados: só a conversa conta.
  assert.equal((await criar(async () => ['financas'])).id, 'financas-2');
  await assert.rejects(criar(async () => ['financas']), (e) => e.status === 409 && e.message === 'Já existe um agente com esse endereço (financas-2).');
  await aplicarAgente({ raiz, acao: 'apagar', id: 'financas-2', regenerar: regenera() });
  // Banco fora: cria do mesmo jeito, com o que o registro sabe.
  assert.equal((await criar(async () => { throw new Error('banco fora'); })).id, 'financas');
});

test('POST /api/agentes/criar pergunta às conversas quais ids já foram usados', async (t) => {
  const raiz = await oficina(t);
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: regenera(), conversas: { agentes: async () => ['financas'] } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'gustavo', senha: 'senha-do-gustavo-1' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0], { csrf } = await (await fetch(url + '/api/agentes', { headers: { cookie } })).json();
  const r = await fetch(url + '/api/agentes/criar', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ dados: novo }) });
  assert.equal(r.status, 200); assert.equal((await r.json()).id, 'financas-2');
});

test('criar com nome que vira um id já usado diz o endereço', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  await assert.rejects(aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() }), (e) => e.status === 409 && e.message === 'Já existe um agente com esse endereço (financas).');
});

test('criar e salvar aceitam o payload antigo, com modelo, e o novo, sem ele; o modelo não vai para o registro', async (t) => {
  const raiz = await oficina(t);
  const { modelo: _fora, ...semModelo } = novo;
  await aplicarAgente({ raiz, acao: 'criar', dados: semModelo, regenerar: regenera() });
  const r = await aplicarAgente({ raiz, acao: 'salvar', id: 'financas', dados: { ...novo, modelo: 'gpt', faz: 'outra' }, regenerar: regenera() });
  assert.equal(r.id, 'financas');
  const gravado = JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes.financas;
  assert.equal(gravado.faz, 'outra'); assert.equal('modelo' in gravado, false);
});

test('apagar recusado: só o id removido volta na lista da pessoa; a mudança de outra tela fica', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: ['financas'] } }));
  let primeira = true;
  const regenerar = async () => { if (primeira) { primeira = false; await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: [], desenvolvedor: true } })); } throw new Error('não'); };
  await assert.rejects(aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar }), (e) => e.status === 500);
  assert.deepEqual(JSON.parse(readFileSync(arquivoPessoas(raiz), 'utf8')).ana, { agentes: ['financas'], desenvolvedor: true });
});

test('POST /api/pessoas/agentes: quem deixou de ser dono recebe 401', async (t) => {
  const raiz = await fixture(t);
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: async () => {} });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const colab = await entrar('ana', 'senha-da-ana-123'), dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, numero: '+5551900000009', telegram: { id: 1000000009 } }, ana: { numero: '+5551900000001' } })); // rebaixada depois de entrar
  const r = await fetch(url + '/api/pessoas/agentes', { method: 'POST', headers: { ...colab, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ pessoa: 'ana', agentes: [] }) });
  assert.equal(r.status, 401);
});

test('estadoAgentes: a lista traz esteira só no agente que tem o bloco', async (t) => {
  const raiz = await fixture(t);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  const bloco = { etapas: { grill: true, produto: true, design: false, dev: true, qa: false, review: false, seguranca: false }, freios: { voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 2 } };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    'desenvolvedor-2': { nome: 'Dev', personagem: 'dev', faz: '', instrucoes: '', modelo: 'claude', contas: [], esteira: bloco, criadoEm: '2026-12-01T00:00:00.000Z' },
    agenda: { nome: 'Agenda', personagem: 'agenda', faz: '', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-02T00:00:00.000Z' },
  } }));
  const lista = estadoAgentes(raiz, 'gustavo').agentes;
  assert.deepEqual(lista.find((a) => a.id === 'desenvolvedor-2').esteira, bloco);
  assert.equal('esteira' in lista.find((a) => a.id === 'agenda'), false);
  assert.equal('esteira' in lista.find((a) => a.id === 'revy'), false);
  assert.deepEqual(estadoAgentes(raiz, 'gustavo', 'desenvolvedor-2').agentes[0].esteira, bloco);
});

test('estadoAgentes: a esteira aparece para o Desenvolvedor sem modelo e para o de modelo antigo, e a lista não traz modelo', async (t) => {
  const raiz = await fixture(t);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  const bloco = { repos: [{ repo: 'gustavocardoso/x', projeto: 'x' }] };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    novo: { nome: 'Novo', personagem: 'dev', faz: '', instrucoes: '', contas: [], esteira: bloco, criadoEm: '2026-12-01T00:00:00.000Z' },
    velho: { nome: 'Velho', personagem: 'dev', faz: '', instrucoes: '', modelo: 'openclaw', contas: [], esteira: bloco, criadoEm: '2026-12-02T00:00:00.000Z' },
  } }));
  const lista = estadoAgentes(raiz, 'gustavo').agentes;
  for (const id of ['novo', 'velho']) { const a = lista.find((x) => x.id === id); assert.equal('repos' in a.esteira, false, id); assert.deepEqual(a.esteira.etapas, ESTEIRA_PADRAO.etapas, id); assert.equal('modelo' in a, false, id); }
});

// Revisão final, I1: desligado, a lista e o Configurar não levam `esteira` (conversa, seções e Quadro saem dele) e o
// formulário não oferece a ideia "Desenvolver código". O bloco gravado fica.
test('módulo desenvolvedor desligado: sem esteira na lista nem no agente, opções com desenvolvedor false', async (t) => {
  const raiz = await fixture(t);
  const bloco = { repos: [{ repo: 'gustavocardoso/x', projeto: 'x' }] };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    dev: { nome: 'Dev', personagem: 'trabalho', faz: '', instrucoes: '', modelo: 'claude', contas: [], esteira: bloco, criadoEm: '2026-12-01T00:00:00.000Z' },
  } }));
  assert.equal('esteira' in estadoAgentes(raiz, 'gustavo').agentes.find((a) => a.id === 'dev'), false);
  assert.equal('esteira' in estadoAgentes(raiz, 'gustavo', 'dev').agentes[0], false);
  assert.equal(opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }).desenvolvedor, false);
  assert.ok(JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes.dev.esteira, 'o bloco gravado fica');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  assert.ok(estadoAgentes(raiz, 'gustavo').agentes.find((a) => a.id === 'dev').esteira);
  assert.equal(opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }).desenvolvedor, true);
});

test('módulo prospeccao: ligado o agente sai com tipo e bloco; desligado, comum e sem bloco; opções acompanham', async (t) => {
  const raiz = await fixture(t);
  const bloco = { ...structuredClone(PROSPECCAO_PADRAO), busca: { profundidade: 7 } };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    pros: { nome: 'Pros', personagem: 'prospeccao', faz: '', instrucoes: '', contas: [], prospeccao: bloco, criadoEm: '2026-12-01T00:00:00.000Z' },
    dev: { nome: 'Dev', personagem: 'trabalho', faz: '', instrucoes: '', contas: [], esteira: {}, criadoEm: '2026-12-02T00:00:00.000Z' },
  } }));
  const de = (id) => estadoAgentes(raiz, 'gustavo').agentes.find((a) => a.id === id);
  assert.equal(de('pros').tipo, 'comum'); assert.equal('prospeccao' in de('pros'), false);
  assert.equal(de('revy').tipo, 'comum');
  assert.equal(opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }).prospeccao, false);
  assert.equal('opcoesDaProspeccao' in opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }), false);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { prospeccao: true } }));
  assert.equal(de('pros').tipo, 'prospeccao'); assert.deepEqual(de('pros').prospeccao, bloco);
  assert.equal(de('dev').tipo, 'comum');
  assert.deepEqual(estadoAgentes(raiz, 'gustavo', 'pros').agentes[0].prospeccao, bloco);
  const o = opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' });
  assert.equal(o.prospeccao, true); assert.deepEqual(o.opcoesDaProspeccao, { padrao: PROSPECCAO_PADRAO, contas: ['pessoal'], contaPadrao: null, modelos: [
    { ref: 'claude-code-deepseek', nome: 'DeepSeek', esforcos: ['low', 'medium', 'high', 'xhigh', 'max'], padrao: 'high', temChave: false, aviso: AVISO_SEM_CHAVE_DOS_DOIS },
    { ref: 'claude-code-ember', nome: 'Ember', esforcos: ['low', 'medium', 'high', 'xhigh', 'max'], padrao: 'high', temChave: false, aviso: AVISO_SEM_CHAVE_DOS_DOIS },
    { ref: 'claude-code', nome: 'Claude', esforcos: ['low', 'medium', 'high', 'xhigh', 'max'], padrao: 'high', temChave: true, aviso: null }] });
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { prospeccao: true, contasClaude: true } }));
  await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'loja', contas: [{ nome: 'loja' }] }));
  const comConta = opcoesDoAgente({ raiz, env: { OPENCODE_API_KEY: 'k' }, pessoa: 'gustavo' }).opcoesDaProspeccao;
  // A padrão da prospecção é a pessoal1 (não a padrão do registro): sem ela no registro, não há opção "a padrão".
  assert.deepEqual([comConta.contas, comConta.contaPadrao, comConta.modelos[0].temChave, comConta.modelos[1].temChave], [['pessoal', 'loja'], null, true, true]);
  await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'loja', contas: [{ nome: 'loja' }, { nome: 'pessoal1' }] }));
  assert.equal(opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }).opcoesDaProspeccao.contaPadrao, 'pessoal1');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  assert.equal(de('dev').tipo, 'desenvolvedor');
});

test('opcoesDoAgente: traz skills e o padrão, sem projetos, comandos nem contas do Claude', async (t) => {
  const raiz = await fixture(t);
  await mkdir(join(raiz, 'Projects', 'x'), { recursive: true });
  await writeFile(join(raiz, 'Projects', 'x', 'INSTRUCOES.md'), '# x\n\nRepo: gustavocardoso/x\nChecagem: `npm test`\n');
  const o = opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' });
  for (const k of ['projetos', 'comandos', 'contasClaude']) assert.equal(k in o, false, k);
  assert.deepEqual(o.skills.dev, ['implement', 'tdd', 'ponytail', 'diagnosing-bugs', 'receiving-code-review']);
  assert.equal(o.esteiraPadrao.freios.voltas, 5);
  assert.equal(o.esteiraPadrao.etapas.dev, true);
  assert.ok(o.etapasNoAr);
});

// Task 2.3: a Revy tem ficha de contas como qualquer agente.
const lerRevy = (raiz) => JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes.revy;

test('estadoAgentes: a Revy lista as contas que recebe; desmarcada some', async (t) => {
  const raiz = await oficina(t);
  const ids = () => estadoAgentes(raiz, 'gustavo').agentes[0].contas.map((c) => c.id);
  assert.ok(ids().includes('notion_c'));
  await aplicarAgente({ raiz, acao: 'salvar', id: 'revy', dados: { nome: 'Revy', personagem: 'revy', faz: '', instrucoes: '', contas: ['gmail_a'] }, regenerar: regenera(), reiniciar: async () => [], env: {}, pessoa: 'gustavo' });
  assert.ok(ids().includes('gmail_a')); assert.ok(!ids().includes('notion_c'));
});

test('opcoesDoAgente: Linear direto aparece como "Linear" e some quando a Composio cobre com escrita', async (t) => {
  const raiz = await fixture(t);
  const linear = { login: 'oauth', nome: 'Linear', url: 'https://mcp.linear.app/mcp', tools: ['ler'] };
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ linear }));
  const env = {};
  const antes = opcoesDoAgente({ raiz, env, pessoa: 'gustavo' }).contas;
  assert.equal(nomeDaConta(antes.find((c) => c.id === 'linear')), 'Linear');
  await writeFile(arquivoComposioContas(raiz), JSON.stringify({ migrado: true, contas: { github_x: { toolkit: 'github', dona: 'empresa', apelido: '' }, linear_x: { toolkit: 'linear', dona: 'empresa', apelido: '' } } }));
  // Contas na Composio sem escrita dos apps: o Linear direto fica.
  const composio = { url: '${COMPOSIO_MCP_URL}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN}' }, modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'], github: ['GITHUB_GET_REPO'], linear: ['LINEAR_LIST_ISSUES'] } };
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio, linear }));
  const so = opcoesDoAgente({ raiz, env, pessoa: 'gustavo' }).contas.map((c) => c.id);
  assert.ok(so.includes('linear'), JSON.stringify(so));
  await writeFile(arquivoIntegracoes(raiz), JSON.stringify({ composio: { ...composio, toolkits: { ...composio.toolkits, github: ['GITHUB_GET_REPO', 'GITHUB_CREATE_ISSUE'], linear: ['LINEAR_CREATE_ISSUE'] } }, linear }));
  const depois = opcoesDoAgente({ raiz, env, pessoa: 'gustavo' }).contas.map((c) => c.id);
  assert.deepEqual(depois, ['github_x', 'linear_x']);
});

test('integracoes.json ilegível: a tela não cai e salvar a Revy recusa com 409', async (t) => {
  const raiz = await oficina(t);
  await writeFile(arquivoIntegracoes(raiz), '{ quebrado');
  const e = estadoAgentes(raiz, 'gustavo');
  assert.ok(e.agentes.every((a) => a.contas.length === 0));
  assert.doesNotThrow(() => opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' }));
  await assert.rejects(aplicarAgente({ raiz, acao: 'salvar', id: 'revy', dados: { nome: 'Revy', personagem: 'revy', faz: '', instrucoes: '', contas: ['gmail_a'] }, regenerar: regenera(), reiniciar: async () => [], env: {}, pessoa: 'gustavo' }), (err) => err.status === 409);
});

test('salvar a Revy desmarcando uma conta grava semContas sem a conta que a ficha não mostrou', async (t) => {
  const raiz = await oficina(t);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { revy: { nome: 'Revy', personagem: 'revy', faz: '', instrucoes: '', contas: 'todas', semContas: ['sem_dona', 'notion_c'] } } }));
  // A ficha mostra gmail_a e notion_c; o dono deixa só notion_c marcado: gmail_a entra, notion_c sai, sem_dona (não mostrada) fica.
  await aplicarAgente({ raiz, acao: 'salvar', id: 'revy', dados: { nome: 'Revy', personagem: 'revy', faz: '', instrucoes: '', contas: ['notion_c'] }, regenerar: regenera(), reiniciar: async () => [], env: {}, pessoa: 'gustavo' });
  assert.deepEqual([...lerRevy(raiz).semContas].sort(), ['gmail_a', 'sem_dona']);
});

// `parte`: a tela Configurar grava uma coisa por vez, por cima do que está no arquivo agora.
const registroDe = (raiz) => JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes;
const comFicha = async (t, extra = {}) => {
  const raiz = await oficina(t);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { compras: { nome: 'Compras', personagem: 'agenda', faz: 'compra', instrucoes: 'com calma', papel: 'Auxiliar', grupo: 'Casa', contas: ['notion_c'], aprende: true, cor: '#112233', criadoEm: '2026-12-01T00:00:00.000Z', ...extra } } }));
  const parte = (dados, mais = {}) => aplicarAgente({ raiz, acao: 'parte', id: 'compras', dados, regenerar: regenera(), env: {}, pessoa: 'gustavo', ...mais });
  return { raiz, parte };
};

test('parte: cada gravação muda só o que mandou; em paralelo, nenhuma sobrescreve a outra', async (t) => {
  const { raiz, parte } = await comFicha(t), antes = registroDe(raiz).compras;
  await Promise.all([parte({ nome: 'Compras da casa', papel: '' }), parte({ personagem: 'vendas' }), parte({ conta: 'gmail_a', ligada: true }), parte({ aprende: false }), parte({ conta: 'notion_c', ligada: false })]);
  const { papel: _p, aprende: _a, ...resto } = antes;
  assert.deepEqual(registroDe(raiz).compras, { ...resto, nome: 'Compras da casa', personagem: 'vendas', contas: ['gmail_a'] });
});

test('parte: na Revy a conta desligada vai para semContas e volta; o resto da lista fica', async (t) => {
  const raiz = await oficina(t);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { revy: { nome: 'Revy', personagem: 'revy', faz: '', instrucoes: '', contas: 'todas', semContas: ['sem_dona'] } } }));
  const parte = (dados) => aplicarAgente({ raiz, acao: 'parte', id: 'revy', dados, regenerar: regenera(), env: {}, pessoa: 'gustavo' });
  await parte({ conta: 'gmail_a', ligada: false });
  assert.deepEqual([...lerRevy(raiz).semContas].sort(), ['gmail_a', 'sem_dona']);
  await parte({ conta: 'gmail_a', ligada: true });
  assert.deepEqual(lerRevy(raiz).semContas, ['sem_dona']); assert.equal(lerRevy(raiz).contas, 'todas');
});

test('parte: recusa campo desconhecido, autonomia, bloco de outro tipo, conta de outra pessoa e conexões ilegíveis; nada muda', async (t) => {
  const { raiz, parte } = await comFicha(t), antes = readFileSync(arquivoAgentes(raiz), 'utf8');
  for (const dados of [null, {}, [], { autonomia: 'sozinho' }, { sempre: [] }, { contas: ['gmail_a'] }, { telegram: {} }, { esteira: {} }, { prospeccao: {} }, { conta: 'gmail_a' }, { conta: 'gmail_a', ligada: true, nome: 'x' }, { conta: 'nao_existe', ligada: true }, { nome: '' }])
    await assert.rejects(parte(dados), (e) => e.status === 400, JSON.stringify(dados));
  await writeFile(arquivoIntegracoes(raiz), '{ quebrado');
  await assert.rejects(parte({ conta: 'gmail_a', ligada: true }), (e) => e.status === 409);
  assert.equal(readFileSync(arquivoAgentes(raiz), 'utf8'), antes);
  await parte({ faz: 'compra e confere' }); // o que não depende das conexões segue gravando
  assert.equal(registroDe(raiz).compras.faz, 'compra e confere');
});

test('gateway recusou uma parte: volta só ela; a cor trocada nesse meio tempo fica', async (t) => {
  const { raiz, parte } = await comFicha(t);
  let vez = 0;
  await assert.rejects(parte({ nome: 'Outro', conta: undefined }), (e) => e.status === 400);
  await assert.rejects(parte({ nome: 'Outro' }, { regenerar: async () => { if (vez++) return; definirCor(raiz, 'compras', '#445566'); throw new Error('recusou'); } }), (e) => e.status === 500);
  const a = registroDe(raiz).compras;
  assert.equal(a.nome, 'Compras'); assert.equal(a.cor, '#445566');
});

test('POST /api/agentes/parte: o dono grava; colaborador e pedido sem csrf, não', async (t) => {
  const raiz = await fixture(t); await mkdir(join(raiz, 'privado', 'gustavo'), { recursive: true });
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: regenera() });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const colab = await entrar('ana', 'senha-da-ana-123'), dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrfDe = async (quem) => (await (await fetch(url + '/api/agentes', { headers: quem })).json()).csrf, csrf = await csrfDe(dono), csrfDela = await csrfDe(colab);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: ['vendas'] } })); // rebaixada depois de entrar
  const post = (quem, token) => fetch(url + '/api/agentes/parte', { method: 'POST', headers: { ...quem, 'content-type': 'application/json', ...(token && { 'x-painel-csrf': token }) }, body: JSON.stringify({ id: 'vendas', dados: { papel: 'Feira' } }) });
  assert.equal((await post(colab, csrfDela)).status, 401); assert.equal((await post(dono)).status, 403);
  assert.equal(registroDe(raiz).vendas.papel, undefined);
  const r = await post(dono, csrf); assert.equal(r.status, 200, await r.clone().text());
  assert.equal(registroDe(raiz).vendas.papel, 'Feira');
});

test('opcoesDoAgente: a conta leva o endereço que a Composio disse; sem ele, o campo não vem', async (t) => {
  const raiz = await fixture(t);
  salvarContas(raiz, [{ toolkit: 'gmail', id: 'gmail_a', conta: 'loja@exemplo.com' }, { toolkit: 'notion', id: 'notion_c', conta: '' }]);
  const { contas } = opcoesDoAgente({ raiz, env: {}, pessoa: 'gustavo' });
  assert.equal(contas.find((c) => c.id === 'gmail_a').endereco, 'loja@exemplo.com');
  assert.equal('endereco' in contas.find((c) => c.id === 'notion_c'), false);
});

// Card 2: as etapas que a tela mostra enquanto criar, salvar ou apagar roda. `aoEtapa` dá a ordem; `etapaDoPedido`, o texto.
const anotar = () => { const f = (k) => f.lista.push(k); f.lista = []; return f; };
const gravarFalso = async () => 'ok';

test('criar anuncia guardar, pasta, validar e histórico; o texto da etapa lenta é o do gateway e some no fim', async (t) => {
  const raiz = await oficina(t), aoEtapa = anotar(), pedido = 'pedido-criar-1';
  let durante;
  const r = await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: async () => { durante = etapaDoPedido(pedido); }, gravar: gravarFalso, pedido, aoEtapa });
  assert.deepEqual(aoEtapa.lista, ['guardar', 'pasta', 'validar', 'historico']);
  assert.deepEqual(durante, { chave: 'validar', texto: 'Validando com o gateway…' });
  assert.equal(r.commit, 'ok');
  assert.equal(etapaDoPedido(pedido), null);
});

test('salvar tem a mesma ordem, com "Atualizando a pasta…"', async (t) => {
  const raiz = await oficina(t), pedido = 'pedido-salvar-1';
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  const aoEtapa = anotar(), vistos = [];
  await aplicarAgente({ raiz, acao: 'salvar', id: 'financas', dados: { ...novo, faz: 'outra' }, regenerar: regenera(), gravar: async () => { vistos.push(etapaDoPedido(pedido)); return 'ok'; }, pedido, aoEtapa: (k) => { aoEtapa(k); vistos.push(etapaDoPedido(pedido)); } });
  assert.deepEqual(aoEtapa.lista, ['guardar', 'pasta', 'validar', 'historico']);
  assert.equal(vistos[1].texto, 'Atualizando a pasta…');
  assert.equal(vistos.at(-1).texto, 'Salvando no histórico…');
});

test('apagar valida antes da pasta; com bot do Telegram passa por "Reiniciando o gateway…"', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  const sem = anotar();
  await aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: regenera(), gravar: gravarFalso, aoEtapa: sem });
  assert.deepEqual(sem.lista, ['guardar', 'validar', 'pasta', 'historico']);
  const { id } = await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: regenera() });
  assert.equal(id, 'financas-2', 'o id do apagado não volta');
  await writeFile(join(raiz, '.env'), 'TELEGRAM_BOT_TOKEN_FINANCAS_2=x\n');
  const com = anotar(), pedido = 'pedido-apagar-1'; let texto;
  await aplicarAgente({ raiz, acao: 'apagar', id, regenerar: regenera(), reiniciar: async () => { texto = etapaDoPedido(pedido).texto; return []; }, gravar: gravarFalso, pedido, aoEtapa: com });
  assert.deepEqual(com.lista, ['guardar', 'validar', 'pasta', 'reiniciar', 'historico']);
  assert.equal(texto, 'Reiniciando o gateway…');
});

test('pedido atrás de outro na fila anuncia "Esperando outra mudança terminar…" antes de guardar', async (t) => {
  const raiz = await oficina(t);
  let soltar; const segura = new Promise((r) => { soltar = r; });
  const primeiro = aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: () => segura });
  const aoEtapa = anotar(), pedido = 'pedido-fila-1';
  const segundo = aplicarAgente({ raiz, acao: 'criar', dados: { ...novo, nome: 'Outro' }, regenerar: regenera(), pedido, aoEtapa });
  assert.deepEqual(etapaDoPedido(pedido), { chave: 'fila', texto: 'Esperando outra mudança terminar…' });
  soltar(); await primeiro; await segundo;
  assert.deepEqual(aoEtapa.lista, ['fila', 'guardar', 'pasta', 'validar']);
});

test('gateway recusou: nenhuma etapa depois de validar, e o pedido sai da memória', async (t) => {
  const raiz = await oficina(t), aoEtapa = anotar(), pedido = 'pedido-recusa-1';
  await assert.rejects(aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: async () => { throw new Error('não'); }, gravar: gravarFalso, pedido, aoEtapa }), (e) => e.status === 500);
  assert.deepEqual(aoEtapa.lista, ['guardar', 'pasta', 'validar']);
  assert.equal(etapaDoPedido(pedido), null);
});

test('pedido com formato inválido é ignorado: a ação roda e nada fica guardado', async (t) => {
  const raiz = await oficina(t); let durante = 'nao-lido';
  await aplicarAgente({ raiz, acao: 'criar', dados: novo, regenerar: async () => { durante = etapaDoPedido('curto'); }, pedido: 'curto' });
  assert.equal(durante, null);
});

test('GET /api/agentes/andamento: só o dono, sem cache, a etapa durante o POST e nada depois', async (t) => {
  const raiz = await fixture(t);
  await mkdir(join(raiz, 'privado', 'gustavo'), { recursive: true });
  let soltar, chegou; const segura = new Promise((r) => { soltar = r; }), noGateway = new Promise((r) => { chegou = r; });
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: () => { chegou(); return segura; } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { soltar(); s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const colab = await entrar('ana', 'senha-da-ana-123'), dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  const pedido = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', andamento = (quem) => fetch(`${url}/api/agentes/andamento?pedido=${pedido}`, { headers: quem });
  const post = fetch(url + '/api/agentes/criar', { method: 'POST', headers: { ...dono, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ dados: novo, pedido }) });
  await noGateway;
  assert.equal((await andamento(colab)).status, 401);
  const r = await andamento(dono);
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { etapa: { chave: 'validar', texto: 'Validando com o gateway…' } });
  soltar();
  const feito = await (await post).json();
  assert.equal(feito.id, 'financas'); assert.equal(feito.commit, 'ok'); assert.equal('mexidos' in feito, false);
  assert.deepEqual(await (await andamento(dono)).json(), { etapa: null });
});

test('nenhum id técnico na ficha: nomes de tela via nomeDaConta', async (t) => {
  const raiz = await fixture(t);
  const nomes = opcoesDoAgente({ raiz, env: { TS_MCP_URL: 'https://ts/mcp' }, pessoa: 'gustavo' }).contas.map((c) => nomeDaConta(c));
  assert.deepEqual(nomes, ['Gmail · Caixa', 'Notion · Meu', 'Timesheet · login de quem fala']);
});

test('POST /api/agentes/autonomia: ligar sem a senha de quem pede é 403, com ela grava só aquele agente, fora do git; desligar e tirar do sempre na hora; colaborador 403; apagar leva junto; sem banco 503', async (t) => {
  const raiz = await fixture(t), sinc = [], autonomia = emMemoria();
  let regenerou = 0;
  const s = criarServidor({ raiz, autonomia, senha: 'x', sincronizar: (o) => { sinc.push(o.apenas); return { status: 'ok' }; }, pausaSync: 0, regenerarConfig: async () => { regenerou++; } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const pedir = (quem, corpo) => fetch(url + '/api/agentes/autonomia', { method: 'POST', headers: { ...quem, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  const arquivo = readFileSync(arquivoAgentes(raiz), 'utf8'), VENDAS = { agente: 'vendas', nascido: String(JSON.parse(arquivo).agentes.vendas.criadoEm ?? '') };
  const daLista = async () => (await (await fetch(url + '/api/agentes?id=vendas', { headers: dono })).json()).agentes[0];
  assert.equal((await daLista()).autonomia, 'pergunta');
  for (const senha of [undefined, 'errada', 'senha-da-ana-123', ['senha-do-gustavo-1']]) assert.equal((await pedir(dono, { id: 'vendas', autonomia: 'sozinho', confirmo: true, senha })).status, 403);
  assert.equal((await pedir(dono, { id: 'vendas', autonomia: 'outro', senha: 'senha-do-gustavo-1' })).status, 400);
  assert.equal((await pedir(dono, { id: 'sumiu', autonomia: 'sozinho', senha: 'senha-do-gustavo-1' })).status, 404);
  assert.equal((await daLista()).autonomia, 'pergunta');
  const r = await pedir(dono, { id: 'vendas', autonomia: 'sozinho', senha: 'senha-do-gustavo-1' });
  assert.deepEqual(await r.json(), { id: 'vendas', autonomia: 'sozinho', commit: false });
  const lista = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).agentes;
  assert.deepEqual(lista.filter((a) => a.autonomia === 'sozinho').map((a) => a.id), ['vendas']); assert.equal('sempre' in lista[0], false);
  assert.equal(regenerou, 0, 'os motores perguntam ao banco: nada reinicia');
  await autonomia.liberar(VENDAS, { conta: 'ca_1', apelido: 'Caixa', acao: 'composio__gmail_send_email' }, 'gustavo');
  const a = await daLista(); assert.equal(a.autonomia, 'sozinho'); assert.equal(typeof a.terminal, 'boolean'); assert.equal('terminal' in lista[0], false); assert.deepEqual(a.sempre, [{ acao: 'composio__gmail_send_email@ca_1', frase: 'mandar um e-mail pelo Gmail (Caixa)' }]);
  assert.equal((await pedir(dono, { id: 'vendas', tirar: 'composio__gmail_send_email' })).status, 400, 'a conta faz parte do nome');
  assert.equal((await pedir(dono, { id: 'vendas', tirar: a.sempre[0].acao })).status, 200);
  assert.deepEqual((await daLista()).sempre, []); assert.equal((await daLista()).autonomia, 'sozinho');
  assert.equal((await pedir(dono, { id: 'vendas', autonomia: 'pergunta' })).status, 200);
  assert.equal((await daLista()).autonomia, 'pergunta');
  assert.equal(readFileSync(arquivoAgentes(raiz), 'utf8'), arquivo, 'config/agentes.json não muda'); assert.deepEqual(sinc.filter((x) => x?.includes?.('config/agentes.json')), []);
  assert.equal(lerAvisos(raiz).avisos.length, 3, 'ligar, voltar a perguntar e desligar vão ao sino');
  // Apagar leva a autonomia junto.
  await autonomia.ligar(VENDAS, 'gustavo');
  const outro = await fetch(url + '/api/agentes/apagar', { method: 'POST', headers: { ...dono, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ id: 'vendas' }) });
  assert.equal(outro.status, 200, await outro.clone().text());
  assert.equal((await autonomia.estado([VENDAS])).ligados.size, 0);
  // Banco fora: nada liga, e a tela mostra que ele pergunta.
  autonomia.ligar = async () => { throw new Error('fora'); }; autonomia.estado = async () => { throw new Error('fora'); };
  assert.equal((await pedir(dono, { id: 'agenda', autonomia: 'sozinho', senha: 'senha-do-gustavo-1' })).status, 503);
  // Errar a senha aqui conta como errar no login: depois do limite, nem a certa entra.
  for (let i = 0; i < 12; i++) await pedir(dono, { id: 'agenda', autonomia: 'sozinho', senha: 'errada' });
  assert.equal((await pedir(dono, { id: 'agenda', autonomia: 'sozinho', senha: 'senha-do-gustavo-1' })).status, 429);
  assert.equal((await (await fetch(url + '/api/agentes?id=agenda', { headers: dono })).json()).agentes[0].autonomia, 'pergunta');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await pedir(colab, { id: 'agenda', autonomia: 'sozinho', senha: 'senha-da-ana-123' })).status, 401);
});

test('POST /api/aprovacoes/decidir com `sempre`: grava a ação do agente só no pedido que o servidor marcou; Recusar com sempre é 400', async (t) => {
  const raiz = await fixture(t), sinc = [];
  const T = Date.now(), aprovacoes = registroEmMemoria(), autonomia = emMemoria();
  const s = criarServidor({ raiz, agora: () => T, aprovacoes, autonomia, senha: 'x', sincronizar: (o) => { sinc.push(o.apenas); return { status: 'ok' }; }, pausaSync: 0, regenerarConfig: async () => {  } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const pedido = (n, sempre) => aprovacoes.gravar({ id: String(n).repeat(16), agente: 'gustavo--vendas', chave: 'agent:gustavo--vendas:explicit:x', sessao: null, canal: null, destino: null, hash: String(n), tool: 'composio_gustavo--vendas__GMAIL_SEND_EMAIL', titulo: 'Você quer mandar um e-mail?', onde: 'Gmail', detalhes: [], ...(sempre && { sempre: true, conta: { id: 'ca_1', apelido: 'Caixa' } }), criado: T, expira: T + 60_000, estado: 'pendente', decidido: null });
  await pedido(1, true); await pedido(2, false); await pedido(3, true);
  const decidir = (n, corpo) => fetch(url + '/api/aprovacoes/decidir', { method: 'POST', headers: { ...dono, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify({ id: String(n).repeat(16), sempre: true, ...corpo }) });
  const lista = async () => (await (await fetch(url + '/api/agentes?id=vendas', { headers: dono })).json()).agentes[0].sempre.map((x) => x.acao);
  assert.equal((await decidir(2, { decisao: 'aceitar' })).status, 400);
  assert.equal((await decidir(3, { decisao: 'recusar' })).status, 400);
  assert.deepEqual(await lista(), []);
  assert.equal((await aprovacoes.listar()).filter((a) => a.estado !== 'pendente').length, 0, 'recusado o `sempre`, nada é decidido');
  const r = await decidir(1, { decisao: 'aceitar' });
  assert.equal(r.status, 200); assert.equal((await r.json()).aprovacao.estado, 'aceito');
  assert.deepEqual(await lista(), ['composio__gmail_send_email@ca_1']);

});

test('POST /api/agentes/cor: o dono grava a cor da conversa (sem mexer no gateway) e a lista a devolve; cor ruim é 400; colaborador 403', async (t) => {
  const raiz = await fixture(t), sinc = [];
  let regenerou = 0;
  const s = criarServidor({ raiz, senha: 'x', sincronizar: (o) => { sinc.push(o.apenas); return { status: 'ok' }; }, pausaSync: 0, regenerarConfig: async () => { regenerou++; } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const cor = (quem, corpo) => fetch(url + '/api/agentes/cor', { method: 'POST', headers: { ...quem, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  const r = await cor(dono, { id: 'vendas', cor: '#E25C9E' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { id: 'vendas', cor: '#e25c9e', commit: 'ok' });
  assert.equal(JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes.vendas.cor, '#e25c9e');
  assert.equal(regenerou, 0, 'cor é só tela: o gateway não é regenerado');
  assert.ok(sinc.some((a) => Array.isArray(a) && a.includes('config/agentes.json')));
  const lista = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).agentes;
  assert.equal(lista.find((a) => a.id === 'vendas').cor, '#e25c9e');
  assert.equal('cor' in lista.find((a) => a.id === 'agenda'), false, 'sem cor escolhida, sem chave');
  assert.equal((await cor(dono, { id: 'vendas', cor: 'red' })).status, 400);
  assert.equal((await cor(dono, { id: 'vendas', cor: null })).status, 200);
  assert.equal('cor' in JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes.vendas, false);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await cor(colab, { id: 'vendas', cor: '#e25c9e' })).status, 401);
});

test('apagar agente que está respondendo ou com card aberto: recusa (409) com a frase e nada muda; livre, apaga', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: { ...novo, nome: 'Zq Teste' }, regenerar: regenera() });
  const antes = readFileSync(arquivoAgentes(raiz), 'utf8'), regenerar = regenera(), vistos = [];
  const apagar = (trabalho) => aplicarAgente({ raiz, acao: 'apagar', id: 'zq-teste', regenerar, trabalho: async (id) => { vistos.push(id); return trabalho; } });
  await assert.rejects(apagar({ respondendo: true }), (e) => e.status === 409 && e.message === 'Zq Teste está trabalhando agora. Espere terminar ou pare a resposta antes de apagar.');
  await assert.rejects(apagar({ card: 21 }), (e) => e.status === 409 && e.message === 'Zq Teste ainda tem o card 21 aberto. Termine ou cancele o card antes de apagar.');
  assert.equal(readFileSync(arquivoAgentes(raiz), 'utf8'), antes); assert.equal(regenerar.n, 0);
  assert.equal((await apagar(null)).id, 'zq-teste');
  assert.deepEqual(vistos, ['zq-teste', 'zq-teste', 'zq-teste']);
});

test('apagar agente com número de WhatsApp ligado: recusa (409) e nada muda; depois de desligar, apaga', async (t) => {
  const raiz = await oficina(t);
  await aplicarAgente({ raiz, acao: 'criar', dados: { ...novo, nome: 'Zq Teste' }, regenerar: regenera() });
  const arq = JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8'));
  arq.agentes['zq-teste'].whatsapp = true;
  await writeFile(arquivoAgentes(raiz), JSON.stringify(arq));
  const antes = readFileSync(arquivoAgentes(raiz), 'utf8'), regenerar = regenera();
  await assert.rejects(aplicarAgente({ raiz, acao: 'apagar', id: 'zq-teste', regenerar }), (e) => e.status === 409 && /Desconecte o WhatsApp de Zq Teste/.test(e.message));
  assert.equal(readFileSync(arquivoAgentes(raiz), 'utf8'), antes); assert.equal(regenerar.n, 0);
  delete arq.agentes['zq-teste'].whatsapp; await writeFile(arquivoAgentes(raiz), JSON.stringify(arq));
  assert.equal((await aplicarAgente({ raiz, acao: 'apagar', id: 'zq-teste', regenerar: regenera() })).id, 'zq-teste');
});
