// A tarefa do Desenvolvedor em palavras e números de tela, para o quadro por agente (quadro-agentes.mjs) e o popup (tarefa-popup.mjs).
// Funções puras: recebem o que /api/esteira/cards e /api/esteira/card mandam. Nada aqui monta HTML.
import { locale, tx } from './idioma.mjs';
import { NIVEIS_TELA, esperaDoCard, opcoesDaPergunta } from './esteira-conversa.mjs';
import { COLUNAS_DO_TIME, TIME } from './time-do-dev.mjs';

export const FECHADAS = Object.freeze(['feito', 'cancelado']);
const COM_VOCE = ['spec-para-aprovar', 'travou', 'pr-pronta', 'conferir'];
export const nomeDoPapel = (id) => (id === 'seguranca' ? tx('Segurança') : TIME[id]?.nome ?? '');
// Fila e Pronto são faixas que abrem no clique; as outras ficam sempre abertas.
export const COLUNAS = Object.freeze([
  { id: 'fila', nome: tx('Fila'), dobra: true }, ...COLUNAS_DO_TIME.map((id) => ({ id, nome: nomeDoPapel(id), papel: id })),
  { id: 'voce', nome: tx('Com você') }, { id: 'pronto', nome: tx('Pronto'), dobra: true },
]);
const doTime = (lista) => (Array.isArray(lista) ? lista : []).map((p) => p?.id).filter((id) => Object.hasOwn(TIME, id ?? ''));

// Cada tarefa cai em uma coluna só. Quem espera o dono está com ele, seja qual for a etapa; estado que esta tela não conhece fica na fila.
export function colunaDaTarefa(c) {
  if (FECHADAS.includes(c.estado)) return 'pronto';
  if (c.esperandoVoce === true || c.acao || COM_VOCE.includes(c.estado)) return 'voce';
  if (!['grill', 'produto', 'fazendo'].includes(c.estado)) return 'fila';
  return TIME[doTime(c.papeis)[0]]?.coluna ?? 'dev';
}
// Os papéis que a tela mostra na tarefa: quem está com ela ou, com o dono, quem a entregou. Na fila e pronta, ninguém.
export function papeisDaTarefa(c) {
  if (['fila', 'pronto'].includes(colunaDaTarefa(c))) return [];
  const agora = doTime(c.papeis);
  return agora.length ? agora : doTime([{ id: c.entregou === 'review' ? 'reviewer' : c.entregou }]);
}
const listaEm = (nomes) => (nomes.length > 1 ? tx`${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0] ?? '');
export const nomesDosPapeis = (papeis) => listaEm(papeis.map(nomeDoPapel));

// "15 a 30 min", "1h30 a 3h". Sem faixa do servidor, ''.
const horas = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`);
export function faixaDeTempo(t) {
  if (t?.tipo !== 'faixa' || !(t.min > 0) || !(t.max >= t.min)) return '';
  return t.max <= 90 ? tx`${t.min} a ${t.max} min` : tx`${horas(t.min)} a ${horas(t.max)}`;
}
const TAMANHOS = { curta: tx('tarefa curta'), media: tx('tarefa média'), longa: tx('tarefa longa') };
export const tamanhoDaTarefa = (t) => (t?.tipo === 'tamanho' ? TAMANHOS[t.tamanho] ?? '' : '');

export function desdeQuando(valor, agora = Date.now()) {
  const t = typeof valor === 'number' ? valor : Date.parse(valor);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((agora - t) / 60000));
  return m < 1 ? tx('agora') : m < 60 ? tx`há ${m} min` : m < 1440 ? tx`há ${Math.round(m / 60)} h` : tx`há ${Math.round(m / 1440)} d`;
}

// O que acontece com a tarefa agora, numa frase. Na fila por causa do limite, a hora em que volta; travada, o motivo inteiro.
export function fraseDaTarefa(c, agora = new Date()) {
  if (c.estado === 'cancelado') return tx('Cancelada');
  if (c.estado === 'travou' && !c.parado && c.motivo && !c.acao?.pergunta) return c.motivo;
  const espera = c.estado === 'na-fila' ? esperaDoCard(c, agora) : null;
  if (espera?.tipo === 'volta') return espera.texto;
  return c.progresso?.frase ?? '';
}

// A pergunta que cabe em botões: uma só, de uma escolha, com até três respostas curtas que se explicam sozinhas.
export function perguntaCurta(acao) {
  const perguntas = acao?.tipo === 'responder' ? acao.pergunta?.perguntas ?? [] : [];
  if (perguntas.length !== 1 || perguntas[0].multiSelect === true || typeof perguntas[0].question !== 'string') return null;
  const opcoes = opcoesDaPergunta(perguntas[0]);
  return opcoes.length && opcoes.length <= 3 && opcoes.every((o) => o.rotulo.length <= 24 && !o.descricao) ? { pergunta: perguntas[0].question, opcoes } : null;
}

