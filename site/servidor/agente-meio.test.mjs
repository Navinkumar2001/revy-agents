// A mensagem que o dono manda com o turno do gateway em curso (agente.mjs, mensagemNoMeio e vigiarMeio): vai ao turno, a
// leitura vem da transcrição do gateway (aqui, `lerMeio` falso), o passo `lida` corta o turno, o lembrete vai uma vez à calada
// e o turno curto do fim responde a que ficou sem resposta. O `perguntar` falso faz o papel do gateway e do plugin: chama
// meio.abrir com o controle e grava os passos como o plugin gravaria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarAgente } from './agente.mjs';
import { CONTINUE_O_TRABALHO, CUTUCADA, NADA_A_FAZER, OUVIU_NO_MEIO_GATEWAY, PULOU_PARA_O_MEIO, RESPONDA_O_MEIO } from './meio-do-turno.mjs';
import { lerPassos, registrarPasso } from '../../ops/agente/passos.mjs';
import { trocaDoTurno } from './troca-do-turno.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const CONVERSA = '5d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(cond, ms = 3000) { for (const fim = Date.now() + ms; Date.now() < fim; await esperar(5)) if (await cond()) return; throw new Error('não aconteceu a tempo'); }

async function montar(t, { ouve = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'agente-meio-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  const estado = join(raiz, 'estado-gw');
  const consumidas = new Map(); // o que o gateway já pôs no turno: id -> { conduzida }
  const enviadas = [], retiradas = [], turnos = [];
  let roteiro = null;
  const passo = (e) => registrarPasso(estado, CONVERSA, e);
  const perguntar = async (pessoa, texto, conversa, sinal, escolha, entrada, { meio } = {}) => {
    turnos.push({ texto, meio: Boolean(meio) });
    if (!meio) return roteiro.curto?.(texto) ?? 'curto';
    const controle = {
      enviar: async (tx, id) => { enviadas.push({ texto: tx, id }); await roteiro.naIda?.(); return true; },
      retirar: async (id) => { retiradas.push(id); return true; },
    };
    try {
      passo({ tipo: 'inicio' });
      meio.abrir(controle);
      return await roteiro.rodar({ passo, controle, enviadas, consumidas, texto, vez: turnos.filter((x) => x.meio).length });
    } finally { roteiro.antesDoFechar?.(); await meio.fechar(); }
  };
  if (ouve) perguntar.ouveNoMeio = true;
  const ag = criarAgente({ raiz, perguntar, env: { OPENCODE_API_KEY: 'x' }, estadoPassos: () => estado, segredos: () => [],
    lerMeio: async ({ ids }) => new Map(ids.filter((id) => consumidas.has(id)).map((id) => [id, consumidas.get(id)])), intervaloDoMeio: 5 });
  return { ag, estado, enviadas, retiradas, turnos, consumidas, usar: (r) => { roteiro = r; } };
}
const eventos = (estado) => lerPassos(estado, CONVERSA, 0).eventos;
const ferramenta = (passo, id, saida = 'ok') => { passo({ tipo: 'passo', fase: 'inicio', id, tool: 'read' }); passo({ tipo: 'passo', fase: 'fim', id, tool: 'read', ok: true, saida }); };

test('meio (gateway): a mensagem vai ao turno, a leitura grava `lida`, e a troca sai na ordem do tempo, sem lembrete', async (t) => {
  const m = await montar(t);
  let idDoMeio;
  m.usar({ rodar: async ({ passo, enviadas, consumidas }) => {
    passo({ tipo: 'texto', texto: 'Vou ler os sete.' }); ferramenta(passo, 'a'); ferramenta(passo, 'b');
    await ate(() => enviadas.length === 1);
    idDoMeio = enviadas[0].id;
    ferramenta(passo, 'pulada', PULOU_PARA_O_MEIO); // a ferramenta que o gateway pulou para pôr a mensagem no turno
    consumidas.set(idDoMeio, { conduzida: true });
    await ate(() => eventos(m.estado).some((e) => e.tipo === 'lida'));
    passo({ tipo: 'texto', texto: 'Li 2 de 7, sigo.' }); ferramenta(passo, 'c');
    await esperar(30);
    return 'Li os sete.';
  } });
  const turno = m.ag.enviar({ texto: 'lê os sete', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  const r1 = await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'oq ta fazendo? quantos já leu?' });
  assert.equal(r1.entregue, true);
  assert.equal(m.enviadas[0].texto, `oq ta fazendo? quantos já leu?\n\n${OUVIU_NO_MEIO_GATEWAY}`);
  assert.match(OUVIU_NO_MEIO_GATEWAY, /Na mesma saída, logo depois desse texto, já chame a próxima ferramenta/);
  const r = await turno;
  assert.equal(r.mensagem, 'Li os sete.');
  assert.deepEqual(r.noMeio.map((x) => [x.id, x.texto]), [[idDoMeio, 'oq ta fazendo? quantos já leu?']]);
  assert.equal(r.naoLidas, undefined);
  assert.deepEqual(r.partes, [{ fala: '' }, { meio: idDoMeio }, { fala: 'Li 2 de 7, sigo.' }, { fala: 'Li os sete.' }]);
  assert.equal(m.enviadas.length, 1, 'respondeu em texto: nenhum lembrete');
  assert.equal(m.turnos.length, 1, 'nem turno curto');
  assert.deepEqual(eventos(m.estado).filter((e) => e.tipo === 'lida').map((e) => e.id), [idDoMeio]);
  // A conversa gravada fica na mesma ordem: pergunta, bloco de antes, a do meio, a resposta a ela e a final.
  const troca = trocaDoTurno({ role: 'user', texto: 'lê os sete' }, r, { role: 'assistant', texto: r.mensagem });
  assert.deepEqual(troca.map((x) => [x.role, x.texto]), [['user', 'lê os sete'], ['assistant', ''], ['user', 'oq ta fazendo? quantos já leu?'], ['assistant', 'Li 2 de 7, sigo.'], ['assistant', 'Li os sete.']]);
});

test('meio (gateway): o texto que ele fechava quando a mensagem chegou é gravado inteiro, mesmo sem navegador e acima do teto dos passos', async (t) => {
  const m = await montar(t), inteiro = `${'linha de chuva '.repeat(700)}e construir melhor.`;
  m.usar({ rodar: async ({ passo, enviadas, consumidas, vez }) => {
    if (vez > 1) return NADA_A_FAZER;
    passo({ tipo: 'parcial', texto: inteiro.slice(0, -8) });
    await ate(() => enviadas.length === 1);
    consumidas.set(enviadas[0].id, { conduzida: true, antes: inteiro });
    await ate(() => eventos(m.estado).some((e) => e.tipo === 'lida'));
    return 'Já acabei.';
  } });
  const turno = m.ag.enviar({ texto: 'escreve', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  const { id } = await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'quanto falta?' });
  const r = await turno;
  assert.deepEqual(r.partes, [{ fala: inteiro }, { meio: id }, { fala: 'Já acabei.' }]);
});

test('meio (gateway): leu e foi à próxima ferramenta calado: um lembrete na hora; calado até o fim, o turno curto responde', async (t) => {
  const m = await montar(t);
  m.usar({
    rodar: async ({ passo, enviadas, consumidas }) => {
      ferramenta(passo, 'a');
      await ate(() => enviadas.length === 1);
      consumidas.set(enviadas[0].id, { conduzida: true });
      await ate(() => eventos(m.estado).some((e) => e.tipo === 'lida'));
      ferramenta(passo, 'b'); // calado depois da leitura
      await ate(() => enviadas.length === 2);
      consumidas.set(enviadas[1].id, { conduzida: true });
      await ate(() => eventos(m.estado).some((e) => e.tipo === 'cutucada'));
      ferramenta(passo, 'c'); // calado de novo: o lembrete é um só
      await esperar(40);
      passo({ tipo: 'fim' });
      return 'Pronto.';
    },
    curto: () => 'Li três até ali.',
  });
  const turno = m.ag.enviar({ texto: 'lê', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  const { id } = await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'quantos?' });
  const r = await turno;
  assert.equal(m.enviadas[1].texto, CUTUCADA(['quantos?']));
  assert.equal(m.enviadas.length, 2, 'um lembrete por mensagem');
  assert.deepEqual(eventos(m.estado).find((e) => e.tipo === 'cutucada').ids, [id]);
  assert.deepEqual(m.turnos.at(-1), { texto: RESPONDA_O_MEIO(['quantos?']), meio: false });
  assert.deepEqual(r.respostaAoMeio, { texto: 'Li três até ali.', ids: [id] });
  assert.ok(eventos(m.estado).some((e) => e.tipo === 'mais'), 'a tela sabe que o turno curto segue o mesmo bloco');
});

test('meio (gateway): a que o gateway não pôs no turno sai da fila dele e volta como não lida; a que chegou antes de o turno rodar espera', async (t) => {
  const m = await montar(t);
  let liberar;
  const solto = new Promise((r) => { liberar = r; });
  m.usar({ rodar: async ({ passo }) => { await solto; ferramenta(passo, 'a'); return 'Feito.'; } });
  // O turno ainda não abriu o controle: a mensagem fica esperando e vai quando ele abre.
  const { ag } = m;
  const turno = ag.enviar({ texto: 'faz', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.enviadas !== null && ag.andamento()[0]?.ouve === true);
  const r1 = await ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'e o resto?' });
  assert.equal(r1.entregue, true);
  await ate(() => m.enviadas.length === 1);
  liberar();
  const r = await turno;
  assert.deepEqual(m.retiradas, [r1.id], 'saiu da fila do gateway');
  assert.deepEqual(r.naoLidas.map((x) => x.texto), ['e o resto?']);
  assert.equal(r.noMeio, undefined);
  assert.equal(r.partes, undefined);
});

