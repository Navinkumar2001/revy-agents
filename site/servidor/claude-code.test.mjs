import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { symlinkSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { notaDoNome } from '../../ops/agente/nome-do-agente.mjs';
import { criarClaudeCode, LIMITE_DE_AJUDANTES_DO_CARD, notaDaPasta } from './claude-code.mjs';
import { LIMITE } from '../../ops/agente/ajudantes.mjs';
import { criarVagas } from '../../ops/claude-code/vagas.mjs';
import { TICKETS_JUNTOS_MAX, definirBrain } from '../../ops/esteira/config.mjs';

definirBrain('gustavocardoso/gustavo-brain');
import { mcpDaEntrada } from '../../ops/claude-code/conexoes-mcp.mjs';
import { rodar as rodarReal, TOOLS, TOOLS_ROTINA } from '../../ops/claude-code/execucao.mjs';
import { configuracaoDaRotina } from '../../ops/claude-code/permissoes.mjs';
import { PASTA_SUPERPOWERS } from '../../ops/claude-code/superpowers.mjs';
import { TEMPO_MAX_CLAUDE_MS } from '../../ops/rotinas/constantes.mjs';
import { raizDoMotor } from '../../ops/comum/raizes.mjs';
import { gravarLimites, lerLimites } from '../../ops/claude-code/limites.mjs';
import { criarServidor } from './server.mjs';
import { comFormatoDoPainel } from './apresentacao.mjs';
import { criarAgente } from './agente.mjs';
import { lerPassos } from '../../ops/agente/passos.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { usarFila } from '../../ops/empresa/brain.mjs';
import { bancoDeTeste, semBanco } from '../../ops/testes/banco-teste.mjs';
import { abrirExecucao, conferirToken } from '../../ops/prospeccao/rodadas.mjs';
import { agentesParaConfig, montarConfig } from '../../ops/agente/config.mjs';
import { lerPessoas as lerPessoasDoRegistro } from '../../ops/pessoas/pessoa.mjs';

const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
// Fixture do cliente do dono (config/cliente.json): a conta dele, o caixa-de-ferramentas só leitura e a esteira dele.
const CLIENTE_DO_DONO = { repos: { donos: ['gustavocardoso'], soLeitura: ['AcmeLabs/caixa-de-ferramentas'] }, esteira: { donosMain: ['gustavocardoso'], orgsBarradas: ['AcmeLabs'], qaBarrado: ['AcmeLabs/caixa-de-ferramentas'] } };
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const FALSO = fileURLToPath(new URL('../../ops/claude-code/teste/claude-falso.mjs', import.meta.url));

function comDono(raiz, nome = 'ana') { mkdirSync(join(raiz, 'config'), { recursive: true }); writeFileSync(arquivoPessoas(raiz), JSON.stringify({ [nome]: { dono: true } })); return raiz; }
function pasta(t) { const p = mkdtempSync(join(tmpdir(), 'cc-srv-')); t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })); return p; }
// Workspace com o módulo das contas ligado e o registro com as contas pedidas.
function contaRaiz(t, contas = ['pessoal', 'trabalho']) {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { contasClaude: true } }));
  writeFileSync(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: contas.map((nome) => ({ nome })) }));
  return raiz;
}
function cicloFalso(extra = {}) {
  const estados = new Map(), chamadas = [];
  return {
    chamadas,
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa, repo, card = null }) => { chamadas.push(['preparar', repo]); const antes = estados.get(conversa), iniciada = antes?.iniciada ?? false; estados.set(conversa, { nome: repo?.nome ?? null, repoTravado: Boolean(repo?.repoTravado), iniciada, ...(antes?.parado && { parado: true }), ...((card ?? antes?.card) != null && { card: card ?? antes.card }) }); return { cwd: extra.cwd ?? '/w', branch: 'claude/7d4c1f0e', ub: Boolean(repo?.repoTravado), primeira: !iniciada, escrita: extra.escrita ?? true }; },
    iniciou: (c) => { estados.get(c).iniciada = true; },
    parou: (c) => { estados.get(c).parado = true; },
    consumirParado: (c) => { const e = estados.get(c); const v = e?.parado === true; if (e) delete e.parado; return v; },
    guardar: async ({ conversa }) => { chamadas.push(['guardar', conversa]); return extra.guardar ?? { guardou: true, branch: 'claude/7d4c1f0e' }; },
    fechar: async () => extra.fechar ?? { mudou: false },
    limparParadas: async () => [],
    navegador: () => extra.navegador ?? 'nenhum',
  };
}
const logado = async () => ({ estado: 'logado', dica: '' });
const ok = async (o) => ({ texto: 'feito', erro: null, sessao: o.sessao, custo: 0.1, uso: { contexto: 10, janela: 200000, cache: 0 } });

test('login expirado ou binário ausente: 503 com a dica, e nada roda', async (t) => {
  const raiz = pasta(t); let rodou = 0;
  for (const [estado, dica, re] of [['expirou', 'Login expirou: rode /login na VPS.', /^O login do Claude expirou\. Entre de novo em Ajustes, Modelos\.$/], ['ausente', 'O binário claude não está instalado na VPS.', /instalado/]]) {
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: async () => ({ estado, dica }), rodar: async () => { rodou++; }, ciclo: cicloFalso() });
    await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 503 && re.test(e.message));
  }
  assert.equal(rodou, 0);
});

test('portão do brain vermelho: a resposta leva uma linha com o motivo; o relatório fica no log, com segredo mascarado', async (t) => {
  const raiz = pasta(t), log = t.mock.method(console, 'error', () => {});
  const detalhe = 'lint falhou:\n[erro] Caminhos citados que não existem (28)\n  - ROADMAP.md:100: token segredo-xyz-123';
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: ok, segredos: () => ['segredo-xyz-123'], ciclo: cicloFalso({ fechar: { mudou: true, juntou: false, erro: 'Não juntei no brain: lint falhou. O trabalho está salvo na branch x/y.', detalhe } }) });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(r.mensagem, /\n\n_Não juntei no brain: lint falhou\. O trabalho está salvo na branch x\/y\._$/);
  assert.doesNotMatch(r.mensagem, /\[erro\]|ROADMAP/);
  const saida = log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  assert.match(saida, /ROADMAP\.md:100/); assert.doesNotMatch(saida, /segredo-xyz-123/);
});

test('primeira mensagem cria a sessão, a segunda retoma; passos vão ao arquivo do painel; resposta volta', async (t) => {
  const raiz = pasta(t), chamadas = [];
  const rodar = async (o) => { chamadas.push(o); o.aoEvento({ tipo: 'passo', fase: 'inicio', id: 'a', tool: 'Read', rotulo: 'Lendo arquivos' }); return ok(o); };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar, segredos: () => [], ciclo: cicloFalso({ fechar: { mudou: true, juntou: true, em: 'feat/vps-telegram' } }) });
  const r = await cc.enviar({ texto: 'cria uma skill', conversa: CONVERSA, pessoa: 'ana', esforco: 'high' });
  assert.match(r.mensagem, /feito/); assert.match(r.mensagem, /Juntado em `feat\/vps-telegram`/); assert.equal(r.modelo, 'claude-code');
  assert.equal(chamadas[0].primeira, true); assert.equal(chamadas[0].sessao, CONVERSA); assert.equal(chamadas[0].esforco, 'high');
  assert.match(chamadas[0].texto, /Painel: conversa do Claude Code/);
  assert.equal(chamadas[0].parciais, true, 'o chat mostra a resposta sendo escrita');
  await cc.enviar({ texto: 'mais uma', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(chamadas[1].primeira, false); assert.equal(chamadas[1].texto, 'mais uma');
  const ev = lerPassos(raiz, CONVERSA, 0).eventos.map(e => e.tipo);
  assert.deepEqual(ev.slice(0, 3), ['inicio', 'passo', 'fim']);
  assert.equal(chamadas[0].settings.hooks, undefined, 'liberada fora do caixa-de-ferramentas: sem hook');
});

test('app de desktop sem Acesso completo: o Claude do Chat roda sem Bash e nunca livre, com a nota de sem terminal', async (t) => {
  const raiz = pasta(t), chamadas = [];
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: false, claudeSemTerminal: true }));
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, segredos: () => [], ciclo: cicloFalso() });
  await cc.enviar({ texto: 'arruma o texto do README', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(chamadas[0].livre, false);
  assert.equal(chamadas[0].ferramentas.split(',').includes('Bash'), false);
  assert.ok(chamadas[0].ferramentas.split(',').includes('Edit'));
  assert.match(chamadas[0].texto, /SEM TERMINAL/);
});

test('repo citado é clonado e fixo na conversa; caixa-de-ferramentas já escreve (acesso completo)', async (t) => {
  const raiz = pasta(t); await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(join(raiz, 'config', 'claude-repos.json'), JSON.stringify({ 'caixa-de-ferramentas': { repo: 'AcmeLabs/caixa-de-ferramentas', apelidos: [] } }));
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify(CLIENTE_DO_DONO));
  const clones = [], ciclo = cicloFalso({ escrita: false }), chamadas = []; // escrita: false de um estado antigo é ignorado
  const puxados = [];
  let puxar = { ok: true };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo, reposDir: join(raiz, 'repos'), clonar: async (o) => { clones.push(o.nome); }, atualizar: async (o) => { puxados.push(o.pasta.replace(/\\/g, '/')); return puxar; } });
  const r1 = await cc.enviar({ texto: 'no caixa-de-ferramentas, onde fica o login?', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(clones, ['caixa-de-ferramentas']);
  assert.equal(chamadas[0].settings.permissions.allow.includes('Edit'), true);
  assert.deepEqual(puxados, [join(raiz, 'repos', 'caixa-de-ferramentas').replace(/\\/g, '/')],'puxa antes de o Claude ler');
  assert.doesNotMatch(r1.mensagem, /atualizar o repo só leitura/);
  puxar = { ok: false, motivo: 'fatal: Not possible to fast-forward' };
  const r2 = await cc.enviar({ texto: 'e no crm?', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(clones, ['caixa-de-ferramentas'], 'o repo da conversa não troca');
  assert.equal(puxados.length, 2, 'puxa a cada mensagem');
  assert.match(r2.mensagem, /Não consegui atualizar o repo só leitura \(fatal: Not possible to fast-forward\)/);
});

test('sem repos.soLeitura, caixa-de-ferramentas de outra conta é repo comum: não puxa e roda sem a trava', async (t) => {
  const raiz = pasta(t); await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(join(raiz, 'config', 'claude-repos.json'), JSON.stringify({ 'caixa-de-ferramentas': { repo: 'acme/caixa-de-ferramentas', apelidos: [] } }));
  const clones = [], puxados = [], ciclo = cicloFalso();
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => ok(o), ciclo, reposDir: join(raiz, 'repos'), clonar: async (o) => { clones.push(o); }, atualizar: async (o) => { puxados.push(o); return { ok: true }; } });
  await cc.enviar({ texto: 'no caixa-de-ferramentas, onde fica o login?', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(clones[0].nome, 'caixa-de-ferramentas'); assert.deepEqual(clones[0].soLeitura, []);
  assert.equal(puxados.length, 0);
  assert.deepEqual(ciclo.chamadas.find((c) => c[0] === 'preparar')[1], { nome: 'caixa-de-ferramentas', repoTravado: false, slug: 'acme/caixa-de-ferramentas' });
});

test('com repos.soLeitura, o repo da lista é puxado com o slug dele e o clone recebe a lista', async (t) => {
  const raiz = pasta(t); await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ repos: { soLeitura: ['acme/somente'] } }));
  const clones = [], puxados = [], ciclo = cicloFalso();
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => ok(o), ciclo, reposDir: join(raiz, 'repos'), clonar: async (o) => { clones.push(o); }, atualizar: async (o) => { puxados.push(o); return { ok: true }; } });
  await cc.enviar({ texto: 'lê acme/somente e me diz o que faz', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(clones[0].nome, 'somente'); assert.deepEqual(clones[0].soLeitura, ['acme/somente']);
  assert.equal(puxados[0].slug, 'acme/somente');
  assert.deepEqual(ciclo.chamadas.find((c) => c[0] === 'preparar')[1], { nome: 'somente', repoTravado: true, slug: 'acme/somente' });
});

test('conversa fora do caixa-de-ferramentas não puxa nada', async (t) => {
  const raiz = pasta(t);
  const puxados = [];
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => ok(o), ciclo: cicloFalso(), reposDir: join(raiz, 'repos'), clonar: async () => {}, atualizar: async (o) => { puxados.push(o); return { ok: true }; } });
  await cc.enviar({ texto: 'resume o brain', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(puxados.length, 0);
});

test('falha ao clonar vira 400 sem rodar; erro do Claude vira 502; erro de login no result vira 503', async (t) => {
  const raiz = pasta(t); await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(join(raiz, 'config', 'claude-repos.json'), JSON.stringify({ crm: { repo: 'gustavocardoso/crm', apelidos: [] } }));
  const mk = (extra) => criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: ok, ...extra });
  await assert.rejects(mk({ clonar: async () => { throw new Error('nada'); } }).enviar({ texto: 'no crm, muda', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 400);
  await assert.rejects(mk({ rodar: async () => { throw new Error('boom'); } }).enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 502);
  await assert.rejects(mk({ rodar: async (o) => ({ ...(await ok(o)), erro: 'Invalid API key · Please run /login' }) }).enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 503 && /Ajustes, Modelos/.test(e.message) && !/\/login|VPS/.test(e.message));
});

test('andamento leva modelo, esforço e conta do turno, para a página recarregada reabrir como estava', async (t) => {
  const raiz = contaRaiz(t); let soltar;
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: (o) => new Promise((res) => { soltar = () => res(ok(o)); }) });
  const turno = cc.enviar({ texto: 'longa', conversa: CONVERSA, pessoa: 'ana', conta: 'trabalho', esforco: 'max' });
  for (let i = 0; i < 100 && !soltar; i++) await new Promise((r) => setTimeout(r, 10));
  const [a] = cc.andamento('ana');
  assert.deepEqual({ conversa: a.conversa, modelo: a.modelo, esforco: a.esforco, conta: a.conta }, { conversa: CONVERSA, modelo: 'claude-code', esforco: 'max', conta: 'trabalho' });
  soltar(); await turno;
});

test('pedido com a instrução do painel: o Claude recebe tudo; andamento, título e repo veem só o texto do dono', async (t) => {
  const raiz = pasta(t); let soltar, pedido;
  const ciclo = cicloFalso(), titulos = [];
  const preparar = ciclo.preparar; ciclo.preparar = async (o) => { titulos.push(o.titulo); return preparar(o); };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, rodar: (o) => new Promise((res) => { pedido = o.texto; soltar = () => res(ok(o)); }) });
  const turno = cc.enviar({ texto: comFormatoDoPainel('procura lojas em Curitiba\nsó as abertas'), conversa: CONVERSA, pessoa: 'ana' });
  for (let i = 0; i < 100 && !soltar; i++) await new Promise((r) => setTimeout(r, 10));
  assert.match(pedido, /\[Instrução do painel, não é do dono\]\n## /);
  assert.match(pedido, /\[Mensagem do dono\]\nprocura lojas em Curitiba\nsó as abertas$/);
  assert.equal(cc.andamento('ana')[0].texto, 'procura lojas em Curitiba\nsó as abertas');
  assert.deepEqual(titulos, ['procura lojas em Curitiba']);
  soltar(); await turno;
});

test('uma mensagem por vez por conversa; parar corta o Claude, salva o que estava feito e responde normal', async (t) => {
  const raiz = pasta(t); let soltar;
  const ciclo = cicloFalso();
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, rodar: (o) => new Promise((res, rej) => { o.sinal.addEventListener('abort', () => rej(Object.assign(new Error('c'), { cancelado: true }))); soltar = res; }) });
  const primeira = cc.enviar({ texto: 'longa', conversa: CONVERSA, pessoa: 'ana' });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(cc.andamento('ana').length, 1);
  await assert.rejects(cc.enviar({ texto: 'outra', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 503);
  assert.equal(cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' }), true);
  const r = await primeira;
  assert.equal(r.parado, true);
  assert.match(r.mensagem, /Parado a pedido\. O que já estava feito ficou salvo num commit na branch `claude\/7d4c1f0e`/);
  assert.deepEqual(ciclo.chamadas.find((c) => c[0] === 'guardar'), ['guardar', CONVERSA]);
  assert.equal(cc.andamento('ana').length, 0);
  assert.equal(cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' }), false);
});

test('entrada ruim: texto vazio, conversa torta, esforço inexistente', async (t) => {
  const raiz = pasta(t), cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: ok });
  for (const a of [{ texto: ' ', conversa: CONVERSA }, { texto: 'oi', conversa: 'x' }, { texto: 'oi', conversa: CONVERSA, esforco: 'ultra' }])
    await assert.rejects(cc.enviar({ ...a, pessoa: 'ana' }), (e) => e.status === 400);
});

// ---------- rotas ----------
async function subir(t, pessoas, claudeCode, quem = Object.keys(pessoas)[0]) {
  const raiz = await mkdtemp(join(tmpdir(), 'cc-rota-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas)); await writeFile(join(raiz, 'MEMORY.md'), '# F\n'); usarFila(raiz, filaEmMemoria());
  const { definirSenha } = await import('../../ops/pessoas/senha.mjs'); for (const p of Object.keys(pessoas)) definirSenha(raiz, p, `senha-de-${p}-123`);
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, agente: criarAgente({ raiz, perguntar: async () => 'oi', env: {} }), claudeCode, sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: quem, senha: `senha-de-${quem}-123` }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const csrf = (await (await fetch(url + '/api/agente', { headers: auth })).json()).csrf;
  return { raiz, url, auth, csrf, get: (r) => fetch(url + r, { headers: auth }), post: (r, corpo) => fetch(url + r, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }) };
}
const falsoCC = (extra = {}) => ({ estado: async () => ({ estado: 'logado', dica: '' }), enviar: async (a) => ({ mensagem: 'ok ' + a.texto, custo: null, modelo: 'claude-code', uso: null }), cancelar: () => true, andamento: () => [], limpar: async () => [], escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], ...extra });

test('rota: o dono vê a opção Claude Code com o estado (só dono loga no painel; a recusa 403 de quem não é dono é defesa)', async (t) => {
  const dono = await subir(t, { ana: { dono: true } }, falsoCC({ estado: async () => ({ estado: 'expirou', dica: 'Login expirou: rode /login na VPS.' }) }));
  const j = await (await dono.get('/api/agente')).json();
  assert.ok(j.modelos.some(m => m.ref === 'claude-code'));
  assert.equal(j.claudeCode.estado, 'expirou');
  assert.equal((await (await dono.get('/api/claude-code/estado')).json()).estado, 'expirou');
});

test('rota: mensagem devolve a resposta, 503 do login chega ao painel, cancelar responde', async (t) => {
  const a = await subir(t, { ana: { dono: true } }, falsoCC());
  const r = await a.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, esforco: 'low' });
  assert.equal(r.status, 200);
  const j = await r.json();
  // A Revy no Claude Code também recebe o formato do painel (opções e rotina), como todo agente.
  assert.equal(j.mensagem, `ok ${comFormatoDoPainel('oi')}`); assert.deepEqual(j.escolha, { modelo: 'claude-code', esforco: 'low' });
  assert.deepEqual(await (await a.post('/api/claude-code/cancelar', { conversa: CONVERSA })).json(), { cancelado: true });
  const b = await subir(t, { ana: { dono: true } }, falsoCC({ enviar: async () => { throw Object.assign(new Error('Login expirou: rode /login na VPS.'), { status: 503 }); } }));
  const e = await b.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA });
  assert.equal(e.status, 503); assert.match((await e.json()).erro, /\/login/);
});

test('rota: o agente comum continua recusando claude-code como modelo', async (t) => {
  const a = await subir(t, { ana: { dono: true } }, falsoCC());
  const r = await a.post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, modelo: 'claude-code' });
  assert.equal(r.status, 400);
});

test('de ponta a ponta com o binário falso: passos ao vivo no arquivo, resposta do fluxo gravado', async (t) => {
  const raiz = pasta(t);
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ cwd: raiz }), binario: process.execPath, binArgs: [FALSO], env: {} });
  const r = await cc.enviar({ texto: 'edita a skill', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(r.mensagem, /Editei a skill/);
  const passos = lerPassos(raiz, CONVERSA, 0).eventos.filter(e => e.tipo === 'passo');
  assert.equal(passos.length, 6);
});

// Acesso completo sempre (decisão do dono, 19 dez 2026): mesmo um estado antigo "só leitura" roda livre.
test('toda conversa roda livre, sem sandbox, mesmo com estado antigo de só leitura', async (t) => {
  const raiz = pasta(t), recebido = {};
  for (const [nome, escrita] of [['nova', true], ['antiga', false]]) {
    const cc = criarClaudeCode({ raiz, env: { CLAUDE_CODE_SANDBOX: 'verificado:2.1.332' }, home: raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { recebido[nome] = o; return ok(o); }, ciclo: cicloFalso({ escrita }) });
    await cc.enviar({ texto: 'roda os testes', conversa: CONVERSA, pessoa: 'ana' });
  }
  for (const o of [recebido.nova, recebido.antiga]) {
    assert.equal(o.livre, true);
    assert.equal(o.leitura, false);
    assert.equal(o.settings.sandbox, undefined, 'CLAUDE_CODE_SANDBOX não é mais lido');
    assert.deepEqual(o.settings.permissions.allow, ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash', 'mcp__pesquisa__web_search', 'mcp__pesquisa__web_fetch']);
    assert.equal(o.env, undefined);
  }
});

test('caixa-de-ferramentas liberado: shell livre, sem hook, nota livre (o servidor ainda empurra e abre o PR)', async (t) => {
  const raiz = pasta(t), chamadas = []; await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(join(raiz, 'config', 'claude-repos.json'), JSON.stringify({ 'caixa-de-ferramentas': { repo: 'AcmeLabs/caixa-de-ferramentas', apelidos: [] } }));
  const base = cicloFalso(), ub = { ...base, preparar: async (o) => ({ ...(await base.preparar(o)), ub: true }) };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: ub, reposDir: join(raiz, 'repos'), clonar: async () => {}, atualizar: async () => ({ ok: true }) });
  await cc.enviar({ texto: 'no caixa-de-ferramentas, muda o readme', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(chamadas[0].livre, true);
  assert.equal(chamadas[0].settings.hooks, undefined);
  assert.ok(chamadas[0].settings.permissions.allow.includes('Bash'));
  assert.match(chamadas[0].texto, /shell livre na VPS/);
  assert.match(chamadas[0].texto, /PR rascunho/);
});

test('a nota pede a linha Commit: e nunca fala de só leitura', async (t) => {
  const raiz = pasta(t), textos = {};
  for (const [nome, escrita] of [['nova', true], ['antiga', false]]) {
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { textos[nome] = o.texto; return ok(o); }, ciclo: cicloFalso({ escrita }) });
    await cc.enviar({ texto: 'muda o readme', conversa: CONVERSA, pessoa: 'ana' });
  }
  for (const texto of [textos.nova, textos.antiga]) {
    assert.match(texto, /última linha.*Commit: <resumo em inglês, imperativo, até 72 caracteres>/);
    assert.doesNotMatch(texto, /SÓ LEITURA|Liberar escrita/);
  }
});

