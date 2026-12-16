// A barreira de texto da rodada de respostas: o agente fala de preço, mas nunca de PIX, chave, comprovante, boleto,
// transferência nem dados bancários (isso é do dono). Duas camadas usam a mesma função: a tool `responder` e o despacho.
// Normaliza acento e caixa antes. Só devolve "pix" ou null; falar de pagamento sem nada disso passa.

const PADROES = [
  /pix(?!el)/,                                   // pix, pixzinho, chavepix, {{pix}}; "pixel" não
  /\bcomprovantes?\b/,
  /\bboletos?\b/,
  /\btransfer(enc|ir|e|a|ia)/,                   // transferência, transferir, transfere, transfira
  /\bted\b/,
  /\bdados (bancarios|do banco|da conta)\b|\bconta (bancaria|corrente|poupanca)\b/,
  /\b(numero|n.{0,2}) da conta\b/,
  /\bagencia\b\D{0,10}\d{3,}|\bag\.?\s*\d|\bcc\.?\s*\d/,   // agência só com número perto: "não sou agência" passa
  /\bconta\b\D{0,25}\d{4,}/,                     // "minha conta é 12345-6"
  /\bchave\b.{0,20}\b(cpf|cnpj|celular|telefone|e-?mail|aleatoria)\b/,
  /\bqr ?code\b/,
  /\bdeposit/,                                   // depósito, deposita, depositar
];

const semAcento = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** `"pix"` se o texto fala de PIX ou dados de pagamento; `null` se pode seguir. */
export function barrarTexto(texto) {
  if (typeof texto !== "string" || texto === "") return null;
  // Transferência de domínio é assunto do site, não de dinheiro.
  const t = semAcento(texto).replace(/\btransfer\w*( de| do)? dominio/g, "");
  return PADROES.some((p) => p.test(t)) ? "pix" : null;
}
