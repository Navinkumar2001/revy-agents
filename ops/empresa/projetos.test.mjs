import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { adicionarArquivo, criarProjeto, definirImagem, MAX_IMAGEM, removerImagem, filtrarIndice, importarDoClaude, lerProjeto, listarColheita, listarProjetos, podeVer, removerArquivo, removerProjeto, salvarProjeto, slugDe } from './projetos.mjs';
import { linkOuPular } from '../testes/teste-fs.mjs';
import { arquivoPessoas } from '../comum/caminhos.mjs';

function fixture(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'projetos-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true }); mkdirSync(join(raiz, 'Projects'));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: {}, bia: {}, gustavo: { dono: true } }));
  writeFileSync(join(raiz, 'Projects', '_indice.md'), '# Projects\n\nIntro.\n\n## Ativos\n\n- [Solto](solto.md): arquivo solto.\n\n## Encerrados\n');
  writeFileSync(join(raiz, 'Projects', 'solto.md'), 'x');
  return raiz;
}
const dados = { nome: 'Obra São João', descricao: 'Casa na praia', icone: 'S', cor: '#aabbcc', colaboradores: ['ana'] };
const hoje = new Date('2026-10-18T12:00:00Z');
const rejeita = (fn, status) => assert.throws(fn, e => e.status === status);

test('slugDe tira acento e junta com hífen', () => {
  assert.equal(slugDe('Obra São João!'), 'obra-sao-joao');
});

test('criar escreve os arquivos, a linha do índice e preserva o resto', t => {
  const raiz = fixture(t);
  const { slug, mexidos } = criarProjeto(raiz, { ...dados, instrucoes: 'Seja breve.' }, hoje);
  assert.equal(slug, 'obra-sao-joao');
  assert.deepEqual(mexidos, ['Projects/obra-sao-joao/', 'Projects/obra-sao-joao/_indice.md', 'Projects/obra-sao-joao/arquivos/_indice.md', 'Projects/_indice.md']);
  const p = lerProjeto(raiz, slug);
  assert.equal(p.criado, '2026-10-18');
  assert.equal(p.instrucoes, 'Seja breve.');
  assert.deepEqual(p.arquivos, []);
  assert.match(readFileSync(join(raiz, 'Projects', slug, 'MEMORY.md'), 'utf8'), /^# Memória do projeto Obra São João/);
  const indiceProjeto = readFileSync(join(raiz, 'Projects', slug, '_indice.md'), 'utf8');
  assert.match(indiceProjeto, /^# Obra São João/);
  for (const item of ['INSTRUCOES.md', 'MEMORY.md', 'projeto.json', 'arquivos/']) assert.match(indiceProjeto, new RegExp('`' + item.replace('.', '\\.') + '`'));
  assert.match(readFileSync(join(raiz, 'Projects', slug, 'arquivos', '_indice.md'), 'utf8'), /^# Arquivos/);
  const idx = readFileSync(join(raiz, 'Projects', '_indice.md'), 'utf8');
  assert.equal(idx, '# Projects\n\nIntro.\n\n## Ativos\n\n- [Solto](solto.md): arquivo solto.\n- [Obra São João](obra-sao-joao/INSTRUCOES.md): Casa na praia\n\n## Encerrados\n');
  assert.equal(criarProjeto(raiz, dados, hoje).slug, 'obra-sao-joao-2');
  assert.deepEqual(listarProjetos(raiz).map(x => x.slug), ['obra-sao-joao', 'obra-sao-joao-2']);
});

test('criar valida o formato', t => {
  const raiz = fixture(t);
  rejeita(() => criarProjeto(raiz, { ...dados, colaboradores: ['fantasma'] }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, cor: 'azul' }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, nome: '' }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, nome: 'a\nb' }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, icone: 'abcde' }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, descricao: 'x'.repeat(301) }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, instrucoes: 'x'.repeat(20001) }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, nome: '!' }), 400);
  assert.deepEqual(listarProjetos(raiz), []);
});

