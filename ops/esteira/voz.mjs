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
  semResposta: (minutos, opcoes) => `Não tive resposta em ${minutos} minutos. Segui com: ${opcoes.join(", ")}.`,
  conflito: "A main mudou no mesmo lugar. Estou juntando os dois lados.",
  sensivel: (assunto) => `Isto mexe em ${assunto}. Vou conferir com mais cuidado.`,
  semLista: "Não consegui ver tudo o que mudou. Vou conferir com mais cuidado.",
});

// A fala que fica no lugar da aprovação do plano, na tarefa rápida. O título é o que o dono escreveu: sem a pontuação do fim.
export const comecoDaRapida = (titulo) => `É uma tarefa rápida. Já vou fazer: ${String(titulo ?? "").trim().replace(/[.!?,;:…]+$/, "")}. Se não for isso, me fala.`;

const BRT = "America/Sao_Paulo";
export const hora = (quando) => new Intl.DateTimeFormat("pt-BR", { timeZone: BRT, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(quando));
export const dia = (quando) => new Intl.DateTimeFormat("pt-BR", { timeZone: BRT, day: "2-digit", month: "2-digit" }).format(new Date(quando));
// "14:10" se é hoje; senão "14/12 às 14:10". `aHora`: com a preposição, "às 14:10" ou "em 14/12 às 14:10".
export const horaOuDia = (quando, agora) => (dia(quando) === dia(agora) ? hora(quando) : `${dia(quando)} às ${hora(quando)}`);
export const aHora = (quando, agora) => `${dia(quando) === dia(agora) ? "às" : "em"} ${horaOuDia(quando, agora)}`;

// A linha que responde na hora a uma mensagem que nenhum processo pode ler agora: diz que foi lida e o que falta.
export const LI = Object.freeze({
  naFase: (fase) => `Li. Estou ${fase[0].toLowerCase()}${fase.slice(1)} e já te respondo.`,
  atrasDe: (titulo) => `Li. Começo assim que ${titulo} terminar.`,
  noLimite: (quando, agora) => `Li. Bati o limite de uso. Volto ${aHora(quando, agora)} e já te respondo.`,
  jaComeco: "Li. Já vou começar.",
  jaRespondo: "Li. Já te respondo.",
  pergunta: "Li. Responda a pergunta acima e já te respondo.",
  travou: "Li. Eu parei aqui: toque em Retomar e eu te respondo.",
  decidir: "Li. Decida os pontos da revisão e eu te respondo.",
  plano: "Li. Aprove o plano ou peça uma mudança e eu te respondo.",
  desisti: "Não consegui responder a sua mensagem. Escreva de novo, por favor.",
});
