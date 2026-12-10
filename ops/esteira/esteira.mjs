// Orquestrador da esteira do Desenvolvedor: cria o card, roda cada etapa (um `claude` por etapa, pelo claudeCode.rodarEtapa),
// leva as perguntas ao Gustavo e traz as respostas, e conclui a etapa. O estado durável fica no banco (cards.mjs); aqui só
// ficam, em memória, os processos vivos deste painel e as perguntas que esperam resposta.
// Toda escrita que vem do fim de uma rodada passa o `despacho` dela: se outra rodada já é dona do card, nada muda (decisão 29).
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { lerAgentes } from "../agente/agentes.mjs";
import { contaEfetiva, lerContas, pastaDaConta } from "../claude-code/contas.mjs";
import { resumoDoTurno } from "../claude-code/commit.mjs";
import { PASTA_SUPERPOWERS } from "../claude-code/superpowers.mjs";
import { mascarar, segredosPadrao } from "../comum/mascara.mjs";
import { erro } from "../comum/util.mjs";
import { criarCard as novoCard, desfazerResposta, evento, eventos, lerCard, mudar } from "./cards.mjs";
import { ESTEIRA_PADRAO, ehOBrain } from "./config.mjs";
import { COM_O_GUSTAVO, EMBUTIDAS, SKILLS_DA_ETAPA, lerMarcador, pedidoDaEtapa, pronta, seguinte } from "./etapas.mjs";
import { gravarComandos, lerComandos, pastaDeTrabalho, publicar } from "./pasta.mjs";

export const OUTRO_CARD = "Outro card está com você agora. Responda ou pare aquele primeiro.";
export const JA_RESPONDIDA = "Essa pergunta já foi respondida.";
export const PRAZO_DA_PERGUNTA = 30 * 60_000;
const SEM_VAGA = "Já há etapas demais rodando. Espere uma acabar.";
const MUDOU = "O card mudou; recarregue.";
const LIMITE_PEDIDO = 20_000;
const LIMITE_MENSAGEM = 4000;
const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function numeroDoCard(numero) {
  const n = Number(numero);
  if (!Number.isInteger(n) || n <= 0) throw erro(400, "Card inválido.");
  return n;
}

// Pastas de plugin do Claude Code (`<pasta da conta>/plugins/installed_plugins.json`), a mesma leitura do gustavo-kit:
// registro sem installPath não conta, arquivo torto vale nenhum.
function pluginsInstalados(pastaConta) {
  try {
    const { plugins } = JSON.parse(readFileSync(join(pastaConta, "plugins", "installed_plugins.json"), "utf8"));
    return Object.values(plugins ?? {}).flatMap((rs) => (Array.isArray(rs) ? rs : [])).map((r) => r?.installPath).filter((p) => typeof p === "string" && p);
  } catch { return []; }
}

// `<base>/**/<nome>/SKILL.md`, sem descer em node_modules nem .git.
function achaNoPlugin(base, nome, fundo = 8) {
  let nivel = [base];
  for (let i = 0; i <= fundo && nivel.length; i++) {
    const proximo = [];
    for (const dir of nivel) {
      let itens;
      try { itens = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const d of itens) {
        if (!d.isDirectory() && !d.isSymbolicLink()) continue;
        if (d.name === "node_modules" || d.name === ".git") continue;
        const sub = join(dir, d.name);
        if (d.name === nome && existsSync(join(sub, "SKILL.md"))) return true;
        proximo.push(sub);
      }
    }
    nivel = proximo;
  }
  return false;
}

// Os lugares que o `claude` sem --restricted lê: as skills da pasta da conta (a extra liga a `skills` na da pessoal,
// contas.mjs), o superpowers do --plugin-dir e os plugins instalados na conta.
export function skillExiste(nome, { conta = "pessoal", home = homedir(), superpowers = PASTA_SUPERPOWERS } = {}) {
  let pasta;
  try { pasta = pastaDaConta(conta, home); } catch { pasta = pastaDaConta("pessoal", home); }
  if (existsSync(join(pasta, "skills", nome, "SKILL.md"))) return true;
  if (existsSync(join(superpowers, "skills", nome, "SKILL.md"))) return true;
  return pluginsInstalados(pasta).some((p) => achaNoPlugin(p, nome));
}

