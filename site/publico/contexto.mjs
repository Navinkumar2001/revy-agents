// Barra de contexto da conversa e aviso antes de trocar de modelo (spec do agente da empresa, seção 1).
// Só conta: quem desenha é conversa.js. O `uso` de cada resposta vem do gateway (site/servidor/agente.mjs,
// usoDoTurno) ou da cópia do Telegram (ops/canal/historico.mjs) e fica na mensagem do histórico.
export const ALERTA = 0.6, CRITICO = 0.85;
const MAX_TOKENS = 10_000_000;
// Onde toda conversa compacta (JANELA_DE_COMPACTACAO em ops/agente/modelo.mjs; o navegador não importa de ops/). A barra mede
// até aqui, não até a janela do modelo: resposta antiga gravada com "de 1.000 mil" também passa a mostrar 400 mil.
export const COMPACTA_EM = 400000;

export const usd = v => `US$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: v < 0.01 && v > 0 ? 4 : 2, maximumFractionDigits: v < 0.01 && v > 0 ? 4 : 2 })}`;
// 42000 -> "42 mil"; abaixo de 10 mil, uma casa ("1,5 mil").
export const mil = n => n < 1000 ? String(n) : `${(n < 10000 ? Math.round(n / 100) / 10 : Math.round(n / 1000)).toLocaleString('pt-BR')} mil`;

// O que veio do banco ou do navegador: só números no formato da barra; o resto some.
export function usoValido(m) {
  const u = m?.uso;
  if (!u || typeof u !== 'object' || Array.isArray(u) || !Number.isInteger(u.contexto) || u.contexto < 0 || u.contexto > MAX_TOKENS) return {};
  const janela = Number.isInteger(u.janela) && u.janela > 0 && u.janela <= MAX_TOKENS ? Math.min(u.janela, COMPACTA_EM) : null;
  const cache = Number.isFinite(u.cache) && u.cache >= 0 && u.cache <= 1 ? u.cache : null;
  return { uso: { contexto: u.contexto, janela, cache } };
}

export const ultimoUso = msgs => msgs.findLast(m => m.role === 'assistant' && m.uso)?.uso ?? null;

// Fração de um teto e a cor da barra: a mesma régua para o contexto e para o gasto do mês.
export const nivelDaFracao = f => f >= CRITICO ? 'critico' : f >= ALERTA ? 'alerta' : 'ok';
export function medidor(valor, teto) {
  if (!Number.isFinite(valor) || !Number.isFinite(teto) || teto <= 0) return null;
  const fracao = Math.max(0, valor / teto);
  return { fracao: Math.min(1, fracao), nivel: nivelDaFracao(fracao) };
}

export function nivelDoContexto(uso) {
  if (!uso?.janela) return null;
  return nivelDaFracao(uso.contexto / uso.janela);
}

// "Contexto 42 mil de 400 mil · 88% em cache · US$ 0,03 nesta conversa". Sem uso, só o custo; sem nada, null.
// `texto` é a leitura inteira (leitor de tela); `partes` é o que a tela desenha, número em destaque e o resto apagado.
export function barraDeContexto(msgs) {
  const uso = ultimoUso(msgs), comCusto = msgs.filter(m => Number.isFinite(m.custo));
  const partes = [];
  if (uso) {
    partes.push({ tipo: 'contexto', valor: mil(uso.contexto), resto: uso.janela ? `de ${mil(uso.janela)}` : 'de contexto' });
    if (uso.cache !== null) partes.push({ tipo: 'cache', valor: `${Math.round(uso.cache * 100)}%`, resto: 'em cache' });
  }
  if (comCusto.length) partes.push({ tipo: 'custo', valor: usd(comCusto.reduce((s, m) => s + m.custo, 0)), resto: 'nesta conversa' });
  if (!partes.length) return null;
  const nivel = nivelDoContexto(uso);
  const frases = partes.map(p => `${p.valor} ${p.resto}`);
  if (uso) frases[0] = `Contexto ${mil(uso.contexto)}${uso.janela ? ` de ${mil(uso.janela)}` : ''}`;
  return { texto: frases.join(' · '), partes, nivel, fracao: uso?.janela ? uso.contexto / uso.janela : null, resumir: nivel === 'critico' };
}

// Modelo novo não tem o cache desta conversa: a próxima resposta relê o contexto inteiro a preço cheio.
export function avisoDeTroca(msgs, modelo) {
  const uso = ultimoUso(msgs);
  if (!uso || !modelo) return null;
  const preco = Number.isFinite(modelo.entrada) ? `, cerca de ${usd(uso.contexto * modelo.entrada / 1e6)}` : '';
  return `Trocar para ${modelo.nome} recomeça o cache: a próxima resposta relê ${mil(uso.contexto)} tokens sem desconto${preco}. Continuar?`;
}
