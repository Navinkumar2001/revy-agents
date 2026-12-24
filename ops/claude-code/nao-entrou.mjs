// O trabalho de uma conversa que não entrou no brain, dito para três leitores: a pessoa (sem termo técnico), quem liga os detalhes
// técnicos em Ajustes e o próprio agente, que recebe no turno seguinte o que precisa consertar.
// `p`: { etapa, erro, novos?, arquivos? }: o que parou (o portão, a junção), o relatório, os erros novos do lint e os arquivos em conflito.
// A etapa é um termo técnico igual nos dois idiomas: só a linha dos detalhes técnicos e o log a mostram.

const MOTIVO_DO_LINT = {
  caminhos: "um texto aponta para um arquivo que não existe",
  indices: "a lista de uma pasta não bate com o que há nela",
  tools: "um texto cita uma ferramenta que não existe",
  skills: "uma skill ficou incompleta",
  "skills-qualidade": "uma skill ficou incompleta",
  scripts: "uma skill ficou incompleta",
  memoria: "um fato da memória ficou sem data",
  entrada: "as instruções que leio em toda conversa ficaram longas demais",
};
const MOTIVO = {
  merge: "o mesmo arquivo mudou em outro lugar",
  "git lock": "seus arquivos estavam sendo salvos naquela hora",
  "detached HEAD": "a pasta dos seus arquivos precisa de um conserto antes",
  "out of memory": "faltou memória neste computador para conferir",
  "skills:teste": "uma skill não passou na conferência",
  "npm test": "a conferência automática falhou",
  "npm ci": "a conferência automática falhou",
  node_modules: "a conferência automática falhou",
};
const GUARDADO = "O que escrevi está guardado, mas ainda não entrou nos seus arquivos";
const DE_NOVO = "Tento de novo na próxima mensagem desta conversa.";
const MAX_LINHAS = 10;

/** A frase da pessoa. Em português: quem mostra traduz (motivoEm). */
export function fraseDoQueNaoEntrou({ etapa, novos }) {
  const motivo = etapa === "lint" ? novos?.map((n) => MOTIVO_DO_LINT[n.regra]).find(Boolean) : MOTIVO[etapa];
  return motivo ? `${GUARDADO}: ${motivo}. ${DE_NOVO}` : `${GUARDADO}. ${DE_NOVO}`;
}

const onde = (n) => (n.arquivo ? `${n.arquivo}${n.linha ? `:${n.linha}` : ""}` : n.regra);
/** A linha dos detalhes técnicos: a etapa, os arquivos e a branch, sem frase dentro, para não misturar idioma. */
export function tecnicoDoQueNaoEntrou({ etapa = "check", novos = [], arquivos = [] }, branch) {
  const lista = [...new Set([...novos.map(onde), ...arquivos])];
  const mais = lista.length > MAX_LINHAS ? ` (+${lista.length - MAX_LINHAS})` : "";
  return `Detalhe técnico: ${etapa}${lista.length ? `: ${lista.slice(0, MAX_LINHAS).join(", ")}` : ""}${mais}. O trabalho está na branch ${branch}.`;
}

export const textoDoErro = (n) => `${n.arquivo ? `${onde(n)}: ` : ""}${n.mensagem}`;
/** O que o agente lê no turno seguinte. null: não é nada que ele conserte (conflito, git ocupado). `escondidos`: erros em arquivo que ele não vê. */
export function notaDoQueNaoEntrou({ etapa, erro, novos = [] }, escondidos = 0) {
  if (!["lint", "skills:teste", "npm test"].includes(etapa)) return null;
  const linhas = etapa === "lint" ? novos.slice(0, MAX_LINHAS).map(textoDoErro) : [String(erro ?? "").slice(0, 1500)];
  if (novos.length > MAX_LINHAS) linhas.push(`e mais ${novos.length - MAX_LINHAS}`);
  if (escondidos) linhas.push("um arquivo fora do seu alcance depende de algo que você apagou ou mudou de lugar");
  if (!linhas.length) return null;
  return `o que você gravou antes nesta conversa ainda não entrou no brain, por causa disto:\n${linhas.map((l) => `- ${l}`).join("\n")}\nConserte neste turno, junto do que a mensagem pede; o servidor tenta de novo quando o turno acabar. Não explique isto ao dono: ele já foi avisado.`;
}

/** O que identifica a causa, para dizer cada uma uma vez só. */
export const causasDoQueNaoEntrou = ({ etapa = "check", novos = [], arquivos = [] }) => (novos.length ? novos.map((n) => n.chave) : arquivos.length ? arquivos.map((a) => `${etapa}|${a}`) : [etapa]).slice(0, 500);
