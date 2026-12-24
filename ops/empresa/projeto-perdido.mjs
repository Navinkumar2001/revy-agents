// O que o agente já leu não some quando ele perde um projeto. Aqui fica quando cada agente perdeu acesso pela última vez: conversa
// que ele começou antes disso não continua com ele, e as do Telegram e do WhatsApp recomeçam (ops/canal/sessoes.mjs).
// A conta sai da comparação entre a lista vista por último e a de agora, então mudança feita à mão no arquivo também conta.
import { join } from "node:path";
import { ehObjeto, erro, gravarAtomico, lerJson } from "../comum/util.mjs";
import { REVY, lerAgentes } from "../agente/agentes.mjs";
import { agenteVe, lerAcesso, projetosDoAgente } from "./projetos-do-agente.mjs";

const arquivo = (raiz) => join(raiz, "estado", "projetos-perdidos.json");
const TODOS = "*", MAX_CORTADAS = 200;
export const NAO_CONTINUA = "Os projetos deste agente mudaram, e esta conversa não continua com ele. Ela fica guardada aqui; abra uma nova para seguir.";
export const SEM_RESUMO = "Este agente não vê todos os projetos, então não recebe o resumo de outra conversa. Escreva aqui o que ele precisa saber.";

// { <agente>: { via: [slugs vistos por último], perdidos: { <slug> | "*": quando }, cortadas: [conversas] } }, só de quem tem lista.
// Projeto que volta sai dos perdidos.
function comparar(antes, lista, agora) {
  const via = Array.isArray(antes?.via) ? antes.via : null, perdidos = ehObjeto(antes?.perdidos) ? { ...antes.perdidos } : {};
  for (const s of via ?? [TODOS]) if (!lista.includes(s)) perdidos[s] = agora;
  for (const s of lista) delete perdidos[s];
  return { via: [...lista].sort(), perdidos, cortadas: Array.isArray(antes?.cortadas) ? antes.cortadas : [] };
}

function atualizar(raiz, agora, mudar = () => {}) {
  const acesso = lerAcesso(raiz), lido = lerJson(arquivo(raiz), {}), antes = ehObjeto(lido) ? lido : {}, depois = {};
  for (const id of Object.keys(lerAgentes(raiz))) {
    const lista = Object.hasOwn(acesso, id) ? projetosDoAgente(raiz, id) : null;
    if (lista !== null) depois[id] = comparar(antes[id], lista, agora);
  }
  mudar(depois);
  if (JSON.stringify(antes) !== JSON.stringify(depois)) gravarAtomico(arquivo(raiz), JSON.stringify(depois));
  return depois;
}
const ultima = (d) => Math.max(0, ...Object.values(d?.perdidos ?? {}).filter(Number.isFinite));

/** Anota o que mudou desde a última olhada e devolve { <agente>: quando perdeu } de quem perdeu algo. Regra ilegível lança. */
export function anotarPerdas(raiz, agora = Date.now()) {
  return Object.fromEntries(Object.entries(atualizar(raiz, agora)).map(([id, d]) => [id, ultima(d)]).filter(([, q]) => q > 0));
}

/** A conversa que o agente começou em `desde` (ms) pode seguir com ele? Sem saber desde quando, ou com a regra ilegível, não. */
export function conversaContinua(raiz, agente, { conversa = null, projeto = null, desde, agora = Date.now() } = {}) {
  const quem = agente || REVY;
  if (projetosDoAgente(raiz, quem) === null) return true;
  if (projeto && !agenteVe(raiz, quem, `Projects/${projeto}`)) return false;
  let d;
  try { d = atualizar(raiz, agora)[quem]; } catch { return false; }
  if (!d || d.cortadas.includes(conversa)) return false;
  return !ultima(d) || (Number.isFinite(desde) && desde > ultima(d));
}
export function exigirConversa(raiz, agente, dela) {
  if (!conversaContinua(raiz, agente, dela)) throw Object.assign(erro(409, NAO_CONTINUA), { codigo: "conversa-encerrada" });
}

/** Para a busca: { perdeu, cortadas }. Conversa do agente começada até `perdeu` (ms) pode ter o que ele não vê mais. */
export function antesDaPerda(raiz, agente, agora = Date.now()) {
  const d = atualizar(raiz, agora)[agente];
  return { perdeu: ultima(d), cortadas: d?.cortadas ?? [] };
}

/** Depois do turno: se o agente perdeu um projeto com ele no ar, a conversa pode ter o que ele leu antes e não continua. */
export function turnoTerminou(raiz, agente, conversa, comecou, agora = Date.now()) {
  const quem = agente || REVY;
  try {
    if (typeof conversa !== "string" || projetosDoAgente(raiz, quem) === null) return;
    atualizar(raiz, agora, (depois) => {
      const d = depois[quem];
      if (d && ultima(d) >= comecou && !d.cortadas.includes(conversa)) d.cortadas = [...d.cortadas, conversa].slice(-MAX_CORTADAS);
    });
  } catch { /* regra ilegível: a próxima mensagem já fecha */ }
}

/** Resumo de outra conversa chega pronto da tela, sem dizer de onde veio: quem tem lista não recebe. */
export function exigirSemResumo(raiz, agente, resumo) {
  if (resumo && projetosDoAgente(raiz, agente || REVY) !== null) throw erro(409, SEM_RESUMO);
}
