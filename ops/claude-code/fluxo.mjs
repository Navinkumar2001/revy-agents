// Traduz o `--output-format stream-json` do Claude Code nos eventos de passo do painel (ops/agente/passos.mjs).
// Eventos do fluxo: system/init, assistant (blocos text, thinking, tool_use), user (blocos tool_result) e result.
// O painel mostra o argumento (`detalhe`) e a saída de cada tool; a máscara de segredos e o corte
// ficam em registrarPasso (ops/agente/passos.mjs, ops/comum/mascara.mjs), não aqui.
// O rótulo é a frase do cartão do chat (site/publico/cartao.mjs), sem argumento: esse vai no `detalhe`.
import { alvoDaAcao } from "../aprovacao/destinos-do-cartao.mjs";
import { anoteiDaSaida, MAX_TEXTO, rotuloDaTool, trilhaDaSaida, usoDe } from "../agente/passos.mjs";
import { nomeDoModelo } from "../agente/ajudantes.mjs";
import { semNotaDaResposta } from "../agente/fala-de-agente.mjs";
import { DO_WHATSAPP } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { janelaAteCompactar } from "../agente/modelo.mjs";
import { BUSCAR, USAR } from "../conexoes/composio-busca.mjs";
import { fuso as fusoDaCasa } from "../comum/fuso.mjs";

