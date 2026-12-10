import test from 'node:test';
import assert from 'node:assert/strict';
import { avatarHtml } from './personagens.mjs';

test('avatarHtml: rosto abaixo de 80px, retrato a partir de 80px', () => {
  assert.ok(avatarHtml({ nome: 'Finanças', personagem: 'financas' }, 44).includes('/personagens/financas-rosto.png'));
  assert.ok(avatarHtml({ nome: 'Finanças', personagem: 'financas' }, 160).includes('/personagens/financas.png'));
});

test('avatarHtml: personagem fora da lista cai em revy', () => {
  assert.ok(avatarHtml({ nome: 'X', personagem: 'x' }, 44).includes('/personagens/revy-rosto.png'));
});

test('avatarHtml: decorativo esconde do leitor; senão aria-label com o nome escapado', () => {
  const deco = avatarHtml({ nome: 'Finanças', personagem: 'financas' }, 44, 'deco');
  assert.ok(deco.includes('aria-hidden="true"'));
  assert.ok(!deco.includes('aria-label'));
  const vivo = avatarHtml({ nome: 'A "B" <i>', personagem: 'financas' }, 44);
  assert.ok(vivo.includes('role="img"'));
  assert.ok(vivo.includes('aria-label="A &quot;B&quot; &lt;i&gt;"'));
});
