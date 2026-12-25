// O "sim" no Claude Code: a mesma regra do OpenClaw (precisaDeSim, avaliarChamada, conferir), esperando a resposta no próprio hook.
// `sim` (cartão pronto, para tool que não é MCP, como o comando da rotina) e `cron` (pedido de rotina) entram na chamada:
// sem eles `conferir` não acha o que pedir e deixaria passar. Sem resposta no prazo, nega. O pedido fica gravado (30 min): se aprovarem depois, refazer a mesma chamada passa uma vez.
// `autonomia` (ops/aprovacao/autonomia.mjs): o agente que age sozinho passa sem pedido, no turno de rotina também.
import { ESPERA_DO_HOOK_MS, avaliarChamada, conferir, ehEscritaComposio, ehLeituraComposio, lerAprovacao, publica } from "../aprovacao/aprovacao.mjs";
import { decidirNaRotina } from "../aprovacao/rotinas.mjs";
import { rotinaLigada } from "../aprovacao/crons.mjs";
import { idDaEntrada, REVY } from "../agente/agentes.mjs";
import { BUSCAR, USAR } from "../conexoes/composio-busca.mjs";

export const ESPERA_MS = ESPERA_DO_HOOK_MS; // o mesmo prazo que a pergunta do comando da rotina mostra
// Mais que a espera: o Claude Code não pode matar o hook antes de ele negar sozinho.
export const TIMEOUT_DO_HOOK_S = 900;

const MOTIVO_RECUSA = "Recusado por quem aprova. Não fiz.";
const MOTIVO_USADO = "Esse sim já foi usado por outra chamada. Não fiz. Peça de novo se quiser repetir.";
const MOTIVO_PRAZO = "Ninguém respondeu em 10 min. Não fiz. Se aprovarem depois, refaça a mesma chamada.";
// O fim com erro de uma tool que esperou um "sim" e não teve: a ferramenta não falhou (ops/observabilidade/turnos.mjs).
export const ficouSemSim = (saida) => typeof saida === "string" && [MOTIVO_RECUSA, MOTIVO_USADO, MOTIVO_PRAZO].some((m) => saida.includes(m.slice(0, 30)));

// `mcp__composio__X` vira `composio_<entrada>__X` (o nome do OpenClaw, que o cartão usa para mostrar a conta);
// `mcp__<nome>__x` (login direto) vira `<nome>__x`.
// O navegador vira `playwright__browser_x`, também o nome do OpenClaw.
// O servidor sai da lista de conexões (o nome pode ter `__` ou terminar em `_`): vale o prefixo mais longo.
export const servidorDaTool = (tool, conexoes) =>
  [...(conexoes ?? [])].sort((a, b) => b.length - a.length).find((n) => String(tool ?? "").startsWith(`mcp__${n}__`)) ?? null;

const NAVEGADOR = /^mcp__navegador__(browser_\w+)$/;
export const ehNavegador = (tool) => NAVEGADOR.test(String(tool ?? ""));
export function nomeDoPedido(tool, entrada, conexoes) {
  const t = String(tool ?? ""), nav = NAVEGADOR.exec(t);
  if (nav) return `playwright__${nav[1]}`;
  const srv = conexoes ? servidorDaTool(t, conexoes) : /^mcp__(.+?)__/.exec(t)?.[1];
  if (!srv || !t.startsWith(`mcp__${srv}__`)) return t;
  const resto = t.slice(`mcp__${srv}__`.length);
  return srv === "composio" ? `composio_${entrada}__${resto}` : `${srv}__${resto}`;
}

// Modo busca da Composio (ops/conexoes/composio-busca.mjs): `usar_ferramenta` leva a tool de verdade em `ferramenta` e os
// parâmetros dela em `argumentos`; o pedido e o "sim" são os dela, com o mesmo nome e o mesmo hash que a tool direta teria.
// `buscar_ferramenta` só lê a lista local do adaptador: passa (`livre`). Nome que não é slug de app da Composio, ou
// argumentos que não são objeto: null, e o hook nega. Qualquer outra tool volta como veio.
export function chamadaDeVerdade(tool, params, conexoes) {
  const t = String(tool ?? "");
  if (servidorDaTool(t, conexoes) !== "composio") return { tool: t, params };
  const resto = t.slice("mcp__composio__".length);
  if (resto === BUSCAR) return { livre: true };
  if (resto !== USAR) return { tool: t, params };
  const ferramenta = params?.ferramenta, argumentos = params?.argumentos ?? {};
  if (typeof ferramenta !== "string" || !(ehLeituraComposio(ferramenta) || ehEscritaComposio(ferramenta))) return null;
  if (argumentos === null || typeof argumentos !== "object" || Array.isArray(argumentos)) return null;
  return { tool: `mcp__composio__${ferramenta}`, params: argumentos };
}

