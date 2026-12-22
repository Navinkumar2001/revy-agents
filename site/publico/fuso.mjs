// O fuso do painel: um por instalação (config/cliente.json > fuso), que o servidor escreve no <html data-fuso>. As horas de
// rotina, conversa e aviso saem todas nele, e não no do aparelho: a rotina das 8h é das 8h da casa, mesmo em viagem.
// Sem DOM (teste e servidor), vale São Paulo. `deslocamento` serve também ao servidor (ops/comum/fuso.mjs tem a cópia dele).
export const PADRAO = 'America/Sao_Paulo';
const html = globalThis.document?.documentElement;
export const FUSO = html?.dataset?.fuso || PADRAO;
// O nome que ops/comum/fuso.mjs usa: o fila-modelo.mjs roda também no navegador, e aqui o './fuso.mjs' dele é este arquivo.
export const fuso = () => FUSO;
export const cidadeDe = (fuso) => (fuso === PADRAO ? 'São Paulo' : fuso.split('/').at(-1).replace(/_/g, ' '));
export const CIDADE = cidadeDe(FUSO);

const guardados = new Map();
// Quantos ms o relógio de `fuso` está à frente do UTC neste instante (São Paulo: -3 h). Muda no horário de verão.
export function deslocamento(ms, fuso = FUSO) {
  let f = guardados.get(fuso);
  if (!f) guardados.set(fuso, f = new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60000) * 60000;
}

// Todos os fusos do navegador, com o de agora sempre na lista (o nome antigo de um fuso pode não vir nela).
export const listaDeFusos = (atual = FUSO) => [...new Set([...(Intl.supportedValuesOf?.('timeZone') ?? []), 'UTC', atual])].sort();
export const fusoDoAparelho = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Instalação nova ainda sem fuso: na primeira página que o dono abre, fica o do aparelho dele. Falhou: a próxima página tenta.
export async function escolherSozinho(csrf) {
  if (html?.dataset?.fusoVazio === undefined) return;
  delete html.dataset.fusoVazio;
  try { await fetch('/api/perfil/fuso', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await csrf() }, body: JSON.stringify({ fuso: fusoDoAparelho(), soSeVazio: true }) }); } catch { /* a próxima página tenta */ }
}
