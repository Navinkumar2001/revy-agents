// O agente novo se apresenta: a marca "falta se apresentar", a primeira fala escondida (só uma vez, nos dois motores) e a
// proposta de rotina que o agente escreve na fala (bloco ```rotina) virando proposta na fila, ligada ao agente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { preferenciasDe } from './perfil.mjs';
import { comFormatoDoPainel, pedidoDeApresentacao, semFormatoDoPainel } from './apresentacao.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { usarFila, pendentes, proporCron } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';

const T = Date.parse('2026-12-12T15:00:00Z');
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ROTINA = '```rotina\n' + JSON.stringify({ nome: 'Notícias de IA', horario: '0 8 * * 1-5', pedido: 'Resumir as notícias de IA do dia' }) + '\n```';

async function subir(t, { resposta = () => 'Oi, Ana! Quero acertar o formato.', falhar = false } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'apresenta-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  const base = { personagem: 'financas', contas: [] };
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    novo: { ...base, nome: 'Notícias', faz: 'Traz as notícias de IA', instrucoes: 'Seja breve', criadoEm: '2026-12-12T10:00:00.000Z', faltaSeApresentar: true },
    novo2: { ...base, nome: 'Outro', faz: 'x', instrucoes: '', criadoEm: '2026-12-12T11:00:00.000Z', faltaSeApresentar: true },
    antigo: { ...base, nome: 'Antigo', faz: 'x', instrucoes: '', criadoEm: '2026-12-01T10:00:00.000Z' },
  } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  usarFila(raiz, filaEmMemoria());
  const envios = [], claude = [], registros = [], existentes = new Set();
  const agente = { estado: () => ({ dono: 'ana', disponivel: true }), andamento: () => [], falhas: () => [], cancelar: () => true,
    enviar: async (a) => { envios.push(a); if (falhar) throw Object.assign(new Error('gateway caiu'), { status: 502 }); return { mensagem: resposta(a), custo: null, modelo: a.escolha?.modelo, uso: null }; } };
  const claudeCode = { estado: async () => ({ estado: 'logado', dica: '' }), contas: async () => [], escrita: () => false, navegador: () => 'nenhum', listarNavegadores: async () => [], andamento: () => [], cancelar: () => true, falhas: () => [],
    enviar: async (a) => { claude.push(a); return { mensagem: resposta(a), custo: null, modelo: 'claude-code', uso: null }; } };
  const conversas = { donaDe: async () => 'ana', daPessoa: async (id) => (existentes.has(id) ? { id, agente: 'novo' } : null), registrar: async (q, c) => { registros.push(c); return {}; }, salvar: async (q, c) => ({ id: c.id }), listar: async () => [], ocultar: async () => ({}) };
  const s = criarServidor({ raiz, senha: 'x', agora: () => T, regenerarConfig: async () => {}, env: { OPENCODE_API_KEY: 'k' }, agente, claudeCode, conversas, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, push: { avisar: async () => ({}), chavePublica: () => 'k' } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = e.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await fetch(url + '/api/agente', { headers: { cookie } })).json()).csrf;
  const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  const get = (rota) => fetch(url + rota, { headers: { cookie } });
  const marcas = () => JSON.parse(readFileSync(arquivoAgentes(raiz), 'utf8')).agentes;
  return { raiz, envios, claude, registros, post, get, marcas, existentes };
}

