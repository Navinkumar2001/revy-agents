// As três leituras da tela Monitor pelo servidor de verdade: quem entra, o que sai para cada dono, e a mesma falha uma vez só.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarServidor } from './server.mjs';
import { arquivoCrons, arquivoCronsLog, arquivoErros, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { registrarErro } from '../../ops/comum/erros.mjs';
import { registrarPasso } from '../../ops/agente/passos.mjs';
import { bancoDeTeste, semBanco } from '../../ops/testes/banco-teste.mjs';
import { gravarConversa, gravarTurnos } from '../../ops/observabilidade/leitura-fixture.mjs';

const comBanco = { skip: semBanco };
const AGORA = Date.parse('2026-12-22T15:00:00Z'); // terça, 12:00 em São Paulo
const ROTAS = ['/api/monitor', '/api/monitor/erros', '/api/monitor/turno?id=1'];
const banido = (status, message) => async () => { throw Object.assign(new Error(message), { status }); };
const SEM = banido(503, 'Banco não configurado: falta BRAIN_DB_URL no .env.');
const FORA = async () => ({ consultar: banido(503, 'Banco fora do ar. Avise o dono.') });

async function subir(t, { banco = SEM, crons = [], log = [], erros = [], modulos = { rotinas: true, rotinasEvento: true, pessoas: true }, pessoas = { ana: { dono: true }, beto: { dono: true } }, comSenhas = true } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'monitor-')), estado = join(raiz, 'openclaw'), antes = process.env.BRAIN_RAIZ;
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_RAIZ; else process.env.BRAIN_RAIZ = antes; rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  for (const d of ['config', 'estado', 'openclaw']) mkdirSync(join(raiz, d), { recursive: true });
  process.env.BRAIN_RAIZ = raiz;
  writeFileSync(join(raiz, '.env'), '');
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa', fuso: 'America/Sao_Paulo', modulos }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify(pessoas));
  writeFileSync(arquivoCrons(raiz), typeof crons === 'string' ? crons : JSON.stringify(crons));
  writeFileSync(arquivoCronsLog(raiz), log.map((l) => JSON.stringify(l)).join('\n') + '\ncortada{\n');
  for (const e of erros) assert.equal(registrarErro(raiz, { ...e, agora: Date.parse(e.quando) }), true);
  if (comSenhas) for (const p of ['ana', 'beto']) definirSenha(raiz, p, `senha-de-${p}-123`);
  const s = criarServidor({ raiz, senha: 'x', env: {}, banco, estadoOpenClaw: estado, agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, idioma = 'pt', senha = `senha-de-${usuario}-123`) => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = `${r.headers.get('set-cookie').split(';')[0]}; painel_idioma=${idioma}`;
    const pegar = async (rota) => { const x = await fetch(url + rota, { headers: { cookie } }); return { status: x.status, cache: x.headers.get('cache-control'), corpo: await x.json() }; };
    return Object.assign(async (rota) => { const x = await pegar(rota); assert.equal(x.status, 200, `${rota}: ${JSON.stringify(x.corpo)}`); return x.corpo; }, { pegar });
  };
  return { raiz, url, estado, entrar };
}
const falhou = (quando, extra = {}) => ({ quando, resultado: 'falhou', motivo: 'tempo', erro: 'O modelo demorou demais.', ...extra });
const curto = (itens) => itens.map((i) => [i.fonte, i.nome ?? i.canal, i.n]);

test('sem sessão e para quem deixou de ser dono, 401 nas três; para o dono, no-store', comBanco, async (t) => {
  const { raiz, url, entrar } = await subir(t, { banco: await bancoDeTeste(t, { migrado: true }) });
  for (const rota of ROTAS) assert.equal((await fetch(url + rota)).status, 401, rota);
  const ana = await entrar('ana'), beto = await entrar('beto');
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, beto: {} }));
  for (const rota of ROTAS) assert.equal((await beto.pegar(rota)).status, 401, rota);
  const r = await Promise.all(ROTAS.map(ana.pegar));
  assert.deepEqual(r.map((x) => [x.status, x.cache]), [[200, 'no-store'], [200, 'no-store'], [404, 'no-store']]);
  assert.equal((await ana.pegar('/api/monitor/outra')).status, 404);
});

