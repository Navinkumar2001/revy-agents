import assert from "node:assert/strict";
import test from "node:test";
import { estadoFino } from "./estado-fino.mjs";

const agora = new Date("2026-12-16T15:00:00Z");
const lead = (mais = {}) => ({ canal: "whatsapp", etapa: "abordada", assumida: false, aguardandoDono: false, motivoPerda: null, abordadaEm: null, lembreteEm: null, followUpEm: null, exemploEm: null, ultimaDelaEm: null, ...mais });
const dela = [{ deMim: false }];

test("estadoFino: cada estado com um lead mínimo", () => {
  assert.equal(estadoFino(lead({ etapa: "perdido", motivoPerda: "pediu para parar" }), { agora }), "Pediu para parar");
  assert.equal(estadoFino(lead({ etapa: "perdido", motivoPerda: "sem interesse" }), { agora }), "Perdido");
  assert.equal(estadoFino(lead({ assumida: true }), { agora }), "Você assumiu");
  assert.equal(estadoFino(lead({ aguardandoDono: true }), { agora }), "Esperando você");
  assert.equal(estadoFino(lead(), { pendencias: [{ tipo: "pix" }], agora }), "Esperando você");
  assert.equal(estadoFino(lead(), { mensagens: [{ deMim: true }, ...dela], agora }), "Cliente respondeu");
  assert.equal(estadoFino(lead(), { envios: [{ tipo: "abertura", estado: "ensaio" }], agora }), "Ensaio: pronta para enviar");
  assert.equal(estadoFino(lead(), { envios: [{ tipo: "abertura", estado: "na-fila" }], agora }), "Na fila de envio");
  assert.equal(estadoFino(lead({ abordadaEm: "2026-12-15T14:00:00Z" }), { agora, dias: { lembrete: 1 } }), "Lembrete hoje");
  assert.equal(estadoFino(lead({ abordadaEm: "2026-12-15T16:00:00Z" }), { agora, dias: { lembrete: 1 } }), "Lembrete amanhã");
  assert.equal(estadoFino(lead({ abordadaEm: "2026-12-16T12:00:00Z" }), { agora, dias: { lembrete: 3 } }), "abordada");
  assert.equal(estadoFino(lead({ etapa: "viu-exemplo", exemploEm: "2026-12-16T12:00:00Z" }), { agora }), "Follow-up amanhã");
  assert.equal(estadoFino(lead({ etapa: "fila" }), { agora }), "na fila");
});

test("estadoFino: a ordem decide quando dois valem", () => {
  const todos = { envios: [{ tipo: "abertura", estado: "ensaio" }], pendencias: [{ tipo: "call" }], mensagens: dela, agora };
  assert.equal(estadoFino(lead({ assumida: true, aguardandoDono: true }), todos), "Você assumiu");
  assert.equal(estadoFino(lead({ aguardandoDono: true }), todos), "Esperando você");
  assert.equal(estadoFino(lead(), { ...todos, pendencias: [] }), "Cliente respondeu");
  assert.equal(estadoFino(lead(), { ...todos, pendencias: [], mensagens: [] }), "Ensaio: pronta para enviar");
  assert.equal(estadoFino(lead({ etapa: "perdido", assumida: true, motivoPerda: "pediu para parar" }), todos), "Pediu para parar");
  assert.equal(estadoFino(lead({ abordadaEm: "2026-12-10T00:00:00Z" }), { envios: [{ tipo: "lembrete", estado: "na-fila" }], agora }), "Na fila de envio");
});
