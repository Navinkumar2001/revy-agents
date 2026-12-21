// Conversa por voz do painel (só o dono, módulo `voz`). O navegador nunca fala com o gateway: este módulo abre uma conexão WebSocket do
// servidor ao gateway do OpenClaw (token OPENCLAW_GATEWAY_TOKEN, que não sai daqui), pede ao Talk realtime uma
// sessão do Gemini Live (talk.client.create) e entrega ao navegador só o que ele precisa: o endereço do Google e o
// token de uso único. Pergunta e pedido de ação voltam pela ponte (talk.client.toolCall) e roda o agente da pessoa
// na sessão da conversa. A fala já finalizada vai para a sessão do agente (talk.client.transcript).
//
// Uma conexão ao gateway por chamada: é nela que chegam os eventos `chat` da consulta, como no Control UI.
import { randomUUID } from 'node:crypto';
import { erro, ehObjeto as registro } from '../../ops/comum/util.mjs';
import { portaDoGateway } from '../../ops/comum/portas.mjs';

export function chaveDaConversa(pessoa, conversa) { return `agent:${pessoa}:explicit:${conversa.toLowerCase()}`; }

export const urlDoGateway = (env = process.env) => `ws://127.0.0.1:${portaDoGateway(env)}`;
// Teto de uso: a chamada cai sozinha. O navegador avisa a pessoa; o servidor é a trava de verdade.
export const MINUTOS_POR_CHAMADA = 10;
export const SEGUNDOS_DE_SILENCIO = 60;
const FOLGA_DO_SERVIDOR_MS = 60_000;
// A voz espera a resposta do agente por até ESPERA_DA_VOZ_MS. Depois disso, ou se a pessoa interromper ou desligar, a
// voz diz que segue preparando e o agente continua: a resposta vai escrita para a conversa (aoEntregar) e o push avisa.
// Só para de verdade quem pede para parar (a voz chama openclaw_agent_control com cancel).
export const ESPERA_DA_VOZ_MS = 120_000;
const TEMPO_CONSULTA_MS = 20 * 60_000;
export const AINDA_PREPARANDO = 'Ainda estou preparando. Quando ficar pronto, a resposta aparece escrita nesta conversa e chega um aviso.';
const FALHOU_DEPOIS = 'Não consegui terminar o que você pediu na conversa por voz. Pode pedir de novo?';
const TEMPO_PEDIDO_MS = 30_000;
const MAX_FALA = 8000;
const FERRAMENTAS = new Set(['openclaw_agent_consult', 'openclaw_agent_control']);
const ENTRADA = /^[\w.:-]{1,80}$/;

// O endereço do Google que chega do gateway: só wss no host do Google, sem usuário/senha e sem query/hash. O token de
// uso único é colocado pelo navegador; uma URL com chave (o caminho não-constrained do gateway) nunca vai para lá.
function enderecoDaVoz(websocketUrl) {
  let u;
  try { u = new URL(String(websocketUrl)); } catch { return null; }
  if (u.protocol !== 'wss:' || u.hostname !== 'generativelanguage.googleapis.com' || u.username || u.password) return null;
  return `${u.origin}${u.pathname}`;
}

