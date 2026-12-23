// "Age sozinho" ou "Pergunta antes": quando a ação com efeito passa sem o "sim". A escolha é de cada agente e mora no banco
// (autonomia-banco.mjs, migração 040); o que estiver em config/agentes.json não vale nada. Todo agente nasce perguntando.
// Quem muda é o dono, pelo painel ou pelo "sempre deixar" no canal, e toda mudança vai ao sino e ao histórico. Nenhuma tool muda
// isso, mas agente com terminal alcança o que o servidor alcança, o banco inclusive: contra ele esta regra não é barreira.
//
// Vale igual no gateway (ops/agente/plugin) e no Claude Code (aprovacao-hook.mjs): os dois chamam avaliarChamada, que pergunta aqui.
// Só responde "passa" quando tem certeza. Banco fora ou sem a migração, agente desconhecido, conta incerta: pede.
//
//   1. quem fala é o dono, ou o dono ligou `agirSemAprovacao` na ficha da pessoa;
//   2. a ação está na lista fechada, com todos os campos conhecidos (acoes-livres.mjs);
//   3. o agente age sozinho, ou esta ação foi liberada nesta conta pelo "Sempre deixar". Chamado por outro agente, vale o mais
//      restrito: todos da corrente têm de poder;
//   4. todo destino foi digitado pela pessoa nesta conversa, ou apareceu num cartão que ela aprovou, para este agente e esta conta.
//
// O item 4 é a trava contra texto malicioso (um e-mail lido que manda o agente enviar dados). Ele não tenta descobrir se o turno
// leu conteúdo de fora: destino que a pessoa não digitou nem aprovou tem origem desconhecida, e origem desconhecida pede.
import { agenteDaEntrada, pessoaDaEntrada } from "../agente/agentes.mjs";
import { acaoDaComposio, examinar, FORA_DO_COMUM, ILEGIVEL } from "./acoes-livres.mjs";
import { destinosCitados } from "./destino-escrito.mjs";
import { chaveDoAgente, SOZINHO } from "./autonomia-banco.mjs";

// O nome da ação na lista do "Sempre deixar": sem a entrada no nome do servidor, e em minúsculas (o gateway muda a caixa).
export const nomeDaAcao = (toolName) => String(toolName ?? "").toLowerCase().replace(/^(composio|timesheet)_[a-z0-9-]+__/, "$1__");

// A chave de destino como a pessoa lê: "repo:ana/site" -> "ana/site".
export const nomeDoDestino = (d) => String(d).replace(/^[a-z-]+:/, "");

// Para o passo da conversa: para quem foi e o quê ("ana@x.com · Orçamento"). "" em leitura e no que não está na lista.
export function alvoDaAcao(toolName, params) {
  const o = params && typeof params === "object" && !Array.isArray(params) ? params : {}, x = examinar(toolName, o);
  if (!x) return "";
  const titulo = [o.subject, o.title, o.summary, o.name].find((v) => typeof v === "string" && v.trim()) ?? "";
  return [x.destinos.filter((d) => /^repo:|^canal:|@/.test(d)).map(nomeDoDestino).join(", "), titulo.trim()].filter(Boolean).join(" · ");
}

// A conversa em que a pessoa escreveu, com o mesmo nome nos dois motores: o id da conversa do painel, ou a chave do canal.
export function escopoDaConversa(pessoa, chave) {
  const k = String(chave ?? "");
  const id = /^agent:[^:]+:explicit:([^:]+)$/i.exec(k)?.[1] ?? /^claude-code:(.+)$/.exec(k)?.[1] ?? k;
  return id ? `conversa:${pessoa}:${id.toLowerCase()}` : null;
}
export const escopoDaEntrada = (entrada, nascido = "") => `entrada:${entrada}@${nascido}`;

// O que a pessoa digitou numa conversa do painel. Quem chama é o servidor, só com o `digitado` que a tela mediu tecla a tecla.
// Telegram e WhatsApp não anotam: o OpenClaw entrega a mensagem sem dizer se foi encaminhada, e junta várias numa só.
export async function anotarCitados(banco, { pessoa, chave, digitado }) {
  const citados = destinosCitados(digitado);
  if (citados.length) await banco.guardar(escopoDaConversa(pessoa, chave), "", citados);
}

