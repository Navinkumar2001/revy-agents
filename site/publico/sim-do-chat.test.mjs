import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM, alvoDoSim, ehSim } from './sim-do-chat.mjs';
import { SIM as SIM_DO_TELEGRAM } from '../../ops/canal/proposta-de-card.mjs';

test('a lista do chat é a do Telegram (#216)', () => {
  assert.deepEqual([...SIM].sort(), [...SIM_DO_TELEGRAM].sort());
});

test('ehSim: as variações de sim aprovam; palavra solta de conversa não', () => {
  for (const t of ['sim', 'Sim', 'SIM!', ' sim. ', 's', 'pode', 'Pode sim', 'sim, pode', 'yes']) assert.equal(ehSim(t), true, t);
  for (const t of ['ok', 'beleza', 'aceitei', 'aceito', 'isso', 'sim manda pro joão', 'não', '', null]) assert.equal(ehSim(t), false, String(t));
});

test('alvoDoSim: um pedido aprova; nenhum segue ao agente; mais de um pede o cartão', () => {
  assert.deepEqual(alvoDoSim([]), { tipo: 'nenhum' });
  assert.deepEqual(alvoDoSim([{ id: 'a' }]), { tipo: 'um', id: 'a' });
  const v = alvoDoSim([{ id: 'a' }, { id: 'b' }]);
  assert.equal(v.tipo, 'varios');
  assert.match(v.aviso, /^2 pedidos .*cartão/);
});
