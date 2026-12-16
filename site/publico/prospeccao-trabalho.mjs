// O "Trabalho" do agente de Prospecção, no topo do chat dele: uma faixa fechada com o resumo de hoje e, aberta, o que ele fez,
// um bloco por dia, do mais velho ao mais novo, com a hora. Lê /api/prospeccao/<agente>/trabalho (só o dono) a cada 20 s com a
// aba visível. Não avisa nada: o que pede o dono continua no sino e no Telegram. Nome de lead e prévia de mensagem são dado de
// terceiro: entram por textContent, nunca como HTML. O nome do lead abre o card dele no Quadro.

const FUSO = 'America/Sao_Paulo';
const CADA_MS = 20_000;
const DIA_MS = 86_400_000;

// Artigo e nome de cada tipo de envio, como o dono fala.
const ENVIOS = {
  abertura: ['a', 'abertura'], lembrete: ['o', 'lembrete'], 'follow-up': ['a', 'retomada'], resposta: ['a', 'resposta'],
  segunda: ['a', 'apresentação'], previa: ['a', 'prévia'],
};
const nomeDoEnvio = tipo => (ENVIOS[tipo] ?? ['a', 'mensagem']).join(' ');
const MANDEI = {
  abertura: 'Mandei a abertura para ', lembrete: 'Mandei o lembrete para ', 'follow-up': 'Mandei a retomada para ',
  segunda: 'Mandei a apresentação para ', previa: 'Mandei a prévia para ',
};
const ETAPAS = {
  'viu-exemplo': ' viu o exemplo', 'viu-print': ' viu o print', negociando: ' passou a negociar', call: ' quer uma call',
  'entrada-paga': ' pagou a entrada', entregue: ' recebeu o site',
};

const conta = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const dataSP = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** "14:32", na hora de SP. */
export const hora = (em) => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(em));

/** "hoje às 9h", "amanhã às 9h" ou "sex, 9h": quando a fila volta. */
export function quando(ate, agora = new Date()) {
  if (!ate) return 'mais tarde';
  const d = new Date(ate), h = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: 'numeric', hour12: false }).format(d);
  const min = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, minute: '2-digit' }).format(d).padStart(2, '0');
  const horario = `${Number(h)}h${min === '00' ? '' : min}`;
  if (dataSP(d) === dataSP(agora)) return `hoje às ${horario}`;
  if (dataSP(d) === dataSP(new Date(agora.getTime() + DIA_MS))) return `amanhã às ${horario}`;
  const dia = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, weekday: 'short' }).format(d).replace('.', '');
  return `${dia}, ${horario}`;
}

/** "Hoje", "Ontem" ou "seg, 14 dez" (`data` e `hoje` em AAAA-MM-DD de SP). */
export function rotuloDoDia(data, hoje) {
  if (data === hoje) return 'Hoje';
  const meio = (s) => new Date(`${s}T15:00:00Z`);
  if (dataSP(new Date(meio(hoje).getTime() - DIA_MS)) === data) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, weekday: 'short', day: 'numeric', month: 'short' }).format(meio(data)).replace(/\./g, '').replace(' de ', ' ');
}

/** "23 aberturas, 4 responderam, 1 passou para você"; dia parado: "nada ainda". */
export function resumoDoDia(r) {
  if (!r) return 'nada ainda';
  const partes = [
    r.aberturas && conta(r.aberturas, 'abertura', 'aberturas'),
    r.lembretes && conta(r.lembretes, 'lembrete', 'lembretes'),
    r.responderam && `${r.responderam} ${r.responderam === 1 ? 'respondeu' : 'responderam'}`,
    r.respostas && conta(r.respostas, 'resposta minha', 'respostas minhas'),
    r.passaram && `${r.passaram} ${r.passaram === 1 ? 'passou' : 'passaram'} para você`,
    r.naoSairam && `${r.naoSairam} não ${r.naoSairam === 1 ? 'saiu' : 'saíram'}`,
  ].filter(Boolean);
  return partes.length ? partes.join(', ') : 'nada ainda';
}

/**
 * A frase do evento em partes: texto e `{ lead }` (vira link). `agora` só para "amanhã às 9h".
 */
