// O painel avisa, por um arquivo em .git/, que tem conversa em andamento (Claude Code ou agente). O deploy
// (ops/operacao/deploy.mjs) lê esse arquivo e não reinicia o painel nem o gateway enquanto ele vale: o restart do
// systemd mata a árvore inteira do painel, inclusive o `claude` de uma conversa no meio.
//
// O arquivo guarda o pid do painel. Painel que caiu sem apagar deixa um pid morto, e aí o arquivo não vale.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const NOME_DO_MARCADOR = "brain-painel-ocupado.json";
export const arquivoDoMarcador = (pastaDeEstado) => join(pastaDeEstado, NOME_DO_MARCADOR);

// `durante(fn)`: o arquivo existe enquanto houver pelo menos uma chamada em andamento.
// `limparJa: false`: a sobra só sai em `limpar()`, depois que o painel ganha a porta (antes, o arquivo pode ser do que está rodando).
export function criarOcupacao(arquivo, { pid = process.pid, agora = () => Date.now(), limparJa = true } = {}) {
  let andamento = 0;
  // Sobra de um painel anterior que caiu: este processo começa livre.
  const limpar = () => rmSync(arquivo, { force: true });
  if (limparJa) limpar();
  return {
    limpar,
    async durante(fn) {
      if (andamento++ === 0) {
        try { writeFileSync(arquivo, JSON.stringify({ pid, desde: new Date(agora()).toISOString() })); } catch { /* sem o marcador o deploy só não espera */ }
      }
      try {
        return await fn();
      } finally {
        if (--andamento === 0) rmSync(arquivo, { force: true });
      }
    },
    emAndamento: () => andamento,
  };
}

const processoVivo = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

// { ocupado, desde } pelo arquivo; pid morto ou arquivo ilegível vale como livre.
export function painelOcupado(arquivo, { vivo = processoVivo } = {}) {
  let dados;
  try {
    dados = JSON.parse(readFileSync(arquivo, "utf8"));
  } catch {
    return { ocupado: false };
  }
  const pid = Number(dados?.pid);
  if (!Number.isInteger(pid) || pid <= 0 || !vivo(pid)) return { ocupado: false };
  return { ocupado: true, desde: dados.desde ?? null };
}
