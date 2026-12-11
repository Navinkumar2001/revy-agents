// Peças da lista de contas ligadas, usadas pela tela Conexões e pela ficha da pessoa: uma entrada por e-mail,
// a marca de cada app e o texto da linha. Quem desenha a interação (clique, rostos, seta) é a tela.
import { iconeFonte, marcaFonte } from '/galaxia.mjs';
import { agruparContas, chaveDaConta } from '/contas-app.mjs';

export function elemento(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}

export const nomeDoApp = (toolkit) => toolkit.charAt(0).toUpperCase() + toolkit.slice(1).replaceAll('_', ' ');

export function pastilha(item) {
  const m = marcaFonte(item.id, item.modelo, item.marca), chip = elemento('span', undefined, 'brand-chip' + (m?.clara ? ' light' : ''));
  chip.innerHTML = m ? `<svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>` : `<svg viewBox="0 0 24 24" aria-hidden="true" class="inline-icon">${iconeFonte(item.id)}</svg>`;
  return chip;
}

// De /api/estado (só o dono): as ligações com lista de contas, e os apps ligados sem contas (MCP do "Conectar nova").
export function separarConexoes(todas) {
  const itens = todas.filter((f) => f.toolkit && Array.isArray(f.contas) && f.contas.length);
  const ligada = (f) => (f.estado === 'configurado' || f.estado === 'conectado') && f.remocao && f.remocao.tipo !== 'integracao';
  const soApps = todas.filter((f) => !itens.includes(f) && !(Array.isArray(f.contas) && f.contas.length) && ligada(f));
  return { itens, soApps };
}

// Uma entrada por conta (e-mail), com o apelido quando tem. Junta as ligações da mesma conta em apps diferentes.
export function porEmail(itens) {
  const grupos = new Map();
  for (const item of itens) for (const c of agruparContas(item.contas)) {
    const k = chaveDaConta(c), g = grupos.get(k) ?? { chave: k, email: c.conta || '', apelido: '', ligacoes: [] };
    if (!g.apelido && c.apelido && c.apelido.toLowerCase() !== String(c.conta ?? '').toLowerCase()) g.apelido = c.apelido;
    g.ligacoes.push({ item, conta: c }); grupos.set(k, g);
  }
  return [...grupos.values()];
}

// Miolo da linha de uma conta: marcas empilhadas e o texto (apelido ou e-mail, e os apps).
export function miolo(g) {
  const marcas = elemento('span', undefined, 'marcas');
  for (const { item } of g.ligacoes.slice(0, 4)) marcas.append(pastilha(item));
  const txt = elemento('span', undefined, 'txt'); txt.append(elemento('strong', g.apelido || g.email || g.ligacoes[0].conta.apelido));
  const apps = g.ligacoes.length === 1 ? nomeDoApp(g.ligacoes[0].item.toolkit) : `${g.ligacoes.length} apps`;
  txt.append(elemento('small', [g.apelido && g.email, apps].filter(Boolean).join(' · ')));
  return [marcas, txt];
}

// App ligado sem lista de contas: uma linha do app, sem painel.
export function linhaDoApp(item, i) {
  const li = elemento('li'), b = elemento('div', undefined, 'linha');
  const txt = elemento('span', undefined, 'txt'); txt.append(elemento('strong', item.nome || nomeDoApp(item.id)));
  const tag = elemento('span', 'conectado', 'tag'); tag.style.setProperty('--c', 'var(--green)');
  b.append(pastilha(item), txt, tag); li.append(b); li.style.setProperty('--i', i);
  return li;
}
