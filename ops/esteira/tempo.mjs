// Quanto falta de trabalho num card: uma faixa em minutos tirada dos cards terminados parecidos, por percentis; com poucos parecidos,
// só `curta`, `media` ou `longa`. Funções puras. Conta trabalho (processos `claude` e a checagem), nunca a fila nem a espera do dono.
import { ETAPAS } from "./config.mjs";
import { ehFecho } from "./etapas.mjs";
import { nivelDo } from "./nivel.mjs";
import { CONFERENCIAS, PESOS, caminhoDoCard, emAndamento, partesDoCard, proximasEtapas, voltaAberta } from "./progresso.mjs";

const MIN = 60_000;
// Abaixo disto não há faixa. Com n cards, do menor ao maior cabe o próximo em (n - 1) / (n + 1) das vezes: 78% com 8.
export const MINIMO_DE_PARECIDOS = 8;
// Os eventos que contam a história de um card terminado.
export const TIPOS_DO_HISTORICO = Object.freeze(["etapa", "gasto", "checagem", "pergunta", "pergunta-expirou", "resposta", "aprovado", "volta", "entregas", "pr", "feito"]);
const MAX_NOS_PESOS = 100;
const DE = 0.1, ATE = 0.9;
// A checagem tem teto de tempo; um intervalo maior que isto é painel parado, não trabalho.
const TETO_DA_CHECAGEM = 45 * MIN;

const ms = (v) => { const t = v instanceof Date ? v.getTime() : Date.parse(v); return Number.isFinite(t) ? t : null; };
const daConferencia = (e) => e.tipo === "volta" && e.dados?.origem && e.dados.origem !== "checagem";

// Os intervalos em que uma pergunta esperou o dono: até a resposta, o prazo vencido ou a etapa seguinte.
function esperas(eventos, agora) {
  return eventos.flatMap((e, i) => {
    const ini = e.tipo === "pergunta" ? ms(e.quando) : null;
    if (ini === null) return [];
    const fim = eventos.slice(i + 1).find((x) => (["resposta", "pergunta-expirou"].includes(x.tipo) && x.dados?.id === e.dados?.id) || x.tipo === "etapa");
    return [[ini, fim ? ms(fim.quando) ?? ini : agora]];
  });
}
// A soma sem contar duas vezes o que se sobrepõe (duas etapas juntas), menos as esperas.
function unir(intervalos) {
  const saida = [];
  for (const [a, b] of intervalos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    if (saida.length && a <= saida.at(-1)[1]) saida.at(-1)[1] = Math.max(saida.at(-1)[1], b); else saida.push([a, b]);
  }
  return saida;
}
function liquido(intervalos, paradas) {
  const fora = unir(paradas);
  return unir(intervalos).reduce((s, [a, b]) => s + (b - a) - fora.reduce((x, [c, d]) => x + Math.max(0, Math.min(b, d) - Math.max(a, c)), 0), 0);
}
// Os pedaços de trabalho: cada processo (`gasto`: acaba no evento e durou `ms`) e a checagem que vem depois do Dev.
function pedacos(eventos) {
  const lista = [];
  let doDev = null;
  eventos.forEach((e, i) => {
    const fim = ms(e.quando), etapa = e.dados?.etapa;
    if (fim === null) return;
    if (e.tipo === "etapa") doDev = null;
    if (e.tipo === "gasto" && ETAPAS.includes(etapa) && e.dados.ms >= 0) {
      lista.push({ i, etapa, de: fim - e.dados.ms, ate: fim });
      if (etapa === "dev") doDev = fim;
    } else if (e.tipo === "checagem" && doDev !== null) {
      lista.push({ i, etapa: "dev", de: doDev, ate: Math.min(fim, doDev + TETO_DA_CHECAGEM) });
      doDev = null;
    }
  });
  return lista;
}

