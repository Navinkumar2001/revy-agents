// O fim de um arquivo de linhas JSON com `quando`, sem ler o arquivo todo: o crons.log cresce para sempre e a tela Monitor só quer 30 dias.
import { closeSync, openSync, readSync, statSync } from "node:fs";

const BLOCO = 256 * 1024, MAX_BYTES = 16 * 1024 * 1024;
// Uma linha pode levar a hora que a rotina perdeu, dias atrás: só um punhado de linhas velhas seguidas diz que o começo chegou.
const AMOSTRA = 20;

const quandoDe = (linha) => { try { return Date.parse(JSON.parse(linha).quando); } catch { return NaN; } };

/** As linhas do fim do arquivo que cobrem de `desde` (ms) para cá. Pode trazer algumas mais velhas: quem chama confere a hora. */
export function linhasDesde(arquivo, desde, { bloco = BLOCO, maxBytes = MAX_BYTES } = {}) {
  let tamanho;
  try { tamanho = statSync(arquivo).size; } catch { return []; }
  const fd = openSync(arquivo, "r");
  try {
    let inicio = tamanho, buf = Buffer.alloc(0);
    while (inicio > 0 && buf.length < maxBytes) {
      const n = Math.min(bloco, inicio), parte = Buffer.alloc(n);
      inicio -= n;
      readSync(fd, parte, 0, n, inicio);
      buf = Buffer.concat([parte, buf]);
      // A primeira linha pode ter vindo pela metade.
      const horas = buf.toString("utf8").split("\n", AMOSTRA + 1).slice(1).map(quandoDe).filter(Number.isFinite);
      if (horas.length && Math.max(...horas) < desde) break;
    }
    const linhas = buf.toString("utf8").split("\n");
    return (inicio > 0 ? linhas.slice(1) : linhas).filter(Boolean);
  } finally { closeSync(fd); }
}
