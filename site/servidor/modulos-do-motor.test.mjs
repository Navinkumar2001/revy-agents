// Os arquivos de ops/comum que o painel também serve ao navegador (COMUNS, server.mjs): lá, './x.mjs' é site/publico/x.mjs.
// Um nome que só existe na versão do motor derruba a página inteira sem erro no servidor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ler = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('o que esses arquivos importam existe também do lado do navegador', async () => {
  const comuns = [...ler('./server.mjs').match(/const COMUNS = \{([^}]*)\}/)[1].matchAll(/: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(comuns.length);
  for (const arquivo of comuns) {
    for (const [, nomes, de] of ler(`../../ops/comum/${arquivo}`).matchAll(/^import \{([^}]+)\} from ["']([^"']+)["']/gm)) {
      assert.match(de, /^\.\/[\w-]+\.mjs$/, `${arquivo}: ${de} não abre no navegador`);
      const modulo = await import(new URL(`../publico/${de}`, import.meta.url));
      for (const nome of nomes.split(',').map((n) => n.trim().split(' as ')[0])) assert.ok(nome in modulo, `${arquivo}: site/publico/${de} não tem ${nome}`);
    }
  }
});
