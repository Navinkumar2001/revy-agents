import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MOVER = resolve(dirname(fileURLToPath(import.meta.url)), 'mover.mjs');

const ARQUIVOS = {
  'ops/a.mjs': [
    'import { b } from "./b.mjs";',
    "import { c } from '../site/c.mjs';",
    'import { readFileSync } from "node:fs";',
    'import {',
    '  x,',
    '  y,',
    '} from "./b.mjs";',
    'export const a = 1;',
    'export const usa = [b, c, x, y, readFileSync].length;',
    '',
  ].join('\n'),
  'ops/b.mjs': [
    'import { u } from "./comum/u.mjs";',
    'export const b = u;',
    'export const x = 2;',
    'export const y = 3;',
    'export const dinamico = () => import("./a.mjs");',
    'export const url = () => new URL("./a.mjs", import.meta.url);',
    '',
  ].join('\n'),
  'ops/b.test.mjs': 'import { b } from "./b.mjs";\nexport const t = b;\n',
  'ops/comum/u.mjs': 'export const u = 1;\n',
  'ops/gw.mjs': 'import { join } from "node:path";\nexport const p = (RAIZ) => join(RAIZ, "ops", "b.mjs");\n',
  'site/c.mjs': [
    'import { b } from "../ops/b.mjs";',
    "export const c = b;",
    "export const rota = '/c.mjs';",
    '',
  ].join('\n'),
};

function arvore() {
  const raiz = mkdtempSync(join(tmpdir(), 'mover-'));
  for (const [rel, conteudo] of Object.entries(ARQUIVOS)) {
    mkdirSync(dirname(join(raiz, rel)), { recursive: true });
    writeFileSync(join(raiz, rel), conteudo);
  }
  spawnSync('git', ['init', '-q'], { cwd: raiz });
  spawnSync('git', ['add', '-A'], { cwd: raiz });
  return raiz;
}

const ler = (raiz, rel) => readFileSync(join(raiz, rel), 'utf8');
const importar = (raiz, rel) => import(pathToFileURL(join(raiz, rel)).href);

