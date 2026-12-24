// A sessão que o motor perdeu recomeça com o histórico salvo no painel (historico-da-conversa.mjs), no Claude Code e no
// OpenClaw. E o par --session-id -> --resume do modo local (app de desktop, sem terminal) roda no mesmo cwd, com a mesma
// sessão e a mesma pasta de config: o claude falso guarda e procura a sessão como o de verdade (sessoes: true).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarClaudeCode } from './claude-code.mjs';
import { criarAgente, perguntarPeloSocket } from './agente.mjs';
import { AVISO_RETOMOU, MAX_POR_MENSAGEM, MAX_TOTAL, MAX_TROCAS, notaDoHistorico } from './historico-da-conversa.mjs';
import { historico as historicoDoBanco, registrar } from '../../ops/empresa/conversas.mjs';
import { bancoDeTeste, semBanco } from '../../ops/testes/banco-teste.mjs';
import { rodar as rodarReal } from '../../ops/claude-code/execucao.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
const OUTRA = '11111111-2222-4333-8444-555555555555';
const FALSO = fileURLToPath(new URL('../../ops/claude-code/teste/claude-falso.mjs', import.meta.url));
const logado = async () => ({ estado: 'logado', dica: '' });
const ok = async (o) => ({ texto: 'feito', erro: null, sessao: o.sessao, custo: 0, uso: null });
function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'cc-hist-')); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })); return p; }
function cicloFalso() {
  const estados = new Map();
  return {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa }) => { const iniciada = estados.get(conversa)?.iniciada ?? false; estados.set(conversa, { nome: null, iniciada }); return { cwd: '/w', branch: 'claude/7d4c1f0e', ub: false, primeira: !iniciada, escrita: true }; },
    iniciou: (c) => { estados.get(c).iniciada = true; }, parou: () => {}, consumirParado: () => false,
    guardar: async () => ({ guardou: false }), fechar: async () => ({ mudou: false }), limparParadas: async () => [], navegador: () => 'nenhum',
  };
}
const HIST = [
  { papel: 'user', texto: 'Me inscreve nas vagas de front-end da lista' },
  { papel: 'assistant', texto: 'O navegador não respondeu. Tento de novo quando ele voltar?' },
  { papel: 'user', texto: 'Tentar de novo quando o navegador voltar' },
];

// --- o corte e o formato (historico-da-conversa.mjs) ---