test('a nota da conversa liberada diz que o shell é livre, sem sandbox; no brain fala do portão, fora dele do push', async (t) => {
  const raiz = pasta(t), textos = {};
  const crm = { ...cicloFalso(), estadoDe: () => ({ nome: 'crm', repoTravado: false, escrita: true, modoVisto: 'escrita' }) };
  for (const [nome, ciclo] of [['brain', cicloFalso()], ['outro', crm]]) {
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { textos[nome] = o.texto; return ok(o); }, ciclo });
    await cc.enviar({ texto: 'roda os testes', conversa: CONVERSA, pessoa: 'ana' });
  }
  const comum = `[Painel: conversa do Claude Code. Você trabalha numa worktree própria (branch claude/7d4c1f0e) e tem shell livre na VPS como o usuário ${userInfo().username}, sem sandbox: systemctl --user, logs, .env, qualquer pasta pelo Bash (Read/Edit/Write só na worktree, na sua pasta e na home). O servidor commita ao fim da mensagem; se mudou arquivo, a última linha da resposta é Commit: <resumo em inglês, imperativo, até 72 caracteres>.`;
  assert.ok(textos.brain.startsWith(comum), textos.brain);
  assert.ok(textos.brain.includes(' No brain, o painel roda lint, skills:teste e npm test e só junta na main se passarem; depois de juntar, o deploy automático sobe em até 1 min. Não diga que está pronto ou no ar: o painel acrescenta à resposta se juntou ou por que não juntou. As skills do superpowers valem, menos os passos de criar worktree, juntar branch ou abrir PR: isso é do painel.]'));
  assert.match(textos.outro, /As skills do superpowers valem, menos os passos de criar worktree, juntar branch ou abrir PR: isso é do painel\.\]$/m);
  assert.ok(textos.outro.startsWith(comum), textos.outro);
  assert.doesNotMatch(textos.outro, /No brain|deploy automático/);
  assert.match(textos.outro, /push na padrão|PR rascunho/);
  assert.doesNotMatch(textos.brain + textos.outro, /Bash livre dentro do sandbox|O que não estiver nas permissões/);
});

test('a linha "Commit:" do fim da resposta vai ao fechar e sai da mensagem', async (t) => {
  const raiz = pasta(t), fechados = [];
  const ciclo = { ...cicloFalso(), fechar: async (o) => { fechados.push(o); return { mudou: false }; } };
  const responde = (texto) => async (o) => ({ ...(await ok(o)), texto });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: responde('Mudei o README.\n\nCommit: Update README install steps'), ciclo });
  const r = await cc.enviar({ texto: 'muda o readme', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(r.mensagem, 'Mudei o README.');
  assert.ok(fechados[0].sinal instanceof AbortSignal, 'o Parar chega ao fechamento');
  assert.deepEqual({ ...fechados[0], sinal: undefined }, { conversa: CONVERSA, resumo: 'Update README install steps', sinal: undefined });
  const sem = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: responde('Só li.'), ciclo });
  const r2 = await sem.enviar({ texto: 'lê o readme', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(r2.mensagem, 'Só li.');
  assert.deepEqual({ ...fechados[1], sinal: undefined }, { conversa: CONVERSA, resumo: '', sinal: undefined });
});

test('não há mais liberar: o Claude Code não expõe liberar nem escrita', async (t) => {
  const cc = criarClaudeCode({ raiz: pasta(t), estadoPassos: () => '', login: logado, rodar: async (o) => ok(o), ciclo: cicloFalso() });
  assert.equal(cc.liberar, undefined);
  assert.equal(cc.escrita, undefined);
});

test('rota: /api/claude-code/escrita saiu e o estado da conversa não fala de escrita', async (t) => {
  const a = await subir(t, { ana: { dono: true } }, falsoCC());
  const r = await a.post('/api/claude-code/escrita', { conversa: CONVERSA, ligar: true });
  assert.equal(r.status, 404);
  const e = await (await a.get(`/api/claude-code/estado?conversa=${CONVERSA}`)).json();
  assert.equal(e.estado, 'logado'); assert.equal('escrita' in e, false);
});

const LISTA_NAV = [{ id: 'nenhum', nome: 'nenhum', ok: true }, { id: 'vps-playwright', nome: 'VPS · Playwright', ok: true }, { id: 'pc-playwright', nome: 'PC · Playwright', ok: false, motivo: 'porta 9222 não responde' }];
function navFalso() {
  const escolhas = new Map();
  return { escolhas, extra: { navegador: (c) => escolhas.get(c) ?? 'nenhum', listarNavegadores: async () => LISTA_NAV, escolherNavegador: ({ conversa, id }) => { if (!['nenhum', 'vps-playwright', 'pc-playwright'].includes(id)) throw Object.assign(new Error('Navegador desconhecido.'), { status: 400 }); escolhas.set(conversa, id); return { navegador: id }; } } };
}

test('/api/claude-code/estado?conversa= traz navegador e a lista com ok/motivo; quem deixou de ser dono recebe 401', async (t) => {
  const { escolhas, extra } = navFalso(); escolhas.set(CONVERSA, 'vps-playwright');
  const a = await subir(t, { ana: { dono: true } }, falsoCC(extra));
  const e = await (await a.get(`/api/claude-code/estado?conversa=${CONVERSA}`)).json();
  assert.equal(e.navegador, 'vps-playwright');
  assert.deepEqual(e.navegadores, LISTA_NAV);
  await writeFile(arquivoPessoas(a.raiz), JSON.stringify({ ana: {} }));
  assert.equal((await a.get(`/api/claude-code/estado?conversa=${CONVERSA}`)).status, 401);
});

test('POST /api/claude-code/navegador: dono grava; valor estranho é 400 e não muda; sem CSRF é 403', async (t) => {
  const { escolhas, extra } = navFalso();
  const a = await subir(t, { ana: { dono: true } }, falsoCC(extra));
  const semCsrf = await fetch(a.url + '/api/claude-code/navegador', { method: 'POST', headers: { ...a.auth, 'content-type': 'application/json' }, body: JSON.stringify({ conversa: CONVERSA, navegador: 'vps-playwright' }) });
  assert.equal(semCsrf.status, 403);
  const r = await a.post('/api/claude-code/navegador', { conversa: CONVERSA, navegador: 'vps-playwright' });
  assert.equal(r.status, 200); assert.equal(escolhas.get(CONVERSA), 'vps-playwright');
  const ruim = await a.post('/api/claude-code/navegador', { conversa: CONVERSA, navegador: 'firefox' });
  assert.equal(ruim.status, 400); assert.equal(escolhas.get(CONVERSA), 'vps-playwright');
  await writeFile(arquivoPessoas(a.raiz), JSON.stringify({ ana: {} }));
  assert.equal((await a.post('/api/claude-code/navegador', { conversa: CONVERSA, navegador: 'nenhum' })).status, 401);
  assert.equal(escolhas.get(CONVERSA), 'vps-playwright');
});

test('PR citada só na primeira mensagem liberada; recusa vira aviso e o Claude roda; a própria PR rascunho e citações depois são ignoradas (revisão final, I4)', async (t) => {
  const raiz = pasta(t);
  const estado = { nome: 'crm', repoTravado: false, slug: 'gustavocardoso/crm', escrita: true, iniciada: true, modoVisto: 'leitura' };
  const preparos = [], conferidas = [];
  const ciclo = { ...cicloFalso(), estadoDe: () => estado, iniciou: () => {}, preparar: async (o) => { preparos.push(o); return { cwd: '/w', branch: 'b', ub: false, primeira: false, escrita: true }; } };
  let rodou = 0;
  const conferir = async ({ numero }) => { conferidas.push(numero); return numero === 7 ? { ok: true, numero: 7, head: 'feat/x', base: 'main', url: 'u' } : { ok: false, motivo: `a PR #${numero} está fechada` }; };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { rodou++; return ok(o); }, ciclo, conferir });
  // primeira mensagem liberada: a PR conferida vai ao ciclo
  await cc.enviar({ texto: 'na PR #7 corrige o teste', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(preparos[0].pr, { ok: true, numero: 7, head: 'feat/x', base: 'main', url: 'u' });
  // primeira mensagem liberada com PR recusada: aviso na resposta, o Claude roda na branch da conversa
  const r1 = await cc.enviar({ texto: 'isso quebrou depois da PR #9', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(r1.mensagem, /Não vou trabalhar na PR #9: a PR #9 está fechada/);
  assert.equal(preparos.at(-1).pr, null);
  assert.equal(rodou, 2, 'recusada não impede o Claude');
  // a própria PR rascunho da conversa é ignorada sem conferir
  estado.prAberta = 'https://github.com/gustavocardoso/crm/pull/12';
  await cc.enviar({ texto: 'na PR 12 muda o título', conversa: CONVERSA, pessoa: 'ana' });
  assert.ok(!conferidas.includes(12));
  // depois da primeira mensagem liberada, citar PR não muda nada
  estado.modoVisto = 'escrita'; delete estado.prAberta;
  const r2 = await cc.enviar({ texto: 'compara com a PR #10', conversa: CONVERSA, pessoa: 'ana' });
  assert.ok(!conferidas.includes(10));
  assert.doesNotMatch(r2.mensagem, /PR #10/);
  // PR já fixada e outra citada: aviso, como antes
  estado.pr = { numero: 7, head: 'feat/x', url: 'u' }; estado.modoVisto = 'leitura';
  const r3 = await cc.enviar({ texto: 'agora na PR #8', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(r3.mensagem, /já trabalha na PR #7/);
  assert.equal(preparos.at(-1).pr, null);
});

test('sem clique nenhum, com o ciclo de verdade: a conversa roda no brain, escreve e continua (revisão final, I1)', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const { criarCiclo } = await import('../../ops/claude-code/ciclo.mjs');
  const { executar } = await import('../../ops/claude-code/proc.mjs');
  const tmp = pasta(t), raiz = join(tmp, 'brain'), reposDir = join(tmp, 'repos');
  const git = (...a) => execFileSync('git', a, { cwd: raiz, encoding: 'utf8' });
  mkdirSync(raiz, { recursive: true }); git('init', '-q', '-b', 'main'); git('config', 'user.email', 'g@x.invalid'); git('config', 'user.name', 'g'); git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(raiz, '.gitignore'), '.claude/worktrees/\nestado/\n'); git('add', '-A'); git('commit', '-q', '-m', 'base');
  const ciclo = criarCiclo({ raiz, reposDir, executar });
  const cwds = [];
  const cc = criarClaudeCode({ raiz, reposDir, estadoPassos: () => raiz, login: logado, ciclo, rodar: async (o) => { cwds.push(o.cwd); return ok(o); }, clonar: async () => {}, disponiveis: sondaDe(true, true) });
  const r1 = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  const r2 = await cc.enviar({ texto: 'de novo', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(r1.mensagem, 'feito');
  assert.equal(r2.mensagem, 'feito');
  assert.match(cwds[0].replace(/\\/g, '/'), /\/brain\/\.claude\/worktrees\/7d4c1f0e$/);
  assert.equal(cwds[1], cwds[0]);
  assert.equal(ciclo.estadoDe(CONVERSA).modoVisto, 'escrita');
});

test('o rodar recebe sempre leitura: false, mesmo com estado antigo de só leitura (revisão final, M6)', async (t) => {
  const raiz = pasta(t), modos = {};
  for (const [nome, escrita] of [['liberada', true], ['leitura', false]]) {
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { modos[nome] = o.leitura; return ok(o); }, ciclo: cicloFalso({ escrita }) });
    await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  }
  assert.deepEqual(modos, { liberada: false, leitura: false });
});

test('fim da mensagem em repo pessoal: diz para onde foi; na volta ao PR, mostra o aviso e o link', async (t) => {
  const raiz = pasta(t);
  const monta = (fechar) => criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => ok(o), ciclo: cicloFalso({ fechar }) });
  const a = await monta({ mudou: true, main: 'main', commit: 'abc1234' }).enviar({ texto: 'x', conversa: CONVERSA, pessoa: 'ana' });
  assert.ok(a.mensagem.endsWith('_Enviado para `main` (abc1234)._'));
  const aviso = 'Não enviei para a main: x. Abri o PR rascunho.';
  const b = await monta({ mudou: true, pr: 'https://github.com/gustavocardoso/crm/pull/7', aviso }).enviar({ texto: 'x', conversa: CONVERSA, pessoa: 'ana' });
  assert.ok(b.mensagem.includes(`_${aviso}_`));
  assert.ok(b.mensagem.endsWith('_PR rascunho: https://github.com/gustavocardoso/crm/pull/7_'));
});

const sondaDe = (pc, vps) => async () => ['nenhum', 'vps-playwright', 'pc-playwright'].map((id) => ({ id, nome: { nenhum: 'nenhum', 'vps-playwright': 'VPS · Playwright', 'pc-playwright': 'PC · Playwright' }[id], ok: id === 'nenhum' || (id === 'pc-playwright' ? pc : vps), ...(((id === 'pc-playwright' && !pc) || (id === 'vps-playwright' && !vps)) && { motivo: 'fora do ar' }) }));

test('enviar: com pc-playwright e sonda falhando roda sem --mcp-config e a resposta traz o aviso', async (t) => {
  const raiz = comDono(pasta(t)), chamadas = [];
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ navegador: 'pc-playwright' }), disponiveis: sondaDe(false, true), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(chamadas[0].mcpConfig?.mcpServers?.navegador, undefined);
  assert.ok(!chamadas[0].settings.permissions.allow.includes('mcp__navegador__*'));
  assert.match(chamadas[0].texto, /\[Painel: o navegador PC · Playwright não respondeu; esta mensagem rodou sem navegador\.\]/);
  assert.match(r.mensagem, /PC · Playwright/);
  assert.match(r.mensagem, /sem navegador/);
});

test('enviar: com vps-playwright disponível o claude falso recebe --mcp-config do navegador', async (t) => {
  const raiz = comDono(pasta(t)), registro = join(raiz, 'reg.jsonl');
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ cwd: raiz, navegador: 'vps-playwright' }), disponiveis: sondaDe(false, true), binario: process.execPath, binArgs: [FALSO], env: {}, rodar: (o) => rodarReal({ ...o, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }) });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.doesNotMatch(r.mensagem, /sem navegador/);
  const { args, mcpLido } = JSON.parse(readFileSync(registro, 'utf8').trim().split('\n')[0]);
  const i = args.indexOf('--mcp-config');
  assert.equal(args[i - 1], '--strict-mcp-config');
  assert.equal(args[i + 1], mcpLido.caminho);
  assert.ok(JSON.parse(mcpLido.texto).mcpServers.navegador);
  const s = JSON.parse(args[args.indexOf('--settings') + 1]);
  assert.ok(s.permissions.allow.includes('mcp__navegador__*'));
});

test('capturas deixadas fora do commit viram um aviso na mensagem, com a worktree', async (t) => {
  const raiz = pasta(t);
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => ok(o), ciclo: cicloFalso({ fechar: { mudou: false, foraDoCommit: ['a.png', 'b.png'] } }) });
  const r = await cc.enviar({ texto: 'x', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(r.mensagem, /_Imagens novas ficaram fora do commit \(navegador ligado\): a\.png, b\.png\. Estão na worktree .+; peça para commitar se forem de propósito\._$/);
});

test('capturas fora do commit: a mensagem lista só as 5 primeiras e conta o resto', async (t) => {
  const raiz = pasta(t);
  const nomes = ['a.png', 'b.png', 'c.png', 'd.png', 'e.png', 'f.png', 'g.png'];
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => ok(o), ciclo: cicloFalso({ fechar: { mudou: false, foraDoCommit: nomes } }) });
  const r = await cc.enviar({ texto: 'x', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(r.mensagem, /: a\.png, b\.png, c\.png, d\.png, e\.png e mais 2\. /);
  assert.doesNotMatch(r.mensagem, /f\.png/);
});

test('parar sem nada a salvar, ou com o commit falhando, diz isso', async (t) => {
  const raiz = pasta(t);
  const parar = (guardar) => {
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ guardar }), rodar: (o) => new Promise((res, rej) => { o.sinal.addEventListener('abort', () => rej(Object.assign(new Error('c'), { cancelado: true }))); }) });
    const p = cc.enviar({ texto: 'longa', conversa: CONVERSA, pessoa: 'ana' });
    return new Promise((ok) => setTimeout(ok, 20)).then(() => { cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' }); return p; });
  };
  assert.equal((await parar({ guardou: false })).mensagem, '_Parado a pedido._');
  assert.match((await parar({ guardou: false, erro: 'git travou' })).mensagem, /Não consegui salvar o que já estava feito \(git travou\); os arquivos seguem na worktree \/w/);
});

test('brain: Commit: numa fala anterior do turno vira o resumo; código juntado avisa do deploy', async (t) => {
  const raiz = pasta(t); let resumoVisto = null;
  const ciclo = cicloFalso(); ciclo.fechar = async ({ resumo }) => { resumoVisto = resumo; return { mudou: true, juntou: true, deploy: true, em: 'main' }; };
  const rodar = async (o) => ({ ...(await ok(o)), texto: 'último aviso', textos: ['feito\nCommit: Add auto deploy', 'último aviso'] });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar, ciclo });
  const r = await cc.enviar({ texto: 'muda', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(resumoVisto, 'Add auto deploy');
  assert.match(r.mensagem, /Juntado em `main`: lint e testes passaram\. Sobe na VPS em até 1 min\./);
});

test('instalação em inglês: as notas do painel no fim da resposta saem em inglês; a de parar fica como a tela a procura', async (t) => {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ idioma: 'en' }));
  const fala = async (fecho) => {
    const ciclo = cicloFalso(); ciclo.fechar = async () => ({ mudou: true, em: 'main', ...fecho });
    return (await criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: ok, ciclo }).enviar({ texto: 'change it', conversa: randomUUID(), pessoa: 'ana' })).mensagem;
  };
  assert.match(await fala({ juntou: true, deploy: true }), /_Merged into `main`: lint and tests passed\. It goes live on the server within 1 min\._/);
  assert.match(await fala({ main: 'main', commit: 'abc1234', pr: 'https://github.com/a/b/pull/1' }), /_Pushed to `main` \(abc1234\)\._\n\n_Draft PR: https:\/\/github\.com\/a\/b\/pull\/1_/);
  const comErro = await fala({ foraDoCommit: ['a.png', 'b.png', 'c.png', 'd.png', 'e.png', 'f.png'] });
  assert.match(comErro, /New images were left out of the commit \(browser on\): a\.png, b\.png, c\.png, d\.png, e\.png and 1 more\. /);
});

test('parar: a resposta volta como parada e a próxima mensagem leva a nota do commit', async (t) => {
  const raiz = pasta(t); const textos = [];
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: (o) => { textos.push(o.texto); if (!o.texto.includes('longa')) return ok(o); return new Promise((res, rej) => { o.sinal.addEventListener('abort', () => rej(Object.assign(new Error('c'), { cancelado: true }))); }); } });
  const p = cc.enviar({ texto: 'longa', conversa: CONVERSA, pessoa: 'ana' });
  await new Promise((r) => setTimeout(r, 20));
  cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' });
  assert.equal((await p).parado, true);
  await cc.enviar({ texto: 'segue', conversa: CONVERSA, pessoa: 'ana' });
  assert.ok(textos.at(-1).includes('[Painel: o turno anterior foi parado pelo dono no meio. O que estava mexido está no commit "Save work in progress" da branch da conversa. Este aviso é só contexto: faça o que a mensagem abaixo pede. Só volte ao que parou se ela pedir.]'));
  assert.ok(textos.at(-1).endsWith('segue'));
  await cc.enviar({ texto: 'outra', conversa: CONVERSA, pessoa: 'ana' });
  assert.doesNotMatch(textos.at(-1), /turno anterior foi parado/);
});

test('a resposta final sai mascarada: valor do .env no texto do Claude vira •••', async (t) => {
  const raiz = pasta(t);
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), segredos: () => ['valor-secreto-123'],
    rodar: async (o) => ({ ...(await ok(o)), texto: 'o token é valor-secreto-123, ok' }) });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.ok(!r.mensagem.includes('valor-secreto-123'));
  assert.match(r.mensagem, /o token é •••, ok/);
});

// 21 dez 2026: "tem que poder parar a qualquer momento". O Parar no fechamento corta o portão (lint e testes do brain); a junção, um
// passo só, termina. Quem decide até onde corta é o ciclo.fechar (ciclo.test.mjs): aqui, o sinal chega e o turno diz o que houve.
test('parar durante o portão: o sinal chega ao fechamento, o turno volta parado e diz que nada foi juntado', async (t) => {
  const raiz = pasta(t); let sinal;
  const ciclo = cicloFalso();
  ciclo.fechar = (o) => new Promise((res) => { sinal = o.sinal; o.sinal.addEventListener('abort', () => res({ mudou: true, parado: true, branch: 'claude/7d4c1f0e' }), { once: true }); });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, rodar: ok });
  const turno = cc.enviar({ texto: 'faz', conversa: CONVERSA, pessoa: 'ana' });
  for (let i = 0; i < 100 && !sinal; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' }), true);
  assert.equal(sinal.aborted, true);
  const r = await turno;
  assert.equal(r.parado, true);
  assert.match(r.mensagem, /Parado a pedido nos testes do brain[\s\S]*branch `claude\/7d4c1f0e`; nada foi juntado na main/);
  assert.equal(ciclo.chamadas.some((c) => c[0] === 'guardar'), false, 'o commit já foi feito pelo fechamento');
});

test('parar com a junção já em curso: ela termina e o turno acaba normal', async (t) => {
  const raiz = pasta(t); let liberar;
  const ciclo = cicloFalso();
  ciclo.fechar = () => new Promise((res) => { liberar = () => res({ mudou: true, juntou: true, em: 'main' }); });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, rodar: ok });
  const turno = cc.enviar({ texto: 'faz', conversa: CONVERSA, pessoa: 'ana' });
  for (let i = 0; i < 100 && !liberar; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' }), true);
  assert.equal(cc.andamento('ana').length, 1);
  liberar();
  const r = await turno;
  assert.equal(r.parado, undefined);
  assert.match(r.mensagem, /Juntado em `main`/);
  assert.equal(ciclo.chamadas.some((c) => c[0] === 'guardar'), false);
});

function registroDeMcp(t, { dono, navegador = 'nenhum' }) {
  const raiz = pasta(t), registro = join(raiz, 'reg.jsonl');
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ cwd: raiz, navegador }), disponiveis: sondaDe(false, true), binario: process.execPath, binArgs: [FALSO], env: { PROSPECCAO_TOKEN: 'tok', OPENCODE_API_KEY: 'sk-nao' }, rodar: (o) => rodarReal({ ...o, env: { FALSO_CLAUDE: JSON.stringify({ registro }) } }) });
  return { cc, ler: () => { const { args, mcpLido } = JSON.parse(readFileSync(registro, 'utf8').trim().split('\n')[0]); const i = args.indexOf('--mcp-config'); return { mcp: i < 0 ? null : JSON.parse(mcpLido.texto), settings: JSON.parse(args[args.indexOf('--settings') + 1]) }; } };
}

