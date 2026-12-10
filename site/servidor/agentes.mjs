// Adaptador HTTP da tela Equipe: o registro de agentes (config/agentes.json) com as contas resolvidas pelo registro de
// donas da Composio. Só o dono chega aqui (o servidor confere antes).
import { lerAgentes, REVY } from '../../ops/agente/agentes.mjs';
import { lerDonas, podeUsar } from '../../ops/conexoes/composio-donas.mjs';

// A Revy usa todas as contas que `pessoa` (o dono) pode usar; os outros agentes, as que guardam e que ainda existem no registro.
export function estadoAgentes(raiz, pessoa) {
  const donas = lerDonas(raiz).contas;
  const conta = (id) => ({ id, toolkit: donas[id].toolkit, apelido: donas[id].apelido });
  const agentes = Object.entries(lerAgentes(raiz)).map(([id, a]) => ({
    id, nome: a.nome, personagem: a.personagem, faz: a.faz, modelo: a.modelo, revy: id === REVY,
    contas: id === REVY ? Object.keys(donas).filter((c) => podeUsar(donas[c], pessoa, true)).map(conta)
      : (Array.isArray(a.contas) ? a.contas : []).filter((c) => Object.hasOwn(donas, c)).map(conta),
  }));
  const criado = (a) => lerAgentes(raiz)[a.id].criadoEm ?? '';
  return { agentes: [...agentes.filter((a) => a.revy), ...agentes.filter((a) => !a.revy).sort((a, b) => criado(a).localeCompare(criado(b)))] };
}