// Provado em produção em 22 dez 2026: o Parar 50 ms depois do envio não a tirava do gateway, ela rodava sozinha e a cópia que o painel
// mandava em seguida voltava "resposta vazia".
test('meio (gateway): Parar com a mensagem ainda a caminho: espera a entrega, tira do gateway e devolve uma vez, como não lida', async (t) => {
  const m = await montar(t);
  let chegar, soltar;
  const caminho = new Promise((r) => { chegar = r; }), parou = new Promise((_, falha) => { soltar = () => falha(new Error('cancelado')); });
  m.usar({ naIda: () => caminho, rodar: async ({ passo }) => { ferramenta(passo, 'a'); return parou; } });
  const turno = m.ag.enviar({ texto: 'faz', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true && eventos(m.estado).length > 1);
  const ida = m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'quanto é 6 vezes 7?' });
  await ate(() => m.enviadas.length === 1);
  m.ag.cancelar({ conversa: CONVERSA }); soltar();
  await esperar(30); chegar();
  const [r, recado] = await Promise.all([turno, ida]);
  assert.deepEqual(m.retiradas, [m.enviadas[0].id]);
  assert.deepEqual(r.naoLidas.map((x) => x.id), [m.enviadas[0].id]);
  assert.deepEqual(recado, { entregue: true, id: m.enviadas[0].id }, 'a tela já a recebe em naoLidas: não a manda outra vez');
});

