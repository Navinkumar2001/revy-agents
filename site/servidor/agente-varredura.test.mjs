// Varredura da tela Configurar: em muitas larguras e alturas, nos dois idiomas, com nomes no limite, procura texto fora da caixa,
// texto cortado, palavra partida, botão em cima de botão e página que rola. Aqui roda a versão curta; `VARREDURA=completa` passa por
// 25 larguras de 320 a 2560 e três alturas, em todos os agentes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHROME, fecharNavegador, montarTela, SENHA } from './agente-tela-teste.mjs';

const TUDO = process.env.VARREDURA === 'completa';
test.after(fecharNavegador);

// Roda na página. Só o <small> (o resumo embaixo do rótulo) pode terminar em reticências.
function mede() {
  const out = [], janela = [...document.querySelectorAll('dialog[open]')].at(-1), raiz = janela ?? document.querySelector('main'), vis = (e) => e.checkVisibility({ visibilityProperty: true });
  const caixas = 'button,a.cf-bt,a.cf-app,.cf-lin,.cf-perigo,.cf-cena,.cf-item,dialog,section,.cf-topo', doc = document.documentElement;
  if (doc.scrollWidth > innerWidth) out.push('PÁGINA rola de lado');
  if (innerWidth > 1180 && !janela && doc.scrollHeight > innerHeight) out.push('PÁGINA rola para baixo');
  if (janela) { const m = janela.querySelector('.cf-d-meio'); if (m && m.scrollWidth > m.clientWidth + 1) out.push('JANELA rola de lado'); const r = janela.getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push('JANELA maior que a tela'); }
  // O pedaço que aparece: dentro de uma lista que rola, o que está rolado para fora não conta.
  const rola = (e) => { for (let x = e; x && raiz.contains(x); x = x.parentElement) if (/auto|scroll/.test(getComputedStyle(x).overflowY) && x.scrollHeight > x.clientHeight + 1) return x; return null; };
  const visto = (e, r) => { const x = rola(e); if (!x) return r; const v = x.getBoundingClientRect(); return { left: r.left, right: r.right, top: Math.max(r.top, v.top), bottom: Math.min(r.bottom, v.bottom) }; };
  const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const p = n.parentElement; if (!n.data.trim() || !vis(p) || p.closest('script,style,textarea,datalist,option')) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const inteiro = r.getBoundingClientRect(), t = visto(p, inteiro), c = p.closest(caixas); if (!c || !inteiro.width || t.bottom <= t.top) continue;
    const q = c.getBoundingClientRect(), nome = n.data.trim().slice(0, 30);
    const palavra = /^\p{L}+$/u.test(n.data.trim()) ? new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size : 1;
    if (palavra > 1) out.push(`palavra partida: ${nome}`);
    let cortado = null;
    for (let e = p; e && e !== c.parentElement; e = e.parentElement) { const s = getComputedStyle(e); if ((s.overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1) || (s.overflowY === 'hidden' && e.scrollHeight > e.clientHeight + 1 && !e.matches('dialog,.cf-cena'))) { cortado = e; break; } }
    if (cortado) { if (cortado.tagName !== 'SMALL') out.push(`cortado: ${nome}`); } else if (t.left < q.left - 1 || t.right > q.right + 1 || t.top < q.top - 1 || t.bottom > q.bottom + 1) out.push(`fora da caixa: ${nome}`);
  }
  // A barra do Salvar flutua no celular de propósito.
  const bs = [...raiz.querySelectorAll('button,a.cf-bt,a.cf-app,a.cf-elo,.cf-lin,.cf-perigo,.cf-rot,input,textarea,h1,.cf-cena')].filter((e) => vis(e) && !e.closest('.cf-salva')).map((e) => [e, visto(e.parentElement, e.getBoundingClientRect())]);
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const [x, a] = bs[i], [y, c] = bs[j]; if (x.contains(y) || y.contains(x)) continue;
    const l = Math.min(a.right, c.right) - Math.max(a.left, c.left), h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
    if (l > 2 && h > 2) out.push(`em cima: ${(x.textContent.trim() || x.id).slice(0, 18)} / ${(y.textContent.trim() || y.id).slice(0, 18)}`);
  }
  if (innerWidth > 1180 && !janela) {
    const fim = ['.cf-cena', '#cf-instrucoes', '#abre-pessoas'].map((s) => document.querySelector(s).getBoundingClientRect().bottom);
    if (Math.max(...fim) - Math.min(...fim) > 1.5) out.push(`colunas terminam em ${fim.map(Math.round).join(', ')}`);
  }
  return [...new Set(out)];
}

