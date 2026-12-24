import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIMITE_CAMADA, LIMITE_TOTAL, SemConexao, fontesDaPessoa, formatarAgenda, formatarEmails, formatarProjetos, iniciarPanorama, lerCamadaComposio, limitar } from './voz-panorama.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const pronto = (x) => ({ structuredContent: { successful: true, data: { results: [{ response: { successful: true, data: x }, tool_slug: 'X', index: 0 }] } } });
const semConexao = (kit) => ({ isError: true, structuredContent: { successful: false, data: { results: [{ error: `No active connection found for toolkit(s) '${kit}' in this session.`, tool_slug: 'X', index: 0 }] } } });
const silencio = () => {};

test('limitar corta no teto e prefere fechar numa linha inteira', () => {
  assert.equal(limitar('curto', 50), 'curto');
  const t = Array.from({ length: 40 }, (_, i) => `- linha numero ${i}`).join('\n');
  const c = limitar(t, 200);
  assert.ok(c.length <= 200 && c.endsWith('…'));
  assert.ok(/numero \d+…$/.test(c));
});

test('formatadores: agenda e e-mails saem em linhas curtas para a voz', () => {
  const agenda = formatarAgenda({ items: [{ summary: 'Reunião com Beto Teste', start: { dateTime: '2026-11-12T10:00:00-03:00' }, end: { dateTime: '2026-11-12T11:00:00-03:00' }, location: 'Sala 2', attendees: [{ email: 'beto@exemplo.test' }, { self: true, email: 'eu@exemplo.test' }] }, { summary: 'Cancelado', status: 'cancelled', start: { dateTime: '2026-11-12T12:00:00-03:00' } }] });
  assert.match(agenda, /10:00–11:00: Reunião com Beto Teste, em Sala 2 \(com beto@exemplo.test\)/);
  assert.ok(!agenda.includes('Cancelado') && !agenda.includes('eu@exemplo.test'));
  assert.equal(formatarAgenda({ items: [] }), 'Nenhum compromisso nos próximos 7 dias.');

  const email = formatarEmails({ messages: [{ messageId: 'm1', sender: 'Ana <ana@exemplo.test>', subject: 'Orçamento', messageText: '<p>Segue   o <b>orçamento</b></p>', messageTimestamp: '2026-11-10T12:00:00Z' }] });
  assert.match(email, /10\/11 de Ana <ana@exemplo.test>, assunto "Orçamento": Segue o orçamento/);
});

test('formatarProjetos lista nome, cliente e os fatos vivos', () => {
  const t = formatarProjetos([{ nome: 'Projeto Alfa', cliente: 'cliente-alfa', fatos: [{ tipo: 'etapa', texto: 'Estrutura' }, { tipo: 'prazo', ate: '2026-11-30', texto: 'Entrega' }] }, { nome: 'Vazio', cliente: '', fatos: [] }]);
  assert.equal(t, '- Projeto Alfa (cliente cliente-alfa)\n    etapa: Estrutura\n    prazo até 30/11: Entrega\n- Vazio');
});

test('lerCamadaComposio: devolve os dados, e separa "sem conexão" de erro comum', () => {
  assert.deepEqual(lerCamadaComposio(pronto({ items: [] })), { items: [] });
  assert.throws(() => lerCamadaComposio(semConexao('gmail')), SemConexao);
  assert.throws(() => lerCamadaComposio({ isError: true, content: [{ type: 'text', text: '{}' }] }), (e) => !(e instanceof SemConexao));
  assert.throws(() => lerCamadaComposio(null), (e) => !(e instanceof SemConexao));
});

// --- execução ---
const fonte = (id, ler) => ({ id, nome: id.toUpperCase(), ler });
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('iniciarPanorama: cada camada chega sozinha e a lenta não segura a rápida', async () => {
  const camadas = iniciarPanorama({ registrar: silencio, fontes: [fonte('lenta', async () => { await esperar(80); return 'devagar'; }), fonte('rapida', async () => 'logo')] });
  assert.deepEqual(camadas.map((c) => c.id), ['lenta', 'rapida']);
  const ordem = [];
  await Promise.all(camadas.map((c) => c.promessa.then((r) => ordem.push(r.fonte))));
  assert.deepEqual(ordem, ['RAPIDA', 'LENTA']);
});

test('iniciarPanorama: limite por camada e no total', async () => {
  const camadas = iniciarPanorama({ registrar: silencio, limiteCamada: 100, limiteTotal: 150, fontes: [fonte('a', async () => 'x'.repeat(500)), fonte('b', async () => 'y'.repeat(500)), fonte('c', async () => 'z')] });
  const [a, b, c] = await Promise.all(camadas.map((x) => x.promessa));
  assert.equal(a.texto.length, 100);
  assert.equal(b.texto.length, 50);
  assert.equal(c, null, 'estourou o total: a camada some');
  assert.ok(LIMITE_CAMADA <= 6000 && LIMITE_TOTAL <= 20000);
});

