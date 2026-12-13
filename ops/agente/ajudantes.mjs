// Regra dos ajudantes (subagentes): quem pode abrir, o que o ajudante não faz, os padrões do OpenClaw e a orientação
// que vai nas instruções. Puro, sem I/O: o plugin `brain-tetos`, a config do gateway e o Claude Code chamam daqui.
// Medições que sustentam a regra: sonda do card 4 da esteira (13/12/2026).

// `agents_wait` espera dentro do turno; `sessions_yield` encerraria o turno e o painel receberia resposta vazia.
export const TOOLS_DE_AJUDANTE = ["sessions_spawn", "agents_wait"];
export const LIMITE = 4;

const SO_PAINEL = "Ajudantes só na conversa pelo painel.";

export const ehAjudante = (chave) => /^agent:[^:]+:subagent:/.test(String(chave ?? ""));

// Painel, rotina do timer e delegação têm a mesma forma de chave (`explicit`): quem chama diz se é rotina ou delegação.
export const doPainel = (s) => /^agent:[^:]+:explicit:/.test(String(s?.chave ?? "")) && !s.jobId && !/^(cron|heartbeat)$/.test(String(s.gatilho ?? "")) && !s.rotina && !s.delegada;

// sessao: { chave, jobId?, gatilho?, rotina?, delegada? }; sim: null ou { titulo } quando a tool pediria o "sim".
export function decidir({ ligado, tool, params, sessao, sim = null }) {
  if (TOOLS_DE_AJUDANTE.includes(tool)) {
    if (!ligado) return { ok: false, motivo: SO_PAINEL };
    if (ehAjudante(sessao?.chave)) return { ok: false, motivo: "Ajudante não abre outro ajudante." };
    if (!doPainel(sessao)) return { ok: false, motivo: SO_PAINEL };
    // Sem collect, o resultado só chega num turno depois deste, que o painel não lê.
    if (tool === "sessions_spawn" && params?.collect !== true) return { ok: false, motivo: "Abra o ajudante com collect: true e espere com agents_wait." };
    return { ok: true };
  }
  // O ajudante não tem conversa para mostrar o cartão de aprovação: quem chamou pede o "sim".
  if (sim && ehAjudante(sessao?.chave)) return { ok: false, motivo: `Precisa do sim do dono: ${sim.titulo}. Não faça. Devolva a quem te chamou o que faltou fazer.` };
  return { ok: true };
}

// `runTimeoutSeconds` abaixo dos 600 s do turno, para sobrar tempo de responder. Sem `model` (herda de quem chamou) e
// sem `allowAgents` (só o mesmo agente, com as mesmas tools).
export const configOpenClaw = () => ({ maxSpawnDepth: 1, maxChildrenPerAgent: LIMITE, maxConcurrent: LIMITE, thinking: "max", runTimeoutSeconds: 480 });

// Com provedor, um `haiku` pedido pelo agente iria ao OpenCode com id da Anthropic: o FORCE faz a variável vencer o pedido.
export const ambienteDoAjudante = (provedor) => (provedor?.modelo
  ? { CLAUDE_CODE_SUBAGENT_MODEL: provedor.modelo, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1", CLAUDE_CODE_SUBAGENT_EFFORT: "max" }
  : {});

const BASE = `Ajudantes: para um pedido grande com partes independentes (ler várias pastas, comparar documentos, buscar em vários lugares), abra até ${LIMITE} ajudantes ao mesmo tempo, espere todos e responda tudo de uma vez. Pedido simples, faça sozinho. O ajudante tem as suas permissões e não abre outro ajudante.`;
const MESMO = "O ajudante usa o mesmo modelo desta conversa, no esforço máximo.";
const TEXTOS = {
  assinatura: `${BASE} No \`model\` da tool Agent, use haiku para busca, leitura e resumo, e sonnet para a parte difícil. Se o dono pedir um modelo na mensagem (haiku, sonnet ou opus), use o que ele pediu; se pedir outro, use o padrão e avise o dono.`,
  provedor: `${BASE} ${MESMO} Se o dono pedir outro modelo, diga que aqui o ajudante usa o mesmo.`,
  // shortcut: o agente não sabe quais modelos o gateway tem; descobre pelo erro do sessions_spawn.
  openclaw: `${BASE} ${MESMO} Se o dono pedir outro modelo na mensagem, passe o nome dele no \`model\` do sessions_spawn; se der erro de modelo, abra de novo sem \`model\` e avise o dono. Abra cada ajudante com sessions_spawn e collect: true, e espere com agents_wait em chamadas curtas (30 a 120 s) até todos voltarem, sem passar do tempo do turno. Se um não voltar a tempo, responda com o que tem e diga o que ficou de fora. O ajudante não pede o sim do dono: se ele devolver uma ação que precisa do sim, peça você, do jeito de sempre, e faça a ação.`,
};

// Nome do modelo do ajudante para o dono, nos passos ("haiku", "claude-haiku-5-5" -> Haiku). Desconhecido sai como veio.
const NOMES = [[/haiku/i, "Haiku"], [/sonnet/i, "Sonnet"], [/opus/i, "Opus"], [/deepseek/i, "DeepSeek"], [/ember/i, "Ember"]];
export const nomeDoModelo = (id) => { const s = String(id ?? "").trim(); return NOMES.find(([re]) => re.test(s))?.[1] ?? s; };

export function orientacao(caminho) {
  if (!Object.hasOwn(TEXTOS, caminho)) throw new Error(`caminho de ajudante desconhecido: ${caminho}`);
  return TEXTOS[caminho];
}
