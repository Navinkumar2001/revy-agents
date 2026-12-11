// Quadro de leads do agente de Prospecção: a faixa Hoje, os cards em 5 colunas, a conversa de um lead com Assumir e Devolver,
// e a Busca. Relê a cada 10 s com a aba à vista. Nome de loja, cidade e mensagem são texto de fora: entram sempre por
// textContent, nunca por innerHTML.
const PERIODO = 10_000;
const CANAL = { whatsapp: 'WhatsApp', instagram: 'Instagram' };
const VAZIO = { fila: 'Ninguém na fila.', abordado: 'Ninguém esperando resposta.', interessado: 'Nenhuma conversa aberta.', cliente: 'Nenhum cliente ainda.', perdido: 'Nenhum perdido.' };

const $ = (id) => document.getElementById(id);
const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto !== undefined) e.textContent = texto; return e; };
const agente = new URLSearchParams(location.search).get('agente') || '';
const rota = (acao) => `/api/prospeccao/${encodeURIComponent(agente)}/${acao}`;
const estreita = matchMedia('(max-width:900px)');

// `quando` em ISO → "há 2 h". O <time> guarda a data, e a releitura só troca o texto.
function desde(quando) {
  const t = Date.parse(quando ?? '');
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`;
}
const tempo = (quando) => { const e = el('time', '', desde(quando)); e.dateTime = quando; return e; };
const dataHora = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

let csrf = '';
async function pedir(url, corpo) {
  let r;
  try {
    r = await fetch(url, corpo === undefined ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  } catch { throw new Error('O painel não respondeu.'); }
  const dados = await r.json().catch(() => null);
  if (!r.ok || !dados) throw new Error(dados?.erro || 'O painel não respondeu.');
  if (dados.csrf) csrf = dados.csrf;
  return dados;
}
const mostrarFalha = (id, texto) => { $(id).textContent = texto ?? ''; $(id).hidden = !texto; };

// ---------- cards ----------
let quadro = null; // a última leitura boa deste filtro; null = nada para mostrar
let nichos = []; // não dependem do filtro: ficam quando o quadro sai
let desenhado = ''; // o que está na tela, para a releitura igual não mexer em nada
const abertos = new Map(); // coluna → quantos cards além do lote
const lote = () => (estreita.matches ? 5 : 8);
const nomeDe = (l) => l.nomeExibicao || l.nome;
const nomeDoNicho = (slug) => nichos.find((n) => n.slug === slug)?.nome;

function marcasDe(l) {
  const m = el('span', 'marcas');
  if (l.marcas.aguardandoVoce) m.append(el('span', 'atencao', 'aguardando você'));
  if (l.marcas.assumida) m.append(el('span', '', 'assumida'));
  if (l.marcas.previa) m.append(el('span', '', 'prévia'));
  if (l.marcas.telefoneRepetido) m.append(el('span', '', 'telefone repetido'));
  return m;
}
function cartao(l) {
  const b = el('button', 'card'); b.type = 'button'; b.dataset.id = String(l.id); b.setAttribute('aria-haspopup', 'dialog');
  const meta = el('span', 'meta');
  meta.append(el('span', 'etiqueta', l.rotulo));
  if (l.ultimoContato) meta.append(tempo(l.ultimoContato));
  b.append(el('span', 'nome', nomeDe(l)), el('span', 'onde', [l.cidade, CANAL[l.canal]].filter(Boolean).join(' · ')), marcasDe(l), meta);
  b.addEventListener('click', () => abrirLead(l));
  return b;
}
// A Fila fica na ordem de saída; nas outras, primeiro quem espera a pessoa e depois o contato mais recente.
const porUrgencia = (a, b) => b.marcas.aguardandoVoce - a.marcas.aguardandoVoce || String(b.ultimoContato ?? '').localeCompare(String(a.ultimoContato ?? ''));

function desenhar() {
  const agora = JSON.stringify([quadro, [...abertos], lote()]);
  if (agora === desenhado) { for (const t of document.querySelectorAll('#colunas time')) t.textContent = desde(t.dateTime); return; }
  desenhado = agora;
  const alvo = $('colunas'), { id, mais } = alvo.contains(document.activeElement) ? document.activeElement.dataset : {};
  alvo.replaceChildren();
  const vazio = quadro?.leads.length === 0;
  $('quadro-vazio').hidden = !vazio;
  if (vazio) $('quadro-vazio').textContent = $('filtro-nicho').value || $('filtro-canal').value ? 'Nenhuma loja com esse filtro.' : 'Nenhuma loja ainda. Use o botão Buscar para achar as primeiras.';
  if (!quadro) return;
  for (const col of quadro.colunas) {
    const daqui = quadro.leads.filter((l) => l.coluna === col.id);
    if (col.id !== 'fila') daqui.sort(porUrgencia);
    const sec = el('section', 'coluna'); sec.dataset.coluna = col.id; sec.setAttribute('aria-label', col.nome);
    const h = el('h2'); h.append(el('span', '', col.nome), el('span', 'n', String(daqui.length)));
    sec.append(h);
    if (!daqui.length && !vazio) sec.append(el('p', 'vazio', VAZIO[col.id] ?? 'Ninguém aqui.'));
    const ate = lote() + (abertos.get(col.id) ?? 0);
    for (const l of daqui.slice(0, ate)) sec.append(cartao(l));
    if (daqui.length > ate) {
      const b = el('button', 'ver-mais', `Ver mais ${Math.min(30, daqui.length - ate)}`); b.type = 'button'; b.dataset.mais = col.id;
      b.addEventListener('click', () => { abertos.set(col.id, (abertos.get(col.id) ?? 0) + 30); desenhar(); });
      sec.append(b);
    }
    alvo.append(sec);
  }
  if (id) focarCard(id);
  else if (mais) (alvo.querySelector(`[data-mais="${mais}"]`) ?? alvo.querySelector(`[data-coluna="${mais}"] .card:last-of-type`))?.focus({ preventScroll: true });
}
const focarCard = (id) => $('colunas').querySelector(`[data-id="${id}"]`)?.focus({ preventScroll: true });

function opcoes(select, primeira, lista) {
  const antes = select.value;
  select.replaceChildren(...[...(primeira ? [{ slug: '', nome: primeira }] : []), ...lista].map((n) => { const o = el('option', '', n.nome); o.value = n.slug; return o; }));
  if ([...select.options].some((o) => o.value === antes)) select.value = antes;
}
function trocarNichos(novos) {
  if (JSON.stringify(novos) === JSON.stringify(nichos)) return;
  nichos = novos;
  opcoes($('filtro-nicho'), 'Todos os nichos', nichos);
  opcoes($('busca-nicho'), null, nichos);
}

// ---------- Hoje e última busca ----------
function desenharHoje(h) {
  const item = (nome, valor, n, classe = '') => { const d = el('div', n ? classe : 'zero'); d.append(el('dt', '', nome), el('dd', '', valor)); return d; };
  const retomar = h.devidos.lembrete + h.devidos.followUp;
  $('hoje').replaceChildren(
    item('Enviadas hoje', `${h.enviadasHoje} de ${h.teto}`, h.enviadasHoje),
    item('Na fila de envio', String(h.filaDeEnvio), h.filaDeEnvio),
    item('Para retomar', String(retomar), retomar),
    item('Respostas esperando', String(h.respostasEsperando), h.respostasEsperando),
    item('Aguardando você', String(h.aguardandoVoce), h.aguardandoVoce, 'atencao'));
}

// O erro gravado é técnico (pode ter caminho e comando): a tela diz só o que a pessoa pode fazer.
function porQueFalhou(erro) {
  if (/Docker/.test(erro ?? '')) return 'Falta preparar o servidor para buscar no Maps.';
  if (/passou de 20 min/.test(erro ?? '')) return 'O Maps demorou demais. Tente uma cidade por vez.';
  return 'Tente de novo.';
}
function fraseDaBusca(b) {
  const nicho = nomeDoNicho(b.nicho), cidades = b.cidades ?? [];
  const onde = cidades.length === 1 ? ` em ${cidades[0].nome}` : cidades.length ? ` em ${cidades.length} cidades` : '';
  const n = b.contagens?.entraram ?? 0;
  const novas = n === 0 ? 'sem loja nova' : n === 1 ? 'com 1 loja nova na fila' : `com ${n} lojas novas na fila`;
  const como = {
    'na-fila': 'Esperando a vez.', rodando: 'Buscando agora.',
    pronta: `Terminou ${desde(b.fim)}, ${novas}.${b.erro ? ' Parte das cidades não respondeu.' : ''}`,
    falhou: `Não deu certo. ${porQueFalhou(b.erro)}`, interrompida: 'Parou no meio. Busque de novo.',
  }[b.estado] ?? '';
  return `Última busca: ${nicho ?? 'lojas'}${onde}. ${como}`;
}
function trocarTexto(alvo, texto) { if (alvo.textContent !== texto) alvo.textContent = texto; }

// ---------- leitura ----------
let volta = 0; // só a leitura mais nova desenha: filtro trocado no meio não recebe a resposta do filtro antigo
async function ler() {
  if (!agente) return;
  const minha = ++volta;
  const filtro = new URLSearchParams({ nicho: $('filtro-nicho').value, canal: $('filtro-canal').value });
  const [l, h, b] = await Promise.allSettled([pedir(rota(`leads?${filtro}`)), pedir(rota('hoje')), pedir(rota('buscas'))]);
  if (minha !== volta) return;
  if (l.status === 'fulfilled') {
    const { csrf: _, ...lido } = l.value;
    quadro = lido;
    trocarNichos(lido.nichos);
    $('filtros').hidden = false; $('abrir-busca').hidden = false; $('quadro-erro').hidden = true;
  } else falhou(`${l.reason.message}${quadro ? ' Os cards abaixo são da última leitura.' : ''}`);
  desenhar();
  // Com o quadro inteiro fora, o erro dele basta; os outros dois só falam quando a falha é só deles.
  const foraDoAr = l.status === 'rejected';
  if (h.status === 'fulfilled') desenharHoje(h.value);
  $('hoje').hidden = h.status === 'rejected'; $('hoje-erro').hidden = h.status === 'fulfilled' || foraDoAr;
  const ultima = b.status === 'fulfilled' ? b.value.buscas[0] : null;
  trocarTexto($('ultima-busca'), ultima ? fraseDaBusca(ultima) : b.status === 'rejected' && !foraDoAr ? 'Não deu para ler a última busca.' : '');
  $('quadro-status').textContent = '';
  $('quadro').removeAttribute('aria-busy');
  if (aberto) lerConversa();
}
function falhou(texto) { $('quadro-erro-texto').textContent = texto; $('quadro-erro').hidden = false; }

function filtrar() { quadro = null; abertos.clear(); desenhar(); $('quadro-erro').hidden = true; $('quadro-status').textContent = 'Carregando o quadro…'; ler(); }
$('filtro-nicho').addEventListener('change', filtrar);
$('filtro-canal').addEventListener('change', filtrar);
$('quadro-tentar').addEventListener('click', () => ler());
estreita.addEventListener('change', desenhar);

// ---------- a conversa do lead ----------
let aberto = null, conversaNaTela = '';
function desenharLead(l) {
  aberto = l;
  $('lead-nome').textContent = nomeDe(l);
  $('lead-onde').textContent = [l.cidade, CANAL[l.canal], nomeDoNicho(l.nicho), l.rotulo].filter(Boolean).join(' · ');
  $('lead-marcas').replaceChildren(...marcasDe(l).childNodes);
  $('lead-com-quem').textContent = l.marcas.assumida ? 'Esta conversa está com você. O agente não escreve aqui.' : 'Esta conversa está com o agente.';
  $('lead-assumir').textContent = l.marcas.assumida ? 'Devolver' : 'Assumir';
}
function fala(m) {
  const li = el('li', `fala${m.deMim ? ' minha' : ''}`);
  // O banco guarda um marcador no lugar da chave PIX.
  li.append(el('small', '', `${m.deMim ? 'Enviada' : 'Loja'} · ${dataHora.format(m.ts)}`), el('p', '', m.texto ? m.texto.replaceAll('{{pix}}', '[chave PIX]') : 'Mensagem sem texto.'));
  return li;
}
function abrirLead(l) {
  conversaNaTela = '';
  $('conversa').replaceChildren();
  for (const id of ['conversa-vazia', 'conversa-cortada', 'conversa-erro', 'lead-acao-erro']) $(id).hidden = true;
  $('conversa-carregando').hidden = false;
  desenharLead(l);
  $('lead').showModal(); $('lead-nome').focus();
  lerConversa();
}
let voltaDaConversa = 0;
async function lerConversa() {
  const minha = ++voltaDaConversa, { id } = aberto;
  let lido, falha;
  try { lido = await pedir(rota(`lead?id=${id}`)); } catch (e) { falha = e; }
  if (minha !== voltaDaConversa || aberto?.id !== id) return;
  $('conversa-carregando').hidden = true;
  $('conversa-erro').hidden = !falha;
  if (falha) { $('conversa-erro-texto').textContent = falha.message; $('conversa-vazia').hidden = true; return; }
  desenharLead(lido.lead);
  const { mensagens } = lido, agora = JSON.stringify(mensagens);
  $('conversa-vazia').hidden = mensagens.length > 0;
  $('conversa-cortada').hidden = mensagens.length < 100;
  if (agora === conversaNaTela) return;
  // Abre na mais nova; numa releitura só desce se a pessoa já estava no fim.
  const rolo = $('lead-rolo'), noFim = !conversaNaTela || rolo.scrollHeight - rolo.scrollTop - rolo.clientHeight < 40;
  conversaNaTela = agora;
  $('conversa').replaceChildren(...mensagens.map(fala));
  if (noFim) rolo.scrollTop = rolo.scrollHeight;
}
$('conversa-tentar').addEventListener('click', () => lerConversa());
$('lead-assumir').addEventListener('click', async () => {
  const botao = $('lead-assumir'), { id, marcas } = aberto;
  botao.disabled = true; mostrarFalha('lead-acao-erro');
  voltaDaConversa++; // a leitura que já saiu traria a marca antiga
  try {
    const { lead } = await pedir(rota('lead/assumir'), { id, assumir: !marcas.assumida });
    if (aberto?.id === id) desenharLead(lead);
    ler();
  } catch (e) { if (aberto?.id === id) { mostrarFalha('lead-acao-erro', e.message); lerConversa(); } } finally { botao.disabled = false; }
});
$('lead').addEventListener('close', () => { const id = aberto?.id; aberto = null; focarCard(id); });

// ---------- a Busca ----------
function abrirBusca() {
  mostrarFalha('busca-erro'); $('busca-avisos').hidden = true; $('busca-enviar').hidden = false;
  if (!$('busca-nicho').options.length) { mostrarFalha('busca-erro', 'Nenhum nicho cadastrado ainda. Peça um ao agente, na conversa.'); $('busca-enviar').hidden = true; }
  $('busca').showModal();
}
$('abrir-busca').addEventListener('click', abrirBusca);
$('busca-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = $('busca-enviar');
  if (botao.disabled || botao.hidden) return;
  botao.disabled = true; mostrarFalha('busca-erro');
  try {
    const { avisos } = await pedir(rota('buscar'), { nicho: $('busca-nicho').value, cidade: $('busca-cidade').value });
    $('busca-cidade').value = '';
    if (avisos.length) {
      $('busca-avisos').replaceChildren(el('p', '', 'A busca começou, mas atenção:'), ...avisos.map((a) => el('p', '', a)));
      $('busca-avisos').hidden = false; botao.hidden = true; $('busca-fechar').focus();
    } else $('busca').close();
    ler();
  } catch (falha) { mostrarFalha('busca-erro', falha.message); } finally { botao.disabled = false; }
});
$('busca-fechar').addEventListener('click', () => $('busca').close());
$('lead-fechar').addEventListener('click', () => $('lead').close());
for (const id of ['lead', 'busca']) $(id).addEventListener('click', (e) => { if (e.target === $(id)) $(id).close(); });

// Releitura a cada 10 s só com a aba à vista; escondida ou deixada, o relógio para.
let relogio = null;
function parar() { if (relogio !== null) { clearTimeout(relogio); relogio = null; } }
function agendar() { parar(); if (!document.hidden) relogio = setTimeout(async () => { relogio = null; await ler(); agendar(); }, PERIODO); }
document.addEventListener('visibilitychange', () => { if (document.hidden) parar(); else ler().then(agendar); });
addEventListener('pagehide', parar);
addEventListener('pageshow', (e) => { if (e.persisted && !document.hidden) ler().then(agendar); });

if (!agente) {
  falhou('Abra o quadro pela conversa do agente.');
  $('quadro-tentar').hidden = true; $('quadro-status').textContent = ''; $('quadro').removeAttribute('aria-busy');
} else {
  pedir(`/api/agentes?id=${encodeURIComponent(agente)}`).then((r) => { $('quadro-agente').textContent = r.agentes[0].nome; }).catch(() => { /* o quadro vale sem o nome */ });
  ler().then(agendar);
}