test('sessão aberta que não é de dono nenhum: 403 nas três, sem dado', comBanco, async (t) => {
  // O login antigo (PAINEL_SENHA) abre uma sessão sem pessoa; com dois donos e sem PAINEL_DONO ela não vale por nenhum deles.
  const banco = await bancoDeTeste(t, { migrado: true });
  await gravarTurnos(banco, [falhou('2026-12-22T12:00:00Z')]);
  const { raiz, entrar } = await subir(t, { banco, comSenhas: false });
  const alguem = await entrar('dono', 'pt', 'x');
  for (const rota of ROTAS) assert.deepEqual(await alguem.pegar(rota).then((r) => [r.status, r.corpo]), [403, { erro: 'Só o dono.' }], rota);
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, beto: {} }));
  assert.equal((await alguem('/api/monitor')).total.n, 1, 'com um dono só, a mesma sessão é a dele');
});

test('valor inválido é 400; agente inventado é um período vazio', comBanco, async (t) => {
  const { entrar } = await subir(t, { banco: await bancoDeTeste(t, { migrado: true }) });
  const ana = await entrar('ana');
  for (const q of ['?periodo=2', '?periodo=7x', '?agente=../x', '?agente=Revy%20', '?dia=2026-02-30', '?dia=ontem', '/erros?periodo=0', '/erros?fonte=tudo', '/erros?agente=-', '/turno', '/turno?id=abc', '/turno?id=-1', '/turno?id=99999999999999999999']) {
    const r = await ana.pegar(`/api/monitor${q}`);
    assert.deepEqual([r.status, typeof r.corpo.erro], [400, 'string'], q);
  }
  const r = await ana('/api/monitor?agente=nunca-existiu&periodo=30');
  assert.deepEqual([r.periodo, r.total.n, r.serie.length, r.agentes], [30, 0, 30, []]);
  assert.equal((await ana('/api/monitor')).periodo, 7, 'sem período, 7 dias');
});

test('tabela vazia: as duas telas abrem, sem nada inventado', comBanco, async (t) => {
  const ana = await (await subir(t, { banco: await bancoDeTeste(t, { migrado: true }) })).entrar('ana');
  const { serie, csrf, ...r } = await ana('/api/monitor?periodo=1');
  assert.deepEqual(r, { periodo: 1, inicio: null, total: { n: 0, falhas: 0, tempo: null, p90: null, custo: null, tokens: 0 }, anterior: null, agentes: [], ferramentas: [], falhas: [], rotinas: [], fabrica: null });
  assert.deepEqual([serie.length, serie[0]], [24, { hora: 0, n: 0, falhas: 0, tempo: null, custo: 0, tokens: 0 }]);
  const e = await ana('/api/monitor/erros?periodo=7');
  assert.deepEqual([e.contagem, e.itens], [{ resposta: 0, ferramenta: 0, rotina: 0, sistema: 0 }, []]);
});

test('sem banco: a visão geral diz por quê, sem zeros; os erros mostram o que os arquivos têm', async (t) => {
  const log = [{ quando: '2026-12-21T12:00:00.000Z', id: 'manha', pessoa: 'ana', erro: 'entrega falhou' }];
  const crons = [{ id: 'manha', pessoa: 'ana', nome: 'Resumo da manhã', horario: '0 9 * * *', pedido: 'x' }];
  for (const [banco, qual] of [[SEM, 'sem'], [FORA, 'fora']]) {
    const ana = await (await subir(t, { banco, crons, log, erros: [{ quando: '2026-12-21T13:00:00Z', origem: 'timer', tipo: 'backup', frase: 'passo timer falhou' }] })).entrar('ana');
    for (const rota of ['/api/monitor', '/api/monitor/turno?id=1']) {
      const { status, corpo } = await ana.pegar(rota);
      assert.deepEqual([status, corpo.banco], [503, qual], rota);
      assert.match(corpo.erro, /banco/);
    }
    const e = await ana('/api/monitor/erros?periodo=7');
    assert.deepEqual([e.banco, e.contagem, curto(e.itens)], [qual, { resposta: 0, ferramenta: 0, rotina: 1, sistema: 1 }, [['sistema', 'timer', 1], ['rotina', 'Resumo da manhã', 1]]]);
    assert.equal(e.itens[0].erro, 'backup');
  }
});

