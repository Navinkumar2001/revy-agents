// Protocolo de uma mensagem JSON por linha (os MCP por stdio, os scripts de skill). O `readline` do Node também quebra a linha em U+2028 e
// U+2029, que o JSON deixa crus dentro de um texto: a mensagem chegava em pedaços, nenhum era JSON, e quem chamou ficava sem resposta.
// Texto colado de página ou de PDF traz esses caracteres. Aqui a linha acaba só no \n.
import { StringDecoder } from "node:string_decoder";

/** As linhas de um stream, sem o \n (nem o \r antes dele). A última vale mesmo sem \n no fim. */
export async function* linhas(entrada) {
  const letras = new StringDecoder("utf8");
  let partes = [];
  const fechar = (fim) => { const linha = partes.join("") + fim; partes = []; return linha.endsWith("\r") ? linha.slice(0, -1) : linha; };
  for await (const pedaco of entrada) {
    const trechos = (typeof pedaco === "string" ? pedaco : letras.write(pedaco)).split("\n"), resto = trechos.pop();
    for (const trecho of trechos) yield fechar(trecho);
    partes.push(resto);
  }
  const ultima = fechar(letras.end());
  if (ultima) yield ultima;
}

/** Chama `fn(linha)` a cada linha, sem esperar uma acabar para ler a outra. */
export async function aCadaLinha(entrada, fn) {
  for await (const linha of linhas(entrada)) fn(linha);
}

/** O JSON numa linha só para quem lê com o `readline`: U+2028 e U+2029 vão escapados. */
export const linhaJson = (valor) => `${JSON.stringify(valor).replace(/[\u2028\u2029]/g, (c) => (c === "\u2028" ? "\\u2028" : "\\u2029"))}\n`;
