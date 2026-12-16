// Na conversa pelo Telegram só o agente manda mensagem: quando uma ação pede "sim", o plugin
// (ops/agente/plugin) guarda aqui a pergunta pronta e troca por ela o texto da resposta final do agente.
// Sem troca, sai o texto do agente como veio; nunca uma segunda mensagem.
//
// O OpenClaw monta mais de um registro de plugins no mesmo processo e chama register() em cada um: o
// gancho de tool (que guarda) e o de entrega (que tira) caem em registros diferentes (teste 7, 24 out
// 2026). Por isso a instância usada pelo plugin é uma por processo, em globalThis.

export const VALIDADE_TROCA_MS = 120_000;

// Últimos 8 dígitos: o mesmo chat vale com ou sem prefixo, em id puro ou dentro de uma chave de sessão.
const final8 = (v) => String(v ?? "").replace(/\D/g, "").slice(-8);

export function criarTroca({ agora = Date.now } = {}) {
  const guardadas = new Map();
  return {
    // Dois textos por conversa: a pergunta de aprovação e o resumo de uma skill proposta. Saem juntos, pergunta primeiro;
    // guardar um nunca apaga o outro. Guardar de novo o mesmo tipo troca só ele.
    guardar(sessao, chat, texto, { resumo = false } = {}) {
      const antes = guardadas.get(sessao);
      const vivo = antes && antes.ate >= agora() ? antes : {};
      guardadas.set(sessao, { ...vivo, [resumo ? "resumo" : "pergunta"]: texto, chat, ate: agora() + VALIDADE_TROCA_MS });
    },
    // Só a resposta final leva a pergunta: resumo de tool e bloco parcial seguem como vieram.
    tirar({ sessao, numeros = [], kind }) {
      if (kind !== "final") return null;
      for (const [k, g] of guardadas) if (g.ate < agora()) guardadas.delete(k);
      let achada = sessao && guardadas.has(sessao) ? sessao : null;
      if (!achada && !sessao) {
        const alvos = numeros.map(final8).filter(Boolean);
        for (const [k, g] of guardadas) if (final8(g.chat) && alvos.includes(final8(g.chat))) achada = k;
      }
      if (!achada) return null;
      const { pergunta, resumo } = guardadas.get(achada);
      guardadas.delete(achada);
      return [pergunta, resumo].filter(Boolean).join("\n\n");
    },
  };
}

export const troca = (globalThis[Symbol.for("brain.aprovacao.troca")] ??= criarTroca());
