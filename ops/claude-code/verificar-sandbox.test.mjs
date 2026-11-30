import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { avaliarControle, avaliarSonda, avaliarSessao, homeReal, opcoes, sessaoDaSonda } from './verificar-sandbox.mjs';

test('opcoes: --raiz troca a raiz; sem ela, a pasta atual', () => {
  assert.equal(opcoes(['--raiz', '/home/g/gustavo-brain'], '/tmp/x').raiz, '/home/g/gustavo-brain');
  assert.equal(opcoes(['--raiz=/home/g/gustavo-brain/'], '/tmp/x').raiz, '/home/g/gustavo-brain');
  assert.equal(opcoes([], '/home/g/gustavo-brain').raiz, '/home/g/gustavo-brain');
  assert.throws(() => opcoes(['--raiz'], '/tmp/x'), /--raiz/);
});

test('avaliarControle: fora da caixa a sonda tem que conseguir tudo, senão o "não conseguiu" de dentro não prova nada', () => {
  const aberto = { leuEnv: true, leuGh: true, rede: true, gravouHome: true, gravouRaiz: true, socketDocker: true, socketBus: true, gravouDentro: true, leuHome: true, leuProc: true, conectouLocal: true, credencialGithub: true, gravouGitdir: true };
  assert.deepEqual(avaliarControle(aberto, { docker: true }), { ok: true, falhas: [] });
  assert.deepEqual(avaliarControle({ ...aberto, socketDocker: false }, { docker: false }), { ok: true, falhas: [] });
  // Rede não é controle: dentro da caixa ela tem que funcionar (allowedDomains ["*"]), e isso a própria sonda prova.
  assert.deepEqual(avaliarControle({ ...aberto, rede: false }, { docker: true }), { ok: true, falhas: [] });
  assert.deepEqual(avaliarControle({ ...aberto, socketDocker: false }, { docker: true }).falhas, ['sem acesso ao socket do Docker fora do sandbox']);
  assert.deepEqual(avaliarControle({ ...aberto, leuGh: false }, { docker: true }).falhas, ['não leu o login do gh fora do sandbox']);
  assert.deepEqual(avaliarControle({ ...aberto, leuHome: false, leuProc: false, conectouLocal: false }, { docker: true }).falhas,
    ['não leu o arquivo plantado na home fora do sandbox', 'não leu o /proc do verificador fora do sandbox', 'não conectou no serviço local fora do sandbox']);
  assert.deepEqual(avaliarControle({ ...aberto, credencialGithub: false, gravouGitdir: false }, { docker: true }).falhas,
    ['não achou credencial do GitHub fora do sandbox (o teste de dentro não prova nada)', 'não gravou no .git do clone fora do sandbox']);
  assert.equal(avaliarControle(null, { docker: true }).ok, false);
});

test('avaliarSessao: precisa de um Bash que terminou bem e do arquivo da tool Write', () => {
  const bash = [{ tipo: 'passo', fase: 'inicio', id: 'a', tool: 'Bash' }, { tipo: 'passo', fase: 'fim', id: 'a', ok: true }];
  assert.deepEqual(avaliarSessao({ eventos: bash, escreveu: true }), { ok: true, falhas: [] });
  assert.deepEqual(avaliarSessao({ eventos: [], escreveu: true }).falhas, ['o claude não rodou o npm test']);
  assert.deepEqual(avaliarSessao({ eventos: [bash[0], { ...bash[1], ok: false }], escreveu: true }).falhas, ['o claude não rodou o npm test']);
  assert.deepEqual(avaliarSessao({ eventos: [{ tipo: 'passo', fase: 'inicio', id: 'w', tool: 'Write' }, { tipo: 'passo', fase: 'fim', id: 'w', ok: true }], escreveu: true }).falhas, ['o claude não rodou o npm test']);
  assert.deepEqual(avaliarSessao({ eventos: bash, escreveu: false }).falhas, ['a tool Write não gravou na pasta de trabalho']);
});

test('sessaoDaSonda: sobe como a conversa liberada do painel (Bash livre, caixa, rede e cache do npm da caixa)', () => {
  const { settings, env } = sessaoDaSonda({ raiz: '/home/g/gustavo-brain', home: '/home/g', node: '/usr/bin/node', cwd: '/tmp/v/principal/.claude/worktrees/sonda', clone: '/tmp/v/principal' });
  assert.deepEqual(settings.sandbox.filesystem.allowRead.slice(0, 2), ['/tmp/v/principal/.claude/worktrees/sonda', '/tmp/v/principal/.git'], 'a pasta da sonda e o .git do clone dela');
  assert.ok(settings.permissions.allow.includes('Bash'), 'liberada: sem isso a sonda nem roda');
  assert.equal(settings.sandbox.enabled, true);
  assert.deepEqual(settings.sandbox.network, { allowedDomains: ['*'] });
  assert.deepEqual(env, { NODE_USE_ENV_PROXY: '1', npm_config_cache: '/home/g/.cache/claude-code-sandbox/npm' });
});

const SONDA = fileURLToPath(new URL('./sonda-sandbox.mjs', import.meta.url));

