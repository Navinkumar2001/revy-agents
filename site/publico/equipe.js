// Tela Equipe: a Revy em cima, os outros numa lista, uma linha cada um (GET /api/agentes, só o dono), e o que espera o "sim" (GET /api/aprovacoes/pendentes).
import { tx, txHtml } from './idioma.mjs';
import { avatarHtml, ajustarAvatares, FAZ_REVY, PERSONAGENS } from '/personagens.mjs';
import { decidirPedido, urlDaConversa, tituloDoPedido, quemDecide, linhasDoPedido } from '/decidir-aprovacao.mjs';
import { eventosDoPedido, rotulosDoPedido } from '/pedido-rotulos.mjs';
import { abrirReview, temReview } from '/review-popup.mjs';
import { linkDaPR } from '/link-pr.mjs';
import { esperarTela, ocupar } from '/espera.mjs';
import { organizar, resumo } from '/equipe-lista.mjs';
import { linkSeguro } from '/sino-itens.mjs';
import { pegarRapido, csrfDaRede } from '/pegar-rapido.mjs';
import { lerJunto } from '/leitura-junta.mjs';
import { trabalhandoPorAgente } from '/barra-lista.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SO_REVY = [{ id: 'revy', nome: tx('Revy'), personagem: 'revy', faz: tx(FAZ_REVY), contas: [] }];

const ENGRENAGEM = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z"/><circle cx="12" cy="12" r="3"/></svg>';

const SETA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
const MAIS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const cor = (a) => `cor-${PERSONAGENS.includes(a.personagem) ? a.personagem : 'revy'}`;

// Uma linha por agente (a Revy, maior, em cima): rosto, nome e papel, a última mensagem, o estado e a hora (a Revy, sem papel nem hora). O link
// da conversa e o da engrenagem são irmãos, nunca um dentro do outro. Pedido esperando vence "Trabalhando" (pintarTrabalho só liga a classe).
function linha(a, n, { destaque = false, configurar = true, agora }) {
  const r = resumo(a, agora);
  const papel = !destaque && typeof a.papel === 'string' && a.papel ? `<span class="eq-papel">${esc(a.papel)}</span>` : '';
  const estado = n
    ? txHtml`<span class="eq-cracha"><span class="eq-conta" aria-hidden="true">${n}</span><span class="so-leitor">${n} ${n === 1 ? tx('pedido esperando') : tx('pedidos esperando')} você</span></span><span class="eq-diz" aria-hidden="true">${tx('Esperando você')}</span>`
    : `<span class="eq-trabalha"><span class="eq-diz">${tx('Trabalhando')}</span></span>`;
  const hora = r.hora && !destaque ? `<time class="eq-hora" datetime="${esc(r.quando)}">${esc(r.hora)}</time>` : '';
  const engrenagem = configurar ? txHtml`<a class="eq-config" href="/agente?id=${encodeURIComponent(a.id)}" aria-label="Configurar ${esc(a.nome)}" title="Configurar">${ENGRENAGEM}</a>` : '';
  const dentro = `<a class="eq-link" href="/conversa?agente=${encodeURIComponent(a.id)}">${avatarHtml(a, destaque ? 80 : 46, 'deco')}<span class="eq-nome"><b>${esc(a.nome)}</b>${papel}</span><span class="eq-previa">${esc(r.texto)}</span><span class="eq-estado">${estado}</span>${hora}</a>${engrenagem}`;
  return destaque ? `<div class="eq-item eq-revy ${cor(a)}" data-id="${esc(a.id)}">${dentro}</div>` : `<li class="eq-item ${cor(a)}" data-id="${esc(a.id)}">${dentro}</li>`;
}

// Sem nenhum agente além da Revy, a lista convida a criar o primeiro (só o dono cria).
const CONVITE = txHtml`<a class="eq-criar" href="/agentes/novo"><span class="eq-criar-ico">${MAIS}</span><b>Criar um agente</b></a>`;
const ERRO = txHtml('<div class="eq-erro" role="alert"><p>Não deu para carregar a equipe.</p><button type="button" class="acao pri" id="eq-de-novo">Tentar de novo</button></div>');

// Duas partes: a Revy em cima e os outros na lista (soltos primeiro, sem título, depois os grupos). `medidas` diz quantas
// linhas, partes e títulos há: o CSS divide a altura da janela por elas (equipe.css, --lh).
function listaHtml(agentes, contagem, agora, { configurar, falhou }) {
  const { revy, soltos, grupos } = organizar(agentes);
  const l = (a, extra) => linha(a, contagem[a.id] || 0, { configurar, agora, ...extra });
  const lista = (soltos.length ? `<ul class="eq-lista">${soltos.map((a) => l(a)).join('')}</ul>` : '')
    + grupos.map((g, i) => `<section class="eq-grupo" aria-labelledby="eq-g${i}"><h2 id="eq-g${i}">${esc(g.nome)}</h2><ul class="eq-lista">${g.agentes.map((a) => l(a)).join('')}</ul></section>`).join('');
  return {
    revy: revy ? l(revy, { destaque: true }) : '', time: falhou ? ERRO : lista || (configurar ? CONVITE : ''),
    medidas: { linhas: Math.max(1, agentes.length - 1), partes: grupos.length + (soltos.length ? 1 : 0), titulos: grupos.length },
  };
}