test('enviar: o dono sem navegador leva o MCP da prospecção, com Claude como modelo e sem outros segredos', async (t) => {
  const { cc, ler } = registroDeMcp(t, {});
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'gustavo' });
  const { mcp, settings } = ler();
  assert.deepEqual(Object.keys(mcp.mcpServers), ['prospeccao', 'pesquisa']);
  assert.equal(mcp.mcpServers.prospeccao.env.BRAIN_PESSOA, 'gustavo');
  assert.equal(mcp.mcpServers.prospeccao.env.BRAIN_MCP_MODELO_PROSPECCAO, 'claude');
  assert.equal(mcp.mcpServers.prospeccao.env.PROSPECCAO_TOKEN, 'tok');
  assert.ok(!JSON.stringify(mcp).includes('sk-nao'));
  assert.ok(settings.permissions.allow.includes('mcp__prospeccao__*'));
});

test('enviar: o dono com navegador leva os dois MCPs; quem não é dono só leva a pesquisa', async (t) => {
  const a = registroDeMcp(t, { navegador: 'vps-playwright' });
  await a.cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'gustavo' });
  assert.deepEqual(Object.keys(a.ler().mcp.mcpServers).sort(), ['navegador', 'pesquisa', 'prospeccao']);
  const b = registroDeMcp(t, { navegador: 'vps-playwright' });
  await b.cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  // Quem não é dono: nem prospecção nem navegador (a regra única não dá conexão à Revy de colaborador).
  assert.deepEqual(Object.keys(b.ler().mcp.mcpServers), ['pesquisa']);
  assert.ok(!b.ler().settings.permissions.allow.includes('mcp__prospeccao__*'));
  assert.ok(!b.ler().settings.permissions.allow.includes('mcp__navegador__*'));
  const c = registroDeMcp(t, {});
  await c.cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(Object.keys(c.ler().mcp.mcpServers), ['pesquisa']);
});

test('limite da assinatura vira 429 com a frase em português, e a falha fica para a página que voltou', async (t) => {
  const raiz = pasta(t);
  const rodar = async (o) => ({ ...(await ok(o)), erro: "You've hit your weekly limit", limite: { tipo: 'seven_day', voltaEm: 1796421600000 } });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar, segredos: () => [] });
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 429 && /limite semanal/.test(e.message) && /4 dez, 19h/.test(e.message));
  assert.deepEqual(cc.falhas('ana').map((f) => [f.conversa, /limite semanal/.test(f.motivo)]), [[CONVERSA, true]]);
  assert.deepEqual(cc.falhas('bia'), []);
  const ok2 = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: ok, segredos: () => [] });
  await ok2.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(ok2.falhas('ana'), []);
});

// ---------- contas do Claude ----------
const JANELAS = {
  cincoHoras: { uso: 0.34, renovaEm: 1796630400000 },
  seteDias: { uso: 0.65, renovaEm: 1797026400000 },
};
const EXEMPLO = '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning","resetsAt":1797026400,"rateLimitType":"seven_day","utilization":0.65,"unifiedWindows":{"five_hour":{"utilization":0.34,"resetsAt":1796630400,"status":"allowed"},"seven_day":{"utilization":0.65,"resetsAt":1797026400,"status":"allowed"}}}}';

test('enviar: a conta escolhida leva o CLAUDE_CONFIG_DIR; pessoal ou módulo desligado não leva', async (t) => {
  const raiz = contaRaiz(t), chamadas = [];
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'trabalho' });
  assert.equal(r.conta, 'trabalho');
  assert.ok(chamadas[0].env.CLAUDE_CONFIG_DIR.replace(/\\/g, '/').endsWith('.claude-contas/trabalho'));
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(chamadas[1].env, undefined, 'pessoal usa a pasta de sempre');
  const semRaiz = pasta(t), sem = [];
  const semModulo = criarClaudeCode({ raiz: semRaiz, home: join(semRaiz, 'casa'), estadoPassos: () => semRaiz, login: logado, ciclo: cicloFalso(), rodar: async (o) => { sem.push(o); return ok(o); } });
  await semModulo.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(sem[0].env, undefined, 'módulo desligado: nada de conta');
});

test('enviar: conta fora do registro é 400 Conta do Claude desconhecida', async (t) => {
  const raiz = contaRaiz(t), semRaiz = pasta(t);
  for (const r of [raiz, semRaiz]) {
    const cc = criarClaudeCode({ raiz: r, home: join(r, 'casa'), estadoPassos: () => r, login: logado, ciclo: cicloFalso(), rodar: ok });
    await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'sumiu' }), (e) => e.status === 400 && e.message === 'Conta do Claude desconhecida.');
  }
});

test('contas(): estado e limites por conta; conta sem leitura fica com limites null', async (t) => {
  const raiz = contaRaiz(t);
  gravarLimites(raiz, 'trabalho', JANELAS, 1796600000000);
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso() });
  const r = await cc.contas();
  assert.deepEqual(r.map((c) => c.nome), ['pessoal', 'trabalho']);
  assert.equal(r[0].estado, 'logado');
  assert.deepEqual(r[0].limites, null);
  assert.deepEqual(r[1].limites, { janelas: JANELAS, lidoEm: 1796600000000 });
});

test('atualizarLimites: roda o claude da conta, lê as janelas do fluxo e grava', async (t) => {
  const raiz = contaRaiz(t), chamadas = [];
  // Chave de API e resto do .env no ambiente do painel não chegam ao claude (a chave cobraria da API).
  process.env.ANTHROPIC_API_KEY = 'nao-pode'; process.env.SEGREDO_DO_PAINEL = 'nao-pode';
  t.after(() => { delete process.env.ANTHROPIC_API_KEY; delete process.env.SEGREDO_DO_PAINEL; });
  const executarLimites = async (bin, args, opcoes) => { chamadas.push({ bin, args, opcoes }); return { status: 0, stdout: EXEMPLO + '\n' }; };
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), executarLimites, agora: () => 42 });
  const janelas = await cc.atualizarLimites('trabalho');
  assert.equal(janelas.cincoHoras.uso, 0.34);
  assert.equal(janelas.seteDias.renovaEm, 1797026400000);
  assert.deepEqual(chamadas[0].args, ['-p', 'ok', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--tools', '']);
  assert.equal(chamadas[0].opcoes.tempo, 60000);
  assert.ok(chamadas[0].opcoes.ambiente.CLAUDE_CONFIG_DIR.replace(/\\/g, '/').endsWith('.claude-contas/trabalho'));
  assert.equal(chamadas[0].opcoes.cwd, tmpdir());
  assert.equal(chamadas[0].opcoes.env, undefined);
  assert.equal(chamadas[0].opcoes.ambiente.ANTHROPIC_API_KEY, undefined);
  assert.equal(chamadas[0].opcoes.ambiente.SEGREDO_DO_PAINEL, undefined);
  assert.deepEqual(lerLimites(raiz).trabalho, { janelas, lidoEm: 42 });
});

test('atualizarLimites: uma chamada por conta de cada vez devolve a mesma promessa', async (t) => {
  const raiz = contaRaiz(t);
  let soltar, vezes = 0;
  const executarLimites = () => { vezes++; return new Promise((ok) => { soltar = () => ok({ status: 0, stdout: EXEMPLO }); }); };
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), executarLimites });
  const a = cc.atualizarLimites('trabalho'), b = cc.atualizarLimites('trabalho');
  assert.equal(a, b);
  soltar();
  assert.equal((await a).cincoHoras.uso, 0.34);
  assert.equal(vezes, 1);
});

test('rota /api/claude-contas/limites: só com o módulo, só dono, valida a conta e devolve as janelas', async (t) => {
  const pedidas = [];
  const cc = falsoCC({ atualizarLimites: async (conta) => { pedidas.push(conta); return { cincoHoras: { uso: 0.34, renovaEm: 1796630400000 } }; } });
  const a = await subir(t, { ana: { dono: true } }, cc);
  assert.equal((await a.post('/api/claude-contas/limites', { conta: 'pessoal' })).status, 404, 'desligado, a rota não existe');
  await writeFile(join(a.raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { contasClaude: true } }));
  await writeFile(join(a.raiz, 'config', 'contas-claude.json'), JSON.stringify({ contas: [{ nome: 'trabalho' }] }));
  assert.equal((await a.post('/api/claude-contas/limites', { conta: 'sumiu' })).status, 400);
  assert.deepEqual(pedidas, []);
  const r = await a.post('/api/claude-contas/limites', { conta: 'trabalho' });
  assert.equal(r.status, 200);
  assert.deepEqual(pedidas, ['trabalho']);
  assert.deepEqual(await r.json(), { janelas: { cincoHoras: { uso: 0.34, renovaEm: 1796630400000 } } });
  await writeFile(arquivoPessoas(a.raiz), JSON.stringify({ ana: {} }));
  assert.equal((await a.post('/api/claude-contas/limites', { conta: 'trabalho' })).status, 401);
});

test('enviar numa conta: cria a pasta com o link projects antes de rodar (conta no registro sem pasta)', async (t) => {
  const raiz = contaRaiz(t), casa = join(raiz, 'casa');
  const cc = criarClaudeCode({ raiz, home: casa, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: ok });
  assert.equal(existsSync(join(casa, '.claude-contas', 'trabalho')), false);
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'trabalho' });
  assert.ok(existsSync(join(casa, '.claude-contas', 'trabalho', 'projects')));
});

test('conta removida enquanto o login era conferido: 400 e nenhuma pasta recriada', async (t) => {
  const raiz = contaRaiz(t), casa = join(raiz, 'casa');
  // O login demora (o `claude auth status` real leva segundos); a conta sai do registro nesse meio tempo.
  const lento = async () => { writeFileSync(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }] })); return { estado: 'logado', dica: '' }; };
  let rodou = 0;
  const cc = criarClaudeCode({ raiz, home: casa, estadoPassos: () => raiz, login: lento, ciclo: cicloFalso(), rodar: async (o) => { rodou++; return ok(o); } });
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'trabalho' }), (e) => e.status === 400 && /desconhecida/.test(e.message));
  assert.equal(existsSync(join(casa, '.claude-contas', 'trabalho')), false);
  assert.equal(rodou, 0);
  assert.equal(cc.emUso('trabalho'), false);
});

test('--resume que não acha a conversa: roda de novo como conversa nova e avisa', async (t) => {
  const raiz = pasta(t);
  const chamadas = [];
  const ciclo = cicloFalso();
  const rodar = async (o) => {
    chamadas.push({ primeira: o.primeira, texto: o.texto });
    if (!o.primeira) return { texto: '', erro: `No conversation found with session ID: ${o.sessao}`, sessao: o.sessao, custo: 0, uso: null };
    return ok(o);
  };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, rodar });
  await cc.enviar({ texto: 'primeira', conversa: CONVERSA, pessoa: 'ana' });
  ciclo.iniciou(CONVERSA);
  const r = await cc.enviar({ texto: 'segunda', conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(chamadas.map((c) => c.primeira), [true, false, true]);
  assert.match(chamadas[2].texto, /conversa nova/i);
  assert.match(chamadas[2].texto, /segunda$/);
  assert.match(r.mensagem, /conversa anterior/i);
  assert.match(r.mensagem, /feito/);
});

test('--resume que falha por outro motivo não vira conversa nova', async (t) => {
  const raiz = pasta(t);
  const ciclo = cicloFalso();
  let vezes = 0;
  const rodar = async (o) => { vezes++; return o.primeira ? ok(o) : { texto: '', erro: 'outra coisa quebrou', sessao: o.sessao, custo: 0, uso: null }; };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, rodar });
  await cc.enviar({ texto: 'primeira', conversa: CONVERSA, pessoa: 'ana' });
  ciclo.iniciou(CONVERSA);
  await assert.rejects(cc.enviar({ texto: 'segunda', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 502);
  assert.equal(vezes, 2);
});

test('login expirado de outra conta manda entrar de novo por Ajustes, não rodar /login na VPS', async (t) => {
  const raiz = contaRaiz(t);
  const expirado = async () => ({ estado: 'expirou', dica: 'Login expirou: rode /login na VPS.' });
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: expirado, ciclo: cicloFalso(), rodar: ok });
  assert.match((await cc.estado({ conta: 'trabalho' })).dica, /Entre de novo na conta trabalho em Ajustes › Modelos/);
  assert.match((await cc.estado({ conta: 'pessoal' })).dica, /rode \/login na VPS/);
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'trabalho' }), (e) => e.status === 503 && /Ajustes › Modelos/.test(e.message) && !/\/login/.test(e.message));
});

test('com o módulo desligado o uso não vira arquivo; ligado vira', async (t) => {
  const semRaiz = pasta(t);
  const comJanelas = async (o) => ({ ...(await ok(o)), janelas: { cincoHoras: { uso: 0.1, renovaEm: 1 } } });
  const sem = criarClaudeCode({ raiz: semRaiz, home: join(semRaiz, 'casa'), estadoPassos: () => semRaiz, login: logado, ciclo: cicloFalso(), rodar: comJanelas });
  await sem.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(existsSync(join(semRaiz, 'estado', 'claude-code', 'limites.json')), false);
  const raiz = contaRaiz(t);
  const com = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: comJanelas });
  await com.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(lerLimites(raiz).pessoal.janelas.cincoHoras.uso, 0.1);
});

test('atualizarLimites sem leitura é erro que a tela mostra; emUso vale enquanto roda', async (t) => {
  const raiz = contaRaiz(t);
  let soltar;
  const executarLimites = () => new Promise((ok) => { soltar = () => ok({ status: 1, stdout: '' }); });
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), executarLimites });
  const p = cc.atualizarLimites('trabalho');
  assert.equal(cc.emUso('trabalho'), true);
  assert.equal(cc.emUso('pessoal'), false);
  soltar();
  await assert.rejects(p, { status: 502 });
  assert.equal(cc.emUso('trabalho'), false);
});

test('anexos: caminho absoluto vai na nota ao Claude; nome fora do padrão ou arquivo que não existe é 400', async (t) => {
  const raiz = pasta(t), chamadas = [];
  mkdirSync(join(raiz, 'privado', 'ana', 'arquivos'), { recursive: true });
  writeFileSync(join(raiz, 'privado', 'ana', 'arquivos', 'recebido-2026-12-07-IMG_1.png'), Buffer.from('89504e47', 'hex'));
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, segredos: () => [], ciclo: cicloFalso() });
  await cc.enviar({ texto: '', conversa: CONVERSA, pessoa: 'ana', anexos: ['recebido-2026-12-07-IMG_1.png'] });
  assert.match(chamadas[0].texto, /o dono anexou um arquivo/);
  assert.ok(chamadas[0].texto.includes(join(raiz, 'privado', 'ana', 'arquivos', 'recebido-2026-12-07-IMG_1.png')));
  assert.match(chamadas[0].texto, /Veja o anexo\.$/);
  for (const anexos of [['../segredo.png'], ['recebido-2026-12-07-nao-existe.png'], 'x'])
    await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', anexos }), (e) => e.status === 400);
  assert.equal(chamadas.length, 1);
});

test('enviar: toda conversa carrega o plugin do superpowers (vendor/superpowers)', async (t) => {
  const raiz = pasta(t), chamadas = [];
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(chamadas[0].pluginDirs.length, 1);
  assert.ok(existsSync(join(chamadas[0].pluginDirs[0], '.claude-plugin', 'plugin.json')));
  assert.equal(chamadas[0].provedor, null, 'o Claude Code de sempre não leva provedor');
});

test('enviar com claude-code-deepseek: chave do OpenCode no provedor, pasta própria, sem login nem conta', async (t) => {
  const raiz = contaRaiz(t), chamadas = [];
  let logins = 0;
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: { OPENCODE_API_KEY: ' oc-x ' }, estadoPassos: () => raiz, login: async () => { logins++; return { estado: 'expirou', dica: 'relogue' }; }, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'trabalho', modelo: 'claude-code-deepseek' });
  assert.equal(logins, 0, 'o login da assinatura não conta');
  assert.equal(r.modelo, 'claude-code-deepseek');
  assert.equal(Object.hasOwn(r, 'conta'), false);
  assert.deepEqual(chamadas[0].provedor, { baseUrl: 'https://opencode.ai/zen/go', modelo: 'deepseek-v4.1-flash', janela: 400000, chave: 'oc-x' });
  const dir = chamadas[0].env.CLAUDE_CONFIG_DIR.replace(/\\/g, '/');
  assert.ok(dir.endsWith('/casa/.claude-opencode'), dir);
  assert.ok(existsSync(join(chamadas[0].env.CLAUDE_CONFIG_DIR, 'projects')), 'o histórico é o da pessoal');
  assert.equal(chamadas[0].pluginDirs.length, 1);
});

test('módulo subagentes: o chat ganha Agent, o hook e a orientação de modelo (assinatura ou provedor); desligado, nada muda', async (t) => {
  const raiz = pasta(t), chamadas = [];
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: { OPENCODE_API_KEY: 'oc-x' }, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ escrita: false }), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  const conversa = (n) => `${n}d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f`;
  await cc.enviar({ texto: 'oi', conversa: conversa(1), pessoa: 'ana' });
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { subagentes: true } }));
  await cc.enviar({ texto: 'oi', conversa: conversa(2), pessoa: 'ana' });
  await cc.enviar({ texto: 'oi', conversa: conversa(3), pessoa: 'ana', modelo: 'claude-code-deepseek' });
  const [desligado, assinatura, provedor] = chamadas;
  assert.equal(desligado.ajudantes, false);
  assert.match(desligado.sistema, /^Meu nome é Revy\.[^\n]*\n\n## Sua pasta\n[^#]*$/, 'só o nome e a pasta dela, sem orientação de ajudantes');
  assert.ok(!desligado.settings.permissions.allow.includes('Agent'));
  for (const c of [assinatura, provedor]) {
    assert.equal(c.ajudantes, true);
    assert.ok(c.settings.permissions.allow.includes('Agent'));
    const pre = c.settings.hooks.PreToolUse.find((h) => h.matcher === 'Agent|Task').hooks[0].command.replace(/\\/g, '/');
    assert.match(pre, /ajudantes-hook\.mjs" "--pasta" ".*\/estado\/ajudantes-claude" \|\| exit 2$/, 'o chat segue no teto padrão, sem --limite');
  }
  assert.match(assinatura.sistema, /use haiku para busca, leitura e resumo, e sonnet para a parte difícil/);
  assert.doesNotMatch(provedor.sistema, /haiku/);
  assert.match(provedor.sistema, /mesmo modelo desta conversa, no esforço máximo/);
});

// Os ajudantes que um processo morto deixou contados (o PostToolUse não rodou): `n` arquivos na pasta de cada sessão.
function ajudantesMortos(raiz, sessoes, n) {
  const base = join(raiz, 'estado', 'ajudantes-claude');
  for (const s of sessoes) { mkdirSync(join(base, s), { recursive: true }); for (let i = 1; i <= n; i++) writeFileSync(join(base, s, `morto${i}`), ''); }
  return base;
}
// O PreToolUse de verdade (o comando das settings que o claude recebeu), abrindo um ajudante na sessão.
function abrirAjudante(settings, sessao, id = 'novo') {
  const cmd = settings.hooks.PreToolUse.find((h) => h.matcher === 'Agent|Task').hooks[0].command;
  return spawnSync(cmd, { shell: true, input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: sessao, tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'x', prompt: 'faça' } }), encoding: 'utf8' });
}

test('módulo subagentes: o turno do chat começa sem os ajudantes do turno que morreu (Parar, painel reiniciado); os de outra conversa ficam', async (t) => {
  const raiz = pasta(t), outra = randomUUID();
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { subagentes: true } }));
  const base = ajudantesMortos(raiz, [CONVERSA, outra], LIMITE);
  let pre = null;
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ escrita: false }), rodar: async (o) => { pre = abrirAjudante(o.settings, CONVERSA); return ok(o); } });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(pre.status, 0, `o ajudante novo abre: ${pre.stderr}`);
  assert.deepEqual(readdirSync(join(base, CONVERSA)), ['novo']);
  assert.equal(readdirSync(join(base, outra)).length, LIMITE, 'a outra conversa não é tocada');
});

test('enviar com claude-code-ember: mesmo caminho do DeepSeek, com o id do Ember e a janela de 1M (sem variável de janela)', async (t) => {
  const raiz = contaRaiz(t), chamadas = [];
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: { OPENCODE_API_KEY: 'oc-x' }, estadoPassos: () => raiz, login: async () => ({ estado: 'expirou', dica: 'relogue' }), ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code-ember', esforco: 'max' });
  assert.equal(r.modelo, 'claude-code-ember');
  assert.deepEqual(chamadas[0].provedor, { baseUrl: 'https://opencode.ai/zen/go', modelo: 'muse-ember-1.1', chave: 'oc-x' });
  assert.equal(chamadas[0].esforco, 'max');
  const sem = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: ok });
  await assert.rejects(sem.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code-ember' }), (e) => e.status === 503 && /OPENCODE_API_KEY/.test(e.message));
});

test('gasto: o turno na chave do OpenCode conta uma vez, somando os processos dele, mesmo quando falha; assinatura e modelo sem preço não contam', async (t) => {
  const raiz = pasta(t), gastos = [];
  const gasto = { entrada: 1_000_000, cacheLido: 1_000_000, cacheEscrito: 0, saida: 1_000_000 };
  let resultados = [];
  const cc = criarClaudeCode({ raiz, env: { OPENCODE_API_KEY: 'sk-teste' }, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: { ...cicloFalso(), estadoDe: () => ({ iniciada: true }), iniciou: () => {}, preparar: async () => ({ cwd: '/w', branch: 'b', ub: false, primeira: false, escrita: true }) },
    rodar: async (o) => ({ ...(await ok(o)), gasto, ...resultados.shift() }) });
  cc.contarGasto(async (g) => { gastos.push(g); throw new Error('sem banco'); });
  const enviar = (modelo) => cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo });
  const r = await enviar('claude-code-deepseek');
  assert.equal(r.custo, null, 'a tela segue sem mostrar custo por mensagem');
  const umTurno = 0.15 + 0.003 + 0.6;
  assert.deepEqual(gastos.map((g) => [g.pessoa, g.conversa, g.modelo, Number(g.custo.toFixed(6))]), [['ana', CONVERSA, 'opencode-go/deepseek-v4.1-flash', umTurno]]);
  // A sessão que sumiu recomeça: dois processos, uma linha só.
  resultados = [{ erro: 'No conversation found with session ID' }, {}];
  await enviar('claude-code-deepseek');
  assert.equal(gastos.length, 2); assert.equal(Number(gastos[1].custo.toFixed(6)), 2 * umTurno);
  resultados = [{ erro: 'API Error: 500' }];
  await assert.rejects(enviar('claude-code-deepseek'));
  assert.equal(gastos.length, 3);
  await enviar('claude-code'); await enviar('claude-code-ember');
  assert.equal(gastos.length, 3);
});

test('enviar com claude-code-deepseek sem OPENCODE_API_KEY é 503; modelo estranho é 400', async (t) => {
  const raiz = pasta(t);
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: ok });
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code-deepseek' }), (e) => e.status === 503 && /OPENCODE_API_KEY/.test(e.message));
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'anthropic/claude-opus-5-5' }), (e) => e.status === 400);
});

test('enviar com claude-code-deepseek: chave recusada vira a frase do OpenCode, sem falar de login', async (t) => {
  const raiz = pasta(t);
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: { OPENCODE_API_KEY: 'oc-x' }, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async () => ({ erro: 'Invalid API key · Fix external API key' }) });
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code-deepseek' }), (e) => e.status === 503 && /OpenCode recusou a chave/.test(e.message));
});

