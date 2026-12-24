import test from "node:test";
import assert from "node:assert/strict";
import { FRASE_OFERTA, OFERTA_RE, regraDaOferta, conversaComPessoa } from "./oferta-skill.mjs";

test("a frase fixa e variações acham a oferta; usar ou guardar skill sem 'como' não acha", () => {
  assert.match(FRASE_OFERTA, OFERTA_RE);
  assert.match("Posso guardar esse passo a passo como uma skill?", OFERTA_RE);
  for (const t of ["Usei a skill rotina-da-manha.", "Guardei a skill relatorio.", "Pronto."]) assert.doesNotMatch(t, OFERTA_RE);
});
test("a regra cita a frase, os dois casos, o limite e as tools com o nome da pessoa", () => {
  const r = regraDaOferta("ana");
  for (const s of [FRASE_OFERTA, "5 ou mais", "de novo", "toda semana", "como da outra vez", "uma vez", "brain_ana__propor_skill", "brain_ana__buscar", "brain_ana__recusou_skill", "Se ela disser não a essa pergunta", "Não chame para o não a uma skill que você já propôs"]) assert.ok(r.includes(s), s);
});
test("conversaComPessoa: painel e Telegram sim; job, cron, heartbeat, delegação, rotina e WhatsApp não", () => {
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana:explicit:abc" }), "painel");
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana--financas:telegram:direct:123" }), "telegram");
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana:whatsapp:direct:+5551999999999" }), null);
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana:explicit:abc", jobId: "j" }), null);
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana:explicit:abc", trigger: "cron" }), null);
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana:explicit:abc", trigger: "heartbeat" }), null);
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana:explicit:abc" }, { delegada: true }), null);
  assert.equal(conversaComPessoa({ sessionKey: "agent:ana:explicit:abc" }, { rotina: true }), null);
});
test("em inglês a oferta tem a frase em inglês, e a marca a reconhece; em português nada muda", () => {
  const en = regraDaOferta("ana", "en");
  assert.ok(en.includes('"Want me to save this as a skill?"') && !en.includes(FRASE_OFERTA));
  for (const t of ["Want me to save this as a skill?", "I can save these steps as a skill."]) assert.match(t, OFERTA_RE);
  for (const t of ["I saved the skill report.", "I used the report skill."]) assert.doesNotMatch(t, OFERTA_RE);
  assert.equal(regraDaOferta("ana", "pt"), regraDaOferta("ana"));
});
