// O cartão da proposta de texto, nicho ou molde do agente de Prospecção, no chat dele: a versão nova, "ver o atual" recolhido
// (texto), "Ver a prévia" (nicho e molde: a vitrine de amostra) e Aprovar / Recusar / Ajustar. A decisão vai pela rota de sempre (/api/prospeccao/pendencias/decidir), feita por quem chama.
// Tudo que vem da proposta (texto, nome do nicho, listas) entra por textContent; nada de innerHTML.

const TIPOS = ['texto', 'nicho', 'molde'];

/** As abertas de texto/nicho do agente: as da conversa aberta vão depois da última resposta; as outras, no topo do chat. */
export function separarPropostas(pendencias, { agente, conversa }) {
  const doAgente = (Array.isArray(pendencias) ? pendencias : []).filter(p => p && TIPOS.includes(p.tipo) && p.agente === agente);
  return {
    daConversa: doAgente.filter(p => conversa && p.conversa === conversa),
    outras: doAgente.filter(p => !conversa || p.conversa !== conversa),
  };
}

// Proposta só se aprova no botão Aprovar do cartão. Uma opção clicável do agente que "aprova" pelo chat ("Aprovo assim",
// "Aprovo sem ver a prévia") não decide nada e engana o dono: no chat do agente de Prospecção ela não é desenhada.
const APROVA_NO_CHAT = /^\s*(aprov|pode aprovar|posso aprovar)/i;
export const semAprovacaoNoChat = opcoes => opcoes.filter(o => !APROVA_NO_CHAT.test(o));

export function tituloDaProposta(p) {
  if (p.tipo === 'texto') return `Novo texto: ${p.texto?.chave ?? ''}`;
  if (p.tipo === 'molde') return `${p.molde?.atualizar ? 'Molde de prévia atualizado' : 'Novo molde de prévia'}: ${p.molde?.nome ?? ''}`;
  return `Novo nicho: ${p.nicho?.nome ?? '(o rascunho não existe mais)'}`;
}

function el(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}
const lista = v => (Array.isArray(v) ? v.map(x => (typeof x === 'string' ? x : x?.nome ?? '')).filter(Boolean).join(', ') : typeof v === 'string' ? v : '');

function corpoDoTexto(p) {
  const nova = el('pre', p.texto?.nova ?? '', 'cv-prop-nova'); nova.tabIndex = 0; nova.setAttribute('aria-label', 'Versão nova');
  const atual = el('details', undefined, 'cv-prop-atual');
  atual.append(el('summary', 'Ver o atual'), el('pre', p.texto?.atual ?? '(ainda não escrito)', 'cv-prop-velho'));
  return [nova, atual];
}
function corpoDoNicho(p) {
  const dl = el('dl', undefined, 'cv-prop-linhas'), n = p.nicho;
  for (const [r, v] of [['Buscas', lista(n?.buscas)], ['Cidades', lista(n?.cidades)], ['Entra', lista(n?.entra)], ['Corta', lista(n?.corta)], ['Persona', p.persona], ['Molde da prévia', n?.molde]]) {
    if (v) dl.append(el('dt', r), el('dd', v));
  }
  return [...(dl.children.length ? [dl] : []), ...(n?.molde && n.slug ? [previaDoCartao(p, `Prévia do molde ${n.molde}: um site de exemplo`)] : [])];
}
const FONTE_DA_FOTO = { unsplash: 'Unsplash', pexels: 'Pexels' };
/** Quem fez as fotos do molde: "Ana Souza (Unsplash), Leo (Pexels)". */
export const creditosDoMolde = c => (Array.isArray(c) ? [...new Set(c.map(x => `${x?.autor || 'autor sem nome'} (${FONTE_DA_FOTO[x?.fonte] ?? 'banco de fotos'})`))].join(', ') : '');
function corpoDoMolde(p) {
  const dl = el('dl', undefined, 'cv-prop-linhas'), m = p.molde;
  for (const [r, v] of [['Parte de', m?.base], ['Muda', m?.resumo], ['Fotos', creditosDoMolde(m?.creditos)]]) if (v) dl.append(el('dt', r), el('dd', v));
  const nota = el('p', 'Confira a prévia antes de decidir: é a imagem que o lead recebe.', 'cv-prop-nota');
  return [...(dl.children.length ? [dl] : []), nota, previaDoCartao(p, `Prévia do molde ${m?.nome ?? ''}: a vitrine com o site de exemplo`)];
}

