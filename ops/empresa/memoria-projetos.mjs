// Memória por projeto e coleta das fontes (peça 5 da fase 2). Os dois predicados são lidos a cada pedido, a cada tools/list e a cada rodada: o deploy do workspace não reinicia o painel nem o timer.
import { moduloLigado } from "../comum/cliente.mjs";

export function memoriaProjetosLigada(raiz) {
  try {
    return moduloLigado("memoriaProjetos", raiz);
  } catch {
    return false;
  }
}

export function coletaFontesLigada(raiz) {
  try {
    return moduloLigado("coletaFontes", raiz) && moduloLigado("memoriaProjetos", raiz) && moduloLigado("pessoas", raiz);
  } catch {
    return false;
  }
}
