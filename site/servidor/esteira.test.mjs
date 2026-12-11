// Rotas /api/esteira/* do painel: módulo, dono, CSRF e o repasse dos erros do criarEsteira (falso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { tiqueSeLigado } from './esteira.mjs';
import { pastaEsteira } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const UUID = '11111111-2222-4333-8444-555555555555';

async function fixture(t, { ligado = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'esteira-rotas-'));
  t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-1'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {} }));
  return raiz;
}

const esteiraFalsa = (chamadas, falhas = {}) => new Proxy({}, {
  get: (_, nome) => async (...args) => {
    chamadas.push([nome, ...args]);
    if (falhas[nome]) throw falhas[nome];
    return { numero: 1 };
  },
});

async function subir(t, { raiz, banco, esteira, ...mais }) {
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, banco, esteira, ...mais });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  return { s, url, entrar };
}

const post = (url, caminho, cab, csrf, corpo) => fetch(url + caminho, { method: 'POST', headers: { ...cab, 'content-type': 'application/json', ...(csrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
const bancoVazio = { consultar: async () => ({ rows: [] }) };

test('módulo desligado: as rotas dão 404 e o servidor não tem esteira', async (t) => {
  const raiz = await fixture(t, { ligado: false });
  const { s, url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal(s.esteira, null);
  assert.equal((await fetch(url + '/api/esteira/cards', { headers: dono })).status, 404);
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/criar', dono, csrf, {})).status, 404);
});

test('colaborador leva 403 nas leituras e nas escritas', async (t) => {
  const raiz = await fixture(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // rebaixada depois de entrar
  assert.equal((await fetch(url + '/api/esteira/cards', { headers: colab })).status, 403);
  assert.equal((await post(url, '/api/esteira/aprovar', colab, csrf, { numero: 1 })).status, 403);
});

test('criar: sem CSRF dá 403; com CSRF chama criarCard com o dono como pessoa', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { s, url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  assert.ok(s.esteira);
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const corpo = { agente: 'dev', repo: 'a/b', pedido: 'faça' };
  assert.equal((await post(url, '/api/esteira/criar', dono, null, corpo)).status, 403);
  assert.equal(chamadas.length, 0);
  const r = await post(url, '/api/esteira/criar', dono, csrf, corpo);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).card, { numero: 1 });
  assert.deepEqual(chamadas, [['criarCard', { pessoa: 'gustavo', agente: 'dev', repo: 'a/b', pedido: 'faça', conta: null }]]);
});

test('card de uma conversa que não é de card: 404', async (t) => {
  const raiz = await fixture(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal((await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).status, 404);
  assert.equal((await fetch(url + '/api/esteira/card?conversa=x', { headers: dono })).status, 400);
});

test('main: repassa o 403 da esteira e vira 409 num erro comum', async (t) => {
  const raiz = await fixture(t);
  const proibido = Object.assign(new Error('Este repo não aceita envio direto na main.'), { status: 403 });
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([], { mandarNaMain: proibido }) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r403 = await post(url, '/api/esteira/main', dono, csrf, { numero: 1 });
  assert.equal(r403.status, 403);
  assert.equal((await r403.json()).erro, 'Este repo não aceita envio direto na main.');
  const outra = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([], { mandarNaMain: new Error('git recusou') }) });
  const d2 = await outra.entrar('gustavo', 'senha-do-gustavo-1');
  const c2 = (await (await fetch(outra.url + '/api/agentes', { headers: d2 })).json()).csrf;
  const r409 = await post(outra.url, '/api/esteira/main', d2, c2, { numero: 1 });
  assert.equal(r409.status, 409);
  assert.equal((await r409.json()).erro, 'git recusou');
});

test('cards e esperando: esperandoVoce vale em aprovar, travou e pergunta aberta', async (t) => {
  const raiz = await fixture(t);
  const linha = (numero, estado, extra = {}) => ({ numero, agente: 'dev', pessoa: 'gustavo', repo: 'a/b', projeto: 'p', conta: 'pessoal', titulo: `T${numero}`, pedido: 'x', estado, etapa: 'grill', volta: 0, conversa: `00000000-0000-4000-8000-00000000000${numero}`, atualizado: '2026-12-10T00:00:00Z', ...extra });
  const linhas = [linha(1, 'spec-para-aprovar'), linha(2, 'travou', { motivo: 'm' }), linha(3, 'grill'), linha(4, 'grill'), linha(5, 'fazendo')];
  const banco = { consultar: async (sql, v) => {
    if (/from esteira_eventos/.test(sql)) {
      const n = v[0];
      return { rows: n === 3 ? [{ id: 1, card: 3, quando: 'q', tipo: 'pergunta', dados: { id: 'p1', perguntas: [] } }]
        : n === 4 ? [{ id: 1, card: 4, quando: 'q', tipo: 'pergunta', dados: { id: 'p1' } }, { id: 2, card: 4, quando: 'q', tipo: 'resposta', dados: { id: 'p1' } }] : [] };
    }
    const estados = v.find(Array.isArray);
    return { rows: linhas.filter((l) => !estados || estados.includes(l.estado)).map((l) => ({ ...l, sem_progresso: 0 })) };
  } };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const { cards } = await (await fetch(url + '/api/esteira/cards', { headers: dono })).json();
  assert.deepEqual(cards.map((c) => [c.numero, c.esperandoVoce]), [[1, true], [2, true], [3, true], [4, false], [5, false]]);
  const { itens } = await (await fetch(url + '/api/esteira/esperando', { headers: dono })).json();
  assert.deepEqual(itens.map((i) => [i.numero, i.tipo]), [[1, 'aprovar'], [2, 'travou'], [3, 'pergunta']]);
});

test('com o módulo ligado e sem esteira injetada, o servidor monta a real e a expõe em servidor.esteira', async (t) => {
  const raiz = await fixture(t);
  const claudeCode = { ciclo: { alcancaRepo: async () => ({ ok: true }) }, andamento: () => [] };
  const { s } = await subir(t, { raiz, banco: bancoVazio, esteira: undefined, claudeCode });
  assert.equal(typeof s.esteira.criarCard, 'function');
  assert.equal(typeof s.esteira.recuperar, 'function');
  assert.equal(typeof s.esteira.tique, 'function');
});

async function comAgenteDev(raiz) {
  const bloco = { etapas: { grill: true, produto: true, design: false, dev: true, qa: false, review: false, seguranca: false }, repos: [{ repo: 'gacherubini/app', projeto: 'app' }], freios: { voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 2 } };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'dev', faz: '', instrucoes: '', modelo: 'claude', contas: [], esteira: bloco, criadoEm: '2026-12-01T00:00:00.000Z' } } }));
}

