import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ambienteDeAutor, identidadeDe } from './identidade.mjs';
import { raizDoWorkspace } from "./raizes.mjs";

function raiz(t, conteudo) {
  const r = mkdtempSync(join(tmpdir(), 'identidade-'));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  if (conteudo !== undefined) { mkdirSync(join(r, 'config')); writeFileSync(join(r, 'config', 'identidade-git.json'), conteudo); }
  return r;
}
const CONFIG = JSON.stringify({
  padrao: { nome: 'gustavocardoso', email: 'gustavo@exemplo.invalid' },
  repos: { 'AcmeLabs/caixa-de-ferramentas': { nome: 'gustavocardoso', email: 'gustavo@trabalho.invalid' } },
});

test('identidadeDe: repo listado, senão o padrão; sem arquivo lança', (t) => {
  const r = raiz(t, CONFIG);
  assert.deepEqual(identidadeDe(r, 'AcmeLabs/caixa-de-ferramentas'), { nome: 'gustavocardoso', email: 'gustavo@trabalho.invalid' });
  assert.deepEqual(identidadeDe(r, 'acmelabs/CAIXA-DE-FERRAMENTAS'), { nome: 'gustavocardoso', email: 'gustavo@trabalho.invalid' });
  assert.deepEqual(identidadeDe(r, 'gustavocardoso/crm'), { nome: 'gustavocardoso', email: 'gustavo@exemplo.invalid' });
  assert.deepEqual(identidadeDe(r, null), { nome: 'gustavocardoso', email: 'gustavo@exemplo.invalid' });
  assert.throws(() => identidadeDe(raiz(t), null), /identidade do git não configurada/);
  assert.throws(() => identidadeDe(raiz(t, '{'), null), /identidade do git não configurada/);
  assert.throws(() => identidadeDe(raiz(t, JSON.stringify({ padrao: { nome: 'g' } })), null), /identidade do git não configurada/);
});

test('ambienteDeAutor: autor e committer iguais', () => {
  assert.deepEqual(ambienteDeAutor({ nome: 'g', email: 'g@x' }), { GIT_AUTHOR_NAME: 'g', GIT_AUTHOR_EMAIL: 'g@x', GIT_COMMITTER_NAME: 'g', GIT_COMMITTER_EMAIL: 'g@x' });
});

// Dado do workspace do primeiro cliente: nos outros workspaces o teste é pulado.
test('o config do repo tem as identidades do Gustavo', { skip: !/AcmeLabs/.test(String((()=>{try{return readFileSync(join(raizDoWorkspace(),'config','identidade-git.json'),'utf8')}catch{return ''}})())) && 'identidades de outro cliente' }, () => {
  const r = raizDoWorkspace();
  assert.deepEqual(identidadeDe(r, 'AcmeLabs/caixa-de-ferramentas'), { nome: 'gustavocardoso', email: 'gustavo@trabalho.invalid' });
  assert.deepEqual(identidadeDe(r, null), { nome: 'gustavocardoso', email: 'gustavo@exemplo.invalid' });
});
