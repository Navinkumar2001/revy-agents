// A tela de voz da Conversa: o botão Falar, a tela que cobre a página e a chamada em si (microfone, WebSocket do Google,
// ferramentas, transcrição e o cartão de aprovação). Só o dono, com o módulo `voz` ligado; conversa.js carrega este arquivo
// por import() quando o /api/agente traz `voz`. Nada daqui roda sem o clique: microfone e áudio só nascem dentro dele.
import { tx, txDado, txData } from './idioma.mjs';
import { TAXA_ENTRADA, TAXA_SAIDA, rotuloDaVoz, criarTranscritor, deBase64, deFloat, estadoDaVoz, legendaCurta, mensagemDeAudio, mensagemDeContexto, mensagemDeDecisao, mensagemDeJeito, nivel as nivelDe, paraPcm16, pcmDeBytes, pedidoDaChamada, reamostrar, respostaDeFerramenta, urlDoGoogle } from './voz.mjs';
import { aprovacaoValida, situacaoDaAprovacao } from './passos.mjs';

// Por que a chamada acabou sem a pessoa pedir: vira a linha de erro da Conversa.
export const MOTIVOS_DA_VOZ = {
  teto: tx('A conversa por voz chegou ao tempo máximo.'),
  silencio: tx('A conversa por voz terminou depois de um tempo sem fala.'),
  queda: tx('A conversa por voz caiu. Toque em Falar para tentar de novo.'),
};

// Para o dono, só a frase de NAO_PRONTA; o técnico (`partes`: variável, .env, gateway) vai num "Detalhes" fechado.
const NAO_PRONTA = tx('A voz ainda não está pronta. Avise quem instalou o Revy Agents.');
const FRASE_GATEWAY = tx('O gateway ainda não carregou a voz. Reinicie o gateway.');
// O servidor não conhece mais esta chamada (teto, segunda chamada, reinício do painel): a tela fecha como numa queda.
const encerradaNoServidor = (e) => [403, 404, 410].includes(e?.status);
const AVISO_FIM = tx('Depois de colocar, reinicie o gateway e o painel.');
const LEGENDA_CELULAR = 70, LEGENDA_TELA = 140;
const ESPERA_PREPARO_MS = 15_000, ESPERA_INICIAR_MS = 30_000, AVISO_DECISAO_MS = 3000, PASSO_VIGIA_MS = 3000, ULTIMO_MINUTO_MS = 60_000;

// O que falta no servidor, em frase. `partes` alterna texto e nome de variável (este último vai em <code>).
export function fraseDaFalta(falta) {
  const lista = Array.isArray(falta) ? falta.filter((x) => typeof x === 'string') : [];
  const chave = !lista.length || lista.includes('GEMINI_API_KEY'), token = lista.includes('OPENCLAW_GATEWAY_TOKEN');
  const quais = [];
  if (chave) quais.push([tx('a chave do Gemini'), 'GEMINI_API_KEY']);
  if (token) quais.push([tx('o token do gateway'), 'OPENCLAW_GATEWAY_TOKEN']);
  const partes = [tx('Falta ')];
  quais.forEach(([nome, variavel], i) => { partes.push(`${i ? tx(' e ') : ''}${nome} (`, { codigo: variavel }, ')'); });
  partes.push(tx` no .env do servidor. ${AVISO_FIM}`);
  return { status: tx('Falta configurar a voz'), texto: NAO_PRONTA, partes };
}

// A mensagem do servidor no /iniciar -> o que a tela mostra. "O gateway não carregou a voz" é o 503 de sessão recusada.
export function quadroDoErroDeIniciar(mensagem) {
  const m = String(mensagem ?? '');
  if (/não está disponível agora/i.test(m)) return { estado: 'nao-pronta', sinal: 'reiniciar', status: tx('Falta reiniciar o agente'), texto: NAO_PRONTA, partes: [FRASE_GATEWAY] };
  if (/não está ligada/i.test(m)) return { estado: 'nao-pronta', sinal: 'chave', status: tx('Falta ligar a voz'), texto: NAO_PRONTA, partes: [tx`A voz ainda não está ligada no servidor. ${AVISO_FIM}`] };
  return { estado: 'nao-pronta', sinal: 'reiniciar', status: tx('Não consegui conectar a voz'), texto: m && m.length < 160 ? m : tx('Tente de novo em instantes.') };
}

