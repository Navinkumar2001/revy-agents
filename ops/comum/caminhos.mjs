// Onde mora cada dado do brain. Todo código lê e grava por aqui, nunca montando "ops/..." à mão.
// config/ é versionado; estado/ fica fora do git inteiro.
// Toda função recebe `raiz` para os testes usarem pasta temporária.
import { join } from "node:path";

// Caminhos relativos à raiz, com barra normal: servem a git add, mensagens e leitores que já recebem `raiz`.
export const relativo = {
  pessoas: "config/pessoas.json",
  crons: "config/crons.json",
  integracoes: "config/integracoes.json",
  composioContas: "config/composio-contas.json",
  agentes: "config/agentes.json",
  coletaFontes: "config/coleta-fontes.json",
  modelo: "config/modelo.json",
  tetos: "config/tetos.json",
  perfis: "config/perfis",
  conexoes: "estado/conexoes",
  quedas: "estado/quedas",
  cronsLog: "estado/crons.log",
  leituras: "estado/leituras.json",
  scriptsSim: "estado/scripts-sim.json",
  colheitaEstado: "estado/colheita-estado.json",
  sessoesGuarda: "estado/sessoes-guarda.json",
  backups: "estado/backups",
  claudeCode: "estado/claude-code",
  esteira: "estado/esteira",
  apps: "estado/apps",
  turnosImportados: "estado/turnos-importados.json",
};
export const relErros = (mes) => `estado/erros-${mes}.log`;
export const relConexao = (nome) => `${relativo.conexoes}/${nome}.json`;

// Pastas da raiz que são do sistema: o agente nunca lê, lista, busca nem propõe nelas, e a limpeza as ignora.
export const PASTAS_INTERNAS = ["ops", "config", "estado"];

const em = (chave) => (raiz) => join(raiz, relativo[chave]);

export const arquivoPessoas = em("pessoas");
export const arquivoCrons = em("crons");
export const arquivoIntegracoes = em("integracoes");
export const arquivoComposioContas = em("composioContas");
export const arquivoAgentes = em("agentes");
export const arquivoModelo = em("modelo");
export const arquivoTetos = em("tetos");
export const pastaPerfis = em("perfis");
export const pastaConexoes = em("conexoes");
export const pastaQuedas = em("quedas");
export const arquivoCronsLog = em("cronsLog");
export const arquivoLeituras = em("leituras");
export const arquivoTurnosImportados = em("turnosImportados");
export const arquivoScriptsSim = em("scriptsSim");
export const arquivoColheitaEstado = em("colheitaEstado");
export const arquivoSessoesGuarda = em("sessoesGuarda");
export const pastaBackups = em("backups");
export const pastaClaudeCode = em("claudeCode");
export const pastaEsteira = em("esteira");
export const pastaApps = em("apps");
export const arquivoErros = (raiz, mes) => join(raiz, relErros(mes));
// Tokens e caches de conexão: <pastaConexoes>/<nome>.json (composio-contas, senhas, vapid, navegador, tokens OAuth...).
export const arquivoConexao = (raiz, nome) => join(pastaConexoes(raiz), nome + ".json");
// Os arquivos do painel nessa pasta que passariam por id de app: nenhum app conectado usa esses nomes. Com hífen não precisa entrar aqui.
export const NOMES_DO_PAINEL = new Set(["senhas", "conta", "vapid", "aparelhos", "navegador"]);
