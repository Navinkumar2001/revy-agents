// Rotas /api/esteira/* do painel: módulo, dono, CSRF e o repasse dos erros do criarEsteira (falso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, statSync, utimesSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { criarCard, desfazerResposta, evento, lerCard, mudar } from '../../ops/esteira/cards.mjs';
import { criarRotasEsteira, ligarDespachante, ligarEsteira, tiqueSeLigado, ROTAS_POST_ESTEIRA, respondendoAoDono } from './esteira.mjs';
import { pastaEsteira } from '../../ops/comum/caminhos.mjs';
import { criarEsteira } from '../../ops/esteira/esteira.mjs';
import { criarConversas } from '../../ops/empresa/conversas.mjs';
import { bancoDeTeste, semBanco } from '../../ops/testes/banco-teste.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const UUID = '11111111-2222-4333-8444-555555555555';

async function fixture(t, { ligado = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'esteira-rotas-'));
  t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  // Fixture do cliente do dono: a esteira dele (o padrão do cliente.json é vazio).
  const esteira = { donosMain: ['gustavocardoso'], orgsBarradas: ['AcmeLabs'], qaBarrado: ['AcmeLabs/caixa-de-ferramentas'] };
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ ...(ligado && { modulos: { desenvolvedor: true } }), esteira }));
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
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: { OPENCODE_API_KEY: 'chave-de-teste' }, banco, esteira, ...mais });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => ({ cookie: (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0] });
  return { s, url, entrar };
}

const post = (url, caminho, cab, csrf, corpo) => fetch(url + caminho, { method: 'POST', headers: { ...cab, 'content-type': 'application/json', ...(csrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
// A lista de cards também olha esteira_eventos (a marca de cada um): estas são as consultas só de eventos.
const SO_EVENTOS = (sql) => /from esteira_eventos/.test(sql) && !/from esteira_cards/.test(sql);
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

test('aprovar já chama o tique: a etapa não espera o relógio de um minuto', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/aprovar', dono, csrf, { numero: 1 })).status, 200);
  assert.deepEqual(chamadas.filter(([n]) => n === 'aprovar' || n === 'tique').map(([n]) => n), ['aprovar', 'tique']);
});

test('quem deixou de ser dono leva 401 nas leituras e nas escritas', async (t) => {
  const raiz = await fixture(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // rebaixada depois de entrar
  assert.equal((await fetch(url + '/api/esteira/cards', { headers: colab })).status, 401);
  assert.equal((await post(url, '/api/esteira/aprovar', colab, csrf, { numero: 1 })).status, 401);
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
  assert.deepEqual(chamadas, [['criarCard', { pessoa: 'gustavo', agente: 'dev', repo: 'a/b', pedido: 'faça', conta: null, modelo: null, esforco: null }]]);
});

test('criar: sem repo vai repo null; conta, modelo e esforço do corpo são repassados', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/criar', dono, csrf, { agente: 'dev', pedido: 'faça' })).status, 200);
  assert.equal((await post(url, '/api/esteira/criar', dono, csrf, { agente: 'dev', pedido: 'faça', repo: 'a/b', conta: 'pessoal', modelo: 'claude-code-deepseek', esforco: 'max' })).status, 200);
  assert.deepEqual(chamadas, [
    ['criarCard', { pessoa: 'gustavo', agente: 'dev', repo: null, pedido: 'faça', conta: null, modelo: null, esforco: null }],
    ['criarCard', { pessoa: 'gustavo', agente: 'dev', repo: 'a/b', pedido: 'faça', conta: 'pessoal', modelo: 'claude-code-deepseek', esforco: 'max' }],
  ]);
});

const FOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64').toString('base64');

// A foto de verdade, do envio à pasta do card: painel, rota, criarEsteira e a conversa no banco.
test('anexo: a foto enviada pelo painel chega à pasta do card e à conversa, no pedido e na mensagem; nome inventado dá 400', { skip: semBanco }, async (t) => {
  const raiz = await fixture(t), banco = await bancoDeTeste(t, { migrado: true }), conversas = criarConversas(async () => banco);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'trabalho', faz: 'programa', instrucoes: 'x', modelo: 'claude', contas: [], esteira: { etapas: {} } } } }));
  const esteira = criarEsteira({ raiz, banco, conversas, home: raiz, claudeCode: { rodarEtapa: async () => ({ texto: '', textos: [] }) }, sincronizar: async () => ({ status: 'feito' }), ciclo: { reposRecentes: async () => ['acme/app'] } });
  const { url, entrar } = await subir(t, { raiz, banco, esteira, conversas });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const enviar = async (nome) => (await (await post(url, '/api/arquivos/enviar', dono, csrf, { nome, base64: FOTO })).json()).nome;
  const foto = await enviar('grog.png');
  const r = await post(url, '/api/esteira/criar', dono, csrf, { agente: 'dev', pedido: 'siga a foto', anexos: [foto] });
  const { card, erro: motivo } = await r.json();
  assert.equal(r.status, 200, motivo);
  const copia = (nome) => join(pastaEsteira(raiz), String(card.numero), 'anexos', nome);
  assert.ok(existsSync(copia(foto)));
  const [gravada] = await conversas.listar('gustavo', { agente: 'dev' });
  assert.deepEqual(gravada.mensagens[0].anexos, [{ nome: foto }]);
  // A mensagem: o card já tem repo e está parado, então ela fica guardada com o caminho da cópia.
  await banco.consultar("update esteira_cards set repo = 'acme/app', estado = 'travou' where numero = $1", [card.numero]);
  const outra = await enviar('outra.png');
  assert.equal((await post(url, '/api/esteira/mensagem', dono, csrf, { numero: Number(card.numero), texto: 'e esta', anexos: [outra] })).status, 200);
  assert.ok(existsSync(copia(outra)));
  for (const ruim of [['recebido-2026-12-13-nao-existe.png'], ['../../.env'], 'x']) {
    assert.equal((await post(url, '/api/esteira/criar', dono, csrf, { agente: 'dev', pedido: 'x', anexos: ruim })).status, 400, String(ruim));
  }
});

test('opcoes: o dono recebe os modelos do Claude Code e as contas; colaborador 403; módulo desligado 404', async (t) => {
  const raiz = await fixture(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]), env: { OPENCODE_API_KEY: 'oc' } });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const r = await (await fetch(url + '/api/esteira/opcoes', { headers: dono })).json();
  const claude = ['low', 'medium', 'high', 'xhigh', 'max'];
  assert.deepEqual(r.modelos, [
    { ref: 'claude-code-deepseek', nome: 'DeepSeek', esforcos: claude, padrao: 'high' },
    { ref: 'claude-code-ember', nome: 'Ember', esforcos: claude, padrao: 'high' },
    { ref: 'claude-code', nome: 'Claude', esforcos: claude, padrao: 'high' },
  ]);
  assert.ok(r.contas.includes('pessoal'));
  assert.deepEqual(r.padrao, { conta: 'pessoal', modelo: 'claude-code', esforco: 'high' });
  // Sem a chave do OpenCode no ambiente do painel, o DeepSeek não aparece.
  const semChave = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]), env: {} });
  const s = await (await fetch(semChave.url + '/api/esteira/opcoes', { headers: await semChave.entrar('gustavo', 'senha-do-gustavo-1') })).json();
  assert.deepEqual(s.modelos.map((m) => m.ref), ['claude-code']);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/api/esteira/opcoes', { headers: colab })).status, 401);
  const off = await fixture(t, { ligado: false });
  const o = await subir(t, { raiz: off, banco: bancoVazio, esteira: esteiraFalsa([]) });
  assert.equal((await fetch(o.url + '/api/esteira/opcoes', { headers: await o.entrar('gustavo', 'senha-do-gustavo-1') })).status, 404);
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
  const linhas = [linha(1, 'spec-para-aprovar'), linha(2, 'travou', { motivo: 'm' }), linha(3, 'grill'), linha(4, 'grill'), linha(5, 'fazendo'), linha(6, 'travou', { motivo: 'Você parou o card.' })];
  const banco = { consultar: async (sql, v) => {
    if (SO_EVENTOS(sql)) {
      return { rows: [{ id: 1, card: 3, quando: 'q', tipo: 'pergunta', dados: { id: 'p1' } }, { id: 2, card: 4, quando: 'q', tipo: 'pergunta', dados: { id: 'p1' } }, { id: 3, card: 4, quando: 'q', tipo: 'resposta', dados: { id: 'p1' } }] };
    }
    const estados = v.find(Array.isArray);
    return { rows: linhas.filter((l) => !estados || estados.includes(l.estado)).map((l) => ({ ...l, sem_progresso: 0 })) };
  } };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const { cards } = await (await fetch(url + '/api/esteira/cards', { headers: dono })).json();
  assert.deepEqual(cards.map((c) => [c.numero, c.esperandoVoce]), [[1, true], [2, true], [3, true], [4, false], [5, false], [6, true]]);
  const { itens } = await (await fetch(url + '/api/esteira/esperando', { headers: dono })).json();
  // O card que o dono parou vem marcado `parado`: o sino o deixa fora (não é alarme); a Equipe e a barra seguem como antes.
  assert.deepEqual(itens.map((i) => [i.numero, i.tipo, i.parado ?? false]), [[1, 'aprovar', false], [2, 'travou', false], [3, 'pergunta', false], [6, 'travou', true]]);
});

