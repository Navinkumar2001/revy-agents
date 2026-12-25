// Os números, as datas e as frases da tela Monitor, sem DOM (monitor-dados.test.mjs roda isto fora do navegador). O que o
// servidor manda é número, dia e motivo fechado; a frase é montada aqui, no idioma da tela.
import { locale, tx, txDado } from './idioma.mjs';
import { FUSO } from './fuso.mjs';

export const numero = (n) => (n ?? 0).toLocaleString(locale);
export const curto = (n) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n ?? 0);
export function dinheiro(v) {
  if (!Number.isFinite(v)) return '–';
  const casas = v > 0 && v < 0.01 ? 3 : 2;
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: casas, maximumFractionDigits: casas }).format(v);
}
export const porcento = (parte, todo) => `${(todo ? Math.round(1000 * parte / todo) / 10 : 0).toLocaleString(locale)}%`;
// 5,7 s · 26 s · 3 min · 1 h 20 min. Sem medida, um traço.
export function tempo(ms) {
  if (!Number.isFinite(ms)) return '–';
  const s = ms / 1000;
  if (s > 0 && s < 0.05) return `<${(0.1).toLocaleString(locale)} s`;
  if (s < 9.95) return `${(Math.round(s * 10) / 10).toLocaleString(locale)} s`;
  if (Math.round(s) < 60) return `${Math.round(s)} s`;
  const min = Math.round(s / 60), h = Math.floor(min / 60);
  return h ? `${h} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`;
}

