// O que o servidor diz na conversa do card: as linhas de andamento (evento `andamento`) e a fase dele no cartão ao vivo.
// Só textos e funções puras; quem grava é o `dizer` do criarEsteira (esteira.mjs).
import { fuso } from "../comum/fuso.mjs";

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
  seguranca: "Procurando falhas de segurança.",
  qaDevolveu: (n, volta = true) => eVoltei(`O teste achou ${problemas(n)}.`, volta),
  reviewDevolveu: (n, volta = true) => eVoltei(`A revisão achou ${problemas(n)}.`, volta),
  segurancaDevolveu: (n, volta = true) => eVoltei(`A conferência de segurança achou ${problemas(n)}.`, volta),
  prPronta: "Pronto para você ver.",
  semPR: (pasta) => `Pronto. Não mudou nada no repo, então não abri PR: a entrega está na pasta do card (${pasta}).`,
  semResposta: (minutos, opcoes) => `Não tive resposta em ${minutos} minutos. Segui com: ${opcoes.join(", ")}.`,
  unicoRepo: (slug) => `Repo: ${slug}, o único que achei. Se o pedido é de outro, cancele este card e diga qual.`,
  conflito: "A main mudou no mesmo lugar. Estou juntando os dois lados.",
  sensivel: (assunto) => `Isto mexe em ${assunto}. Vou conferir com mais cuidado.`,
  semLista: "Não consegui ver tudo o que mudou. Vou conferir com mais cuidado.",
});

// Os avisos do card (evento `aviso`) são de dois tipos, e a conversa os mostra em lugares diferentes:
// - interno: a esteira já resolveu sozinha e seguiu ("já falham na main; segui", "nenhum teste cobre", "guardei num stash").
//   Vira uma linha discreta dentro do bloco de trabalho, uma vez só.
// - do dono: só ele resolve (skill faltando na VPS, permissão do gh, repo ambíguo, conta). Fica visível fora do bloco.
// Quem grava marca `interno: true`; os eventos de antes da marca (19 dez 2026) se reconhecem pelo texto. O que não casa com
// nada é do dono: aviso novo sem marca aparece, em vez de sumir dentro do bloco.
const AVISOS_INTERNOS = Object.freeze([
  /^O brain estava ocupado; os arquivos do card entram no próximo commit\.$/,
  /^Não publiquei (o .+ no brain|os arquivos do card no brain): /,
  /^Não consegui guardar o trabalho do Dev como WIP: /,
  /^A sessão da etapa .+ não abriu no Claude Code; a etapa recomeçou do zero/,
  /^Os testes que falharam já falham na main; segui\.$/,
  /^O repo não tem testes \(nem script test no package\.json, nem alvo test no Makefile, nem test_\*\.sh, nem pytest\): a checagem não rodou nada\.$/,
  /^Não achei testes automáticos neste repo: a checagem não rodou nada\.$/,
  /^Nenhum teste cobre o que esta volta mudou: a checagem não rodou nada\./,
  /; guardei num stash e segui com o código que passou na checagem\.$/,
  /^Já havia arquivos novos no worktree antes do /,
]);
export const avisoInterno = (dados) => dados?.interno === true || (dados?.interno !== false && typeof dados?.texto === "string" && AVISOS_INTERNOS.some((r) => r.test(dados.texto)));

// As linhas de andamento (evento `andamento`, pela `chave`) que contam o trabalho de uma etapa: vão para dentro do bloco de
// trabalho. As outras (a PR pronta com o link, o "Li." que responde ao dono, o deploy e o "Está no ar") ficam na conversa.
export const linhaDaEtapa = (chave) => typeof chave === "string" && (["qa", "review", "seguranca", "conflito", "testes", "testes-falharam", "testes-passaram", "nivel"].includes(chave) || chave.endsWith("-devolveu"));

// A fala que fica no lugar da aprovação do plano, na tarefa rápida. O título é o que o dono escreveu: sem a pontuação do fim.
export const comecoDaRapida = (titulo) => `É uma tarefa rápida. Já vou fazer: ${String(titulo ?? "").trim().replace(/[.!?,;:…]+$/, "")}. Se não for isso, me fala.`;

export const hora = (quando) => new Intl.DateTimeFormat("pt-BR", { timeZone: fuso(), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(quando));
export const dia = (quando) => new Intl.DateTimeFormat("pt-BR", { timeZone: fuso(), day: "2-digit", month: "2-digit" }).format(new Date(quando));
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
  travouComMotivo: (motivo) => `Não consegui analisar agora, mas o card parou por isto: ${motivo ?? "sem motivo gravado"}. Escreva "pode continuar" ou toque em Retomar para tentar de novo.`,
  travou: "Li. Eu parei aqui: toque em Retomar e eu te respondo.",
  decidir: "Li. Decida os pontos da revisão e eu te respondo.",
  plano: "Li. Aprove o plano ou peça uma mudança e eu te respondo.",
  desisti: "Não consegui responder a sua mensagem. Escreva de novo, por favor.",
});