// ---------- agente: instruções e contas da Composio ----------
function raizComAgentes(t) {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'pessoas.json'), JSON.stringify({ ana: { dono: true } }));
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {
    financas: { nome: 'Finanças', personagem: 'financas', faz: 'Cuida do caixa.', instrucoes: 'Seja direto.', modelo: 'claude', contas: ['gmail_a'] },
    codigo: { nome: 'Código', personagem: 'ideias', faz: '', instrucoes: '', modelo: 'claude-code', contas: ['github'] },
  } }));
  writeFileSync(join(raiz, 'config', 'integracoes.json'), JSON.stringify({ composio: { url: '${COMPOSIO_MCP_URL_TESTE}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN_TESTE}' }, modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  writeFileSync(join(raiz, 'config', 'composio-contas.json'), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: 'ana', apelido: 'a' } }, pendentes: [] }));
  mkdirSync(join(raiz, 'privado', 'ana', 'agentes', 'financas'), { recursive: true });
  writeFileSync(join(raiz, 'privado', 'ana', 'agentes', 'financas', 'AGENTE.md'), '# Finanças\n\nCuida do caixa.\n');
  return raiz;
}

test('mcpDaEntrada: agente com gmail_a traz o adaptador com BRAIN_AGENTE e as variáveis; só github e desconhecido: sem composio', (t) => {
  const raiz = raizComAgentes(t), env = { COMPOSIO_MCP_URL_TESTE: 'u', COMPOSIO_MCP_TOKEN_TESTE: 't', OUTRA: 'nao' };
  const { servidores: s } = mcpDaEntrada({ raiz, pessoa: 'ana', agente: 'financas', env });
  assert.equal(s.composio.env.BRAIN_AGENTE, 'financas');
  assert.equal(s.composio.env.BRAIN_PESSOA, 'ana');
  assert.equal(s.composio.env.BRAIN_FALANTE, 'ana');
  assert.equal(s.composio.env.BRAIN_RAIZ, raiz);
  assert.equal(s.composio.env.COMPOSIO_MCP_URL_TESTE, 'u');
  assert.equal(s.composio.env.COMPOSIO_MCP_TOKEN_TESTE, 't');
  assert.equal(s.composio.env.OUTRA, undefined);
  assert.match(s.composio.args[0].replace(/\\/g, '/'), /ops\/conexoes\/composio-mcp\.mjs$/);
  assert.deepEqual(mcpDaEntrada({ raiz, pessoa: 'ana', agente: 'codigo', env }).servidores, {});
  assert.deepEqual(mcpDaEntrada({ raiz, pessoa: 'ana', agente: 'sumiu', env }).servidores, {});
  assert.equal(mcpDaEntrada({ raiz, pessoa: 'ana', agente: 'revy', env }).servidores.composio.env.BRAIN_AGENTE, 'revy');
});

test('enviar com a Revy: mcpConfig leva a Composio da Revy; com agente, o AGENTE.md e a Composio dele', async (t) => {
  const raiz = raizComAgentes(t), chamadas = [];
  const env = { COMPOSIO_MCP_URL_TESTE: 'u', COMPOSIO_MCP_TOKEN_TESTE: 't' };
  const cc = criarClaudeCode({ raiz, env, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'financas' });
  assert.match(chamadas[0].sistema, /Cuida do caixa/);
  assert.equal(chamadas[0].mcpConfig.mcpServers.composio.env.BRAIN_AGENTE, 'financas');
  assert.ok(chamadas[0].settings.permissions.allow.includes('mcp__composio__*'));
  await cc.enviar({ texto: 'oi', conversa: '8d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana', agente: 'revy' });
  assert.equal(chamadas[1].sistema, `${notaDoNome(raiz)}\n\n${notaDaPasta(join(raiz, 'privado', 'ana'))}`);
  assert.equal(chamadas[1].mcpConfig.mcpServers.composio.env.BRAIN_AGENTE, 'revy');
  assert.equal(chamadas[1].mcpConfig.mcpServers.composio.env.BRAIN_PESSOA, 'ana');
  assert.ok(chamadas[1].settings.permissions.allow.includes('mcp__composio__*'));
  await cc.enviar({ texto: 'oi', conversa: '9d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana' });
  assert.equal(chamadas[2].sistema, `${notaDoNome(raiz)}\n\n${notaDaPasta(join(raiz, 'privado', 'ana'))}`);
});

test('enviar com agente sem AGENTE.md em disco monta o texto do registro', async (t) => {
  const raiz = raizComAgentes(t), chamadas = [];
  rmSync(join(raiz, 'privado'), { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'financas' });
  assert.match(chamadas[0].sistema, /Seja direto/);
});

test('rota com agente: claude deslogado dá o mesmo 503 de hoje; agente de modelo antigo roda pelo Claude Code; agente ausente 404', async (t) => {
  const raiz0 = raizComAgentes(t); void raiz0;
  const a = await subir(t, { ana: { dono: true } }, falsoCC());
  writeFileSync(join(a.raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {
    clone: { nome: 'Clone', personagem: 'ideias', faz: '', instrucoes: '', modelo: 'claude', contas: [] },
    codigo: { nome: 'Código', personagem: 'ideias', faz: '', instrucoes: '', modelo: 'claude-code', contas: [] },
    fin: { nome: 'Fin', personagem: 'financas', faz: '', instrucoes: '', modelo: 'openclaw', contas: [] },
  } }));
  const bloqueado = await subir(t, { ana: { dono: true } }, criarClaudeCode({ raiz: a.raiz, estadoPassos: () => a.raiz, login: async () => ({ estado: 'expirou', dica: 'Login expirou: rode /login na VPS.' }), rodar: async () => { throw new Error('não deveria rodar'); }, ciclo: cicloFalso() }));
  writeFileSync(join(bloqueado.raiz, 'config', 'agentes.json'), readFileSync(join(a.raiz, 'config', 'agentes.json')));
  const e = await bloqueado.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, agente: 'clone', modelo: 'claude-code', esforco: 'low' });
  assert.equal(e.status, 503); assert.match((await e.json()).erro, /logado|login/i);
  // O modelo gravado no agente (openclaw) não manda mais: quem escolhe é a conversa.
  const g = await a.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, agente: 'fin' });
  assert.equal(g.status, 200);
  assert.equal((await a.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, agente: 'sumiu' })).status, 404);
});

test('rota com agente: o modelo e o esforço da conversa valem, não o do registro', async (t) => {
  const recebidos = [];
  const a = await subir(t, { ana: { dono: true } }, falsoCC({ enviar: async (x) => { recebidos.push(x); return { mensagem: 'ok', custo: null, modelo: 'claude-code', uso: null }; } }));
  writeFileSync(join(a.raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {
    codigo: { nome: 'Código', personagem: 'ideias', faz: '', instrucoes: '', modelo: 'claude', contas: [] },
  } }));
  const r = await a.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, agente: 'codigo', modelo: 'claude-code', esforco: 'low' });
  assert.equal(r.status, 200);
  assert.equal(recebidos[0].agente, 'codigo'); assert.equal(recebidos[0].modelo, 'claude-code'); assert.equal(recebidos[0].esforco, 'low');
  const sem = await a.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, agente: 'codigo' });
  assert.equal(sem.status, 200); assert.equal(recebidos[1].modelo, 'claude-code');
});

test('agente: sem prospecção, sem navegador que não é dele e nunca em modo livre; a Revy segue livre', async (t) => {
  const raiz = raizComAgentes(t), chamadas = [];
  const env = { COMPOSIO_MCP_URL_TESTE: 'u', COMPOSIO_MCP_TOKEN_TESTE: 't' };
  const cc = criarClaudeCode({ raiz, env, estadoPassos: () => raiz, login: logado, disponiveis: sondaDe(false, true), rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso({ navegador: 'vps-playwright' }) });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'financas' });
  // `equipe`: o agente pergunta a outro agente (perguntar_ao_agente); quem pergunta vai no ambiente do MCP, não no argumento.
  assert.deepEqual(Object.keys(chamadas[0].mcpConfig.mcpServers), ['composio', 'equipe', 'pesquisa']);
  assert.deepEqual(chamadas[0].mcpConfig.mcpServers.equipe.env, { BRAIN_PESSOA: 'ana', BRAIN_RAIZ: raiz, BRAIN_MCP_SO: 'equipe', BRAIN_MCP_AGENTE: 'financas', BRAIN_MCP_CHAVE: `agent:ana--financas:explicit:${CONVERSA.toLowerCase()}` });
  assert.ok(chamadas[0].settings.permissions.allow.includes('mcp__equipe__perguntar_ao_agente'));
  assert.equal(chamadas[0].livre, false);
  assert.ok(!chamadas[0].settings.permissions.allow.includes('mcp__prospeccao__*'));
  assert.ok(!chamadas[0].settings.permissions.allow.includes('mcp__navegador__*'));
  // Com `navegador` nas contas do agente, ele entra.
  const reg = JSON.parse(readFileSync(join(raiz, 'config', 'agentes.json'), 'utf8'));
  reg.agentes.financas.contas = ['gmail_a', 'navegador'];
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify(reg));
  await cc.enviar({ texto: 'oi', conversa: '8d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana', agente: 'financas' });
  assert.deepEqual(Object.keys(chamadas[1].mcpConfig.mcpServers).sort(), ['composio', 'equipe', 'navegador', 'pesquisa']);
  assert.equal(chamadas[1].livre, false);
  // A Revy: livre e com a prospecção do dono.
  await cc.enviar({ texto: 'oi', conversa: '9d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana' });
  assert.equal(chamadas[2].livre, true);
  assert.ok(chamadas[2].mcpConfig.mcpServers.prospeccao);
});

test('andamento do Claude Code traz o agente do turno', async (t) => {
  const raiz = raizComAgentes(t); let soltar;
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: (o) => new Promise((res) => { soltar = () => res(ok(o)); }) });
  const turno = cc.enviar({ texto: 'longa', conversa: CONVERSA, pessoa: 'ana', agente: 'financas' });
  for (let i = 0; i < 100 && !soltar; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(cc.andamento('ana')[0].agente, 'financas');
  soltar(); await turno;
});

// Etapa da esteira: um `result` fecha o stdin, que fica aberto até lá (o claude-falso espera a linha `user`).
const RESULTADO_ETAPA = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'grill fechado', session_id: CONVERSA });
const CARD = { numero: 7, conversa: CONVERSA, pessoa: 'gustavo', agente: 'dev', repo: 'gustavocardoso/x', conta: 'pessoal', titulo: 'Botão de exportar' };

test('rodarEtapa: o claude-falso roda sem --restricted, com stdin em stream-json e a pasta do card em --add-dir; andamento lista a etapa', async (t) => {
  const raiz = pasta(t), registro = join(raiz, 'registro.jsonl'), trabalho = join(raiz, 'estado', 'esteira', '7');
  mkdirSync(trabalho, { recursive: true });
  mkdirSync(join(raiz, 'config'), { recursive: true }); writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify(CLIENTE_DO_DONO));
  const liberados = [], clones = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => { liberados.push(o); return { escrita: o.ligar }; } };
  let durante = null;
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, binario: process.execPath, binArgs: [FALSO], env: {}, reposDir: join(raiz, 'repos'), clonar: async (o) => { clones.push(o); },
    rodar: (o) => { durante = cc.andamento('gustavo'); return rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: RESULTADO_ETAPA }] }) } }); } });
  const r = await cc.rodarEtapa({ card: CARD, etapa: 'grill', texto: '/grilling\n\nPedido do card', sessao: CONVERSA, primeira: true, extraDirs: [trabalho], aoPergunta: async () => null, aoControle: () => {}, sinal: new AbortController().signal });
  assert.equal(r.texto, 'grill fechado');
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim().split('\n').pop());
  assert.ok(!reg.args.includes('--restricted'), 'a esteira roda sem --restricted');
  assert.ok(reg.args.includes('--include-partial-messages'), 'a etapa pede a resposta em pedaços, como o chat');
  assert.equal(reg.args[reg.args.indexOf('--input-format') + 1], 'stream-json');
  assert.ok(reg.args.some((a, i) => a === '--add-dir' && reg.args[i + 1] === trabalho), 'a pasta do card vai em --add-dir');
  assert.equal(reg.args[reg.args.indexOf('--session-id') + 1], CONVERSA);
  assert.equal(JSON.parse(reg.linhas[0]).message.content, '/grilling\n\nPedido do card');
  assert.deepEqual(ciclo.chamadas.filter((c) => c[0] === 'preparar'), [['preparar', { nome: 'x', repoTravado: false, slug: 'gustavocardoso/x' }]]);
  assert.equal(clones[0].nome, 'x'); assert.equal(clones[0].repo, 'gustavocardoso/x');
  assert.equal(durante.length, 1);
  const { card, etapa, conversa, texto, agente } = durante[0];
  assert.deepEqual({ card, etapa, conversa, texto, agente }, { card: 7, etapa: 'grill', conversa: CONVERSA, texto: '/grilling\n\nPedido do card', agente: 'dev' });
  assert.deepEqual(cc.andamento('gustavo'), []);
  assert.deepEqual(cc.andamento('ana'), []);
  const passos = lerPassos(raiz, CONVERSA, 0).eventos;
  assert.deepEqual(passos.slice(0, 2).map((e) => e.tipo), ['inicio', 'etapa']);
  assert.equal(passos[1].etapa, 'grill');
  assert.equal(passos.at(-1).tipo, 'fim');
});

test('rodarEtapa: o modelo do card vai ao rodar e ao andamento; Claude Code, card antigo sem modelo ou valor fora da lista rodam sem --model', async (t) => {
  const raiz = pasta(t), recebidos = [], registros = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) };
  let cc;
  cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { recebidos.push(o.modelo); registros.push(cc.andamento('gustavo')[0]); return ok(o); } });
  for (const modelo of ['opus', 'sonnet', 'claude-code', null, undefined, '--dangerously-skip-permissions', 'gpt-5']) await cc.rodarEtapa({ card: { ...CARD, modelo }, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  assert.deepEqual(recebidos, ['opus', 'sonnet', null, null, null, null, null]);
  assert.deepEqual(registros.map((r) => r.modeloClaude), ['opus', 'sonnet', null, null, null, null, null]);
  assert.deepEqual(registros.map((r) => r.modelo), Array(7).fill('claude-code'));
});

test('rodarEtapa: o plugin das skills do motor vai depois do superpowers; fora de estado/esteira não entra', async (t) => {
  const raiz = pasta(t), recebidos = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { recebidos.push(o.pluginDirs); return ok(o); } });
  const doCard = join(raiz, 'estado', 'esteira', '7', 'skills-do-motor');
  const etapa = (pluginDirs) => cc.rodarEtapa({ card: CARD, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], ...(pluginDirs && { pluginDirs }), sinal: new AbortController().signal });
  await etapa(undefined);
  await etapa([doCard]);
  await etapa([join(raiz, 'fora'), doCard]);
  assert.deepEqual(recebidos, [[PASTA_SUPERPOWERS], [PASTA_SUPERPOWERS, doCard], [PASTA_SUPERPOWERS, doCard]]);
});

test('rodarEtapa: o esforço do card vai ao rodar e ao andamento; card antigo sem esforço roda sem --effort', async (t) => {
  const raiz = pasta(t), recebidos = [], registros = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) };
  let cc;
  cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { recebidos.push(o.esforco); registros.push(cc.andamento('gustavo')[0].esforco); return ok(o); } });
  for (const esforco of ['max', null, undefined]) await cc.rodarEtapa({ card: { ...CARD, modelo: 'claude-code', esforco }, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  assert.deepEqual(recebidos, ['max', undefined, undefined]);
  assert.deepEqual(registros, ['max', undefined, undefined]);
});

test('rodarEtapa com claude-code-deepseek: provedor do OpenCode, pasta própria, sem conta, login nem limite da assinatura', async (t) => {
  const raiz = pasta(t), chamadas = [], durante = [], gravados = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) };
  let cc;
  cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: { OPENCODE_API_KEY: ' oc-x ' }, estadoPassos: () => raiz, login: async () => { throw new Error('a esteira não confere login'); }, ciclo, clonar: async () => {},
    limites: { gravar: (...a) => gravados.push(a), ler: () => ({}) },
    rodar: async (o) => { chamadas.push(o); durante.push(cc.andamento('gustavo')[0]); return { ...(await ok(o)), janelas: { cincoHoras: { uso: 0.5 } } }; } });
  await cc.rodarEtapa({ card: { ...CARD, conta: 'trabalho', modelo: 'claude-code-deepseek', esforco: 'max' }, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  assert.deepEqual(chamadas[0].provedor, { baseUrl: 'https://opencode.ai/zen/go', modelo: 'deepseek-v4.1-flash', janela: 400000, chave: 'oc-x' });
  assert.equal(chamadas[0].modelo, null);
  assert.equal(chamadas[0].esforco, 'max');
  const dir = chamadas[0].env.CLAUDE_CONFIG_DIR.replace(/\\/g, '/');
  assert.ok(dir.endsWith('/casa/.claude-opencode'), dir);
  assert.deepEqual(gravados, [], 'o uso não vai para a conta de ninguém');
  const { modelo, modeloClaude, esforco, conta } = durante[0];
  assert.deepEqual({ modelo, modeloClaude, esforco, conta }, { modelo: 'claude-code-deepseek', modeloClaude: null, esforco: 'max', conta: undefined });
});

test('rodarEtapa com claude-code-deepseek: o plugin das skills do motor chega ao argv do claude, com a pasta do OpenCode', async (t) => {
  const raiz = pasta(t), registro = join(raiz, 'registro.jsonl'), doCard = join(raiz, 'estado', 'esteira', '7', 'skills-do-motor');
  mkdirSync(doCard, { recursive: true });
  mkdirSync(join(raiz, 'config'), { recursive: true }); writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify(CLIENTE_DO_DONO));
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) };
  const envs = [];
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: { OPENCODE_API_KEY: 'oc-x' }, estadoPassos: () => raiz, login: logado, ciclo, binario: process.execPath, binArgs: [FALSO], reposDir: join(raiz, 'repos'), clonar: async () => {},
    rodar: (o) => { envs.push(o.env); return rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: RESULTADO_ETAPA }] }) } }); } });
  await cc.rodarEtapa({ card: { ...CARD, modelo: 'claude-code-deepseek' }, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], pluginDirs: [doCard], aoPergunta: async () => null, aoControle: () => {}, sinal: new AbortController().signal });
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim().split('\n').pop());
  const plugins = reg.args.flatMap((a, i) => (a === '--plugin-dir' ? [reg.args[i + 1]] : []));
  assert.deepEqual(plugins, [PASTA_SUPERPOWERS, doCard]);
  assert.ok(envs[0].CLAUDE_CONFIG_DIR.replace(/\\/g, '/').endsWith('/casa/.claude-opencode'));
});

test('rodarEtapa com claude-code-deepseek sem OPENCODE_API_KEY: falha com a frase da chave, sem preparar nem rodar na conta', async (t) => {
  const raiz = pasta(t), chamadas = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) };
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: {}, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { chamadas.push(o); return ok(o); } });
  await assert.rejects(cc.rodarEtapa({ card: { ...CARD, modelo: 'claude-code-deepseek', esforco: 'high' }, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal }),
    (e) => e.message === 'Este modelo precisa da OPENCODE_API_KEY no .env da VPS.');
  assert.deepEqual(chamadas, []);
  assert.deepEqual(ciclo.chamadas.filter((c) => c[0] === 'preparar'), []);
  assert.deepEqual(cc.andamento('gustavo'), []);
});

test('rodarEtapa: o card do gustavo-brain prepara com repo null e não clona nada', async (t) => {
  const raiz = pasta(t), ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) }, clones = [], vistos = [];
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async (o) => { clones.push(o); }, rodar: async (o) => { vistos.push(o); return ok(o); } });
  const slugs = []; const preparar = ciclo.preparar; ciclo.preparar = (o) => { slugs.push(o.slug); return preparar(o); };
  await cc.rodarEtapa({ card: { ...CARD, repo: 'gustavocardoso/gustavo-brain' }, etapa: 'produto', texto: '/to-spec', sessao: CONVERSA, primeira: false, extraDirs: ['/w/estado/esteira/7'], sinal: new AbortController().signal });
  assert.deepEqual(ciclo.chamadas.filter((c) => c[0] === 'preparar'), [['preparar', null]]);
  assert.deepEqual(slugs, ['gustavocardoso/gustavo-brain'], 'o push do card do brain confere o remoto contra o slug do card');
  assert.deepEqual(clones, []);
  assert.equal(vistos[0].esteira, true);
  assert.equal(vistos[0].livre, true);
  assert.equal(vistos[0].primeira, false);
  assert.deepEqual(vistos[0].extraDirs, ['/w/estado/esteira/7']);
});

test('rodarEtapa: card de terceiro clona em <dono>--<nome> como card; dono de donosMain clona na pasta de sempre', async (t) => {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ esteira: { donosMain: ['dono1'], orgsBarradas: [] } }));
  for (const [repo, nome] of [['acme/app', 'acme--app'], ['Dono1/x', 'x']]) {
    const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) }, clones = [];
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, reposDir: '/r', clonar: async (o) => { clones.push(o); }, rodar: async (o) => ok(o) });
    await cc.rodarEtapa({ card: { ...CARD, repo }, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
    assert.equal(clones.length, 1, repo);
    const { nome: n, repo: r, card, repoTravado, reposDir } = clones[0];
    assert.deepEqual({ n, r, card, repoTravado, reposDir }, { n: nome, r: repo, card: true, repoTravado: false, reposDir: '/r' }, repo);
    assert.deepEqual(ciclo.chamadas.filter((c) => c[0] === 'preparar'), [['preparar', { nome, repoTravado: false, slug: repo }]], repo);
  }
});

test('rodarEtapa: só o repo de uma conta de repos.donos usa o .claude/ dele, em toda etapa; o do brain segue como sempre', async (t) => {
  const abrir = async (cliente, repo, etapa) => {
    const raiz = pasta(t), vistos = [];
    mkdirSync(join(raiz, 'config'), { recursive: true });
    if (cliente !== null) writeFileSync(join(raiz, 'config', 'cliente.json'), cliente);
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) }, reposDir: '/r', clonar: async () => {}, rodar: async (o) => { vistos.push(o); return ok(o); } });
    await cc.rodarEtapa({ card: { ...CARD, repo }, etapa, texto: '/x', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
    return vistos.map((o) => o.configDoRepo ?? true);
  };
  const lista = JSON.stringify({ repos: { donos: ['Dono1'] } });
  for (const etapa of ['grill', 'dev', 'review', 'seguranca', 'qa', 'resposta']) {
    assert.deepEqual(await abrir(lista, 'acme/app', etapa), [false], etapa);
    assert.deepEqual(await abrir(lista, 'dono1/x', etapa), [true], etapa);
  }
  assert.deepEqual(await abrir(lista, 'dono1-x/app', 'dev'), [false], 'nome parecido não é a conta');
  assert.deepEqual(await abrir(null, 'acme/app', 'dev'), [false], 'instalação nova: nenhuma conta na lista');
  assert.deepEqual(await abrir('{ quebrado', 'dono1/x', 'dev'), [false], 'config ilegível fecha');
  assert.deepEqual(await abrir(null, 'gustavocardoso/gustavo-brain', 'dev'), [true]);
});

