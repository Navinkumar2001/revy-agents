// A tela de rotinas (peça 11): o estado que a página desenha e as duas ações do dono (ligar/desligar e mudar o horário).
// Texto livre não sai daqui: o pedido, o `erro` e o `motivo` do log e os destinos escritos à mão ficam no servidor;
// a página recebe só rótulos fixos, o nome da rotina e horários.
import { existsSync, readFileSync } from 'node:fs';
import { descreverHorario, HORARIO_PERSONALIZADO, eDeUmaVez, execucoesDoDia, lerCrons, rotinaLigada, validarHorario } from '../../ops/aprovacao/crons.mjs';
import { ligarRotina, mudarHorarioDaRotina } from '../../ops/aprovacao/rotinas.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { arquivoCronsLog, relativo } from '../../ops/comum/caminhos.mjs';
import { erro } from '../../ops/comum/util.mjs';
import { lerAgentes } from '../../ops/agente/agentes.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { descreverExecutor, descreverGatilho, ehDeEvento } from '../../ops/rotinas/evento.mjs';
import { horarioCron } from '../publico/criar.mjs';
import { CONTROLE, proximaExecucao } from './estado.mjs';

const FUSO = 'America/Sao_Paulo';
const LINHAS_DO_LOG = 2000;
const MAX_NOME = 60;
const MAX_HOJE = 12;
export const MAX_ULTIMAS = 5;
const JANELA_MS = 60 * 60000;
const SLUG = /^[a-z][a-z0-9-]{0,79}$/;

// As strings que o `rodarDevidos` escreve em `erro` (crons.mjs) e em `motivo` quando nada foi entregue.
const ERROS_CONHECIDOS = ['horário inválido', 'pessoa não cadastrada', 'projeto não encontrado', 'entrega falhou', 'consulta ao gateway falhou', 'leitura da fonte falhou', 'gatilho inválido'];
const MOTIVOS_SEM_ENTREGA = ['resposta vazia', 'sem canal de entrega'];

const objeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nomeDe = (id) => id.split('-').map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');

export const rotinasLigado = (raiz) => moduloLigado('rotinas', raiz);

export function canalDaRotina(cron, pessoas = {}) {
  const destinos = Array.isArray(cron.enviaPara) && cron.enviaPara.length ? cron.enviaPara : [cron.pessoa];
  return destinos.map((d) => {
    if (d === 'rotinas') return 'Telegram · tópico Rotinas';
    if (d === 'alertas') return 'Telegram · tópico Alertas';
    if (d === 'dono') return 'Telegram · privado do dono';
    if (typeof d === 'string' && SLUG.test(d) && objeto(pessoas[d])) return pessoas[d].dono === true ? 'Telegram · privado do dono' : `Privado de ${nomeDe(d)}`;
    return 'Destino inválido';
  });
}

// Só o que o formulário de criação monta: `M H * * <1-5 | * | 0..6>`.
export function editavelDe(horario) {
  const m = /^(\d{1,2}) (\d{1,2}) \* \* (1-5|\*|[0-6])$/.exec(String(horario ?? ''));
  if (!m || Number(m[1]) > 59 || Number(m[2]) > 23) return null;
  return { hora: `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}`, dias: m[3] === '1-5' ? 'uteis' : m[3] === '*' ? 'todos' : m[3] };
}

// As linhas de uma execução (mesmo id e quando; um destino por linha) viram um resultado e um texto fixo.
export function resultadoDaExecucao(linhas) {
  const comErro = linhas.find((l) => Object.hasOwn(l, 'erro'));
  if (comErro) return { resultado: 'falha', texto: ERROS_CONHECIDOS.includes(comErro.erro) ? `Falhou: ${comErro.erro}` : 'Falhou' };
  if (linhas.some((l) => l.entregue === true)) return { resultado: 'entregue', texto: 'Mensagem entregue' };
  if (linhas.some((l) => l.motivo === 'nada a enviar')) return { resultado: 'nada', texto: 'Rodou, mas não tinha nada a avisar' };
  const motivo = linhas[0]?.motivo;
  return { resultado: 'sem entrega', texto: MOTIVOS_SEM_ENTREGA.includes(motivo) ? `Nada entregue (${motivo})` : 'Nada entregue' };
}

