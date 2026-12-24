// O que o chat leva ao agente além do texto, igual nos dois motores (gateway e Claude Code): a skill escolhida, o projeto da
// conversa e o resumo de quem continua outra conversa. Cada nota diz onde o agente acha o arquivo. `base` null: caminho
// relativo à pasta da Revy (o gateway lê pelo brain__ler). `base` = raiz: caminho absoluto, para o Claude Code, que roda numa
// worktree e recebe essas pastas como --add-dir só de leitura (pastasDoContexto).
import { skillsForaDoAgente } from '../../ops/skills/quem-usa.mjs';
import { existsSync, realpathSync } from 'node:fs';
import { join, relative, isAbsolute, sep } from 'node:path';
import { erro, validarTexto, listarSkill } from './skills.mjs';
import { lerProjeto, podeVer } from '../../ops/empresa/projetos.mjs';
import { agenteVe } from '../../ops/empresa/projetos-do-agente.mjs';

// Nota do projeto: as fontes listadas cabem no trecho, com teto de itens e de tamanho.
const MAX_FONTES_NOTA = 5;
const LIMITE_TRECHO_FONTES = 500;

const caminho = (base, ...partes) => (base ? join(base, ...partes) : partes.join('/'));
const pasta = (base, ...partes) => `${caminho(base, ...partes)}${base ? sep : '/'}`;

// A skill escolhida no chat: inválida (nome torto, pasta ausente, link simbólico dentro) é 400 nos dois motores.
export function conferirSkill(raiz, skill) {
  try { listarSkill(raiz, skill); } catch { throw erro(400, 'Skill inválida.'); }
}
export function notaDaSkill(raiz, skill, { chamada = false, base = null, agente = 'revy' } = {}) {
  conferirSkill(raiz, skill);
  if (skillsForaDoAgente(raiz, agente).includes(skill)) throw erro(400, 'Essa skill não é deste agente. Escolha quem a usa em Ajustes, Skills.');
  const arquivo = caminho(base, 'Skills', skill, 'SKILL.md');
  return chamada === true
    ? `[Painel: o dono chamou a skill \`${skill}\`. Siga ${arquivo}.]`
    : `[Painel: o dono está com a skill \`${skill}\` aberta, arquivo ${arquivo}.]`;
}

// O projeto da conversa: que existe, que a pessoa vê (podeVer, a mesma regra do brain__ler) e que o agente vê. O que o agente
// não vê responde igual ao que não existe.
export function projetoDaConversa(raiz, projeto, pessoa, agente = null) {
  const p = lerProjeto(raiz, projeto);
  if (!p || !agenteVe(raiz, agente || 'revy', `Projects/${p.slug}`)) throw erro(400, 'Projeto inválido.');
  if (!podeVer(raiz, pessoa, `Projects/${p.slug}`)) throw erro(403, 'Sem acesso a esse projeto.');
  return p;
}

// Trecho com as fontes próprias do projeto (notion/drive/web) para a nota da conversa.
// Corta por tamanho: entram as primeiras fontes que couberem no teto, no máximo MAX_FONTES_NOTA.
function trechoFontes(fontes) {
  const abre = ' Fontes do projeto: ', fecha = '. Consulte quando o pedido tocar nelas.';
  const itens = [];
  for (const f of fontes.slice(0, MAX_FONTES_NOTA)) {
    const item = `${f.tipo}: ${f.url}`;
    if ((abre + [...itens, item].join(', ') + fecha).length > LIMITE_TRECHO_FONTES) break;
    itens.push(item);
  }
  return itens.length ? `${abre}${itens.join(', ')}${fecha}` : '';
}

