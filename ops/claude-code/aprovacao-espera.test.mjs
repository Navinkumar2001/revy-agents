import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registroEmMemoria, decidir } from '../aprovacao/aprovacao.mjs';
import { chamadaDeVerdade, esperarAprovacao, ESPERA_MS, TIMEOUT_DO_HOOK_S, nomeDoPedido } from './aprovacao-espera.mjs';
import { hashDaChamada } from '../aprovacao/aprovacao.mjs';

import { decidirNaRotina, versaoDaRotina } from '../aprovacao/rotinas.mjs';

const HOOK = fileURLToPath(new URL('./aprovacao-hook.mjs', import.meta.url));
const PESSOAS = { gustavo: { dono: true } };

function montar() {
  const reg = registroEmMemoria();
  let t = 1_000_000;
  const esperar = (o = {}) => esperarAprovacao({
    registro: reg, entrada: 'gustavo', sessao: 'sess-1', tool: 'mcp__composio__GMAIL_SEND_EMAIL', params: { to: 'a@b.com' },
    pessoas: PESSOAS, lerAgentes: () => ({}), raiz: '/x', agora: () => t, dormir: async (ms) => { t += ms; }, ...o,
  });
  return { reg, esperar, relogio: () => t };
}

test('constantes: 10 min de espera e 900 s de timeout do hook', () => {
  assert.equal(ESPERA_MS, 600_000); assert.equal(TIMEOUT_DO_HOOK_S, 900);
});

test('nomeDoPedido: composio ganha a conta da entrada; login direto mantém o nome', () => {
  assert.equal(nomeDoPedido('mcp__composio__GMAIL_SEND_EMAIL', 'gustavo'), 'composio_gustavo__GMAIL_SEND_EMAIL');
  assert.equal(nomeDoPedido('mcp__linear__acao_criar', 'ana--vendas'), 'linear__acao_criar');
});

test('nomeDoPedido: nome de servidor com __ ou terminado em _ acha o servidor pela lista', () => {
  assert.equal(nomeDoPedido('mcp__a__b__acao_criar', 'gustavo', ['a', 'a__b']), 'a__b__acao_criar');
  assert.equal(nomeDoPedido('mcp__linear___acao_criar', 'gustavo', ['linear_']), 'linear___acao_criar');
  assert.equal(nomeDoPedido('mcp__composio__X_SEND', 'ana', ['composio', 'linear']), 'composio_ana__X_SEND');
});

test('sim já consumido por outra chamada: motivo próprio, não o do prazo', async () => {
  const { reg, esperar, relogio } = montar();
  const r = await esperar({ aoPedido: async (a) => {
    await decidir(reg, { id: a.id, pessoa: 'gustavo', decisao: 'aceitar' }, relogio());
    const l = reg.linhas.get(a.id); reg.linhas.set(a.id, { ...l, estado: 'usado', usado: relogio() });
  } });
  assert.equal(r.passa, false); assert.match(r.motivo, /já foi usado/);
});

test('leitura passa sem pedido', async () => {
  const { reg, esperar } = montar();
  assert.deepEqual(await esperar({ tool: 'mcp__composio__GMAIL_FETCH_EMAILS' }), { passa: true });
  assert.equal(reg.linhas.size, 0);
});

test('escrita: cria o pedido com canal claude-code e passa quando aceito; o "sim" vale uma vez', async () => {
  const { reg, esperar, relogio } = montar();
  const vistos = [];
  const p = esperar({ aoPedido: async (a) => { vistos.push(a); await decidir(reg, { id: a.id, pessoa: 'gustavo', decisao: 'aceitar' }, relogio()); } });
  assert.deepEqual(await p, { passa: true });
  const [linha] = [...reg.linhas.values()];
  assert.equal(linha.estado, 'usado'); assert.equal(linha.tool, 'composio_gustavo__GMAIL_SEND_EMAIL'); assert.equal(linha.canal, 'claude-code');
  assert.equal(vistos[0].caminho, 'claude-code');
});

