// Passos do turno no navegador: junta os eventos que o painel recebe (ops/agente/passos.mjs) num estado simples.
// Estado: { passos: [{ id, rotulo, ms, ok, detalhe?, saida? } | { id: 'texto-<n>', texto, ok: true }], pensamento, fim, aprovacoes }. Passo sem `ok` ainda está rodando.
// `aprovacoes` são os pedidos de "sim" do turno (ops/aprovacao/aprovacao.mjs), um por id. `prints`, os prints de
// acompanhamento do navegador (arquivos/prints/), em ordem; o último é o quadro ao vivo.
// `envoltos` guarda os tool_call que saíram da lista porque a tool de dentro já aparece (eventos chegam repetidos).
// Trace (trace.mjs): `t0` é a hora do `inicio` do turno, `desde` a hora em que cada passo começou (epoch ms, do `t` que o
// servidor grava em cada linha ou do `desde` do fim), `modelos` as chamadas ao modelo e `resumo` o que o motor somou no fim.
import { locale, tx } from './idioma.mjs';
import { decimal } from './numeros.mjs';
import { rotuloDaEtapa } from './esteira-conversa.mjs';

export const novoPassos = () => ({ passos: [], pensamento: '', pensamentoVivo: '', parcial: '', fim: false, aprovacoes: [], prints: [], envoltos: [], t0: null, modelos: [], resumo: null, cortes: [] });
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

// O pedido de aprovação segura uma chamada: o evento `aprovacao` traz em `passo` o id dela (o plugin do gateway e o hook do
// Claude Code). Sem `passo` (evento antigo), vale a chamada aberta mais nova. A chamada que ainda não chegou fica guardada
// em `simDe` até o começo dela. O passo leva `sim` (o id do pedido); o que a tela mostra sai de decisaoDoPasso.
const ID_DO_PEDIDO = /^[a-f0-9]{16}$/;
export const BUSCA_DE_FERRAMENTA = tx('Procurando a ferramenta');
const daTool = x => x && !x.texto && !x.divisor && !x.comentario && !x.reinicio;
function ligarAoPasso(estado, id, passo) {
  const temId = typeof passo === 'string' && passo;
  const p = temId ? estado.passos.find(x => x.id === passo || x.juntos?.includes(passo)) : estado.passos.findLast(x => daTool(x) && !x.envelope && x.ok === undefined);
  if (p) p.sim = id;
  else if (temId) (estado.simDe ??= {})[passo] = id;
}

