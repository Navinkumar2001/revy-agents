// O dono escreve ao bot do Desenvolvedor ou da Prospecção no Telegram; o gancho do gateway entrega a mensagem aqui pela
// ponte de ops/canal/telegram-painel.mjs. O painel faz o mesmo que a tela faria, pelas mesmas funções.
//
// Desenvolvedor: o que aponta um card vai direto a ele por rotasEsteira.escrever, a mesma porta do "Novo pedido" e dos botões
// do card, sem modelo no meio:
//   - "#12 texto" (ou "card 12: texto") fala com o card 12; "novo pedido: …" (ou /novo) abre um card.
//   - Com um card em foco (o do último aviso de plano, pergunta, PR pronta ou travou que saiu pelo bot do agente, ou o último que
//     o dono criou ou tocou por aqui, ops/canal/telegram-cards.mjs, enquanto não terminou e por até 12 h; a fala do card não muda
//     o foco; sem foco, o único card andando do agente): "parar" para a etapa; "retomar" retoma o card travado; "aprovar" aprova
//     o plano; a pergunta aberta recebe a mensagem como resposta (o número escolhe a opção); com uma etapa rodando, a mensagem
//     entra nela, como o campo da conversa do card. Só palavra explícita aprova ou retoma: "continua" e "segue" são conversa.
//   - Com mais de um card esperando o dono (plano ou pergunta), aprovar, responder e parar pedem o "#N": sem ele, a resposta
//     lista os cards que esperam.
//   - O "sim" à proposta de card que o Dev fez na conversa (ops/canal/proposta-de-card.mjs) abre o card com o pedido proposto.
//     Com um card esperando o dono, o "sim" solto fica ambíguo: o painel pergunta qual dos dois, e a proposta segue viva.
// O resto (nenhum card andando, mais de um sem nada que aponte um, card em foco parado) não é daqui: vai ao gateway, e o Dev
// conversa normalmente; se for pedido de trabalho, ele propõe o card e só o "sim" do dono o abre.
// A resposta curta volta na hora; as falas do card que respondem ao dono, as perguntas e os avisos chegam pelo bot do agente
// (ops/esteira/avisos.mjs).
//
// Prospecção: o turno roda no Claude Code do painel, na conversa do dia "Telegram", com as mesmas ferramentas e permissões do
// chat do painel (claudeCode.enviar, como ops/rotinas/no-chat.mjs). Proposta continua só no cartão do painel: o Telegram
// recebe a fala e o link para aprovar. A resposta sai pelo bot do agente quando o turno acaba.
import { randomUUID } from "node:crypto";
import { lerAgentes } from "../../ops/agente/agentes.mjs";
import { entradaDoPainel } from "../../ops/canal/telegram-painel.mjs";
import { conversaDoDia, guardarConversaDoDia, lerFoco, ligarCard, marcarFoco } from "../../ops/canal/telegram-cards.mjs";
import { cardDaConversa, lerCard, listarCards, nasceuNoChat } from "../../ops/esteira/cards.mjs";
import { linkDoCard, textoDaPergunta } from "../../ops/esteira/avisos.mjs";
import { linkDaTarefa } from "../../ops/esteira/caminho.mjs";
import { chatLigado } from "../../ops/esteira/tarefas-tools.mjs";
import { NOTA_DO_CARTAO } from "../../ops/prospeccao/fala.mjs";
import { escolhaDoChat } from "../../ops/rotinas/no-chat.mjs";
import { confirmaAbrir, ehConfirmacao, pedidoValido } from "../../ops/canal/proposta-de-card.mjs";
import { lerBlocos } from "../publico/blocos.mjs";
import { fuso } from "../../ops/comum/fuso.mjs";
import { locale, noIdiomaDe, perguntaEm, tx, txFrase } from "../../ops/comum/texto.mjs";