// Grupos (id + quando) do log, por id, do mais antigo ao mais novo.
function gruposDoLog(raiz) {
  const arquivo = arquivoCronsLog(raiz);
  const linhas = existsSync(arquivo) ? readFileSync(arquivo, 'utf8').split('\n').slice(-LINHAS_DO_LOG) : [];
  const porId = new Map();
  for (const linha of linhas) {
    let l;
    try { l = JSON.parse(linha); } catch { continue; }
    if (!objeto(l) || typeof l.id !== 'string') continue;
    const instante = Date.parse(l.quando);
    if (!Number.isFinite(instante)) continue;
    const grupos = porId.get(l.id) ?? new Map();
    const grupo = grupos.get(l.quando) ?? { instante, quando: new Date(instante).toISOString(), linhas: [] };
    grupo.linhas.push(l);
    grupos.set(l.quando, grupo);
    porId.set(l.id, grupos);
  }
  return new Map([...porId].map(([id, grupos]) => [id, [...grupos.values()].sort((a, b) => a.instante - b.instante)]));
}

function lerLista(raiz) {
  try { return lerCrons(raiz); } catch { throw erro(500, 'config/crons.json corrompido: restaure pelo git.'); }
}

const valida = (c) => typeof c.id === 'string' && SLUG.test(c.id) && typeof c.pessoa === 'string' && SLUG.test(c.pessoa);

// Erros de validação que ligarRotina/mudarHorarioDaRotina (ops/aprovacao/rotinas.mjs) levantam de propósito.
// O resto é falha de escrita: vira 500 com texto fixo, sem o caminho do servidor na tela.
const ERRO_DE_DOMINIO = [/^lembrete de uma vez/, /^cron \S+ não existe$/, /^ligada: true ou false$/, /^horário inválido: use os 5 campos/];
function gravarRotina(fazer) {
  try { fazer(); } catch (e) {
    if (ERRO_DE_DOMINIO.some((re) => re.test(String(e?.message ?? '')))) throw erro(409, e.message);
    throw erro(500, 'Não consegui gravar a rotina.');
  }
}

// Cada horário de hoje já passado casa com o grupo mais antigo ainda livre em [t, fim); sem grupo, sem registro.
function linhaDoDia(execucoes, grupos, ligada, agora) {
  const usados = new Set();
  return execucoes.map((quando, i) => {
    const t = Date.parse(quando);
    if (t > agora) return { quando, estado: ligada ? 'previsto' : 'desligada' };
    const fim = Math.min(t + JANELA_MS, i + 1 < execucoes.length ? Date.parse(execucoes[i + 1]) : Infinity);
    const grupo = grupos.find((g) => !usados.has(g) && g.instante >= t && g.instante < fim);
    if (!grupo) return { quando, estado: ligada ? 'sem registro' : 'desligada' };
    usados.add(grupo);
    return { quando, estado: resultadoDaExecucao(grupo.linhas).resultado };
  });
}

const nomeDaRotina = (cron) => {
  const nome = typeof cron.nome === 'string' ? cron.nome.trim() : '';
  return nome && nome.length <= MAX_NOME && !CONTROLE.test(nome) ? nome : cron.id;
};
const ultimasDoLog = (grupos) => grupos.slice(-MAX_ULTIMAS).reverse().map((g) => ({ quando: g.quando, ...resultadoDaExecucao(g.linhas) }));
const agentesDoWorkspace = (raiz) => {
  try { return lerAgentes(raiz); } catch { return {}; }
};
function eventoDaTela(cron, log, agentes) {
  return {
    id: cron.id,
    pessoa: cron.pessoa,
    nome: nomeDaRotina(cron),
    quando: descreverGatilho(cron.gatilho),
    quem: descreverExecutor(cron, agentes),
    ligada: rotinaLigada(cron),
    ultimas: ultimasDoLog(log.get(cron.id) ?? []),
  };
}