// Para onde a tarefa vai na fila: o `lugar` que /api/esteira/ordem entende, ou null quando ela já está lá. `fila`: os números, em ordem.
export function lugarNaFila(fila, numero, para) {
  const i = fila.indexOf(numero);
  if (i < 0) return null;
  if (para === 'primeira') return i > 0 ? 'primeira' : null;
  if (para === 'sobe') return i > 0 ? { antesDe: fila[i - 1] } : null;
  if (para === 'desce') return i === fila.length - 1 ? null : i + 2 < fila.length ? { antesDe: fila[i + 2] } : 'ultima';
  // Solta em cima de outra: entra antes dela; no fim da lista (null), por último.
  if (para === null) return i === fila.length - 1 ? null : 'ultima';
  return para === numero || para === fila[i + 1] || !fila.includes(para) ? null : { antesDe: para };
}

// ---- O popup ----
const NOME_DA_ETAPA = { grill: tx('Entender'), produto: tx('Plano'), design: tx('Tela'), dev: tx('Código'), review: tx('Revisão'), seguranca: tx('Segurança'), qa: tx('Testes'), pr: 'PR' };
const PAPEL_DA_ETAPA = { grill: 'pm', produto: 'pm', design: 'designer', dev: 'dev', review: 'reviewer', seguranca: 'seguranca', qa: 'qa' };
// As etapas da tarefa: [{ id, nome, papel, estado, ms }]. A aprovação não é uma etapa de ninguém da equipe: a última antes dela fica "com você".
export function trilhaDaTarefa(etapas) {
  const lista = (Array.isArray(etapas) ? etapas : []).filter((e) => ['feita', 'agora', 'falta'].includes(e?.estado));
  const i = lista.findIndex((e) => e.etapa === 'aprovacao' && e.estado === 'agora');
  return lista.map((e, k) => (i > 0 && k === i - 1 ? { ...e, estado: 'agora' } : e)).filter((e) => Object.hasOwn(NOME_DA_ETAPA, e.etapa))
    .map((e) => ({ id: e.etapa, nome: NOME_DA_ETAPA[e.etapa], papel: PAPEL_DA_ETAPA[e.etapa] ?? null, estado: e.estado, ms: Number.isFinite(e.ms) ? e.ms : null }));
}
export function agoraNaTrilha(c) {
  const coluna = colunaDaTarefa(c);
  if (c.estado === 'travou') return c.parado ? tx('pausada') : tx('parada');
  return coluna === 'voce' ? tx('com você') : coluna === 'fila' ? tx('na fila') : c.progresso?.corrigindo ? tx('corrigindo') : tx('agora');
}
export const nomeDoModo = (nivel) => NIVEIS_TELA.find((n) => n.valor === nivel)?.rotulo ?? '';

// Todos os tokens da tarefa, curtos: "1,9 mi", "820 mil". null sem medida.
export function tokensDaTarefa(g) {
  const campos = [g?.entrada, g?.cacheLido, g?.cacheEscrito, g?.saida];
  if (!campos.every((n) => Number.isFinite(n) && n >= 0)) return null;
  const n = campos.reduce((a, b) => a + b, 0);
  if (n < 1000) return String(Math.round(n));
  return n < 999_500 ? tx`${Math.round(n / 1000)} mil` : tx`${(Math.round(n / 100_000) / 10).toLocaleString(locale)} mi`;
}
// O número e o endereço da PR, só do GitHub; outro endereço não vira link.
export function prDaTarefa(pr) {
  try { const u = new URL(pr), m = /^\/[^/]+\/[^/]+\/pull\/(\d+)\/?$/.exec(u.pathname); return u.protocol === 'https:' && u.hostname === 'github.com' && m ? { numero: Number(m[1]), url: u.href } : null; } catch { return null; }
}
// As decisões do Grill como lista, sem o bloco do sistema: [] quando o arquivo não é uma lista (a tela mostra o texto).
export function decisoesEmLista(texto) {
  const limpo = String(texto ?? '').replace(/<!--[\s\S]*?-->/g, '');
  return [...limpo.matchAll(/^[ \t]*(?:[-*]|\d+[.)])[ \t]+(.+)$/gm)].map((m) => m[1].replace(/\*\*|`/g, '').trim()).filter(Boolean);
}