test('nota do histórico: só papel e texto, Dono e Você, da mais antiga para a mais nova', () => {
  const n = notaDoHistorico([...HIST, { papel: 'assistant', texto: 'Voltou. Inscrevi em 3.', anexos: [{ nome: 'x.png' }], passos: [{ rotulo: 'Lendo' }] }]);
  assert.equal(n.mensagens, 4);
  assert.match(n.nota, /^\[Painel: a sessão anterior desta conversa não estava disponível/);
  const corpo = n.nota.split('<historico>\n')[1].split('\n</historico>')[0].split('\n');
  assert.deepEqual(corpo, ['Pessoa: Me inscreve nas vagas de front-end da lista', 'Você: O navegador não respondeu. Tento de novo quando ele voltar?', 'Pessoa: Tentar de novo quando o navegador voltar', 'Você: Voltou. Inscrevi em 3.']);
  assert.doesNotMatch(n.nota, /x\.png|Lendo/);
});

test('nota do histórico: a mensagem que o dono acabou de mandar não entra como passado; conversa vazia não tem nota', () => {
  const n = notaDoHistorico([...HIST, { papel: 'user', texto: 'e agora?' }], { atual: 'e agora?' });
  assert.doesNotMatch(n.nota, /e agora\?/);
  assert.equal(notaDoHistorico([]), null);
  assert.equal(notaDoHistorico([{ papel: 'user', texto: 'oi' }], { atual: 'oi' }), null);
  assert.equal(notaDoHistorico(null), null);
});

test('nota do histórico: os avisos do painel em respostas antigas não voltam ao modelo', () => {
  const n = notaDoHistorico([{ papel: 'user', texto: 'a' }, { papel: 'assistant', texto: `${AVISO_RETOMOU}\n\nresposta` }, { papel: 'assistant', texto: '_O Claude não achou a conversa anterior; comecei uma nova, sem o histórico dela._\n\noutra' }]);
  assert.doesNotMatch(n.nota, /Retomei|não achou/);
  assert.match(n.nota, /Você: resposta\nVocê: outra/);
});

test('corte: as últimas 20 trocas, cada mensagem até o teto e o todo até o teto, guardando as mais novas', () => {
  const muitas = Array.from({ length: 60 }, (_, i) => ({ papel: i % 2 ? 'assistant' : 'user', texto: `m${i}` }));
  const n = notaDoHistorico(muitas);
  assert.equal(n.mensagens, MAX_TROCAS * 2);
  assert.match(n.nota, /Pessoa: m20\n/);
  assert.doesNotMatch(n.nota, /: m19\n/);
  assert.match(n.nota, /Você: m59\n<\/historico>$/);
  // Uma mensagem enorme é cortada no teto, com a marca do corte.
  const grande = notaDoHistorico([{ papel: 'user', texto: 'x'.repeat(MAX_POR_MENSAGEM * 3) }]);
  const linha = grande.nota.split('\n').find((l) => l.startsWith('Pessoa: '));
  assert.ok(linha.length <= 'Pessoa: '.length + MAX_POR_MENSAGEM, `linha com ${linha.length}`);
  assert.ok(linha.endsWith('[…]'));
  // O todo: com mensagens grandes, as mais antigas saem e a nota diz quantas.
  const pesadas = Array.from({ length: 40 }, (_, i) => ({ papel: i % 2 ? 'assistant' : 'user', texto: `${i}:${'y'.repeat(MAX_POR_MENSAGEM)}` }));
  const p = notaDoHistorico(pesadas);
  const linhas = p.nota.split('<historico>\n')[1].split('\n</historico>')[0];
  assert.ok(linhas.length <= MAX_TOTAL + p.mensagens, `histórico com ${linhas.length} caracteres`);
  assert.ok(p.mensagens < 40);
  assert.match(p.nota, new RegExp(`\\(${40 - p.mensagens} mensagens mais antigas ficaram de fora\\.\\)`));
  assert.match(linhas, /Você: 39:/, 'a mais nova fica');
});

test('nota do histórico: segredo conhecido sai mascarado', () => {
  const n = notaDoHistorico([{ papel: 'user', texto: 'a chave é sk-segredo-123456789' }], { segredos: ['sk-segredo-123456789'] });
  assert.doesNotMatch(n.nota, /sk-segredo-123456789/);
});

// --- o banco: só a conversa da própria pessoa ---

test('banco: a consulta do histórico prende a conversa e a pessoa, e só lê papel e texto', async () => {
  const consultas = [];
  const banco = { consultar: async (sql, params) => { consultas.push({ sql, params }); return { rows: [{ papel: 'assistant', texto: 'b' }, { papel: 'user', texto: 'a' }] }; } };
  assert.deepEqual(await historicoDoBanco(banco, 'ana', CONVERSA.toUpperCase()), [{ papel: 'user', texto: 'a' }, { papel: 'assistant', texto: 'b' }]);
  const [{ sql, params }] = consultas;
  assert.match(sql, /c\.id = \$1 and c\.pessoa = \$2/);
  assert.match(sql, /select m\.papel, m\.texto from/);
  assert.deepEqual(params.slice(0, 2), [CONVERSA, 'ana']);
  assert.deepEqual(await historicoDoBanco(banco, 'ana', '../x'), []);
  assert.deepEqual(await historicoDoBanco(banco, '', CONVERSA), []);
  assert.equal(consultas.length, 1);
});

test('banco: o histórico é só da conversa pedida e só da pessoa dona dela', { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  await registrar(banco, 'ana', { id: CONVERSA, mensagens: [{ role: 'user', texto: 'da ana', anexos: [{ nome: 'f.png' }] }, { role: 'assistant', texto: 'ok ana' }] });
  await registrar(banco, 'ana', { id: OUTRA, mensagens: [{ role: 'user', texto: 'outra conversa da ana' }] });
  assert.deepEqual(await historicoDoBanco(banco, 'ana', CONVERSA), [{ papel: 'user', texto: 'da ana' }, { papel: 'assistant', texto: 'ok ana' }]);
  assert.deepEqual(await historicoDoBanco(banco, 'bia', CONVERSA), [], 'outra pessoa não lê a conversa da ana');
  assert.deepEqual(await historicoDoBanco(banco, 'ana', CONVERSA, { limite: 1 }), [{ papel: 'assistant', texto: 'ok ana' }]);
});

// --- Claude Code: o recomeço ---

test('Claude: --resume que não acha a sessão recomeça com as últimas mensagens da conversa e avisa de leve', async (t) => {
  const raiz = pasta(t), chamadas = [], pedidos = [];
  const historico = async (pessoa, conversa, opcoes) => { pedidos.push({ pessoa, conversa, opcoes }); return [...HIST, { papel: 'user', texto: 'e aí, conseguiu?' }]; };
  const rodar = async (o) => { chamadas.push(o); return o.primeira ? ok(o) : { texto: '', erro: `No conversation found with session ID: ${o.sessao}`, sessao: o.sessao }; };
  const ciclo = cicloFalso();
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo, rodar, historico });
  ciclo.preparar({ conversa: CONVERSA }); ciclo.iniciou(CONVERSA);
  const r = await cc.enviar({ texto: 'e aí, conseguiu?', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(chamadas.map((c) => c.primeira), [false, true]);
  assert.deepEqual(pedidos.map((p) => [p.pessoa, p.conversa]), [['ana', CONVERSA]], 'o histórico pedido é o desta conversa e desta pessoa');
  const pedido = chamadas[1].texto;
  assert.match(pedido, /^\[Painel: a sessão anterior desta conversa não estava disponível/);
  assert.match(pedido, /Pessoa: Tentar de novo quando o navegador voltar/);
  assert.doesNotMatch(pedido, /sem o histórico dela/);
  assert.match(pedido, /<\/historico>\n[\s\S]*e aí, conseguiu\?$/);
  assert.equal((pedido.match(/e aí, conseguiu\?/g) ?? []).length, 1, 'a mensagem nova vai uma vez, como pedido');
  assert.ok(r.mensagem.startsWith(`${AVISO_RETOMOU}\n\n`));
  assert.match(r.mensagem, /feito$/);
});

test('Claude: sem histórico no banco (ou banco fora), o recomeço segue como antes', async (t) => {
  for (const historico of [async () => [], async () => { throw new Error('banco fora'); }, null]) {
    const raiz = pasta(t), chamadas = [];
    const rodar = async (o) => { chamadas.push(o); return o.primeira ? ok(o) : { texto: '', erro: `No conversation found with session ID: ${o.sessao}`, sessao: o.sessao }; };
    const ciclo = cicloFalso();
    const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo, rodar, historico });
    ciclo.preparar({ conversa: CONVERSA }); ciclo.iniciou(CONVERSA);
    const r = await cc.enviar({ texto: 'segunda', conversa: CONVERSA, pessoa: 'ana' });
    assert.match(chamadas[1].texto, /conversa nova, sem o histórico dela/);
    assert.match(r.mensagem, /^_O Claude não achou a conversa anterior/);
  }
});

