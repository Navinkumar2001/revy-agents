import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { gravarLimites } from '../../ops/claude-code/limites.mjs';
import { criarClaudeCode } from './claude-code.mjs';
import { criarLeituraDoUso, criarUsoRecente } from './leitura-do-uso.mjs';
import { criarLimitesProvedores } from './limites-provedores.mjs';
import { criarServidor } from './server.mjs';

const MIN = 60_000, T0 = Date.UTC(2026, 11, 22, 12, 0);

// Relógio falso e contas de mentira: `passar(n)` anda n minutos, com um tique por minuto, como o painel faz. Cada leitura leva
// `demora` ms, como a de verdade; o tique que chega no meio de uma leitura é pulado. `desvio(n)`: quanto o tique n sai da hora.
function montar({ demora = 5_000, desvio = () => 0, contas = { pessoal: null, trabalho: null, 'opencode:go': null }, falha = new Set(), semLogin = new Set() } = {}) {
  let t = T0, minuto = 0;
  const lidas = [], lidoEm = { ...contas };
  const uso = criarUsoRecente({ agora: () => t });
  const leitura = criarLeituraDoUso({
    emUso: uso.emUso, agora: () => t,
    contas: async () => Object.keys(lidoEm).map((id) => ({ id, lidoEm: lidoEm[id], logada: !semLogin.has(id) })),
    ler: async (id) => { lidas.push([id, minuto]); t += demora; if (falha.has(id)) throw new Error('fora do ar'); lidoEm[id] = t; },
  });
  const passar = async (minutos) => { for (let i = 0; i < minutos; i++) { const hora = T0 + ++minuto * MIN + desvio(minuto); if (hora < t) continue; t = hora; await leitura.tique(); } };
  // Uma resposta em curso: `acabar()` a termina.
  const responder = () => { let acabar; const fim = uso.durante(() => new Promise((ok) => { acabar = ok; })); return async () => { acabar(); await fim; }; };
  return { lidas, lidoEm, leitura, passar, responder, de: (id) => lidas.filter(([x]) => x === id).map(([, m]) => m) };
}

test('com uma resposta em curso, todas as contas e o OpenCode são lidos a cada 10 minutos', async () => {
  const m = montar({ contas: { pessoal: T0, trabalho: T0, 'opencode:go': T0 } });
  m.responder();
  await m.passar(20);
  for (const id of ['pessoal', 'trabalho', 'opencode:go']) assert.deepEqual(m.de(id), [10, 20], id);
});

test('a leitura demorada não atrasa a seguinte: segue de 10 em 10 minutos, com o relógio do tique adiantado ou atrasado', async () => {
  for (const demora of [0, 200, 5_000, 25_000, 60_000]) for (const desvio of [() => 0, (n) => (n % 20 ? 40 : -40)]) {
    const m = montar({ demora, desvio });
    m.responder();
    await m.passar(41);
    for (const id of ['pessoal', 'trabalho', 'opencode:go']) assert.deepEqual(m.de(id), [1, 11, 21, 31, 41], `${id}, ${demora} ms`);
  }
});

test('leitura de fora (botão ou fim de resposta) depois da automática: a próxima espera 10 minutos inteiros dela', async () => {
  const m = montar({ contas: { pessoal: null } });
  m.responder();
  await m.passar(5);
  m.lidoEm.pessoal = T0 + 5.5 * MIN;
  await m.passar(15);
  assert.deepEqual(m.de('pessoal'), [1, 16], 'aos 15 minutos ela tinha 9 e meio');
});

test('sem uso não há leitura; depois da última resposta as leituras param, porque ler não conta como uso', async () => {
  const m = montar();
  await m.passar(8 * 60);
  assert.deepEqual(m.lidas, []);
  const acabar = m.responder();
  await m.passar(1); await acabar();
  await m.passar(8 * 60);
  assert.deepEqual(m.de('pessoal'), [481, 491], 'uma com a resposta em curso, outra 9 min e 45 s depois do fim dela, e mais nenhuma na noite inteira');
});

