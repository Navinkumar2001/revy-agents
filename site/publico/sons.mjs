// Os sons do painel, feitos na hora com Web Audio (os mesmos do site): enviar, resposta e aviso. A conversa e o sino usam
// este módulo. `decidir` é puro (quando tocar); `tocar` cuida do navegador: a preferência, o gesto, o microfone e as outras abas.
const CHAVE = 'revy-sons', MEMORIA = 'revy-sons-vistos';
const NOTAS = { // [frequência, começo em s, duração em s, volume]
  enviar: [[523, 0, .07, .11], [784, .045, .1, .1]],
  resposta: [[659, 0, .2, .12], [988, .085, .34, .1]],
  aviso: [[784, 0, .16, .13], [1047, .12, .16, .13], [1319, .24, .46, .12]],
};
const VALE = { resposta: 30_000, aviso: 5 * 60_000 }, VALE_DO_PEDIDO = 24 * 3600_000; // o id do pedido, e o da confirmação de uma tarefa, é único
const JUNTOS = 2000, MESMO_FATO = 60_000, MAX_CHAVES = 200;

/**
 * Este evento toca? `memoria`: { chaves: { chave: até }, conversas: { id: { tipo, quando } }, ultimo }.
 * Enviar sempre toca e libera a conversa. Resposta e aviso: nunca o mesmo fato (chave) de novo; um som só quando a mesma
 * conversa gera os dois; e o que chega junto toca uma vez.
 */
export function decidir(memoria, { tipo, chaves = [], conversa = null }, agora) {
  const vivas = Object.entries(memoria?.chaves ?? {}).filter(([, ate]) => ate > agora);
  const nova = { chaves: Object.fromEntries(vivas), conversas: { ...memoria?.conversas }, ultimo: memoria?.ultimo ?? 0 };
  if (tipo === 'enviar') { delete nova.conversas[conversa]; return { tocar: true, memoria: nova }; }
  const repetido = chaves.length > 0 && chaves.every((c) => c in nova.chaves);
  for (const c of chaves) nova.chaves[c] = agora + (/^(aprov|conf)-/.test(c) ? VALE_DO_PEDIDO : VALE[tipo]);
  nova.chaves = Object.fromEntries(Object.entries(nova.chaves).slice(-MAX_CHAVES));
  const antes = conversa ? nova.conversas[conversa] : null;
  const jaSoou = Boolean(antes && antes.tipo !== tipo && agora - antes.quando < MESMO_FATO);
  if (repetido || jaSoou || agora - nova.ultimo < JUNTOS) return { tocar: false, memoria: nova };
  nova.ultimo = agora;
  if (conversa) nova.conversas[conversa] = { tipo, quando: agora };
  return { tocar: true, memoria: nova };
}

/** As chaves que não estavam na leitura anterior da mesma fonte. Sem leitura anterior (a primeira da página), nenhuma. */
export const chegaram = (antes, agora) => (antes ? agora.filter((c) => !antes.has(c)) : []);

export const sonsLigados = () => { try { return localStorage.getItem(CHAVE) !== '0'; } catch { return true; } };
export function definirSons(ligado) { try { localStorage.setItem(CHAVE, ligado ? '1' : '0'); } catch { /* vale o padrão */ } }

// Ditado e conversa por voz: quem tem o microfone diz aqui quando calar.
const calados = [];
export function calarQuando(fn) { calados.push(fn); }

let ctx = null, naAba = {};
const ler = () => { try { return JSON.parse(localStorage.getItem(MEMORIA)) ?? {}; } catch { return naAba; } };
function guardar(m) { naAba = m; try { localStorage.setItem(MEMORIA, JSON.stringify(m)); } catch { /* vale só nesta aba */ } }

// O navegador só libera áudio depois de um clique ou tecla; antes disso nem o contexto é criado (ele reclama no console).
function acordar() {
  if (!sonsLigados() || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume().catch(() => {}); } catch { /* sem áudio */ }
}
if (globalThis.document) for (const gesto of ['pointerdown', 'keydown']) document.addEventListener(gesto, acordar, { capture: true, passive: true });

async function podeSoar() {
  acordar();
  if (!ctx) return false;
  if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 300))]);
  return ctx.state === 'running';
}
function soar(nome) {
  try {
    const t0 = ctx.currentTime + .01;
    for (const [f, comeco, dura, volume] of NOTAS[nome]) for (const [vezes, parte] of [[1, 1], [3, .16]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + comeco;
      o.type = 'sine'; o.frequency.value = f * vezes;
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(volume * parte, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dura);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dura + .02);
    }
  } catch { /* sem áudio */ }
}
// Uma aba por vez lê e grava a memória, para duas não tocarem o mesmo fato.
const umaAba = (fn) => (navigator.locks ? navigator.locks.request(MEMORIA, fn) : fn());

/** `nome`: 'enviar' | 'resposta' | 'aviso'. A aba que não pode soar não marca nada: outra, que pode, toca. */
export async function tocar(nome, { chaves, conversa } = {}) {
  try {
    if (!sonsLigados() || !await podeSoar()) return;
    await umaAba(() => {
      const d = decidir(ler(), { tipo: nome, chaves, conversa }, Date.now());
      guardar(d.memoria);
      if (d.tocar && !calados.some((calar) => calar())) soar(nome);
      // Outra aba só enxerga o que esta gravou depois de um instante: a vez passa quando ela já vê.
      if (d.tocar && chaves?.length) return new Promise((ok) => setTimeout(ok, 250));
    });
  } catch { /* som nunca quebra a tela */ }
}
/** Fato que a pessoa já vê na tela (turno retomado): fica anotado para não soar depois. */
export function jaVisto(chaves) {
  if (chaves.length) Promise.resolve(umaAba(() => guardar(decidir(ler(), { tipo: 'aviso', chaves }, Date.now()).memoria))).catch(() => {});
}
/** O exemplo de quando a pessoa liga os sons. */
export async function exemplo() { if (await podeSoar()) soar('resposta'); }
