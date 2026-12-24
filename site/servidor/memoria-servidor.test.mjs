// Painel: memória do projeto (/memoria, fato, fato-acao) só com o módulo memoriaProjetos ligado, lido a cada pedido.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { usarFila, filaDe } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';

const AGORA = Date.parse('2026-10-29T15:00:00Z');
const ligado = { memoriaProjetos: true };

async function subir(t, { modulos, pessoas = { dono: { dono: true }, bia: { dono: true } }, usuario = 'dono' }) {
  const raiz = await mkdtemp(join(tmpdir(), 'memoria-painel-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await mkdir(join(raiz, 'Projects/alfa'), { recursive: true }); await mkdir(join(raiz, 'Spaces/acme'), { recursive: true });
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Teste', modulos }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas));
  await writeFile(join(raiz, 'Projects/_indice.md'), '# Projetos\n\n## Ativos\n\n## Encerrados\n');
  await writeFile(join(raiz, 'Projects/alfa/projeto.json'), JSON.stringify({ nome: 'Alfa', descricao: 'd', icone: 'A', cor: '#112233', cliente: 'acme', colaboradores: [], skills: [], fontes: [] }));
  await writeFile(join(raiz, 'Projects/alfa/MEMORY.md'), '# Alfa\n\n- 2026-10-01 [responsável]: Ana\n');
  for (const p of Object.keys(pessoas)) definirSenha(raiz, p, `senha-${p}-12345`);
  usarFila(raiz, filaEmMemoria());
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha: `senha-${usuario}-12345` }) });
  const headers = { cookie: e.headers.get('set-cookie').split(';')[0] };
  const csrf = (await (await fetch(url + '/api/projetos', { headers })).json()).csrf;
  return {
    raiz,
    g: {
      get: (rota) => fetch(url + rota, { headers }),
      post: (rota, corpo, { semCsrf = false } = {}) => fetch(url + rota, { method: 'POST', headers: { ...headers, 'content-type': 'application/json', ...(semCsrf ? {} : { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) }),
    },
  };
}

test('desligado: /memoria dá o 404 de hoje; POST fato e fato-acao dão 404 antes do CSRF', async (t) => {
  const { g } = await subir(t, { modulos: {} });
  const r = await g.get('/api/projetos/alfa/memoria');
  assert.deepEqual([r.status, await r.json()], [404, { erro: 'Arquivo não encontrado.' }]);
  for (const c of ['/api/projetos/fato', '/api/projetos/fato-acao']) assert.equal((await g.post(c, {}, { semCsrf: true })).status, 404);
  const lista = await (await g.get('/api/projetos')).json();
  assert.ok(!('memoria' in lista)); assert.ok(lista.projetos.every((p) => !('contagem' in p)));
});

test('ligado: dono lê a memória, cria fato e age nele; liga e desliga sem reiniciar', async (t) => {
  const { g, raiz } = await subir(t, { modulos: ligado });
  const r = await g.get('/api/projetos/alfa/memoria');
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal((await r.json()).resumo.responsavel, 'Ana');
  assert.equal((await g.post('/api/projetos/fato', { slug: 'alfa', tipo: 'prazo', texto: 'entrega', ate: '2026-12-01' })).status, 200);
  const linha = (await readFile(join(raiz, 'Projects/alfa/MEMORY.md'), 'utf8')).split('\n').find((l) => l.includes('entrega'));
  assert.equal((await g.post('/api/projetos/fato-acao', { slug: 'alfa', caminho: 'Projects/alfa/MEMORY.md', linha, acao: 'resolver' })).status, 200);
  assert.match(await readFile(join(raiz, 'Projects/alfa/MEMORY.md'), 'utf8'), /resolvido 2026-10-29/);
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: {} }));
  assert.equal((await g.get('/api/projetos/alfa/memoria')).status, 404);
  assert.equal((await g.post('/api/projetos/fato', { slug: 'alfa', tipo: 'regra', texto: 'x' })).status, 404);
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: ligado }));
  assert.equal((await g.get('/api/projetos/alfa/memoria')).status, 200);
});

test('ligado: sessão que perdeu o papel de dono leva 403 na memória e nos fatos', async (t) => {
  const { g, raiz } = await subir(t, { modulos: ligado, usuario: 'bia' });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, bia: {} }));
  assert.equal((await g.get('/api/projetos/alfa/memoria')).status, 403);
  for (const c of ['fato', 'fato-acao']) assert.equal((await g.post('/api/projetos/' + c, { slug: 'alfa' })).status, 403, c);
});

test('/api/projetos ligado traz o cartão _casa primeiro com o nome do cliente', async (t) => {
  const { g } = await subir(t, { modulos: ligado });
  const lista = await (await g.get('/api/projetos')).json();
  assert.equal(lista.memoria, true);
  assert.deepEqual(lista.projetos[0], { slug: '_casa', nome: 'Teste', arquivos: 0, imagem: null, contagem: { atrasados: 0, sim: 0 } });
  assert.equal(lista.projetos[1].slug, 'alfa');
});

test('/api/projetos ligado, para colaborador: o JSON de desligado (sem _casa, sem memoria, sem contagem)', async (t) => {
  const { g, raiz } = await subir(t, { modulos: ligado, usuario: 'bia' });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ dono: { dono: true }, bia: {} }));
  const lista = await (await g.get('/api/projetos')).json();
  assert.ok(!('memoria' in lista));
  assert.deepEqual(lista.projetos.map((p) => p.slug), ['alfa']);
  assert.ok(lista.projetos.every((p) => !('contagem' in p)));
});

test('pendências e contador: só proposta de linha; "ainda vale?" e edição de arquivo ficam na gaveta da fila', async (t) => {
  const { g, raiz } = await subir(t, { modulos: ligado });
  const base = { pessoa: 'bia', caminho: 'Projects/alfa/MEMORY.md', criadaEm: new Date(AGORA).toISOString(), estado: 'pendente' };
  await filaDe(raiz).inserir({ ...base, id: 'p-linha', tipo: 'linha', linha: '- 2026-10-29 [prazo]: entrega (via @bia)', existentes: [] });
  await filaDe(raiz).inserir({ ...base, id: 'p-conf', tipo: 'confirmacao', linha: '- 2026-09-01: nota velha', confirmadoEm: '2026-09-01' });
  await filaDe(raiz).inserir({ ...base, id: 'p-edic', tipo: 'edicao', conteudo: '# Alfa\n', base: 'x', motivo: 'limpeza' });
  const m = await (await g.get('/api/projetos/alfa/memoria')).json();
  assert.deepEqual(m.pendencias.filter((x) => x.tipo === 'sim').map((x) => x.propostaId), ['p-linha']);
  const lista = await (await g.get('/api/projetos')).json();
  assert.equal(lista.projetos.find((p) => p.slug === 'alfa').sim ?? lista.projetos.find((p) => p.slug === 'alfa').contagem?.sim, 1);
});