test('Claude: sessão nova numa conversa que já tem mensagens (trocou de motor) leva o histórico; conversa nova não', async (t) => {
  const raiz = pasta(t), chamadas = [];
  let banco = [];
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); }, historico: async () => banco });
  const nova = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.doesNotMatch(chamadas[0].texto, /<historico>/);
  assert.equal(nova.mensagem, 'feito');
  banco = HIST;
  const troca = await cc.enviar({ texto: 'continua', conversa: OUTRA, pessoa: 'ana' });
  assert.equal(chamadas[1].primeira, true);
  assert.match(chamadas[1].texto, /^\[Painel: a sessão anterior[\s\S]*Pessoa: Me inscreve[\s\S]*<\/historico>/);
  assert.ok(troca.mensagem.startsWith(AVISO_RETOMOU));
});

// O modo do app de desktop (terminal desligado: sem Bash, nunca livre; a entrada aberta do chat) com o ciclo de verdade e o
// claude falso que grava e procura a sessão como o de verdade: o segundo turno acha a do primeiro, no mesmo cwd e na mesma
// pasta de config. Se o motor mudasse o cwd, a sessão ou o CLAUDE_CONFIG_DIR entre os turnos, o --resume falharia aqui.
test('modo local sem terminal: o --resume do segundo turno acha a sessão do primeiro (mesmo cwd, sessão e pasta de config)', async (t) => {
  const { criarCiclo } = await import('../../ops/claude-code/ciclo.mjs');
  const { executar } = await import('../../ops/claude-code/proc.mjs');
  const tmp = pasta(t), raiz = join(tmp, 'Revy'), reposDir = join(tmp, 'repos'), casa = join(tmp, 'casa'), registro = join(tmp, 'registro.jsonl');
  const git = (...a) => execFileSync('git', a, { cwd: raiz, encoding: 'utf8' });
  mkdirSync(join(raiz, 'config'), { recursive: true }); git('init', '-q', '-b', 'master'); git('config', 'user.email', 'g@x.invalid'); git('config', 'user.name', 'g'); git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(raiz, '.gitignore'), '.claude/worktrees/\nestado/\n');
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: false }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  git('add', '-A'); git('commit', '-q', '-m', 'base');
  const ciclo = criarCiclo({ raiz, reposDir, executar, portao: async () => ({ ok: true }) });
  const cc = criarClaudeCode({ raiz, reposDir, home: casa, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, disponiveis: async () => [], binario: process.execPath, binArgs: [FALSO], env: {},
    // A casa do teste no lugar da do computador: o falso grava a sessão em <casa>/.claude/projects, nunca na de verdade.
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, HOME: casa, USERPROFILE: casa, FALSO_CLAUDE: JSON.stringify({ registro, sessoes: true, ambiente: true }) } }) });
  const r1 = await cc.enviar({ texto: 'Me inscreve nas vagas', conversa: CONVERSA, pessoa: 'ana', ouvirNoMeio: true });
  const r2 = await cc.enviar({ texto: 'Tentar de novo quando o navegador voltar', conversa: CONVERSA, pessoa: 'ana', ouvirNoMeio: true });
  const turnos = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(turnos.length, 2, 'dois processos: nenhum recomeço');
  const [a, b] = turnos;
  assert.equal(a.args[a.args.indexOf('--session-id') + 1], CONVERSA);
  assert.equal(b.args[b.args.indexOf('--resume') + 1], CONVERSA);
  assert.ok(a.args.includes('--restricted') && !a.args.includes('Bash') && !a.args.join(' ').includes(',Bash'), 'modo sem terminal');
  assert.equal(b.cwd, a.cwd);
  assert.match(a.cwd.replace(/\\/g, '/'), /\/Revy\/\.claude\/worktrees\/7d4c1f0e$/);
  for (const k of ['HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR']) assert.equal(b.ambiente[k], a.ambiente[k], k);
  assert.doesNotMatch(r2.mensagem, /não achou a conversa|Retomei/);
  assert.equal(r1.mensagem, r2.mensagem);
  const projetos = readdirSync(join(casa, '.claude', 'projects'));
  assert.equal(projetos.length, 1, 'uma pasta de projeto só, a do cwd da conversa');
  assert.ok(existsSync(join(casa, '.claude', 'projects', projetos[0], `${CONVERSA}.jsonl`)));
});