test('skills: criar e salvar guardam a lista, e ler sem o campo devolve []', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, { ...dados, skills: ['anotar', 'resumo-manha'] }, hoje);
  assert.deepEqual(lerProjeto(raiz, slug).skills, ['anotar', 'resumo-manha']);
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, 'Projects', slug, 'projeto.json'), 'utf8')).skills, ['anotar', 'resumo-manha']);
  salvarProjeto(raiz, slug, { skills: ['anotar'] });
  assert.deepEqual(lerProjeto(raiz, slug).skills, ['anotar']);
  salvarProjeto(raiz, slug, { instrucoes: 'Oi' });
  assert.deepEqual(lerProjeto(raiz, slug).skills, ['anotar']);
  salvarProjeto(raiz, slug, { skills: [] });
  assert.deepEqual(lerProjeto(raiz, slug).skills, []);
  mkdirSync(join(raiz, 'Projects', 'antigo'), { recursive: true });
  writeFileSync(join(raiz, 'Projects', 'antigo', 'projeto.json'), JSON.stringify({ nome: 'Antigo', descricao: '', icone: 'A', cor: '#aabbcc', colaboradores: [] }));
  assert.deepEqual(lerProjeto(raiz, 'antigo').skills, []);
});

test('skills valida formato: repetida some, inválida e demais voltam 400', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, { ...dados, skills: ['anotar', 'anotar'] }, hoje);
  assert.deepEqual(lerProjeto(raiz, slug).skills, ['anotar']);
  rejeita(() => criarProjeto(raiz, { ...dados, skills: ['Com Espaço'] }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, skills: ['9nove'] }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, skills: ['anotar', '../x'] }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, skills: [5] }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, skills: 'anotar' }), 400);
  rejeita(() => criarProjeto(raiz, { ...dados, skills: Array.from({ length: 21 }, (_, i) => 's' + String(i).padStart(2, '0')) }), 400);
  assert.equal(criarProjeto(raiz, { ...dados, nome: 'Cheio', skills: Array.from({ length: 20 }, (_, i) => 's' + String(i).padStart(2, '0')) }, hoje).slug, 'cheio');
  rejeita(() => salvarProjeto(raiz, slug, { skills: ['x y'] }), 400);
  assert.deepEqual(lerProjeto(raiz, slug).skills, ['anotar']);
});

test('fontes: criar e salvar guardam a lista, e ler sem o campo devolve []', t => {
  const raiz = fixture(t);
  const lista = [{ tipo: 'notion', url: 'https://www.notion.so/obra' }, { tipo: 'web', url: 'https://obra.example.com', nome: 'Site da obra' }];
  const { slug } = criarProjeto(raiz, { ...dados, fontes: lista }, hoje);
  assert.deepEqual(lerProjeto(raiz, slug).fontes, lista);
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, 'Projects', slug, 'projeto.json'), 'utf8')).fontes, lista);
  salvarProjeto(raiz, slug, { fontes: [{ tipo: 'drive', url: 'https://drive.google.com/drive/folders/abc' }] });
  assert.deepEqual(lerProjeto(raiz, slug).fontes, [{ tipo: 'drive', url: 'https://drive.google.com/drive/folders/abc' }]);
  salvarProjeto(raiz, slug, { instrucoes: 'Oi' });
  assert.deepEqual(lerProjeto(raiz, slug).fontes, [{ tipo: 'drive', url: 'https://drive.google.com/drive/folders/abc' }], 'preserva sem o campo');
  salvarProjeto(raiz, slug, { fontes: [] });
  assert.deepEqual(lerProjeto(raiz, slug).fontes, []);
  mkdirSync(join(raiz, 'Projects', 'antigo'), { recursive: true });
  writeFileSync(join(raiz, 'Projects', 'antigo', 'projeto.json'), JSON.stringify({ nome: 'Antigo', descricao: '', icone: 'A', cor: '#aabbcc', colaboradores: [] }));
  assert.deepEqual(lerProjeto(raiz, 'antigo').fontes, [], 'projeto antigo sem o campo');
  writeFileSync(join(raiz, 'Projects', 'antigo', 'projeto.json'), JSON.stringify({ nome: 'Antigo', descricao: '', icone: 'A', cor: '#aabbcc', colaboradores: [], fontes: 'https://x.com' }));
  assert.deepEqual(lerProjeto(raiz, 'antigo').fontes, [], 'campo fora do formato');
});