test('resposta curta, que começa e acaba entre dois tiques, também conta como uso por 10 minutos', async () => {
  const m = montar();
  await m.responder()();
  await m.passar(1);
  assert.deepEqual(m.de('trabalho'), [1]);
});

test('conta lida há menos de 10 minutos espera; conta sem login é pulada', async () => {
  const m = montar({ contas: { pessoal: T0 - 2 * MIN, trabalho: T0 - 11 * MIN, vencida: null }, semLogin: new Set(['vencida']) });
  m.responder();
  await m.passar(1); // pessoal: 3 min; trabalho: 12 min
  assert.deepEqual(m.lidas, [['trabalho', 1]]);
});

test('leitura que falha mantém o número antigo, não segura as outras e só é tentada de novo 10 minutos depois', async () => {
  const velha = T0 - 60 * MIN, m = montar({ contas: { pessoal: velha, trabalho: velha }, falha: new Set(['pessoal']) });
  m.responder();
  await m.passar(12);
  assert.deepEqual(m.de('pessoal'), [1, 11]);
  assert.deepEqual(m.de('trabalho'), [1, 11]);
  assert.equal(m.lidoEm.pessoal, velha);
  assert.equal(m.lidoEm.trabalho, T0 + 11 * MIN + 10_000, 'a hora de quando a leitura acabou');
});

test('uma conta por vez, sem dois tiques ao mesmo tempo, e o tique nunca lança', async () => {
  let juntas = 0, pico = 0; const lidas = [];
  const leitura = criarLeituraDoUso({ emUso: () => true, agora: () => T0, contas: async () => ['a', 'b'].map((id) => ({ id, lidoEm: null, logada: true })),
    ler: async (id) => { pico = Math.max(pico, ++juntas); await new Promise((ok) => setTimeout(ok, 5)); juntas--; lidas.push(id); } });
  await Promise.all([leitura.tique(), leitura.tique()]);
  assert.deepEqual([pico, lidas], [1, ['a', 'b']]);
  await criarLeituraDoUso({ emUso: () => true, agora: () => T0, contas: async () => { throw new Error('arquivo torto'); }, ler: async () => {} }).tique();
});

test('usoRecente: a tarefa que falha também termina, e a resposta dela passa adiante', async () => {
  let t = T0; const uso = criarUsoRecente({ agora: () => t });
  assert.equal(uso.emUso(), false);
  await assert.rejects(uso.durante(async () => { throw new Error('caiu'); }), /caiu/);
  assert.equal(await uso.durante(async () => 7), 7);
  t += 9 * MIN; assert.equal(uso.emUso(), true);
  t += MIN; assert.equal(uso.emUso(), false);
});

