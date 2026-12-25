// Passos do agente: o que o plugin (ops/agente/plugin) escreve a cada tool e o painel lê. Aqui fica a
// regra; o plugin só liga aos ganchos do gateway. No Telegram não há aviso de tarefa longa: só o agente
// manda mensagem (o aviso saía pelo CLI e chegava depois da resposta, teste de 24 out 2026).
//
// Eventos vão para <estado>/passos/<sessão>.jsonl, uma linha cada. Os passos levam argumentos e
// resultado da tool (detalhe, saida) e o texto entre passos (texto); registrarPasso mascara segredos
// e corta cada campo antes de gravar. O pensamento do modelo vai inteiro, mas o painel é a única
// tela que lê esses arquivos. O pedido de aprovação
// (ops/aprovacao/aprovacao.mjs) leva o resumo do cartão, como para quem e assunto, e nunca campo de segredo.
import { appendFileSync, closeSync, mkdirSync, openSync, readSync, rmSync, statSync, truncateSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { mascarar, segredosPadrao } from "../comum/mascara.mjs";
import { nomeDoModelo } from "./ajudantes.mjs";
import { semNotaDaResposta } from "./fala-de-agente.mjs";
import { alvoDaAcao } from "../aprovacao/destinos-do-cartao.mjs";
import { DO_WHATSAPP, ENVIO_WHATSAPP } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { ROTULO_ENVIAR, ROTULO_LER } from "../conexoes/whatsapp-pessoal/rastro.mjs";

export const MAX_ARQUIVO = 256 * 1024;
export const MAX_PENSAMENTO = 8000;
export const MAX_DETALHE = 300;
export const MAX_SAIDA = 4096; // bytes, do fim
export const MAX_TEXTO = 8000;

// [padrão do nome da tool, frase em português comum]. A primeira que casar vale. A frase vai para o cartão do chat
// (site/publico/cartao.mjs tem a mesma lista com a fonte de cada uma); nome de tool e argumento ficam só no detalhe.
// As tools do brain chegam como brain_<pessoa>__<nome> (ou brain__<nome>).
const BRAIN = (nomes) => new RegExp(`^brain_[a-z0-9-]*__?(${nomes})$`, "i");
// A tool `aprender`: no gateway é brain_<pessoa>__aprender; no Claude Code, mcp__memoria__aprender.
export const EH_APRENDER = /^(?:mcp__)?(?:brain_[a-z0-9-]*__?|memoria__)aprender$/i;
const ROTULOS = [
  [ENVIO_WHATSAPP, ROTULO_ENVIAR],
  [DO_WHATSAPP, ROTULO_LER],
  [BRAIN("perguntar_ao_agente"), "Perguntando a um agente"],
  [/^(?:mcp__)?equipe__perguntar_ao_agente$/i, "Perguntando a um agente"],
  [/prospeccao_agente__buscar$/i, "Buscando lojas no Maps"],
  [/prospeccao_agente__rascunho_/i, "Escrevendo um rascunho"],
  [/prospeccao_agente__pesquisar_nicho$/i, "Pesquisando o nicho"],
  [/prospeccao_agente__/i, "Olhando a prospecção"],
  [/prospeccao_pedir/i, "Pedindo à prospecção"],
  [/prospeccao_estado/i, "Olhando a prospecção"],
  [/^tool_(search|describe)$/i, "Procurando a ferramenta"],
  [/(gerar|criar|exportar).*(pdf|docx|xlsx|pptx|html|arquivo|relatorio)|^(pdf|docx|xlsx|pptx)/i, "Gerando o arquivo"],
  [BRAIN("ler|ler_documento|listar|buscar"), "Lendo as anotações"],
  [/^memory/i, "Lendo as anotações"],
  [BRAIN("rodar"), "Rodando um comando"],
  [BRAIN("crons"), "Olhando os lembretes"],
  [/^read$/i, "Lendo arquivos"],
  [BRAIN("recusou_skill"), "Anotando que não quer a skill"],
  [/propor_?(skill|script)/i, "Propondo uma skill"],
  [EH_APRENDER, "Anotando uma preferência"],
  [BRAIN("propor\\w*|anotar_log|registrar_falha"), "Anotando"],
  [/^write$|^edit$|^apply_patch$/i, "Editando arquivos"],
  [/web_search/i, "Pesquisando na web"],
  [/web_fetch/i, "Lendo uma página"],
  [/(gmail|outlook).*(send|reply)/i, "Mandando o e-mail"],
  [/gmail|outlook/i, "Lendo o e-mail"],
  [/calendar.*(create|insert|update|patch|quick_add|move)/i, "Mexendo na agenda"],
  [/calendar/i, "Olhando a agenda"],
  [/github.*(create|update|merge|push|comment|delete|add)/i, "Mexendo no GitHub"],
  [/github/i, "Olhando o GitHub"],
  [/linear/i, "Olhando o Linear"],
  [/linkedin/i, "Olhando o LinkedIn"],
  [/drive|docs|sheets|slides/i, "Olhando o Drive"],
  [/^exec$|^bash$|^process$/i, "Rodando um comando"],
  [/^sessions_spawn$/, "Delegando uma parte"],
  [/^agents_wait$/, "Esperando as partes"],
  [/browser|playwright/i, "Usando o navegador"],
];
// As frases acima, sem repetir: a lista fechada do registro de respostas (ops/observabilidade/turnos.mjs).
export const ROTULOS_DAS_TOOLS = [...new Set(ROTULOS.map(([, rotulo]) => rotulo))];

// "Anotei: <texto>": a primeira linha que a tool `aprender` devolve quando gravou. O painel mostra isso na mensagem; vem do dado da
// ferramenta, não do que o modelo escreve. Recusa e repetição não começam assim.
export function anoteiDaSaida(nome, saida) {
  if (!EH_APRENDER.test(String(nome ?? ""))) return null;
  const m = /^Anotei: (.+)$/m.exec(String(saida ?? "").split("\n")[0]);
  return m ? m[1].slice(0, 300) : null;
}

// perguntar_ao_agente: o rótulo da conversa diz a quem o agente perguntou; o pedido vai no detalhe e a resposta na saída.
// No gateway é brain_<pessoa>__perguntar_ao_agente; no Claude Code, mcp__equipe__perguntar_ao_agente.
const EH_DELEGACAO = new RegExp(`${BRAIN("perguntar_ao_agente").source}|^(?:mcp__)?equipe__perguntar_ao_agente$`, "i");
// Quem o agente chamado chamou pelo caminho: a última linha da resposta (delegacao.mjs, linhaDaTrilha), "(Pelo caminho: ...)".
export function trilhaDaSaida(saida) {
  return /\n\n\(Pelo caminho: (.+)\.\)\s*$/.exec(String(saida ?? ""))?.[1] ?? "";
}
const nomeCurto = (nome) => String(nome ?? "").replace(/[^\w.:-]/g, "").slice(0, 60) || "tool";

export function rotuloDaTool(nome) {
  const n = String(nome ?? "");
  for (const [padrao, rotulo] of ROTULOS) if (padrao.test(n)) return rotulo;
  return "Trabalhando";
}

// O nome do arquivo de passos de uma sessão, sem a extensão: também a coluna `sessao` do registro de respostas.
export const nomeDoArquivo = (sessao) => String(sessao).replace(/[^\w-]/g, "_").slice(0, 80);
const arquivoDe = (estado, sessao) => join(estado, "passos", `${nomeDoArquivo(sessao)}.jsonl`);
// O texto que o Claude Code ainda está escrevendo (evento `parcial`, sempre o acumulado inteiro): só o último fica, num
// arquivo ao lado, para o .jsonl não crescer a cada pedaço. Qualquer outro evento o apaga; as leituras o põem no fim.
const parcialDe = (estado, sessao) => arquivoDe(estado, sessao).replace(/\.jsonl$/, ".parcial.json");
const comParcial = (estado, sessao, r) => {
  const p = lerJson(parcialDe(estado, sessao));
  return p?.tipo === "parcial" ? { ...r, eventos: [...r.eventos, p] } : r;
};

// Últimos `max` bytes de UTF-8, sem partir um caractere no meio.
function fimEmBytes(texto, max) {
  const buf = Buffer.from(texto, "utf8");
  if (buf.length <= max) return texto;
  let ini = buf.length - max;
  while (ini < buf.length && (buf[ini] & 0xc0) === 0x80) ini++;
  return buf.subarray(ini).toString("utf8");
}

// Mascara primeiro e só depois corta: um segredo na beira do corte não deixa pedaço.
function limpar(evento, segredos) {
  const e = { ...evento };
  if (typeof e.rotulo === "string") e.rotulo = mascarar(e.rotulo, segredos).slice(0, 200); // o rótulo carrega o comando
  if (typeof e.detalhe === "string") e.detalhe = mascarar(e.detalhe, segredos).slice(0, MAX_DETALHE);
  if (typeof e.saida === "string") e.saida = fimEmBytes(mascarar(e.saida, segredos), MAX_SAIDA);
  if (typeof e.texto === "string") e.texto = mascarar(e.texto, segredos).slice(0, MAX_TEXTO);
  if (typeof e.pensamento === "string") e.pensamento = mascarar(e.pensamento, segredos).slice(0, MAX_TEXTO);
  if (typeof e.anotei === "string") e.anotei = mascarar(e.anotei, segredos).slice(0, 300);
  return e;
}

// Grava uma linha. Falha de disco nunca pode derrubar o turno do agente.
export function registrarPasso(estado, sessao, evento, { agora = Date.now(), segredos } = {}) {
  if (!sessao) return;
  try {
    evento = limpar(evento, segredos ?? segredosPadrao());
    const arquivo = arquivoDe(estado, sessao);
    mkdirSync(join(estado, "passos"), { recursive: true });
    if (evento.tipo === "parcial") return gravarAtomico(parcialDe(estado, sessao), JSON.stringify({ t: agora, ...evento }));
    rmSync(parcialDe(estado, sessao), { force: true });
    if (evento.tipo === "inicio") { try { if (statSync(arquivo).size > MAX_ARQUIVO) truncateSync(arquivo, 0); } catch { /* ainda não existe */ } }
    appendFileSync(arquivo, JSON.stringify({ t: agora, ...evento }) + "\n");
  } catch { /* sem passos, o painel só mostra "digitando" */ }
}

// O texto que o modelo ainda está escrevendo no gateway (OpenClaw). O plugin ouve api.runtime.events.onAgentEvent: os eventos
// `assistant` trazem em `data.text` o acumulado da mensagem atual. Vira `parcial`, como no Claude Code (ops/claude-code/fluxo.mjs),
// no máximo um a cada `intervalo` ms e sem relógio: só grava quando chega texto, então nada sai depois do `fim`.
// `fechar(sessao)` (antes de uma tool): o que já foi escrito vira "texto entre passos" e quem chama grava o `texto`.
// `encerrar(sessao)` (fim do turno): o que ainda chegar dessa sessão fica de fora até `abrir` (o turno seguinte).
// `pensou(sessao, texto)`: o raciocínio que o modelo ainda está escrevendo (eventos `thinking`, o acumulado). Vai no mesmo
// arquivo do parcial, em `pensamento`, só enquanto a resposta não começou: o painel o mostra no lugar do pensamento até o
// evento `pensamento` do fim da chamada chegar com o texto inteiro.
export const INTERVALO_PARCIAL = 150;

// O texto cru do modelo (remendo do texto ao vivo, ops/agente/openclaw-remendo.mjs) ainda não passou pelos filtros do OpenClaw:
// tag de raciocínio (<think>, <thinking>...) e marcação de tool do DeepSeek (<｜DSML｜...). Ao vivo sai só o que vem antes da
// primeira, e também um "<" no fim que ainda pode virar uma delas. A resposta final, limpa, entra no lugar.
const TAG_CRUA = /<\s*\/?\s*(?:(?:antml|mm):)?(?:think|thinking|thought|reasoning|internal|antthinking)\b|<\s*[|｜]/i;
export function textoCruVisivel(texto) {
  let t = String(texto ?? "");
  const m = TAG_CRUA.exec(t);
  if (m) t = t.slice(0, m.index);
  const aberta = t.lastIndexOf("<");
  if (aberta !== -1 && !t.includes(">", aberta) && t.length - aberta <= 24) t = t.slice(0, aberta);
  return t;
}
export function criarParciais({ gravar, agora = Date.now, intervalo = INTERVALO_PARCIAL } = {}) {
  const abertos = new Map(); // sessão -> { texto, em }
  const encerradas = new Set();
  return {
    abrir(sessao) { encerradas.delete(sessao); abertos.delete(sessao); },
    escreveu(sessao, texto) {
      if (!sessao || typeof texto !== "string" || encerradas.has(sessao)) return;
      const a = abertos.get(sessao) ?? { texto: "", em: -Infinity };
      if (texto === a.texto) return; // o mesmo acumulado por dois caminhos (o evento do fim e o remendo): uma vez só
      a.texto = texto.slice(0, MAX_TEXTO);
      abertos.set(sessao, a);
      const t = agora();
      if (!a.texto.trim() || t - a.em < intervalo) return;
      a.em = t;
      gravar(sessao, { tipo: "parcial", texto: a.texto });
    },
    pensou(sessao, texto) {
      if (!sessao || typeof texto !== "string" || !texto.trim() || encerradas.has(sessao)) return;
      const a = abertos.get(sessao) ?? { texto: "", em: -Infinity };
      abertos.set(sessao, a);
      if (a.texto.trim()) return; // a resposta já está aparecendo: ela fica na tela
      const t = agora();
      if (t - a.em < intervalo) return;
      a.em = t;
      gravar(sessao, { tipo: "parcial", texto: "", pensamento: texto.slice(0, MAX_TEXTO) });
    },
    fechar(sessao) {
      const a = abertos.get(sessao);
      abertos.delete(sessao);
      return a?.texto.trim() ? a.texto.trim() : "";
    },
    encerrar(sessao) { abertos.delete(sessao); encerradas.add(sessao); },
  };
}

// Só o nome da skill, nunca o caminho nem o conteúdo lido. Serve para o painel
// mostrar "Usando a skill <nome>" e para o runner provar o roteamento.
function skillLida(toolName, params) {
  if (!/^(brain(_[a-z0-9-]+)?__ler|read)$/i.test(String(toolName ?? ""))) return null;
  return String(params?.caminho ?? params?.path ?? "").match(/^Skills\/([a-z0-9-]+)\/SKILL\.md$/)?.[1] ?? null;
}

const MAX_DETALHE_BRUTO = 4096; // só limita memória; o corte de verdade é do registrarPasso
const MAX_SAIDA_BRUTA = 64 * 1024;
const txt = (v) => (typeof v === "string" ? v : "");
const primeiraString = (p) => Object.values(p && typeof p === "object" ? p : {}).find((v) => typeof v === "string" && v.trim()) ?? "";

// Argumento principal de cada tool; "" quando não há (o rótulo cai no genérico).
// `modelo`: o da sessão; o ajudante herda dele quando a chamada não pede outro.
function detalheDe(nome, params, modelo) {
  const i = params && typeof params === "object" ? params : {};
  const n = String(nome ?? "");
  let d;
  if (/^(exec|process|bash)$/i.test(n)) d = txt(i.command) || txt(i.cmd);
  else if (/^(read|write|edit)$/i.test(n)) d = txt(i.path);
  else if (n === "web_fetch") d = txt(i.url);
  else if (n === "web_search") d = txt(i.query);
  else if (EH_APRENDER.test(n)) d = txt(i.texto);
  else if (EH_DELEGACAO.test(n)) d = txt(i.pedido);
  else if (n === "sessions_spawn") {
    // O modelo vai na frente: a linha do cartão corta o fim.
    const m = nomeDoModelo(txt(i.model) || modelo);
    d = [m, txt(i.label) || txt(i.task).split("\n")[0]].filter(Boolean).join(": ");
  } else if (n === "agents_wait" && Array.isArray(i.ids)) d = `${i.ids.length} ${i.ids.length === 1 ? "parte" : "partes"}`;
  else d = alvoDaAcao(n, i) || primeiraString(i) || n; // o rótulo já diz a ferramenta: o detalhe é só o argumento
  return d.slice(0, MAX_DETALHE_BRUTO);
}


function saidaDe(result) {
  if (result == null) return undefined;
  let t;
  if (typeof result === "string") t = result;
  else if (Array.isArray(result?.content)) t = result.content.filter((x) => x?.type === "text" && typeof x.text === "string").map((x) => x.text).join("\n");
  else { try { t = JSON.stringify(result) ?? ""; } catch { t = ""; } }
  return t.slice(-MAX_SAIDA_BRUTA);
}

// "2 de 3 partes voltaram", do resultado do agents_wait (AgentsWaitResult: completed, pending, errors); null se não se lê.
function esperaDe(result) {
  let r = result?.details;
  if (!Array.isArray(r?.completed)) { try { r = JSON.parse(saidaDe(result) ?? ""); } catch { return null; } }
  if (!Array.isArray(r?.completed)) return null;
  const total = r.completed.length + (Array.isArray(r.pending) ? r.pending.length : 0) + (Array.isArray(r.errors) ? r.errors.length : 0);
  return `${r.completed.filter((c) => c?.status === "done").length} de ${total} ${total === 1 ? "parte voltou" : "partes voltaram"}`;
}

// tool_call leva a tool de verdade em params.id ("mcp:composio:composio__GMAIL_SEND_EMAIL"): é ela que vale.
const toolDeDentro = (toolName, params) => (toolName === "tool_call" ? String(params?.id ?? "").split(":").pop() : "");

// Chamadas que o gancho de aprovação do plugin barrou esperando o "sim": não são falha. O fim delas (e o do tool_call que as
// envolve) leva `sim` com o id do pedido, e o painel mostra "esperando seu sim" no lugar de "falhou". A chave é o run e o
// nome da tool, a mesma do porteiro do plugin; o envelope acha a de dentro pelo nome dela. Uma chamada nova da mesma tool
// no mesmo run (`comecou`) apaga a marca antiga, e a marca vale só `validade` ms.
export function criarEsperas({ agora = Date.now, validade = 60_000 } = {}) {
  const marcas = new Map();
  const chave = (run, tool) => (run && tool ? `${run}:${tool}` : null);
  return {
    comecou(run, toolName) { if (toolName !== "tool_call") marcas.delete(chave(run, String(toolName ?? ""))); },
    barrou(run, toolName, id) {
      const k = chave(run, String(toolName ?? ""));
      if (!k || typeof id !== "string" || !id) return;
      const t = agora();
      for (const [x, m] of marcas) if (t - m.em > validade) marcas.delete(x);
      marcas.set(k, { id, em: t });
    },
    // O id do pedido se esta chamada (que acabou com erro) foi barrada esperando o sim; senão null.
    doFim(run, { toolName, params } = {}) {
      const k = chave(run, toolDeDentro(toolName, params) || String(toolName ?? ""));
      const m = k ? marcas.get(k) : null;
      if (!m || agora() - m.em > validade) return null;
      if (toolName === "tool_call") marcas.delete(k); // o envelope fecha depois da de dentro
      return m.id;
    },
  };
}

// `alvoDe(pedido)`: quem a delegação resolve ({ ok, nome } ou { ok: false, texto }); sem ele, o nome cru que o modelo escreveu.
// `agora`: a hora do fim (after_tool_call); com ela o fim leva `desde`, a hora em que o passo começou.
// `sim`: o id do pedido de aprovação, quando o gancho barrou a chamada esperando o "sim" (criarEsperas). Só vai no fim com erro.
export function eventoDeTool(fase, { toolName, toolCallId, durationMs, error, params, result }, { modelo, alvoDe, agora, sim } = {}) {
  const skill = skillLida(toolName, params);
  const dentro = toolDeDentro(toolName, params);
  const nome = dentro || String(toolName ?? "");
  const esperando = fase === "fim" && error && typeof sim === "string" && sim ? { sim } : {};
  // WhatsApp pessoal: o passo aparece, mas nem o pedido nem a conversa lida vão para o arquivo de passos.
  if (DO_WHATSAPP.test(nome)) return { tipo: "passo", fase, id: String(toolCallId ?? ""), tool: nomeCurto(toolName), rotulo: rotuloDaTool(nome), ...(fase === "inicio" ? {} : { ...duracaoDoPasso(durationMs, agora), ok: !error, ...esperando }) };
  // No envelope, o detalhe é a tool de dentro + o primeiro texto dos argumentos dela.
  const espera = fase === "fim" && nome === "agents_wait" && !error ? esperaDe(result) : null;
  const detalhe = espera ?? (dentro ? detalheDe(dentro, params?.args ?? params?.arguments ?? {}, modelo) : detalheDe(toolName, params, modelo));
  // Leitura de skill: só o nome da skill sai, nunca o caminho (nem no rótulo nem no detalhe).
  const util = !skill && detalhe && detalhe !== nome ? detalhe : "";
  const cru = EH_DELEGACAO.test(nome) ? txt(params?.agente).replace(/\s+/g, " ").trim().slice(0, 40) : "";
  let alvo = null;
  if (cru && alvoDe) { try { alvo = alvoDe(cru); } catch { /* sem resolver, vale o nome cru */ } }
  const recusada = cru && alvo?.ok === false;
  const quem = alvo?.ok ? String(alvo.nome ?? cru).slice(0, 40) : cru;
  const rotulo = recusada ? `Não consegui perguntar ao ${cru}` : quem ? `Perguntei ao ${quem}` : rotuloDaTool(nome);
  const motivo = recusada ? String(alvo.texto ?? "") : "";
  // Sem frase própria ("Trabalhando"), o nome da tool vai no detalhe: em "Ver passos" nada fica sem nome.
  const det = motivo || (!skill && rotulo === "Trabalhando" ? [nomeCurto(nome), util].filter(Boolean).join(" · ") : util);
  const base = { tipo: "passo", fase, id: String(toolCallId ?? ""), tool: nomeCurto(toolName), rotulo, ...(det ? { detalhe: det } : {}), ...(skill ? { skill } : {}) };
  if (fase === "inicio") return base;
  const saida = EH_DELEGACAO.test(nome) ? semNotaDaResposta(saidaDe(result)) : saidaDe(result);
  const anotei = !error ? anoteiDaSaida(nome, saida) : null;
  // O agente chamado perguntou a outros: o caminho vai no detalhe, depois do pedido ("pedido · Finanças perguntou ao Jurídico").
  const trilha = EH_DELEGACAO.test(nome) && !recusada ? trilhaDaSaida(saida) : "";
  const comTrilha = trilha ? { detalhe: [base.detalhe, trilha].filter(Boolean).join(" · ") } : {};
  return { ...base, ...comTrilha, ...duracaoDoPasso(durationMs, agora), ok: !error, ...esperando, ...(saida ? { saida } : {}), ...(anotei ? { anotei } : {}) };
}

// `ms` do passo e, com a hora do fim (`agora`), `desde`: a hora em que ele começou (epoch ms). Sem duração, só ms null.
function duracaoDoPasso(durationMs, agora) {
  if (!Number.isFinite(durationMs)) return { ms: null };
  const ms = Math.max(0, Math.round(durationMs));
  return { ms, ...(Number.isFinite(agora) ? { desde: agora - ms } : {}) };
}

// Tokens de uma chamada ao modelo, nos nomes do painel. Aceita o `usage` do OpenClaw (input, output, cacheRead, cacheWrite)
// e o da API da Anthropic (input_tokens...). Só entra número inteiro não negativo; tudo zero ou ausente vira {} (o DeepSeek
// pelo Claude Code manda o usage zerado: zero ali é "não medido", não "nada gasto").
const CAMPOS_DE_USO = [["entrada", "input", "input_tokens"], ["saida", "output", "output_tokens"], ["cacheLido", "cacheRead", "cache_read_input_tokens"], ["cacheEscrito", "cacheWrite", "cache_creation_input_tokens"]];
export function usoDe(u) {
  if (!u || typeof u !== "object") return {};
  const r = {};
  for (const [nome, ...chaves] of CAMPOS_DE_USO) {
    const v = chaves.map((c) => u[c]).find((x) => Number.isFinite(x) && x >= 0);
    if (v !== undefined) r[nome] = Math.round(v);
  }
  return Object.values(r).some((v) => v > 0) ? r : {};
}

// Mede um turno do gateway para o Trace do painel: cada chamada ao modelo (de llm_input a llm_output), as ferramentas e,
// no fim, o resumo. O que o gateway não entrega fica de fora: sem `usage` na resposta, a chamada vai sem tokens e o resumo
// também; custo nunca, porque no plano fixo o gateway só tem o preço de lista (ops/evals/usuario/rodar.mjs).
export function criarMedidor(agora = Date.now) {
  const inicio = agora(), soma = { entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0 };
  let n = 0, aberta = null, chamadas = 0, ferramentas = 0, erros = 0, comUso = false;
  return {
    modeloInicio() {
      aberta = { id: `modelo-${++n}`, desde: agora() };
      chamadas++;
      return { tipo: "modelo", fase: "inicio", id: aberta.id, desde: aberta.desde };
    },
    // `doEvento`: o `usage` do próprio llm_output (o total da tentativa). Só vale quando a resposta não traz o dela: há
    // provedor que não põe usage na mensagem, e o gateway ainda soma o da tentativa.
    modeloFim(ultima, doEvento) {
      if (!aberta) return null;
      const daResposta = usoDe(ultima?.usage), uso = Object.keys(daResposta).length ? daResposta : usoDe(doEvento), a = aberta;
      aberta = null;
      for (const [k, v] of Object.entries(uso)) { soma[k] += v; comUso = true; }
      return { tipo: "modelo", fase: "fim", id: a.id, desde: a.desde, ms: Math.max(0, agora() - a.desde), ...uso };
    },
    tool(ok) { ferramentas++; if (!ok) erros++; },
    aberta: () => aberta !== null,
    resumo() { return { tipo: "resumo", ms: Math.max(0, agora() - inicio), chamadas, ferramentas, erros, ...(comUso ? soma : {}) }; },
  };
}

// A última resposta do modelo nas mensagens que o agent_end traz (o histórico da sessão): é dela o `usage` da chamada que o
// llm_output não chegou a fechar.
export function ultimaResposta(mensagens) {
  return (Array.isArray(mensagens) ? mensagens : []).findLast((x) => x?.role === "assistant") ?? null;
}

// Blocos `text` da última resposta do modelo, juntos (sem thinking nem chamadas de tool).
export function textoDe(ultima) {
  if (typeof ultima?.content === "string") return ultima.content.trim();
  const blocos = Array.isArray(ultima?.content) ? ultima.content : [];
  return blocos.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text.trim()).filter(Boolean).join("\n");
}

