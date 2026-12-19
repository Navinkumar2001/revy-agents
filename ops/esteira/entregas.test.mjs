// As entregas do plano: o formato que o Produto escreve em "## Entregas" e a leitura com o estado vindo dos eventos.
import test from "node:test";
import assert from "node:assert/strict";
import { criteriosDaEntrega, entregasDoCard, lerEntregas, tituloDaEntrega } from "./entregas.mjs";
import { lerTickets } from "./etapas.mjs";

const SPEC = `# Spec do card 8

## Critérios de aceite

1. Um. Como verificar: x

## Entregas

1. Pedido de pular no estado do deploy (Critérios: 1-5) (Área: deploy) (Lote: 1)
2. **Rota "Publicar agora"** e disparo do deploy (Critérios: 6, 7, 8-12) (Área: rotas) (Lote: 1)
3. Botão na conversa do card (Critérios: 13-15) (Área: conversa) (Lote: 2)
   o botão some depois do clique
4. "Situação agora" e resposta do agente (Critérios: 16, 17) (Área: agente) (Lote: 3) (Mecânico)
5. Linhas "Subindo agora" e "Está no ar" (Critérios: 18) (Área: agente) (Lote: 3)

## Interface

1. Isto não é entrega.
`;
const ev = (dados) => ({ tipo: "entregas", dados });
const estados = (r) => r.itens.map((e) => e.estado);

test("formato: título sem marcas nem Markdown, critérios com faixas, só a seção Entregas", () => {
  const l = lerEntregas(SPEC);
  assert.equal(l.length, 5);
  assert.deepEqual(l[0], { numero: 1, titulo: "Pedido de pular no estado do deploy", criterios: [1, 2, 3, 4, 5] });
  assert.equal(l[1].titulo, 'Rota "Publicar agora" e disparo do deploy');
  assert.deepEqual(l[1].criterios, [6, 7, 8, 9, 10, 11, 12]);
  assert.equal(l[2].titulo, "Botão na conversa do card", "a linha de continuação não entra no título");
  assert.equal(l[3].titulo, '"Situação agora" e resposta do agente');
  assert.deepEqual(lerEntregas("# sem entregas\n\n## Tickets\n\n1. A\n"), []);
  assert.deepEqual(lerEntregas(""), []);
});

test("formato: critérios e título em casos de borda", () => {
  assert.deepEqual(criteriosDaEntrega("x (Critérios: C1–C3, 9)"), [1, 2, 3, 9]);
  assert.deepEqual(criteriosDaEntrega("x (criterios: 3-1, 2)"), [2], "faixa invertida fica de fora");
  assert.deepEqual(criteriosDaEntrega("x"), []);
  assert.equal(tituloDaEntrega("Tela nova. (Área: x) (Lote: 1)"), "Tela nova");
  assert.equal(tituloDaEntrega("a".repeat(200)).length, 140);
  assert.equal(lerEntregas("## Entregas\n\n1. (Área: x)\n")[0].titulo, "Entrega 1");
});

test("o Dev anda pelas entregas: lerTickets lê Entregas e, em spec antigo, Tickets", () => {
  assert.equal(lerTickets(SPEC).length, 5);
  assert.deepEqual(lerTickets("## Tickets\n\n1. A\n2. B\n"), ["A", "B"]);
});

test("leitura: card sem Entregas não tem lista (o painel some)", () => {
  assert.equal(entregasDoCard({ spec: "# Spec\n\n## Tickets\n\n1. A\n", eventos: [ev({ de: 0, ate: 1, commit: "abc1234" })], card: { etapa: "dev", estado: "fazendo" } }), null);
  assert.equal(entregasDoCard({ spec: "" }), null);
  assert.equal(entregasDoCard(), null);
});

test("leitura: 0 de 5 com o Dev começando: o primeiro lote fazendo, o resto falta", () => {
  const r = entregasDoCard({ spec: SPEC, eventos: [], card: { etapa: "dev", estado: "fazendo", subcard: 0 }, juntos: 2 });
  assert.deepEqual([r.total, r.feitas], [5, 0]);
  assert.deepEqual(estados(r), ["fazendo", "fazendo", "falta", "falta", "falta"]);
  assert.ok(r.itens.every((e) => e.commit === null));
});

test("leitura: 2 de 5, a feita leva o commit e o lote seguinte está fazendo", () => {
  const eventos = [{ tipo: "checagem", dados: { ok: true } }, ev({ de: 0, ate: 2, commit: "e41c0a7f00" })];
  const r = entregasDoCard({ spec: SPEC, eventos, card: { etapa: "dev", estado: "na-fila", subcard: 2 }, juntos: 2 });
  assert.deepEqual([r.total, r.feitas], [5, 2]);
  assert.deepEqual(estados(r), ["feita", "feita", "fazendo", "falta", "falta"]);
  assert.deepEqual(r.itens.map((e) => e.commit), ["e41c0a7f00", "e41c0a7f00", null, null, null]);
});

test("leitura: card fora do Dev não tem fazendo; travado também não", () => {
  const r = entregasDoCard({ spec: SPEC, eventos: [ev({ de: 0, ate: 2, commit: "e41c0a7" })], card: { etapa: "dev", estado: "travou", subcard: 2 }, juntos: 2 });
  assert.deepEqual(estados(r), ["feita", "feita", "falta", "falta", "falta"]);
});

