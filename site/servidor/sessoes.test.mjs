import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarSessoes } from './sessoes.mjs';

test('a sessão sobrevive ao reinício, e gravar outra troca o arquivo sem escrever por cima', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'sessoes-')), arquivo = join(pasta, 'sessoes.json');
  const validade = Date.now() + 60_000;
  criarSessoes(arquivo).set('um', { pessoa: 'ana', validade });
  const antes = readFileSync(arquivo, 'utf8');
  linkSync(arquivo, join(pasta, 'antes.json'));
  criarSessoes(arquivo).set('dois', { pessoa: 'bia', validade });
  assert.equal(readFileSync(join(pasta, 'antes.json'), 'utf8'), antes);
  const depois = criarSessoes(arquivo);
  assert.deepEqual([depois.get('um').pessoa, depois.get('dois').pessoa], ['ana', 'bia']);
  if (process.platform !== 'win32') assert.equal(statSync(arquivo).mode & 0o777, 0o600);
});

test('trocar a senha derruba as outras sessões da pessoa, também depois de reiniciar; a de quem trocou segue', () => {
  const arquivo = join(mkdtempSync(join(tmpdir(), 'sessoes-')), 'sessoes.json'), validade = Date.now() + 60_000;
  const senhas = { ana: 'a1', bia: 'b1' }, marcaDe = (p) => senhas[p];
  const s = criarSessoes(arquivo, undefined, marcaDe);
  for (const [t, pessoa] of [['celular', 'ana'], ['pc', 'ana'], ['bia', 'bia'], ['desligado', 'ana']]) s.set(t, { pessoa, validade });
  senhas.ana = 'a2'; s.renovar('pc', 'ana');
  assert.deepEqual(['celular', 'pc', 'bia'].map((t) => s.get(t)?.pessoa), [undefined, 'ana', 'bia']);
  const depois = criarSessoes(arquivo, undefined, marcaDe);
  assert.deepEqual(['desligado', 'pc'].map((t) => depois.get(t)?.pessoa), [undefined, 'ana']);
});

test('sessão gravada antes da marca segue até a próxima troca; arquivo de senhas ilegível não derruba ninguém', () => {
  const arquivo = join(mkdtempSync(join(tmpdir(), 'sessoes-')), 'sessoes.json'), validade = Date.now() + 60_000;
  criarSessoes(arquivo).set('velha', { pessoa: 'ana', validade });
  let senha = 'a1';
  const s = criarSessoes(arquivo, undefined, () => { if (!senha) throw new Error('corrompido'); return senha; });
  assert.equal(s.get('velha').pessoa, 'ana');
  senha = null; assert.equal(s.get('velha').pessoa, 'ana');
  senha = 'a2'; assert.equal(s.get('velha'), undefined);
});

test('sessão antiga ganha a marca já no disco: a troca de senha antes de outro reinício ainda a derruba', () => {
  const arquivo = join(mkdtempSync(join(tmpdir(), 'sessoes-')), 'sessoes.json'), validade = Date.now() + 60_000;
  criarSessoes(arquivo).set('velha', { pessoa: 'ana', validade });
  criarSessoes(arquivo, undefined, () => 'a1');
  assert.equal(criarSessoes(arquivo, undefined, () => 'a2').get('velha'), undefined);
});
