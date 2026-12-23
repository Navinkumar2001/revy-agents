// O que a tela de criação e o servidor precisam concordar: o tipo pedido no endereço,
// o horário que o formulário monta e o nome que uma skill pode ter. Sem DOM: roda no navegador e no teste.
import { tx } from './idioma.mjs';
export const MAX_NOME_ROTINA = 60;
export const MAX_NOME_SKILL = 64;
export const SLUG_SKILL = /^[a-z][a-z0-9-]*$/;
// Valor do <select>, rótulo e o campo "dia da semana" do cron.
export const DIAS = [
  ['uteis', tx('Dias úteis'), '1-5'], ['todos', tx('Todos os dias'), '*'],
  ['1', tx('Toda segunda'), '1'], ['2', tx('Toda terça'), '2'], ['3', tx('Toda quarta'), '3'], ['4', tx('Toda quinta'), '4'],
  ['5', tx('Toda sexta'), '5'], ['6', tx('Todo sábado'), '6'], ['0', tx('Todo domingo'), '0'],
];

export function tipoDeCriacao(busca) {
  const tipo = new URLSearchParams(busca).get('criar');
  return tipo === 'rotina' || tipo === 'skill' ? tipo : null;
}

// Os dias marcados na página da rotina (0 = domingo) viram o campo "dia da semana" do cron; lista vazia ou torta, undefined.
function semanaDe(dias) {
  if (!dias.length || !dias.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return undefined;
  const lista = [...new Set(dias)].sort().join();
  return lista === '0,1,2,3,4,5,6' ? '*' : lista === '1,2,3,4,5' ? '1-5' : lista;
}
// "08:30" + "uteis" (ou [1,2,3,4,5]) vira "30 8 * * 1-5". Devolve null quando a hora ou os dias não existem.
export function horarioCron(hora, dias) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hora ?? '');
  const semana = Array.isArray(dias) ? semanaDe(dias) : DIAS.find(([valor]) => valor === dias)?.[2];
  return m && semana ? `${Number(m[2])} ${Number(m[1])} * * ${semana}` : null;
}

// "Resumo de Reunião" vira "resumo-de-reuniao": o nome de pasta que a skill aceita.
export function slugDeSkill(texto) {
  return String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, MAX_NOME_SKILL).replace(/-+$/, '');
}
