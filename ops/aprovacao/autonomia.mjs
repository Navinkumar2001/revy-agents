// "Age sozinho" ou "Pergunta antes": quando a ação com efeito passa sem o "sim". A escolha é de cada agente e mora no banco
// (autonomia-banco.mjs, migração 040); o que estiver em config/agentes.json não vale nada. Todo agente nasce perguntando.
// Quem muda é o dono: liga pelo painel, com a senha, ou responde "sempre deixar" a um pedido. Toda mudança vai ao sino e ao histórico.
//
// Ligado, o agente faz tudo sem perguntar, para quem for, na conversa, no canal e nas rotinas dele. Pergunta em três casos
// (tres-casos.mjs): gastar dinheiro, apagar de vez, mudar senha ou acesso. Isto não protege de texto malicioso: um e-mail lido
// pode mandar o agente enviar dados. O dono aceita esse risco ao ligar, e a tela diz. Agente com terminal alcança o que o servidor
// alcança, o banco inclusive: para ele nem os três casos valem.
//
// Vale igual no gateway (ops/agente/plugin) e no Claude Code (aprovacao-hook.mjs, rotina-hook.mjs), por semPerguntar (aprovacao.mjs).
// O turno que só lê (o chat das tarefas, a rotina que nasceu nele e o agente que ele chama; ops/agente/delegacao.mjs, turnoSoLe) usa
// `soLendo()`: ali nem o agente ligado nem o "Sempre deixar" valem.
//
// Nada fica guardado entre chamadas: desligar vale na ação seguinte, no meio do turno. Banco fora ou sem a migração, agente
// desconhecido ou corrente que não deu para ler: pergunta.
import { agenteDaEntrada, lerAgentes, pessoaDaEntrada } from "../agente/agentes.mjs";
import { ENVIO_WHATSAPP } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { chaveDoAgente, SOZINHO } from "./autonomia-banco.mjs";
import { contaDaAcao } from "./conta-da-acao.mjs";
import { dicaDaTool } from "./dicas.mjs";
import { perguntaALer } from "./tres-casos-comando.mjs";
import { casoQuePergunta, casoSemCartao, navegadorAge } from "./tres-casos.mjs";

// O nome da ação na lista do "Sempre deixar": sem a entrada no nome do servidor, e em minúsculas (o gateway muda a caixa).
export const nomeDaAcao = (toolName) => String(toolName ?? "").toLowerCase().replace(/^(composio|timesheet)_[a-z0-9-]+__/, "$1__");

/**
 * `banco`: autonomia-banco.mjs (`naTabela` ou `emMemoria`). `agentes()`: config/agentes.json, só para saber se o agente existe e
 * quando nasceu. `contaDe`: conta-da-acao.mjs. `dicaDe`: dicas.mjs. `trabalho`: { pastas, cwd, raiz }, na rotina de evento.
 */