// A resposta chamou alguma tool? Então o texto dela é "texto entre passos"; sem tool é a resposta final.
export const chamouTool = (ultima) => (Array.isArray(ultima?.content) ? ultima.content : []).some((b) => /^(tool_?use|tool_?call)$/i.test(String(b?.type ?? "")));

// O texto de raciocínio que o modelo devolveu, se devolveu: blocos "thinking" da última resposta.
export function pensamentoDe(ultima) {
  const blocos = Array.isArray(ultima?.content) ? ultima.content : [];
  const texto = blocos.filter((b) => b && (b.type === "thinking" || b.type === "reasoning") && typeof (b.thinking ?? b.text) === "string").map((b) => (b.thinking ?? b.text).trim()).filter(Boolean).join("\n\n");
  return texto.slice(0, MAX_PENSAMENTO);
}

// Print e PDF do navegador: com nome, o Playwright grava na pasta de arquivos de quem pediu
// (o cwd em ops/conexoes/navegador-mcp.mjs). Sem nome, cairia na pasta temporária dos snapshots, que o
// painel não mostra: ganha um nome com data. Um nome com pasta (".openclaw/tmp/x.png") cairia numa
// subpasta que o painel não mostra: fica só o nome.
export function arquivoDoNavegador({ toolName, params } = {}, agora = new Date()) {
  const tool = /^playwright__browser_(take_screenshot|pdf_save)$/.exec(String(toolName ?? ""));
  if (!tool) return undefined;
  const pedido = params?.filename;
  if (typeof pedido !== "string" || !pedido.trim()) {
    const quando = agora.toISOString().slice(0, 23).replace(/[:.]/g, "-");
    // Print sem nome é o print de acompanhamento (depois de uma ação com efeito): vai para arquivos/prints/.
    const nome = tool[1] === "pdf_save" ? `pagina-${quando}.pdf` : `prints/print-${quando}.${params?.type === "jpeg" ? "jpeg" : "png"}`;
    return { params: { ...params, filename: nome } };
  }
  const nome = pedido.split(/[\\/]/).pop().trim();
  return nome && nome !== pedido ? { params: { ...params, filename: nome } } : undefined;
}