test('login direto: escrita de servidor direto também pede o sim', async () => {
  const { reg, esperar } = montar();
  const r = await esperar({ tool: 'mcp__linear__acao_criar', prazoMs: 5000, intervaloMs: 1000 });
  assert.equal(r.passa, false);
  assert.equal([...reg.linhas.values()][0].tool, 'linear__acao_criar');
});

test('recusado: nega com o motivo', async () => {
  const { reg, esperar, relogio } = montar();
  const r = await esperar({ aoPedido: (a) => decidir(reg, { id: a.id, pessoa: 'gustavo', decisao: 'recusar' }, relogio()) });
  assert.deepEqual(r, { passa: false, motivo: 'Recusado por quem aprova. Não fiz.' });
});

test('prazo vence: nega; aceito depois, a mesma chamada passa uma vez e a segunda vira pedido novo', async () => {
  const { reg, esperar, relogio } = montar();
  const r = await esperar();
  assert.deepEqual(r, { passa: false, motivo: 'Ninguém respondeu em 10 min. Não fiz. Se aprovarem depois, refaça a mesma chamada.' });
  assert.ok(relogio() - 1_000_000 >= ESPERA_MS);
  const [pendente] = [...reg.linhas.values()];
  await decidir(reg, { id: pendente.id, pessoa: 'gustavo', decisao: 'aceitar' }, relogio());
  assert.deepEqual(await esperar(), { passa: true });
  const r2 = await esperar({ prazoMs: 3000, intervaloMs: 1000 });
  assert.equal(r2.passa, false);
  assert.equal(reg.linhas.size, 2);
});

test('pedido expirado no registro: nega', async () => {
  const { reg, esperar } = montar();
  const r = await esperar({ aoPedido: async (a) => { const l = reg.linhas.get(a.id); reg.linhas.set(a.id, { ...l, estado: 'expirado' }); } });
  assert.equal(r.passa, false); assert.match(r.motivo, /Ninguém respondeu/);
});

test('registro que lança: a promessa rejeita (o hook transforma em exit 2)', async () => {
  const { reg, esperar } = montar();
  reg.listar = async () => { throw new Error('banco fora'); };
  await assert.rejects(esperar(), /banco fora/);
});

const hook = (stdin, args = ['--raiz', '/nao-existe', '--estado', '/nao-existe', '--entrada', 'gustavo', '--sessao', 's', '--conexoes', 'composio,linear']) =>
  spawnSync(process.execPath, [HOOK, ...args], { input: stdin, encoding: 'utf8', timeout: 20000 });

test('hook de verdade: entrada ilegível sai com 2', () => {
  const r = hook('x'); assert.equal(r.status, 2); assert.match(r.stderr, /ilegível/);
});

test('hook de verdade: tool de fora das conexões passa; leitura de conexão passa; escrita com banco fora nega', () => {
  assert.equal(hook(JSON.stringify({ tool_name: 'mcp__navegador__browser_click', tool_input: {} })).status, 0);
  assert.equal(hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } })).status, 0);
  assert.equal(hook(JSON.stringify({ tool_name: 'mcp__composio__GMAIL_FETCH_EMAILS', tool_input: {} })).status, 0);
  const r = hook(JSON.stringify({ tool_name: 'mcp__composio__GMAIL_SEND_EMAIL', tool_input: { to: 'a@b.c' } }));
  assert.equal(r.status, 2);
  const r2 = hook(JSON.stringify({ tool_name: 'mcp__linear__criar_issue', tool_input: {} }));
  assert.equal(r2.status, 2);
});

test('hook de verdade: servidor com __ ou terminado em _ também pede o sim (nega com banco fora)', () => {
  const args = (c) => ['--raiz', '/nao-existe', '--estado', '/nao-existe', '--entrada', 'gustavo', '--sessao', 's', '--conexoes', c];
  assert.equal(hook(JSON.stringify({ tool_name: 'mcp__linear___acao_criar_issue', tool_input: {} }), args('linear_')).status, 2);
  assert.equal(hook(JSON.stringify({ tool_name: 'mcp__a__b__acao_criar_issue', tool_input: {} }), args('a__b')).status, 2);
  assert.equal(hook(JSON.stringify({ tool_name: 'mcp__a__b__acao_criar_issue', tool_input: {} }), args('linear')).status, 0);
});

