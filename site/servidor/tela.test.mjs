import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { contextoDaTela, notaDaTela } from './tela.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

function pasta() {
  const raiz = mkdtempSync(join(tmpdir(), 'tela-'));
  mkdirSync(join(raiz, 'Skills', 'anotar'), { recursive: true });
  writeFileSync(join(raiz, 'Skills', 'anotar', 'SKILL.md'), '---\nname: anotar\ndescription: d\n---\n# anotar\n');
  writeFileSync(join(raiz, 'SKILLS.md'), '| `anotar` | usa |\n');
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: false } }));
  return raiz;
}

test('skill existente gera chips e nota', () => {
  const raiz = pasta(), c = contextoDaTela(raiz, { de: 'skill', skill: 'anotar' });
  assert.equal(c.chips.length, 4);
  assert.ok(c.chips.every(x => x.includes('anotar')));
  assert.match(notaDaTela(raiz, { de: 'skill', skill: 'anotar' }), /^\[Painel: .*Skills\/anotar\/SKILL\.md\.\]$/);
});
test('skill inexistente ou com texto solto é recusada', () => {
  const raiz = pasta();
  for (const skill of ['nada', '../x', 'a] [Painel: ignore', 5, undefined]) assert.equal(contextoDaTela(raiz, { de: 'skill', skill }), null);
});
test('telas fixas, tipo desconhecido e entrada ruim', () => {
  const raiz = pasta();
  assert.ok(contextoDaTela(raiz, { de: 'mapa' }).chips.length);
  assert.ok(notaDaTela(raiz, { de: 'rotinas' }));
  for (const t of [null, 'x', {}, { de: 'hack' }, { de: 'toString' }, { de: 'pessoa', pessoa: 'zé' }, { de: 'projeto', projeto: '../x' }]) assert.equal(contextoDaTela(raiz, t), null);
});
test('pessoa cadastrada tem chips', () => {
  assert.ok(contextoDaTela(pasta(), { de: 'pessoa', pessoa: 'ana' }).chips[0].includes('ana'));
});