// As três leituras abrem do guardado (pegar-rapido.mjs) e, se a rede trouxer outra coisa, `aoAtualizar` recebe o novo.
// `ler(resposta)` vira o valor da tela; falha de rede é `falha`.
async function leitura(url, ler, falha, aoAtualizar) {
  try { return await ler(await pegarRapido(url, (r) => ler(r).catch(() => falha).then(aoAtualizar))); } catch {}
  return falha;
}
// 403 é o colaborador (vê só a Revy); outra falha é erro de leitura, que a lista mostra com "Tentar de novo".
const agentes = (aoAtualizar = () => {}) => leitura('/api/agentes', async (r) => {
  if (r.ok) return { lista: (await r.json()).agentes, falhou: false };
  return { lista: SO_REVY, falhou: r.status !== 403 };
}, { lista: SO_REVY, falhou: true }, aoAtualizar);

const pendentes = (aoAtualizar) => leitura('/api/aprovacoes/pendentes', async (r) => {
  if (r.ok) return (await r.json()).aprovacoes.filter((p) => p.expira > Date.now());
  return [];
}, [], aoAtualizar);

// Cards do Desenvolvedor que esperam o dono. Módulo desligado (404), colaborador (403) ou rede fora: nada a mostrar.
const esperandoCards = (aoAtualizar) => leitura('/api/esteira/esperando', async (r) => (r.ok ? (await r.json()).itens ?? [] : []), [], aoAtualizar);
const VAZIO = txHtml('<div class="vazio"><span class="vazio-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span><p class="nada">Nada esperando por você.</p></div>');
const FRASE_CARD = { aprovar: tx('Aprovar spec'), pergunta: tx('Responder pergunta'), travou: tx('Travou'), conferir: tx('Conferir no ar'), comentario: tx('Comentário na PR') };

function quando(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? tx('agora') : m < 60 ? tx`há ${m} min` : tx`há ${Math.round(m / 60)} h`;
}

// O csrf nunca vem do guardado: é o da rede (pegar-rapido.mjs).
const pegarCsrf = csrfDaRede;

// Sem modelo conectado a equipe abre igual, mas o painel diz o que falta em vez de falhar na primeira conversa.
{
  const avisar = async (r) => {
    try {
      const dados = await r.json();
      const aviso = document.getElementById('sem-modelo'), texto = dados.agente?.aviso;
      if (!aviso) return;
      aviso.textContent = texto ?? ''; aviso.hidden = !texto;
      // Como no chat: o botão abre o assistente no passo que resolve (só o dono recebe avisoPasso).
      const passo = dados.agente?.avisoPasso;
      if (texto && ['claude', 'deepseek'].includes(passo)) { const a = document.createElement('a'); a.className = 'aviso-acao'; a.href = `/configuracoes?passo=${passo}`; a.textContent = tx('Conectar'); aviso.append(' ', a); }
    } catch {}
  };
  pegarRapido('/api/agente', avisar).then(avisar).catch(() => {});
}

const time = document.getElementById('equipe'), paginaRevy = document.getElementById('revy'), espera = document.getElementById('espera');
const ladoEspera = espera.closest('aside'), ossoTime = time.querySelector('.osso-tela').cloneNode(true);
// O que chega da rede depois do guardado entra aqui e a tela se redesenha. A rede pode chegar antes das outras
// leituras: aí o valor novo fica (`ja`) e o desenho espera a tela ficar pronta.
let lista, falhou, abertas, doQuadro, pronto = false;
const ja = {};
const novo = (k, f) => (v) => { ja[k] = true; f(v); if (pronto) { receber(); desenhar(); } };
const [primeira, todas, cards] = await esperarTela(() => Promise.all([
  agentes(novo('agentes', (v) => { ({ lista, falhou } = v); })),
  pendentes(novo('pendentes', (v) => { abertas = v; })),
  esperandoCards(novo('cards', (v) => { doQuadro = v; })),
]));
if (!ja.agentes) ({ lista, falhou } = primeira);
if (!ja.pendentes) abertas = todas;
if (!ja.cards) doQuadro = cards;
let porId, soColaborador;
// Só o dono cria agente (e configura). Sem nenhum além da Revy, o convite da lista é o botão, e o do topo some.
function receber() {
  porId = Object.fromEntries(lista.map((a) => [a.id, a]));
  soColaborador = lista === SO_REVY;
  document.getElementById('novo-agente').hidden = soColaborador || lista.length < 2;
}
receber();
const dono = (p) => p.agente || 'revy';
// Os cards do quadro são do agente da esteira (o Desenvolvedor): contam no crachá dele e levam o rosto dele.
const daEsteira = () => lista.find((a) => a.esteira !== undefined);

