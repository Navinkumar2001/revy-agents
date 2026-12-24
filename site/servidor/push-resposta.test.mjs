// Push de "resposta pronta" igual para todo agente e os dois motores, pelo aviso de agente (ops/operacao/aviso-de-agente.mjs): o título
// é o nome do agente da conversa ("Revy", "Programa"), nunca "Claude Code", e o ícone é o rosto dele. Agentes de id inventado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { usarFila } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { quemAvisa } from '../../ops/operacao/aviso-de-agente.mjs';
import { bancoDeTeste, semBanco } from '../../ops/testes/banco-teste.mjs';

const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function subir(t, { banco, nivel, semPush = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'push-resposta-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  const base = { personagem: 'financas', contas: [], faz: 'x', instrucoes: '' };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    'zq-comum-41': { ...base, nome: 'Notícias' },
    'zq-programa-913': { ...base, nome: 'Programa', esteira: {} },
  } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  usarFila(raiz, filaEmMemoria());
  const avisos = [], esquecidos = [];
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => ({ mensagem: 'feito', custo: null, modelo: a.escolha?.modelo, uso: null }) };
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [],
    enviar: async () => ({ mensagem: 'feito', custo: null, modelo: 'claude-code', uso: null }) };
  const conversas = { donaDe: async () => 'ana', daPessoa: async () => null, registrar: async () => ({}), salvar: async (q, c) => ({ id: c.id }), listar: async () => [], ocultar: async () => ({}) };
  const s = criarServidor({ raiz, senha: 'x', regenerarConfig: async () => {}, env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, ...(banco && { banco }), ...(nivel && { preferenciasDeAviso: { ler: async () => nivel, gravar: async () => ({ nivel }) } }),
    push: { avisar: async (pessoa, aviso) => { avisos.push([pessoa, aviso]); return {}; }, chavePublica: () => 'k', esquecer: async (pessoa) => { esquecidos.push(pessoa); if (semPush) throw new Error('banco fora'); } } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  const get = (rota) => fetch(url + rota, { headers: { cookie } });
  return { raiz, avisos, esquecidos, post, get };
}

test('trocar a senha tira os aparelhos inscritos no push, como tira as outras sessões; sem banco a troca vale igual', async (t) => {
  for (const semPush of [false, true]) {
    const s = await subir(t, { semPush });
    assert.equal((await s.post('/api/perfil/senha', { atual: 'errada', nova: 'outra-senha-da-ana' })).status, 400);
    assert.deepEqual(s.esquecidos, []);
    assert.equal((await s.post('/api/perfil/senha', { atual: 'senha-da-ana-123', nova: 'outra-senha-da-ana' })).status, 200);
    assert.deepEqual(s.esquecidos, ['ana']);
  }
});

test('push: o nome do agente da conversa, igual pelo gateway e pelo Claude Code (com o Me avisar em Tudo)', async (t) => {
  const s = await subir(t, { nivel: 'tudo' });
  const casos = [
    ['/api/agente/mensagem', { conversa: ID(1), texto: 'oi' }, ['Revy', 'revy', 'revy']],
    ['/api/agente/mensagem', { conversa: ID(2), texto: 'oi', agente: 'zq-comum-41' }, ['Notícias', 'financas', 'zq-comum-41']],
    ['/api/claude-code/mensagem', { conversa: ID(3), texto: 'oi', modelo: 'claude-code' }, ['Revy', 'revy', 'revy']],
    ['/api/claude-code/mensagem', { conversa: ID(4), texto: 'oi', modelo: 'claude-code', agente: 'zq-comum-41' }, ['Notícias', 'financas', 'zq-comum-41']],
    ['/api/claude-code/mensagem', { conversa: ID(5), texto: 'oi', modelo: 'claude-code', agente: 'zq-programa-913' }, ['Programa', 'financas', 'zq-programa-913']],
  ];
  for (const [i, [rota, corpo, [nome, personagem, agente]]] of casos.entries()) {
    const r = await s.post(rota, corpo);
    assert.equal(r.status, 200, `${rota} ${await r.clone().text()}`);
    // O push sai depois da resposta, sem segurar a rota.
    for (let k = 0; k < 100 && s.avisos.length <= i; k++) await new Promise((ok) => setTimeout(ok, 10));
    const [pessoa, aviso] = s.avisos.at(-1);
    assert.equal(pessoa, 'ana');
    assert.deepEqual(aviso, { titulo: nome, corpo: 'Respondeu. Toque para ler.', url: `/conversa?abrir=${corpo.conversa}`, tag: `agente-${corpo.conversa}-info`, icone: `/personagens/${personagem}-rosto.png`, agente });
  }
  assert.equal(s.avisos.length, casos.length);
});

test('quemAvisa: Revy com o nome do registro; agente que sumiu ou registro quebrado caem em "O agente"', async (t) => {
  const s = await subir(t);
  assert.equal(quemAvisa(s.raiz, null).nome, 'Revy');
  assert.equal(quemAvisa(s.raiz, 'revy').nome, 'Revy');
  assert.deepEqual(quemAvisa(s.raiz, 'zq-sumiu-1'), { id: 'zq-sumiu-1', nome: 'O agente', personagem: 'revy' });
  await writeFile(arquivoAgentes(s.raiz), '{ quebrado');
  assert.equal(quemAvisa(s.raiz, 'zq-comum-41').nome, 'O agente');
});

test('/api/avisos/me-avisar: lê e grava o nível da pessoa por agente; agente que não existe dá 404; nível estranho, 400', { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const s = await subir(t, { banco });
  assert.deepEqual(await (await s.get('/api/avisos/me-avisar?agente=zq-comum-41')).json(), { agente: 'zq-comum-41', nivel: 'precisa', niveis: ['tudo', 'precisa', 'nada'] }, 'sem escolha: Quando precisar de você');
  assert.deepEqual(await (await s.post('/api/avisos/me-avisar', { agente: 'zq-programa-913', nivel: 'precisa' })).json(), { nivel: 'precisa' });
  assert.equal((await (await s.get('/api/avisos/me-avisar?agente=zq-programa-913')).json()).nivel, 'precisa');
  assert.equal((await (await s.get('/api/avisos/me-avisar')).json()).agente, 'revy', 'sem agente é a Revy');
  assert.equal((await s.post('/api/avisos/me-avisar', { agente: 'zq-sumiu-1', nivel: 'nada' })).status, 404);
  assert.equal((await s.get('/api/avisos/me-avisar?agente=../x')).status, 404);
  assert.equal((await s.post('/api/avisos/me-avisar', { agente: 'zq-comum-41', nivel: 'sempre' })).status, 400);
  // A resposta pronta só vira push com "Tudo": no padrão (a Revy, sem escolha) e em "Nada" (zq-comum-41) ela não sai.
  await s.post('/api/avisos/me-avisar', { agente: 'zq-comum-41', nivel: 'nada' });
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(20), texto: 'oi' })).status, 200);
  await new Promise((ok) => setTimeout(ok, 150));
  assert.deepEqual(s.avisos, [], 'o padrão não manda o push da resposta');
  await s.post('/api/avisos/me-avisar', { agente: 'revy', nivel: 'tudo' });
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(21), texto: 'oi', agente: 'zq-comum-41' })).status, 200);
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(22), texto: 'oi' })).status, 200);
  for (let k = 0; k < 100 && !s.avisos.length; k++) await new Promise((ok) => setTimeout(ok, 10));
  await new Promise((ok) => setTimeout(ok, 100));
  assert.deepEqual(s.avisos.map(([, a]) => a.agente), ['revy']);
});
