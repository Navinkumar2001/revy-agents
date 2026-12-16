// Notificações do painel: sino no trilho, gaveta com os pedidos de aprovação e a fila de propostas, e aviso quando chega um novo.
import { decidirPedido, urlDaConversa, tituloDoPedido, maiuscula, linhasDoPedido } from '/decidir-aprovacao.mjs';
import { eventosDoPedido, prazoDoPedido, rotulosDoPedido } from '/pedido-rotulos.mjs';
import { agruparColheita, resumoDaProposta } from '/fila-modelo.mjs';
import { mostrarAviso } from '/toast.mjs';
import { abrirReview, temReview } from '/review-popup.mjs';
const botao = document.getElementById('notif-botao'), contador = document.getElementById('notif-n');
const TIPO_PROPOSTA = { 'skill nova': 'Nova skill', 'edição': 'Edição de arquivo', rotina: 'Nova rotina', linha: 'Linha para a memória', anexo: 'Anexo' };
function gruposDaColheita(g) {
  const mk = (tag, texto, classe) => { const n = document.createElement(tag); if (texto !== undefined) n.textContent = texto; if (classe) n.className = classe; return n; };
  const grupo = (classe, titulo, n, filhos, classeLista = 'col-itens') => {
    const d = mk('section', undefined, 'col-grupo ' + classe), h = mk('h3', titulo); h.append(mk('span', String(n)));
    const l = mk('div', undefined, classeLista); l.append(...filhos); d.append(h, l); return d;
  };
  const item = (forte, pequeno) => { const d = mk('div', undefined, 'col-item'); d.append(mk('b', forte)); if (pequeno) d.append(mk('small', pequeno)); return d; };
  const saida = [];
  if (g.propostas.length) saida.push(grupo('propostas', 'Propostas para aprovar', g.propostas.length, g.propostas.map(p => item(p.alvo, [TIPO_PROPOSTA[p.tipo] ?? p.tipo, p.pessoa && '@' + p.pessoa, p.resumo].filter(Boolean).join(' · ')))));
  if (g.erros.length) saida.push(grupo('erros', 'Erros que se repetem', g.erros.length, g.erros.map(e => item(e.nome, e.vezes + ' vezes · ' + e.pessoas + (e.pessoas === 1 ? ' pessoa' : ' pessoas') + ' · ' + e.periodo))));
  if (g.skills.length) saida.push(grupo('skills', 'Skills que falharam no teste', g.skills.length, g.skills.map(s => item(s.nome, s.casos.length ? 'Caso: ' + s.casos.join('; ') : 'Falhou'))));
  if (g.numeros.length) saida.push(grupo('numeros', 'Na semana', g.numeros.length, g.numeros.map(x => { const d = mk('div', undefined, 'col-numero'); d.append(mk('b', String(x.valor)), mk('span', x.rotulo)); return d; }), 'col-numeros'));
  if (g.lint.length) saida.push(grupo('lint', 'Achados do lint', g.lint.length, g.lint.map(x => item(x.texto))));
  if (g.outros.length) saida.push(mk('pre', g.outros.join('\n'), 'col-bruto'));
  return saida.length ? saida : [mk('p', 'Nada para colher esta semana.')];
}
if (botao) {
  const el = (tag, texto, classe) => { const n = document.createElement(tag); if (texto) n.textContent = texto; if (classe) n.className = classe; return n; };
  let csrf = '', conhecidas = null, fila = null, multi = false, gaveta, painel, fundo, avisos, caixa, aprovCaixa;
  // Pedidos de aprovação pendentes (ops/aprovacao/aprovacao.mjs) e quantas propostas a fila tem: o número do sino soma os dois.
  let aprovacoes = [], nPropostas = 0;
  // Pendências do agente de Prospecção: só existem com o módulo ligado e para o dono. `envio` se decide aqui; rascunho de nicho e
  // mudança de texto, no chat do agente (aqui só o aviso com o link).
  let prospeccao = [], prospAvisos = [], prospCaixa, prospeccaoOff = false; // 404 = módulo desligado: para de perguntar nesta sessão
  // Resultado de rotina, lembrete e alerta (ops/operacao/avisos.mjs): `novos` são os que chegaram depois da última abertura da gaveta.
  let feed = [], novosAvisos = 0, avisosVistos = null, avisosCaixa;
  const pegarCsrf = async () => csrf || (csrf = (await (await fetch('/api/agente', { cache: 'no-store' })).json()).csrf);
  function contar(propostas = nPropostas) {
    nPropostas = propostas;
    const n = propostas + vivos().length + prospeccao.length + prospAvisos.length + novosAvisos, partes = [];
    if (vivos().length) partes.push(`${vivos().length} ${vivos().length === 1 ? 'pedido de aprovação' : 'pedidos de aprovação'}`);
    const propostasProsp = prospeccao.filter(x => x.tipo === 'texto' || x.tipo === 'nicho').length, envios = prospeccao.length - propostasProsp;
    if (envios) partes.push(`${envios} ${envios === 1 ? 'aprovação de Prospecção' : 'aprovações de Prospecção'}`);
    if (propostasProsp) partes.push(`${propostasProsp} ${propostasProsp === 1 ? 'proposta de Prospecção' : 'propostas de Prospecção'}`);
    if (prospAvisos.length) partes.push(`${prospAvisos.length} ${prospAvisos.length === 1 ? 'aviso de Prospecção' : 'avisos de Prospecção'}`);
    if (propostas) partes.push(`${propostas} ${propostas === 1 ? 'proposta pendente' : 'propostas pendentes'}`);
    if (novosAvisos) partes.push(`${novosAvisos} ${novosAvisos === 1 ? 'aviso novo' : 'avisos novos'}`);
    contador.hidden = !n; contador.textContent = n > 9 ? '9+' : String(n);
    botao.setAttribute('aria-label', n ? `Notificações: ${partes.join(' e ')}` : 'Notificações');
  }
  // Pedido vencido some na hora; o relógio de 1 s só roda enquanto houver pedido na lista.
  let relogio = null;
  const vivos = () => aprovacoes.filter(a => a.expira > Date.now());
  function vigiarPrazo() {
    if (!vivos().length) { clearInterval(relogio); relogio = null; return; }
    if (relogio) return;
    relogio = setInterval(() => {
      if (vivos().length !== aprovacoes.length) { aprovacoes = vivos(); contar(); pintarAprovacoes(); }
      if (!aprovacoes.length) { clearInterval(relogio); relogio = null; }
    }, 1000);
  }
  function pintarAprovacoes() {
    if (!aprovCaixa) return;
    const lista = vivos();
    aprovCaixa.replaceChildren(); aprovCaixa.hidden = !lista.length;
    vigiarPrazo();
    if (!lista.length) return;
    aprovCaixa.append(el('h3', 'Esperando sua aprovação', 'notif-secao'));
    for (const a of lista) {
      aprovCaixa.append(pedidoDeAprovacao(a, prazoDoPedido(a.expira, Date.now())));
    }
  }
  // Todo pedido tem Aceitar e Recusar (no review, Enviar e Descartar). No painel quem decide é a conversa (o navegador manda "Aprovado: …" ao agente),
  // então os botões levam até ela; nos demais caminhos o sino decide aqui e o servidor cuida da retomada.
  function pedidoDeAprovacao(a, prazo) {
    const caixaPedido = el('div', undefined, 'notif-aprov notif-aprov-rotina');
    const rotulos = rotulosDoPedido(a);
    const sim = el('button', rotulos.sim, 'notif-aceitar'), nao = el('button', rotulos.nao, 'notif-recusar'), retorno = el('span', undefined, 'notif-retorno');
    sim.type = nao.type = 'button';
    // Review: Aprovar e Pedir mudanças ao lado de Enviar (mesmo estilo do botão secundário).
    const extras = eventosDoPedido(a).map((e) => { const b = el('button', e.rotulo, 'notif-recusar'); b.type = 'button'; b.dataset.evento = e.evento; return [b, e]; });
    const todos = [sim, nao, ...extras.map(([b]) => b)];
    const decidir = async (decisao, evento) => {
      if (a.caminho === 'painel' && !a.aprovador) { await decidirPedido(a, decisao, pegarCsrf); return; }
      for (const b of todos) b.disabled = true;
      try {
        const { ok, erro } = await decidirPedido(a, decisao, pegarCsrf, evento);
        const aceito = a.tipo === 'review' ? (eventosDoPedido(a).find((e) => e.evento === evento)?.aviso ?? 'Aceito. Envio em até 1 min.') : a.caminho === 'telegram' ? 'Aceito. O agente continua pelo Telegram.' : a.caminho === 'whatsapp' ? 'Aceito. O agente continua pelo WhatsApp.' : 'Aceito.';
        retorno.textContent = ok ? (decisao === 'aceitar' ? aceito : 'Recusado.') : (erro || 'Não foi possível concluir.');
        if (ok) setTimeout(ler, 800); else for (const b of todos) b.disabled = false;
      } catch { retorno.textContent = 'O painel não respondeu.'; for (const b of todos) b.disabled = false; }
    };
    sim.addEventListener('click', () => decidir('aceitar')); nao.addEventListener('click', () => decidir('recusar'));
    for (const [b, e] of extras) b.addEventListener('click', () => decidir('aceitar', e.evento));
    const botoes = el('div', undefined, 'notif-aprov-botoes'); botoes.append(sim, ...extras.map(([b]) => b), nao);
    if (a.caminho === 'painel' && !a.aprovador) { const ver = el('a', 'Abrir conversa'); ver.href = urlDaConversa(a); botoes.append(ver); }
    botoes.append(retorno);
    const linhas = linhasDoPedido(a), dl = el('dl', undefined, 'pedido-linhas');
    for (const [r, v] of linhas) dl.append(el('dt', r), el('dd', v));
    // Review: "Ver review" abre o pop-up com o texto inteiro; o rodapé dele usa estes mesmos botões.
    const verReview = [];
    if (temReview(a)) {
      caixaPedido.dataset.id = a.id;
      const ver = el('button', 'Ver review', 'notif-ver-review'); ver.type = 'button';
      const doCartao = () => { const c = aprovCaixa?.querySelector(`.notif-aprov[data-id="${CSS.escape(a.id)}"]`); return c ? [...c.querySelectorAll('.notif-aprov-botoes button')] : []; };
      ver.addEventListener('click', () => abrirReview(a, { de: ver, botoes: doCartao }));
      verReview.push(ver);
    }
    caixaPedido.append(el('strong', tituloDoPedido(a, a.agente === 'revy' || !a.agente ? 'Revy' : maiuscula(a.agente))), ...(linhas.length ? [dl] : []), ...verReview, el('span', `${a.onde ? `${a.onde} · ` : ''}${prazo}`), botoes);
    return caixaPedido;
  }
  // Texto do agente e do modelo entra só por textContent (el). Aprovar ou Recusar tira o item e baixa o número do sino.
  function pintarProspeccao() {
    if (!prospCaixa) return;
    prospCaixa.replaceChildren(); prospCaixa.hidden = !prospeccao.length && !prospAvisos.length;
    if (prospCaixa.hidden) return;
    prospCaixa.append(el('h3', 'Prospecção', 'notif-secao'));
    for (const a of prospAvisos) prospCaixa.append(avisoDeProspeccao(a));
    for (const p of prospeccao.filter(x => x.tipo === 'texto' || x.tipo === 'nicho')) prospCaixa.append(avisoDeProposta(p));
    for (const p of prospeccao.filter(x => !['envio', 'texto', 'nicho'].includes(x.tipo))) prospCaixa.append(pendenciaDeProspeccao(p));
    for (const g of gruposDeEnvio()) prospCaixa.append(grupoDeEnvio(g));
  }
  // Aviso da Prospecção (respondeu, esperando, desconectou...): a frase do servidor, o link do lead e o Visto.
  function avisoDeProspeccao(a) {
    const caixaAviso = el('div', undefined, 'notif-aprov notif-aprov-rotina notif-prosp'), ver = el('a', 'Abrir', 'notif-prosp-link');
    ver.href = a.link; const visto = el('button', 'Visto', 'notif-recusar'), retorno = el('span', undefined, 'notif-retorno'), botoes = el('div', undefined, 'notif-aprov-botoes');
    visto.type = 'button';
    visto.addEventListener('click', async () => {
      visto.disabled = true;
      try {
        const r = await fetch('/api/prospeccao/avisos/visto', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await pegarCsrf() }, body: JSON.stringify({ id: a.id }) });
        // 404 = já visto em outra aba: some do mesmo jeito.
        if (r.ok || r.status === 404) { prospAvisos = prospAvisos.filter(x => x.id !== a.id); contar(); pintarProspeccao(); return; }
        retorno.textContent = (await r.json().catch(() => ({}))).erro || 'Não foi possível concluir.';
      } catch { retorno.textContent = 'O painel não respondeu.'; }
      visto.disabled = false;
    });
    botoes.append(visto, retorno); if (a.link) botoes.prepend(ver);
    caixaAviso.append(el('strong', a.nomeDoAgente), el('span', a.texto), botoes);
    return caixaAviso;
  }
  // Texto e nicho propostos são decididos no chat do agente: aqui só o aviso do servidor e o link. Some quando a pendência é decidida.
  function avisoDeProposta(p) {
    const caixaAviso = el('div', undefined, 'notif-aprov notif-aprov-rotina notif-prosp notif-proposta'), botoes = el('div', undefined, 'notif-aprov-botoes');
    const ver = el('a', 'Decidir no chat', 'notif-prosp-link'); ver.href = p.link || `/conversa?agente=${encodeURIComponent(p.agente)}`;
    botoes.append(ver);
    caixaAviso.append(el('strong', p.tipo === 'texto' ? 'Texto para decidir' : 'Nicho para decidir'), el('span', p.aviso || `${p.nomeDoAgente} fez uma proposta.`), botoes);
    return caixaAviso;
  }
  // Os envios em ensaio, por agente e por dia: "8 aberturas em ensaio hoje". Abre a lista com o texto de cada um.
  const TIPO_DE_ENVIO = { abertura: ['abertura', 'aberturas'], lembrete: ['lembrete', 'lembretes'], 'follow-up': ['follow-up', 'follow-ups'], segunda: ['segunda mensagem', 'segundas mensagens'], resposta: ['resposta', 'respostas'] };
  function gruposDeEnvio() {
    const grupos = new Map();
    for (const p of prospeccao.filter(x => x.tipo === 'envio')) {
      const chave = `${p.agente}|${diaDe(p.criada)}`;
      if (!grupos.has(chave)) grupos.set(chave, { agente: p.agente, nomeDoAgente: p.nomeDoAgente, quando: p.criada, itens: [] });
      grupos.get(chave).itens.push(p);
    }
    return [...grupos.values()];
  }
  function grupoDeEnvio(g) {
    const porTipo = new Map(); for (const p of g.itens) porTipo.set(p.envio?.tipo, (porTipo.get(p.envio?.tipo) ?? 0) + 1);
    const partes = [...porTipo].map(([t, n]) => `${n} ${(TIPO_DE_ENVIO[t] ?? ['mensagem', 'mensagens'])[n === 1 ? 0 : 1]}`);
    const d = el('details', undefined, 'notif-aprov notif-prosp notif-envios'), r = el('summary');
    r.append(el('strong', `${partes.join(', ')} em ensaio ${['Hoje', 'Ontem'].includes(rotuloDia(g.quando)) ? rotuloDia(g.quando).toLowerCase() : `em ${new Date(g.quando).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`}`), el('span', g.nomeDoAgente));
    d.append(r); for (const p of g.itens) d.append(pendenciaDeProspeccao(p));
    d.open = abertosDeEnvio.has(`${g.agente}|${diaDe(g.quando)}`);
    d.addEventListener('toggle', () => { const k = `${g.agente}|${diaDe(g.quando)}`; if (d.open) abertosDeEnvio.add(k); else abertosDeEnvio.delete(k); });
    return d;
  }
  const abertosDeEnvio = new Set();
  function pendenciaDeProspeccao(p) {
    const caixaPedido = el('div', undefined, 'notif-aprov notif-aprov-rotina notif-prosp');
    const dl = el('dl', undefined, 'pedido-linhas'), linha = (r, v) => { if (v) dl.append(el('dt', r), el('dd', v)); };
    const lista = v => Array.isArray(v) ? v.map(x => typeof x === 'string' ? x : x?.nome ?? '').filter(Boolean).join(', ') : typeof v === 'string' ? v : '';
    if (p.tipo === 'nicho') {
      const n = p.nicho;
      linha('Nicho', n?.nome ?? '(o rascunho não existe mais)'); linha('Buscas', lista(n?.buscas)); linha('Cidades', lista(n?.cidades));
      linha('Entra', lista(n?.entra)); linha('Corta', lista(n?.corta)); linha('Persona', p.persona); linha('Molde da prévia', n?.molde);
    } else if (p.tipo === 'texto') {
      linha('Texto', p.texto?.chave); linha('Atual', p.texto?.atual ?? '(ainda não escrito)'); linha('Nova', p.texto?.nova);
    } else if (p.tipo === 'envio') {
      linha('Para', p.envio?.nomeExibicao); linha('Mensagem', p.envio?.texto); linha('Imagem', p.envio?.comImagem ? 'vai com a prévia' : '');
    }
    const sim = el('button', 'Aprovar', 'notif-aceitar'), nao = el('button', 'Recusar', 'notif-recusar'), retorno = el('span', undefined, 'notif-retorno');
    sim.type = nao.type = 'button';
    const decidir = async decisao => {
      sim.disabled = nao.disabled = true;
      try {
        const r = await fetch('/api/prospeccao/pendencias/decidir', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await pegarCsrf() }, body: JSON.stringify({ id: p.id, decisao }) });
        if (r.ok) { prospeccao = prospeccao.filter(x => x.id !== p.id); contar(); pintarProspeccao(); return; }
        retorno.textContent = (await r.json().catch(() => ({}))).erro || 'Não foi possível concluir.';
        if (r.status === 409) setTimeout(ler, 1500);
      } catch { retorno.textContent = 'O painel não respondeu.'; }
      sim.disabled = nao.disabled = false;
    };
    sim.addEventListener('click', () => decidir('aprovar')); nao.addEventListener('click', () => decidir('recusar'));
    const botoes = el('div', undefined, 'notif-aprov-botoes'); botoes.append(sim, nao, retorno);
    caixaPedido.append(el('strong', p.tipo === 'envio' ? (TIPO_DE_ENVIO[p.envio?.tipo]?.[0] ?? 'mensagem') : `${p.nomeDoAgente}: ${p.tipo === 'nicho' ? 'novo nicho' : 'mudança de texto'}`), dl, botoes);
    return caixaPedido;
  }
  const ROTULO_AVISO = { rotina: 'Rotina', lembrete: 'Lembrete', alerta: 'Alerta' };
  // Lista por dia, mais recente primeiro; os que chegaram desde a última abertura ganham o ponto aceso.
  let avisosMostrar = 8, destaque = 0;
  const diaDe = q => { const d = new Date(q); d.setHours(0, 0, 0, 0); return d.getTime(); };
  function rotuloDia(q) {
    const hoje = diaDe(Date.now()), dia = diaDe(q);
    if (dia === hoje) return 'Hoje';
    if (dia === hoje - 864e5) return 'Ontem';
    return new Date(q).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
  }
  function pintarAvisos() {
    if (!avisosCaixa) return;
    avisosCaixa.replaceChildren(); avisosCaixa.hidden = !feed.length;
    if (!feed.length) return;
    const cab = el('h3', 'Avisos', 'notif-secao');
    if (destaque) cab.append(el('span', destaque === 1 ? '1 novo' : `${destaque} novos`, 'notif-secao-n'));
    avisosCaixa.append(cab);
    let dia = null, lista = null;
    feed.slice(0, avisosMostrar).forEach((a, i) => {
      if (diaDe(a.quando) !== dia) {
        dia = diaDe(a.quando);
        avisosCaixa.append(el('p', rotuloDia(a.quando), 'notif-dia'));
        lista = avisosCaixa.appendChild(el('ul', undefined, 'notif-avisos-dia'));
      }
      const item = el('li'), d = el('details', undefined, `notif-aviso ${ROTULO_AVISO[a.tipo] ? a.tipo : 'alerta'}${i < destaque ? ' novo' : ''}`), r = el('summary');
      const meta = el('small', `${ROTULO_AVISO[a.tipo] ?? 'Aviso'} · ${new Date(a.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
      r.append(el('i'), el('span', a.titulo, 'notif-aviso-titulo'), meta);
      d.append(r, el('p', a.texto || 'Sem detalhes.'));
      item.append(d); lista.append(item);
    });
    if (feed.length > avisosMostrar) {
      const mais = el('button', `Mostrar mais ${Math.min(feed.length - avisosMostrar, 20)}`, 'notif-mais'); mais.type = 'button';
      mais.addEventListener('click', () => { avisosMostrar += 20; pintarAvisos(); avisosCaixa.querySelectorAll('summary')[avisosMostrar - 20]?.focus(); });
      avisosCaixa.append(mais);
    }
  }
  async function lerAvisos() {
    try {
      const r = await fetch('/api/avisos', { cache: 'no-store' }); if (!r.ok) return;
      const d = await r.json(); feed = d.avisos ?? []; novosAvisos = gaveta?.classList.contains('aberta') ? 0 : d.novos ?? 0;
      if (avisosVistos && !gaveta?.classList.contains('aberta')) {
        const chegou = feed.filter(a => !avisosVistos.has(a.id));
        if (chegou.length) toast(chegou.length === 1 ? `${ROTULO_AVISO[chegou[0].tipo] ?? 'Aviso'}: ${chegou[0].titulo}` : `${chegou.length} avisos novos`);
      }
      avisosVistos = new Set(feed.map(a => a.id)); contar(); pintarAvisos();
    } catch {}
  }
  async function marcarAvisosLidos() {
    if (!novosAvisos && !feed.length) return;
    novosAvisos = 0; contar();
    try { await pegarCsrf(); await fetch('/api/avisos/lidos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: '{}' }); } catch {}
  }
  // O mesmo aviso (toast) do resto do painel; "Ver" abre a gaveta.
  function toast(texto) {
    botao.classList.remove('tem'); void botao.offsetWidth; botao.classList.add('tem');
    mostrarAviso(texto, { ms: 7000, acao: { texto: 'Ver', fazer: () => abrir() } });
  }
  // Com a fila compartilhada: cartão com o título em negrito e bullets; "Ver mais" abre o pop-up da proposta, ou a gaveta
  // quando são várias. Parado com o mouse em cima, não some.
  function toastDaProposta({ titulo, itens = [], id }) {
    botao.classList.remove('tem'); void botao.offsetWidth; botao.classList.add('tem');
    avisos ||= document.body.appendChild(el('div', undefined, 'notif-avisos'));
    const t = el('div', undefined, 'notif-cartao'); t.setAttribute('role', 'status');
    const some = () => { t.classList.add('saindo'); setTimeout(() => t.remove(), 250); };
    let prazo; const esperar = () => { prazo = setTimeout(some, 12000); };
    const x = el('button', '×', 'notif-cartao-x'); x.type = 'button'; x.setAttribute('aria-label', 'Dispensar aviso'); x.addEventListener('click', some);
    const ver = el('button', 'Ver mais', 'notif-cartao-ver'); ver.type = 'button'; t.addEventListener('click', e => { if (e.target.closest('.notif-cartao-x')) return; some(); abrir(id); });
    t.append(el('strong', titulo));
    if (itens.length) { const ul = el('ul'); for (const i of itens) { const li = el('li'); if (i.rotulo) li.append(el('b', i.rotulo + ': ')); li.append(i.valor); ul.append(li); } t.append(ul); }
    t.append(ver, x);
    t.addEventListener('mouseenter', () => clearTimeout(prazo)); t.addEventListener('mouseleave', esperar);
    avisos.append(t); esperar();
  }
  function avisoDasPropostas(novas) {
    if (novas.length === 1) { const r = resumoDaProposta(novas[0]); return { titulo: r.titulo, itens: [{ rotulo: 'Tipo', valor: r.rotulo }, ...r.itens].slice(0, 3), id: novas[0].id }; }
    const itens = novas.slice(0, 3).map(p => ({ valor: resumoDaProposta(p).titulo }));
    if (novas.length > 3) itens.push({ valor: `e mais ${novas.length - 3}` });
    return { titulo: `${novas.length} novas propostas`, itens };
  }
  async function ler() {
    try {
      lerAvisos();
      const [r, ra, rp, rv] = await Promise.all([fetch('/api/fila', { cache: 'no-store' }), fetch('/api/aprovacoes/pendentes', { cache: 'no-store' }).catch(() => null), prospeccaoOff ? null : fetch('/api/prospeccao/pendencias', { cache: 'no-store' }).catch(() => null), prospeccaoOff ? null : fetch('/api/prospeccao/avisos', { cache: 'no-store' }).catch(() => null)]);
      if (!r.ok) return;
      const { pendentes, multipessoa } = await r.json();
      multi = multipessoa === true;
      if (ra?.ok) aprovacoes = (await ra.json()).aprovacoes ?? [];
      // 404 (módulo desligado) e 403 (não é o dono) deixam o grupo fora do sino.
      if (rp?.status === 404) prospeccaoOff = true;
      prospeccao = rp?.ok ? (await rp.json().catch(() => ({}))).pendencias ?? [] : [];
      prospAvisos = rv?.ok ? (await rv.json().catch(() => ({}))).avisos ?? [] : [];
      const ids = new Set([...pendentes.map(p => p.id), ...aprovacoes.map(a => `aprov-${a.id}`)]);
      contar(pendentes.length); pintarAprovacoes(); pintarProspeccao();
      if (conhecidas && !gaveta?.classList.contains('aberta')) {
        const novas = pendentes.filter(p => !conhecidas.has(p.id)), novosPedidos = aprovacoes.filter(a => !conhecidas.has(`aprov-${a.id}`));
        if (novosPedidos.length) toast(novosPedidos.length === 1 ? `Precisa da sua aprovação: ${novosPedidos[0].titulo}` : `${novosPedidos.length} pedidos de aprovação`);
        else if (novas.length) {
          if (multi) toastDaProposta(avisoDasPropostas(novas));
          else toast(novas.length === 1 ? `Nova proposta de @${novas[0].pessoa}` : `${novas.length} novas propostas para revisar`);
        }
      }
      conhecidas = ids;
      if (gaveta?.classList.contains('aberta')) fila?.atualizar();
    } catch {}
  }
  const SINO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15Z"/><path d="M10 21h4"/></svg>';
  // O que fazer em cada falha de ativarPush (push.js). Os passos técnicos mostram o erro do navegador por baixo.
  const MOTIVO_PUSH = {
    negado: 'O navegador bloqueou os avisos deste site. Clique no cadeado ao lado do endereço, ponha Notificações em Permitir e recarregue.',
    'sem-resposta': 'O pedido de permissão não foi respondido. No Chrome ele às vezes aparece só como um sino riscado na barra de endereço: clique nele e escolha Permitir.',
    registro: 'O navegador não registrou o serviço de avisos do painel. Recarregue a página e tente outra vez.',
    chave: 'O painel não entregou a chave dos avisos.',
    inscricao: 'O serviço de push do navegador recusou a inscrição. No Brave, ligue "Usar serviços do Google para mensagens push" em brave://settings/privacy.',
    servidor: 'O painel não guardou a inscrição deste aparelho.',
  };
  function montarCartaoPush(caixaPush, ativarPush) {
    const bloqueado = Notification.permission === 'denied';
    const icone = el('span', undefined, 'notif-push-icone'); icone.innerHTML = SINO;
    const texto = el('div', undefined, 'notif-push-texto');
    texto.append(el('strong', bloqueado ? 'Avisos bloqueados neste aparelho' : 'Avisos neste aparelho'),
      el('p', bloqueado ? MOTIVO_PUSH.negado : 'Pedidos de aprovação e propostas chegam mesmo com o painel fechado.'));
    const msg = el('p', undefined, 'notif-push-msg'); msg.setAttribute('role', 'status'); msg.hidden = true;
    caixaPush.replaceChildren(icone, texto);
    if (!bloqueado) {
      const acoes = el('div', undefined, 'notif-push-acoes');
      const ativar = el('button', 'Ativar', 'notif-push-ativar'), depois = el('button', 'Agora não', 'notif-push-depois');
      ativar.type = depois.type = 'button';
      depois.addEventListener('click', () => { try { localStorage.setItem('notif-push-depois', String(Date.now())); } catch {} caixaPush.hidden = true; });
      ativar.addEventListener('click', async () => {
        ativar.disabled = true; ativar.textContent = 'Ativando…'; msg.hidden = true; caixaPush.classList.remove('erro');
        const r = await ativarPush({ csrf: pegarCsrf, pedirPermissao: true }).catch(e => ({ ok: false, motivo: 'registro', detalhe: String(e) }));
        if (r.ok) {
          caixaPush.classList.add('ok'); texto.replaceChildren(el('strong', 'Avisos ativados'), el('p', 'Este aparelho recebe aprovações e propostas com o painel fechado.')); acoes.remove();
          setTimeout(() => { caixaPush.hidden = true; }, 6000); return;
        }
        if (r.motivo === 'negado') { montarCartaoPush(caixaPush, ativarPush); return; }
        caixaPush.classList.add('erro'); ativar.disabled = false; ativar.textContent = 'Tentar de novo';
        msg.replaceChildren(MOTIVO_PUSH[r.motivo] ?? 'Não deu para ativar.');
        if (r.detalhe) msg.append(el('code', r.detalhe));
        msg.hidden = false;
      });
      acoes.append(ativar, depois); caixaPush.append(acoes, msg);
    }
    caixaPush.hidden = false;
  }
  async function montar() {
    fundo = el('div', undefined, 'notif-fundo'); gaveta = el('aside', undefined, 'notif vidro');
    gaveta.setAttribute('role', 'dialog'); gaveta.setAttribute('aria-modal', 'true'); gaveta.setAttribute('aria-labelledby', 'notif-titulo'); gaveta.tabIndex = -1;
    const cab = el('header'), x = el('button', '×', 'notif-x'); x.type = 'button'; x.setAttribute('aria-label', 'Fechar notificações');
    const t = el('h2', 'Notificações'); t.id = 'notif-titulo';
    const exp = el('button', undefined, 'notif-expandir'); exp.type = 'button';
    exp.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
    const larga = on => { gaveta.classList.toggle('larga', on); exp.setAttribute('aria-pressed', String(on)); exp.setAttribute('aria-label', on ? 'Voltar ao tamanho normal' : 'Expandir a gaveta'); exp.title = exp.getAttribute('aria-label'); };
    let guardada = false; try { guardada = localStorage.getItem('notif-larga') === '1'; } catch {}
    larga(guardada);
    exp.addEventListener('click', () => { const on = !gaveta.classList.contains('larga'); larga(on); try { localStorage.setItem('notif-larga', on ? '1' : '0'); } catch {} });
    cab.append(t, exp, x);
    aprovCaixa = el('div', undefined, 'notif-aprovs'); caixa = el('div', undefined, 'notif-lista');
    // Colheita da semana: a lista que o dono recebe, agrupada por tipo; as propostas dela se aprovam logo abaixo.
    const colheita = el('details', undefined, 'notif-colheita'), titulo = el('summary'), resumoColheita = el('span', undefined, 'notif-colheita-resumo'), corpoColheita = el('div', undefined, 'notif-colheita-corpo');
    titulo.append('Colheita da semana', resumoColheita); colheita.append(titulo, corpoColheita);
    let colhido = false;
    colheita.addEventListener('toggle', async () => {
      if (!colheita.open || colhido) return;
      corpoColheita.replaceChildren(el('p', 'Carregando…'));
      try {
        const r = await fetch('/api/fila/colheita', { cache: 'no-store' });
        if (!r.ok) throw new Error();
        const g = agruparColheita((await r.json()).texto); colhido = true;
        corpoColheita.replaceChildren(...gruposDaColheita(g));
        const n = (k, um, varios) => g[k].length ? `${g[k].length} ${g[k].length === 1 ? um : varios}` : '';
        resumoColheita.textContent = [n('propostas', 'proposta', 'propostas'), n('erros', 'erro', 'erros'), n('skills', 'skill falhou', 'skills falharam')].filter(Boolean).join(' · ');
      } catch { corpoColheita.replaceChildren(el('p', 'Não deu para montar a colheita agora. Feche e abra de novo.')); }
    });
    // Ativar avisos: o iPhone só aceita o pedido de permissão vindo de um toque, então é um botão.
    const avisoPush = el('section', undefined, 'notif-push'); avisoPush.hidden = true;
    import('/push.js').then(async ({ pushPossivel, pushAtivo, ativarPush }) => {
      if (!pushPossivel() || await pushAtivo()) return;
      let adiado = 0; try { adiado = Number(localStorage.getItem('notif-push-depois')) || 0; } catch {}
      if (Notification.permission !== 'denied' && Date.now() - adiado < 14 * 864e5) return;
      montarCartaoPush(avisoPush, ativarPush);
    }).catch(() => {});
    const rolagem = el('div', undefined, 'notif-scroll');
    avisosCaixa = el('div', undefined, 'notif-avisos-lista'); avisosCaixa.hidden = true;
    prospCaixa = el('div', undefined, 'notif-aprovs'); prospCaixa.hidden = true;
    rolagem.append(avisoPush, aprovCaixa, prospCaixa, avisosCaixa, colheita, caixa);
    gaveta.append(cab, rolagem); pintarAprovacoes(); pintarProspeccao(); pintarAvisos(); document.body.append(fundo, gaveta);
    x.addEventListener('click', fechar); fundo.addEventListener('click', fechar);
    gaveta.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = [...gaveta.querySelectorAll('button:not(:disabled),a[href],summary,[tabindex]:not([tabindex="-1"])')]; if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    const { criarFila } = await import('/fila.js'); await pegarCsrf();
    fila = criarFila({ container: caixa, csrf: () => csrf, aoMudar: contar, aoLer: ({ multipessoa }) => { multi = multipessoa === true; }, aoExpirar: () => { location.href = '/entrar'; },
      aoResolver: () => { conhecidas = null; ler(); } });
  }
  async function abrir(idProposta) {
    if (!gaveta) await montar();
    fundo.classList.add('aberta'); gaveta.classList.add('aberta'); botao.setAttribute('aria-expanded', 'true');
    document.body.classList.add('notif-aberta'); destaque = novosAvisos; avisosMostrar = 8; pintarAvisos(); const lendo = fila.atualizar(); marcarAvisosLidos(); gaveta.querySelector('.notif-x').focus();
    // Espera a leitura: sem ela, a que termina por último trocaria "já foi resolvida" por "Nenhuma proposta pendente".
    if (idProposta) { await lendo; await fila.abrirProposta(idProposta); }
  }
  function fechar() {
    if (!gaveta?.classList.contains('aberta')) return;
    fundo.classList.remove('aberta'); gaveta.classList.remove('aberta'); botao.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('notif-aberta'); botao.focus();
  }
  botao.addEventListener('click', () => gaveta?.classList.contains('aberta') ? fechar() : abrir());
  // Com o pop-up da proposta ou o da review aberto, o Esc fecha só ele e a gaveta fica.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('dialog.fila-det[open], dialog.rev-pop[open]')) fechar(); });
  // Item "Propostas" do menu: abre a gaveta sem recarregar a página. Com tecla de abrir em outra aba, o link segue normal.
  document.addEventListener('click', e => {
    const item = e.target.closest?.('#trilho [data-s="fila"]');
    if (!item || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); abrir();
  });
  let timer;
  const ligar = () => { clearInterval(timer); timer = setInterval(ler, 45000); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInterval(timer); else { ler(); ligar(); } });
  window.addEventListener('focus', ler);
  ler(); ligar();
  // Toque no push de proposta (`?fila` ou `?fila=<id>`): abre a gaveta (e o pop-up dela, com id) e tira o parâmetro do endereço.
  const pedido = new URLSearchParams(location.search);
  if (pedido.has('fila')) { const idProposta = pedido.get('fila') || undefined; pedido.delete('fila'); history.replaceState(null, '', location.pathname + (pedido.size ? `?${pedido}` : '') + location.hash); abrir(idProposta); }
  // Push (ops/operacao/push.mjs): a aba aberta avisa que está aqui, e quem já deu permissão renova a inscrição.
  import('/push.js').then(({ inscreverPush, manterPresenca }) => {
    manterPresenca({ csrf: pegarCsrf });
    inscreverPush({ csrf: pegarCsrf }).catch(() => {});
  }).catch(() => {});
}