test('a instrução do painel vai a todo agente com o fim do turno: só os testes da área e nada em segundo plano depois da resposta', () => {
  const pedido = comFormatoDoPainel('corrige o card');
  const instrucao = pedido.slice(0, pedido.indexOf('[Mensagem do dono]'));
  assert.match(instrucao, /nunca a suíte inteira \(`npm test`/);
  assert.match(instrucao, /Nada roda depois da sua resposta/);
  assert.match(instrucao, /quando terminar, eu faço/);
  assert.ok(pedido.endsWith('[Mensagem do dono]\ncorrige o card'));
});

test('semFormatoDoPainel desfaz comFormatoDoPainel; texto sem a instrução volta como veio', () => {
  for (const t of ['oi', '', 'duas\nlinhas\n\ncom parágrafo', 'cito [Mensagem do dono]\nno meio', '[Instrução do painel, não é do dono] escrito à mão'])
    assert.equal(semFormatoDoPainel(comFormatoDoPainel(t)), t, JSON.stringify(t));
  for (const t of ['oi', '[Instrução do painel, não é do dono] escrito à mão', '[Instrução do painel, não é do dono]\nsem a marca do dono', undefined, null])
    assert.equal(semFormatoDoPainel(t), t, JSON.stringify(t));
});

test('/api/agentes diz quem falta se apresentar', async (t) => {
  const s = await subir(t);
  const { agentes } = await (await s.get('/api/agentes')).json();
  assert.equal(agentes.find((a) => a.id === 'novo').faltaSeApresentar, true);
  assert.equal(agentes.find((a) => a.id === 'antigo').faltaSeApresentar, undefined);
  assert.equal(agentes.find((a) => a.id === 'revy').faltaSeApresentar, undefined);
});

test('apresentação pelo gateway: pedido escondido com o que o dono escreveu, marca tirada, só a fala é gravada, segunda vez 409', async (t) => {
  const s = await subir(t);
  const r = await s.post('/api/agente/mensagem', { conversa: ID(1), agente: 'novo', apresentacao: true, modelo: 'opencode-go/deepseek-v4.1-flash', esforco: 'max' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).mensagem, 'Oi, Ana! Quero acertar o formato.');
  assert.equal(s.envios.length, 1);
  const texto = s.envios[0].texto;
  assert.match(texto, /Notícias/); assert.match(texto, /Traz as notícias de IA/); assert.match(texto, /Seja breve/); assert.match(texto, /Ana/);
  assert.match(texto, /opcoes/); assert.match(texto, /rotina/); assert.match(texto, /Mensagem do dono/);
  assert.equal(s.envios[0].entrada, 'ana--novo');
  assert.deepEqual(s.registros[0].mensagens.map((m) => m.role), ['assistant']);
  assert.equal(s.marcas().novo.faltaSeApresentar, undefined);
  assert.equal(s.marcas().novo2.faltaSeApresentar, true);
  const de_novo = await s.post('/api/agente/mensagem', { conversa: ID(2), agente: 'novo', apresentacao: true });
  assert.equal(de_novo.status, 409); assert.equal(s.envios.length, 1);
});

test('apresentação pelo Claude Code usa o mesmo caminho e o mesmo pedido', async (t) => {
  const s = await subir(t);
  const r = await s.post('/api/claude-code/mensagem', { conversa: ID(3), agente: 'novo2', apresentacao: true, modelo: 'claude-code', esforco: 'high' });
  assert.equal(r.status, 200);
  assert.match(s.claude[0].texto, /Outro/);
  assert.deepEqual(s.registros[0].mensagens.map((m) => m.role), ['assistant']);
  assert.equal(s.marcas().novo2.faltaSeApresentar, undefined);
});

test('Revy e agente antigo não se apresentam; a mensagem comum segue gravando as duas falas', async (t) => {
  const s = await subir(t);
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(4), apresentacao: true })).status, 400);
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(5), agente: 'antigo', apresentacao: true })).status, 409);
  assert.equal(s.envios.length, 0);
  await s.post('/api/agente/mensagem', { conversa: ID(6), agente: 'antigo', texto: 'oi' });
  assert.deepEqual(s.registros[0].mensagens.map((m) => m.role), ['user', 'assistant']);
});

test('fala que falhou devolve a marca: a próxima abertura tenta de novo', async (t) => {
  const s = await subir(t, { falhar: true });
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(7), agente: 'novo', apresentacao: true })).status, 502);
  assert.equal(s.marcas().novo.faltaSeApresentar, true);
});

test('bloco rotina na fala vira proposta pendente do agente (sem criar nada), uma só vez; a conversa lê pelo GET', async (t) => {
  const s = await subir(t, { resposta: () => `Proponho esta rotina.\n${ROTINA}` });
  await s.post('/api/agente/mensagem', { conversa: ID(8), agente: 'novo', texto: 'às 8h' });
  await s.post('/api/agente/mensagem', { conversa: ID(8), agente: 'novo', texto: 'pode ser' });
  const fila = await pendentes(s.raiz);
  assert.equal(fila.length, 1);
  assert.equal(fila[0].tipo, 'cron'); assert.equal(fila[0].agente, 'novo'); assert.equal(fila[0].pessoa, 'ana');
  assert.equal(fila[0].horario, '0 8 * * 1-5'); assert.equal(fila[0].nome, 'Notícias de IA');
  const l = await (await s.get('/api/agentes/rotinas?id=novo')).json();
  assert.deepEqual(l.pendentes.map((p) => p.id), [fila[0].id]);
  assert.match(l.pendentes[0].quandoTexto, /8/);
  assert.deepEqual(l.criadas, []);
  assert.deepEqual((await (await s.get('/api/agentes/rotinas?id=antigo')).json()).pendentes, []);
  // Decidir pela rota que o sino usa tira da lista do agente e a rotina aparece como criada.
  assert.equal((await s.post('/api/fila/aprovar', { id: fila[0].id })).status, 200);
  const depois = await (await s.get('/api/agentes/rotinas?id=novo')).json();
  assert.deepEqual(depois.pendentes, []); assert.equal(depois.criadas.length, 1); assert.equal(depois.criadas[0].nome, 'Notícias de IA');
});