const ROTULOS = [
  [/^(Read|NotebookRead|ReadMcpResourceTool)$/, "Lendo arquivos"],
  [/^Skill$/, "Seguindo um procedimento"],
  [/^(BashOutput|TaskOutput)$/, "Lendo a saída de um comando"],
  [/^Monitor$/, "Acompanhando um comando"],
  [/^(KillShell|KillBash|TaskStop)$/, "Parando um comando"],
  [/^Task(Create|Update|List|Get)$/, "Organizando as tarefas"],
  [/^(Enter|Exit)PlanMode$/, "Montando o plano"],
  [/^AskUserQuestion$/, "Perguntando a você"],
  [/^ListMcpResourcesTool$/, "Procurando a ferramenta"],
  [/^(Edit|Write|MultiEdit|NotebookEdit)$/, "Editando arquivos"],
  [/^(Glob|Grep|LS)$/, "Procurando nos arquivos"],
  [/^ToolSearch$/, "Procurando a ferramenta"],
  [new RegExp(`^mcp__composio__${BUSCAR}$`), "Procurando a ferramenta"],
  [/^Bash/, "Rodando um comando"],
  [/^(WebFetch)$/, "Lendo uma página"],
  [/^(WebSearch)$/, "Pesquisando na web"],
  [/^(Task|Agent)$/, "Delegando uma parte"],
  [/^Todo/, "Organizando as tarefas"],
];
// As frases acima, sem repetir (ops/observabilidade/turnos.mjs, como ROTULOS_DAS_TOOLS de ops/agente/passos.mjs).
export const ROTULOS_DO_CLAUDE = [...new Set(ROTULOS.map(([, rotulo]) => rotulo))];
// Tools de MCP (mcp__<servidor>__<tool>) usam a tabela do agente: mcp__brain__ler vira brain__ler, mcp__github__x vira github__x.
export const rotuloDoClaude = (nome) => {
  const n = String(nome ?? "");
  return ROTULOS.find(([re]) => re.test(n))?.[1] ?? (n.startsWith("mcp__") ? rotuloDaTool(n.slice(5)) : "Trabalhando");
};
// Modo busca da Composio (ops/conexoes/composio-busca.mjs): o passo de `usar_ferramenta` mostra a tool de verdade e os
// argumentos dela, como se a tool tivesse sido chamada direto.
export const passoDeVerdade = (nome, input) => {
  const f = input?.ferramenta;
  return nome === `mcp__composio__${USAR}` && typeof f === "string" && /^[A-Za-z][A-Za-z0-9_]*$/.test(f)
    ? { nome: `mcp__composio__${f}`, input: input.argumentos }
    : { nome, input };
};
// perguntar_ao_agente (MCP equipe, ops/claude-code/equipe-mcp.mjs): o passo diz a quem, como no gateway ("Perguntei ao Finanças"),
// e o detalhe é o pedido. O nome vem do que o modelo escreveu: só a tela usa, cortado.
const EH_PERGUNTAR = /^mcp__equipe__perguntar_ao_agente$/;
const aQuem = (input) => texto(input?.agente).replace(/\s+/g, " ").trim().slice(0, 40);
const MAX_PENSAMENTO = 8000;
export const INTERVALO_PARCIAL = 150; // ms entre dois `parcial`; o painel lê a cada 250 ms (conversa.js, LEITURA_AO_VIVO_MS)
const MAX_SAIDA = 64 * 1024; // só limita memória; o corte de verdade é do registrarPasso
const MAX_DETALHE = 4096;
const texto = (v) => (typeof v === "string" ? v : "");
const primeiraString = (input) => Object.values(input ?? {}).find((v) => typeof v === "string" && v.trim()) ?? "";
const noCwd = (caminho, cwd) => {
  const c = texto(caminho).replace(/\\/g, "/");
  const base = texto(cwd).replace(/\\/g, "/").replace(/\/+$/, "");
  if (!c || !base) return c;
  const igual = (a, b) => (/^[a-z]:/i.test(base) ? a.toLowerCase() === b.toLowerCase() : a === b);
  return c.length > base.length && c[base.length] === "/" && igual(c.slice(0, base.length), base) ? c.slice(base.length + 1) : c;
};
// Argumento principal de cada tool; "" quando não há (o rótulo cai no genérico).
// `modeloDoAjudante`: o do provedor, que vence o `model` pedido pelo agente (CLAUDE_CODE_SUBAGENT_MODEL_FORCE).
function detalheDe(nome, input, cwd, modeloDoAjudante) {
  const i = input && typeof input === "object" ? input : {};
  const n = String(nome ?? "");
  let d;
  if (/^Bash/.test(n)) d = texto(i.command);
  else if (/^(Read|NotebookRead|Edit|Write|MultiEdit|NotebookEdit)$/.test(n)) d = noCwd(i.file_path ?? i.notebook_path, cwd);
  else if (/^(Grep|Glob)$/.test(n)) d = texto(i.pattern) && (i.path ? `${i.pattern} (${noCwd(i.path, cwd)})` : i.pattern);
  else if (n === "WebFetch") d = texto(i.url);
  else if (n === "WebSearch") d = texto(i.query);
  // O modelo vai na frente: a linha do cartão corta o fim.
  else if (/^(Task|Agent)$/.test(n)) d = [nomeDoModelo(modeloDoAjudante || texto(i.model)), texto(i.description)].filter(Boolean).join(": ");
  else d = alvoDaAcao(n.replace(/^mcp__/, ""), i) || primeiraString(i);
  return String(d ?? "").slice(0, MAX_DETALHE);
}
const saidaDe = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((x) => x?.type === "text" && typeof x.text === "string").map((x) => x.text).join("\n") : "").slice(-MAX_SAIDA);

// Limite da assinatura (conta Claude, não API): o CLI manda `rate_limit_event` com status "rejected" e fecha com
// `result` is_error e api_error "usage_limit_reached" (visto na VPS em 03/12/2026: "You've hit your weekly limit · resets ...").
// O mesmo evento, com `unifiedWindows`, traz o uso corrente das janelas de 5 horas e 7 dias de cada conta.
const TIPOS_DE_LIMITE = { five_hour: "de 5 horas", seven_day: "semanal", seven_day_opus: "semanal do Opus", seven_day_sonnet: "semanal do Sonnet" };
const JANELAS = [["five_hour", "cincoHoras"], ["seven_day", "seteDias"]];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
// Uso entre 0 e 1 e reset em segundos: fora disso, a janela nem entra.
const janelaValida = (w) => {
  const uso = w?.utilization, renovaEm = w?.resetsAt;
  return Number.isFinite(uso) && uso >= 0 && uso <= 1 && Number.isFinite(renovaEm) ? { uso, renovaEm: renovaEm * 1000 } : null;
};
export function fraseDoLimite({ tipo, voltaEm, conta } = {}, { fuso = fusoDaCasa() } = {}) {
  let volta = "";
  if (Number.isFinite(voltaEm)) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: fuso, day: "numeric", month: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(voltaEm)).map((x) => [x.type, x.value]));
    volta = ` Volta em ${Number(p.day)} ${MESES[Number(p.month) - 1]}, ${Number(p.hour)}h${p.minute === "00" ? "" : p.minute}.`;
  }
  const onde = conta ? `da conta ${conta}` : "da assinatura";
  const depois = conta ? "Até lá, troque a conta ou o modelo da conversa." : "Até lá, troque o modelo da conversa.";
  return `O Claude bateu o limite ${TIPOS_DE_LIMITE[tipo] ?? "de uso"} ${onde}.${volta} ${depois}`;
}

