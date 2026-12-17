// Rotina de horário vira conversa nova no histórico do agente dela no painel (a da Revy, sem agente, no da Revy): o pedido da rotina como primeira
// mensagem (marcada `rotina`, nunca como se o dono tivesse escrito) e a resposta inteira do agente. O dono abre e continua.
//
// Dois caminhos, conforme o agente roda:
// - Agente do gateway (comum): o timer roda como sempre, com a sessão = id da conversa (a mesma regra do chat do painel,
//   --session-id = conversa), e grava a conversa com a troca no fim. Continuar no painel retoma a mesma sessão.
// - Agente de Prospecção (só Claude Code): o timer não chama o gateway (a entrada dele lá não tem tool nenhuma). Abre a
//   conversa com o pedido e põe um item na fila das rotinas (rotina_itens, item `horario@<ms>`); o painel, que tem o
//   Claude Code, roda o pedido nessa conversa (claudeCode.enviar, como uma mensagem do chat) e grava a resposta. A sessão
//   do Claude Code é a da conversa, então ela continua de onde a rotina parou.
// A Revy segue o caminho do gateway: sem `agente` na rotina, a conversa grava sem agente e abre na Revy.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { REVY, lerAgentes, tipoDoAgente } from "../agente/agentes.mjs";
import { CLAUDE_CODE } from "../agente/modelo.mjs";
import { PREAMBULO, eDeUmaVez, entregarResposta, lerCrons, removerCron, rotinaLigada } from "../aprovacao/crons.mjs";
import { arquivoCronsLog } from "../comum/caminhos.mjs";
import { moduloLigado } from "../comum/cliente.mjs";
import { registrarErro } from "../comum/erros.mjs";
import { registrarAviso } from "../operacao/avisos.mjs";
import { CONTA_DA_PROSPECCAO } from "../prospeccao/config.mjs";

const FUSO = "America/Sao_Paulo";
const MAX_NOME = 50;
// Agente ocupado (o dono conversando com ele, outra execução da Prospecção, sem vaga de processo): tenta de novo em 2 min,
// por até 1 h; depois disso a rotina falha e o dono fica sabendo. Painel reiniciado no meio: roda de novo, no máximo 2 vezes.
const ESPERA_OCUPADO_MS = 2 * 60_000;
const DESISTE_DEPOIS_MS = 60 * 60_000;
const MAX_TENTATIVAS = 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nomeDe = (c) => {
  const n = String(c.nome || c.pedido || "Rotina").replace(/\s+/g, " ").trim();
  return n.length > MAX_NOME ? `${n.slice(0, MAX_NOME - 1)}…` : n;
};
const diaDe = (agora) => new Date(agora).toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" });

/** "Rotina: Prospecção da manhã — 17/12" (dia em São Paulo). */
export const tituloDaRotina = (c, agora) => `Rotina: ${nomeDe(c)} — ${diaDe(agora)}`;

/** A primeira mensagem da conversa: o pedido da rotina, marcado como dela (o painel a desenha como "Rotina", não como do dono). */
export const falaDaRotina = (c, agora) => ({ role: "user", texto: String(c.pedido ?? ""), rotina: { id: String(c.id), nome: nomeDe(c), titulo: tituloDaRotina(c, agora) }, quando: agora });

/** O agente da rotina roda no Claude Code do painel (Prospecção com o módulo ligado)? */
export function rodaNoPainel(raiz, c) {
  if (!c?.agente || c.agente === REVY) return false;
  let agentes;
  try { agentes = lerAgentes(raiz); } catch { return false; }
  return Object.hasOwn(agentes, c.agente) && tipoDoAgente(agentes[c.agente]) === "prospeccao" && moduloLigado("prospeccao", raiz);
}

// O modelo do agente de Prospecção é o do bloco dele (o mesmo das rodadas); Claude (assinatura) usa a conta do bloco ou a padrão.
function escolhaDaProspeccao(raiz, agente) {
  const b = lerAgentes(raiz)[agente]?.prospeccao ?? {};
  const modelo = b.modelo ?? CLAUDE_CODE.ref;
  return { modelo, esforco: b.esforco ?? null, conta: modelo === CLAUDE_CODE.ref ? (b.conta ?? CONTA_DA_PROSPECCAO) : null };
}

/**
 * O lado do timer, que `rodarDevidos` recebe como `chat`. `conversas` é criarConversas (ops/empresa/conversas.mjs) e
 * `fila`, filaNoBanco (ops/rotinas/fila.mjs).
 */
export function chatDasRotinas({ raiz, conversas, fila, novoId = randomUUID }) {
  return {
    rodaNoPainel: (c) => rodaNoPainel(raiz, c),
    /** Prospecção: abre a conversa com o pedido e põe o item na fila do painel. Devolve o id da conversa. */
    async enfileirar(c, { agora }) {
      const conversa = novoId();
      const { modelo, esforco, conta } = escolhaDaProspeccao(raiz, c.agente);
      const r = await conversas.registrar(c.pessoa, { id: conversa, agente: c.agente, modelo, esforco, contaClaude: conta, mensagens: [falaDaRotina(c, agora)] }, { titulo: tituloDaRotina(c, agora) });
      if (!r) throw new Error("a conversa da rotina não foi criada");
      await fila.registrar(c.id, [{ id: `horario@${agora}`, conversa, agendada: agora }], { estado: "fila", agora });
      return conversa;
    },
    /** Agente do gateway (ou a Revy, sem agente): grava a conversa (id = sessão da execução) com o pedido e a resposta. Devolve o id, ou null. */
    async registrar(c, { conversa, texto, agora }) {
      const r = await conversas.registrar(c.pessoa, { id: conversa, agente: c.agente, mensagens: [falaDaRotina(c, agora), { role: "assistant", texto: String(texto ?? ""), quando: agora }] }, { titulo: tituloDaRotina(c, agora) });
      return r?.id ?? null;
    },
  };
}

