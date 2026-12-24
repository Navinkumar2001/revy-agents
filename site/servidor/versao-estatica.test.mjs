import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarVersaoEstatica } from './versao-estatica.mjs';

// Monta uma pasta de painel com os arquivos dados ({ 'a.js': 'conteúdo' }) e a apaga no fim do teste.
function pasta(t, arquivos) {
  const p = mkdtempSync(join(tmpdir(), 'versao-'));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(p, nome, '..'), { recursive: true });
    writeFileSync(join(p, nome), conteudo);
  }
  return p;
}
// Grava e empurra a data para a frente: no mesmo milissegundo o stat não veria a mudança.
let passo = 0;
function mudar(p, nome, conteudo) {
  writeFileSync(join(p, nome), conteudo);
  const quando = new Date(Date.now() + 5000 + ++passo * 1000);
  utimesSync(join(p, nome), quando, quando);
}

test('marca endereços locais de JS, CSS, imagem e fonte com a versão de cada um; deixa API, página, outro site, query e o service worker', (t) => {
  const p = pasta(t, { 'conversa.js': 'a', 'casca.css': 'b', 'marca.svg': 'c', 'markdown.mjs': 'd', 'voz-tela.js': 'e', 'fonts/manrope.ttf': 'f', 'a.js': 'g' });
  const v = criarVersaoEstatica({ pastas: [p] });
  const n = (e) => v.versao(e);
  for (const e of ['/conversa.js', '/casca.css', '/marca.svg', '/markdown.mjs', '/fonts/manrope.ttf']) assert.match(n(e), /^[0-9a-f]{12}$/, e);
  assert.notEqual(n('/conversa.js'), n('/casca.css'), 'cada arquivo tem a sua versão');
  const html = '<script type="module" src="/conversa.js"></script><link rel="stylesheet" href="/casca.css"><img src="/marca.svg">';
  assert.equal(v.marcar(html), `<script type="module" src="/conversa.js?v=${n('/conversa.js')}"></script><link rel="stylesheet" href="/casca.css?v=${n('/casca.css')}"><img src="/marca.svg?v=${n('/marca.svg')}">`);
  assert.equal(v.marcar("import { a } from './markdown.mjs';\nimport('./voz-tela.js')", '/conversa.js'), `import { a } from './markdown.mjs?v=${n('/markdown.mjs')}';\nimport('./voz-tela.js?v=${n('/voz-tela.js')}')`);
  assert.equal(v.marcar('@font-face{src:url(/fonts/manrope.ttf)}'), `@font-face{src:url(/fonts/manrope.ttf?v=${n('/fonts/manrope.ttf')})}`);
  const fica = `fetch('/api/estado'); location.href = '/conversa'; register('/sw.js'); '//cdn.x/y.js'; '/a.js?x=1'; 'https://x.com/a.js'; "/especulacao.json"`;
  assert.equal(v.marcar(fica), fica);
  assert.equal(v.marcar("'/nao-existe.js'"), "'/nao-existe.js'", 'endereço sem arquivo fica sem versão');
});

test('o endereço relativo resolve pela pasta de quem cita, e o solto de outra pasta é servido no endereço dado', (t) => {
  const p = pasta(t, { 'sub/a.mjs': "import './b.mjs';", 'sub/b.mjs': 'b', 'b.mjs': 'outro b' });
  const fora = pasta(t, { 'diff.mjs': 'diff' });
  const v = criarVersaoEstatica({ pastas: [p], arquivos: { '/diff.mjs': join(fora, 'diff.mjs') } });
  assert.ok(v.versao('/diff.mjs'));
  assert.notEqual(v.versao('/sub/b.mjs'), v.versao('/b.mjs'));
  assert.equal(v.marcar("'./b.mjs'", '/sub/a.mjs'), `'./b.mjs?v=${v.versao('/sub/b.mjs')}'`);
  assert.equal(v.marcar("'./b.mjs'", '/x.js'), `'./b.mjs?v=${v.versao('/b.mjs')}'`);
  assert.equal(v.marcar("'/diff.mjs'"), `'/diff.mjs?v=${v.versao('/diff.mjs')}'`);
});

