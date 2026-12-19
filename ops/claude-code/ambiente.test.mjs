import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as ambientes from './ambiente.mjs';
import { ambienteDoFilho, ambienteLivre, somarConfigGit, ambienteRestrito } from './ambiente.mjs';
import { JANELA_DE_COMPACTACAO } from '../agente/modelo.mjs';

const chavesDoEnvExample = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8')
  .split('\n').map((l) => /^#?\s*([A-Z][A-Z0-9_]+)=/.exec(l)?.[1]).filter(Boolean);

test('o ambiente montado não leva nenhuma chave do .env.example nem GH_TOKEN/GITHUB_TOKEN', () => {
  const cheio = { PATH: '/bin', HOME: '/h', USER: 'g', LANG: 'pt_BR.UTF-8', LC_ALL: 'x', TZ: 'America/Sao_Paulo', TERM: 'xterm', TMPDIR: '/t', GH_TOKEN: 'a', GITHUB_TOKEN: 'b', GH_CONFIG_DIR: '/h/.config/gh', ANTHROPIC_BASE_URL: 'x', CLAUDE_CODE_USE_BEDROCK: '1' };
  for (const k of chavesDoEnvExample) cheio[k] = 'segredo';
  assert.ok(chavesDoEnvExample.length > 20, 'leu o .env.example');
  const e = ambienteDoFilho(cheio, { ghConfigDir: '/vazio' });
  for (const k of [...chavesDoEnvExample, 'GH_TOKEN', 'GITHUB_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK']) assert.equal(Object.hasOwn(e, k), false, k);
  assert.ok(!Object.values(e).includes('segredo'));
  assert.equal(e.GH_CONFIG_DIR, '/vazio', 'gh aponta para uma pasta vazia');
  for (const k of ['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TZ', 'TERM', 'TMPDIR']) assert.equal(e[k], cheio[k], k);
});

test('XDG_RUNTIME_DIR fica de fora (falaria com o systemd --user); config, data e cache passam', () => {
  const e = ambienteDoFilho({ XDG_RUNTIME_DIR: '/run/user/1000', XDG_CONFIG_HOME: '/c', XDG_DATA_HOME: '/d', XDG_CACHE_HOME: '/k', XDG_SESSION_ID: '3' }, { ghConfigDir: '/v' });
  assert.equal(Object.hasOwn(e, 'XDG_RUNTIME_DIR'), false); assert.equal(Object.hasOwn(e, 'XDG_SESSION_ID'), false);
  assert.deepEqual([e.XDG_CONFIG_HOME, e.XDG_DATA_HOME, e.XDG_CACHE_HOME], ['/c', '/d', '/k']);
});

test('ambienteLivre: passa tudo, menos chave de API', () => {
  const cheio = { PATH: '/bin', XDG_RUNTIME_DIR: '/run/user/1000', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus', GH_TOKEN: 'gh', PAINEL_SENHA: 'x',
    ANTHROPIC_API_KEY: 'a', ANTHROPIC_AUTH_TOKEN: 'b', CLAUDE_API_KEY: 'c', CLAUDE_CODE_OAUTH_TOKEN_API_KEY: 'd', SEM_VALOR: undefined };
  const e = ambienteLivre(cheio);
  for (const k of ['PATH', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'GH_TOKEN', 'PAINEL_SENHA']) assert.equal(e[k], cheio[k], k);
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN_API_KEY', 'SEM_VALOR']) assert.equal(Object.hasOwn(e, k), false, k);
});

// Revisão final, M9: cada processo do painel deixava uma cc-gh-vazio-* no /tmp. Agora ela sai no `exit`.
test('pastaGhVazia: a mesma pasta no processo, e ela some quando o processo termina', () => {
  const modulo = new URL('./ambiente.mjs', import.meta.url).href;
  const codigo = `const m = await import(${JSON.stringify(modulo)}); const a = m.pastaGhVazia(); if (a !== m.pastaGhVazia()) process.exit(2); console.log(a);`;
  const pasta = execFileSync(process.execPath, ['--input-type=module', '-e', codigo], { encoding: 'utf8' }).trim();
  assert.match(pasta, /cc-gh-vazio-/);
  assert.equal(existsSync(pasta), false);
});

test('ambiente restrito não leva nada do .env, GH_TOKEN, Cloudflare nem Telegram', () => {
  const e = ambienteRestrito({ PATH: '/bin', GH_TOKEN: 'x', CLOUDFLARE_API_TOKEN: 'y', TELEGRAM_BOT_TOKEN: 'z', BRAIN_DB_URL: 'w', HOME: '/home/d' }, { pasta: '/r', configDir: '/c', plataforma: 'linux' });
  assert.deepEqual(Object.keys(e).sort(), ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_CONFIG_DIR', 'HOME', 'PATH', 'TMPDIR', 'TZ']);
  assert.deepEqual(e, { PATH: '/bin', HOME: '/r', TMPDIR: '/r/tmp', TZ: 'America/Sao_Paulo', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400000' });
});

test('ambiente restrito: nenhuma chave do .env.example, idioma passa, fuso fixo, chave de API só a do provedor', () => {
  const cheio = { PATH: '/bin', LANG: 'pt_BR.UTF-8', LC_ALL: 'x', TZ: 'UTC', USER: 'g', SHELL: '/bin/bash', XDG_RUNTIME_DIR: '/run/user/1000', ANTHROPIC_API_KEY: 'sk-painel', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CONFIG_DIR: '/painel' };
  for (const k of chavesDoEnvExample) cheio[k] = 'segredo';
  const e = ambienteRestrito(cheio, { pasta: '/r', plataforma: 'linux' });
  assert.ok(!Object.values(e).includes('segredo'));
  assert.deepEqual(Object.keys(e).sort(), ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'HOME', 'LANG', 'LC_ALL', 'PATH', 'TMPDIR', 'TZ']);
  assert.equal(e.TZ, 'America/Sao_Paulo');
  const p = ambienteRestrito(cheio, { pasta: '/r', plataforma: 'linux', configDir: '/oc', provedor: { baseUrl: 'https://opencode.ai/zen/go', chave: 'oc-x', modelo: 'm' } });
  assert.equal(p.ANTHROPIC_BASE_URL, 'https://opencode.ai/zen/go'); assert.equal(p.ANTHROPIC_API_KEY, 'oc-x'); assert.equal(p.CLAUDE_CONFIG_DIR, '/oc');
  assert.deepEqual(Object.keys(p).sort(), ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_CONFIG_DIR', 'HOME', 'LANG', 'LC_ALL', 'PATH', 'TMPDIR', 'TZ']);
});

test('ambiente restrito no Windows: Path, as do sistema, USERPROFILE e TEMP/TMP na pasta', () => {
  const win = { Path: 'C:\\Windows', SYSTEMROOT: 'C:\\Windows', SystemRoot: 'C:\\Windows', WINDIR: 'C:\\Windows', PATHEXT: '.EXE', COMSPEC: 'cmd.exe', APPDATA: 'C:\\a', LOCALAPPDATA: 'C:\\l', USERPROFILE: 'C:\\Users\\g', GH_TOKEN: 'x' };
  const e = ambienteRestrito(win, { pasta: 'C:\\r', configDir: 'C:\\c', plataforma: 'win32' });
  assert.deepEqual(Object.keys(e).sort(), ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_CONFIG_DIR', 'COMSPEC', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'PATHEXT', 'Path', 'SYSTEMROOT', 'SystemRoot', 'TEMP', 'TMP', 'TZ', 'USERPROFILE', 'WINDIR']);
  assert.equal(e.USERPROFILE, 'C:\\r'); assert.equal(e.HOME, 'C:\\r'); assert.equal(e.HOMEDRIVE, 'C:'); assert.equal(e.HOMEPATH, '\\r'); assert.equal(e.TEMP, 'C:\\r\\tmp'); assert.equal(e.TMP, 'C:\\r\\tmp');
});

test('ambienteDoFilho: BRAIN_WORKSPACE e o GH_CONFIG_DIR do dono não chegam à checagem', () => {
  const e = ambienteDoFilho({ PATH: '/bin', BRAIN_WORKSPACE: '/dono/brain', GH_CONFIG_DIR: '/dono/gh' }, { ghConfigDir: '/vazio' });
  assert.equal(Object.hasOwn(e, 'BRAIN_WORKSPACE'), false);
  assert.equal(e.GH_CONFIG_DIR, '/vazio');
});

test('somarConfigGit: acrescenta as entradas depois das que já existem, sem sobrescrever', () => {
  const vazio = somarConfigGit({ A: '1' }, [['safe.bareRepository', 'explicit']]);
  assert.deepEqual(vazio, { A: '1', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.bareRepository', GIT_CONFIG_VALUE_0: 'explicit' });
  const com = somarConfigGit({ GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'a.b', GIT_CONFIG_VALUE_0: 'x', GIT_CONFIG_KEY_1: 'c.d', GIT_CONFIG_VALUE_1: 'y' }, [['safe.bareRepository', 'explicit']]);
  assert.equal(com.GIT_CONFIG_COUNT, '3');
  assert.equal(com.GIT_CONFIG_KEY_0, 'a.b'); assert.equal(com.GIT_CONFIG_VALUE_1, 'y');
  assert.equal(com.GIT_CONFIG_KEY_2, 'safe.bareRepository'); assert.equal(com.GIT_CONFIG_VALUE_2, 'explicit');
  for (const ruim of ['-1', 'x', '1.5']) assert.throws(() => somarConfigGit({ GIT_CONFIG_COUNT: ruim }, [['a.b', 'c']]), /GIT_CONFIG_COUNT/);
  // o git lê de verdade a entrada somada
  const r = execFileSync('git', ['config', '--get', 'safe.bareRepository'], { env: { ...process.env, ...com }, encoding: 'utf8' });
  assert.equal(r.trim(), 'explicit');
});

// Guarda: todo ambiente que este módulo monta para o `claude` leva a compactação dos 400 mil. Um construtor novo (ambienteXxx)
// cai aqui sozinho; se ele não levar a variável, o teste falha.
test('todo construtor de ambiente do claude leva CLAUDE_CODE_AUTO_COMPACT_WINDOW da constante única', () => {
  const construtores = Object.entries(ambientes).filter(([nome, f]) => /^ambiente[A-Z]/.test(nome) && typeof f === 'function');
  assert.deepEqual(construtores.map(([n]) => n).sort(), ['ambienteDoFilho', 'ambienteLivre', 'ambienteRestrito']);
  const painel = { PATH: '/bin', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '999999' };
  const args = { ambienteDoFilho: [painel, { ghConfigDir: '/v' }], ambienteLivre: [painel], ambienteRestrito: [painel, { pasta: '/r', plataforma: 'linux' }] };
  for (const [nome, f] of construtores) assert.equal(f(...args[nome]).CLAUDE_CODE_AUTO_COMPACT_WINDOW, String(JANELA_DE_COMPACTACAO), nome);
  assert.equal(JANELA_DE_COMPACTACAO, 400000);
});

test('app de desktop: o bash do MinGit e o ELECTRON_RUN_AS_NODE chegam ao claude', () => {
  const e = ambienteDoFilho({ CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Revy\\bash.exe', ELECTRON_RUN_AS_NODE: '1', GH_TOKEN: 'x' }, { ghConfigDir: '/tmp/gh' });
  assert.equal(e.CLAUDE_CODE_GIT_BASH_PATH, 'C:\\Revy\\bash.exe');
  assert.equal(e.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(e.GH_TOKEN, undefined);
});
