// A linha por resposta (turnos.mjs) do que roda no Claude Code (site/servidor/claude-code.mjs): chat, etapa de card, rotina e
// resumo. Quem roda o turno manda os mesmos eventos que vão aos passos e o que o `claude` gastou; a linha sai no fim, sem ninguém
// esperar por ela. O texto cru do CLI escolhe a palavra do motivo e não é guardado.
import { ehClaudeCodeOpencode, PROVEDORES_CLAUDE_CODE } from "../agente/modelo.mjs";
import { ficouSemSim } from "../claude-code/aprovacao-espera.mjs";
import { custoDaChamada } from "../operacao/consumo.mjs";
import { criarColetor, FRASES, motivoDaFalha, registrarTurno } from "./turnos.mjs";

// O que falhaDoClaude já sabe da falha. `outro` é decidido pelo texto cru.
const MOTIVO_DO_TIPO = { chave: "login", login: "login", modelo: "modelo" };
const CAMPOS = ["entrada", "saida", "cacheLido", "cacheEscrito"];

// O nome com que a tabela de preços conhece o modelo (o da chave do OpenCode), ou null na assinatura do Claude.
export const refDoPreco = (modelo) => (ehClaudeCodeOpencode(modelo) ? `opencode-go/${PROVEDORES_CLAUDE_CODE[modelo].modelo}` : null);
// Dólares do que um processo gastou; null na assinatura e no modelo sem preço.
export function custoDoGasto(modelo, g) {
  const ref = refDoPreco(modelo);
  return ref && g ? custoDaChamada(ref, { input: g.entrada, output: g.saida, cacheRead: g.cacheLido, cacheWrite: g.cacheEscrito }) : null;
}

/**
 * `base`: { pessoa, agente, canal, modelo, sessao, conversa, rotina, card, etapa }. `canal: null` não grava (a sonda).
 */
export function criarTurnoDoClaude({ raiz, base, agora = Date.now, registrar = (t) => registrarTurno(raiz, t) }) {
  let quando = null, fim = null, coletor = null, tokens = null, custo = null, porque = null, resultado = "ok", esquecido = false, comInicio = false;
  const comecar = (t) => { quando = t; coletor = criarColetor({ inicio: t, naoEErro: (e) => ficouSemSim(e.saida) }); };
  const sozinho = (fn) => (...a) => { try { fn(...a); } catch { /* observar nunca derruba o turno */ } };

  // Por que falhou: o que quem rodou o turno já disse; senão, o erro. A frase só vai quando foi escrita para a pessoa.
  function lerFalha(falha, lancou) {
    if (porque) return porque;
    const cru = String((lancou ? falha?.message : falha?.erro) ?? "");
    if (falha?.limite || falha?.status === 429) return { motivo: "limite", frase: falha.status === 429 ? cru : null };
    if (falha?.paraODono === true) return { motivo: falha.status === 503 ? "login" : motivoDaFalha(cru), frase: cru };
    return { motivo: motivoDaFalha(cru), frase: null };
  }

  return {
    // O turno foi aceito. A hora que vale é a da linha `inicio` dos passos, quando ela vem.
    abrir: sozinho((t = agora()) => { if (quando === null) comecar(t); }),
    evento: sozinho((e, t = agora()) => {
      if (e?.tipo === "inicio") { comInicio = true; return comecar(t); }
      // O segundo lado da revisão entra no bloco que já está aberto, sem `inicio` dele: um instante depois, para não ser a mesma linha.
      if (e?.tipo === "etapa" && !comInicio) return comecar(t + 1);
      if (e?.tipo === "fim") fim = t;
      coletor?.evento(e, t);
    }),
    // Um processo `claude` do turno acabou (o resultado, ou o erro dele).
    gastou: sozinho((r) => {
      const g = r?.gasto;
      if (!g || !CAMPOS.some((k) => g[k] > 0)) return;
      tokens ??= Object.fromEntries(CAMPOS.map((k) => [k, 0]));
      for (const k of CAMPOS) tokens[k] += g[k] > 0 ? g[k] : 0;
      const c = custoDoGasto(base.modelo, g);
      if (Number.isFinite(c)) custo = (custo ?? 0) + c;
    }),
    // A falha já lida por falhaDoClaude ({ tipo, frase }), com o texto cru dela.
    porque: sozinho(({ tipo, frase }, cru) => { porque = { motivo: MOTIVO_DO_TIPO[tipo] ?? motivoDaFalha(cru), frase }; }),
    // Não foi uma resposta: a sessão que sumiu, e que quem chamou começa de novo.
    esquecer: () => { esquecido = true; },
    acabou: sozinho((r) => {
      if (r?.parado) resultado = "parado";
      else if (r?.limite || r?.erro) { resultado = "falhou"; porque = lerFalha(r, false); }
    }),
    falhou: sozinho((e) => {
      if (e?.cancelado || e?.status === 499) { resultado = "parado"; return; }
      // Recusa não é resposta: o agente está ocupado, ou o pedido nem passou na porta. Sem login ou sem chave, sim: a pessoa ficou sem resposta.
      if (e?.status === 409 || (quando === null && !(e?.paraODono === true || e?.status === 429))) { esquecido = true; return; }
      resultado = "falhou"; porque = lerFalha(e, true);
    }),
    gravar: sozinho(() => {
      if (esquecido || !base.canal) return;
      if (quando === null) comecar(agora());
      const duracaoMs = Math.max(0, (fim ?? agora()) - quando), motivo = resultado === "falhou" ? porque?.motivo ?? "outro" : null;
      Promise.resolve(registrar({
        ...base, motor: "claude-code", quando, duracaoMs, primeiraMs: coletor.primeira() ?? (resultado === "ok" ? duracaoMs : null), ...(tokens ?? coletor.tokens() ?? {}), custo,
        ferramentas: coletor.ferramentas(), resultado, motivo, erro: motivo && (porque?.frase || FRASES[motivo]),
      })).catch(() => {});
    }),
  };
}