// Print de acompanhamento que terminou bem: o painel mostra o mais novo como quadro ao vivo e guarda no histórico.
export function eventoDePrint({ toolName, params, error } = {}) {
  const nome = params?.filename;
  if (error || toolName !== "playwright__browser_take_screenshot" || typeof nome !== "string" || !/^prints\/print-[\w-]+\.(png|jpeg)$/.test(nome)) return null;
  return { tipo: "print", nome };
}

// Lê as linhas novas desde o byte `desde` (-1 = só diz onde o arquivo termina). Só linhas completas.
// Turno em andamento depois de um F5: os eventos desde o último `inicio` (lidos do fim do arquivo, até MAX_ARQUIVO) e a
// posição para continuar. Turno que já teve `fim` não devolve nada: não há o que retomar.
export function lerTurnoAtual(estado, sessao) {
  const arquivo = arquivoDe(estado, sessao);
  let tamanho;
  try { tamanho = statSync(arquivo).size; } catch { return { pos: 0, eventos: [] }; }
  const inicio = Math.max(0, tamanho - MAX_ARQUIVO), buf = Buffer.alloc(tamanho - inicio);
  const fd = openSync(arquivo, "r");
  try { readSync(fd, buf, 0, buf.length, inicio); } finally { closeSync(fd); }
  const fim = buf.lastIndexOf(10);
  if (fim < 0) return { pos: inicio, eventos: [] };
  const eventos = [];
  for (const linha of buf.subarray(0, fim).toString("utf8").split("\n")) {
    try { const e = JSON.parse(linha); if (e && typeof e === "object") eventos.push(e); } catch { /* linha torta ou cortada no começo */ }
  }
  let i = eventos.findLastIndex((e) => e.tipo === "inicio");
  if (i < 0 || eventos.slice(i).some((e) => e.tipo === "fim")) return { pos: inicio + fim + 1, eventos: [] };
  // O painel reiniciou no meio do turno e o retomou (site/servidor/retomar-chat.mjs grava `retomada` logo antes do `inicio`
  // do envio de novo): é o mesmo turno, e a página que abre agora vê os passos de antes também.
  // Sem `inicio` antes (o turno de antes do reinício não chegou a gravar o dele, ou saiu na limpeza), a linha da retomada
  // ainda entra: é ela que diz ao dono que o painel reiniciou.
  // `mais` (site/servidor/agente.mjs): o turno curto que responde à mensagem do meio segue o turno de antes, no mesmo bloco.
  while (i > 0 && eventos[i - 1].tipo === "mais") {
    const anterior = eventos.slice(0, i - 1).findLastIndex((e) => e.tipo === "inicio");
    if (anterior < 0) break;
    i = anterior;
  }
  while (i > 0 && eventos[i - 1].tipo === "retomada") {
    const anterior = eventos.slice(0, i - 1).findLastIndex((e) => e.tipo === "inicio");
    if (anterior < 0) { i -= 1; while (i > 0 && eventos[i - 1].tipo === "retomada") i -= 1; break; }
    i = anterior;
  }
  return comParcial(estado, sessao, { pos: inicio + fim + 1, eventos: eventos.slice(i) });
}

