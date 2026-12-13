// Tela Equipe: a lista dos agentes (GET /api/agentes, só o dono) e o que espera o "sim" (GET /api/aprovacoes/pendentes).
import { avatarHtml, ajustarAvatares, FAZ_REVY, PERSONAGENS } from '/personagens.mjs';
import { decidirPedido, urlDaConversa, tituloDoPedido, quemDecide } from '/decidir-aprovacao.mjs';
import { esperarTela } from '/espera.mjs';
import { organizar, resumo } from '/equipe-lista.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SO_REVY = [{ id: 'revy', nome: 'Revy', personagem: 'revy', faz: FAZ_REVY, contas: [] }];

const ENGRENAGEM = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z"/><circle cx="12" cy="12" r="3"/></svg>';

// Uma capa da estante (ou a página da Revy): o link da conversa e o da engrenagem são irmãos, nunca um dentro do outro.
function linha(a, n, { destaque = false, configurar = true, agora }) {
  const r = resumo(a, agora);
  const papel = typeof a.papel === 'string' && a.papel ? `<span class="eq-papel">${esc(a.papel)}</span>` : '';
  const hora = r.hora ? `<time class="eq-hora" datetime="${esc(r.quando)}">${esc(r.hora)}</time>` : '';
  const cracha = n ? `<span class="eq-cracha"><span aria-hidden="true">${n}</span><span class="so-leitor">${n} ${n === 1 ? 'pedido esperando' : 'pedidos esperando'} você</span></span>` : '';
  const engrenagem = configurar ? `<a class="eq-config" href="/agente?id=${encodeURIComponent(a.id)}" aria-label="Configurar ${esc(a.nome)}" title="Configurar">${ENGRENAGEM}</a>` : '';
  return `<${destaque ? 'div' : 'li'} class="eq-item${destaque ? ' eq-revy' : ` cor-${PERSONAGENS.includes(a.personagem) ? a.personagem : 'revy'}`}"><a class="eq-link" href="/conversa?agente=${encodeURIComponent(a.id)}">${avatarHtml(a, destaque ? 240 : 150, 'deco')}<span class="eq-nome"><b>${esc(a.nome)}</b>${papel}</span>${hora}<span class="eq-previa${r.hora ? '' : ' eq-faz'}">${esc(r.texto)}</span>${cracha}${destaque ? '<span class="eq-conversar" aria-hidden="true">Conversar</span>' : ''}</a>${engrenagem}</${destaque ? 'div' : 'li'}>`;
}

// Duas partes: a Revy na página do caderno e os outros em capas na estante (soltos primeiro, depois os grupos).
function listaHtml(agentes, contagem, agora) {
  const { revy, soltos, grupos } = organizar(agentes);
  const l = (a, extra) => linha(a, contagem[a.id] || 0, { configurar: !soColaborador, agora, ...extra });
  return {
    revy: revy ? l(revy, { destaque: true }) : '',
    estante: (soltos.length ? `<ul class="eq-lista">${soltos.map((a) => l(a)).join('')}</ul>` : '')
      + grupos.map((g, i) => `<section class="eq-grupo" aria-labelledby="eq-g${i}"><h2 id="eq-g${i}">${esc(g.nome)}</h2><ul class="eq-lista">${g.agentes.map((a) => l(a)).join('')}</ul></section>`).join(''),
  };
}

async function agentes() {
  try {
    const r = await fetch('/api/agentes', { cache: 'no-store' });
    if (r.ok) return (await r.json()).agentes;
  } catch {}
  return SO_REVY; // colaborador (403) ou rede fora: só a Revy
}

async function pendentes() {
  try {
    const r = await fetch('/api/aprovacoes/pendentes', { cache: 'no-store' });
    if (r.ok) return (await r.json()).aprovacoes.filter((p) => p.expira > Date.now());
  } catch {}
  return [];
}

// Cards do Desenvolvedor que esperam o Gustavo. Módulo desligado (404), colaborador (403) ou rede fora: nada a mostrar.
async function esperandoCards() {
  try {
    const r = await fetch('/api/esteira/esperando', { cache: 'no-store' });
    if (r.ok) return (await r.json()).itens ?? [];
  } catch {}
  return [];
}
const SETA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';
const VAZIO = '<div class="vazio"><span class="vazio-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span><p class="nada">Nada esperando por você.</p><small>Quando um agente precisar de um sim, o pedido aparece aqui.</small></div>';
const FRASE_CARD = { aprovar: 'Aprovar spec', pergunta: 'Responder pergunta', travou: 'Travou', comentario: 'Comentário na PR' };