test('fontes valida formato: tipo, http, limites, controles e duplicadas somem', t => {
  const raiz = fixture(t);
  const base = { ...dados, nome: 'Fontes' };
  for (const tipo of ['Slack', 'rd station', '../x', 'a', '', 5, null, 'x'.repeat(41), 'a"b']) rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo, url: 'https://x.com' }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'notion', url: 'notion.so/x' }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'rd-station', url: 'crm.rdstation.com/x' }] }), 400, 'conexão nova também pede http');
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'drive', url: 'ftp://x.com' }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'web', url: '' }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'web', url: 'https://' + 'x'.repeat(293) }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'web', url: 'https://x\u0000' }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'web', url: 'Grupo do cliente' }] }), 400, 'nome de grupo sem http não vale');
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'notion', url: 'https://x.com', nome: 'n'.repeat(81) }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [{ tipo: 'notion', url: 'https://x.com', nome: 'a\nb' }] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: [5] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: ['https://x.com'] }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: 'https://x.com' }), 400);
  rejeita(() => criarProjeto(raiz, { ...base, fontes: Array.from({ length: 11 }, (_, i) => ({ tipo: 'web', url: `https://x${i}.com` })) }), 400);
  const { slug } = criarProjeto(raiz, { ...base, fontes: [
    { tipo: 'web', url: 'https://x.com' },
    { tipo: 'web', url: 'https://x.com' },
    { tipo: 'drive', url: 'https://' + 'w'.repeat(72) },
    { tipo: 'notion', url: 'https://' + 'n'.repeat(292), nome: ' Página ' },
  ] }, hoje);
  assert.deepEqual(lerProjeto(raiz, slug).fontes, [
    { tipo: 'web', url: 'https://x.com' },
    { tipo: 'drive', url: 'https://' + 'w'.repeat(72) },
    { tipo: 'notion', url: 'https://' + 'n'.repeat(292), nome: 'Página' },
  ]);
  rejeita(() => salvarProjeto(raiz, slug, { fontes: [{ tipo: 'web', url: 'sem http' }] }), 400);
  assert.equal(lerProjeto(raiz, slug).fontes.length, 3);
  // Conexões do escritório (Composio, login próprio) entram com o id delas como tipo.
  salvarProjeto(raiz, slug, { fontes: [{ tipo: 'rd-station', url: 'https://crm.rdstation.com/deal/1' }, { tipo: 'github', url: 'https://github.com/a/b', nome: 'Repo' }] });
  assert.deepEqual(lerProjeto(raiz, slug).fontes, [{ tipo: 'rd-station', url: 'https://crm.rdstation.com/deal/1' }, { tipo: 'github', url: 'https://github.com/a/b', nome: 'Repo' }]);
});