export function fraseDoEvento(e, agora = new Date()) {
  const lead = e.lead ? { lead: { id: e.lead.id, nome: e.lead.nome || 'um lead' } } : 'um lead';
  switch (e.tipo) {
    case 'enviado': return e.envio === 'resposta' ? ['Respondi ', lead] : [MANDEI[e.envio] ?? 'Mandei mensagem para ', lead];
    case 'ensaio': return [`${cap(nomeDoEnvio(e.envio))} para `, lead, ' espera seu sim'];
    case 'respondeu': return [lead, ` respondeu${e.previa ? `: “${e.previa}”` : ''}${e.quantas > 1 ? ` (${e.quantas} mensagens)` : ''}`];
    case 'etapa':
      if (e.para === 'perdido') return [lead, ` saiu da lista${e.motivo ? `: ${e.motivo}` : ''}`];
      return [lead, ETAPAS[e.para] ?? ` está em ${e.rotulo ?? e.para}`];
    case 'recusado': return e.lead ? [`Não mandei ${nomeDoEnvio(e.envio)} para `, lead, `: ${e.motivo}`] : [`Não mandei ${nomeDoEnvio(e.envio)}: ${e.motivo}`];
    case 'parado': return [`${e.motivo === 'teto' ? 'Teto do dia atingido' : 'Fora do horário'}: a fila volta ${quando(e.ate, agora)}`];
    case 'busca': {
      if (e.fase === 'comecou') return [`Comecei a busca de ${e.nicho} em ${conta(e.cidades, 'cidade', 'cidades')}`];
      if (e.fase === 'pronta') return [`Terminei a busca de ${e.nicho}: ${conta(e.entraram, 'loja entrou', 'lojas entraram')} na fila, de ${e.lidas} lidas`];
      if (e.fase === 'falhou') return [`A busca de ${e.nicho} falhou`];
      return [`A busca de ${e.nicho} parou no meio`];
    }
    case 'aviso':
      if (e.aviso === 'esperando') return [lead, ` passou para você${e.motivo ? ` (${e.motivo})` : ''}`];
      return [String(e.texto ?? '').replace(/\.$/, '')];
    default: return [''];
  }
}
const cap = s => s[0].toUpperCase() + s.slice(1);

/** O sinal da linha: `voce` (passou para você), `erro` (não saiu, falhou, desconectou), `pausa` (fila parada) ou null. */
export function marcaDoEvento(e) {
  if (e.tipo === 'aviso') return e.aviso === 'esperando' ? 'voce' : 'erro';
  if (e.tipo === 'recusado' || (e.tipo === 'busca' && e.fase === 'falhou')) return 'erro';
  if (e.tipo === 'parado') return 'pausa';
  return null;
}
const NOME_DA_MARCA = { voce: 'Precisa de você', erro: 'Problema', pausa: 'Pausa' };

export const linkDoLead = (agente, id) => `/prospeccao?agente=${encodeURIComponent(agente)}&lead=${encodeURIComponent(id)}`;

function el(tag, texto, classe) {
  const n = document.createElement(tag);
  if (texto !== undefined) n.textContent = texto;
  if (classe) n.className = classe;
  return n;
}

function linha(e, agente, agora) {
  const li = el('li', undefined, 'tb-ev'), marca = marcaDoEvento(e);
  if (marca) li.classList.add(`tb-${marca}`);
  const t = el('time', hora(e.em), 'tb-hora'); t.dateTime = e.em;
  const frase = el('span', undefined, 'tb-frase');
  if (marca) frase.append(el('span', `${NOME_DA_MARCA[marca]}: `, 'visually-hidden'));
  for (const p of fraseDoEvento(e, agora)) {
    if (typeof p === 'string') frase.append(p);
    else { const a = el('a', p.lead.nome, 'tb-lead'); a.href = linkDoLead(agente, p.lead.id); frase.append(a); }
  }
  li.append(t, frase);
  return li;
}