test('iniciarPanorama: fonte que demora além do tempo vira "indisponível agora", sem travar as outras', async () => {
  const log = [];
  const t0 = Date.now();
  const camadas = iniciarPanorama({ registrar: (m) => log.push(m), tempoMs: 40, fontes: [fonte('crm', () => new Promise(() => {})), fonte('agenda', async () => 'ok')] });
  const [crm, agenda] = await Promise.all(camadas.map((c) => c.promessa));
  assert.equal(crm.texto, 'CRM indisponível agora.');
  assert.equal(agenda.texto, 'ok');
  assert.ok(Date.now() - t0 < 1000);
  assert.match(log[0], /crm/);
});

test('iniciarPanorama: erro vira "indisponível"; sem conexão a camada some em silêncio', async () => {
  const log = [];
  const camadas = iniciarPanorama({ registrar: (m) => log.push(m), fontes: [fonte('a', async () => { throw new Error('boom'); }), fonte('b', async () => { throw new SemConexao('x'); }), fonte('c', async () => '')] });
  const [a, b, c] = await Promise.all(camadas.map((x) => x.promessa));
  assert.equal(a.texto, 'A indisponível agora.');
  assert.equal(b, null);
  assert.equal(c, null, 'texto vazio some');
  assert.equal(log.length, 1);
});

// --- permissão ---
async function empresa(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'panorama-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {} }));
  const projeto = async (slug, json, memoria, extra = {}) => {
    await mkdir(join(raiz, 'Projects', slug, 'restrito'), { recursive: true });
    await writeFile(join(raiz, 'Projects', slug, 'projeto.json'), JSON.stringify(json));
    await writeFile(join(raiz, 'Projects', slug, 'MEMORY.md'), memoria);
    for (const [n, c] of Object.entries(extra)) await writeFile(join(raiz, 'Projects', slug, n), c);
  };
  await projeto('projeto-alfa', { nome: 'Projeto Alfa', cliente: 'cliente-alfa', colaboradores: ['bia'] }, '# Projeto Alfa\n\n- 2026-11-01 [etapa]: Fundação\n- 2026-11-05 [etapa]: Estrutura\n- 2026-11-02 [prazo · até 2026-11-30]: Entrega final\n- 2026-11-02 [prazo · até 2026-10-01 · resolvido 2026-10-02]: Prazo velho\n- 2026-11-03 [responsável]: Ana Teste\n', { 'restrito/contrato.md': 'SEGREDO-DO-CONTRATO' });
  await projeto('so-dos-donos', { nome: 'Assuntos dos donos', privado: true }, '- 2026-11-01 [etapa]: CONFIDENCIAL\n');
  return raiz;
}

test('projetos: a dona vê todos; quem não é dono só vê onde é colaborador, e nada de restrito/ entra', async (t) => {
  const raiz = await empresa(t);
  const chamou = [];
  const doDono = fontesDaPessoa({ raiz, pessoa: 'ana', dono: true, chamar: async (...a) => { chamou.push(a); return pronto({}); } });
  const daBia = fontesDaPessoa({ raiz, pessoa: 'bia', dono: false, chamar: async (...a) => { chamou.push(a); return pronto({}); } });
  const semDono = () => chamou.length;
  const texto = async (fontes) => (await iniciarPanorama({ fontes, registrar: silencio })[1].promessa).texto;
  const ana = await texto(doDono), bia = await texto(daBia);
  assert.match(ana, /Projeto Alfa \(cliente cliente-alfa\)/);
  assert.match(ana, /CONFIDENCIAL/);
  assert.match(bia, /Projeto Alfa/);
  assert.ok(!bia.includes('CONFIDENCIAL') && !bia.includes('Assuntos dos donos'));
  for (const x of [ana, bia]) assert.ok(!x.includes('SEGREDO-DO-CONTRATO') && !x.includes('Prazo velho') && !x.includes('Fundação'));
  assert.match(bia, /etapa: Estrutura/);
  assert.match(bia, /prazo até 30\/11: Entrega final/);
  assert.match(bia, /responsável: Ana Teste/);
  assert.equal(daBia.length, 2);
  assert.ok(semDono() <= 2, 'só a dona chamou a Composio');
});

test('Composio só para dono: quem não é dono recebe só projetos, sem tocar na Composio', async (t) => {
  const raiz = await empresa(t);
  let chamadas = 0;
  const chamar = async () => { chamadas++; return pronto({}); };
  assert.deepEqual(fontesDaPessoa({ raiz, pessoa: 'bia', dono: false, chamar }).map((f) => f.id), ['pessoa', 'projetos']);
  const fontes = fontesDaPessoa({ raiz, pessoa: 'ana', dono: true, chamar });
  assert.deepEqual(fontes.map((f) => f.id), ['pessoa', 'projetos', 'agenda', 'email']);
  await Promise.all(iniciarPanorama({ fontes, registrar: silencio }).map((c) => c.promessa));
  assert.equal(chamadas, 2);
});