// Tokens que a chamada mandou ao modelo (o contexto dela): entrada + cache lido + cache escrito; 0 sem nenhum número.
const naoNegativo = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
export const contextoDoUso = (u) => [u?.input_tokens, u?.cache_read_input_tokens, u?.cache_creation_input_tokens].reduce((s, v) => s + (naoNegativo(v) ?? 0), 0);

// Contexto da última chamada da conversa principal no transcript do Claude Code (<config>/projects/<pasta>/<sessão>.jsonl).
// O Claude Code com provedor (DeepSeek pelo OpenCode Go) manda o `usage` zerado nos eventos `assistant` do fluxo (sondas de
// 13 dez na VPS): o número certo só fica no transcript, gravado com o usage final de cada chamada. Subagente (isSidechain)
// e chamada sem número (a sintética do Claude Code) não contam. `texto`: o arquivo inteiro ou o fim dele (linha cortada é pulada).
export function usoDoTranscript(texto) {
  const linhas = String(texto ?? "").split("\n");
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (!linhas[i].includes('"assistant"')) continue;
    let e;
    try { e = JSON.parse(linhas[i]); } catch { continue; }
    if (e?.type !== "assistant" || e.isSidechain === true || e.parent_tool_use_id) continue;
    const u = e.message?.usage;
    if (u && typeof u === "object" && contextoDoUso(u) > 0) return u;
  }
  return null;
}

// { contexto, cache } de um `usage`: null onde não há número.
export function contextoECache(u) {
  const contexto = contextoDoUso(u) || null;
  const lido = naoNegativo(u?.cache_read_input_tokens);
  return { contexto, cache: contexto && lido !== null ? Math.min(1, lido / contexto) : null };
}

const CAMPOS_DO_GASTO = Object.freeze({ entrada: "inputTokens", cacheLido: "cacheReadInputTokens", cacheEscrito: "cacheCreationInputTokens", saida: "outputTokens" });
// { entrada, cacheLido, cacheEscrito, saida } somados de todos os modelos; null se nenhum modelo traz um desses números.
function gastoDe(modelUsage) {
  const modelos = Object.values(modelUsage && typeof modelUsage === "object" ? modelUsage : {}).filter((m) => m && typeof m === "object");
  const valido = (v) => Number.isFinite(v) && v >= 0;
  if (!modelos.some((m) => Object.values(CAMPOS_DO_GASTO).some((c) => valido(m[c])))) return null;
  return Object.fromEntries(Object.entries(CAMPOS_DO_GASTO).map(([nome, c]) => [nome, modelos.reduce((s, m) => s + (valido(m[c]) ? m[c] : 0), 0)]));
}

// Resumo do turno para o Trace: duração do `result`, chamadas, tools e erros, e os tokens. O `usage` do `result` soma as
// chamadas do turno; zerado (DeepSeek), valem os do `modelUsage`, que só é deste turno fora da esteira (`gasto` null nela).
// Custo não vai: na assinatura o `total_cost_usd` é preço de lista, e o painel não mostra custo do Claude Code.
function resumoDe(result, { chamadas, ferramentas, erros, gasto }) {
  let uso = usoDe(result.usage);
  if (!Object.keys(uso).length && gasto) uso = usoDe({ input: gasto.entrada, output: gasto.saida, cacheRead: gasto.cacheLido, cacheWrite: gasto.cacheEscrito });
  const ms = Number.isFinite(result.duration_ms) && result.duration_ms >= 0 ? Math.round(result.duration_ms) : null;
  return { tipo: "resumo", ...(ms !== null && { ms }), chamadas, ferramentas, erros, ...uso };
}

