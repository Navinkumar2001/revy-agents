import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarClaudeCode } from './claude-code.mjs';
import { criarServidor } from './server.mjs';
import { criarAgente } from './agente.mjs';
import { rodar as rodarReal } from '../../ops/claude-code/execucao.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { usarFila } from '../../ops/empresa/brain.mjs';

const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
const FALSO = fileURLToPath(new URL('../../ops/claude-code/teste/claude-falso.mjs', import.meta.url));
const logado = async () => ({ estado: 'logado', dica: '' });
function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'cc-seg-')); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })); return p; }
function cicloFalso(cwd, { escrita = true } = {}) {
  const estados = new Map();
  return {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa, repo }) => { const iniciada = estados.get(conversa)?.iniciada ?? false; estados.set(conversa, { nome: repo?.nome ?? null, repoTravado: Boolean(repo?.repoTravado), iniciada }); return { cwd, branch: 'claude/7d4c1f0e', ub: Boolean(repo?.repoTravado), primeira: !iniciada, escrita }; },
    iniciou: (c) => { const e = estados.get(c); if (e) e.iniciada = true; },
    fechar: async () => ({ mudou: false }), guardar: async () => ({ guardou: false }), parou: () => {}, consumirParado: () => false, limparParadas: async () => [],
    navegador: () => 'nenhum',
  };
}

test('cancelar a primeira mensagem depois do init: a segunda usa --resume, não --session-id', async (t) => {
  const raiz = pasta(t), registro = join(raiz, 'reg.jsonl');
  let cfg = { dormir: 400, registro };
  const rodar = (o) => rodarReal({ ...o, bin: process.execPath, binArgs: [FALSO], env: { FALSO_CLAUDE: JSON.stringify(cfg) } });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar, ciclo: cicloFalso(raiz), env: {} });
  const primeira = cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' }), true);
  assert.equal((await primeira).parado, true, 'parar responde normal, sem 499');
  cfg = { registro };
  const r = await cc.enviar({ texto: 'de novo', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(r.mensagem, /Editei a skill/);
  const linhas = (await readFile(registro, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(linhas[0].args.includes('--session-id'));
  assert.ok(linhas.at(-1).args.includes('--resume') && !linhas.at(-1).args.includes('--session-id'));
});

test('clone com outro nome mas remoto do caixa-de-ferramentas: ganha a trava de push (pushurl) e escreve como os outros', async (t) => {
  const raiz = pasta(t), reposDir = join(raiz, 'repos'), dir = join(reposDir, 'ub');
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: dir }); execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:AcmeLabs/caixa-de-ferramentas.git'], { cwd: dir });
  // Fixture do cliente do dono: o caixa-de-ferramentas é o repo só leitura (config/cliente.json, repos.soLeitura).
  mkdirSync(join(raiz, 'config'), { recursive: true }); writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ repos: { soLeitura: ['AcmeLabs/caixa-de-ferramentas'] } }));
  const clones = [], chamadas = [];
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(raiz, { escrita: false }), reposDir, clonar: async (o) => { clones.push(!!o.repoTravado); }, rodar: async (o) => { chamadas.push(o); return { texto: 'ok', erro: null, sessao: o.sessao, custo: null, uso: null }; } });
  await cc.enviar({ texto: 'no ub, onde fica o login?', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(clones, [false, true]);
  assert.equal(chamadas[0].leitura, false, 'acesso completo sempre (19 dez 2026)');
  assert.ok(chamadas[0].settings.permissions.allow.includes('Edit'));
});

test('estado rápido devolve o último valor na hora e renova em segundo plano', async (t) => {
  const raiz = pasta(t); let agora = 1000, chamadas = 0, valor = { estado: 'logado', dica: '' };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, agora: () => agora, ciclo: cicloFalso(raiz), login: async () => { chamadas++; return valor; } });
  assert.equal((await cc.estado()).estado, 'logado');
  valor = { estado: 'expirou', dica: 'x' }; agora += 60_000;
  assert.equal((await cc.estado({ rapido: true })).estado, 'logado', 'valor velho, sem esperar');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await cc.estado({ rapido: true })).estado, 'expirou', 'a renovação chegou');
  assert.equal(chamadas, 2);
});

// ---------- rotas: duas pessoas ----------
async function subir(t, claudeCode) {
  const raiz = await mkdtemp(join(tmpdir(), 'cc-rota2-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true } })); await writeFile(join(raiz, 'MEMORY.md'), '# F\n'); usarFila(raiz, filaEmMemoria());
  const { definirSenha } = await import('../../ops/pessoas/senha.mjs'); for (const p of ['ana', 'bia']) definirSenha(raiz, p, `senha-de-${p}-123`);
  const s = criarServidor({ raiz, senha: 'x', agente: criarAgente({ raiz, perguntar: async () => 'oi', env: {} }), claudeCode, sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (quem) => {
    const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: quem, senha: `senha-de-${quem}-123` }) });
    const auth = { cookie: e.headers.get('set-cookie').split(';')[0] };
    const csrf = (await (await fetch(url + '/api/agente', { headers: auth })).json()).csrf;
    return { post: (r, corpo) => fetch(url + r, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }), get: (r) => fetch(url + r, { headers: auth }) };
  };
  return { entrar, url };
}

test('rota: conversa de outra pessoa é 404 (mensagem e cancelar); sem sessão é 401', async (t) => {
  const cc = { estado: async () => ({ estado: 'logado', dica: '' }), enviar: async (a) => ({ mensagem: 'ok', custo: null, modelo: 'claude-code', uso: null }), cancelar: () => true, andamento: () => [], limpar: async () => [] };
  const { entrar, url } = await subir(t, cc);
  const ana = await entrar('ana'), bia = await entrar('bia');
  assert.equal((await ana.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA })).status, 200);
  assert.equal((await bia.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA })).status, 404);
  assert.equal((await bia.post('/api/claude-code/cancelar', { conversa: CONVERSA })).status, 404);
  assert.equal((await ana.post('/api/claude-code/cancelar', { conversa: CONVERSA })).status, 200);
  assert.equal((await fetch(url + '/api/claude-code/estado')).status, 401);
});
