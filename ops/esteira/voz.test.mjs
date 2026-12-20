import test from "node:test";
import assert from "node:assert/strict";
import { FASES, LI, LINHAS, avisoInterno, comecoDaRapida, linhaDaEtapa } from "./voz.mjs";
import { NADA_LIGADO, SEM_TESTES } from "./esteira.mjs";

test("linhas do servidor: singular, plural e sem prometer a volta quando o card travou", () => {
  assert.equal(LINHAS.testesFalharam(), "Um teste falhou. Voltei para arrumar.");
  assert.equal(LINHAS.testesFalharam(false), "Um teste falhou.");
  assert.equal(LINHAS.qaDevolveu(1), "O teste achou 1 problema. Voltei para arrumar.");
  assert.equal(LINHAS.qaDevolveu(2), "O teste achou 2 problemas. Voltei para arrumar.");
  assert.equal(LINHAS.reviewDevolveu(3, false), "A revisão achou 3 problemas.");
});

test("o começo da rápida usa o título sem a pontuação do fim", () => {
  assert.equal(comecoDaRapida("Troca o texto do botão."), "É uma tarefa rápida. Já vou fazer: Troca o texto do botão. Se não for isso, me fala.");
});

test("nenhum texto do servidor usa travessão nem passa de uma linha", () => {
  for (const x of [...Object.values(FASES), ...Object.values(LINHAS)]) {
    const texto = typeof x === "function" ? x(2, ["Azul"]) : x;
    assert.doesNotMatch(texto, /[—–\n]/, texto);
  }
});

test("linhas de quem leu: hora em BRT, com o dia quando não é hoje", () => {
  const agora = Date.parse("2026-12-13T15:00:00Z");
  assert.equal(LI.naFase(FASES.testes), "Li. Estou rodando os testes e já te respondo.");
  assert.equal(LI.noLimite(new Date("2026-12-13T17:10:00Z"), agora), "Li. Bati o limite de uso. Volto às 14:10 e já te respondo.");
  assert.equal(LI.noLimite(new Date("2026-12-14T13:00:00Z"), agora), "Li. Bati o limite de uso. Volto em 14/12 às 10:00 e já te respondo.");
});

// Os avisos do card: os internos (a esteira resolveu e seguiu) vão para dentro do bloco; os do dono (só ele resolve) ficam à vista.
test("avisos: internos pela marca ou pelo texto antigo; o resto pede o dono", () => {
  const internos = [
    "Os testes que falharam já falham na main; segui.",
    SEM_TESTES,
    NADA_LIGADO,
    "O brain estava ocupado; os arquivos do card entram no próximo commit.",
    "Não publiquei o design.html no brain: fora do formato.",
    "Não publiquei os arquivos do card no brain: push recusado",
    "Não consegui guardar o trabalho do Dev como WIP: erro",
    "A sessão da etapa dev não abriu no Claude Code; a etapa recomeçou do zero, sem o histórico.",
    "O QA mexeu no código; guardei num stash e segui com o código que passou na checagem.",
    "Já havia arquivos novos no worktree antes do QA; ficaram e entram no próximo commit do Dev: a.mjs.",
  ];
  for (const texto of internos) assert.equal(avisoInterno({ texto }), true, texto);
  const doDono = [
    "Falta a skill frontend-design na VPS; a etapa design roda sem ela.",
    "O gh da VPS não tem permissão para rodar o CI de novo; a falha voltou direto ao Dev.",
    "O gh da VPS não alcança gacherubini/app: o vigia não lê esta PR.",
    "O repo gacherubini/app casa com mais de um projeto (app, site); usei app.",
    "Um aviso novo que ninguém classificou.",
  ];
  for (const texto of doDono) assert.equal(avisoInterno({ texto }), false, texto);
  assert.equal(avisoInterno({ texto: "qualquer", interno: true }), true);
  assert.equal(avisoInterno({ texto: internos[0], interno: false }), false);
});

test("andamento: as linhas de etapa entram no bloco; PR, deploy e o Li. ficam na conversa", () => {
  for (const c of ["qa", "review", "conflito", "testes", "testes-falharam", "testes-passaram", "nivel", "qa-devolveu", "review-devolveu"]) assert.equal(linhaDaEtapa(c), true, c);
  for (const c of ["pr", "main", "no-ar", "subindo", "segurando:abc", "li-12", "li-parado-3", "desisti", undefined]) assert.equal(linhaDaEtapa(c), false, String(c));
});