// `turnos` (só a esteira): cada `result` vira um evento { tipo: "turno", texto }, com a última fala daquele turno ("" se ele falhou ou
// foi interrompido). É como quem chama sabe que a mensagem escrita no fim de um turno só foi lida no turno seguinte.
// `trace`: manda também os eventos do Trace do painel (`modelo` por chamada e `resumo` no `result`); quem só lê o resultado
// (a leitura dos limites) não precisa deles.
// `parciais` (só o chat do painel, com --include-partial-messages): os `text_delta` da conversa principal viram
// { tipo: "parcial", texto } com o acumulado inteiro da chamada (quem recebe troca, não soma), até MAX_TEXTO. O bloco
// `text` completo manda um último parcial com ele e zera; dali em diante vale o `texto`/resultado de sempre.
export function criarFluxo({ agora = Date.now, cwd = "", turnos = false, modeloDoAjudante = null, trace = false, parciais = false } = {}) {
  const abertos = new Map(); // id -> { rotulo, desde }
  let final = null, sessao = null, ultimoTexto = "", pendentes = [], limite = null, janelas = null, usoDaChamada = null;
  let parcial = "", parcialEm = -Infinity;
  // `usage` do `result` soma todas as chamadas do turno (44 chamadas viraram 2,8 milhões); o contexto é o da última.
  // `chamadas`: as da conversa principal (um evento por bloco; o id da mensagem junta os blocos da mesma chamada).
  const chamadas = new Set();
  const textos = []; // cada bloco `text` do turno, em ordem
  // A última fala de cada turno que acabou sem erro, em ordem. Com a entrada aberta, a mensagem que chega com o turno fechando
  // abre outro turno no mesmo processo: a resposta do primeiro não pode sumir atrás da do segundo.
  const falas = [];
  let falaDoTurno = null;
  // Trace do painel: cada chamada da conversa principal vira um evento `modelo` (id da mensagem -> { id, desde }). A chamada
  // começa quando volta o último resultado de tool antes dela (ou no init do processo) e termina no último bloco dela: é o
  // tempo visto no fluxo, que inclui a espera da rede. `ferramentas`/`erros` contam as tools da conversa principal.
  const modelos = new Map();
  let marco = agora(), ferramentas = 0, erros = 0;
  function linha(bruta) {
    const s = String(bruta ?? "").trim();
    if (!s) return [];
    let e;
    try { e = JSON.parse(s); } catch { return []; }
    if (!e || typeof e !== "object") return [];
    if (typeof e.session_id === "string") sessao = e.session_id;
    const saida = [];
    const blocos = Array.isArray(e.message?.content) ? e.message.content : [];
    if (e.type === "system" && e.subtype === "init") marco = agora();
    if (e.type === "stream_event") {
      const d = e.event?.delta;
      if (parciais && !e.parent_tool_use_id && e.event?.type === "content_block_delta" && d?.type === "text_delta" && typeof d.text === "string" && parcial.length < MAX_TEXTO) {
        parcial = (parcial + d.text).slice(0, MAX_TEXTO);
        const t = agora();
        if (t - parcialEm >= INTERVALO_PARCIAL) { parcialEm = t; saida.push({ tipo: "parcial", texto: parcial }); }
      }
    } else if (e.type === "assistant") {
      // Subagente (Task) tem contexto próprio: só a conversa principal conta.
      // Usage zerado (provedor que só o manda no fim do stream, como o DeepSeek) não é o contexto: fica o último com número.
      if (!e.parent_tool_use_id) {
        chamadas.add(typeof e.message?.id === "string" ? e.message.id : chamadas.size);
        if (e.message?.usage && typeof e.message.usage === "object" && contextoDoUso(e.message.usage) > 0) usoDaChamada = e.message.usage;
        const chave = typeof e.message?.id === "string" ? e.message.id : `sem-id-${modelos.size}`;
        if (!modelos.has(chave)) modelos.set(chave, { id: `modelo-${modelos.size + 1}`, desde: marco });
      }
      for (const b of blocos) {
        // O texto e o pensamento do subagente são para o agente principal (um relatório inteiro, às vezes): os comandos dele
        // aparecem como passos, a fala não.
        if (e.parent_tool_use_id && b?.type !== "tool_use") continue;
        if (b?.type === "thinking" && typeof b.thinking === "string" && b.thinking.trim()) saida.push({ tipo: "pensamento", texto: b.thinking.trim().slice(0, MAX_PENSAMENTO) });
        else if (b?.type === "text" && typeof b.text === "string") {
          ultimoTexto = b.text; textos.push(b.text); if (b.text.trim()) { pendentes.push(b.text); falaDoTurno = b.text; }
          if (parcial) saida.push({ tipo: "parcial", texto: b.text.slice(0, MAX_TEXTO) });
        }
        else if (b?.type === "tool_use" && typeof b.id === "string") {
          // Texto do mesmo turno antes de uma tool não é a resposta final: sai como "texto entre passos".
          for (const t of pendentes.splice(0)) saida.push({ tipo: "texto", texto: t });
          const real = passoDeVerdade(b.name, b.input);
          const rotulo = EH_PERGUNTAR.test(String(real.nome ?? "")) && aQuem(real.input) ? `Perguntei ao ${aQuem(real.input)}` : rotuloDoClaude(real.nome);
          // Sem frase própria, o nome da tool vai na frente do detalhe (como no agente, ops/agente/passos.mjs).
          const tool = String(real.nome ?? "").replace(/[^\w.:-]/g, "").slice(0, 60);
          // WhatsApp pessoal: nem o pedido nem a conversa lida entram nos passos.
          const arg = DO_WHATSAPP.test(String(real.nome ?? "")) ? "" : EH_PERGUNTAR.test(String(real.nome ?? "")) ? texto(real.input?.pedido).slice(0, MAX_DETALHE) : detalheDe(real.nome, real.input, cwd, modeloDoAjudante);
          const detalhe = rotulo === "Trabalhando" ? [tool, arg].filter(Boolean).join(" · ") : arg;
          abertos.set(b.id, { rotulo, desde: agora(), nome: String(real.nome ?? ""), detalhe });
          saida.push({ tipo: "passo", fase: "inicio", id: b.id, tool, rotulo, detalhe });
        }
      }
      if (!e.parent_tool_use_id) { parcial = ""; parcialEm = -Infinity; }
      // A chamada vai depois dos blocos dela: o evento se repete a cada bloco e o painel guarda o último (mesmo id).
      if (trace && !e.parent_tool_use_id) {
        const m = modelos.get(typeof e.message?.id === "string" ? e.message.id : `sem-id-${modelos.size - 1}`);
        // Sem `saida`: o `output_tokens` dos eventos `assistant` é o do começo da chamada (1 a 25 nas sondas de
        // teste/fluxo-entrada.jsonl, contra centenas no `result`), não o final. A saída do turno vem do `resumo`.
        if (m) { const { saida: _parcial, ...uso } = usoDe(e.message?.usage); saida.push({ tipo: "modelo", fase: "fim", id: m.id, desde: m.desde, ms: Math.max(0, agora() - m.desde), ...uso }); }
      }
    } else if (e.type === "user") {
      for (const b of blocos) {
        if (b?.type !== "tool_result") continue;
        const a = abertos.get(b.tool_use_id);
        if (!a) continue;
        abertos.delete(b.tool_use_id);
        const conteudo = DO_WHATSAPP.test(a.nome) ? "" : EH_PERGUNTAR.test(a.nome) ? semNotaDaResposta(saidaDe(b.content)) : saidaDe(b.content);
        const anotei = b.is_error !== true ? anoteiDaSaida(a.nome, conteudo) : null;
        const fim = agora();
        if (!e.parent_tool_use_id) { ferramentas++; if (b.is_error === true) erros++; marco = fim; }
        // O agente chamado perguntou a outros: o caminho vai no detalhe, depois do pedido (como em ops/agente/passos.mjs).
        const trilha = EH_PERGUNTAR.test(a.nome) && b.is_error !== true ? trilhaDaSaida(conteudo) : "";
        saida.push({ tipo: "passo", fase: "fim", id: b.tool_use_id, tool: "", rotulo: a.rotulo, ...(trilha ? { detalhe: [a.detalhe, trilha].filter(Boolean).join(" · ") } : {}), desde: a.desde, ms: Math.max(0, fim - a.desde), ok: b.is_error !== true, saida: conteudo, ...(anotei ? { anotei } : {}) });
      }
    } else if (e.type === "rate_limit_event") {
      const i = e.rate_limit_info;
      if (i?.unifiedWindows) {
        janelas ??= {};
        for (const [de, para] of JANELAS) {
          const j = janelaValida(i.unifiedWindows[de]);
          if (j) janelas[para] = j;
        }
      }
      if (i?.status === "rejected") limite = { tipo: typeof i.rateLimitType === "string" ? i.rateLimitType : null, voltaEm: Number.isFinite(i.resetsAt) ? i.resetsAt * 1000 : null };
    } else if (e.type === "result") {
      final = e;
      if (e.is_error !== true && falaDoTurno !== null) falas.push(falaDoTurno);
      falaDoTurno = null;
      if (e.api_error === "usage_limit_reached") limite ??= { tipo: null, voltaEm: null };
      if (trace) saida.push(resumoDe(e, { chamadas: modelos.size, ferramentas, erros, gasto: turnos ? null : gastoDe(e.modelUsage) }));
      if (turnos) { const falas = pendentes.splice(0); saida.push({ tipo: "turno", texto: e.is_error === true ? "" : falas.at(-1) ?? "" }); modelos.clear(); ferramentas = 0; erros = 0; }
    }
    return saida;
  }
  // `texto` é o do `result`; se o fluxo morreu antes dele, a última fala do Claude. `gasto`: os tokens do processo inteiro, somados
  // de todos os modelos do `modelUsage` do último `result` (o Claude Code o acumula no processo); null sem ele.
  function resultado() {
    if (!final) return { texto: ultimoTexto, textos: [...textos], falas: [...falas], erro: null, sessao, custo: null, uso: null, gasto: null, completo: false, limite, janelas };
    // Sem `result` (ex.: --resume de sessão que não existe), o motivo vem em `errors[]`; o subtype sozinho não diz nada.
    const primeiroErro = Array.isArray(final.errors) ? final.errors.find((e) => typeof e === "string" && e.trim()) : null;
    const erro = final.is_error === true ? String(final.result || primeiroErro || final.subtype || "o Claude Code terminou com erro").slice(0, 500) : null;
    // Sem usage nas chamadas: o do `result` só vale com uma chamada (com mais, é a soma delas). Senão contexto null, e quem
    // chamou procura no transcript (execucao.mjs).
    const u = usoDaChamada ?? (chamadas.size <= 1 ? final.usage : null) ?? {};
    const n = naoNegativo;
    const { contexto, cache } = contextoECache(u);
    // A janela é a que o próprio Claude Code informa por modelo (Opus 5.5 = 1M); sem ela, 1M, a dos modelos atuais. O medidor
    // mostra onde a conversa compacta: min(janela, 400 mil), o mesmo ponto do CLAUDE_CODE_AUTO_COMPACT_WINDOW.
    const janelasDeContexto = Object.values(final.modelUsage ?? {}).map((m) => n(m?.contextWindow)).filter((v) => v);
    const janela = janelaAteCompactar(janelasDeContexto.length ? Math.max(...janelasDeContexto) : 1_000_000);
    return {
      texto: typeof final.result === "string" ? final.result : ultimoTexto, textos: [...textos], falas: [...falas], erro, sessao: final.session_id ?? sessao, limite: erro ? limite : null, janelas,
      custo: n(final.total_cost_usd), uso: { contexto, janela, cache },
      gasto: gastoDe(final.modelUsage), completo: true,
    };
  }
  return { linha, resultado, sessao: () => sessao };
}