test('rodarEtapa: card sem repo ou com repo hostil não clona nem prepara', async (t) => {
  const raiz = pasta(t);
  for (const repo of [null, undefined, '', '-x/y', 'a/../b', 'a/b --upload-pack']) {
    const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) }, clones = [];
    let rodou = 0;
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, reposDir: '/r', clonar: async (o) => { clones.push(o); }, rodar: async (o) => { rodou++; return ok(o); } });
    await assert.rejects(cc.rodarEtapa({ card: { ...CARD, repo }, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal }), /repo/i, String(repo));
    assert.deepEqual(clones, [], String(repo));
    assert.equal(ciclo.chamadas.length, 0, String(repo));
    assert.equal(rodou, 0, String(repo));
  }
});

test('enviar numa conversa com etapa da esteira rodando dá 409 e não roda', async (t) => {
  const raiz = pasta(t), ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
  let soltar, chamadas = 0;
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { chamadas++; await new Promise((r) => { soltar = r; }); return ok(o); } });
  const etapa = cc.rodarEtapa({ card: CARD, etapa: 'grill', texto: '/grilling', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  for (let i = 0; i < 100 && !soltar; i++) await new Promise((r) => setTimeout(r, 10));
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'gustavo' }), (e) => e.status === 409 && e.message === 'Essa conversa é de um card da esteira; fale pelo card.');
  assert.equal(chamadas, 1);
  soltar(); await etapa;
  assert.deepEqual(cc.andamento('gustavo'), []);
});

test('rodarEtapa: Review e Segurança do mesmo card rodam juntos, só leitura; um preparo por vez, um começo e um fim na tela', async (t) => {
  const raiz = pasta(t), base = cicloFalso({ cwd: raiz });
  let preparando = 0, maximo = 0;
  const ciclo = { ...base, preparar: async (o) => { maximo = Math.max(maximo, ++preparando); await new Promise((r) => setTimeout(r, 20)); preparando--; return base.preparar(o); }, liberar: () => ({ escrita: true }) };
  const rodando = {};
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { await new Promise((soltar) => { rodando[o.texto] = { o, soltar }; }); return ok(o); } });
  const abrir = (etapa, sessao) => cc.rodarEtapa({ card: CARD, etapa, texto: etapa, sessao, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  const r = abrir('review', CONVERSA), s = abrir('seguranca', CONVERSA.replace(/^./, 'a'));
  for (let i = 0; i < 200 && Object.keys(rodando).length < 2; i++) await new Promise((x) => setTimeout(x, 10));
  assert.deepEqual(Object.keys(rodando).sort(), ['review', 'seguranca']);
  assert.equal(maximo, 1);
  for (const { o } of Object.values(rodando)) {
    const tools = o.ferramentas.split(',');
    assert.deepEqual(['Bash', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch'].filter((x) => tools.includes(x)), []);
    assert.ok(['Read', 'Glob', 'Grep', 'Agent'].every((x) => tools.includes(x)));
    assert.equal(o.mcpConfig, null);
    for (const x of ['Bash', 'Edit', 'Write', 'NotebookEdit']) assert.ok(o.settings.permissions.deny.includes(x), x);
    assert.ok(!o.settings.permissions.allow.some((x) => /^(Bash|Edit|Write)/.test(x)));
  }
  assert.equal(cc.andamento('gustavo').length, 1, 'uma conversa, um turno na tela');
  rodando.review.o.aoEvento({ tipo: 'texto', texto: 'Li tudo.\n\n## Findings\nNone.' });
  rodando.seguranca.o.aoEvento({ tipo: 'texto', texto: '## Findings\nNone.' });
  rodando.review.soltar(); await r;
  assert.equal(cc.andamento('gustavo').length, 1);
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'gustavo' }), (e) => e.status === 409);
  rodando.seguranca.soltar(); await s;
  assert.deepEqual(cc.andamento('gustavo'), []);
  const passos = readdirSync(raiz, { recursive: true }).filter((x) => String(x).endsWith('.jsonl')).flatMap((x) => readFileSync(join(raiz, String(x)), 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
  assert.deepEqual(passos.filter((x) => x.tipo === 'inicio' || x.tipo === 'fim').map((x) => x.tipo), ['inicio', 'fim']);
  assert.ok(!JSON.stringify(passos).includes('## Findings'));
});

test('rodarEtapa: dois cards do mesmo repo não clonam nem preparam ao mesmo tempo; o que falha não segura o outro', async (t) => {
  const raiz = pasta(t), base = cicloFalso({ cwd: raiz });
  let agora = 0, maximo = 0, clones = 0;
  const devagar = async (f) => { maximo = Math.max(maximo, ++agora); await new Promise((r) => setTimeout(r, 20)); agora--; return f?.(); };
  const ciclo = { ...base, preparar: (o) => devagar(() => base.preparar(o)), liberar: () => ({ escrita: true }) };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, rodar: async (o) => ok(o), clonar: () => devagar(() => { if (++clones === 1) throw new Error('sem rede'); }) });
  const abrir = (numero, conversa) => cc.rodarEtapa({ card: { ...CARD, numero, conversa }, etapa: 'dev', texto: 'x', sessao: conversa, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  const [a, b] = await Promise.allSettled([abrir(7, CONVERSA), abrir(8, CONVERSA.replace(/^./, 'a'))]);
  assert.match(a.reason.message, /sem rede/);
  assert.equal(b.status, 'fulfilled');
  assert.deepEqual([maximo, clones], [1, 2]);
});

// Revisão final, I2: card parado (pr-pronta, travou, spec-para-aprovar) não tem etapa viva, mas a escrita já foi liberada.
// Uma mensagem comum rodaria o fechar e empurraria na padrão sem PR: a marca do card no ciclo recusa sempre.
test('enviar numa conversa de card sem etapa viva dá 409, não roda nem fecha', async (t) => {
  const raiz = pasta(t);
  let fechou = 0, chamadas = 0;
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }), fechar: async () => { fechou++; return { mudou: true, main: 'main', commit: 'abc' }; } };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { chamadas++; return ok(o); } });
  await cc.rodarEtapa({ card: CARD, etapa: 'dev', texto: '/implement', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  assert.equal(chamadas, 1);
  assert.equal(ciclo.estadoDe(CONVERSA).card, 7);
  await assert.rejects(cc.enviar({ texto: 'manda isso', conversa: CONVERSA, pessoa: 'gustavo' }), (e) => e.status === 409 && e.message === 'Essa conversa é de um card da esteira; fale pelo card.');
  assert.equal(chamadas, 1);
  assert.equal(fechou, 0);
});

// ---------- Task 5 da entrega 2: o QA com o Chromium próprio da etapa ----------
// Raiz com o agente `dev` do card; `navegador` nas contas dele só quando pedido.
function raizDoDev(t, { comNavegador }) {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true } }));
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {
    dev: { nome: 'Dev', personagem: 'ideias', faz: 'Código.', instrucoes: '', modelo: 'claude-code', contas: comNavegador ? ['navegador'] : [] },
  } }));
  return raiz;
}
// Roda a etapa com o claude-falso e devolve o --mcp-config e o --settings que ele recebeu, mais quantas vezes a sonda rodou.
async function etapaComFalso(t, { comNavegador, etapa = 'qa', navegador: comPastas = false }) {
  const raiz = raizDoDev(t, { comNavegador }), registro = join(raiz, 'registro.jsonl');
  const navegador = comPastas ? pastasDoQa(raiz) : null;
  const ciclo = { ...cicloFalso({ cwd: raiz, navegador: 'vps-playwright' }), liberar: () => ({ escrita: true }) };
  let sondas = 0;
  const disponiveis = async (o) => { sondas++; return sondaDe(true, true)(o); };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, binario: process.execPath, binArgs: [FALSO], env: {}, disponiveis, clonar: async () => {}, reposDir: join(raiz, 'repos'),
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: RESULTADO_ETAPA }] }) } }) });
  const r = await cc.rodarEtapa({ card: CARD, etapa, texto: '/verification-before-completion', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal, ...(navegador && { navegador }) });
  const { args, mcpLido } = JSON.parse(readFileSync(registro, 'utf8').trim().split('\n').pop());
  const i = args.indexOf('--mcp-config');
  return { r, sondas, raiz, nav: navegador, mcp: i < 0 ? null : JSON.parse(mcpLido.texto), settings: JSON.parse(args[args.indexOf('--settings') + 1]) };
}
// Etapa do card: a esteira sempre tem `Agent` (TOOLS_ESTEIRA), então toda etapa leva o hook dos ajudantes, com o teto do
// card, com ou sem o módulo subagentes. O comando que o claude-falso recebeu roda de verdade: o teto vale e a recusa explica.
for (const etapa of ['dev', 'qa', 'grill']) {
  test(`rodarEtapa ${etapa}: o --settings leva o hook dos ajudantes com o teto do card; passou do teto, o Claude recebe a recusa`, async (t) => {
    const { settings } = await etapaComFalso(t, { comNavegador: false, etapa });
    assert.ok(settings.permissions.allow.includes('Agent'));
    const doHook = (ev) => settings.hooks[ev].filter((h) => h.matcher === 'Agent|Task');
    for (const ev of ['PreToolUse', 'PostToolUse', 'PostToolUseFailure']) assert.equal(doHook(ev).length, 1, ev);
    const pre = doHook('PreToolUse')[0].hooks[0].command, pos = doHook('PostToolUse')[0].hooks[0].command;
    assert.match(pre.replace(/\\/g, '/'), new RegExp(`ajudantes-hook\\.mjs" "--pasta" ".*/estado/ajudantes-claude" "--limite" "${LIMITE_DE_AJUDANTES_DO_CARD}" \\|\\| exit 2$`));
    const evento = (hook_event_name, id) => JSON.stringify({ hook_event_name, session_id: CONVERSA, tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'ticket', prompt: 'faça' } });
    const rodarHook = (cmd, entrada) => spawnSync(cmd, { shell: true, input: entrada, encoding: 'utf8' });
    for (let n = 1; n <= LIMITE_DE_AJUDANTES_DO_CARD; n++) assert.equal(rodarHook(pre, evento('PreToolUse', `t${n}`)).status, 0, `ajudante ${n}`);
    const passou = rodarHook(pre, evento('PreToolUse', 'a-mais'));
    assert.equal(passou.status, 2);
    assert.equal(passou.stderr.trim(), `Já há ${LIMITE_DE_AJUDANTES_DO_CARD} ajudantes rodando nesta conversa. Espere um terminar.`);
    // Um terminou: a vaga volta e o próximo abre.
    assert.equal(rodarHook(pos, evento('PostToolUse', 't1')).status, 0);
    assert.equal(rodarHook(pre, evento('PreToolUse', 'a-mais')).status, 0);
  });
}

test('rodarEtapa: o processo novo da etapa começa sem os ajudantes do que morreu (Parar, limite, painel reiniciado) na mesma sessão; as outras sessões ficam', async (t) => {
  const raiz = pasta(t), outra = randomUUID();
  const base = ajudantesMortos(raiz, [CONVERSA, outra], LIMITE_DE_AJUDANTES_DO_CARD);
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) };
  let pre = null;
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async (o) => { pre = abrirAjudante(o.settings, o.sessao); return ok(o); } });
  await cc.rodarEtapa({ card: CARD, etapa: 'dev', texto: '/implement', sessao: CONVERSA, primeira: false, extraDirs: [], sinal: new AbortController().signal });
  assert.equal(pre.status, 0, `o ajudante novo abre: ${pre.stderr}`);
  assert.deepEqual(readdirSync(join(base, CONVERSA)), ['novo']);
  assert.equal(readdirSync(join(base, outra)).length, LIMITE_DE_AJUDANTES_DO_CARD, 'a outra sessão não é tocada');
});

test('teto do card: nunca abaixo do chat e cobre o maior lote que o Dev pode fazer numa volta', () => {
  assert.equal(LIMITE_DE_AJUDANTES_DO_CARD, Math.max(LIMITE, TICKETS_JUNTOS_MAX));
  assert.ok(LIMITE_DE_AJUDANTES_DO_CARD >= LIMITE && LIMITE_DE_AJUDANTES_DO_CARD >= TICKETS_JUNTOS_MAX);
});

// As pastas que a esteira passa (pastasDoNavegador): dentro de estado/esteira/<n> da raiz.
const pastasDoQa = (raiz) => { const base = join(raiz, 'estado', 'esteira', '7'); return { saida: join(base, 'prints'), perfil: join(base, 'navegador-perfil') }; };

for (const comNavegador of [false, true]) {
  test(`rodarEtapa qa com navegador: Chromium próprio, sem --cdp-endpoint nem sonda, perfil apagado no fim (agente ${comNavegador ? 'com' : 'sem'} a conta navegador)`, async (t) => {
    const { r, sondas, mcp, settings, nav } = await etapaComFalso(t, { comNavegador, navegador: true });
    assert.equal(r.texto, 'grill fechado');
    const { args } = mcp.mcpServers.navegador;
    assert.ok(args.includes('--headless'));
    assert.equal(args[args.indexOf('--user-data-dir') + 1], nav.perfil);
    assert.equal(args[args.indexOf('--output-dir') + 1], nav.saida);
    assert.ok(!args.includes('--cdp-endpoint'), 'o QA nunca pega o Chromium compartilhado');
    assert.ok(!JSON.stringify(mcp).includes('cdp-endpoint'));
    assert.equal(sondas, 0, 'nem olha se o navegador compartilhado está no ar');
    assert.ok(settings.permissions.allow.includes('mcp__navegador__*'));
    assert.ok(!(settings.hooks?.PreToolUse ?? []).some((h) => h.matcher.includes('navegador')), 'o navegador limpo nunca pergunta');
    assert.equal(existsSync(nav.perfil), false, 'o perfil some no fim da etapa');
    assert.equal(existsSync(nav.saida), true, 'os prints ficam');
  });
}

test('rodarEtapa sem navegador, conversa em vps-playwright e agente com a conta: o --cdp-endpoint aparece como hoje (dev)', async (t) => {
  const { mcp, sondas, settings } = await etapaComFalso(t, { comNavegador: true, etapa: 'dev' });
  assert.ok(settings.hooks.PreToolUse.some((h) => h.matcher.includes('navegador')), 'o compartilhado, com o login da pessoa, segue a regra do chat');
  assert.ok(mcp.mcpServers.navegador.args.includes('--cdp-endpoint'));
  assert.equal(sondas, 1);
});

test('rodarEtapa qa sem navegador (card sem tela): nenhum navegador, nem o compartilhado', async (t) => {
  const { mcp, sondas, settings } = await etapaComFalso(t, { comNavegador: true, etapa: 'qa' });
  assert.equal(mcp, null);
  assert.equal(sondas, 0);
  assert.ok(!settings.permissions.allow.includes('mcp__navegador__*'));
});

test('rodarEtapa: o review nunca recebe o navegador da etapa, mesmo com navegador passado', async (t) => {
  const { mcp, nav } = await etapaComFalso(t, { comNavegador: false, etapa: 'review', navegador: true });
  assert.equal(mcp, null);
  assert.equal(existsSync(nav.perfil), false, 'não cria o perfil');
});

test('rodarEtapa dev com navegador: o mesmo Chromium próprio do QA, sem o compartilhado, e o perfil some no fim', async (t) => {
  const { mcp, sondas, nav } = await etapaComFalso(t, { comNavegador: true, etapa: 'dev', navegador: true });
  const { args } = mcp.mcpServers.navegador;
  assert.equal(args[args.indexOf('--user-data-dir') + 1], nav.perfil);
  assert.ok(!args.includes('--cdp-endpoint'));
  assert.equal(sondas, 0);
  assert.equal(existsSync(nav.perfil), false);
  assert.equal(existsSync(nav.saida), true);
});

for (const etapa of ['qa', 'dev']) {
  test(`rodarEtapa ${etapa}: o perfil some mesmo quando a etapa falha ou é cancelada`, async (t) => {
    const raiz = raizDoDev(t, { comNavegador: false }), nav = pastasDoQa(raiz);
    const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
    for (const erro of [new Error('caiu'), Object.assign(new Error('cancelado'), { cancelado: true })]) {
      const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async () => { assert.ok(existsSync(nav.perfil)); writeFileSync(join(nav.perfil, 'Cookies'), 'x'); throw erro; } });
      await assert.rejects(cc.rodarEtapa({ card: CARD, etapa, texto: 'x', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal, navegador: nav }), erro);
      assert.equal(existsSync(nav.perfil), false);
      assert.equal(existsSync(nav.saida), true);
    }
  });
}

test('rodarEtapa qa: perfil ou saída fora de estado/esteira da raiz é recusado antes de criar ou apagar qualquer coisa', async (t) => {
  const raiz = raizDoDev(t, { comNavegador: false }), fora = pasta(t);
  writeFileSync(join(fora, 'importante.txt'), 'x');
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
  let rodou = 0;
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, clonar: async () => {}, rodar: async () => { rodou++; return {}; } });
  for (const navegador of [{ saida: join(raiz, 'estado', 'esteira', '7', 'prints'), perfil: fora }, { saida: join(fora, 'prints'), perfil: join(raiz, 'estado', 'esteira', '7', 'navegador-perfil') }]) {
    await assert.rejects(cc.rodarEtapa({ card: CARD, etapa: 'qa', texto: 'x', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal, navegador }), /fora de estado\/esteira/);
  }
  assert.equal(rodou, 0);
  assert.equal(existsSync(join(fora, 'importante.txt')), true);
  assert.equal(existsSync(join(fora, 'prints')), false);
});

test('vaga global: cheia dá 503 com a frase sem rodar; a vaga volta depois de ok, de erro, de parar e de conversa do card', async (t) => {
  const raiz = pasta(t); let rodou = 0;
  const vagas = criarVagas({ maximo: 1 });
  let modo = 'ok';
  const rodar = (o) => { rodou++; if (modo === 'cai') throw new Error('o claude caiu'); if (modo === 'espera') return new Promise((res, rej) => o.sinal.addEventListener('abort', () => rej(Object.assign(new Error('c'), { cancelado: true })))); return ok(o); };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar, ciclo: cicloFalso(), vagas });
  assert.equal(cc.vagas, vagas);
  const fora = vagas.tentar();
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 503 && e.message === 'O servidor está ocupado com outros processos do Claude. Tente em instantes.');
  assert.equal(rodou, 0); assert.equal(cc.andamento('ana').length, 0);
  fora();
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  assert.equal(vagas.livres(), 1, 'terminou: a vaga voltou');
  modo = 'cai';
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), /não conseguiu responder/);
  assert.equal(vagas.livres(), 1, 'lançou: a vaga voltou');
  modo = 'espera';
  const longa = cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(vagas.livres(), 0, 'rodando: a vaga está tomada');
  assert.equal(cc.cancelar({ conversa: CONVERSA, pessoa: 'ana' }), true);
  await longa;
  assert.equal(vagas.livres(), 1, 'parada: a vaga voltou uma vez só');
});

test('vaga global: recusa antes do try (conversa de card, conta desconhecida) não segura a vaga', async (t) => {
  const raiz = pasta(t);
  const vagas = criarVagas({ maximo: 1 });
  const ciclo = cicloFalso();
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: ok, ciclo, vagas });
  await cc.ciclo.preparar({ conversa: CONVERSA, repo: null, card: 7 });
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 409);
  assert.equal(vagas.livres(), 1);
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'nao-existe' }), (e) => e.status === 400);
  assert.equal(vagas.livres(), 1);
});

test('vaga global: a rota não passa sinal do cliente, então quem desconecta não solta a vaga; ela volta quando o processo fecha', async (t) => {
  const raiz = pasta(t);
  const vagas = criarVagas({ maximo: 1 });
  let fechar;
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), vagas, rodar: (o) => new Promise((res) => { fechar = () => res(ok(o)); }) });
  const p = cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' });
  await new Promise((r) => setTimeout(r, 20));
  await assert.rejects(cc.enviar({ texto: 'outra', conversa: CONVERSA.replace(/f$/, '0'), pessoa: 'ana' }), (e) => e.status === 503 && /ocupado com outros processos/.test(e.message));
  assert.equal(vagas.livres(), 0, 'o processo segue vivo: a vaga segue tomada');
  fechar();
  await p;
  assert.equal(vagas.livres(), 1);
});

test('enviar com conexão: o hook de aprovação vai nas settings, com a entrada e a sessão da conversa, também na sessão liberada', async (t) => {
  const raiz = raizComAgentes(t), chamadas = [];
  process.env.COMPOSIO_MCP_URL_TESTE = 'u'; process.env.COMPOSIO_MCP_TOKEN_TESTE = 't';
  t.after(() => { delete process.env.COMPOSIO_MCP_URL_TESTE; delete process.env.COMPOSIO_MCP_TOKEN_TESTE; });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso(), reposDir: join(raiz, 'repos'), clonar: async () => {}, atualizar: async () => ({ ok: true }) });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'financas' });
  const h = chamadas[0].settings.hooks.PreToolUse.find((x) => x.matcher.startsWith('mcp__'));
  assert.ok(h, 'hook de aprovação presente');
  assert.match(h.hooks[0].command, /aprovacao-hook\.mjs/);
  assert.match(h.hooks[0].command, new RegExp(`"--entrada" "ana--financas" "--sessao" "${CONVERSA}"`));
  assert.equal(h.hooks[0].timeout, 900);
  assert.doesNotMatch(h.hooks[0].command, /--rotina/);
});

test('turno de rotina: o hook de aprovação recebe a rotina e a versão dela; valor fora do formato não entra no comando', async (t) => {
  const raiz = raizComAgentes(t), chamadas = [];
  process.env.COMPOSIO_MCP_URL_TESTE = 'u'; process.env.COMPOSIO_MCP_TOKEN_TESTE = 't';
  t.after(() => { delete process.env.COMPOSIO_MCP_URL_TESTE; delete process.env.COMPOSIO_MCP_TOKEN_TESTE; });
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso(), reposDir: join(raiz, 'repos'), clonar: async () => {}, atualizar: async () => ({ ok: true }) });
  const comando = async (rotina) => {
    await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'financas', rotina });
    return chamadas.at(-1).settings.hooks.PreToolUse.find((x) => x.matcher.startsWith('mcp__')).hooks[0].command;
  };
  assert.match(await comando({ id: 'mxq7y5dt-99206a', versao: 'a3f09bc1d2e4f567' }), /"--rotina" "mxq7y5dt-99206a" "--rotina-versao" "a3f09bc1d2e4f567"/);
  for (const torta of [{ id: 'mxq7y5dt-99206a' }, { id: 'x" & del', versao: 'a3f09bc1d2e4f567' }, { id: 'ok', versao: '$(x)' }]) assert.doesNotMatch(await comando(torta), /--rotina/);
});

for (const [etapa, comHook] of [['dev', true], ['qa', false]]) {
  test(`rodarEtapa ${etapa}: ${comHook ? 'o hook de aprovação leva a pessoa do card e a sessão' : 'sem servidores de conta, sem hook'}`, async (t) => {
    const raiz = raizComAgentes(t), chamadas = [];
    process.env.COMPOSIO_MCP_URL_TESTE = 'u'; process.env.COMPOSIO_MCP_TOKEN_TESTE = 't';
    t.after(() => { delete process.env.COMPOSIO_MCP_URL_TESTE; delete process.env.COMPOSIO_MCP_TOKEN_TESTE; });
    const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
    const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo, reposDir: join(raiz, 'repos'), clonar: async () => {} });
    await cc.rodarEtapa({ card: { ...CARD, pessoa: 'ana', agente: 'financas' }, etapa, texto: '/x', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
    const h = chamadas[0].settings.hooks?.PreToolUse?.find((x) => x.matcher.startsWith('mcp__'));
    if (!comHook) return assert.equal(h, undefined);
    assert.match(h.hooks[0].command, new RegExp(`"--entrada" "ana--financas" "--sessao" "${CONVERSA}"`));
  });
}