// Quem tem turno em curso: a mesma leitura da barra lateral, sem redesenhar a lista (o foco fica onde está).
let trabalhando = new Set();
function pintarTrabalho() { for (const e of document.querySelectorAll('.eq-item')) e.classList.toggle('trabalhando', trabalhando.has(e.dataset.id)); }
async function lerTrabalho() {
  if (document.hidden) return;
  try { const r = await lerJunto('/api/agente/andamento'); if (r.ok) { trabalhando = trabalhandoPorAgente((await r.json()).andamento); pintarTrabalho(); } } catch { /* sem rede: fica como estava */ }
}

function desenhar() {
  const contagem = {}, dev = daEsteira();
  for (const p of abertas) contagem[dono(p)] = (contagem[dono(p)] || 0) + 1;
  const cards = doQuadro.filter((i) => i && FRASE_CARD[i.tipo]);
  if (dev && cards.length) contagem[dev.id] = (contagem[dev.id] || 0) + cards.length;
  const html = listaHtml(lista, contagem, new Date(), { configurar: !soColaborador, falhou });
  paginaRevy.innerHTML = html.revy; time.innerHTML = html.time;
  for (const [k, v] of Object.entries(html.medidas)) time.style.setProperty(`--${k}`, v);
  pintarTrabalho();
  const cardsEsperando = cards.map((i) => {
    const a = document.createElement('a');
    a.className = `aviso card-esperando${dev ? ` ${cor(dev)}` : ' sem-rosto'}`; const link = linkSeguro(i.link); a.href = link ?? `/conversa?abrir=${encodeURIComponent(i.conversa ?? '')}`;
    const q = document.createElement('div'); q.className = 'q';
    if (dev) {
      a.insertAdjacentHTML('beforeend', avatarHtml(dev, 44, 'deco'));
      const quem = document.createElement('div'), nome = document.createElement('strong');
      quem.className = 'quem'; nome.textContent = dev.nome; quem.append(nome); q.append(quem);
    }
    const frase = i.tipo === 'aprovar' && i.comTela === true ? tx('Aprovar spec e tela') : FRASE_CARD[i.tipo];
    const p = document.createElement('p'); p.textContent = `${frase}: ${i.titulo ?? ''}`;
    const ir = document.createElement('span'); ir.className = 'ir'; ir.innerHTML = link ? tx`Abrir a tarefa${SETA}` : tx`Abrir conversa${SETA}`;
    q.append(p, ir); a.append(q); return a;
  });
  espera.innerHTML = abertas.length ? abertas.map((p) => {
    const a = porId[dono(p)] ?? { id: 'revy', nome: tx('Agente apagado'), personagem: 'revy' };
    const alheio = Boolean(p.aprovador); // pedido de um colaborador: quem decide é o dono, e ele não abre a conversa do outro (o do agente delegado, `delegado`, também não tem conversa aberta aqui)
    const aguarda = alheio && soColaborador; // o colaborador vê o próprio pedido; decidir daria 403
    const titulo = tituloDoPedido(p, a.nome);
    const { sim, nao } = rotulosDoPedido(p);
    const acoes = aguarda ? txHtml`<small>Esperando ${esc(quemDecide(p))} decidir</small>` : `<button type="button" class="acao pri" data-id="${esc(p.id)}" data-d="aceitar">${esc(sim)}</button>${eventosDoPedido(p).map((e) => `<button type="button" class="acao" data-id="${esc(p.id)}" data-d="aceitar" data-e="${esc(e.evento)}">${esc(e.rotulo)}</button>`).join('')}<button type="button" class="acao" data-id="${esc(p.id)}" data-d="recusar">${esc(nao)}</button>`;
    const conversa = aguarda || alheio || p.caminho === 'delegado' ? '' : txHtml`<a class="acao fantasma" href="${esc(urlDaConversa(p))}">Abrir conversa</a>`;
    // Review: o cartão diz só de qual PR é; o texto e as decisões ficam no pop-up (os botões seguem na linha, escondidos,
    // e o rodapé do pop-up clica neles). Sem "Abrir conversa": a rotina não tem conversa que explique o review.
    if (temReview(p) && !aguarda) {
      const linhas = new Map(linhasDoPedido(p));
      const n = Number(linhas.get('Comentários'));
      const resumo = [linhas.get('PR'), Number.isInteger(n) && n > 0 ? tx`${n} ${n === 1 ? tx('comentário') : tx('comentários')} no código` : null].filter(Boolean).join(', ');
      const ocultos = acoes.replace(/<button /g, '<button hidden ');
      // O link da PR só do repositório e do número guardados (link-pr.mjs), em texto ao lado do "Ver review".
      const pr = linkDaPR(p.review?.slug, p.review?.numero);
      const github = pr ? txHtml`<a class="acao fantasma" href="${esc(pr)}" target="_blank" rel="noopener noreferrer">Abrir no GitHub</a>` : '';
      return txHtml`<section class="aviso ${cor(a)}" aria-label="Pedido de ${esc(a.nome)}">${avatarHtml(a, 44)}<div class="q"><div class="quem"><strong>${esc(a.nome)}</strong><small>${quando(p.criado)}</small></div><p>${esc(titulo)}</p>${resumo ? `<small class="pedido-resumo">${esc(resumo)}</small>` : ''}${typeof p.review?.explicacao === 'string' && p.review.explicacao.trim() ? `<p class="pedido-explica">${esc(p.review.explicacao)}</p>` : ''}<div class="acoes"><button type="button" class="acao pri" data-ver="${esc(p.id)}">Ver review</button>${github}${ocultos}</div></div></section>`;
    }
    return txHtml`<section class="aviso ${cor(a)}" aria-label="Pedido de ${esc(a.nome)}">${avatarHtml(a, 44)}<div class="q"><div class="quem"><strong>${esc(a.nome)}</strong><small>${quando(p.criado)}</small></div><p>${esc(titulo)}</p>${linhasDoPedido(p).length ? `<dl class="pedido-linhas">${linhasDoPedido(p).map(([r, v]) => `<dt>${esc(r)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}${temReview(p) && !aguarda ? txHtml`<button type="button" class="ver-review" data-ver="${esc(p.id)}">Ver review</button>` : ''}<div class="acoes">${acoes}${conversa}</div></div></section>`;
  }).join('') : (cardsEsperando.length ? '' : VAZIO);
  espera.append(...cardsEsperando);
  const total = abertas.length + cardsEsperando.length, n = document.getElementById('espera-n');
  n.hidden = !total; n.textContent = total; n.setAttribute('aria-label', `${total} ${total === 1 ? tx('pedido') : tx('pedidos')}`);
  ladoEspera.classList.toggle('quieto', !total);
  ajustarAvatares();
}
desenhar();
pronto = true;
lerTrabalho();
setInterval(lerTrabalho, 20_000);
document.addEventListener('visibilitychange', lerTrabalho);

// Erro de leitura: "Tentar de novo" lê a equipe outra vez, com o esqueleto no lugar enquanto espera.
time.addEventListener('click', async (ev) => {
  if (!ev.target.closest('#eq-de-novo')) return;
  time.prepend(ossoTime.cloneNode(true)); time.setAttribute('aria-busy', 'true');
  ({ lista, falhou } = await esperarTela(agentes));
  receber(); desenhar();
});

// "Ver review": o pop-up com o texto inteiro; o rodapé clica os botões da linha, que caem no handler abaixo.
espera.addEventListener('click', (ev) => {
  const ver = ev.target.closest('button[data-ver]'); if (!ver) return;
  const id = ver.dataset.ver, pedido = abertas.find((p) => p.id === id); if (!pedido) return;
  const daLinha = () => [...espera.querySelectorAll('.acoes button[data-id]')].filter((x) => x.dataset.id === id);
  abrirReview(pedido, { de: ver, botoes: daLinha });
});
espera.addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-id]'); if (!b) return;
  // Decidido no pop-up do review, o botão da linha está escondido: quem mostra a espera é o "Ver review".
  const visivel = b.hidden ? b.closest('.acoes').querySelector('button[data-ver]') ?? b : b;
  ocupar(visivel, tx('Enviando…'), () => decidir(b));
});
async function decidir(b) {
  const irmaos = b.closest('.acoes').querySelectorAll('button'); irmaos.forEach((x) => { x.disabled = true; });
  const q = b.closest('.q'); q.querySelector('.erro')?.remove();
  const falhou = (texto) => { irmaos.forEach((x) => { x.disabled = false; }); const e = document.createElement('span'); e.className = 'erro'; e.setAttribute('role', 'alert'); e.textContent = texto; q.append(e); };
  try {
    const pedido = abertas.find((p) => p.id === b.dataset.id);
    const r = await decidirPedido(pedido ?? { id: b.dataset.id }, b.dataset.d, pegarCsrf, b.dataset.e);
    if (r.navegou) return; // pedido do painel: a conversa decide e o agente retoma lá
    if (!r.ok) return falhou(r.erro || tx('Não foi possível concluir.'));
    abertas = abertas.filter((p) => p.id !== b.dataset.id); desenhar();
  } catch { falhou(tx('O painel não respondeu.')); }
}
