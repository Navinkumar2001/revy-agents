// Tela Conexões: o catálogo de apps da Composio por categoria (GET /api/composio/apps), com busca que filtra na hora; sem
// resultado, a busca cai no catálogo completo (ligar-app.mjs). "Conectar" e "Adicionar personalizado" abrem o mesmo
// ligar-app.mjs num diálogo. O que já está conectado (GET /api/estado) só marca o app como "Conectado": quem usa cada
// conta, renomear e remover ficam no Mapa. O WhatsApp pessoal é o app "WhatsApp" do catálogo e abre no seu diálogo.
import { tx } from './idioma.mjs';
import { lerJson } from './resposta.mjs';
import { criarLigarApp } from '/ligar-app.mjs';
import { esperarTela } from '/espera.mjs';
import { criarPassoComposio } from '/composio-passo.mjs';
import { elemento, separarConexoes } from '/contas-lista.mjs';
import { pegarRapido, csrfDaRede } from '/pegar-rapido.mjs';
import { filtrarApps, normalizar, vistaDoCatalogo, categoriasDoCatalogo, POPULARES } from '/catalogo-apps.mjs';
import { ensinarNomes } from '/nomes-contas.mjs';
import { criarWhatsappPessoal } from '/whatsapp-pessoal.mjs';
import { pronto as prontoDaConfig, partesDoGithub } from '/configuracoes-modelo.mjs';

async function api(rota, corpo) {
  const token = await csrfDaRede();
  const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': token }, body: JSON.stringify(corpo || {}) });
  if (r.status === 401) { location.href = '/entrar'; throw new Error(tx('Sessão encerrada.')); }
  const j = await lerJson(r);
  if (!r.ok) throw new Error(j.erro);
  return j;
}

// Abrindo a página, a leitura vem do guardado (pegar-rapido.mjs) e o dado novo da rede chega por `aoAtualizar`;
// depois de abrir (voltar à aba, ligar), a leitura é sempre da rede.
const daRede = (url) => fetch(url, { cache: 'no-store' });

// `leitura`: null quando leu; 'so-dono' no 403 (colaborador não lê as contas do escritório); 'falhou' em erro ou rede fora.
async function lerConexoes(r) {
  try {
    if (r.ok) { const e = await r.json(); return { todas: e.conexoes ?? [], leitura: null, composio: e.composioLigada !== false }; }
    return { todas: [], leitura: r.status === 403 ? 'so-dono' : 'falhou', composio: true };
  } catch { return { todas: [], leitura: 'falhou', composio: true }; }
}
async function conexoes(ler = daRede) {
  try { return await lerConexoes(await ler('/api/estado')); } catch { return { todas: [], leitura: 'falhou', composio: true }; }
}

let itens = [], soApps = [], leitura = null;
const soDono = document.getElementById('so-dono');

// ---- catálogo ----
const MAIS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
let catalogo = null, termo = new URLSearchParams(location.search).get('app')?.slice(0, 40) ?? '', composioLigada = null, escolhida = POPULARES; // escolhida: a pílula de categoria
const caixa = document.getElementById('catalogo'), pilulas = document.getElementById('pilulas'), avisoCat = document.getElementById('catalogo-aviso'), filtro = document.getElementById('filtro');
filtro.value = termo; // /conexoes?app=github (o "Reconectar" do Monitor) abre com o app já na busca
const dialogo = document.getElementById('ligar');
const ligar = criarLigarApp({ api, aoLigar: () => atualizar(), embutido: true, aoFechar: () => dialogo.close() });
dialogo.append(ligar);
document.getElementById('fechar-ligar').addEventListener('click', () => dialogo.close());
dialogo.addEventListener('click', (e) => { if (e.target === dialogo) dialogo.close(); });
// Abre o diálogo e roda o passo no mesmo clique: o login abre uma aba nova, e o navegador só deixa dentro do clique.
const abrirLigar = (passo) => { if (!dialogo.open) dialogo.showModal(); passo(); };
document.getElementById('personalizado').addEventListener('click', () => abrirLigar(() => ligar.manual()));

