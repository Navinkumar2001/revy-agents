// Traduz o `--output-format stream-json` do Claude Code nos eventos de passo do painel (ops/agente/passos.mjs).
// Eventos do fluxo: system/init, assistant (blocos text, thinking, tool_use), user (blocos tool_result) e result.
// Nunca sai argumento nem resultado de tool daqui: só rótulo, duração e ok/erro (podem ter segredo).
const ROTULOS = [
  [/^(Read|NotebookRead)$/, "Lendo arquivos"],
  [/^(Edit|Write|MultiEdit|NotebookEdit)$/, "Editando arquivos"],
  [/^(Glob|Grep|LS)$/, "Procurando nos arquivos"],
  [/^Bash/, "Rodando um comando"],
  [/^(WebFetch)$/, "Lendo uma página da web"],
  [/^(WebSearch)$/, "Pesquisando na web"],
  [/^(Task|Agent)$/, "Delegando uma parte"],
  [/^Todo/, "Organizando as tarefas"],
];
export const rotuloDoClaude = (nome) => ROTULOS.find(([re]) => re.test(String(nome ?? "")))?.[1] ?? `Usando ${String(nome ?? "").replace(/[^\w.:-]/g, "").slice(0, 40) || "tool"}`;
const MAX_PENSAMENTO = 8000;

export function criarFluxo({ agora = Date.now } = {}) {
  const abertos = new Map(); // id -> { rotulo, desde }
  let final = null, sessao = null, ultimoTexto = "";
  const textos = []; // cada bloco `text` do turno, em ordem
  function linha(bruta) {
    const s = String(bruta ?? "").trim();
    if (!s) return [];
    let e;
    try { e = JSON.parse(s); } catch { return []; }
    if (!e || typeof e !== "object") return [];
    if (typeof e.session_id === "string") sessao = e.session_id;
    const saida = [];
    const blocos = Array.isArray(e.message?.content) ? e.message.content : [];
    if (e.type === "assistant") {
      for (const b of blocos) {
        if (b?.type === "thinking" && typeof b.thinking === "string" && b.thinking.trim()) saida.push({ tipo: "pensamento", texto: b.thinking.trim().slice(0, MAX_PENSAMENTO) });
        else if (b?.type === "text" && typeof b.text === "string") { ultimoTexto = b.text; textos.push(b.text); }
        else if (b?.type === "tool_use" && typeof b.id === "string") {
          const rotulo = rotuloDoClaude(b.name);
          abertos.set(b.id, { rotulo, desde: agora() });
          saida.push({ tipo: "passo", fase: "inicio", id: b.id, tool: String(b.name ?? "").replace(/[^\w.:-]/g, "").slice(0, 60), rotulo });
        }
      }
    } else if (e.type === "user") {
      for (const b of blocos) {
        if (b?.type !== "tool_result") continue;
        const a = abertos.get(b.tool_use_id);
        if (!a) continue;
        abertos.delete(b.tool_use_id);
        saida.push({ tipo: "passo", fase: "fim", id: b.tool_use_id, tool: "", rotulo: a.rotulo, ms: Math.max(0, agora() - a.desde), ok: b.is_error !== true });
      }
    } else if (e.type === "result") {
      final = e;
    }
    return saida;
  }
  // `texto` é o do `result`; se o fluxo morreu antes dele, a última fala do Claude.
  function resultado() {
    if (!final) return { texto: ultimoTexto, textos: [...textos], erro: null, sessao, custo: null, uso: null, completo: false };
    const erro = final.is_error === true ? String(final.result || final.subtype || "o Claude Code terminou com erro").slice(0, 500) : null;
    const u = final.usage ?? {};
    const n = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
    const contexto = [u.input_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens].reduce((s, v) => s + (n(v) ?? 0), 0) || null;
    // A janela é a que o próprio Claude Code informa por modelo (Opus 5.5 = 1M); sem ela, 1M, a dos modelos atuais.
    const janelas = Object.values(final.modelUsage ?? {}).map((m) => n(m?.contextWindow)).filter((v) => v);
    const janela = janelas.length ? Math.max(...janelas) : 1_000_000;
    return {
      texto: typeof final.result === "string" ? final.result : ultimoTexto, textos: [...textos], erro, sessao: final.session_id ?? sessao,
      custo: n(final.total_cost_usd), uso: { contexto, janela, cache: contexto && n(u.cache_read_input_tokens) !== null ? Math.min(1, u.cache_read_input_tokens / contexto) : null }, completo: true,
    };
  }
  return { linha, resultado, sessao: () => sessao };
}