function blocoDoDia(d, hoje, agente, agora) {
  const sec = el('section', undefined, 'tb-dia'), titulo = el('h3', undefined, 'tb-dia-topo');
  titulo.append(el('span', rotuloDoDia(d.data, hoje), 'tb-dia-nome'), el('span', resumoDoDia(d.resumo), 'tb-dia-resumo'));
  sec.setAttribute('aria-label', `${rotuloDoDia(d.data, hoje)}: ${resumoDoDia(d.resumo)}`);
  sec.append(titulo);
  if (!d.eventos.length) sec.append(el('p', 'Nada ainda hoje. O que eu mandar, receber ou buscar aparece aqui.', 'tb-vazio'));
  else { const ul = el('ol', undefined, 'tb-lista'); for (const e of d.eventos) ul.append(linha(e, agente, agora)); sec.append(ul); }
  return sec;
}

/**
 * Monta a faixa em `raiz` (o `#faixa-trabalho`) e começa a ler. `buscar(url)` devolve o JSON (os testes passam um falso).
 * Devolve `{ atualizar, parar }`.
 */
export function montarTrabalho(raiz, { agente, buscar = url => fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))), cadaMs = CADA_MS, agora = () => new Date() }) {
  raiz.replaceChildren();
  raiz.hidden = false;
  const caixa = el('div', undefined, 'tb'), abre = el('button', undefined, 'tb-abre');
  const corpoId = `tb-corpo-${Math.random().toString(36).slice(2, 8)}`;
  abre.type = 'button'; abre.setAttribute('aria-expanded', 'false'); abre.setAttribute('aria-controls', corpoId);
  const titulo = el('strong', 'Trabalho', 'tb-titulo'), resumo = el('span', 'Lendo…', 'tb-resumo'), ver = el('span', 'Ver', 'tb-ver');
  abre.append(titulo, resumo, ver);
  const corpo = el('div', undefined, 'tb-corpo'); corpo.id = corpoId; corpo.hidden = true;
  corpo.setAttribute('role', 'log'); corpo.setAttribute('aria-label', 'O que o agente fez');
  caixa.append(abre, corpo); raiz.append(caixa);

  let ultimo = '', dados = null, relogio = null, parado = false;
  const noFim = () => corpo.scrollHeight - corpo.scrollTop - corpo.clientHeight < 24;
  function pintar() {
    if (!dados) return;
    const hoje = dados.dias.find(d => d.data === dados.hoje);
    resumo.textContent = `Hoje: ${resumoDoDia(hoje?.resumo)}`;
    abre.setAttribute('aria-label', `Trabalho do agente. Hoje: ${resumoDoDia(hoje?.resumo)}. ${corpo.hidden ? 'Abrir' : 'Fechar'} a lista.`);
    if (corpo.hidden) return;
    const seguir = noFim() || !corpo.childElementCount;
    // Dia passado sem nada não ganha bloco; hoje sempre tem, nem que seja para dizer que nada aconteceu ainda.
    corpo.replaceChildren(...dados.dias.filter(d => d.data === dados.hoje || d.eventos.length).map(d => blocoDoDia(d, dados.hoje, agente, agora())));
    if (seguir) corpo.scrollTop = corpo.scrollHeight;
  }
  async function atualizar() {
    try {
      const r = await buscar(`/api/prospeccao/${encodeURIComponent(agente)}/trabalho?dias=2`);
      const chave = JSON.stringify(r.dias) + r.hoje;
      if (chave === ultimo) return;
      ultimo = chave; dados = { hoje: r.hoje, dias: r.dias ?? [] }; pintar();
    } catch { if (!dados) resumo.textContent = 'Não deu para ler agora. Tento de novo em instantes.'; }
  }
  abre.addEventListener('click', () => {
    corpo.hidden = !corpo.hidden;
    abre.setAttribute('aria-expanded', String(!corpo.hidden));
    ver.textContent = corpo.hidden ? 'Ver' : 'Recolher';
    caixa.classList.toggle('aberto', !corpo.hidden);
    if (!corpo.hidden) corpo.replaceChildren();
    pintar();
  });
  caixa.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !corpo.hidden) { abre.click(); abre.focus(); } });
  const tique = () => { if (!parado && document.visibilityState !== 'hidden') atualizar(); };
  const visivel = () => { if (document.visibilityState === 'visible') tique(); };
  document.addEventListener('visibilitychange', visivel);
  relogio = setInterval(tique, cadaMs);
  atualizar();
  return { atualizar, parar: () => { parado = true; clearInterval(relogio); document.removeEventListener('visibilitychange', visivel); } };
}
