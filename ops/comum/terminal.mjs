// Leitura de uma linha sem eco, para senha e chave. Sem terminal de verdade, recusa na hora: quem roda
// por um agente não tem TTY, e esperar digitação ali travaria para sempre.
export const SAIDA_SEM_TERMINAL = 2;
export const SAIDA_CANCELADO = 130;

// Erro com código próprio, para a CLI sair com número que o chamador distingue de erro de verdade.
const erroComCodigo = (mensagem, codigo) => Object.assign(new Error(mensagem), { codigo });

export function lerEscondido(pergunta, { entrada = process.stdin, saida = process.stdout } = {}) {
  return new Promise((ok, falha) => {
    if (!entrada.isTTY) return falha(erroComCodigo("rode no seu terminal: o valor é pedido sem eco", "SEM_TERMINAL"));
    saida.write(pergunta);
    entrada.setRawMode(true); entrada.resume(); entrada.setEncoding("utf8");
    let texto = "";
    // Todo caminho de saída passa por aqui: terminal de volta ao normal e nenhum ouvinte pendurado.
    const fim = () => {
      entrada.off("data", ler); entrada.off("end", acabou); entrada.off("close", acabou); entrada.off("error", acabou);
      entrada.setRawMode(false); entrada.pause(); saida.write("\n");
    };
    const acabou = () => { fim(); falha(erroComCodigo("cancelado", "CANCELADO")); };
    const ler = (pedaco) => {
      for (const c of pedaco) {
        if (c === "\r" || c === "\n") { fim(); return ok(texto); }
        if (c === "\u0003") return acabou();
        if (c === "\u007f" || c === "\b") texto = [...texto].slice(0, -1).join("");
        else texto += c;
      }
    };
    entrada.on("end", acabou); entrada.on("close", acabou); entrada.on("error", acabou);
    entrada.on("data", ler);
  });
}
