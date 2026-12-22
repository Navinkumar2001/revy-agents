import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { corpoDaSecao } from '../../ops/skills/skills.mjs';
import { lerSkill } from './skills.mjs';

// Pedidos de exemplo da tela de conversa vazia: a seção "Exemplos de pedido" de cada skill do
// SKILLS.md, um por skill, no máximo quatro. Skill com `para: dono` no cabeçalho e exemplo com
// o sufixo "(dono)" só aparecem para o dono. A `semente` (dia + pessoa) gira a janela de skills
// e o exemplo de cada uma, para a tela não mostrar sempre os mesmos.
export const MAX_EXEMPLOS = 4;

function frases(conteudo) {
  const secao = corpoDaSecao(conteudo, 'Exemplos de pedido');
  if (!secao) return [];
  return secao.split(/\r?\n/).map(l => l.match(/^\s*[-*]\s+(.+?)\s*$/)?.[1]).filter(Boolean);
}

function limpar(frase, dono) {
  const soDono = /\s*\(dono\)\s*$/.test(frase);
  if (soDono && !dono) return null;
  const texto = frase.replace(/\s*\(dono\)\s*$/, '').replace(/^["“](.*)["”]$/, '$1').trim();
  return texto || null;
}

export function exemplosDaPessoa(raiz, { dono = false, semente = 0 } = {}) {
  let nomes;
  try { nomes = [...readFileSync(join(raiz, 'SKILLS.md'), 'utf8').matchAll(/^\|\s*`([a-z][a-z0-9-]*)`\s*\|/gm)].map(m => m[1]); } catch { return []; }
  const lista = [];
  for (const nome of nomes) {
    let conteudo;
    try { conteudo = lerSkill(raiz, nome, 'SKILL.md').conteudo; } catch { continue; }
    const cab = conteudo.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    if (!dono && /^para:\s*dono\s*$/m.test(cab)) continue;
    const textos = frases(conteudo).map(f => limpar(f, dono)).filter(Boolean);
    if (textos.length) lista.push({ skill: nome, texto: textos[Math.abs(semente) % textos.length] });
  }
  if (!lista.length) return [];
  const inicio = Math.abs(semente) % lista.length;
  return Array.from({ length: Math.min(MAX_EXEMPLOS, lista.length) }, (_, i) => lista[(inicio + i) % lista.length]);
}
