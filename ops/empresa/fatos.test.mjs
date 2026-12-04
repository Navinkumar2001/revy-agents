import test from "node:test";
import assert from "node:assert/strict";
import { lerFato, escreverFato, situacao, fatosDe } from "./fatos.mjs";

test("lê linha com etiquetas", () => {
  const f = lerFato('- 2026-10-12 [prazo · até 2026-11-30 · Gmail "Cronograma revisado"]: Entregar o executivo (via @ana)');
  assert.deepEqual([f.data, f.tipo, f.ate, f.fonte, f.conferido, f.texto, f.autor], ["2026-10-12", "prazo", "2026-11-30", 'Gmail "Cronograma revisado"', true, "Entregar o executivo", "ana"]);
});
test("linha antiga vira nota e volta igual", () => {
  const l = "- 2026-10-11: organizar as pastas (via @ana) (conf. 2026-10-20)";
  assert.equal(lerFato(l).tipo, "nota"); assert.equal(escreverFato(lerFato(l)), l);
});
test("texto com colchete e ponto médio não quebra", () => {
  const l = "- 2026-10-22 [decisão · reunião · não conferido]: usar [porcelanato] · cinza (via coleta)";
  assert.equal(lerFato(l).texto, "usar [porcelanato] · cinza"); assert.equal(escreverFato(lerFato(l)), l);
});
test("ida e volta com substituído e resolvido", () => {
  for (const l of [
    '- 2026-10-12 [prazo · até 2026-11-30 · Gmail "Cronograma revisado"]: Entregar o projeto executivo (via @ana)',
    '- 2026-10-22 [decisão · reunião "Reunião com Carla, 22/10" · não conferido]: Piso trocado para porcelanato (via coleta)',
    "- 2026-08-03 [responsável · planilha · substituído 2026-10-22]: Bruno (via coleta)",
    '- 2026-10-08 [pendência · até 2026-10-22 · Gmail "Planta do 2º andar" · resolvido 2026-10-30]: Carla mandar a planta (via @ana)',
  ]) assert.equal(escreverFato(lerFato(l)), l);
});
test("sem via", () => {
  const f = lerFato("- 2026-10-11 [regra]: sem autor");
  assert.equal(f.autor, null); assert.equal(escreverFato(f), "- 2026-10-11 [regra]: sem autor");
});
test("não é fato", () => assert.equal(lerFato("# Título"), null));
test("situação", () => {
  const p = lerFato("- 2026-10-08 [pendência · até 2026-10-22 · Gmail]: planta (via @g)");
  assert.deepEqual(situacao(p, "2026-10-29"), { classe: "atrasado", dias: -7 });
  assert.equal(situacao({ ...p, resolvido: "2026-10-25" }, "2026-10-29").classe, "visto");
  assert.equal(situacao({ ...p, ate: "2026-11-03" }, "2026-10-29").classe, "perto");
  assert.equal(situacao(lerFato("- 2026-03-10 [contato · Gmail]: Roberto (via @g)"), "2026-10-29").classe, "visto");
});
test("fatosDe dá o número da linha", () => {
  const r = fatosDe("# T\n\n- 2026-10-11: a\n- 2026-10-12 [regra]: b");
  assert.deepEqual(r.map((f) => f.indice), [3, 4]);
});

test("link da fonte vai e volta", () => {
  const l = '- 2026-11-01 [prazo · até 2026-12-15 · Gmail "Cronograma" · link https://mail.google.com/mail/u/0/#all/abc · não conferido]: Entregar (via coleta)';
  const f = lerFato(l);
  assert.equal(f.link, "https://mail.google.com/mail/u/0/#all/abc");
  assert.equal(f.fonte, 'Gmail "Cronograma"');
  assert.equal(escreverFato(f), l);
});
test("link que não é https vira fonte comum, não link", () => {
  assert.equal(lerFato("- 2026-11-01 [nota · link javascript:alert(1)]: x").link, null);
});