const LARGURAS = TUDO ? [320, 360, 390, 430, 600, 761, 900, 1024, 1181, 1240, 1280, 1366, 1439, 1440, 1536, 1600, 1659, 1660, 1700, 1760, 1812, 1890, 1920, 2200, 2560] : [320, 390, 761, 1024, 1181, 1240, 1280, 1440, 1660, 1760, 1920];
const LARGURAS_DA_JANELA = TUDO ? [320, 390, 761, 1181, 1440, 1890] : [320, 390, 1181, 1440];
const alturas = (w) => (w < 1181 ? [844] : TUDO ? [680, 760, 1000] : [680, 1000]);
const JANELAS = ['trocar-p', 'abre-telegram', 'abre-whatsapp', 'app-gmail', 'app-todas', 'sempre', 'abre-modelo', 'abre-esteira', 'abre-prospeccao', 'abre-rotinas', 'abre-pessoas', 'melhorar', 'apagar-abrir'];

async function varrer(t, id, idioma) {
  const { p, abrir, agentes } = await montarTela(t, { idioma });
  agentes.muitas = id === 'comprido';
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.setViewportSize({ width: 1440, height: 900 }); await abrir(id); await p.waitForTimeout(200);
  const achados = new Map(); let medidas = 0;
  const passar = async (estado, larguras) => {
    for (const w of larguras) for (const h of alturas(w)) {
      await p.setViewportSize({ width: w, height: h }); medidas++;
      for (const x of await p.evaluate(mede)) { const k = `${idioma}/${id} ${estado}: ${x}`; achados.set(k, [...(achados.get(k) ?? []), `${w}x${h}`]); }
    }
    await p.setViewportSize({ width: 1440, height: 900 });
  };
  const semAviso = () => p.evaluate(() => document.querySelector('.toast')?.remove());
  await passar('tela', LARGURAS);
  for (const q of JANELAS) {
    const b = p.locator(`#${q}`); if (!await b.isVisible()) continue;
    await b.click();
    if (q === 'melhorar') await p.locator('[data-ai=usar]').waitFor();
    await passar(q, LARGURAS_DA_JANELA);
    await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  }
  await p.locator('[data-sozinho]').click(); await passar('certeza', LARGURAS_DA_JANELA);
  await p.locator('#cf-senha').fill('errada'); await p.locator('#dlg-certeza [data-sim]').click(); await p.locator('#dlg-certeza .cf-erro:visible').waitFor(); await passar('certeza, senha errada', LARGURAS_DA_JANELA);
  await p.locator('#cf-senha').fill(SENHA); await p.locator('#dlg-certeza [data-sim]').click(); await p.locator('.cf-perigo.on').waitFor(); await semAviso();
  await p.locator('#cf-faz').fill('Mudou.'); await passar('ligado, por salvar', LARGURAS);
  await p.locator('.cf-volta').click(); await p.locator('#dlg-sair').waitFor(); await passar('sair', LARGURAS_DA_JANELA);
  return { achados: [...achados].map(([k, v]) => `${k} em ${v.length > 6 ? `${v.slice(0, 5).join(', ')} e mais ${v.length - 5}` : v.join(', ')}`), medidas };
}

const CASOS = TUDO ? ['revy', 'financas', 'comprido', 'desenvolvedor', 'vendas', 'conteudo'].flatMap((id) => [[id, 'pt'], [id, 'en']]) : [['comprido', 'pt'], ['comprido', 'en'], ['revy', 'en'], ['financas', 'pt'], ['desenvolvedor', 'pt']];
test('Configurar: nada cortado, fora da caixa ou em cima de outro, e a página não rola no computador', { skip: !CHROME, timeout: TUDO ? 1_200_000 : 90_000 }, async (t) => {
  // allSettled: se uma tela falhar, as outras terminam antes de o navegador fechar.
  const voltas = await Promise.allSettled(CASOS.map(([id, idioma]) => varrer(t, id, idioma)));
  const ruim = voltas.find((x) => x.status === 'rejected'); if (ruim) throw ruim.reason;
  const feitos = voltas.map((x) => x.value);
  t.diagnostic(`${feitos.reduce((n, x) => n + x.medidas, 0)} medidas`);
  assert.deepEqual(feitos.flatMap((x) => x.achados), []);
});