// `parcial`: o texto que o Claude Code ainda está escrevendo (sempre o acumulado: troca, não soma). Sai quando vira texto
// definitivo (`texto`), passo ou turno novo; no `fim` ele fica até a resposta final entrar no lugar dele.
// `titulos`: slug da skill -> título para o dono (/api/skills/lista). O slug fica no passo (`skill`), para a dica.
// A saída que o gateway dá à ferramenta que ele pulou para pôr no turno a mensagem que o dono mandou no meio (OpenClaw 2026.9.6,
// STEERING_TOOL_SKIP_MESSAGE). Ela não rodou e o agente a chama de novo logo depois: some da lista, e os cortes de depois dela
// voltam uma posição.
export const PULOU_PARA_O_MEIO = 'Skipped to process an incoming message.';
const NADA_A_FAZER = /^[\s*_`]*\(?nada a fazer\)?[.!\s*_`]*$/i;
const comecoDoNada = (t) => { const x = String(t ?? '').trim().toLowerCase(); return x.length >= 2 && '(nada a fazer)'.startsWith(x); };
export function juntar(estado, eventos, titulos = {}) {
  for (const e of eventos ?? []) {
    if (e.tipo === 'passo' && e.fase === 'fim' && e.saida === PULOU_PARA_O_MEIO) {
      const i = estado.passos.findIndex(x => x.id === e.id && !x.juntos?.length);
      if (i >= 0) { estado.passos.splice(i, 1); for (const c of estado.cortes ?? []) if (c.n > i) c.n -= 1; }
      (estado.envoltos ??= []).push(e.id);
      continue;
    }
    // Mais um turno do gateway no mesmo bloco (site/servidor/agente.mjs, a resposta à mensagem do meio que ficou sem resposta):
    // o `inicio` dele segue o que já está na tela, sem linha nova.
    if (e.tipo === 'mais') { estado.retomando = true; continue; }
    // A continuação depois da mensagem do meio que só diz "(nada a fazer)" (site/servidor/meio-do-turno.mjs) não aparece nem
    // enquanto chega: a resposta à mensagem fica como a final.
    if (e.tipo === 'parcial' && (NADA_A_FAZER.test(e.texto ?? '') || comecoDoNada(e.texto))) continue;
    if (e.tipo === 'parcial') {
      // O parcial que já foi para o bloco de antes de uma mensagem lida (`cortes`) volta repetido em cada leitura: não reaparece.
      if (typeof e.texto === 'string' && e.texto !== estado.parcialCortado) estado.parcial = e.texto.slice(0, MAX_TEXTO);
      // O raciocínio ainda chegando (gateway): fica no lugar do pensamento, depois dos já fechados, até o `pensamento` do fim.
      if (typeof e.pensamento === 'string') { estado.pensamentoVivo = e.pensamento.slice(0, MAX_TEXTO); estado.pensamentoFeito ??= estado.pensamento; estado.pensamento = estado.pensamentoFeito ? `${estado.pensamentoFeito}\n\n${estado.pensamentoVivo}` : estado.pensamentoVivo; }
      continue;
    }
    // O dono mandou uma mensagem no meio do turno e o Claude Code a leu (site/servidor/claude-code.mjs): o corte guarda quantos
    // passos havia e o texto que ele tinha acabado de escrever (`texto`, inteiro, quando o servidor o tem; senão o que chegou ao
    // vivo). A tela corta o bloco ali (partes-do-turno.mjs).
    if (e.tipo === 'lida') {
      if (typeof e.id === 'string' && !(estado.cortes ??= []).some(c => c.id === e.id)) {
        const dito = typeof e.texto === 'string' && e.texto ? e.texto : estado.parcial;
        estado.cortes.push({ id: e.id, n: estado.passos.length, parcial: dito });
        if (dito) { estado.parcialCortado = dito; estado.parcial = ''; }
      }
      continue;
    }
    // O `fim` não apaga: o texto ao vivo fica na tela até a resposta gravada entrar no lugar dele (card 21, sem quadro sem texto).
    if (e.tipo === 'inicio' || e.tipo === 'texto' || (e.tipo === 'passo' && e.fase === 'inicio')) estado.parcial = '';
    // O painel reiniciou no meio do turno (site/servidor/retomar-chat.mjs): uma linha na lista, e o `inicio` do envio de novo
    // continua o mesmo turno, sem apagar o que já andou. `modo` 'seguiu': o gateway nem parou; 'retomou': rodou de novo.
    if (e.tipo === 'retomada') { estado.passos.push({ id: `reinicio-${estado.passos.length}`, reinicio: e.modo === 'seguiu' ? 'seguiu' : 'retomou', ok: true }); estado.retomando = e.modo !== 'seguiu'; estado.fim = false; continue; }
    if (e.tipo === 'inicio' && estado.retomando) { estado.retomando = false; estado.fim = false; estado.t0 ??= hora(e.t) ?? null; continue; }
    if (e.tipo === 'inicio') { estado.cortes = []; estado.parcialCortado = undefined; estado.passos = []; estado.pensamento = ''; estado.pensamentoVivo = ''; estado.pensamentoFeito = undefined; estado.fim = false; estado.aprovacoes = []; estado.prints = []; estado.envoltos = []; estado.perguntas = []; estado.simDe = {}; estado.t0 = hora(e.t) ?? null; estado.modelos = []; estado.resumo = null; }
    else if (e.tipo === 'modelo') juntarModelo(estado, e);
    else if (e.tipo === 'resumo') estado.resumo = numeros(e, ['ms', 'chamadas', 'ferramentas', 'erros', ...CAMPOS_USO]);
    else if (e.tipo === 'print') { if (typeof e.nome === 'string' && PRINT.test(e.nome) && !estado.prints.includes(e.nome)) estado.prints = [...estado.prints, e.nome].slice(-MAX_PRINTS); }
    else if (e.tipo === 'aprovacao') { const a = aprovacaoValida(e); if (a) { estado.aprovacoes = [...estado.aprovacoes.filter(x => x.id !== a.id), a]; ligarAoPasso(estado, a.id, e.passo); } }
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
    else if (e.tipo === 'etapa' && typeof e.etapa === 'string') estado.passos.push({ id: `etapa-${estado.passos.length}`, rotulo: tx`Começou a etapa ${rotuloDaEtapa(e.etapa)}`, ok: true, divisor: true, etapa: e.etapa });
    else if (e.tipo === 'pergunta' && typeof e.id === 'string' && Array.isArray(e.perguntas)) estado.perguntas = [...(estado.perguntas ?? []).filter(x => x.id !== e.id), { id: e.id, perguntas: e.perguntas }];
    // Comentário de terceiro na PR (ops/esteira/esteira.mjs): item próprio, nunca colado ao texto do assistente. Um por id.
    else if (e.tipo === 'comentario' && typeof e.id === 'string' && typeof e.autor === 'string') { if (!estado.passos.some(x => x.comentario?.id === e.id)) estado.passos.push({ id: `comentario-${estado.passos.length}`, comentario: { id: e.id, autor: e.autor, texto: String(e.texto ?? '').slice(0, MAX_TEXTO), url: typeof e.url === 'string' ? e.url : '', local: typeof e.local === 'string' ? e.local : '' }, ok: true }); }
    else if (e.tipo === 'fim') estado.fim = true;
    else if (e.tipo === 'passo' && !(estado.envoltos ??= []).includes(e.id)) {
      const p = estado.passos.find(x => x.id && (x.id === e.id || x.juntos?.includes(e.id)));
      const skill = typeof e.skill === 'string' && e.skill ? { skill: e.skill } : {};
      const rotulo = skill.skill ? tx`Usando a skill ${Object.hasOwn(titulos, e.skill) ? titulos[e.skill] : e.skill}` : String(e.rotulo ?? '');
      const envelope = e.tool === 'tool_call';
      if (e.fase === 'inicio' && !p) {
        // tool_call só embrulha a tool de verdade: quando ela começa, o envelope sai e fica ela.
        // Com chamadas em paralelo, o envelope é o aberto com o mesmo rótulo.
        const abertos = envelope ? [] : estado.passos.filter(x => x.envelope && x.ok === undefined);
        const aberto = abertos.find(x => x.rotulo === rotulo) ?? abertos[0];
        if (aberto) { estado.passos = estado.passos.filter(x => x !== aberto); estado.envoltos.push(aberto.id); }
        // Mesmo rótulo e mesmo detalhe logo em seguida (procurar e descrever a tool) é um passo só. O rótulo não
        // leva mais o argumento: dois comandos diferentes têm o mesmo rótulo e só o detalhe os separa.
        // A busca de ferramenta que falhou (o modelo errou o pedido) e a seguinte também são um passo só: se a outra der certo,
        // ele acertou sozinho e o passo fica bom; o erro dela não aparece ao dono.
        const ultimo = estado.passos.at(-1);
        const igual = ultimo?.ok === true && (ultimo.detalhe ?? '') === (typeof e.detalhe === 'string' ? e.detalhe : '');
        const deNovo = ultimo?.ok === false && rotulo === BUSCA_DE_FERRAMENTA && !ultimo.sim;
        if (!envelope && (igual || deNovo) && !ultimo.texto && ultimo.rotulo === rotulo) { ultimo.juntos = [...(ultimo.juntos ?? []), e.id]; ultimo.antes = ultimo.ms ?? 0; ultimo.ok = undefined; if (deNovo) delete ultimo.saida; }
        else estado.passos.push({ id: e.id, rotulo, ...skill, ms: null, ok: undefined, ...(hora(e.t) && { desde: e.t }), ...(typeof e.detalhe === 'string' && e.detalhe && { detalhe: e.detalhe }), ...(envelope ? { envelope } : {}), ...(estado.simDe?.[e.id] && { sim: estado.simDe[e.id] }) });
      } else if (e.fase === 'fim') {
        if (p && typeof e.saida === 'string' && e.saida) p.saida = e.saida;
        // O fim pode saber mais que o início (a espera dos ajudantes diz quantas partes voltaram).
        if (p && typeof e.detalhe === 'string' && e.detalhe) p.detalhe = e.detalhe;
        if (p && e.ok !== false && typeof e.anotei === 'string' && e.anotei) p.anotei = e.anotei.slice(0, 300);
        // O `desde` do fim é o começo medido pelo servidor; vale mais que a hora em que o início foi gravado.
        const desde = hora(e.desde) ?? (hora(e.t) && Number.isFinite(e.ms) ? e.t - e.ms : undefined);
        // `sim` no fim: o gancho de aprovação barrou a chamada esperando o "sim" do dono (ops/agente/passos.mjs, criarEsperas).
        const barrado = e.ok === false && ID_DO_PEDIDO.test(e.sim ?? '') ? { sim: e.sim, barrado: true } : {};
        if (p) { p.ms = e.ms == null ? null : (p.antes ?? 0) + e.ms; p.ok = p.ok !== false && e.ok !== false; if (desde !== undefined && !p.juntos) p.desde = desde; Object.assign(p, barrado); }
        else estado.passos.push({ id: e.id, rotulo, ...skill, ms: e.ms ?? null, ok: e.ok !== false, ...barrado, ...(estado.simDe?.[e.id] && !barrado.sim && { sim: estado.simDe[e.id] }), ...(desde !== undefined && { desde }), ...(typeof e.detalhe === 'string' && e.detalhe && { detalhe: e.detalhe }), ...(typeof e.saida === 'string' && e.saida && { saida: e.saida }), ...(e.ok !== false && typeof e.anotei === 'string' && e.anotei && { anotei: e.anotei.slice(0, 300) }) });
      }
    }
  }
  return estado;
}

