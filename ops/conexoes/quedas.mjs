// Última falha de cada integração, para o agente e o diagnóstico saberem que ela caiu.
// Queda é a chamada que rejeita (rede, HTTP, pedido recusado). Resposta com isError é da ferramenta e não conta.
// Estado: estado/quedas/<nome>.json = { nome, apps, desde, ultima }. Sem arquivo, está no ar.
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pastaQuedas } from "../comum/caminhos.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { registrarErro } from "../comum/erros.mjs";

export const VALIDADE_QUEDA_MS = 15 * 60_000;
const arquivoDe = (raiz, nome) => join(pastaQuedas(raiz), `${nome}.json`);

// Mesmos argumentos e retorno de `chamar`; só observa. Falha ao gravar o estado não muda o resultado.
export function comQueda(chamar, { raiz, nome, apps = [], agora = Date.now }) {
  return async (...args) => {
    let r;
    try { r = await chamar(...args); }
    catch (e) {
      try {
        const antes = lerJson(arquivoDe(raiz, nome));
        const t = agora();
        const sequencia = Number.isFinite(antes?.desde) && t - (antes.ultima ?? 0) <= VALIDADE_QUEDA_MS;
        gravarAtomico(arquivoDe(raiz, nome), JSON.stringify({ nome, apps, desde: sequencia ? antes.desde : t, ultima: t }));
        if (!sequencia) registrarErro(raiz, { origem: "mcps", tipo: "integracao-fora", frase: `${nome} não respondeu`, agora: t, unico: true });
      } catch { /* estado é só aviso */ }
      throw e;
    }
    try { rmSync(arquivoDe(raiz, nome), { force: true }); } catch { /* idem */ }
    return r;
  };
}

export function integracoesFora(raiz, { agora = Date.now() } = {}) {
  let nomes;
  try { nomes = readdirSync(pastaQuedas(raiz)).filter((n) => n.endsWith(".json")).sort(); } catch { return []; }
  const fora = [];
  for (const n of nomes) {
    const q = lerJson(join(pastaQuedas(raiz), n));
    if (!q || typeof q.nome !== "string" || !Number.isFinite(q.desde) || !Number.isFinite(q.ultima)) continue;
    if (agora - q.ultima > VALIDADE_QUEDA_MS) continue;
    fora.push({ nome: q.nome, apps: Array.isArray(q.apps) ? q.apps.filter((a) => typeof a === "string") : [], desde: q.desde });
  }
  return fora;
}