// O que um card terminado ensina: { ms por etapa, conserto (o Dev depois de uma conferência), consertos, vezes, partes, fim }.
// Vai até a primeira PR (ou a entrega sem PR). null se não terminou ou não tem `gasto`.
export function perfilDoCard(card, eventos) {
  const i = eventos.findIndex((e) => e.tipo === "pr" || e.tipo === "feito");
  if (i < 0) return null;
  const ate = eventos.slice(0, i), paradas = esperas(ate, ms(eventos[i].quando) ?? 0);
  const conferiu = ate.findIndex((e) => e.tipo === "etapa" && CONFERENCIAS.includes(e.dados?.etapa));
  const p = { numero: card.numero, nivel: nivelDo(card), repo: card.repo ?? null, modelo: card.modelo ?? null, ms: {}, conserto: 0, consertos: ate.filter(daConferencia).length, vezes: {}, partes: 1, fim: ms(eventos[i].quando) };
  for (const x of pedacos(ate)) {
    const durou = liquido([[x.de, x.ate]], paradas);
    if (x.etapa === "dev" && conferiu >= 0 && x.i > conferiu) { p.conserto += durou; continue; }
    p.ms[x.etapa] = (p.ms[x.etapa] ?? 0) + durou;
    p.vezes[x.etapa] = (p.vezes[x.etapa] ?? 0) + 1;
  }
  if (!Object.keys(p.ms).length) return null;
  for (const e of ate) if (e.tipo === "entregas") p.partes = Math.max(p.partes, e.dados?.total ?? 0, e.dados?.ate ?? 0);
  return p;
}

// O trabalho de um card entre dois instantes, por etapa: os pedaços que acabaram neles, sem a espera do dono. Só o que tem `gasto`.
export const TIPOS_DO_TRABALHO = Object.freeze(["etapa", "gasto", "checagem", "pergunta", "pergunta-expirou", "resposta"]);
export function trabalhoPorEtapa(eventos, { de, ate }) {
  const paradas = esperas(eventos, ate), porEtapa = {};
  for (const x of pedacos(eventos)) if (x.ate >= de && x.ate < ate) porEtapa[x.etapa] = (porEtapa[x.etapa] ?? 0) + liquido([[x.de, x.ate]], paradas);
  return porEtapa;
}

// O percentil pela posição (n + 1) * q: com poucos cards vai até o menor e o maior, em vez de prometer mais do que sabe.
function percentil(valores, q) {
  const v = [...valores].sort((a, b) => a - b), pos = Math.min(v.length, Math.max(1, (v.length + 1) * q)) - 1, i = Math.floor(pos);
  return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (pos - i);
}

// Mesmo nível sempre. Repo, modelo e tamanho do plano só apertam a lista enquanto sobram cards que cheguem.
export function parecidos(historico, { nivel, repo = null, modelo = null, partes = null }) {
  let lista = historico.filter((p) => p.nivel === nivel);
  for (const igual of [repo && ((p) => p.repo === repo), modelo && ((p) => p.modelo === modelo), partes && ((p) => Math.abs(p.partes - partes) <= 1)]) {
    const menor = igual ? lista.filter(igual) : lista;
    if (menor.length >= MINIMO_DE_PARECIDOS) lista = menor;
  }
  return lista;
}

// Os pesos da barra: a mediana de cada etapa, dos MAX_NOS_PESOS mais novos. Só vale o que terminou antes de o card nascer (`antesDe`): os
// pesos dele não mudam no meio do caminho, senão a barra andaria para trás quando outro card termina. `historico`: do velho ao novo.
export function pesosDe(historico, { nivel, antesDe = null } = {}) {
  const corte = antesDe === null ? null : ms(antesDe);
  const todos = historico.filter((p) => corte === null || p.fim < corte).slice(-MAX_NOS_PESOS), doNivel = todos.filter((p) => p.nivel === nivel);
  const base = doNivel.length >= MINIMO_DE_PARECIDOS ? doNivel : todos;
  if (base.length < MINIMO_DE_PARECIDOS) return PESOS;
  return Object.fromEntries(Object.entries(PESOS).map(([etapa, padrao]) => {
    const v = base.map((p) => p.ms[etapa]).filter((x) => x > 0);
    return [etapa, v.length >= MINIMO_DE_PARECIDOS / 2 ? percentil(v, 0.5) : padrao];
  }));
}

function tamanhoDe(card, partes) {
  const nivel = nivelDo(card), n = partes || { pequeno: 1, medio: 3, grande: 6 }[card.tamanho] || 3;
  if (nivel === "rapida") return "curta";
  if (nivel === "cuidadosa") return n <= 2 ? "media" : "longa";
  return n <= 1 ? "curta" : n <= 4 ? "media" : "longa";
}