test('modo local: transcript sumido entre os turnos (o caso relatado) recomeça com o histórico do banco', async (t) => {
  const { criarCiclo } = await import('../../ops/claude-code/ciclo.mjs');
  const { executar } = await import('../../ops/claude-code/proc.mjs');
  const tmp = pasta(t), raiz = join(tmp, 'Revy'), casa = join(tmp, 'casa'), registro = join(tmp, 'registro.jsonl');
  const git = (...a) => execFileSync('git', a, { cwd: raiz, encoding: 'utf8' });
  mkdirSync(join(raiz, 'config'), { recursive: true }); git('init', '-q', '-b', 'master'); git('config', 'user.email', 'g@x.invalid'); git('config', 'user.name', 'g'); git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(raiz, '.gitignore'), '.claude/worktrees/\nestado/\n'); writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: false }));
  git('add', '-A'); git('commit', '-q', '-m', 'base');
  const ciclo = criarCiclo({ raiz, reposDir: join(tmp, 'repos'), executar, portao: async () => ({ ok: true }) });
  const cc = criarClaudeCode({ raiz, reposDir: join(tmp, 'repos'), home: casa, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, disponiveis: async () => [], binario: process.execPath, binArgs: [FALSO], env: {},
    historico: async (pessoa, conversa) => (pessoa === 'ana' && conversa === CONVERSA ? HIST.slice(0, 2) : []),
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, HOME: casa, USERPROFILE: casa, FALSO_CLAUDE: JSON.stringify({ registro, sessoes: true }) } }) });
  await cc.enviar({ texto: 'Me inscreve nas vagas', conversa: CONVERSA, pessoa: 'ana', ouvirNoMeio: true });
  rmSync(join(casa, '.claude', 'projects'), { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  const r = await cc.enviar({ texto: 'Tentar de novo quando o navegador voltar', conversa: CONVERSA, pessoa: 'ana', ouvirNoMeio: true });
  const turnos = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(turnos.map((x) => (x.args.includes('--resume') ? 'resume' : 'nova')), ['nova', 'resume', 'nova']);
  assert.match(turnos[2].entrada, /Pessoa: Me inscreve nas vagas de front-end da lista\nVocê: O navegador não respondeu/);
  assert.match(turnos[2].entrada, /Tentar de novo quando o navegador voltar$/);
  assert.ok(r.mensagem.startsWith(AVISO_RETOMOU));
  // O próximo turno volta a achar a sessão que o recomeço gravou.
  await cc.enviar({ texto: 'obrigado', conversa: CONVERSA, pessoa: 'ana', ouvirNoMeio: true });
  const depois = readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(depois.length, 4);
  assert.ok(depois[3].args.includes('--resume'));
});