test('imagem do projeto: confere pelos bytes, troca a anterior, sobrevive ao salvar e some ao remover', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, dados, hoje);
  const pasta = join(raiz, 'Projects', slug);
  assert.equal(lerProjeto(raiz, slug).imagem, null);
  const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
  const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(16)]);
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(16)]);
  rejeita(() => definirImagem(raiz, slug, Buffer.from('GIF89a' + 'x'.repeat(20))), 400);
  rejeita(() => definirImagem(raiz, slug, Buffer.from('%PDF-1.4')), 400);
  rejeita(() => definirImagem(raiz, slug, Buffer.alloc(0)), 400);
  rejeita(() => definirImagem(raiz, slug, Buffer.concat([PNG, Buffer.alloc(MAX_IMAGEM)])), 413);
  rejeita(() => definirImagem(raiz, 'nao-existe', PNG), 404);
  rejeita(() => definirImagem(raiz, '../x', PNG), 400);
  const r = definirImagem(raiz, slug, PNG);
  assert.deepEqual(r.mexidos, [`Projects/${slug}/`]);
  assert.equal(r.imagem.nome, 'imagem.png');
  assert.deepEqual(readFileSync(join(pasta, 'imagem.png')), PNG);
  definirImagem(raiz, slug, WEBP);
  assert.equal(existsSync(join(pasta, 'imagem.png')), false, 'a anterior sai');
  assert.equal(lerProjeto(raiz, slug).imagem.formato, 'webp');
  definirImagem(raiz, slug, JPG);
  assert.deepEqual(readdirSync(pasta).filter(n => n.startsWith('imagem.')), ['imagem.jpg']);
  salvarProjeto(raiz, slug, { descricao: 'Outra' });
  assert.equal(lerProjeto(raiz, slug).imagem.nome, 'imagem.jpg', 'salvar não apaga a imagem');
  assert.equal(lerProjeto(raiz, slug).arquivos.length, 0, 'a imagem não vira arquivo de conhecimento');
  assert.deepEqual(removerImagem(raiz, slug).mexidos, [`Projects/${slug}/`]);
  assert.equal(lerProjeto(raiz, slug).imagem, null);
  rejeita(() => removerImagem(raiz, slug), 404);
});

test('salvar atualiza campos e a linha, mantendo slug e criado', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, dados, hoje);
  salvarProjeto(raiz, slug, { nome: 'Outro nome', descricao: 'Nova', instrucoes: 'Oi', colaboradores: ['bia'] });
  const p = lerProjeto(raiz, slug);
  assert.equal(p.slug, slug); assert.equal(p.criado, '2026-10-18'); assert.equal(p.nome, 'Outro nome'); assert.equal(p.instrucoes, 'Oi');
  assert.match(readFileSync(join(raiz, 'Projects', '_indice.md'), 'utf8'), /- \[Outro nome\]\(obra-sao-joao\/INSTRUCOES\.md\): Nova\n/);
  rejeita(() => salvarProjeto(raiz, 'nao-existe', {}), 404);
  rejeita(() => salvarProjeto(raiz, slug, { colaboradores: ['x'] }), 400);
});

test('remover arquiva e move a linha para Encerrados', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, dados, hoje);
  const { mexidos } = removerProjeto(raiz, slug);
  assert.ok(mexidos.includes('Archives/projetos/obra-sao-joao/'));
  assert.ok(!existsSync(join(raiz, 'Projects', slug)));
  assert.ok(existsSync(join(raiz, 'Archives', 'projetos', slug, 'projeto.json')));
  const idx = readFileSync(join(raiz, 'Projects', '_indice.md'), 'utf8');
  assert.ok(idx.indexOf('## Encerrados') < idx.indexOf('../Archives/projetos/obra-sao-joao/INSTRUCOES.md'));
  assert.ok(!idx.includes('](obra-sao-joao/'));
  assert.ok(idx.includes('[Solto]'));
  assert.equal(lerProjeto(raiz, slug), null);
});

test('arquivos: valida nome, tipo, bytes, duplicado e remove', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, dados, hoje);
  const pdf = Buffer.from('%PDF-1.4 x');
  assert.deepEqual(adicionarArquivo(raiz, slug, 'Planta Baixa.pdf', pdf), { nome: 'Planta-Baixa.pdf', mexidos: [`Projects/${slug}/arquivos/`, `Projects/${slug}/arquivos/_indice.md`] });
  assert.match(readFileSync(join(raiz, `Projects/${slug}/arquivos/_indice.md`), 'utf8'), /Planta-Baixa\.pdf/);
  adicionarArquivo(raiz, slug, 'notas.md', Buffer.from('oi'));
  rejeita(() => adicionarArquivo(raiz, slug, 'Planta Baixa.pdf', pdf), 409);
  rejeita(() => adicionarArquivo(raiz, slug, 'x.exe', pdf), 400);
  rejeita(() => adicionarArquivo(raiz, slug, 'falso.pdf', Buffer.from('nao')), 400);
  assert.equal(adicionarArquivo(raiz, slug, '../x.pdf', pdf).nome, 'x.pdf');
  removerArquivo(raiz, slug, 'x.pdf');
  rejeita(() => adicionarArquivo(raiz, slug, 'a.pdf', Buffer.concat([pdf, Buffer.alloc(20 * 1048576)])), 413);
  rejeita(() => adicionarArquivo(raiz, 'nao-existe', 'a.pdf', pdf), 404);
  assert.deepEqual(lerProjeto(raiz, slug).arquivos.map(a => a.nome), ['Planta-Baixa.pdf', 'notas.md']);
  removerArquivo(raiz, slug, 'notas.md');
  assert.doesNotMatch(readFileSync(join(raiz, `Projects/${slug}/arquivos/_indice.md`), 'utf8'), /notas\.md/);
  rejeita(() => removerArquivo(raiz, slug, 'notas.md'), 404);
});