test('comandos: par fora da esteira e quebra de linha dão 400; o caminho feliz grava e devolve 200', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const sincronizadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]), sincronizar: async (a) => { sincronizadas.push(a); return { status: 'ok' }; } });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const bom = { projeto: 'app', repo: 'gacherubini/app', checagem: 'npm test', preparo: 'npm ci' };
  assert.equal((await post(url, '/api/esteira/comandos', dono, csrf, { ...bom, repo: 'outro/repo' })).status, 400);
  assert.equal((await post(url, '/api/esteira/comandos', dono, csrf, { ...bom, checagem: 'a\nb' })).status, 400);
  assert.equal(sincronizadas.length, 0);
  const r = await post(url, '/api/esteira/comandos', dono, csrf, bom);
  assert.equal(r.status, 200);
  assert.equal(sincronizadas.length, 1);
  assert.match(readFileSync(join(raiz, 'Projects', 'app', 'INSTRUCOES.md'), 'utf8'), /Checagem: `npm test`/);
});

test('card: devolve etapas, arquivos, pergunta aberta e podeMandarNaMain; sem pasta nada é criado', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'gacherubini/app', projeto: 'app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'pr-pronta', etapa: 'pr', volta: 1, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0 };
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? [] : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const sem = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.deepEqual(sem.arquivos, { decisoes: '', spec: '' });
  assert.equal(existsSync(pastaEsteira(raiz)), false);
  const pasta = join(pastaEsteira(raiz), '7'); await mkdir(pasta, { recursive: true });
  await writeFile(join(pasta, 'spec.md'), '# Spec'); await writeFile(join(pasta, 'decisoes.md'), 'dec');
  const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.deepEqual(r.arquivos, { decisoes: 'dec', spec: '# Spec' });
  assert.equal(r.card.numero, 7);
  assert.equal(r.perguntaAberta, null);
  assert.equal(r.podeMandarNaMain, true);
  const est = Object.fromEntries(r.etapas.map((e) => [e.etapa, e.estado]));
  assert.deepEqual([est.grill, est.design, est.qa, est.pr], ['feita', 'pulada', 'pulada', 'feita']);
});

