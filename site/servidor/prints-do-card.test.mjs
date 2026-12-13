import test from 'node:test';
import assert from 'node:assert/strict';
import { paginaDePrints } from './prints-do-card.mjs';

const crit = (numero, passou, titulo, prints) => ({ numero, passou, titulo, evidencia: 'e', prints });
const base = { numero: 7, titulo: 'Fazer a tela X', criterios: [], prints: [], limpo: false };
const texto = (html) => html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('página de prints: HTML completo, sem script, com o título e a contagem', () => {
  const html = paginaDePrints({ ...base, criterios: [crit(1, true, 'Abre', ['a.png'])], prints: ['a.png'] });
  assert.match(html, /^<!doctype html>/i);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /<link rel="stylesheet" href="\/prints\.css">/);
  assert.match(texto(html), /Fazer a tela X/); assert.match(texto(html), /1 print(?!s)/);
});

test('página de prints: tudo que vem do card entra escapado', () => {
  const html = paginaDePrints({ ...base, titulo: '<img src=x onerror=alert(1)>', criterios: [crit(1, false, '<script>alert(2)</script>', ['a.png'])], prints: ['a.png', '"><b.png'] });
  assert.doesNotMatch(html, /<img src=x/); assert.doesNotMatch(html, /<script/i);
  assert.match(html, /&lt;script&gt;alert\(2\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<b\.png/);
});

test('página de prints: cada print é um link para a rota do print, em outra aba, com a imagem lazy a partir da terceira', () => {
  const nomes = ['a.png', 'b.png', 'c.png', 'd.png'];
  const html = paginaDePrints({ ...base, criterios: nomes.map((n, i) => crit(i + 1, true, `C ${n}`, [n])), prints: nomes });
  assert.equal((html.match(/<a [^>]*href="\/api\/esteira\/print\?numero=7&amp;nome=[a-d]\.png"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/g) ?? []).length, 4);
  assert.equal((html.match(/<img /g) ?? []).length, 4);
  assert.equal((html.match(/loading="lazy"/g) ?? []).length, 2);
  assert.match(html, /4 prints/);
});

test('página de prints: o que falhou vem primeiro, depois a ordem dos critérios, e cada print aparece uma vez com os dois nomes', () => {
  const criterios = [crit(1, true, 'Primeiro', ['a.png']), crit(2, true, 'Segundo', ['b.png', 'dupla.png']), crit(3, false, 'Terceiro que falhou', ['c.png', 'dupla.png'])];
  const html = paginaDePrints({ ...base, criterios, prints: ['a.png', 'b.png', 'c.png', 'dupla.png'] });
  const ordem = [...html.matchAll(/href="[^"]*nome=([a-z]+)\.png"/g)].map((m) => m[1]);
  assert.deepEqual(ordem, ['c', 'dupla', 'a', 'b']);
  assert.equal((html.match(/href="[^"]*nome=dupla\.png"/g) ?? []).length, 1);
  const dupla = html.slice(html.indexOf('nome=dupla.png') - 600, html.indexOf('nome=dupla.png'));
  assert.match(dupla, /C2 Segundo/); assert.match(dupla, /C3 Terceiro que falhou/);
  assert.match(dupla, /Falhou/);
  assert.match(texto(html), /C1 Primeiro ✓ Passou/);
});

test('página de prints: print que nenhum critério cita vai no fim, em "Outros prints"; critério com print que não existe é ignorado', () => {
  const html = paginaDePrints({ ...base, criterios: [crit(1, true, 'Abre', ['a.png', 'fantasma.png'])], prints: ['a.png', 'solto.png'] });
  assert.doesNotMatch(html, /fantasma/);
  assert.ok(html.indexOf('Outros prints') > html.indexOf('nome=a.png'));
  assert.ok(html.indexOf('nome=solto.png') > html.indexOf('Outros prints'));
  assert.doesNotMatch(paginaDePrints({ ...base, criterios: [crit(1, true, 'Abre', ['a.png'])], prints: ['a.png'] }), /Outros prints/);
});

test('página de prints: sem print e pasta apagada dizem isso em uma frase, sem erro', () => {
  assert.match(texto(paginaDePrints(base)), /Este card não tem prints\./);
  assert.match(texto(paginaDePrints({ ...base, limpo: true })), /Os prints deste card já foram apagados\. Eles ficam guardados por 7 dias depois que o card termina\./);
  assert.doesNotMatch(paginaDePrints({ ...base, limpo: true }), /<img /);
});
