// O painel avisa, por um arquivo em .git/, que tem conversa em andamento (Claude Code ou agente). O deploy
// (ops/operacao/deploy.mjs) lê esse arquivo e não reinicia o painel nem o gateway enquanto ele vale: o restart do
// systemd mata a árvore inteira do painel, inclusive o `claude` de uma conversa no meio.
//
// O arquivo guarda o pid do painel. Painel que caiu sem apagar deixa um pid morto, e aí o arquivo não vale.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { gravarAtomico } from "../comum/util.mjs"; // o deploy nunca lê o arquivo pela metade: ilegível vale como livre

export const NOME_DO_MARCADOR = "brain-painel-ocupado.json";
export const arquivoDoMarcador = (pastaDeEstado) => join(pastaDeEstado, NOME_DO_MARCADOR);

// `durante(fn)`: o arquivo existe enquanto houver pelo menos uma chamada em andamento.
// `cede`: trabalho que se retoma barato depois de um restart (a checagem do card). O arquivo diz `cede: true` enquanto só houver desse, e o
// deploy que já espera há muito passa na frente dele.
// `limparJa: false`: a sobra só sai em `limpar()`, depois que o painel ganha a porta (antes, o arquivo pode ser do que está rodando).
export function criarOcupacao(arquivo, { pid = process.pid, agora = () => Date.now(), limparJa = true } = {}) {
  let andamento = 0, firmes = 0, desde = null;
  // Sobra de um painel anterior que caiu: este processo começa livre.
  const limpar = () => rmSync(arquivo, { force: true });
  if (limparJa) limpar();
  const marcar = () => {
    if (!andamento) return limpar();
    try { gravarAtomico(arquivo, JSON.stringify({ pid, desde, ...(!firmes && { cede: true }) })); } catch { /* sem o marcador o deploy só não espera */ }
  };
  return {
    limpar,
    async durante(fn, { cede = false } = {}) {
      const firme = cede ? 0 : 1;
      if (andamento++ === 0) desde = new Date(agora()).toISOString();
      firmes += firme;
      if (andamento === 1 || firmes === firme) marcar();
      try {
        return await fn();
      } finally {
        andamento--; firmes -= firme;
        if (!andamento || (firme && !firmes)) marcar();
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

// { ocupado, desde, cede? } pelo arquivo; pid morto ou arquivo ilegível vale como livre.
export function painelOcupado(arquivo, { vivo = processoVivo } = {}) {
  let dados;
  try {
    dados = JSON.parse(readFileSync(arquivo, "utf8"));
  } catch {
    return { ocupado: false };
  }
  const pid = Number(dados?.pid);
  if (!Number.isInteger(pid) || pid <= 0 || !vivo(pid)) return { ocupado: false };
  return { ocupado: true, desde: dados.desde ?? null, ...(dados.cede === true && { cede: true }) };
}
