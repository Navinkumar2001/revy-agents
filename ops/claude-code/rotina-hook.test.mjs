import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registroEmMemoria } from '../aprovacao/aprovacao.mjs';
import { esperarAprovacao } from './aprovacao-espera.mjs';
import { decidirComando, cartaoDoComando, lerArgumentos } from './rotina-decisao.mjs';

const HOOK = fileURLToPath(new URL('./rotina-hook.mjs', import.meta.url));
const SESSAO = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';

function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'rot-')); t.after(() => rmSync(p, { recursive: true, force: true })); return p; }
const argv = (dir, extra = {}) => {
  const a = { raiz: dir, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', cwd: dir, repo: 'AcmeLabs/caixa-de-ferramentas', pr: '530', ...extra };
  return Object.entries(a).filter(([, v]) => v !== undefined).flatMap(([k, v]) => [`--${k}`, String(v)]);
};
const chamar = (args, entrada) => {
  const r = spawnSync(process.execPath, [HOOK, ...args], { input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada), encoding: 'utf8', timeout: 20_000 });
  return { status: r.status, erro: r.stderr.trim() };
};
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });

test('hook: leitura passa (sai 0)', (t) => {
  assert.equal(chamar(argv(pasta(t)), bash('gh pr view 1 --repo AcmeLabs/caixa-de-ferramentas')).status, 0);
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
  const dir = pasta(t), raiz = pasta(t); // a base da rotina nunca é a pasta do brain (conferirBaseDaRotina)
  // dentro das pastas passa; /proc nega por regra; o JSON do hook com cwd/pastas não muda nada
  assert.equal(chamar(argv(dir, { raiz }), bash(`ls ${dir.replace(/\\/g, '/')}`)).status, 0);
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
const ALVO = { slug: 'AcmeLabs/caixa-de-ferramentas', numero: 530 };

test('decidirComando: pedir abre pedido de rotina com o cartão do comando e, sem resposta, nega por prazo', async () => {
  const { reg, esperar } = montar();
  const r = await decidirComando({ comando: 'gh pr close 530', alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  assert.equal(r.passa, false); assert.match(r.motivo, /Ninguém respondeu/);
  const [linha] = [...reg.linhas.values()];
  assert.equal(linha.cron, 'rev-1'); assert.equal(linha.canal, 'claude-code'); assert.equal(linha.tool, 'github__comando');
  assert.match(linha.titulo, /Você quer .* no GitHub\?/);
  assert.deepEqual(linha.detalhes, [['Comando', 'gh pr close 530']]);
});

test('decidirComando: comando que não é gh pede com o título de comando local (rotina sem PR); na de review nega sem pedido', async () => {
  const { reg, esperar } = montar();
  const naRevisao = await decidirComando({ comando: 'python3 -c "print(1)"', alvo: ALVO, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  assert.equal(naRevisao.passa, false);
  assert.equal(reg.linhas.size, 0, "na rotina de review, programa fora da leitura nega sem abrir pedido");
  await decidirComando({ comando: 'python3 -c "print(1)"', alvo: null, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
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
  assert.equal(fora.passa, false); assert.equal(reg.linhas.size, 0, 'na rotina de review, fora das pastas nega sem pedido');
  const foraSemPR = await decidirComando({ ...base, alvo: null, comando: 'cat /srv/outra/a.txt', pastas: ['/srv/rotina/base'], cwd: '/srv/rotina/base' });
  assert.equal(foraSemPR.passa, false); assert.equal(reg.linhas.size, 1, 'na rotina sem PR, fora das pastas abre pedido');
});

test('cartão: corta em 500 e tira controle e bidi do comando e da ação', () => {
  const sujo = `echo ‮evil\u0000\u001b[31m\n${'a'.repeat(600)}`;
  const c = cartaoDoComando(sujo, { acao: 'rodar ‮x\u0007' });
  const mostrado = c.detalhes[0][1];
  assert.ok(mostrado.length <= 501 && mostrado.endsWith('…'));
  assert.doesNotMatch(mostrado + c.titulo, /[\p{Cc}\p{Cf}]/u);
  assert.doesNotMatch(c.titulo, /GitHub/);
});

test('hook chamado por um link para a pasta sai 2 (não 0 sem ler nada)', (t) => {
  const dir = pasta(t);
  const elo = join(dir, 'elo');
  symlinkSync(dirname(HOOK), elo, 'junction');
  const r = spawnSync(process.execPath, [join(elo, 'rotina-hook.mjs')], { input: JSON.stringify(bash('gh auth token')), encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.status, 2);
  const com = spawnSync(process.execPath, [join(elo, 'rotina-hook.mjs'), ...argv(dir)], { input: JSON.stringify(bash('gh auth token')), encoding: 'utf8', timeout: 20_000 });
  assert.equal(com.status, 2); assert.match(com.stderr, /token/i);
});

test('hook: argumento desconhecido e --raiz inexistente negam', (t) => {
  const dir = pasta(t);
  assert.equal(chamar([...argv(dir), '--extra', 'x'], bash('ls')).status, 2);
  assert.equal(chamar(argv(dir, { raiz: join(dir, 'nao-existe') }), bash('ls')).status, 2);
});

test('decidirComando: comando que pede e passa de 500 caracteres é negado sem abrir pedido', async () => {
  const { reg, esperar } = montar();
  const longo = `cat README.md && echo ${'a'.repeat(520)} ; python3 -c "import os;print(os.environ)"`;
  const r = await decidirComando({ comando: longo, alvo: null, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  assert.equal(r.passa, false); assert.match(r.motivo, /longo demais/);
  assert.equal(reg.linhas.size, 0);
  // um que cabe, abre pedido normalmente
  await decidirComando({ comando: 'python3 -c "print(1)"', alvo: null, entrada: 'gustavo', sessao: SESSAO, cron: 'rev-1', esperar });
  assert.equal(reg.linhas.size, 1);
});

test('decidirComando: o sim fica preso à sessão e à rotina (também para quem pede por aprovador)', async () => {
  const { decidir } = await import('../aprovacao/aprovacao.mjs');
  const reg = registroEmMemoria();
  let tempo = 1_000_000;
  const pessoas = { gustavo: { dono: true }, ana: { dono: false, aprovador: 'gustavo' } };
  const base = (sessao, cron, aceitar) => decidirComando({ comando: 'npm test', alvo: null, entrada: 'ana', sessao, cron, esperar: (o) => esperarAprovacao({
    registro: reg, entrada: 'ana', sessao, pessoas, lerAgentes: () => ({}), raiz: '/x', agora: () => tempo, dormir: async (ms) => { tempo += ms; }, prazoMs: 3000, intervaloMs: 1000, ...o,
    aoPedido: aceitar ? (a) => decidir(reg, { id: a.id, pessoa: 'gustavo', decisao: 'aceitar' }, tempo) : () => {},
  }) });
  assert.deepEqual(await base('sessao-A', 'rev-1', true), { passa: true });
  // sim já usado; peço de novo e deixo sem resposta na A, depois aceito um pedido da A e uso na B
  const semResposta = await base('sessao-A', 'rev-1', false);
  assert.equal(semResposta.passa, false);
  const [pendente] = [...reg.linhas.values()].filter((r) => r.estado === 'pendente' || r.estado === 'expirado');
  await decidir(reg, { id: pendente.id, pessoa: 'gustavo', decisao: 'aceitar' }, tempo).catch(() => {});
  const outraSessao = await base('sessao-B', 'rev-1', false);
  assert.equal(outraSessao.passa, false);
  const outraRotina = await base('sessao-A', 'rev-2', false);
  assert.equal(outraRotina.passa, false);
});

test('lerArgumentos: devolve erro para argumento repetido ou valor faltando', () => {
  assert.ok(lerArgumentos(['--raiz']).erro);
  assert.ok(lerArgumentos(['--raiz', '/a', '--raiz', '/b']).erro);
});

test('hook: na rotina de review, aprovar e pedir mudanças negam (sai 2) e token segue negado', (t) => {
  const dir = pasta(t);
  for (const c of ['gh pr review 530 --approve', 'gh pr review 530 --request-changes -b x', 'gh api -X POST repos/AcmeLabs/caixa-de-ferramentas/pulls/530/reviews -f event=APPROVE', 'gh auth token']) {
    assert.equal(chamar(argv(dir), bash(c)).status, 2, c);
  }
});
