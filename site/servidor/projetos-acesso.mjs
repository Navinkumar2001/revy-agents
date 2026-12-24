// Adaptador HTTP -> ops/empresa/projetos-do-agente.mjs: a lista de quem vê cada projeto, a mesma dos dois lados (a janela do
// projeto e a do agente). Só o dono chega aqui (o servidor confere antes).
import { botDoAgente, lerAgentes, REVY } from '../../ops/agente/agentes.mjs';
import { definirAcesso, definirNoAgente, definirNoProjeto, fixoDe, projetosDoAgente } from '../../ops/empresa/projetos-do-agente.mjs';
import { listarProjetos } from '../../ops/empresa/projetos.mjs';
import { brainNoGithub } from '../../ops/empresa/git-sync.mjs';
import { temSandbox } from '../../ops/claude-code/sandbox.mjs';
import { donoDe, lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { agentesDoRegistro } from './ajustes.mjs';

// `terminal` e `semGithub` dizem o que a restrição tira: de quem está em Todos, nada muda.
export function estadoDoAcesso(raiz, { sandbox = temSandbox, noGithub = brainNoGithub } = {}) {
  const registro = lerAgentes(raiz), pessoas = lerPessoas(raiz), dono = pessoas[donoDe(pessoas)] ?? {};
  const projetos = listarProjetos(raiz).map(({ slug, nome, cor, icone }) => ({ slug, nome, cor, icone }));
  const canaisDe = (id) => id === REVY ? { telegram: Number.isSafeInteger(dono.telegram?.id), whatsapp: typeof dono.numero === 'string' } : { telegram: botDoAgente(registro[id]) !== null, whatsapp: registro[id].whatsapp === true };
  const agentes = agentesDoRegistro(raiz).map(({ id, nome, personagem }) => {
    const lista = projetosDoAgente(raiz, id), restrito = lista !== null;
    return {
      id, nome, personagem, modo: restrito ? 'escolhidos' : 'todos',
      projetos: projetos.map((p) => p.slug).filter((s) => !restrito || lista.includes(s)),
      fixo: fixoDe(id, registro[id]), canais: canaisDe(id),
      terminal: !restrito ? 'normal' : sandbox() ? 'fechado' : 'sem', semGithub: restrito && noGithub(raiz),
    };
  });
  return { agentes, projetos };
}

// Uma mudança de cada vez vai como lista de mudanças, que entra sobre o que está gravado; `projetos` troca a lista do agente inteira.
export function mudarAcesso(raiz, dados, { doProjeto = false, ...opcoes } = {}) {
  const { arquivo, virouEscolhidos } = doProjeto ? definirNoProjeto(raiz, dados.projeto, dados.mudancas)
    : dados.mudancas !== undefined ? definirNoAgente(raiz, dados.agente, dados.mudancas) : definirAcesso(raiz, dados.agente, dados.projetos);
  return { ...estadoDoAcesso(raiz, opcoes), ...(virouEscolhidos && { virouEscolhidos }), arquivo };
}
