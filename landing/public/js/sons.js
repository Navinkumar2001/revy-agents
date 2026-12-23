// Os sons da Revy, feitos na hora com Web Audio: não há arquivo para baixar. Quatro momentos, sempre curtos e baixos.
let ctx = null;
export const som = { ligado: true };
const NOTAS = { // [frequência, começo em s, duração em s, volume]
  enviar: [[523, 0, .07, .11], [784, .045, .1, .1]],
  resposta: [[659, 0, .2, .12], [988, .085, .34, .1]],
  aviso: [[784, 0, .16, .13], [1047, .12, .16, .13], [1319, .24, .46, .12]],
  feito: [[523, 0, .12, .1], [659, .07, .12, .1], [784, .14, .12, .1], [1047, .21, .4, .11]],
};
// Só soa depois de um clique ou tecla: antes disso o navegador não deixa, e ninguém quer uma página que apita sozinha.
export function acordar() { try { ctx ??= new AudioContext(); if (ctx.state === "suspended") ctx.resume(); } catch { /* sem áudio */ } }
export function tocar(nome) {
  if (!som.ligado || !ctx || ctx.state !== "running") return;
  const t0 = ctx.currentTime + .01;
  for (const [f, comeco, dura, volume] of NOTAS[nome]) for (const [vezes, parte] of [[1, 1], [3, .16]]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + comeco;
    o.type = "sine"; o.frequency.value = f * vezes;
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(volume * parte, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dura);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dura + .02);
  }
}