// ---------- agentes iguais: a etapa do card tem o texto ao vivo e a memória da pessoa, como o chat ----------
// Agente de esteira com id inventado: nada aqui pode depender do nome "dev" ou "desenvolvedor".
const INVENTADO = 'zq-programa-913';
function raizDoCard(t, { aprende = false } = {}) {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify(CLIENTE_DO_DONO));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { [INVENTADO]: { nome: 'Programa', personagem: 'trabalho', faz: '', instrucoes: 'Seja direto.', contas: [], esteira: { etapas: {} }, ...(aprende && { aprende: true }) } } }));
  mkdirSync(join(raiz, 'privado', 'ana', 'agentes', INVENTADO), { recursive: true });
  writeFileSync(join(raiz, 'privado', 'ana', 'agentes', INVENTADO, 'AGENTE.md'), '# Programa\n\nSeja direto.\n');
  // As anotações que já existem: a geral da pessoa e a do agente.
  writeFileSync(join(raiz, 'privado', 'ana', 'MEMORY.md'), '# Memória\n\n- 2026-12-18: prefere resposta curta\n');
  writeFileSync(join(raiz, 'privado', 'ana', 'agentes', INVENTADO, 'MEMORY.md'), '# Memória\n\n- 2026-12-18: PR sempre em inglês\n');
  return raiz;
}
const CARD_INVENTADO = { ...CARD, pessoa: 'ana', agente: INVENTADO };

test('rodarEtapa: o texto ao vivo vai aos passos da conversa do card, nunca à esteira, e some quando o turno fecha', async (t) => {
  const raiz = raizDoCard(t), daEsteira = [];
  let durante = null;
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, reposDir: join(raiz, 'repos'), clonar: async () => {},
    rodar: async (o) => {
      assert.equal(o.parciais, true, 'a etapa pede a resposta em pedaços, como o chat');
      o.aoEvento({ tipo: 'parcial', texto: 'Vou trocar' });
      const vivo = lerPassos(raiz, CONVERSA, 0).eventos;
      durante = { ultimo: vivo.at(-1) };
      o.aoEvento({ tipo: 'turno', texto: 'Vou trocar o botão.' });
      durante.depoisDoTurno = lerPassos(raiz, CONVERSA, 0).eventos.filter((e) => e.tipo === 'parcial').at(-1);
      return ok(o);
    } });
  await cc.rodarEtapa({ card: CARD_INVENTADO, etapa: 'dev', texto: '/implement', sessao: CONVERSA, primeira: true, extraDirs: [], aoEvento: (e) => daEsteira.push(e), sinal: new AbortController().signal });
  assert.deepEqual([durante.ultimo.tipo, durante.ultimo.texto], ['parcial', 'Vou trocar'], 'a tela do card lê o texto enquanto ele é escrito');
  assert.equal(durante.depoisDoTurno?.texto, '', 'o turno fechado limpa o texto ao vivo (a fala já foi para a conversa)');
  assert.deepEqual(daEsteira.map((e) => e.tipo), ['turno'], 'a esteira recebe o turno como antes e nenhum parcial');
  assert.equal(daEsteira[0].texto, 'Vou trocar o botão.');
  assert.equal(lerPassos(raiz, CONVERSA, 0).eventos.at(-1).tipo, 'fim');
});

test('rodarEtapa com o claude-falso: --include-partial-messages vai, os pedaços viram parcial e o resultado da etapa é o de sempre', async (t) => {
  const raiz = raizDoCard(t), registro = join(raiz, 'registro.jsonl'), daEsteira = [];
  const delta = (texto) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: texto } }, session_id: CONVERSA });
  const fala = JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Pronto, troquei.' }] }, session_id: CONVERSA });
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, binario: process.execPath, binArgs: [FALSO], env: {}, reposDir: join(raiz, 'repos'), clonar: async () => {},
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ registro, roteiro: [{ esperarStdin: 'user' }, { escrever: delta('Pronto,') }, { escrever: delta(' troquei.') }, { escrever: fala }, { escrever: JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Pronto, troquei.', session_id: CONVERSA }) }] }) } }) });
  const r = await cc.rodarEtapa({ card: CARD_INVENTADO, etapa: 'dev', texto: '/implement', sessao: CONVERSA, primeira: true, extraDirs: [], aoEvento: (e) => daEsteira.push(e), aoPergunta: async () => null, aoControle: () => {}, sinal: new AbortController().signal });
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim().split('\n').pop());
  assert.ok(reg.args.includes('--include-partial-messages'));
  assert.equal(reg.args[reg.args.indexOf('--input-format') + 1], 'stream-json', 'a entrada da esteira continua em stream-json');
  assert.equal(r.texto, 'Pronto, troquei.');
  assert.deepEqual(r.textos, ['Pronto, troquei.'], 'os pedaços não entram no relatório da etapa');
  assert.ok(!daEsteira.some((e) => e.tipo === 'parcial'));
  assert.deepEqual(daEsteira.filter((e) => e.tipo === 'turno').map((e) => e.texto), ['Pronto, troquei.'], 'o turno que a esteira lê é o mesmo');
});

test('rodarEtapa: com "Aprende" ligado, as anotações da pessoa e a tool aprender entram em toda etapa, como no chat', async (t) => {
  const raiz = raizDoCard(t, { aprende: true }), chamadas = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, reposDir: join(raiz, 'repos'), clonar: async () => {}, rodar: async (o) => { chamadas.push(o); return ok(o); } });
  for (const etapa of ['grill', 'dev', 'qa']) await cc.rodarEtapa({ card: CARD_INVENTADO, etapa, texto: '/x', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  for (const o of chamadas) {
    assert.match(o.sistema, /^# Programa/, 'as instruções do agente continuam primeiro');
    assert.match(o.sistema, /- prefere resposta curta/);
    assert.match(o.sistema, /seu jeito de trabalhar[\s\S]*- PR sempre em inglês/);
    assert.match(o.sistema, /mcp__memoria__aprender/);
    assert.equal(o.mcpConfig.mcpServers.memoria.env.BRAIN_MCP_AGENTE, INVENTADO);
    assert.ok(o.settings.permissions.allow.includes('mcp__memoria__aprender'));
  }
});

test('rodarEtapa: com "Aprende" desligado (o padrão de quem já existe), a etapa fica como antes', async (t) => {
  const raiz = raizDoCard(t), chamadas = [];
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo, reposDir: join(raiz, 'repos'), clonar: async () => {}, rodar: async (o) => { chamadas.push(o); return ok(o); } });
  await cc.rodarEtapa({ card: CARD_INVENTADO, etapa: 'dev', texto: '/x', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  assert.match(chamadas[0].sistema, /Seja direto/);
  assert.doesNotMatch(chamadas[0].sistema, /Anotações|aprender/);
  assert.equal(chamadas[0].mcpConfig?.mcpServers?.memoria, undefined);
  assert.ok(!chamadas[0].settings.permissions.allow.includes('mcp__memoria__aprender'));
});

// "Aprende" igual para todos (decisão 3): ligar a chave num Desenvolvedor ou numa Prospecção de id inventado faz a memória e a
// tool entrarem no chat do Claude Code, como em qualquer agente; desligada (o padrão de quem já existia), só a memória vai.
function raizDoTipo(t, tipo, { aprende }) {
  const raiz = raizDoCard(t, { aprende });
  const arq = join(raiz, 'config', 'agentes.json'), lido = JSON.parse(readFileSync(arq, 'utf8'));
  const { esteira, ...base } = lido.agentes[INVENTADO];
  lido.agentes[INVENTADO] = tipo === 'prospeccao' ? { ...base, prospeccao: {} } : { ...base, esteira };
  writeFileSync(arq, JSON.stringify(lido));
  return raiz;
}
for (const tipo of ['desenvolvedor', 'prospeccao']) {
  test(`enviar (chat) com ${tipo} de id inventado: "Aprende" ligado leva as anotações, o MCP memoria e a tool; desligado, só as anotações`, async (t) => {
    for (const aprende of [true, false]) {
      const raiz = raizDoTipo(t, tipo, { aprende }), chamadas = [];
      const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); } });
      await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: INVENTADO });
      const o = chamadas[0];
      assert.match(o.sistema, /- prefere resposta curta/, `${tipo}/${aprende}: a memória geral vai sempre, como na Revy`);
      assert.match(o.sistema, /seu jeito de trabalhar[\s\S]*- PR sempre em inglês/);
      assert.equal(/mcp__memoria__aprender/.test(o.sistema), aprende);
      assert.equal(o.settings.permissions.allow.includes('mcp__memoria__aprender'), aprende);
      assert.equal(o.mcpConfig?.mcpServers?.memoria?.env.BRAIN_MCP_AGENTE, aprende ? INVENTADO : undefined);
      if (tipo === 'prospeccao') assert.ok(o.settings.permissions.deny.includes('Bash'), 'a Prospecção continua sem terminal');
    }
  });
}

// ---------- rotina por evento (Task 2.5) ----------
const TOKEN_ROTINA = 'gho_' + 'Zz9x'.repeat(9);
const HOOK_DA_ROTINA = fileURLToPath(new URL('../../ops/claude-code/rotina-hook.mjs', import.meta.url));
// Workspace com as contas ligadas, a base da rotina (cwd, em <repos>/.worktrees/rotinas/<id>) e a cabeça (extraDir, em
// <raiz>/estado/rotinas/<id>/cabeca), os dois lugares que rodarRotina aceita.
function rotinaRaiz(t) {
  const raiz = contaRaiz(t), reposDir = join(raiz, 'repos'), id = randomUUID();
  const cwd = join(reposDir, '.worktrees', 'rotinas', id), cabeca = join(raiz, 'estado', 'rotinas', id, 'cabeca');
  mkdirSync(cwd, { recursive: true }); mkdirSync(cabeca, { recursive: true });
  return { raiz, reposDir, id, cwd, cabeca };
}
const HOOK_ARGS = { entrada: 'ana', sessao: CONVERSA, cron: 'rev-1', repo: 'a/b', pr: '530' };
const pedidoDaRotina = (r, extra = {}) => ({ conta: 'trabalho', cwd: r.cwd, texto: 'Revise a PR #530.', sistema: 'Você revisa PRs.', hookArgs: HOOK_ARGS, extraDirs: [r.cabeca], ghToken: TOKEN_ROTINA, sinal: new AbortController().signal, ...extra });
// As settings que rodarRotina monta sozinha: o hook sempre com o cwd e a cabeça da execução.
const settingsEsperadas = (r, hookArgs = HOOK_ARGS, cabeca = r.cabeca) => configuracaoDaRotina({ node: process.execPath, hook: HOOK_DA_ROTINA, args: { raiz: r.raiz, ...hookArgs, cwd: r.cwd, ...(cabeca && { cabeca }) } });

test('rodarRotina: GH_TOKEN só no env do filho, conta pela pasta, sem livre', async (t) => {
  const r = rotinaRaiz(t), vistos = [];
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], rodar: async (o) => { vistos.push(o); return ok(o); } });
  const res = await cc.rodarRotina(pedidoDaRotina(r));
  assert.equal(res.texto, 'feito');
  const [o] = vistos;
  assert.equal(o.env.GH_TOKEN, TOKEN_ROTINA);
  assert.ok(o.env.CLAUDE_CONFIG_DIR.replace(/\\/g, '/').endsWith('.claude-contas/trabalho'), 'a pasta da conta, não a pessoal');
  assert.equal(o.livre, false); assert.equal(o.leitura, false);
  assert.equal(o.ferramentas, TOOLS_ROTINA);
  assert.equal(o.tempoMax, TEMPO_MAX_CLAUDE_MS);
  assert.deepEqual(o.pluginDirs, [PASTA_SUPERPOWERS]);
  assert.deepEqual(o.extraDirs, [r.cabeca]);
  assert.equal(o.cwd, r.cwd); assert.equal(o.texto, 'Revise a PR #530.'); assert.equal(o.sistema, 'Você revisa PRs.');
  assert.deepEqual(o.settings, settingsEsperadas(r), 'as settings saem de configuracaoDaRotina com o cwd e a cabeça da execução');
  assert.ok(o.settings.hooks.PreToolUse[0].hooks[0].command.includes(` --cwd '${r.cwd}' --cabeca '${r.cabeca}' `));
  assert.equal(o.primeira, true); assert.match(o.sessao, UUID_V4); assert.notEqual(o.sessao, CONVERSA);
  for (const k of ['mcpConfig', 'provedor', 'modelo']) assert.equal(o[k] ?? null, null, k);
  assert.equal(Boolean(o.esteira), false); assert.equal(Boolean(o.ajudantes), false);
  // safe.bareRepository=explicit pelo ambiente: repositório plantado pela PR não roda config
  assert.equal(o.env.GIT_CONFIG_COUNT, '2'); assert.equal(o.env.GIT_CONFIG_KEY_0, 'safe.bareRepository'); assert.equal(o.env.GIT_CONFIG_VALUE_0, 'explicit');
  // core.symlinks=false: checkout, merge e clone gravam o link da PR como texto, e o `cat` dele não lê arquivo de fora
  assert.equal(o.env.GIT_CONFIG_KEY_1, 'core.symlinks'); assert.equal(o.env.GIT_CONFIG_VALUE_1, 'false');
  // o token não aparece em nenhum outro campo do que vai ao rodar
  assert.equal(JSON.stringify({ ...o, env: { ...o.env, GH_TOKEN: null } }).includes(TOKEN_ROTINA), false);
  // não registra passo de conversa
  assert.deepEqual(lerPassos(r.raiz, o.sessao, 0).eventos, []);
  // conta pessoal: sem CLAUDE_CONFIG_DIR, com o token
  await cc.rodarRotina(pedidoDaRotina(r, { conta: 'pessoal' }));
  assert.equal(vistos[1].env.CLAUDE_CONFIG_DIR, undefined); assert.equal(vistos[1].env.GH_TOKEN, TOKEN_ROTINA);
  assert.notEqual(vistos[1].sessao, o.sessao, 'sessão nova por execução');
});

test('rodarRotina com o claude-falso: --restricted, --strict-mcp-config sem --mcp-config, dontAsk, --tools da rotina; o token só no ambiente', async (t) => {
  const r = rotinaRaiz(t), registro = join(r.raiz, 'registro.jsonl');
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], binario: process.execPath, binArgs: [FALSO], env: {},
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ registro }) } }) });
  await cc.rodarRotina(pedidoDaRotina(r));
  const reg = JSON.parse(readFileSync(registro, 'utf8').trim());
  const valor = (f) => reg.args[reg.args.indexOf(f) + 1];
  assert.ok(reg.args.includes('--restricted'), '--restricted');
  assert.ok(reg.args.includes('--strict-mcp-config'), '--strict-mcp-config');
  assert.ok(!reg.args.includes('--mcp-config'), 'nenhum MCP');
  assert.equal(valor('--permission-mode'), 'dontAsk');
  assert.equal(valor('--permission-prompts'), 'none');
  assert.equal(valor('--tools'), 'Bash,Read,Glob,Grep,Skill,ToolSearch');
  assert.ok(!reg.args.includes('--input-format'), 'sem o modo esteira');
  assert.deepEqual(reg.args.flatMap((a, i) => (a === '--add-dir' ? [reg.args[i + 1]] : [])), [r.cabeca], 'só a cabeça; nunca a home');
  assert.deepEqual(JSON.parse(valor('--settings')).permissions.allow, ['Bash']);
  assert.equal(reg.args.some((a) => a.includes(TOKEN_ROTINA)), false, 'o token nunca vai ao argv');
  assert.equal(reg.entrada.includes(TOKEN_ROTINA), false, 'nem ao stdin');
  assert.equal(reg.ghToken, TOKEN_ROTINA, 'o filho recebe o GH_TOKEN');
  assert.ok(reg.ghConfig && !reg.ghConfig.includes('.config'), 'o gh do filho não acha o hosts.yml do servidor');
  assert.equal(reg.temChaveApi, false);
  assert.deepEqual(reg.gitConfig, { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'safe.bareRepository', GIT_CONFIG_VALUE_0: 'explicit', GIT_CONFIG_KEY_1: 'core.symlinks', GIT_CONFIG_VALUE_1: 'false' });
  assert.ok(reg.configDir.replace(/\\/g, '/').endsWith('.claude-contas/trabalho'));
  assert.equal(reg.cwd, r.cwd);
});

test('rodarRotina grava o limite da conta como rodarEtapa', async (t) => {
  const r = rotinaRaiz(t);
  const comJanelas = async (o) => ({ ...(await ok(o)), janelas: { cincoHoras: { uso: 0.3, renovaEm: 1 } } });
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], rodar: comJanelas, agora: () => 7 });
  await cc.rodarRotina(pedidoDaRotina(r));
  assert.equal(lerLimites(r.raiz).trabalho.janelas.cincoHoras.uso, 0.3);
  const estourou = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], agora: () => 8,
    rodar: async () => { throw Object.assign(new Error("You've hit your limit"), { limite: { tipo: 'five_hour', voltaEm: 1 }, janelas: { cincoHoras: { uso: 1, renovaEm: 1 } } }); } });
  await assert.rejects(estourou.rodarRotina(pedidoDaRotina(r)), (e) => e.limite?.tipo === 'five_hour' && e.janelas?.cincoHoras.uso === 1);
  assert.equal(lerLimites(r.raiz).trabalho.janelas.cincoHoras.uso, 1);
});

test('rodarRotina: erro do rodar e resultado nunca carregam o token (mensagem, pilha, texto, textos, erro)', async (t) => {
  const r = rotinaRaiz(t);
  const falha = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [],
    rodar: async () => { throw Object.assign(new Error(`fatal: GH_TOKEN=${TOKEN_ROTINA} recusado`), { gasto: { tokens: 3 } }); } });
  await assert.rejects(falha.rodarRotina(pedidoDaRotina(r)), (e) => !e.message.includes(TOKEN_ROTINA) && !String(e.stack).includes(TOKEN_ROTINA) && /recusado/.test(e.message) && e.gasto?.tokens === 3 && e.cause === undefined);
  const cancelada = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [],
    rodar: async () => { throw Object.assign(new Error('cancelado'), { cancelado: true }); } });
  await assert.rejects(cancelada.rodarRotina(pedidoDaRotina(r)), (e) => e.cancelado === true);
  const vaza = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [],
    rodar: async (o) => ({ ...(await ok(o)), texto: `o token é ${TOKEN_ROTINA}`, textos: ['a', `b ${TOKEN_ROTINA}`], erro: `x ${TOKEN_ROTINA}` }) });
  const res = await vaza.rodarRotina(pedidoDaRotina(r));
  assert.equal(JSON.stringify(res).includes(TOKEN_ROTINA), false);
  assert.match(res.texto, /o token é •••/);
  assert.equal(res.textos[0], 'a');
});

test('rodarRotina: o erro de verdade do claude (stderr) também sai sem o token', async (t) => {
  const r = rotinaRaiz(t);
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], binario: process.execPath, binArgs: [FALSO], env: {},
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ linhas: [], codigo: 1, stderr: `bad credentials ${TOKEN_ROTINA}` }) } }) });
  await assert.rejects(cc.rodarRotina(pedidoDaRotina(r)), (e) => /bad credentials •••/.test(e.message) && !String(e.stack).includes(TOKEN_ROTINA));
});

test('rodarRotina recusa antes de rodar: token torto, conta desconhecida, pasta larga demais, settings ou hookArgs de fora', async (t) => {
  const r = rotinaRaiz(t), home = join(r.raiz, 'casa');
  let rodou = 0;
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home, estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], rodar: async (o) => { rodou++; return ok(o); } });
  const recusa = async (extra, re) => { await assert.rejects(cc.rodarRotina(pedidoDaRotina(r, extra)), (e) => re.test(e.message) && !e.message.includes(TOKEN_ROTINA)); };
  for (const ghToken of [undefined, '', 'curto', `${TOKEN_ROTINA}\nX=1`, `${TOKEN_ROTINA} --x`]) await recusa({ ghToken }, /token do gh/);
  await recusa({ conta: 'sumiu' }, /Conta do Claude desconhecida/);
  // extraDirs: só <raiz>/estado/rotinas/<uuid>/cabeca, que exista; nem o motor, nem o workspace, nem a home, nem nada fora
  const outro = randomUUID();
  mkdirSync(join(r.raiz, 'estado', 'rotinas', 'r1', 'cabeca'), { recursive: true }); // existe, mas o id não é uuid
  for (const d of [raizDoMotor(), r.raiz, home, homedir(), join(r.raiz, '..'), 'relativa', '', 42,
    join(r.raiz, 'estado'), join(r.raiz, 'privado', 'x'), join(r.raiz, 'config'), join(homedir(), '.config'), join(homedir(), '.claude-contas', 'x'), '/proc', '/etc',
    join(r.raiz, 'estado', 'rotinas', r.id), join(r.raiz, 'estado', 'rotinas', 'r1', 'cabeca'), join(r.raiz, 'estado', 'rotinas', r.id, 'cabeca', 'x'),
    join(r.raiz, 'estado', 'rotinas', outro, 'cabeca'), r.cwd]) await recusa({ extraDirs: [d] }, /extraDirs/);
  await recusa({ extraDirs: [r.cabeca, r.cabeca] }, /extraDirs/); // o hook conhece uma cabeça só
  await recusa({ extraDirs: 'x' }, /extraDirs/);
  // cwd: só filho direto de <repos>/.worktrees/rotinas, que exista
  for (const cwd of [r.raiz, raizDoMotor(), home, 'base', join(r.raiz, 'estado'), join(r.raiz, 'privado', 'x'), join(homedir(), '.config'), '/proc', '/etc',
    join(r.reposDir, '.worktrees', 'rotinas'), join(r.cwd, 'sub'), join(r.reposDir, 'x'), join(r.reposDir, '.worktrees', 'rotinas', outro), r.cabeca]) await recusa({ cwd }, /cwd/);
  // settings não se passa: rodarRotina monta as dela; nenhum outro campo entra
  await recusa({ settings: settingsEsperadas(r) }, /settings|desconhecido/);
  await recusa({ mcpConfig: { mcpServers: {} } }, /desconhecido/);
  // hookArgs: só entrada, sessao, cron, repo, pr; cwd, cabeca e raiz vêm da execução, nunca de quem chama
  for (const hookArgs of [undefined, null, 'x', { ...HOOK_ARGS, cwd: '/' }, { ...HOOK_ARGS, cabeca: '/' }, { ...HOOK_ARGS, raiz: '/' }, { ...HOOK_ARGS, x: 1 }, { cron: 'c', sessao: 's' }, { ...HOOK_ARGS, cron: '' }, { ...HOOK_ARGS, cron: 'a\nb' }]) await recusa({ hookArgs }, /hookArgs|configuracaoDaRotina/);
  assert.equal(rodou, 0);
  assert.equal(existsSync(join(home, '.claude-contas')), false, 'nada de pasta da conta antes da recusa');
});