// As rotinas de horário que o painel roda: ligadas, sem gatilho, de agente de Prospecção.
const doPainel = (raiz) => lerCrons(raiz).filter((c) => rotinaLigada(c) && !c.gatilho && rodaNoPainel(raiz, c));

/**
 * O lado do painel: a cada tique pega um item da fila e roda o pedido no Claude Code, na conversa que o timer abriu.
 * `claudeCode.enviar` é o mesmo do chat; `enviar(destino, texto)` entrega como a rotina de sempre (entregaDoAmbiente).
 * `durante(fn)` segura o deploy enquanto roda.
 */
export function criarRotinasNoChat({ raiz, fila, conversas, claudeCode, enviar, agora = Date.now, durante = (fn) => fn(), env = process.env }) {
  let ocupado = false;
  const log = (linha) => {
    try { mkdirSync(dirname(arquivoCronsLog(raiz)), { recursive: true }); appendFileSync(arquivoCronsLog(raiz), JSON.stringify({ quando: new Date(agora()).toISOString(), ...linha }) + "\n"); } catch { /* sem log, segue */ }
  };
  const anotar = (c, frase) => { try { registrarErro(raiz, { pessoa: /^[a-z][a-z0-9-]*$/.test(c.pessoa) ? c.pessoa : null, origem: "cron", tipo: "cron", frase, agora: agora() }); } catch { /* idem */ } };
  const naConversa = (c, conversa, texto) => conversas.registrar(c.pessoa, { id: conversa, agente: c.agente, mensagens: [{ role: "assistant", texto, quando: agora() }] }).catch(() => null);

  async function falhar(c, prox, conversa, motivo) {
    await fila.concluir(c.id, prox.item, { estado: "falhou", motivo, agora: agora() });
    log({ id: c.id, pessoa: c.pessoa, conversa, erro: motivo });
    anotar(c, motivo);
    if (conversa) await naConversa(c, conversa, `_A rotina não terminou: ${motivo}. Escreva aqui para pedir de novo._`);
    registrarAviso(raiz, { tipo: "alerta", titulo: nomeDe(c), texto: `A rotina "${nomeDe(c)}" não terminou: ${motivo}.`, agora: agora(), ...(conversa && { link: `/conversa?abrir=${conversa}` }) });
    return "falhou";
  }

  async function rodar(c, prox) {
    const conversa = prox.dados?.conversa;
    if (typeof conversa !== "string" || !UUID.test(conversa)) return falhar(c, prox, null, "item sem conversa");
    if (prox.tentativas > MAX_TENTATIVAS) return falhar(c, prox, conversa, "parou no meio mais de uma vez");
    const { modelo, esforco, conta } = escolhaDaProspeccao(raiz, c.agente);
    let r;
    try {
      r = await durante(() => claudeCode.enviar({ texto: PREAMBULO + c.pedido, conversa, esforco, pessoa: c.pessoa, conta: conta ?? undefined, modelo, agente: c.agente }));
    } catch (e) {
      // Agente ocupado agora: tenta de novo daqui a pouco, sem gastar tentativa.
      const ocupadoAgora = e?.status === 409 || (e?.status === 503 && !/logad|login|chave/i.test(e?.message ?? ""));
      if (ocupadoAgora && agora() - (prox.chegou ?? agora()) < DESISTE_DEPOIS_MS) {
        await fila.adiar(c.id, prox.item, { retomarEm: agora() + ESPERA_OCUPADO_MS, motivo: "agente ocupado", devolverTentativa: true });
        return "adiada";
      }
      return falhar(c, prox, conversa, e?.status === 429 ? "a conta do Claude chegou ao limite" : String(e?.message ?? "o Claude Code falhou").slice(0, 200));
    }
    const texto = String(r?.mensagem ?? "");
    await naConversa(c, conversa, texto || "(sem texto)");
    await fila.concluir(c.id, prox.item, { estado: "feito", agora: agora() });
    const falhas = [];
    const { entregas } = await entregarResposta({ raiz, c, texto, enviar, registrar: (linha) => log({ ...linha, conversa }), falhas, anotar, agora: agora(), conversa, env });
    if (entregas.length && eDeUmaVez(c)) { try { removerCron(raiz, c.id); } catch { /* o lembrete fica na lista; o dono apaga */ } }
    return "feito";
  }

  /** Um item por vez. Devolve o que fez: "vazio", "ocupado", "feito", "adiada" ou "falhou". */
  async function tique() {
    if (ocupado) return "ocupado";
    ocupado = true;
    try {
      const crons = new Map(doPainel(raiz).map((c) => [c.id, c]));
      const prox = await fila.proximo([...crons.keys()], agora());
      if (!prox) return "vazio";
      if (!(await fila.tomar(prox.rotina, prox.item, agora()))) return "vazio";
      return await rodar(crons.get(prox.rotina), { ...prox, tentativas: prox.tentativas + 1 });
    } finally { ocupado = false; }
  }

  /** Subida do painel: o que estava rodando morreu com o processo anterior e volta à fila (conta como tentativa). */
  const recuperar = () => fila.devolverRodando({ rotinas: doPainel(raiz).map((c) => c.id) });

  return { tique, recuperar };
}
