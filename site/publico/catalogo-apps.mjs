// Regras puras do catálogo da tela Conexões: filtro da busca e agrupamento por categoria.
// Sem import de navegador: o teste de Node carrega este arquivo direto.

import { tx } from './idioma.mjs';
export const normalizar = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Cada palavra digitada tem de aparecer no nome, no id, na frase ou na categoria do app.
// O nome que começa com o que foi digitado vem antes; depois, o que só bate na frase ou na categoria.
export function filtrarApps(apps, termo) {
  const t = normalizar(termo);
  if (!t) return apps;
  const palavras = t.split(' '), junto = t.replaceAll(' ', '');
  const nota = (a) => {
    const nome = normalizar(a.nome), id = a.id.replaceAll('_', '');
    if (nome.startsWith(t) || id.startsWith(junto)) return 0;
    if (palavras.every((p) => nome.includes(p) || id.includes(p))) return 1;
    const tudo = `${nome} ${id} ${normalizar(a.descricao)} ${normalizar(a.categoria)}`;
    return palavras.every((p) => tudo.includes(p)) ? 2 : -1;
  };
  return apps.map((a, i) => ({ a, n: nota(a), i })).filter((x) => x.n >= 0).sort((x, y) => x.n - y.n || x.i - y.i).map((x) => x.a);
}

// Grupos na ordem em que as categorias aparecem na lista (o servidor já manda na ordem da tela).
export function agrupar(apps) {
  const grupos = new Map();
  for (const a of apps) {
    const c = a.categoria || tx('Outros');
    if (!grupos.has(c)) grupos.set(c, { categoria: c, apps: [] });
    grupos.get(c).apps.push(a);
  }
  return [...grupos.values()];
}

// Vista padrão: uma seleção curta dos apps que uma empresa pequena mais usa, na ordem desta lista.
export const POPULARES = tx('Populares');
export const IDS_POPULARES = ['gmail', 'whatsapp', 'googlecalendar', 'googledrive', 'googlesheets', 'instagram', 'notion', 'slack', 'trello', 'canva', 'outlook', 'hubspot'];
const MAX_POPULARES = 12;

// O que a tela mostra. Com busca: o catálogo inteiro filtrado, por categoria, ignorando a pílula.
// Sem busca: "Populares" (sem cabeçalho) ou só a categoria escolhida, inteira.
//   -> { grupos: [{ categoria, apps }], cabecalhos: bool }
export function vistaDoCatalogo(apps, { termo = '', categoria = POPULARES } = {}) {
  if (normalizar(termo)) return { grupos: agrupar(filtrarApps(apps, termo)), cabecalhos: true };
  if (categoria === POPULARES) {
    const porId = new Map(apps.map((a) => [a.id, a]));
    const escolhidos = IDS_POPULARES.map((id) => porId.get(id)).filter(Boolean).slice(0, MAX_POPULARES);
    return { grupos: escolhidos.length ? [{ categoria: POPULARES, apps: escolhidos }] : [], cabecalhos: false };
  }
  return { grupos: agrupar(apps.filter((a) => (a.categoria || tx('Outros')) === categoria)), cabecalhos: false };
}

// Pílulas: "Populares" e as categorias na ordem do catálogo.
export const categoriasDoCatalogo = (apps) => [POPULARES, ...agrupar(apps).map((g) => g.categoria)];