// 22 dez 2026: o dono mandou uma mensagem no meio e parou 0,3 s depois de o gateway a ler. Ela ficou acima do "Parado a pedido", sem resposta.
for (const [nome, depois, volta] of [
  ['sem dizer nada', () => {}, true],
  ['já em outra ferramenta', (passo) => ferramenta(passo, 'b'), true],
  ['escrevendo a resposta', (passo) => passo({ tipo: 'parcial', texto: 'Foram 612 kcal até' }), false],
  ['depois de responder', (passo) => { passo({ tipo: 'texto', texto: 'Anotei.' }); ferramenta(passo, 'b'); }, false],
]) test(`meio (gateway): leu e o dono parou ${nome}: ${volta ? 'volta como não lida, para rodar em seguida' : 'fica como lida'}`, async (t) => {
  const m = await montar(t);
  let pronto = false, soltar;
  const parou = new Promise((_, falha) => { soltar = () => falha(new Error('cancelado')); });
  m.usar({ rodar: async ({ passo, enviadas, consumidas }) => {
    ferramenta(passo, 'a');
    await ate(() => enviadas.length === 1);
    consumidas.set(enviadas[0].id, { conduzida: true });
    await ate(() => eventos(m.estado).some((e) => e.tipo === 'lida'));
    depois(passo); pronto = true;
    return parou;
  } });
  const turno = m.ag.enviar({ texto: 'comi isso', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  const { id } = await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'era o tradicional' });
  await ate(() => pronto);
  assert.equal(m.ag.cancelar({ conversa: CONVERSA }), true); soltar();
  const r = await turno;
  assert.equal(r.parado, true);
  assert.deepEqual((r.naoLidas ?? []).map((x) => x.id), volta ? [id] : []);
  assert.deepEqual((r.noMeio ?? []).map((x) => x.id), volta ? [] : [id]);
  assert.equal((r.partes ?? []).some((x) => x.meio === id), !volta);
});

