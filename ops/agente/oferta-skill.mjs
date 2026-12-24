// Oferta de guardar uma tarefa que deu certo como skill (módulo `guardarSkill`). Puro, sem I/O.
export const FRASE_OFERTA = "Quer que eu guarde isso como skill?";
export const fraseDaOferta = (idioma) => (idioma === "en" ? "Want me to save this as a skill?" : FRASE_OFERTA);

// Acha a oferta num texto: "guarde/guardar/guardo ... como (uma) skill" ou "save ... as a skill".
export const OFERTA_RE = /guard\w*\b[^.?!\n]{0,40}\bcomo (uma )?skill|\bsave\b[^.?!\n]{0,40}\bas (a )?skill/i;

const TELEGRAM_RE = /^agent:[a-z0-9-]+(?:--[a-z0-9-]+)?:telegram:direct:\d+$/;
const PAINEL_RE = /^agent:[^:]+:explicit:[^:]+$/;

export function regraDaOferta(pessoa, idioma = "pt") {
  return `## Guardar como skill
Ao terminar uma tarefa, ofereça guardá-la como skill: a última linha da resposta final é, sozinha, "${fraseDaOferta(idioma)}" (depois de entregar o que a pessoa pediu, sem substituir a resposta). Esta oferta faz parte da resposta e vale mais que a vontade de ser breve. Ofereça só se:
- a tarefa levou 5 ou mais chamadas de ferramenta (cada leitura de arquivo, busca ou consulta conta), terminou sem erro e você não abriu nenhuma skill nela; ou
- a pessoa disse que o pedido se repete ("de novo", "toda semana", "como da outra vez"). Depois de uma tarefa de 5 ou mais chamadas, você pode procurar o mesmo pedido nas conversas anteriores com brain_${pessoa}__buscar (onde: "conversas"); em tarefa curta, não procure.
Ofereça no máximo uma vez nesta conversa. Não ofereça se as anotações da pessoa disserem que ela não quer skill para algo parecido.
Se ela disser sim, escreva o SKILL.md completo, com 2 a 5 casos, e chame brain_${pessoa}__propor_skill: ela vê a skill aqui na conversa e aprova. Para ajustar, chame de novo com o mesmo nome.
Se ela disser não a essa pergunta, chame brain_${pessoa}__recusou_skill com a tarefa em poucas palavras e não ofereça de novo. Não chame para o não a uma skill que você já propôs: esse o sistema anota sozinho.`;
}

// "painel" | "telegram" quando é conversa com a pessoa; null em job, cron, heartbeat, delegação, rotina e outros canais.
export function conversaComPessoa(ctx, { delegada = false, rotina = false } = {}) {
  if (!ctx || ctx.jobId || delegada || rotina) return null;
  if (ctx.trigger === "cron" || ctx.trigger === "heartbeat") return null;
  const chave = String(ctx.sessionKey ?? "");
  if (TELEGRAM_RE.test(chave)) return "telegram";
  if (PAINEL_RE.test(chave)) return "painel";
  return null;
}
