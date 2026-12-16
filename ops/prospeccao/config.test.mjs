import { test } from "node:test";
import assert from "node:assert/strict";
import { posix } from "node:path";
import { PROSPECCAO_PADRAO, validarProspeccao, pastaDaProspeccao } from "./config.mjs";
import { PADRAO_CLIENTE } from "../comum/cliente.mjs";

const recusa = (v, re) => assert.throws(() => validarProspeccao(v), (e) => e.status === 400 && re.test(e.message));

test("sem bloco vale o padrão; parcial mescla por cima", () => {
  assert.deepEqual(validarProspeccao(undefined), structuredClone(PROSPECCAO_PADRAO));
  assert.equal(validarProspeccao({ fila: { notaMin: 4.5 } }).fila.avaliacoesMin, 15);
  assert.equal(validarProspeccao({}).ritmo.whatsapp.intervalo.max, 8);
  assert.notEqual(validarProspeccao(undefined), PROSPECCAO_PADRAO);
});

test("o padrão é congelado e traz os números combinados", () => {
  assert.ok(Object.isFrozen(PROSPECCAO_PADRAO) && Object.isFrozen(PROSPECCAO_PADRAO.ritmo.whatsapp.intervalo) && Object.isFrozen(PROSPECCAO_PADRAO.cobranca.escada));
  assert.deepEqual(PROSPECCAO_PADRAO.cobranca.escada, [997, 847, 767, 693]);
  assert.equal(PROSPECCAO_PADRAO.modelo, "claude-code-deepseek");
  assert.equal(PROSPECCAO_PADRAO.respostasLigadas, true);
  assert.equal(PROSPECCAO_PADRAO.dias.lembrete, 1);
});

test("recusa chave desconhecida, escada que sobe e intervalo invertido", () => {
  recusa({ x: 1 }, /desconhecid/);
  recusa({ fila: { y: 1 } }, /desconhecid/);
  recusa({ cobranca: { escada: [700, 900] } }, /escada/);
  recusa({ cobranca: { escada: [] } }, /escada/);
  recusa({ ritmo: { whatsapp: { intervalo: { min: 9, max: 3 } } } }, /intervalo/);
});

test("faixas e tipos", () => {
  recusa("texto", /objeto/);
  recusa({ modelo: "anthropic/claude-opus-5-5" }, /modelo/);
  recusa({ esforco: "enorme" }, /esforço/);
  recusa({ conta: "a b" }, /conta/);
  recusa({ busca: { profundidade: 0 } }, /profundidade/);
  recusa({ busca: { profundidade: 21 } }, /profundidade/);
  recusa({ fila: { notaMin: 6 } }, /nota/);
  recusa({ fila: { avaliacoesMin: 10001 } }, /avaliações/);
  recusa({ fila: { exigeCelular: "sim" } }, /celular/);
  recusa({ ritmo: { whatsapp: { diario: 201 } } }, /diário/);
  recusa({ ritmo: { instagram: { primeiroDia: 0 } } }, /primeiro/);
  recusa({ ritmo: { whatsapp: { intervalo: { min: 0, max: 5 } } } }, /intervalo/);
  recusa({ ritmo: { horario: { inicio: 18, fim: 9 } } }, /horário/);
  recusa({ ritmo: { horario: { fim: 25 } } }, /horário/);
  recusa({ ritmo: { horario: { dias: [] } } }, /dias/);
  recusa({ ritmo: { horario: { dias: [7] } } }, /dias/);
  recusa({ cobranca: { mensalidade: -1 } }, /mensalidade/);
  recusa({ cobranca: { entradaPct: 0 } }, /entrada/);
  recusa({ cobranca: { escada: [900, 900] } }, /escada/);
  recusa({ cobranca: { escada: [9, 8, 7, 6, 5, 4, 3, 2, 1] } }, /escada/);
  recusa({ dias: { lembrete: 366 } }, /lembrete/);
  recusa({ ensaio: { pix: "x" } }, /ensaio/);
  recusa({ ensaio: { outro: true } }, /desconhecid/);
  recusa({ respostasLigadas: 1 }, /respostas/);
});

test("aceita valores válidos nas pontas", () => {
  const b = validarProspeccao({ modelo: "claude-code", esforco: "high", conta: "conta_1", busca: { profundidade: 20 }, ritmo: { horario: { inicio: 0, fim: 24, dias: [0, 6] } }, cobranca: { escada: [5], mensalidade: 0, entradaPct: 100 }, ensaio: { pix: false } });
  assert.equal(b.modelo, "claude-code"); assert.equal(b.conta, "conta_1"); assert.deepEqual(b.ritmo.horario.dias, [0, 6]);
  assert.equal(b.ensaio.pix, false); assert.equal(b.ensaio.abertura, true);
});

test("pastaDaProspeccao fica na pasta de dados do cliente", () => {
  assert.equal(pastaDaProspeccao(PADRAO_CLIENTE, "/h", "pros"), posix.join("/h", PADRAO_CLIENTE.pastaDados, "prospeccao", "pros"));
});
