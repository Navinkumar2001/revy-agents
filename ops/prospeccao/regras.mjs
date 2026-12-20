// Regras puras da prospecção: relógio de SP, escada de preço, texto e telefone. Port de lib/regras.mjs,
// lib/telefone.mjs e de partes de lib/comandos.mjs e lib/estado.mjs do sistema antigo. Nada aqui lê
// disco nem relógio: `agora` vem de fora. Os números padrão (escada, tetos) moram na configuração.

export const FUSO = "America/Sao_Paulo";

// Data vinda do banco (Date ou texto) em ISO ou em ms; null e undefined viram null.
export const iso = (d) => (d == null ? null : new Date(d).toISOString());
export const ms = (d) => (d == null ? null : new Date(d).getTime());
export const HORARIO_PADRAO = { inicio: 9, fim: 18, dias: [1, 2, 3, 4, 5] };

const DIAS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** 'AAAA-MM-DD' no fuso de SP. */
export function dataLocal(agora) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(agora);
}

/** Início inclusivo, fim exclusivo. */
export function dentroDoHorario(agora, horario = HORARIO_PADRAO) {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: FUSO, weekday: "short", hour: "numeric", hour12: false,
  }).formatToParts(agora);
  const dia = DIAS[partes.find((p) => p.type === "weekday").value];
  const hora = Number(partes.find((p) => p.type === "hour").value) % 24;
  return horario.dias.includes(dia) && hora >= horario.inicio && hora < horario.fim;
}

/** Horas de horário comercial entre `desde` e `agora`, em passos de 5 min (olha no máximo 30 dias para trás). */
export function horasUteis(desde, agora, horario = HORARIO_PADRAO) {
  const PASSO = 5 * 60 * 1000;
  const fim = agora.getTime();
  let t = new Date(desde).getTime();
  if (!Number.isFinite(t)) return 0;
  t = Math.max(t, fim - 30 * 24 * 60 * 60 * 1000);
  let passos = 0;
  for (; t < fim; t += PASSO) if (dentroDoHorario(new Date(t), horario)) passos++;
  return (passos * 5) / 60;
}

/** null -> primeiro degrau; último degrau (ou fora da escada) -> null (sem desconto adiante). */
export function proximoPreco(atual, escada) {
  if (atual == null) return escada[0];
  const i = escada.indexOf(atual);
  if (i === -1 || i === escada.length - 1) return null;
  return escada[i + 1];
}

export function normalizar(texto) {
  return String(texto).toLowerCase().trim().replace(/\s+/g, " ");
}

function semPrefixo(texto) {
  let d = String(texto).replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length > 11 && d.startsWith("0")) d = d.slice(1);
  return d;
}

/** Telefone brasileiro em E.164 (+55 + DDD + número), ou null. */
export function paraE164(texto) {
  const d = semPrefixo(texto);
  if (d.length !== 10 && d.length !== 11) return null;
  if (d[0] === "0" || d[1] === "0") return null;
  return "+55" + d;
}

export function ehCelular(e164) {
  const nacional = e164.replace(/\D/g, "").slice(2);
  return nacional.length === 11 && nacional[2] === "9";
}

/** Telefone reduzido a DDD + 8 dígitos: o jid do WhatsApp no RS vem sem o 9 extra. */
export function chaveTelefone(tel) {
  if (!tel) return null;
  let d = String(tel).replace(/\D/g, "");
  if (d.startsWith("55") && d.length > 11) d = d.slice(2);
  if (d.length === 11 && d[2] === "9") d = d.slice(0, 2) + d.slice(3);
  return d.length === 10 ? d : null;
}
