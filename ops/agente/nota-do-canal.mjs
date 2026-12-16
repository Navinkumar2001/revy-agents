// Nota de contexto para quem fala com o agente Desenvolvedor pelo Telegram: trabalho de código
// (card, spec, PR) acontece no painel. Só vale para agente com esteira.
const normalizar = (d) => String(d ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");

// Vazia se o agente não tem esteira. `dominio` é o PAINEL_DOMINIO, normalizado como em ops/esteira/avisos.mjs.
export function notaDoDesenvolvedor({ agente, id, dominio } = {}) {
  if (!agente?.esteira) return "";
  const host = normalizar(dominio);
  const onde = host && id ? `no painel, em https://${host}/conversa?agente=${encodeURIComponent(id)}` : `no painel, na conversa de ${agente.nome ?? id ?? "este agente"}`;
  return `Trabalho de código (card, spec, PR) não é feito por aqui no Telegram: é feito ${onde}. Se a pessoa pedir isso, diga em uma frase e passe o caminho; conversa e perguntas seguem normalmente.`;
}

// Agente de prospecção não conversa pelo Telegram: a nota manda a pessoa para a conversa dele no painel. Vazia para outro tipo.
export function notaDaProspeccao({ agente, id, dominio } = {}) {
  if (agente?.prospeccao === undefined) return "";
  const host = normalizar(dominio);
  const onde = host && id ? `em https://${host}/conversa?agente=${encodeURIComponent(id)}` : `na conversa de ${agente.nome ?? id ?? "este agente"}`;
  return `Este agente não conversa por aqui. Para falar com ele, use o painel, ${onde}. Responda só isso, em uma frase.`;
}