test('card: entregas do plano com o estado dos eventos; spec sem "## Entregas" manda null, fora o da rápida', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', projeto: null, conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'fazendo', etapa: 'dev', subcard: 2, volta: 0, conversa: UUID, atualizado: 'q', sem_progresso: 0 };
  const lidos = [{ id: 1, card: 7, quando: 'q1', tipo: 'entregas', dados: { de: 0, ate: 2, commit: 'e41c0a7' } }];
  const banco = { consultar: async (sql, v) => ({ rows: /from esteira_eventos/.test(sql) ? lidos : (v?.find(Array.isArray) ?? [linha.estado]).includes(linha.estado) ? [linha] : [] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ler = async () => (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  const pasta = join(pastaEsteira(raiz), '7'); await mkdir(pasta, { recursive: true });
  await writeFile(join(pasta, 'spec.md'), '# Spec\n\n## Tickets\n\n1. A\n');
  assert.equal((await ler()).entregas, null, 'card antigo, de "## Tickets": sem lista');
  await writeFile(join(pasta, 'spec.md'), '# Spec\n\n## Entregas\n\n1. Estado (Critérios: 1-2) (Lote: 1)\n2. Rota (Lote: 1)\n3. Botão (Lote: 2)\n4. Fala (Lote: 3)\n');
  const { entregas } = await ler();
  assert.deepEqual([entregas.total, entregas.feitas], [4, 2]);
  assert.deepEqual(entregas.itens.map((e) => [e.titulo, e.estado, e.commit]), [['Estado', 'feita', 'e41c0a7'], ['Rota', 'feita', 'e41c0a7'], ['Botão', 'fazendo', null], ['Fala', 'falta', null]]);
  assert.deepEqual(entregas.itens[0].criterios, [1, 2]);
  linha.nivel = 'rapida';
  await writeFile(join(pasta, 'spec.md'), '# Botão de exportar\n\n## Critérios de aceite\n\n1. A\n');
  const rapida = (await ler()).entregas;
  assert.deepEqual([rapida.total, rapida.feitas, rapida.itens[0].titulo, rapida.itens[0].estado, rapida.itens[0].commit], [1, 1, 'Botão de exportar', 'feita', 'e41c0a7'], 'rápida sem Plano: uma entrega só');
});

test('card: conta as respostas ao dono, para a tela reler a conversa quando quem só lê responde com o card parado', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', projeto: null, conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'travou', etapa: 'dev', volta: 0, conversa: UUID, atualizado: 'q', sem_progresso: 0 };
  const ev = (id, tipo, dados) => ({ id, card: 7, quando: `q${id}`, tipo, dados });
  let lidos = [ev(1, 'mensagem', { id: 'm1', texto: 'o que houve?' })];
  const banco = { consultar: async (sql, v) => ({ rows: /from esteira_eventos/.test(sql) ? lidos : (v?.find(Array.isArray) ?? [linha.estado]).includes(linha.estado) ? [linha] : [] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ler = async () => (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  const antes = await ler();
  assert.equal(antes.respostas, 0);
  lidos = [...lidos, ev(2, 'respondida', { ids: ['m1'] })];
  const depois = await ler();
  assert.equal(depois.respostas, 1);
  assert.equal(depois.card.atualizado, antes.card.atualizado, 'o card em si não mudou: só o número avisa');
});

test('pergunta do Dev: aparece com o card fazendo, só a da rodada atual, e conta como esperando você', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', projeto: null, conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'fazendo', etapa: 'dev', volta: 0, conversa: UUID, atualizado: 'q', sem_progresso: 0 };
  const ev = (id, tipo, dados) => ({ id, card: 7, quando: `q${id}`, tipo, dados });
  const perguntas = [{ question: 'Qual cor?', options: [{ label: 'Azul (recomendado)' }] }];
  let lidos = [ev(1, 'pergunta', { id: 'velha', perguntas }), ev(2, 'etapa', { etapa: 'dev' }), ev(3, 'pergunta', { id: 'p1', perguntas, expiraEm: '2026-12-13T15:30:00.000Z' })];
  const banco = { consultar: async (sql, v) => ({ rows: /from esteira_eventos/.test(sql) ? lidos : (v?.find(Array.isArray) ?? [linha.estado]).includes(linha.estado) ? [linha] : [] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ler = async (c) => (await fetch(url + c, { headers: dono })).json();
  const r = await ler(`/api/esteira/card?conversa=${UUID}`);
  assert.deepEqual(r.perguntaAberta, { id: 'p1', perguntas, expiraEm: '2026-12-13T15:30:00.000Z' });
  assert.equal(r.card.esperandoVoce, true);
  assert.deepEqual((await ler('/api/esteira/esperando')).itens.map((i) => [i.numero, i.tipo]), [[7, 'pergunta']]);
  // Etapa nova (o painel reiniciou): a pergunta de antes não é mais de ninguém.
  lidos = [...lidos, ev(4, 'etapa', { etapa: 'dev' })];
  assert.equal((await ler(`/api/esteira/card?conversa=${UUID}`)).perguntaAberta, null);
  linha.estado = 'travou'; lidos = lidos.slice(0, 3);
  assert.equal((await ler(`/api/esteira/card?conversa=${UUID}`)).perguntaAberta, null);
});

test('responder: a resposta que reabre o card chama o tique na hora', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const esteira = { responder: async () => ({ entregue: false, reaberta: true }), tique: async () => { chamadas.push('tique'); } };
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/responder', dono, csrf, { numero: 7, id: 'p1', respostas: { a: 'b' } })).status, 200);
  assert.deepEqual(chamadas, ['tique']);
});

test('responder: a resposta que espera a vaga volta 200 com guardada, sem erro nem tique', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const esteira = { responder: async (o) => { chamadas.push(o.id); return { entregue: false, guardada: true }; }, tique: async () => { chamadas.push('tique'); } };
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r = await post(url, '/api/esteira/responder', dono, csrf, { numero: 7, id: 'p1', respostas: { a: 'texto digitado' } });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { entregue: false, guardada: true });
  assert.deepEqual(chamadas, ['p1']);
});

test('criar: "No repo dono/nome:" sai do título do card e da conversa; o pedido fica inteiro', { skip: semBanco }, async (t) => {
  const raiz = await fixture(t), banco = await bancoDeTeste(t, { migrado: true }), conversas = criarConversas(async () => banco);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'trabalho', faz: 'programa', instrucoes: 'x', modelo: 'claude', contas: [], esteira: { etapas: {} } } } }));
  const esteira = criarEsteira({ raiz, banco, conversas, home: raiz, claudeCode: { rodarEtapa: async () => ({ texto: '', textos: [] }) }, sincronizar: async () => ({ status: 'feito' }), ciclo: { reposRecentes: async () => [] } });
  const { url, entrar } = await subir(t, { raiz, banco, esteira, conversas });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const pedido = 'No repo acme/app: adicione um arquivo de configuração do bot';
  const r = await post(url, '/api/esteira/criar', dono, csrf, { agente: 'dev', pedido });
  const { card, erro: motivo } = await r.json();
  assert.equal(r.status, 200, motivo);
  assert.equal(card.titulo, 'Adicione um arquivo de configuração do bot');
  assert.equal(card.pedido, pedido);
  const [conversa] = await conversas.listar('gustavo', { agente: 'dev' });
  assert.equal(conversa.titulo, 'Adicione um arquivo de configuração do bot');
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
  const bloco = { etapas: { grill: true, produto: true, design: false, dev: true, qa: false, review: false, seguranca: false }, freios: { voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 2 } };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'dev', faz: '', instrucoes: '', modelo: 'claude', contas: [], esteira: bloco, criadoEm: '2026-12-01T00:00:00.000Z' } } }));
}

test('respondendoAoDono: só a volta do dono com mensagens, vinda de um card pronto, sem código mudado depois', () => {
  const card = { estado: 'fazendo', etapa: 'dev' };
  const dono = (de, ids = ['m1']) => ({ tipo: 'volta', dados: { origem: 'dono', de, itens: ['x'], ids } });
  assert.equal(respondendoAoDono(card, [dono('pr-pronta')]), true);
  assert.equal(respondendoAoDono({ ...card, estado: 'na-fila' }, [dono('conferir')]), true);
  assert.equal(respondendoAoDono(card, [dono('feito'), { tipo: 'andamento', dados: {} }]), true);
  assert.equal(respondendoAoDono(card, [dono('pr-pronta'), { tipo: 'mudou', dados: {} }]), false, 'mudou código: refaz');
  assert.equal(respondendoAoDono(card, [dono('pr-pronta'), { tipo: 'volta', dados: { origem: 'checagem' } }]), false);
  assert.equal(respondendoAoDono(card, [dono('pr-pronta', [])]), false, 'conflito do Mandar na main: trabalho, sem mensagem');
  assert.equal(respondendoAoDono(card, [dono('travou')]), false);
  assert.equal(respondendoAoDono({ ...card, etapa: 'qa' }, [dono('pr-pronta')]), false);
  assert.equal(respondendoAoDono({ ...card, estado: 'pr-pronta' }, [dono('pr-pronta')]), false);
  assert.equal(respondendoAoDono(card, []), false);
});

test('card: com a PR pronta e só respondendo ao dono, as etapas seguem feitas e o card leva respondendo', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'gustavocardoso/app', projeto: 'app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'fazendo', etapa: 'dev', volta: 2, pr: 'https://github.com/gustavocardoso/app/pull/3', conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0 };
  let eventosDoCard = [{ id: 1, card: 7, quando: 'q1', tipo: 'pr', dados: {} }, { id: 2, card: 7, quando: 'q2', tipo: 'volta', dados: { origem: 'dono', de: 'pr-pronta', itens: ['por que?'], ids: ['m1'] } }];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? eventosDoCard : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ler = async () => (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  const pasta = join(pastaEsteira(raiz), '7'); await mkdir(pasta, { recursive: true });
  await writeFile(join(pasta, 'spec.md'), '# Spec\n\n## Entregas\n\n1. Rota nova (Critérios: 1) (Área: rotas) (Lote: 1)\n2. Botão (Critérios: 2) (Área: tela) (Lote: 2)\n');
  let r = await ler();
  assert.equal(r.card.respondendo, true);
  assert.equal(r.card.estado, 'fazendo', 'o estado segue o de verdade: o Parar continua valendo');
  assert.ok(r.etapas.filter((e) => e.estado !== 'pulada').every((e) => e.estado === 'feita'), JSON.stringify(r.etapas));
  assert.ok(r.entregas.itens.every((e) => e.estado !== 'fazendo'), 'só respondendo, nenhuma entrega em andamento');
  eventosDoCard = [...eventosDoCard, { id: 3, card: 7, quando: 'q3', tipo: 'mudou', dados: {} }];
  r = await ler();
  assert.equal(r.card.respondendo, false);
  assert.equal(r.etapas.find((e) => e.etapa === 'dev').estado, 'agora', 'mudou código: o topo mostra o Fazer');
  assert.equal(r.entregas.itens[0].estado, 'fazendo');
});

test('comandos: a rota saiu e dá 404 como qualquer rota desconhecida', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r = await post(url, '/api/esteira/comandos', dono, csrf, { projeto: 'app', repo: 'gustavocardoso/app', checagem: 'npm test', preparo: 'npm ci' });
  assert.equal(r.status, 404);
  assert.equal(existsSync(join(raiz, 'Projects', 'app', 'INSTRUCOES.md')), false);
});

test('conversa: cada tarefa diz se pode ir para a main e se está indo; a que foi vira aviso', async (t) => {
  const raiz = await fixture(t);
  const linha = (numero, repo, estado = 'pr-pronta') => ({ numero, agente: 'dev', pessoa: 'gustavo', repo, titulo: `T${numero}`, pedido: 'x', estado, etapa: 'pr', volta: 1, conversa: UUID, origem: UUID, criado: '2026-12-10T00:00:00Z', atualizado: '2026-12-10T00:00:00Z' });
  const cards = [linha(1, 'gustavocardoso/app'), linha(2, 'AcmeLabs/app'), linha(3, 'gustavocardoso/app'), linha(4, 'gustavocardoso/app', 'feito')];
  // Só devolve os eventos dos tipos pedidos, como o banco: o `main` tem de estar na lista que a conversa lê.
  const banco = { consultar: async (sql, valores) => ({ rows: SO_EVENTOS(sql) ? [{ id: 9, card: 4, quando: '2026-12-10T01:00:00Z', tipo: 'main', dados: { main: 'main' } }].filter((e) => valores[1]?.includes?.(e.tipo)) : /from esteira_cards/.test(sql) && /origem/.test(sql) ? cards : [] }) };
  const rotas = criarRotasEsteira({ raiz, banco, claudeCode: {}, esteira: { fase: (n) => (n === 3 ? { nome: 'main' } : null) } });
  const r = await rotas.ler('/api/esteira/conversa', new URLSearchParams({ conversa: UUID }), { dono: 'gustavo' });
  assert.deepEqual(r.tarefas.map((x) => [x.numero, x.podeMandarNaMain, x.indoParaMain]), [[1, true, false], [2, false, false], [3, true, true], [4, false, false]]);
  assert.deepEqual(r.avisos.filter((a) => a.tipo === 'na-main').map((a) => [a.numero, a.quando]), [[4, '2026-12-10T01:00:00Z']]);
});

test('conversa: o plano que espera o dono leva a mesma versão que a leitura da tarefa; sem texto na pasta, sem versão', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = (numero, estado = 'spec-para-aprovar') => ({ numero, agente: 'dev', pessoa: 'gustavo', repo: 'gustavocardoso/app', projeto: 'app', titulo: `T${numero}`, pedido: 'x', estado, etapa: 'aprovacao', volta: 1, conversa: UUID, origem: UUID, criado: '2026-12-10T00:00:00Z', atualizado: '2026-12-10T00:00:00Z' });
  const cards = [linha(1), linha(2), linha(3), linha(4, 'fazendo')];
  // A fala do dono entra na versão e não está nos tipos que a lista do chat lê: só a leitura de todos os eventos a traz.
  const falas = [{ id: 8, card: 1, quando: '2026-12-10T01:00:00Z', tipo: 'concluida', dados: { etapa: 'produto' } }, { id: 9, card: 1, quando: '2026-12-10T02:00:00Z', tipo: 'mensagem', dados: { id: 'm1', texto: 'faz azul' } }];
  const banco = { consultar: async (sql, valores) => ({ rows: SO_EVENTOS(sql) ? falas.filter((e) => (Array.isArray(valores[1]) ? valores[1].includes(e.tipo) : Number(valores[0]) === e.card))
    : !/from esteira_cards/.test(sql) ? [] : /numero = \$1/.test(sql) ? cards.filter((c) => c.numero === Number(valores[0])) : /origem/.test(sql) ? cards : [] }) };
  const rotas = criarRotasEsteira({ raiz, banco, claudeCode: {}, esteira: { fase: () => null, comentariosPendentes: async () => [] } });
  const por = async (n, nome, texto) => { const pasta = join(pastaEsteira(raiz), String(n)); await mkdir(pasta, { recursive: true }); await writeFile(join(pasta, nome), texto); };
  await por(1, 'spec.md', '# Spec\n\n## Entregas\n\n1. Rota nova (Critérios: 1) (Área: rotas) (Lote: 1)\n2. Botão (Critérios: 2) (Área: tela) (Lote: 2)\n'); await por(2, 'design.html', '<p>x</p>');
  const ler = async () => (await rotas.ler('/api/esteira/conversa', new URLSearchParams({ conversa: UUID }), { dono: 'gustavo' })).tarefas.map((x) => x.plano);
  const daTarefa = async (n) => (await rotas.ler('/api/esteira/card', new URLSearchParams({ numero: String(n) }), { dono: 'gustavo' })).plano;
  const [um, dois, tres, quatro] = await ler(), popup = await daTarefa(1);
  assert.deepEqual(popup.falas.map((f) => /faz azul/.test(f)), [true]);
  assert.match(popup.versao, /^[0-9a-f]{32}$/);
  assert.deepEqual(um, { partes: ['Rota nova', 'Botão'], versao: popup.versao });
  assert.deepEqual([dois, tres, quatro], [{ partes: [] }, { partes: [] }, undefined], 'só a tela, ou nem a pasta: não há texto para aprovar');
  await por(1, 'decisoes.md', 'Outra coisa.');
  assert.notEqual((await ler())[0].versao, um.versao); assert.equal((await ler())[0].versao, (await daTarefa(1)).versao);
});

