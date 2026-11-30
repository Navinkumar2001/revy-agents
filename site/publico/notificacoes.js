// Notificações do painel: sino no trilho, gaveta com os pedidos de aprovação e a fila de propostas, e aviso quando chega um novo.
import { agruparColheita } from '/fila-modelo.mjs';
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
  let csrf = '', conhecidas = null, fila = null, gaveta, painel, fundo, avisos, caixa, aprovCaixa;
  // Pedidos de aprovaAA�o pendentes (ops/aprovacao/aprovacao.mjs) e quantas propostas a fila tem: o nA�mero do sino soma os dois.
  let aprovacoes = [], nPropostas = 0;
  // Resultado de rotina, lembrete e alerta (ops/operacao/avisos.mjs): `novos` são os que chegaram depois da última abertura da gaveta.
  let feed = [], novosAvisos = 0, avisosVistos = null, avisosCaixa;
  const pegarCsrf = async () => csrf || (csrf = (await (await fetch('/api/agente', { cache: 'no-store' })).json()).csrf);
  function contar(propostas = nPropostas) {
    nPropostas = propostas;
    const n = propostas + vivos().length + novosAvisos, partes = [];
    if (vivos().length) partes.push(`${vivos().length} ${vivos().length === 1 ? 'pedido de aprovação' : 'pedidos de aprovação'}`);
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
    aprovCaixa.append(el('h3', 'Esperando sua aprovação', 'notif-aprov-titulo'));
    for (const a of lista) {
      const min = Math.max(0, Math.ceil((a.expira - Date.now()) / 60000));
      aprovCaixa.append(pedidoDeAprovacao(a, min > 90 ? `expira em ${Math.round(min / 60)} h` : `expira em ${min} min`));
    }
  }
  // Todo pedido tem Aceitar e Recusar. No painel quem decide é a conversa (o navegador manda "Aprovado: …" ao agente),
  // então os botões levam até ela; nos demais caminhos o sino decide aqui e o servidor cuida da retomada.
  function pedidoDeAprovacao(a, prazo) {
    const caixaPedido = el('div', undefined, 'notif-aprov notif-aprov-rotina');
    const sim = el('button', 'Aceitar', 'notif-aceitar'), nao = el('button', 'Recusar', 'notif-recusar'), retorno = el('span', undefined, 'notif-retorno');
    sim.type = nao.type = 'button';
    const decidir = async (decisao) => {
      if (a.caminho === 'painel') { location.href = `/conversa?abrir=${encodeURIComponent(a.sessao ?? '')}&aprov=${encodeURIComponent(a.id)}&decisao=${decisao}`; return; }
      sim.disabled = nao.disabled = true;
      try {
        const r = await fetch('/api/aprovacoes/decidir', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await pegarCsrf() }, body: JSON.stringify({ id: a.id, decisao }) });
        const d = await r.json().catch(() => ({}));
        const aceito = a.caminho === 'telegram' ? 'Aceito. O agente continua pelo Telegram.' : 'Aceito.';
        retorno.textContent = r.ok ? (decisao === 'aceitar' ? aceito : 'Recusado.') : (d.erro || 'Não foi possível concluir.');
        if (r.ok) setTimeout(ler, 800); else sim.disabled = nao.disabled = false;
      } catch { retorno.textContent = 'O painel não respondeu.'; sim.disabled = nao.disabled = false; }
    };
    sim.addEventListener('click', () => decidir('aceitar')); nao.addEventListener('click', () => decidir('recusar'));
    const botoes = el('div', undefined, 'notif-aprov-botoes'); botoes.append(sim, nao);
    if (a.caminho === 'painel') { const ver = el('a', 'Abrir conversa'); ver.href = `/conversa?abrir=${encodeURIComponent(a.sessao ?? '')}`; botoes.append(ver); }
    botoes.append(retorno);
    caixaPedido.append(el('strong', a.titulo), el('span', `${a.onde ? `${a.onde} · ` : ''}${prazo}`), botoes);
    return caixaPedido;
  }
  const ROTULO_AVISO = { rotina: 'Rotina', lembrete: 'Lembrete', alerta: 'Alerta' };
  function pintarAvisos() {
    if (!avisosCaixa) return;
    avisosCaixa.replaceChildren(); avisosCaixa.hidden = !feed.length;
    if (!feed.length) return;
    avisosCaixa.append(el('h3', 'Avisos', 'notif-aprov-titulo'));
    for (const a of feed.slice(0, 15)) {
      const d = el('details', undefined, 'notif-aviso'), r = el('summary');
      r.append(el('b', ROTULO_AVISO[a.tipo] ?? 'Aviso'), ' ' + a.titulo, el('small', ' ' + new Date(a.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
      d.append(r, el('p', a.texto || 'Sem texto.'));
      avisosCaixa.append(d);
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
  function toast(texto) {
    botao.classList.remove('tem'); void botao.offsetWidth; botao.classList.add('tem');
    avisos ||= document.body.appendChild(el('div', undefined, 'notif-avisos'));
    const t = el('button', texto, 'notif-toast'); t.type = 'button'; t.setAttribute('role', 'status');
    const fechar = () => { t.classList.add('saindo'); setTimeout(() => t.remove(), 250); };
    t.addEventListener('click', () => { fechar(); abrir(); }); avisos.append(t); setTimeout(fechar, 7000);
  }
  async function ler() {
    try {
      lerAvisos();
      const [r, ra] = await Promise.all([fetch('/api/fila', { cache: 'no-store' }), fetch('/api/aprovacoes/pendentes', { cache: 'no-store' }).catch(() => null)]);
      if (!r.ok) return;
      const { pendentes } = await r.json();
      if (ra?.ok) aprovacoes = (await ra.json()).aprovacoes ?? [];
      const ids = new Set([...pendentes.map(p => p.id), ...aprovacoes.map(a => `aprov-${a.id}`)]);
      contar(pendentes.length); pintarAprovacoes();
      if (conhecidas && !gaveta?.classList.contains('aberta')) {
        const novas = pendentes.filter(p => !conhecidas.has(p.id)), novosPedidos = aprovacoes.filter(a => !conhecidas.has(`aprov-${a.id}`));
        if (novosPedidos.length) toast(novosPedidos.length === 1 ? `Precisa da sua aprovação: ${novosPedidos[0].titulo}` : `${novosPedidos.length} pedidos de aprovação`);
        else if (novas.length) toast(novas.length === 1 ? `Nova proposta de @${novas[0].pessoa}` : `${novas.length} novas propostas para revisar`);
      }
      conhecidas = ids;
      if (gaveta?.classList.contains('aberta')) fila?.atualizar();
    } catch {}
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
    const avisoPush = el('div', undefined, 'notif-push'); avisoPush.hidden = true;
    import('/push.js').then(({ pushPossivel, inscreverPush }) => {
      if (!pushPossivel() || Notification.permission === 'granted') return;
      if (Notification.permission === 'denied') { avisoPush.append(el('p', 'Os avisos estão bloqueados neste aparelho. Libere nos ajustes do navegador para receber propostas com o painel fechado.')); avisoPush.hidden = false; return; }
      const b = el('button', 'Ativar avisos neste aparelho', 'acao'); b.type = 'button';
      const msg = el('small'); msg.setAttribute('role', 'status');
      b.addEventListener('click', async () => {
        b.disabled = true;
        const ok = await inscreverPush({ csrf: pegarCsrf, pedirPermissao: true }).catch(() => false);
        if (ok) { avisoPush.replaceChildren(el('p', 'Avisos ativados. Propostas novas chegam mesmo com o painel fechado.')); return; }
        b.disabled = false; msg.textContent = Notification.permission === 'denied' ? 'Permissão negada. Libere nos ajustes do navegador.' : 'Não deu para ativar agora. Tente de novo.';
      });
      avisoPush.append(el('p', 'Receba propostas e pedidos de aprovação com o painel fechado.'), b, msg); avisoPush.hidden = false;
    }).catch(() => {});
    const rolagem = el('div', undefined, 'notif-scroll');
    avisosCaixa = el('div', undefined, 'notif-avisos-lista'); avisosCaixa.hidden = true;
    rolagem.append(avisoPush, aprovCaixa, avisosCaixa, colheita, caixa);
    gaveta.append(cab, rolagem); pintarAprovacoes(); pintarAvisos(); document.body.append(fundo, gaveta);
    x.addEventListener('click', fechar); fundo.addEventListener('click', fechar);
    gaveta.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = [...gaveta.querySelectorAll('button:not(:disabled),a[href],summary,[tabindex]:not([tabindex="-1"])')]; if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    const { criarFila } = await import('/fila.js'); await pegarCsrf();
    fila = criarFila({ container: caixa, csrf: () => csrf, aoMudar: contar, aoExpirar: () => { location.href = '/entrar'; },
      aoResolver: () => { conhecidas = null; ler(); } });
  }
  async function abrir() {
    if (!gaveta) await montar();
    fundo.classList.add('aberta'); gaveta.classList.add('aberta'); botao.setAttribute('aria-expanded', 'true');
    document.body.classList.add('notif-aberta'); fila.atualizar(); marcarAvisosLidos(); gaveta.querySelector('.notif-x').focus();
  }
  function fechar() {
    if (!gaveta?.classList.contains('aberta')) return;
    fundo.classList.remove('aberta'); gaveta.classList.remove('aberta'); botao.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('notif-aberta'); botao.focus();
  }
  botao.addEventListener('click', () => gaveta?.classList.contains('aberta') ? fechar() : abrir());
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fechar(); });
  let timer;
  const ligar = () => { clearInterval(timer); timer = setInterval(ler, 45000); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInterval(timer); else { ler(); ligar(); } });
  window.addEventListener('focus', ler);
  ler(); ligar();
  // Toque no push de proposta (`?fila`): abre direto a gaveta e tira o parâmetro do endereço.
  const pedido = new URLSearchParams(location.search);
  if (pedido.has('fila')) { pedido.delete('fila'); history.replaceState(null, '', location.pathname + (pedido.size ? `?${pedido}` : '') + location.hash); abrir(); }
  // Push (ops/operacao/push.mjs): a aba aberta avisa que está aqui, e quem já deu permissão renova a inscrição.
  import('/push.js').then(({ inscreverPush, manterPresenca }) => {
    manterPresenca({ csrf: pegarCsrf });
    inscreverPush({ csrf: pegarCsrf }).catch(() => {});
  }).catch(() => {});
}