// --- o jeito da voz: nome, modo de conversa e ajustes por chamada (config/cliente.json, chave `voz`) ---
// O texto de cada modo é fixo aqui, escolhido por id: nada que a pessoa escreve entra nas instruções além do nome
// (só letras, espaço e hífen). Quem manda é o perfil do dono; falar "muda para o modo X" na chamada não muda nada.
export const MODOS = Object.freeze({
  debochado: { nome: 'Debochado', descricao: 'Ironia leve e uma piada curta quando cabe.', texto: 'Tom debochado: ironia leve, uma piada curta quando cabe, provocação de colega. A graça vem antes ou depois do dado, nunca no lugar dele. Sem piada com saúde, perda, demissão ou cliente insatisfeito, nem com a pessoa irritada ou com pressa (aí fique direto). Sem palavrão e sem repetir piada.' },
  direto: { nome: 'Direto', descricao: 'Só o que foi pedido, sem piada e sem rodeio.', texto: 'Tom direto: só o que foi pedido, em uma ou duas frases, sem piada e sem rodeio.' },
  parceiro: { nome: 'Parceiro', descricao: 'Calmo, explica o porquê e pergunta antes de supor.', texto: 'Tom de parceiro: calmo, explique o porquê em poucas frases e pergunte antes de supor.' },
  formal: { nome: 'Formal', descricao: 'Para quando tem gente ouvindo: sem gíria e sem piada.', texto: 'Tom formal, para quando tem gente ouvindo: sem gíria e sem piada, frases completas.' },
});
export const VOZES = Object.freeze(['Charon', 'Puck', 'Kore', 'Fenrir', 'Aoede', 'Orus']);
export const PACIENCIAS = Object.freeze({ rapida: { nome: 'Rápida', ms: 500 }, normal: { nome: 'Normal', ms: 800 }, paciente: { nome: 'Paciente', ms: 1400 } });
export const SENSIBILIDADES = Object.freeze({ baixa: { nome: 'Baixa', limiar: 0.7 }, normal: { nome: 'Normal', limiar: 0.5 }, alta: { nome: 'Alta', limiar: 0.3 } });
export const RESPOSTAS = Object.freeze({ curtas: { nome: 'Curtas', texto: 'Respostas curtas: uma ou duas frases, a não ser que peçam mais.' }, normais: { nome: 'Normais', texto: 'Respostas de tamanho normal: o que for preciso, sem encher de detalhe.' } });
export const CAMADAS_AJUSTAVEIS = Object.freeze(['agenda', 'email', 'projetos']);
export const AJUSTES_PADRAO = Object.freeze({ nome: '', modo: 'direto', voz: 'Charon', paciencia: 'normal', sensibilidade: 'normal', respostas: 'curtas', camadas: Object.freeze({ agenda: true, email: true, projetos: true }) });
export const MAX_NOME = 30;

const nomeValido = (v) => typeof v === 'string' && v.length >= 1 && v.length <= MAX_NOME && /^[\p{L} -]+$/u.test(v) && /\p{L}/u.test(v);
const naLista = (mapa, v) => typeof v === 'string' && Object.hasOwn(mapa, v);

// Arquivo com valor ruim: cada campo cai no seu padrão e o resto segue.
export function normalizarVoz(bruto) {
  const b = registro(bruto) ? bruto : {};
  const c = registro(b.camadas) ? b.camadas : {};
  const nome = typeof b.nome === 'string' ? b.nome.trim() : '';
  return {
    nome: nomeValido(nome) ? nome : AJUSTES_PADRAO.nome,
    modo: naLista(MODOS, b.modo) ? b.modo : AJUSTES_PADRAO.modo,
    voz: VOZES.includes(b.voz) ? b.voz : AJUSTES_PADRAO.voz,
    paciencia: naLista(PACIENCIAS, b.paciencia) ? b.paciencia : AJUSTES_PADRAO.paciencia,
    sensibilidade: naLista(SENSIBILIDADES, b.sensibilidade) ? b.sensibilidade : AJUSTES_PADRAO.sensibilidade,
    respostas: naLista(RESPOSTAS, b.respostas) ? b.respostas : AJUSTES_PADRAO.respostas,
    camadas: Object.fromEntries(CAMADAS_AJUSTAVEIS.map((k) => [k, typeof c[k] === 'boolean' ? c[k] : true])),
  };
}