test('card: devolve etapas, arquivos, pergunta aberta e podeMandarNaMain; sem pasta nada é criado', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'gustavocardoso/app', projeto: 'app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'pr-pronta', etapa: 'pr', volta: 1, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0 };
  // 12 avisos: o "já falham na main" duas vezes (fica a mais nova), um marcado interno e um antigo, sem marca, reconhecido pelo texto.
  const textos = ['a1', 'a2', 'Os testes que falharam já falham na main; segui.', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'Falta a skill x na VPS; a etapa dev roda sem ela.', 'Os testes que falharam já falham na main; segui.', 'nova'];
  const avisos = textos.map((texto, i) => ({ id: i + 1, card: 7, quando: `q${i + 1}`, tipo: 'aviso', dados: { texto, ...(texto === 'nova' && { interno: true }) } }));
  const eventosDoCard = [...avisos, { id: 8, card: 7, quando: 'q8', tipo: 'checagem', dados: { ok: true, semTestes: true, comando: null } }];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? eventosDoCard : [{ ...linha, projeto: 'app', modelo: 'claude-code-deepseek', esforco: 'max' }] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const sem = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.deepEqual(sem.arquivos, { decisoes: '', spec: '', qa: '', review: '', seguranca: '', design: false });
  assert.deepEqual([sem.prints, sem.discordancias, sem.podeRetomar], [[], [], false]);
  assert.equal(existsSync(pastaEsteira(raiz)), false);
  const pasta = join(pastaEsteira(raiz), '7'); await mkdir(pasta, { recursive: true });
  await writeFile(join(pasta, 'spec.md'), '# Spec'); await writeFile(join(pasta, 'decisoes.md'), 'dec');
  const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.deepEqual(r.arquivos, { decisoes: 'dec', spec: '# Spec', qa: '', review: '', seguranca: '', design: false });
  assert.equal(r.card.numero, 7);
  assert.deepEqual([r.card.projeto, r.card.modelo, r.card.modeloNome, r.card.esforco], ['app', 'claude-code-deepseek', 'DeepSeek', 'max']);
  assert.deepEqual(r.avisos, [
    { texto: 'nova', em: 'q12', interno: true },
    { texto: 'Os testes que falharam já falham na main; segui.', em: 'q11', interno: true },
    { texto: 'Falta a skill x na VPS; a etapa dev roda sem ela.', em: 'q10', interno: false },
    ...['a9', 'a8', 'a7', 'a6', 'a5', 'a4', 'a2'].map((t) => ({ texto: t, em: `q${t.slice(1)}`, interno: false })),
  ]);
  assert.equal(r.perguntaAberta, null);
  assert.equal(r.podeMandarNaMain, true);
  const est = Object.fromEntries(r.etapas.map((e) => [e.etapa, e.estado]));
  assert.deepEqual([est.grill, est.design, est.qa, est.pr], ['feita', 'pulada', 'pulada', 'feita']);
});

test('card: a rápida mostra como pulado o que ela não faz; a etapa em que o card está aparece mesmo assim', async (t) => {
  const raiz = await fixture(t);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'trabalho', faz: 'programa', instrucoes: 'x', modelo: 'claude', contas: [], esteira: { etapas: {} } } } }));
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', conta: 'pessoal', titulo: 'T', pedido: 'x', tela: true, volta: 0, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0, falhas: {} };
  let agora = {};
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? [] : [{ ...linha, ...agora }] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const etapas = async (campos) => {
    agora = campos;
    const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
    return Object.fromEntries(r.etapas.map((e) => [e.etapa, e.estado]));
  };
  assert.deepEqual(await etapas({ nivel: 'rapida', estado: 'fazendo', etapa: 'dev' }), { grill: 'feita', produto: 'pulada', design: 'pulada', aprovacao: 'pulada', dev: 'agora', review: 'falta', seguranca: 'pulada', qa: 'pulada', pr: 'falta' });
  assert.equal((await etapas({ nivel: 'rapida', estado: 'fazendo', etapa: 'qa' })).qa, 'agora');
  for (const nivel of [null, 'normal', 'cuidadosa']) {
    assert.deepEqual(await etapas({ nivel, estado: 'fazendo', etapa: 'dev' }), { grill: 'feita', produto: 'feita', design: 'feita', aprovacao: 'feita', dev: 'agora', review: 'falta', seguranca: 'falta', qa: 'falta', pr: 'falta' }, String(nivel));
  }
});

test('nível: só o dono troca, com CSRF; a esteira recebe numero e nivel', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/nivel', dono, null, { numero: 1, nivel: 'rapida' })).status, 403);
  const r = await post(url, '/api/esteira/nivel', dono, csrf, { numero: 1, nivel: 'rapida', extra: 'x' });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).card, { numero: 1 });
  assert.deepEqual(chamadas.filter(([n]) => n === 'trocarNivel'), [['trocarNivel', { numero: 1, nivel: 'rapida' }]]);
});

test('card: nivel e podeTrocarNivel; com a PR abrindo, pronta ou o card fechado, não troca', async (t) => {
  const raiz = await fixture(t);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', conta: 'pessoal', titulo: 'T', pedido: 'x', tela: false, volta: 0, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0, falhas: {} };
  let agora = {}, fase = null;
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? [] : [{ ...linha, ...agora }] }) };
  const esteira = new Proxy(esteiraFalsa([]), { get: (o, nome) => (nome === 'fase' ? () => fase : o[nome]) });
  const { url, entrar } = await subir(t, { raiz, banco, esteira });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ler = async (campos, f = null) => {
    agora = campos; fase = f;
    const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
    return [r.nivel, r.podeTrocarNivel];
  };
  assert.deepEqual(await ler({ estado: 'fazendo', etapa: 'dev' }), ['normal', true]);
  assert.deepEqual(await ler({ estado: 'fazendo', etapa: 'dev', nivel: 'cuidadosa', nivel_minimo: 'cuidadosa' }), ['cuidadosa', true]);
  assert.deepEqual(await ler({ estado: 'fazendo', etapa: 'dev', nivel: 'rapida' }, { nome: 'pr', texto: 'x', desde: 1 }), ['rapida', false]);
  assert.deepEqual(await ler({ estado: 'travou', etapa: 'dev', nivel: 'rapida', pr: 'https://github.com/a/b/pull/1' }), ['rapida', false]);
  for (const estado of ['pr-pronta', 'feito', 'cancelado']) assert.deepEqual(await ler({ estado, etapa: 'review' }), ['normal', false]);
});

test('card: gasto soma os processos de todas as etapas; cada etapa leva o ms dos seus processos; sem dado, null e sem ms', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', conta: 'pessoal', titulo: 'T', pedido: 'x', tela: false, estado: 'pr-pronta', etapa: 'review', volta: 0, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0, falhas: {} };
  const gasto = (id, etapa, ms, n) => ({ id, card: 7, tipo: 'gasto', dados: { etapa, ms, entrada: n, cacheLido: 10 * n, cacheEscrito: 100 * n, saida: 1000 * n } });
  let lista = [gasto(1, 'dev', 60000, 1), gasto(2, 'dev', 30000, 2), gasto(3, 'qa', 120000, 4), { id: 4, card: 7, tipo: 'gasto', dados: { etapa: 'review', ms: 'x', entrada: null } }];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? lista : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ler = async () => (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  let r = await ler();
  assert.deepEqual(r.gasto, { ms: 210000, entrada: 7, cacheLido: 70, cacheEscrito: 700, saida: 7000 });
  assert.deepEqual(Object.fromEntries(r.etapas.map((e) => [e.etapa, e.ms])), { grill: undefined, produto: undefined, design: undefined, aprovacao: undefined, dev: 90000, review: undefined, seguranca: undefined, qa: 120000, pr: undefined });
  assert.equal('ms' in r.etapas.find((e) => e.etapa === 'review'), false);
  lista = [];
  r = await ler();
  assert.equal(r.gasto, null);
  assert.ok(r.etapas.every((e) => !('ms' in e)));
});

test('card: relatorios traz a hora e quantas vezes cada etapa fechou, contando as voltas que o QA ou o Review mandaram', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', projeto: null, conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'pr-pronta', etapa: 'review', volta: 2, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0, falhas: {} };
  const ev = (id, quando, tipo, dados = {}) => ({ id, card: 7, quando, tipo, dados });
  const eventosDoCard = [ev(1, '2026-12-10T10:00:00Z', 'qa'), ev(2, '2026-12-10T10:05:00Z', 'volta', { origem: 'qa' }), ev(3, '2026-12-10T11:00:00Z', 'qa'), ev(4, '2026-12-10T11:30:00Z', 'volta', { origem: 'review' })];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? eventosDoCard : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.deepEqual(r.relatorios, { qa: '2026-12-10T11:00:00Z', review: '2026-12-10T11:30:00Z', seguranca: null, rodadaQa: 3, rodadaReview: 1, rodadaSeguranca: 0 });
  // Os dois da revisão reprovam: cada um conta o fecho dele, e a volta conjunta não conta de novo.
  eventosDoCard.push(ev(5, '2026-12-10T12:00:00Z', 'reprovou', { etapa: 'review' }), ev(6, '2026-12-10T12:01:00Z', 'reprovou', { etapa: 'seguranca' }), ev(7, '2026-12-10T12:02:00Z', 'volta', { origem: 'review', conferentes: ['review', 'seguranca'] }));
  const dois = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.deepEqual(dois.relatorios, { qa: '2026-12-10T11:00:00Z', review: '2026-12-10T12:00:00Z', seguranca: '2026-12-10T12:01:00Z', rodadaQa: 3, rodadaReview: 2, rodadaSeguranca: 1 });
});

test('card: Review e Segurança rodam juntos; cada um fica feito quando fecha, e a Segurança só aparece onde roda', async (t) => {
  const raiz = await fixture(t);
  const agente = async (etapas) => writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'trabalho', faz: 'programa', instrucoes: 'x', modelo: 'claude', contas: [], esteira: { etapas } } } }));
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', conta: 'pessoal', titulo: 'T', pedido: 'x', tela: true, volta: 0, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0, falhas: {} };
  let agora = {}, lista = [];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? lista : [{ ...linha, ...agora }] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const etapas = async (campos, eventos = []) => {
    agora = campos; lista = eventos.map(([tipo, dados = {}], i) => ({ id: i + 1, card: 7, quando: '2026-12-10T10:00:00Z', tipo, dados }));
    const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
    const e = Object.fromEntries(r.etapas.map((x) => [x.etapa, x.estado]));
    return [e.dev, e.review, e.seguranca, e.qa];
  };
  await agente({});
  const comecou = [['etapa', { etapa: 'dev' }], ['etapa', { etapa: 'review' }], ['etapa', { etapa: 'seguranca' }]];
  assert.deepEqual(await etapas({ estado: 'fazendo', etapa: 'review' }, comecou), ['feita', 'agora', 'agora', 'falta']);
  assert.deepEqual(await etapas({ estado: 'fazendo', etapa: 'review' }, [...comecou, ['seguranca']]), ['feita', 'agora', 'feita', 'falta']);
  assert.deepEqual(await etapas({ estado: 'travou', etapa: 'seguranca' }, [...comecou, ['review']]), ['feita', 'feita', 'agora', 'falta']);
  assert.deepEqual(await etapas({ estado: 'fazendo', etapa: 'review' }, [['review'], ['seguranca'], ...comecou]), ['feita', 'agora', 'agora', 'falta'], 'a rodada nova começa de novo');
  assert.deepEqual(await etapas({ estado: 'fazendo', etapa: 'qa' }), ['feita', 'falta', 'falta', 'agora'], 'card da ordem antiga');
  assert.equal((await etapas({ estado: 'pr-pronta', etapa: 'review' }))[2], 'pulada', 'terminou antes de a etapa existir');
  await agente({ seguranca: false });
  assert.equal((await etapas({ estado: 'fazendo', etapa: 'dev', nivel: 'normal' }))[2], 'pulada');
  assert.equal((await etapas({ estado: 'fazendo', etapa: 'dev', nivel: 'cuidadosa' }))[2], 'falta', 'na cuidadosa roda mesmo desligada');
  const esperando = async (campos) => { agora = campos; return (await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json()).card.esperandoCard; };
  const motivo = 'Esperando o card 12 terminar: os dois mexem nos mesmos arquivos.';
  assert.deepEqual([await esperando({ estado: 'na-fila', etapa: 'dev', motivo }), await esperando({ estado: 'fazendo', etapa: 'dev', motivo }), await esperando({ estado: 'na-fila', etapa: 'dev' })], [12, null, null]);
});

