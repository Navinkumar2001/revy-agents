// Rotina de horário vira conversa nova no histórico do agente dela no painel (a da Revy, sem agente, no da Revy): o pedido da rotina como primeira
// mensagem (marcada `rotina`, nunca como se o dono tivesse escrito) e a resposta inteira do agente. O dono abre e continua.
//
// A rotina roda no mesmo motor do chat do agente (decisão do dono de 19 dez 2026), para a conversa continuar com o histórico:
// - Agente do gateway (comum): o timer roda como sempre, com a sessão = id da conversa (a mesma regra do chat do painel,
//   --session-id = conversa), e grava a conversa com a troca no fim. Continuar no painel retoma a mesma sessão.
// - Agente cujo chat só roda no Claude Code (o de esteira e o de Prospecção com o módulo ligado, a mesma regra do
//   motorDoAgente do painel): o timer não chama o gateway. Abre a conversa com o pedido e põe um item na fila das rotinas
//   (rotina_itens, item `horario@<ms>`); o painel, que tem o Claude Code, roda o pedido nessa conversa (claudeCode.enviar,
//   como uma mensagem do chat) e grava a resposta. A sessão do Claude Code é a da conversa, então ela continua de onde a
//   rotina parou. Antes, a do agente de esteira rodava no gateway e a continuação abria outra sessão, sem o histórico.
// A Revy segue o caminho do gateway: sem `agente` na rotina, a conversa grava sem agente e abre na Revy.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { REVY, lerAgentes, tipoDoAgente } from "../agente/agentes.mjs";
import { CLAUDE_CODE, CLAUDE_CODE_DEEPSEEK, temClaudeCodeDeepseek } from "../agente/modelo.mjs";
import { contaEfetiva, lerContas } from "../claude-code/contas.mjs";
import { PREAMBULO, eDeUmaVez, entregarResposta, lerCrons, notaDoProjeto, projetoDaRotina, removerCron, rotinaLigada } from "../aprovacao/crons.mjs";
import { arquivoCronsLog } from "../comum/caminhos.mjs";
import { moduloLigado } from "../comum/cliente.mjs";
import { registrarErro } from "../comum/erros.mjs";
import { registrarAviso } from "../operacao/avisos.mjs";
import { avisoDoAmbiente } from "../operacao/aviso-de-agente.mjs";
import { CONTA_DA_PROSPECCAO } from "../prospeccao/config.mjs";
import { fuso } from "../comum/fuso.mjs";
import { locale, noIdiomaDe, tx, txFrase } from "../comum/texto.mjs";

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
const diaDe = (agora) => new Date(agora).toLocaleDateString(locale(), { timeZone: fuso(), day: "2-digit", month: "2-digit" });

/** "Rotina: Prospecção da manhã — 17/12" (dia em São Paulo), no idioma de quem é a rotina: é o nome da conversa dela na lista. */
export const tituloDaRotina = (c, agora) => noIdiomaDe(c.pessoa, () => tx`Rotina: ${nomeDe(c)} — ${diaDe(agora)}`);

/** A primeira mensagem da conversa: o pedido da rotina, marcado como dela (o painel a desenha como "Rotina", não como do dono). */
export const falaDaRotina = (c, agora) => ({ role: "user", texto: String(c.pedido ?? ""), rotina: { id: String(c.id), nome: nomeDe(c), titulo: tituloDaRotina(c, agora) }, quando: agora });

// O tipo que decide o motor do chat, como o motorDoAgente do painel: a Prospecção com o módulo desligado é comum.
function tipoNoChat(raiz, agente) {
  const tipo = tipoDoAgente(agente);
  return tipo === "prospeccao" && !moduloLigado("prospeccao", raiz) ? "comum" : tipo;
}

/** O chat do agente da rotina roda no Claude Code do painel (agente de esteira, ou de Prospecção com o módulo ligado)? */
export function rodaNoPainel(raiz, c) {
  if (!c?.agente || c.agente === REVY) return false;
  let agentes;
  try { agentes = lerAgentes(raiz); } catch { return false; }
  return Object.hasOwn(agentes, c.agente) && tipoNoChat(raiz, agentes[c.agente]) !== "comum";
}

// O modelo, o esforço e a conta com que o chat do agente roda, para a rotina rodar igual:
// - Prospecção: os do bloco dela (o mesmo das rodadas); Claude (assinatura) usa a conta do bloco ou a padrão dela.
// - Esteira: a conversa fora de card do chat (conversa.js, escolherNaEsteira) é o Claude Code no esforço alto, na conta padrão.
export function escolhaDoChat(raiz, agente) {
  const a = lerAgentes(raiz)[agente];
  if (tipoNoChat(raiz, a) === "prospeccao") {
    const b = a.prospeccao ?? {};
    const modelo = b.modelo ?? CLAUDE_CODE.ref;
    return { modelo, esforco: b.esforco ?? null, conta: modelo === CLAUDE_CODE.ref ? (b.conta ?? CONTA_DA_PROSPECCAO) : null };
  }
  let conta = "pessoal";
  try { conta = contaEfetiva({ registro: lerContas(raiz) }).conta; } catch { /* registro de contas ilegível: a pessoal, como o chat */ }
  return { modelo: CLAUDE_CODE.ref, esforco: "high", conta };
}

