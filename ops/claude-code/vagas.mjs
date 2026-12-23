// Teto global de processos `claude` vivos neste painel, dividido entre o chat, a esteira e as rodadas de prospecção.
// Síncrono: quem tenta e ganha já está com a vaga, sem await no meio. Cada vaga solta uma vez só.
import os from "node:os";

// Num computador de 32 GB a esteira anda com até três cards: o teto sobe para ainda sobrar vaga ao chat.
const padraoDe = (memoria) => (memoria >= 24 * 1024 ** 3 ? 5 : 3);

export function maximoDeProcessos(env = process.env, memoria = os.totalmem()) {
  const n = Number(env?.CLAUDE_PROCESSOS_MAX);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : padraoDe(memoria);
}

export function criarVagas({ maximo }) {
  let ocupadas = 0;
  let reservadas = 0;
  const livres = () => Math.max(0, maximo - ocupadas - reservadas);
  // `prioritaria` ignora a reserva de quem espera (é quem está esperando).
  function tentar({ prioritaria = false } = {}) {
    if ((prioritaria ? maximo - ocupadas : livres()) < 1) return null;
    ocupadas += 1;
    let solta = false;
    return () => { if (solta) return; solta = true; ocupadas -= 1; };
  }
  // Define (não soma) quantas vagas ficam guardadas para a prioritária que espera: esperar(0) desfaz.
  function esperar(n) { reservadas = Number.isInteger(n) && n > 0 ? n : 0; }
  return { tentar, livres, esperar };
}

// Tenta a cada `passo` até pegar; o sinal abortado rejeita com `cancelado`, sem deixar vaga tomada.
export function esperarVaga(vagas, sinal, { passo = 1000 } = {}) {
  return new Promise((resolver, rejeitar) => {
    const cancelar = () => rejeitar(Object.assign(new Error("cancelado"), { cancelado: true }));
    if (sinal?.aborted) return cancelar();
    let relogio = null;
    const tique = () => {
      relogio = null;
      const soltar = vagas.tentar();
      if (!soltar) { relogio = setTimeout(tique, passo); return; }
      sinal?.removeEventListener("abort", aoAbortar);
      resolver(soltar);
    };
    function aoAbortar() { if (relogio) clearTimeout(relogio); cancelar(); }
    sinal?.addEventListener("abort", aoAbortar, { once: true });
    tique();
  });
}
