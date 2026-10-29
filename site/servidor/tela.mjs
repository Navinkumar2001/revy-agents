import { listarSkill } from './skills.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { lerProjeto } from '../../ops/empresa/projetos.mjs';

// Contexto da tela de onde a pessoa clicou em "Conversar": chips de pedido e a nota para o agente.
// Tudo vem de template, sem modelo. Nome de skill, pessoa e projeto é conferido contra o que existe.
const FIXOS = {
  rotinas: { selo: 'Rotinas', chips: ['Quais rotinas estão ativas?', 'Quais rotinas rodaram esta semana?', 'Quero criar uma rotina nova'], nota: 'a pessoa está vendo a tela de Rotinas do painel.' },
  mapa: { selo: 'Mapa', chips: ['Me dá um resumo do que existe no escritório', 'Quais skills e rotinas temos?', 'Quais fontes estão conectadas?'], nota: 'a pessoa está vendo o mapa do painel (agente, pessoas, rotinas, skills e fontes).' },
};

export function contextoDaTela(raiz, tela) {
  if (!tela || typeof tela !== 'object') return null;
  const { de } = tela;
  if (typeof de !== 'string') return null;
  if (Object.hasOwn(FIXOS, de)) return { de, ...FIXOS[de] };
  if (de === 'skill') {
    const s = tela.skill;
    if (typeof s !== 'string') return null;
    try { listarSkill(raiz, s); } catch { return null; }
    return { de, skill: s, selo: s, nota: `a pessoa está vendo a skill \`${s}\`, arquivo Skills/${s}/SKILL.md.`,
      chips: [`Explica o que a skill ${s} faz`, `Melhora a descrição da skill ${s}`, `Testa a skill ${s} com um exemplo`, `Quando a skill ${s} é usada?`] };
  }
  if (de === 'pessoa') {
    const p = tela.pessoa;
    if (typeof p !== 'string' || !Object.hasOwn(lerPessoas(raiz), p)) return null;
    return { de, pessoa: p, selo: p, nota: `a pessoa está vendo a ficha de ${p} na tela Pessoas.`,
      chips: [`O que ${p} pode acessar?`, `Quanto ${p} consumiu esta semana?`, `Quais skills ${p} usa?`] };
  }
  if (de === 'projeto') {
    const slug = tela.projeto;
    let p = null;
    if (typeof slug === 'string') try { p = lerProjeto(raiz, slug); } catch { /* inválido */ }
    if (!p) return null;
    return { de, projeto: p.slug, selo: p.nome, nota: null,
      chips: [`Resume o projeto ${p.nome}`, `O que falta fazer no projeto ${p.nome}?`, `Quais arquivos o projeto ${p.nome} tem?`, `Quantas horas o projeto ${p.nome} tem lançadas?`] };
  }
  return null;
}

export const notaDaTela = (raiz, tela) => { const c = contextoDaTela(raiz, tela); return c?.nota ? `[Painel: ${c.nota}]` : null; };