const redondo = (minutos, como) => { const passo = minutos < 10 ? 1 : minutos < 60 ? 5 : 10; return como(minutos / passo) * passo; };
function faixa(restos) {
  const min = Math.max(1, redondo(percentil(restos, DE) / MIN, Math.floor)), max = redondo(percentil(restos, ATE) / MIN, Math.ceil);
  return { tipo: "faixa", min, max: Math.max(max, min + 1), cards: restos.length };
}

// { tipo: "faixa", min, max, cards } em minutos de trabalho; { tipo: "tamanho", tamanho } sem parecidos que cheguem; null quando não
// falta trabalho dele (pronto, travado, cancelado) ou o Grill ainda não disse o nível. `partes` e `proxima`: como em progressoDoCard.
export function tempoDoCard({ card, eventos = [], ligadas, partes = null, historico = [], proxima = proximasEtapas, agora = Date.now() }) {
  if (!["grill", "spec-para-aprovar", "na-fila", "fazendo"].includes(card.estado) || (!card.nivel && card.etapa === "grill")) return null;
  const plano = partesDoCard(eventos, partes);
  const base = parecidos(historico, { nivel: nivelDo(card), repo: card.repo, modelo: card.modelo, partes: plano.total });
  if (base.length < MINIMO_DE_PARECIDOS) return { tipo: "tamanho", tamanho: tamanhoDe(card, plano.total) };

  const grupos = caminhoDoCard(card, ligadas, proxima), abertas = emAndamento(card, eventos), doDev = grupos.findIndex((g) => g.includes("dev"));
  let aqui = grupos.findIndex((g) => g.includes(card.etapa));
  if (aqui < 0) aqui = CONFERENCIAS.includes(card.etapa) ? doDev : doDev - 1; // etapa que o Configurar desligou no meio
  // Num grupo de duas, a que já fechou não conta mais (com o card parado no limite, só falta a outra).
  const ultimo = (etapa, tipos) => eventos.findLastIndex((e) => tipos.includes(e.tipo) && e.dados?.etapa === etapa);
  const fechada = (etapa) => eventos.findLastIndex((e) => ehFecho(e, etapa)) > Math.max(ultimo(etapa, ["etapa"]), ultimo("dev", ["etapa"]));
  const doGrupo = grupos[aqui].includes(card.etapa) ? grupos[aqui].filter((e) => !fechada(e)) : [];
  const atual = abertas.length ? abertas : doGrupo.length ? doGrupo : [card.etapa];
  // Sem memória para as duas, uma roda depois da outra: a primeira diz quem vem (`depois`).
  const naVez = abertas.length ? (eventos.findLast((e) => e.tipo === "etapa")?.dados?.depois ?? []).filter((e) => !atual.includes(e)) : [];
  const depois = grupos.slice(aqui + 1), conferencias = grupos.filter((g) => CONFERENCIAS.includes(g[0]));
  const corrige = voltaAberta(card, eventos) !== null, jaVoltou = eventos.some(daConferencia);
  const falta = 1 - Math.min(1, plano.feitas / Math.max(1, plano.total ?? 1));
  const porConferir = conferencias.filter((g) => depois.includes(g) || g.includes(card.etapa)).length / Math.max(1, conferencias.length);

  // O trabalho desde o último passo fechado: é o que desconta do pedaço atual.
  const fechou = (e) => ["entregas", "subcard", "concluida", "aprovado"].includes(e.tipo) || daConferencia(e) || (CONFERENCIAS.includes(e.tipo) && !grupos[aqui].includes(e.tipo));
  const marco = eventos.findLastIndex(fechou);
  const intervalos = pedacos(eventos).filter((x) => x.i > marco).map((x) => [x.de, x.ate]);
  if (card.estado === "fazendo" || card.estado === "grill") {
    const ultimo = Math.max(eventos.findLastIndex((e) => ["etapa", "gasto", "checagem"].includes(e.tipo)), marco), desde = ultimo >= 0 ? ms(eventos[ultimo].quando) : null;
    if (desde !== null) intervalos.push([desde, agora]);
  }
  const passou = liquido(intervalos, esperas(eventos, agora));
  // Numa conferência, o tempo dela só: a outra que rodou antes não desconta desta.
  const conferindo = atual.every((e) => CONFERENCIAS.includes(e)), trabalho = pedacos(eventos);
  const passouEm = Object.fromEntries(atual.map((etapa) => {
    const comeco = eventos.findLastIndex((e) => e.tipo === "etapa" && e.dados?.etapa === etapa && e.dados.nova !== false), i = ultimo(etapa, ["etapa", "gasto"]);
    const desde = i >= 0 && card.estado === "fazendo" ? ms(eventos[i].quando) : null;
    return [etapa, liquido([...trabalho.filter((x) => x.etapa === etapa && x.i > comeco).map((x) => [x.de, x.ate]), ...(desde === null ? [] : [[desde, agora]])], esperas(eventos, agora))];
  }));

  const restos = base.map((p) => {
    const vale = (etapa) => (p.ms[etapa] ?? PESOS[etapa] ?? 0) / (jaVoltou && CONFERENCIAS.includes(etapa) ? p.vezes[etapa] ?? 1 : 1);
    const soma = (gs) => gs.reduce((s, g) => s + Math.max(...g.map(vale)), 0);
    const umConserto = p.consertos ? p.conserto / p.consertos : vale("dev") / p.partes;
    // Passou do que esse card levou: o que falta cresce com o atraso, em vez de zerar.
    const resto = (pedaco, foi) => Math.max(pedaco - foi, foi / 4);
    const agoraFalta = corrige ? resto(umConserto, passou) : conferindo ? Math.max(...atual.map((e) => resto(vale(e), passouEm[e]))) + naVez.reduce((s, e) => s + vale(e), 0)
      : resto(Math.max(...atual.map(vale)) * (card.etapa === "dev" ? falta : 1), passou);
    return agoraFalta + (corrige ? soma(conferencias) : soma(depois) + (jaVoltou ? 0 : p.conserto * porConferir));
  });
  return faixa(restos);
}

