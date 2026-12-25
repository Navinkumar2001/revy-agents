import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { abreviado, decimal, dinheiro, listaEmTexto, paraEditar, tamanho } from './numeros.mjs';

// A mesma conta em inglês está em tela-em-ingles.test.mjs.
test('números da tela em português', () => {
  assert.deepEqual([decimal(8.94), decimal(8), decimal(1.5, 1, 1), decimal(2, 1, 1)], ['8,9', '8', '1,5', '2,0']);
  assert.deepEqual([0, 940, 12_340, 999_499, 999_500, 1_234_567].map((n) => abreviado(n)), ['0', '940', '12 mil', '999 mil', '1 mi', '1,2 mi']);
  assert.equal(abreviado(12_340, 1), '12,3 mil');
  assert.deepEqual([dinheiro(0.25), dinheiro(0), dinheiro(1234.5), dinheiro(0.0042), dinheiro(0.0042, 4)], ['US$ 0,25', 'US$ 0,00', 'US$ 1.234,50', 'US$ 0,00', 'US$ 0,0042']);
  assert.deepEqual([800, 20_480, 1_572_864].map(tamanho), ['800 B', '20 KB', '1,5 MB']);
  assert.deepEqual([paraEditar(2.5), paraEditar(1000)], ['2,5', '1000'], 'no campo de digitar, sem ponto de milhar');
  assert.equal(listaEmTexto(['Ana', 'Bia', 'Caio']), 'Ana, Bia e Caio');
});

// O formato da pessoa sai de `locale` (idioma.mjs). As telas da Prospecção e a do WhatsApp dela só existem em português. Em
// ajustes-monitor.mjs é o valor que abre no campo do teto, que aceita ponto e vírgula.
test('nenhuma tela traduzida fixa o formato brasileiro em número, dinheiro ou data', () => {
  const FORA = /^(prospeccao-.*|quadro-leads|whatsapp|ajustes-monitor)\.m?js$/, FIXO = /toLocale(?:Date|Time)?String\(\s*(['"]pt-BR|\))|(Format|format)\(\s*['"]pt-BR|replace\(\s*['"]\.['"]\s*,\s*['"],['"]\s*\)/;
  const achados = [];
  for (const f of readdirSync(import.meta.dirname).filter((f) => /\.m?js$/.test(f) && !/\.test\.mjs$/.test(f) && !FORA.test(f))) {
    readFileSync(join(import.meta.dirname, f), 'utf8').split('\n').forEach((l, i) => { if (FIXO.test(l)) achados.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(achados, []);
});
