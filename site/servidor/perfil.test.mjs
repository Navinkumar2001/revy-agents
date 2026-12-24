import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preferenciasDe, salvarPreferencias, salvarNome, nomeDe } from './perfil.mjs';

test('preferências da pessoa: detalhes técnicos desligados por padrão e escolha por agente', async (t) => {
  const raiz = await mkdtemp(join(tmpdir(), 'perfil-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.deepEqual(preferenciasDe(raiz, 'ana'), { tecnico: false, escolhas: {} });
  assert.equal(salvarPreferencias(raiz, 'ana', { tecnico: true }).tecnico, true);
  salvarPreferencias(raiz, 'ana', { escolha: { agente: 'agente-x', modelo: 'modelo-a', esforco: 'high' } });
  const p = salvarPreferencias(raiz, 'ana', { escolha: { agente: 'agente-y', modelo: 'modelo-b', esforco: null } });
  assert.deepEqual(p, { tecnico: true, escolhas: { 'agente-x': { modelo: 'modelo-a', esforco: 'high' }, 'agente-y': { modelo: 'modelo-b' } } });
  salvarNome(raiz, 'ana', 'Ana Souza');
  assert.equal(preferenciasDe(raiz, 'ana').tecnico, true, 'trocar o nome não apaga a preferência');
  assert.equal(nomeDe(raiz, 'ana'), 'Ana Souza');
  assert.deepEqual(preferenciasDe(raiz, 'bia'), { tecnico: false, escolhas: {} }, 'por pessoa');
  assert.throws(() => salvarPreferencias(raiz, 'ana', { tecnico: 'sim' }), /ligado ou desligado/);
  assert.throws(() => salvarPreferencias(raiz, 'ana', { escolha: { agente: '../x', modelo: 'm' } }), /inválida/);
});

test('sem nome no perfil, vale o digitado na instalação, com acento e "da" minúsculo; de outro slug, não', async (t) => {
  const raiz = await mkdtemp(join(tmpdir(), 'perfil-')); t.after(() => rm(raiz, { recursive: true, force: true }));
  assert.equal(nomeDe(raiz, 'joao-da-silva'), 'Joao Da Silva');
  await mkdir(join(raiz, 'config'), { recursive: true });
  await writeFile(join(raiz, 'config', 'identidade-git.json'), JSON.stringify({ padrao: { nome: 'João da Silva', email: 'j@example.com' }, repos: {} }));
  assert.equal(nomeDe(raiz, 'joao-da-silva'), 'João da Silva', 'o que o app grava na primeira abertura');
  await writeFile(join(raiz, 'config', 'pessoas.json'), JSON.stringify({ 'joao-da-silva': { dono: true }, 'maria-das-dores': { nome: ' Maria das Dores ' }, ana: { nome: 'Ana Souza' } }));
  assert.equal(nomeDe(raiz, 'joao-da-silva'), 'João da Silva');
  assert.equal(nomeDe(raiz, 'maria-das-dores'), 'Maria das Dores');
  assert.equal(nomeDe(raiz, 'ana'), 'Ana');
});