// Os turnos acabados da conversa (inicio..fim), do mais velho ao mais novo, para o Trace de resposta gravada sem passos
// (rotina, etapa da esteira). Lê o fim do arquivo (até MAX_ARQUIVO): turno mais velho que isso já saiu na limpeza do inicio.
// `abertos`: também o que nunca fechou (processo morto, tempo esgotado) e o que ainda roda, com `fim` null.
export function lerTurnos(estado, sessao, { limite = 40, abertos = false } = {}) {
  const arquivo = arquivoDe(estado, sessao);
  let tamanho;
  try { tamanho = statSync(arquivo).size; } catch { return []; }
  const inicio = Math.max(0, tamanho - MAX_ARQUIVO * 2), buf = Buffer.alloc(tamanho - inicio);
  const fd = openSync(arquivo, "r");
  try { readSync(fd, buf, 0, buf.length, inicio); } finally { closeSync(fd); }
  const turnos = [];
  let atual = null;
  const semFim = () => { if (abertos && atual) turnos.push({ desde: atual.desde, fim: null, eventos: atual.eventos }); };
  for (const linha of buf.toString("utf8").split("\n")) {
    let e; try { e = JSON.parse(linha); } catch { continue; }
    if (!e || typeof e !== "object") continue;
    // O `inicio` logo depois de uma `retomada` é o mesmo turno, rodado de novo depois do reinício: segue nele, com a linha.
    if (e.tipo === "inicio" && atual?.eventos.at(-1)?.tipo === "retomada") atual.eventos.push(e);
    else if (e.tipo === "inicio") { semFim(); atual = { desde: e.t, eventos: [e] }; }
    else if (e.tipo === "retomada" && !atual) atual = { desde: e.t, eventos: [e] };
    else if (atual) { atual.eventos.push(e); if (e.tipo === "fim") { turnos.push({ desde: atual.desde, fim: e.t, eventos: atual.eventos }); atual = null; } }
  }
  semFim();
  return turnos.slice(-limite);
}

export function lerPassos(estado, sessao, desde) {
  const arquivo = arquivoDe(estado, sessao);
  let tamanho;
  try { tamanho = statSync(arquivo).size; } catch { return { pos: 0, eventos: [] }; }
  if (!Number.isInteger(desde) || desde < 0) return { pos: tamanho, eventos: [] };
  if (desde > tamanho) desde = 0;
  const buf = Buffer.alloc(Math.min(tamanho - desde, MAX_ARQUIVO));
  const fd = openSync(arquivo, "r");
  try { readSync(fd, buf, 0, buf.length, desde); } finally { closeSync(fd); }
  const fim = buf.lastIndexOf(10);
  if (fim < 0) return comParcial(estado, sessao, { pos: desde, eventos: [] });
  const eventos = [];
  for (const linha of buf.subarray(0, fim).toString("utf8").split("\n")) {
    try { const e = JSON.parse(linha); if (e && typeof e === "object") eventos.push(e); } catch { /* linha torta */ }
  }
  return comParcial(estado, sessao, { pos: desde + fim + 1, eventos });
}