test('podeVer: dono, colaboradores e o perfil reflexao veem o projeto, os outros não', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, dados, hoje);
  for (const rel of [`Projects/${slug}`, `Projects/${slug}/INSTRUCOES.md`, `Projects/${slug}/arquivos/a.pdf`]) {
    assert.equal(podeVer(raiz, 'gustavo', rel), true);
    assert.equal(podeVer(raiz, 'ana', rel), true);
    assert.equal(podeVer(raiz, 'bia', rel), false);
    assert.equal(podeVer(raiz, 'desconhecida', rel), false);
    assert.equal(podeVer(raiz, 'reflexao', rel), true);
  }
  assert.equal(podeVer(raiz, 'bia', 'Projects/solto.md'), true);
  assert.equal(podeVer(raiz, 'bia', 'Projects/_indice.md'), true);
  assert.equal(podeVer(raiz, 'bia', 'Projects'), true);
  assert.equal(podeVer(raiz, 'bia', 'Spaces/x.md'), true);
  mkdirSync(join(raiz, 'Projects', 'sem-json'));
  assert.equal(podeVer(raiz, 'bia', 'Projects/sem-json/a.md'), true);
  removerProjeto(raiz, slug);
  assert.equal(podeVer(raiz, 'bia', `Archives/projetos/${slug}/INSTRUCOES.md`), false);
  assert.equal(podeVer(raiz, 'ana', `Archives/projetos/${slug}/INSTRUCOES.md`), true);
});

test('filtrarIndice tira as linhas de projetos que a pessoa não vê', t => {
  const raiz = fixture(t);
  const a = criarProjeto(raiz, dados, hoje).slug;
  const b = criarProjeto(raiz, { ...dados, nome: 'Outra', colaboradores: [] }, hoje).slug;
  removerProjeto(raiz, b);
  const idx = readFileSync(join(raiz, 'Projects', '_indice.md'), 'utf8');
  const bia = filtrarIndice(raiz, 'bia', 'Projects', idx);
  assert.ok(bia.includes('[Solto]') && !bia.includes(`${a}/`) && !bia.includes(`${b}/`), bia);
  const ana = filtrarIndice(raiz, 'ana', 'Projects', idx);
  assert.ok(ana.includes(`](${a}/`) && !ana.includes(`${b}/`));
  assert.equal(filtrarIndice(raiz, 'gustavo', 'Projects', idx), idx);
});

test('filtrarIndice olha todos os links da linha, em qualquer versão do caminho', t => {
  const raiz = fixture(t);
  const a = criarProjeto(raiz, dados, hoje).slug;
  const b = criarProjeto(raiz, { ...dados, nome: 'Outra', colaboradores: [] }, hoje).slug;
  removerProjeto(raiz, b);
  const texto = [
    `- [A](${a}/INSTRUCOES.md) e [B](${b}/INSTRUCOES.md): dois links`,
    `- [B](${b}/INSTRUCOES.md): só o alheio`,
    `- [A](${a}/INSTRUCOES.md): só o meu`,
  ].join('\n');
  const bia = filtrarIndice(raiz, 'bia', 'Projects', texto);
  assert.ok(!bia.includes(`${a}/`) && !bia.includes(`${b}/`), bia);
  const ana = filtrarIndice(raiz, 'ana', 'Projects', texto);
  assert.ok(ana.includes(`${a}/`) && !ana.includes(`${b}/`), ana);
  // Arquivado a minúsculas: o link ../archives/... não escapa da regra.
  const velho = `- [V](../archives/projetos/${b}/INSTRUCOES.md) e [W](../Archives/projetos/${b}/INSTRUCOES.md): encerrados`;
  assert.equal(filtrarIndice(raiz, 'bia', 'Projects', velho), '');
  assert.equal(filtrarIndice(raiz, 'ana', 'Projects', velho), '');
  assert.equal(filtrarIndice(raiz, 'gustavo', 'Projects', velho), velho);
});

