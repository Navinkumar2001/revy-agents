// O que o servidor diz na conversa do card: as linhas de andamento (evento `andamento`) e a fase dele no cartão ao vivo.
// Só textos e funções puras; quem grava é o `dizer` do criarEsteira (esteira.mjs).

// A fase do servidor entre um processo e outro. O texto vai no cartão ao vivo e, minúsculo, na resposta a quem escreve no meio.
export const FASES = Object.freeze({
  commit: "Guardando o que mudou",
  testes: "Rodando os testes",
  pr: "Abrindo a PR",
  main: "Mandando para a main",
});

const problemas = (n) => (n === 1 ? "1 problema" : `${n} problemas`);
// `volta`: o card volta ao Dev; travado pelo freio, a linha não promete o que não vai acontecer.
const eVoltei = (texto, volta) => (volta ? `${texto} Voltei para arrumar.` : texto);

export const LINHAS = Object.freeze({
  testes: "Rodando os testes do que mudou.",
  testesPassaram: "Testes passaram.",
  testesFalharam: (volta = true) => eVoltei("Um teste falhou.", volta),
  qa: "Testando como um usuário.",
  review: "Revisando o código.",
  qaDevolveu: (n, volta = true) => eVoltei(`O teste achou ${problemas(n)}.`, volta),
  reviewDevolveu: (n, volta = true) => eVoltei(`A revisão achou ${problemas(n)}.`, volta),
  prPronta: "Pronto para você ver.",
  conflito: "A main mudou no mesmo lugar. Estou juntando os dois lados.",
});