export const duracao = ms => ms == null ? '' : ms < 950 ? `${Math.max(1, Math.round(ms / 10) * 10)} ms` : `${decimal(ms / 1000, 1, 1)} s`;

// Pedido de aprovação como o cartão usa: vindo do gateway ou do histórico local, nada fora do formato entra.
const ESTADOS_APROVACAO = new Set(['pendente', 'aceito', 'recusado', 'expirado', 'usado']);
// A linha "Mensagem" (WhatsApp pessoal, ops/conexoes/whatsapp-pessoal/envio.mjs) vai inteira: o sim vale para aquele texto.
export function aprovacaoValida(a) {
  if (!a || typeof a.id !== 'string' || !/^[a-f0-9]{16}$/.test(a.id) || typeof a.titulo !== 'string' || !Number.isFinite(a.expira)) return null;
  const detalhes = Array.isArray(a.detalhes) ? a.detalhes.filter(d => Array.isArray(d) && d.length === 2 && d.every(x => typeof x === 'string')).slice(0, 6).map(([r, v]) => [r.slice(0, 40), v.slice(0, r === 'Mensagem' ? 2000 : 200)]) : [];
  return { id: a.id, titulo: a.titulo.slice(0, 120), onde: typeof a.onde === 'string' ? a.onde.slice(0, 60) : '', detalhes, expira: a.expira, estado: ESTADOS_APROVACAO.has(a.estado) ? a.estado : 'pendente', decidido: Number.isFinite(a.decidido) ? a.decidido : null, ...(Number.isFinite(a.criado) && { criado: a.criado }), ...(['telegram', 'whatsapp', 'claude-code'].includes(a.caminho) && { caminho: a.caminho }), ...(a.sempre === true && { sempre: true }) };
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
  const hora = ms => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (a.estado === 'pendente' && agora < a.expira) {
    const s = Math.ceil((a.expira - agora) / 1000);
    return { pendente: true, texto: tx`expira em ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` };
  }
  if (a.estado === 'aceito' || a.estado === 'usado') return { pendente: false, texto: a.decidido ? tx`Aceito às ${hora(a.decidido)}` : tx('Aceito') };
  if (a.estado === 'recusado') return { pendente: false, texto: tx('Recusado') };
  return { pendente: false, texto: tx('Expirou, não foi feito') };
}

