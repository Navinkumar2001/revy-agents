// Adaptador HTTP da tela Equipe: o registro de agentes (config/agentes.json) com as contas resolvidas pelo registro de
// donas da Composio. Só o dono chega aqui (o servidor confere antes).
import { lerAgentes, REVY, CONTAS_ESPECIAIS } from '../../ops/agente/agentes.mjs';
import { FAZ_REVY } from '../publico/personagens.mjs';
import { caminhoDaMarca } from '../../ops/conexoes/composio.mjs';
import { lerDonas, podeUsar } from '../../ops/conexoes/composio-donas.mjs';

// A Revy usa todas as contas que `pessoa` (o dono) pode usar; os outros agentes, as que guardam e que ainda existem no registro.
export function estadoAgentes(raiz, pessoa) {
  const donas = lerDonas(raiz).contas;
  const conta = (id) => ({ id, toolkit: donas[id].toolkit, apelido: donas[id].apelido, ...(caminhoDaMarca(raiz, donas[id].toolkit) && { marca: caminhoDaMarca(raiz, donas[id].toolkit) }) });
  const registro = lerAgentes(raiz);
  const especial = (id) => ({ id, toolkit: id, apelido: '' });
  const agentes = Object.entries(registro).map(([id, a]) => ({
    id, nome: a.nome, personagem: a.personagem, faz: a.faz || (id === REVY ? FAZ_REVY : ''), modelo: a.modelo, revy: id === REVY,
    // A Revy fica só com as contas Composio do dono, sem especiais; os outros agentes mantêm github/navegador.
    contas: id === REVY ? Object.keys(donas).filter((c) => podeUsar(donas[c], pessoa, true)).map(conta)
      : (Array.isArray(a.contas) ? a.contas : []).filter((c) => CONTAS_ESPECIAIS.includes(c) || Object.hasOwn(donas, c)).map((c) => CONTAS_ESPECIAIS.includes(c) ? especial(c) : conta(c)),
  }));
  const criado = (a) => registro[a.id].criadoEm ?? '';
  return { agentes: [...agentes.filter((a) => a.revy), ...agentes.filter((a) => !a.revy).sort((a, b) => criado(a).localeCompare(criado(b)))] };
}
