// Trace de todo turno (pedido de 19 dez 2026): a resposta gravada sem passos (rotina que virou conversa, etapa da esteira,
// Prospecção rodando sozinha) e o turno que ainda roda também abrem o Trace. A fonte é a mesma do cartão ao vivo: os eventos
// que o motor grava por conversa (ops/agente/passos.mjs), lidos de volta por /api/agente/turnos. Aqui, sem `document`.
import { tx } from './idioma.mjs';
import { juntar, novoPassos, passoParaGravar } from './passos.mjs';
import { traceParaGravar } from './trace.mjs';
import { rotuloDaEtapa } from './esteira-conversa.mjs';

const ehTool = (p) => p && !p.texto && !p.divisor && !p.comentario && !p.reinicio && typeof p.rotulo === 'string';
// Só para a tela: o passo que falhou leva o fim da saída, que é o que explica a falha no Trace.
function doEstado(estado, duracao, extra = {}) {
  const passos = estado.passos.filter((p) => p.texto || p.reinicio || ehTool(p)).map((p) => (p.texto ? { texto: p.texto, ok: true } : p.reinicio ? { reinicio: p.reinicio, ok: true } : passoParaGravar(p, estado.t0, { erro: true })));
  const trace = traceParaGravar(estado);
  // Os pedidos de aprovação do turno: com eles o passo que esperava o "sim" não conta como erro (passos.mjs, decisaoDoPasso).
  const aprovacoes = Array.isArray(estado.aprovacoes) ? estado.aprovacoes : [];
  return { passos, ...(trace && { trace }), ...(aprovacoes.length && { aprovacoes }), ...(Number.isFinite(duracao) && duracao >= 0 && { duracao: Math.round(duracao) }), ...extra };
}
const etapaDe = (eventos) => eventos.find((e) => e?.tipo === 'etapa' && typeof e.etapa === 'string')?.etapa;

// Turno acabado ({ desde, fim, eventos }) no formato de uma mensagem gravada (passos, trace, duracao) + a etapa, se for de card.
export function turnoGravavel({ desde, fim, eventos }) {
  const estado = juntar(novoPassos(), eventos);
  const etapa = etapaDe(eventos);
  return doEstado(estado, estado.resumo?.ms ?? fim - desde, { desde, fim, ...(etapa && { etapa }) });
}

// Turno acabado cortado pelas mensagens que o dono mandou no meio dele (o passo `lida`, como o card grava: esteira.mjs e
// claude-code.mjs, rodarEtapa). `partes`: o que ele fez antes de ler cada mensagem, { id, passos, desde, duracao, etapa }, na
// ordem; `resto`: o turno depois da última leitura, no formato do turnoGravavel. null sem leitura nenhuma. A tela põe cada parte
// logo acima da mensagem que a fechou e o resto na fala que o turno ganhou (conversa.js, completarTraces).
export function turnoCortado({ desde, fim, eventos }) {
  const estado = juntar(novoPassos(), eventos);
  const cortes = (estado.cortes ?? []).filter((c) => typeof c.id === 'string' && Number.isInteger(c.n));
  if (!cortes.length) return null;
  const etapa = etapaDe(eventos), comEtapa = etapa ? { etapa } : {};
  const partes = [];
  let de = 0;
  for (const c of cortes) {
    const trecho = estado.passos.slice(de, c.n), feitos = trecho.filter((p) => Number.isFinite(p.desde));
    const ini = feitos.length ? Math.min(...feitos.map((p) => p.desde)) : undefined;
    const ate = feitos.length ? Math.max(...feitos.map((p) => p.desde + (Number.isFinite(p.ms) ? p.ms : 0))) : undefined;
    const { passos } = doEstado({ ...estado, passos: trecho, modelos: [], resumo: null, aprovacoes: [] }, undefined);
    partes.push({ id: c.id, passos, ...(ini !== undefined && { desde: ini, duracao: Math.max(0, ate - ini) }), ...comEtapa });
    de = c.n;
  }
  const resto = doEstado({ ...estado, passos: estado.passos.slice(de) }, estado.resumo?.ms ?? fim - desde, { desde, fim, ...comEtapa });
  return { partes, resto };
}

// Turno que ainda roda: o passo aberto entra com o tempo até `agora`, e a duração vai até agora. `estado` é o do cartão ao
// vivo (passos.mjs, juntar) e não é mexido: os tempos vão em cópias.
export function mensagemAoVivo(estado, agora = Date.now()) {
  const ate = (x) => (Number.isFinite(x.ms) || !Number.isFinite(x.desde) ? x : { ...x, ms: Math.max(0, agora - x.desde) });
  const copia = { ...estado, passos: estado.passos.map((p) => (ehTool(p) && p.ok === undefined ? ate(p) : p)), modelos: (estado.modelos ?? []).map(ate) };
  const etapa = [...estado.passos].reverse().find((p) => p.divisor)?.etapa;
  // Com a espera medida (o turno mandado desta tela), a duração conta do envio, como o relógio do cartão.
  return doEstado(copia, Number.isFinite(estado.t0) ? agora - estado.t0 + (traceParaGravar(estado)?.espera ?? 0) : undefined, { aoVivo: true, ...(etapa && { etapa }) });
}

// Que turno vai com que resposta (Map índice da mensagem → índice do turno). Vale a resposta sem passos dita durante o turno
// ou até 15 min depois do fim; o par mais perto do fim ganha primeiro, e cada lado entra uma vez. Assim a última fala de uma
// etapa da esteira leva o Trace da etapa, e a resposta de uma rotina o do turno que a escreveu.
const DEPOIS_MS = 15 * 60_000;
export function casarTurnos(mensagens, turnos) {
  const pares = [];
  for (const [i, m] of (mensagens ?? []).entries()) {
    if (m?.role !== 'assistant' || (Array.isArray(m.passos) && m.passos.length) || !Number.isFinite(m.quando)) continue;
    for (const [j, t] of (turnos ?? []).entries()) {
      if (!Number.isFinite(t?.fim) || !Number.isFinite(t.desde)) continue;
      if (m.quando >= t.desde && m.quando <= t.fim + DEPOIS_MS) pares.push([Math.abs(m.quando - t.fim), i, j]);
    }
  }
  pares.sort((a, b) => a[0] - b[0]);
  const msgs = new Set(), usados = new Set(), par = new Map();
  for (const [, i, j] of pares) { if (msgs.has(i) || usados.has(j)) continue; msgs.add(i); usados.add(j); par.set(i, j); }
  return new Map([...par].sort((a, b) => a[0] - b[0]));
}

export const rotuloDoTurno = (t) => (t?.etapa ? rotuloDaEtapa(t.etapa) : tx('Resposta'));
