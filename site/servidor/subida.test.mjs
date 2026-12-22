// O painel de verdade, num processo próprio: a subida com a porta tomada, a sobra do anterior e a promessa solta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { usarFila } from '../../ops/empresa/brain.mjs';

const SERVIDOR = join(import.meta.dirname, 'server.mjs');
const filhos = [];

function workspace(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'subida-'));
  // Os `after` rodam na ordem em que entram: o painel sai antes da pasta, que no Windows ele segura.
  t.after(async () => {
    for (const p of filhos.splice(0)) if (p.exitCode === null && p.signalCode === null) { p.kill('SIGKILL'); await once(p, 'exit'); }
    rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  execFileSync('git', ['init', '-q', raiz]); mkdirSync(join(raiz, 'config')); mkdirSync(join(raiz, 'estado')); mkdirSync(join(raiz, 'casa'));
  writeFileSync(join(raiz, '.env'), ''); writeFileSync(join(raiz, 'config', 'cliente.json'), '{}');
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  return raiz;
}

function painel(raiz, porta, argumentos = []) {
  // Só o que o sistema exige: nada do banco nem das chaves de quem roda os testes.
  const env = Object.fromEntries(['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR'].filter((n) => process.env[n]).map((n) => [n, process.env[n]]));
  const p = spawn(process.execPath, [...argumentos, SERVIDOR], { cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, HOME: join(raiz, 'casa'), USERPROFILE: join(raiz, 'casa'), BRAIN_WORKSPACE: raiz, PAINEL_SENHA: 'senha-de-teste-123', PAINEL_PORT: String(porta), CLAUDE_BIN: 'nao-existe' } });
  p.saida = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { p.saida += d; });
  filhos.push(p);
  return p;
}
const ate = async (cond, ms = 20_000) => { const fim = Date.now() + ms; while (!(await cond())) { if (Date.now() > fim) return false; await new Promise((r) => setTimeout(r, 50)); } return true; };
const portaLivre = async () => { const s = createServer().listen(0, '127.0.0.1'); await once(s, 'listening'); const { port } = s.address(); s.close(); await once(s, 'close'); return port; };

test('porta tomada: o segundo painel sai com código 1 e não apaga o marcador do que está rodando', async (t) => {
  const raiz = workspace(t), marcador = join(raiz, '.git', 'brain-painel-ocupado.json');
  const outro = createServer().listen(0, '127.0.0.1'); await once(outro, 'listening'); t.after(() => outro.close());
  writeFileSync(marcador, JSON.stringify({ pid: process.pid }));
  const p = painel(raiz, outro.address().port);
  assert.ok(await ate(() => p.exitCode !== null), `ficou vivo: ${p.saida}`);
  assert.equal(p.exitCode, 1);
  assert.match(p.saida, /porta/);
  assert.ok(existsSync(marcador));
});

test('porta livre: a sobra do anterior sai antes do primeiro pedido, e promessa solta não derruba o painel', async (t) => {
  const raiz = workspace(t), marcador = join(raiz, '.git', 'brain-painel-ocupado.json'), porta = await portaLivre();
  writeFileSync(marcador, JSON.stringify({ pid: process.pid }));
  const solta = 'data:text/javascript,' + encodeURIComponent('const t = setInterval(() => { if (process.listenerCount("SIGTERM")) { clearInterval(t); setTimeout(() => Promise.reject(new Error("promessa solta")), 300); } }, 20);');
  const p = painel(raiz, porta, ['--import', solta]);
  assert.ok(await ate(() => /Painel local em/.test(p.saida)), p.saida);
  assert.ok(!existsSync(marcador));
  assert.ok(await ate(() => /promessa solta/.test(p.saida)), p.saida);
  assert.equal((await fetch(`http://127.0.0.1:${porta}/entrar`)).status, 200);
  assert.equal(p.exitCode, null);
});

test('erro com status que não é de HTTP (código de saída de comando) vira 500, sem a mensagem', async (t) => {
  const raiz = workspace(t);
  definirSenha(raiz, 'ana', 'senha-de-teste-123');
  let status = 1;
  usarFila(raiz, new Proxy(filaEmMemoria(), { get: () => () => { throw Object.assign(new Error('detalhe interno'), { status }); } }));
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  s.listen(0, '127.0.0.1'); await once(s, 'listening'); t.after(() => { s.closeAllConnections(); s.close(); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-de-teste-123' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const pedir = () => fetch(url + '/api/fila', { headers: { cookie }, signal: AbortSignal.timeout(5000) });
  for (status of [1, 128, 255, 204, '404', null]) {
    const resposta = await pedir();
    assert.equal(resposta.status, 500, String(status));
    assert.doesNotMatch(await resposta.text(), /detalhe interno/);
  }
  status = 409;
  const deVerdade = await pedir();
  assert.equal(deVerdade.status, 409);
  assert.equal((await deVerdade.json()).erro, 'detalhe interno');
});