// O passo que um pedido de aprovação segurou não é falha: { estado, texto } do que a tela mostra nele, ou null (passo comum).
// - pedido aberto: "esperando seu sim" (no gateway a chamada volta barrada na hora; no Claude Code ela espera rodando);
// - recusado ou vencido: "recusado" / "expirou" (a ação não foi feita porque o dono não quis, não por erro);
// - aceito: no gateway a chamada barrada (`barrado`) fica "aceito" e a ação roda no turno seguinte; no Claude Code a chamada
//   roda depois do sim, e o resultado dela é o de um passo comum (erro dela é erro).
// `aprovacoes`: as da mensagem (o estado atualizado pelo cartão); sem o pedido nelas, a chamada barrada fica "pediu seu sim".
export const TEXTO_DA_DECISAO = Object.freeze({ esperando: tx('esperando seu sim'), aceito: 'aceito', recusado: 'recusado', expirado: 'expirou', pediu: tx('pediu seu sim') });
export function decisaoDoPasso(p, aprovacoes, agora = Date.now()) {
  if (!p || typeof p.sim !== 'string' || !p.sim || p.ok === true) return null;
  const a = (Array.isArray(aprovacoes) ? aprovacoes : []).find(x => x?.id === p.sim);
  const estado = !a ? (p.barrado || p.ok === undefined ? 'pediu' : null)
    : situacaoDaAprovacao(a, agora).pendente ? 'esperando'
    : a.estado === 'recusado' ? 'recusado'
    : a.estado === 'aceito' || a.estado === 'usado' ? (p.barrado ? 'aceito' : null)
    : 'expirado';
  return estado ? { estado, texto: TEXTO_DA_DECISAO[estado] } : null;
}
// Os passos com a `decisao` de cada um (a tela e o Trace leem dela). O passo sem decisão sai como veio.
export const comDecisao = (passos, aprovacoes, agora = Date.now()) => (Array.isArray(passos) ? passos : []).map(p => {
  const d = decisaoDoPasso(p, aprovacoes, agora);
  return d ? { ...p, decisao: d } : p;
});
// Falhou de verdade: deu erro e não foi o pedido de aprovação que segurou (comDecisao).
export const falhou = p => p?.ok === false && !p.decisao;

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
export const passoParaGravar = (p, t0, { erro = false } = {}) => ({ rotulo: p.rotulo.slice(0, 80), ms: Number.isFinite(p.ms) ? p.ms : null, ok: p.ok !== false, ...iniDe(p, t0), ...(typeof p.detalhe === 'string' && p.detalhe && { detalhe: p.detalhe.slice(0, 300) }), ...(typeof p.anotei === 'string' && p.anotei && { anotei: p.anotei.slice(0, 300) }), ...(ID_DO_PEDIDO.test(p.sim ?? '') && { sim: p.sim, ...(p.barrado === true && { barrado: true }) }), ...(p.rotulo.startsWith('Perguntei ao ') && typeof p.saida === 'string' && p.saida ? { saida: p.saida.slice(0, MAX_RESPOSTA_DELEGACAO) }
  : erro && p.ok === false && typeof p.saida === 'string' && p.saida.trim() ? { saida: fimDaSaida(p.saida) } : {}) });

// Saída aberta ao vivo: só o que a pessoa abriu. Nada abre sozinho (o chat fica legível de relance).
export const abertoAoVivo = (id, i, ultimo, abertos) => !!abertos?.has(id);