// Quanto a faixa acerta: cada card terminado é previsto só com os outros, no começo e no meio de cada etapa, e comparado com o que
// levou de verdade dali até a PR. `lista`: [{ card, eventos }]. `acerto`: a parte que caiu dentro da faixa (a promessa é 80%).
export function deixarUmDeFora(lista, { ligadas, proxima = proximasEtapas } = {}) {
  const casos = lista.map((x) => ({ ...x, perfil: perfilDoCard(x.card, x.eventos) })).filter((x) => x.perfil);
  const linhas = [];
  let semFaixa = 0;
  for (const { card, eventos, perfil } of casos) {
    const historico = casos.map((x) => x.perfil).filter((p) => p !== perfil);
    const ate = eventos.slice(0, eventos.findIndex((e) => e.tipo === "pr" || e.tipo === "feito"));
    const paradas = esperas(ate, perfil.fim), trabalho = pedacos(ate);
    ate.forEach((e, i) => {
      const etapa = e.dados?.etapa, comeco = ms(e.quando);
      if (e.tipo !== "etapa" || !ETAPAS.includes(etapa) || etapa === "grill" || comeco === null) return;
      const processo = trabalho.find((x) => x.i > i && x.etapa === etapa);
      const antes = ate.slice(0, i + 1), noDono = ["produto", "design"].includes(etapa);
      for (const agora of [comeco, ...(processo ? [(comeco + processo.ate) / 2] : [])]) {
        const t = tempoDoCard({ card: { ...card, estado: noDono ? "grill" : "fazendo", etapa, pr: null }, eventos: antes, ligadas, proxima, historico, agora, partes: noDono ? null : perfil.partes });
        if (t?.tipo !== "faixa") { semFaixa++; continue; }
        const real = liquido(trabalho.map((x) => [Math.max(x.de, agora), x.ate]), paradas) / MIN;
        linhas.push({ numero: card.numero, etapa, min: t.min, max: t.max, real: Math.round(real * 10) / 10, dentro: real >= t.min && real <= t.max });
      }
    });
  }
  const larguras = linhas.map((l) => l.max / l.min);
  return { cards: casos.length, pontos: linhas.length, semFaixa, acerto: linhas.length ? linhas.filter((l) => l.dentro).length / linhas.length : null, largura: larguras.length ? percentil(larguras, 0.5) : null, linhas };
}
