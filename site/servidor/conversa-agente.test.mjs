// Conversa por agente: a mensagem pela entrada dele no gateway, com o modelo escolhido na conversa (não no agente).
// Servidor real em porta livre, workspace temporário, agente.enviar falso: nada aqui toca a rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarServidor } from './server.mjs';
import { motorDoAgente } from './conversa-agente.mjs';
import { arquivoPessoas, arquivoAgentes } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const AGENTES = {
  financas: { nome: 'Finanças', personagem: 'financas', faz: '', instrucoes: '', contas: [] },
  trabalho: { nome: 'Trabalho', personagem: 'trabalho', faz: '', instrucoes: '', contas: [] },
  // Agentes gravados antes de o modelo sair do agente: o campo fica no arquivo e não decide nada.
  codigo: { nome: 'Código', personagem: 'ideias', faz: '', instrucoes: '', modelo: 'claude-code', contas: [] },
  clone: { nome: 'Clone', personagem: 'ideias', faz: '', instrucoes: '', modelo: 'claude', contas: [] },
  pros: { nome: 'Prospecção', personagem: 'prospeccao', faz: '', instrucoes: '', contas: [], prospeccao: {} },
  dev: { nome: 'Desenvolvedor', personagem: 'ideias', faz: '', instrucoes: '', contas: [], esteira: { etapas: { grill: true } } },
};

async function preparar(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'conversa-agente-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: AGENTES }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123'); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  return raiz;
}

test('motorDoAgente: só a entrada pessoa--agente; o modelo gravado no agente não decide nada', async (t) => {
  const raiz = await preparar(t);
  assert.deepEqual(motorDoAgente(raiz, 'ana', 'financas'), { agente: 'financas', entrada: 'ana--financas' });
  assert.equal(motorDoAgente(raiz, 'ana', 'revy').entrada, 'ana');
  assert.deepEqual(motorDoAgente(raiz, 'ana', 'codigo'), { agente: 'codigo', entrada: 'ana--codigo' });
  assert.deepEqual(motorDoAgente(raiz, 'ana', 'clone'), { agente: 'clone', entrada: 'ana--clone' });
  assert.deepEqual(motorDoAgente(raiz, 'ana', 'dev'), { agente: 'dev', entrada: 'ana--dev', soClaudeCode: true });
  assert.deepEqual(motorDoAgente(raiz, 'ana', 'pros'), { agente: 'pros', entrada: 'ana--pros' }, 'módulo desligado: agente comum, como na tela');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { prospeccao: true } }));
  assert.deepEqual(motorDoAgente(raiz, 'ana', 'pros'), { agente: 'pros', entrada: 'ana--pros', soClaudeCode: true, tipo: 'prospeccao' });
  assert.throws(() => motorDoAgente(raiz, 'ana', 'sumiu'), (e) => e.status === 404 && e.message === 'Esse agente não existe mais.');
});

async function subir(t) {
  const raiz = await preparar(t);
  const enviados = [], resumos = [], registros = [], listagens = [];
  const gravadas = {};
  const agente = {
    estado: () => ({ disponivel: true, dono: 'ana' }), andamento: () => [], falhas: () => [],
    enviar: async (a) => { enviados.push(a); return { mensagem: 'ok', custo: 0, modelo: 'm' }; },
    resumir: async (a) => { resumos.push(a); return { resumo: 'r', custo: 0, modelo: 'm' }; },
  };
  const conversas = {
    donaDe: async (id) => (gravadas[id] ? 'ana' : null),
    daPessoa: async (id, p) => (gravadas[id] && p === 'ana' ? gravadas[id] : null),
    registrar: async (p, e) => { registros.push([p, e]); return {}; },
    listar: async (p, o) => { listagens.push([p, o]); return []; },
    salvar: async () => ({}),
  };
  const push = { avisar: async () => ({}), chavePublica: () => 'k' };
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, conversas, push, agente, env: { OPENCODE_API_KEY: 'chave-falsa-teste' } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const { csrf } = await (await fetch(url + '/api/agente', { headers: { cookie } })).json();
    return {
      get: (rota) => fetch(url + rota, { headers: { cookie } }),
      post: (rota, corpo = {}) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }),
    };
  };
  const tirarDono = () => writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {} }));
  return { entrar, tirarDono, resumos, enviados, registros, listagens, gravadas };
}

