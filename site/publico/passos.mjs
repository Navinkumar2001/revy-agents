// Passos do turno no navegador: junta os eventos que o painel recebe (ops/agente/passos.mjs) num estado simples.
// Estado: { passos: [{ id, rotulo, ms, ok, detalhe?, saida? } | { id: 'texto-<n>', texto, ok: true }], pensamento, fim, aprovacoes }. Passo sem `ok` ainda está rodando.
// `aprovacoes` são os pedidos de "sim" do turno (ops/aprovacao/aprovacao.mjs), um por id. `prints`, os prints de
// acompanhamento do navegador (arquivos/prints/), em ordem; o último é o quadro ao vivo.
// `envoltos` guarda os tool_call que saíram da lista porque a tool de dentro já aparece (eventos chegam repetidos).
// Trace (trace.mjs): `t0` é a hora do `inicio` do turno, `desde` a hora em que cada passo começou (epoch ms, do `t` que o
// servidor grava em cada linha ou do `desde` do fim), `modelos` as chamadas ao modelo e `resumo` o que o motor somou no fim.
import { rotuloDaEtapa } from './esteira-conversa.mjs';

export const novoPassos = () => ({ passos: [], pensamento: '', pensamentoVivo: '', parcial: '', fim: false, aprovacoes: [], prints: [], envoltos: [], t0: null, modelos: [], resumo: null });
const hora = v => (Number.isFinite(v) && v > 0 ? v : undefined);
const naoNeg = v => (Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);
const CAMPOS_USO = ['entrada', 'saida', 'cacheLido', 'cacheEscrito'];
// Só os números que vieram: campo ausente fica ausente (o Trace não mostra o que não foi medido).
const numeros = (e, campos) => Object.fromEntries(campos.map(c => [c, naoNeg(e[c])]).filter(([, v]) => v !== undefined));
function juntarModelo(estado, e) {
  if (typeof e.id !== 'string' || !e.id) return;
  const m = (estado.modelos ??= []).find(x => x.id === e.id) ?? (estado.modelos.push({ id: e.id }), estado.modelos.at(-1));
  const desde = hora(e.desde) ?? (e.fase === 'inicio' ? hora(e.t) : undefined);
  if (desde !== undefined) m.desde = desde;
  if (e.fase !== 'inicio') { const ms = naoNeg(e.ms); if (ms !== undefined) m.ms = ms; Object.assign(m, numeros(e, CAMPOS_USO)); }
}
export const PRINT = /^prints\/print-[\w-]+\.(png|jpeg)$/;
export const MAX_PRINTS = 20;
export const MAX_TEXTO = 8000;