// O destino está escrito numa linha do cartão? Só o que a pessoa pôde ler vira conhecido.
export function apareceuNoCartao(detalhes, destino) {
  // O id do Notion é guardado sem os hífens; no resto, o valor é o mesmo.
  const limpo = (s) => { const t = String(s).toLowerCase().replace(/^#/, ""); return /^notion:/.test(destino) ? t.replace(/-/g, "") : t; }, alvo = limpo(nomeDoDestino(destino));
  return alvo !== "" && (detalhes ?? []).some(([, v]) => String(v).split(/[\s,;]+/).some((p) => limpo(p) === alvo));
}

const PEDE = Object.freeze({ passa: false, sempre: false, porque: null, lidos: undefined, destinos: null, conta: null });
const DESTINO_NOVO = "É a primeira vez que ele manda para este destino.";
const SEMPRE_PEDE = "Este tipo de ação sempre pede o seu sim.";
const SEM_CONTA = "Não deu para saber de qual conta sai.";

/**
 * `banco`: autonomia-banco.mjs (`naTabela` ou `emMemoria`). `leitor`: destinos-lidos.mjs. `lerAgentes()`: config/agentes.json, só
 * para saber se o agente existe e quando nasceu. Nada fica guardado entre chamadas: desligar vale na ação seguinte.
 */
export function criarAutonomia({ lerAgentes, banco, leitor }) {
  return {
    /**
     * { passa, modo, sempre, porque, lidos, destinos, conta }.
     *   modo      "sozinho" ou "sempre", quando passa
     *   sempre    o cartão pode oferecer "Sempre deixar"
     *   porque    por que um agente que age sozinho perguntou
     *   lidos     destinos que saíram do servidor e não estão nos parâmetros (o cartão mostra); null = não deu para ler
     *   destinos  o que vira conhecido se a pessoa aprovar; `conta`: onde
     * `espera`: os agentes que esperam a resposta deste, numa corrente ([] = a pessoa fala direto; null = não deu para saber).
     */
    async avaliar({ entrada, pessoas, toolName, params = {}, conversa, espera = [] }) {
      const pessoa = pessoaDaEntrada(entrada), perfil = Object.hasOwn(pessoas ?? {}, pessoa) ? pessoas[pessoa] : null;
      const x = examinar(toolName, params), daComposio = acaoDaComposio(toolName);
      const conta = x ? await leitor.conta({ entrada, app: x.app, conta: params?.conta }).catch(() => null) : null;
      const lidos = x?.ler ? await leitor.destinos({ ler: x.ler, params, conta }).catch(() => null) : undefined;
      const destinos = x && !x.porque && lidos !== null ? [...new Set([...x.destinos, ...(lidos ?? [])])].sort() : null;
      const visto = { ...PEDE, lidos, destinos, conta };
      if (perfil?.dono !== true && perfil?.agirSemAprovacao !== true) return visto;
      if (!Array.isArray(espera)) return visto;
      let quem, estado;
      try {
        const todos = lerAgentes();
        quem = [...new Set([agenteDaEntrada(entrada), ...espera])].map((id) => (Object.hasOwn(todos, id) ? { agente: id, nascido: String(todos[id].criadoEm ?? "") } : null));
        if (quem.some((q) => !q)) return visto;
        estado = await banco.estado(quem);
      } catch { return visto; }
      const ligado = (q) => estado.ligados.has(chaveDoAgente(q));
      const todosLigados = quem.every(ligado), acao = nomeDaAcao(toolName);
      const nega = (porque) => ({ ...visto, porque: ligado(quem[0]) ? porque : null });
      if (!x) return nega(daComposio || /__/.test(String(toolName ?? "")) ? SEMPRE_PEDE : null);
      if (x.porque) return nega(x.porque);
      if (!conta) return nega(SEM_CONTA);
      const liberado = (q) => ligado(q) || estado.sempre.some((s) => chaveDoAgente(s) === chaveDoAgente(q) && s.conta === conta.id && s.acao === acao);
      if (!quem.every(liberado)) return { ...visto, sempre: perfil.dono === true && !espera.length };
      if (!destinos || (x.destino && !destinos.length && lidos !== undefined)) return nega(ILEGIVEL);
      if (destinos.length) {
        let sabidos;
        try { sabidos = await banco.conhecidos({ entrada: escopoDaEntrada(entrada, quem[0].nascido), conta: conta.id, conversa: escopoDaConversa(pessoa, conversa) }, destinos); } catch { return visto; }
        if (!destinos.every((d) => sabidos.has(d))) return nega(DESTINO_NOVO);
      }
      return { ...visto, passa: true, modo: todosLigados ? SOZINHO : "sempre" };
    },
    // Passou com o "sim" de uma pessoa. `pedido` é o registro aprovado: só vira conhecido o que estava no cartão dele.
    async aprovada({ entrada, pedido }) {
      const g = pedido?.alcance;
      if (!g?.conta || !Array.isArray(g.destinos)) return;
      const vistos = g.destinos.filter((d) => apareceuNoCartao(pedido.detalhes, d));
      if (!vistos.length) return;
      try {
        const a = lerAgentes()[agenteDaEntrada(entrada)];
        if (a) await banco.guardar(escopoDaEntrada(entrada, String(a.criadoEm ?? "")), g.conta, vistos);
      } catch { /* na próxima, pergunta */ }
    },
  };
}
export { FORA_DO_COMUM, ILEGIVEL };