// Sem o Claude à mão (não instalado, sem login) e com a chave do OpenCode, a rotina roda no DeepSeek, como o chat do agente.
// Só quando ninguém escolheu o Claude na ficha dele: a escolha da pessoa não muda sozinha.
async function escolhaQueRoda(raiz, agente, { claudeCode, env }) {
  const escolha = escolhaDoChat(raiz, agente);
  if (escolha.modelo !== CLAUDE_CODE.ref || lerAgentes(raiz)[agente]?.prospeccao?.modelo || !temClaudeCodeDeepseek(env) || typeof claudeCode.estado !== "function") return escolha;
  let login = null;
  try { login = await claudeCode.estado({ forcar: true, conta: escolha.conta ?? "pessoal" }); } catch { /* sem saber do login: segue a escolha, e o envio diz o que falta */ }
  if (!login || login.estado === "logado") return escolha;
  return { modelo: CLAUDE_CODE_DEEPSEEK.ref, esforco: CLAUDE_CODE_DEEPSEEK.padrao, conta: null };
}

// Rotina de projeto: a mesma nota que o timer põe no pedido do gateway (rodarDevidos). Projeto que sumiu, ou que o agente não vê: sem nota.
function notaDaRotina(raiz, c) {
  const p = projetoDaRotina(raiz, c);
  return p ? `${notaDoProjeto(p)}\n` : "";
}

/**
 * O lado do timer, que `rodarDevidos` recebe como `chat`. `conversas` é criarConversas (ops/empresa/conversas.mjs) e
 * `fila`, filaNoBanco (ops/rotinas/fila.mjs).
 */