test('hook de verdade: sem argumentos obrigatórios nega', () => {
  assert.equal(hook(JSON.stringify({ tool_name: 'mcp__composio__GMAIL_SEND_EMAIL', tool_input: {} }), []).status, 2);
});

test('nomeDoPedido + precisaDeSim: mcp__linear__acao_duplicate_page pede sim; mcp__linear__list_issues não', async () => {
  const { precisaDeSim } = await import('../aprovacao/aprovacao.mjs');
  assert.ok(precisaDeSim(nomeDoPedido('mcp__linear__acao_duplicate_page', 'gustavo'), {}));
  assert.equal(precisaDeSim(nomeDoPedido('mcp__linear__list_issues', 'gustavo'), {}), null);
});

test('sim e cron: tool que não é MCP pede com o cartão dado, como pedido de rotina; o sim vale uma vez', async () => {
  const { reg, esperar, relogio } = montar();
  const sim = { titulo: 'Você quer fechar a PR no GitHub?', onde: 'GitHub · rotina', detalhes: [['Comando', 'gh pr close 530']] };
  const pedir = (o = {}) => esperar({ tool: 'github__comando', params: { comando: 'gh pr close 530' }, sim, cron: 'rev-1', ...o });
  const vistos = [];
  assert.deepEqual(await pedir({ aoPedido: async (a) => { vistos.push(a); await decidir(reg, { id: a.id, pessoa: 'gustavo', decisao: 'aceitar' }, relogio()); } }), { passa: true });
  const [linha] = [...reg.linhas.values()];
  assert.equal(linha.cron, 'rev-1'); assert.equal(linha.canal, 'claude-code'); assert.equal(linha.tool, 'github__comando');
  assert.equal(linha.titulo, sim.titulo); assert.deepEqual(linha.detalhes, sim.detalhes); assert.equal(linha.estado, 'usado');
  assert.equal(vistos[0].caminho, 'rotina'); assert.equal(vistos[0].rotina, true);
  // o mesmo comando de novo não passa de graça: abre outro pedido
  const outra = await pedir({ prazoMs: 3000, intervaloMs: 1000 });
  assert.equal(outra.passa, false); assert.equal(reg.linhas.size, 2);
});

test('sem sim, tool que não é MCP não pede nada (por isso o hook da rotina sempre manda o cartão)', async () => {
  const { reg, esperar } = montar();
  assert.deepEqual(await esperar({ tool: 'github__comando', params: { comando: 'gh pr close 530' }, cron: 'rev-1' }), { passa: true });
  assert.equal(reg.linhas.size, 0);
});

// Modo busca da Composio: usar_ferramenta pede o "sim" da tool de verdade, com o mesmo nome e hash da chamada direta.
test('chamadaDeVerdade: usar_ferramenta vira a tool de verdade; buscar passa; nome torto ou argumentos tortos negam', () => {
  const C = ['composio', 'linear'];
  assert.deepEqual(chamadaDeVerdade('mcp__composio__usar_ferramenta', { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: { to: 'a@b.c' } }, C), { tool: 'mcp__composio__GMAIL_SEND_EMAIL', params: { to: 'a@b.c' } });
  assert.deepEqual(chamadaDeVerdade('mcp__composio__usar_ferramenta', { ferramenta: 'GMAIL_FETCH_EMAILS' }, C), { tool: 'mcp__composio__GMAIL_FETCH_EMAILS', params: {} });
  assert.deepEqual(chamadaDeVerdade('mcp__composio__buscar_ferramenta', { consulta: 'x' }, C), { livre: true });
  for (const params of [{ ferramenta: 'COMPOSIO_MULTI_EXECUTE_TOOL', argumentos: {} }, { ferramenta: 'GMAIL_SEND_EMAIL; rm', argumentos: {} }, { ferramenta: 'GOOGLESHEETS_EXECUTE_SQL', argumentos: {} }, { argumentos: {} }, { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: [] }, { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: 'x' }, null]) {
    assert.equal(chamadaDeVerdade('mcp__composio__usar_ferramenta', params, C), null, JSON.stringify(params));
  }
  // Outro servidor com o mesmo nome de tool, ou sem a lista de conexões: volta como veio.
  assert.deepEqual(chamadaDeVerdade('mcp__linear__usar_ferramenta', { a: 1 }, C), { tool: 'mcp__linear__usar_ferramenta', params: { a: 1 } });
  assert.deepEqual(chamadaDeVerdade('mcp__composio__GMAIL_SEND_EMAIL', { to: 'x' }, C), { tool: 'mcp__composio__GMAIL_SEND_EMAIL', params: { to: 'x' } });
});

