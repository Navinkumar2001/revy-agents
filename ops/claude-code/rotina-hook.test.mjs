import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registroEmMemoria } from '../aprovacao/aprovacao.mjs';
import { esperarAprovacao } from './aprovacao-espera.mjs';
import { decidirComando, cartaoDoComando, lerArgumentos } from './rotina-hook.mjs';

const HOOK = fileURLToPath(new URL('./rotina-hook.mjs', import.meta.url));
const SESSAO = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';

function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'rot-')); t.after(() => rmSync(p, { recursive: true, force: true })); return p; }
const argv = (dir, extra = {}) => {
  const a = { raiz: dir, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', cwd: dir, repo: 'AcmeLabs/repo-travado', pr: '530', ...extra };
  return Object.entries(a).filter(([, v]) => v !== undefined).flatMap(([k, v]) => [`--${k}`, String(v)]);
};
const chamar = (args, entrada) => {
  const r = spawnSync(process.execPath, [HOOK, ...args], { input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada), encoding: 'utf8', timeout: 20_000 });
  return { status: r.status, erro: r.stderr.trim() };
};
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });

test('hook: leitura passa (sai 0)', (t) => {
  assert.equal(chamar(argv(pasta(t)), bash('gh pr view 1 --repo AcmeLabs/repo-travado')).status, 0);
});

test('hook: negar sai 2 com o motivo no stderr', (t) => {
  const r = chamar(argv(pasta(t)), bash('gh auth token'));
  assert.equal(r.status, 2); assert.match(r.erro, /token/i);
});

test('hook: argumento faltando nega (cada um dos obrigatórios)', (t) => {
  const dir = pasta(t);
  for (const k of ['raiz', 'entrada', 'sessao', 'cron', 'cwd']) {
    const r = chamar(argv(dir, { [k]: undefined }), bash('ls'));
    assert.equal(r.status, 2, k);
  }
});

test('hook: repo sem pr (ou pr sem repo), repo inválido e pr inválido negam', (t) => {
  const dir = pasta(t);
  for (const extra of [{ pr: undefined }, { repo: undefined }, { repo: '../x/y' }, { repo: 'a/b c' }, { pr: '0' }, { pr: '-1' }, { pr: '1.5' }, { pr: 'abc' }, { pr: '12abc' }]) {
    assert.equal(chamar(argv(dir, extra), bash('ls')).status, 2, JSON.stringify(extra));
  }
  assert.equal(chamar(argv(dir, { repo: undefined, pr: undefined }), bash('ls')).status, 0, 'rotina sem PR passa');
});

test('hook: --cwd e --cabeca precisam ser absolutos, existentes e sem ..', (t) => {
  const dir = pasta(t);
  for (const extra of [{ cwd: 'relativo' }, { cwd: join(dir, 'nao-existe') }, { cwd: `${dir}/../x` }, { cabeca: 'relativo' }, { cabeca: join(dir, 'nao-existe') }, { cabeca: `${dir}/a/../b` }]) {
    assert.equal(chamar(argv(dir, extra), bash('ls')).status, 2, JSON.stringify(extra));
  }
  assert.equal(chamar(argv(dir, { cabeca: dir }), bash('ls')).status, 0);
});

test('hook: pastas vêm só da linha de comando: leitura absoluta fora delas não passa sem pedir', (t) => {
  const dir = pasta(t);
  // dentro das pastas passa; /proc nega por regra; o JSON do hook com cwd/pastas não muda nada
  assert.equal(chamar(argv(dir), bash(`ls ${dir.replace(/\\/g, '/')}`)).status, 0);
  const r = chamar(argv(dir), { ...bash('cat /proc/self/environ'), cwd: '/', pastas: ['/'] });
  assert.equal(r.status, 2);
});

test('hook: entrada ilegível e tool que não é Bash', (t) => {
  const dir = pasta(t);
  assert.equal(chamar(argv(dir), 'isto não é json').status, 2);
  assert.equal(chamar(argv(dir), { tool_name: 'Read', tool_input: { file_path: '/x' } }).status, 0);
  assert.equal(chamar(argv(dir), { tool_name: 'Bash', tool_input: {} }).status, 2, 'Bash sem comando nega');
  assert.equal(chamar(argv(dir), {}).status, 2, 'sem tool nega');
});

// ---- decidirComando em processo, com registro em memória -----------------------------------------------------------

