import test from "node:test";
import assert from "node:assert/strict";
import { NOTA_DO_CARTAO, semAprovacaoNaFala } from "./fala.mjs";

test("fala: a lista numerada perde a opção de aprovar, recontada, e a nota aponta o cartão", () => {
  const { texto, tirou } = semAprovacaoNaFala("O painel ainda não registrou a aprovação. Aprova agora?\n\n1. **Aprovo** o nicho Clínica de estética feminina\n2. Quero ajustar algo antes\n3. Mudar cidades");
  assert.equal(tirou, true);
  assert.equal(texto, `O painel ainda não registrou a aprovação. Aprova agora?\n\n1. Quero ajustar algo antes\n2. Mudar cidades\n\n${NOTA_DO_CARTAO}`);
});

test("fala: bloco de opções sem as de aprovar; sobrando uma só, fica a pergunta e o bloco sai", () => {
  const bloco = (o) => `Pronto.\n\n\`\`\`opcoes\n${JSON.stringify({ pergunta: "Como seguimos?", opcoes: o })}\n\`\`\``;
  const a = semAprovacaoNaFala(bloco(["Aprovo assim", "Mudar cidades", "Aprovo sem ver a prévia", "Trocar o molde"]));
  assert.equal(a.texto, `Pronto.\n\n\`\`\`opcoes\n${JSON.stringify({ pergunta: "Como seguimos?", opcoes: ["Mudar cidades", "Trocar o molde"] })}\n\`\`\`\n\n${NOTA_DO_CARTAO}`);
  const b = semAprovacaoNaFala(bloco(["Aprovar", "Mudar cidades"]));
  assert.equal(b.texto, `Pronto.\n\nComo seguimos?\n\n${NOTA_DO_CARTAO}`);
});

test("fala: a opção de aprovar sai também quando vem como objeto ou com quebra de linha, que o painel lê", () => {
  const { texto, tirou } = semAprovacaoNaFala(`\`\`\`opcoes\n${JSON.stringify({ pergunta: "Como seguimos?", opcoes: [{ label: "Aprovo assim" }, "\n Aprovar", "Mudar cidades", "Trocar, talvez"], varias: true })}\n\`\`\``);
  assert.equal(tirou, true);
  assert.equal(texto, `\`\`\`opcoes\n${JSON.stringify({ pergunta: "Como seguimos?", opcoes: ["Mudar cidades", "Trocar, talvez"], varias: true })}\n\`\`\`\n\n${NOTA_DO_CARTAO}`);
});

test("fala: sem opção de aprovar, nada muda (nem a palavra 'aprovar' na prosa nem listas de passos)", () => {
  for (const t of ["Decida no cartão abaixo: Aprovar, Recusar ou Ajustar.", "Passos:\n1. Aprovar o nicho no cartão\n2. Buscar", "```opcoes\n{\"pergunta\":\"Cidade?\",\"opcoes\":[\"Canoas\",\"Esteio\"]}\n```", ""]) {
    const r = semAprovacaoNaFala(t);
    assert.equal(r.tirou, false, t);
    assert.equal(r.texto, t);
  }
});