test('mover b.mjs leva o teste junto e recalcula os imports de dentro e de fora', async () => {
  const raiz = arvore();
  try {
    const { mover } = await import('./mover.mjs');
    const res = mover({ raiz, pares: [['ops/b.mjs', 'ops/x/b.mjs']] });
    assert.deepEqual(res.movidos.map((m) => m.para).sort(), ['ops/x/b.mjs', 'ops/x/b.test.mjs']);
    assert.ok(!existsSync(join(raiz, 'ops/b.mjs')));
    assert.ok(!existsSync(join(raiz, 'ops/b.test.mjs')));

    // b: o import de u.mjs ficou um nível acima; os de a.mjs também
    const b = ler(raiz, 'ops/x/b.mjs');
    assert.match(b, /from "\.\.\/comum\/u\.mjs"/);
    assert.match(b, /import\("\.\.\/a\.mjs"\)/);
    assert.match(b, /new URL\("\.\.\/a\.mjs", import\.meta\.url\)/);
    assert.equal(ler(raiz, 'ops/x/b.test.mjs'), 'import { b } from "./b.mjs";\nexport const t = b;\n');

    // a: aspas duplas e simples preservadas, multilinha reescrito, node:fs intacto
    const a = ler(raiz, 'ops/a.mjs');
    assert.match(a, /^import \{ b \} from "\.\/x\/b\.mjs";$/m);
    assert.match(a, /^import \{ c \} from '\.\.\/site\/c\.mjs';$/m);
    assert.match(a, /^import \{ readFileSync \} from "node:fs";$/m);
    assert.match(a, /^\} from "\.\/x\/b\.mjs";$/m);
    assert.match(ler(raiz, 'site/c.mjs'), /from "\.\.\/ops\/x\/b\.mjs"/);
    assert.match(ler(raiz, 'site/c.mjs'), /'\/c\.mjs'/);

    // de verdade: os arquivos movidos resolvem
    const ma = await importar(raiz, 'ops/a.mjs');
    assert.equal(ma.a, 1);
    const mb = await importar(raiz, 'ops/x/b.mjs');
    assert.equal(mb.b, 1);
    assert.equal((await mb.dinamico()).a, 1);
    assert.match(mb.url().href, /ops\/a\.mjs$/);
    assert.equal((await importar(raiz, 'ops/x/b.test.mjs')).t, 1);

    // string de caminho não é reescrita, mas aparece em "conferir à mão"
    assert.match(ler(raiz, 'ops/gw.mjs'), /join\(RAIZ, "ops", "b\.mjs"\)/);
    assert.ok(res.conferir.some((l) => l.startsWith('ops/gw.mjs:') && l.includes('"ops", "b.mjs"')));
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test('mover dois arquivos que se importam mutuamente de uma vez', async () => {
  const raiz = arvore();
  try {
    const { mover } = await import('./mover.mjs');
    mover({ raiz, pares: [['ops/a.mjs', 'ops/m/a.mjs'], ['ops/b.mjs', 'ops/n/b.mjs']], testeJunto: false });
    assert.ok(existsSync(join(raiz, 'ops/b.test.mjs')), '--sem-teste não leva o teste');
    const a = ler(raiz, 'ops/m/a.mjs');
    assert.match(a, /^import \{ b \} from "\.\.\/n\/b\.mjs";$/m);
    assert.match(a, /^import \{ c \} from '\.\.\/\.\.\/site\/c\.mjs';$/m);
    const b = ler(raiz, 'ops/n/b.mjs');
    assert.match(b, /from "\.\.\/comum\/u\.mjs"/);
    assert.match(b, /import\("\.\.\/m\/a\.mjs"\)/);
    assert.match(b, /new URL\("\.\.\/m\/a\.mjs", import\.meta\.url\)/);
    assert.match(ler(raiz, 'site/c.mjs'), /from "\.\.\/ops\/n\/b\.mjs"/);
    assert.match(ler(raiz, 'ops/b.test.mjs'), /from "\.\/n\/b\.mjs"/, 'teste que ficou aponta para o b novo');
    const ma = await importar(raiz, 'ops/m/a.mjs');
    assert.equal(ma.usa, 5);
    assert.equal((await (await importar(raiz, 'ops/n/b.mjs')).dinamico()).a, 1);
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test('dry-run não muda nada e mostra as linhas alteradas', async () => {
  const raiz = arvore();
  try {
    const antes = Object.keys(ARQUIVOS).map((r) => ler(raiz, r));
    const r = spawnSync('node', [MOVER, '--dry-run', '--raiz', raiz, 'ops/b.mjs', 'ops/x/b.mjs'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(Object.keys(ARQUIVOS).map((x) => ler(raiz, x)), antes);
    assert.ok(!existsSync(join(raiz, 'ops/x')));
    assert.match(r.stdout, /ops\/a\.mjs:1: import \{ b \} from "\.\/b\.mjs"; -> import \{ b \} from "\.\/x\/b\.mjs";/);
    assert.match(r.stdout, /ops\/a\.mjs:7: \} from "\.\/b\.mjs"; -> \} from "\.\/x\/b\.mjs";/);
    assert.match(r.stdout, /ops\/gw\.mjs:2:/);
    const st = spawnSync('git', ['status', '--porcelain'], { cwd: raiz, encoding: 'utf8' }).stdout;
    assert.ok(!/^R/m.test(st), 'nenhum rename no índice');
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test('URL absoluta do navegador não é tocada, mas é listada quando o nome bate', async () => {
  const raiz = arvore();
  try {
    const { mover } = await import('./mover.mjs');
    const res = mover({ raiz, pares: [['site/c.mjs', 'site/js/c.mjs']] });
    assert.match(ler(raiz, 'site/js/c.mjs'), /'\/c\.mjs'/);
    assert.match(ler(raiz, 'site/js/c.mjs'), /from "\.\.\/\.\.\/ops\/b\.mjs"/);
    assert.match(ler(raiz, 'ops/a.mjs'), /'\.\.\/site\/js\/c\.mjs'/);
    assert.ok(res.urls.some((u) => u.arquivo === 'site/js/c.mjs' && u.texto === "'/c.mjs'"));
    assert.equal((await importar(raiz, 'site/js/c.mjs')).c, 1);
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});

test('recusa destino existente e origem inexistente', async () => {
  const raiz = arvore();
  try {
    const { mover } = await import('./mover.mjs');
    assert.throws(() => mover({ raiz, pares: [['ops/b.mjs', 'ops/a.mjs']] }), /já existe/);
    assert.throws(() => mover({ raiz, pares: [['ops/nada.mjs', 'ops/z.mjs']] }), /não existe/);
  } finally { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); }
});
