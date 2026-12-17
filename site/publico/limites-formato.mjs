// Texto e estado do cartão de limite (limites-cartao.mjs), sem DOM: o teste confere o que a tela escreve.

export const NOME_DA_JANELA = { sessao: 'Sessão de 5h', semana: 'Semana', mes: 'Mês' };

// Quanto falta até `alvo`: "4h 51m", "5d 14h", "12m", "menos de 1m". Duas unidades no máximo, a maior primeiro.
export function tempoAte(alvo, agora = Date.now()) {
  if (!Number.isFinite(alvo)) return '';
  const min = Math.floor((alvo - agora) / 60_000);
  if (min < 1) return 'menos de 1m';
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

// Porcentagem que resta, inteira entre 0 e 100. Uso de 0,034 resta 97%; uso cheio, 0%.
export function restante(uso) {
  if (!Number.isFinite(uso)) return null;
  return Math.max(0, Math.min(100, Math.round((1 - uso) * 100)));
}

// A mesma régua do medidor de Consumo: verde; âmbar com 20% ou menos sobrando; rosa quando acabou.
export function estadoDoRestante(pct) {
  if (pct == null) return 'sem';
  if (pct <= 0) return 'cheio';
  return pct <= 20 ? 'atencao' : 'ok';
}

// Uma linha do cartão: { nome, pct, estado, renova, rotulo } (rotulo é o nome acessível da linha inteira).
export function linhaDaJanela(janela, agora = Date.now()) {
  const nome = NOME_DA_JANELA[janela?.id] ?? 'Janela';
  const pct = restante(janela?.uso);
  const falta = tempoAte(janela?.renovaEm, agora);
  const renova = janela?.renovaEm == null ? 'Renovada' : falta === 'menos de 1m' ? 'Renova em menos de 1m' : `Renova em ${falta}`;
  return { nome, pct, estado: estadoDoRestante(pct), renova, rotulo: `${nome}: ${pct}% livre. ${renova}.` };
}

// A janela mais apertada de uma conta (a que tem menos sobrando): é ela que o anel do trilho desenha.
export function maisApertada(janelas) {
  let pior = null;
  for (const j of Array.isArray(janelas) ? janelas : []) {
    const pct = restante(j?.uso);
    if (pct != null && (pior == null || pct < pior.pct)) pior = { ...j, pct };
  }
  return pior;
}

// "Lido agora", "Lido há 3 min", "Lido há 2 h". Até 1 min conta como agora.
export function lidoHa(lidoEm, agora = Date.now()) {
  if (!Number.isFinite(lidoEm)) return '';
  const min = Math.floor((agora - lidoEm) / 60_000);
  if (min < 1) return 'Lido agora';
  if (min < 60) return `Lido há ${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `Lido há ${h} h` : `Lido há ${Math.floor(h / 24)} dias`;
}