test('modo busca: leitura e busca passam sem pedido; escrita pede o sim com o nome e o hash da tool direta', async () => {
  const { reg, esperar, relogio } = montar();
  const conexoes = ['composio'];
  assert.deepEqual(await esperar({ conexoes, tool: 'mcp__composio__buscar_ferramenta', params: { consulta: 'send email' } }), { passa: true });
  assert.deepEqual(await esperar({ conexoes, tool: 'mcp__composio__usar_ferramenta', params: { ferramenta: 'GMAIL_FETCH_EMAILS', argumentos: { query: 'x' } } }), { passa: true });
  assert.equal(reg.linhas.size, 0);
  const vistos = [];
  const r = await esperar({ conexoes, tool: 'mcp__composio__usar_ferramenta', params: { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: { to: 'a@b.com' } },
    aoPedido: async (a) => { vistos.push(a); await decidir(reg, { id: a.id, pessoa: 'gustavo', decisao: 'aceitar' }, relogio()); } });
  assert.deepEqual(r, { passa: true });
  const [linha] = [...reg.linhas.values()];
  assert.equal(linha.tool, 'composio_gustavo__GMAIL_SEND_EMAIL');
  assert.equal(linha.hash, hashDaChamada('composio_gustavo__GMAIL_SEND_EMAIL', { to: 'a@b.com' }));
  assert.match(vistos[0].titulo, /e-mail/i);
  const torta = await esperar({ conexoes, tool: 'mcp__composio__usar_ferramenta', params: { ferramenta: 'COMPOSIO_REMOTE_BASH_TOOL', argumentos: {} } });
  assert.equal(torta.passa, false); assert.match(torta.motivo, /ilegível/);
});

test('hook de verdade: usar_ferramenta com escrita nega com o banco fora; busca passa', () => {
  const rodar = (tool, tool_input) => spawnSync(process.execPath, [HOOK, '--raiz', '/nao/existe', '--estado', '/nao/existe', '--entrada', 'gustavo', '--sessao', 's', '--conexoes', 'composio'], { input: JSON.stringify({ tool_name: tool, tool_input }), encoding: 'utf8' });
  assert.equal(rodar('mcp__composio__buscar_ferramenta', { consulta: 'x' }).status, 0);
  assert.equal(rodar('mcp__composio__usar_ferramenta', { ferramenta: 'GMAIL_SEND_EMAIL', argumentos: { to: 'a@b.c' } }).status, 2);
  assert.equal(rodar('mcp__composio__usar_ferramenta', { ferramenta: 'COMPOSIO_REMOTE_BASH_TOOL', argumentos: {} }).status, 2);
});

// Rotina do agente que roda no Claude Code: o que a pessoa aprovou na rotina passa sem outro "sim", pela conta do gateway.
const rotinaAprovada = (extra = {}) => {
  const c = { id: 'r1-abc', pessoa: 'gustavo', agente: 'zq-agente-7', horario: '0 9 * * *', pedido: 'faz', enviaPara: [], acoes: ['composio__GMAIL_CREATE_EMAIL_DRAFT', 'composio__GMAIL_SEND_EMAIL'], ...extra };
  return { ...c, versao: versaoDaRotina(c) };
};
const naRotina = (cron, o = {}) => ({ entrada: 'gustavo--zq-agente-7', tool: 'mcp__composio__GMAIL_CREATE_EMAIL_DRAFT', params: { subject: 'x' }, conexoes: ['composio'], rotina: { id: cron.id, versao: cron.versao }, lerCrons: () => [cron], prazoMs: 5000, intervaloMs: 1000, ...o });

