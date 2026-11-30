// Sinais de aprendizado (spec do banco, seção 8): o que o uso mostra sem pedir nada à pessoa.
// Recusa de "sim", recusa na fila (com motivo), registrar_falha, turno cortado, pergunta reformulada
// logo depois e a própria reflexão noturna. Quem lê: a reflexão noturna e a colheita semanal.
//
// Gravar é melhor esforço: banco fora ou não configurado não pode atrapalhar quem gerou o sinal.
import { resolve } from "node:path";
import { bancoPreguicoso, urlDoBanco } from "../comum/banco.mjs";

export const TIPOS = ["recusa_sim", "recusa_fila", "falha", "cortado", "reformulada", "reflexao"];
// Pergunta reformulada: parecida com a anterior da mesma pessoa, em até 5 min.
export const JANELA_REFORMULADA_MS = 5 * 60 * 1000;
export const LIMIAR_PARECIDA = 0.5;

export function sinaisNoBanco(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  return {
    async registrar({ pessoa, tipo, conversa = null, detalhe = {} }) {
      if (!TIPOS.includes(tipo) || typeof pessoa !== "string") return;
      await q("insert into sinais (pessoa, tipo, conversa, detalhe) values ($1, $2, $3, $4)", [pessoa, tipo, conversa, JSON.stringify(detalhe)]);
    },
    async desde(ms, ate = Date.now()) {
      const { rows } = await q("select pessoa, tipo, conversa, detalhe, criada from sinais where criada >= $1 and criada < $2 order by criada", [new Date(ms), new Date(ate)]);
      return rows.map((r) => ({ ...r, criada: r.criada.toISOString() }));
    },
  };
}

// Um registro por raiz, aberto no primeiro sinal. Sem BRAIN_DB_URL não grava (testes, máquina sem banco).
const porRaiz = new Map();
export function sinaisDe(raiz) {
  const chave = resolve(raiz);
  if (!porRaiz.has(chave)) porRaiz.set(chave, urlDoBanco({ raiz }) ? sinaisNoBanco(bancoPreguicoso({ raiz })) : null);
  return porRaiz.get(chave);
}
export function usarSinais(raiz, sinais) { porRaiz.set(resolve(raiz), sinais); }

export async function registrarSinal(raiz, sinal) {
  try { await sinaisDe(raiz)?.registrar(sinal); return true; } catch { return false; }
}

// Semelhança por trigramas (o pg_trgm, feito aqui para não depender da extensão em cada schema de teste).
function trigramas(texto) {
  const t = ` ${String(texto).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
  const s = new Set();
  for (let i = 0; i < t.length - 2; i++) s.add(t.slice(i, i + 3));
  return s;
}
export function semelhanca(a, b) {
  const x = trigramas(a), y = trigramas(b);
  if (!x.size || !y.size) return 0;
  let comuns = 0;
  for (const g of x) if (y.has(g)) comuns++;
  return comuns / (x.size + y.size - comuns);
}

// A nova pergunta é a anterior (`{ texto, quando }`) refeita? Mesma regra no painel e no Telegram.
export function refeita(antes, texto, agora) {
  if (!antes || agora < antes.quando || agora - antes.quando > JANELA_REFORMULADA_MS || !texto.trim()) return null;
  const s = semelhanca(antes.texto, texto);
  return s >= LIMIAR_PARECIDA ? { anterior: antes.texto.slice(0, 300), semelhanca: Math.round(s * 100) / 100 } : null;
}

// Lembra a última pergunta de cada pessoa neste processo. `ver` diz se a nova é a mesma pergunta refeita.
export function detectorDeReformulacao() {
  const ultima = new Map();
  return (pessoa, texto, agora = Date.now()) => {
    const antes = ultima.get(pessoa);
    ultima.set(pessoa, { texto, quando: agora });
    return refeita(antes, texto, agora);
  };
}
