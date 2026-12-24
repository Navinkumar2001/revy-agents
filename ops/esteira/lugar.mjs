// Quantos cards andam ao mesmo tempo em segundo plano e quais não podem andar juntos. Funções puras; quem mede é recursos.mjs e quem
// decide é o despacharFila (esteira.mjs).
import { tx } from "../../site/publico/idioma.mjs";
import { GB } from "./recursos.mjs";

// O que um card em segundo plano pede no pior momento: o `claude`, os testes do repo e o navegador do QA.
const POR_CARD = 3 * GB, LIVRE_PARA_O_RESTO = 2 * GB;
// O tamanho do computador que cada card a mais exige, depois do que fica para o sistema, o painel e o banco.
const DA_MAQUINA_POR_CARD = 5 * GB, DA_MAQUINA_PARA_O_RESTO = 4 * GB, NUCLEOS_POR_CARD = 2;
// Acima disto o computador já está ocupado com outra coisa (0 a 1).
const CPU_OCUPADA = 0.7;
// Um card que acabou de partir ainda não usa a memória que vai usar: outro só parte depois disto.
export const ENTRE_PARTIDAS = 45_000;

// O máximo de cards em segundo plano neste computador: 1 com 8 GB, 2 com 16 GB, e o `teto` (freios.processos) num de 32 GB.
// Sem medida, 1, como sempre foi.
export function tetoDeCards(r, teto) {
  if (!Number.isFinite(r?.total) || !Number.isFinite(r?.nucleos)) return 1;
  const cabem = Math.min(Math.floor((r.total - DA_MAQUINA_PARA_O_RESTO) / DA_MAQUINA_POR_CARD), Math.floor(r.nucleos / NUCLEOS_POR_CARD), teto);
  return Math.max(1, cabem);
}
// Agora há folga para mais um, além dos que já andam? Sem medida, não.
export const cabeOutroCard = (r) => Number.isFinite(r?.livre) && r.livre - LIVRE_PARA_O_RESTO >= POR_CARD && Number.isFinite(r.cpu) && r.cpu <= CPU_OCUPADA;

// Os arquivos que um plano cita: caminho com pasta e extensão, em qualquer lugar do texto, ou nome solto entre crases (package.json).
const COM_PASTA = /(?:[\w@.()[\]-]+\/)+[\w@.()[\]-]*\.[A-Za-z]\w{0,9}\b/g;
const SOLTO = /`([\w@-][\w@.-]*\.[A-Za-z]\w{0,9})`/g;
export function arquivosDoPlano(spec) {
  const t = String(spec ?? "").replace(/\\/g, "/").replace(/\b[a-z][a-z+.-]*:\/\/\S+/gi, " ");
  return [...new Set([...(t.match(COM_PASTA) ?? []).map((a) => a.replace(/^[([]+/, "").replace(/^\.\//, "")), ...[...t.matchAll(SOLTO)].map((m) => m[1])])];
}
// O primeiro arquivo que os dois tocam, ou null. O plano pode citar só o fim do caminho (`esteira/config.mjs`); nome solto só casa igual.
export function arquivoEmComum(a, b) {
  const mesmo = (x, y) => x === y || (x.includes("/") && y.includes("/") && (x.endsWith(`/${y}`) || y.endsWith(`/${x}`)));
  return a.find((x) => b.some((y) => mesmo(x, y))) ?? null;
}

// O motivo que o card mostra enquanto espera o outro. Quem o lê é o cardDaEspera, que devolve o número do outro.
export const motivoDaEspera = (numero) => `Esperando o card ${numero} terminar: os dois mexem nos mesmos arquivos.`;
export const cardDaEspera = (motivo) => Number(/^Esperando o card (\d+) terminar: /.exec(motivo ?? "")?.[1]) || null;
// Por que a fila segura um card sem ser por causa dos arquivos de outro. Fica no motivo do card, e a tela o mostra.
export const ESPERA = Object.freeze({
  partida: tx("Já vai começar: outra tarefa acabou de sair, e elas começam uma de cada vez."),
  lugar: tx("Esperando outra tarefa terminar: este computador já está com o máximo ao mesmo tempo."),
  folga: tx("Esperando folga: o computador está com pouca memória livre ou muito ocupado."),
});
export const ehEspera = (motivo) => cardDaEspera(motivo) !== null || Object.values(ESPERA).includes(motivo);
