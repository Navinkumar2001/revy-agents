// Push de "resposta pronta" igual para todo agente e os dois motores: diz o nome do agente da conversa ("Revy respondeu",
// "Programa respondeu"), nunca "O Claude Code respondeu". Agentes de id inventado: nada depende do nome do registro.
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
import { avisoDeResposta } from './conversa-agente.mjs';

const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function subir(t) {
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
  const avisos = [];
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => ({ mensagem: 'feito', custo: null, modelo: a.escolha?.modelo, uso: null }) };
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [],
    enviar: async () => ({ mensagem: 'feito', custo: null, modelo: 'claude-code', uso: null }) };
  const conversas = { donaDe: async () => 'ana', daPessoa: async () => null, registrar: async () => ({}), salvar: async (q, c) => ({ id: c.id }), listar: async () => [], ocultar: async () => ({}) };
  const s = criarServidor({ raiz, senha: 'x', regenerarConfig: async () => {}, env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] },
    push: { avisar: async (pessoa, aviso) => { avisos.push([pessoa, aviso]); return {}; }, chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  return { raiz, avisos, post };
}

test('push: o nome do agente da conversa, igual pelo gateway e pelo Claude Code', async (t) => {
  const s = await subir(t);
  const casos = [
    ['/api/agente/mensagem', { conversa: ID(1), texto: 'oi' }, 'Revy respondeu. Toque para ler.'],
    ['/api/agente/mensagem', { conversa: ID(2), texto: 'oi', agente: 'zq-comum-41' }, 'Notícias respondeu. Toque para ler.'],
    ['/api/claude-code/mensagem', { conversa: ID(3), texto: 'oi', modelo: 'claude-code' }, 'Revy respondeu. Toque para ler.'],
    ['/api/claude-code/mensagem', { conversa: ID(4), texto: 'oi', modelo: 'claude-code', agente: 'zq-comum-41' }, 'Notícias respondeu. Toque para ler.'],
    ['/api/claude-code/mensagem', { conversa: ID(5), texto: 'oi', modelo: 'claude-code', agente: 'zq-programa-913' }, 'Programa respondeu. Toque para ler.'],
  ];
  for (const [rota, corpo, frase] of casos) {
    const r = await s.post(rota, corpo);
    assert.equal(r.status, 200, `${rota} ${await r.clone().text()}`);
    const [pessoa, aviso] = s.avisos.at(-1);
    assert.equal(pessoa, 'ana');
    assert.deepEqual(aviso, { titulo: 'Resposta pronta', corpo: frase, url: `/conversa?abrir=${corpo.conversa}`, tag: `resposta-${corpo.conversa}` });
  }
  assert.equal(s.avisos.length, casos.length);
});

test('avisoDeResposta: Revy com o nome do registro; agente que sumiu ou registro quebrado caem em "O agente"', async (t) => {
  const s = await subir(t);
  assert.equal(avisoDeResposta(s.raiz, null, ID(9)).corpo, 'Revy respondeu. Toque para ler.');
  assert.equal(avisoDeResposta(s.raiz, 'revy', ID(9)).corpo, 'Revy respondeu. Toque para ler.');
  assert.equal(avisoDeResposta(s.raiz, 'zq-sumiu-1', ID(9)).corpo, 'O agente respondeu. Toque para ler.');
  await writeFile(arquivoAgentes(s.raiz), '{ quebrado');
  assert.equal(avisoDeResposta(s.raiz, 'zq-comum-41', ID(9)).corpo, 'O agente respondeu. Toque para ler.');
});