// O GitHub são dois acessos à mesma conta (o do Desenvolvedor e o dos agentes, pela Composio), conectados juntos no passo
// GitHub de Configurações. Aqui o app mostra o mesmo estado e leva até lá. Sem a leitura (`null`), fica como os outros apps.
const GH = 'github', PASSO_GH = '/configuracoes#github';
let github = null;
async function lerGithub() {
  try {
    const r = await daRede('/api/configuracoes/github');
    if (r.ok) github = await r.json();
    else if (r.status === 403 || r.status === 404) github = null;
  } catch { /* rede fora: fica a última leitura */ }
}
function acaoDoGithub(a) {
  const pronto = prontoDaConfig(GH, github), { dev, agentes } = partesDoGithub(github);
  const parte = !pronto && (dev === 'pronto' || agentes === 'pronto');
  const link = elemento('a', undefined, pronto ? 'app-ja' : 'app-conectar'); link.href = PASSO_GH;
  if (pronto) { link.textContent = tx('Conectado'); link.setAttribute('aria-label', tx`${a.nome} conectado: ver o Desenvolvedor e os agentes`); }
  else { link.innerHTML = MAIS; link.append(elemento('span', parte ? tx('Completar') : tx('Conectar'))); link.setAttribute('aria-label', tx`${parte ? tx('Completar') : tx('Conectar')} ${a.nome}: Desenvolvedor e agentes`); }
  // A linha do app é estreita: o que falta, curto (o passo de Configurações explica cada acesso).
  return { link, desc: parte ? (dev === 'pronto' ? tx('Falta: agentes') : tx('Falta: Desenvolvedor')) : null };
}

const ligados = () => new Set([...itens.map((f) => f.toolkit), ...soApps.map((f) => f.toolkit ?? f.id)]);
// Onde há WhatsApp pessoal, o "WhatsApp" do catálogo é ele: o número da própria pessoa, não a API da Composio.
const ZAP = 'whatsapp', DESC_ZAP = tx('Seu número: os agentes que você escolher leem e respondem as suas conversas.');
const marcaDoApp = (a) => `/marcas/composio/${a.id}.svg`;

// A logo vem do servidor (a CSP não deixa buscar fora); sem logo, a inicial na pastilha.
function chipDoApp(a) {
  const chip = elemento('span', undefined, 'app-chip'), img = document.createElement('img');
  img.src = marcaDoApp(a); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
  img.addEventListener('error', () => { chip.classList.add('sem-logo'); chip.textContent = a.nome.charAt(0).toUpperCase(); }, { once: true });
  chip.append(img);
  return chip;
}

