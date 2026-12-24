// "Qual deles?": um "sim"/"não" solto no chat decide sozinho quando há um só pedido aberto; com dois ou mais
// (de fontes diferentes: pedido de ação, proposta de skill, depois o review da rotina por evento) o bot pergunta
// qual, numa lista numerada, e a resposta "1"/"2" escolhe. A escolha vale 10 minutos.
//
// Interface (contrato compartilhado com a rotina por evento; não mude nomes):
//   Candidato = { id: string, origem: string, rotulo: string, criado: number }
//   Fonte     = { origem: string,
//                 candidatos(): Promise<Candidato[]>,   // pedidos abertos desta fonte, todos com a mesma `origem`
//                 executar(c, decisao: "aceitar"|"recusar", { porEscolha: boolean }): Promise<{ resposta?: string } | undefined> }
//   criarEscolhas({ agora }) -> { guardar(chave, { decisao, candidatos }), ver(chave), tirar(chave), notar(chave, texto), nota(chave) }
//   escolhas()               -> a instância única do processo (globalThis[Symbol.for("brain.escolhas-do-sim")])
//   perguntaDeQual(candidatos, decisao) -> texto da pergunta
//   lerEscolha(texto, guardada)         -> Candidato | null
//   responderNoCanal({ texto, decisao, chave, fontes, escolhas })
//       -> null (a mensagem não é deste módulo) | {} (decidiu; o modelo segue) | { resposta } (responder isso, sem o modelo)
//
// As fontes filtram por pessoa (só devolvem pedidos de quem está falando) e reconferem o pedido ao decidir
// (`executar` não confia no que foi guardado: o pedido pode ter mudado ou sido decidido por outro caminho).
// `chave` é a conversa. `decisao` é o que a mensagem diz ("aceitar"/"recusar") ou null se não é sim/não.
// Falha fechada: se uma fonte falha ao listar, o erro sobe e nada é decidido (listar só as outras poderia
// fazer um "sim" valer para um pedido quando há dois).

// O texto sai no idioma de quem está falando (tratarMensagem, sim-no-canal.mjs). `rotulo` fica em português e é traduzido só aqui.
import { tx, txFrase } from "../comum/texto.mjs";

export const VALIDADE_ESCOLHA_MS = 10 * 60 * 1000;

export function criarEscolhas({ agora = Date.now } = {}) {
  const guardadas = new Map();
  const notas = new Map();
  const viva = (mapa, chave) => {
    const g = mapa.get(chave);
    if (!g) return null;
    if (g.ate < agora()) { mapa.delete(chave); return null; }
    return g;
  };
  return {
    guardar(chave, { decisao, candidatos }) {
      guardadas.set(chave, { decisao, candidatos, ate: agora() + VALIDADE_ESCOLHA_MS });
    },
    ver(chave) { return viva(guardadas, chave); },
    tirar(chave) { guardadas.delete(chave); },
    notar(chave, texto) { notas.set(chave, { texto, ate: agora() + VALIDADE_ESCOLHA_MS }); },
    // Lê e apaga.
    nota(chave) {
      const n = viva(notas, chave);
      notas.delete(chave);
      return n ? n.texto : null;
    },
  };
}

// O OpenClaw chama register() mais de uma vez no mesmo processo (mesmo motivo de troca.mjs): uma instância por processo.
const CHAVE_GLOBAL = Symbol.for("brain.escolhas-do-sim");
export const escolhas = () => (globalThis[CHAVE_GLOBAL] ??= criarEscolhas());

// O rótulo vem de texto montado pelo modelo ou de título de PR: vira uma linha só, sem controle/bidi, para não forjar a lista.
export const limpo = (r) => String(r ?? "").replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120);

export function perguntaDeQual(candidatos, decisao) {
  const lista = candidatos.map((c, i) => `${i + 1}. ${limpo(txFrase(c.rotulo))}`).join("\n");
  const como = tx(candidatos.length === 2 ? "Responda 1 ou 2." : "Responda com o número.");
  return `${tx`Tem ${candidatos.length} pedidos esperando:`}\n${lista}\n${tx(decisao === "recusar" ? "Recusar qual?" : "Qual?")} ${como}`;
}

// Só um número inteiro dentro da lista; qualquer outro texto não escolhe nada.
export function lerEscolha(texto, guardada) {
  if (!guardada) return null;
  const t = String(texto ?? "").trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= guardada.candidatos.length ? guardada.candidatos[n - 1] : null;
}

export async function responderNoCanal({ texto, decisao, chave, fontes, escolhas: esc }) {
  const fonteDe = (origem) => fontes.find((f) => f.origem === origem);
  // (1) Escolha guardada: a resposta a ela tem prioridade e a escolha se gasta de qualquer jeito.
  const guardada = esc.ver(chave);
  if (guardada) {
    esc.tirar(chave);
    const c = lerEscolha(texto, guardada);
    if (c) {
      const f = fonteDe(c.origem);
      // Fonte que sumiu (módulo desligado no meio): o número não decide nada às cegas nem vai para a colheita.
      if (!f) return { resposta: tx("Esse pedido não está mais esperando.") };
      return (await f.executar(c, guardada.decisao, { porEscolha: true })) ?? {};
    }
    // Um "não" depois de "Qual?" desiste: nada é feito e a pergunta não se repete.
    if (decisao === "recusar") return { resposta: tx("Certo, não fiz nada.") };
  }
  // (2) Não é sim/não.
  if (!decisao) return null;
  // (3) Todos os pedidos abertos, do mais antigo ao mais novo (empate: por id; `criado` inválido vale 0).
  const todos = [];
  for (const f of fontes) todos.push(...(await f.candidatos()));
  const t = (c) => (Number.isFinite(c.criado) ? c.criado : 0);
  todos.sort((a, b) => t(a) - t(b) || String(a.id).localeCompare(String(b.id)));
  // (4)
  if (todos.length === 0) return null;
  if (todos.length === 1) {
    const f = fonteDe(todos[0].origem);
    if (!f) return null;
    return (await f.executar(todos[0], decisao, { porEscolha: false })) ?? {};
  }
  esc.guardar(chave, { decisao, candidatos: todos });
  return { resposta: perguntaDeQual(todos, decisao) };
}