// `parcial`: o texto que o Claude Code ainda está escrevendo (sempre o acumulado: troca, não soma). Sai quando vira texto
// definitivo (`texto`), passo, fim ou turno novo; a resposta final entra no lugar dele.
// `titulos`: slug da skill -> título para o dono (/api/skills/lista). O slug fica no passo (`skill`), para a dica.
export function juntar(estado, eventos, titulos = {}) {
  for (const e of eventos ?? []) {
    if (e.tipo === 'parcial') {
      if (typeof e.texto === 'string') estado.parcial = e.texto.slice(0, MAX_TEXTO);
      // O raciocínio ainda chegando (gateway): fica no lugar do pensamento, depois dos já fechados, até o `pensamento` do fim.
      if (typeof e.pensamento === 'string') { estado.pensamentoVivo = e.pensamento.slice(0, MAX_TEXTO); estado.pensamentoFeito ??= estado.pensamento; estado.pensamento = estado.pensamentoFeito ? `${estado.pensamentoFeito}\n\n${estado.pensamentoVivo}` : estado.pensamentoVivo; }
      continue;
    }
    if (e.tipo === 'inicio' || e.tipo === 'texto' || e.tipo === 'fim' || (e.tipo === 'passo' && e.fase === 'inicio')) estado.parcial = '';
    // O painel reiniciou no meio do turno (site/servidor/retomar-chat.mjs): uma linha na lista, e o `inicio` do envio de novo
    // continua o mesmo turno, sem apagar o que já andou. `modo` 'seguiu': o gateway nem parou; 'retomou': rodou de novo.
    if (e.tipo === 'retomada') { estado.passos.push({ id: `reinicio-${estado.passos.length}`, reinicio: e.modo === 'seguiu' ? 'seguiu' : 'retomou', ok: true }); estado.retomando = e.modo !== 'seguiu'; estado.fim = false; continue; }
    if (e.tipo === 'inicio' && estado.retomando) { estado.retomando = false; estado.fim = false; estado.t0 ??= hora(e.t) ?? null; continue; }
    if (e.tipo === 'inicio') { estado.passos = []; estado.pensamento = ''; estado.pensamentoVivo = ''; estado.pensamentoFeito = undefined; estado.fim = false; estado.aprovacoes = []; estado.prints = []; estado.envoltos = []; estado.perguntas = []; estado.t0 = hora(e.t) ?? null; estado.modelos = []; estado.resumo = null; }
    else if (e.tipo === 'modelo') juntarModelo(estado, e);
    else if (e.tipo === 'resumo') estado.resumo = numeros(e, ['ms', 'chamadas', 'ferramentas', 'erros', ...CAMPOS_USO]);
    else if (e.tipo === 'print') { if (typeof e.nome === 'string' && PRINT.test(e.nome) && !estado.prints.includes(e.nome)) estado.prints = [...estado.prints, e.nome].slice(-MAX_PRINTS); }
    else if (e.tipo === 'aprovacao') { const a = aprovacaoValida(e); if (a) estado.aprovacoes = [...estado.aprovacoes.filter(x => x.id !== a.id), a]; }
    else if (e.tipo === 'pensamento' && typeof e.texto === 'string') {
      const antes = estado.pensamentoFeito ?? estado.pensamento; // o vivo sai: o texto inteiro entra no lugar dele
      estado.pensamentoFeito = undefined; estado.pensamentoVivo = '';
      estado.pensamento = antes ? `${antes}\n\n${e.texto}` : e.texto;
    }
    else if (e.tipo === 'texto' && typeof e.texto === 'string' && e.texto.trim()) {
      estado.passos.push({ id: `texto-${estado.passos.length}`, texto: e.texto.slice(0, MAX_TEXTO), ok: true });
      // O texto entre passos é o que a última chamada ao modelo escreveu: vira o detalhe dela no Trace.
      const m = estado.modelos?.at(-1);
      if (m && !m.texto) m.texto = e.texto.trim().split('\n')[0].slice(0, 160);
    }
    // Etapa da esteira: divisor na lista de passos. Pergunta do card: guardada para quem quiser montar o cartão.
    else if (e.tipo === 'etapa' && typeof e.etapa === 'string') estado.passos.push({ id: `etapa-${estado.passos.length}`, rotulo: `Começou a etapa ${rotuloDaEtapa(e.etapa)}`, ok: true, divisor: true, etapa: e.etapa });
    else if (e.tipo === 'pergunta' && typeof e.id === 'string' && Array.isArray(e.perguntas)) estado.perguntas = [...(estado.perguntas ?? []).filter(x => x.id !== e.id), { id: e.id, perguntas: e.perguntas }];
    // Comentário de terceiro na PR (ops/esteira/esteira.mjs): item próprio, nunca colado ao texto do assistente. Um por id.
    else if (e.tipo === 'comentario' && typeof e.id === 'string' && typeof e.autor === 'string') { if (!estado.passos.some(x => x.comentario?.id === e.id)) estado.passos.push({ id: `comentario-${estado.passos.length}`, comentario: { id: e.id, autor: e.autor, texto: String(e.texto ?? '').slice(0, MAX_TEXTO), url: typeof e.url === 'string' ? e.url : '', local: typeof e.local === 'string' ? e.local : '' }, ok: true }); }
    else if (e.tipo === 'fim') estado.fim = true;
    else if (e.tipo === 'passo' && !(estado.envoltos ??= []).includes(e.id)) {
      const p = estado.passos.find(x => x.id && (x.id === e.id || x.juntos?.includes(e.id)));
      const skill = typeof e.skill === 'string' && e.skill ? { skill: e.skill } : {};
      const rotulo = skill.skill ? `Usando a skill ${Object.hasOwn(titulos, e.skill) ? titulos[e.skill] : e.skill}` : String(e.rotulo ?? '');
      const envelope = e.tool === 'tool_call';
      if (e.fase === 'inicio' && !p) {
        // tool_call só embrulha a tool de verdade: quando ela começa, o envelope sai e fica ela.
        // Com chamadas em paralelo, o envelope é o aberto com o mesmo rótulo.
        const abertos = envelope ? [] : estado.passos.filter(x => x.envelope && x.ok === undefined);
        const aberto = abertos.find(x => x.rotulo === rotulo) ?? abertos[0];
        if (aberto) { estado.passos = estado.passos.filter(x => x !== aberto); estado.envoltos.push(aberto.id); }
        // Mesmo rótulo e mesmo detalhe logo em seguida (procurar e descrever a tool) é um passo só. O rótulo não
        // leva mais o argumento: dois comandos diferentes têm o mesmo rótulo e só o detalhe os separa.
        const ultimo = estado.passos.at(-1);
        if (!envelope && ultimo?.ok === true && !ultimo.texto && ultimo.rotulo === rotulo && (ultimo.detalhe ?? '') === (typeof e.detalhe === 'string' ? e.detalhe : '')) { ultimo.juntos = [...(ultimo.juntos ?? []), e.id]; ultimo.antes = ultimo.ms ?? 0; ultimo.ok = undefined; }
        else estado.passos.push({ id: e.id, rotulo, ...skill, ms: null, ok: undefined, ...(hora(e.t) && { desde: e.t }), ...(typeof e.detalhe === 'string' && e.detalhe && { detalhe: e.detalhe }), ...(envelope ? { envelope } : {}) });
      } else if (e.fase === 'fim') {
        if (p && typeof e.saida === 'string' && e.saida) p.saida = e.saida;
        // O fim pode saber mais que o início (a espera dos ajudantes diz quantas partes voltaram).
        if (p && typeof e.detalhe === 'string' && e.detalhe) p.detalhe = e.detalhe;
        if (p && e.ok !== false && typeof e.anotei === 'string' && e.anotei) p.anotei = e.anotei.slice(0, 300);
        // O `desde` do fim é o começo medido pelo servidor; vale mais que a hora em que o início foi gravado.
        const desde = hora(e.desde) ?? (hora(e.t) && Number.isFinite(e.ms) ? e.t - e.ms : undefined);
        if (p) { p.ms = e.ms == null ? null : (p.antes ?? 0) + e.ms; p.ok = p.ok !== false && e.ok !== false; if (desde !== undefined && !p.juntos) p.desde = desde; }
        else estado.passos.push({ id: e.id, rotulo, ...skill, ms: e.ms ?? null, ok: e.ok !== false, ...(desde !== undefined && { desde }), ...(typeof e.detalhe === 'string' && e.detalhe && { detalhe: e.detalhe }), ...(typeof e.saida === 'string' && e.saida && { saida: e.saida }), ...(e.ok !== false && typeof e.anotei === 'string' && e.anotei && { anotei: e.anotei.slice(0, 300) }) });
      }
    }
  }
  return estado;
}