// --- OpenClaw: o gateway sem sessão para a conversa ---

function gatewayFalso(describe) {
  const pedidos = [];
  return {
    pedidos,
    conectar: async () => ({
      pedir: (method, params) => {
        if (method === 'sessions.describe') return describe();
        pedidos.push({ method, params });
        return Promise.resolve({ status: 'ok', result: { payloads: [{ text: 'Feito.' }], meta: { agentMeta: {} } } });
      },
      fechar: () => {}, get aberto() { return true; },
    }),
  };
}
const socket = (g) => perguntarPeloSocket('/raiz', { conectar: g.conectar, prepararConfig: async () => {}, env: { OPENCLAW_GATEWAY_TOKEN: 'tk' }, ler: () => ({}), esperar: async () => {} });

test('OpenClaw: o gateway diz que a conversa não tem sessão -> o histórico vai antes do pedido', async () => {
  const g = gatewayFalso(async () => ({ session: null }));
  let chamou = 0;
  await socket(g)('ana', 'continua', CONVERSA, undefined, {}, 'ana', { semSessao: async () => { chamou++; return '[HIST]'; } });
  assert.equal(chamou, 1);
  assert.equal(g.pedidos[0].params.message, '[HIST]\n\ncontinua');
});

test('OpenClaw: sessão existente, resposta sem o campo ou erro na consulta -> nada muda', async () => {
  for (const describe of [async () => ({ session: { sessionId: CONVERSA } }), async () => ({}), async () => { throw new Error('gateway antigo'); }]) {
    const g = gatewayFalso(describe);
    let chamou = 0;
    await socket(g)('ana', 'continua', CONVERSA, undefined, {}, 'ana', { semSessao: async () => { chamou++; return '[HIST]'; } });
    assert.equal(chamou, 0);
    assert.equal(g.pedidos[0].params.message, 'continua');
  }
});

test('OpenClaw: o agente lê o histórico desta conversa da pessoa e avisa de leve quando ele entrou', async (t) => {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true }); writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  const pedidos = [], recebidos = [];
  const historico = async (pessoa, conversa) => { pedidos.push([pessoa, conversa]); return HIST; };
  const perguntar = async (_dono, texto, _conversa, _sinal, _escolha, _entrada, opcoes = {}) => { const nota = opcoes.semSessao ? await opcoes.semSessao() : null; recebidos.push(nota ? `${nota}\n\n${texto}` : texto); return 'Feito.'; };
  const ag = criarAgente({ raiz, perguntar, historico, gravarTempo: () => {}, estadoPassos: async () => ({}) });
  const r = await ag.enviar({ texto: 'continua', conversa: CONVERSA.toUpperCase(), pessoa: 'ana' });
  assert.deepEqual(pedidos, [['ana', CONVERSA]]);
  assert.match(recebidos[0], /<historico>\nPessoa: Me inscreve/);
  assert.ok(r.mensagem.startsWith(`${AVISO_RETOMOU}\n\nFeito.`));
  // Sem histórico (conversa nova): a resposta vem como sempre.
  const sem = criarAgente({ raiz, perguntar, historico: async () => [], gravarTempo: () => {}, estadoPassos: async () => ({}) });
  assert.equal((await sem.enviar({ texto: 'oi', conversa: OUTRA, pessoa: 'ana' })).mensagem, 'Feito.');
});