// O painel inteiro, com o `claude`, o gateway e o OpenCode falsos: a resposta é de verdade, só o que ela chama não gasta nada.
async function painel(t, { terminal = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'leitura-uso-')); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado']) mkdirSync(join(raiz, d), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal, modulos: { contasClaude: true } }));
  writeFileSync(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  let hora = T0; const agora = () => hora, env = { OPENCODE_API_KEY: 'k' }, lidas = [], gateway = [];
  const janela = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.34, resetsAt: T0 / 1000 + 3600, status: 'allowed' } } } });
  const claudeCode = criarClaudeCode({ raiz, env, home: join(raiz, 'casa'), estadoPassos: () => raiz, agora, segredos: () => [], login: async () => ({ estado: 'logado', dica: '' }),
    rodar: async (o) => ({ texto: 'feito', erro: null, sessao: o.sessao }), executarLimites: async (bin, args, { ambiente }) => { lidas.push(/trabalho$/.test(ambiente.CLAUDE_CONFIG_DIR ?? '') ? 'trabalho' : 'pessoal'); return { stdout: janela }; },
    ciclo: { estadoDe: () => null, preparar: async () => ({ cwd: raiz, primeira: true }), iniciou() {}, parou() {}, consumirParado: () => false, fechar: async () => ({ mudou: false }), navegador: () => 'nenhum', limparParadas: async () => [] } });
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true, enviar: async (d) => { gateway.push(d.escolha.modelo); return { mensagem: 'oi', custo: null, modelo: null }; } };
  const limitesProvedores = criarLimitesProvedores({ raiz, env, agora, buscar: async () => { lidas.push('opencode'); return { ok: false }; } });
  const servidor = criarServidor({ raiz, senha: 'x', env: { ...env, DEEPSEEK_API_KEY: 'k' }, agora, agente, claudeCode, limitesProvedores, sincronizar: () => ({ status: 'ok' }), pausaSync: 0,
    conversas: { donaDe: async () => 'ana', registrar: async () => ({}), listar: async () => [] }, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok)); t.after(() => { servidor.closeAllConnections(); return new Promise((ok) => servidor.close(ok)); });
  const url = `http://127.0.0.1:${servidor.address().port}`;
  const entrou = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrou.headers.get('set-cookie').split(';')[0], { csrf } = await (await fetch(url + '/api/agente', { headers: { cookie } })).json();
  const noGateway = async (modelo) => { const r = await fetch(url + '/api/agente/mensagem', { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf, origin: url }, body: JSON.stringify({ texto: 'oi', conversa: crypto.randomUUID(), modelo, esforco: 'max' }) }); assert.equal(r.status, 200, await r.clone().text()); };
  return { raiz, claudeCode, lidas, gateway, noGateway, passar: (min) => { hora += min * MIN; return servidor.leituraDoUso.tique(); }, consultar: () => fetch(url + '/api/limites', { headers: { cookie } }).then((r) => r.json()), agora };
}

test('no painel: a resposta no Claude põe as contas e o OpenCode para ler; parado, nada lê, nem com a aba consultando', async (t) => {
  const p = await painel(t);
  await p.consultar(); p.lidas.length = 0; // painel recém-iniciado: o OpenCode é lido uma vez
  await p.passar(20); await p.consultar();
  assert.deepEqual(p.lidas, [], 'ninguém usou nada');
  gravarLimites(p.raiz, 'trabalho', {}, p.agora());
  await p.claudeCode.enviar({ texto: 'oi', conversa: '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana' });
  await p.passar(1);
  assert.deepEqual(p.lidas, ['pessoal', 'opencode'], 'trabalho foi lida há 1 minuto');
  for (let i = 0; i < 60; i++) { await p.passar(1); await p.consultar(); }
  assert.deepEqual(p.lidas, ['pessoal', 'opencode'], 'acabou o uso, acabaram as leituras');
});

test('no painel: o chat no OpenCode pelo gateway conta como uso; o DeepSeek direto, não', async (t) => {
  const p = await painel(t);
  await p.consultar(); await p.passar(20); p.lidas.length = 0;
  await p.noGateway('deepseek/deepseek-flash'); await p.passar(1);
  assert.deepEqual(p.lidas, []);
  await p.noGateway('opencode-go/deepseek-v4.1-flash'); await p.passar(1);
  assert.deepEqual(p.lidas, ['pessoal', 'trabalho', 'opencode']);
  assert.deepEqual(p.gateway, ['deepseek/deepseek-flash', 'opencode-go/deepseek-v4.1-flash']);
});

test('no painel sem o Claude no Chat, as contas dele não são lidas', async (t) => {
  const p = await painel(t, { terminal: false });
  await p.consultar(); await p.passar(20); p.lidas.length = 0;
  await p.noGateway('opencode-go/deepseek-v4.1-flash'); await p.passar(1);
  assert.deepEqual(p.lidas, ['opencode']);
});
