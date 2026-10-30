import test from 'node:test';
import assert from 'node:assert/strict';
import { criarGithub, criarServidor, TOOLS, donosPermitidos } from './github-mcp.mjs';
import { precisaDeSim, conferir, registroEmMemoria } from '../aprovacao/aprovacao.mjs';
import { modoDaTool } from '../aprovacao/permissoes.mjs';

// fetch falso: nenhuma chamada sai da máquina.
function falso({ padrao = 'main', existe = false } = {}) {
  const chamadas = [];
  const buscar = async (url, o = {}) => {
    const metodo = o.method ?? 'GET', corpo = o.body ? JSON.parse(o.body) : null;
    chamadas.push({ metodo, url, corpo });
    const ok = (j, status = 200) => ({ ok: true, status, json: async () => j });
    if (url.includes('/git/ref/heads/')) return ok({ object: { sha: 'abc' } });
    if (url.includes('/git/refs')) return ok({ object: { sha: 'abc' } }, 201);
    if (url.includes('/contents/')) return metodo === 'GET' ? (existe ? ok({ sha: 'velho' }) : { ok: false, status: 404, json: async () => ({}) }) : ok({ commit: { sha: 'c1' } });
    if (url.endsWith('/pulls')) return ok({ number: 7, html_url: 'https://github.com/gacherubini/x/pull/7' }, 201);
    return ok({ default_branch: padrao });
  };
  return { buscar, chamadas, escritas: () => chamadas.filter(c => c.metodo !== 'GET') };
}
const gh = f => criarGithub({ token: 't', env: {}, buscar: f.buscar });

test('branch padrão e main/master são recusados nas três tools, sem nenhuma escrita', async () => {
  const f = falso({ padrao: 'develop' });
  const g = gh(f);
  for (const branch of ['main', 'master', 'MAIN', 'develop']) {
    await assert.rejects(g.criar_branch({ repo: 'gacherubini/x', branch }), /recusada/, branch);
    await assert.rejects(g.gravar_arquivo({ repo: 'gacherubini/x', branch, caminho: 'a.md', conteudo: 'x', mensagem: 'm' }), /recusada/, branch);
    await assert.rejects(g.abrir_pr_draft({ repo: 'gacherubini/x', branch, titulo: 't' }), /recusada/, branch);
  }
  assert.equal(f.escritas().length, 0);
});

test('dono fora da lista e repo malformado são recusados antes de qualquer chamada', async () => {
  const f = falso();
  const g = gh(f);
  for (const repo of ['outro/x', 'gacherubini', 'gacherubini/x/y', '../x', 'gacherubini/..']) await assert.rejects(g.criar_branch({ repo, branch: 'feat/a' }), /repo|dono/, repo);
  assert.equal(f.chamadas.length, 0);
  assert.deepEqual(donosPermitidos({}), ['gacherubini']);
  assert.deepEqual(donosPermitidos({ GITHUB_DONOS: 'A, b' }), ['a', 'b']);
  await criarGithub({ token: 't', env: { GITHUB_DONOS: 'outro' }, buscar: f.buscar }).criar_branch({ repo: 'Outro/x', branch: 'feat/a' });
});

test('criar branch parte do padrão; gravar cria ou atualiza com o sha; o PR sai draft', async () => {
  const f = falso();
  const g = gh(f);
  assert.deepEqual(await g.criar_branch({ repo: 'gacherubini/x', branch: 'feat/a' }), { repo: 'gacherubini/x', branch: 'feat/a', sha: 'abc' });
  assert.deepEqual(f.escritas()[0].corpo, { ref: 'refs/heads/feat/a', sha: 'abc' });
  const novo = await g.gravar_arquivo({ repo: 'gacherubini/x', branch: 'feat/a', caminho: 'docs/a.md', conteudo: 'oi', mensagem: 'm' });
  assert.equal(novo.criado, true);
  assert.deepEqual(f.escritas().at(-1).corpo, { message: 'm', content: Buffer.from('oi').toString('base64'), branch: 'feat/a' });
  const f2 = falso({ existe: true });
  assert.equal((await gh(f2).gravar_arquivo({ repo: 'gacherubini/x', branch: 'feat/a', caminho: 'a.md', conteudo: 'oi', mensagem: 'm' })).criado, false);
  assert.equal(f2.escritas()[0].corpo.sha, 'velho');
  const pr = await g.abrir_pr_draft({ repo: 'gacherubini/x', branch: 'feat/a', titulo: 'T', descricao: 'D' });
  assert.deepEqual(pr, { repo: 'gacherubini/x', numero: 7, url: 'https://github.com/gacherubini/x/pull/7', draft: true });
  assert.deepEqual(f.escritas().at(-1).corpo, { title: 'T', body: 'D', head: 'feat/a', base: 'main', draft: true });
  await assert.rejects(g.gravar_arquivo({ repo: 'gacherubini/x', branch: 'feat/a', caminho: '../x', conteudo: 'o', mensagem: 'm' }), /caminho/);
});

test('merge e qualquer outra tool não existem; o servidor só executa as três', async () => {
  assert.deepEqual(Object.keys(TOOLS), ['criar_branch', 'gravar_arquivo', 'abrir_pr_draft']);
  const s = criarServidor(gh(falso()));
  assert.deepEqual(s.listar().map(t => t.name), Object.keys(TOOLS));
  for (const nome of ['merge', 'merge_pr', 'delete_branch', '__proto__', 'constructor', 'api']) await assert.rejects(s.executar(nome, {}), /permitida/, nome);
  assert.ok(s.listar().every(t => t.annotations.destructiveHint === true && /sim/.test(t.description)));
});

test('toda tool do servidor github_escrita pede o "sim" e conta como escrita', async () => {
  for (const nome of Object.keys(TOOLS)) {
    const tool = `github_escrita__${nome}`;
    assert.ok(precisaDeSim(tool, { repo: 'gacherubini/x' }), tool);
    assert.equal(modoDaTool(tool, {}), 'escrita', tool);
  }
  // O hook barra a chamada até a pessoa aceitar: o primeiro pedido fica pendente.
  const registro = registroEmMemoria();
  const r = await conferir(registro, { agente: 'gustavo', chave: 'c', toolName: 'github_escrita__abrir_pr_draft', params: { repo: 'gacherubini/x', branch: 'feat/a', titulo: 'T' } });
  assert.equal(r.passa, false);
  assert.equal(r.nova, true);
});