test('dois donos: título, conversa e erro do passo só para o dono da conversa; a frase da falha vai para os dois', comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const crons = [{ id: 'dele', pessoa: 'beto', nome: 'Fila', horario: '0 9 * * *', pedido: 'PEDIDO SECRETO' }];
  const daRotina = randomUUID(), conversa = randomUUID();
  const { estado, entrar } = await subir(t, { banco, crons, log: [{ quando: '2026-12-21T12:00:00.000Z', id: 'dele', pessoa: 'beto', conversa: daRotina, erro: 'entrega falhou' }] });
  await gravarConversa(banco, { id: conversa, pessoa: 'beto', titulo: 'Demissão do Caio' }); await gravarConversa(banco, { id: daRotina, pessoa: 'beto', titulo: 'Fila de hoje' });
  const quando = '2026-12-22T12:00:00.000Z', T = Date.parse(quando);
  const [id] = await gravarTurnos(banco, [falhou(quando, { pessoa: 'beto', conversa, sessao: conversa, duracao_ms: 9000, ferramentas: [{ nome: 'Rodando um comando', n: 1, erros: 1, ms: 50 }] })]);
  for (const [ms, e] of [[0, { tipo: 'inicio' }], [5, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Rodando um comando', detalhe: 'cat demissao.txt' }], [55, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Rodando um comando', detalhe: 'cat demissao.txt', desde: T + 5, ms: 50, ok: false, saida: 'demissao.txt: não existe' }], [60, { tipo: 'texto', texto: 'Vou ver a demissão' }], [9000, { tipo: 'fim' }]]) registrarPasso(estado, conversa, e, { agora: T + ms, segredos: [] });
  const [ana, beto] = [await entrar('ana'), await entrar('beto')], rotas = ['/api/monitor', '/api/monitor/erros', `/api/monitor/turno?id=${id}`];
  const daAna = await Promise.all(rotas.map((r) => ana(r))), doBeto = await Promise.all(rotas.map((r) => beto(r)));
  const tudo = JSON.stringify(daAna);
  for (const segredo of [conversa, daRotina, 'emiss', 'Fila de hoje', 'SECRETO', 'não existe']) assert.equal(tudo.includes(segredo), false, segredo);
  assert.doesNotMatch(JSON.stringify([daAna, doBeto]), /"sessao"|SECRETO|"detalhe"|"saida"|Vou ver/);
  const base = { id, quando, agente: 'revy', motivo: 'tempo', resultado: 'falhou', duracao: 9000, erro: 'O modelo demorou demais.' }, passo = { nome: 'Rodando um comando', tipo: 'ferramenta', desde: 5, ms: 50, ok: false };
  const sem = ({ csrf, ...r }) => r;
  assert.deepEqual(sem(daAna[2]), { ...base, conversa: null, titulo: null, passos: [passo] });
  assert.deepEqual(sem(doBeto[2]), { ...base, conversa, titulo: 'Demissão do Caio', passos: [{ ...passo, erro: 'demissao.txt: não existe' }] });
  assert.deepEqual([daAna[0].falhas[0].ultimo, doBeto[0].falhas[0].ultimo], [{ id, quando, conversa: null, titulo: null }, { id, quando, conversa, titulo: 'Demissão do Caio' }]);
  assert.deepEqual([daAna[1].itens.map((i) => i.conversa), doBeto[1].itens.map((i) => i.conversa)], [[null, null, null], [conversa, conversa, daRotina]]);
  assert.equal(daAna[1].itens[0].erro, 'O modelo demorou demais.');
});

test('turno: sem o arquivo de passos a resposta aparece, com passos null; id que não existe é 404', comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const ana = await (await subir(t, { banco })).entrar('ana');
  const [id] = await gravarTurnos(banco, [falhou('2026-12-22T12:00:00Z')]);
  assert.equal((await ana(`/api/monitor/turno?id=${id}`)).passos, null);
  assert.equal((await ana.pegar(`/api/monitor/turno?id=${id + 1}`)).status, 404);
});

