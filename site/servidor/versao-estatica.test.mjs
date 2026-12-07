import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarVersaoEstatica } from './versao-estatica.mjs';

function pasta() {
  const p = mkdtempSync(join(tmpdir(), 'versao-'));
  mkdirSync(join(p, 'fonts'));
  writeFileSync(join(p, 'a.js'), 'x');
  writeFileSync(join(p, 'fonts', 'f.ttf'), 'y');
  return p;
}

test('marca endereços locais de JS, CSS, imagem e fonte; deixa API, página, outro site, query e o service worker', () => {
  const p = pasta();
  try {
    const v = criarVersaoEstatica({ pastas: [p] });
    const n = v.atual();
    assert.match(n, /^[0-9a-f]{12}$/);
    const html = '<script type="module" src="/conversa.js"></script><link rel="stylesheet" href="/casca.css"><img src="/marca.svg">';
    assert.equal(v.marcar(html), `<script type="module" src="/conversa.js?v=${n}"></script><link rel="stylesheet" href="/casca.css?v=${n}"><img src="/marca.svg?v=${n}">`);
    assert.equal(v.marcar("import { a } from './markdown.mjs';\nimport('./voz-tela.js')"), `import { a } from './markdown.mjs?v=${n}';\nimport('./voz-tela.js?v=${n}')`);
    assert.equal(v.marcar('@font-face{src:url(/fonts/manrope.ttf)}'), `@font-face{src:url(/fonts/manrope.ttf?v=${n})}`);
    const fica = `fetch('/api/estado'); location.href = '/conversa'; register('/sw.js'); '//cdn.x/y.js'; '/a.js?x=1'; 'https://x.com/a.js'; "/especulacao.json"`;
    assert.equal(v.marcar(fica), fica);
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('a versão muda quando um arquivo muda (deploy sem reiniciar o painel) e só a atual pode ficar guardada', () => {
  const p = pasta();
  try {
    let t = 0;
    const v = criarVersaoEstatica({ pastas: [p], agora: () => t, validadeMs: 1000 });
    const antes = v.atual();
    assert.equal(v.daVersaoAtual(`v=${antes}`), true);
    assert.equal(v.daVersaoAtual(''), false);
    assert.equal(v.daVersaoAtual('v=outra'), false);
    writeFileSync(join(p, 'a.js'), 'mudou de tamanho');
    utimesSync(join(p, 'a.js'), new Date(), new Date(Date.now() + 5000));
    assert.equal(v.atual(), antes, 'dentro da validade, a conta não refaz');
    t = 1000;
    const depois = v.atual();
    assert.notEqual(depois, antes);
    assert.equal(v.daVersaoAtual(`v=${antes}`), false);
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('arquivo de teste não entra na conta', () => {
  const p = pasta();
  try {
    let t = 0;
    const v = criarVersaoEstatica({ pastas: [p], agora: () => t, validadeMs: 1 });
    const antes = v.atual();
    writeFileSync(join(p, 'a.test.mjs'), 'qualquer');
    t = 10;
    assert.equal(v.atual(), antes);
  } finally { rmSync(p, { recursive: true, force: true }); }
});