export function criarAutonomia({ agentes, banco, contaDe = async () => null, dicaDe = () => null, trabalho = null }) {
  return {
    /**
     * { passa, modo, sempre, conta }.
     *   modo    "sozinho" ou "sempre", quando passa
     *   sempre  o cartão pode oferecer "Sempre deixar"
     *   conta   { id, apelido } de onde a ação sai, ou null
     * `espera`: os agentes que esperam a resposta deste, numa corrente ([] = a pessoa fala direto; null = não deu para saber). Vale o
     * mais restrito: todos têm de poder.
     */
    async avaliar({ entrada, pessoas, toolName, params = {}, espera = [] }) {
      const pessoa = pessoaDaEntrada(entrada), perfil = Object.hasOwn(pessoas ?? {}, pessoa) ? pessoas[pessoa] : null;
      const conta = await contaDe({ entrada, toolName, params }).catch(() => null);
      const pede = { passa: false, modo: null, sempre: false, conta };
      if (perfil?.dono !== true && perfil?.agirSemAprovacao !== true) return pede;
      if (!Array.isArray(espera)) return pede;
      let quem, estado;
      try {
        const todos = agentes();
        quem = [...new Set([agenteDaEntrada(entrada), ...espera])].map((id) => (Object.hasOwn(todos, id) ? { agente: id, nascido: String(todos[id].criadoEm ?? "") } : null));
        if (quem.some((q) => !q)) return pede;
        estado = await banco.estado(quem);
      } catch { return pede; }
      const ligado = (q) => estado.ligados.has(chaveDoAgente(q)), acao = nomeDaAcao(toolName), todosLigados = quem.every(ligado);
      // "Sempre deixar" é por ação e por conta. Mensagem do WhatsApp pessoal só sai sem "sim" com o agente ligado.
      if (!todosLigados && (!conta || !/__/.test(String(toolName)) || ENVIO_WHATSAPP.test(String(toolName)))) return pede;
      // Só aqui se lê a chamada: com o agente desligado, e sem o que oferecer, o texto dela não muda nada.
      if (casoQuePergunta(toolName, params, dicaDe(toolName), trabalho)) return pede;
      if (todosLigados) return { ...pede, passa: true, modo: SOZINHO };
      const liberado = (q) => ligado(q) || estado.sempre.some((s) => chaveDoAgente(s) === chaveDoAgente(q) && s.conta === conta.id && s.acao === acao);
      if (quem.every(liberado)) return { ...pede, passa: true, modo: "sempre" };
      return { ...pede, sempre: perfil.dono === true && !espera.length };
    },
    /**
     * A chamada que hoje passaria sem pergunta deve perguntar? Só com um agente ligado na corrente, e só num dos três casos. Sem
     * nenhum ligado, ou sem dar para saber (banco fora), segue como sempre seguiu. `comCartao`: a chamada tem cartão, e quem passaria
     * sem ele é o motor (o navegador no Claude Code). `espera()`: os agentes que esperam a resposta deste.
     */
    async perguntaAMais({ entrada, toolName, params = {}, espera = () => [], comCartao = false }) {
      if (!(comCartao ? casoQuePergunta(toolName, params) : casoSemCartao(toolName, params, dicaDe))) return false;
      try {
        const todos = agentes(), ids = [...new Set([agenteDaEntrada(entrada), ...(espera() ?? [])])].filter((id) => Object.hasOwn(todos, id));
        return (await banco.estado(ids.map((id) => ({ agente: id, nascido: String(todos[id].criadoEm ?? "") })))).ligados.size > 0;
      } catch { return false; }
    },
    /**
     * O comando de leitura da rotina, que passa sem cartão, deve perguntar? Só com o agente ligado, e só quando ele leria fora da
     * pasta do trabalho (perguntaALer). Banco fora: não dá para saber se está ligado, e só o link que sai da pasta pergunta.
     */
    async leituraPergunta({ entrada, comando }) {
      if (!trabalho || !perguntaALer(comando, trabalho)) return false;
      try {
        const todos = agentes(), id = agenteDaEntrada(entrada);
        return Object.hasOwn(todos, id) && (await banco.estado([{ agente: id, nascido: String(todos[id].criadoEm ?? "") }])).ligados.size > 0;
      } catch { return perguntaALer(comando, trabalho, { soLink: true }); }
    },
    /**
     * A mesma, para o turno que só lê: nada passa sem o "sim", e o cartão não oferece "Sempre deixar". Pergunta também por toda ação na
     * página do navegador e pela ferramenta sem cartão dos três casos, com o agente ligado ou não.
     */
    soLendo() {
      return {
        ...this,
        avaliar: async ({ entrada, toolName, params = {} }) => ({ passa: false, modo: null, sempre: false, conta: await contaDe({ entrada, toolName, params }).catch(() => null) }),
        perguntaAMais: async ({ toolName, params = {} }) => navegadorAge(toolName, params) || Boolean(casoSemCartao(toolName, params, dicaDe)),
      };
    },
  };
}

// A de verdade, igual nos dois motores.
export const autonomiaDe = ({ raiz, banco, trabalho = null }) => criarAutonomia({ agentes: () => lerAgentes(raiz), banco, contaDe: contaDaAcao(raiz), dicaDe: dicaDaTool(raiz), trabalho: trabalho && { ...trabalho, raiz } });
