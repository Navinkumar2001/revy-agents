// O uso das contas do Claude e do OpenCode lido sozinho a cada 10 minutos, só enquanto alguém está usando um dos dois. O
// painel chama `tique()` uma vez por minuto (server.mjs); de noite, sem nada rodando, nenhuma leitura sai.
export const CADA_MS = 10 * 60_000;
const FOLGA_MS = 30_000; // meio tique: o relógio do tique adianta ou atrasa um pouco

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
// com o número e a hora de antes, e a próxima tentativa espera os mesmos 10 minutos. Os 10 minutos contam do tique que leu, e não
// do fim da leitura (`lidoEm`), que pularia o tique certo; leitura de fora (botão, fim de resposta) conta da hora dela.
export function criarLeituraDoUso({ emUso, contas, ler, agora = () => Date.now(), cadaMs = CADA_MS }) {
  const minhas = new Map(); // a última leitura daqui, por conta: { inicio (do tique), fim }
  let lendo = false;
  async function tique() {
    if (lendo) return;
    lendo = true;
    const inicio = agora();
    try {
      if (!emUso()) return;
      for (const { id, lidoEm, logada } of await contas()) {
        const minha = minhas.get(id), deFora = !minha || lidoEm > minha.fim;
        if (!logada || (deFora ? inicio - (lidoEm ?? -Infinity) < cadaMs : inicio - minha.inicio < cadaMs - FOLGA_MS)) continue;
        try { await ler(id); } catch { /* fica o número antigo, com a idade dele */ }
        minhas.set(id, { inicio, fim: agora() });
      }
    } catch { /* contas ilegíveis: o próximo tique tenta de novo */ } finally { lendo = false; }
  }
  return { tique };
}