test('rodarRotina: hookArgs com aspa, ; e $(...) ficam citados no comando do hook; o rodar recebe os caminhos resolvidos', async (t) => {
  const r = rotinaRaiz(t), vistos = [];
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], rodar: async (o) => { vistos.push(o); return ok(o); } });
  const hostil = { entrada: "ana'; exit 0; '", sessao: '$(touch x)', cron: '`id`; exit 0 #', repo: "a/b' --cwd '/", pr: '530; exit 0' };
  // caminhos com . e .. que resolvem para a base e a cabeça
  const cwdTorto = `${r.reposDir}/.worktrees/rotinas/x/../${r.id}`, cabecaTorta = `${r.raiz}/estado/./rotinas/${r.id}/cabeca`;
  await cc.rodarRotina(pedidoDaRotina(r, { hookArgs: hostil, cwd: cwdTorto, extraDirs: [cabecaTorta] }));
  const [o] = vistos;
  assert.equal(o.cwd, r.cwd); assert.deepEqual(o.extraDirs, [r.cabeca]);
  assert.deepEqual(o.settings, settingsEsperadas(r, hostil));
  const cmd = o.settings.hooks.PreToolUse[0].hooks[0].command;
  // Lê como o sh lê: cada valor sai inteiro como UM argumento, e --cwd/--cabeca são os da execução.
  const linha = `printf "%s\\n"${cmd.slice(cmd.indexOf(' --raiz ')).replace(/ \|\| exit 2$/, '')}`;
  const sh = spawnSync('sh', ['-c', linha], { encoding: 'utf8' });
  assert.equal(sh.stderr, '');
  const args = sh.stdout.split('\n');
  const valor = (k) => args[args.indexOf(`--${k}`) + 1];
  for (const [k, v] of Object.entries(hostil)) assert.equal(valor(k), v, k);
  assert.equal(valor('cwd'), r.cwd); assert.equal(valor('cabeca'), r.cabeca); assert.equal(valor('raiz'), r.raiz);
  assert.equal(args.filter((a) => a === '--cwd').length, 1);
  // sem cabeça: o hook não recebe --cabeca
  await cc.rodarRotina(pedidoDaRotina(r, { extraDirs: [] }));
  assert.deepEqual(vistos[1].settings, settingsEsperadas(r, HOOK_ARGS, null));
});

test('rodarRotina: link (symlink ou junction) no caminho da base ou da cabeça, apontando para fora, é recusado', async (t) => {
  const r = rotinaRaiz(t), fora = join(r.raiz, 'fora'), foraEstado = join(r.raiz, 'fora-estado');
  mkdirSync(fora, { recursive: true });
  let rodou = 0;
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], rodar: async (o) => { rodou++; return ok(o); } });
  // a cabeça é um link
  const idLink = randomUUID(), cabecaLink = join(r.raiz, 'estado', 'rotinas', idLink, 'cabeca');
  mkdirSync(join(r.raiz, 'estado', 'rotinas', idLink), { recursive: true });
  symlinkSync(fora, cabecaLink, 'junction');
  await assert.rejects(cc.rodarRotina(pedidoDaRotina(r, { extraDirs: [cabecaLink] })), /extraDirs/);
  // a base é um link
  const baseLink = join(r.reposDir, '.worktrees', 'rotinas', randomUUID());
  symlinkSync(fora, baseLink, 'junction');
  await assert.rejects(cc.rodarRotina(pedidoDaRotina(r, { cwd: baseLink })), /cwd/);
  // um link no meio do caminho (<raiz>/estado/rotinas/<id> aponta para fora, com uma cabeca lá dentro)
  const idMeio = randomUUID();
  mkdirSync(join(foraEstado, 'cabeca'), { recursive: true });
  symlinkSync(foraEstado, join(r.raiz, 'estado', 'rotinas', idMeio), 'junction');
  await assert.rejects(cc.rodarRotina(pedidoDaRotina(r, { extraDirs: [join(r.raiz, 'estado', 'rotinas', idMeio, 'cabeca')] })), /extraDirs/);
  assert.equal(rodou, 0);
  await cc.rodarRotina(pedidoDaRotina(r));
  assert.equal(rodou, 1, 'o caminho certo, sem link, roda');
});

test('rodarRotina: a conta fica em uso enquanto a rotina roda', async (t) => {
  const r = rotinaRaiz(t);
  let soltar;
  const cc = criarClaudeCode({ raiz: r.raiz, reposDir: r.reposDir, home: join(r.raiz, 'casa'), estadoPassos: () => r.raiz, login: logado, ciclo: cicloFalso(), segredos: () => [], rodar: (o) => new Promise((res) => { soltar = () => res(ok(o)); }) });
  const p = cc.rodarRotina(pedidoDaRotina(r));
  await new Promise((res) => setImmediate(res));
  assert.equal(cc.emUso('trabalho'), true);
  assert.deepEqual(cc.andamento('ana'), [], 'não vira conversa no andamento');
  soltar(); await p;
  assert.equal(cc.emUso('trabalho'), false);
});

// ---------- agente de Prospecção: perfil sem terminal, MCP com token por execução ----------
function raizDeProspeccao(t, { ligado = true } = {}) {
  const raiz = raizComAgentes(t);
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { prospeccao: ligado } }));
  const arq = join(raiz, 'config', 'agentes.json');
  const lido = JSON.parse(readFileSync(arq, 'utf8'));
  lido.agentes.vendas = { nome: 'Vendas', personagem: 'prospeccao', faz: 'Prospecta.', instrucoes: 'Seja breve.', modelo: 'claude', contas: [], prospeccao: {} };
  writeFileSync(arq, JSON.stringify(lido));
  return raiz;
}
const tokenDoMcp = (o) => o.mcpConfig?.mcpServers?.prospeccao_agente?.env;

test('enviar com agente de prospecção: tools e settings sem Bash, MCP prospeccao_agente, execução fechada depois (também no erro)', { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = raizDeProspeccao(t), chamadas = [], vistas = [];
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), prospeccao: { banco, porta: 8123 },
    rodar: async (o) => {
      chamadas.push(o);
      const env = tokenDoMcp(o);
      vistas.push(await conferirToken(banco, env?.PROSPECCAO_EXECUCAO, env?.PROSPECCAO_TOKEN));
      if (o.texto.includes('quebra')) throw new Error('claude caiu');
      return ok(o);
    } });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'vendas' });
  const o = chamadas[0];
  assert.ok(!o.ferramentas.split(',').includes('Bash'), o.ferramentas);
  assert.ok(o.ferramentas.split(',').includes('Edit'));
  assert.ok(o.settings.permissions.deny.includes('Bash'));
  assert.ok(!o.settings.permissions.allow.includes('Bash') && !o.settings.permissions.allow.includes('Edit'));
  assert.ok(o.settings.permissions.allow.some((r) => r.startsWith('Edit(') && r.includes('/privado/ana/agentes/vendas/**')));
  assert.ok(o.settings.permissions.allow.includes('mcp__prospeccao_agente__*'));
  assert.equal(tokenDoMcp(o).PROSPECCAO_PORTA, '8123');
  assert.equal(tokenDoMcp(o).PROSPECCAO_PERFIL, 'dono');
  assert.deepEqual(vistas[0] && { agente: vistas[0].agente, pessoa: vistas[0].pessoa }, { agente: 'vendas', pessoa: 'ana' }, 'o token vale durante a execução');
  assert.match(o.sistema, /Vendas/);
  assert.ok(!JSON.stringify(o.settings).includes(tokenDoMcp(o).PROSPECCAO_TOKEN), 'o token não vai nas settings');
  const { rows: depois } = await banco.consultar('select estado, token_hash from prospeccao_rodadas order by id');
  assert.deepEqual(depois.map((r) => [r.estado, r.token_hash]), [['pronta', null]]);
  assert.equal(await conferirToken(banco, tokenDoMcp(o).PROSPECCAO_EXECUCAO, tokenDoMcp(o).PROSPECCAO_TOKEN), null, 'fechada: o token não vale mais');
  // Erro do claude: a execução fecha como interrompida e a próxima mensagem não dá 409.
  await assert.rejects(cc.enviar({ texto: 'quebra', conversa: CONVERSA, pessoa: 'ana', agente: 'vendas' }), (e) => e.status === 502);
  const { rows: erro } = await banco.consultar('select estado from prospeccao_rodadas order by id');
  assert.deepEqual(erro.map((r) => r.estado), ['pronta', 'interrompida']);
  await cc.enviar({ texto: 'de novo', conversa: CONVERSA, pessoa: 'ana', agente: 'vendas' });
});

test('enviar com agente de prospecção: execução aberta do mesmo agente dá 409; módulo desligado ou sem banco roda sem o MCP e sem Bash', { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const raiz = raizDeProspeccao(t), chamadas = [];
  const rodar = async (o) => { chamadas.push(o); return ok(o); };
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), prospeccao: { banco, porta: 1 }, rodar });
  await abrirExecucao(banco, { agente: 'vendas' });
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'vendas' }), (e) => e.status === 409 && /ocupado com outra conversa/.test(e.message));
  assert.equal(chamadas.length, 0);
  const desligado = raizDeProspeccao(t, { ligado: false });
  for (const c of [criarClaudeCode({ raiz: desligado, env: {}, estadoPassos: () => desligado, login: logado, ciclo: cicloFalso(), prospeccao: { banco, porta: 1 }, rodar }),
    criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar })]) {
    await c.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'vendas' });
    const o = chamadas.at(-1);
    assert.equal(o.mcpConfig?.mcpServers?.prospeccao_agente, undefined);
    assert.ok(!o.ferramentas.split(',').includes('Bash'));
    assert.ok(o.settings.permissions.deny.includes('Bash'));
  }
});

test('equipe: os dois motores dão o mesmo; o agente de Prospecção não pergunta a ninguém, o comum pergunta', async (t) => {
  const raiz = raizDeProspeccao(t, { ligado: false }), chamadas = [];
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  const gateway = montarConfig(lerPessoasDoRegistro(raiz), {}, undefined, {}, 1, false, {}, [], {}, false, true, agentesParaConfig(raiz)).agents.entries;
  // No gateway a pergunta é a tool brain_ana__perguntar_ao_agente: o agente comum a tem pelo brain_ana__*, a Prospecção não tem tool nenhuma.
  const perguntaNoGateway = (e) => gateway[e].tools.allow.includes('brain_ana__*') && !gateway[e].tools.deny.some((d) => d === 'brain_ana__*' || d === 'brain_ana__perguntar_ao_agente');
  for (const [agente, pode] of [['vendas', false], ['financas', true]]) {
    await cc.enviar({ texto: 'oi', conversa: randomUUID(), pessoa: 'ana', agente });
    const o = chamadas.at(-1);
    const noClaudeCode = Boolean(o.mcpConfig?.mcpServers?.equipe) && o.settings.permissions.allow.includes('mcp__equipe__perguntar_ao_agente');
    assert.equal(noClaudeCode, pode, `${agente} no Claude Code`);
    assert.equal(perguntaNoGateway(`ana--${agente}`), pode, `${agente} no gateway`);
  }
});

test('pesquisa: toda conversa leva, de qualquer agente e modelo; a nativa só na Prospecção com o Claude de verdade', async (t) => {
  const raiz = raizDeProspeccao(t, { ligado: false }), chamadas = [], arq = join(raiz, 'config', 'agentes.json'), lido = JSON.parse(readFileSync(arq, 'utf8'));
  // Agente de nome inventado: a regra não tem lista de nomes.
  lido.agentes['zk-novo-91'] = { nome: 'Novo', personagem: 'ideias', faz: '', instrucoes: '', modelo: 'claude', contas: [] };
  writeFileSync(arq, JSON.stringify(lido));
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: { OPENCODE_API_KEY: 'oc-x' }, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return ok(o); } });
  const nativas = (o) => ['WebSearch', 'WebFetch'].filter((x) => (o.ferramentas ?? TOOLS).split(',').includes(x));
  for (const modelo of ['claude-code', 'claude-code:haiku', 'claude-code-deepseek']) for (const agente of [undefined, 'financas', 'zk-novo-91', 'vendas']) {
    await cc.enviar({ texto: 'oi', conversa: randomUUID(), pessoa: 'ana', agente, modelo });
    const o = chamadas.at(-1), { allow, deny } = o.settings.permissions, quem = `${agente ?? 'revy'} em ${modelo}`;
    assert.deepEqual(o.mcpConfig.mcpServers.pesquisa.env, { BRAIN_RAIZ: raiz }, quem);
    for (const x of ['mcp__pesquisa__web_search', 'mcp__pesquisa__web_fetch']) { assert.ok(allow.includes(x), quem); assert.ok(!deny.includes(x), quem); }
    const nativa = agente === 'vendas' && modelo !== 'claude-code-deepseek';
    assert.deepEqual(nativas(o), nativa ? ['WebSearch', 'WebFetch'] : [], quem);
    assert.equal(allow.includes('WebSearch'), nativa, quem);
    if (agente === 'vendas') assert.equal(deny.includes('WebSearch') && deny.includes('WebFetch'), !nativa, quem);
  }
});

test('pesquisa: nenhuma etapa do card leva, nem o Plano, o Review e a Segurança', async (t) => {
  const raiz = pasta(t), vistos = {};
  const cc = criarClaudeCode({ raiz, estadoPassos: () => raiz, login: logado, ciclo: { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) }, clonar: async () => {}, rodar: async (o) => { vistos[o.texto] = o; return ok(o); } });
  for (const [etapa, exigePlano] of [['grill', false], ['grill', true], ['dev', false], ['qa', false], ['review', false], ['seguranca', false]]) {
    const nome = `${etapa}-${exigePlano}`;
    await cc.rodarEtapa({ card: { ...CARD, exigePlano }, etapa, texto: nome, sessao: randomUUID(), primeira: true, extraDirs: [], sinal: new AbortController().signal });
    assert.equal(vistos[nome].mcpConfig?.mcpServers?.pesquisa, undefined, nome);
    assert.ok(!vistos[nome].settings.permissions.allow.some((x) => x.includes('pesquisa')), nome);
  }
});

test('rotina: só a conversa de um agente que não é a Revy ganha o MCP rotina', async (t) => {
  const raiz = raizComAgentes(t), chamadas = [];
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { rotinas: true } }));
  const cc = criarClaudeCode({ raiz, env: { COMPOSIO_MCP_URL_TESTE: 'u', COMPOSIO_MCP_TOKEN_TESTE: 't' }, estadoPassos: () => raiz, login: logado, disponiveis: sondaDe(false, true), rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', agente: 'financas' });
  assert.equal(chamadas[0].mcpConfig.mcpServers.rotina.env.BRAIN_MCP_AGENTE, 'financas');
  await cc.enviar({ texto: 'oi', conversa: '9d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana' });
  assert.equal(chamadas[1].mcpConfig?.mcpServers?.rotina, undefined);
  assert.equal(chamadas[1].settings.permissions.allow.some((x) => x.includes('rotina')), false);
});

// ---------- skill, projeto e "Resumir e continuar" (agentes iguais, item 6) ----------
// Agente de id inventado: a regra vale para qualquer agente, sem lista de nomes.
const AGENTE_INVENTADO = 'zeta-inventado';
function raizComContexto(t) {
  const raiz = pasta(t);
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'pessoas.json'), JSON.stringify({ ana: { dono: true }, bia: { dono: false } }));
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { [AGENTE_INVENTADO]: { nome: 'Zeta', personagem: 'ideias', faz: 'Testa.', instrucoes: 'Seja breve.', contas: [] } } }));
  for (const s of ['anotar', 'orcar']) { mkdirSync(join(raiz, 'Skills', s), { recursive: true }); writeFileSync(join(raiz, 'Skills', s, 'SKILL.md'), `# ${s}\n`); }
  writeFileSync(join(raiz, 'SKILLS.md'), '| Skill | Quando |\n|---|---|\n| `anotar` | anota |\n| `orcar` | orça |\n');
  mkdirSync(join(raiz, 'Projects', 'casa-lima', 'arquivos'), { recursive: true });
  writeFileSync(join(raiz, 'Projects', 'casa-lima', 'projeto.json'), JSON.stringify({ nome: 'Casa Lima', descricao: '', icone: 'C', cor: '#112233', obra: null, colaboradores: [], skills: ['orcar', 'sumiu'], criado: '2026-10-18' }));
  writeFileSync(join(raiz, 'Projects', 'casa-lima', 'INSTRUCOES.md'), 'Fale do orçamento.\n');
  writeFileSync(join(raiz, 'Projects', 'casa-lima', 'MEMORY.md'), '# Memória do projeto Casa Lima\n');
  return raiz;
}

test('skill e projeto chegam ao Claude Code de um agente inventado: notas com caminho absoluto e pastas só leitura', async (t) => {
  const raiz = raizComContexto(t), chamadas = [];
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  await cc.enviar({ texto: 'quanto falta?', conversa: CONVERSA, pessoa: 'ana', agente: AGENTE_INVENTADO, skill: 'anotar', chamada: true, projeto: 'casa-lima' });
  const { texto, extraDirs, settings, sistema } = chamadas[0];
  const proj = join(raiz, 'Projects', 'casa-lima');
  assert.ok(texto.includes(`[Painel: esta conversa é do projeto "Casa Lima" (${proj}${sep}). Antes de responder, leia ${proj}${sep}INSTRUCOES.md e use os arquivos em ${proj}${sep}arquivos/`), texto);
  assert.ok(texto.includes(`Skills do projeto: \`orcar\`, \`sumiu\`.`));
  assert.ok(texto.includes(`Os fatos do projeto estão em ${proj}${sep}MEMORY.md.`));
  assert.ok(texto.includes(`[Painel: o dono chamou a skill \`anotar\`. Siga ${join(raiz, 'Skills', 'anotar', 'SKILL.md')}.]`));
  assert.doesNotMatch(texto, /brain__propor/, 'o Claude Code não tem a tool do gateway');
  assert.ok(texto.endsWith('\n\nquanto falta?'));
  // A ordem do gateway: projeto, depois a skill, depois o texto.
  assert.ok(texto.indexOf('do projeto "Casa Lima"') < texto.indexOf('chamou a skill'));
  // As pastas entram como --add-dir; a skill do projeto que não existe fica de fora.
  const [dela, ...lidas] = extraDirs;
  assert.match(dela, /privado[\\/]ana[\\/]agentes[\\/]/);
  assert.deepEqual(lidas, [join(raiz, 'Skills', 'anotar'), proj, join(raiz, 'Skills', 'orcar')]);
  for (const p of lidas) for (const tool of ['Edit', 'Write']) {
    const d = p.replace(/\\/g, '/'), u = /^([A-Za-z]):(.*)$/.exec(d), regra = `${tool}(${u ? `//${u[1].toLowerCase()}${u[2]}` : `/${d}`}/**)`;
    assert.ok(settings.permissions.deny.includes(regra), regra);
  }
  // As instruções do agente seguem no sistema, como antes.
  assert.match(sistema, /Seja breve/);
  // Sem skill nem projeto: nada de nota nem pasta a mais.
  await cc.enviar({ texto: 'oi', conversa: '8d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana', agente: AGENTE_INVENTADO });
  assert.deepEqual(chamadas[1].extraDirs, [dela]);
  assert.doesNotMatch(chamadas[1].texto, /Skills\b|Projects|do projeto/);
  assert.equal(chamadas[1].settings.permissions.deny.some((r) => r.includes('Projects')), false);
});

test('acesso negado continua negado no Claude Code: skill ou projeto inexistente, nome torto e projeto fechado para a pessoa', async (t) => {
  const raiz = raizComContexto(t); let rodou = 0;
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, rodar: async (o) => { rodou++; return ok(o); }, ciclo: cicloFalso() });
  const base = { texto: 'oi', conversa: CONVERSA, agente: AGENTE_INVENTADO };
  for (const [extra, status] of [[{ skill: 'nao-existe' }, 400], [{ skill: '../config' }, 400], [{ projeto: 'nao-existe' }, 400], [{ projeto: '../config' }, 400], [{ resumo: ' ' }, 400]])
    await assert.rejects(cc.enviar({ ...base, ...extra, pessoa: 'ana' }), (e) => e.status === status, JSON.stringify(extra));
  // Projeto sem a pessoa entre os colaboradores: fechado, como no brain__ler (podeVer).
  await assert.rejects(cc.enviar({ ...base, projeto: 'casa-lima', pessoa: 'bia' }), (e) => e.status === 403);
  // Link simbólico dentro da skill: o listarSkill recusa, igual ao gateway.
  try { symlinkSync(join(raiz, 'config'), join(raiz, 'Skills', 'anotar', 'atalho'), 'junction'); } catch { /* sem link nesta máquina */ }
  if (existsSync(join(raiz, 'Skills', 'anotar', 'atalho'))) await assert.rejects(cc.enviar({ ...base, skill: 'anotar', pessoa: 'ana' }), (e) => e.status === 400);
  assert.equal(rodou, 0);
});

test('primeira mensagem da conversa que continua outra: o resumo vai na nota do gateway', async (t) => {
  const raiz = raizComContexto(t), chamadas = [];
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  await cc.enviar({ texto: 'segue', conversa: CONVERSA, pessoa: 'ana', agente: AGENTE_INVENTADO, resumo: '- objetivo: orçar a obra\n' });
  assert.ok(chamadas[0].texto.endsWith('[Painel: esta conversa continua outra. Resumo: - objetivo: orçar a obra]\n\nsegue'), chamadas[0].texto);
  assert.equal(chamadas[0].primeira, true, 'a conversa nova começa sessão nova');
});

test('resumir no Claude Code: o pedido do gateway na sessão da conversa, sem tools; trava, card e conversa sem sessão recusam', async (t) => {
  const raiz = raizComContexto(t), chamadas = [], cwd = pasta(t);
  const estados = new Map([[CONVERSA, { iniciada: true, cwd }]]);
  const ciclo = { estadoDe: (c) => estados.get(c) ?? null, limparParadas: async () => [], navegador: () => 'nenhum' };
  let soltar;
  const rodar = async (o) => { chamadas.push(o); if (o.texto === 'trava') await new Promise((r) => { soltar = r; }); return { texto: '```\n- objetivo: orçar\n```', erro: null, uso: { contexto: 5, janela: 200000, cache: 1 } }; };
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, rodar, ciclo });
  const r = await cc.resumir({ conversa: CONVERSA.toUpperCase(), pessoa: 'ana' });
  assert.equal(r.resumo, '- objetivo: orçar');
  assert.equal(r.modelo, 'claude-code');
  const o = chamadas[0];
  assert.equal(o.sessao, CONVERSA); assert.equal(o.primeira, false); assert.equal(o.cwd, cwd);
  assert.match(o.texto, /continuar esta conversa numa conversa nova/);
  assert.equal(o.ferramentas, ''); assert.equal(o.mcpConfig, null); assert.deepEqual(o.settings.permissions.allow, []);
  assert.equal(cc.andamento('ana').length, 0, 'o resumo não aparece como turno');
  // Conversa que nunca rodou no Claude Code, card e conversa respondendo: recusa sem rodar.
  await assert.rejects(cc.resumir({ conversa: '8d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana' }), (e) => e.status === 409);
  estados.set('9d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', { iniciada: true, cwd, card: 7 });
  await assert.rejects(cc.resumir({ conversa: '9d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', pessoa: 'ana' }), (e) => e.status === 409);
  await assert.rejects(cc.resumir({ conversa: 'x', pessoa: 'ana' }), (e) => e.status === 400);
  await assert.rejects(cc.resumir({ conversa: CONVERSA, pessoa: 'ana', modelo: 'anthropic/claude' }), (e) => e.status === 400);
  assert.equal(chamadas.length, 1);
  // Sessão perdida e resumo com cara de segredo: erro claro.
  const perdida = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo, rodar: async () => ({ texto: '', erro: 'No conversation found with session ID x', uso: null }) });
  await assert.rejects(perdida.resumir({ conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 409);
});