test('rotinas: os últimos 7 dias de cada uma, da mais velha à mais nova, seja qual for o período', comBanco, async (t) => {
  const r = (id, extra = {}) => ({ id, pessoa: 'ana', nome: `Rotina ${id}`, horario: '0 9 * * *', pedido: 'x', ...extra });
  const crons = [r('manha'), r('agenda', { agente: 'vendas' }), r('meia-hora', { horario: '*/30 * * * *' }), r('nunca'), r('parada', { ligada: false }), r('parou', { ligada: false }), r('lembrete', { horario: '30 14 25 12 *', pedido: 'Lembrete: x' })];
  const c = randomUUID(), l = (dia, id, extra) => ({ quando: `2026-12-${dia}T12:00:00.000Z`, id, pessoa: 'ana', ...extra });
  const log = [
    l('15', 'manha', { erro: 'entrega falhou' }), l('16', 'manha', { entregue: true }), l('17', 'manha', { entregue: false, motivo: 'nada a enviar' }), l('18', 'manha', { entregue: true }), l('18', 'manha', { destino: 'x', entregue: false, erro: 'entrega falhou' }), l('22', 'manha', { entregue: true }),
    l('19', 'agenda', { conversa: c, noPainel: true }), { ...l('19', 'agenda', { conversa: c, entregue: true }), quando: '2026-12-19T12:06:00.000Z' }, l('20', 'agenda', { conversa: randomUUID(), noPainel: true }), l('21', 'agenda', { item: 'i', adiado: true }),
    ...Array.from({ length: 2500 }, (_, i) => ({ quando: new Date(Date.parse('2026-12-20T03:00:00Z') + i * 60_000).toISOString(), id: 'meia-hora', pessoa: 'ana', entregue: true })),
    l('21', 'parou', { entregue: true }), l('21', 'apagada', { entregue: true }), { quando: '2026-12-21T12:00:00.000Z', tarefa: 'coleta', ok: true },
  ];
  const { entrar } = await subir(t, { banco: await bancoDeTeste(t, { migrado: true }), crons, log });
  const ana = await entrar('ana'), s = 'sem', dias = (rs) => Object.fromEntries(rs.map((x) => [x.id, x.dias]));
  const { rotinas } = await ana('/api/monitor?periodo=1');
  assert.deepEqual(rotinas[1], { id: 'agenda', nome: 'Rotina agenda', agente: 'vendas', dias: [s, s, s, 'ok', s, s, s] });
  assert.deepEqual(dias(rotinas), { manha: ['ok', 'ok', 'falhou', s, s, s, 'ok'], agenda: [s, s, s, 'ok', s, s, s], 'meia-hora': [s, s, s, s, 'ok', 'ok', s], nunca: Array(7).fill(s), parou: [s, s, s, s, s, 'ok', s] }, 'a desligada e o lembrete que não rodaram não são falta');
  assert.deepEqual((await ana('/api/monitor?periodo=30&agente=vendas')).rotinas.map((x) => x.id), ['agenda']);
  assert.equal((await ana('/api/monitor?agente=revy')).rotinas.some((x) => x.id === 'agenda'), false);
});

test('config/crons.json quebrado ou o módulo desligado não derruba a tela', comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), log = [{ quando: '2026-12-21T12:00:00.000Z', id: 'manha', pessoa: 'ana', erro: 'entrega falhou' }];
  for (const extra of [{ crons: '{quebrado' }, { crons: [{ id: 'manha', pessoa: 'ana', horario: '0 9 * * *', pedido: 'x' }], modulos: { pessoas: true } }]) {
    const ana = await (await subir(t, { banco, log, ...extra })).entrar('ana');
    assert.deepEqual((await ana('/api/monitor')).rotinas, []);
    const [item] = (await ana('/api/monitor/erros')).itens;
    assert.deepEqual([item.fonte, item.nome, item.resolver, item.alvo], ['rotina', 'manha', null, null], 'sem a tela de rotinas não há botão');
  }
});

