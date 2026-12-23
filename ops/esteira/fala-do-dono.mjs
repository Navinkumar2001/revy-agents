// O atalho por texto do chat das tarefas: a mensagem INTEIRA do dono é uma ordem curta com o número da tarefa ("aprova a #12")? Só isso dispensa a
// confirmação na tela (confirmacoes.mjs). "Aprova" sem o número pode ser a resposta a outro assunto. Aqui não se procura ordem dentro de um texto maior: com uma palavra a mais, uma segunda linha
// ou um "sim", a resposta é null e o dono confirma no cartão. Quem ainda confere o alvo e o momento é site/servidor/tarefas-do-chat.mjs.

export const normalizar = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const VERBOS = {
  aprovar: /^(aprova|aprove|aprovar|aprovo|aprovado|approve|approved)$/,
  cancelar: /^(cancela|cancele|cancelar|cancel)$/,
  retomar: /^(retoma|retome|retomar|resume)$/,
};
const LIGACAO = /^(o|a|da|do|the|of)$/, TAREFA = /^(tarefa|card|task)$/, PLANO = /^(plano|plan)$/, NUMERO = /^#?(\d{1,9})$/;

/** { acao, numero } ou null. */
export function ordemCurta(texto) {
  const cru = String(texto ?? "").trim();
  if (!cru || cru.length > 80 || /[\r\n]/.test(cru)) return null;
  const m = /^(?:pode |please )?(\p{L}+) ([^.!?]+?)(?:,? (?:por favor|please))?[.!]?$/u.exec(normalizar(cru));
  if (!m) return null;
  const acao = Object.keys(VERBOS).find((a) => VERBOS[a].test(m[1]));
  const ditos = m[2].split(" ").filter((p) => !LIGACAO.test(p)), numero = NUMERO.exec(ditos.pop() ?? "")?.[1];
  if (!acao || !numero) return null;
  if (new Set(ditos).size !== ditos.length || !ditos.every((p) => TAREFA.test(p) || (acao === "aprovar" && PLANO.test(p)))) return null;
  return { acao, numero: Number(numero) };
}
