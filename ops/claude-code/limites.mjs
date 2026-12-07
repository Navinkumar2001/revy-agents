// Uso corrente das janelas de 5 horas e 7 dias de cada conta do Claude Code, para o seletor do painel.
// Fica em estado/claude-code/limites.json (fora do git): o painel grava ao fim de cada resposta e ao pedir atualização.
import { join } from "node:path";
import { gravarAtomico, lerJson } from "../comum/util.mjs";

const arquivo = (raiz) => join(raiz, "estado", "claude-code", "limites.json");

// Arquivo ausente ou torto vale vazio: a tela mostra "sem dado" em vez de quebrar.
export function lerLimites(raiz) {
  const bruto = lerJson(arquivo(raiz));
  return bruto && typeof bruto === "object" && !Array.isArray(bruto) ? bruto : {};
}

// Grava só a conta pedida; as outras continuam como estavam.
export function gravarLimites(raiz, conta, janelas, agora = Date.now()) {
  const registro = { ...lerLimites(raiz), [conta]: { janelas, lidoEm: agora } };
  gravarAtomico(arquivo(raiz), JSON.stringify(registro, null, 2) + "\n");
  return registro;
}

// Conta renomeada leva o uso junto; removida (`para` null) apaga o dela. Sem arquivo, nada a fazer.
export function moverLimites(raiz, de, para) {
  const registro = lerLimites(raiz);
  if (!Object.hasOwn(registro, de)) return registro;
  const { [de]: uso, ...resto } = registro;
  const novo = para ? { ...resto, [para]: uso } : resto;
  gravarAtomico(arquivo(raiz), JSON.stringify(novo, null, 2) + "\n");
  return novo;
}