test('mensagem para um agente chega com a entrada dele, usa o modelo da conversa e grava o agente e o modelo', async (t) => {
  const { entrar, enviados, registros } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  // Sem escolha: o padrão da conversa, o mesmo da Revy.
  const padrao = await ana.post('/api/agente/mensagem', { texto: 'oi', conversa: randomUUID(), agente: 'financas' });
  assert.equal(padrao.status, 200);
  assert.equal(enviados[0].entrada, 'ana--financas');
  assert.deepEqual(enviados[0].escolha, { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' });
  assert.equal(registros[0][1].agente, 'financas');
  // Com escolha na conversa: ela manda, mesmo num agente de modelo antigo.
  for (const agente of ['financas', 'codigo', 'clone']) {
    const r = await ana.post('/api/agente/mensagem', { texto: 'oi', conversa: randomUUID(), agente, modelo: 'opencode-go/muse-spark-1.3-contributor', esforco: 'low' });
    assert.equal(r.status, 200, agente);
    assert.deepEqual(enviados.at(-1).escolha, { modelo: 'opencode-go/muse-spark-1.3-contributor', esforco: 'low' }, agente);
    assert.equal(enviados.at(-1).entrada, `ana--${agente}`);
    assert.equal(registros.at(-1)[1].modelo, 'opencode-go/muse-spark-1.3-contributor');
    assert.equal(registros.at(-1)[1].agente, agente);
  }
});

test('sem agente a mensagem segue como hoje, sem entrada', async (t) => {
  const { entrar, enviados, registros } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  assert.equal((await ana.post('/api/agente/mensagem', { texto: 'oi', conversa: randomUUID() })).status, 200);
  assert.equal(enviados[0].entrada, undefined);
  assert.equal('agente' in registros[0][1], false);
});

test('agente ausente: 404; não dono: 403; nada é enviado', async (t) => {
  const { entrar, tirarDono, enviados } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  const bia = await entrar('bia', 'senha-da-bia-123'); await tirarDono();
  const dois = await ana.post('/api/agente/mensagem', { texto: 'oi', conversa: randomUUID(), agente: 'sumiu' });
  assert.equal(dois.status, 404);
  assert.equal((await dois.json()).erro, 'Esse agente não existe mais.');
  const tres = await bia.post('/api/agente/mensagem', { texto: 'oi', conversa: randomUUID(), agente: 'financas' });
  assert.equal(tres.status, 403);
  assert.equal((await tres.json()).erro, 'Só o dono.');
  assert.deepEqual(enviados, []);
});

test('conversa de um agente lida por outro: 404 e nada é enviado', async (t) => {
  const { entrar, enviados, gravadas } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  const conversa = randomUUID();
  gravadas[conversa] = { id: conversa, agente: 'trabalho' };
  const r = await ana.post('/api/agente/mensagem', { texto: 'oi', conversa, agente: 'financas' });
  assert.equal(r.status, 404);
  assert.equal((await r.json()).erro, 'Conversa não encontrada.');
  assert.deepEqual(enviados, []);
  assert.equal((await ana.post('/api/agente/mensagem', { texto: 'oi', conversa, agente: 'trabalho' })).status, 200);
  const antiga = randomUUID(); gravadas[antiga] = { id: antiga, agente: null };
  assert.equal((await ana.post('/api/agente/mensagem', { texto: 'oi', conversa: antiga, agente: 'revy' })).status, 200);
  assert.equal(enviados.at(-1).entrada, 'ana');
  const outra = randomUUID(); gravadas[outra] = { id: outra, agente: null };
  assert.equal((await ana.post('/api/agente/mensagem', { texto: 'oi', conversa: outra, agente: 'financas' })).status, 404);
});

test('/api/conversas?agente= filtra; sem agente lista como hoje', async (t) => {
  const { entrar, listagens } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  await ana.get('/api/conversas');
  await ana.get('/api/conversas?agente=financas');
  assert.deepEqual(listagens, [['ana', undefined], ['ana', { agente: 'financas' }]]);
});

test('resumir com agente usa a entrada dele; conversa de outro agente: 404; sem agente, como hoje', async (t) => {
  const { entrar, tirarDono, resumos, gravadas } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  const bia = await entrar('bia', 'senha-da-bia-123'); await tirarDono();
  const conversa = randomUUID();
  assert.equal((await ana.post('/api/agente/resumir', { conversa, agente: 'financas' })).status, 200);
  assert.equal(resumos[0].entrada, 'ana--financas');
  assert.deepEqual(resumos[0].escolha, { modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' });
  gravadas[conversa] = { id: conversa, agente: 'trabalho' };
  const r = await ana.post('/api/agente/resumir', { conversa, agente: 'financas' });
  assert.equal(r.status, 404);
  assert.equal((await r.json()).erro, 'Conversa não encontrada.');
  assert.equal((await ana.post('/api/agente/resumir', { conversa: randomUUID(), agente: 'sumiu' })).status, 404);
  assert.equal((await ana.post('/api/agente/resumir', { conversa: randomUUID(), agente: 'codigo', modelo: 'opencode-go/muse-spark-1.3-contributor', esforco: 'low' })).status, 200);
  assert.deepEqual(resumos.pop().escolha, { modelo: 'opencode-go/muse-spark-1.3-contributor', esforco: 'low' });
  const b = await bia.post('/api/agente/resumir', { conversa: randomUUID(), agente: 'financas' });
  assert.equal(b.status, 403); assert.equal((await b.json()).erro, 'Só o dono.');
  assert.equal(resumos.length, 1);
  assert.equal((await ana.post('/api/agente/resumir', { conversa: randomUUID() })).status, 200);
  assert.equal(resumos[1].entrada, undefined);
});

test('agente com esteira não roda no gateway: 409 e nada é enviado', async (t) => {
  const { entrar, enviados } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  const r = await ana.post('/api/agente/mensagem', { texto: 'oi', conversa: randomUUID(), agente: 'dev' });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).erro, 'Esse modelo não roda neste agente. Escolha outro no seletor.');
  assert.deepEqual(enviados, []);
});