test('fontesDaPessoa: o dono recebe pessoa, projetos, agenda e e-mail; os outros, só pessoa e projetos', async (t) => {
  const raiz = await empresa(t);
  let chamadas = 0;
  const chamar = async () => { chamadas++; return pronto({}); };
  assert.deepEqual(fontesDaPessoa({ raiz, pessoa: 'ana', dono: true, chamar }).map((f) => f.id), ['pessoa', 'projetos', 'agenda', 'email']);
  assert.deepEqual(fontesDaPessoa({ raiz, pessoa: 'bia', dono: false, chamar }).map((f) => f.id), ['pessoa', 'projetos']);
  assert.equal(chamadas, 0, 'montar a lista não chama a Composio');
});

test('fixa: fontesDaPessoa não chama a Composio ao montar a lista, só no ler', async (t) => {
  const raiz = await empresa(t);
  let chamadas = 0;
  const chamar = async () => { chamadas++; return pronto({}); };
  const fontes = fontesDaPessoa({ raiz, pessoa: 'ana', dono: true, chamar });
  assert.equal(chamadas, 0, 'a lista é montada sem rede');
  const [agenda] = iniciarPanorama({ fontes: fontes.filter((f) => f.id === 'agenda'), registrar: silencio });
  await agenda.promessa;
  assert.equal(chamadas, 1, 'a Composio só é chamada quando a camada lê');
});

test('Composio do dono: lê cada conta permitida com account, marca a origem e uma conexão ausente só tira a camada', async (t) => {
  const raiz = await empresa(t);
  // Agenda: uma da empresa e uma pessoal da ana (as duas entram) e uma pessoal da bia (nunca entra). Gmail sem conta.
  await writeFile(join(raiz, 'config', 'composio-contas.json'), JSON.stringify({ migrado: true, pendentes: [], contas: {
    cal_emp: { toolkit: 'googlecalendar', dona: 'empresa', apelido: 'Empresa' },
    cal_ana: { toolkit: 'googlecalendar', dona: 'ana', apelido: 'Ana pessoal' },
    cal_bia: { toolkit: 'googlecalendar', dona: 'bia', apelido: 'Bia pessoal' },
  } }));
  const vistos = [];
  const chamar = async (nome, args) => {
    assert.equal(nome, 'COMPOSIO_MULTI_EXECUTE_TOOL');
    const { tool_slug, arguments: a, account } = args.tools[0];
    vistos.push([tool_slug, a, account]);
    if (tool_slug === 'GOOGLECALENDAR_EVENTS_LIST') return pronto({ items: [{ summary: account === 'cal_ana' ? 'Dentista' : 'Visita ao cliente', start: { dateTime: '2026-11-12T09:00:00-03:00' } }] });
    if (tool_slug === 'GMAIL_FETCH_EMAILS') return semConexao(tool_slug);
    return pronto({});
  };
  const camadas = iniciarPanorama({ fontes: fontesDaPessoa({ raiz, pessoa: 'ana', dono: true, chamar, agora: () => Date.parse('2026-11-11T15:00:00Z') }), registrar: silencio });
  const r = Object.fromEntries(await Promise.all(camadas.map(async (c) => [c.id, await c.promessa])));
  assert.match(r.agenda.texto, /Conta "Empresa":\n- .*Visita ao cliente/);
  assert.match(r.agenda.texto, /Conta "Ana pessoal":\n- .*Dentista/);
  assert.deepEqual(vistos.filter(([t]) => t === 'GOOGLECALENDAR_EVENTS_LIST').map(([, , acc]) => acc).sort(), ['cal_ana', 'cal_emp']);
  assert.ok(!vistos.some(([t]) => t === 'GMAIL_FETCH_EMAILS')); // sem conta liberada, nem chama
  assert.equal(r.email, null);
  const agenda = vistos.find(([t]) => t === 'GOOGLECALENDAR_EVENTS_LIST')[1];
  assert.equal(agenda.timeMin, '2026-11-11T15:00:00.000Z');
  assert.equal(agenda.timeMax, '2026-11-18T15:00:00.000Z');
});

test('Composio sem configuração some em silêncio', async (t) => {
  const raiz = await empresa(t);
  // Sem config/integracoes.json, chamarComposio({ raiz }) devolve null.
  const camadas = iniciarPanorama({ fontes: fontesDaPessoa({ raiz, pessoa: 'ana', dono: true }).filter((f) => f.id === 'agenda'), registrar: (m) => assert.fail(m) });
  assert.equal(await camadas[0].promessa, null);
});