test('rotina por evento do agente mostra o nome dele, não o id', async (t) => {
  const s = await subir(t);
  await writeFile(join(s.raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { rotinasEvento: true } }));
  await proporCron(s.raiz, { pessoa: 'ana', agente: 'novo', gatilho: { tipo: 'github', alvo: 'prs', consulta: 'repo:a/b is:open review-requested:@me' }, executor: { tipo: 'agente' }, pedido: 'olhar as PRs', agora: T });
  const l = await (await s.get('/api/agentes/rotinas?id=novo')).json();
  assert.deepEqual(l.pendentes[0].evento.find(([r]) => r === 'Quem faz'), ['Quem faz', 'o agente Notícias']);
  assert.equal(l.pendentes[0].executorTipo, 'agente');
});

test('bloco rotina malformado não propõe nada, no agente nem na Revy', async (t) => {
  const s = await subir(t, { resposta: () => '```rotina\n{"horario":"não é cron","pedido":"x"}\n```' });
  await s.post('/api/agente/mensagem', { conversa: ID(9), agente: 'novo', texto: 'oi' });
  await s.post('/api/agente/mensagem', { conversa: ID(10), texto: 'oi' });
  assert.equal((await pendentes(s.raiz)).length, 0);
});

// Agentes iguais: a Revy também escreve o bloco. A rotina dela roda com shell, então o bloco segue o mesmo caminho do
// propor_cron dela: proposta pendente, sem `agente`, que só o Criar do dono (a aprovação da fila) cria. Nada é criado direto.
test('bloco rotina na conversa da Revy vira proposta pendente da Revy; só a aprovação da fila cria', async (t) => {
  const s = await subir(t, { resposta: () => `Posso deixar isso rodando.\n\n${ROTINA}` });
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(10), texto: 'me mande as notícias' })).status, 200);
  const fila = await pendentes(s.raiz);
  assert.equal(fila.length, 1);
  assert.equal(fila[0].tipo, 'cron'); assert.equal(fila[0].pessoa, 'ana'); assert.equal(fila[0].agente, undefined, 'a Revy é a rotina sem agente');
  assert.equal(existsSync(join(s.raiz, 'config', 'crons.json')) && readFileSync(join(s.raiz, 'config', 'crons.json'), 'utf8').includes('Resumir as notícias'), false, 'nada criado sem o Criar');
  const antes = await (await s.get('/api/agentes/rotinas?id=revy')).json();
  assert.equal(antes.pendentes.length, 1); assert.deepEqual(antes.criadas, []);
  assert.deepEqual((await (await s.get('/api/agentes/rotinas?id=novo')).json()).pendentes, [], 'a proposta da Revy não aparece no agente');
  // A mesma proposta de novo não duplica (igual à do propor_cron que já espera).
  await s.post('/api/agente/mensagem', { conversa: ID(10), texto: 'de novo' });
  assert.equal((await pendentes(s.raiz)).length, 1);
  assert.equal((await s.post('/api/fila/aprovar', { id: fila[0].id })).status, 200);
  const depois = await (await s.get('/api/agentes/rotinas?id=revy')).json();
  assert.deepEqual(depois.pendentes, []); assert.equal(depois.criadas.length, 1); assert.equal(depois.criadas[0].nome, 'Notícias de IA');
});