test('meio (gateway): virou turno à parte depois do fim (sem a marca de conduzida): é parado e volta como não lida', async (t) => {
  const m = await montar(t);
  m.usar({
    rodar: async ({ enviadas, passo }) => { ferramenta(passo, 'a'); await ate(() => enviadas.length === 1); return 'Feito.'; },
    // O gateway a rodou como outro turno, depois do fim deste: na transcrição, sem a marca de conduzida.
    antesDoFechar: () => { for (const e of m.enviadas) m.consumidas.set(e.id, { conduzida: false }); },
  });
  const turno = m.ag.enviar({ texto: 'faz', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  const { id } = await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'mais uma' });
  const r = await turno;
  assert.deepEqual(m.retiradas, [id]);
  assert.deepEqual(r.naoLidas.map((x) => x.id), [id]);
  assert.equal(eventos(m.estado).some((e) => e.tipo === 'lida'), false);
});

test('meio (gateway): sem quem ouça (apresentação, CLI, turno acabado) a mensagem não é entregue e a tela a põe na fila', async (t) => {
  const semPedir = await montar(t);
  semPedir.usar({ rodar: async () => { await esperar(60); return 'ok'; } });
  const a = semPedir.ag.enviar({ texto: 'oi', conversa: CONVERSA });
  await ate(() => semPedir.ag.andamento().length === 1);
  assert.equal(semPedir.ag.andamento()[0].ouve, undefined);
  assert.deepEqual(await semPedir.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'x' }), { entregue: false });
  await a;
  assert.deepEqual(await semPedir.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'x' }), { entregue: false }, 'sem turno');
  const cli = await montar(t, { ouve: false });
  cli.usar({ rodar: async () => { await esperar(60); return 'ok'; } });
  const b = cli.ag.enviar({ texto: 'oi', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => cli.ag.andamento().length === 1);
  assert.deepEqual(await cli.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'x' }), { entregue: false }, 'o CLI não ouve');
  await b;
  await assert.rejects(semPedir.ag.mensagemNoMeio({ conversa: 'nao-e-uuid', texto: 'x' }), (e) => e.status === 400);
  await assert.rejects(semPedir.ag.mensagemNoMeio({ conversa: CONVERSA, texto: '  ' }), (e) => e.status === 400);
});

