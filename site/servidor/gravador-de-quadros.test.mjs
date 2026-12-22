import test from 'node:test';
import assert from 'node:assert/strict';
import { analisarQuadros } from './gravador-de-quadros.mjs';

const quadro = (t, fim, n) => ({ t, fim, n, chaves: ['cv-msg:oi'], cru: false });

test('fora do fim: uma medida só, antes da pintura, não conta, nem com a máquina ocupada e o quadro seguinte longe', () => {
  assert.deepEqual(analisarQuadros([quadro(0, 0, 9), quadro(967, 219, 1), quadro(1290, 0, 40)]).foraDoFim, []);
});

test('fora do fim: quem ficou longe por mais de um quadro conta, voltando ou não, por pouco tempo ou parado', () => {
  assert.deepEqual(analisarQuadros([quadro(0, 0, 9), quadro(967, 219, 2), quadro(1000, 0, 40)]).foraDoFim, ['967: 219px']);
  assert.deepEqual(analisarQuadros([quadro(0, 0, 9), quadro(967, 219, 1), quadro(983, 300, 1), quadro(1000, 0, 40)]).foraDoFim, ['967: 219px']);
  assert.deepEqual(analisarQuadros([quadro(0, 0, 9), quadro(967, 219, 200)]).foraDoFim, ['967: 219px']);
});
