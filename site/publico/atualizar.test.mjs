import test from 'node:test';
import assert from 'node:assert/strict';
import { versoesDoHtml, mudou, podeRecarregar } from './atualizar.mjs';

test('versoesDoHtml: só os scripts com ?v=, endereço e versão', () => {
  const html = `<script src="/tema.js?v=aaaaaaaaaaaa"></script><script type="module" src="/conversa.js?v=380ce7f02dea"></script>
    <script src="/sem-versao.js"></script><link href="/x.css?v=bbbbbbbbbbbb">`;
  assert.deepEqual([...versoesDoHtml(html)], [['/tema.js', 'aaaaaaaaaaaa'], ['/conversa.js', '380ce7f02dea']]);
});

test('mudou: algum script em comum com outra versão (o caso de 21 dez); página sem scripts em comum não conta', () => {
  const velha = new Map([['/tema.js', 'aaaaaaaaaaaa'], ['/conversa.js', '380ce7f02dea']]);
  assert.equal(mudou(velha, new Map([['/tema.js', 'aaaaaaaaaaaa'], ['/conversa.js', 'a6c3d54ef64d']])), true);
  assert.equal(mudou(velha, new Map(velha)), false);
  assert.equal(mudou(velha, new Map([['/entrar.js', 'cccccccccccc']])), false, 'sessão caiu: o HTML é o do login');
});

test('podeRecarregar: campo com texto digitado, página ocupada ou foco num editável seguram o reload', () => {
  const doc = (campos, ativo = null) => ({ querySelectorAll: () => campos, activeElement: ativo });
  assert.equal(podeRecarregar(doc([{ value: '', defaultValue: '' }])), true);
  assert.equal(podeRecarregar(doc([{ value: 'oi', defaultValue: '' }])), false, 'o dono está escrevendo');
  assert.equal(podeRecarregar(doc([{ value: 'Gustavo', defaultValue: 'Gustavo' }])), true, 'o valor que a página trouxe não é rascunho');
  assert.equal(podeRecarregar(doc([]), () => true), false, 'turno rodando ou gravação na fila');
  assert.equal(podeRecarregar(doc([]), () => { throw new Error('x'); }), false);
  assert.equal(podeRecarregar(doc([], { isContentEditable: true })), false);
});
