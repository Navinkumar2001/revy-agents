// Tela Conexões: uma linha por conta (e-mail) (GET /api/estado, só o dono), com o rosto de quem a usa (GET /api/agentes).
// Clicar na linha abre as ligações daquela conta, uma por app (renomear, remover); à direita, "Conectar nova".
import { avatarHtml, ajustarAvatares, FAZ_REVY } from '/personagens.mjs';
import { iconeFonte, marcaFonte } from '/galaxia.mjs';
import { criarLigarApp } from '/ligar-app.mjs';
import { criarContasDoApp, agruparContas, chaveDaConta } from '/contas-app.mjs';

const SO_REVY = [{ id: 'revy', nome: 'Revy', personagem: 'revy', faz: FAZ_REVY, contas: [] }];

function elemento(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}

async function api(rota, corpo) {
  const token = (await (await fetch('/api/agente', { cache: 'no-store' })).json()).csrf;
  const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': token }, body: JSON.stringify(corpo || {}) });
  if (r.status === 401) { location.href = '/entrar'; throw new Error('Sessão encerrada.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro);
  return j;
}

async function agentes() {
  try {
    const r = await fetch('/api/agentes', { cache: 'no-store' });
    if (r.ok) return (await r.json()).agentes;
  } catch {}
  return SO_REVY; // colaborador (403) ou rede fora: só a Revy
}

async function conexoes() {
  try {
    const r = await fetch('/api/estado', { cache: 'no-store' });
    if (r.ok) return (await r.json()).conexoes ?? [];
  } catch {}
  return []; // colaborador (403): sem leitura das conexões
}

const nomeDoApp = (toolkit) => toolkit.charAt(0).toUpperCase() + toolkit.slice(1).replaceAll('_', ' ');

function pastilha(item) {
  const m = marcaFonte(item.id, item.modelo, item.marca), chip = elemento('span', undefined, 'brand-chip' + (m?.clara ? ' light' : ''));
  chip.innerHTML = m ? `<svg viewBox="${m.vb}" aria-hidden="true">${m.miolo}</svg>` : `<svg viewBox="0 0 24 24" aria-hidden="true" class="inline-icon">${iconeFonte(item.id)}</svg>`;
  return chip;
}

let lista = SO_REVY, itens = [], soApps = [], aberta = null; // aberta: toolkit do app cujo painel de contas está aberto
const ul = document.getElementById('conectadas');
const contasDoApp = criarContasDoApp({ elemento, api, aoMudar: () => atualizar() });

// A Revy está em toda conta; os outros agentes entram quando guardam o id dela. Ordem da equipe.
const quemUsa = (conta) => lista.filter((a) => a.id === 'revy' || (a.contas ?? []).some((c) => c.id === conta.id));

// Uma entrada por conta (e-mail), com o apelido quando tem. Ela junta as ligações da mesma conta em apps diferentes
// (Gmail, Agenda, Drive...); o painel que abre ao clicar lista essas ligações, cada uma com sua dona e seus ícones.
function porEmail() {
  const grupos = new Map();
  for (const item of itens) for (const c of agruparContas(item.contas)) {
    const k = chaveDaConta(c), g = grupos.get(k) ?? { chave: k, email: c.conta || '', apelido: '', ligacoes: [] };
    if (!g.apelido && c.apelido && c.apelido.toLowerCase() !== String(c.conta ?? '').toLowerCase()) g.apelido = c.apelido;
    g.ligacoes.push({ item, conta: c }); grupos.set(k, g);
  }
  return [...grupos.values()];
}

function linha(g, i) {
  const li = elemento('li'), id = `conta-${i}`;
  const usam = lista.filter((a) => g.ligacoes.some(({ conta }) => quemUsa(conta).includes(a)));
  const b = elemento('button', undefined, 'linha linha-conta'); b.type = 'button'; b.dataset.conta = g.chave; b.setAttribute('aria-controls', id);
  const marcas = elemento('span', undefined, 'marcas');
  for (const { item } of g.ligacoes.slice(0, 4)) marcas.append(pastilha(item));
  const txt = elemento('span', undefined, 'txt'); txt.append(elemento('strong', g.apelido || g.email || g.ligacoes[0].conta.apelido));
  const apps = g.ligacoes.length === 1 ? nomeDoApp(g.ligacoes[0].item.toolkit) : `${g.ligacoes.length} apps`;
  txt.append(elemento('small', [g.apelido && g.email, apps].filter(Boolean).join(' · ')));
  const rostos = elemento('span', undefined, 'usam'); rostos.title = `Usada por ${usam.map((a) => a.nome).join(', ')}`;
  rostos.innerHTML = usam.map((a) => avatarHtml(a, 34, 'redondo')).join(''); ajustarAvatares(rostos);
  const seta = elemento('span', undefined, 'seta'); seta.setAttribute('aria-hidden', 'true');
  b.append(marcas, txt, rostos, seta);
  const aberto = aberta === g.chave; b.setAttribute('aria-expanded', String(aberto));
  b.addEventListener('click', () => { aberta = aberta === g.chave ? null : g.chave; desenhar(); });
  li.append(b); li.style.setProperty('--i', i);
  if (aberto) {
    const painel = elemento('div', undefined, 'conta-painel'); painel.id = id;
    for (const { item } of g.ligacoes) painel.append(contasDoApp(item, { quem: g.chave, nomeApp: nomeDoApp(item.toolkit), chip: pastilha }));
    li.append(painel);
  }
  return li;
}

// App ligado sem lista de contas (Composio sem módulo de pessoas, ou MCP do "Conectar nova"): uma linha do app, sem painel de contas.
function linhaDoApp(item, i) {
  const li = elemento('li'), b = elemento('div', undefined, 'linha');
  const txt = elemento('span', undefined, 'txt'); txt.append(elemento('strong', item.nome || nomeDoApp(item.id)));
  const tag = elemento('span', 'conectado', 'tag'); tag.style.setProperty('--c', 'var(--green)');
  b.append(pastilha(item), txt, tag); li.append(b); li.style.setProperty('--i', i);
  return li;
}

function desenhar() {
  const grupos = porEmail();
  if (aberta && !grupos.some((g) => g.chave === aberta)) aberta = null;
  const apps = soApps.map((item, i) => linhaDoApp(item, grupos.length + i));
  ul.replaceChildren(...(grupos.length || apps.length ? [...grupos.map((g, i) => linha(g, i)), ...apps] : [elemento('li', 'Nenhuma conta conectada.', 'conexoes-vazio')]));
}

async function atualizar() {
  const todas = await conexoes();
  itens = todas.filter((f) => f.toolkit && Array.isArray(f.contas) && f.contas.length);
  const ligada = (f) => (f.estado === 'configurado' || f.estado === 'conectado') && f.remocao && f.remocao.tipo !== 'integracao';
  soApps = todas.filter((f) => !itens.includes(f) && !(Array.isArray(f.contas) && f.contas.length) && ligada(f));
  desenhar();
}

lista = await agentes();
await atualizar();
document.getElementById('nova').append(criarLigarApp({ api, aoLigar: () => atualizar() }));
// OAuth feito em outra aba: ao voltar para esta, lê de novo.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizar({ soSeMudou: true }); });
window.addEventListener('focus', () => atualizar({ soSeMudou: true }));