// ---- dias e horas ----
const pt = locale === 'pt-BR';
// O dia do servidor ("2026-12-22") já é o do fuso do painel: formatar em UTC ao meio-dia nunca o empurra para o vizinho.
const doDia = (dia, formato) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...formato }).format(new Date(`${dia}T12:00:00Z`));
export const diaCurto = (dia) => doDia(dia, pt ? { day: 'numeric', month: 'numeric' } : { day: 'numeric', month: 'short' });
export const diaLongo = (dia) => doDia(dia, pt ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', month: 'short', day: 'numeric' });
export const horaCurta = (h) => (pt ? `${h}h` : new Intl.DateTimeFormat(locale, { timeZone: 'UTC', hour: 'numeric' }).format(new Date(Date.UTC(2026, 0, 1, h))));
export const quandoFoi = (iso) => new Intl.DateTimeFormat(locale, { timeZone: FUSO, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
// O dia, no fuso do painel, de um instante: "2026-12-22".
export const diaDe = (quando) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(quando));
export const seteDias = (hoje = Date.now()) => Array.from({ length: 7 }, (_, i) => { const d = new Date(`${diaDe(hoje)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 6 + i); return d.toISOString().slice(0, 10); });
export const nomeDoPonto = (x) => (x.dia ? diaCurto(x.dia) : horaCurta(x.hora));
export const nomeInteiro = (x) => (x.dia ? diaLongo(x.dia) : horaCurta(x.hora));
// O dia de antes do primeiro registro não é um dia de zero respostas: não há registro dele.
export const antesDoRegistro = (x, inicio) => Boolean(x.dia && inicio && x.dia < diaDe(inicio));

// ---- as medidas dos quatro cartões e do gráfico ----
export const MEDIDAS = {
  n: { nome: tx('Respostas'), texto: (x) => numero(x.n), cor: 'dado' },
  tempo: { nome: tx('Tempo normal'), texto: (x) => tempo(x.tempo), cor: 'dado' },
  falhas: { nome: tx('Falharam'), texto: (x) => numero(x.falhas), cor: 'erro' },
  custo: { nome: tx('Gastos'), texto: (x) => dinheiro(x.custo), cor: 'dado' },
  tokens: { nome: tx('Tokens'), texto: (x) => curto(x.tokens), cor: 'dado' },
};
// Sem preço em nenhuma resposta (só assinatura do Claude), o quarto cartão é o de tokens.
export const medidasDe = (total) => ['n', 'tempo', 'falhas', total.custo == null ? 'tokens' : 'custo'];
export const medidaValida = (pedida, total) => { const l = medidasDe(total); return l.includes(pedida) ? pedida : pedida === 'custo' || pedida === 'tokens' ? l[3] : 'n'; };

// ---- a frase do alto ----
export function veredito({ total, serie }, { dia = null } = {}) {
  const { n, falhas } = total, tom = falhas ? 'erro' : n ? 'ok' : 'nada';
  if (!n) return { tom, texto: dia ? tx('Nenhuma resposta neste dia.') : tx('Nenhuma resposta neste período.') };
  if (!falhas) return { tom, texto: n === 1 ? tx('Tudo certo. 1 resposta, e deu certo.') : tx`Tudo certo. ${numero(n)} respostas, nenhuma falhou.` };
  const de = [numero(falhas), numero(n)];
  // Mais da metade das falhas num dia só: a frase já diz qual.
  const pior = dia ? null : serie.filter((x) => x.dia).sort((a, b) => b.falhas - a.falhas)[0];
  if (pior && falhas > 2 && pior.falhas / falhas >= 0.6 && serie.length > 1) {
    const x = numero(pior.falhas), todas = pior.falhas === falhas;
    if (pior.dia === serie.at(-1).dia) return { tom, texto: todas ? tx`${de[0]} de ${de[1]} respostas falharam, todas hoje.` : tx`${de[0]} de ${de[1]} respostas falharam, ${x} delas hoje.` };
    const d = diaLongo(pior.dia), masculino = [0, 6].includes(new Date(`${pior.dia}T12:00:00Z`).getUTCDay());
    if (todas) return { tom, texto: masculino ? tx`${de[0]} de ${de[1]} respostas falharam, todas no ${d}.` : tx`${de[0]} de ${de[1]} respostas falharam, todas na ${d}.` };
    return { tom, texto: masculino ? tx`${de[0]} de ${de[1]} respostas falharam, ${x} delas no ${d}.` : tx`${de[0]} de ${de[1]} respostas falharam, ${x} delas na ${d}.` };
  }
  return { tom, texto: falhas === 1 ? tx`${de[0]} de ${de[1]} respostas falhou.` : tx`${de[0]} de ${de[1]} respostas falharam.` };
}
// A linha de baixo de cada cartão: contra o período de antes, ou desde quando há registro. Cabe numa linha só, ao lado das
// outras três; `inteira` é a frase completa, que o mouse mostra.
export function apoioDoCartao(medida, { total, anterior, inicio, periodo, serie }, { dia = null } = {}, inteira = false) {
  if (medida === 'tempo') return !Number.isFinite(total.p90) ? '' : inteira ? tx`9 em cada 10 em até ${tempo(total.p90)}` : tx`9 em 10 até ${tempo(total.p90)}`;
  if (medida === 'falhas') return total.n ? porcento(total.falhas, total.n) : '';
  if (medida === 'custo') return tx`${curto(total.tokens)} tokens`;
  if (medida !== 'n') return '';
  if (anterior?.n) {
    // Hoje ainda não acabou, e o servidor corta o trecho de antes nesta mesma hora: a frase não promete um período inteiro.
    const d = Math.round(100 * (total.n - anterior.n) / anterior.n), v = `${d > 0 ? '+' : ''}${numero(d)}%`;
    if (dia && dia !== serie.at(-1)?.dia) return inteira ? tx`${v} contra o dia anterior` : tx`${v} contra a véspera`;
    if (periodo === 1 || dia) return inteira ? tx`${v} contra ontem até esta hora` : tx`${v} contra ontem`;
    return inteira ? tx`${v} contra o mesmo trecho antes` : tx`${v} contra antes`;
  }
  if (dia) return '';
  const primeiro = serie[0]?.dia;
  return inicio && primeiro && diaDe(inicio) > primeiro ? tx`Desde ${diaCurto(diaDe(inicio))}` : '';
}

// ---- falhas ----
const MOTIVOS = {
  limite: tx('O limite do plano acabou'), login: tx('A conta do modelo não está conectada'), modelo: tx('O modelo deu erro'),
  tempo: tx('O modelo demorou demais para responder'), conexao: tx('Uma conexão falhou'),
  teto: tx('O teto de gasto foi atingido'), outro: tx('Algo deu errado no meio da resposta'),
};
export const fraseDoMotivo = (m) => (Object.hasOwn(MOTIVOS, m ?? '') ? MOTIVOS[m] : MOTIVOS.outro);
const CANAIS = {
  painel: tx('no chat'), telegram: tx('no Telegram'), whatsapp: tx('no WhatsApp'), rotina: tx('numa rotina'),
  agente: tx('a pedido de outro agente'), fabrica: tx('numa tarefa'), sistema: tx('por conta própria'),
};
export const noCanal = (c) => (Object.hasOwn(CANAIS, c ?? '') ? CANAIS[c] : '');
// O rótulo que o servidor grava em português (ferramenta, passo, frase da falha), no idioma da tela.
export const rotulo = (s) => { const t = String(s ?? ''), d = txDado(t); return d === t ? tx(t) : d; };

// O botão que resolve. `resolver` vem pronto em Erros; na Visão geral ele sai do motivo.
export const RESOLVE_O_MOTIVO = { login: 'login', conexao: 'conexao', limite: 'limite', teto: 'limite' };
const SEGURO = /^[\w.-]{1,60}$/;
export function comoResolver(resolver, alvo = null) {
  const id = typeof alvo === 'string' && SEGURO.test(alvo) ? encodeURIComponent(alvo) : null;
  switch (resolver) {
    case 'login': return { texto: tx('Entrar'), href: id ? `/configuracoes?passo=${id}` : '/configuracoes' };
    case 'conexao': return { texto: tx('Reconectar'), href: id ? `/conexoes?app=${id}` : '/conexoes' };
    case 'limite': return { texto: tx('Ver o consumo'), href: '/monitor?aba=consumo' };
    case 'rotina': return { texto: tx('Abrir a rotina'), href: id ? `/rotinas?id=${id}` : '/rotinas' };
    default: return null;
  }
}

// O que o relógio das rotinas faz sozinho e a pessoa reconhece (o tipo que ops/operacao/timer.mjs registra). Fora daqui, vai o tipo cru.
const DO_RELOGIO = {
  backup: tx('A cópia de segurança falhou'), sync: tx('Não consegui guardar as mudanças no git'), 'sem-push': tx('Não consegui enviar as mudanças ao GitHub'),
  conflito: tx('As mudanças daqui e do GitHub não se juntam'), segredo: tx('Um arquivo com senha ficou fora do git'), crons: tx('As rotinas não rodaram'),
};
// O que falhou numa linha de Erros: o título é a coisa ou o motivo, e `detalhe` é a frase gravada, só quando ela diz mais.
const ORIGEM = { cron: tx('Rotina'), tool: tx('Ferramenta'), timer: tx('Relógio das rotinas'), agente: tx('Agente'), mcps: tx('Conexões') };
// A frase padrão que o servidor grava para cada motivo diz o mesmo que o título: não se repete embaixo dele.
const FRASE_PADRAO = {
  limite: tx('O modelo chegou ao limite de uso.'), login: tx('O modelo recusou o acesso.'), modelo: tx('O modelo não conseguiu responder.'),
  tempo: tx('O modelo demorou demais.'), conexao: tx('A conexão com o modelo caiu.'), teto: tx('O limite de gasto do dia acabou.'),
};
const igual = (a, b) => a.replace(/[\s.]+$/, '').toLowerCase() === b.replace(/[\s.]+$/, '').toLowerCase();
export function linhaDoErro(e) {
  if (e.fonte === 'sistema' && Object.hasOwn(DO_RELOGIO, e.erro ?? '') && e.nome === 'timer') return { titulo: DO_RELOGIO[e.erro], detalhe: '' };
  const erro = e.erro ? rotulo(e.erro) : '';
  const titulo = e.fonte === 'resposta' ? fraseDoMotivo(e.motivo)
    : e.fonte === 'sistema' ? (Object.hasOwn(ORIGEM, e.nome ?? '') ? ORIGEM[e.nome] : e.nome ? rotulo(e.nome) : tx('Sistema'))
      : e.fonte === 'rotina' ? (e.rotina === null || !e.nome ? tx('Uma rotina que não está mais aqui') : e.nome) : rotulo(e.nome);
  const repete = igual(erro, titulo) || (e.fonte === 'resposta' && igual(erro, FRASE_PADRAO[e.motivo] ?? ''));
  const detalhe = erro && !repete ? erro : e.fonte !== 'resposta' && e.motivo && e.motivo !== 'outro' ? fraseDoMotivo(e.motivo) : '';
  return { titulo, detalhe };
}