test('podeVer: variações do caminho não furam a regra', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, dados, hoje);
  for (const rel of [`projects/${slug}/a`, `PROJECTS/${slug.toUpperCase()}/a`, `Projects//${slug}/a`, `Projects/./${slug}/a`, `/Projects/${slug}/a`, `./Archives/../Projects/${slug}/a`, `Projects/x/../${slug}/a`]) assert.equal(podeVer(raiz, 'bia', rel), false, rel);
  removerProjeto(raiz, slug);
  for (const rel of [`./Archives/projetos/${slug}/a`, `/Archives/projetos/${slug}/a`, `archives/Projetos/${slug}/a`]) assert.equal(podeVer(raiz, 'bia', rel), false, rel);
  assert.equal(podeVer(raiz, 'ana', `/archives/projetos/${slug}/a`), true);
});

test('slug novo evita colisão com arquivados, e arquivar duas vezes funciona', t => {
  const raiz = fixture(t);
  const a = criarProjeto(raiz, { ...dados, nome: 'Casa' }, hoje).slug;
  removerProjeto(raiz, a);
  const b = criarProjeto(raiz, { ...dados, nome: 'Casa' }, hoje).slug;
  assert.equal(b, 'casa-2');
  removerProjeto(raiz, b);
});

test('lerProjeto ignora link quebrado em arquivos/', t => {
  const raiz = fixture(t);
  const { slug } = criarProjeto(raiz, dados, hoje);
  if (!linkOuPular(t, () => symlinkSync(join(raiz, 'nada'), join(raiz, 'Projects', slug, 'arquivos', 'quebrado.pdf')))) return;
  assert.deepEqual(lerProjeto(raiz, slug).arquivos, []);
});

// Colheita de teste no formato assumido: <nome>/INSTRUCOES.md + <nome>/arquivos/, e uma linha
// `- \`<nome>\` — <descrição>` por Project no _indice.md.
function colheita(raiz, nome, { instrucoes, arquivos = {}, indice } = {}) {
  const base = join(raiz, 'Resources', 'claude-projects'), pasta = join(base, nome);
  mkdirSync(join(pasta, 'arquivos'), { recursive: true });
  if (indice !== undefined) writeFileSync(join(base, '_indice.md'), indice);
  if (instrucoes !== undefined) writeFileSync(join(pasta, 'INSTRUCOES.md'), instrucoes);
  for (const [n, bytes] of Object.entries(arquivos)) writeFileSync(join(pasta, 'arquivos', n), bytes);
  return pasta;
}
const indiceColheita = '# claude-projects\n\n- `Obra São João` — Casa na praia\n';

test('listarColheita lê as pastas e não lança com pasta ilegível', t => {
  const raiz = fixture(t);
  assert.deepEqual(listarColheita(raiz), []);
  const base = join(raiz, 'Resources', 'claude-projects');
  colheita(raiz, 'alfa', { instrucoes: 'Oi', arquivos: { 'planta.pdf': '%PDF-1.4', 'x.exe': 'nao', '.oculto': 'x' } });
  mkdirSync(join(base, 'Beta'));
  if (!linkOuPular(t, () => symlinkSync(join(raiz, 'nada'), join(base, 'Beta', 'arquivos')))) return;
  symlinkSync(join(raiz, 'nada'), join(base, 'quebrada'));
  writeFileSync(join(base, 'solto.md'), 'x');
  const l = listarColheita(raiz);
  assert.deepEqual(l.map(x => x.nome), ['alfa', 'Beta']);
  assert.deepEqual(l[0], { nome: 'alfa', pasta: 'Resources/claude-projects/alfa', temInstrucoes: true, arquivos: 1 });
  assert.deepEqual(l[1], { nome: 'Beta', pasta: 'Resources/claude-projects/Beta', temInstrucoes: false, arquivos: 0 });
});

