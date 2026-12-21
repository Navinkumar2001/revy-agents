// Teto de relógio de um processo `claude` fora da esteira (o turno do chat do painel). Pedido do dono, 21 dez 2026: 30 min
// cortava trabalho longo; passou a 2 horas. Módulo sem dependência: o ajudantes-hook e as rodadas da prospecção leem daqui.
export const TEMPO_MAX_DO_TURNO_MS = 2 * 60 * 60_000;
