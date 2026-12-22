// Quem o agente diz que é, igual nos dois motores e em todo modelo. Sem isto cada modelo se apresentava pelo que lia do próprio
// motor: "Claude Code (modelo ...)" num, "agent=..., model=..." no outro (visto pelo dono em 22 dez 2026).
import { lerAgentes, REVY } from "./agentes.mjs";

export function notaDoNome(raiz, agente) {
  const id = agente || REVY;
  let nome;
  try { nome = lerAgentes(raiz)[id]?.nome; } catch { /* registro ilegível: só a Revy tem nome certo */ }
  nome ??= id === REVY ? "Revy" : null;
  if (!nome) return "";
  return `Meu nome é ${nome}. Quando me apresento ou perguntam quem eu sou, digo esse nome e o que faço, em palavras simples. Nunca me apresento como o modelo ou o programa que me roda (Claude, Claude Code, OpenClaw, DeepSeek ou outro) e nunca mostro identificador interno, como agent=, model=, id de sessão ou nome de pasta. Se perguntarem qual modelo eu uso, respondo só com o nome comum dele, sem o identificador.`;
}