// O que a pessoa manda pelo perfil: lista fechada, nada a mais, nada de padrão escondido (exceto o nome, que pode faltar).
export function validarVoz(d) {
  const ruim = (campo) => erro(400, `Valor inválido em ${campo}.`);
  if (!registro(d)) throw erro(400, 'Pedido inválido.');
  const permitidas = ['nome', 'modo', 'voz', 'paciencia', 'sensibilidade', 'respostas', 'camadas'];
  for (const k of Object.keys(d)) if (!permitidas.includes(k)) throw ruim(k);
  const nome = d.nome === undefined ? '' : d.nome;
  if (typeof nome !== 'string') throw erro(400, 'O nome só pode ter letras, espaço e hífen, até 30.');
  const limpo = nome.trim();
  if (limpo && !nomeValido(limpo)) throw erro(400, 'O nome só pode ter letras, espaço e hífen, até 30.');
  if (!naLista(MODOS, d.modo)) throw ruim('modo');
  if (!VOZES.includes(d.voz)) throw ruim('voz');
  if (!naLista(PACIENCIAS, d.paciencia)) throw ruim('paciência');
  if (!naLista(SENSIBILIDADES, d.sensibilidade)) throw ruim('sensibilidade');
  if (!naLista(RESPOSTAS, d.respostas)) throw ruim('respostas');
  const c = d.camadas;
  if (!registro(c) || Object.keys(c).length !== CAMADAS_AJUSTAVEIS.length || !CAMADAS_AJUSTAVEIS.every((k) => typeof c[k] === 'boolean')) throw ruim('camadas');
  return { nome: limpo, modo: d.modo, voz: d.voz, paciencia: d.paciencia, sensibilidade: d.sensibilidade, respostas: d.respostas, camadas: Object.fromEntries(CAMADAS_AJUSTAVEIS.map((k) => [k, c[k]])) };
}

// O bloco que a tela manda ao Gemini logo que a sessão abre, antes das camadas. Função pura.
export function jeitoDaVoz(cfg) {
  const a = normalizarVoz(cfg ?? AJUSTES_PADRAO);
  return ['JEITO DA CONVERSA', a.nome && `Seu nome é ${a.nome}.`, MODOS[a.modo].texto, RESPOSTAS[a.respostas].texto].filter(Boolean).join('\n');
}

// Só o que o talk.client.create aceita por chamada.
export function paramsDaVoz(cfg) {
  const a = normalizarVoz(cfg ?? AJUSTES_PADRAO);
  return { voice: a.voz, silenceDurationMs: PACIENCIAS[a.paciencia].ms, vadThreshold: SENSIBILIDADES[a.sensibilidade].limiar };
}

// As opções do formulário do perfil (rótulos e descrições vêm daqui, a tela não repete as listas).
export const opcoesDaVoz = () => ({
  modos: Object.entries(MODOS).map(([id, m]) => ({ id, nome: m.nome, descricao: m.descricao })),
  vozes: [...VOZES],
  paciencias: Object.entries(PACIENCIAS).map(([id, p]) => ({ id, nome: p.nome })),
  sensibilidades: Object.entries(SENSIBILIDADES).map(([id, p]) => ({ id, nome: p.nome })),
  respostas: Object.entries(RESPOSTAS).map(([id, p]) => ({ id, nome: p.nome })),
});

// O texto da resposta de um evento `chat`: `text`, ou as partes de tipo texto de `content`.
export function textoDaMensagem(m) {
  if (!registro(m)) return '';
  if (typeof m.text === 'string') return m.text;
  return (Array.isArray(m.content) ? m.content : []).map((p) => (registro(p) && p.type === 'text' && typeof p.text === 'string' ? p.text : '')).filter(Boolean).join('\n\n').trim();
}