// Turno de rotina (`rotina`: { id, versao }, do painel, nunca do modelo): a ação que a pessoa aprovou na rotina passa sem outro
// "sim", pela mesma conta do gateway (decidirNaRotina). Só quando a rotina de agora é a que abriu o turno, na mesma versão, ligada
// e desta entrada; qualquer outra coisa segue o caminho de sempre, que nega sem o "sim".
function aprovadaNaRotina({ rotina, lerCrons, entrada, toolName, params }) {
  if (!rotina?.id || !rotina.versao) return false;
  try {
    const c = lerCrons().find((x) => x.id === rotina.id);
    if (!c || !rotinaLigada(c) || c.versao !== rotina.versao || idDaEntrada(c.pessoa, c.agente ?? REVY) !== entrada) return false;
    return decidirNaRotina(c, toolName, params) === "passa";
  } catch { return false; }
}

export async function esperarAprovacao({ registro, entrada, sessao, tool, params, pessoas, lerAgentes, raiz, conexoes, sim = null, cron = null, rotina = null, lerCrons = () => [], autonomia = null, quemEspera, aoPassar = () => {}, aoPedido = () => {}, agora = Date.now, dormir = (ms) => new Promise((r) => setTimeout(r, ms)), prazoMs = ESPERA_MS, intervaloMs = 2000 }) {
  const real = chamadaDeVerdade(tool, params, conexoes);
  if (!real) return { passa: false, motivo: "aprovação: ferramenta da Composio ilegível. Não fiz." };
  if (real.livre) return { passa: true };
  ({ tool, params } = real);
  const toolName = nomeDoPedido(tool, entrada, conexoes);
  if (aprovadaNaRotina({ rotina, lerCrons, entrada, toolName, params })) return { passa: true };
  const chamada = { chave: `claude-code:${sessao}`, sessao, toolName, params, canal: "claude-code", ...(sim ? { sim } : {}), ...(cron ? { cron } : {}) };
  // Rotina apagada no meio do turno: o agente que age sozinho volta a perguntar.
  if (rotina?.id ?? cron) { try { if (!lerCrons().some((c) => c.id === (rotina?.id ?? cron))) autonomia = null; } catch { autonomia = null; } }
  const r = await avaliarChamada(registro, { entrada, pessoas, lerAgentes, raiz, chamada, quemEspera, autonomia, daRotina: Boolean(rotina?.id) }, agora());
  const passou = (modo) => aoPassar({ toolName, params, passou: modo, conta: r.conta?.apelido || r.conta?.id });
  if (r.passa && (r.modo || r.id)) await passou(r.modo ?? "aprovado");
  if (r.passa) return { passa: true };
  if (r.recusa) return { passa: false, motivo: r.recusa };
  const id = r.aprovacao.id;
  await aoPedido(publica(r.aprovacao));
  const limite = agora() + prazoMs;
  for (;;) {
    await dormir(intervaloMs);
    const atual = await lerAprovacao(registro, id);
    if (atual?.estado === "aceito") {
      // Consome o "sim" (uma vez só); se outro hook levou antes, vira pedido novo e a chamada nega.
      const c = await conferir(registro, { ...chamada, agente: entrada, aprovador: r.aprovador ?? null }, agora());
      if (c.passa) await passou("aprovado");
      return c.passa ? { passa: true } : { passa: false, motivo: c.recusa ?? MOTIVO_USADO };
    }
    if (atual?.estado === "recusado") return { passa: false, motivo: MOTIVO_RECUSA };
    if (atual?.estado === "usado") return { passa: false, motivo: MOTIVO_USADO };
    if (!atual || atual.estado === "expirado" || agora() >= limite) return { passa: false, motivo: MOTIVO_PRAZO };
  }
}