test('rotina: ação aprovada nela passa sem pedido, com a tool direta e com a do modo busca, como no gateway', async () => {
  const cron = rotinaAprovada();
  assert.equal(decidirNaRotina(cron, 'composio_gustavo--zq-agente-7__GMAIL_CREATE_EMAIL_DRAFT', {}), 'passa');
  for (const chamada of [{}, { tool: 'mcp__composio__usar_ferramenta', params: { ferramenta: 'GMAIL_CREATE_EMAIL_DRAFT', argumentos: { subject: 'x' } } }]) {
    const { reg, esperar } = montar();
    assert.deepEqual(await esperar(naRotina(cron, chamada)), { passa: true });
    assert.equal(reg.linhas.size, 0);
  }
});

test('rotina: na dúvida pede o "sim", e sem ele nega', async () => {
  const cron = rotinaAprovada(), igual = { id: cron.id, versao: cron.versao };
  const casos = {
    'conversa sem rotina': { rotina: null },
    'ação fora da lista': { tool: 'mcp__composio__GMAIL_CREATE_LABEL' },
    'ação arriscada nas primeiras execuções': { tool: 'mcp__composio__GMAIL_SEND_EMAIL', params: { to: 'a@b.com' } },
    'pedido mudou depois da aprovação': { lerCrons: () => [{ ...cron, pedido: 'outro' }] },
    'aprovada de novo com o turno rodando': { lerCrons: () => [rotinaAprovada({ pedido: 'outro' })] },
    'turno sem a versão': { rotina: { id: cron.id } },
    'rotina sem versão': { rotina: { id: cron.id }, lerCrons: () => [{ ...cron, versao: undefined }] },
    'rotina de outro agente': { entrada: 'gustavo--outro' },
    'rotina de outra pessoa': { entrada: 'ana--zq-agente-7', pessoas: { ana: { dono: true } } },
    'rotina desligada': { lerCrons: () => [{ ...cron, ligada: false }] },
    'rotina apagada': { lerCrons: () => [] },
    'arquivo ilegível': { rotina: igual, lerCrons: () => { throw new Error('corrompido'); } },
  };
  for (const [nome, o] of Object.entries(casos)) {
    const { reg, esperar } = montar();
    assert.equal((await esperar(naRotina(cron, o))).passa, false, nome);
    assert.equal(reg.linhas.size, 1, nome);
  }
});

test('hook de verdade num turno de rotina: lê a rotina do disco e deixa passar só o que ela aprova (sem banco, o resto nega)', (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'hook-rotina-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  mkdirSync(join(raiz, 'config'));
  const cron = rotinaAprovada();
  writeFileSync(join(raiz, 'config', 'pessoas.json'), JSON.stringify(PESSOAS));
  writeFileSync(join(raiz, 'config', 'crons.json'), JSON.stringify([cron]));
  // Como na etapa da esteira: sem o workspace do painel no ambiente, a raiz vem só do argumento.
  const env = { ...process.env }; for (const k of ['BRAIN_RAIZ', 'BRAIN_WORKSPACE', 'BRAIN_DB_URL']) delete env[k];
  const rodar = (tool, versao = cron.versao) => spawnSync(process.execPath, [HOOK, '--raiz', raiz, '--estado', raiz, '--entrada', 'gustavo--zq-agente-7', '--sessao', 's', '--rotina', cron.id, '--rotina-versao', versao, '--conexoes', 'composio'],
    { input: JSON.stringify({ tool_name: tool, tool_input: {} }), encoding: 'utf8', env, timeout: 60_000 }).status;
  assert.equal(rodar('mcp__composio__GMAIL_CREATE_EMAIL_DRAFT'), 0);
  assert.equal(rodar('mcp__composio__GMAIL_CREATE_LABEL'), 2);
  assert.equal(rodar('mcp__composio__GMAIL_CREATE_EMAIL_DRAFT', '0000000000000000'), 2);
});