// Cliente do protocolo do gateway (v4): o gateway manda `connect.challenge`, o cliente responde com `connect`
// (backend local com o token compartilhado, sem dispositivo) e dali em diante é pedido/resposta e eventos.
// `Socket` é injetável: os testes usam um falso. `scopes`: o turno do chat pede também operator.admin, como o CLI faz ao
// trocar o modelo (o gateway só deixa um backend local com o token passar --model).
export const ESCOPOS_PADRAO = Object.freeze(['operator.read', 'operator.write']);
export function abrirGateway({ url = urlDoGateway(), token, Socket = globalThis.WebSocket, tempoDeConexao = 20_000, scopes = ESCOPOS_PADRAO } = {}) {
  return new Promise((pronto, falhou) => {
    if (!Socket) return falhou(new Error('sem WebSocket neste Node'));
    if (!token) return falhou(new Error('falta OPENCLAW_GATEWAY_TOKEN'));
    let ws;
    try { ws = new Socket(url); } catch (e) { return falhou(e); }
    let n = 0, aberto = false, fechado = false;
    const pendentes = new Map(), ouvintes = new Set(), aoFechar = new Set();
    const encerrar = (porque) => {
      if (fechado) return;
      fechado = true; clearTimeout(limite);
      for (const p of pendentes.values()) { clearTimeout(p.relogio); p.no(porque); }
      pendentes.clear();
      for (const f of [...aoFechar]) { try { f(); } catch { /* ouvinte não derruba */ } }
      try { ws.close(); } catch { /* já fechado */ }
    };
    const limite = setTimeout(() => { falhou(new Error('o gateway não respondeu à conexão')); encerrar(new Error('conexão cortada')); }, tempoDeConexao);
    limite.unref?.();
    // `final`: o pedido que o gateway aceita antes de acabar (o `agent`). A primeira resposta, com status "accepted", vai para
    // `aoAceitar` (traz o runId); a promessa espera a resposta final, com o mesmo id.
    const pedir = (method, params, { timeoutMs = TEMPO_PEDIDO_MS, sinal, final = false, aoAceitar } = {}) => new Promise((ok, no) => {
      if (fechado) return no(new Error('conexão com o gateway fechada'));
      if (sinal?.aborted) return no(Object.assign(new Error('cancelado'), { name: 'AbortError' }));
      const id = String(++n);
      const relogio = setTimeout(() => { pendentes.delete(id); no(new Error(`o gateway não respondeu a ${method}`)); }, timeoutMs);
      relogio.unref?.();
      pendentes.set(id, { ok, no, relogio, final, aoAceitar });
      sinal?.addEventListener('abort', () => { if (pendentes.delete(id)) { clearTimeout(relogio); no(Object.assign(new Error('cancelado'), { name: 'AbortError' })); } }, { once: true });
      try { ws.send(JSON.stringify({ type: 'req', id, method, params })); } catch (e) { pendentes.delete(id); clearTimeout(relogio); no(e); }
    });
    const gateway = {
      pedir,
      ouvir: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
      aoFechar: (f) => { aoFechar.add(f); return () => aoFechar.delete(f); },
      fechar: () => encerrar(new Error('conexão fechada')),
      get aberto() { return aberto && !fechado; },
    };
    ws.addEventListener('message', (m) => {
      let f;
      try { f = JSON.parse(typeof m.data === 'string' ? m.data : String(m.data)); } catch { return; }
      if (!registro(f)) return;
      if (f.type === 'event' && f.event === 'connect.challenge') {
        pedir('connect', { minProtocol: 4, maxProtocol: 4, client: { id: 'gateway-client', version: '1.0.0', platform: 'node', mode: 'backend' }, role: 'operator', scopes: [...scopes], caps: [], auth: { token } })
          .then(() => { aberto = true; clearTimeout(limite); pronto(gateway); }, (e) => { falhou(e); encerrar(e); });
        return;
      }
      if (f.type === 'res') {
        const p = pendentes.get(f.id);
        if (!p) return;
        if (f.ok && p.final && registro(f.payload) && f.payload.status === 'accepted') { try { p.aoAceitar?.(f.payload); } catch { /* ouvinte não derruba */ } return; }
        pendentes.delete(f.id); clearTimeout(p.relogio);
        if (f.ok) p.ok(f.payload); else p.no(Object.assign(new Error(f.error?.message ?? 'erro do gateway'), { codigo: f.error?.code, detalhes: f.error?.details, tentarDeNovo: f.error?.retryable === true, payload: f.payload }));
        return;
      }
      if (f.type === 'event') for (const o of [...ouvintes]) { try { o(f); } catch { /* ouvinte não derruba */ } }
    });
    ws.addEventListener('close', () => { falhou(new Error('o gateway fechou a conexão')); encerrar(new Error('o gateway fechou a conexão')); });
    ws.addEventListener('error', () => { falhou(new Error('não consegui falar com o gateway')); encerrar(new Error('erro de conexão')); });
  });
}

