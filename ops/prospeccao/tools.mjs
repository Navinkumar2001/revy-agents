// As tools do agente de Prospecção. O agente de cada chamada vem do contexto (a linha da execução no banco), nunca de um
// argumento. Texto de lead é dado de terceiro: o dono só vê os campos de CAMPOS_DO_DONO, e o nome do Maps vai cortado e marcado.
import { lerAgentes, slugDoNome } from "../agente/agentes.mjs";
import { erro } from "../comum/util.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { colunaDoLead, esperarDono } from "./etapas.mjs";
import { lerLead, listarLeads, mudarLead, resumoDoAgente } from "./leads.mjs";
import { lerListas, listarNichos, salvarNicho, travarAgente, validarNicho } from "./nichos.mjs";
import { criarPendencia } from "./pendencias.mjs";
import { normalizar } from "./regras.mjs";

const TOOLS_DO_DONO = ["estado", "fila", "ver_lead", "nichos", "buscar", "rascunho_texto", "pesquisar_nicho", "rascunho_nicho", "passar_ao_dono"];
// `pedido` é o chat do dono antigo (mesma lista); `respostas` e `construtor` chegam na entrega 2a.
export const PERFIS = Object.freeze({ dono: TOOLS_DO_DONO, pedido: TOOLS_DO_DONO, respostas: [], construtor: [] });
/** A execução (prospeccao_rodadas.tipo) diz o perfil. */
export const PERFIL_DO_TIPO = Object.freeze({ pedido: "dono", respostas: "respostas", construtor: "construtor" });

export const servidorDoPerfil = (perfil) => (perfil === "dono" || perfil === "pedido" ? "prospeccao_agente" : "rodada");
export const nomesDasTools = (perfil) => (PERFIS[perfil] ?? []).map((n) => `mcp__${servidorDoPerfil(perfil)}__${n}`);

export const CAMPOS_DO_DONO = Object.freeze(["id", "nicho", "canal", "cidade", "etapa", "coluna", "nota", "avaliacoes", "grupo", "precoAtual", "assumida", "aguardandoDono", "telefoneRepetido"]);
const GRUPOS = ["sem-site", "site-fraco"];
const MAX_NOME = 80;
const dado = (v, max) => ({ dado: String(v ?? "").slice(0, max) });
const numero = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** O lead como o dono o vê: lista fechada. Sem notas, motivos, categoria, site, endereço, telefone nem mensagens. */
export function visaoDoDono(lead, { nomeDoMaps = false, contagens = null } = {}) {
  const v = {
    id: lead.id, nicho: dado(lead.nicho, 40).dado, canal: lead.canal, cidade: dado(lead.cidade, 40), etapa: lead.etapa, coluna: colunaDoLead(lead),
    nota: numero(lead.nota), avaliacoes: numero(lead.avaliacoes), grupo: GRUPOS.includes(lead.grupo) ? lead.grupo : null, precoAtual: numero(lead.precoAtual),
    assumida: Boolean(lead.assumida), aguardandoDono: Boolean(lead.aguardandoDono), telefoneRepetido: Boolean(lead.telefoneRepetido),
  };
  if (nomeDoMaps) v.nomeDoMaps = dado(lead.nome, MAX_NOME);
  if (contagens) v.contagens = { enviadas: contagens.enviadas, recebidas: contagens.recebidas };
  return v;
}

const texto = (description) => ({ type: "string", description });
const lista = (description, items = { type: "string" }) => ({ type: "array", items, description });
const objeto = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const NICHO_PROPS = {
  nome: texto("nome do nicho"), slug: texto("opcional; sai do nome"), canal: texto("só whatsapp nesta entrega"),
  buscas: lista("textos de busca no Maps"), cidades: lista("cidades com nome, lat e lon", { type: "object" }),
  entra: lista("expressões do que conta como loja boa"), corta: lista("expressões do que corta"),
  alvo: lista("sem-site e/ou site-fraco"), notaMin: { type: "number" }, avaliacoesMin: { type: "number" }, exigeCelular: { type: "boolean" },
  preco: lista("escada de preço do nicho", { type: "integer" }), trechos: { type: "object", description: "publico, busca, concorrente, pedidoQueSePerde" },
  profundidade: { type: "integer" }, link: texto("https://..., opcional"), persona: texto("tom do agente neste nicho, até 2000 caracteres"),
  molde: texto("molde da prévia: o que entra na imagem, até 2000 caracteres"),
};
const DEFINICOES = {
  estado: ["Números do dia: leads por coluna, envios de hoje, teto, devidos. Sem texto de lead.", objeto({})],
  fila: ["Leads na fila de abordagem (até 30), com o nome do Maps marcado como dado de terceiro.", objeto({ nicho: texto("slug do nicho; sem ele, todos") })],
  ver_lead: ["Um lead do agente, só com os campos permitidos.", objeto({ id: { type: "integer" } }, ["id"])],
  nichos: ["Os nichos do agente e o estado de cada um.", objeto({})],
  buscar: ["Inicia uma busca no Maps para um nicho ativo.", objeto({ nicho: texto("slug do nicho"), cidade: texto("nome de uma cidade cadastrada; sem ela, todas") }, ["nicho"])],
  rascunho_texto: ["Propõe um texto do agente; o dono aprova no sino.", objeto({ chave: texto("roteiro, negociacao, rotina, pos-venda, abertura, lembrete ou follow-up"), texto: texto("o texto inteiro") }, ["chave", "texto"])],
  pesquisar_nicho: ["O que o servidor já sabe (nichos, listas, padrões). Não faz rede: pesquise com a web do chat.", objeto({ nicho: texto("tema, opcional") })],
  rascunho_nicho: ["Propõe um nicho inteiro (rascunho); o dono aprova no sino.", objeto(NICHO_PROPS, ["nome", "buscas", "entra"])],
  passar_ao_dono: ["Passa o lead ao dono quando ele QUER FECHAR (aceitou o preço, perguntou como pagar, pediu para começar). Só pergunta de preço não passa.", objeto({ id: { type: "integer" }, motivo: texto("por que o lead quer fechar, em uma frase") }, ["id", "motivo"])],
};
/** As definições MCP de um perfil, sem banco: o servidor MCP (processo à parte) só precisa disto. */
export const definicoesDoPerfil = (perfil) => (PERFIS[perfil] ?? []).map((name) => ({ name, description: DEFINICOES[name][0], inputSchema: DEFINICOES[name][1] }));