const FOCO_MS = 12 * 3600_000;
const FECHADOS = ["feito", "cancelado"];
// Os estados em que o card anda ou espera o dono no meio do trabalho: o "card andando" quando não há foco.
const ANDANDO = ["grill", "na-fila", "fazendo", "spec-para-aprovar", "travou"];
// Os estados com uma etapa rodando: a mensagem solta ao card em foco entra nela.
const RODANDO = ["grill", "fazendo"];
const ESCOLHA = /^\s*(?:#|card\s+#?)(\d{1,9})\b\s*[:.\-–—]?\s*/i;
const NOVO = /^\s*(?:\/novo(?:@\w+)?|novo\s+(?:pedido|card)|new\s+(?:request|card))\s*[:.\-–—]?\s*/i;
const normal = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
const PARAR = new Set(["para", "parar", "pare", "stop", "pode parar", "para o card", "parar o card", "para tudo", "stop it", "stop the card"]);
// Aprovar o plano e retomar o card travado pedem a palavra explícita; "continua", "segue" e "pode seguir" são conversa.
const APROVAR = new Set(["aprovar", "aprovo", "aprova", "aprovado", "pode aprovar", "aprova o plano", "aprovar o plano", "aprovo o plano", "plano aprovado", "approve", "approved", "approve it", "approve the plan"]);
const RETOMAR = new Set(["retomar", "retoma", "retome", "pode retomar", "retoma o card", "retomar o card", "resume", "resume it", "resume the card"]);
// Os estados em que o card pode esperar o dono: o plano (spec-para-aprovar) ou a pergunta aberta de uma etapa.
const ESPERA = ["grill", "fazendo", "spec-para-aprovar"];
const TITULO_CURTO = 40;
const RECOMENDADA = /\s*\((?:recommended|recomendad[oa])\)/gi;
const semMarca = (t) => normal(String(t ?? "").replace(RECOMENDADA, ""));
const ESTADOS = { grill: "entendendo o pedido", "na-fila": "na fila", fazendo: "em andamento", "spec-para-aprovar": "plano esperando aprovação", travou: "travado" };
const diaDe = (ms, idioma = "pt-BR") => new Date(ms).toLocaleDateString(idioma, { timeZone: fuso(), day: "2-digit", month: "2-digit" });
// Turno da Prospecção que passa disto ganha um "Trabalhando nisso" antes da resposta.
const AVISO_DEMORA_MS = 20_000;
const NOTA_TELEGRAM = "[Painel: o dono escreveu pelo Telegram. Ele não vê os cartões daqui: o que for de aprovar continua no cartão do painel, e ele abre pelo link que vai junto. Responda curto, como no celular.]\n\n";

// As respostas para `responder` a partir do texto do dono: número de opção, o rótulo de uma opção ou texto livre.
export function respostasDoTexto(perguntas, texto) {
  const lista = (Array.isArray(perguntas) ? perguntas : []).filter((p) => typeof p?.question === "string");
  const limpo = String(texto ?? "").trim();
  const opcao = (p, t) => {
    const ops = (Array.isArray(p.options) ? p.options : []).filter((o) => typeof o?.label === "string");
    if (/^\d{1,2}$/.test(t)) { const o = ops[Number(t) - 1]; if (o) return o.label; }
    const n = semMarca(t);
    // O rótulo como a pessoa o leu também vale: a opção do painel em inglês responde com o texto gravado.
    return ops.find((o) => [o.label, perguntaEm("en", o.label.replace(RECOMENDADA, ""))].some((r) => semMarca(r) === n))?.label ?? null;
  };
  if (lista.length === 1) return { [lista[0].question]: opcao(lista[0], limpo) ?? limpo };
  const partes = limpo.split(/[\s,;]+/).filter(Boolean);
  if (partes.length === lista.length && partes.every((x, i) => opcao(lista[i], x) !== null)) {
    return Object.fromEntries(lista.map((p, i) => [p.question, opcao(p, partes[i])]));
  }
  return Object.fromEntries(lista.map((p) => [p.question, limpo]));
}

/**
 * `rotasEsteira`: a de site/servidor/esteira.mjs (null sem o módulo). `enviarPeloAgente(agente, texto)`: manda ao dono pelo bot
 * do agente (lança se não der). `pendencias(agente, conversa)`: quantas propostas abertas a conversa deixou (só Prospecção).
 * `durante(fn)` segura o deploy enquanto o turno roda. `proporDaFala(pessoa, agente, fala)`: a proposta de rotina escrita na
 * fala vira o cartão de aprovar, como no chat do painel.
 */
export function criarTelegramNoPainel({ raiz, banco, rotasEsteira = null, claudeCode = null, conversas = null, enviarPeloAgente, pendencias = async () => 0, proporDaFala = async () => {}, agora = () => Date.now(), durante = (fn) => fn(), env = process.env, avisoDemoraMs = AVISO_DEMORA_MS, tarefas = null }) {
  const emVoo = new Set();
  const acompanhar = (p) => { emVoo.add(p); p.finally(() => emVoo.delete(p)); return p; };
  // A fila da Prospecção pelo Telegram, por agente: uma mensagem por vez, na ordem em que chegaram.
  const filas = new Map();

  // ---------------- Desenvolvedor ----------------
  async function cardEmFoco(pessoa, agente) {
    const f = lerFoco(raiz, agente);
    if (f && agora() - f.quando < FOCO_MS) {
      const c = await lerCard(banco, f.numero);
      if (c && c.agente === agente && c.pessoa === pessoa && !FECHADOS.includes(c.estado)) return { card: c, porFoco: true };
    }
    const andando = (await listarCards(banco, { agente, estados: ANDANDO })).filter((c) => c.pessoa === pessoa);
    if (andando.length === 1) return { card: andando[0], porFoco: false };
    return andando.length ? { varios: andando } : null;
  }
  // "#12 texto" (ou "card 12: texto"): o dono escolhe o card.
  async function cardPedido(pessoa, agente, numero) {
    const c = await lerCard(banco, numero);
    return c && c.agente === agente && c.pessoa === pessoa && !FECHADOS.includes(c.estado) ? c : null;
  }

  const perguntaAberta = async (card, pessoa) => {
    try { return (await rotasEsteira.ler("/api/esteira/card", new URLSearchParams({ conversa: card.conversa }), { dono: pessoa }))?.perguntaAberta ?? null; }
    catch { return null; }
  };
  // Os cards do agente que esperam o dono: o plano para aprovar ou uma pergunta aberta. [{ card, tipo: "plano" | "pergunta" }]
  async function esperandoDono(pessoa, agente) {
    const itens = [];
    for (const c of (await listarCards(banco, { agente, estados: ESPERA })).filter((x) => x.pessoa === pessoa)) {
      if (c.estado === "spec-para-aprovar") { itens.push({ card: c, tipo: "plano" }); continue; }
      const p = await perguntaAberta(c, pessoa);
      if (p?.id && p.perguntas?.length) itens.push({ card: c, tipo: "pergunta" });
    }
    return itens;
  }
  const curto = (t) => { const u = String(t ?? "").replace(/\s+/g, " ").trim(); return u.length > TITULO_CURTO ? `${u.slice(0, TITULO_CURTO - 1).trimEnd()}…` : u; };
  const linhas = (itens) => itens.map(({ card: c, tipo }) => `#${c.numero} ${curto(c.titulo)} (${tipo === "plano" ? tx("plano para aprovar") : tx("pergunta aberta")})`).join("\n");
  const exemplo = ({ card: c, tipo }) => (tipo === "plano" ? tx`"#${c.numero} aprovar"` : tx`"#${c.numero}" e a resposta`);
  const quaisEsperam = (itens) => `${tx`${itens.length} cards esperam você:`}\n${linhas(itens)}\n\n${tx`Diga qual: comece com # e o número, como ${exemplo(itens[0])}.`}`;
  const simAmbiguo = (itens) => `${itens.length === 1 ? tx("Você tem um card proposto e um card esperando você:") : tx`Você tem um card proposto e ${itens.length} cards esperando você:`}\n${linhas(itens)}\n\n`
    + tx`Para abrir o card proposto, responda "abre o card". Para responder ao card, comece com # e o número, como ${exemplo(itens[0])}.`;

  const tocou = (agente, numero) => { marcarFoco(raiz, agente, numero, agora()); ligarCard(raiz, numero, agora()); };
  const escrever = (caminho, dados, pessoa) => rotasEsteira.escrever(caminho, dados, { dono: pessoa });
  const dica = () => ` ${tx('Para um pedido novo, comece com "novo pedido:".')}`;

  async function criar(pessoa, agente, pedido) {
    if (!pedido.trim()) return tx('Escreva o pedido depois de "novo pedido:".');
    const { card } = await escrever("/api/esteira/criar", { agente, pedido: pedido.trim() }, pessoa);
    tocou(agente, card.numero);
    const atual = (await lerCard(banco, card.numero)) ?? card;
    const pergunta = atual.repo == null ? await perguntaAberta(atual, pessoa) : null;
    if (pergunta?.perguntas?.length) return `${tx`Abri o card #${card.numero}.`}\n\n${textoDaPergunta(atual, pergunta.perguntas)}`;
    return tx`Abri o card #${card.numero}: ${card.titulo}. Te aviso aqui quando ele perguntar algo ou a PR ficar pronta.`;
  }

  async function doDesenvolvedor({ pessoa, agente, texto, proposta }) {
    if (!rotasEsteira) return { tratada: false };
    const novo = NOVO.exec(texto);
    try {
      // O "sim" à proposta que o Dev acabou de fazer: o card nasce com o pedido proposto, pela mesma rota do Novo pedido.
      // Um "sim" solto com um plano ou uma pergunta esperando o dono pode ser a resposta ao card: ele diz qual, e a proposta segue.
      const proposto = pedidoValido(proposta);
      if (proposto && ehConfirmacao(texto)) {
        if (!confirmaAbrir(texto)) {
          const esperando = await esperandoDono(pessoa, agente);
          if (esperando.length) return { tratada: true, resposta: simAmbiguo(esperando), manterProposta: true };
        }
        return { tratada: true, resposta: await criar(pessoa, agente, proposto) };
      }
      if (novo) return { tratada: true, resposta: await criar(pessoa, agente, texto.slice(novo[0].length)) };
      const escolha = ESCOLHA.exec(texto);
      let achado, escolhido = false;
      if (escolha) {
        const c = await cardPedido(pessoa, agente, Number(escolha[1]));
        if (!c) return { tratada: true, resposta: tx`Não achei o card #${escolha[1]} aberto com este agente.` };
        texto = texto.slice(escolha[0].length).trim();
        if (!texto) { tocou(agente, c.numero); return { tratada: true, resposta: tx`Certo, falando do card #${c.numero}: ${c.titulo}.` }; }
        achado = { card: c, porFoco: true }; escolhido = true;
      } else achado = await cardEmFoco(pessoa, agente);
      const palavra = normal(texto);
      // Sem "#N", com mais de um card esperando o dono: o foco não decide quem é aprovado, parado ou respondido.
      const varios = async () => { const e = escolhido ? [] : await esperandoDono(pessoa, agente); return e.length > 1 ? { tratada: true, resposta: quaisEsperam(e) } : null; };
      if (PARAR.has(palavra) || APROVAR.has(palavra)) { const lista = await varios(); if (lista) return lista; }
      // Nenhum card, ou mais de um sem nada que aponte um: conversa com o Dev no gateway.
      if (!achado || achado.varios) return { tratada: false };
      const { card, porFoco } = achado, n = card.numero;
      const aprovar = APROVAR.has(palavra) && card.estado === "spec-para-aprovar", retomar = RETOMAR.has(palavra) && card.estado === "travou";
      const comando = PARAR.has(palavra) || aprovar || retomar;
      const pergunta = comando ? null : await perguntaAberta(card, pessoa);
      const temPergunta = Boolean(pergunta?.id && pergunta.perguntas?.length);
      // Card em foco parado (na fila, plano esperando, travado) e a mensagem não é comando nem resposta: é conversa.
      if (!escolhido && !comando && !temPergunta && !RODANDO.includes(card.estado)) return { tratada: false };
      if (temPergunta) { const lista = await varios(); if (lista) return lista; }
      // Com o chat das tarefas, "aprovar" sem o número pode ser a resposta a outro assunto: o modelo pede a confirmação, com os botões.
      if ((aprovar || retomar) && !escolhido && chatLigado(raiz, agente)) return { tratada: false };
      // A marca vem antes da ação: a fala que responde ao dono pode chegar antes de a rota voltar.
      tocou(agente, n);
      try {
        if (PARAR.has(palavra)) {
          await escrever("/api/esteira/parar", { numero: n }, pessoa);
          return { tratada: true, resposta: tx`Parei o card #${n}. Escreva "retomar" para seguir, ou "#${n}" e o que mudar.` };
        }
        if (aprovar) {
          // A do chat, só na versão que o popup mostrou por último a ele: aqui o plano não cabe.
          const versao = nasceuNoChat(card) ? await rotasEsteira.planoVisto({ pessoa, numero: n }) : undefined;
          if (versao === null) {
            const link = await linkDaTarefa({ raiz, banco }, card, env);
            return { tratada: true, resposta: link ? tx`Abra o plano da tarefa #${n} para ler e aprovar: ${link}` : tx`Abra o plano da tarefa #${n} para ler e aprovar no painel.` };
          }
          await escrever("/api/esteira/aprovar", { numero: n, ...(versao && { versao }) }, pessoa);
          return { tratada: true, resposta: tx`Aprovado. O card #${n} segue para o Dev.` };
        }
        if (retomar) {
          await escrever("/api/esteira/retomar", { numero: n }, pessoa);
          return { tratada: true, resposta: tx`Retomei o card #${n}.` };
        }
        if (temPergunta) {
          await escrever("/api/esteira/responder", { numero: n, id: pergunta.id, respostas: respostasDoTexto(pergunta.perguntas, texto) }, pessoa);
          return { tratada: true, resposta: tx`Respondi no card #${n}.` };
        }
        const r = await escrever("/api/esteira/mensagem", { numero: n, texto }, pessoa);
        const base = r?.entregue ? tx`Mandei para o card #${n}. A resposta vem aqui.` : r?.reaberta ? tx`O card #${n} voltou a andar com a sua mensagem.` : tx`Guardei no card #${n}. Ele lê no próximo passo.`;
        return { tratada: true, resposta: porFoco ? base : base + dica() };
      } catch (e) {
        if (!e?.status) throw e;
        return { tratada: true, resposta: `Card #${n}: ${txFrase(e.message)}` };
      }
    } catch (e) {
      if (!e?.status) { console.error(`Telegram do painel: ${e?.message ?? e}`); return { tratada: true, resposta: tx("Não consegui falar com a esteira agora. Tente de novo em instantes.") }; }
      return { tratada: true, resposta: txFrase(e.message) };
    }
  }

  // ---------------- Prospecção ----------------
  const comLinkDoCartao = (fala, conversa) => {
    const link = linkDoCard(conversa, env);
    return fala.replace(NOTA_DO_CARTAO, link ? tx`Para aprovar, abra o cartão da proposta no painel: ${link}` : tx("Para aprovar, abra o cartão da proposta na conversa do Telegram, no painel."));
  };

  // Os blocos da fala são do painel (cartão de opções, proposta de rotina): no Telegram viram texto.
  const paraOTelegram = (fala, link) => {
    const { texto, opcoes, rotinas } = lerBlocos(fala);
    const partes = [texto];
    for (const o of opcoes) partes.push([o.pergunta, ...o.opcoes.map((x, i) => `${i + 1}. ${x}`)].filter(Boolean).join("\n"));
    if (rotinas.length) partes.push(`${tx(rotinas.length === 1 ? "Deixei a rotina para você aprovar no painel" : "Deixei as rotinas para você aprovar no painel")}${link ? `: ${link}` : "."}`);
    return partes.filter(Boolean).join("\n\n") || tx("(sem texto)");
  };

  async function turnoDaProspeccao({ pessoa, agente, texto }) {
    const dia = diaDe(agora());
    const { modelo, esforco, conta } = escolhaDoChat(raiz, agente);
    let conversa = conversaDoDia(raiz, agente, dia);
    const fala = { role: "user", texto, quando: agora() };
    if (!conversa || !(await conversas.registrar(pessoa, { id: conversa, agente, mensagens: [fala] }))) {
      conversa = randomUUID();
      const r = await conversas.registrar(pessoa, { id: conversa, agente, modelo, esforco, contaClaude: conta, mensagens: [fala] }, { titulo: `Telegram · ${noIdiomaDe(pessoa, () => diaDe(agora(), locale()))}` });
      if (!r) throw new Error("a conversa do Telegram não foi criada");
      guardarConversaDoDia(raiz, agente, dia, conversa);
    }
    let pronto = false;
    const demora = setTimeout(() => { if (!pronto) enviarPeloAgente(agente, tx("Trabalhando nisso…")).catch(() => {}); }, avisoDemoraMs);
    demora.unref?.();
    let resposta;
    try {
      const r = await durante(() => claudeCode.enviar({ texto: NOTA_TELEGRAM + texto, conversa, pessoa, agente, modelo, esforco: esforco ?? undefined, conta: conta ?? undefined, canal: 'telegram' }));
      resposta = String(r?.mensagem ?? "").trim() || tx("(sem texto)");
    } catch (e) {
      pronto = true; clearTimeout(demora);
      const ocupado = e?.status === 409 || (e?.status === 503 && e.fixo !== true);
      const motivo = ocupado ? tx("Estou ocupado com outra execução agora. Tente de novo em alguns minutos.") : e?.status === 429 ? tx("A conta do Claude chegou ao limite. Tente mais tarde.") : tx`Não consegui responder: ${String(e?.message ?? "erro").slice(0, 200)}`;
      await enviarPeloAgente(agente, motivo).catch(() => {});
      return;
    }
    pronto = true; clearTimeout(demora);
    await conversas.registrar(pessoa, { id: conversa, agente, mensagens: [{ role: "assistant", texto: resposta, quando: agora() }] }).catch(() => null);
    await Promise.resolve().then(() => proporDaFala(pessoa, agente, resposta)).catch(() => {});
    let abertas = 0;
    try { abertas = await pendencias(agente, conversa); } catch { abertas = 0; }
    const link = linkDoCard(conversa, env);
    const espera = abertas > 0 ? `\n\n${abertas === 1 ? tx("Uma proposta espera a sua aprovação no painel") : tx`${abertas} propostas esperam a sua aprovação no painel`}${link ? `: ${link}` : "."}` : "";
    await enviarPeloAgente(agente, paraOTelegram(comLinkDoCartao(resposta, conversa), link) + espera);
  }

  function daProspeccao({ pessoa, agente, texto }) {
    if (!claudeCode || !conversas) return { tratada: false };
    const antes = filas.get(agente);
    const vez = (antes ?? Promise.resolve()).then(() => turnoDaProspeccao({ pessoa, agente, texto })).catch((e) => {
      console.error(`Telegram do painel: turno da Prospecção falhou: ${e?.message ?? e}`);
      return enviarPeloAgente(agente, tx("Não consegui responder agora. Tente de novo em instantes.")).catch(() => {});
    });
    filas.set(agente, vez);
    acompanhar(vez.finally(() => { if (filas.get(agente) === vez) filas.delete(agente); }));
    return antes ? { tratada: true, resposta: tx("Recebi. Termino o pedido anterior e sigo com este.") } : { tratada: true };
  }

  return {
    /** { tratada, resposta? }. `tratada: false`: não é daqui, o gateway segue como antes. */
    async receber({ entrada, texto, proposta = null }) {
      if (typeof texto !== "string" || !texto.trim()) return { tratada: false };
      const quem = entradaDoPainel(raiz, entrada);
      if (!quem) return { tratada: false };
      const { pessoa, agente, tipo } = quem;
      if (!Object.hasOwn(lerAgentes(raiz), agente)) return { tratada: false };
      if (tipo === "desenvolvedor") {
        // O botão de uma confirmação do chat das tarefas: nem comando de card, nem fala para o modelo.
        try {
          const resposta = await tarefas?.doTelegram({ pessoa, agente, texto });
          if (resposta) { tarefas.calou(entrada); return { tratada: true, resposta }; }
        } catch (e) {
          if (!e?.status) console.error(`Telegram do painel: ${e?.message ?? e}`);
          return { tratada: true, resposta: e?.status ? txFrase(e.message) : tx("Não consegui falar com a esteira agora. Tente de novo em instantes.") };
        }
        const r = await doDesenvolvedor({ pessoa, agente, texto: texto.trim(), proposta });
        // O que segue para o modelo é a fala do dono que as ferramentas de tarefa conferem (tarefas-do-chat.mjs); a tratada aqui encerra a anterior.
        if (r.tratada) tarefas?.calou(entrada); else tarefas?.falou({ entrada, pessoa, agente, texto: texto.trim() });
        return r;
      }
      if (tipo === "prospeccao") return daProspeccao({ pessoa, agente, texto: texto.trim() });
      return { tratada: false };
    },
    /** A nota para o prompt do Dev na conversa solta: os cards andando com o dono. Vazia para outro agente ou sem card. */
    async contexto({ entrada }) {
      const quem = entradaDoPainel(raiz, entrada);
      if (!quem || quem.tipo !== "desenvolvedor" || !rotasEsteira) return { nota: "" };
      const andando = (await listarCards(banco, { agente: quem.agente, estados: ANDANDO })).filter((c) => c.pessoa === quem.pessoa);
      if (!andando.length) return { nota: "Nenhum card andando agora com o dono." };
      const linhas = andando.slice(0, 12).map((c) => `#${c.numero} ${c.titulo} (${ESTADOS[c.estado] ?? c.estado}${c.repo ? `, ${c.repo}` : ""})`);
      return { nota: `Cards andando com o dono:\n${linhas.join("\n")}\nSe ele perguntar, liste-os; para falar com um, ele começa a mensagem com # e o número.` };
    },
    /** Espera os turnos em segundo plano (testes). */
    ocioso: async () => { while (emVoo.size) await Promise.allSettled([...emVoo]); },
  };
}

// O card de uma conversa (para os avisos acharem o agente do card).
export const cardDe = (banco) => async (conversa) => (typeof conversa === "string" && conversa ? cardDaConversa(banco, conversa) : null);