// Microfone recusado ou ausente -> quadro. NotAllowed e Security: a pessoa (ou a política da página) bloqueou.
export function quadroDoErroDeMicrofone(e) {
  const nome = e?.name ?? '';
  if (nome === 'NotFoundError' || nome === 'OverconstrainedError') return { estado: 'sem-suporte', sinal: 'mic', status: tx('Não achei um microfone'), texto: tx('Ligue um microfone neste aparelho e toque em Falar de novo.') };
  if (nome === 'NotAllowedError' || nome === 'SecurityError') return { estado: 'sem-suporte', sinal: 'mic', status: tx('O microfone está bloqueado'), texto: tx('Libere o microfone para este site nas configurações do navegador e toque em Falar de novo.') };
  return { estado: 'sem-suporte', sinal: 'mic', status: tx('Não consegui abrir o microfone'), texto: tx('Feche o que estiver usando o microfone e toque em Falar de novo.') };
}
export const QUADRO_SEM_SUPORTE = { estado: 'sem-suporte', sinal: 'mic', status: tx('Este navegador não conversa por voz'), texto: tx('Abra o painel no Chrome, no Edge ou no Safari atualizado para usar a voz.') };

// Contexto pré-carregado: cada camada do panorama é pedida assim que o /iniciar volta e entra na sessão assim que ela está
// aberta. A que chega antes da sessão espera na fila; uma camada lenta não segura a rápida; falha ou camada vazia é ignorada.
export function criarEntregaDeContexto({ enviar }) {
  let aberta = false;
  const fila = [];
  return {
    chegou(msg) { if (!msg) return; if (aberta) enviar(msg); else fila.push(msg); },
    abrir() { aberta = true; while (fila.length) enviar(fila.shift()); },
    get esperando() { return fila.length; },
  };
}

