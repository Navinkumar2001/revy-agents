// O atalho por texto do chat das tarefas: a mensagem INTEIRA do dono é uma ordem curta ("aprova o plano", "cancela a 12")? Só isso dispensa a
// confirmação na tela (confirmacoes.mjs). Aqui não se procura ordem dentro de um texto maior: com uma palavra a mais, uma segunda linha
// ou um "sim", a resposta é null e o dono confirma no cartão. Quem ainda confere o alvo e o momento é site/servidor/tarefas-do-chat.mjs.

export const normalizar = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const VERBOS = {
  aprovar: /^(aprova|aprove|aprovar|aprovo|aprovado|approve|approved)$/,
  cancelar: /^(cancela|cancele|cancelar|cancel)$/,
  retomar: /^(retoma|retome|retomar|resume)$/,
};
const LIGACAO = /^(o|a|da|do|the|of)$/, TAREFA = /^(tarefa|card|task)$/, PLANO = /^(plano|plan)$/, NUMERO = /^#?(\d{1,9})$/;

/** { acao, numero, solta } ou null. `numero`: o que ele disse, ou null. `solta`: só o verbo ("aprova"), sem dizer o quê. */
export function ordemCurta(texto) {
  const cru = String(texto ?? "").trim();
  if (!cru || cru.length > 80 || /[\r\n]/.test(cru)) return null;
  const m = /^(?:pode |please )?(\p{L}+)(?: ([^.!?]+?))??(?:,? (?:por favor|please))?[.!]?$/u.exec(normalizar(cru));
  if (!m) return null;
  const acao = Object.keys(VERBOS).find((a) => VERBOS[a].test(m[1]));
  if (!acao) return null;
  const resto = m[2] ? m[2].split(" ") : [];
  const nomes = resto.filter((p) => !LIGACAO.test(p));
  if (!nomes.length) return resto.length || acao !== "aprovar" ? null : { acao, numero: null, solta: true };
  const numero = NUMERO.exec(nomes.at(-1))?.[1];
  const ditos = numero === undefined ? nomes : nomes.slice(0, -1);
  if (new Set(ditos).size !== ditos.length || !ditos.every((p) => TAREFA.test(p) || (acao === "aprovar" && PLANO.test(p)))) return null;
  return { acao, numero: numero === undefined ? null : Number(numero), solta: false };
}