// A página /card/<n>/prints: dono logado, módulo ligado, CSP própria e sem cache.
const LINHA_PRINTS = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', projeto: null, conta: 'pessoal', titulo: 'Fazer a <tela>', pedido: 'x', estado: 'pr-pronta', etapa: 'pr', volta: 1, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0, falhas: {} };
const bancoDoCard = (extra = {}) => ({ consultar: async (sql) => ({ rows: /from esteira_cards where numero = \$1/.test(sql) ? [{ ...LINHA_PRINTS, ...extra }] : [] }) });

test('página de prints: o dono vê os prints com a CSP própria e sem cache; critério com HTML aparece como texto', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const pasta = join(pastaEsteira(raiz), '7'); await mkdir(join(pasta, 'prints'), { recursive: true });
  await writeFile(join(pasta, 'qa.md'), '## Summary\nok\n\n## Criteria\n- C1 [pass] Abre a tela — evidence: viu (prints: a.png)\n- C2 [fail] <b>Botão</b> some — evidence: não (prints: b.png)\n');
  for (const n of ['a.png', 'b.png', 'solto.png']) await writeFile(join(pasta, 'prints', n), PNG);
  const { url, entrar } = await subir(t, { raiz, banco: bancoDoCard(), esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await fetch(url + '/card/7/prints', { headers: dono });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/html/);
  assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const html = await r.text();
  assert.match(html, /Fazer a &lt;tela&gt;/); assert.match(html, /3 prints/);
  assert.match(html, /&lt;b&gt;Botão&lt;\/b&gt; some/); assert.doesNotMatch(html, /<b>Botão/);
  assert.ok(html.indexOf('nome=b.png') < html.indexOf('nome=a.png'), 'o que falhou vem primeiro');
  assert.match(html, /Outros prints/);
  const css = await fetch(url + '/prints.css', { headers: dono });
  assert.equal(css.status, 200);
});

test('página de prints: pasta apagada e card sem prints dizem isso; sem card é 404', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  let s = await subir(t, { raiz, banco: bancoDoCard({ limpo_em: '2026-12-10T00:00:00Z' }), esteira: esteiraFalsa([]) });
  let dono = await s.entrar('gustavo', 'senha-do-gustavo-1');
  let r = await fetch(s.url + '/card/7/prints', { headers: dono });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /já foram apagados/);
  s = await subir(t, { raiz, banco: bancoDoCard(), esteira: esteiraFalsa([]) });
  dono = await s.entrar('gustavo', 'senha-do-gustavo-1');
  assert.match(await (await fetch(s.url + '/card/7/prints', { headers: dono })).text(), /Este card não tem prints\./);
  s = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  dono = await s.entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal((await fetch(s.url + '/card/7/prints', { headers: dono })).status, 404);
  for (const caminho of ['/card/0/prints', '/card/x/prints', '/card/1234567890/prints']) assert.equal((await fetch(s.url + caminho, { headers: dono })).status, 404, caminho);
});

test('página de prints: sem sessão, ou quem deixou de ser dono, vai para a entrada; módulo desligado dá 404', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const { url, entrar } = await subir(t, { raiz, banco: bancoDoCard(), esteira: esteiraFalsa([]) });
  const colab = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // rebaixada depois de entrar
  assert.equal((await fetch(url + '/card/7/prints', { redirect: 'manual' })).status, 302);
  assert.equal((await fetch(url + '/card/7/prints', { headers: colab, redirect: 'manual' })).status, 302);
  const desligado = await fixture(t, { ligado: false });
  const s2 = await subir(t, { raiz: desligado, banco: bancoDoCard(), esteira: esteiraFalsa([]) });
  assert.equal((await fetch(s2.url + '/card/7/prints', { headers: await s2.entrar('gustavo', 'senha-do-gustavo-1') })).status, 404);
});

test('card: o aviso de testes que não rodaram some quando o QA passa depois; o de uma checagem mais nova fica', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'gustavocardoso/app', projeto: 'app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'pr-pronta', etapa: 'qa', volta: 0, conversa: UUID };
  const falta = (lingua, ferramenta) => ({ lingua, ferramenta });
  const texto = (l, f) => `Não consegui rodar os testes de ${l}: ${f} não está instalado aqui.`;
  let lista = [['aviso', { texto: texto('Python', 'python3-venv') }], ['checagem', { ok: true, avisos: [falta('Python', 'python3-venv')] }], ['aviso', { texto: 'outro aviso' }]];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? lista.map(([tipo, dados], i) => ({ id: i + 1, card: 7, quando: `q${i}`, tipo, dados })) : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const textos = async () => (await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json()).avisos.map((a) => a.texto);
  assert.deepEqual(await textos(), ['outro aviso', texto('Python', 'python3-venv')]);
  lista = [...lista, ['qa', { criterios: [] }]];
  assert.deepEqual(await textos(), ['outro aviso']);
  lista = [...lista, ['aviso', { texto: texto('Go', 'Go') }], ['checagem', { ok: true, avisos: [falta('Go', 'Go')] }]];
  assert.deepEqual(await textos(), [texto('Go', 'Go'), 'outro aviso']);
});

test('card: o texto dos avisos passa pela máscara de segredos', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', projeto: null, conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'fazendo', etapa: 'dev', volta: 1, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0 };
  const eventosDoCard = [{ id: 1, card: 7, quando: 'q1', tipo: 'aviso', dados: { texto: 'Não publiquei no brain: push recusado para https://x:ghp_abcdefghijklmnopqrstuvwxyz0123456789AB@github.com/acme/app' } }];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? eventosDoCard : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.equal(r.avisos.length, 1);
  assert.doesNotMatch(r.avisos[0].texto, /ghp_abcdefghijkl/);
  assert.equal(r.avisos[0].em, 'q1');
});

test('card: andamento traz as últimas 60 linhas com o link, e a fase viva do servidor', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', projeto: null, conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'fazendo', etapa: 'dev', volta: 1, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0 };
  const eventosDoCard = Array.from({ length: 62 }, (_, i) => ({ id: i + 1, card: 7, quando: `q${i + 1}`, tipo: 'andamento', dados: { chave: i === 60 ? 'qa-devolveu' : i === 59 ? 'testes' : 'x', texto: `l${i + 1}`, ...(i === 61 && { link: 'https://github.com/a/b/pull/1' }) } }));
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? eventosDoCard : [linha] }) };
  let fase = { nome: 'testes', texto: 'Rodando os testes', desde: 5 };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: { fase: () => fase, comentariosPendentes: async () => [] } });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ler = async () => (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  const r = await ler();
  assert.equal(r.andamento.length, 60);
  assert.deepEqual(r.andamento[0], { id: 3, texto: 'l3', quando: 'q3' });
  assert.deepEqual(r.andamento.at(-1), { id: 62, texto: 'l62', quando: 'q62', link: 'https://github.com/a/b/pull/1' });
  // As linhas de etapa (testes, QA devolveu) vão marcadas: a conversa as põe dentro do bloco de trabalho.
  assert.deepEqual(r.andamento.slice(-3).map((l) => l.etapa ?? false), [true, true, false]);
  assert.deepEqual(r.fase, fase);
  fase = null;
  assert.equal((await ler()).fase, null);
  // Cancelado no meio da fase: o servidor ainda fecha o que fazia, mas a tela não mostra trabalho.
  fase = { nome: 'pr', texto: 'Abrindo a PR', desde: 5 }; linha.estado = 'cancelado';
  assert.equal((await ler()).fase, null);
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

test('ligarEsteira: sem Acesso completo nada reabre; ligado, reabre uma vez e só depois despacha; recuperar que falha tenta de novo', async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'ligar-esteira-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(raiz, 'config'), { recursive: true });
  const acesso = (terminal) => writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'X', terminal, modulos: { desenvolvedor: true } }));
  t.mock.method(console, 'error', () => {});
  const feito = [];
  let falhas = 1;
  const esteira = { recuperar: async () => { feito.push('recuperar'); if (falhas-- > 0) throw new Error('banco'); }, tique: async () => { feito.push('tique'); }, naHora: (f) => feito.push(f ? 'liga' : 'desliga') };
  acesso(false);
  const desligar = ligarEsteira(esteira, raiz, { intervalo: 10 });
  await new Promise((ok) => setTimeout(ok, 50));
  assert.deepEqual(feito, []);
  acesso(true);
  for (let i = 0; i < 100 && !feito.includes('tique'); i++) await new Promise((ok) => setTimeout(ok, 10));
  assert.deepEqual(feito.slice(0, 4), ['recuperar', 'recuperar', 'liga', 'tique']);
  desligar();
  assert.equal(feito.at(-1), 'desliga');
});

test('ligarDespachante: liga a fila na hora com a mesma conferência do relógio e desliga os dois', async (t) => {
  const raiz = await fixture(t); let pode = null; const tiques = [];
  const esteira = { naHora: (f) => { pode = f; }, tique: () => { tiques.push(1); return 1; } };
  const desligar = ligarDespachante(esteira, raiz, { intervalo: 20 });
  assert.equal(typeof pode, 'function');
  assert.equal(pode(), true);
  await new Promise((r) => setTimeout(r, 70));
  assert.ok(tiques.length >= 1, 'o relógio de rede segue');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: false } }));
  assert.equal(pode(), false, 'módulo desligado em runtime: a fila na hora também para');
  desligar();
  assert.equal(pode, null);
  const depois = tiques.length;
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(tiques.length, depois);
});

test('sem Acesso completo (terminal: false): o Desenvolvedor aparece, explica e não roda', async (t) => {
  const raiz = await fixture(t); const chamadas = [];
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: false, claudeSemTerminal: true, modulos: { desenvolvedor: true } }));
  const tiques = [];
  assert.equal(tiqueSeLigado({ tique: () => { tiques.push(1); return 1; } }, raiz), null);
  assert.deepEqual(tiques, []);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const opcoes = await (await fetch(url + '/api/esteira/opcoes', { headers: dono })).json();
  assert.match(opcoes.semAcesso, /Acesso completo/);
  const r = await post(url, '/api/esteira/criar', dono, opcoes.csrf, { agente: 'dev', pedido: 'oi' });
  assert.equal(r.status, 409);
  assert.match((await r.json()).erro, /Acesso completo/);
  assert.deepEqual(chamadas, []);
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

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
async function comPrint(t, nome = 'c1.png') {
  const raiz = await fixture(t);
  const pasta = join(pastaEsteira(raiz), '7', 'prints'); await mkdir(pasta, { recursive: true });
  await writeFile(join(pasta, nome), PNG); await writeFile(join(pastaEsteira(raiz), '7', '.env'), 'SEGREDO=1');
  return raiz;
}

test('print: nome forjado dá 400, arquivo some dá 404, imagem boa sai com CSP sandbox e nosniff', async (t) => {
  const raiz = await comPrint(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const ver = (q) => fetch(url + '/api/esteira/print?' + q, { headers: dono });
  assert.equal((await ver('numero=7&nome=' + encodeURIComponent('../../.env'))).status, 400);
  assert.equal((await ver('numero=7&nome=' + encodeURIComponent('..\\x.png'))).status, 400);
  assert.equal((await ver('numero=7&nome=a..b.png')).status, 400);
  assert.equal((await ver('numero=7&nome=x.svg')).status, 400);
  assert.equal((await ver('numero=7&nome=.hidden.png')).status, 400);
  assert.equal((await ver('numero=..&nome=c1.png')).status, 400);
  assert.equal((await ver('numero=7&nome=c2.png')).status, 404);
  assert.equal((await ver('numero=8&nome=c1.png')).status, 404);
  const ok = await ver('numero=7&nome=c1.png');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.match(ok.headers.get('content-security-policy'), /sandbox/);
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), PNG);
});

