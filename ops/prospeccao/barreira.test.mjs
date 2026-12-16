import test from "node:test";
import assert from "node:assert/strict";
import { barrarTexto } from "./barreira.mjs";

const BARRA = ["me passa a chave pix", "segue o pix: 51999990001", "manda o comprovante", "pode ser no boleto", "faz uma transferência", "{{pix}}",
  "agência 0001 conta 1234-5", "Chave PIX é o CNPJ", "PIX", "manda o comprovante do pagamento", "pode fazer um TED", "me passa seus dados bancários",
  "faz o pagamento por pix", "vou te mandar o QR code do pix"];
const PASSA = ["Oi! Tudo bem?", "Fica R$ 997 o site", "a mensalidade é 69 por mês", "te ligo amanhã às 15h", "o Google Ads ajuda a aparecer primeiro",
  "o concorrente aparece antes de vocês no Google", "posso montar uma prévia?", "vi que vocês têm Instagram", "o pagamento a gente combina depois", "aceita cartão?",
  "sai por 997 reais", "o valor é 850 à vista", "fica pronto rápido, depende das fotos", "o pixel do Google mede as visitas", "entrada de 50% e o resto na entrega"];

test("barreira: barra PIX, chave, comprovante, boleto, transferência e dados bancários", () => {
  for (const t of BARRA) assert.equal(barrarTexto(t), "pix", t);
});

test("barreira: preço, valor, horário e conversa de pagamento sem PIX passam", () => {
  for (const t of PASSA) assert.equal(barrarTexto(t), null, t);
});

test("barreira: acento, caixa e entrada torta", () => {
  assert.equal(barrarTexto("TRANSFERÊNCIA bancária"), "pix");
  assert.equal(barrarTexto(""), null);
  assert.equal(barrarTexto(null), null);
  assert.equal(barrarTexto(undefined), null);
  assert.equal(barrarTexto(42), null);
});