test('erros: a mesma falha aparece uma vez só, com o botão certo', comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), h = (hora, min = 0, s = 0) => new Date(Date.UTC(2026, 11, 21, hora, min, s)).toISOString();
  const c = randomUUID();
  const crons = [{ id: 'manha', pessoa: 'ana', nome: 'Resumo da manhã', horario: '0 9 * * *', pedido: 'x', agente: 'vendas' }];
  const { entrar } = await subir(t, { banco, crons,
    log: [
      { quando: h(12), id: 'manha', pessoa: 'ana', conversa: c, noPainel: true }, { quando: h(12, 9), id: 'manha', pessoa: 'ana', conversa: c, erro: 'texto cru do motor' }, // com linha em turnos
      { quando: h(13), id: 'manha', pessoa: 'ana', erro: 'consulta ao gateway falhou' }, // com linha, sem a conversa
      { quando: h(14), id: 'manha', pessoa: 'ana', erro: 'pessoa não cadastrada' }, // nem chegou a responder
      { quando: h(2), id: 'manha', pessoa: 'ana', erro: 'não rodou, o servidor estava parado' }, // anotada horas depois
      { quando: h(15), id: 'apagada', pessoa: 'ana', erro: 'entrega falhou' },
    ],
    erros: [
      { quando: h(12, 9), pessoa: 'ana', origem: 'cron', tipo: 'cron', frase: 'texto cru do motor' }, { quando: h(13), pessoa: 'ana', origem: 'cron', tipo: 'cron', frase: 'consulta ao gateway falhou' }, { quando: h(14), pessoa: 'ana', origem: 'cron', tipo: 'cron', frase: 'pessoa removida' },
      { quando: h(11), pessoa: 'ana', origem: 'cron', tipo: 'cron', frase: 'não rodou, o servidor estava parado' }, { quando: h(15), pessoa: 'ana', origem: 'cron', tipo: 'cron', frase: 'entrega falhou' },
      { quando: h(16, 2), pessoa: 'ana', origem: 'agente', tipo: 'painel', frase: 'gateway não respondeu ao painel' }, // é a resposta das 16:00
      { quando: h(20), pessoa: 'ana', origem: 'agente', tipo: 'painel', frase: 'gateway não respondeu ao resumo da conversa' }, // não é resposta
      { quando: h(17), pessoa: 'beto', origem: 'agente', tipo: 'teto-dia', frase: 'limite de gasto do dia atingido' }, // é a das 18:00
      { quando: h(19, 0, 2), pessoa: 'ana', origem: 'tool', tipo: 'ler', frase: 'falha na tool: ENOENT /srv/segredo' }, // é a ferramenta da das 19:00
      { quando: h(21), pessoa: 'ana', origem: 'tool', tipo: 'rodar', frase: 'falha na tool: /srv/segredo' },
      { quando: h(22), origem: 'mcps', tipo: 'integracao-fora', frase: 'notion não respondeu' }, { quando: h(23), origem: 'mcps', tipo: 'integracao-fora', frase: 'linear não respondeu' },
    ] });
  const ids = await gravarTurnos(banco, [
    falhou(h(12, 1), { canal: 'rotina', rotina: 'manha', agente: 'vendas', conversa: c, motivo: 'login', erro: 'O Claude pediu login.' }),
    falhou(h(13, 0, 4), { canal: 'rotina', rotina: 'manha', agente: 'vendas', motivo: 'conexao', erro: 'Sem resposta.' }),
    falhou(h(16), { duracao_ms: 121_000, motivo: 'conexao', erro: 'O agente não conseguiu responder.' }),
    falhou(h(18), { pessoa: 'beto', canal: 'telegram', motivo: 'teto', erro: 'Limite do dia.' }),
    { quando: h(19), duracao_ms: 5000, ferramentas: [{ nome: 'Lendo as anotações', n: 3, erros: 1, ms: 9 }, { nome: 'Olhando o GitHub', n: 9, erros: 2, ms: 9 }] },
    falhou(h(10), { canal: 'fabrica', agente: 'desenvolvedor', motivo: 'limite', erro: null }),
  ]);
  const ana = await entrar('ana'), { contagem, itens } = await ana('/api/monitor/erros?periodo=7');
  assert.deepEqual(contagem, { resposta: 3, ferramenta: 3, rotina: 5, sistema: 4 });
  assert.deepEqual(curto(itens), [['sistema', 'mcps', 1], ['sistema', 'mcps', 1], ['sistema', 'tool', 1], ['sistema', 'agente', 1], ['ferramenta', 'Olhando o GitHub', 2], ['ferramenta', 'Lendo as anotações', 1], ['resposta', 'telegram', 1], ['resposta', 'painel', 1], ['rotina', 'apagada', 1], ['rotina', 'Resumo da manhã', 4], ['resposta', 'fabrica', 1]]);
  const de = (fonte, nome) => itens.find((i) => i.fonte === fonte && (i.nome ?? i.canal) === nome);
  assert.deepEqual(de('rotina', 'Resumo da manhã'), { fonte: 'rotina', agente: 'vendas', canal: 'rotina', nome: 'Resumo da manhã', motivo: null, erro: 'Falhou: pessoa não cadastrada', n: 4, primeira: h(2), ultima: h(14), turnos: [ids[1], ids[0]], conversa: null, resolver: 'rotina', alvo: 'manha', rotina: 'manha' });
  assert.deepEqual([de('rotina', 'apagada').erro, de('rotina', 'apagada').alvo, de('rotina', 'apagada').resolver, de('rotina', 'apagada').rotina], ['Falhou: entrega falhou', null, null, null]);
  assert.deepEqual([de('resposta', 'painel'), de('resposta', 'telegram'), de('resposta', 'fabrica')].map((i) => [i.n, i.resolver, i.alvo]), [[1, 'conexao', null], [1, 'limite', null], [1, 'limite', null]]);
  assert.deepEqual([de('ferramenta', 'Olhando o GitHub').resolver, de('ferramenta', 'Olhando o GitHub').alvo, de('ferramenta', 'Lendo as anotações').resolver], ['conexao', 'github', null]);
  assert.deepEqual(de('sistema', 'mcps'), { fonte: 'sistema', agente: null, canal: 'sistema', nome: 'mcps', motivo: null, erro: 'linear não respondeu', n: 1, primeira: h(23), ultima: h(23), turnos: [], conversa: null, resolver: 'conexao', alvo: null });
  assert.deepEqual([de('sistema', 'tool').erro, de('sistema', 'agente').erro], ['rodar', 'gateway não respondeu ao resumo da conversa'], 'a frase da ferramenta pode ter conteúdo: sai só qual foi');
  assert.doesNotMatch(JSON.stringify(itens), /segredo|texto cru/);

  const so = await ana('/api/monitor/erros?periodo=7&fonte=rotina');
  assert.deepEqual([so.contagem, so.itens.map((i) => i.fonte)], [contagem, ['rotina', 'rotina']], 'a contagem não muda com a fonte');
  const vendas = await ana('/api/monitor/erros?periodo=7&agente=vendas');
  assert.deepEqual([vendas.contagem, curto(vendas.itens)], [{ resposta: 0, ferramenta: 0, rotina: 4, sistema: 0 }, [['rotina', 'Resumo da manhã', 4]]]);
  assert.deepEqual((await ana('/api/monitor/erros?periodo=1')).contagem, { resposta: 0, ferramenta: 0, rotina: 0, sistema: 0 }, 'ontem não é hoje');
});