test('print: quem deixou de ser dono dá 401, sem login não serve, módulo desligado dá 404 e a GET não cria pasta', async (t) => {
  const raiz = await comPrint(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const colab = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/api/esteira/print?numero=7&nome=c1.png', { headers: colab })).status, 401);
  assert.notEqual((await fetch(url + '/api/esteira/print?numero=7&nome=c1.png')).status, 200);
  const sem = await fixture(t, { ligado: false });
  const outro = await subir(t, { raiz: sem, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await outro.entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal((await fetch(outro.url + '/api/esteira/print?numero=7&nome=c1.png', { headers: dono })).status, 404);
  const vazia = await fixture(t);
  const terceiro = await subir(t, { raiz: vazia, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const d3 = await terceiro.entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal((await fetch(terceiro.url + '/api/esteira/print?numero=7&nome=c1.png', { headers: d3 })).status, 404);
  assert.equal(existsSync(pastaEsteira(vazia)), false);
});

test('decidir e retomar: CSRF, decisão fora de manter/descartar, e o repasse ao criarEsteira', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const corpo = { numero: 7, achado: 'R2', decisao: 'manter', texto: 'porque sim' };
  assert.equal((await post(url, '/api/esteira/decidir', dono, null, corpo)).status, 403);
  assert.equal((await post(url, '/api/esteira/retomar', dono, null, { numero: 7 })).status, 403);
  assert.equal((await post(url, '/api/esteira/decidir', dono, csrf, { ...corpo, decisao: 'talvez' })).status, 400);
  assert.equal(chamadas.length, 0);
  assert.equal((await post(url, '/api/esteira/decidir', dono, csrf, corpo)).status, 200);
  assert.equal((await post(url, '/api/esteira/retomar', dono, csrf, { numero: 7, texto: 'mude' })).status, 200);
  assert.deepEqual(chamadas, [['decidirAchado', { numero: 7, achado: 'R2', decisao: 'manter', texto: 'porque sim' }], ['retomar', { numero: 7, texto: 'mude' }]]);
});

test('card: qa, review, prints, discordâncias pendentes e podeRetomar', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'gustavocardoso/app', projeto: 'app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'travou', etapa: 'dev', volta: 1, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0 };
  const achados = [{ achado: 'R1', motivo: 'm1', local: 'a.js', texto: 't1' }, { achado: 'R2', motivo: 'm2', local: 'b.js', texto: 't2' }];
  let eventosDoBanco = [{ id: 1, card: 7, tipo: 'discordancia', dados: { achados, volta: 0 } }, { id: 2, card: 7, tipo: 'decisao', dados: { achado: 'R1' } }];
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? eventosDoBanco : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const pasta = join(pastaEsteira(raiz), '7'); await mkdir(join(pasta, 'prints'), { recursive: true });
  await writeFile(join(pasta, 'qa.md'), '## Summary\nok\n## Criteria\n- C1 [pass] Abre — evidence: viu (prints: c1*.png, sumiu.png)\n- C2 [fail] Salva — evidence: erro\n');
  await writeFile(join(pasta, 'review.md'), '## Findings\n- R1: [non-blocking] a.js — leve\n- R2: [blocking] b.js — grave\n');
  await writeFile(join(pasta, 'seguranca.md'), '## Findings\n- S1 [blocking] c.js:2 — aberto\n');
  await writeFile(join(pasta, 'prints', 'c1.png'), PNG); await writeFile(join(pasta, 'prints', 'x.svg'), '<svg/>');
  let r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.match(r.arquivos.qa, /C1 \[pass\]/); assert.match(r.arquivos.review, /R2/);
  assert.deepEqual(r.criterios.map((c) => [c.numero, c.passou, c.prints]), [[1, true, ['c1.png']], [2, false, []]]);
  assert.deepEqual(r.achados.map((a) => [a.id, a.bloqueante]), [['R1', false], ['R2', true]]);
  assert.match(r.arquivos.seguranca, /S1/); assert.deepEqual(r.achadosSeguranca.map((a) => [a.id, a.bloqueante]), [['S1', true]]);
  assert.deepEqual(r.prints, ['c1.png']);
  assert.deepEqual(r.discordancias.map((d) => [d.achado, d.motivo]), [['R2', 'm2']]);
  assert.equal(r.podeRetomar, false);
  eventosDoBanco = [...eventosDoBanco, { id: 3, card: 7, tipo: 'decisao', dados: { achado: 'R2' } }];
  r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  assert.deepEqual([r.discordancias, r.podeRetomar], [[], true]);
  assert.deepEqual(r.etapas.map((e) => e.etapa), ['grill', 'produto', 'design', 'aprovacao', 'dev', 'review', 'seguranca', 'qa', 'pr']);
});

test('print: link simbólico em prints/ dá 404 e não serve o alvo', async (t) => {
  const raiz = await comPrint(t);
  const prints = join(pastaEsteira(raiz), '7', 'prints');
  try { await symlink(join(pastaEsteira(raiz), '7', '.env'), join(prints, 'a.png')); }
  catch (e) { if (process.platform === 'win32' && /EPERM|EACCES/.test(e.code)) return t.skip('criar link simbólico exige privilégio no Windows; roda na VPS'); throw e; }
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await fetch(url + '/api/esteira/print?numero=7&nome=a.png', { headers: dono });
  assert.equal(r.status, 404);
  assert.doesNotMatch(await r.text(), /SEGREDO/);
});

test('print: prints/ ou o card como link simbólico dá 404', async (t) => {
  const raiz = await fixture(t);
  const base = pastaEsteira(raiz), fora = join(raiz, 'fora');
  await mkdir(fora, { recursive: true }); await writeFile(join(fora, 'c1.png'), PNG);
  await mkdir(join(base, '7'), { recursive: true }); await mkdir(join(base, '9'), { recursive: true });
  try { await symlink(fora, join(base, '7', 'prints'), 'dir'); await symlink(fora, join(base, '8'), 'dir'); }
  catch (e) { if (process.platform === 'win32' && /EPERM|EACCES/.test(e.code)) return t.skip('criar link simbólico exige privilégio no Windows; roda na VPS'); throw e; }
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  for (const n of [7, 8]) assert.equal((await fetch(url + `/api/esteira/print?numero=${n}&nome=c1.png`, { headers: dono })).status, 404);
});

const DESIGN = '<!doctype html><html><body><h1>Tela</h1><script>document.body.dataset.ok = 1</script></body></html>';
const linhaDoCard = (extra = {}) => ({ numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'gustavocardoso/app', projeto: 'app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'spec-para-aprovar', etapa: 'aprovacao', volta: 0, conversa: UUID, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0, ...extra });
const bancoComCard = (linha) => ({ consultar: async (sql, v) => ({ rows: /from esteira_eventos/.test(sql) ? [] : /where numero = \$1/.test(sql) ? (Number(v?.[0]) === linha.numero ? [linha] : []) : [linha] }) });
async function comDesign(t) {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const pasta = join(pastaEsteira(raiz), '7'); await mkdir(pasta, { recursive: true });
  await writeFile(join(pasta, 'design.html'), DESIGN); await writeFile(join(pasta, '.env'), 'SEGREDO=1');
  return raiz;
}

test('design: serve o design.html numa origem opaca (CSP sandbox sem allow-same-origin) e sem pedido nenhum', async (t) => {
  const raiz = await comDesign(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await fetch(url + '/api/esteira/design?numero=7', { headers: dono });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
  const csp = r.headers.get('content-security-policy');
  assert.equal(csp, "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'");
  assert.match(csp, /sandbox allow-scripts/); assert.doesNotMatch(csp, /allow-same-origin/); assert.match(csp, /default-src 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(await r.text(), DESIGN);
  // A CSP do painel volta nas outras respostas.
  assert.doesNotMatch((await fetch(url + '/api/esteira/cards', { headers: dono })).headers.get('content-security-policy'), /sandbox/);
});

test('design: a fonte do motor entra na resposta, e o arquivo no disco fica como estava', async (t) => {
  const raiz = await comDesign(t), arquivo = join(pastaEsteira(raiz), '7', 'design.html');
  const pequeno = '<!doctype html><style>@font-face{font-family:Inter;src:url(fonte:inter)}</style>';
  await writeFile(arquivo, pequeno);
  const { url, entrar } = await subir(t, { raiz, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const r = await fetch(url + '/api/esteira/design?numero=7', { headers: await entrar('gustavo', 'senha-do-gustavo-1') });
  assert.match(await r.text(), /src:url\(data:font\/woff2;base64,/);
  assert.equal(await readFile(arquivo, 'utf8'), pequeno);
});

test('design: sem o arquivo, card limpo, card que não existe ou número forjado dão 404/400', async (t) => {
  const raiz = await comDesign(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal((await fetch(url + '/api/esteira/design?numero=..', { headers: dono })).status, 400);
  const outro = await fetch(url + '/api/esteira/design?numero=8', { headers: dono });
  assert.equal(outro.status, 404);
  assert.equal((await outro.json()).erro, 'Este card não tem tela.');
  const limpo = await subir(t, { raiz, banco: bancoComCard(linhaDoCard({ limpo_em: '2026-12-09T00:00:00Z' })), esteira: esteiraFalsa([]) });
  const d2 = await limpo.entrar('gustavo', 'senha-do-gustavo-1');
  const r = await fetch(limpo.url + '/api/esteira/design?numero=7', { headers: d2 });
  assert.equal(r.status, 404);
  assert.equal((await r.json()).erro, 'Este card não tem tela.');
  const vazia = await fixture(t);
  const terceiro = await subir(t, { raiz: vazia, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const d3 = await terceiro.entrar('gustavo', 'senha-do-gustavo-1');
  const sem = await fetch(terceiro.url + '/api/esteira/design?numero=7', { headers: d3 });
  assert.equal(sem.status, 404);
  assert.equal((await sem.json()).erro, 'Este card não tem tela.');
  assert.equal(existsSync(pastaEsteira(vazia)), false);
});

test('design: quem deixou de ser dono dá 401, sem login não serve, módulo desligado dá 404', async (t) => {
  const raiz = await comDesign(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const colab = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await fetch(url + '/api/esteira/design?numero=7', { headers: colab })).status, 401);
  assert.notEqual((await fetch(url + '/api/esteira/design?numero=7')).status, 200);
  const sem = await fixture(t, { ligado: false });
  const outro = await subir(t, { raiz: sem, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const dono = await outro.entrar('gustavo', 'senha-do-gustavo-1');
  assert.equal((await fetch(outro.url + '/api/esteira/design?numero=7', { headers: dono })).status, 404);
});

test('design: design.html ou o card como link simbólico dá 404 e não serve o alvo', async (t) => {
  const raiz = await fixture(t);
  const base = pastaEsteira(raiz), fora = join(raiz, 'fora');
  await mkdir(fora, { recursive: true }); await writeFile(join(fora, 'design.html'), '<p>SEGREDO</p>');
  await mkdir(join(base, '7'), { recursive: true });
  try { await symlink(join(fora, 'design.html'), join(base, '7', 'design.html')); await symlink(fora, join(base, '8'), 'dir'); }
  catch (e) { if (process.platform === 'win32' && /EPERM|EACCES/.test(e.code)) return t.skip('criar link simbólico exige privilégio no Windows; roda na VPS'); throw e; }
  const linhas = { 7: linhaDoCard(), 8: linhaDoCard({ numero: 8 }) };
  const banco = { consultar: async (sql, v) => ({ rows: linhas[Number(v?.[0])] ? [linhas[Number(v[0])]] : [] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  for (const n of [7, 8]) {
    const r = await fetch(url + `/api/esteira/design?numero=${n}`, { headers: dono });
    assert.equal(r.status, 404);
    assert.doesNotMatch(await r.text(), /SEGREDO/);
  }
});

test('card e esperando: arquivos.design e comTela dizem se há tela, sem mandar o HTML', async (t) => {
  const raiz = await comDesign(t);
  const { url, entrar } = await subir(t, { raiz, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono });
  const texto = await r.text();
  assert.equal(JSON.parse(texto).arquivos.design, true);
  assert.doesNotMatch(texto, /<html/i);
  // designVersao: o mtime do design.html em ms; muda quando o Design reescreve a tela.
  const arquivo = join(pastaEsteira(raiz), '7', 'design.html');
  assert.equal(JSON.parse(texto).arquivos.designVersao, Math.trunc(statSync(arquivo).mtimeMs));
  utimesSync(arquivo, new Date(), new Date(Date.now() + 60_000));
  const depois = (await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json()).arquivos.designVersao;
  assert.equal(depois, Math.trunc(statSync(arquivo).mtimeMs));
  assert.notEqual(depois, JSON.parse(texto).arquivos.designVersao);
  const { itens } = await (await fetch(url + '/api/esteira/esperando', { headers: dono })).json();
  assert.deepEqual(itens.map((i) => [i.numero, i.tipo, i.comTela]), [[7, 'aprovar', true]]);
  const vazia = await fixture(t); await comAgenteDev(vazia);
  const outro = await subir(t, { raiz: vazia, banco: bancoComCard(linhaDoCard()), esteira: esteiraFalsa([]) });
  const d2 = await outro.entrar('gustavo', 'senha-do-gustavo-1');
  const semTela = (await (await fetch(outro.url + `/api/esteira/card?conversa=${UUID}`, { headers: d2 })).json()).arquivos;
  assert.equal(semTela.design, false);
  assert.equal('designVersao' in semTela, false);
  assert.deepEqual((await (await fetch(outro.url + '/api/esteira/esperando', { headers: d2 })).json()).itens.map((i) => i.comTela), [false]);
  assert.equal(existsSync(pastaEsteira(vazia)), false);
});

test('mudar: etapa fora de produto|design dá 400; sem etapa é produto; design passa adiante', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  for (const etapa of ['dev', '', null, 3]) assert.equal((await post(url, '/api/esteira/mudar', dono, csrf, { numero: 7, texto: 'x', etapa })).status, 400);
  assert.equal(chamadas.length, 0);
  assert.equal((await post(url, '/api/esteira/mudar', dono, csrf, { numero: 7, texto: 'mude o spec' })).status, 200);
  assert.equal((await post(url, '/api/esteira/mudar', dono, csrf, { numero: 7, texto: 'mude a tela', etapa: 'design' })).status, 200);
  assert.deepEqual(chamadas, [['pedirMudanca', 7, 'mude o spec', { etapa: 'produto' }], ['pedirMudanca', 7, 'mude a tela', { etapa: 'design' }]]);
});

test('comentario: ação fora de atender/ignorar dá 400, sem CSRF 403, colaborador 403; atender chama o orquestrador e o 409 passa', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const corpo = { numero: 7, id: 'rc-1', acao: 'atender' };
  assert.equal((await post(url, '/api/esteira/comentario', dono, csrf, { ...corpo, acao: 'apagar' })).status, 400);
  assert.equal((await post(url, '/api/esteira/comentario', dono, null, corpo)).status, 403);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await post(url, '/api/esteira/comentario', colab, csrf, corpo)).status, 401);
  assert.equal(chamadas.length, 0);
  assert.equal((await post(url, '/api/esteira/comentario', dono, csrf, corpo)).status, 200);
  assert.equal((await post(url, '/api/esteira/comentario', dono, csrf, { ...corpo, acao: 'ignorar' })).status, 200);
  assert.deepEqual(chamadas, [['atenderComentario', { numero: 7, id: 'rc-1' }], ['ignorarComentario', { numero: 7, id: 'rc-1' }]]);
  const jaDecidido = Object.assign(new Error('Este comentário já foi decidido.'), { status: 409 });
  const outra = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([], { atenderComentario: jaDecidido }) });
  const d2 = await outra.entrar('gustavo', 'senha-do-gustavo-1');
  const c2 = (await (await fetch(outra.url + '/api/agentes', { headers: d2 })).json()).csrf;
  const r = await post(outra.url, '/api/esteira/comentario', d2, c2, corpo);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).erro, 'Este comentário já foi decidido.');
});

test('cards, card e esperando: comentário pendente de terceiro conta como esperando você', async (t) => {
  const raiz = await fixture(t);
  const linha = (numero, estado) => ({ numero, agente: 'dev', pessoa: 'gustavo', repo: 'a/b', projeto: 'p', conta: 'pessoal', titulo: `T${numero}`, pedido: 'x', estado, etapa: 'pr', volta: 0, conversa: `00000000-0000-4000-8000-00000000000${numero}`, atualizado: '2026-12-10T00:00:00Z', sem_progresso: 0 });
  const linhas = [linha(1, 'pr-pronta'), linha(2, 'pr-pronta')];
  const banco = { consultar: async (sql, v) => {
    if (SO_EVENTOS(sql)) return { rows: [{ id: 1, card: 1, quando: 'q', tipo: 'comentario-terceiro', dados: { id: 'rc-1' } }, { id: 2, card: 2, quando: 'q', tipo: 'comentario-terceiro', dados: { id: 'rc-2' } }, { id: 3, card: 2, quando: 'q', tipo: 'comentario-ignorado', dados: { id: 'rc-2' } }] };
    if (/from esteira_cards where conversa/.test(sql)) return { rows: linhas.filter((l) => l.conversa === v[0]) };
    const estados = v.find(Array.isArray);
    return { rows: linhas.filter((l) => !estados || estados.includes(l.estado)) };
  } };
  const c = { id: 'rc-1', autor: 'fulano', texto: 't', url: 'https://github.com/a/b/pull/1#rc-1', local: '' };
  const esteira = new Proxy({}, { get: (_, nome) => async (n) => (nome === 'comentariosPendentes' ? (n === 1 ? [c] : []) : { numero: n }) });
  const { url, entrar } = await subir(t, { raiz, banco, esteira });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const { cards } = await (await fetch(url + '/api/esteira/cards', { headers: dono })).json();
  assert.deepEqual(cards.map((x) => [x.numero, x.esperandoVoce]), [[1, true], [2, false]]);
  const { itens } = await (await fetch(url + '/api/esteira/esperando', { headers: dono })).json();
  // A PR pronta sem comentário vem também (o sino a mostra); a Equipe e a barra só contam os tipos que conhecem.
  assert.deepEqual(itens.map((i) => [i.numero, i.titulo, i.tipo, i.conversa, i.agente]), [[1, 'T1', 'comentario', linhas[0].conversa, 'dev'], [2, 'T2', 'pr-pronta', linhas[1].conversa, 'dev']]);
  const um = await (await fetch(url + `/api/esteira/card?conversa=${linhas[0].conversa}`, { headers: dono })).json();
  assert.deepEqual(um.comentarios, [c]);
});

test('esperando: card em conferir entra na lista e esperandoVoce vale', async (t) => {
  const raiz = await fixture(t);
  const linha = { numero: 7, agente: 'dev', pessoa: 'gustavo', repo: 'a/b', projeto: 'p', conta: 'pessoal', titulo: 'T7', pedido: 'x', estado: 'conferir', etapa: 'review', volta: 0, conversa: '00000000-0000-4000-8000-000000000007', atualizado: '2026-12-10T00:00:00Z', motivo: 'Falta conferir no ar: C2.' };
  const banco = { consultar: async (sql, v) => {
    if (SO_EVENTOS(sql)) return { rows: [] };
    const estados = v.find(Array.isArray);
    return { rows: [linha].filter((l) => !estados || estados.includes(l.estado)).map((l) => ({ ...l, sem_progresso: 0 })) };
  } };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const { cards } = await (await fetch(url + '/api/esteira/cards', { headers: dono })).json();
  assert.deepEqual(cards.map((c) => [c.numero, c.esperandoVoce]), [[7, true]]);
  const { itens } = await (await fetch(url + '/api/esteira/esperando', { headers: dono })).json();
  assert.deepEqual(itens.map((i) => [i.numero, i.tipo]), [[7, 'conferir']]);
});

// O botão Conferido chamava uma rota que tinha o case mas não estava na lista: o servidor respondia 404 antes de chegar nela.
test('toda rota POST que o switch atende está na lista; Conferido chega na esteira', async (t) => {
  const fonte = readFileSync(new URL('./esteira.mjs', import.meta.url), 'utf8');
  const doSwitch = [...fonte.matchAll(/case "(\/api\/esteira\/[a-z-]+)":/g)].map((m) => m[1]);
  assert.ok(doSwitch.includes('/api/esteira/conferido'));
  assert.deepEqual(doSwitch.filter((r) => !ROTAS_POST_ESTEIRA.includes(r)), []);
  const raiz = await fixture(t);
  const chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const r = await post(url, '/api/esteira/conferido', dono, csrf, { numero: 6 });
  assert.equal(r.status, 200);
  assert.deepEqual(chamadas.filter(([nome]) => nome === 'conferido'), [['conferido', 6]]);
});

// O quadro novo: o que cada card diz do progresso, do modo e do tempo, a contagem da lista e quantas consultas ela faz.
const DEV_LIGADO = { grill: true, produto: true, design: true, dev: true, qa: true, review: true, seguranca: false };
async function comCards(t, linhas) {
  const raiz = await fixture(t), banco = await bancoDeTeste(t, { migrado: true }), consultas = [];
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', tipo: 'desenvolvedor', dono: 'gustavo', esteira: { etapas: DEV_LIGADO, freios: { voltas: 5, semProgresso: 2, mesmaFalha: 3, processos: 2 } } } } }));
  const numeros = [];
  for (const { eventos = [], spec, ...campos } of linhas) {
    const c = await criarCard(banco, { agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', titulo: 'T', pedido: 'x', conversa: randomUUID() });
    await mudar(banco, c.numero, campos);
    for (const [tipo, dados, min = 0] of eventos) await banco.consultar("insert into esteira_eventos (card, tipo, dados, quando) values ($1, $2, $3, $4)", [c.numero, tipo, JSON.stringify(dados ?? {}), new Date(Date.parse('2026-12-20T10:00:00Z') + min * 60_000)]);
    if (spec) { const p = join(pastaEsteira(raiz), String(c.numero)); await mkdir(p, { recursive: true }); await writeFile(join(p, 'spec.md'), spec); }
    numeros.push(c.numero);
  }
  const contado = { ...banco, consultar: (...a) => { consultas.push(a[0]); return banco.consultar(...a); } };
  const rotas = criarRotasEsteira({ raiz, banco: contado, esteira: { fase: () => null, podeParar: () => false, comentariosPendentes: async () => [] }, claudeCode: {} });
  const ler = async () => { consultas.length = 0; return { ...(await rotas.ler('/api/esteira/cards', new URLSearchParams('agente=dev'), { dono: 'gustavo' })), consultas: consultas.length }; };
  const abrir = async (numero) => rotas.ler('/api/esteira/card', new URLSearchParams({ conversa: (await lerCard(banco, numero)).conversa }), { dono: 'gustavo' });
  return { banco, ler, abrir, numeros };
}
const PLANO = '# Spec\n\n## Entregas\n\n1. A\n2. B\n3. C\n4. D\n';

test('cards: progresso, modo, tempo e a contagem; o card aberto diz o mesmo e traz o gasto por etapa', { skip: semBanco }, async (t) => {
  const { ler, abrir, numeros } = await comCards(t, [
    { estado: 'fazendo', etapa: 'dev', nivel: 'normal', tamanho: 'medio', tela: false, spec: PLANO, eventos: [['nivel', { de: null, para: 'normal', por: 'grill', motivo: 'Tela nova' }], ['concluida', { etapa: 'grill' }], ['concluida', { etapa: 'produto' }], ['etapa', { etapa: 'dev' }],
      ['gasto', { etapa: 'dev', ms: 60000, entrada: 1, cacheLido: 2, cacheEscrito: 3, saida: 4 }], ['entregas', { de: 0, ate: 1, total: 4 }], ['etapa', { etapa: 'dev' }]] },
    { estado: 'pr-pronta', etapa: 'review', nivel: 'rapida', pr: 'https://github.com/a/b/pull/1', eventos: [['pr', { pr: 'x' }]] },
    { estado: 'pr-pronta', etapa: 'review', pr: 'https://github.com/a/b/pull/2', eventos: [['pr', {}], ['comentario-terceiro', { id: 'c1' }]] },
    { estado: 'na-fila', etapa: 'dev', nivel: 'cuidadosa', eventos: [['volta', { origem: 'review', itens: ['x'] }]] },
    { estado: 'cancelado', etapa: 'grill' },
    { estado: 'feito', etapa: 'review' },
  ]);
  const r = await ler();
  assert.deepEqual(r.resumo, { prontas: 1, esperando: 1, trabalhando: 1, fila: 1 });
  const [a, b, , d, e, f] = r.cards;
  assert.ok(a.progresso.pct > 0 && a.progresso.pct < 100);
  assert.deepEqual({ ...a.progresso, pct: 0 }, { pct: 0, corrigindo: false, frase: 'Escrevendo o código, parte 2 de 4' });
  assert.deepEqual(a.modo, { nivel: 'normal', motivo: 'Tela nova', por: 'grill' });
  assert.deepEqual(a.tempo, { tipo: 'tamanho', tamanho: 'media' });
  assert.deepEqual([b.progresso, b.modo, b.tempo], [{ pct: 100, corrigindo: false, frase: 'Pronto para você ver' }, { nivel: 'rapida', motivo: null, por: null }, null]);
  assert.deepEqual([d.progresso.corrigindo, d.progresso.frase], [true, 'Na fila']);
  assert.equal(e.progresso, null, 'cancelado não tem barra');
  assert.equal(f.progresso.pct, 100);
  const um = await abrir(numeros[0]);
  assert.deepEqual([um.card.progresso, um.card.modo, um.card.tempo], [a.progresso, a.modo, a.tempo]);
  assert.deepEqual(um.gastoPorEtapa, [{ etapa: 'dev', ms: 60000, tokens: 10 }]);
});

test('cards: duas consultas na lista inteira, uma quando nada mudou; evento novo e resposta desfeita aparecem', { skip: semBanco }, async (t) => {
  const { banco, ler, numeros } = await comCards(t, Array.from({ length: 12 }, () => ({ estado: 'fazendo', etapa: 'dev', nivel: 'normal', eventos: [['etapa', { etapa: 'dev' }], ['pergunta', { id: 'p', perguntas: [] }]] })));
  await ler(); // a primeira ainda lê o histórico
  assert.equal((await ler()).consultas, 1);
  await evento(banco, numeros[3], 'resposta', { id: 'p', respostas: {} });
  let r = await ler();
  assert.equal(r.consultas, 2);
  assert.deepEqual(r.cards.filter((c) => !c.esperandoVoce).map((c) => c.numero), [numeros[3]]);
  await desfazerResposta(banco, numeros[3], 'p');
  r = await ler();
  assert.ok(r.cards.every((c) => c.esperandoVoce));
  assert.deepEqual(r.resumo, { prontas: 0, esperando: 12, trabalhando: 0, fila: 0 });
});

test('cards: com cards terminados que cheguem, o tempo vem em faixa', { skip: semBanco }, async (t) => {
  const pronto = (i) => ({ estado: 'feito', etapa: 'review', nivel: 'normal', eventos: [['etapa', { etapa: 'dev' }], ['gasto', { etapa: 'dev', ms: (20 + i) * 60_000 }, 60], ['etapa', { etapa: 'qa' }, 60], ['gasto', { etapa: 'qa', ms: 480_000 }, 70], ['pr', {}, 71]] });
  const { ler } = await comCards(t, [...Array.from({ length: 8 }, (_, i) => pronto(i)), { estado: 'na-fila', etapa: 'dev', nivel: 'normal' }]);
  const { tempo } = (await ler()).cards.at(-1);
  assert.equal(tempo.tipo, 'faixa'); assert.equal(tempo.cards, 8);
  assert.ok(tempo.min >= 25 && tempo.max <= 60 && tempo.min < tempo.max, JSON.stringify(tempo));
});

// Agentes iguais: o Parar do card vai a /api/esteira/parar (só o dono, com CSRF), não ao cancelar. O card parado diz `parado`.
test('Parar: a rota chega em esteira.parar com o número; sem CSRF, 403; o card parado pelo dono vem com parado: true', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.ok(ROTAS_POST_ESTEIRA.includes('/api/esteira/parar'));
  assert.equal((await post(url, '/api/esteira/parar', dono, null, { numero: 7 })).status, 403);
  assert.equal((await post(url, '/api/esteira/parar', dono, csrf, { numero: 7 })).status, 200);
  assert.deepEqual(chamadas.filter(([n]) => n === 'parar' || n === 'cancelar'), [['parar', 7]]);
  await comAgenteDev(raiz);
  for (const [motivo, parado] of [['Você parou o card.', true], ['3 voltas sem mudar nada', false]]) {
    const linha = { numero: 6, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'travou', etapa: 'dev', motivo, volta: 0, conversa: UUID, atualizado: '2026-12-18T22:17:54Z', sem_progresso: 0, falhas: {} };
    const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? [] : [linha] }) };
    const outro = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
    const r = await (await fetch(outro.url + `/api/esteira/card?conversa=${UUID}`, { headers: await outro.entrar('gustavo', 'senha-do-gustavo-1') })).json();
    assert.equal(r.card.parado, parado, motivo);
    assert.equal(r.card.esperandoVoce, true);
  }
});

test('card esperando conferir: todas as etapas feitas, mesmo com a etapa em dev depois de responder uma mensagem', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const linha = { numero: 6, agente: 'dev', pessoa: 'gustavo', repo: 'acme/app', conta: 'pessoal', titulo: 'T', pedido: 'x', estado: 'conferir', etapa: 'dev', volta: 3, conversa: UUID, atualizado: '2026-12-18T22:17:54Z', sem_progresso: 0, falhas: {} };
  const banco = { consultar: async (sql) => ({ rows: /from esteira_eventos/.test(sql) ? [] : [linha] }) };
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const r = await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json();
  const estados = r.etapas.filter((e) => e.estado !== 'pulada').map((e) => e.estado);
  assert.ok(estados.length > 3);
  assert.deepEqual([...new Set(estados)], ['feita']);
});

// ---- Publicar agora: pular a espera de 10 min do deploy ----
const MOTOR = 'gustavocardoso/brain-motor', COMMIT = 'c'.repeat(40), TOPO = 'd'.repeat(40);
const SOBE = new Date('2026-12-19T14:10:00Z');
// Banco de memória: o card 7 e os eventos dele; o insert grava (como o evento() de verdade).
function bancoDoPublicar({ repo = MOTOR, entrou = { commit: COMMIT, repo: MOTOR, por: 'pr' } } = {}) {
  const linha = linhaDoCard({ repo, estado: 'feito', etapa: 'pr' });
  const evs = entrou ? [{ id: 1, card: 7, tipo: 'entrou', quando: '2026-12-19T14:00:00Z', dados: entrou }] : [];
  return { evs, consultar: async (sql, v) => {
    if (/insert into esteira_eventos/.test(sql)) { evs.push({ id: evs.length + 1, card: v[0], tipo: v[1], quando: '2026-12-19T14:01:00Z', dados: JSON.parse(v[2]) }); return { rows: [{ id: evs.length }] }; }
    if (/from esteira_eventos/.test(sql)) return { rows: evs.filter((e) => Number(e.card) === Number(v[0])) };
    if (/where numero = \$1/.test(sql)) return { rows: Number(v?.[0]) === 7 ? [linha] : [] };
    return { rows: [linha] };
  } };
}
// Leitor do deploy falso: a fase dada; publicarAgora grava o pedido em `pedidos` e devolve `disparou`.
function deployFalso({ fase = 'segurando', disparou = true } = {}) {
  const d = { pedidos: [], fase };
  d.repo = async () => MOTOR;
  d.situacao = async () => (d.fase === 'segurando' ? { fase: 'segurando', sobeAs: SOBE, sha: TOPO } : { fase: d.fase, sha: TOPO });
  d.publicarAgora = async (commit) => {
    if (d.fase !== 'segurando') return { publicou: false };
    d.pedidos.push(commit); d.fase = 'subindo';
    return { publicou: true, sha: TOPO, disparou };
  };
  return d;
}
async function comPublicar(t, { banco = bancoDoPublicar(), deploy = deployFalso() } = {}) {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const { url, entrar } = await subir(t, { raiz, banco, esteira: esteiraFalsa([]), deploy });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  return { raiz, url, entrar, dono, csrf, banco, deploy, publicar: (n = 7, cab = dono) => post(url, '/api/esteira/publicar', cab, csrf, { numero: n }) };
}
const linhasDePublicar = (banco) => banco.evs.filter((e) => e.tipo === 'andamento' && /^publicar:/.test(e.dados.chave));

test('card: esperaAoVivo vem só com o commit do motor segurando; nas outras fases e em outro repo, null', async (t) => {
  const ler = async (o) => { const { url, dono } = await comPublicar(t, o); return (await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json()).esperaAoVivo; };
  assert.deepEqual(await ler({}), { sha: TOPO, sobeAs: SOBE.toISOString() });
  for (const fase of ['esperando-testes', 'testes-falharam', 'testes-nao-rodaram', 'voltou']) assert.deepEqual(await ler({ deploy: deployFalso({ fase }) }), { sha: TOPO, fase }, fase);
  for (const fase of ['subindo', 'no-ar', 'na-main']) assert.equal(await ler({ deploy: deployFalso({ fase }) }), null, fase);
  assert.equal(await ler({ banco: bancoDoPublicar({ repo: 'acme/app', entrou: { commit: COMMIT, repo: 'acme/app' } }) }), null, 'outro repo');
  assert.equal(await ler({ banco: bancoDoPublicar({ entrou: null }) }), null, 'sem commit na main');
});

test('publicar: com a espera valendo, grava o pedido, dispara e põe a linha no card uma vez só', async (t) => {
  const { publicar, banco, deploy } = await comPublicar(t);
  const r = await publicar();
  assert.equal(r.status, 200);
  const corpo = await r.json();
  assert.equal(corpo.disparou, true);
  assert.equal(corpo.card.numero, 7);
  assert.equal('aviso' in corpo, false);
  assert.deepEqual(deploy.pedidos, [COMMIT]);
  assert.deepEqual(linhasDePublicar(banco).map((e) => [e.dados.chave, e.dados.texto]), [[`publicar:${TOPO}`, 'Publicando agora, pedido do dono.']]);
  // Segundo clique (outra aba): já não há espera; nada a mais.
  const outro = await publicar();
  assert.equal(outro.status, 409);
  assert.equal((await outro.json()).erro, 'Não há nada esperando.');
  assert.deepEqual(deploy.pedidos, [COMMIT]);
  assert.equal(linhasDePublicar(banco).length, 1);
});

test('publicar: dois pedidos ao mesmo tempo no mesmo sha não repetem a linha', async (t) => {
  const deploy = deployFalso();
  deploy.publicarAgora = async () => ({ publicou: true, sha: TOPO, disparou: true }); // os dois viram a espera antes de gravar
  const { publicar, banco } = await comPublicar(t, { deploy });
  const rs = await Promise.all([publicar(), publicar()]);
  assert.deepEqual(rs.map((r) => r.status), [200, 200]);
  assert.equal(linhasDePublicar(banco).length, 1);
});

test('publicar: disparo que falha responde 200 com o aviso, e o pedido e a linha ficam', async (t) => {
  const { publicar, banco, deploy } = await comPublicar(t, { deploy: deployFalso({ disparou: false }) });
  const r = await publicar();
  assert.equal(r.status, 200);
  const corpo = await r.json();
  assert.equal(corpo.disparou, false);
  assert.equal(corpo.aviso, 'Pedido gravado. Sobe na próxima volta do relógio, em até 1 minuto.');
  assert.deepEqual(deploy.pedidos, [COMMIT]);
  assert.equal(linhasDePublicar(banco).length, 1);
});

test('publicar: sem nada segurando (subiu, falhou, outro repo, sem commit) é 409 e não grava nada; card que não existe é 404', async (t) => {
  const casos = [
    { deploy: deployFalso({ fase: 'no-ar' }) },
    { deploy: deployFalso({ fase: 'falhou' }) },
    { banco: bancoDoPublicar({ repo: 'acme/app', entrou: { commit: COMMIT, repo: 'acme/app' } }) },
    { banco: bancoDoPublicar({ entrou: null }) },
    { banco: bancoDoPublicar({ entrou: { commit: null, repo: MOTOR } }) },
  ];
  for (const caso of casos) {
    const { publicar, banco, deploy } = await comPublicar(t, caso);
    const r = await publicar();
    assert.equal(r.status, 409);
    assert.equal((await r.json()).erro, 'Não há nada esperando.');
    assert.deepEqual(deploy.pedidos, []);
    assert.equal(banco.evs.filter((e) => e.tipo === 'andamento').length, 0);
  }
  const { publicar, deploy } = await comPublicar(t);
  assert.equal((await publicar(8)).status, 404);
  assert.deepEqual(deploy.pedidos, []);
});

test('publicar: quem deixou de ser dono leva 401 e nada é gravado nem disparado; a rota está na lista de POST', async (t) => {
  assert.ok(ROTAS_POST_ESTEIRA.includes('/api/esteira/publicar'));
  const { raiz, entrar, publicar, banco, deploy } = await comPublicar(t);
  const colab = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  assert.equal((await publicar(7, colab)).status, 401);
  assert.deepEqual(deploy.pedidos, []);
  assert.equal(banco.evs.length, 1);
});

test('esforço: só o dono troca, com CSRF; a esteira recebe numero, esforco e quem pede', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/esforco', dono, null, { numero: 1, esforco: 'max' })).status, 403);
  const r = await post(url, '/api/esteira/esforco', dono, csrf, { numero: 1, esforco: 'max', modelo: 'claude-code-deepseek' });
  assert.equal(r.status, 200);
  assert.deepEqual(chamadas.filter(([n]) => n === 'trocarEsforco'), [['trocarEsforco', { numero: 1, esforco: 'max', pessoa: 'gustavo' }]]);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // rebaixada depois de entrar
  assert.equal((await post(url, '/api/esteira/esforco', colab, csrf, { numero: 1, esforco: 'max' })).status, 401);
  assert.ok(ROTAS_POST_ESTEIRA.includes('/api/esteira/esforco'));
});

// A rota com a esteira e o banco de verdade: o card de outro dono some (404), esforço fora do modelo dá 400, fechado dá 409.
test('esforço com a esteira de verdade: dono ok, outro dono 404, inválido 400, card fechado 409; o card traz os esforços', { skip: semBanco }, async (t) => {
  const raiz = await fixture(t), banco = await bancoDeTeste(t, { migrado: true }), conversas = criarConversas(async () => banco);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'trabalho', faz: 'programa', instrucoes: 'x', modelo: 'claude', contas: [], esteira: { etapas: {} } } } }));
  const esteira = criarEsteira({ raiz, banco, conversas, home: raiz, claudeCode: { rodarEtapa: async () => ({ texto: '', textos: [] }) }, sincronizar: async () => ({ status: 'feito' }), ciclo: { reposRecentes: async () => [] } });
  const { url, entrar } = await subir(t, { raiz, banco, esteira, conversas });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), outro = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const { rows: [linha] } = await banco.consultar(`insert into esteira_cards (agente, pessoa, repo, modelo, esforco, titulo, pedido, conversa, estado, etapa)
    values ('dev', 'gustavo', 'acme/app', 'claude-code', 'high', 'T', 'x', $1, 'fazendo', 'dev') returning numero`, [UUID]);
  const numero = Number(linha.numero);
  const lido = (await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json()).card;
  assert.deepEqual([lido.esforco, lido.esforcos, lido.podeTrocarEsforco], ['high', ['low', 'medium', 'high', 'xhigh', 'max'], true]);
  const ok = await post(url, '/api/esteira/esforco', dono, csrf, { numero, esforco: 'max' });
  assert.equal(ok.status, 200);
  assert.deepEqual([(await ok.json()).card.esforco], ['max']);
  const outroCsrf = (await (await fetch(url + '/api/agentes', { headers: outro })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/esforco', outro, outroCsrf, { numero, esforco: 'low' })).status, 404);
  assert.equal((await post(url, '/api/esteira/esforco', dono, csrf, { numero, esforco: 'off' })).status, 400);
  await banco.consultar("update esteira_cards set estado = 'feito' where numero = $1", [numero]);
  const fechado = await post(url, '/api/esteira/esforco', dono, csrf, { numero, esforco: 'low' });
  assert.equal(fechado.status, 409);
  assert.equal((await fechado.json()).erro, 'Este card já terminou. O esforço não muda mais.');
  const depois = (await (await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono })).json());
  assert.deepEqual([depois.card.esforco, depois.card.podeTrocarEsforco], ['max', false]);
  assert.ok(depois.andamento.some((l) => l.texto === 'Esforço trocado para Máximo; vale a partir da próxima etapa.'));
});