test('importarDoClaude vira projeto com instruções, arquivos e linha no índice', t => {
  const raiz = fixture(t);
  colheita(raiz, 'Obra São João', {
    instrucoes: 'Seja breve.',
    arquivos: { 'Planta Baixa.pdf': '%PDF-1.4 x', 'nota.txt': 'oi', 'x.exe': 'nao' },
    indice: indiceColheita,
  });
  const r = importarDoClaude(raiz, 'Obra São João');
  assert.equal(r.slug, 'obra-sao-joao');
  assert.deepEqual(r.importados, ['Planta-Baixa.pdf', 'nota.txt']);
  assert.ok(r.mexidos.includes('Projects/obra-sao-joao/') && r.mexidos.includes('Projects/_indice.md') && r.mexidos.includes('Projects/obra-sao-joao/arquivos/'));
  assert.ok(r.mexidos.includes('Projects/obra-sao-joao/_indice.md') && r.mexidos.includes('Projects/obra-sao-joao/arquivos/_indice.md'));
  const p = lerProjeto(raiz, r.slug);
  assert.equal(p.nome, 'Obra São João'); assert.equal(p.descricao, 'Casa na praia');
  assert.equal(p.icone, ''); assert.equal(p.cor, '#A3A3A3');
  assert.deepEqual(p.colaboradores, []); assert.equal(p.instrucoes, 'Seja breve.');
  assert.deepEqual(p.arquivos.map(a => a.nome), ['Planta-Baixa.pdf', 'nota.txt']);
  assert.match(readFileSync(join(raiz, 'Projects', '_indice.md'), 'utf8'), /- \[Obra São João\]\(obra-sao-joao\/INSTRUCOES\.md\): Casa na praia/);
});

test('importarDoClaude aceita instrucoes.md minúsculo e fica sem descrição sem índice', t => {
  const raiz = fixture(t);
  const pasta = colheita(raiz, 'Sem-Indice');
  writeFileSync(join(pasta, 'instrucoes.md'), 'Do Claude.');
  const r = importarDoClaude(raiz, 'Sem-Indice');
  assert.equal(r.slug, 'sem-indice');
  assert.deepEqual(r.importados, []);
  assert.ok(!r.mexidos.includes('Projects/sem-indice/arquivos/'));
  const p = lerProjeto(raiz, r.slug);
  assert.equal(p.nome, 'Sem Indice'); assert.equal(p.descricao, ''); assert.equal(p.instrucoes, 'Do Claude.');
});

test('importarDoClaude recusa nome com caminho, pasta inexistente e reimportação', t => {
  const raiz = fixture(t);
  for (const ruim of ['../x', 'a/b', 'a\\b', '', '.oculto']) rejeita(() => importarDoClaude(raiz, ruim), 400);
  rejeita(() => importarDoClaude(raiz, 'Nao Existe'), 404);
  colheita(raiz, 'Obra São João', { instrucoes: 'Oi', indice: indiceColheita });
  importarDoClaude(raiz, 'Obra São João');
  const pasta = join(raiz, 'Projects', 'obra-sao-joao');
  const antes = readdirSync(pasta).sort().join(',');
  rejeita(() => importarDoClaude(raiz, 'Obra São João'), 409);
  assert.equal(readdirSync(pasta).sort().join(','), antes);
  assert.equal(readFileSync(join(pasta, 'INSTRUCOES.md'), 'utf8'), 'Oi');
  assert.equal(listarProjetos(raiz).length, 1);
});

