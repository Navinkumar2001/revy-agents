import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gravarLimites, lerLimites, limiteDaConta } from './limites.mjs';

function raiz(t) {
  const p = mkdtempSync(join(tmpdir(), 'cc-limites-'));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return p;
}

const JANELAS = {
  cincoHoras: { uso: 0.34, renovaEm: 1796630400000 },
  seteDias: { uso: 0.65, renovaEm: 1797026400000 },
};

test('gravarLimites e lerLimites: ida e volta, uma conta não apaga a outra', (t) => {
  const r = raiz(t);
  assert.deepEqual(lerLimites(r), {});
  gravarLimites(r, 'trabalho', JANELAS, 1796600000000);
  assert.deepEqual(lerLimites(r), { trabalho: { janelas: JANELAS, lidoEm: 1796600000000 } });
  const arquivo = join(r, 'estado', 'claude-code', 'limites.json');
  assert.ok(existsSync(arquivo));
  assert.deepEqual(JSON.parse(readFileSync(arquivo, 'utf8')), { trabalho: { janelas: JANELAS, lidoEm: 1796600000000 } });
  gravarLimites(r, 'casa', JANELAS, 1796600001000);
  assert.deepEqual(Object.keys(lerLimites(r)).sort(), ['casa', 'trabalho']);
});

test('lerLimites: arquivo ausente ou torto vale vazio', (t) => {
  const r = raiz(t);
  assert.deepEqual(lerLimites(r), {});
  mkdirSync(join(r, 'estado', 'claude-code'), { recursive: true });
  writeFileSync(join(r, 'estado', 'claude-code', 'limites.json'), 'nada');
  assert.deepEqual(lerLimites(r), {});
  writeFileSync(join(r, 'estado', 'claude-code', 'limites.json'), '[]');
  assert.deepEqual(lerLimites(r), {});
});

test('limiteDaConta: janela cheia não renovada devolve quando renova (a maior); renovada, não cheia ou sem dado, null', () => {
  const agora = 1_000_000;
  const cheia = (renovaEm) => ({ uso: 1, renovaEm });
  assert.equal(limiteDaConta({ janelas: { cincoHoras: cheia(agora + 3_600_000), seteDias: { uso: 0.4, renovaEm: agora + 86_400_000 } } }, agora), agora + 3_600_000);
  assert.equal(limiteDaConta({ janelas: { cincoHoras: cheia(agora + 3_600_000), seteDias: cheia(agora + 86_400_000) } }, agora), agora + 86_400_000);
  assert.equal(limiteDaConta({ janelas: { cincoHoras: cheia(agora - 1) } }, agora), null, 'já renovou');
  assert.equal(limiteDaConta({ janelas: { cincoHoras: cheia(agora) } }, agora), null, 'renova agora');
  assert.equal(limiteDaConta({ janelas: { cincoHoras: { uso: 0.99, renovaEm: agora + 10 } } }, agora), null);
  // o registro antigo (uso e renovaEm no topo) também vale
  assert.equal(limiteDaConta({ uso: 1.2, renovaEm: agora + 5 }, agora), agora + 5);
  for (const vazio of [undefined, null, {}, { janelas: null }, { janelas: { x: { uso: 'muito', renovaEm: agora + 5 } } }]) assert.equal(limiteDaConta(vazio, agora), null);
});