const idDe = (v) => {
  const id = Number(v);
  if (!/^\d+$/.test(String(v ?? "")) || !Number.isSafeInteger(id) || id < 1) throw erro(400, "Lead inválido.");
  return id;
};
const doAgente = (lead, agente) => { if (lead?.agente !== agente) throw erro(404, "lead não encontrado"); return lead; };
const MAX_TEXTO = 2000;
const textoOpcional = (v, rotulo) => {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.length > MAX_TEXTO) throw erro(400, `O campo ${rotulo} deve ser um texto de até ${MAX_TEXTO} caracteres.`);
  return v;
};

const MAX_IGNORAR = 20;
/** @param {{ banco: { consultar: Function, transacao: Function }, buscas: { iniciar: Function }, raiz: string, agora?: () => number, avisar?: (aviso: { agente: string, dono: string|null, titulo: string, texto: string }) => unknown }} deps
 *  `avisar` leva o aviso ao sino e ao push; sem ele a passagem só marca o lead. */
export function criarTools({ banco, buscas, raiz, agora = () => Date.now(), avisar = null }) {
  const marcarFez = (contexto) => (contexto.execucao ? banco.consultar("update prospeccao_rodadas set fez = true where id = $1", [contexto.execucao]) : null);

  async function contagens(leadId) {
    const { rows: [c] } = await banco.consultar(
      `select count(*) filter (where m.de_mim)::int as enviadas, count(*) filter (where not m.de_mim)::int as recebidas
       from prospeccao_mensagens m join prospeccao_conversas c on c.id = m.conversa where c.lead = $1`, [leadId]);
    return { enviadas: c.enviadas, recebidas: c.recebidas };
  }

  const rodar = {
    async estado({ agente }) {
      const { ritmo, dias } = lerAgentes(raiz)[agente].prospeccao;
      const r = await resumoDoAgente(banco, agente, { agora: new Date(agora()), ritmo, dias });
      return { porColuna: r.porColuna, enviadasHoje: r.enviadasHoje, teto: r.teto, filaDeEnvio: r.filaDeEnvio, devidos: r.devidos, respostasEsperando: r.respostasEsperando, aguardandoVoce: r.aguardandoVoce };
    },
    async fila({ agente }, args) {
      const nicho = typeof args.nicho === "string" && args.nicho ? args.nicho : undefined;
      const leads = await listarLeads(banco, { agente, nicho, etapas: ["fila"] });
      return { total: leads.length, leads: leads.slice(0, 30).map((l) => visaoDoDono(l, { nomeDoMaps: true })) };
    },
    async ver_lead({ agente }, args) {
      const lead = doAgente(await lerLead(banco, idDe(args.id)), agente);
      return visaoDoDono(lead, { contagens: await contagens(lead.id) });
    },
    async nichos({ agente }) {
      return { nichos: (await listarNichos(banco, agente)).map((n) => ({ slug: n.slug, nome: n.nome, estado: n.estado, canal: n.canal })) };
    },
    async buscar({ agente }, args) {
      if (typeof args.nicho !== "string" || !args.nicho) throw erro(400, "Escolha o nicho da busca.");
      const cidade = typeof args.cidade === "string" && args.cidade.trim() ? args.cidade.trim() : undefined;
      const { id, avisos } = await buscas.iniciar({ agente, nicho: args.nicho, cidade });
      return { busca: id, avisos };
    },
    async rascunho_texto(contexto, args) {
      // Só `chave` e `texto`: a base da comparação vem do banco, em criarPendencia.
      const pendencia = await criarPendencia(banco, { agente: contexto.agente, tipo: "texto", dados: { chave: args.chave, texto: args.texto }, rodada: contexto.execucao ?? null });
      await marcarFez(contexto);
      return { pendencia, aviso: "Fica no sino até o dono aprovar." };
    },
    async pesquisar_nicho({ agente }, args) {
      const [nichos, listas] = await Promise.all([listarNichos(banco, agente), lerListas(banco, agente)]);
      const tema = typeof args.nicho === "string" ? normalizar(args.nicho) : "";
      const doTema = tema ? nichos.filter((n) => normalizar(`${n.slug} ${n.nome}`).includes(tema)) : nichos;
      // `ignorar` guarda trechos de nome de loja já abordada: texto de terceiro. Só a contagem e uma amostra cortada, marcada como dado.
      const { ignorar = [], ...resto } = listas ?? {};
      return {
        nichos: doTema.map((n) => ({ slug: n.slug, nome: n.nome, estado: n.estado, buscas: n.buscas })),
        listas: { ...resto, ignorar: { total: ignorar.length, amostra: ignorar.slice(0, MAX_IGNORAR).map((i) => dado(i, MAX_NOME)) } },
        padrao: { busca: PROSPECCAO_PADRAO.busca, fila: PROSPECCAO_PADRAO.fila },
      };
    },
    async passar_ao_dono(contexto, args) {
      const motivo = typeof args.motivo === "string" ? args.motivo.trim() : "";
      if (!motivo) throw erro(400, "Diga por que o lead quer fechar.");
      const id = idDe(args.id);
      doAgente(await lerLead(banco, id), contexto.agente);
      // O agente do lead foi conferido acima; mudarLead trava a linha e grava só aguardandoDono.
      await mudarLead(banco, id, (l) => { doAgente(l, contexto.agente); esperarDono(l, "interesse", agora(), motivo); });
      await marcarFez(contexto);
      // O aviso é cortesia: o lead já está marcado, então uma falha do sino ou do push não desfaz a passagem.
      let avisado = false;
      try { await avisar?.({ agente: contexto.agente, dono: contexto.dono ?? null, titulo: `Lead ${id} quer fechar`, texto: motivo.slice(0, 300) }); avisado = Boolean(avisar); } catch { /* sem aviso */ }
      return { ok: true, lead: id, coluna: "esperando-voce", avisado };
    },
    async rascunho_nicho(contexto, args) {
      const { agente } = contexto;
      if (args.canal !== undefined && args.canal !== "whatsapp") throw erro(400, "Canal recusado: só WhatsApp nesta entrega.");
      const persona = textoOpcional(args.persona, "persona"), molde = textoOpcional(args.molde, "molde");
      // Só os campos do nicho, um a um: `versao`, `base` e `dados` do argumento nunca passam.
      const campos = ["nome", "slug", "buscas", "cidades", "profundidade", "entra", "corta", "alvo", "notaMin", "avaliacoesMin", "exigeCelular", "preco", "trechos", "link"];
      const base = Object.fromEntries(campos.filter((c) => args[c] !== undefined).map((c) => [c, args[c]]));
      const feito = await banco.transacao(async (q) => {
        const tx = { consultar: q };
        await travarAgente(tx, agente);
        const salvos = await listarNichos(tx, agente);
        if (args.slug !== undefined && salvos.some((s) => s.slug === args.slug)) throw erro(409, "Já existe um nicho com esse slug.");
        const slug = args.slug ?? slugDoNome(String(args.nome ?? "").slice(0, 30), salvos.map((s) => s.slug));
        const nicho = validarNicho({ ...base, slug: slug.length < 2 ? `nicho-${slug}` : slug, canal: "whatsapp" });
        const chave = (n) => normalizar(n.nome);
        const igual = salvos.find((s) => s.canal === nicho.canal && chave(s) === chave(nicho));
        if (igual) throw erro(409, `Já existe um nicho com o nome "${igual.nome}".`);
        await salvarNicho(tx, { agente, nicho, estado: "rascunho" });
        const dados = { slug: nicho.slug, nome: nicho.nome, ...(persona !== undefined && { persona }), ...(molde !== undefined && { molde }) };
        const pendencia = await criarPendencia(tx, { agente, tipo: "nicho", dados, rodada: contexto.execucao ?? null });
        return { pendencia, slug: nicho.slug };
      });
      await marcarFez(contexto);
      return { ...feito, aviso: "Rascunho no sino; só vale quando o dono aprovar." };
    },
  };

  return {
    definicoes: definicoesDoPerfil,
    /** `contexto = { agente, perfil, dono, execucao }`; `args` é o que o modelo mandou. */
    async executar(contexto, nome, args = {}) {
      if (!Object.hasOwn(PERFIS, contexto.perfil) || !PERFIS[contexto.perfil].includes(nome)) throw erro(400, "tool indisponível");
      if (args === null || typeof args !== "object" || Array.isArray(args)) throw erro(400, "Os argumentos devem ser um objeto.");
      return rodar[nome](contexto, args);
    },
  };
}
