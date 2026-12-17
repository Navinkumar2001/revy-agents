// Tela Conexões: em cima, "Conectados", uma linha por conta (e-mail) (GET /api/estado, só o dono), com o rosto de quem a
// usa (GET /api/agentes); clicar na linha abre as ligações daquela conta, uma por app (renomear, remover). Ao lado, o
// WhatsApp pessoal. Embaixo, o catálogo de apps da Composio por categoria (GET /api/composio/apps), com busca que filtra
// na hora; sem resultado, a busca cai no catálogo completo (ligar-app.mjs). "Conectar" e "Adicionar personalizado"
// abrem o mesmo ligar-app.mjs num diálogo.
import { avatarHtml, ajustarAvatares, FAZ_REVY } from '/personagens.mjs';
import { criarLigarApp } from '/ligar-app.mjs';
import { esperarTela } from '/espera.mjs';
import { criarPassoComposio } from '/composio-passo.mjs';
import { criarContasDoApp } from '/contas-app.mjs';
import { elemento, nomeDoApp, pastilha, porEmail, miolo, linhaDoApp, separarConexoes } from '/contas-lista.mjs';
import { pegarRapido, csrfDaRede } from '/pegar-rapido.mjs';
import { filtrarApps, normalizar, vistaDoCatalogo, categoriasDoCatalogo, POPULARES } from '/catalogo-apps.mjs';
import { ensinarNomes } from '/nomes-contas.mjs';
import { criarWhatsappPessoal } from '/whatsapp-pessoal.mjs';

const SO_REVY = [{ id: 'revy', nome: 'Revy', personagem: 'revy', faz: FAZ_REVY, contas: [] }];

