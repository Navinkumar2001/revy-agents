// A linha por resposta (turnos.mjs) do que roda no gateway (OpenClaw). O plugin (ops/agente/plugin/index.js) chama daqui em cada
// gancho; nada disto é esperado por ele, e nenhum texto fica guardado: do pedido sai só a marca de quem pediu, e do erro do
// provedor só a palavra do motivo.
//
// O que o OpenClaw 2026.9.6 dá (conferido no pacote dele):
// - `llm_input`, `agent_end` e `llm_output` vêm uma vez por tentativa, nessa ordem; a nova tentativa da mesma resposta (outro
//   modelo, resposta vazia) tem o mesmo runId. Por isso a linha espera um pouco antes de ser gravada: uma resposta, uma linha.
// - `agent_end` com success false e sem `error` é turno cortado: pela pessoa ou pelo tempo. O Parar do painel chega como evento
//   `lifecycle` com status "cancelled"; o "/stop" do Telegram e do WhatsApp não diz nada, e quem o denuncia é a mensagem que
//   acabou de chegar na mesma conversa. Sem nenhum dos dois, foi o prazo.
import { custoDaChamada, estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { agenteDaEntrada, ehRevyChamada, idDaEntrada, pessoaDaEntrada } from "../agente/agentes.mjs";
import { chaveDaSessao, sessaoDelegada } from "../agente/delegacao.mjs";
import { lerPassos, ultimaResposta } from "../agente/passos.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { FRASES, criarColetor, motivoDaFalha, registrarTurno, tokensDoUso, turnosDe } from "./turnos.mjs";

export const ESPERA_DA_RESPOSTA_MS = 3_000;
// O OpenClaw espera até 15 s entre a falha e a tentativa seguinte.
export const ESPERA_DA_FALHA_MS = 20_000;
const MENSAGEM_QUE_PAROU_MS = 10_000;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DO_PAINEL = new RegExp(`^agent:[^:]+:explicit:(${UUID})$`, "i");
const conversaDaChave = (chave) => DO_PAINEL.exec(String(chave ?? ""))?.[1]?.toLowerCase() ?? null;
const DO_MENSAGEIRO = /^agent:[^:]+:(telegram|whatsapp):/i;

// O pedido que não é fala de ninguém começa com um recado fixo do painel ou do timer. Os textos moram em quem os manda
// (contexto-da-conversa.mjs, agente.mjs, apresentacao.mjs, meio-do-turno.mjs, crons.mjs, rodada.mjs); o teste daqui os confere.
const MARCAS = [
  ["avulsa", /^\[Painel: tarefa avulsa, fora de qualquer conversa\./m],
  ["sistema", /^\[Painel: (?:o dono vai continuar esta conversa numa conversa nova|você respondeu ao dono\. Agora siga o trabalho|o dono te perguntou no meio do trabalho e você não respondeu|o dono [^\n]{1,200} acabou de criar você e abriu a primeira conversa)/m],
  ["rotina", /^(?:\[[^\]\n]{0,60}\] )?\[Execução (?:agendada|disparada)/m],
];
export const marcaDoPedido = (texto) => MARCAS.find(([, re]) => re.test(String(texto ?? "")))?.[0] ?? null;

/**
 * Por onde a resposta foi pedida: { canal, conversa, rotina }. `chave`, `gatilho` e `job` vêm do contexto do gateway; `vinculo`
 * é a rotina presa à sessão (ops/aprovacao/rotinas.mjs), ou null.
 */
export function origemDoTurno({ raiz, entrada, sessao, chave, canalDoCtx, gatilho, job, marca, vinculo }) {
  const pessoa = pessoaDaEntrada(entrada), conversa = conversaDaChave(chave);
  let cadastrada = true;
  try { cadastrada = Object.hasOwn(lerPessoas(raiz), pessoa); } catch { /* cadastro ilegível: segue pela chave */ }
  // A reflexão da noite e os perfis de teste de skill não são de ninguém.
  if (!cadastrada || marca === "avulsa") return { canal: "sistema", conversa: null };
  if (marca === "sistema" || gatilho === "heartbeat") return { canal: "sistema", conversa };
  // Chamado por outro agente ou ajudante: a conversa é a da pessoa, de onde a corrente saiu.
  if (ehRevyChamada(entrada) || /^agent:[^:]+:subagent:/i.test(String(chave ?? "")) || sessaoDelegada(raiz, entrada, sessao)) return { canal: "agente", conversa: conversaDaChave(chaveDaSessao(raiz, entrada, sessao)) };
  if (vinculo || job || gatilho === "cron" || marca === "rotina") return { canal: "rotina", conversa, rotina: vinculo?.cron ?? null };
  const canal = conversa ? "painel" : DO_MENSAGEIRO.exec(String(chave ?? ""))?.[1]?.toLowerCase() ?? (/^(telegram|whatsapp)$/i.test(String(canalDoCtx ?? "")) ? String(canalDoCtx).toLowerCase() : "painel");
  return { canal, conversa };
}

const nomeDoModelo = (m) => (typeof m?.provider === "string" && typeof m?.model === "string" && m.provider && m.model ? `${m.provider}/${m.model}` : null);
const total = (u) => (u ? u.entrada + u.saida + u.cacheLido + u.cacheEscrito : 0);
const juntar = (a, b) => (!a ? b : !b ? a : Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));

// Tokens e custo das respostas do modelo desde `desde`, somados como na aba Uso (ops/operacao/consumo.mjs).
function gastoDasMensagens(mensagens, desde, modelo) {
  let tokens = null, custo = null;
  for (const m of Array.isArray(mensagens) ? mensagens : []) {
    if (m?.role !== "assistant" || !Number.isFinite(m.timestamp) || m.timestamp < desde || !m.usage) continue;
    tokens = juntar(tokens, tokensDoUso(m.usage));
    const c = custoDaChamada(nomeDoModelo(m) ?? modelo, m.usage);
    if (c !== null) custo = (custo ?? 0) + c;
  }
  return { tokens, custo };
}

const FORA_DO_AR = /gateway (?:not reachable|is still starting|starting)|gateway não respondeu|ECONNREFUSED/i;
/**
 * A pergunta que o gateway não chegou a abrir (fora do ar, reiniciando): o plugin não viu nada, e quem perguntou grava a falha.
 * `pos`: o tamanho do arquivo de passos antes da pergunta; se o plugin escreveu depois dele, a linha é a do plugin e nada é
 * gravado aqui. A rotina que não rodou não abre conversa. `espera`: folga para ele terminar de escrever. `erro` só escolhe o motivo; a `frase` é a que a pessoa viu.
 */
export async function registrarSemGateway({ raiz, estado = estadoDoOpenClaw(), pessoa, agente, sessao, desde, pos = 0, pedido = "", rotina = null, modelo = null, erro, frase = null, espera = 0, agora = Date.now() }) {
  try {
    if (!turnosDe(raiz)) return false;
    if (espera) await new Promise((r) => { setTimeout(r, espera).unref?.(); });
    if (lerPassos(estado, sessao, pos ?? 0).eventos.some((e) => ["inicio", "fim", "resumo"].includes(e.tipo))) return false;
    const entrada = idDaEntrada(pessoa, agente), motivo = FORA_DO_AR.test(String(erro ?? "")) ? "conexao" : motivoDaFalha(erro);
    const origem = rotina ? { canal: "rotina", conversa: null, rotina } : origemDoTurno({ raiz, entrada, sessao, chave: `agent:${entrada}:explicit:${sessao}`, marca: marcaDoPedido(pedido) });
    return await registrarTurno(raiz, { quando: desde, pessoa, agente: agenteDaEntrada(entrada), ...origem, motor: "openclaw", modelo, sessao, duracaoMs: Math.max(0, agora - desde), resultado: "falhou", motivo, erro: frase ?? FRASES[motivo] });
  } catch { return false; }
}

/**
 * `vinculoDaSessao(sessao)`: a rotina que o timer prendeu à sessão, do banco. `registrar` e `esperar` são trocados nos testes.
 */
export function criarTurnosDoGateway({ raiz, registrar = (t) => registrarTurno(raiz, t), vinculoDaSessao = async () => null, agora = Date.now, esperar = (fn, ms) => { const r = setTimeout(fn, ms); r.unref?.(); return () => clearTimeout(r); } }) {
  const vivos = new Map(); // sessão -> resposta em curso
  const seguros = new Map(); // run -> resposta acabada, esperando para ver se o mesmo run tenta de novo
  const chegadas = new Map(); // chave da conversa -> hora da última mensagem da pessoa
  const sozinho = (fn) => (...a) => { try { return fn(...a); } catch { return undefined; } }; // observar nunca derruba o turno

  function novo(sessao, ctx, { quando, prompt, modelo = null }) {
    const entrada = String(ctx.agentId ?? "");
    const marca = marcaDoPedido(prompt);
    // A rotina é procurada já: o timer solta o vínculo quando ela acaba. Quem grava espera por isto; o turno, não.
    const vinculo = marca && marca !== "rotina" ? Promise.resolve(null) : Promise.resolve().then(() => vinculoDaSessao(sessao)).catch(() => null);
    return {
      quando, sessao, entrada, run: ctx.runId ?? null, modelo, coletor: criarColetor({ inicio: quando }), vinculo, ok: true, fim: null,
      ctx: { chave: ctx.sessionKey, canalDoCtx: ctx.messageProvider ?? ctx.channel, gatilho: ctx.trigger, job: ctx.jobId, marca },
      daTentativa: null, custoDaTentativa: null, dasMensagens: { tokens: null, custo: null },
    };
  }
  const doRun = (run) => (run ? seguros.get(run)?.turno ?? [...vivos.values()].find((t) => t.run === run) ?? null : null);

  async function gravar(t) {
    const { tokens, custo } = total(t.dasMensagens.tokens) >= total(t.daTentativa) ? t.dasMensagens : { tokens: t.daTentativa, custo: t.custoDaTentativa };
    const { canal, conversa, rotina = null } = origemDoTurno({ raiz, entrada: t.entrada, sessao: t.sessao, ...t.ctx, vinculo: await t.vinculo });
    // Na rotina não há ninguém para parar: quem corta é o prazo do timer.
    const semGente = t.parado && canal === "rotina", resultado = t.ok ? "ok" : t.parado && !semGente ? "parado" : "falhou";
    const motivo = resultado !== "falhou" ? null : semGente ? "tempo" : t.motivo ?? "outro";
    const duracaoMs = Math.max(0, t.fim - t.quando);
    return registrar({
      quando: t.quando, pessoa: pessoaDaEntrada(t.entrada), agente: agenteDaEntrada(t.entrada), canal, motor: "openclaw", modelo: t.modelo, sessao: t.sessao, conversa, rotina, duracaoMs,
      // Modelo que não manda o texto aos poucos: ele aparece inteiro no fim.
      primeiraMs: t.coletor.primeira() ?? (resultado === "ok" ? duracaoMs : null), ...(tokens ?? t.coletor.tokens() ?? {}), custo, ferramentas: t.coletor.ferramentas(), resultado, motivo, erro: motivo && (t.frase ?? FRASES[motivo]),
    });
  }
  const guardar = (t) => { Promise.resolve().then(() => gravar(t)).catch(() => {}); };

  // Por que não deu certo, do que o gateway disse: a palavra fica, o texto não.
  function lerFalha(t, ev) {
    const ultima = ultimaResposta(ev.messages);
    const desta = ultima && !(ultima.timestamp < t.quando) ? ultima : null;
    t.ok = ev.success !== false && desta?.stopReason !== "error" && desta?.stopReason !== "aborted";
    if (t.ok) { t.motivo = null; return; }
    const texto = ev.error || (desta?.stopReason === "error" ? desta.errorMessage || "LLM request failed" : "");
    if (texto) { t.motivo = motivoDaFalha(texto); return; }
    const chegou = chegadas.get(t.ctx.chave) ?? 0;
    if (!t.motivo && chegou > t.quando && agora() - chegou < MENSAGEM_QUE_PAROU_MS) t.parado = true;
    t.motivo ??= "tempo";
  }

  return {
    // Começo da resposta (llm_input). `quando` é a hora da linha `inicio` dos passos: a tela acha os passos por ela.
    abrir: sozinho((sessao, ctx, ev, quando = agora()) => {
      const modelo = nomeDoModelo(ev), seguro = ctx.runId ? seguros.get(ctx.runId) : null;
      if (seguro) {
        seguro.soltar(); seguros.delete(ctx.runId);
        Object.assign(seguro.turno, { modelo: modelo ?? seguro.turno.modelo, motivo: null, fim: null });
        vivos.set(sessao, seguro.turno);
        return;
      }
      vivos.set(sessao, novo(sessao, ctx, { quando, prompt: ev?.prompt, modelo }));
    }),
    passo: sozinho((sessao, evento, t = agora()) => { vivos.get(sessao)?.coletor.evento(evento, t); }),
    barrou: sozinho((sessao, id) => { vivos.get(sessao)?.coletor.barrou(id); }),
    // llm_output: o `usage` da tentativa inteira e o modelo que de fato respondeu.
    saida: sozinho((sessao, ev) => {
      const t = vivos.get(sessao);
      if (!t) return;
      t.modelo = nomeDoModelo(ev) ?? t.modelo;
      const uso = tokensDoUso(ev?.usage) ? ev.usage : ev?.lastAssistant?.usage, tokens = tokensDoUso(uso);
      if (!tokens) return;
      t.daTentativa = juntar(t.daTentativa, tokens);
      const c = custoDaChamada(t.modelo, uso);
      if (c !== null) t.custoDaTentativa = (t.custoDaTentativa ?? 0) + c;
    }),
    // agent_end: lê o que precisa das mensagens e não as guarda. Sem começo (o pedido caiu antes de ir ao modelo), abre aqui.
    acabou: sozinho((sessao, ctx, ev) => {
      let t = vivos.get(sessao);
      if (!t) {
        if (ctx.runId && seguros.has(ctx.runId)) return;
        t = novo(sessao, ctx, { quando: agora() - (Number.isFinite(ev.durationMs) && ev.durationMs > 0 ? Math.round(ev.durationMs) : 0) });
        vivos.set(sessao, t);
      }
      lerFalha(t, ev);
      t.modelo ??= nomeDoModelo(ultimaResposta(ev.messages));
      t.dasMensagens = gastoDasMensagens(ev.messages, t.quando, t.modelo);
    }),
    // A linha `fim` foi gravada: a resposta acabou, a menos que o mesmo run tente de novo.
    fechar: sozinho((sessao, fim = agora()) => {
      const t = vivos.get(sessao);
      if (!t) return;
      vivos.delete(sessao);
      t.fim = fim;
      if (!t.run) return guardar(t);
      const soltar = esperar(() => { seguros.delete(t.run); guardar(t); }, t.ok ? ESPERA_DA_RESPOSTA_MS : ESPERA_DA_FALHA_MS);
      seguros.set(t.run, { turno: t, soltar });
    }),
    // Evento `lifecycle` do run: quem cortou (a pessoa, o tempo, o gateway reiniciando) e o erro que o OpenClaw mostrou.
    ciclo: sozinho((ev) => {
      const d = ev?.data, t = ev?.stream === "lifecycle" ? doRun(ev.runId) : null;
      if (!t || !d) return;
      if (d.stopReason === "restart") t.motivo = "outro";
      else if (d.stopReason === "timeout" || d.timeoutPhase) t.motivo = "tempo";
      else if (d.status === "cancelled") t.parado = true;
      else if (d.phase === "error" && typeof d.error === "string" && !t.motivo) t.motivo = motivoDaFalha(d.error);
    }),
    // Mensagem da pessoa no Telegram ou no WhatsApp: só a hora, para saber se foi ela que cortou o turno em curso.
    chegou: sozinho((chave) => {
      if (typeof chave !== "string" || !chave) return;
      chegadas.delete(chave); chegadas.set(chave, agora());
      if (chegadas.size > 200) chegadas.delete(chegadas.keys().next().value);
    }),
    // O gasto do dia acabou: a pessoa recebe a frase fixa e o modelo nem é chamado (before_agent_reply).
    teto: sozinho((sessao, ctx, ev, frase) => {
      const quando = agora(), t = novo(sessao, ctx, { quando, prompt: ev?.cleanedBody });
      guardar(Object.assign(t, { fim: quando, ok: false, motivo: "teto", frase }));
    }),
  };
}