test('mudar um arquivo muda só a versão dele e a de quem o importa (direto e indireto); o irmão fica', (t) => {
  const p = pasta(t, {
    'pagina.js': "import '/meio.mjs'; import '/irmao.mjs';",
    'meio.mjs': "import './folha.mjs';",
    'folha.mjs': 'folha',
    'irmao.mjs': 'irmão',
    'estilo.css': '.x{background:url(/fundo.svg)}',
    'fundo.svg': '<svg/>',
  });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora, validadeMs: 1000 });
  const antes = Object.fromEntries(['/pagina.js', '/meio.mjs', '/folha.mjs', '/irmao.mjs', '/estilo.css', '/fundo.svg'].map((e) => [e, v.versao(e)]));
  mudar(p, 'folha.mjs', 'folha nova');
  assert.equal(v.versao('/folha.mjs'), antes['/folha.mjs'], 'dentro da validade, a conta não refaz');
  agora = 1000;
  assert.notEqual(v.versao('/folha.mjs'), antes['/folha.mjs']);
  assert.notEqual(v.versao('/meio.mjs'), antes['/meio.mjs'], 'quem importa direto');
  assert.notEqual(v.versao('/pagina.js'), antes['/pagina.js'], 'quem importa por outro');
  assert.equal(v.versao('/irmao.mjs'), antes['/irmao.mjs'], 'irmão');
  assert.equal(v.versao('/estilo.css'), antes['/estilo.css']);
  mudar(p, 'fundo.svg', '<svg viewBox="0 0 1 1"/>');
  agora = 2000;
  assert.notEqual(v.versao('/estilo.css'), antes['/estilo.css'], 'o CSS cita a imagem pelo url()');
  assert.equal(v.versao('/irmao.mjs'), antes['/irmao.mjs']);
});

test('mesmo conteúdo, mesma versão: tocar a data sem mudar nada não troca o endereço', (t) => {
  const p = pasta(t, { 'a.js': 'igual' });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora, validadeMs: 1 });
  const antes = v.versao('/a.js');
  mudar(p, 'a.js', 'igual');
  agora = 10;
  assert.equal(v.versao('/a.js'), antes);
});

test('import em ciclo não trava: o ciclo divide uma versão, e mudar um dele muda o ciclo e quem o importa', (t) => {
  const p = pasta(t, { 'a.mjs': "import './b.mjs';", 'b.mjs': "import './a.mjs'; import './c.mjs';", 'c.mjs': 'c', 'cima.js': "import '/a.mjs';", 'so.mjs': "import './so.mjs';" });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora, validadeMs: 1 });
  assert.equal(v.versao('/a.mjs'), v.versao('/b.mjs'));
  assert.ok(v.versao('/so.mjs'), 'quem cita a si mesmo também tem versão');
  const antes = { a: v.versao('/a.mjs'), c: v.versao('/c.mjs'), cima: v.versao('/cima.js') };
  mudar(p, 'c.mjs', 'c novo');
  agora = 10;
  assert.notEqual(v.versao('/a.mjs'), antes.a);
  assert.equal(v.versao('/a.mjs'), v.versao('/b.mjs'));
  assert.notEqual(v.versao('/cima.js'), antes.cima);
  const meio = { ciclo: v.versao('/a.mjs'), c: v.versao('/c.mjs'), cima: v.versao('/cima.js') };
  mudar(p, 'a.mjs', "import './b.mjs'; // mudou");
  agora = 20;
  assert.notEqual(v.versao('/b.mjs'), meio.ciclo, 'o outro do ciclo também muda');
  assert.notEqual(v.versao('/cima.js'), meio.cima);
  assert.equal(v.versao('/c.mjs'), meio.c, 'quem o ciclo importa fica');
});

test('arquivo citado que aparece depois troca a versão de quem o cita', (t) => {
  const p = pasta(t, { 'a.js': "import '/b.mjs';" });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora, validadeMs: 1 });
  const antes = v.versao('/a.js');
  assert.equal(v.marcar("'/b.mjs'"), "'/b.mjs'");
  writeFileSync(join(p, 'b.mjs'), 'b');
  agora = 10;
  assert.notEqual(v.versao('/a.js'), antes);
  assert.equal(v.marcar("'/b.mjs'"), `'/b.mjs?v=${v.versao('/b.mjs')}'`);
});

