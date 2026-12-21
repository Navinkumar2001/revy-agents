// Login de conta do Claude pelo painel com um processo falso no lugar do `claude auth login`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { criarLoginClaude } from './claude-login.mjs';

const LINK = 'https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz';

// Processo de mentira: imprime o link como o CLI 2.1.332 e, ao receber o código, sai com `saida`.
function processoFalso({ imprime = `If the browser didn't open, visit:\n${LINK}\nPaste code here if prompted > `, saida = 0 } = {}) {
  const chamadas = [];
  const iniciar = (bin, args, opcoes) => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
    p.recebido = '';
    p.stdin = { write: (t) => { p.recebido += t; setImmediate(() => p.emit('close', saida)); }, on() {} };
    p.kill = () => { p.morto = true; };
    chamadas.push({ bin, args, opcoes, p });
    setImmediate(() => { if (imprime === null) p.emit('close', 1); else p.stdout.emit('data', imprime); });
    return p;
  };
  return { iniciar, chamadas };
}

test('abre o login na pasta da conta, devolve o link e manda o código ao mesmo processo', async () => {
  const f = processoFalso();
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: { PATH: '/bin', HOME: '/casa', ANTHROPIC_API_KEY: 'nao', SEGREDO: 'nao' }, iniciar: f.iniciar });
  assert.deepEqual(await l.comecar('trabalho'), { url: LINK });
  const { args, opcoes, p } = f.chamadas[0];
  assert.deepEqual(args, ['auth', 'login', '--claudeai']);
  assert.equal(opcoes.env.CLAUDE_CONFIG_DIR, join('/casa', '.claude-contas', 'trabalho'));
  assert.equal(opcoes.env.ANTHROPIC_API_KEY, undefined);
  assert.equal(opcoes.env.SEGREDO, undefined);
  assert.deepEqual(await l.codigo('trabalho', '  abc123#def456  '), { ok: true });
  assert.equal(p.recebido, 'abc123#def456\n');
  assert.equal(l.aberto('trabalho'), false);
});

test('a pessoal loga no ~/.claude de sempre, sem CLAUDE_CONFIG_DIR', async () => {
  const f = processoFalso();
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: { PATH: '/bin' }, iniciar: f.iniciar });
  await l.comecar('pessoal');
  assert.equal(f.chamadas[0].opcoes.env.CLAUDE_CONFIG_DIR, undefined);
});

test('código recusado pelo CLI devolve ok falso; código torto e login fechado são recusados antes', async () => {
  const f = processoFalso({ saida: 1 });
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await assert.rejects(l.codigo('trabalho', 'abc123#def456'), { status: 409 });
  await l.comecar('trabalho');
  await assert.rejects(l.codigo('trabalho', 'com espaço no meio'), { status: 400 });
  assert.equal(f.chamadas[0].p.recebido, '');
  assert.deepEqual(await l.codigo('trabalho', 'abc123#def456'), { ok: false });
});

test('CLI que sai sem link vira 502; abrir de novo encerra o login anterior da conta', async () => {
  const sem = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: processoFalso({ imprime: null }).iniciar });
  await assert.rejects(sem.comecar('trabalho'), { status: 502 });
  const f = processoFalso();
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await l.comecar('trabalho'); await l.comecar('trabalho');
  assert.equal(f.chamadas[0].p.morto, true);
  assert.equal(f.chamadas[1].p.morto, undefined);
});

test('nome de conta inválido não abre processo', async () => {
  const f = processoFalso();
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await assert.rejects(l.comecar('../fora'), { status: 400 });
  assert.equal(f.chamadas.length, 0);
});

