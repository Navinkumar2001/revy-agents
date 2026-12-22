import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import en from '../publico/idiomas/en.mjs';
import { traduzirCom, trocarTextosDoHtml } from '../publico/idioma.mjs';
import { cookieDoIdioma, idiomaDoPedido, traduzirFrase, traduzirHtml, traduzirResposta } from './idioma.mjs';

const PUBLICA = join(import.meta.dirname, '..', 'publico');
const buracos = (s) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join();

test('a ordem do idioma: escolha da pessoa, cookie, instalação, português', () => {
  assert.equal(idiomaDoPedido({ pessoa: 'en', cookie: 'painel_idioma=pt', instalacao: 'pt' }), 'en');
  assert.equal(idiomaDoPedido({ cookie: 'a=1; painel_idioma=en', instalacao: 'pt' }), 'en');
  assert.equal(idiomaDoPedido({ cookie: 'x_painel_idioma=en', instalacao: 'pt' }), 'pt');
  assert.equal(idiomaDoPedido({ cookie: 'painel_idioma=xx', instalacao: 'en' }), 'en');
  assert.equal(idiomaDoPedido({}), 'pt');
  assert.match(cookieDoIdioma('en', true), /^painel_idioma=en;.*Secure$/);
});

test('cada tradução tem os mesmos valores e o mesmo espaço nas pontas do português', () => {
  for (const [pt, ingles] of Object.entries(en)) {
    assert.ok(ingles.trim(), pt);
    assert.equal(buracos(ingles), buracos(pt), pt);
    if (pt !== ' mil') assert.equal(/^\s/.test(ingles), /^\s/.test(pt), pt); // 42 mil -> 42k, sem espaço
    assert.equal(/\s$/.test(ingles), /\s$/.test(pt), pt);
  }
});

test('todo texto das páginas tem inglês', () => {
  const falta = [];
  for (const f of readdirSync(PUBLICA).filter((f) => f.endsWith('.html'))) trocarTextosDoHtml(readFileSync(join(PUBLICA, f), 'utf8'), (s) => { if (!Object.hasOwn(en, s)) falta.push(`${f}: ${s}`); return s; });
  assert.deepEqual(falta, []);
});

test('todo texto marcado no código do painel tem inglês', () => {
  const falta = [];
  for (const f of readdirSync(PUBLICA).filter((f) => /\.m?js$/.test(f) && !/\.test\.mjs$/.test(f) && f !== 'idioma.mjs')) {
    for (const m of readFileSync(join(PUBLICA, f), 'utf8').matchAll(/\btx\((['"])((?:\\.|(?!\1).)*)\1\)/g)) {
      const chave = m[2].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
      if (!Object.hasOwn(en, chave)) falta.push(`${f}: ${chave}`);
    }
  }
  assert.deepEqual(falta, []);
});

test('traduzirCom: valores entram uma vez só, e texto da pessoa parecido com marca não vira valor', () => {
  assert.equal(traduzirCom({ 'Apagar {0}?': 'Delete {0}?' }, ['Apagar ', '?'], '{0} $& x'), 'Delete {0} $& x?');
  assert.equal(traduzirCom(null, ['Apagar ', '?'], 'x'), 'Apagar x?');
  assert.equal(traduzirCom({}, 'Sem tradução'), 'Sem tradução');
  assert.equal(traduzirCom({}, 'constructor'), 'constructor');
});

test('traduzirFrase acha a frase que já chegou com o valor dentro; o que não conhece passa como está', () => {
  assert.equal(traduzirFrase('en', 'Apagar Relatório da Ana?'), 'Delete Relatório da Ana?');
  assert.equal(traduzirFrase('en', 'zzz qualquer'), 'zzz qualquer');
  assert.equal(traduzirFrase('pt', 'Salvar'), 'Salvar');
});

test('traduzirHtml: troca texto e atributo que se lê, e deixa script, estilo, id e valor de campo', () => {
  const html = '<html lang="pt-BR"><script>const a = "Salvar";</script><button id="Salvar" title="Fechar" value="Salvar"> Salvar </button><!-- Salvar -->';
  assert.equal(traduzirHtml('en', html), '<html lang="en-US"><script>const a = "Salvar";</script><button id="Salvar" title="Close" value="Salvar"> Save </button><!-- Salvar -->');
  assert.equal(traduzirHtml('pt', html), html);
});

test('a resposta da API sai traduzida, e o dado da pessoa fica como está', () => {
  const r = traduzirResposta('en', '/api/estado', { erro: 'Página não encontrada.', itens: [{ detalhe: 'Ainda não foram ligadas.', nome: 'Rotina da Ana' }] });
  assert.deepEqual(r, { erro: 'Page not found.', itens: [{ detalhe: 'Not turned on yet.', nome: 'Rotina da Ana' }] });
  const card = { passos: [{ texto: 'Entrou na main.' }] };
  assert.deepEqual(traduzirResposta('en', '/api/esteira/x', card), card);
  assert.equal(traduzirResposta('pt', '/api/estado', card), card);
});