export const duracao = ms => ms == null ? '' : ms < 950 ? `${Math.max(1, Math.round(ms / 10) * 10)} ms` : `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

// Pedido de aprovação como o cartão usa: vindo do gateway ou do histórico local, nada fora do formato entra.
const ESTADOS_APROVACAO = new Set(['pendente', 'aceito', 'recusado', 'expirado', 'usado']);
// A linha "Mensagem" (WhatsApp pessoal, ops/conexoes/whatsapp-pessoal/envio.mjs) vai inteira: o sim vale para aquele texto.
export function aprovacaoValida(a) {
  if (!a || typeof a.id !== 'string' || !/^[a-f0-9]{16}$/.test(a.id) || typeof a.titulo !== 'string' || !Number.isFinite(a.expira)) return null;
  const detalhes = Array.isArray(a.detalhes) ? a.detalhes.filter(d => Array.isArray(d) && d.length === 2 && d.every(x => typeof x === 'string')).slice(0, 6).map(([r, v]) => [r.slice(0, 40), v.slice(0, r === 'Mensagem' ? 2000 : 200)]) : [];
  return { id: a.id, titulo: a.titulo.slice(0, 120), onde: typeof a.onde === 'string' ? a.onde.slice(0, 60) : '', detalhes, expira: a.expira, estado: ESTADOS_APROVACAO.has(a.estado) ? a.estado : 'pendente', decidido: Number.isFinite(a.decidido) ? a.decidido : null, ...(Number.isFinite(a.criado) && { criado: a.criado }), ...(['telegram', 'whatsapp', 'claude-code'].includes(a.caminho) && { caminho: a.caminho }) };
}
// Índice da mensagem depois da qual o cartão do zap entra; -1 = fim (ou antes de tudo, quando nada vem antes).
// O pedido nasce no meio do turno, então vai depois da primeira fala do agente a partir dele; sem ela, depois da última anterior.
export function ancoraDaAprovacao(mensagens, criado) {
  if (!Number.isFinite(criado)) return -1;
  const temHora = m => Number.isFinite(m.quando);
  const fala = mensagens.findIndex(m => m.role === 'assistant' && temHora(m) && m.quando >= criado);
  if (fala >= 0) return fala;
  let ultimo = -1;
  mensagens.forEach((m, k) => { if (temHora(m) && m.quando <= criado) ultimo = k; });
  return ultimo;
}
// O que o pé do cartão diz. `agora` em ms; pendente vencido já conta como expirado.
export function situacaoDaAprovacao(a, agora) {
  const hora = ms => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (a.estado === 'pendente' && agora < a.expira) {
    const s = Math.ceil((a.expira - agora) / 1000);
    return { pendente: true, texto: `expira em ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` };
  }
  if (a.estado === 'aceito' || a.estado === 'usado') return { pendente: false, texto: a.decidido ? `Aceito às ${hora(a.decidido)}` : 'Aceito' };
  if (a.estado === 'recusado') return { pendente: false, texto: 'Recusado' };
  return { pendente: false, texto: 'Expirou, não foi feito' };
}

// Passo como vai para o banco. A saída fica só na tela, salvo a resposta de outro agente (passo "Perguntei ao ..."), cortada em 4000.
export const MAX_RESPOSTA_DELEGACAO = 4000;
const iniDe = (p, t0) => Number.isFinite(t0) && Number.isFinite(p.desde) ? { ini: Math.max(0, Math.round(p.desde - t0)) } : Number.isFinite(p.ini) && p.ini >= 0 ? { ini: Math.round(p.ini) } : {};
// O fim da saída de um passo que falhou, para o Trace explicar a falha: as últimas `linhas` linhas e, delas, os últimos
// `bytes` em UTF-8 (sem partir caractere). Cortada, começa com "…". A máscara de segredos já passou no motor (registrarPasso).
export function fimDaSaida(texto, { linhas = 40, bytes = 4096 } = {}) {
  const todas = String(texto ?? '').replace(/\s+$/, '').split('\n');
  let s = todas.slice(-linhas).join('\n'), cortou = todas.length > linhas;
  const buf = new TextEncoder().encode(s);
  if (buf.length > bytes) {
    let ini = buf.length - bytes;
    while (ini < buf.length && (buf[ini] & 0xc0) === 0x80) ini++;
    s = new TextDecoder().decode(buf.subarray(ini)); cortou = true;
  }
  return cortou && s ? `…${s}` : s;
}
// `t0` (hora do começo do turno): com ele, o passo guarda `ini`, quantos ms depois do começo ele começou (para o Trace).
// `erro`: o passo que falhou leva o fim da saída (fimDaSaida). Só para a tela (Trace de turno lido do motor), nunca o banco.
export const passoParaGravar = (p, t0, { erro = false } = {}) => ({ rotulo: p.rotulo.slice(0, 80), ms: Number.isFinite(p.ms) ? p.ms : null, ok: p.ok !== false, ...iniDe(p, t0), ...(typeof p.detalhe === 'string' && p.detalhe && { detalhe: p.detalhe.slice(0, 300) }), ...(typeof p.anotei === 'string' && p.anotei && { anotei: p.anotei.slice(0, 300) }), ...(p.rotulo.startsWith('Perguntei ao ') && typeof p.saida === 'string' && p.saida ? { saida: p.saida.slice(0, MAX_RESPOSTA_DELEGACAO) }
  : erro && p.ok === false && typeof p.saida === 'string' && p.saida.trim() ? { saida: fimDaSaida(p.saida) } : {}) });

// Saída aberta ao vivo: só o que a pessoa abriu. Nada abre sozinho (o chat fica legível de relance).
export const abertoAoVivo = (id, i, ultimo, abertos) => !!abertos?.has(id);
