// Para quem vai de verdade o que a chamada só diz pelo id: o rascunho, a resposta do Outlook, o evento que já tem convidados.
// Lê pelo mesmo caminho das leituras da Composio (ops/conexoes/composio-mcp.mjs), na conta da ação. Tudo que não vier inteiro
// (sem rede, resposta de outro formato, lista cortada, endereço ilegível) devolve null, e quem chama pede o "sim".
import { chamarComposio } from "../conexoes/composio.mjs";
import { contasDoDono, lerResultado, nomearContas } from "../conexoes/composio-mcp.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { agenteDaEntrada, pessoaDaEntrada } from "../agente/agentes.mjs";
import { donoDe, lerPessoas } from "../pessoas/pessoa.mjs";
import { pessoaInteira } from "./acoes-livres.mjs";
import { emailInteiro } from "./destino-escrito.mjs";

const PRAZO_MS = 8000;

// Todos os objetos da resposta, em qualquer nível: a Composio embrulha o dado em `data`, `response`, `response_data`…
function objetos(v, saida = [], fundo = 0) {
  if (v === null || typeof v !== "object" || fundo > 14) return saida;
  if (!Array.isArray(v)) saida.push(v);
  for (const x of Object.values(v)) objetos(x, saida, fundo + 1);
  return saida;
}
const unico = (lista) => (lista.length === 1 ? lista[0] : null);
const inteiros = (lista) => { const r = lista.map(pessoaInteira); return r.every(Boolean) ? r : null; };

// "Ana <ana@x.com>, b@y.com" de um cabeçalho. A vírgula dentro de aspas é do nome.
export function doCabecalho(valor) {
  const saida = [];
  for (const parte of String(valor ?? "").match(/(?:"(?:[^"\\]|\\.)*"|[^,"])+/g) ?? []) {
    const s = parte.trim();
    if (!s) continue;
    const e = /^(?:"(?:[^"\\]|\\.)*"|[^<>"@]*)\s*<([^<>\s]+)>$/.exec(s)?.[1] ?? s;
    if (!emailInteiro(e)) return null;
    saida.push(e.toLowerCase());
  }
  return saida;
}

function doRascunhoDoGmail(r) {
  const c = unico(objetos(r).filter((o) => Array.isArray(o.headers) && o.headers.some((h) => /^(to|cc|bcc|subject|from)$/i.test(h?.name ?? ""))));
  if (!c) return null;
  const listas = c.headers.filter((h) => /^(resent-)?(to|cc|bcc)$/i.test(h?.name ?? "")).map((h) => doCabecalho(h.value));
  return listas.length && listas.every(Boolean) ? listas.flat() : null;
}
const mensagemDoOutlook = (r) => unico(objetos(r).filter((o) => Array.isArray(o.toRecipients) && Array.isArray(o.ccRecipients)));
function daMensagem(campos) {
  return (r) => {
    const m = mensagemDoOutlook(r);
    if (!m || campos.some((c) => !Array.isArray(m[c]) && !(c === "from" && m.from))) return null;
    return inteiros(campos.flatMap((c) => m[c]));
  };
}
// A resposta vai ao `replyTo` quando ele existe; os dois contam, para o "responder para" trocado não passar escondido.
const RESPOSTA = ["from", "replyTo"];

function doEventoDoGoogle(r) {
  const e = unico(objetos(r).filter((o) => o.kind === "calendar#event" || (typeof o.id === "string" && o.start && o.end)));
  if (!e || e.attendeesOmitted === true || (e.attendees !== undefined && !Array.isArray(e.attendees))) return null;
  const outros = (e.attendees ?? []).filter((x) => x?.self !== true).map((x) => x?.email);
  return outros.every(emailInteiro) ? outros.map((x) => x.toLowerCase()) : null;
}
function doEventoDoOutlook(r) {
  const e = unico(objetos(r).filter((o) => Array.isArray(o.attendees) && o.start));
  return e ? inteiros(e.attendees.map((x) => x?.emailAddress)) : null;
}

const id = (v) => typeof v === "string" && /^[A-Za-z0-9_=+/:-]{1,512}$/.test(v);
const outlook = (extrair) => ({ slug: "OUTLOOK_GET_MESSAGE", args: (p) => id(p.message_id) && { message_id: p.message_id }, extrair });
export const LEITURAS = {
  "gmail-rascunho": { slug: "GMAIL_GET_DRAFT", args: (p) => id(p.draft_id) && { draft_id: p.draft_id, format: "full" }, extrair: doRascunhoDoGmail },
  "outlook-rascunho": outlook(daMensagem(["toRecipients", "ccRecipients", "bccRecipients"])),
  "outlook-resposta": outlook(daMensagem(RESPOSTA)),
  "outlook-todos": outlook(daMensagem([...RESPOSTA, "toRecipients", "ccRecipients"])),
  "google-evento": { slug: "GOOGLECALENDAR_EVENTS_GET", args: (p) => id(p.event_id) && { event_id: p.event_id, calendar_id: p.calendar_id || "primary" }, extrair: doEventoDoGoogle },
  "outlook-evento": { slug: "OUTLOOK_GET_EVENT", args: (p) => id(p.event_id) && { event_id: p.event_id }, extrair: doEventoDoOutlook },
};

/**
 * O que a regra pergunta à Composio, para uma entrada (`pessoa` ou `pessoa--agente`):
 *   conta({ entrada, app, conta })   a conta de onde a ação sai ({ id, apelido }), pelos mesmos dois portões do adaptador; null se
 *                                    não der para dizer qual é
 *   destinos({ ler, params, conta }) os e-mails que o servidor tem, ou null
 */
export function leitorDaComposio({ raiz, env, chamar: chamarDado, prazoMs = PRAZO_MS }) {
  let guardado = chamarDado;
  const chamar = async (nome, args) => {
    guardado ??= chamarComposio({ raiz, env: env ?? { ...lerVariaveis(raiz), ...process.env } });
    if (!guardado) throw new Error("Composio não configurada");
    return guardado(nome, args);
  };
  return {
    async conta({ entrada, app, conta }) {
      const falante = pessoaDaEntrada(entrada), dono = donoDe(lerPessoas(raiz));
      if (!dono) return null;
      // A conferência das contas com a Composio é do adaptador; aqui vale o registro que ele deixou em disco.
      const permitidas = await contasDoDono({ raiz, pessoa: dono, agente: agenteDaEntrada(entrada), falante, apps: [app], chamar: async () => { throw new Error("sem rede"); } })(app);
      if (permitidas === null) return conta === undefined ? { id: "unica", apelido: "" } : null;
      const nomeadas = nomearContas(permitidas);
      if (conta === undefined) return nomeadas.length === 1 ? nomeadas[0] : null;
      return typeof conta === "string" ? nomeadas.find((c) => c.apelido.toLowerCase() === conta.trim().toLowerCase() || c.id === conta) ?? null : null;
    },
    async destinos({ ler, params, conta }) {
      const l = LEITURAS[ler], args = l?.args(params ?? {});
      if (!args) return null;
      let relogio;
      const prazo = new Promise((_, nao) => { relogio = setTimeout(() => nao(new Error("A Composio não respondeu a tempo")), prazoMs); });
      try {
        const r = await Promise.race([chamar("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: l.slug, arguments: args, ...(conta?.id && conta.id !== "unica" ? { account: conta.id } : {}) }], sync_response_to_workbench: false }), prazo]);
        return l.extrair(lerResultado(r));
      } catch { guardado = chamarDado; return null; } finally { clearTimeout(relogio); }
    },
  };
}
