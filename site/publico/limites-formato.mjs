// Texto e estado do cartão de limite (limites-cartao.mjs), sem DOM: o teste confere o que a tela escreve.

import { tx } from './idioma.mjs';
export const NOME_DA_JANELA = { sessao: tx('Sessão de 5h'), semana: tx('Semana'), mes: tx('Mês') };

// Quanto falta até `alvo`: "4h 51m", "5d 14h", "12m", "menos de 1m". Duas unidades no máximo, a maior primeiro.
export function tempoAte(alvo, agora = Date.now()) {
  if (!Number.isFinite(alvo)) return '';
  const min = Math.floor((alvo - agora) / 60_000);
  if (min < 1) return tx('menos de 1m');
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

// Porcentagem já gasta, inteira entre 0 e 100: é o que toda tela mostra ("semana: 45% usado").
export function usado(uso) {
  if (!Number.isFinite(uso)) return null;
  return Math.max(0, Math.min(100, Math.round(uso * 100)));
}
export const textoUsado = (rotulo, uso) => (Number.isFinite(uso) ? tx`${rotulo}: ${usado(uso)}% usado` : null);

// A mesma régua do medidor de Consumo: verde; âmbar com 20% ou menos sobrando; rosa quando acabou.
export function estadoDoRestante(pct) {
  if (pct == null) return 'sem';
  if (pct <= 0) return 'cheio';
  return pct <= 20 ? 'atencao' : 'ok';
}

// Uma linha do cartão: { nome, pct, estado, renova, rotulo } (rotulo é o nome acessível da linha inteira).
// Janela vencida (a renovação passou depois da última leitura) ou sem medida não ganha número: pede leitura nova.
export function linhaDaJanela(janela, agora = Date.now()) {
  const nome = NOME_DA_JANELA[janela?.id] ?? tx('Janela');
  const pct = janela?.vencida ? null : restante(janela?.uso), gasto = pct == null ? null : usado(janela?.uso);
  if (pct == null) {
    const renova = janela?.vencida ? tx('Renovou depois da última leitura') : tx('Sem leitura');
    return { nome, pct: null, estado: 'sem', renova, rotulo: `${nome}: ${renova}.` };
  }
  const falta = tempoAte(janela?.renovaEm, agora);
  const renova = janela?.renovaEm == null ? '' : falta === 'menos de 1m' ? tx('Renova em menos de 1m') : tx`Renova em ${falta}`;
  return { nome, pct, usado: gasto, estado: estadoDoRestante(pct), renova, rotulo: tx`${nome}: ${gasto}% usado.${renova ? ` ${renova}.` : ''}` };
}

// O nome que a tela mostra do provedor: o Claude é o que a pessoa conhece; o plano de outros modelos ("OpenCode Go")
// só aparece com os detalhes técnicos ligados.
export const nomeDoProvedor = (p, tecnico) => (p?.id === 'claude' || tecnico ? p?.nome : tx('Outros modelos'));

// Leitura velha: mais de 30 min, nenhuma leitura, ou alguma janela que renovou depois dela. O cartão relê sozinho ao abrir.
export const VELHA_MS = 30 * 60_000;
export function precisaLer(conta, agora = Date.now()) {
  if (!Number.isFinite(conta?.lidoEm) || agora - conta.lidoEm > VELHA_MS) return true;
  const janelas = Array.isArray(conta?.janelas) ? conta.janelas : [];
  return !janelas.length || janelas.some((j) => j?.vencida || (Number.isFinite(j?.renovaEm) && j.renovaEm <= agora));
}

// A janela mais apertada de uma conta (a que tem menos sobrando): é ela que o anel do trilho desenha.
export function maisApertada(janelas) {
  let pior = null;
  for (const j of Array.isArray(janelas) ? janelas : []) {
    const pct = j?.vencida ? null : restante(j?.uso);
    if (pct != null && (pior == null || pct < pior.pct)) pior = { ...j, pct };
  }
  return pior;
}

// "Lido agora", "Lido há 3 min", "Lido há 2 h". Até 1 min conta como agora.
export function lidoHa(lidoEm, agora = Date.now()) {
  if (!Number.isFinite(lidoEm)) return '';
  const min = Math.floor((agora - lidoEm) / 60_000);
  if (min < 1) return tx('Lido agora');
  if (min < 60) return tx`Lido há ${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? tx`Lido há ${h} h` : tx`Lido há ${Math.floor(h / 24)} dias`;
}
