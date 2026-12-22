// O gravador de quadros mede o que foi pintado: conteúdo que cresce e é preso no fim antes da pintura não é pulo, por mais lento que
// o quadro seja; conversa que sai do fim de verdade é.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { GRAVADOR, analisarQuadros } from './gravador-de-quadros.mjs';

const CHROME = encontrarChrome();

async function medir(t, prende) {
  const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
  t.after(() => navegador.close());
  const p = await navegador.newPage();
  await p.setContent('<div id="conversa" style="height:300px;overflow:auto"><div id="d" style="height:900px">oi</div></div>');
  await p.evaluate((prende) => {
    const c = document.getElementById('conversa'), fim = () => { c.scrollTop = c.scrollHeight; };
    fim();
    if (prende) new ResizeObserver(fim).observe(document.getElementById('d'));
  }, prende);
  await p.evaluate(GRAVADOR);
  await p.waitForTimeout(200);
  // Cresce logo depois de um quadro (a mensagem do MessageChannel chega antes dos timers), e o quadro seguinte demora: é o que a
  // máquina ocupada faz.
  await p.evaluate(async () => {
    const d = document.getElementById('d'), canal = new MessageChannel(), lento = () => { const t = performance.now(); while (performance.now() - t < 160); };
    canal.port1.onmessage = () => { d.style.height = `${d.offsetHeight + 60}px`; };
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => requestAnimationFrame(() => { canal.port2.postMessage(0); requestAnimationFrame(() => { lento(); r(); }); }));
      await new Promise((r) => setTimeout(r, 120));
    }
  });
  return analisarQuadros(await p.evaluate(() => window.__quadros)).foraDoFim;
}
test('gravador: o que é preso no fim antes da pintura não conta como pulo, mesmo com o quadro lento', { skip: !CHROME }, async (t) => {
  assert.deepEqual(await medir(t, true), []);
});
test('gravador: a conversa que sai do fim conta', { skip: !CHROME }, async (t) => {
  assert.ok((await medir(t, false)).length > 0);
});