test('instruções acima do limite dão 400 sem criar projeto', t => {
  const raiz = fixture(t);
  colheita(raiz, 'Grande', { instrucoes: 'x'.repeat(20001) });
  rejeita(() => importarDoClaude(raiz, 'Grande'), 400);
  assert.deepEqual(listarProjetos(raiz), []);
  assert.equal(existsSync(join(raiz, 'Projects', 'grande')), false);
  assert.ok(!readFileSync(join(raiz, 'Projects', '_indice.md'), 'utf8').includes('Grande'));
});

test('cliente: grava só quando vem, valida o identificador e sobrevive a salvar sem o campo', (t) => {
  const r = fixture(t);
  const { slug } = criarProjeto(r, { ...dados, cliente: 'cliente-alfa' }, hoje);
  assert.equal(JSON.parse(readFileSync(join(r, 'Projects', slug, 'projeto.json'), 'utf8')).cliente, 'cliente-alfa');
  salvarProjeto(r, slug, { descricao: 'x' });
  assert.equal(lerProjeto(r, slug).cliente, 'cliente-alfa');
  assert.throws(() => criarProjeto(r, { ...dados, nome: 'B', cliente: '../x' }, hoje), /cliente: identificador/);
  const sem = criarProjeto(r, { ...dados, nome: 'Casa C' }, hoje);
  assert.ok(!('cliente' in JSON.parse(readFileSync(join(r, 'Projects', sem.slug, 'projeto.json'), 'utf8'))));
});

test('contaClaude: grava só quando vem, valida o nome e sai com null ou vazio', (t) => {
  const r = fixture(t);
  const { slug } = criarProjeto(r, { ...dados, contaClaude: 'trabalho' }, hoje);
  assert.equal(JSON.parse(readFileSync(join(r, 'Projects', slug, 'projeto.json'), 'utf8')).contaClaude, 'trabalho');
  salvarProjeto(r, slug, { descricao: 'x' });
  assert.equal(lerProjeto(r, slug).contaClaude, 'trabalho');
  rejeita(() => salvarProjeto(r, slug, { contaClaude: '../x' }), 400);
  rejeita(() => salvarProjeto(r, slug, { contaClaude: 'Com Espaço' }), 400);
  rejeita(() => salvarProjeto(r, slug, { contaClaude: 'a'.repeat(32) }), 400);
  assert.equal(lerProjeto(r, slug).contaClaude, 'trabalho');
  salvarProjeto(r, slug, { contaClaude: '' });
  assert.equal(lerProjeto(r, slug).contaClaude, undefined);
  salvarProjeto(r, slug, { contaClaude: 'pessoal' });
  salvarProjeto(r, slug, { contaClaude: null });
  assert.equal(lerProjeto(r, slug).contaClaude, undefined);
  const sem = criarProjeto(r, { ...dados, nome: 'Casa C' }, hoje);
  assert.ok(!('contaClaude' in JSON.parse(readFileSync(join(r, 'Projects', sem.slug, 'projeto.json'), 'utf8'))));
});

test('o ícone aceita o nome de um desenho da tela e continua recusando texto qualquer', async () => {
  const { DESENHOS, LOGOS } = await import('../../site/publico/projetos-comum.mjs').catch(() => ({ DESENHOS: null }));
  const { raiz } = { raiz: mkdtempSync(join(tmpdir(), 'icone-')) };
  mkdirSync(join(raiz, 'Projects')); mkdirSync(join(raiz, 'config'));
  writeFileSync(join(raiz, 'Projects', '_indice.md'), '# Projetos\n\n## Ativos\n\n## Encerrados\n');
  for (const nome of Object.keys(DESENHOS ? { ...DESENHOS, ...LOGOS } : { codigo: 1, lampada: 1, casa: 1, github: 1, revy: 1 })) criarProjeto(raiz, { nome: `p ${nome}`, descricao: '', icone: nome, cor: '#aabbcc', colaboradores: [] });
  assert.throws(() => criarProjeto(raiz, { nome: 'x y', descricao: '', icone: 'abcde', cor: '#aabbcc', colaboradores: [] }), /icone/);
  rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
});