// As skills da etapa que não estão no disco. As EMBUTIDAS (vêm no binário) nunca são procuradas.
export function skillsQueFaltam(etapa, { conta, home, existe = skillExiste } = {}) {
  return (SKILLS_DA_ETAPA[etapa] ?? []).filter((n) => !EMBUTIDAS.includes(n) && !existe(n, { conta, home }));
}

const textoDoResultado = (r) => resumoDoTurno(r?.textos?.length ? r.textos : [r?.texto]).resposta;

export function criarEsteira({
  raiz, banco, claudeCode, ciclo, sincronizar, conversas, agora = () => Date.now(), registrarPasso = () => {},
  durante = (fn) => fn(), limites = null, checagem = null, env = process.env, home = homedir(),
  segredos = segredosPadrao, prazoDaPergunta = PRAZO_DA_PERGUNTA,
  temporizador = { definir: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, limpar: (t) => clearTimeout(t) },
}) {
  // numero -> rodada viva { numero, etapa, comGustavo, parar, controle, despacho, encerrada }. Uma reserva da criação
  // (chave Symbol) conta como etapa com o Gustavo trabalhando.
  const vivas = new Map();
  // numero -> Map(id -> { resolver, timer, entrada }): as perguntas abertas de cada card.
  const perguntas = new Map();
  // Tudo que roda em segundo plano (rodadas, expirações): o `ocioso` espera acabar.
  const emVoo = new Set();
  const acompanhar = (p) => { emVoo.add(p); p.finally(() => emVoo.delete(p)); return p; };

  const esteiraDe = (agente) => lerAgentes(raiz)[agente]?.esteira ?? null;
  const freiosDe = (agente) => esteiraDe(agente)?.freios ?? ESTEIRA_PADRAO.freios;
  const ligadasDe = (agente) => esteiraDe(agente)?.etapas ?? ESTEIRA_PADRAO.etapas;
  const temPergunta = (entrada) => [...(perguntas.get(entrada.numero)?.values() ?? [])].some((p) => p.entrada === entrada);
  const soltar = (entrada) => { if (vivas.get(entrada.numero) === entrada) vivas.delete(entrada.numero); };
  const anotar = (numero, tipo, dados) => evento(banco, numero, tipo, dados).catch((e) => console.error(`esteira: evento ${tipo} do card ${numero} falhou: ${e.message}`));
  const naConversa = async (card, role, texto) => {
    try { await conversas.registrar(card.pessoa, { id: card.conversa, agente: card.agente, mensagens: [{ role, texto: mascarar(texto, segredos()) }] }); }
    catch (e) { console.error(`esteira: conversa do card ${card.numero} não gravou: ${e.message}`); }
  };

  // Vagas: no máximo `freios.processos` vivos, 1 em segundo plano e 1 com o Gustavo. A outra etapa com o Gustavo parada numa
  // pergunta cede a vaga (devolvida para quem chama encerrar); trabalhando, recusa. Síncrona: quem chama ocupa a vaga sem await.
  function conferirVaga(numero, comGustavo, freios) {
    const outras = [...vivas.values()].filter((v) => v.numero !== numero);
    let ceder = [];
    if (comGustavo) {
      ceder = outras.filter((v) => v.comGustavo);
      if (ceder.some((v) => v.reserva || !temPergunta(v))) throw erro(409, OUTRO_CARD);
    }
    const resto = outras.filter((v) => !ceder.includes(v));
    if (resto.length >= freios.processos || (!comGustavo && resto.some((v) => !v.comGustavo))) throw erro(409, SEM_VAGA);
    return ceder;
  }

  function fecharPerguntas(entrada) {
    const abertas = perguntas.get(entrada.numero);
    if (!abertas) return [];
    const ids = [];
    for (const [id, p] of abertas) {
      if (p.entrada !== entrada) continue;
      temporizador.limpar(p.timer);
      abertas.delete(id);
      ids.push(id);
      p.resolver(null);
    }
    if (!abertas.size) perguntas.delete(entrada.numero);
    return ids;
  }

  // Preempção, pergunta expirada ou cancelamento: a vaga sai na hora e o processo é abortado. O card não muda aqui.
  function encerrar(entrada, motivo) {
    if (entrada.encerrada) return [];
    entrada.encerrada = motivo;
    // Aborta antes de soltar as perguntas: a resposta null que elas recebem não vira um deny no stdin de quem já morre.
    entrada.parar.abort();
    soltar(entrada);
    return fecharPerguntas(entrada);
  }

  async function travar(numero, motivo, despacho) {
    const c = await mudar(banco, numero, { estado: "travou", motivo }, { despacho });
    if (c) await anotar(numero, "travou", { motivo });
    return c;
  }

  // Limite da assinatura: o card volta à fila para quando a janela renova, com a mesma sessão. Não conta como volta.
  async function porLimite(card, limite, despacho) {
    const voltaEm = Number.isFinite(limite?.voltaEm) ? new Date(limite.voltaEm) : null;
    const c = await mudar(banco, card.numero, { estado: "na-fila", retomarEm: voltaEm, motivo: `limite da conta ${card.conta ?? "pessoal"}`, retomar: true }, { despacho });
    if (c) await anotar(card.numero, "limite", { voltaEm: voltaEm?.toISOString() ?? null });
    return c;
  }

  function aoPergunta(card, entrada, { id, perguntas: lista }) {
    if (entrada.encerrada || typeof id !== "string" || !id) return Promise.resolve(null);
    const numero = card.numero;
    return new Promise((resolver) => {
      const abertas = perguntas.get(numero) ?? new Map();
      perguntas.set(numero, abertas);
      // Passou do prazo: o processo é encerrado e a resposta, quando vier, reabre a etapa com --resume (decisão 24).
      const timer = temporizador.definir(() => {
        const ids = encerrar(entrada, "expirou");
        acompanhar((async () => { for (const i of ids) await anotar(numero, "pergunta-expirou", { id: i }); })());
      }, prazoDaPergunta);
      abertas.set(id, { resolver, timer, entrada });
      acompanhar(anotar(numero, "pergunta", { id, perguntas: lista ?? [] }));
      try { registrarPasso(card.conversa, { tipo: "pergunta", id, perguntas: lista ?? [] }); } catch { /* sem passo, a pergunta segue no evento */ }
    });
  }

  function rodada(card, etapa, entrada, { texto, sessao, primeira, pasta }) {
    return acompanhar((async () => {
      let resultado;
      try {
        resultado = await durante(() => claudeCode.rodarEtapa({
          card, etapa, texto, sessao, primeira, extraDirs: [pasta], sinal: entrada.parar.signal,
          aoPergunta: (p) => aoPergunta(card, entrada, p),
          aoControle: (c) => { entrada.controle = c; },
        }));
      } catch (e) {
        fecharPerguntas(entrada);
        soltar(entrada);
        if (entrada.encerrada) return;
        if (e?.limite) { await porLimite(card, e.limite, entrada.despacho); return; }
        await travar(card.numero, e?.message ?? String(e), entrada.despacho);
        return;
      }
      fecharPerguntas(entrada);
      try { await concluir(card, etapa, resultado, entrada.despacho, entrada); }
      catch (e) { await travar(card.numero, `A etapa ${etapa} não fechou: ${e?.message ?? e}`, entrada.despacho).catch(() => {}); }
      finally { soltar(entrada); }
    })().catch((e) => console.error(`esteira: rodada do card ${card.numero} falhou: ${e?.message ?? e}`)));
  }

  // `texto`: o pedido no lugar do pedidoDaEtapa (resposta que reabre, motivo de etapa incompleta). `substituir`: a rodada
  // do próprio card que está concluindo e passa a vaga para a etapa seguinte. `dono`: o despacho dessa rodada; com ele,
  // toda escrita só vale se ela ainda é a dona do card (cancelado no meio do concluir não revive nem roda de novo).
  async function iniciar(card, etapa, { retomar = false, texto = null, substituir = null, dono } = {}) {
    const numero = card.numero;
    const atual = vivas.get(numero);
    if (atual && atual !== substituir) throw erro(409, "Este card já tem uma etapa rodando.");
    const comGustavo = COM_O_GUSTAVO.includes(etapa);
    // Skills antes da vaga (leitura síncrona do disco): faltando a de abertura, o card trava sem encerrar outro card.
    const faltam = skillsQueFaltam(etapa, { conta: card.conta ?? "pessoal", home });
    const abertura = SKILLS_DA_ETAPA[etapa]?.[0];
    if (abertura && faltam.includes(abertura)) {
      if (atual) soltar(atual);
      await travar(numero, `Falta a skill ${abertura} na VPS. Rode o sync.py link --set esteira do gustavo-kit.`, dono);
      return null;
    }
    for (const outra of conferirVaga(numero, comGustavo, freiosDe(card.agente))) encerrar(outra, "preemptada");
    const entrada = { numero, etapa, comGustavo, parar: new AbortController(), controle: null, despacho: null, encerrada: null };
    vivas.set(numero, entrada);
    try {
      for (const n of faltam) await anotar(numero, "aviso", { texto: `Falta a skill ${n} na VPS; a etapa ${etapa} roda sem ela.` });
      // Mensagens guardadas desde o começo da etapa anterior, e a saída da última checagem, se falhou.
      const lidos = await eventos(banco, numero);
      let desde = -1;
      lidos.forEach((e, i) => { if (e.tipo === "etapa") desde = i; });
      const mensagens = lidos.slice(desde + 1).filter((e) => e.tipo === "mensagem" && typeof e.dados?.texto === "string").map((e) => e.dados.texto);
      const ultimaChecagem = lidos.filter((e) => e.tipo === "checagem").at(-1);
      const falha = ultimaChecagem?.dados?.ok === false ? ultimaChecagem.dados.saida ?? null : null;
      const despacho = randomUUID();
      const sessao = retomar && card.sessao ? card.sessao : randomUUID();
      const gravado = await mudar(banco, numero, { despacho, sessao, retomar: false, etapa, estado: comGustavo ? "grill" : "fazendo", motivo: null, retomarEm: null }, { despacho: dono });
      if (!gravado && dono !== undefined) { soltar(entrada); return null; }
      if (!gravado) throw erro(404, "Card não encontrado.");
      await anotar(numero, "etapa", { etapa, despacho, nova: !retomar });
      if (entrada.encerrada) {
        // Cancelado durante a preparação: o cancelamento pode ter gravado antes deste mudar, então grava de novo.
        if (entrada.encerrada === "cancelada") return mudar(banco, numero, { estado: "cancelado", despacho: null }, { despacho });
        return gravado;
      }
      entrada.despacho = despacho;
      const pasta = pastaDeTrabalho(raiz, numero);
      const cmds = lerComandos(raiz, gravado.projeto);
      let pedido = texto ?? pedidoDaEtapa({ card: gravado, etapa, pasta, comandos: cmds.checagem || cmds.preparo ? cmds : null, mensagens, falha });
      if (texto && mensagens.length) pedido += `\n\nMensagens do Gustavo:\n${mensagens.map((m) => `- ${m}`).join("\n")}`;
      rodada(gravado, etapa, entrada, { texto: pedido, sessao, primeira: !(retomar && card.sessao), pasta });
      return gravado;
    } catch (e) {
      soltar(entrada);
      throw e;
    }
  }

  // Reaberturas por etapa incompleta desde o último começo novo (não retomado) desta etapa.
  async function jaReabriu(numero, etapa) {
    const lidos = await eventos(banco, numero);
    let desde = -1;
    lidos.forEach((e, i) => { if (e.tipo === "etapa" && e.dados?.etapa === etapa && e.dados?.nova) desde = i; });
    return lidos.slice(desde + 1).filter((e) => e.tipo === "incompleta" && e.dados?.etapa === etapa).length > 1;
  }

  async function concluir(card, etapa, resultado, despacho, entrada = null) {
    const numero = card.numero;
    const dono = await mudar(banco, numero, {}, { despacho });
    if (!dono) return null;
    if (resultado?.limite) return porLimite(dono, resultado.limite, despacho);
    if (resultado?.erro) return travar(numero, `O Claude Code terminou com erro: ${resultado.erro}`, despacho);
    const resposta = textoDoResultado(resultado);
    if (resposta) await naConversa(dono, "assistant", resposta);
    const pasta = pastaDeTrabalho(raiz, numero);
    const p = pronta(etapa, pasta);
    if (!p.ok) {
      await anotar(numero, "incompleta", { etapa, motivo: p.motivo });
      if (await jaReabriu(numero, etapa)) return travar(numero, `A etapa ${etapa} não fechou duas vezes: ${p.motivo}.`, despacho);
      if (entrada?.encerrada) return null;
      return iniciar(dono, etapa, { retomar: true, substituir: entrada, dono: despacho, texto: `[Painel: a etapa ainda não fechou: ${p.motivo}. Termine o que falta antes de encerrar.]` });
    }
    let atual = dono;
    if (etapa === "grill") {
      const m = lerMarcador(readFileSync(join(pasta, "decisoes.md"), "utf8"));
      atual = await mudar(banco, numero, { tipo: m.tipo, tamanho: m.tamanho, tela: m.tela }, { despacho });
      if (!atual) return null;
      const guardados = lerComandos(raiz, atual.projeto);
      if (m.checagem !== guardados.checagem || m.preparo !== guardados.preparo) {
        try { await gravarComandos(raiz, atual.projeto, atual.repo, { checagem: m.checagem, preparo: m.preparo }, { sincronizar }); }
        catch (e) { await anotar(numero, "aviso", { texto: `Não gravei os comandos de checagem: ${e.message}` }); }
      }
    }
    try {
      const r = await publicar(raiz, atual, { sincronizar });
      if (r.commit === "pendente") await anotar(numero, "aviso", { texto: "O brain estava ocupado; os arquivos do card entram no próximo commit." });
    } catch (e) { await anotar(numero, "aviso", { texto: `Não publiquei os arquivos do card no brain: ${e.message}` }); }
    await anotar(numero, "concluida", { etapa });
    const prox = seguinte({ ...atual, etapa }, ligadasDe(atual.agente));
    if (prox === "aprovacao") return mudar(banco, numero, { estado: "spec-para-aprovar", etapa: "aprovacao" }, { despacho });
    if (COM_O_GUSTAVO.includes(prox)) {
      if (entrada?.encerrada) return null;
      try { return await iniciar(atual, prox, { substituir: entrada, dono: despacho }); }
      catch (e) { return travar(numero, `Não consegui abrir a etapa ${prox}: ${e.message}`, despacho); }
    }
    return atual;
  }

  async function criarCard({ pessoa, agente, repo, pedido, conta = null }) {
    if (typeof pessoa !== "string" || !pessoa) throw erro(400, "Pessoa inválida.");
    const esteira = typeof agente === "string" ? esteiraDe(agente) : null;
    if (!esteira) throw erro(400, "Este agente não tem esteira.");
    if (typeof pedido !== "string" || !pedido.trim() || pedido.length > LIMITE_PEDIDO) throw erro(400, "Pedido inválido.");
    if (conta !== null && conta !== undefined && (typeof conta !== "string" || !conta.trim())) throw erro(400, "Conta inválida.");
    const item = typeof repo === "string" ? esteira.repos.find((r) => r.repo.toLowerCase() === repo.trim().toLowerCase()) : null;
    if (!item) throw erro(400, `O repo ${String(repo)} não está na esteira deste agente.`);
    if (!ehOBrain(item.repo)) {
      const a = await ciclo.alcancaRepo(item.repo);
      if (!a?.ok) throw erro(400, `O gh da VPS não alcança ${item.repo}. Sem isso não sai PR.`);
    }
    // A vaga é conferida antes de criar e fica reservada até o grill ocupá-la: sem card nem conversa soltos no 409.
    const chave = Symbol("reserva");
    conferirVaga(chave, true, esteira.freios);
    vivas.set(chave, { numero: chave, comGustavo: true, reserva: true });
    let card;
    try {
      const escolhida = contaEfetiva({ registro: lerContas(raiz), escolhida: conta ?? undefined, projeto: item.conta });
      const titulo = pedido.trim().split(/\r?\n/)[0].trim().slice(0, 70);
      const conversa = randomUUID();
      await conversas.registrar(pessoa, { id: conversa, agente, titulo, mensagens: [{ role: "user", texto: pedido }] });
      card = await novoCard(banco, { agente, pessoa, repo: item.repo, projeto: item.projeto, conta: escolhida.conta, titulo, pedido, conversa });
      if (escolhida.aviso) await anotar(card.numero, "aviso", { texto: escolhida.aviso });
    } catch (e) {
      vivas.delete(chave);
      throw e;
    }
    vivas.delete(chave);
    return (await iniciar(card, "grill")) ?? (await lerCard(banco, card.numero));
  }

  // Duas respostas à mesma pergunta: a primeira grava o evento; a segunda bate no índice único e leva 409.
  async function responder({ numero, id, respostas }) {
    numero = numeroDoCard(numero);
    if (typeof id !== "string" || !id || id.length > 200) throw erro(400, "Pergunta inválida.");
    if (!objeto(respostas)) throw erro(400, "Respostas inválidas.");
    let gravou;
    try { gravou = await evento(banco, numero, "resposta", { id, respostas }); }
    catch (e) { if (e?.code === "23503") throw erro(404, "Card não encontrado."); throw e; }
    if (!gravou) throw erro(409, JA_RESPONDIDA);
    const abertas = perguntas.get(numero);
    const viva = abertas?.get(id);
    if (viva) {
      abertas.delete(id);
      if (!abertas.size) perguntas.delete(numero);
      temporizador.limpar(viva.timer);
      viva.resolver({ answers: respostas });
      return { entregue: true };
    }
    // Pergunta que o card nunca fez: a resposta sai do registro.
    if (!(await eventos(banco, numero)).some((e) => e.tipo === "pergunta" && e.dados?.id === id)) {
      await desfazerResposta(banco, numero, id);
      throw erro(400, "Essa pergunta não existe neste card.");
    }
    // O processo já não espera esta pergunta (encerrado depois do prazo ou cedido a outro card): a etapa reabre com --resume.
    const texto = `Respostas: ${JSON.stringify(respostas)}`;
    if (vivas.has(numero)) return entregar(numero, texto);
    const card = await lerCard(banco, numero);
    if (!card || card.estado !== "grill" || !COM_O_GUSTAVO.includes(card.etapa)) return { entregue: false };
    let reaberto;
    try { reaberto = await iniciar(card, card.etapa, { retomar: true, texto }); }
    catch (e) {
      if (vivas.has(numero) && e?.status === 409 && e.message !== OUTRO_CARD) return entregar(numero, texto);
      // Sem vaga: a resposta não ficou com ninguém, então sai do registro e pode ser mandada de novo.
      await desfazerResposta(banco, numero, id);
      throw e;
    }
    if (reaberto) return { entregue: true, reaberta: true };
    // A etapa não reabriu (travou na conferência das skills): diz por quê, sem fingir que reabriu.
    const depois = await lerCard(banco, numero);
    return { entregue: true, reaberta: false, ...(depois?.estado === "travou" && { motivo: depois.motivo }) };
  }

  // Para a etapa viva: entra no turno (com `agora`, interrompe e manda, sem await entre os dois). Card parado: guarda.
  function entregarViva(numero, texto, { agora: jaNaHora = false } = {}) {
    const entrada = vivas.get(numero);
    const controle = entrada && !entrada.encerrada ? entrada.controle : null;
    if (!controle) return false;
    if (jaNaHora) controle.interromper();
    return controle.enviar(texto) === true;
  }
  async function entregar(numero, texto) {
    if (entregarViva(numero, texto)) return { entregue: true };
    await anotar(numero, "mensagem", { texto });
    return { entregue: false, guardada: true };
  }

  async function mensagem({ numero, texto, agora: jaNaHora = false }) {
    numero = numeroDoCard(numero);
    if (typeof texto !== "string" || !texto.trim() || texto.length > LIMITE_MENSAGEM) throw erro(400, "Texto inválido.");
    const entregue = entregarViva(numero, texto, { agora: jaNaHora === true });
    const card = await lerCard(banco, numero);
    if (!card) throw erro(404, "Card não encontrado.");
    if (!entregue) await anotar(numero, "mensagem", { texto });
    await naConversa(card, "user", texto);
    return { entregue };
  }

  async function exigirEstado(numero, estados, frase) {
    const card = await lerCard(banco, numeroDoCard(numero));
    if (!card) throw erro(404, "Card não encontrado.");
    if (!estados.includes(card.estado)) throw erro(409, frase);
    return card;
  }

  // Aprovar e pedir mudança gravam só sobre o card que leram (o despacho lido troca de dono): dois cliques, ou aprovar e
  // pedir mudança juntos, e só um vale; o outro leva 409.
  async function aprovar(numero) {
    const card = await exigirEstado(numero, ["spec-para-aprovar"], "Este card não está esperando aprovação.");
    const c = await mudar(banco, card.numero, { estado: "na-fila", etapa: "dev", motivo: null, despacho: randomUUID() }, { despacho: card.despacho });
    if (!c) throw erro(409, MUDOU);
    await anotar(card.numero, "aprovado", {});
    return c;
  }

  async function pedirMudanca(numero, texto) {
    if (typeof texto !== "string" || !texto.trim() || texto.length > LIMITE_MENSAGEM) throw erro(400, "Texto inválido.");
    const card = await exigirEstado(numero, ["spec-para-aprovar"], "Este card não está esperando aprovação.");
    conferirVaga(card.numero, true, freiosDe(card.agente));
    const despacho = randomUUID();
    const dono = await mudar(banco, card.numero, { despacho }, { despacho: card.despacho });
    if (!dono) throw erro(409, MUDOU);
    await anotar(card.numero, "mensagem", { texto });
    await naConversa(card, "user", texto);
    return (await iniciar(dono, "produto", { dono: despacho })) ?? (await lerCard(banco, card.numero));
  }

  async function cancelar(numero) {
    const card = await lerCard(banco, numeroDoCard(numero));
    if (!card) throw erro(404, "Card não encontrado.");
    if (card.estado === "feito" || card.estado === "cancelado") throw erro(409, "Este card já terminou.");
    const viva = vivas.get(card.numero);
    if (viva) encerrar(viva, "cancelada");
    // Sem despacho: o fim de qualquer rodada antiga não grava mais nada.
    const c = await mudar(banco, card.numero, { estado: "cancelado", despacho: null, motivo: "cancelado pelo Gustavo" });
    await anotar(card.numero, "cancelado", {});
    return c;
  }

  // Espera as rodadas e expirações em segundo plano (testes e desligamento).
  async function ocioso() { while (emVoo.size) await Promise.allSettled([...emVoo]); }

  const vivo = (numero) => vivas.has(Number(numero));
  const perguntaAberta = (numero) => [...(perguntas.get(Number(numero))?.keys() ?? [])];

  return { criarCard, iniciar, concluir, responder, mensagem, aprovar, pedirMudanca, cancelar, ocioso, vivo, perguntaAberta };
}