test('rota resumir do Claude Code: agente inventado, modelo e conta da conversa; a resposta traz a escolha', async (t) => {
  const recebidos = [];
  const a = await subir(t, { ana: { dono: true } }, falsoCC({ resumir: async (x) => { recebidos.push(x); return { resumo: 'r', custo: null, modelo: x.modelo, uso: null }; } }));
  writeFileSync(join(a.raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { [AGENTE_INVENTADO]: { nome: 'Zeta', personagem: 'ideias', faz: '', instrucoes: '', contas: [] } } }));
  const r = await a.post('/api/claude-code/resumir', { conversa: CONVERSA, agente: AGENTE_INVENTADO, modelo: 'claude-code-deepseek' });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.resumo, 'r'); assert.deepEqual(j.escolha, { modelo: 'claude-code-deepseek', esforco: null });
  assert.equal(recebidos[0].conversa, CONVERSA); assert.equal(recebidos[0].pessoa, 'ana'); assert.equal(recebidos[0].modelo, 'claude-code-deepseek');
  assert.equal((await a.post('/api/claude-code/resumir', { conversa: CONVERSA, modelo: 'anthropic/claude' })).status, 400);
  assert.equal((await a.post('/api/claude-code/resumir', { conversa: CONVERSA, agente: 'sumiu' })).status, 404);
});

test('rota mensagem do Claude Code: skill, projeto e resumo vão ao enviar', async (t) => {
  const recebidos = [];
  const a = await subir(t, { ana: { dono: true } }, falsoCC({ enviar: async (x) => { recebidos.push(x); return { mensagem: 'ok', custo: null, modelo: 'claude-code', uso: null }; } }));
  writeFileSync(join(a.raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { [AGENTE_INVENTADO]: { nome: 'Zeta', personagem: 'ideias', faz: '', instrucoes: '', contas: [] } } }));
  const r = await a.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, agente: AGENTE_INVENTADO, skill: 'anotar', chamada: true, projeto: 'casa-lima', resumo: 'antes' });
  assert.equal(r.status, 200);
  assert.deepEqual([recebidos[0].skill, recebidos[0].chamada, recebidos[0].projeto, recebidos[0].resumo, recebidos[0].agente], ['anotar', true, 'casa-lima', 'antes', AGENTE_INVENTADO]);
  await a.post('/api/claude-code/mensagem', { texto: 'oi', conversa: CONVERSA, agente: AGENTE_INVENTADO });
  for (const k of ['skill', 'chamada', 'projeto', 'resumo']) assert.equal(k in recebidos[1], false, k);
});

// ---------- falha da etapa (miolo comum, passo 5): login e chave com a frase do chat, o resto como era ----------
const CHAVE_DO_OPENCODE = 'O OpenCode recusou a chave (OPENCODE_API_KEY). Confira a assinatura do OpenCode Go e a chave no .env da VPS.';
function etapaQueFalha(t, { falha, lancar = false, contas = false, login = { estado: 'expirou', dica: 'Login expirou: rode /login na VPS.' }, env = {} }) {
  const raiz = raizDoCard(t);
  if (contas) {
    writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ ...CLIENTE_DO_DONO, modulos: { contasClaude: true } }));
    writeFileSync(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  }
  const ciclo = { ...cicloFalso({ cwd: raiz }), liberar: () => ({ escrita: true }) };
  const cc = criarClaudeCode({ raiz, env, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: async () => login, ciclo, reposDir: join(raiz, 'repos'), clonar: async () => {},
    rodar: async () => { if (lancar) throw falha; return falha; } });
  return (card = {}) => cc.rodarEtapa({ card: { ...CARD_INVENTADO, ...card }, etapa: 'dev', texto: '/x', sessao: CONVERSA, primeira: false, extraDirs: [], sinal: new AbortController().signal });
}

test('rodarEtapa: login expirado no resultado vira a frase do chat, pronta para o motivo do card', async (t) => {
  const r = await etapaQueFalha(t, { falha: { erro: 'Invalid API key · Please run /login', sessao: CONVERSA } })();
  assert.deepEqual([r.erro, r.fraseDoPainel], ['O login do Claude expirou. Entre de novo em Ajustes, Modelos.', true]);
  assert.equal(r.semLogin, true, 'a esteira segura os outros cards da conta');
  const daConta = await etapaQueFalha(t, { contas: true, falha: { erro: 'OAuth token has expired', sessao: CONVERSA } })({ conta: 'trabalho' });
  assert.equal(daConta.erro, 'O login da conta trabalho expirou. Entre de novo na conta trabalho em Ajustes › Modelos.');
});

test('rodarEtapa: login pedido num erro lançado vira a frase do login vencido, como no chat', async (t) => {
  const e = Object.assign(new Error('OAuth token has expired. Please run /login'), { gasto: { custo: 1 } });
  await assert.rejects(etapaQueFalha(t, { falha: e, lancar: true })(), (x) => x === e && x.message === 'O login do Claude expirou. Entre de novo em Ajustes, Modelos.' && x.gasto.custo === 1 && x.semLogin === true);
});

test('rodarEtapa no DeepSeek: chave recusada (no resultado ou lançada) vira a frase do OpenCode', async (t) => {
  const env = { OPENCODE_API_KEY: 'oc-x' };
  const r = await etapaQueFalha(t, { env, falha: { erro: 'Invalid API key · Fix external API key', sessao: CONVERSA } })({ modelo: 'claude-code-deepseek' });
  assert.deepEqual([r.erro, r.fraseDoPainel], [CHAVE_DO_OPENCODE, true]);
  assert.equal(r.semLogin, undefined, 'a chave do OpenCode não é o login da conta');
  await assert.rejects(etapaQueFalha(t, { env, lancar: true, falha: new Error('401 Unauthorized') })({ modelo: 'claude-code-deepseek' }), (x) => x.message === CHAVE_DO_OPENCODE);
});

test('rodarEtapa no Ember: modelo fora do ar (410) vira a frase com o nome dele; outro erro sai no nome do Ember, nunca "O Claude"', async (t) => {
  const env = { OPENCODE_API_KEY: 'oc-x' };
  const fora = await etapaQueFalha(t, { env, falha: { erro: 'API Error: 410 {"error":{"message":"Model muse-ember-1.1-free has been deprecated."}}', sessao: CONVERSA } })({ modelo: 'claude-code-ember' });
  assert.deepEqual([fora.erro, fora.fraseDoPainel], ['O Ember saiu do ar. Escolha outro no seletor.', true]);
  await assert.rejects(etapaQueFalha(t, { env, lancar: true, falha: new Error('API Error: 404 model not found') })({ modelo: 'claude-code-ember' }), (x) => x.message === 'O Ember saiu do ar. Escolha outro no seletor.');
  const outro = await etapaQueFalha(t, { env, falha: { erro: 'Tool crashed', sessao: CONVERSA } })({ modelo: 'claude-code-ember' });
  assert.deepEqual([outro.erro, outro.fraseDoPainel], ['O Ember terminou com erro: Tool crashed', true]);
  // 429 e 5xx não são definitivos: o texto vai como era, no nome do modelo do card.
  const lotado = await etapaQueFalha(t, { env, falha: { erro: 'API Error: 529 overloaded', sessao: CONVERSA } })({ modelo: 'claude-code-deepseek' });
  assert.deepEqual([lotado.erro, lotado.fraseDoPainel], ['O DeepSeek terminou com erro: API Error: 529 overloaded', true]);
});

test('chat no Ember: 410 diz que o Ember saiu do ar; o erro comum diz o Ember, não o Claude', async (t) => {
  const raiz = contaRaiz(t), env = { OPENCODE_API_KEY: 'oc-x' };
  t.mock.method(console, 'error', () => {});
  const com = (rodar) => criarClaudeCode({ raiz, home: join(raiz, 'casa'), env, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar });
  const enviar = (cc) => cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code-ember', esforco: 'max' });
  await assert.rejects(enviar(com(async () => ({ erro: 'API Error: 410 Model muse-ember-1.1-free has been deprecated', sessao: CONVERSA }))), (e) => e.status === 502 && e.message === 'O Ember saiu do ar. Escolha outro no seletor.');
  await assert.rejects(enviar(com(async () => ({ erro: 'Tool crashed: ENOSPC', sessao: CONVERSA }))), (e) => e.status === 502 && e.message === 'O Ember não conseguiu terminar. Tente de novo.');
  await assert.rejects(enviar(com(async () => { throw new Error('o claude saiu com código 1'); })), (e) => e.status === 502 && e.message === 'O Ember não conseguiu responder. Tente novamente.');
});

test('rodarEtapa: silêncio, outro erro, limite, cancelamento e sessão sumida seguem com o texto de sempre', async (t) => {
  const env = { OPENCODE_API_KEY: 'oc-x' };
  for (const msg of ['o Claude Code ficou 30 min sem responder', 'o claude saiu com código 1']) {
    await assert.rejects(etapaQueFalha(t, { lancar: true, falha: new Error(msg) })(), (x) => x.message === msg, msg);
  }
  const outro = await etapaQueFalha(t, { falha: { erro: 'Tool crashed', sessao: CONVERSA } })();
  assert.deepEqual([outro.erro, outro.fraseDoPainel], ['Tool crashed', undefined]);
  const limite = { tipo: 'semanal', voltaEm: null };
  const comLimite = await etapaQueFalha(t, { falha: { erro: 'Invalid API key · weekly limit', limite, sessao: CONVERSA } })();
  assert.deepEqual([comLimite.erro, comLimite.fraseDoPainel], ['Invalid API key · weekly limit', undefined]);
  await assert.rejects(etapaQueFalha(t, { lancar: true, falha: Object.assign(new Error('auth: limite'), { limite }) })(), (x) => x.message === 'auth: limite');
  await assert.rejects(etapaQueFalha(t, { lancar: true, falha: Object.assign(new Error('cancelado auth'), { cancelado: true }) })(), (x) => x.message === 'cancelado auth');
  // O id da sessão pode ter "401": a esteira recomeça a etapa, então a frase não pode trocar.
  const sumiu = 'No conversation found with session ID: 6f5e4013-2b1a-4c9d-8e7f-a1b2c3d4e5f6';
  const r = await etapaQueFalha(t, { env, falha: { erro: sumiu, sessao: CONVERSA } })({ modelo: 'claude-code-deepseek' });
  assert.deepEqual([r.erro, r.fraseDoPainel], [sumiu, undefined]);
  await assert.rejects(etapaQueFalha(t, { env, lancar: true, falha: new Error(sumiu) })({ modelo: 'claude-code-deepseek' }), (x) => x.message === sumiu);
});

test('erros do Claude na tela: login vencido manda a Ajustes, erro cru vira frase e o detalhe fica no log', async (t) => {
  const r = await etapaQueFalha(t, { falha: { erro: 'Invalid API key · Please run /login', sessao: CONVERSA } })();
  assert.doesNotMatch(r.erro, /VPS|\/login/);
  const raiz = pasta(t), erros = [];
  t.mock.method(console, 'error', (m) => erros.push(String(m)));
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar: async () => ({ erro: 'Tool crashed: ENOSPC', sessao: CONVERSA }) });
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 502 && e.message === 'O Claude não conseguiu terminar. Tente de novo.');
  assert.ok(erros.some((m) => m.includes('Tool crashed: ENOSPC')), 'o detalhe vai ao log');
  const expirado = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: async () => ({ estado: 'expirou', dica: 'Login expirou: rode /login na VPS.' }), ciclo: cicloFalso(), rodar: ok });
  await assert.rejects(expirado.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana' }), (e) => e.status === 503 && e.message === 'O login do Claude expirou. Entre de novo em Ajustes, Modelos.');
});

// ---------- versão do Claude escolhida na conversa ----------
const VERSOES = ['opus', 'sonnet', 'haiku', 'fable'];
// O `--model` com que o claude-falso subiu em cada rodada: o que o programa de verdade receberia.
function comFalso(t, raiz, extra = {}) {
  const registro = join(pasta(t), 'reg.jsonl');
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso({ cwd: raiz }), binario: process.execPath, binArgs: [FALSO],
    rodar: (o) => rodarReal({ ...o, temSystemdRun: false, env: { ...o.env, FALSO_CLAUDE: JSON.stringify({ registro }) } }), ...extra });
  const pedidos = () => readFileSync(registro, 'utf8').trim().split('\n').map((l) => { const { args } = JSON.parse(l); const i = args.indexOf('--model'); return i < 0 ? null : args[i + 1]; });
  return { cc, pedidos };
}

test('versão do Claude: a mensagem roda nela na Revy, na Prospecção e num agente comum; sem escolha, no Opus de sempre', async (t) => {
  const raiz = raizComAgentes(t), arquivo = join(raiz, 'config', 'agentes.json'), lido = JSON.parse(readFileSync(arquivo, 'utf8'));
  lido.agentes.vendas = { nome: 'Vendas', personagem: 'prospeccao', faz: 'Prospecta.', instrucoes: '', contas: [], prospeccao: {} };
  writeFileSync(arquivo, JSON.stringify(lido));
  const { cc, pedidos } = comFalso(t, raiz);
  for (const agente of [null, 'vendas', 'financas']) {
    for (const v of VERSOES) assert.equal((await cc.enviar({ texto: 'oi', conversa: randomUUID(), pessoa: 'ana', agente, modelo: `claude-code:${v}` })).modelo, `claude-code:${v}`);
    await cc.enviar({ texto: 'oi', conversa: randomUUID(), pessoa: 'ana', agente, modelo: 'claude-code' });
  }
  assert.deepEqual(pedidos(), [...VERSOES, 'opus', ...VERSOES, 'opus', ...VERSOES, 'opus']);
  await assert.rejects(cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code:gpt-5' }), (e) => e.status === 400);
  assert.equal(pedidos().length, 15, 'a versão inventada não rodou nada');
});

test('versão do Claude: usa a conta escolhida, confere o login dela e grava o uso nela', async (t) => {
  const raiz = contaRaiz(t), chamadas = [], logins = [];
  const cc = criarClaudeCode({ raiz, home: join(raiz, 'casa'), env: {}, estadoPassos: () => raiz, login: async (o) => { logins.push(o.env?.CLAUDE_CONFIG_DIR); return logado(); }, ciclo: cicloFalso(), rodar: async (o) => { chamadas.push(o); return { ...(await ok(o)), janelas: JANELAS }; } });
  const r = await cc.enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', conta: 'trabalho', modelo: 'claude-code:sonnet' });
  assert.equal(r.conta, 'trabalho');
  assert.match(logins[0], /trabalho$/);
  assert.match(chamadas[0].env.CLAUDE_CONFIG_DIR, /trabalho$/);
  assert.equal(chamadas[0].provedor, null);
  assert.deepEqual(lerLimites(raiz).trabalho.janelas, JANELAS);
});

test('versão do Claude: o resumo roda na versão da conversa', async (t) => {
  const raiz = raizComContexto(t), cwd = pasta(t);
  const { cc, pedidos } = comFalso(t, raiz, { ciclo: { estadoDe: () => ({ iniciada: true, cwd }), limparParadas: async () => [], navegador: () => 'nenhum' } });
  assert.equal((await cc.resumir({ conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code:haiku' })).modelo, 'claude-code:haiku');
  await cc.resumir({ conversa: CONVERSA, pessoa: 'ana' });
  assert.deepEqual(pedidos(), ['haiku', 'opus']);
});

test('versão do Claude: o turno em curso e a etapa do card dizem a versão à página', async (t) => {
  const raiz = pasta(t), vistos = [], recebidos = [];
  let cc;
  cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: { ...cicloFalso({ cwd: raiz }), liberar: (o) => ({ escrita: o.ligar }) }, clonar: async () => {}, rodar: async (o) => { recebidos.push(o.modelo); vistos.push(cc.andamento('gustavo')[0]); return ok(o); } });
  await cc.enviar({ texto: 'oi', conversa: randomUUID(), pessoa: 'gustavo', modelo: 'claude-code:fable' });
  await cc.rodarEtapa({ card: { ...CARD, modelo: 'claude-code:haiku' }, etapa: 'dev', texto: '/x', sessao: CONVERSA, primeira: true, extraDirs: [], sinal: new AbortController().signal });
  assert.deepEqual(recebidos, ['fable', 'haiku']);
  assert.deepEqual(vistos.map((v) => v.modelo), ['claude-code:fable', 'claude-code:haiku']);
  assert.equal(vistos[1].modeloClaude, 'haiku');
});

test('versão recusada pelo Claude: o chat e o card dizem qual foi e mandam escolher outra, sem falar de login', async (t) => {
  t.mock.method(console, 'error', () => {});
  const raiz = pasta(t), semPlano = 'Claude Fable is not available with the Claude Pro plan. If you have updated your subscription plan recently, run /logout and /login for the plan to take effect.';
  const cc = (rodar) => criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, ciclo: cicloFalso(), rodar });
  const enviar = (rodar) => cc(rodar).enviar({ texto: 'oi', conversa: CONVERSA, pessoa: 'ana', modelo: 'claude-code:fable' });
  const acesso = /^O Claude Fable recusou o acesso\..*escolha outro no seletor\.$/;
  await assert.rejects(enviar(async () => ({ erro: semPlano, sessao: CONVERSA })), (e) => e.status === 502 && acesso.test(e.message));
  await assert.rejects(enviar(async () => { throw new Error(semPlano); }), (e) => e.status === 502 && acesso.test(e.message));
  await assert.rejects(enviar(async () => ({ erro: 'API Error: 404 model not found', sessao: CONVERSA })), (e) => e.message === 'O Claude Fable saiu do ar. Escolha outro no seletor.');
  const r = await etapaQueFalha(t, { falha: { erro: semPlano, sessao: CONVERSA } })({ modelo: 'claude-code:fable' });
  assert.match(r.erro, acesso);
  assert.equal(r.fraseDoPainel, true);
});

test('rota: a versão chega ao envio e ao resumo com a conta, e versão inventada é 400 sem rodar', async (t) => {
  const recebidos = [];
  const guarda = async (x) => { recebidos.push(x); return { mensagem: 'ok', resumo: 'r', custo: null, modelo: x.modelo, uso: null }; };
  const a = await subir(t, { ana: { dono: true } }, falsoCC({ enviar: guarda, resumir: guarda, contas: async () => [] }));
  writeFileSync(join(a.raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: true, modulos: { contasClaude: true } }));
  writeFileSync(join(a.raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  for (const rota of ['mensagem', 'resumir']) {
    const r = await a.post(`/api/claude-code/${rota}`, { texto: 'oi', conversa: CONVERSA, conta: 'trabalho', modelo: 'claude-code:haiku', esforco: 'low' });
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).escolha, { modelo: 'claude-code:haiku', esforco: 'low', conta: 'trabalho' });
    assert.equal(recebidos.at(-1).modelo, 'claude-code:haiku');
    assert.equal(recebidos.at(-1).conta, 'trabalho');
    assert.equal((await a.post(`/api/claude-code/${rota}`, { texto: 'oi', conversa: CONVERSA, modelo: 'claude-code:gpt-5' })).status, 400);
  }
  assert.equal(recebidos.length, 2);
});

test('no container a nota diz onde o shell está e como reiniciar um serviço: lá não há VPS nem systemd', async (t) => {
  const raiz = pasta(t), chamadas = [];
  const cc = criarClaudeCode({ raiz, env: { ...process.env, BRAIN_SUPERVISOR: 'docker' }, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  await cc.enviar({ texto: 'olá', conversa: CONVERSA, pessoa: 'ana' });
  assert.match(chamadas[0].texto, /shell livre dentro do container da Revy/);
  assert.match(chamadas[0].texto, /servico\.mjs reiniciar/);
  assert.doesNotMatch(chamadas[0].texto, /na VPS|systemctl/);
});

// ---- Uma pasta por agente, a mesma nos dois motores ----
test('pasta do agente: a do Claude Code é o workspace do OpenClaw, para agente comum inventado, de esteira e a Revy', async (t) => {
  const raiz = pasta(t), chamadas = [];
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  const ficha = { nome: 'Zelador', personagem: 'ideias', faz: 'Cuida.', instrucoes: '', contas: [] };
  const agentes = { 'zq-zelador-77': ficha, [INVENTADO]: { ...ficha, nome: 'Programa', esteira: { etapas: {} } } };
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes }));
  const entradas = montarConfig(lerPessoasDoRegistro(raiz), {}, undefined, {}, 1, false, {}, [], {}, false, true, agentesParaConfig(raiz)).agents.entries;
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  for (const [agente, entrada] of [['zq-zelador-77', 'ana--zq-zelador-77'], [INVENTADO, `ana--${INVENTADO}`], ['revy', 'ana'], [undefined, 'ana']]) {
    await cc.enviar({ texto: 'anota', conversa: randomUUID(), pessoa: 'ana', agente });
    const o = chamadas.at(-1), dela = join(entradas[entrada].workspace.replace('${BRAIN_WORKSPACE}', raiz));
    assert.deepEqual(o.extraDirs, [dela], String(agente));
    assert.ok(o.sistema.includes(notaDaPasta(dela)), String(agente));
    assert.ok(existsSync(dela));
    const trava = o.settings.permissions.deny.filter((r) => r.includes('AGENTE.md'));
    assert.equal(trava.length, agente && agente !== 'revy' ? 2 : 0, 'o agente não reescreve as próprias instruções');
  }
});

test('anexo no Claude Code: agente inventado recebe foto e PDF na pasta dele; a Revy, na da pessoa', async (t) => {
  const raiz = raizDoCard(t), chamadas = [], nomes = ['recebido-2026-12-22-prato.png', 'recebido-2026-12-22-dieta.pdf'];
  mkdirSync(join(raiz, 'privado', 'ana', 'arquivos'), { recursive: true });
  for (const n of nomes) writeFileSync(join(raiz, 'privado', 'ana', 'arquivos', n), n);
  const cc = criarClaudeCode({ raiz, env: {}, estadoPassos: () => raiz, login: logado, rodar: async (o) => { chamadas.push(o); return ok(o); }, ciclo: cicloFalso() });
  await cc.enviar({ texto: 'veja', conversa: randomUUID(), pessoa: 'ana', agente: INVENTADO, anexos: nomes });
  const dele = join(raiz, 'privado', 'ana', 'agentes', INVENTADO, 'arquivos');
  for (const n of nomes) { assert.ok(chamadas[0].texto.includes(join(dele, n))); assert.equal(readFileSync(join(dele, n), 'utf8'), n); }
  await cc.enviar({ texto: 'veja', conversa: randomUUID(), pessoa: 'ana', anexos: nomes });
  assert.ok(chamadas[1].texto.includes(join(raiz, 'privado', 'ana', 'arquivos', nomes[0])));
});