function quando(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.round(m / 60)} h`;
}

let csrf = null;
async function pegarCsrf() { return csrf || (csrf = (await (await fetch('/api/agente', { cache: 'no-store' })).json()).csrf); }

// Sem modelo conectado a equipe abre igual, mas o painel diz o que falta em vez de falhar na primeira conversa.
(async () => {
  try {
    const dados = await (await fetch('/api/agente', { cache: 'no-store' })).json();
    if (!csrf) csrf = dados.csrf;
    const aviso = document.getElementById('sem-modelo'), texto = dados.agente?.aviso;
    if (aviso && texto) { aviso.textContent = texto; aviso.hidden = false; }
  } catch {}
})();

const equipe = document.getElementById('equipe'), paginaRevy = document.getElementById('revy'), espera = document.getElementById('espera');
const [lista, todas, doQuadro] = await esperarTela(() => Promise.all([agentes(), pendentes(), esperandoCards()]));
let abertas = todas;
const porId = Object.fromEntries(lista.map((a) => [a.id, a]));
// Só o dono cria agente (e configura): com a lista de verdade o "+" aparece; colaborador (só a Revy) não o vê.
const soColaborador = lista === SO_REVY;
document.getElementById('novo-agente').hidden = soColaborador;
const dono = (p) => p.agente || 'revy';

function desenhar() {
  const contagem = {};
  for (const p of abertas) contagem[dono(p)] = (contagem[dono(p)] || 0) + 1;
  const html = listaHtml(lista, contagem, new Date());
  paginaRevy.innerHTML = html.revy; equipe.innerHTML = html.estante;
  const cardsEsperando = doQuadro.filter((i) => i && FRASE_CARD[i.tipo]).map((i) => {
    const a = document.createElement('a');
    a.className = 'aviso vidro card-esperando'; a.href = `/conversa?abrir=${encodeURIComponent(i.conversa ?? '')}`;
    const q = document.createElement('div'); q.className = 'q';
    const frase = i.tipo === 'aprovar' && i.comTela === true ? 'Aprovar spec e tela' : FRASE_CARD[i.tipo];
    const p = document.createElement('p'); p.textContent = `${frase}: ${i.titulo ?? ''}`;
    const ir = document.createElement('span'); ir.className = 'ir'; ir.innerHTML = `Abrir conversa${SETA}`;
    q.append(p, ir); a.append(q); return a;
  });
  espera.innerHTML = abertas.length ? abertas.map((p) => {
    const a = porId[dono(p)] ?? { id: 'revy', nome: 'Agente apagado', personagem: 'revy' };
    const alheio = Boolean(p.aprovador); // pedido de um colaborador: quem decide é o dono, e ele não abre a conversa do outro (o do agente delegado, `delegado`, também não tem conversa aberta aqui)
    const aguarda = alheio && soColaborador; // o colaborador vê o próprio pedido; decidir daria 403
    const titulo = tituloDoPedido(p, a.nome);
    const acoes = aguarda ? `<small>Esperando ${esc(quemDecide(p))} decidir</small>` : `<button type="button" class="acao pri" data-id="${esc(p.id)}" data-d="aceitar">Aceitar</button><button type="button" class="acao" data-id="${esc(p.id)}" data-d="recusar">Recusar</button>${alheio || p.caminho === 'delegado' ? '' : `<a class="acao fantasma" href="${esc(urlDaConversa(p))}">Abrir conversa</a>`}`;
    return `<section class="aviso vidro" aria-label="Pedido de ${esc(a.nome)}">${avatarHtml(a, 44, 'redondo')}<div class="q"><div class="quem"><strong>${esc(a.nome)}</strong><small>${quando(p.criado)}</small></div><p>${esc(titulo)}</p><div class="acoes">${acoes}</div></div></section>`;
  }).join('') : (cardsEsperando.length ? '' : VAZIO);
  espera.append(...cardsEsperando);
  const total = abertas.length + cardsEsperando.length, n = document.getElementById('espera-n');
  n.hidden = !total; n.textContent = total; n.setAttribute('aria-label', `${total} ${total === 1 ? 'pedido' : 'pedidos'}`);
  ajustarAvatares();
}
desenhar();

espera.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button[data-id]'); if (!b) return;
  const irmaos = b.closest('.acoes').querySelectorAll('button'); irmaos.forEach((x) => { x.disabled = true; });
  const q = b.closest('.q'); q.querySelector('.erro')?.remove();
  const falhou = (texto) => { irmaos.forEach((x) => { x.disabled = false; }); const e = document.createElement('span'); e.className = 'erro'; e.setAttribute('role', 'alert'); e.textContent = texto; q.append(e); };
  try {
    const pedido = abertas.find((p) => p.id === b.dataset.id);
    const r = await decidirPedido(pedido ?? { id: b.dataset.id }, b.dataset.d, pegarCsrf);
    if (r.navegou) return; // pedido do painel: a conversa decide e o agente retoma lá
    if (!r.ok) return falhou(r.erro || 'Não foi possível concluir.');
    abertas = abertas.filter((p) => p.id !== b.dataset.id); desenhar();
  } catch { falhou('O painel não respondeu.'); }
});
