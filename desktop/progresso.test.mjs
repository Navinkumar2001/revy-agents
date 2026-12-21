// A conta da barra da tela "preparando" (paginas/progresso.js). O arquivo é um script de página (sem import/export, por
// causa da CSP e do file://): aqui ele roda num contexto à parte e devolve o mesmo RevyProgresso que a página usa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const aqui = dirname(fileURLToPath(import.meta.url));
const contexto = vm.createContext({});
vm.runInContext(readFileSync(join(aqui, "paginas", "progresso.js"), "utf8"), contexto);
const { PASSOS, TETO_PADRAO, criarProgresso, suavizar, porcento, textoDaFalta } = contexto.RevyProgresso;

const fatias = () => Object.fromEntries(PASSOS.map((p) => [p.id, p.peso]));
const daqui = (x) => JSON.parse(JSON.stringify(x)); // arrays do outro contexto têm outro Array.prototype
const quase = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

// Sorteio repetível, para o teste de "só para frente" ser o mesmo a cada vez.
function sorteio(semente) {
  let s = semente >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

test("pesos: somam 1, o download do motor das tarefas é o maior (o da conversa vem no instalador), e os passos são os que a página lista", () => {
  quase(PASSOS.reduce((s, p) => s + p.peso, 0), 1);
  const maior = [...PASSOS].sort((a, b) => b.peso - a.peso)[0];
  assert.equal(maior.id, "claude");
  const html = readFileSync(join(aqui, "paginas", "preparando.html"), "utf8");
  assert.deepEqual([...html.matchAll(/data-passo="([^"]+)"/g)].map((m) => m[1]), daqui(PASSOS.map((p) => p.id)));
});

test("sem medida, o passo anda sozinho cada vez mais devagar e nunca passa do teto da fatia dele", () => {
  const c = criarProgresso({ inicio: 0 });
  c.receber({ passo: "openclaw", texto: "baixando" }, 0);
  const inicio = c.andar(0).valor;
  const fim = inicio + (1 - inicio) * (fatias().openclaw / (1 - fatias().workspace));
  const a = c.andar(30).valor, b = c.andar(60).valor, d = c.andar(3600).valor;
  assert.ok(inicio < a && a < b && b < d, "anda");
  assert.ok(b - a < a - inicio, "cada vez mais devagar");
  assert.ok(d < inicio + (fim - inicio) * TETO_PADRAO + 1e-9, "nunca passa do teto");
  assert.ok(d < fim, "nem chega ao fim da fatia");
});

test("passo que termina pula para o fim da fatia; teto e fração do app mandam dentro dela", () => {
  const c = criarProgresso({ inicio: 0 });
  c.receber({ passo: "workspace", texto: "Criando", fracao: 0, teto: 0.3 }, 0);
  assert.ok(c.andar(100).valor <= fatias().workspace * 0.3 + 1e-9, "teto do app");
  c.receber({ passo: "workspace", fracao: 0.7, teto: 0.9 }, 100);
  quase(c.andar(100).valor, fatias().workspace * 0.7, 1e-6);
  c.receber({ passo: "openclaw", fracao: 0, teto: 0.12 }, 100);
  quase(c.andar(100).valor, fatias().workspace, 1e-9);
  c.receber({ passo: "openclaw", fracao: 0.5, teto: 0.95 }, 100);
  quase(c.andar(100).valor, fatias().workspace + fatias().openclaw * 0.5, 1e-6);
});

test("só para frente: avisos sorteados (de trás, repetidos, frações menores, tempo) nunca fazem a barra voltar", () => {
  for (let semente = 1; semente <= 40; semente++) {
    const r = sorteio(semente);
    const c = criarProgresso({ inicio: 0 });
    let t = 0, antes = 0;
    for (let i = 0; i < 300; i++) {
      t += r() * 4;
      const qual = PASSOS[Math.floor(r() * PASSOS.length)].id;
      const aviso = { passo: qual, texto: "x" };
      if (r() < 0.6) aviso.fracao = r() < 0.15 ? 1 : r();
      if (r() < 0.5) aviso.teto = r();
      c.receber(aviso, t);
      const v = c.andar(t).valor;
      assert.ok(v >= antes - 1e-12, `voltou de ${antes} para ${v} (semente ${semente}, aviso ${i})`);
      assert.ok(v < 1, "100% só com o pronto");
      antes = v;
    }
    c.receber({ passo: "pronto" }, t + 1);
    assert.equal(c.andar(t + 1).valor, 1);
  }
});

test("100% só no fim: o último passo parado por uma hora fica abaixo de 100, o número não passa de 99", () => {
  const c = criarProgresso({ inicio: 0 });
  for (const p of PASSOS) c.receber({ passo: p.id, fracao: 0.99, teto: 0.99 }, 0);
  const v = c.andar(3600).valor;
  assert.ok(v < 1);
  assert.equal(porcento(0.9999, false), 99);
  assert.equal(porcento(v, false), 99);
  c.receber({ passo: "pronto", texto: "Pronto" }, 3601);
  const foto = c.andar(3601);
  assert.equal(foto.valor, 1);
  assert.equal(foto.fim, true);
  assert.ok(foto.passos.every((p) => p.estado === "feito"));
  assert.equal(porcento(1, true), 100);
  assert.equal(porcento(0.9, true), 90, "o número acompanha a barra que desliza até o fim");
});

test("abertura rápida: o que já está aqui não gasta barra, e banco e painel levam de ~0 a 100%", () => {
  const c = criarProgresso({ inicio: 0 });
  c.receber({ passo: "workspace", texto: "Conferindo a pasta da Revy" }, 0);
  c.receber({ passo: "openclaw", texto: "Já está aqui", fracao: 1, teto: 1 }, 0.8);
  c.receber({ passo: "claude", texto: "Já está aqui", fracao: 1, teto: 1 }, 0.85);
  c.receber({ passo: "banco", texto: "Abrindo seus dados", fracao: 0, teto: 0.4 }, 0.9);
  const noBanco = c.andar(0.9);
  assert.ok(noBanco.valor <= fatias().workspace + 1e-9, `no banco já estava em ${noBanco.valor}`);
  assert.deepEqual(daqui(noBanco.passos.map((p) => p.estado)), ["feito", "feito", "feito", "agora", "falta"]);
  c.receber({ passo: "banco", fracao: 1, teto: 1 }, 3);
  const depoisDoBanco = c.andar(3).valor;
  assert.ok(depoisDoBanco > 0.4 && depoisDoBanco < 0.5, `o banco é quase metade do que roda (${depoisDoBanco})`);
  c.receber({ passo: "servicos", texto: "Abrindo o painel" }, 3);
  const meio = c.andar(5).valor;
  assert.ok(meio > depoisDoBanco && meio < 1);
  c.receber({ passo: "pronto" }, 6);
  assert.equal(c.andar(6).valor, 1);
});

test("passo que o app nem anunciou é dado como feito, sem gastar barra; aviso de passo de trás é ignorado", () => {
  const c = criarProgresso({ inicio: 0 });
  c.receber({ passo: "banco", texto: "Abrindo seus dados" }, 0);
  const foto = c.andar(0);
  assert.equal(foto.valor, 0);
  assert.equal(foto.atual, "banco");
  c.receber({ passo: "openclaw", texto: "de trás" }, 1);
  const depois = c.andar(1);
  assert.equal(depois.atual, "banco");
  assert.equal(depois.passos.find((p) => p.id === "openclaw").texto, "");
  assert.equal(depois.passos.find((p) => p.id === "banco").texto, "Abrindo seus dados");
});

test("erro: a barra para onde estava, o passo atual fica marcado e nada mais muda", () => {
  const c = criarProgresso({ inicio: 0 });
  c.receber({ passo: "openclaw", fracao: 0.4, teto: 0.6 }, 0);
  c.receber({ erro: "npm não instalou", voltar: true }, 10);
  const parada = c.andar(10);
  assert.equal(parada.erro, "npm não instalou");
  assert.equal(parada.voltar, true);
  assert.equal(parada.passos.find((p) => p.id === "openclaw").estado, "erro");
  assert.equal(c.andar(500).valor, parada.valor, "não anda sozinha");
  c.receber({ passo: "claude", fracao: 1 }, 501);
  c.receber({ passo: "pronto" }, 502);
  assert.equal(c.andar(502).valor, parada.valor, "nem com aviso");
  assert.equal(c.andar(502).fim, false);
});

test("quanto falta: nada no começo nem na abertura rápida; depois uma estimativa arredondada", () => {
  const rapida = criarProgresso({ inicio: 0 });
  rapida.receber({ passo: "banco" }, 1);
  assert.equal(rapida.andar(3).faltaS, null, "antes de 8 s não estima");
  const c = criarProgresso({ inicio: 0 });
  c.receber({ passo: "openclaw", fracao: 0.3, teto: 0.5 }, 0);
  let foto;
  for (let t = 1; t <= 30; t++) foto = c.andar(t);
  assert.ok(foto.faltaS > 0, "estima");
  c.receber({ passo: "pronto" }, 31);
  assert.equal(c.andar(31).faltaS, null, "sem estimativa no fim");
  assert.equal(textoDaFalta(null), "");
  assert.equal(textoDaFalta(20), "Falta menos de 1 min");
  assert.equal(textoDaFalta(70), "Falta cerca de 1 min");
  assert.equal(textoDaFalta(170), "Faltam cerca de 3 min");
});

test("suavizar: persegue o alvo sem passar dele e sem voltar", () => {
  assert.equal(suavizar(0.5, 0.4, 1), 0.5, "não volta");
  const um = suavizar(0, 1, 0.05);
  assert.ok(um > 0 && um < 1);
  assert.ok(suavizar(um, 1, 0.05) > um);
  assert.equal(suavizar(0.9999, 1, 1), 1, "encosta no alvo");
  assert.equal(suavizar(0.2, 0.6, 0), 0.2, "sem tempo não anda");
});
