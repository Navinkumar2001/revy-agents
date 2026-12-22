// Gravador de quadros para os testes de layout da conversa: anota, a cada quadro pintado, o que está à vista em #conversa e a
// distância do fim. `analisarQuadros` acha o que sumiu e voltou (pisca), o que apareceu duas vezes, a conversa que saiu do fim
// sozinha e texto cru (JSON, markdown, id). Entra na página por `page.addInitScript(GRAVADOR)`.
export const GRAVADOR = () => {
  window.__quadros = [];
  let ultimo = '';
  const marca = () => {
    const c = document.getElementById('conversa');
    if (c) {
      const vis = [...c.querySelectorAll(':scope > *, .cv-cartao.bt, .bt-servidor li, #esteira-ponta > * > *')].filter((e) => e.getClientRects().length && !e.closest('[hidden]'));
      // O bloco ao vivo muda de frase e de tempo a cada leitura: entra só pela presença (sumir e voltar ainda conta).
      const chaves = vis.map((e) => `${e.className.split(' ')[0]}:${e.closest('.digitando') ? 'vivo' : (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40)}`).filter((k) => k !== 'cv-msg:');
      const fim = Math.round(c.scrollHeight - c.scrollTop - c.clientHeight);
      const q = JSON.stringify([chaves, fim > 4]);
      if (q !== ultimo) { ultimo = q; window.__quadros.push({ t: Math.round(performance.now()), n: 0, chaves, fim, cru: /\{"|\*\*|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(c.innerText) }); }
      window.__quadros.at(-1).n++; // quantos quadros seguidos ficaram assim
    }
  };
  // Mede o que vai ser pintado: um ResizeObserver novo a cada quadro é avisado depois do layout e dos ResizeObserver da página (o
  // que prende a conversa no fim é um deles), logo antes da pintura. Um timer caía entre o conteúdo novo e a pintura e, com a
  // máquina lenta, dizia que a conversa saiu do fim sem ninguém ter visto isso (22 dez 2026).
  const quadro = () => {
    requestAnimationFrame(quadro);
    const o = new ResizeObserver(() => { o.disconnect(); marca(); });
    o.observe(document.documentElement);
  };
  requestAnimationFrame(quadro);
};
// O que sumiu e voltou (pisca), o que apareceu duas vezes ao mesmo tempo e os quadros fora do fim.
export function analisarQuadros(quadros) {
  const piscas = [], duplas = new Set(), foraDoFim = [];
  const visto = new Map(); // chave -> [última vez à vista, sumiu em]
  for (const [i, q] of quadros.entries()) {
    const agora = new Set(q.chaves);
    for (const k of q.chaves.filter((k, j) => q.chaves.indexOf(k) !== j)) if (!/^cv-passo|^li:|^bt-/.test(k)) duplas.add(k);
    for (const [k, v] of visto) if (!agora.has(k) && v.sumiu == null) v.sumiu = q.t;
    for (const k of agora) { const v = visto.get(k); if (v?.sumiu != null && q.t - v.sumiu < 4000) piscas.push(`${k} (sumiu ${q.t - v.sumiu} ms)`); visto.set(k, { sumiu: null }); }
    // Fora do fim por mais de um quadro (o ResizeObserver prende o fim antes da pintura; o gravador às vezes mede antes dela).
    // Conta quadros, não milissegundos: com a máquina ocupada, o quadro seguinte demora mais de 300 ms e nada fora do fim foi pintado.
    const seguinte = quadros[i + 1];
    if (q.fim > 40 && i > 0 && quadros[i - 1].fim <= 4 && (q.n > 1 || seguinte?.fim > 40)) foraDoFim.push(`${q.t}: ${q.fim}px`);
  }
  return { piscas: [...new Set(piscas)], duplas: [...duplas], foraDoFim, cru: quadros.filter((q) => q.cru).length };
}