// ---- O quadro por agente e o popup da tarefa ----
test('/quadro: com o chat das tarefas ligado no agente vem o quadro por agente; sem ele, a página de antes', async (t) => {
  const raiz = await fixture(t); await comAgenteDev(raiz);
  const { agentes } = JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8'));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { ...agentes, novo: { ...agentes.dev, esteira: { ...agentes.dev.esteira, chat: true } } } }));
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([]) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), abrir = async (q) => (await fetch(`${url}/quadro${q}`, { headers: dono })).text();
  assert.match(await abrir('?agente=novo&tarefa=3'), /src="\/quadro-agentes\.mjs/);
  for (const q of ['', '?agente=dev', '?agente=ninguem']) { const html = await abrir(q); assert.match(html, /src="\/quadro\.js/, q); assert.doesNotMatch(html, /quadro-agentes|tarefa-popup/, q); }
});

test('card por número traz papéis, ação e o plano que o Aprovar vale, com o que a tela esconde; aprovar recusa outra versão', async (t) => {
  const raiz = await comDesign(t), pasta = join(pastaEsteira(raiz), '7'), chamadas = [], linha = linhaDoCard({ origem: UUID });
  await writeFile(join(pasta, 'spec.md'), '# Plano\n<b>cru</b>'); await writeFile(join(pasta, 'decisoes.md'), '- uma');
  await writeFile(join(pasta, 'design.html'), '<!doctype html><!-- apaga o banco --><p>ok</p>');
  const { url, entrar } = await subir(t, { raiz, banco: bancoComCard(linha), esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), token = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const ler = async () => (await fetch(url + '/api/esteira/card?numero=7', { headers: dono })).json(), d = await ler();
  assert.deepEqual([d.card.numero, d.card.papeis.map((p) => p.id), d.card.acao, d.card.origem], [7, ['pm'], { tipo: 'aprovar' }, UUID]);
  assert.equal(d.plano.spec, '# Plano\n<b>cru</b>'); assert.deepEqual(d.plano.comentariosNaTela, ['apaga o banco']); assert.match(d.plano.versao, /^[0-9a-f]{32}$/);
  for (const [q, status] of [['numero=99', 404], ['numero=7x', 400], ['numero=-1', 400], ['conversa=x', 400]]) assert.equal((await fetch(`${url}/api/esteira/card?${q}`, { headers: dono })).status, status, q);
  const aprovar = (corpo) => post(url, '/api/esteira/aprovar', dono, token, { numero: 7, ...corpo }), foram = () => chamadas.filter(([n]) => n === 'aprovar').length;
  // Nascida do chat, a versão é obrigatória; e o plano que mudou depois de aberto não passa.
  assert.equal((await aprovar({})).status, 409);
  await writeFile(join(pasta, 'spec.md'), '# Outro plano');
  const nao = await aprovar({ versao: d.plano.versao }); assert.equal(nao.status, 409); assert.match((await nao.json()).erro, /O plano mudou/);
  assert.equal(foram(), 0);
  const nova = (await ler()).plano.versao; assert.notEqual(nova, d.plano.versao);
  assert.equal((await aprovar({ versao: nova })).status, 200); assert.equal(foram(), 1);
  // A que não veio do chat segue como sempre: sem versão, aprova; com uma velha, não.
  linha.origem = null;
  assert.equal((await aprovar({})).status, 200); assert.equal((await aprovar({ versao: 'velha' })).status, 409); assert.equal(foram(), 2);
});

test('arquivos: o que a branch mudou, com as linhas; número forjado dá 400', async (t) => {
  const raiz = await comDesign(t), agentes = JSON.parse(await readFile(arquivoAgentes(raiz), 'utf8')), id = linhaDoCard().agente;
  agentes.agentes[id] = { ...agentes.agentes[id], nome: 'X', esteira: { ...agentes.agentes[id]?.esteira, chat: true } }; await writeFile(arquivoAgentes(raiz), JSON.stringify(agentes));
  const esteira = { arquivosMudados: async (n) => (n === 7 ? [{ nome: 'a.js', mais: 3, menos: 1 }] : null), recuperar: async () => {}, tique: async () => {} };
  const { url, entrar } = await subir(t, { raiz, banco: bancoComCard(linhaDoCard()), esteira });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), ler = (n) => fetch(`${url}/api/esteira/arquivos?numero=${n}`, { headers: dono });
  assert.deepEqual((await (await ler(7)).json()).arquivos, [{ nome: 'a.js', mais: 3, menos: 1 }]);
  assert.equal((await (await ler(8)).json()).arquivos, null);
  assert.equal((await ler('7;ls')).status, 400);
});

test('arrumar antes: só o dono, com CSRF e da própria origem; manda o número e o commit, chama o tique e repassa o 409', async (t) => {
  const raiz = await fixture(t), chamadas = [];
  const { url, entrar } = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa(chamadas) });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), colab = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf, corpo = { numero: 1, commit: 'abc123' };
  const rota = '/api/esteira/arrumar';
  assert.equal((await post(url, rota, dono, null, corpo)).status, 403);
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} })); // quem não é dono perde a sessão
  assert.equal((await post(url, rota, colab, csrf, corpo)).status, 401);
  assert.equal((await post(url, rota, { ...dono, origin: 'https://outro.exemplo' }, csrf, corpo)).status, 403);
  assert.equal(chamadas.length, 0);
  assert.equal((await post(url, rota, dono, csrf, corpo)).status, 200);
  assert.deepEqual(chamadas.filter(([n]) => n === 'arrumarSobras' || n === 'tique').map(([n, a]) => [n, n === 'tique' ? undefined : a]), [['arrumarSobras', corpo], ['tique', undefined]]);
  const velha = Object.assign(new Error('A PR mudou desde que você viu. Confira de novo.'), { status: 409 });
  const outra = await subir(t, { raiz, banco: bancoVazio, esteira: esteiraFalsa([], { arrumarSobras: velha }) });
  const d2 = await outra.entrar('gustavo', 'senha-do-gustavo-1');
  const r = await post(outra.url, rota, d2, (await (await fetch(outra.url + '/api/agentes', { headers: d2 })).json()).csrf, corpo);
  assert.deepEqual([r.status, (await r.json()).erro], [409, velha.message]);
});