test('main: o texto do erro comum passa pela máscara de segredos', async (t) => {
  const raiz = await fixture(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([], { mandarNaMain: new Error('falhou com ghp_abcdefghijklmnopqrstuvwxyz0123456789AB') }) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r = await post(url, '/api/esteira/main', dono, csrf, { numero: 1 });
  assert.equal(r.status, 409);
  assert.doesNotMatch((await r.json()).erro, /ghp_abcdefghijkl/);
});

test('tiqueSeLigado: com o módulo desligado em runtime nada é despachado', async (t) => {
  const raiz = await fixture(t); const chamadas = [];
  const esteira = { tique: () => { chamadas.push('tique'); return 1; } };
  assert.equal(tiqueSeLigado(esteira, raiz), 1);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: false } }));
  assert.equal(tiqueSeLigado(esteira, raiz), null);
  assert.deepEqual(chamadas, ['tique']);
});

test('banco preguiçoso (função, como em produção): a lista de cards chega ao banco sem TypeError', async (t) => {
  const raiz = await fixture(t);
  const consultas = [];
  const banco = async () => ({ consultar: async (sql) => { consultas.push(sql); return { rows: [] }; } });
  const { url, entrar } = await subir(t, { raiz, banco });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await fetch(url + '/api/esteira/cards', { headers: dono });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).cards, []);
  assert.ok(consultas.length > 0);
});

// Revisão final, I2: card na fila ainda não tem a marca do ciclo; a rota comum consulta o banco e recusa com 409.
test('claude-code/mensagem numa conversa de card dá 409 e não chega ao Claude Code; conversa comum segue', async (t) => {
  const raiz = await fixture(t);
  const enviados = [];
  const banco = { consultar: async (sql, valores) => ({ rows: /esteira_cards where conversa/.test(sql) && valores?.[0] === UUID ? [{ numero: 7, conversa: UUID, estado: 'na-fila' }] : [] }) };
  const claudeCode = { enviar: async (a) => { enviados.push(a); return { mensagem: 'feito', custo: null, modelo: 'claude-code', uso: null }; }, estado: async () => ({ estado: 'logado', dica: '' }), andamento: () => [], falhas: () => [], cancelar: () => true, escrita: () => false, navegador: () => 'nenhum', contas: async () => [], limpar: async () => [] };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]), claudeCode });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r = await post(url, '/api/claude-code/mensagem', dono, csrf, { texto: 'manda na main', conversa: UUID });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).erro, 'Essa conversa é de um card da esteira; fale pelo card.');
  assert.equal(enviados.length, 0);
  const comum = await post(url, '/api/claude-code/mensagem', dono, csrf, { texto: 'oi', conversa: '22222222-2222-4333-8444-555555555555' });
  assert.notEqual(comum.status, 409);
  assert.equal(enviados.length, 1);
});

// A conversa de um card roda no Claude Code: com o modelo agora na conversa, a rota do gateway também a recusa.
test('agente/mensagem numa conversa de card dá 409 e não chega ao gateway; conversa comum segue', async (t) => {
  const raiz = await fixture(t);
  const enviados = [];
  const banco = { consultar: async (sql, valores) => ({ rows: /esteira_cards where conversa/.test(sql) && valores?.[0] === UUID ? [{ numero: 7, conversa: UUID, estado: 'na-fila' }] : [] }) };
  const agente = { estado: () => ({ disponivel: true, dono: 'gustavo' }), andamento: () => [], falhas: () => [], cancelar: () => true, enviar: async (a) => { enviados.push(a); return { mensagem: 'feito', custo: null, modelo: 'm', uso: null }; } };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]), agente });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r = await post(url, '/api/agente/mensagem', dono, csrf, { texto: 'manda na main', conversa: UUID });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).erro, 'Essa conversa é de um card da esteira; fale pelo card.');
  assert.equal(enviados.length, 0);
  const comum = await post(url, '/api/agente/mensagem', dono, csrf, { texto: 'oi', conversa: '22222222-2222-4333-8444-555555555555' });
  assert.equal(comum.status, 200);
  assert.equal(enviados.length, 1);
});