test('o formato dos blocos vai só na mensagem enviada ao agente pelo painel, não na gravada nem fora do painel', async (t) => {
  const s = await subir(t);
  await s.post('/api/agente/mensagem', { conversa: ID(11), agente: 'antigo', texto: 'oi' });
  assert.match(s.envios[0].texto, /```opcoes/); assert.match(s.envios[0].texto, /oi$/);
  assert.equal(s.registros[0].mensagens[0].texto, 'oi');
  // A Revy recebe o mesmo formato (agentes iguais); a gravada continua só o texto dela.
  await s.post('/api/agente/mensagem', { conversa: ID(12), texto: 'oi da Revy' });
  assert.match(s.envios[1].texto, /```opcoes/); assert.match(s.envios[1].texto, /```rotina/); assert.equal(semFormatoDoPainel(s.envios[1].texto), 'oi da Revy');
  assert.equal(s.registros[1].mensagens[0].texto, 'oi da Revy');
  const md = readFileSync(new URL('../../ops/pessoas/pessoa.mjs', import.meta.url), 'utf8');
  assert.ok(!md.includes('FORMATO_DA_FALA'));
});

test('no máximo 2 propostas do agente esperando; a terceira é ignorada', async (t) => {
  const tres = [1, 2, 3].map((n) => '```rotina\n' + JSON.stringify({ horario: `0 ${n} * * *`, pedido: `Pedido ${n}` }) + '\n```').join('\n');
  const s = await subir(t, { resposta: () => tres });
  await s.post('/api/agente/mensagem', { conversa: ID(13), agente: 'novo', texto: 'oi' });
  await s.post('/api/agente/mensagem', { conversa: ID(13), agente: 'novo', texto: 'de novo' });
  assert.deepEqual((await pendentes(s.raiz)).map((p) => p.pedido).sort(), ['Pedido 1', 'Pedido 2']);
});

test('apresentação: conversa inválida ou já existente não gasta a marca; reivindicação velha sem fala vale de novo', async (t) => {
  const s = await subir(t);
  assert.equal((await s.post('/api/agente/mensagem', { conversa: 'abc', agente: 'novo', apresentacao: true })).status, 400);
  s.existentes.add(ID(14));
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(14), agente: 'novo', apresentacao: true })).status, 409);
  assert.equal(s.marcas().novo.apresentacaoIniciadaEm, undefined);
  const antigas = s.marcas(); antigas.novo.apresentacaoIniciadaEm = new Date(T - 11 * 60 * 1000).toISOString();
  await writeFile(arquivoAgentes(s.raiz), JSON.stringify({ agentes: antigas }));
  assert.equal((await s.post('/api/agente/mensagem', { conversa: ID(15), agente: 'novo', apresentacao: true })).status, 200);
  assert.equal(s.marcas().novo.faltaSeApresentar, undefined);
});

test('criar com a IA escolhida guarda a preferência da pessoa para esse agente; escolha torta não derruba o criar', async (t) => {
  const s = await subir(t), dados = { nome: 'Agente Qualquer', personagem: 'agenda', faz: 'x', instrucoes: '', contas: [] };
  const criado = await (await s.post('/api/agentes/criar', { dados, escolha: { agente: 'outro', modelo: 'claude-code:opus', esforco: 'high' } })).json();
  assert.deepEqual(preferenciasDe(s.raiz, 'ana').escolhas, { [criado.id]: { modelo: 'claude-code:opus', esforco: 'high' } });
  const torta = await s.post('/api/agentes/criar', { dados: { ...dados, nome: 'Outro' }, escolha: { modelo: '<b>' } });
  assert.equal(torta.status, 200);
  assert.deepEqual(Object.keys(preferenciasDe(s.raiz, 'ana').escolhas), [criado.id]);
});

test('criar com modelo "secretaria" deixa a proposta "Resumo da manhã, seg-sex 08:00" na fila; sem modelo, nenhuma', async (t) => {
  const s = await subir(t);
  const dados = { nome: 'Secretária', personagem: 'agenda', faz: 'x', instrucoes: '', contas: [] };
  const sem = await s.post('/api/agentes/criar', { dados: { ...dados, nome: 'Sem modelo' } });
  assert.equal(sem.status, 200); assert.equal((await pendentes(s.raiz)).length, 0);
  const r = await s.post('/api/agentes/criar', { dados, modelo: 'secretaria' });
  assert.equal(r.status, 200);
  const corpo = await r.json();
  const fila = await pendentes(s.raiz);
  assert.equal(fila.length, 1);
  assert.equal(fila[0].tipo, 'cron'); assert.equal(fila[0].agente, corpo.id); assert.equal(fila[0].pessoa, 'ana');
  assert.equal(fila[0].horario, '0 8 * * 1-5'); assert.equal(fila[0].pedido, 'Resumo da manhã');
  assert.equal(fila[0].nome, 'Resumo da manhã');
  const l = await (await s.get(`/api/agentes/rotinas?id=${corpo.id}`)).json();
  assert.deepEqual(l.pendentes.map((p) => p.id), [fila[0].id]);
  // Lembretes não tem rotina; modelo que não existe também não propõe.
  await s.post('/api/agentes/criar', { dados: { ...dados, nome: 'Lembretes' }, modelo: 'lembretes' });
  await s.post('/api/agentes/criar', { dados: { ...dados, nome: 'Outro' }, modelo: 'nao-existe' });
  assert.equal((await pendentes(s.raiz)).length, 1);
});

test('a primeira fala do agente novo é pedida no idioma da pessoa', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'apresenta-en-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config', 'perfis'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, zoe: {} }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { horta: { nome: 'Horta', personagem: 'financas', contas: [], faz: 'Rega', instrucoes: '', criadoEm: '2026-12-12T10:00:00.000Z' } } }));
  await writeFile(join(raiz, 'config', 'perfis', 'zoe.json'), JSON.stringify({ idioma: 'en' }));
  assert.match(pedidoDeApresentacao(raiz, 'ana', 'horta'), /Faça assim, em português, com tom natural/);
  assert.match(pedidoDeApresentacao(raiz, 'zoe', 'horta'), /Faça assim, em inglês, com tom natural/);
});
