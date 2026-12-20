// A máquina de estados do lead: port de lib/comandos.mjs e lib/estado.mjs do sistema antigo, com as
// mesmas transições, travas e códigos de erro. Sem o envelope `estado.conversas`: cada função recebe o
// lead e muda só ele; `registrar` devolve o registro do envio em vez de empurrar numa lista.
// Funções puras: nada aqui lê disco, banco nem relógio (`agora` vem de fora).
//
// Erros saem com `code`: 'entrada-invalida' | 'etapa' | 'preco' | 'cedo'.
// Mensagens lidas da conversa chegam no formato antigo `{ de: 'eu'|'ela', texto, peloServidor? }`;
// quem lê do banco adapta antes de chamar.

import { createHash } from "node:crypto";
import { dataLocal, normalizar } from "./regras.mjs";

export const ETAPAS = ["fila", "abordada", "respondeu", "viu-exemplo", "viu-print", "negociando", "call", "entrada-paga", "entregue", "perdido"];
// Pelo `marcar`: fila/abordada vêm do registrar; entrada-paga/entregue só pelo confirmarPix.
export const ETAPAS_LIVRES = ["respondeu", "viu-exemplo", "viu-print", "negociando", "call", "perdido"];
export const ANTES_DO_PIX = ["respondeu", "viu-exemplo", "viu-print", "negociando", "call"];
export const TIPOS_ENVIO = ["abertura", "lembrete", "follow-up", "previa", "resposta", "segunda"];

export const COLUNAS = [
  { id: "fila", nome: "Fila" },
  { id: "abordado", nome: "Abordado" },
  { id: "interessado", nome: "Interessado" },
  { id: "cliente", nome: "Cliente" },
  { id: "perdido", nome: "Perdido" },
];

export const ROTULO_DA_ETAPA = {
  fila: "na fila",
  abordada: "abordada",
  respondeu: "respondeu",
  "viu-exemplo": "viu o exemplo",
  "viu-print": "viu o print",
  negociando: "negociando",
  call: "call",
  "entrada-paga": "entrada paga",
  entregue: "entregue",
  perdido: "perdido",
};

// viu-print fica fora: depende de quem respondeu (ver colunaDoLead).
const COLUNA_DA_ETAPA = {
  fila: "fila",
  abordada: "abordado",
  respondeu: "interessado",
  "viu-exemplo": "interessado",
  negociando: "interessado",
  call: "interessado",
  "entrada-paga": "cliente",
  entregue: "cliente",
  perdido: "perdido",
};

const DIA_MS = 24 * 60 * 60 * 1000;
const CONTAM_NO_TETO = ["abertura", "lembrete", "follow-up"];

export function falha(code, mensagem) {
  const e = new Error(mensagem);
  e.code = code;
  return e;
}

function exigirTexto(t, campo) {
  const s = String(t ?? "").trim();
  if (!s) throw falha("entrada-invalida", `${campo} vazio`);
  return s;
}

const reais = (v) => "R$ " + v.toFixed(2).replace(".", ",");

/** Coluna do Quadro: só uma visão da `etapa`. viu-print só vira Interessado se uma pessoa respondeu. */
export function colunaDoLead(lead) {
  if (lead.etapa === "viu-print") return lead.respostaDe === "gente" ? "interessado" : "abordado";
  const coluna = COLUNA_DA_ETAPA[lead.etapa];
  if (!coluna) throw falha("entrada-invalida", `etapa desconhecida: ${lead.etapa}`);
  return coluna;
}

/** sha256 do texto normalizado, 32 primeiros caracteres hex. */
export function hashDoTexto(texto) {
  return createHash("sha256").update(normalizar(texto)).digest("hex").slice(0, 32);
}

const enviadaPelaIA = (texto) => ({ hash: hashDoTexto(texto), versao: normalizar(texto) });