test('conversa: a PR pronta leva só a conta e o commit do que sobrou, sem o texto do achado', async (t) => {
  const raiz = await fixture(t);
  const linha = (numero, estado) => ({ numero, agente: 'dev', pessoa: 'gustavo', repo: 'a/b', titulo: `T${numero}`, pedido: 'x', estado, etapa: 'pr', volta: 0, conversa: `00000000-0000-4000-8000-00000000000${numero}`, origem: UUID, atualizado: '2026-12-10T00:00:00Z' });
  const eventos = [4, 5].flatMap((card) => [{ id: card * 10, card, quando: 'q', tipo: 'review', dados: { commit: 'abc', achados: [{ id: 'R1', bloqueante: false, local: 'a.js:1', texto: 'segredo' }] } }, { id: card * 10 + 1, card, quando: 'q', tipo: 'pr', dados: { pr: 'x', commit: 'abc' } }]);
  const banco = { consultar: async (sql, v) => ({ rows: SO_EVENTOS(sql) ? eventos.filter((e) => v[1]?.includes?.(e.tipo)) : /from esteira_cards/.test(sql) && /origem/.test(sql) ? [linha(4, 'pr-pronta'), linha(5, 'fazendo')] : [] }) };
  const rotas = criarRotasEsteira({ raiz, banco, claudeCode: {}, esteira: {} });
  const r = await rotas.ler('/api/esteira/conversa', new URLSearchParams({ conversa: UUID }), { dono: 'gustavo' });
  assert.deepEqual(r.tarefas.map((c) => [c.numero, c.sobras]), [[4, { commit: 'abc', total: 1 }], [5, null]]);
});