// ---------- rotas ----------
async function subirServidor(t, agente, gravados) {
  const { mkdtemp: mk } = await import('node:fs/promises');
  const { criarServidor } = await import('./server.mjs');
  const { usarFila } = await import('../../ops/empresa/brain.mjs');
  const { filaEmMemoria } = await import('../../ops/empresa/fila.mjs');
  const { definirSenha } = await import('../../ops/pessoas/senha.mjs');
  const raiz = await mk(join(tmpdir(), 'agente-meio-rota-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); await writeFile(join(raiz, 'MEMORY.md'), '# F\n'); usarFila(raiz, filaEmMemoria());
  definirSenha(raiz, 'ana', 'senha-de-ana-123');
  const conversas = new Proxy({ donaDe: async () => null, registrar: async (p, e) => { gravados.push(e); return { id: e.id }; } }, { get: (o, k) => o[k] ?? (async () => null) });
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'x' }, conversas, agente: agente(raiz), sincronizar: () => ({ status: 'ok' }), pausaSync: 0 });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-de-ana-123' }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const csrf = (await (await fetch(url + '/api/agente', { headers: auth })).json()).csrf;
  return { post: (r, corpo, comCsrf = true) => fetch(url + r, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...(comCsrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) }) };
}

test('rota: /api/agente/no-meio chega ao turno do gateway; o envio pede para ouvir e a conversa grava na ordem do tempo', async (t) => {
  const pedidos = [], envios = [], gravados = [];
  const a = await subirServidor(t, (raiz) => {
    const ag = criarAgente({ raiz, perguntar: async () => 'oi', env: { OPENCODE_API_KEY: 'x' } });
    return { ...ag,
      mensagemNoMeio: (o) => { pedidos.push(o); return { entregue: true, id: 'm1' }; },
      enviar: async (o) => { envios.push(o); return { mensagem: 'Li os sete.', modelo: 'opencode-go/deepseek-v4.1-flash', noMeio: [{ id: 'm1', texto: 'quantos?', quando: 5 }], naoLidas: [{ id: 'm2', texto: 'e depois?', quando: 6 }], partes: [{ fala: '' }, { meio: 'm1' }, { fala: 'Li 2.' }, { fala: 'Li os sete.' }] }; } };
  }, gravados);
  assert.deepEqual(await (await a.post('/api/agente/no-meio', { conversa: CONVERSA, texto: 'quantos?', anexos: ['a1-b.png'] })).json(), { entregue: true, id: 'm1' });
  assert.deepEqual(pedidos, [{ conversa: CONVERSA, pessoa: 'ana', texto: 'quantos?', anexos: ['a1-b.png'] }]);
  assert.equal((await a.post('/api/agente/no-meio', { conversa: CONVERSA, texto: 'oi' }, false)).status, 403);
  const r = await (await a.post('/api/agente/mensagem', { conversa: CONVERSA, texto: 'lê os sete' })).json();
  assert.equal(r.mensagem, 'Li os sete.');
  assert.equal(envios[0].ouvirNoMeio, true);
  assert.equal(typeof envios[0].aoMeio, 'function', 'o turno em disco guarda as do meio (retomada)');
  assert.deepEqual(gravados.at(-1).mensagens.map((m) => [m.role, m.texto, Boolean(m.naoLida)]), [['user', 'lê os sete', false], ['assistant', '', false], ['user', 'quantos?', false], ['assistant', 'Li 2.', false], ['assistant', 'Li os sete.', false], ['user', 'e depois?', true]]);
});

