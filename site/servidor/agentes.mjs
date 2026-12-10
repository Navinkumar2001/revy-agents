// Adaptador HTTP da tela Equipe: o registro de agentes (config/agentes.json) com as contas resolvidas pelo registro de
// donas da Composio. Só o dono chega aqui (o servidor confere antes).
import { lerAgentes, REVY, CONTAS_ESPECIAIS, MODELOS_DO_AGENTE, PERSONAGENS } from '../../ops/agente/agentes.mjs';
import { lerDonas, podeUsar } from '../../ops/conexoes/composio-donas.mjs';
import { temClaudeCodeDeepseek } from '../../ops/agente/modelo.mjs';
import { lerCliente } from '../../ops/comum/cliente.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { navegadoresConfigurados } from '../../ops/conexoes/navegador-mcp.mjs';
import { temMarca } from '../../ops/conexoes/composio.mjs';

// As contas Composio que `pessoa` (o dono) pode usar.
const contasDoDono = (donas, pessoa) => Object.keys(donas).filter((c) => podeUsar(donas[c], pessoa, true))
  .map((id) => ({ id, toolkit: donas[id].toolkit, apelido: donas[id].apelido }));

// A Revy usa todas as contas que `pessoa` (o dono) pode usar; os outros agentes, as que guardam e que ainda existem no registro.
export function estadoAgentes(raiz, pessoa) {
  const donas = lerDonas(raiz).contas;
  const conta = (id) => ({ id, toolkit: donas[id].toolkit, apelido: donas[id].apelido });
  const registro = lerAgentes(raiz);
  const especial = (id) => ({ id, toolkit: id, apelido: '' });
  const agentes = Object.entries(registro).map(([id, a]) => ({
    id, nome: a.nome, personagem: a.personagem, faz: a.faz, modelo: a.modelo, revy: id === REVY,
    // A Revy fica só com as contas Composio do dono, sem especiais; os outros agentes mantêm github/navegador.
    contas: id === REVY ? contasDoDono(donas, pessoa)
      : (Array.isArray(a.contas) ? a.contas : []).filter((c) => CONTAS_ESPECIAIS.includes(c) || Object.hasOwn(donas, c)).map((c) => CONTAS_ESPECIAIS.includes(c) ? especial(c) : conta(c)),
  }));
  const criado = (a) => registro[a.id].criadoEm ?? '';
  return { agentes: [...agentes.filter((a) => a.revy), ...agentes.filter((a) => !a.revy).sort((a, b) => criado(a).localeCompare(criado(b)))] };
}

// Opções do formulário de agente: contas que o dono pode dar (mais github/navegador se configurados), modelos e personagens.
export function opcoesDoAgente({ raiz, env, claudeLogado, pessoa }) {
  const marca = (toolkit) => temMarca(raiz, toolkit) ? `/marcas/composio/${toolkit}.svg` : null;
  const contas = contasDoDono(lerDonas(raiz).contas, pessoa).map((c) => ({ ...c, marca: marca(c.toolkit) }));
  const especial = (id) => ({ id, toolkit: id, apelido: '', marca: null });
  if (env.GITHUB_TOKEN?.trim()) contas.push(especial('github'));
  if (pessoa in navegadoresConfigurados(raiz, lerPessoas(raiz), env)) contas.push(especial('navegador'));
  const disponivel = { openclaw: true, 'claude-code': temClaudeCodeDeepseek(env), claude: lerCliente(raiz).terminal === true && claudeLogado === true };
  return { contas, modelos: MODELOS_DO_AGENTE.map((id) => ({ id, disponivel: disponivel[id] })), personagens: [...PERSONAGENS] };
}
