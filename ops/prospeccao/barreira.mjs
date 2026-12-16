// A barreira de texto da rodada de respostas: o agente fala de preço, mas nunca de PIX, chave, comprovante, boleto,
// transferência nem dados bancários (isso é do dono). Duas camadas usam a mesma função: a tool `responder` e o despacho.
// Normaliza acento e caixa antes. Só devolve "pix" ou null; falar de pagamento sem nada disso passa.

const PADROES = [
  /\bpix\b/,                              // pix, chave pix, "pix:" e o marcador {{pix}}
  /\bcomprovantes?\b/,
  /\bboletos?\b/,
  /\btransferenc/,                        // transferência, transferir via banco
  /\bted\b|\bdoc\b/,
  /\bdados bancarios\b|\bdados do banco\b|\bconta bancaria\b|\bconta corrente\b/,
  /\bagencia\b/,
  /\bchave (aleatoria|cpf|cnpj|de pagamento)\b/,
  /\bqr ?code\b/,
  /\bdeposito (na|em|via) (minha |nossa )?conta\b/,
];

const semAcento = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** `"pix"` se o texto fala de PIX ou dados de pagamento; `null` se pode seguir. */
export function barrarTexto(texto) {
  if (typeof texto !== "string" || texto === "") return null;
  const t = semAcento(texto);
  return PADROES.some((p) => p.test(t)) ? "pix" : null;
}
