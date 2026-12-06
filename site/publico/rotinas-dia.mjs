// As contas da tela de rotinas (a semana): hora de São Paulo, dias, partes do dia, leitura do horário cron e o estado de cada cartão.
// Sem DOM: roda no navegador e no teste. São Paulo é -3 h fixo, como `execucoesDoDia` no servidor.
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const SEMANA_CURTA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0];
const pad = (n) => String(n).padStart(2, '0');
const sp = (iso) => new Date(Date.parse(iso) - 3 * 3600e3);
const meioDia = (dia) => new Date(`${dia}T12:00:00Z`);

export { SEMANA, SEMANA_CURTA, MESES, MESES_CURTOS };
export const horaSP = (iso) => { const d = sp(iso); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
export const minutoSP = (iso) => { const d = sp(iso); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const diaSP = (iso) => sp(iso).toISOString().slice(0, 10);
export const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const somarDias = (dia, n) => new Date(meioDia(dia).getTime() + n * 864e5).toISOString().slice(0, 10);
export const diaDaSemana = (dia) => meioDia(dia).getUTCDay();

export function diaEmPalavras(dia) {
  const d = meioDia(dia), w = d.getUTCDay(), nome = SEMANA[w] + (w > 0 && w < 6 ? '-feira' : '');
  return `${nome[0].toUpperCase()}${nome.slice(1)}, ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}
// "Hoje", "Amanhã", "Ontem" ou o dia da semana.
export function nomeDoDia(hoje, dia) {
  const k = diasEntre(hoje, dia);
  if (k === 0) return 'Hoje';
  if (k === 1) return 'Amanhã';
  if (k === -1) return 'Ontem';
  const s = SEMANA[diaDaSemana(dia)];
  return s[0].toUpperCase() + s.slice(1);
}
export const dataCurta = (dia) => { const d = meioDia(dia); return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
// "7 a 11 de dezembro"; na virada do mês, "29 de novembro a 3 de dezembro".
export function faixaDeDias([primeiro, ultimo]) {
  const a = meioDia(primeiro), z = meioDia(ultimo);
  return a.getUTCMonth() === z.getUTCMonth() ? `${a.getUTCDate()} a ${z.getUTCDate()} de ${MESES[z.getUTCMonth()]}` : `${dataCurta(primeiro)} a ${dataCurta(ultimo)}`;
}

const PARTES = [[0, 'Madrugada'], [6 * 60, 'Manhã'], [12 * 60, 'Tarde'], [18 * 60, 'Noite']];
export const parteDoDia = (min) => PARTES.filter(([m]) => min >= m).at(-1)[1];

export function proximaEmPalavras(iso, hoje) {
  const n = diasEntre(hoje, diaSP(iso)), d = sp(iso);
  const quando = n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n < 7 ? SEMANA[d.getUTCDay()] : `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
  return `${quando}, às ${horaSP(iso)}`;
}
export function passadoCurto(iso, hoje) {
  const n = diasEntre(diaSP(iso), hoje), d = sp(iso);
  if (n === 0) return `hoje ${horaSP(iso)}`;
  if (n === 1) return `ontem ${horaSP(iso)}`;
  return `${SEMANA_CURTA[d.getUTCDay()]} ${d.getUTCDate()} ${MESES_CURTOS[d.getUTCMonth()]}, ${horaSP(iso)}`;
}
// "hoje às 09:00", "ontem às 18:00", "sexta às 17:00" (até 6 dias), "em 20 nov".
export function quandoFoi(iso, hoje) {
  const n = diasEntre(diaSP(iso), hoje), d = sp(iso);
  if (n === 0) return `hoje às ${horaSP(iso)}`;
  if (n === 1) return `ontem às ${horaSP(iso)}`;
  if (n < 7) return `${SEMANA[d.getUTCDay()]} às ${horaSP(iso)}`;
  return `em ${d.getUTCDate()} ${MESES_CURTOS[d.getUTCMonth()]}`;
}

// ---- o horário cron, lido no navegador: horas do dia, dias da semana, intervalo, data do lembrete ----
function campo(texto, min, max) {
  const s = new Set();
  for (const parte of texto.split(',')) {
    const [faixa, p] = parte.split('/'), passo = p ? Number(p) : 1;
    let a, b;
    if (faixa === '*') { a = min; b = max; } else if (faixa.includes('-')) [a, b] = faixa.split('-').map(Number);
    else { a = Number(faixa); b = p ? max : a; }
    if (!(passo > 0)) continue;
    for (let i = a; i <= b; i += passo) s.add(i === 7 && max === 6 ? 0 : i);
  }
  return [...s].sort((x, y) => x - y);
}
// Mais de 12 horários no dia (o mesmo corte do servidor, que manda `hoje: null`) vira uma faixa, não 48 cartões.
export function lerHorario(r) {
  const c = String(r.horario ?? '').trim().split(/\s+/);
  const vazio = { horas: [], dias: new Set(), intervalo: null, data: null, diasDoMes: null, meses: null };
  if (c.length !== 5) return vazio;
  const [mi, ho, dm, me, ds] = c, minutos = campo(mi, 0, 59), horas = campo(ho, 0, 23);
  const h = { ...vazio, dias: new Set(campo(ds, 0, 6)) };
  if (me !== '*') h.meses = campo(me, 1, 12);
  if (r.deUmaVez && /^\d+$/.test(dm) && /^\d+$/.test(me)) h.data = { dia: Number(dm), mes: Number(me) };
  else if (dm !== '*') h.diasDoMes = campo(dm, 1, 31);
  if (minutos.length * horas.length > 12) {
    h.intervalo = mi.startsWith('*/') && ho === '*' ? `A cada ${mi.slice(2)} min` : minutos.length === 1 && ho === '*' ? 'A cada hora' : minutos.length === 1 && ho.startsWith('*/') ? `A cada ${ho.slice(2)} h` : 'Várias vezes ao dia';
  } else {
    for (const hh of horas) for (const mm of minutos) h.horas.push({ texto: `${pad(hh)}:${pad(mm)}`, min: hh * 60 + mm });
  }
  return h;
}
export function rodaNoDia(r, dia, h = lerHorario(r)) {
  const d = meioDia(dia);
  if (h.data) return d.getUTCDate() === h.data.dia && d.getUTCMonth() + 1 === h.data.mes;
  if (h.meses && !h.meses.includes(d.getUTCMonth() + 1)) return false;
  if (h.diasDoMes) return h.diasDoMes.includes(d.getUTCDate());
  return h.dias.has(d.getUTCDay());
}
// "Todo dia", "Seg a sex", "Sáb e dom", "Toda sexta", "Seg, qua e sex"; lembrete: "Só hoje" / "Só em 12 dez".
export function diasEmTexto(r, hoje, h = lerHorario(r)) {
  if (r.deUmaVez && h.data) {
    const d = meioDia(hoje);
    if (d.getUTCDate() === h.data.dia && d.getUTCMonth() + 1 === h.data.mes) return 'Só hoje';
    return `Só em ${h.data.dia} ${MESES_CURTOS[h.data.mes - 1]}`;
  }
  if (h.diasDoMes) return String(r.quando ?? '').split(', ')[0] || 'Todo mês';
  const ds = ORDEM_SEMANA.filter((d) => h.dias.has(d));
  if (ds.length === 7) return 'Todo dia';
  if (ds.join() === '1,2,3,4,5') return 'Seg a sex';
  if (ds.join() === '6,0') return 'Sáb e dom';
  if (ds.length === 1) return `${ds[0] === 0 || ds[0] === 6 ? 'Todo' : 'Toda'} ${SEMANA[ds[0]]}`;
  const nomes = ds.map((d) => SEMANA_CURTA[d]);
  const t = `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;
  return t[0].toUpperCase() + t.slice(1);
}

// O estado de uma execução (dia + minuto). Hoje vem de `hoje`; dia que passou, de `ultimas` (até 5); sem linha, 'passou' (sem frase).
export function estadoEm(r, dia, min, { hoje, agoraMin }) {
  if (!r.ligada) return 'desligada';
  const n = diasEntre(hoje, dia);
  if (n > 0) return 'futuro';
  if (n === 0) {
    const h = (r.hoje ?? []).find((x) => minutoSP(x.quando) === min);
    return h ? h.estado : (min > agoraMin ? 'previsto' : 'passou');
  }
  const u = r.ultimas.find((x) => diaSP(x.quando) === dia && Math.abs(minutoSP(x.quando) - min) < 60);
  return u ? u.resultado : 'passou';
}
export const PALAVRA = { entregue: 'Entregue', nada: 'Nada a avisar', falha: 'Falhou', 'sem entrega': 'Não entregou', 'sem registro': 'Não ficou registrado' };
// A frase sob o nome: só quando há o que dizer.
export function fraseDoCartao(r, estado) {
  const resultado = PALAVRA[estado] ?? '';
  if (!r.ligada) return 'Desligada';
  if (r.deUmaVez) return resultado ? `Lembrete, ${resultado.toLowerCase()}` : 'Lembrete';
  return resultado;
}
// As execuções de um dia, em ordem de hora e depois de nome. A faixa de intervalo não entra: ela tem lugar próprio.
export function vezesDoDia(rotinas, dia, ctx) {
  const vezes = [];
  for (const r of rotinas) {
    const h = lerHorario(r);
    if (h.intervalo || !rodaNoDia(r, dia, h)) continue;
    for (const x of h.horas) vezes.push({ r, x, estado: estadoEm(r, dia, x.min, ctx) });
  }
  return vezes.sort((p, q) => p.x.min - q.x.min || p.r.nome.localeCompare(q.r.nome, 'pt-BR'));
}