test('só a versão atual do arquivo pedido pode ficar guardada; a velha e a de outro arquivo não', (t) => {
  const p = pasta(t, { 'a.js': 'x', 'b.js': 'y' });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora, validadeMs: 1000 });
  const antes = v.versao('/a.js');
  assert.equal(v.daVersaoAtual('/a.js', `?v=${antes}`), true);
  assert.equal(v.daVersaoAtual('/a.js', ''), false);
  assert.equal(v.daVersaoAtual('/a.js', 'v=outra'), false);
  assert.equal(v.daVersaoAtual('/b.js', `v=${antes}`), false, 'a versão de outro arquivo não vale');
  assert.equal(v.daVersaoAtual('/nao-existe.js', `v=${antes}`), false);
  mudar(p, 'a.js', 'mudou de tamanho');
  agora = 1000;
  assert.equal(v.daVersaoAtual('/a.js', `v=${antes}`), false, 'versão velha não ganha GUARDAR');
  assert.equal(v.daVersaoAtual('/a.js', `v=${v.versao('/a.js')}`), true);
});

test('arquivo de teste não entra na conta nem ganha versão', (t) => {
  const p = pasta(t, { 'a.js': "import './a.test.mjs';" });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora, validadeMs: 1 });
  const antes = v.versao('/a.js');
  writeFileSync(join(p, 'a.test.mjs'), 'qualquer');
  agora = 10;
  assert.equal(v.versao('/a.js'), antes);
  assert.equal(v.versao('/a.test.mjs'), null);
});

test('a versão geral muda com qualquer arquivo servido e fica igual sem mudança de conteúdo', (t) => {
  const p = pasta(t, { 'a.js': 'um', 'b.css': 'dois', 'c.test.mjs': 'teste' });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora, validadeMs: 1 });
  const antes = v.geral();
  assert.match(antes, /^[0-9a-f]{12}$/);
  mudar(p, 'a.js', 'um'); agora = 10;
  assert.equal(v.geral(), antes, 'só a data mudou');
  mudar(p, 'c.test.mjs', 'outro teste'); agora = 20;
  assert.equal(v.geral(), antes, 'arquivo de teste não conta');
  mudar(p, 'b.css', 'três'); agora = 30;
  assert.notEqual(v.geral(), antes);
});

test('fecho: os import dos import, sem repetir nem entrar em volta; import() e texto solto ficam fora; os textos só do idioma pedido, na frente', (t) => {
  const p = pasta(t, {
    'pagina.js': "import {\n  a,\n  b as c,\n} from './meio.mjs';\nexport { z } from '/folha.mjs';\nconst x = '/solto.mjs';\nif (x) import('/tarde.js');",
    'meio.mjs': "import './folha.mjs';\nimport { tx } from './idioma.mjs'; // volta\nexport const b = () => \"import '/solto.mjs'\";",
    'folha.mjs': "import '/meio.mjs';",
    'idioma.mjs': "const t = await Promise.all([import('/idiomas/en.mjs'), import('/idiomas/es.mjs')]);",
    'idiomas/en.mjs': "import x from './en-pedidos.mjs';", 'idiomas/en-pedidos.mjs': 'export default 1', 'idiomas/es.mjs': 'export default 1',
    'solto.mjs': '1', 'tarde.js': '1',
    'casca.css': '@import url(/tokens.css);\n.a{background:url(/f.svg)}', 'tokens.css': 'a{}', 'f.svg': '<svg/>',
  });
  let agora = 0;
  const v = criarVersaoEstatica({ pastas: [p], agora: () => agora });
  assert.deepEqual(v.fecho(['/pagina.js']), ['/meio.mjs', '/folha.mjs', '/idioma.mjs']);
  assert.deepEqual(v.fecho(['/pagina.js'], 'en'), ['/idiomas/en.mjs', '/idiomas/en-pedidos.mjs', '/meio.mjs', '/folha.mjs', '/idioma.mjs']);
  assert.deepEqual(v.fecho(['/casca.css']), ['/tokens.css'], 'do CSS, só o @import');
  assert.deepEqual(v.fecho(['/nao-existe.js']), []);
  assert.equal(v.fecho(['/pagina.js']), v.fecho(['/pagina.js']), 'uma conta por versão');
  mudar(p, 'folha.mjs', "import './solto.mjs';"); agora += 5000;
  assert.ok(v.fecho(['/pagina.js']).includes('/solto.mjs'), 'arquivo mudou: a lista muda junto');
});