// Espera o fim de uma consulta (`runId`): o evento `chat` com state final traz o texto. Os que chegam antes de alguém
// esperar ficam guardados. Devolve o texto; cancelar (sinal) ou falha do agente rejeitam.
function esperador(gateway) {
  const guardados = new Map(), esperando = new Map();
  const GUARDADOS_MAX = 50; // eventos sem dono ficam limitados: a conexão de operador pode ver chats de outras sessões.
  const concluir = (runId, ev) => {
    const e = esperando.get(runId);
    if (!e) return false;
    esperando.delete(runId); clearTimeout(e.relogio);
    if (ev.state === 'final') e.ok(textoDaMensagem(ev.message) || 'O agente terminou sem texto.');
    else if (ev.state === 'aborted') e.no(Object.assign(new Error('consulta cancelada'), { name: 'AbortError' }));
    else e.no(new Error(ev.errorMessage || 'o agente falhou'));
    return true;
  };
  gateway.ouvir((f) => {
    if (f.event !== 'chat' || !registro(f.payload) || typeof f.payload.runId !== 'string') return;
    if (!['final', 'aborted', 'error'].includes(f.payload.state)) return;
    if (!concluir(f.payload.runId, f.payload)) {
      guardados.set(f.payload.runId, f.payload);
      while (guardados.size > GUARDADOS_MAX) guardados.delete(guardados.keys().next().value);
    }
  });
  gateway.aoFechar(() => { for (const [runId, e] of [...esperando]) { esperando.delete(runId); clearTimeout(e.relogio); e.no(new Error('chamada encerrada')); } });
  return (runId, { timeoutMs = TEMPO_CONSULTA_MS, sinal } = {}) => new Promise((ok, no) => {
    const relogio = setTimeout(() => { esperando.delete(runId); no(new Error('o agente demorou demais')); }, timeoutMs);
    relogio.unref?.();
    esperando.set(runId, { ok, no, relogio });
    sinal?.addEventListener('abort', () => { if (esperando.delete(runId)) { clearTimeout(relogio); no(Object.assign(new Error('consulta cancelada'), { name: 'AbortError' })); } }, { once: true });
    const ja = guardados.get(runId);
    if (ja) { guardados.delete(runId); concluir(runId, ja); }
  });
}