test("leitura: 5 de 5; a volta do QA que repassa o último lote não troca o commit", () => {
  const eventos = [ev({ de: 0, ate: 2, commit: "aaaaaaa" }), ev({ de: 2, ate: 3, commit: "bbbbbbb" }), ev({ de: 3, ate: 5, commit: "ccccccc" }), ev({ de: 3, ate: 5, commit: "ddddddd" })];
  const r = entregasDoCard({ spec: SPEC, eventos, card: { etapa: "qa", estado: "fazendo", subcard: 3 }, juntos: 2 });
  assert.deepEqual([r.total, r.feitas], [5, 5]);
  assert.deepEqual(r.itens.map((e) => e.commit), ["aaaaaaa", "aaaaaaa", "bbbbbbb", "ccccccc", "ccccccc"]);
});

test("leitura: evento quebrado ou commit que não é sha não vira estado inventado", () => {
  const eventos = [ev({ de: "0", ate: 1 }), ev({ de: 2, ate: 2 }), ev(null), { tipo: "outro", dados: { de: 0, ate: 5 } }, ev({ de: 4, ate: 5, commit: "<script>" })];
  const r = entregasDoCard({ spec: SPEC, eventos, card: { etapa: "pr", estado: "pr-pronta" } });
  assert.deepEqual(estados(r), ["falta", "falta", "falta", "falta", "feita"]);
  assert.equal(r.itens[4].commit, null);
});

// O card 9 da VPS: rápida, sem Plano, então sem "## Entregas".
const RAPIDA = `# Pensamento do DeepSeek ao vivo em "Ver passos"

Gravar o evento \`pensamento\` antes do \`fim\`.

## Critérios de aceite

1. A ordem dos eventos. Como verificar: x
2. Turno sem pensamento igual. Como verificar: y
`;
const rapida = (campos) => ({ nivel: "rapida", titulo: "O pensamento do DeepSeek não aparece ao vivo", etapa: "dev", estado: "fazendo", ...campos });

test("rápida sem a seção: uma entrega só, fazendo no Fazer, com o título do spec e todos os critérios", () => {
  const r = entregasDoCard({ spec: RAPIDA, eventos: [], card: rapida({ subcard: 3 }), juntos: 2 });
  assert.deepEqual(r, { total: 1, feitas: 0, itens: [{ numero: 1, titulo: 'Pensamento do DeepSeek ao vivo em "Ver passos"', criterios: [1, 2], estado: "fazendo", commit: null }] });
  assert.equal(entregasDoCard({ spec: RAPIDA, eventos: [], card: rapida({ etapa: "grill", estado: "grill" }) }).itens[0].estado, "falta");
  const semTitulo = entregasDoCard({ spec: "# Spec do card 9\n\n## Critérios de aceite\n\n1. A\n", card: rapida() });
  assert.equal(semTitulo.itens[0].titulo, "O pensamento do DeepSeek não aparece ao vivo", "sem título no spec, o do card");
});

test("rápida: feita só com o evento do Fazer, com o commit; a volta do Review não troca o commit", () => {
  const eventos = [{ tipo: "checagem", dados: { ok: true, cabeca: "aaaaaaa" } }, ev({ de: 0, ate: 1, commit: "aaaaaaa" }), ev({ de: 0, ate: 1, commit: "bbbbbbb" })];
  const r = entregasDoCard({ spec: RAPIDA, eventos, card: rapida({ etapa: "review", estado: "fazendo" }) });
  assert.deepEqual([r.total, r.feitas, r.itens[0].estado, r.itens[0].commit], [1, 1, "feita", "aaaaaaa"]);
  const devolvido = entregasDoCard({ spec: RAPIDA, eventos, card: rapida({ estado: "na-fila" }) });
  assert.equal(devolvido.itens[0].estado, "feita", "de volta ao Fazer, continua feita");
});

test("rápida sem o evento: checagem verde não basta; depois do Fazer (card de antes da gravação) não há lista", () => {
  const verde = [{ tipo: "checagem", dados: { ok: true, cabeca: "aaaaaaa" } }];
  assert.equal(entregasDoCard({ spec: RAPIDA, eventos: verde, card: rapida({ estado: "travou" }) }).itens[0].estado, "falta");
  for (const [etapa, estado] of [["review", "fazendo"], ["qa", "na-fila"], ["dev", "pr-pronta"], ["dev", "feito"], ["dev", "conferir"]]) {
    assert.equal(entregasDoCard({ spec: RAPIDA, eventos: verde, card: rapida({ etapa, estado }) }), null, `${etapa}/${estado}`);
  }
});

test("só a rápida ganha a entrega única: normal sem a seção segue sem lista; a que o servidor subiu de rápida ganha", () => {
  const eventos = [ev({ de: 0, ate: 1, commit: "aaaaaaa" })];
  assert.equal(entregasDoCard({ spec: RAPIDA, eventos, card: rapida({ nivel: "normal" }) }), null);
  assert.equal(entregasDoCard({ spec: RAPIDA, eventos, card: rapida({ nivel: null }) }), null, "card antigo, sem nível");
  const subiu = [{ tipo: "nivel", dados: { de: "rapida", para: "cuidadosa", por: "sensivel" } }, ...eventos];
  assert.equal(entregasDoCard({ spec: RAPIDA, eventos: subiu, card: rapida({ nivel: "cuidadosa" }) }).feitas, 1);
  assert.equal(entregasDoCard({ spec: "", eventos, card: rapida() }), null, "sem spec, sem lista");
  assert.equal(entregasDoCard({ spec: `${RAPIDA}\n## Tickets\n\n1. A\n`, eventos, card: rapida() }), null, "spec antigo de Tickets fica como era");
  const comSecao = entregasDoCard({ spec: SPEC, eventos: [], card: rapida({ subcard: 0 }) });
  assert.equal(comSecao.total, 5, "rápida com a seção usa a seção");
});