// Trocar a conta do Claude, com a esteira e o banco de verdade: os campos da tela, o menu com o uso e quem pode.
test('conta: o card traz a troca e o motivo da parada; o menu lista o uso; só o dono troca, e conta que não existe é recusada', { skip: semBanco }, async (t) => {
  const raiz = await fixture(t), banco = await bancoDeTeste(t, { migrado: true }), conversas = criarConversas(async () => banco);
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: { nome: 'Dev', personagem: 'trabalho', faz: 'programa', instrucoes: 'x', modelo: 'claude', contas: [], esteira: { etapas: {} } } } }));
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { contasClaude: true, desenvolvedor: true } }));
  await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  const limites = { lidoEm: 1, janelas: { cincoHoras: { uso: 0.2, renovaEm: 2 } } };
  const claudeCode = { rodarEtapa: async () => ({ texto: '', textos: [] }), contas: async () => [{ nome: 'pessoal', estado: 'logado', limites, dica: 'x' }, { nome: 'trabalho', estado: 'expirou', limites: null }] };
  const esteira = criarEsteira({ raiz, banco, conversas, home: raiz, claudeCode, sincronizar: async () => ({ status: 'feito' }), ciclo: { reposRecentes: async () => [] } });
  const { url, entrar } = await subir(t, { raiz, banco, esteira, conversas, claudeCode });
  const dono = await entrar('gustavo', 'senha-do-gustavo-1'), outro = await entrar('ana', 'senha-da-ana-123');
  const csrf = (await (await fetch(url + '/api/agentes', { headers: dono })).json()).csrf;
  const { rows: [linha] } = await banco.consultar(`insert into esteira_cards (agente, pessoa, repo, conta, modelo, titulo, pedido, conversa, estado, etapa, motivo, retomar_em)
    values ('dev', 'gustavo', 'acme/app', 'pessoal', 'claude-code', 'T', 'x', $1, 'na-fila', 'dev', 'limite da conta pessoal', now() + interval '1 hour') returning numero`, [UUID]);
  const numero = Number(linha.numero);
  const ver = async () => { const r = await fetch(url + `/api/esteira/card?conversa=${UUID}`, { headers: dono }); const corpo = await r.json(); assert.ok(corpo.card, `${r.status} ${JSON.stringify(corpo)}`); return corpo.card; };
  const lido = await ver();
  assert.deepEqual([lido.podeTrocarConta, lido.contaParada], [true, 'limite']);
  const menu = await (await fetch(url + `/api/esteira/contas?numero=${numero}`, { headers: dono })).json();
  assert.equal(menu.atual, 'pessoal');
  assert.deepEqual(menu.contas, [{ nome: 'pessoal', estado: 'logado', limites }, { nome: 'trabalho', estado: 'expirou', limites: null }]);
  assert.equal((await fetch(url + `/api/esteira/contas?numero=${numero}`, { headers: outro })).status, 404);
  assert.equal((await post(url, '/api/esteira/conta', dono, null, { numero, conta: 'trabalho' })).status, 403);
  const outroCsrf = (await (await fetch(url + '/api/agentes', { headers: outro })).json()).csrf;
  assert.equal((await post(url, '/api/esteira/conta', outro, outroCsrf, { numero, conta: 'trabalho' })).status, 404);
  const ruim = await post(url, '/api/esteira/conta', dono, csrf, { numero, conta: 'fantasma' });
  assert.deepEqual([ruim.status, (await ruim.json()).erro], [400, 'Essa conta não existe.']);
  const ok = await post(url, '/api/esteira/conta', dono, csrf, { numero, conta: 'trabalho' });
  assert.deepEqual([ok.status, (await ok.json()).card.conta], [200, 'trabalho']);
  assert.ok(ROTAS_POST_ESTEIRA.includes('/api/esteira/conta'));
});