function limpar(s) {
  return normalizar(s)
    .replace(/[*_~]/g, "")
    .replace(/\s*(?:…|\.\.\.)?\s*(?:ler mais|read more)\s*$/, "")
    .replace(/\s*(?:…|\.\.\.)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * O texto que o WhatsApp mostrou bate com o que foi enviado? Ignora *_~ (viram formatação),
 * e aceita só o começo (com pelo menos 40 caracteres) porque mensagem longa sai cortada em "Ler mais".
 */
export function bateTexto(enviado, renderizado) {
  const a = limpar(enviado);
  const r = limpar(renderizado ?? "");
  if (!r) return false;
  return a === r || (a.startsWith(r) && r.length >= Math.min(a.length, 40));
}

// Da IA: mesmo hash, ou bate com a versão guardada (cortada em "Ler mais", sem *_~), ou a contém
// inteira (prévia de link na frente).
function daIA(enviadas, renderizado) {
  const hash = hashDoTexto(renderizado);
  if (enviadas.some((e) => e.hash === hash)) return true;
  const r = limpar(renderizado);
  return enviadas.some((e) => {
    const a = limpar(e.versao);
    return bateTexto(e.versao, renderizado) || (a.length >= 40 && r.includes(a));
  });
}

/** Alguma mensagem minha que a IA não mandou? Texto solto conta como meu; a do servidor nunca conta. */
export function detectarAssumida(lead, mensagens) {
  return mensagens.some((m) => {
    if (typeof m === "string") return !daIA(lead.enviadasPelaIA, m);
    if (m.de !== "eu" || m.peloServidor) return false;
    return !daIA(lead.enviadasPelaIA, m.texto);
  });
}

// Rede de segurança, não NLP: o agente julga o resto.
const PEDIDOS_PARA_PARAR = [
  /\bpar(a|e|ar|em)\b\s+(de|com)\s+((me|nos|te|vos)\s+)?(mand|envi|cham|escrev|incomod|perturb|encher)/,
  /^(para|pare|parem|chega)[!.\s]*$/,
  /\bchega de (mensage|mandar|msg)/,
  /\bnao quero\b\s*[,.!]*\s*(obrigad|valeu|mais\b|receber|mensage|nada\b|$)/,
  /\bnao (me )?(mand|envi)\w* mais\b/,
  /\btir[ae]\b.*\blista\b/,
  /\bremov\w*\b.*\b(numero|contato|lista)\b/,
  /\bbloque/,
  /\bdescadastr/,
  /^sai( fora| daqui)?[!.\s]*$/,
];

export function pediuParaParar(texto) {
  const t = normalizar(texto).normalize("NFD").replace(/[̀-ͯ]/g, "");
  return PEDIDOS_PARA_PARAR.some((r) => r.test(t));
}

export function marcarPerdido(lead, motivo) {
  lead.etapa = "perdido";
  lead.motivoPerda = motivo;
}

/** O motivo da passagem em palavras, para a tela. Valor que não conhecemos cai pelo tipo (dúvida ou interesse). */
const MOTIVO_EM_PALAVRAS = {
  fechar: "quer fechar", proposta: "pediu proposta", call: "quer uma call", pagamento: "falou de pagamento",
  duvida: "dúvida que o agente não resolveu", irritado: "ficou irritado",
};
export function motivoEmPalavras(aguardandoDono) {
  if (!aguardandoDono) return null;
  return MOTIVO_EM_PALAVRAS[aguardandoDono.motivo] ?? (aguardandoDono.tipo === "duvida" ? MOTIVO_EM_PALAVRAS.duvida : MOTIVO_EM_PALAVRAS.fechar);
}

/** O dono resolveu a espera (fechou, perdeu ou devolveu): o lead deixa de ser "Esperando você". */
export function encerrarEspera(lead) {
  lead.aguardandoDono = null;
}

/**
 * O dono diz que virou cliente: vai para entrada-paga sem passar pelo PIX (ele sabe do dinheiro). `preco` é opcional (em reais);
 * se vem, grava `precoAtual`. Só de abordada ou de uma etapa de conversa.
 */
export function marcarCliente(lead, { preco } = {}, agora) {
  if (lead.etapa !== "abordada" && !ANTES_DO_PIX.includes(lead.etapa)) throw falha("etapa", `virar cliente não cabe em ${lead.etapa}`);
  if (preco !== undefined && preco !== null) {
    if (typeof preco !== "number" || !Number.isFinite(preco) || preco <= 0 || preco > 1_000_000) throw falha("preco", "preço deve ser um número maior que zero");
    lead.precoAtual = preco;
  }
  lead.etapa = "entrada-paga";
  encerrarEspera(lead);
  anotar(lead, `virou cliente pelo painel${lead.precoAtual != null ? ` (${reais(lead.precoAtual)})` : ""}`, agora);
}

/** O site foi entregue: só de entrada-paga. */
export function marcarEntregue(lead, agora) {
  if (lead.etapa !== "entrada-paga") throw falha("etapa", `entregar só depois de virar cliente (está em ${lead.etapa})`);
  lead.etapa = "entregue";
  anotar(lead, "site entregue", agora);
}

export function assumir(lead) {
  lead.assumida = true;
}

/** O lead espera o dono (coluna "Esperando você"). `tipo`: interesse (quer fechar) ou duvida. Não grava preço, PIX nem call. */
export function esperarDono(lead, tipo, agora, motivo) {
  if (!["interesse", "duvida"].includes(tipo)) throw falha("entrada-invalida", "use interesse|duvida");
  lead.aguardandoDono = { tipo, desde: new Date(agora).toISOString(), ...(motivo ? { motivo: String(motivo).slice(0, 300) } : {}) };
}

/** Quem respondeu à abertura: uma pessoa ou a resposta automática do comércio. */
export function respostaDe(lead, quem) {
  if (quem !== "gente" && quem !== "automatica") throw falha("entrada-invalida", "quem: gente|automatica");
  lead.respostaDe = quem;
}

function validarMensagens(mensagens) {
  if (!Array.isArray(mensagens) || mensagens.some((m) => !m || !["eu", "ela"].includes(m.de))) {
    throw falha("entrada-invalida", 'esperado [{de:"eu"|"ela", texto}]');
  }
}

/**
 * O dono devolveu a conversa. Com a leitura atual, as mensagens dele que já estão na conversa passam a
 * contar como conhecidas, para o `conferir` não reassumir por causa delas.
 */
export function devolver(lead, mensagens) {
  if (mensagens !== undefined) {
    validarMensagens(mensagens);
    const conhecidas = new Set(lead.enviadasPelaIA.map((e) => e.hash));
    for (const m of mensagens) {
      if (m.de !== "eu" || !normalizar(m.texto ?? "")) continue;
      const nova = enviadaPelaIA(m.texto);
      if (conhecidas.has(nova.hash)) continue;
      lead.enviadasPelaIA.push(nova);
      conhecidas.add(nova.hash);
    }
  }
  lead.assumida = false;
}

export function anotar(lead, nota, agora) {
  const linha = `${dataLocal(agora)}: ${exigirTexto(nota, "nota")}`;
  lead.notas = lead.notas ? `${lead.notas}\n${linha}` : linha;
}

/** Guarda o print da prévia: só o nome do arquivo dentro de prints/ (ex.: `7.png`), nunca um caminho. */
export function guardarPrint(lead, arquivo) {
  if (typeof arquivo !== "string" || !/^[0-9]+\.png$/.test(arquivo)) throw falha("entrada-invalida", "o print deve ser o nome de um arquivo .png");
  lead.print = arquivo;
}

/** As etapas de quem mostrou interesse (respondeu à abertura e viu o link ou o print): só elas recebem follow-up. */
export const ETAPAS_DO_FOLLOW_UP = Object.freeze(["viu-exemplo", "viu-print"]);
const quandoViu = (lead) => (lead.etapa === "viu-print" ? lead.printEm : lead.exemploEm);

/**
 * Por que o follow-up não sai agora: 'etapa' (fora de viu-exemplo e viu-print, já saiu, ela escreveu depois do
 * link ou do print, ou espera o dono), 'cedo' (o link ou o print saiu hoje) ou null (devido). Link sem data = mandado
 * antes da regra: já está devido; print sem data (importado) não recebe. Quem viu o print entra desde 17 dez 2026 (pedido do dono: na estética, retomar
 * quem mostrou interesse).
 */
export function motivoSemFollowUp(lead, agora) {
  if (!ETAPAS_DO_FOLLOW_UP.includes(lead.etapa) || lead.followUpEm != null || lead.aguardandoDono) return "etapa";
  const viu = quandoViu(lead);
  // Print sem data veio da importação do serviço antigo: lead antigo não recebe retomada.
  if (lead.etapa === "viu-print" && viu == null) return "etapa";
  if (lead.ultimaDelaEm != null && (viu == null || lead.ultimaDelaEm > viu)) return "etapa";
  if (viu != null && dataLocal(agora) <= dataLocal(new Date(viu))) return "cedo";
  return null;
}

/** O modelo do follow-up: quem viu o print recebe o texto do print; quem viu o link, o do link. */
export const modeloDoFollowUp = (lead) => (lead.etapa === "viu-print" ? "follow-up-print" : "follow-up");

// Follow-up: um só, para quem está em viu-exemplo ou viu-print e não escreveu depois, no dia útil seguinte.
function checarFollowUp(lead, agora) {
  const motivo = motivoSemFollowUp(lead, agora);
  if (motivo === "cedo") throw falha("cedo", "follow-up só no dia útil seguinte ao do link ou do print");
  if (motivo) throw falha("etapa", "follow-up é um só, para viu-exemplo ou viu-print sem mensagem dela depois e sem espera do dono");
}

// O link da prévia: só depois de publicada e uma vez.
function checarPrevia(lead) {
  if (!lead.previa?.publicadaEm || lead.previa.enviadaEm) throw falha("etapa", "link da prévia só depois de publicada e uma vez só");
}

// A 2ª (passo 2 da abertura) é para quem respondeu ao passo 1: precisa de mensagem dela depois da abertura, e de
// print gerado ou de link no nicho (`temLink`) para ter o que mostrar.
export function checarSegunda(lead, { temLink = false } = {}) {
  if (!lead.print && !temLink) throw falha("etapa", "sem print e sem link do nicho");
  if (lead.etapa !== "respondeu" && lead.etapa !== "abordada") {
    throw falha("etapa", `segunda só sai de respondeu ou abordada (está em ${lead.etapa})`);
  }
  if (lead.ultimaDelaEm == null || new Date(lead.ultimaDelaEm) <= new Date(lead.abordadaEm ?? 0)) {
    throw falha("etapa", "segunda só para quem respondeu ao passo 1");
  }
}

/**
 * Grava um envio já feito e devolve o registro dele `{ data, tipo }` (abertura/lembrete/follow-up contam
 * no teto). Recusa abertura fora de `fila`, segundo lembrete, follow-up fora da regra e qualquer envio
 * para `perdido`.
 */
export function registrar(lead, tipo, texto, agora, { temLink = false } = {}) {
  if (!TIPOS_ENVIO.includes(tipo)) throw falha("entrada-invalida", `tipo ${tipo}: use ${TIPOS_ENVIO.join("|")}`);
  const t = exigirTexto(texto, "texto");
  if (lead.etapa === "perdido") throw falha("etapa", "conversa perdida não recebe mais nada");
  if (tipo === "abertura" && lead.etapa !== "fila") throw falha("etapa", `abertura só sai de fila (está em ${lead.etapa})`);
  if (tipo === "lembrete" && (lead.etapa !== "abordada" || lead.lembreteEm != null)) {
    throw falha("etapa", "lembrete é um só, e só para quem está em abordada");
  }
  if (tipo === "follow-up") checarFollowUp(lead, agora);
  if (tipo === "previa") checarPrevia(lead);
  if (tipo === "segunda") checarSegunda(lead, { temLink });
  const quando = agora.toISOString();
  lead.enviadasPelaIA.push(enviadaPelaIA(t));
  if (tipo === "abertura") lead.abordadaEm = quando;
  if (tipo === "lembrete") lead.lembreteEm = quando;
  if (tipo === "follow-up") lead.followUpEm = quando;
  if (tipo === "abertura") lead.etapa = "abordada";
  if (tipo === "segunda" || (tipo === "lembrete" && lead.print)) {
    if (lead.printEm == null) lead.printEm = quando;
    lead.etapa = "viu-print";
  }
  return { data: dataLocal(agora), tipo };
}

/** viu-exemplo guarda `exemploEm` (só a primeira vez): é dali que conta o dia do follow-up. */
export function marcar(lead, etapa, motivo, agora) {
  if (!ETAPAS_LIVRES.includes(etapa)) {
    throw falha("entrada-invalida", `marcar aceita ${ETAPAS_LIVRES.join("|")}; entrada-paga/entregue só com confirmarPix`);
  }
  if (lead.etapa === "perdido") throw falha("etapa", "perdido é final");
  if (etapa === "perdido") return marcarPerdido(lead, exigirTexto(motivo, "motivo"));
  if (etapa === "viu-exemplo" && lead.exemploEm == null && agora) lead.exemploEm = agora.toISOString();
  lead.etapa = etapa;
}

const PROJETO = /^[a-z0-9][a-z0-9-]{0,57}$/;
const PASSOS_PREVIA = ["aceita", "publicada", "enviada", "falhou", "apagada"];

/**
 * Prévia com as fotos da loja. `args` = [passo, ...resto]:
 * aceita (a loja topou; de novo rearma uma que falhou) | publicada <projeto> <https://link> |
 * enviada (o link saiu) | falhou <motivo> (fica para o dono) | apagada (projeto apagado).
 * Perdido só aceita falhou e apagada (a limpeza continua).
 */
export function previa(lead, args, agora) {
  const [passo, ...resto] = args ?? [];
  if (!PASSOS_PREVIA.includes(passo)) throw falha("entrada-invalida", `use ${PASSOS_PREVIA.join("|")}`);
  if (lead.etapa === "perdido" && !["falhou", "apagada"].includes(passo)) throw falha("etapa", "perdido é final");
  const quando = agora.toISOString();
  if (passo === "aceita") {
    lead.previa ??= { aceitaEm: quando, projeto: null, link: null, publicadaEm: null, enviadaEm: null, falhou: null, apagadaEm: null };
    lead.previa.falhou = null;
    return;
  }
  const p = lead.previa;
  if (!p) throw falha("etapa", "prévia ainda não foi aceita");
  if (passo === "publicada") {
    const [projeto, link] = resto;
    if (!PROJETO.test(projeto ?? "")) throw falha("entrada-invalida", "projeto: minúsculas, números e hífen");
    if (!/^https:\/\/\S+$/.test(link ?? "")) throw falha("entrada-invalida", "link: https://...");
    Object.assign(p, { projeto, link, publicadaEm: quando });
  } else if (passo === "enviada") {
    if (!p.publicadaEm) throw falha("etapa", "prévia ainda não foi publicada");
    p.enviadaEm = quando;
  } else if (passo === "falhou") {
    p.falhou = { em: quando, motivo: exigirTexto(resto.join(" "), "motivo") };
  } else {
    if (!p.projeto) throw falha("etapa", "prévia sem projeto publicado");
    p.apagadaEm = quando;
  }
}

/** Só o dono chama isto (ele viu o dinheiro na conta). */
export function confirmarPix(lead, qual, agora) {
  if (qual === "entrada") {
    if (!ANTES_DO_PIX.includes(lead.etapa)) throw falha("etapa", `entrada não cabe em ${lead.etapa}`);
    if (lead.precoAtual == null) throw falha("preco", "precoAtual vazio: grave o preço combinado antes");
    lead.etapa = "entrada-paga";
  } else if (qual === "final") {
    if (lead.etapa !== "entrada-paga") throw falha("etapa", `pagamento final só depois da entrada (está em ${lead.etapa})`);
    lead.etapa = "entregue";
  } else {
    throw falha("entrada-invalida", "use entrada|final");
  }
  lead.aguardandoDono = null;
  const valor = lead.precoAtual != null ? ` de ${reais(lead.precoAtual / 2)}` : "";
  anotar(lead, `PIX ${qual}${valor} confirmada pelo dono`, agora);
}

export function confirmarCall(lead, quando, agora) {
  const q = exigirTexto(quando, "quando");
  if (lead.etapa === "perdido") throw falha("etapa", "perdido é final");
  lead.etapa = "call";
  lead.aguardandoDono = null;
  anotar(lead, `call confirmada: ${q}`, agora);
}

/**
 * Confere as mensagens lidas da conversa ([{de:'eu'|'ela', texto, peloServidor?}]).
 * Envio do servidor que não estava registrado entra em `enviadasPelaIA` (e volta em `semRegistro`).
 * Mensagem minha que a IA não mandou → marca assumida. Devolve o que ela escreveu depois da última
 * mensagem minha e se pediu para parar; se pediu, já marca perdido (rede de segurança; o agente julga
 * o resto). Ela escreveu por último → guarda `ultimaDelaEm` (trava o follow-up).
 */
export function conferir(lead, mensagens, agora) {
  validarMensagens(mensagens);
  const semRegistro = [];
  for (const m of mensagens) {
    if (m.de !== "eu" || !m.peloServidor || !normalizar(m.texto ?? "")) continue;
    const nova = enviadaPelaIA(m.texto);
    if (lead.enviadasPelaIA.some((e) => e.hash === nova.hash)) continue;
    lead.enviadasPelaIA.push(nova);
    semRegistro.push(String(m.texto));
  }
  if (detectarAssumida(lead, mensagens)) lead.assumida = true;
  if (lead.assumida) return { assumida: true, pediuParaParar: false, novasDela: [], semRegistro };
  let i = mensagens.length;
  while (i > 0 && mensagens[i - 1].de === "ela") i--;
  const novasDela = mensagens.slice(i).map((m) => String(m.texto ?? ""));
  if (novasDela.length && agora) lead.ultimaDelaEm = agora.toISOString();
  const parar = novasDela.some(pediuParaParar);
  if (parar) marcarPerdido(lead, "pediu para parar");
  return { assumida: false, pediuParaParar: parar, novasDela, semRegistro };
}

/** Lembrete devido: 1 dia (ou `dias`) depois da abertura, um só, só no WhatsApp. */
export function devidoLembrete(lead, agora, { canal, dias = 1 }) {
  // Quem não aceitou a solicitação de mensagem não recebe uma segunda no Instagram: sem lembrete.
  if (canal === "instagram") return false;
  return (
    lead.etapa === "abordada" &&
    lead.lembreteEm == null &&
    !lead.assumida &&
    lead.abordadaEm != null &&
    agora.getTime() - new Date(lead.abordadaEm).getTime() >= dias * DIA_MS
  );
}

const conta = (e) => CONTAM_NO_TETO.includes(e.tipo);

/** Envios `{ data, tipo }` de hoje (dia de SP) que contam no teto: abertura, lembrete e follow-up. */
export function enviosQueContamHoje(envios, agora) {
  const hoje = dataLocal(agora);
  return envios.filter((e) => e.data === hoje && conta(e)).length;
}

/** `primeiroDia` enquanto não houve envio que conta em dia anterior; depois, `diario`. */
export function tetoDoDia(envios, agora, { primeiroDia, diario }) {
  const hoje = dataLocal(agora);
  return envios.some((e) => conta(e) && e.data < hoje) ? diario : primeiroDia;
}
