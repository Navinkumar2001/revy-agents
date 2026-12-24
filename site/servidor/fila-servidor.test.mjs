// Painel: item Propostas no trilho e `multipessoa` em /api/fila, só com o módulo fila ligado e duas ou mais pessoas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { propor, proporCron, usarFila } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { descreverHorario } from '../../ops/aprovacao/crons.mjs';

const AGORA = Date.parse('2026-11-11T15:00:00Z');
// Só as seções da barra: a página inicial tem outra navegação com data-s no corpo.
const trilho = (html) => html.match(/<nav class="sb-secoes[\s\S]*?<\/nav>/)?.[0] ?? '';
const nav = (html) => [...trilho(html).matchAll(/<a [^>]*data-s="([a-z]+)"/g)].map((m) => m[1]).filter((s) => !['perfil', 'pessoas', 'conversa'].includes(s));
// Casca da entrega 2: o trilho tem Equipe, Conexões e Mapa; Propostas mora no menu do perfil.
const HOJE = ['equipe', 'projetos', 'conexoes', 'mapa'];
const comPropostas = (html) => /<a href="\/mapa\?fila" data-s="fila" data-fila>/.test(html);

async function subir(t, { pessoas, modulos }) {
  const raiz = await mkdtemp(join(tmpdir(), 'fila-painel-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify(Object.fromEntries(pessoas.map((p, i) => [p, i === 0 ? { dono: true } : {}]))));
  definirSenha(raiz, 'gustavo', 'senha-do-dono-123');
  usarFila(raiz, filaEmMemoria());
  if (pessoas.includes('ana')) {
    await propor(raiz, { pessoa: 'ana', caminho: 'MEMORY.md', texto: 'prefere reunião de manhã', agora: AGORA });
    await proporCron(raiz, { pessoa: 'ana', horario: '25 9 * * *', pedido: 'resumir a caixa de entrada', agora: AGORA });
  }
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'gustavo', senha: 'senha-do-dono-123' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return { raiz, g: { get: (rota) => fetch(url + rota, { headers: { cookie } }) } };
}

test('módulo desligado, duas pessoas: menu e /api/fila como hoje', async (t) => {
  const { g } = await subir(t, { pessoas: ['gustavo', 'ana'], modulos: {} });
  const html = await (await g.get('/')).text();
  assert.deepEqual(nav(html), HOJE);
  assert.ok(!html.includes('data-s="fila"'));
  const corpo = await (await g.get('/api/fila')).json();
  assert.deepEqual(Object.keys(corpo), ['pendentes']);
  // O horário em palavras vale com ou sem a fila compartilhada: é o que a gaveta do sino mostra.
  assert.equal(corpo.pendentes.find((p) => p.tipo === 'cron').quandoTexto, descreverHorario('25 9 * * *'));
  assert.ok(corpo.pendentes.every((p) => !p.personalizado));
});
test('/api/fila: rotina por evento (claude-code) vem com Dispara, Quem faz, Entrega e Pode, sem horário', async (t) => {
  const { g, raiz } = await subir(t, { pessoas: ['gustavo'], modulos: { rotinasEvento: true, contasClaude: true } });
  await writeFile(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  await proporCron(raiz, { pessoa: 'gustavo', gatilho: { tipo: 'github', alvo: 'prs', consulta: 'repo:a/b is:open review-requested:@me' }, executor: { tipo: 'claude-code', conta: 'trabalho', repo: 'a/b' }, entrega: 'review', pedido: 'revisar a PR', agora: AGORA });
  const p = (await (await g.get('/api/fila')).json()).pendentes.find((x) => x.tipo === 'cron' && x.gatilho);
  const rotulos = p.evento.map(([r]) => r);
  assert.deepEqual(rotulos, ['Dispara', 'Leitura', 'Quem faz', 'Entrega', 'Pode']);
  assert.match(p.evento[0][1], /review numa PR de a\/b/);
  assert.match(p.evento[1][1], /login do GitHub do servidor/);
  assert.match(p.evento[2][1], /^Claude Code, conta trabalho, repo a\/b$/);
  assert.equal('quandoTexto' in p, false);
  assert.equal(p.executorTipo, 'claude-code');
});
test('/api/fila: rotina por evento de agente nomeado mostra o nome, não o id', async (t) => {
  const { g, raiz } = await subir(t, { pessoas: ['gustavo'], modulos: { rotinasEvento: true } });
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { noticias: { nome: 'Notícias', personagem: 'revy', contas: [] } } }));
  await proporCron(raiz, { pessoa: 'gustavo', agente: 'noticias', gatilho: { tipo: 'github', alvo: 'prs', consulta: 'repo:a/b is:open review-requested:@me' }, executor: { tipo: 'agente' }, pedido: 'resumir as notícias', agora: AGORA });
  const p = (await (await g.get('/api/fila')).json()).pendentes.find((x) => x.tipo === 'cron' && x.gatilho);
  assert.deepEqual(p.evento.find(([r]) => r === 'Quem faz'), ['Quem faz', 'o agente Notícias']);
  assert.equal(p.executorTipo, 'agente');
});
test('/api/fila: rotina por horário de agente nomeado manda agenteNome; sem agente ou da Revy, não', async (t) => {
  const { g, raiz } = await subir(t, { pessoas: ['gustavo'], modulos: {} });
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { prospeccao: { nome: 'Prospecção', personagem: 'revy', contas: [] } } }));
  await proporCron(raiz, { pessoa: 'gustavo', agente: 'prospeccao', horario: '0 8 * * *', pedido: 'prospectar', agora: AGORA });
  await proporCron(raiz, { pessoa: 'gustavo', horario: '0 9 * * *', pedido: 'resumo da Revy', agora: AGORA });
  await proporCron(raiz, { pessoa: 'gustavo', agente: 'revy', horario: '0 10 * * *', pedido: 'lembrete da Revy', agora: AGORA });
  const pend = (await (await g.get('/api/fila')).json()).pendentes.filter((x) => x.tipo === 'cron');
  assert.equal(pend.find((x) => x.pedido === 'prospectar').agenteNome, 'Prospecção');
  assert.equal('agenteNome' in pend.find((x) => x.pedido === 'resumo da Revy'), false);
  assert.equal('agenteNome' in pend.find((x) => x.pedido === 'lembrete da Revy'), false);
});
test('módulo ligado, uma pessoa: igual a desligado', async (t) => {
  const { g } = await subir(t, { pessoas: ['gustavo'], modulos: { fila: true } });
  const html = await (await g.get('/')).text();
  assert.deepEqual(nav(html), HOJE);
  assert.ok(!html.includes('data-s="fila"'));
  assert.deepEqual(Object.keys(await (await g.get('/api/fila')).json()), ['pendentes']);
});
test('módulo ligado, duas pessoas: Propostas no menu, multipessoa e horário em palavras', async (t) => {
  const { g } = await subir(t, { pessoas: ['gustavo', 'ana'], modulos: { fila: true } });
  const html = await (await g.get('/projetos')).text();
  assert.deepEqual(nav(html), HOJE);
  assert.ok(comPropostas(html), 'Propostas no menu do perfil, visível, sem hidden');
  const corpo = await (await g.get('/api/fila')).json();
  assert.equal(corpo.multipessoa, true);
  assert.equal(corpo.pendentes.find((p) => p.tipo === 'cron').quandoTexto, descreverHorario('25 9 * * *'));
});
test('liga e desliga sem reiniciar: o pedido seguinte já segue o cliente.json', async (t) => {
  const { g, raiz } = await subir(t, { pessoas: ['gustavo', 'ana'], modulos: { fila: true } });
  assert.ok(comPropostas(await (await g.get('/')).text()));
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: {} }));
  assert.ok(!(await (await g.get('/')).text()).includes('data-s="fila"'));
  assert.deepEqual(Object.keys(await (await g.get('/api/fila')).json()), ['pendentes']);
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { fila: true } }));
  assert.equal((await (await g.get('/api/fila')).json()).multipessoa, true);
});
test('pessoas.json ilegível depois do login: página 200 sem Propostas', async (t) => {
  const { g, raiz } = await subir(t, { pessoas: ['gustavo', 'ana'], modulos: { fila: true } });
  writeFileSync(join(raiz, 'config', 'pessoas.json'), '{nao');
  const corpo = await (await g.get('/api/fila')).json();
  assert.ok(!('multipessoa' in corpo));
  const r = await g.get('/');
  assert.equal(r.status, 200);
  assert.ok(!(await r.text()).includes('data-s="fila"'));
});
test('/mapa?fila fica fora do pré-carregamento', async (t) => {
  const { g } = await subir(t, { pessoas: ['gustavo'], modulos: {} });
  const regras = await (await g.get('/especulacao.json')).json();
  assert.ok(regras.prerender[0].where.and[1].not.href_matches.includes('/mapa\\?fila*'));
});