function linhaApp(app, ja) {
  const zap = app.id === ZAP && whatsapp.situacao() !== null;
  const a = zap ? { ...app, nome: 'WhatsApp', descricao: DESC_ZAP } : app;
  const gh = app.id === GH && github ? acaoDoGithub(app) : null;
  const li = elemento('li', undefined, zap ? 'app app-zap' : 'app'), txt = elemento('div', undefined, 'app-txt'), desc = elemento('span', gh?.desc ?? a.descricao, 'app-desc');
  if (gh?.desc ?? a.descricao) desc.title = gh?.desc ?? a.descricao;
  txt.append(elemento('strong', a.nome), desc);
  li.append(chipDoApp(a), txt);
  if (gh) li.append(gh.link);
  else if (zap && whatsapp.situacao() === 'ligada') {
    const b = elemento('button', tx('Conectado'), 'app-ja'); b.type = 'button';
    b.setAttribute('aria-label', tx('WhatsApp conectado: escolher agentes ou desconectar'));
    b.addEventListener('click', abrirZap);
    li.append(b);
  } else if (zap) {
    const b = elemento('button', undefined, 'app-conectar'); b.type = 'button'; b.innerHTML = MAIS; b.append(elemento('span', tx('Conectar')));
    b.setAttribute('aria-label', tx('Conectar WhatsApp'));
    b.addEventListener('click', abrirZap);
    li.append(b);
  } else if (ja.has(a.id)) li.append(elemento('span', tx('Conectado'), 'app-ja'));
  else {
    const b = elemento('button', undefined, 'app-conectar'); b.type = 'button'; b.innerHTML = MAIS; b.append(elemento('span', tx('Conectar')));
    b.setAttribute('aria-label', tx`Conectar ${a.nome}`);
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

// Leituras que chegam sem mudar nada não refazem a lista: trocar os botões no meio de um clique o perde.
let vistaDesenhada = '';
function desenharCatalogo() {
  if (!catalogo || composioLigada !== true) return; // sem Composio (ou antes de saber) a tela é só o primeiro passo: nada de pedir as logos
  const ja = ligados(), vista = JSON.stringify([catalogo.length, termo, escolhida, [...ja].sort(), whatsapp.situacao(), github && partesDoGithub(github)]);
  if (vista === vistaDesenhada) return;
  vistaDesenhada = vista;
  caixa.removeAttribute('aria-busy'); // o esqueleto sai com a lista e o que já está conectado, juntos
  desenharPilulas();
  const { grupos, cabecalhos } = vistaDoCatalogo(catalogo, { termo, categoria: escolhida });
  if (!grupos.length) {
    const vazio = elemento('div', undefined, 'catalogo-vazio'), b = elemento('button', tx`Procurar “${filtro.value.trim()}” no catálogo completo`, 'acao');
    b.type = 'button'; b.addEventListener('click', procurarFora);
    vazio.append(elemento('p', catalogo.length ? tx`Nenhum app com “${filtro.value.trim()}” nesta lista.` : tx('A lista de apps não carregou.')), b);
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
    } else ul.setAttribute('aria-label', g.categoria === POPULARES ? tx('Apps populares') : tx`Apps de ${g.categoria}`);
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
    if (r.status === 403) { document.querySelector('.catalogo').hidden = true; soDono.hidden = false; return; } // colaborador não liga apps do escritório
    if (!r.ok) throw new Error();
    catalogo = (await r.json()).apps ?? [];
    ensinarNomes(catalogo);
  } catch {
    catalogo = [];
    avisoCat.textContent = tx('Não consegui carregar a lista de apps. Digite o nome e aperte Enter para procurar no catálogo completo.');
  }
  desenharCatalogo();
}

// Sem a Composio ligada a página é só o cartão do primeiro passo; ligou, volta a tela normal.
const passo = document.getElementById('passo'), duas = document.getElementById('tela'), aviso = document.getElementById('aviso');
function mostrarPasso(sim) {
  if (sim && !passo.querySelector('.passo-composio')) {
    const h1 = document.createElement('h1'); h1.textContent = tx('Conexões');
    passo.append(h1, criarPassoComposio({ api, aoLigar: async ({ aviso: a } = {}) => { await atualizar(); aviso.textContent = a ?? ''; aviso.hidden = !a; } }));
  }
  if (!sim) passo.replaceChildren();
  passo.hidden = !sim; duas.hidden = sim;
  // O WhatsApp não depende da Composio: sem ela, fica ao lado do primeiro passo; com ela, mora no diálogo.
  if (sim) { if (zapDialogo.open) zapDialogo.close(); passo.append(whatsapp.elemento); } else zapDialogo.append(whatsapp.elemento);
}
// Releitura em segundo plano não redesenha o catálogo com o foco dentro dele (o botão sumiria debaixo do teclado).
const redesenhar = () => { if (!caixa.contains(document.activeElement)) desenharCatalogo(); };
const whatsapp = criarWhatsappPessoal({ api, aoMudar: redesenhar });
const zapDialogo = document.getElementById('zap');
function abrirZap() { if (!zapDialogo.open) zapDialogo.showModal(); whatsapp.entrar(); }
document.getElementById('fechar-zap').addEventListener('click', () => zapDialogo.close());
zapDialogo.addEventListener('click', (e) => { if (e.target === zapDialogo) zapDialogo.close(); });
// Fechou: o app mostra o estado novo e o foco volta ao botão dele (o que abriu o diálogo pode ter sido trocado no redesenho).
zapDialogo.addEventListener('close', () => { desenharCatalogo(); caixa.querySelector('.app-zap button')?.focus(); });

function aplicar({ todas, leitura: l, composio }, { soSeMudou } = {}) {
  composioLigada = composio;
  mostrarPasso(!composio);
  if (!composio) return;
  // Releitura em segundo plano (voltar à aba) que falha não troca a lista boa pelo erro.
  if (soSeMudou && l && !leitura) return;
  leitura = l;
  soDono.hidden = leitura !== 'so-dono';
  ({ itens, soApps } = separarConexoes(todas));
  redesenhar();
}
async function atualizar(opcoes) { const [c] = await Promise.all([conexoes(), lerGithub()]); aplicar(c, opcoes); }

const ja = {};
lerCatalogo(); // corre junto com as contas: a primeira leitura da lista da Composio pode levar uns segundos
await esperarTela(async () => {
  // O WhatsApp pessoal lê o estado na rede (QR e conexão não podem vir do guardado), junto com as outras leituras.
  const zap = whatsapp.atualizar().then(redesenhar);
  const gh = lerGithub().then(redesenhar);
  const c = await conexoes((u) => pegarRapido(u, async (r) => { ja.conexoes = true; aplicar(await lerConexoes(r), { soSeMudou: true }); }));
  if (!ja.conexoes) aplicar(c);
  await Promise.all([zap, gh]);
});
// OAuth feito em outra aba: ao voltar para esta, lê de novo.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizar({ soSeMudou: true }); });
window.addEventListener('focus', () => atualizar({ soSeMudou: true }));