// `p` vem de projetoDaConversa. O gateway propõe fatos novos pelo brain__propor; o Claude Code não tem essa tool, então lê
// os fatos de MEMORY.md e a pasta do projeto fica só leitura para ele.
export function notaDoProjeto(p, { base = null } = {}) {
  const dele = pasta(base, 'Projects', p.slug);
  const skills = p.skills.length ? ` Skills do projeto: ${p.skills.map(s => `\`${s}\``).join(', ')}. Quando o pedido tocar nelas, abra ${caminho(base, 'Skills', '<nome>', 'SKILL.md')} na pasta da Revy.` : '';
  const fatos = base
    ? ` Os fatos do projeto estão em ${dele}MEMORY.md. A pasta do projeto é só leitura aqui.`
    : ` Fatos novos do projeto vão por brain__propor para Projects/${p.slug}/MEMORY.md.`;
  return `[Painel: esta conversa é do projeto "${p.nome}" (${base ? dele : `Projects/${p.slug}/`}). Antes de responder, leia ${dele}INSTRUCOES.md e use os arquivos em ${dele}arquivos/ quando o pedido tocar neles.${skills}${trechoFontes(p.fontes)}${fatos}]`;
}

// Pastas que o Claude Code precisa ler para seguir as notas acima: a da skill, a do projeto e as das skills do projeto.
// Só pasta real dentro da raiz (nada de link que leve para fora); skill do projeto que não passa no listarSkill fica de fora.
export function pastasDoContexto(raiz, { skill = null, projeto = null } = {}) {
  let real;
  try { real = realpathSync(raiz); } catch { return []; }
  const dentro = (p) => { try { const r = relative(real, realpathSync(p)); return r !== '' && !r.startsWith('..') && !isAbsolute(r); } catch { return false; } };
  const skillOk = (s) => { try { listarSkill(raiz, s); return true; } catch { return false; } };
  const pastas = [];
  if (skill && skillOk(skill)) pastas.push(join(raiz, 'Skills', skill));
  if (projeto) {
    pastas.push(join(raiz, 'Projects', projeto.slug));
    for (const s of projeto.skills) if (typeof s === 'string' && skillOk(s)) pastas.push(join(raiz, 'Skills', s));
  }
  return [...new Set(pastas)].filter((p) => existsSync(p) && dentro(p));
}

// "Resumir e continuar em conversa nova" (spec do agente da empresa, seção 1): o resumo é pedido na mesma sessão, que já
// está em cache, e volta no primeiro envio da conversa nova como nota. O mesmo pedido e a mesma nota nos dois motores.
export const MAX_RESUMO = 8000;
export const PEDIDO_DE_RESUMO = [
  '[Painel: o dono vai continuar esta conversa numa conversa nova, que começa só com o seu resumo. Não use ferramentas, não leia nem grave arquivos e não proponha nada.]',
  'Escreva o resumo desta conversa para você mesmo retomar o trabalho: o objetivo, o que já foi decidido ou feito, fatos e números que importam (com a fonte), arquivos e caminhos citados e o que ainda falta.',
  'Até 400 palavras, português do Brasil, listas curtas em markdown. Responda só com o resumo.',
].join('\n');
// Alguns modelos embrulham a resposta em ``` mesmo quando pedimos que não: tira só a cerca de fora.
export const semCerca = t => t.trim().replace(/^```[a-z]*\n([\s\S]*?)\n```$/i, '$1').replace(/^<instrucoes>\n?([\s\S]*?)\n?<\/instrucoes>$/, '$1').trim();

// O resumo que volta do modelo. Ele vai ao agente no primeiro envio, pela mesma validação do texto: recusa aqui, não lá.
export function resumoDaResposta(texto) {
  const resumo = semCerca(texto).slice(0, MAX_RESUMO);
  try { validarTexto(resumo, 4 * MAX_RESUMO); } catch { throw erro(502, 'O resumo veio com algo que parece senha ou chave. Resuma à mão ou continue nesta conversa.'); }
  return resumo;
}
// O resumo que chega no primeiro envio da conversa nova.
export function conferirResumo(resumo) {
  if (typeof resumo !== 'string' || !resumo.trim() || resumo.length > MAX_RESUMO) throw erro(400, 'Resumo inválido.');
  try { validarTexto(resumo, 4 * MAX_RESUMO); } catch (e) { throw erro(400, e.message); }
}
export const notaDoResumo = (resumo) => `[Painel: esta conversa continua outra. Resumo: ${resumo.trim()}]`;