test('rotina que falhou: o botão segue o motivo da falha mais nova, e o id da rotina vai sempre', comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), f = (nome, erros = 1) => ({ nome, n: 3, erros, ms: 1 });
  const casos = {
    login: [{ motivo: 'login' }, ['login', null]], limite: [{ motivo: 'limite' }, ['limite', null]], teto: [{ motivo: 'teto' }, ['limite', null]],
    tempo: [{ motivo: 'tempo' }, ['rotina', 'tempo']], modelo: [{ motivo: 'modelo' }, ['rotina', 'modelo']], outro: [{ motivo: null }, ['rotina', 'outro']],
    rede: [{ motivo: 'conexao' }, ['conexao', null]],
    github: [{ motivo: 'conexao', ferramentas: [f('Olhando o GitHub'), f('Mexendo no GitHub'), f('Lendo arquivos'), f('Olhando o Linear', 0)] }, ['conexao', 'github']],
    varios: [{ motivo: 'conexao', ferramentas: [f('Olhando o GitHub'), f('Olhando o Linear')] }, ['conexao', null]],
    correio: [{ motivo: 'conexao', ferramentas: [f('Olhando o GitHub'), f('Lendo o e-mail')] }, ['conexao', null]],
  };
  const crons = Object.keys(casos).map((id) => ({ id, pessoa: 'ana', horario: '0 9 * * *', pedido: 'x' }));
  const { entrar } = await subir(t, { banco, crons });
  await gravarTurnos(banco, [...Object.entries(casos).map(([rotina, [extra]]) => falhou('2026-12-21T12:00:00Z', { canal: 'rotina', rotina, ...extra })), falhou('2026-12-21T12:00:00Z', { canal: 'rotina', rotina: 'apagada', motivo: 'login' }), falhou('2026-12-20T12:00:00Z', { canal: 'rotina', rotina: 'tempo', motivo: 'login' })]);
  const { itens } = await (await entrar('ana'))('/api/monitor/erros?fonte=rotina'), por = Object.fromEntries(itens.map((i) => [i.nome, i]));
  for (const [id, [, esperado]] of Object.entries(casos)) assert.deepEqual([por[id].resolver, por[id].alvo, por[id].rotina], [...esperado, id], id);
  assert.deepEqual([por.apagada.resolver, por.apagada.alvo, por.apagada.rotina], ['login', null, null], 'a que não existe mais não abre, mas o login ainda se resolve');
});

