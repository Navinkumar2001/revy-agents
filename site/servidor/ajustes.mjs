// A tela Ajustes (/ajustes): o que só ela precisa e nenhuma rota já dava, os agentes com o "Me avisar" de cada um. O
// resto das abas lê as rotas que já existiam (perfil, estado, agentes, skills), com as mesmas recusas de sempre.
// Aviso no aparelho e "Me avisar" são do dono (dono() nas rotas): de outra pessoa a lista vai vazia.
import { lerAgentes, PERSONAGENS, REVY } from '../../ops/agente/agentes.mjs';
import { definirQuemUsa, lerQuemUsa } from '../../ops/skills/quem-usa.mjs';
import { erro } from '../../ops/comum/util.mjs';
import { lerSilencio } from '../../ops/operacao/silencio.mjs';
import { definirTetoDoAgente, lerTetos, tetoDoAgente, usoDoDia, validarTetos } from '../../ops/operacao/consumo.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';

// Sem lista de nomes: todo agente do registro, a Revy primeiro.
export function agentesDoRegistro(raiz) {
  return Object.entries(lerAgentes(raiz))
    .map(([id, a]) => ({ id, nome: a.nome ?? id, personagem: PERSONAGENS.includes(a.personagem) ? a.personagem : REVY, ...(a.cor && { cor: a.cor }) }))
    .sort((a, b) => (a.id === REVY ? -1 : b.id === REVY ? 1 : 0));
}

// O limite por dia de cada agente que tem um, com o gasto de hoje.
export async function limitesDosAgentes({ raiz, agentes, estado, agora = Date.now() }) {
  let tetos;
  try { tetos = lerTetos(raiz); } catch { tetos = validarTetos({}); }
  const com = agentes.map((a) => [a.id, tetoDoAgente(tetos, a.id, agora)]).filter(([, t]) => t);
  if (!com.length) return {};
  const uso = await usoDoDia({ raiz, estado, pessoas: Object.keys(lerPessoas(raiz)), agora }).catch(() => null);
  return Object.fromEntries(com.map(([id, t]) => [id, { ...t, hoje: uso?.agentes?.[id] ?? 0 }]));
}

// `usd` null: sem limite. `liberar`: soma o valor só para hoje.
export function gravarLimite(raiz, { agente, usd, liberar = false } = {}) {
  if (!Object.hasOwn(lerAgentes(raiz), agente)) throw erro(400, 'Esse agente não existe mais.');
  if (usd !== null && !(Number(usd) > 0 && Number(usd) <= 1000)) throw erro(400, 'Valor inválido: use um número entre 0,01 e 1000.');
  definirTetoDoAgente(raiz, agente, { usd: usd === null ? null : Number(usd), liberar: liberar === true });
}

export async function dadosDosAjustes({ raiz, dono, preferenciasDeAviso, estado }) {
  if (!dono) return { dono: false, agentes: [], niveis: {}, quemUsa: {} };
  const agentes = agentesDoRegistro(raiz);
  const niveis = Object.fromEntries(await Promise.all(agentes.map(async (a) => [a.id, await preferenciasDeAviso.ler(dono, a.id)])));
  return { dono: true, agentes, niveis, quemUsa: lerQuemUsa(raiz), silencio: lerSilencio(raiz, dono), limites: await limitesDosAgentes({ raiz, agentes, estado }) };
}

// "Quem usa" de uma skill. `agentes` null: todos (e os que forem criados); lista: só eles. Id fora do registro é recusado.
export function gravarQuemUsa(raiz, { skill, agentes } = {}) {
  if (agentes !== null) {
    const registro = lerAgentes(raiz);
    if (!Array.isArray(agentes) || agentes.some((id) => !Object.hasOwn(registro, id))) throw erro(400, 'Esse agente não existe mais.');
  }
  return definirQuemUsa(raiz, skill, agentes);
}