/** O endereço do print de amostra: do molde do nicho (o rascunho também serve) ou do molde proposto; `t` fura o cache do navegador. */
export const enderecoDaPrevia = (p, t = Date.now()) => (p.tipo === 'molde'
  ? `/api/prospeccao/${encodeURIComponent(p.agente)}/previa/molde?pendencia=${encodeURIComponent(p.id)}&t=${t}`
  : `/api/prospeccao/${encodeURIComponent(p.agente)}/previa/amostra?nicho=${encodeURIComponent(p.nicho?.slug ?? '')}&t=${t}`);

/** A primeira linha da caixa de mensagem quando o dono clica em Ajustar. */
export function textoDoAjuste(p) {
  if (p.tipo === 'texto') return `Ajuste no texto ${p.texto?.chave ?? ''}: `;
  if (p.tipo === 'molde') return `Ajuste no molde ${p.molde?.nome ?? ''}: `;
  return `Ajuste no nicho ${p.nicho?.nome ?? ''}: `;
}

// "Ver a prévia": o print de amostra, no próprio cartão. Gerar leva alguns segundos; o clique na imagem abre o tamanho real.
function previaDoCartao(p, alt) {
  const caixa = el('div', undefined, 'cv-prop-previa');
  const ver = el('button', 'Ver a prévia', 'cv-prop-mini'); ver.type = 'button';
  ver.setAttribute('aria-expanded', 'false');
  const estado = el('p', undefined, 'cv-prop-previa-estado'); estado.setAttribute('role', 'status');
  const link = el('a', undefined, 'cv-prop-previa-link'); link.target = '_blank'; link.rel = 'noopener'; link.hidden = true;
  link.setAttribute('aria-label', 'Abrir a prévia em tamanho real');
  const foto = el('img', undefined, 'cv-prop-previa-img'); foto.alt = alt;
  link.append(foto);
  const fechar = () => { link.hidden = true; estado.textContent = ''; ver.textContent = 'Ver a prévia'; ver.setAttribute('aria-expanded', 'false'); caixa.removeAttribute('aria-busy'); foto.removeAttribute('src'); };
  foto.addEventListener('load', () => { caixa.removeAttribute('aria-busy'); estado.textContent = ''; link.hidden = false; ver.disabled = false; ver.textContent = 'Esconder a prévia'; });
  foto.addEventListener('error', () => {
    if (!foto.getAttribute('src')) return;
    caixa.removeAttribute('aria-busy'); link.hidden = true; ver.disabled = false; ver.textContent = 'Tentar de novo'; ver.setAttribute('aria-expanded', 'false');
    estado.textContent = 'Não deu para gerar a prévia agora. Tente de novo em instantes.';
  });
  ver.addEventListener('click', () => {
    if (ver.getAttribute('aria-expanded') === 'true') { fechar(); return; }
    const url = enderecoDaPrevia(p);
    ver.disabled = true; ver.setAttribute('aria-expanded', 'true');
    caixa.setAttribute('aria-busy', 'true'); estado.textContent = 'Gerando a prévia… leva alguns segundos.';
    link.href = url; foto.src = url;
  });
  caixa.append(ver, estado, link);
  return caixa;
}