export function estadoRotinas(raiz, { agora = Date.now() } = {}) {
  const todos = lerLista(raiz).filter(valida);
  const crons = todos.filter((c) => !ehDeEvento(c));
  const deEvento = moduloLigado('rotinasEvento', raiz) ? todos.filter(ehDeEvento) : [];
  const registro = lerPessoas(raiz);
  const log = gruposDoLog(raiz);
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date(agora));

  const rotinas = crons.map((cron) => {
    let horario = null;
    try { horario = validarHorario(cron.horario); } catch { /* horário inválido: a rotina aparece, sem horários */ }
    const ligada = rotinaLigada(cron);
    const deUmaVez = eDeUmaVez(cron);
    const execucoes = horario ? execucoesDoDia(horario, agora) : [];
    const grupos = log.get(cron.id) ?? [];
    return {
      id: cron.id,
      pessoa: cron.pessoa,
      agente: typeof cron.agente === 'string' ? cron.agente : null,
      nome: nomeDaRotina(cron),
      horario,
      quando: descreverHorario(cron.horario),
      // A tela decide a dica pelo campo, não comparando a frase.
      ...(descreverHorario(cron.horario) === HORARIO_PERSONALIZADO && { personalizado: true }),
      ligada,
      deUmaVez,
      canal: canalDaRotina(cron, registro),
      proxima: ligada && horario ? proximaExecucao(horario, agora) : null,
      vezesHoje: execucoes.length,
      hoje: execucoes.length > MAX_HOJE ? null : linhaDoDia(execucoes, grupos, ligada, agora),
      ultimas: ultimasDoLog(grupos),
      editavel: deUmaVez ? null : editavelDe(horario),
    };
  });

  const agentes = deEvento.length ? agentesDoWorkspace(raiz) : {};
  const eventos = deEvento.map((cron) => eventoDaTela(cron, log, agentes));
  const comRotina = new Set([...rotinas, ...eventos].map((r) => r.pessoa));
  const pessoas = Object.keys(registro).filter((id) => SLUG.test(id) && objeto(registro[id]) && comRotina.has(id)).map((id) => ({ id, nome: nomeDe(id) }));
  return { agora: new Date(agora).toISOString(), dia, fuso: FUSO, pessoas, rotinas, eventos };
}

// Ligar ou mudar o horário de uma rotina. A ordem das checagens: rotina, valor, lembrete de uma vez.
export function acaoRotina(raiz, acao, dados, { agora = Date.now() } = {}) {
  const lista = lerLista(raiz).filter(valida);
  const id = dados?.id;
  if (typeof id !== 'string' || !lista.some((c) => c.id === id)) throw erro(404, 'Rotina não encontrada.');
  if (acao === 'ligar') {
    if (typeof dados.ligada !== 'boolean') throw erro(400, 'Pedido inválido.');
    gravarRotina(() => ligarRotina(raiz, id, dados.ligada));
  } else if (acao === 'horario') {
    const cron = lista.find((c) => c.id === id);
    if (ehDeEvento(cron)) throw erro(409, 'Rotina por evento não tem horário.');
    const horario = horarioCron(dados.hora, dados.dias);
    if (horario === null) throw erro(400, 'Horário inválido.');
    // Horário fora dos formatos do formulário só muda pela conversa; um horário quebrado pode ser consertado aqui.
    let atual = null;
    try { atual = validarHorario(cron.horario); } catch { /* horário inválido: a ficha conserta */ }
    if (!eDeUmaVez(cron) && atual !== null && editavelDe(atual) === null) throw erro(409, 'Este horário só muda pela conversa.');
    gravarRotina(() => mudarHorarioDaRotina(raiz, id, horario));
  } else {
    throw erro(404, 'Página não encontrada.');
  }
  if (ehDeEvento(lista.find((c) => c.id === id))) {
    const atual = lerLista(raiz).find((c) => c.id === id);
    return { rotina: eventoDaTela(atual, gruposDoLog(raiz), agentesDoWorkspace(raiz)), mexidos: [relativo.crons] };
  }
  return { rotina: estadoRotinas(raiz, { agora }).rotinas.find((r) => r.id === id), mexidos: [relativo.crons] };
}
