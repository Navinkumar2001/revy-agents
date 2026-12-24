// Permissões por pessoa (Projects/2026-10-19-spec-agente-da-empresa.md, seção 6): a regra.
// O formato do registro (desenvolvedor, liberado) e a validação ficam em ops/pessoas/pessoa.mjs.
//
// Aplicada em dois pontos:
//   ops/agente/config.mjs            a config gerada só dá ao perfil as tools que a pessoa tem (toolsLiberadas)
//   ops/agente/plugin          o gancho before_tool_call barra o que passar sem liberação (decidirPermissao),
//                             inclusive a exceção que venceu antes de a config ser gerada de novo
//
// Papel é a base: o dono usa toda integração e o navegador; o colaborador, só a pasta do brain e
// as tools do OpenClaw. Exceção acrescenta uma tool de integração ao colaborador.
// Escrita liberada continua pedindo o "sim" de ação com efeito (ops/aprovacao/aprovacao.mjs).
import { precisaDeSim } from "./aprovacao.mjs";
import { destinoDaAcao } from "./destinos-do-cartao.mjs";
import { deveRegistrar } from "../operacao/uso.mjs";
import { noFuso } from "../comum/fuso.mjs";

const DIA = noFuso("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
export const hojeEmSaoPaulo = (agora = Date.now()) => DIA.format(new Date(agora));

// `ate` é o último dia que vale, no fuso de São Paulo.
export const vigente = (liberacao, agora = Date.now()) => !liberacao?.ate || liberacao.ate >= hojeEmSaoPaulo(agora);

const PROPRIA = /^brain(_[a-z0-9-]+)?__/i;
const NAVEGADOR = /^playwright(_[a-z0-9-]+)?__/i;
const ESCRITA_DO_BRAIN = /__(propor|registrar_falha|anotar_log)/i;

// Leitura ou escrita, para a exceção e para o registro de uso. A regra de escrita das integrações e do
// navegador é a mesma do "sim" (precisaDeSim); a pasta do brain escreve só pela fila (propor).
export function modoDaTool(toolName, params = {}) {
  const nome = String(toolName ?? "");
  if (["write", "edit", "apply_patch"].includes(nome)) return "escrita";
  if (PROPRIA.test(nome)) return ESCRITA_DO_BRAIN.test(nome) ? "escrita" : "leitura";
  return precisaDeSim(nome, params) ? "escrita" : "leitura";
}

const daPropriaPessoa = (nome, pessoa) => {
  const servidor = nome.slice(0, nome.indexOf("__")).toLowerCase(), p = String(pessoa).toLowerCase();
  return servidor === `timesheet_${p}` || (servidor.startsWith(`composio_${p}--`) && servidor.length > `composio_${p}--`.length);
};
const formatarData = (ate) => ate.split("-").reverse().join("/");
const daTool = (perfil, nome) => (perfil?.liberado ?? []).find((l) => l.tool.toLowerCase() === nome.toLowerCase());

// { passa, modo, motivo? }. O motivo é a frase que o agente recebe no lugar do resultado da tool.
export function decidirPermissao({ pessoas, agente, toolName, params = {}, agora = Date.now() }) {
  const nome = String(toolName ?? "");
  const modo = modoDaTool(nome, params);
  const perfil = pessoas?.[agente];
  // Fora do registro (o perfil da reflexão) ou dono: quem limita é a config.
  if (!perfil || perfil.dono === true) return { passa: true, modo };
  if (!nome.includes("__") || PROPRIA.test(nome)) return { passa: true, modo };
  // Servidor da própria pessoa: o adaptador do agente dela (composio_<pessoa>--<agente>, gerado na config só com as contas que o dono deu a esse agente) e o
  // timesheet dela (timesheet_<pessoa>, que só existe com o login e o token dela). Aí quem governa é a config; a escrita continua pedindo o "sim" do dono.
  if (daPropriaPessoa(nome, agente)) return { passa: true, modo };
  if (NAVEGADOR.test(nome)) return { passa: false, modo, motivo: "O navegador é só do dono. Diga à pessoa que isso não está liberado para ela." };
  const l = daTool(perfil, nome);
  if (!l) return { passa: false, modo, motivo: `@${agente} não tem liberação para ${nome}. Diga à pessoa que precisa pedir ao dono, e não tente outro caminho.` };
  if (!vigente(l, agora)) return { passa: false, modo, motivo: `A liberação de @${agente} para ${nome} venceu em ${formatarData(l.ate)}. Diga à pessoa que precisa pedir ao dono para renovar.` };
  if (modo === "escrita" && l.modo !== "escrita") return { passa: false, modo, motivo: `A liberação de @${agente} para ${nome} é só de leitura. Diga à pessoa que escrever ali precisa de liberação do dono.` };
  return { passa: true, modo };
}

// As tools que a config dá ao perfil por exceção: vigentes e com modo que cobre a tool.
export function toolsLiberadas(perfil, agora = Date.now()) {
  return (perfil?.liberado ?? []).filter((l) => vigente(l, agora) && (l.modo === "escrita" || modoDaTool(l.tool) === "leitura")).map((l) => l.tool);
}

// O lado do gancho (ops/agente/plugin): decide antes da tool e registra o uso (ops/operacao/uso.mjs).
//   pessoas: () => registro    lido a cada chamada, para a exceção editada valer sem reiniciar o gateway
//   uso: { registrar }         gravar falho não muda a decisão
//   barrados: Set              marcas chaveDaChamada do gancho de aprovação; o after_tool_call registra
//                              "barrado" em vez de "erro" quando a tool só não passou
//   passadas: Map              as mesmas marcas -> { passou, conta }: como a ação com efeito passou (PASSOU, ops/operacao/uso.mjs)
// Registro de pessoas ilegível: falha fechada para integração e navegador, o resto passa.
// Uma marca por chamada: dois envios da mesma tool no mesmo turno não trocam de resultado. Sem o id da chamada, vale o turno e a tool.
export const chaveDaChamada = ({ toolCallId, runId, toolName }) => (toolCallId ? `id:${toolCallId}` : runId ? `${runId}:${toolName ?? ""}` : null);
export function criarPorteiro({ pessoas, uso, barrados = null, passadas = null, agora = () => Date.now() }) {
  const anotar = async (agente, toolName, params, modo, resultado, passagem, doAgente) => {
    if (!agente || !deveRegistrar(toolName)) return;
    try { await uso?.registrar({ pessoa: agente, tipo: "tool", alvo: String(toolName), modo, resultado, args: params ?? {}, ...(modo === "escrita" && { destino: destinoDaAcao(toolName, params) }), ...passagem, ...(doAgente && { agente: doAgente }) }); } catch { /* sem registro: a decisão vale igual */ }
  };
  return {
    async antes({ agente, toolName, params, doAgente }) {
      let registro;
      try { registro = pessoas(); } catch {
        const nome = String(toolName ?? "");
        return nome.includes("__") && !PROPRIA.test(nome) ? { block: true, blockReason: "Não consegui conferir as permissões desta pessoa, então a ação não foi feita." } : undefined;
      }
      const d = decidirPermissao({ pessoas: registro, agente, toolName, params, agora: agora() });
      if (d.passa) return undefined;
      await anotar(agente, toolName, params, d.modo, "barrado", undefined, doAgente);
      return { block: true, blockReason: d.motivo };
    },
    async depois({ agente, toolName, params, error, runId, toolCallId, doAgente }) {
      const chave = chaveDaChamada({ toolCallId, runId, toolName });
      const barrado = chave ? barrados?.delete(chave) === true : false, passagem = chave ? passadas?.get(chave) : undefined;
      if (chave) passadas?.delete(chave);
      await anotar(agente, toolName, params, modoDaTool(toolName, params), barrado ? "barrado" : error ? "erro" : "ok", passagem, doAgente);
    },
  };
}

export function liberacoesVencidas(pessoas, agora = Date.now()) {
  return Object.entries(pessoas ?? {}).flatMap(([pessoa, perfil]) => (perfil?.liberado ?? []).filter((l) => !vigente(l, agora)).map(({ tool, ate }) => ({ pessoa, tool, ate })));
}