async function api(rota, corpo) {
  const token = await csrfDaRede();
  const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': token }, body: JSON.stringify(corpo || {}) });
  if (r.status === 401) { location.href = '/entrar'; throw new Error('Sessão encerrada.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro);
  return j;
}

// Abrindo a página, as leituras vêm do guardado (pegar-rapido.mjs) e o dado novo da rede chega por `aoAtualizar`;
// depois de abrir (voltar à aba, ligar, remover), a leitura é sempre da rede.
const daRede = (url) => fetch(url, { cache: 'no-store' });
const lerAgentes = async (r) => (r.ok ? (await r.json()).agentes : SO_REVY); // colaborador (403): só a Revy
async function agentes(ler = daRede) {
  try { return await lerAgentes(await ler('/api/agentes')); } catch {}
  return SO_REVY; // rede fora: só a Revy
}

// `leitura`: null quando leu; 'so-dono' no 403 (colaborador não lê as contas do escritório); 'falhou' em erro ou rede fora.
// Nenhum dos dois é "nenhuma conta conectada".
async function lerConexoes(r) {
  try {
    if (r.ok) { const e = await r.json(); return { todas: e.conexoes ?? [], leitura: null, composio: e.composioLigada !== false }; }
    return { todas: [], leitura: r.status === 403 ? 'so-dono' : 'falhou', composio: true };
  } catch { return { todas: [], leitura: 'falhou', composio: true }; }
}
async function conexoes(ler = daRede) {
  try { return await lerConexoes(await ler('/api/estado')); } catch { return { todas: [], leitura: 'falhou', composio: true }; }
}

let lista = SO_REVY, itens = [], soApps = [], aberta = null, leitura = null; // aberta: toolkit do app cujo painel de contas está aberto
const ul = document.getElementById('conectadas');
const contasDoApp = criarContasDoApp({ elemento, api, aoMudar: () => atualizar() });

// Todo agente, a Revy inclusive, entra quando guarda o id da conta. Ordem da equipe.
const quemUsa = (conta) => lista.filter((a) => (a.contas ?? []).some((c) => c.id === conta.id));

function rostosDe(usam) {
  const rostos = elemento('span', undefined, 'usam'); rostos.title = `Usada por ${usam.map((a) => a.nome).join(', ')}`;
  rostos.innerHTML = usam.map((a) => avatarHtml(a, 34, 'redondo')).join(''); ajustarAvatares(rostos);
  return rostos;
}

function linha(g, i) {
  const li = elemento('li'), id = `conta-${i}`;
  const usam = lista.filter((a) => g.ligacoes.some(({ conta }) => quemUsa(conta).includes(a)));
  const b = elemento('button', undefined, 'linha linha-conta'); b.type = 'button'; b.dataset.conta = g.chave; b.setAttribute('aria-controls', id);
  const [marcas, txt] = miolo(g);
  const rostos = rostosDe(usam);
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

function semLeitura() {
  const li = elemento('li', undefined, 'conexoes-vazio');
  if (leitura === 'so-dono') { li.textContent = 'Só o dono vê as contas conectadas do escritório.'; return li; }
  const b = elemento('button', 'Tentar de novo', 'acao'); b.type = 'button';
  b.addEventListener('click', async () => { b.disabled = true; await atualizar(); ul.querySelector('button:not([disabled]), a[href]')?.focus(); });
  li.classList.add('falhou'); li.append(elemento('span', 'Não consegui ler as contas agora.'), b);
  return li;
}

function desenhar() {
  if (leitura) { aberta = null; ul.replaceChildren(semLeitura()); return; }
  const grupos = porEmail(itens);
  if (aberta && !grupos.some((g) => g.chave === aberta)) aberta = null;
  const apps = soApps.map((item, i) => {
    const usam = quemUsa(item);
    return linhaDoApp(item, grupos.length + i, usam.length ? rostosDe(usam) : null);
  });
  ul.replaceChildren(...(grupos.length || apps.length ? [...grupos.map((g, i) => linha(g, i)), ...apps] : [elemento('li', 'Nenhum app conectado ainda. Escolha um na lista de apps.', 'conexoes-vazio')]));
  document.getElementById('conta-conectados').textContent = grupos.length + apps.length || '';
  if (catalogo && !caixa.contains(document.activeElement)) desenharCatalogo();
}

// ---- catálogo ----
const MAIS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
let catalogo = null, termo = '', composioLigada = null, escolhida = POPULARES; // escolhida: a pílula de categoria
const caixa = document.getElementById('catalogo'), pilulas = document.getElementById('pilulas'), avisoCat = document.getElementById('catalogo-aviso'), filtro = document.getElementById('filtro');
const dialogo = document.getElementById('ligar');
const ligar = criarLigarApp({ api, aoLigar: () => atualizar(), embutido: true, aoFechar: () => dialogo.close() });
dialogo.append(ligar);
document.getElementById('fechar-ligar').addEventListener('click', () => dialogo.close());
dialogo.addEventListener('click', (e) => { if (e.target === dialogo) dialogo.close(); });
// Abre o diálogo e roda o passo no mesmo clique: o login abre uma aba nova, e o navegador só deixa dentro do clique.
const abrirLigar = (passo) => { if (!dialogo.open) dialogo.showModal(); passo(); };
document.getElementById('personalizado').addEventListener('click', () => abrirLigar(() => ligar.manual()));

const ligados = () => new Set([...itens.map((f) => f.toolkit), ...soApps.map((f) => f.toolkit ?? f.id)]);
const marcaDoApp = (a) => `/marcas/composio/${a.id}.svg`;

// A logo vem do servidor (a CSP não deixa buscar fora); sem logo, a inicial na pastilha.
function chipDoApp(a) {
  const chip = elemento('span', undefined, 'app-chip'), img = document.createElement('img');
  img.src = marcaDoApp(a); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
  img.addEventListener('error', () => { chip.classList.add('sem-logo'); chip.textContent = a.nome.charAt(0).toUpperCase(); }, { once: true });
  chip.append(img);
  return chip;
}

function linhaApp(a, ja) {
  const li = elemento('li', undefined, 'app'), txt = elemento('div', undefined, 'app-txt'), desc = elemento('span', a.descricao, 'app-desc');
  if (a.descricao) desc.title = a.descricao;
  txt.append(elemento('strong', a.nome), desc);
  li.append(chipDoApp(a), txt);
  if (ja.has(a.id)) li.append(elemento('span', 'Conectado', 'app-ja'));
  else {
    const b = elemento('button', undefined, 'app-conectar'); b.type = 'button'; b.innerHTML = MAIS; b.append(elemento('span', 'Conectar'));
    b.setAttribute('aria-label', `Conectar ${a.nome}`);
    b.addEventListener('click', () => abrirLigar(() => ligar.ligar({ ...a, marca: marcaDoApp(a) })));
    li.append(b);
  }
  return li;
}

const procurarFora = () => { const nome = filtro.value.trim(); if (nome.length >= 2) abrirLigar(() => ligar.procurar(nome)); };

// Pílulas: "Populares" e cada categoria. Buscando, a busca vale para o catálogo todo e nenhuma pílula fica marcada.
function desenharPilulas() {
  const buscando = Boolean(normalizar(termo));
  pilulas.replaceChildren(...categoriasDoCatalogo(catalogo).map((c) => {
    const b = elemento('button', c, 'pilula'); b.type = 'button'; b.dataset.categoria = c;
    b.setAttribute('aria-pressed', String(!buscando && c === escolhida));
    b.addEventListener('click', () => {
      escolhida = c;
      if (termo) filtro.value = termo = '';
      desenharCatalogo();
      const nova = pilulas.querySelector(`[data-categoria="${CSS.escape(c)}"]`);
      nova?.focus(); nova?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return b;
  }));
  pilulas.hidden = !catalogo.length;
  const borda = () => pilulas.classList.toggle('transborda', pilulas.scrollLeft + pilulas.clientWidth < pilulas.scrollWidth - 4);
  requestAnimationFrame(borda);
  if (!pilulas.dataset.ouve) { pilulas.dataset.ouve = '1'; pilulas.addEventListener('scroll', borda, { passive: true }); addEventListener('resize', borda); }
}

function desenharCatalogo() {
  if (!catalogo || composioLigada !== true) return; // sem Composio (ou antes de saber) a tela é só o primeiro passo: nada de pedir as logos
  desenharPilulas();
  const { grupos, cabecalhos } = vistaDoCatalogo(catalogo, { termo, categoria: escolhida }), ja = ligados();
  if (!grupos.length) {
    const vazio = elemento('div', undefined, 'catalogo-vazio'), b = elemento('button', `Procurar “${filtro.value.trim()}” no catálogo completo`, 'acao');
    b.type = 'button'; b.addEventListener('click', procurarFora);
    vazio.append(elemento('p', catalogo.length ? `Nenhum app com “${filtro.value.trim()}” nesta lista.` : 'A lista de apps não carregou.'), b);
    b.hidden = filtro.value.trim().length < 2;
    caixa.replaceChildren(vazio);
    return;
  }
  caixa.replaceChildren(...grupos.map((g) => {
    const sec = elemento('section', undefined, 'categoria'), id = `cat-${normalizar(g.categoria).replaceAll(' ', '-')}`;
    const ul = elemento('ul', undefined, 'catalogo-grade');
    ul.append(...g.apps.map((a) => linhaApp(a, ja)));
    if (cabecalhos) {
      const h = elemento('h3'); h.id = id;
      h.append(`${g.categoria} `, elemento('span', String(g.apps.length), 'loja-conta'));
      ul.setAttribute('aria-labelledby', id); sec.append(h);
    } else ul.setAttribute('aria-label', g.categoria === POPULARES ? 'Apps populares' : `Apps de ${g.categoria}`);
    ul.classList.toggle('populares', !cabecalhos && g.categoria === POPULARES);
    sec.append(ul);
    return sec;
  }));
}

filtro.addEventListener('input', () => { termo = filtro.value; desenharCatalogo(); });
filtro.addEventListener('keydown', (e) => { if (e.key === 'Escape' && filtro.value) { e.preventDefault(); filtro.value = termo = ''; desenharCatalogo(); } });
// Enter sem nada na lista: procura no catálogo completo da Composio, como a busca antiga.
document.getElementById('busca').addEventListener('submit', (e) => { e.preventDefault(); if (catalogo && !filtrarApps(catalogo, termo).length) procurarFora(); });

async function lerCatalogo() {
  try {
    const r = await fetch('/api/composio/apps', { cache: 'no-store' });
    if (r.status === 403) { document.querySelector('.catalogo').hidden = true; return; } // colaborador não liga apps do escritório
    if (!r.ok) throw new Error();
    catalogo = (await r.json()).apps ?? [];
    ensinarNomes(catalogo);
  } catch {
    catalogo = [];
    avisoCat.textContent = 'Não consegui carregar a lista de apps. Digite o nome e aperte Enter para procurar no catálogo completo.';
  }
  caixa.removeAttribute('aria-busy');
  desenhar(); // os nomes do catálogo valem também para a lista de conectados
}

// Sem a Composio ligada a página é só o cartão do primeiro passo; ligou, volta a tela normal.
const passo = document.getElementById('passo'), duas = document.getElementById('tela'), aviso = document.getElementById('aviso');
function mostrarPasso(sim) {
  if (sim && !passo.querySelector('.passo-composio')) {
    const h1 = document.createElement('h1'); h1.textContent = 'Conexões';
    passo.append(h1, criarPassoComposio({ api, aoLigar: async ({ aviso: a } = {}) => { await atualizar(); aviso.textContent = a ?? ''; aviso.hidden = !a; } }));
  }
  if (!sim) passo.replaceChildren();
  passo.hidden = !sim; duas.hidden = sim;
  // O WhatsApp não depende da Composio: sem ela, vem logo abaixo do primeiro passo.
  if (sim) passo.after(whatsapp.elemento); else document.querySelector('aside').append(whatsapp.elemento);
}
const whatsapp = criarWhatsappPessoal({ api, aoMudar: () => {} });

function aplicar({ todas, leitura: l, composio }, { soSeMudou } = {}) {
  composioLigada = composio;
  mostrarPasso(!composio);
  if (!composio) return;
  // Releitura em segundo plano (voltar à aba) que falha não troca a lista boa pelo erro.
  if (soSeMudou && l && !leitura) return;
  leitura = l;
  ({ itens, soApps } = separarConexoes(todas));
  desenhar();
}
async function atualizar(opcoes) { aplicar(await conexoes(), opcoes); }

// O dado novo da rede só redesenha se ninguém está digitando num painel de contas aberto.
const digitando = () => ul.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
const ja = {};
lerCatalogo(); // corre junto com as contas: a primeira leitura da lista da Composio pode levar uns segundos
await esperarTela(async () => {
  // O WhatsApp pessoal lê o estado na rede (QR e conexão não podem vir do guardado), junto com as outras leituras.
  const zap = whatsapp.atualizar();
  const [l, c] = await Promise.all([
    agentes((u) => pegarRapido(u, async (r) => { ja.agentes = true; lista = await lerAgentes(r).catch(() => lista); if (!digitando()) desenhar(); })),
    conexoes((u) => pegarRapido(u, async (r) => { ja.conexoes = true; if (!digitando()) aplicar(await lerConexoes(r), { soSeMudou: true }); })),
  ]);
  if (!ja.agentes) lista = l;
  if (!ja.conexoes) aplicar(c); else desenhar();
  await zap;
});
// OAuth feito em outra aba: ao voltar para esta, lê de novo.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizar({ soSeMudou: true }); });
window.addEventListener('focus', () => atualizar({ soSeMudou: true }));