export function criarVoz({ env = process.env, panorama = () => [], conectar = abrirGateway, agendar = setTimeout, desagendar = clearTimeout, agora = () => Date.now(), ajustes = () => null } = {}) {
  const chamadas = new Map(); // id da chamada -> estado
  const porPessoa = new Map(); // pessoa -> id da chamada
  let entregar = async () => {};
  const entregarDepois = async (c, extra) => {
    try { await entregar({ pessoa: c.pessoa, conversa: c.conversa, ...extra }); }
    catch (e) { console.error(`Painel: voz, a resposta que ficou pronta depois não foi gravada: ${e?.message ?? e}`); }
  };

  const estado = () => {
    const falta = [];
    if (!String(env.GEMINI_API_KEY ?? '').trim()) falta.push('GEMINI_API_KEY');
    if (!String(env.OPENCLAW_GATEWAY_TOKEN ?? '').trim()) falta.push('OPENCLAW_GATEWAY_TOKEN');
    return { pronta: falta.length === 0, falta };
  };
  const limites = () => ({ minutos: MINUTOS_POR_CHAMADA, silencioSegundos: SEGUNDOS_DE_SILENCIO });

  function dela(pessoa, id) {
    const c = typeof id === 'string' ? chamadas.get(id) : null;
    if (!c || c.pessoa !== pessoa) throw erro(404, 'A conversa por voz já terminou.');
    return c;
  }

  async function encerrar(c) {
    if (c.encerrada) return;
    c.encerrada = true;
    c.resolverFim?.();
    desagendar(c.relogio);
    chamadas.delete(c.id);
    if (porPessoa.get(c.pessoa) === c.id) porPessoa.delete(c.pessoa);
    // Quem estava esperando o agente para de esperar; o agente segue e a conexão fica aberta até a última resposta.
    [...c.desistencias].forEach((f) => f());
    try {
      if (c.gw.aberto) await c.gw.pedir('talk.client.close', { sessionKey: c.chave, voiceSessionId: c.voiceSessionId }, { timeoutMs: 10_000 });
    } catch (e) { console.error(`Painel: voz, o fechamento não foi confirmado: ${e?.message ?? e}`); }
    if (!c.pendentes.size) c.gw.fechar();
  }

  async function iniciar({ pessoa, conversa, sinal }) {
    if (!estado().pronta) throw erro(503, 'A conversa por voz não está ligada.');
    const cancelada = () => Object.assign(new Error('cancelado'), { name: 'AbortError' });
    if (sinal?.aborted) throw cancelada();
    // Uma chamada por pessoa: abrir outra (outra aba, outro aparelho) encerra a anterior.
    const antiga = chamadas.get(porPessoa.get(pessoa));
    if (antiga) await encerrar(antiga);
    // O panorama começa agora, em paralelo à conexão com o gateway; as camadas ficam guardadas na chamada.
    // Sem a chave `voz` no cliente.json (ajustes devolve null) tudo vale como hoje: nada de parâmetro a mais no gateway.
    let cfg = null;
    try { const bruto = ajustes(); cfg = bruto ? normalizarVoz(bruto) : null; } catch (e) { console.error(`Painel: voz, os ajustes não foram lidos: ${e?.message ?? e}`); }
    const ligada = (id) => id === 'pessoa' || cfg?.camadas?.[id] !== false;
    let camadas = [];
    try { camadas = (panorama({ pessoa, camadas: cfg?.camadas }) ?? []).filter((x) => ligada(x.id)); } catch (e) { console.error(`Painel: voz, o panorama não começou: ${e?.message ?? e}`); }
    let gw;
    try { gw = await conectar({ token: String(env.OPENCLAW_GATEWAY_TOKEN).trim() }); }
    catch (e) { console.error(`Painel: voz, sem conexão com o gateway: ${e?.message ?? e}`); throw erro(503, 'O agente está iniciando. Tente de novo em um minuto.'); }
    // O navegador desistiu (fechou a tela, o iniciar passou de 30 s): não cria sessão para ninguém.
    if (sinal?.aborted) { gw.fechar(); throw cancelada(); }
    const chave = chaveDaConversa(pessoa, conversa);
    let sessao;
    try {
      // O catálogo pode estar aquecendo logo depois de um reinício: tenta por alguns segundos.
      for (let i = 0; ; i++) {
        if (sinal?.aborted) { gw.fechar(); throw cancelada(); }
        try { sessao = await gw.pedir('talk.client.create', { sessionKey: chave, capabilities: ['voice-transcript'], ...(cfg && paramsDaVoz(cfg)) }, { timeoutMs: 30_000 }); break; }
        catch (e) { if (!e.tentarDeNovo || i >= 12) throw e; await new Promise((ok) => agendar(ok, e.detalhes?.retryAfterMs ?? 500)); }
      }
    } catch (e) {
      gw.fechar();
      if (e?.name === 'AbortError') throw e;
      console.error(`Painel: voz, o gateway recusou a sessão: ${e?.codigo ?? ''} ${e?.message ?? e}`);
      throw erro(503, 'A conversa por voz não está disponível agora. Tente de novo em instantes.');
    }
    const websocketUrl = enderecoDaVoz(sessao?.websocketUrl);
    if (!registro(sessao) || sessao.protocol !== 'google-live-bidi' || typeof sessao.clientSecret !== 'string' || !websocketUrl || typeof sessao.voiceSessionId !== 'string') {
      try { if (typeof sessao?.voiceSessionId === 'string') await gw.pedir('talk.client.close', { sessionKey: chave, voiceSessionId: sessao.voiceSessionId }, { timeoutMs: 5000 }); } catch { /* melhor esforço */ }
      gw.fechar();
      console.error(`Painel: voz, o gateway devolveu uma sessão que o painel não sabe usar (${sessao?.provider}/${sessao?.transport}/${sessao?.protocol}).`);
      throw erro(503, 'A conversa por voz não está disponível agora.');
    }
    const id = randomUUID();
    const c = { id, pessoa, conversa, chave, gw, voiceSessionId: sessao.voiceSessionId, esperar: esperador(gw), pendentes: new Set(), desistencias: new Set(), entradas: new Set(), camadas, desde: agora(), encerrada: false };
    // Resolve quando a chamada termina: o deploy automático espera por ela, como espera por um turno em andamento.
    c.fim = new Promise((resolver) => { c.resolverFim = resolver; });
    c.relogio = agendar(() => { encerrar(c).catch(() => {}); }, MINUTOS_POR_CHAMADA * 60_000 + FOLGA_DO_SERVIDOR_MS);
    c.relogio?.unref?.();
    gw.aoFechar(() => { encerrar(c).catch(() => {}); });
    chamadas.set(id, c); porPessoa.set(pessoa, id);
    // O token de uso único e o endereço do Google vão ao navegador; o resto (id interno do gateway) fica aqui.
    const { clientSecret, protocol, audio, initialMessage, model } = sessao;
    return { chamada: id, inicio: agora(), sessao: { clientSecret, websocketUrl, protocol, audio, initialMessage, model }, limites: limites(), camadas: camadas.map((x) => x.id), jeito: jeitoDaVoz(cfg), ...(cfg?.nome && { nome: cfg.nome }) };
  }

  // Uma camada do panorama, quando ela chega. Cada camada tem a sua requisição: a lenta não segura a rápida.
  // `{ fonte, texto }`, ou `{ vazia: true }` quando a fonte não tem nada (sem conexão, falha sem aviso, teto total).
  async function contexto({ pessoa, chamada, camada }) {
    const c = dela(pessoa, chamada);
    const alvo = typeof camada === 'string' ? c.camadas.find((x) => x.id === camada) : null;
    if (!alvo) throw erro(400, 'Pedido inválido.');
    return (await alvo.promessa) ?? { vazia: true };
  }

  // Consulta ao agente (ou controle de uma consulta em andamento). Devolve o texto que a voz vai falar.
  // `sinal`: o navegador parou de esperar (interrompeu, desligou). Isso não para o agente; só a voz deixa de esperar.
  async function ferramenta({ pessoa, chamada, id, nome, args, sinal }) {
    const c = dela(pessoa, chamada);
    if (typeof id !== 'string' || !ENTRADA.test(id)) throw erro(400, 'Pedido inválido.');
    if (!FERRAMENTAS.has(nome)) return { erro: 'Essa ação não existe na conversa por voz.' };
    let alvo;
    try {
      const argumentos = typeof args === 'string' ? JSON.parse(args || '{}') : registro(args) ? args : {};
      if (nome === 'openclaw_agent_control') {
        const texto = ['text', 'message', 'request', 'query'].map((k) => argumentos[k]).find((v) => typeof v === 'string' && v.trim());
        if (!texto) return { erro: 'Faltou dizer o que fazer.' };
        const modo = ['status', 'steer', 'cancel', 'followup'].includes(argumentos.mode) ? argumentos.mode : undefined;
        return { resultado: await c.gw.pedir('talk.client.steer', { sessionKey: c.chave, text: texto, ...(modo && { mode: modo }) }, { sinal }) };
      }
      alvo = await c.gw.pedir('talk.client.toolCall', { sessionKey: c.chave, voiceSessionId: c.voiceSessionId, callId: id, name: nome, args: argumentos });
      if (!registro(alvo) || typeof alvo.runId !== 'string') throw new Error('o gateway não devolveu a consulta');
    } catch (e) {
      if (sinal?.aborted || e?.name === 'AbortError') return { cancelado: true };
      console.error(`Painel: voz, a consulta ao agente falhou: ${e?.message ?? e}`);
      return { erro: 'Não consegui consultar o agente agora.' };
    }
    const pronto = c.esperar(alvo.runId, { timeoutMs: TEMPO_CONSULTA_MS });
    c.pendentes.add(pronto);
    pronto.catch(() => {}).finally(() => { c.pendentes.delete(pronto); if (c.encerrada && !c.pendentes.size) c.gw.fechar(); });
    let relogio, desistir;
    const desistiu = new Promise((ok) => {
      desistir = ok;
      relogio = agendar(ok, ESPERA_DA_VOZ_MS);
      relogio?.unref?.();
      sinal?.addEventListener('abort', ok, { once: true });
      c.desistencias.add(ok);
    });
    if (c.encerrada || sinal?.aborted) desistir();
    let ficou;
    try {
      ficou = await Promise.race([pronto.then((texto) => ({ texto })), desistiu.then(() => null)]);
    } catch (e) {
      if (e?.name === 'AbortError') return { cancelado: true };
      console.error(`Painel: voz, a consulta ao agente falhou: ${e?.message ?? e}`);
      return { erro: 'Não consegui consultar o agente agora.' };
    } finally { desagendar(relogio); c.desistencias.delete(desistir); }
    if (ficou) return { resultado: ficou.texto };
    // A voz deixou de esperar: o agente termina sozinho e a resposta (ou o aviso de falha) vai para a conversa.
    pronto.then(
      (texto) => entregarDepois(c, { texto }),
      (e) => {
        if (e?.name === 'AbortError') return;
        console.error(`Painel: voz, a consulta que seguiu depois da voz falhou: ${e?.message ?? e}`);
        return entregarDepois(c, { texto: FALHOU_DEPOIS, erro: true });
      },
    );
    return { resultado: AINDA_PREPARANDO, depois: true };
  }

  // Fala finalizada (da pessoa ou do assistente). Vai para a sessão do agente; quem chama grava no histórico do painel.
  async function fala({ pessoa, chamada, entryId, role, texto }) {
    const c = dela(pessoa, chamada);
    if (typeof entryId !== 'string' || !ENTRADA.test(entryId) || !['user', 'assistant'].includes(role) || typeof texto !== 'string' || !texto.trim() || texto.length > MAX_FALA) throw erro(400, 'Pedido inválido.');
    // Reenvio do mesmo trecho (rede ruim): não grava duas vezes.
    if (c.entradas.has(entryId)) return { repetida: true, conversa: c.conversa };
    c.entradas.add(entryId);
    try { await c.gw.pedir('talk.client.transcript', { sessionKey: c.chave, voiceSessionId: c.voiceSessionId, entryId, role, text: texto.trim(), timestamp: agora() }); }
    catch (e) { c.entradas.delete(entryId); console.error(`Painel: voz, a fala não foi para a sessão do agente: ${e?.message ?? e}`); throw erro(502, 'Não consegui guardar o que foi dito.'); }
    return { repetida: false, conversa: c.conversa };
  }

  async function terminar({ pessoa, chamada }) {
    const c = dela(pessoa, chamada);
    await encerrar(c);
    return { encerrada: true };
  }

  return {
    aoEntregar: (f) => { entregar = f; }, estado, limites, iniciar, contexto, ferramenta, fala, encerrar: terminar,
    // A promessa do fim de uma chamada, para o painel segurar o deploy enquanto ela existe.
    fim: ({ pessoa, chamada }) => { const c = chamadas.get(chamada); return c && c.pessoa === pessoa ? c.fim : Promise.resolve(); },
    ativas: () => chamadas.size, encerrarTodas: () => Promise.all([...chamadas.values()].map(encerrar)),
  };
}