// Produção, 21 dez 2026: o DeepSeek respondeu à mensagem do meio só em texto, e a saída só de texto fechou o turno do gateway
// sem ler nenhum dos 7 arquivos. A continuação roda mais uma rodada, no mesmo bloco, para seguir o trabalho.
test('meio (gateway): respondeu à do meio e a rodada acabou ali: mais uma rodada segue o trabalho, e a troca fica na ordem', async (t) => {
  const m = await montar(t);
  m.usar({ rodar: async ({ passo, enviadas, consumidas, texto, vez }) => {
    if (vez === 1) {
      await ate(() => enviadas.length === 1);
      ferramenta(passo, 'pulada', PULOU_PARA_O_MEIO);
      consumidas.set(enviadas[0].id, { conduzida: true });
      await ate(() => eventos(m.estado).some((e) => e.tipo === 'lida'));
      passo({ tipo: 'fim' });
      return 'Nada ainda: vou ler os sete agora.'; // só texto: o turno do gateway fecha aqui
    }
    assert.equal(texto, CONTINUE_O_TRABALHO);
    for (const x of ['IDENTITY', 'SOUL', 'RULES']) ferramenta(passo, x);
    passo({ tipo: 'fim' });
    return 'Li os sete. Resumo: ...';
  } });
  const turno = m.ag.enviar({ texto: 'lê os sete', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  const { id } = await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'oq ta fazendo?' });
  const r = await turno;
  assert.deepEqual(m.turnos.map((x) => [x.texto === CONTINUE_O_TRABALHO ? 'CONTINUE' : 'pedido', x.meio]), [['pedido', true], ['CONTINUE', true]]);
  assert.equal(r.mensagem, 'Li os sete. Resumo: ...');
  assert.deepEqual(r.partes, [{ meio: id }, { fala: 'Nada ainda: vou ler os sete agora.' }, { fala: 'Li os sete. Resumo: ...' }]);
  const tipos = eventos(m.estado).map((e) => e.tipo);
  assert.deepEqual(tipos.slice(tipos.indexOf('lida')), ['lida', 'fim', 'texto', 'mais', 'inicio', 'passo', 'passo', 'passo', 'passo', 'passo', 'passo', 'fim']);
  const troca = trocaDoTurno({ role: 'user', texto: 'lê os sete' }, r, { role: 'assistant', texto: r.mensagem });
  assert.deepEqual(troca.map((x) => [x.role, x.texto]), [['user', 'lê os sete'], ['user', 'oq ta fazendo?'], ['assistant', 'Nada ainda: vou ler os sete agora.'], ['assistant', 'Li os sete. Resumo: ...']]);
});

test('meio (gateway): a continuação que diz só "(nada a fazer)" some, e a resposta à mensagem fica como a final', async (t) => {
  const m = await montar(t);
  m.usar({ rodar: async ({ passo, enviadas, consumidas, vez }) => {
    if (vez > 1) return `${NADA_A_FAZER}.`;
    ferramenta(passo, 'a');
    await ate(() => enviadas.length === 1);
    consumidas.set(enviadas[0].id, { conduzida: true });
    await ate(() => eventos(m.estado).some((e) => e.tipo === 'lida'));
    return 'Já terminei: li os sete.';
  } });
  const turno = m.ag.enviar({ texto: 'lê os sete', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  const { id } = await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'acabou?' });
  const r = await turno;
  assert.equal(m.turnos.length, 2, 'uma continuação, não mais');
  assert.equal(r.mensagem, 'Já terminei: li os sete.');
  assert.deepEqual(r.partes, [{ fala: '' }, { meio: id }, { fala: 'Já terminei: li os sete.' }]);
});

test('meio (gateway): leu, respondeu e chamou ferramenta na mesma saída (seguiu sozinho): nenhuma continuação', async (t) => {
  const m = await montar(t);
  m.usar({ rodar: async ({ passo, enviadas, consumidas }) => {
    await ate(() => enviadas.length === 1);
    consumidas.set(enviadas[0].id, { conduzida: true });
    await ate(() => eventos(m.estado).some((e) => e.tipo === 'lida'));
    passo({ tipo: 'texto', texto: 'Li 0 de 7; começo agora.' }); ferramenta(passo, 'IDENTITY');
    return 'Li os sete.';
  } });
  const turno = m.ag.enviar({ texto: 'lê os sete', conversa: CONVERSA, ouvirNoMeio: true });
  await ate(() => m.ag.andamento()[0]?.ouve === true);
  await m.ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'quantos?' });
  await turno;
  assert.equal(m.turnos.length, 1);
});