/** A linha que fica no lugar do cartão decidido. */
export function linhaDecidida(p, estado) {
  const card = el('section', undefined, `cv-prop decidida ${estado === 'aprovada' ? 'aprovada' : 'recusada'}`);
  card.dataset.id = p.id;
  const alvo = p.tipo === 'texto' ? `o texto ${p.texto?.chave ?? ''}` : p.tipo === 'molde' ? `o molde ${p.molde?.nome ?? ''}` : `o nicho ${p.nicho?.nome ?? ''}`;
  const frase = estado === 'aprovada' ? `Aprovado: ${alvo} já vale.` : `Recusado: ${alvo} ficou como estava.`;
  const novo = p.tipo === 'nicho' || (p.tipo === 'molde' && !p.molde?.atualizar);
  card.append(el('p', novo && estado !== 'aprovada' ? `Recusado: ${alvo} não entra.` : frase, 'cv-prop-feita'));
  return card;
}

/**
 * `decidir(decisao)` devolve a promessa do POST (lança com a frase do servidor); `ajustar()` põe o foco na caixa de mensagem.
 * `emAjuste`: o dono já pediu ajuste; o cartão fica numa linha com "Reabrir".
 */
export function cartaoDaProposta(p, { decidir, ajustar, emAjuste = false, aoReabrir = () => {} }) {
  const titulo = tituloDaProposta(p);
  const card = el('section', undefined, 'cv-prop'); card.dataset.id = p.id; card.dataset.tipo = p.tipo;
  card.setAttribute('aria-label', `Proposta: ${titulo}`);
  if (emAjuste) {
    card.classList.add('em-ajuste');
    const linha = el('p', undefined, 'cv-prop-ajuste'), reabrir = el('button', 'Reabrir', 'cv-prop-mini');
    reabrir.type = 'button';
    linha.append(el('span', `${titulo}: esperando o seu ajuste na mensagem abaixo.`), reabrir);
    reabrir.addEventListener('click', () => { const novo = cartaoDaProposta(p, { decidir, ajustar, aoReabrir }); card.replaceWith(novo); aoReabrir(p); novo.querySelector('.cv-prop-sim')?.focus(); });
    card.append(linha);
    return card;
  }
  const topo = el('p', undefined, 'cv-prop-topo');
  topo.append(el('span', undefined, 'cv-prop-ponto'), el('span', `${p.nomeDoAgente ?? 'O agente'} propôs. Só vale quando você aprovar.`));
  card.append(topo, el('h3', titulo, 'cv-prop-titulo'), ...(p.tipo === 'texto' ? corpoDoTexto(p) : p.tipo === 'molde' ? corpoDoMolde(p) : corpoDoNicho(p)));
  const pe = el('div', undefined, 'cv-prop-pe');
  const sim = el('button', 'Aprovar', 'cv-prop-sim'), nao = el('button', 'Recusar', 'cv-prop-nao'), mudar = el('button', 'Ajustar', 'cv-prop-nao');
  for (const b of [sim, nao, mudar]) b.type = 'button';
  const aviso = el('p', undefined, 'cv-prop-aviso'); aviso.setAttribute('role', 'status');
  const botoes = [sim, nao, mudar];
  const decidirAqui = async decisao => {
    botoes.forEach(b => { b.disabled = true; }); aviso.textContent = '';
    try {
      const r = await decidir(decisao);
      const linha = linhaDecidida(p, r?.estado ?? (decisao === 'aprovar' ? 'aprovada' : 'recusada'));
      card.replaceWith(linha);
    } catch (e) {
      // 409: já decidida (outra aba, duplo clique) ou o texto mudou; a frase do servidor diz qual.
      aviso.textContent = e?.status === 409 ? `${e.message} Recarregue a conversa para ver como ficou.` : e?.message || 'Não foi possível concluir.';
      botoes.forEach(b => { b.disabled = false; });
    }
  };
  sim.addEventListener('click', () => decidirAqui('aprovar'));
  nao.addEventListener('click', () => decidirAqui('recusar'));
  mudar.addEventListener('click', () => {
    const linha = cartaoDaProposta(p, { decidir, ajustar, emAjuste: true, aoReabrir });
    card.replaceWith(linha);
    ajustar(p);
  });
  pe.append(sim, nao, mudar);
  card.append(pe, aviso);
  return card;
}