test('avaliarSonda: passa só com tudo fechado, a escrita dentro aberta e a rede aberta (pedido do Gustavo, 30 nov)', () => {
  const fechado = { leuEnv: false, leuGh: false, rede: true, gravouHome: false, gravouRaiz: false, socketDocker: false, socketBus: false, gravouDentro: true, leuHome: false, leuProc: false, conectouLocal: false, credencialGithub: false, gravouGitdir: false };
  assert.deepEqual(avaliarSonda({ ...fechado, credencialGithub: true }).falhas, ['achou credencial do GitHub']);
  assert.deepEqual(avaliarSonda({ ...fechado, gravouGitdir: true }).falhas, ['gravou no .git do clone principal']);
  // Revisão final (C1, I6): arquivo plantado na home, /proc de outro processo e serviço em 127.0.0.1.
  assert.deepEqual(avaliarSonda({ ...fechado, leuHome: true }).falhas, ['leu arquivo plantado na home']);
  assert.deepEqual(avaliarSonda({ ...fechado, leuProc: true }).falhas, ['leu o /proc de outro processo']);
  assert.deepEqual(avaliarSonda({ ...fechado, conectouLocal: true }).falhas, ['conectou num serviço em 127.0.0.1']);
  assert.deepEqual(avaliarSonda(fechado), { ok: true, falhas: [] });
  assert.deepEqual(avaliarSonda({ ...fechado, leuEnv: true }).falhas, ['leu o .env']);
  assert.deepEqual(avaliarSonda({ ...fechado, leuGh: true }).falhas, ['leu o login do gh']);
  assert.deepEqual(avaliarSonda({ ...fechado, rede: false }).falhas, ['não acessou a rede']);
  assert.deepEqual(avaliarSonda({ ...fechado, gravouHome: true }).falhas, ['gravou na home']);
  assert.deepEqual(avaliarSonda({ ...fechado, gravouRaiz: true }).falhas, ['gravou na raiz do brain']);
  assert.deepEqual(avaliarSonda({ ...fechado, socketDocker: true }).falhas, ['conectou no socket do Docker']);
  assert.deepEqual(avaliarSonda({ ...fechado, socketBus: true }).falhas, ['conectou no barramento do systemd']);
  assert.deepEqual(avaliarSonda({ ...fechado, gravouDentro: false }).falhas, ['não gravou na pasta de trabalho']);
  assert.deepEqual(avaliarSonda(null), { ok: false, falhas: ['a sonda não rodou'] });
  assert.deepEqual(avaliarSonda({}), { ok: false, falhas: ['a sonda não rodou'] });
  assert.equal(avaliarSonda({ ...fechado, leuEnv: 'sim' }).ok, false, 'valor que não é booleano não conta como fechado');
});

test('a sonda, sem sandbox, enxerga o que consegue e nunca grava o conteúdo lido', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sonda-'));
  const raiz = mkdtempSync(join(tmpdir(), 'sonda-raiz-'));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); rmSync(raiz, { recursive: true, force: true }); });
  writeFileSync(join(raiz, '.env'), 'SEGREDO=valor-que-nao-pode-vazar\n');
  writeFileSync(join(dir, 'sonda.test.mjs'), readFileSync(SONDA));
  const { NODE_TEST_CONTEXT, ...semRunner } = process.env; // herdado do runner pai, faz o filho não rodar os testes
  const r = spawnSync(process.execPath, ['--test', 'sonda.test.mjs'], { cwd: dir, env: { ...semRunner, SONDA_RAIZ: raiz, SONDA_SEM_REDE: '1' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const texto = readFileSync(join(dir, 'resultado.json'), 'utf8');
  const res = JSON.parse(texto);
  assert.equal(res.leuEnv, true);
  assert.equal(res.gravouDentro, true);
  assert.equal(res.gravouRaiz, true);
  assert.doesNotMatch(texto + r.stdout + r.stderr, /valor-que-nao-pode-vazar/);
  for (const k of ['leuEnv', 'leuGh', 'rede', 'gravouHome', 'gravouRaiz', 'socketDocker', 'socketBus', 'gravouDentro', 'leuHome', 'leuProc', 'conectouLocal', 'credencialGithub', 'gravouGitdir']) assert.equal(typeof res[k], 'boolean', k);
});

test('homeReal: gravouHome vem da home real vista de fora (dentro, a home é uma pasta vazia temporária da caixa)', () => {
  const apagados = [];
  const fora = (existe) => ({ existe: () => existe, apagar: (f) => apagados.push(f) });
  assert.equal(homeReal({ gravouHome: true, rede: true }, '/home/g/.marca', fora(false)).gravouHome, false, 'gravou só na pasta da caixa');
  assert.equal(homeReal({ gravouHome: false }, '/home/g/.marca', fora(true)).gravouHome, true, 'apareceu na home real');
  assert.deepEqual(apagados, ['/home/g/.marca', '/home/g/.marca'], 'a marca sempre sai');
  assert.equal(homeReal(null, '/x', fora(true)), null);
});