test('dois cliques seguidos: o primeiro login morre e não derruba o segundo', async () => {
  const chamadas = [];
  const iniciar = (bin, args, opcoes) => {
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
    p.stdin = { write() {}, on() {} };
    // O processo morto avisa que fechou, como o de verdade.
    p.kill = () => { p.morto = true; setImmediate(() => p.emit('close', null)); };
    chamadas.push(p);
    setImmediate(() => p.stdout.emit('data', `visit:\n${LINK}\nPaste code here if prompted > `));
    return p;
  };
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar });
  const primeiro = l.comecar('trabalho');
  const segundo = l.comecar('trabalho');
  await Promise.allSettled([primeiro]);
  assert.deepEqual(await segundo, { url: LINK });
  await new Promise((ok) => setImmediate(ok));
  assert.equal(l.aberto('trabalho'), true);
  assert.equal(chamadas[1].morto, undefined);
});

// No PC da pessoa o navegador alcança o localhost do CLI: o login termina sem código e o CLI sai sozinho.
function processoQueSaiSozinho(saida) {
  const chamadas = [];
  const iniciar = () => {
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter();
    p.recebido = '';
    p.stdin = { write: (t) => { p.recebido += t; }, on() {} };
    p.kill = () => { p.morto = true; };
    p.sair = () => p.emit('close', saida);
    chamadas.push(p);
    setImmediate(() => p.stdout.emit('data', `visit:\n${LINK}\nPaste code here if prompted > `));
    return p;
  };
  return { iniciar, chamadas };
}

test('login que termina sozinho com 0: esperarFim devolve ok sem código nenhum', async () => {
  const f = processoQueSaiSozinho(0);
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await l.comecar('pessoal');
  const fim = l.esperarFim('pessoal', 5000);
  f.chamadas[0].sair();
  assert.deepEqual(await fim, { ok: true });
  assert.equal(f.chamadas[0].recebido, '');
  assert.equal(f.chamadas[0].morto, undefined);
  assert.equal(l.aberto('pessoal'), false);
});

test('login que termina sozinho com erro: esperarFim devolve ok falso', async () => {
  const f = processoQueSaiSozinho(1);
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await l.comecar('pessoal');
  const fim = l.esperarFim('pessoal', 5000);
  f.chamadas[0].sair();
  assert.deepEqual(await fim, { ok: false });
  // O código colado depois de um fim com erro não vai a um CLI que já saiu.
  await assert.rejects(l.codigo('pessoal', 'abc123#def456'), { status: 409 });
  assert.equal(f.chamadas[0].recebido, '');
});

test('código colado depois que o CLI saiu sozinho devolve o mesmo sucesso, sem escrever no stdin', async () => {
  const f = processoQueSaiSozinho(0);
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await l.comecar('pessoal');
  const fim = l.esperarFim('pessoal', 5000);
  f.chamadas[0].sair();
  await fim;
  assert.deepEqual(await l.codigo('pessoal', 'abc123#def456'), { ok: true });
  // A espera que chega depois do fim também vê o resultado.
  assert.deepEqual(await l.esperarFim('pessoal', 5000), { ok: true });
  assert.equal(f.chamadas[0].recebido, '');
});

test('esperarFim com o tempo vencido devolve null e o login segue aberto para o código', async () => {
  const f = processoFalso();
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await l.comecar('trabalho');
  assert.equal(await l.esperarFim('trabalho', 20), null);
  assert.equal(l.aberto('trabalho'), true);
  assert.equal(f.chamadas[0].p.morto, undefined);
  // A espera e o código ao mesmo tempo (a VPS): os dois veem o fim.
  const espera = l.esperarFim('trabalho', 5000);
  assert.deepEqual(await l.codigo('trabalho', 'abc123#def456'), { ok: true });
  assert.deepEqual(await espera, { ok: true });
});

test('esperarFim sem login aberto, ou com o login trocado no meio, é 409', async () => {
  const f = processoQueSaiSozinho(0);
  const l = criarLoginClaude({ bin: 'claude', home: '/casa', env: {}, iniciar: f.iniciar });
  await assert.rejects(l.esperarFim('pessoal', 20), { status: 409 });
  await l.comecar('pessoal');
  const antiga = assert.rejects(l.esperarFim('pessoal', 5000), { status: 409 });
  await l.comecar('pessoal');
  await antiga;
  assert.equal(f.chamadas[0].morto, true);
});