export function chatDasRotinas({ raiz, conversas, fila, novoId = randomUUID }) {
  return {
    rodaNoPainel: (c) => rodaNoPainel(raiz, c),
    /** Agente que conversa no Claude Code: abre a conversa com o pedido e põe o item na fila do painel. Devolve o id da conversa. */
    async enfileirar(c, { agora }) {
      const conversa = novoId();
      const { modelo, esforco, conta } = escolhaDoChat(raiz, c.agente);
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

// As rotinas de horário que o painel roda: ligadas, sem gatilho, de agente que conversa no Claude Code.
const doPainel = (raiz) => lerCrons(raiz).filter((c) => rotinaLigada(c) && !c.gatilho && rodaNoPainel(raiz, c));

/**
 * O lado do painel: a cada tique pega um item da fila e roda o pedido no Claude Code, na conversa que o timer abriu.
 * `claudeCode.enviar` é o mesmo do chat; `enviar(destino, texto)` entrega como a rotina de sempre (entregaDoAmbiente).
 * `durante(fn)` segura o deploy enquanto roda.
 */
// `tarefas({ pessoa, agente, conversa, rotina, nomeDaRotina, pedido, escolha })`: as ferramentas de tarefa que a rotina de um chat das tarefas tem (consultar e criar), ou {}.
export function criarRotinasNoChat({ raiz, fila, conversas, claudeCode, enviar, agora = Date.now, durante = (fn) => fn(), env = process.env, avisar = avisoDoAmbiente(raiz, { env }), tarefas = () => ({}) }) {
  let ocupado = false;
  const log = (linha) => {
    try { mkdirSync(dirname(arquivoCronsLog(raiz)), { recursive: true }); appendFileSync(arquivoCronsLog(raiz), JSON.stringify({ quando: new Date(agora()).toISOString(), ...linha }) + "\n"); } catch { /* sem log, segue */ }
  };
  const anotar = (c, frase) => { try { registrarErro(raiz, { pessoa: /^[a-z][a-z0-9-]*$/.test(c.pessoa) ? c.pessoa : null, origem: "cron", tipo: "cron", frase, agora: agora() }); } catch { /* idem */ } };
  const naConversa = (c, conversa, texto, escolha = {}) => conversas.registrar(c.pessoa, { id: conversa, agente: c.agente, ...escolha, mensagens: [{ role: "assistant", texto, quando: agora() }] }).catch(() => null);

  async function falhar(c, prox, conversa, motivo) {
    await fila.concluir(c.id, prox.item, { estado: "falhou", motivo, agora: agora() });
    log({ id: c.id, pessoa: c.pessoa, conversa, erro: motivo });
    anotar(c, motivo);
    if (conversa) await naConversa(c, conversa, noIdiomaDe(c.pessoa, () => tx`_A rotina não terminou: ${txFrase(motivo)}. Escreva aqui para pedir de novo._`));
    registrarAviso(raiz, { tipo: "alerta", titulo: nomeDe(c), texto: tx`A rotina "${nomeDe(c)}" não terminou: ${txFrase(motivo)}.`, agora: agora(), ...(conversa && { link: `/conversa?abrir=${conversa}` }) });
    // O push, como o de qualquer agente (aviso-de-agente.mjs): a rotina que falhou pede o dono.
    if (avisar) { try { await avisar({ pessoa: c.pessoa, agente: c.agente ?? null, evento: "rotina-falhou", titulo: noIdiomaDe(c.pessoa, () => (String(c.nome ?? "").trim() ? tx`A rotina não terminou: ${nomeDe(c)}` : tx("Rotina não terminou"))), conversa }); } catch { /* cortesia */ } }
    return "falhou";
  }

  async function rodar(c, prox) {
    const conversa = prox.dados?.conversa;
    if (typeof conversa !== "string" || !UUID.test(conversa)) return falhar(c, prox, null, "item sem conversa");
    if (prox.tentativas > MAX_TENTATIVAS) return falhar(c, prox, conversa, "parou no meio mais de uma vez");
    const { modelo, esforco, conta } = await escolhaQueRoda(raiz, c.agente, { claudeCode, env });
    let r;
    try {
      r = await durante(() => claudeCode.enviar({ texto: PREAMBULO + notaDaRotina(raiz, c) + c.pedido, conversa, esforco, pessoa: c.pessoa, conta: conta ?? undefined, modelo, agente: c.agente, rotina: { id: c.id, versao: c.versao, ...(c.soLe === true && { soLe: true }) },
        ...tarefas({ pessoa: c.pessoa, agente: c.agente, conversa, rotina: c.id, nomeDaRotina: c.nome ?? null, pedido: c.pedido, escolha: { modelo, conta: conta ?? null, esforco: esforco ?? null } }) }));
    } catch (e) {
      // Agente ocupado agora: tenta de novo daqui a pouco, sem gastar tentativa. O 503 `fixo` (sem Claude, sem login, sem
      // chave: doProduto, site/servidor/claude-code.mjs) não passa sozinho e falha já.
      const ocupadoAgora = e?.status === 409 || (e?.status === 503 && e.fixo !== true);
      if (ocupadoAgora && agora() - (prox.chegou ?? agora()) < DESISTE_DEPOIS_MS) {
        await fila.adiar(c.id, prox.item, { retomarEm: agora() + ESPERA_OCUPADO_MS, motivo: "agente ocupado", devolverTentativa: true });
        return "adiada";
      }
      return falhar(c, prox, conversa, e?.status === 429 ? "a conta do Claude chegou ao limite" : String(e?.message ?? "o Claude Code falhou").slice(0, 200));
    }
    const texto = String(r?.mensagem ?? "");
    await naConversa(c, conversa, texto || "(sem texto)", { modelo, esforco });
    await fila.concluir(c.id, prox.item, { estado: "feito", agora: agora() });
    const falhas = [];
    const { entregas } = await entregarResposta({ raiz, c, texto, enviar, registrar: (linha) => log({ ...linha, conversa }), falhas, anotar, agora: agora(), conversa, env, avisar });
    if (entregas.length && eDeUmaVez(c)) { try { removerCron(raiz, c.id); } catch { /* o lembrete fica na lista; o dono apaga */ } }
    return "feito";
  }

  // Item que ficou na fila de uma rotina que saiu do painel (o agente foi apagado e ela passou à Revy, desligada): ninguém mais o
  // roda, e a conversa ficaria só com o pedido. Fecha com o motivo; religada, a rotina roda no gateway.
  async function soltarSemAgente() {
    const fora = new Map(lerCrons(raiz).filter((c) => !c.gatilho && !rodaNoPainel(raiz, c)).map((c) => [c.id, c]));
    const prox = await fila.proximo([...fora.keys()], agora());
    if (!prox || !(await fila.tomar(prox.rotina, prox.item, agora()))) return "vazio";
    return falhar(fora.get(prox.rotina), prox, prox.dados?.conversa, "o agente dela mudou antes de ela rodar");
  }

  /** Um item por vez. Devolve o que fez: "vazio", "ocupado", "feito", "adiada" ou "falhou". */
  async function tique() {
    if (ocupado) return "ocupado";
    ocupado = true;
    try {
      const crons = new Map(doPainel(raiz).map((c) => [c.id, c]));
      const prox = await fila.proximo([...crons.keys()], agora());
      if (!prox) return await soltarSemAgente();
      if (!(await fila.tomar(prox.rotina, prox.item, agora()))) return "vazio";
      return await rodar(crons.get(prox.rotina), { ...prox, tentativas: prox.tentativas + 1 });
    } finally { ocupado = false; }
  }

  /** Subida do painel: o que estava rodando morreu com o processo anterior e volta à fila (conta como tentativa). */
  const recuperar = () => fila.devolverRodando({ rotinas: doPainel(raiz).map((c) => c.id) });

  return { tique, recuperar };
}