export const maxDaLegenda = (celular) => (celular ? LEGENDA_CELULAR : LEGENDA_TELA);
export const restanteTexto = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// --- DOM ---
const SVG = 'http://www.w3.org/2000/svg';
function el(tag, { classe, id, texto, atributos } = {}, ...filhos) {
  const n = document.createElement(tag);
  if (classe) n.className = classe;
  if (id) n.id = id;
  if (texto != null) n.textContent = texto;
  for (const [k, v] of Object.entries(atributos ?? {})) n.setAttribute(k, v);
  n.append(...filhos);
  return n;
}
function icone(caminhos, { id, classe } = {}) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  if (id) s.id = id;
  if (classe) s.setAttribute('class', classe);
  for (const c of [].concat(caminhos)) {
    const p = document.createElementNS(SVG, c.tag ?? 'path');
    for (const [k, v] of Object.entries(c.d ? { d: c.d } : c)) if (k !== 'tag') p.setAttribute(k, v);
    s.append(p);
  }
  return s;
}
const ICONES = {
  ondas: [{ d: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2' }],
  chave: [{ tag: 'circle', cx: 8, cy: 15, r: 4 }, { d: 'm11 12 9-9m-3 3 3 3m-6 0 2 2' }],
  reiniciar: [{ d: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v4.5h-4.5' }],
  mic: [{ tag: 'rect', x: 9, y: 3, width: 6, height: 11, rx: 3 }, { d: 'M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16' }],
  relogio: [{ tag: 'circle', cx: 12, cy: 13, r: 8 }, { d: 'M12 9v4l2.5 2M9.5 2.5h5' }],
  desligar: [{ d: 'M3.5 14.5c4.7-4.6 12.3-4.6 17 0l-2.3 2.6-3.6-1.6.1-2.4a12 12 0 0 0-5.4 0l.1 2.4-3.6 1.6Z' }],
};

function montarDom() {
  const botao = el('button', { id: 'voz', classe: 'cv-falar', atributos: { type: 'button', 'aria-label': tx('Falar, conversar por voz'), title: tx('Conversar por voz'), 'aria-haspopup': 'dialog' } }, icone(ICONES.ondas), el('span', { texto: tx('Falar') }));
  const sinais = Object.fromEntries(['chave', 'reiniciar', 'mic'].map((n) => [n, icone(ICONES[n], { id: `voz-sinal-${n}` })]));
  for (const s of Object.values(sinais)) s.setAttribute('hidden', '');
  const sinal = el('span', { id: 'voz-sinal', classe: 'vz-sinal', atributos: { 'aria-hidden': 'true', hidden: '' } }, ...Object.values(sinais));
  const orbe = el('div', { id: 'voz-orbe', classe: 'vz-orbe', atributos: { 'aria-hidden': 'true' } }, el('i', { classe: 'vz-anel vz-anel-1' }), el('i', { classe: 'vz-anel vz-anel-2' }), el('i', { classe: 'vz-nucleo' }));
  const tetoTempo = el('b', { id: 'voz-teto-tempo' });
  const teto = el('p', { id: 'voz-teto', classe: 'vz-teto', atributos: { hidden: '' } }, icone(ICONES.relogio), el('span', {}, tx('Termina em '), tetoTempo));
  const estado = el('p', { id: 'voz-estado', classe: 'vz-estado', atributos: { role: 'status' } });
  const legenda = el('p', { id: 'voz-legenda', classe: 'vz-legenda' });
  const falta = el('p', { id: 'voz-falta', classe: 'vz-falta', atributos: { hidden: '' } });
  const detalhesTexto = el('p', {});
  const detalhes = el('details', { id: 'voz-detalhes', classe: 'vz-detalhes', atributos: { hidden: '' } }, el('summary', {}, tx('Detalhes')), detalhesTexto);
  const aprovacao = el('section', { id: 'voz-aprovacao', classe: 'cv-aprov pendente esperando vz-aprov', atributos: { 'aria-labelledby': 'voz-aprov-acao', hidden: '' } });
  const centro = el('div', { classe: 'vz-centro' }, orbe, sinal, estado, legenda, falta, detalhes, aprovacao);
  const encerrarTexto = el('span', { id: 'voz-encerrar-t', texto: tx('Encerrar') });
  const encerrar = el('button', { id: 'voz-encerrar', classe: 'vz-encerrar', atributos: { type: 'button' } }, icone(ICONES.desligar, { classe: 'vz-encerrar-ic' }), encerrarTexto);
  const pe = el('div', { classe: 'vz-pe' }, encerrar, el('p', { classe: 'vz-dica', texto: tx('Esc também encerra') }));
  const tela = el('div', { id: 'voz-tela', classe: 'vz', atributos: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'voz-titulo', 'data-estado': 'conectando', hidden: '' } },
    el('h2', { id: 'voz-titulo', classe: 'visually-hidden', texto: tx('Conversa por voz') }), teto, centro, pe);
  return { botao, tela, orbe, sinal, sinais, teto, tetoTempo, estado, legenda, falta, detalhes, detalhesTexto, aprovacao, encerrar, encerrarTexto };
}

export function montarVoz({ estado: estadoInicial, pedir, conversaAtual, csrf = () => '', aoFalar = () => {}, aoFechar = () => {}, aoErro = () => {} }) {
  let estado = estadoInicial ?? {};
  if (!document.querySelector('link[href="/voz.css"]')) document.head.append(el('link', { atributos: { rel: 'stylesheet', href: '/voz.css' } }));
  const d = montarDom();
  document.body.append(d.tela);
  // O botão fica na caixa de mensagem, ao lado do microfone (antes do enviar); sem a caixa, no cabeçalho.
  const mic = document.querySelector('#gravar');
  if (mic) mic.after(d.botao); else (document.querySelector('.cv-topo') ?? document.body).append(d.botao);

  const movel = matchMedia('(max-width:760px)'), reduzir = matchMedia('(prefers-reduced-motion: reduce)');
  let c = null; // a chamada aberta; null com a tela fechada
  let aberta = false;

  const tela = d.tela;
  function pintarQuadro(q) {
    tela.dataset.estado = q.estado;
    tela.classList.remove('vz-esperando');
    tela.toggleAttribute('data-fechar', true);
    d.estado.textContent = q.status;
    d.legenda.toggleAttribute('hidden', true); d.legenda.textContent = '';
    d.aprovacao.toggleAttribute('hidden', true); d.teto.toggleAttribute('hidden', true);
    d.orbe.toggleAttribute('hidden', true); d.sinal.toggleAttribute('hidden', false);
    for (const [nome, s] of Object.entries(d.sinais)) s.toggleAttribute('hidden', nome !== q.sinal);
    d.falta.toggleAttribute('hidden', false);
    d.falta.textContent = q.texto ?? '';
    d.detalhes.open = false; d.detalhes.toggleAttribute('hidden', !q.partes?.length);
    d.detalhesTexto.replaceChildren(...(q.partes ?? []).map((p) => (typeof p === 'string' ? document.createTextNode(p) : el('code', { texto: p.codigo }))));
    d.encerrarTexto.textContent = tx('Fechar');
  }
  function pintarChamada() {
    const esperando = Boolean(c?.cartao);
    const base = estadoDaVoz({ pensando: c.consultas.size > 0, falando: c.falando });
    tela.dataset.estado = c.conectando ? 'conectando' : base;
    tela.classList.toggle('vz-esperando', esperando);
    tela.toggleAttribute('data-fechar', false);
    d.estado.textContent = esperando ? tx('Esperando sua aprovação') : rotuloDaVoz(tela.dataset.estado, c.dados?.nome);
    d.orbe.toggleAttribute('hidden', false); d.sinal.toggleAttribute('hidden', true); d.falta.toggleAttribute('hidden', true); d.detalhes.toggleAttribute('hidden', true);
    const aviso = c.aviso, mostrarLegenda = !esperando;
    d.legenda.toggleAttribute('hidden', !mostrarLegenda);
    if (aviso) { d.legenda.dataset.lado = aviso.lado; d.legenda.textContent = aviso.texto; }
    else { d.legenda.dataset.lado = c.legenda.lado; d.legenda.textContent = c.legenda.texto ? legendaCurta(c.legenda.texto, maxDaLegenda(movel.matches)) : ''; }
    d.aprovacao.toggleAttribute('hidden', !esperando);
    d.encerrarTexto.textContent = tx('Encerrar');
  }

  // A página de trás fica inerte enquanto a tela está aberta (Tab e leitor de tela ficam dentro dela).
  let inertes = [];
  function travarPagina() {
    inertes = [...document.body.children].filter((n) => n !== tela && !n.inert && n.tagName !== 'SCRIPT');
    for (const n of inertes) n.inert = true;
  }
  function soltarPagina() { for (const n of inertes) n.inert = false; inertes = []; }

  function aoTeclar(ev) {
    if (!aberta) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fechar('esc'); return; }
    if (ev.key !== 'Tab') return;
    const focaveis = [...tela.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent !== null);
    if (!focaveis.length) return;
    const i = focaveis.indexOf(document.activeElement), ultimo = focaveis.length - 1;
    if (ev.shiftKey ? i <= 0 : i === ultimo || i < 0) { ev.preventDefault(); focaveis[ev.shiftKey ? ultimo : 0].focus(); }
  }

  function abrir() {
    if (aberta) return;
    aberta = true;
    tela.hidden = false; travarPagina();
    document.addEventListener('keydown', aoTeclar, true);
    d.encerrar.focus();
    if (estado.pronta === false) { pintarQuadro({ estado: 'nao-pronta', sinal: 'chave', ...fraseDaFalta(estado.falta) }); return; }
    const podeVoz = Boolean(navigator.mediaDevices?.getUserMedia && window.AudioContext && window.AudioWorkletNode && window.WebSocket);
    if (!podeVoz) { pintarQuadro(QUADRO_SEM_SUPORTE); return; }
    const nova = novaChamada(); c = nova;
    // Os contextos de áudio nascem aqui, dentro do clique: o iPhone só libera o som assim.
    try {
      nova.entrada = new AudioContext({ sampleRate: TAXA_ENTRADA }); nova.saida = new AudioContext({ sampleRate: TAXA_SAIDA });
      nova.entrada.resume?.().catch(() => {}); nova.saida.resume?.().catch(() => {});
    } catch { c = null; pintarQuadro(QUADRO_SEM_SUPORTE); return; }
    pintarChamada();
    conectar(nova).catch((e) => { if (c === nova && !nova.fechada) falhar(e); });
  }

  function novaChamada() {
    return {
      fechada: false, conectando: true, pronto: false, consultas: new Map(), falando: false, legenda: { lado: 'user', texto: '' }, aviso: null, cartao: null,
      fontes: new Set(), trilhas: [], ws: null, entrada: null, saida: null, nivelEntrada: 0, nivelSaida: 0, ultimaAtividade: Date.now(), t0: Date.now(),
      minutos: 10, silencio: 60, timers: new Set(), vigia: null, tique: null, quadro: 0, nivel: 0, entradaN: 0, desvio: 0, dados: null,
      pendente: false, salvando: new Set(),
    };
  }

  // Erro antes ou durante o preparo: uma frase simples na própria tela, nunca pilha de erro.
  function falhar(e) {
    if (!c || c.fechada) return;
    if (c.dados?.chamada) pedir('/api/agente/voz/encerrar', { chamada: c.dados.chamada }).catch(() => {});
    const q = e?.etapa === 'microfone' ? quadroDoErroDeMicrofone(e.causa) : e?.etapa === 'iniciar' ? quadroDoErroDeIniciar(e.message) : { estado: 'nao-pronta', sinal: 'reiniciar', status: tx('A conversa por voz não conectou'), texto: tx('Tente de novo em instantes.') };
    desmontarChamada();
    pintarQuadro(q);
  }

  async function conectar(chamada) {
    let fluxo;
    try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
    catch (causa) { throw Object.assign(new Error('microfone'), { etapa: 'microfone', causa }); }
    chamada.trilhas = fluxo.getAudioTracks();
    if (chamada.fechada) { for (const t of fluxo.getTracks()) t.stop(); return; }
    // A conversa da chamada fica congelada aqui: vale para o /iniciar e para a escolha do pedido de aprovação.
    chamada.conversa = conversaAtual();
    let r;
    const limite = new AbortController(), espera = setTimeout(() => limite.abort(), ESPERA_INICIAR_MS);
    try { r = await pedir('/api/agente/voz/iniciar', { conversa: chamada.conversa }, limite.signal); }
    catch (e) { throw Object.assign(new Error(limite.signal.aborted ? tx('A conversa por voz demorou para responder. Tente de novo.') : e?.message), { etapa: 'iniciar' }); }
    finally { clearTimeout(espera); }
    if (chamada.fechada) { pedir('/api/agente/voz/encerrar', { chamada: r.chamada }).catch(() => {}); return; }
    chamada.dados = r; chamada.minutos = Number(r.limites?.minutos) > 0 ? Number(r.limites.minutos) : 10; chamada.silencio = Number(r.limites?.silencioSegundos) > 0 ? Number(r.limites.silencioSegundos) : 60;
    // A hora do servidor manda: o cartão de aprovação compara com ela, não com o relógio do aparelho.
    chamada.desvio = Number.isFinite(r.inicio) ? r.inicio - Date.now() : 0;
    // As camadas saem já, em paralelo ao microfone e à conexão com o Google; cada uma tem a sua requisição.
    chamada.contexto = criarEntregaDeContexto({ enviar: (m) => enviar(chamada, m) });
    // O jeito vai primeiro: a fila guarda a ordem, e as camadas só chegam depois de uma requisição.
    chamada.contexto.chegou(mensagemDeJeito(r.jeito));
    for (const camada of r.camadas ?? []) {
      pedir('/api/agente/voz/contexto', { chamada: r.chamada, camada }).then((x) => {
        if (!chamada.fechada && x && !x.vazia && typeof x.texto === 'string' && x.texto) chamada.contexto.chegou(mensagemDeContexto({ fonte: String(x.fonte ?? camada), texto: x.texto }));
      }, (e) => { if (!chamada.fechada && encerradaNoServidor(e)) fechar('queda'); });
    }
    chamada.transcritor = criarTranscritor({
      aoFinal: (role, texto) => falaFinal(chamada, role, texto),
      aoParcial: (role, texto) => { chamada.legenda = { lado: role === 'user' ? 'user' : 'agente', texto }; if (!chamada.aviso) pintarChamada(); },
    });
    const url = urlDoGoogle(r.sessao);
    await prepararAudio(chamada, fluxo);
    if (chamada.fechada) return;
    await abrirSocket(chamada, url, r.sessao);
  }

  async function prepararAudio(chamada, fluxo) {
    await chamada.entrada.audioWorklet.addModule('/voz-worklet.js');
    if (chamada.fechada) return;
    const fonte = chamada.entrada.createMediaStreamSource(fluxo);
    const captura = new AudioWorkletNode(chamada.entrada, 'captura-de-voz');
    const mudo = chamada.entrada.createGain(); mudo.gain.value = 0;
    captura.port.onmessage = (ev) => {
      if (chamada.fechada) return;
      let f = ev.data;
      if (chamada.entrada.sampleRate !== TAXA_ENTRADA) f = reamostrar(f, chamada.entrada.sampleRate, TAXA_ENTRADA);
      chamada.nivelEntrada = nivelDe(f);
      if (chamada.nivelEntrada > 0.015) chamada.ultimaAtividade = Date.now();
      if (chamada.pronto && chamada.ws?.readyState === 1) chamada.ws.send(JSON.stringify(mensagemDeAudio(paraPcm16(f))));
    };
    fonte.connect(captura); captura.connect(mudo); mudo.connect(chamada.entrada.destination);
    chamada.analisador = chamada.saida.createAnalyser(); chamada.analisador.fftSize = 256;
    chamada.analisador.connect(chamada.saida.destination);
    chamada.proximo = 0;
  }

  function abrirSocket(chamada, url, sessao) {
    return new Promise((ok, no) => {
      if (chamada.fechada) return ok();
      const ws = new WebSocket(url); chamada.ws = ws; ws.binaryType = 'arraybuffer';
      const limite = setTimeout(() => no(new Error(tx('a voz não respondeu'))), ESPERA_PREPARO_MS); chamada.timers.add(limite);
      ws.onopen = () => { if (sessao.initialMessage && typeof sessao.initialMessage === 'object') ws.send(JSON.stringify(sessao.initialMessage)); };
      ws.onerror = () => {};
      ws.onclose = () => { clearTimeout(limite); if (!chamada.fechada) { if (chamada.pronto) fechar('queda'); else no(new Error(tx('a voz fechou antes de começar'))); } };
      ws.onmessage = async (ev) => {
        let msg;
        try {
          const texto = typeof ev.data === 'string' ? ev.data : ev.data instanceof Blob ? await ev.data.text() : new TextDecoder().decode(ev.data);
          msg = JSON.parse(texto);
        } catch { return; }
        if (chamada.fechada || !msg || typeof msg !== 'object') return;
        if (msg.setupComplete && !chamada.pronto) { clearTimeout(limite); comecou(chamada); ok(); return; }
        tratar(chamada, msg, sessao);
      };
    });
  }

  function comecou(chamada) {
    chamada.pronto = true; chamada.conectando = false; chamada.ultimaAtividade = Date.now(); chamada.t0 = Date.now();
    pintarChamada();
    chamada.tique = setInterval(() => tique(chamada), 1000);
    chamada.vigia = setInterval(() => vigiar(chamada), PASSO_VIGIA_MS);
    if (!reduzir.matches) chamada.quadro = requestAnimationFrame((t) => pintarNivel(chamada, t));
    chamada.contexto.abrir();
  }

  const enviar = (chamada, msg) => { if (!chamada.fechada && chamada.ws?.readyState === 1) chamada.ws.send(JSON.stringify(msg)); };

  function tratar(chamada, msg, sessao) {
    const sc = msg.serverContent;
    if (sc) {
      if (sc.inputTranscription) chamada.transcritor.pedaco('user', sc.inputTranscription);
      if (sc.outputTranscription) chamada.transcritor.pedaco('assistant', sc.outputTranscription);
      for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data) tocar(chamada, p.inlineData.data);
      if (sc.interrupted) { calar(chamada); chamada.transcritor.fechar('assistant'); }
      if (sc.turnComplete || sc.generationComplete) chamada.transcritor.fechar('assistant');
    }
    if (msg.toolCall?.functionCalls) for (const f of msg.toolCall.functionCalls) consultar(chamada, f, sessao);
    if (msg.toolCallCancellation?.ids) for (const id of msg.toolCallCancellation.ids) chamada.consultas.get(id)?.abort();
    if (msg.goAway) fechar('queda');
  }

  function tocar(chamada, base64) {
    const ctx = chamada.saida;
    const f = deFloat(pcmDeBytes(deBase64(base64)));
    if (!f.length) return;
    const buffer = ctx.createBuffer(1, f.length, TAXA_SAIDA); buffer.copyToChannel(f, 0);
    const fonte = ctx.createBufferSource(); fonte.buffer = buffer; fonte.connect(chamada.analisador);
    const inicio = Math.max(ctx.currentTime + 0.02, chamada.proximo); fonte.start(inicio); chamada.proximo = inicio + buffer.duration;
    chamada.fontes.add(fonte); chamada.falando = true; chamada.ultimaAtividade = Date.now();
    fonte.onended = () => { chamada.fontes.delete(fonte); if (!chamada.fontes.size && !chamada.fechada) { chamada.falando = false; pintarChamada(); } };
    pintarChamada();
  }
  function calar(chamada) {
    for (const f of chamada.fontes) { f.onended = null; try { f.stop(); } catch { /* já parou */ } }
    chamada.fontes.clear(); chamada.proximo = 0; chamada.falando = false; pintarChamada();
  }

  async function consultar(chamada, f, sessao) {
    const id = String(f.id ?? ''), nome = String(f.name ?? '');
    const parar = new AbortController(); chamada.consultas.set(id, parar); pintarChamada();
    let resposta, enviada = false;
    try {
      const pedido = pedir('/api/agente/voz/ferramenta', { chamada: chamada.dados.chamada, id, nome, args: f.args ?? {} }, parar.signal);
      enviada = true;
      resposta = await pedido;
    }
    catch (e) {
      chamada.consultas.delete(id);
      if (!parar.signal.aborted && encerradaNoServidor(e)) { pintarChamada(); fechar('queda'); return; }
      resposta = parar.signal.aborted ? { cancelado: true } : { erro: tx('Não consegui consultar o agente agora.') };
    }
    chamada.consultas.delete(id);
    // `depois`: o agente não terminou enquanto a voz esperava; a resposta chega escrita mais tarde.
    // Cancelada pelo Google (barge-in) depois de enviada, a consulta segue no servidor: a escrita também chega.
    if (resposta?.depois === true || (enviada && parar.signal.aborted)) chamada.pendente = true;
    if (chamada.fechada) return;
    if (!parar.signal.aborted) enviar(chamada, respostaDeFerramenta(id, nome, resposta?.depois ? { resultado: resposta.resultado } : resposta, sessao.model));
    chamada.ultimaAtividade = Date.now(); pintarChamada();
  }

  let contaFalas = 0;
  function falaFinal(chamada, role, texto) {
    chamada.ultimaAtividade = Date.now();
    chamada.legenda = { lado: role === 'user' ? 'user' : 'agente', texto };
    if (!chamada.aviso) pintarChamada();
    // A conversa escrita recebe a fala na hora: o próximo save completo do painel leva a transcrição junto.
    aoFalar(role, texto, chamada.conversa);
    const envio = pedir('/api/agente/voz/fala', { chamada: chamada.dados.chamada, entryId: `${chamada.dados.chamada.slice(0, 8)}-${role === 'user' ? 'u' : 'a'}-${++contaFalas}`, role, texto })
      .catch((e) => { if (encerradaNoServidor(e)) fechar('queda'); });
    chamada.salvando.add(envio);
    envio.then(() => chamada.salvando.delete(envio));
  }

  // A cada segundo: o teto da chamada, o silêncio, o aviso do último minuto e a contagem do cartão.
  function tique(chamada) {
    if (chamada.fechada) return;
    const agora = Date.now(), restante = chamada.minutos * 60_000 - (agora - chamada.t0);
    if (restante <= 0) return fechar('teto');
    // Consultando o agente ou esperando aprovação não é silêncio.
    if (chamada.consultas.size || chamada.cartao || chamada.falando) chamada.ultimaAtividade = agora;
    if (agora - chamada.ultimaAtividade > chamada.silencio * 1000) return fechar('silencio');
    const ultimo = restante <= ULTIMO_MINUTO_MS;
    d.teto.toggleAttribute('hidden', !ultimo);
    if (ultimo) d.tetoTempo.textContent = restanteTexto(restante);
    if (chamada.cartao) pintarCartao(chamada);
  }

  function pintarNivel(chamada, t) {
    if (chamada.fechada) return;
    let alvo = 0;
    if (!chamada.cartao) {
      if (tela.dataset.estado === 'ouvindo') alvo = Math.min(1, chamada.nivelEntrada * 6);
      else if (tela.dataset.estado === 'falando' && chamada.analisador) {
        const amostra = new Float32Array(chamada.analisador.fftSize); chamada.analisador.getFloatTimeDomainData(amostra);
        alvo = Math.min(1, nivelDe(amostra) * 5);
      }
    }
    chamada.nivel += (alvo - chamada.nivel) * 0.2;
    tela.style.setProperty('--nivel', chamada.nivel.toFixed(3));
    chamada.quadro = requestAnimationFrame((x) => pintarNivel(chamada, x));
  }

  // --- aprovação (só pelos botões da tela; nada que a voz ou a transcrição diga decide) ---
  async function vigiar(chamada) {
    if (chamada.fechada || chamada.vigiando) return;
    chamada.vigiando = true;
    let lista;
    try { lista = (await pedir('/api/aprovacoes/pendentes?de=voz')).aprovacoes; } catch { lista = null; } finally { chamada.vigiando = false; }
    if (chamada.fechada || !lista) return;
    const achado = pedidoDaChamada(lista, { conversa: chamada.conversa, inicio: chamada.dados.inicio });
    const valido = achado ? aprovacaoValida(achado) : null;
    if (!valido) { if (chamada.cartao && !chamada.decidindo) { chamada.cartao = null; pintarChamada(); } return; }
    if (chamada.cartao?.id === valido.id) { chamada.cartao = valido; pintarCartao(chamada); return; }
    if (chamada.decidindo || chamada.decididos?.has(valido.id)) return;
    chamada.cartao = valido; montarCartao(chamada); pintarChamada();
  }
  function montarCartao(chamada) {
    const a = chamada.cartao;
    const detalhes = el('dl', { classe: 'cv-aprov-linhas' });
    for (const [r, v] of [...a.detalhes, ...(a.onde ? [[tx('Onde'), txDado(a.onde)]] : [])]) detalhes.append(el('dt', { texto: txDado(r) }), el('dd', { texto: r === 'Quem pode ver' ? txDado(v) : txData(v) }));
    const sim = el('button', { classe: 'cv-aprov-sim', texto: tx('Aceitar'), atributos: { type: 'button', 'data-decidir': 'aceitar' } });
    const nao = el('button', { classe: 'cv-aprov-nao', texto: tx('Recusar'), atributos: { type: 'button', 'data-decidir': 'recusar' } });
    sim.addEventListener('click', () => decidir(chamada, 'aceitar')); nao.addEventListener('click', () => decidir(chamada, 'recusar'));
    d.aprovacao.dataset.id = a.id;
    d.aprovacao.replaceChildren(
      el('div', { classe: 'cv-aprov-topo' }, el('span', { classe: 'cv-aprov-pulso' }), el('span', { classe: 'cv-aprov-selo', texto: tx('Precisa da sua aprovação') })),
      el('div', { id: 'voz-aprov-acao', classe: 'cv-aprov-acao', texto: txDado(a.titulo) }),
      ...(detalhes.children.length ? [detalhes] : []),
      el('div', { classe: 'cv-aprov-pe' }, sim, nao, el('span', { classe: 'cv-aprov-tempo' })),
      el('p', { classe: 'cv-aprov-aviso vz-aprov-aviso', texto: tx('Falar “sim” não aprova. Só estes botões decidem.') }),
    );
    pintarCartao(chamada);
  }
  function pintarCartao(chamada) {
    const s = situacaoDaAprovacao(chamada.cartao, Date.now() + chamada.desvio);
    const t = d.aprovacao.querySelector('.cv-aprov-tempo'); if (t) t.textContent = s.texto;
    if (!s.pendente) { chamada.cartao = null; pintarChamada(); }
  }
  async function decidir(chamada, decisao) {
    const a = chamada.cartao;
    if (!a || chamada.decidindo) return;
    chamada.decidindo = true;
    for (const b of d.aprovacao.querySelectorAll('button')) b.disabled = true;
    try {
      await pedir('/api/aprovacoes/decidir', { id: a.id, decisao });
      (chamada.decididos ??= new Set()).add(a.id);
      chamada.cartao = null;
      // A voz retoma pelo mesmo texto do cartão da conversa; só o botão chega aqui.
      enviar(chamada, mensagemDeDecisao({ decisao, titulo: a.titulo }));
      chamada.aviso = decisao === 'aceitar' ? { lado: 'aprovado', texto: tx('Aprovado. O agente continua.') } : { lado: 'recusado', texto: tx('Recusado. Nada foi feito.') };
      const fim = setTimeout(() => { chamada.timers.delete(fim); chamada.aviso = null; if (!chamada.fechada) pintarChamada(); }, AVISO_DECISAO_MS); chamada.timers.add(fim);
      pintarChamada();
      d.encerrar.focus();
    } catch (e) {
      aoErro(e?.message || tx('Não consegui registrar a decisão.'));
      for (const b of d.aprovacao.querySelectorAll('button')) b.disabled = false;
    } finally { chamada.decidindo = false; }
  }

  // Tudo o que a chamada abriu fecha aqui: vigia, relógio, quadro, WebSocket, trilhas do microfone e áudio.
  function desmontarChamada() {
    const chamada = c; if (!chamada) return;
    chamada.fechada = true;
    clearInterval(chamada.vigia); clearInterval(chamada.tique); cancelAnimationFrame(chamada.quadro);
    for (const t of chamada.timers) clearTimeout(t);
    for (const p of chamada.consultas.values()) p.abort();
    for (const f of chamada.fontes) { f.onended = null; try { f.stop(); } catch { /* já parou */ } }
    if (chamada.ws) { chamada.ws.onclose = null; chamada.ws.onmessage = null; try { chamada.ws.close(); } catch { /* já fechado */ } }
    for (const t of chamada.trilhas) t.stop();
    for (const ctx of [chamada.entrada, chamada.saida]) ctx?.close?.().catch(() => {});
    tela.style.setProperty('--nivel', '0');
    c = null;
  }

  async function fechar(motivo = 'encerrar') {
    if (!aberta) return;
    const chamada = c, id = chamada?.dados?.chamada;
    // Consulta que ficou preparando depois da voz: o servidor entrega a resposta escrita mais tarde e a Conversa
    // precisa buscar essa resposta para o próximo save completo não apagá-la.
    const pendente = Boolean(chamada && !chamada.fechada && (chamada.pendente || chamada.consultas.size > 0));
    if (chamada && !chamada.fechada) { chamada.transcritor?.fechar('user'); chamada.transcritor?.fechar('assistant'); }
    const salvando = chamada ? [...chamada.salvando] : [];
    desmontarChamada();
    aberta = false;
    document.removeEventListener('keydown', aoTeclar, true);
    tela.hidden = true; soltarPagina();
    // As últimas falas chegam ao servidor antes do recarregar, senão ele leria a conversa sem elas.
    await Promise.allSettled(salvando);
    if (id) pedir('/api/agente/voz/encerrar', { chamada: id }).catch(() => {});
    d.botao.focus();
    if (MOTIVOS_DA_VOZ[motivo]) aoErro(MOTIVOS_DA_VOZ[motivo]);
    aoFechar(motivo, { pendente });
  }

  d.botao.addEventListener('click', abrir);
  d.encerrar.addEventListener('click', () => fechar('encerrar'));
  addEventListener('pagehide', () => {
    if (!aberta) return;
    const id = c?.dados?.chamada;
    desmontarChamada(); aberta = false;
    // A página está saindo: o aviso ao servidor vai com keepalive (o `pedir` da página não aceita essa opção).
    if (id) fetch('/api/agente/voz/encerrar', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': csrf() }, body: JSON.stringify({ chamada: id }) }).catch(() => {});
  });

  return {
    atualizar(novo) { estado = novo ?? estado; },
    // Conversa só de leitura ou agente fora do ar: não há chamada possível, o botão some (como a caixa de texto desliga).
    bloquear(sim) { d.botao.toggleAttribute('hidden', Boolean(sim)); },
    ocupada: () => aberta,
  };
}
