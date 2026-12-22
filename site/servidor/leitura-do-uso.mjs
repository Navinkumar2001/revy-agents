// O uso das contas do Claude e do OpenCode lido sozinho a cada 10 minutos, só enquanto alguém está usando um dos dois. O
// painel chama `tique()` uma vez por minuto (server.mjs); de noite, sem nada rodando, nenhuma leitura sai.
export const CADA_MS = 10 * 60_000;

// O que conta como uso: algo rodando agora, ou terminado há menos de 10 minutos. Quem roda o Claude ou o OpenCode passa por
// `durante`; a leitura do uso não passa, senão ela se alimentaria sozinha.
export function criarUsoRecente({ agora = () => Date.now(), duranteMs = CADA_MS } = {}) {
  let rodando = 0, acabou = -Infinity;
  return {
    async durante(fn) { rodando++; try { return await fn(); } finally { rodando--; acabou = agora(); } },
    emUso: () => rodando > 0 || agora() - acabou < duranteMs,
  };
}

// `contas()`: [{ id, lidoEm, logada }]; `ler(id)`: a mesma leitura do botão de atualizar. Uma conta por vez. A que falha fica
// com o número e a hora de antes, e a próxima tentativa espera os mesmos 10 minutos.
export function criarLeituraDoUso({ emUso, contas, ler, agora = () => Date.now(), cadaMs = CADA_MS }) {
  const tentadaEm = new Map();
  let lendo = false;
  async function tique() {
    if (lendo) return;
    lendo = true;
    try {
      if (!emUso()) return;
      for (const { id, lidoEm, logada } of await contas()) {
        if (!logada || agora() - Math.max(lidoEm ?? -Infinity, tentadaEm.get(id) ?? -Infinity) < cadaMs) continue;
        tentadaEm.set(id, agora());
        try { await ler(id); } catch { /* fica o número antigo, com a idade dele */ }
      }
    } catch { /* contas ilegíveis: o próximo tique tenta de novo */ } finally { lendo = false; }
  }
  return { tique };
}