test('a resposta de uma rotina que tentou de novo na mesma conversa conta como uma execução', comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), c = randomUUID();
  const { entrar } = await subir(t, { banco, crons: [{ id: 'manha', pessoa: 'ana', horario: '0 9 * * *', pedido: 'x' }], log: [{ quando: '2026-12-22T12:00:00.000Z', id: 'manha', pessoa: 'ana', conversa: c, noPainel: true }, { quando: '2026-12-22T12:30:00.000Z', id: 'manha', pessoa: 'ana', conversa: c, erro: 'parou no meio' }] });
  await gravarConversa(banco, { id: c });
  const ids = await gravarTurnos(banco, [1, 9].map((m) => falhou(`2026-12-22T12:0${m}:00.000Z`, { canal: 'rotina', rotina: 'manha', conversa: c })));
  const { itens: [i], contagem } = await (await entrar('ana'))('/api/monitor/erros?periodo=1');
  assert.deepEqual([contagem.rotina, i.n, i.turnos, i.conversa], [1, 1, ids.reverse(), c]);
  assert.deepEqual([i.motivo, i.erro], ['tempo', 'O modelo demorou demais.'], 'vale a frase que a pessoa viu, não a do log');
});

test('em inglês só a frase do erro é traduzida: o motivo é código, e o título e o nome são da pessoa', comBanco, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true }), conversa = randomUUID();
  const { entrar } = await subir(t, { banco, crons: [{ id: 'manha', pessoa: 'ana', nome: 'Falhou', horario: '0 9 * * *', pedido: 'x' }], log: [{ quando: '2026-12-21T12:00:00.000Z', id: 'manha', pessoa: 'ana', erro: 'entrega falhou' }], erros: [{ quando: '2026-12-20T12:00:00Z', origem: 'mcps', tipo: 'integracao-fora', frase: 'linear não respondeu' }, { quando: '2026-12-20T11:00:00Z', origem: 'agente', tipo: 'teto-tools', frase: 'limite de chamadas de tool do turno atingido' }] });
  await gravarConversa(banco, { id: conversa, titulo: 'Texto inválido.' });
  const [id] = await gravarTurnos(banco, [falhou('2026-12-22T12:00:00Z', { conversa, motivo: 'modelo', erro: 'O agente não conseguiu responder. Tente novamente.' })]);
  const ana = await entrar('ana', 'en');
  const { itens } = await ana('/api/monitor/erros');
  assert.deepEqual(itens.map((i) => i.erro), ["The agent couldn't reply. Try again.", "Failed: the message couldn't be delivered", "linear didn't respond", 'tool call limit for one answer reached']);
  assert.deepEqual([itens[0].motivo, itens[1].nome], ['modelo', 'Falhou']);
  const turno = await ana(`/api/monitor/turno?id=${id}`);
  assert.deepEqual([turno.motivo, turno.titulo, turno.erro], ['modelo', 'Texto inválido.', "The agent couldn't reply. Try again."]);
  assert.equal((await ana('/api/monitor')).falhas[0].motivo, 'modelo');
  // As frases que quem grava usa quando a falha não tem uma própria (ops/observabilidade/turnos.mjs).
  const frases = ['O modelo chegou ao limite de uso.', 'O modelo recusou o acesso.', 'O modelo não conseguiu responder.', 'O modelo demorou demais.', 'A conexão com o modelo caiu.', 'O limite de gasto do dia acabou.', 'O agente não conseguiu responder.'];
  await gravarTurnos(banco, frases.map((erro) => falhou('2026-12-22T13:00:00Z', { erro })));
  assert.deepEqual((await ana('/api/monitor/erros?fonte=resposta')).itens.filter((i) => frases.includes(i.erro)), []);
  for (const q of ['?periodo=3', '?dia=x', '/erros?fonte=x', '/turno?id=x', `/turno?id=${id + 1}`]) assert.doesNotMatch((await ana.pegar(`/api/monitor${q}`)).corpo.erro, /[ãçíáéó]|inválid/, q);
  const semBancoEn = await (await subir(t, { banco: SEM })).entrar('ana', 'en');
  assert.match((await semBancoEn.pegar('/api/monitor')).corpo.erro, /database/);
});