function montar() {
  const reg = registroEmMemoria();
  let t = 1_000_000;
  const esperar = (o) => esperarAprovacao({
    registro: reg, entrada: 'gustavo', sessao: SESSAO, pessoas: { gustavo: { dono: true } }, lerAgentes: () => ({}), raiz: '/x',
    agora: () => t, dormir: async (ms) => { t += ms; }, prazoMs: 5000, intervaloMs: 1000, ...o,
  });
  return { reg, esperar };
}
const ALVO = { slug: 'AcmeLabs/repo-travado', numero: 530 };

test('decidirComando: pedir abre pedido de rotina com o cartão do comando e, sem resposta, nega por prazo', async () => {
  const { reg, esperar } = montar();
  const r = await decidirComando({ comando: 'gh pr close 530', alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  assert.equal(r.passa, false); assert.match(r.motivo, /Ninguém respondeu/);
  const [linha] = [...reg.linhas.values()];
  assert.equal(linha.cron, 'rev-1'); assert.equal(linha.canal, 'claude-code'); assert.equal(linha.tool, 'github__comando');
  assert.match(linha.titulo, /Você quer .* no GitHub\?/);
  assert.deepEqual(linha.detalhes, [['Comando', 'gh pr close 530']]);
});

test('decidirComando: comando que não é gh pede com o título de comando local', async () => {
  const { reg, esperar } = montar();
  await decidirComando({ comando: 'python3 -c "print(1)"', alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  const [linha] = [...reg.linhas.values()];
  assert.equal(linha.titulo, 'Você quer deixar a rotina rodar este comando?');
  assert.doesNotMatch(linha.titulo, /GitHub/);
});

test('decidirComando: o sim vale uma vez; o mesmo comando de novo pede outra vez', async () => {
  const { reg, esperar } = montar();
  const { decidir } = await import('../aprovacao/aprovacao.mjs');
  const comando = 'gh pr close 530';
  const p = decidirComando({ comando, alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar: (o) => esperar({ ...o, aoPedido: (a) => decidir(reg, { id: a.id, pessoa: 'gustavo', decisao: 'aceitar' }, 1_000_000) }) });
  assert.deepEqual(await p, { passa: true });
  const de_novo = await decidirComando({ comando, alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  assert.equal(de_novo.passa, false);
  assert.equal(reg.linhas.size, 2, 'abriu outro pedido');
});

test('decidirComando: negar não abre pedido; passar não abre pedido', async () => {
  const { reg, esperar } = montar();
  const n = await decidirComando({ comando: 'gh pr merge 530', alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  assert.equal(n.passa, false); assert.ok(n.motivo);
  assert.deepEqual(await decidirComando({ comando: 'git log --oneline -3', alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar }), { passa: true });
  assert.equal(reg.linhas.size, 0);
});

test('decidirComando: leitura por caminho absoluto só passa dentro das pastas dadas', async () => {
  const { reg, esperar } = montar();
  const base = { alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar };
  assert.deepEqual(await decidirComando({ ...base, comando: 'cat /srv/rotina/base/a.txt', pastas: ['/srv/rotina/base'], cwd: '/srv/rotina/base' }), { passa: true });
  assert.equal(reg.linhas.size, 0);
  const fora = await decidirComando({ ...base, comando: 'cat /srv/outra/a.txt', pastas: ['/srv/rotina/base'], cwd: '/srv/rotina/base' });
  assert.equal(fora.passa, false); assert.equal(reg.linhas.size, 1, 'fora das pastas abre pedido');
});

test('cartão: corta em 500 e tira controle e bidi do comando e da ação', () => {
  const sujo = `echo ‮evil\u0000\u001b[31m\n${'a'.repeat(600)}`;
  const c = cartaoDoComando(sujo, { acao: 'rodar ‮x\u0007' });
  const mostrado = c.detalhes[0][1];
  assert.ok(mostrado.length <= 501 && mostrado.endsWith('…'));
  assert.doesNotMatch(mostrado + c.titulo, /[\p{Cc}\p{Cf}]/u);
  assert.doesNotMatch(c.titulo, /GitHub/);
});

test('lerArgumentos: devolve erro para argumento repetido ou valor faltando', () => {
  assert.ok(lerArgumentos(['--raiz']).erro);
  assert.ok(lerArgumentos(['--raiz', '/a', '--raiz', '/b']).erro);
});
