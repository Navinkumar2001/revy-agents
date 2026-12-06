// As contas da tela de rotinas (peça 11): hora de São Paulo, janela de horas, posição, ordem, resumo e texto.
// Sem DOM: roda no navegador e no teste. São Paulo é -3 h fixo, como `execucoesDoDia` no servidor.
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const SEMANA_CURTA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const pad = (n) => String(n).padStart(2, '0');
const sp = (iso) => new Date(Date.parse(iso) - 3 * 3600e3);

export const horaSP = (iso) => { const d = sp(iso); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
export const minutoSP = (iso) => { const d = sp(iso); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const diaSP = (iso) => sp(iso).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

// Do primeiro horário de hoje menos 1 h ao último mais 1 h, nunca menos que 07:00–20:00; o agora sempre cabe.
export function janelaDeHoras(agora, rotinas) {
  const mins = [minutoSP(agora)];
  for (const r of rotinas) for (const x of r.hoje ?? []) mins.push(minutoSP(x.quando));
  return {
    inicio: Math.max(0, Math.min(7, Math.floor(Math.min(...mins) / 60) - 1)),
    fim: Math.min(24, Math.max(20, Math.ceil((Math.max(...mins) + 1) / 60) + 1)),
  };
}

// Fração (0 a 1) do instante dentro do intervalo mostrado.
export const posicao = (iso, inicio, fim) => Math.min(1, Math.max(0, (minutoSP(iso) - inicio * 60) / ((fim - inicio) * 60)));

// A faixa (muitas vezes no dia, `hoje: null`) primeiro, depois pela primeira execução de hoje: a escada que o agora corta.
const primeira = (r) => (r.hoje === null ? -1 : minutoSP(r.hoje[0].quando));
export const ordemDasRaias = (rotinas) => rotinas.filter((r) => r.hoje === null || r.hoje.length).sort((a, b) => primeira(a) - primeira(b));
export const naoRodaHoje = (rotinas) => rotinas.filter((r) => r.hoje && !r.hoje.length);
// A lista: a mesma ordem das raias; depois quem não roda hoje, pela próxima execução, e sem próxima por último.
export function ordemDaLista(rotinas) {
  const proxima = (r) => (r.proxima ? Date.parse(r.proxima) : Infinity);
  return [...ordemDasRaias(rotinas), ...naoRodaHoje(rotinas).sort((a, b) => proxima(a) - proxima(b))];
}

export function resumoDoDia(rotinas) {
  const conta = {};
  for (const r of rotinas) for (const x of r.hoje ?? []) conta[x.estado] = (conta[x.estado] ?? 0) + 1;
  return conta;
}

export function diaEmPalavras(dia) {
  const d = new Date(`${dia}T12:00:00Z`), w = d.getUTCDay(), nome = SEMANA[w] + (w > 0 && w < 6 ? '-feira' : '');
  return `${nome[0].toUpperCase()}${nome.slice(1)}, ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}
export function proximaEmPalavras(iso, dia) {
  const n = diasEntre(dia, diaSP(iso)), d = sp(iso);
  const quando = n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n < 7 ? SEMANA[d.getUTCDay()] : `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
  return `${quando}, às ${horaSP(iso)}`;
}
export function passadoCurto(iso, dia) {
  const n = diasEntre(diaSP(iso), dia), d = sp(iso);
  if (n === 0) return `hoje ${horaSP(iso)}`;
  if (n === 1) return `ontem ${horaSP(iso)}`;
  return `${SEMANA_CURTA[d.getUTCDay()]} ${d.getUTCDate()} ${MESES_CURTOS[d.getUTCMonth()]}, ${horaSP(iso)}`;
}

// Dois retângulos (esquerda/direita, em px) que se tocam ou ficam a menos de `folga` um do outro.
export const colide = (a, b, folga = 0) => a.left < b.right + folga && b.left < a.right + folga;
