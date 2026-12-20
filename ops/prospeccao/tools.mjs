// As tools do agente de Prospecção. O agente de cada chamada vem do contexto (a linha da execução no banco), nunca de um
// argumento. Texto de lead é dado de terceiro: o dono só vê os campos de CAMPOS_DO_DONO, e o nome do Maps vai cortado e marcado.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lerAgentes, slugDoNome } from "../agente/agentes.mjs";
import { erro } from "../comum/util.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { donoDe as donoDaInstalacao, lerPessoas } from "../pessoas/pessoa.mjs";
import { avisar as avisarDoLead, avisarDoAgente } from "./avisos.mjs";
import { barrarTexto } from "./barreira.mjs";
import { verBusca } from "./busca.mjs";
import { caminhoDoPrint, nomeSeguro } from "./chegada.mjs";
import { respondidaNoBanco } from "./despertador.mjs";
import { mudarControle } from "./controle.mjs";
import { ETAPAS_DO_FOLLOW_UP, ETAPAS_LIVRES, anotar as anotarNoLead, assumir as assumirLead, checarSegunda, colunaDoLead, devidoLembrete, devolver as devolverLead, enviosQueContamHoje, esperarDono, marcar as marcarLead, modeloDoFollowUp, motivoSemFollowUp, respostaDe as respostaDoLead, tetoDoDia } from "./etapas.mjs";
import { cancelarDoLead, enfileirar } from "./envios.mjs";
import { enviosDoAgente, lerLead, listarLeads, mensagensDoLead, mudarLead, paraLeitura, resumoDoAgente } from "./leads.mjs";
import { nomeDeExibicao, validarNomeExibicao } from "./modelos.mjs";
import { numerosDoAgente } from "./numeros.mjs";
import { apagarRascunho, lerListas, lerNicho, listarNichos, nichosParados, salvarNicho, travarAgente, validarNicho } from "./nichos.mjs";
import { avisoDaProposta, criarPendencia, linkDaProposta, substituirAbertas } from "./pendencias.mjs";
import { mapaDoMolde } from "./conteudo.mjs";
import { baixarFoto, buscarFotos, fontesComChave } from "./fotos.mjs";
import { apagarRascunhoDoMolde, montarRascunho, pastaDasFotos, pastaDoAgente } from "./moldes-rascunho.mjs";
import { lerMolde, moldeDe, moldesDisponiveis } from "./print.mjs";
import { normalizar } from "./regras.mjs";
import { lerRodada } from "./rodadas.mjs";
import { chamarServico, pastaDoServico } from "./servico-comum.mjs";

const TOOLS_DO_DONO = ["estado", "numeros", "fila", "ver_lead", "nichos", "buscar", "ver_busca", "rascunho_texto", "pesquisar_nicho", "rascunho_nicho",
  "ver_molde", "buscar_fotos", "baixar_foto", "rascunho_molde", "passar_ao_dono",
  "enfileirar_aberturas", "enfileirar_devidos", "assumir", "devolver", "pausar", "retomar", "desligar_envio"];
// `pedido` é o chat do dono antigo (mesma lista); `respostas` é a rodada de respostas (2b); `construtor` não existe mais. Nenhuma tool liga o envio:
// isso é do interruptor do painel (e só com a liberação do código). Respostas ligadas é campo do bloco, no Configurar.
export const PERFIS = Object.freeze({ dono: TOOLS_DO_DONO, pedido: TOOLS_DO_DONO, respostas: ["anotar", "mandar_print", "marcar", "passar_ao_dono", "responder", "resposta_de"], construtor: [] });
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
  molde: texto("nome de um dos moldes de prévia disponíveis (a lista vem em pesquisar_nicho e no retorno daqui); escolha o mais parecido com o nicho"),
  previa: texto("print (padrão quando há molde) ou nada"),
};
const VITRINE_PROPS = {
  dark: texto("#hex, fundo escuro de cima"), paper: texto("#hex, a mesa clara de baixo"), ink: texto("#hex, texto escuro"), muted: texto("#hex, texto apagado"),
  destaque: texto("#hex, a estrela da nota"), display: texto("pilha de fonte do nome, ex.: 'Fraunces', Georgia, serif"), texto: texto("pilha de fonte do resto"),
  peso: { type: "integer", description: "100 a 900, de 100 em 100" }, tracking: texto("ex.: -0.02em ou 0"), caixa: texto("none ou uppercase"),
  fontes: texto("https://fonts.googleapis.com/css2?family=...&display=block com as duas fontes"),
};
const MOLDE_PROPS = {
  nome: texto("nome do molde novo: letras minúsculas, números e hífen (ex.: estetica)"),
  base: texto("o molde que existe e serve de ponto de partida (o mais parecido; ver_molde mostra o que mudar). Se a base já tem conteudo, o seu vale no lugar dele: mande de novo o que quer manter"),
  atualizar: { type: "boolean", description: "true só para mudar um molde que já existe com esse nome" },
  vitrine: objeto(VITRINE_PROPS, Object.keys(VITRINE_PROPS)),
  textos: lista("trocas de texto: `de` é um trecho exato da lista `textos` do ver_molde; `para` é o texto novo (sem HTML)", objeto({ de: texto("trecho do molde base"), para: texto("texto novo") }, ["de", "para"])),
  secoes: lista("as chaves das seções que aparecem, na ordem (a 1ª é a hero); a que ficar fora some"),
  cores: { type: "object", description: "{ \"--variavel\": \"#hex\" }, só as variáveis de `cores` do ver_molde" },
  familias: { type: "object", description: "{ \"--variavel\": \"'Fonte', serif\" }, só as variáveis de `familias` do ver_molde" },
  fontes: texto("https://fonts.googleapis.com/css2?... com as fontes de `familias`"),
  fotos: lista("fotos novas nos slots do ver_molde", objeto({ slot: texto("o src de uma foto do molde, ex.: assets/hero-cozinha-1600.webp"), foto: texto("o id que passou por baixar_foto"), alt: texto("descrição curta da foto") }, ["slot", "foto"])),
};
const DEFINICOES = {
  estado: ["Números do dia: leads por coluna, envios de hoje, teto, devidos. Sem texto de lead.", objeto({})],
  numeros: ["Números de desempenho por nicho, para decidir onde focar: abordados, respostas (qualquer, automaticas, soUmaVez, conversaram; a taxaResposta conta só quem conversou, isto é, escreveu depois da nossa segunda mensagem, e deixa fora resposta automática e quem só respondeu uma vez; taxaQualquerResposta conta toda resposta), até onde chegaram (viu-print, viu-exemplo, negociando, call, passados ao dono, fechados), perdidos com os motivos, sem resposta depois do lembrete, mediana do tempo até a 1ª resposta, envios por tipo e recusados, e quantos ainda estão na fila. Só número; só lê.", objeto({ nicho: texto("slug do nicho; sem ele, todos"), desde: texto("tudo (padrão), 7d, 30d ou uma data AAAA-MM-DD: conta quem foi abordado a partir dela"), por: texto("cidade ou grupo: abre o nicho por cidade ou por grupo (sem-site, site-fraco)") })],
  fila: ["Leads na fila de abordagem (até 30), com o nome do Maps marcado como dado de terceiro. Lead de nicho pausado fica fora (só contado em deNichoPausado).", objeto({ nicho: texto("slug do nicho; sem ele, todos") })],
  ver_lead: ["Um lead do agente, só com os campos permitidos.", objeto({ id: { type: "integer" } }, ["id"])],
  nichos: ["Os nichos do agente e o estado de cada um.", objeto({})],
  buscar: ["Inicia uma busca no Maps para um nicho ativo.", objeto({ nicho: texto("slug do nicho"), cidade: texto("nome de uma cidade cadastrada; sem ela, todas") }, ["nicho"])],
  ver_busca: ["Como vai uma busca no Maps: estado, nicho, a cidade em que está, cidades feitas e o total, leads que já entraram na Fila, erro, início e fim. Só lê.", objeto({ busca: { type: "integer", description: "id da busca (o que buscar devolveu); sem ele, a mais recente" } })],
  rascunho_texto: ["Propõe um texto do agente; o dono decide no cartão do texto (botão Aprovar, Recusar ou Ajustar), nunca por resposta no chat. Propor a mesma chave de novo troca a proposta aberta.", objeto({ chave: texto("roteiro, negociacao, rotina, pos-venda, abertura, lembrete ou follow-up"), texto: texto("o texto inteiro") }, ["chave", "texto"])],
  pesquisar_nicho: ["O que o servidor já sabe (nichos, listas, padrões). Não faz rede: pesquise com a web do chat.", objeto({ nicho: texto("tema, opcional") })],
  rascunho_nicho: ["Propõe um nicho inteiro (rascunho); o dono decide no cartão do nicho (botão Aprovar, Recusar ou Ajustar), nunca por resposta no chat. Propor de novo com o mesmo nome ou slug troca a proposta aberta.", objeto(NICHO_PROPS, ["nome", "buscas", "entra"])],
  ver_molde: ["Mostra o que dá para mudar num molde de prévia: as seções (chaves), os textos (trechos exatos), os slots de foto, as variáveis de cor e de fonte, a vitrine e o conteúdo que ele já tem.", objeto({ molde: texto("nome de um dos moldes disponíveis") }, ["molde"])],
  buscar_fotos: ["Busca fotos no Unsplash e no Pexels (licença de uso comercial). Devolve ids para baixar_foto. Sem chave configurada, diz isso e não devolve nada.", objeto({ termo: texto("o que a foto mostra, em inglês funciona melhor"), fonte: texto("unsplash ou pexels; sem ela, as duas"), orientacao: texto("landscape (padrão), portrait ou squarish"), quantas: { type: "integer", description: "1 a 15" } }, ["termo"])],
  baixar_foto: ["Escolhe uma foto que buscar_fotos achou. Pexels: baixa, confere e otimiza. Unsplash: não baixa; guarda o endereço oficial da foto e o crédito do fotógrafo, que aparece no rodapé do site. Use o id em rascunho_molde.fotos.", objeto({ foto: texto("o campo foto de buscar_fotos, ex.: unsplash-AbC123") }, ["foto"])],
  rascunho_molde: ["Propõe um molde de prévia novo a partir de um que existe: textos, cores, fontes, seções e fotos, mais a vitrine inteira. Sem HTML nem CSS. O dono vê a prévia e decide no cartão do molde (Aprovar, Recusar ou Ajustar), nunca por resposta no chat. Propor o mesmo nome de novo troca a proposta aberta.", objeto(MOLDE_PROPS, ["nome", "base", "vitrine"])],
  enfileirar_aberturas: ["Põe na fila de envio a abertura (passo 1) de leads que estão em `fila`, até o teto que sobra hoje. O serviço manda no ritmo dele. Devolve só ids e motivos fixos.", objeto({ leads: lista("os leads, no máximo 100", objeto({ id: { type: "integer" }, nomeExibicao: texto("como chamar a loja, curto; inválido vira o nome do Maps limpo"), artigo: texto("da, do, das ou dos; opcional") }, ["id"])) }, ["leads"])],
  enfileirar_devidos: ["Põe na fila os envios que já venceram: `lembrete` (passo 2 de quem não respondeu à abertura) ou `follow-up` (quem viu o exemplo ou o print e sumiu). Devolve só ids e motivos fixos.", objeto({ tipo: texto("lembrete ou follow-up") }, ["tipo"])],
  assumir: ["O dono assume a conversa do lead: o agente para de responder e de enviar a ele.", objeto({ id: { type: "integer" } }, ["id"])],
  devolver: ["O dono devolve a conversa ao agente; o que ele escreveu até agora não conta como nova assunção.", objeto({ id: { type: "integer" } }, ["id"])],
  pausar: ["Pausa o agente: nenhuma abertura nem lembrete sai; respostas a quem já conversa continuam.", objeto({})],
  retomar: ["Tira a pausa do agente.", objeto({})],
  desligar_envio: ["Desliga o interruptor de envio: o que estiver na fila vira ensaio. Ligar de novo é só pelo painel.", objeto({})],
  passar_ao_dono: ["Passa o lead ao dono quando ele QUER FECHAR (aceitou o preço, perguntou como pagar, pediu para começar). Só pergunta de preço não passa.", objeto({ id: { type: "integer" }, motivo: texto("por que o lead quer fechar, em uma frase") }, ["id", "motivo"])],
};
// A rodada de respostas tem as dela (`passar_ao_dono` aqui leva `lead` e um motivo de lista fechada). O lote vem da rodada, nunca de argumento.
export const MOTIVOS_DA_PASSAGEM = Object.freeze(["fechar", "proposta", "call", "pagamento", "duvida", "irritado"]);
const FRASE_DA_PASSAGEM = { fechar: "quer fechar", proposta: "pediu uma proposta", call: "pediu uma call", pagamento: "perguntou do pagamento", duvida: "tem uma dúvida", irritado: "precisa de você agora" };
const LEAD = { lead: { type: "integer", description: "id do lead, um dos que estão no lote desta rodada" } };
const DEFINICOES_DA_RODADA = {
  responder: ["Responde ao lead com uma mensagem curta (1 a 1000 caracteres), uma vez por lead. Não fale de PIX, chave, comprovante nem boleto: o texto é recusado.", objeto({ ...LEAD, texto: texto("a mensagem, como no celular") }, ["lead", "texto"])],
  mandar_print: ["Manda o print da pesquisa dele no Google (passo 2). Sem print pronto, responda sem ele.", objeto({ ...LEAD }, ["lead"])],
  marcar: ["Muda a etapa do lead. viu-exemplo quando a resposta levou o link da prévia; perdido pede o motivo.", objeto({ ...LEAD, etapa: texto(ETAPAS_LIVRES.join(", ")), motivo: texto("só para perdido") }, ["lead", "etapa"])],
  anotar: ["Anota um fato da conversa no lead (até 500 caracteres): preço combinado, objeção, horário que ele falou.", objeto({ ...LEAD, nota: texto("a nota") }, ["lead", "nota"])],
  resposta_de: ["Diz quem respondeu à abertura: uma pessoa ou a resposta automática do comércio.", objeto({ ...LEAD, quem: texto("gente ou automatica") }, ["lead", "quem"])],
  passar_ao_dono: ["Passa o lead ao dono e NÃO responde a ele: quer fechar (aceitou o preço, perguntou como pagar, pediu para começar), proposta, call, pagamento, dúvida que você não resolve ou irritado. Pergunta de preço não passa: você responde.", objeto({ ...LEAD, motivo: texto(MOTIVOS_DA_PASSAGEM.join(", ")) }, ["lead", "motivo"])],
};
/** As definições MCP de um perfil, sem banco: o servidor MCP (processo à parte) só precisa disto. */
export const definicoesDoPerfil = (perfil) => (PERFIS[perfil] ?? []).map((name) => { const [description, inputSchema] = (perfil === "respostas" ? DEFINICOES_DA_RODADA : DEFINICOES)[name]; return { name, description, inputSchema }; });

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

// Link absoluto no Telegram (só vira clicável com https://); sem domínio, o relativo.
const dominioDoAmbiente = () => { const d = String(process.env.PAINEL_DOMINIO ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, ""); return d ? `https://${d}` : ""; };
const MAX_RESPOSTA = 1000;
const MAX_NOTA = 500;
// As frases de falha das etapas são fixas (sem texto de lead): viram 400 para o agente ler.
const comoErro = (e) => (e?.status ? e : typeof e?.code === "string" && /^[a-z][a-z-]*$/.test(e.code) ? erro(400, e.message) : e);
const MAX_IGNORAR = 20;
const MAX_LOTE = 100;
const ARTIGOS = ["da", "do", "das", "dos"];
// O nome da abertura: o do dono se passar pela validação; senão o do Maps limpo (também validado); senão null.
function nomeParaEnvio(escolhido, lead, listas) {
  for (const tentar of [() => escolhido, () => nomeDeExibicao(lead.nome, { regiao: listas?.regiao ?? [] })]) {
    try { const v = tentar(); if (v !== undefined && v !== null) return validarNomeExibicao(v); } catch { /* tenta o próximo */ }
  }
  return null;
}
/** @param {{ banco: { consultar: Function, transacao: Function }, buscas: { iniciar: Function }, raiz: string, agora?: () => number, avisar?: (aviso: { agente: string, dono: string|null, titulo: string, texto: string }) => unknown }} deps
 *  `avisar` leva o aviso ao sino e ao push; sem ele a passagem só marca o lead. */
export function criarTools({
  banco, buscas, raiz, agora = () => Date.now(), avisar = null, acordar = null, base = dominioDoAmbiente(),
  pastaAgente = (agente) => pastaDoAgente(raiz, agente), env = process.env, fetch = globalThis.fetch, regravarFoto,
  telegram = (aviso) => avisarDoAgente({ raiz, ...aviso }), donoDe = () => donoDaInstalacao(lerPessoas(raiz)),
}) {
  // Depois de enfileirar, o serviço despacha já. Serviço parado ou lento: em silêncio, o relógio dele pega depois.
  const acordarServico = acordar ?? (async (agente) => { try { await chamarServico(pastaDoServico(raiz), "/acordar", { agente }, { prazoMs: 3000 }); } catch { /* sem serviço */ } });
  const noAgente = (agente, fazer) => banco.transacao(async (q) => { const tx = { consultar: q }; await travarAgente(tx, agente); return fazer(tx); });
  const aberto = async (tx, lead, tipo) => (await tx.consultar("select 1 from prospeccao_envios where lead = $1 and tipo = $2 and estado in ('na-fila', 'enviando', 'ensaio')", [lead, tipo])).rows.length > 0;

  // A proposta de texto ou nicho avisa o dono no Telegram (o mesmo aviso do sino), uma vez por pendência, com o link do chat do
  // agente. Cortesia: a pendência já existe, então falha aqui não desfaz nada.
  async function avisarProposta(agente, tipo, dados) {
    try {
      const dono = donoDe(agente);
      if (!dono) return;
      const nomeDoAgente = lerAgentes(raiz)[agente]?.nome ?? agente;
      await telegram({ agente, dono, texto: avisoDaProposta(tipo, { nomeDoAgente, ...dados }), link: `${base}${linkDaProposta(agente)}` });
    } catch { /* sem aviso */ }
  }

  const marcarFez = (contexto) => (contexto.execucao ? banco.consultar("update prospeccao_rodadas set fez = true where id = $1", [contexto.execucao]) : null);

  async function contagens(leadId) {
    const { rows: [c] } = await banco.consultar(
      `select count(*) filter (where m.de_mim)::int as enviadas, count(*) filter (where not m.de_mim)::int as recebidas
       from prospeccao_mensagens m join prospeccao_conversas c on c.id = m.conversa where c.lead = $1`, [leadId]);
    return { enviadas: c.enviadas, recebidas: c.recebidas };
  }

  // ---- a rodada de respostas: o lote e o agente vêm da rodada gravada no banco, nunca do que o modelo mandou ----
  async function doLote(contexto, args) {
    const rodada = contexto.execucao ? await lerRodada(banco, contexto.execucao) : null;
    if (!rodada || rodada.tipo !== "respostas" || rodada.agente !== contexto.agente) throw erro(403, "Não permitido.");
    const id = idDe(args.lead);
    const item = rodada.lote.find((l) => l.lead === id);
    if (!item) throw erro(400, "lead fora desta rodada");
    const lead = doAgente(await lerLead(banco, id), contexto.agente);
    return { id, item, lead, rodada: rodada.id };
  }
  // Uma resposta por lead por rodada: o que já saiu (ou espera sair) conta; recusado e cancelado não.
  const jaRespondido = async (lead, rodada) => {
    const { rows } = await banco.consultar("select 1 from prospeccao_envios where lead = $1 and rodada = $2 and tipo in ('resposta', 'segunda') and estado not in ('recusado', 'cancelado') limit 1", [lead, rodada]);
    if (rows.length) throw erro(400, "já respondi este lead nesta rodada");
  };
  const aposEnfileirar = async (contexto, { item, lead }) => {
    await respondidaNoBanco(banco, { agente: contexto.agente, lead: lead.id, ts: item.ateMensagem });
    await marcarFez(contexto);
    await acordarServico(contexto.agente);
  };
  const rodarRodada = {
    async responder(contexto, args) {
      const { id, item, lead, rodada } = await doLote(contexto, args);
      const t = typeof args.texto === "string" ? args.texto.trim() : "";
      if (t.length < 1 || t.length > MAX_RESPOSTA) throw erro(400, `A resposta deve ter de 1 a ${MAX_RESPOSTA} caracteres.`);
      if (barrarTexto(t)) throw erro(400, "Esse texto fala de PIX ou dados de pagamento. Não mande; chame passar_ao_dono.");
      if (t.includes("{{")) throw erro(400, "O texto tem um marcador {{...}} sem preencher. Escreva a frase pronta.");
      await jaRespondido(id, rodada);
      const envio = await enfileirar(banco, { agente: contexto.agente, canal: lead.canal, lead: id, tipo: "resposta", texto: t, nicho: lead.nicho, rodada, ateMensagem: item.ateMensagem });
      await aposEnfileirar(contexto, { item, lead });
      return { ok: true, lead: id, envio };
    },
    async mandar_print(contexto, args) {
      const { id, item, lead, rodada } = await doLote(contexto, args);
      const imagem = caminhoDoPrint(lead.print);
      if (!imagem) throw erro(400, "o print ainda não está pronto; responda sem ele");
      const temLink = Boolean(lead.nicho && (await lerNicho(banco, contexto.agente, lead.nicho))?.link);
      try { checarSegunda(lead, { temLink }); } catch (e) { throw comoErro(e); }
      await jaRespondido(id, rodada);
      const envio = await enfileirar(banco, { agente: contexto.agente, canal: lead.canal, lead: id, tipo: "segunda", modelo: "apresentacao", nicho: lead.nicho, rodada, ateMensagem: item.ateMensagem, imagem });
      await aposEnfileirar(contexto, { item, lead });
      return { ok: true, lead: id, envio };
    },
    async marcar(contexto, args) {
      const { id } = await doLote(contexto, args);
      try { await mudarLead(banco, id, (l) => { doAgente(l, contexto.agente); marcarLead(l, args.etapa, args.motivo, new Date(agora())); }); } catch (e) { throw comoErro(e); }
      await marcarFez(contexto);
      return { ok: true, lead: id, etapa: args.etapa };
    },
    async anotar(contexto, args) {
      const { id } = await doLote(contexto, args);
      if (typeof args.nota !== "string" || !args.nota.trim() || args.nota.length > MAX_NOTA) throw erro(400, `A nota deve ter de 1 a ${MAX_NOTA} caracteres.`);
      try { await mudarLead(banco, id, (l) => { doAgente(l, contexto.agente); anotarNoLead(l, args.nota.trim(), new Date(agora())); }); } catch (e) { throw comoErro(e); }
      await marcarFez(contexto);
      return { ok: true, lead: id };
    },
    async resposta_de(contexto, args) {
      const { id } = await doLote(contexto, args);
      try { await mudarLead(banco, id, (l) => { doAgente(l, contexto.agente); respostaDoLead(l, args.quem); }); } catch (e) { throw comoErro(e); }
      await marcarFez(contexto);
      return { ok: true, lead: id };
    },
    async passar_ao_dono(contexto, args) {
      const { id, item, lead } = await doLote(contexto, args);
      if (!MOTIVOS_DA_PASSAGEM.includes(args.motivo)) throw erro(400, `O motivo deve ser um de: ${MOTIVOS_DA_PASSAGEM.join(", ")}.`);
      const tipo = args.motivo === "duvida" || args.motivo === "irritado" ? "duvida" : "interesse";
      // Assumido ou perdido não é marcado; quem já espera o dono não ganha outro `desde`.
      let jaEsperava = false, marcou = true;
      await mudarLead(banco, id, (l) => {
        doAgente(l, contexto.agente);
        if (l.assumida || l.etapa === "perdido") { marcou = false; return; }
        if (l.aguardandoDono) { jaEsperava = true; return; }
        esperarDono(l, tipo, agora(), args.motivo);
      });
      if (!marcou) return { ok: false, lead: id, motivo: "lead assumido ou perdido; não responda" };
      // Passou ao dono: a resposta que estava na fila para este lead já não vale.
      await cancelarDoLead(banco, id, "passou ao dono");
      await respondidaNoBanco(banco, { agente: contexto.agente, lead: id, ts: item.ateMensagem });
      await marcarFez(contexto);
      // O aviso é cortesia: o lead já está marcado, então uma falha do sino ou do Telegram não desfaz a passagem.
      if (jaEsperava) return { ok: true, lead: id, coluna: "esperando-voce" };
      try {
        const { novo } = await avisarDoLead(banco, { agente: contexto.agente, lead: id, tipo: "esperando", agora: new Date(agora()) });
        const dono = novo ? donoDe(contexto.agente) : null;
        if (dono) {
          const nome = nomeSeguro(lead, await lerListas(banco, contexto.agente)) ?? "O lead";
          await telegram({ agente: contexto.agente, dono, texto: `${nome} ${FRASE_DA_PASSAGEM[args.motivo]}. Está esperando você.`, link: `${base}/prospeccao?agente=${encodeURIComponent(contexto.agente)}&lead=${id}` });
        }
      } catch { /* sem aviso */ }
      return { ok: true, lead: id, coluna: "esperando-voce" };
    },
  };

  const rodar = {
    async estado({ agente }) {
      const { ritmo, dias } = lerAgentes(raiz)[agente].prospeccao;
      const r = await resumoDoAgente(banco, agente, { agora: new Date(agora()), ritmo, dias });
      return { porColuna: r.porColuna, enviadasHoje: r.enviadasHoje, teto: r.teto, filaDeEnvio: r.filaDeEnvio, devidos: r.devidos, respostasEsperando: r.respostasEsperando, aguardandoVoce: r.aguardandoVoce, nichosPausados: [...(await nichosParados(banco, agente))] };
    },
    async numeros({ agente }, args) {
      return numerosDoAgente(banco, { agente, nicho: args.nicho, desde: args.desde, por: args.por, agora: agora() });
    },
    async fila({ agente }, args) {
      const nicho = typeof args.nicho === "string" && args.nicho ? args.nicho : undefined;
      const [todos, parados] = await Promise.all([listarLeads(banco, { agente, nicho, etapas: ["fila"] }), nichosParados(banco, agente)]);
      // Lead de nicho pausado não se abre: fica fora da lista, só contado.
      const leads = todos.filter((l) => !parados.has(l.nicho));
      return { total: leads.length, deNichoPausado: todos.length - leads.length, leads: leads.slice(0, 30).map((l) => visaoDoDono(l, { nomeDoMaps: true })) };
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
    async ver_busca({ agente }, args) {
      const id = args.busca === undefined || args.busca === null ? null : Number(args.busca);
      if (id !== null && (!Number.isSafeInteger(id) || id < 1)) throw erro(400, "Busca inválida.");
      const visto = await verBusca(banco, agente, id);
      if (visto) return visto;
      if (id !== null) throw erro(404, "busca não encontrada");
      return { busca: null, aviso: "Nenhuma busca deste agente ainda." };
    },
    async rascunho_texto(contexto, args) {
      // Só `chave` e `texto`: a base da comparação vem do banco, em criarPendencia. A aberta da mesma chave (o dono pediu um
      // ajuste) sai recusada pelo sistema: fica só a proposta nova.
      const { agente } = contexto;
      const pendencia = await banco.transacao(async (q) => {
        const tx = { consultar: q };
        await travarAgente(tx, agente);
        if (typeof args.chave === "string") await substituirAbertas(tx, { agente, tipo: "texto", alvos: [args.chave] });
        return criarPendencia(tx, { agente, tipo: "texto", dados: { chave: args.chave, texto: args.texto }, rodada: contexto.execucao ?? null });
      });
      await marcarFez(contexto);
      await avisarProposta(agente, "texto", { chave: args.chave });
      return { pendencia, aviso: "O dono decide no cartão do texto, logo abaixo da sua resposta (Aprovar, Recusar ou Ajustar). Diga isso a ele; não pergunte se ele aprova." };
    },
    async pesquisar_nicho({ agente }, args) {
      const [nichos, listas] = await Promise.all([listarNichos(banco, agente), lerListas(banco, agente)]);
      const tema = typeof args.nicho === "string" ? normalizar(args.nicho) : "";
      const doTema = tema ? nichos.filter((n) => normalizar(`${n.slug} ${n.nome}`).includes(tema)) : nichos;
      // `ignorar` guarda trechos de nome de loja já abordada: texto de terceiro. Só a contagem e uma amostra cortada, marcada como dado.
      const { ignorar = [], ...resto } = listas ?? {};
      return {
        nichos: doTema.map((n) => ({ slug: n.slug, nome: n.nome, estado: n.estado, buscas: n.buscas, molde: n.molde ?? null })),
        moldes: moldesDisponiveis(raiz),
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
      // O sino: o aviso `esperando` do lead, em "Precisa de você"; ele sai sozinho quando o dono atende o lead.
      try { await avisarDoLead(banco, { agente: contexto.agente, lead: id, tipo: "esperando", agora: new Date(agora()) }); } catch { /* sem sino */ }
      let avisado = false;
      try { await avisar?.({ agente: contexto.agente, dono: contexto.dono ?? null, titulo: `Lead ${id} quer fechar`, texto: motivo.slice(0, 300) }); avisado = Boolean(avisar); } catch { /* sem aviso */ }
      return { ok: true, lead: id, coluna: "esperando-voce", avisado };
    },
    async enfileirar_aberturas({ agente }, args, contexto) {
      if (!Array.isArray(args.leads) || args.leads.length > MAX_LOTE || args.leads.some((l) => l === null || typeof l !== "object")) throw erro(400, `Mande uma lista de até ${MAX_LOTE} leads.`);
      const agoraMs = agora();
      const { ritmo } = lerAgentes(raiz)[agente].prospeccao;
      const feito = await noAgente(agente, async (tx) => {
        const listas = await lerListas(tx, agente);
        const parados = await nichosParados(tx, agente);
        const envios = await enviosDoAgente(tx, agente, "whatsapp");
        const { rows: [{ n }] } = await tx.consultar("select count(*)::int as n from prospeccao_envios where agente = $1 and tipo = 'abertura' and estado in ('na-fila', 'ensaio')", [agente]);
        let restante = tetoDoDia(envios, new Date(agoraMs), ritmo.whatsapp) - enviosQueContamHoje(envios, new Date(agoraMs)) - n;
        const recusadas = [];
        let enfileiradas = 0;
        for (const pedido of args.leads) {
          const id = Number(pedido.id);
          const recusar = (motivo) => recusadas.push({ id: Number.isSafeInteger(id) ? id : null, motivo });
          const lead = Number.isSafeInteger(id) && id > 0 ? await lerLead(tx, id) : null;
          if (lead?.agente !== agente) { recusar("nao-encontrado"); continue; }
          if (lead.etapa !== "fila" || lead.assumida) { recusar("fora-da-fila"); continue; }
          if (lead.canal !== "whatsapp") { recusar("outro-canal"); continue; }
          if (parados.has(lead.nicho)) { recusar("nicho-pausado"); continue; }
          if (await aberto(tx, id, "abertura")) { recusar("ja-na-fila"); continue; }
          if (restante <= 0) { recusar("teto"); continue; }
          const nome = nomeParaEnvio(pedido.nomeExibicao, lead, listas);
          if (!nome) { recusar("nome"); continue; }
          const artigo = ARTIGOS.includes(pedido.artigo) ? pedido.artigo : null;
          await mudarLead(tx, id, (l) => { l.nomeExibicao = nome; if (artigo) l.artigo = artigo; });
          await enfileirar(tx, { agente, canal: lead.canal, lead: id, tipo: "abertura", modelo: "abertura", nicho: lead.nicho, rodada: contexto.execucao ?? null });
          restante--; enfileiradas++;
        }
        return { enfileiradas, recusadas };
      });
      await marcarFez(contexto);
      if (feito.enfileiradas) await acordarServico(agente);
      return feito;
    },
    async enfileirar_devidos({ agente }, args, contexto) {
      if (!["lembrete", "follow-up"].includes(args.tipo)) throw erro(400, "O tipo deve ser lembrete ou follow-up.");
      const agoraData = new Date(agora());
      const { dias } = lerAgentes(raiz)[agente].prospeccao;
      const feito = await noAgente(agente, async (tx) => {
        const lembrete = args.tipo === "lembrete";
        const leads = await listarLeads(tx, { agente, canal: "whatsapp", etapas: lembrete ? ["abordada"] : [...ETAPAS_DO_FOLLOW_UP] });
        const parados = await nichosParados(tx, agente);
        const devidos = leads.filter((l) => !parados.has(l.nicho)).filter((l) => (lembrete ? devidoLembrete(l, agoraData, { canal: l.canal, dias: dias.lembrete }) : !l.assumida && motivoSemFollowUp(l, agoraData) === null));
        const links = new Map();
        const temLink = async (slug) => { if (!links.has(slug)) links.set(slug, Boolean(slug && (await lerNicho(tx, agente, slug))?.link)); return links.get(slug); };
        const recusadas = [];
        let enfileiradas = 0;
        for (const lead of devidos) {
          if (await aberto(tx, lead.id, args.tipo)) { recusadas.push({ id: lead.id, motivo: "ja-na-fila" }); continue; }
          // Quem já escreveu depois da abertura sai como `segunda` (resposta dela), não como lembrete.
          if (lembrete && lead.ultimaDelaEm && lead.abordadaEm && lead.ultimaDelaEm > lead.abordadaEm) continue;
          const imagem = lembrete ? caminhoDoPrint(lead.print) : null;
          // O passo 2 mostra o print ou o link do nicho; sem nenhum dos dois não há o que mandar.
          if (lembrete && !imagem && !(await temLink(lead.nicho))) {
            await avisarDoLead(tx, { agente, lead: lead.id, tipo: "sem-link", agora: agoraData });
            recusadas.push({ id: lead.id, motivo: "sem-link" });
            continue;
          }
          await enfileirar(tx, { agente, canal: lead.canal, lead: lead.id, tipo: args.tipo, modelo: lembrete ? "apresentacao" : modeloDoFollowUp(lead), nicho: lead.nicho, rodada: contexto.execucao ?? null, imagem });
          enfileiradas++;
        }
        return { enfileiradas, recusadas };
      });
      await marcarFez(contexto);
      if (feito.enfileiradas) await acordarServico(agente);
      return feito;
    },
    async assumir({ agente }, args, contexto) {
      const id = idDe(args.id);
      await mudarLead(banco, id, (l) => { doAgente(l, agente); assumirLead(l); });
      await marcarFez(contexto);
      return { ok: true, lead: id, assumida: true };
    },
    async devolver({ agente }, args, contexto) {
      const id = idDe(args.id);
      // O lead fica travado enquanto a conversa é lida; devolver aprende a conversa inteira.
      await banco.transacao((q) => {
        const tx = { consultar: q };
        return mudarLead(tx, id, async (l) => { doAgente(l, agente); devolverLead(l, (await mensagensDoLead(tx, id, { ultimas: null })).map(paraLeitura)); });
      });
      await marcarFez(contexto);
      return { ok: true, lead: id, assumida: false };
    },
    async pausar({ agente }, _args, contexto) { await mudarControle(banco, agente, (c) => ({ ...c, pausado: true })); await marcarFez(contexto); return { ok: true, pausado: true }; },
    async retomar({ agente }, _args, contexto) { await mudarControle(banco, agente, (c) => ({ ...c, pausado: false })); await marcarFez(contexto); await acordarServico(agente); return { ok: true, pausado: false }; },
    async desligar_envio({ agente }, _args, contexto) { await mudarControle(banco, agente, (c) => ({ ...c, envioLigado: false })); await marcarFez(contexto); return { ok: true, envioLigado: false }; },
    async ver_molde(_contexto, args) {
      let pasta;
      try { pasta = moldeDe(raiz, typeof args.molde === "string" ? args.molde : ""); } catch { throw erro(400, `Esse molde não existe. Os disponíveis: ${moldesDisponiveis(raiz).join(", ")}.`); }
      const molde = lerMolde(pasta);
      const ler = (n) => { try { return readFileSync(join(pasta, n), "utf8"); } catch { return ""; } };
      return { molde: args.molde, nomesDaLoja: molde.nomes, ...mapaDoMolde(ler("index.html"), ler("styles.css")), vitrine: molde.vitrine, conteudo: molde.conteudo ?? null, fotosConfiguradas: fontesComChave(env) };
    },
    async buscar_fotos(_contexto, args) {
      return buscarFotos({ termo: args.termo, fonte: args.fonte, orientacao: args.orientacao, quantas: args.quantas, env, fetch });
    },
    async baixar_foto({ agente }, args) {
      return baixarFoto({ foto: args.foto, pasta: pastaDasFotos(pastaAgente(agente)), env, fetch, ...(regravarFoto && { regravarFoto }), agora });
    },
    async rascunho_molde(contexto, args) {
      const { agente } = contexto;
      const pastaDoRascunho = pastaAgente(agente);
      // Monta e confere antes de abrir a transação: o rascunho é uma pasta nova, só vale se a pendência nascer.
      const r = montarRascunho({ raiz, pastaAgente: pastaDoRascunho, args });
      let feito;
      try {
        feito = await banco.transacao(async (q) => {
          const tx = { consultar: q };
          await travarAgente(tx, agente);
          // Proposta aberta do mesmo nome (o dono pediu um ajuste): sai recusada pelo sistema e o rascunho dela vai junto.
          const trocadas = await substituirAbertas(tx, { agente, tipo: "molde", alvos: [r.nome] });
          const dados = { nome: r.nome, base: r.base, atualizar: r.atualizar, pasta: r.pasta, resumo: r.resumo, creditos: r.creditos };
          return { pendencia: await criarPendencia(tx, { agente, tipo: "molde", dados, rodada: contexto.execucao ?? null }), trocadas };
        });
      } catch (e) {
        apagarRascunhoDoMolde(pastaDoRascunho, r.pasta);
        throw e;
      }
      for (const d of feito.trocadas) if (typeof d?.pasta === "string") apagarRascunhoDoMolde(pastaDoRascunho, d.pasta);
      await marcarFez(contexto);
      await avisarProposta(agente, "molde", { nome: r.nome });
      return { pendencia: feito.pendencia, nome: r.nome, muda: r.resumo, aviso: "Rascunho; só vale quando o dono clicar em Aprovar no cartão do molde, logo abaixo da sua resposta. Peça para ele abrir \"Ver a prévia\" no cartão e julgar pela imagem; você não viu a prévia, então não diga que ficou bonita. Não pergunte se ele aprova." };
    },
    async rascunho_nicho(contexto, args) {
      const { agente } = contexto;
      if (args.canal !== undefined && args.canal !== "whatsapp") throw erro(400, "Canal recusado: só WhatsApp nesta entrega.");
      const persona = textoOpcional(args.persona, "persona");
      // Só os campos do nicho, um a um: `versao`, `base` e `dados` do argumento nunca passam.
      const campos = ["nome", "slug", "buscas", "cidades", "profundidade", "entra", "corta", "alvo", "notaMin", "avaliacoesMin", "exigeCelular", "preco", "trechos", "link", "molde", "previa"];
      const base = Object.fromEntries(campos.filter((c) => args[c] !== undefined).map((c) => [c, args[c]]));
      const feito = await banco.transacao(async (q) => {
        const tx = { consultar: q };
        await travarAgente(tx, agente);
        // Proposta aberta com o mesmo nome ou slug (o dono pediu um ajuste): sai recusada pelo sistema e o rascunho dela vai junto.
        const antes = await listarNichos(tx, agente, { estados: ["rascunho"] });
        const mesmoNome = typeof args.nome === "string" ? normalizar(args.nome) : null;
        const trocadas = await substituirAbertas(tx, { agente, tipo: "nicho", alvos: antes.filter((s) => s.slug === args.slug || normalizar(s.nome) === mesmoNome).map((s) => s.slug) });
        for (const d of trocadas) await apagarRascunho(tx, agente, d.slug);
        const salvos = await listarNichos(tx, agente);
        if (args.slug !== undefined && salvos.some((s) => s.slug === args.slug)) throw erro(409, "Já existe um nicho com esse slug.");
        const slug = args.slug ?? slugDoNome(String(args.nome ?? "").slice(0, 30), salvos.map((s) => s.slug));
        const nicho = validarNicho({ ...base, slug: slug.length < 2 ? `nicho-${slug}` : slug, canal: "whatsapp", ...(args.molde && args.previa === undefined && { previa: "print" }) }, { raiz });
        const chave = (n) => normalizar(n.nome);
        const igual = salvos.find((s) => s.canal === nicho.canal && chave(s) === chave(nicho));
        if (igual) throw erro(409, `Já existe um nicho com o nome "${igual.nome}".`);
        await salvarNicho(tx, { agente, nicho, estado: "rascunho", raiz });
        const dados = { slug: nicho.slug, nome: nicho.nome, ...(persona !== undefined && { persona }) };
        const pendencia = await criarPendencia(tx, { agente, tipo: "nicho", dados, rodada: contexto.execucao ?? null });
        return { pendencia, slug: nicho.slug, nome: nicho.nome };
      });
      await marcarFez(contexto);
      await avisarProposta(agente, "nicho", { nome: feito.nome });
      return { pendencia: feito.pendencia, slug: feito.slug, moldes: moldesDisponiveis(raiz), aviso: "Rascunho; só vale quando o dono clicar em Aprovar no cartão do nicho, logo abaixo da sua resposta. Diga isso a ele; não pergunte se ele aprova." };
    },
  };

  return {
    definicoes: definicoesDoPerfil,
    /** `contexto = { agente, perfil, dono, execucao }`; `args` é o que o modelo mandou. */
    async executar(contexto, nome, args = {}) {
      if (!Object.hasOwn(PERFIS, contexto.perfil) || !PERFIS[contexto.perfil].includes(nome)) throw erro(400, "tool indisponível");
      if (args === null || typeof args !== "object" || Array.isArray(args)) throw erro(400, "Os argumentos devem ser um objeto.");
      return (contexto.perfil === "respostas" ? rodarRodada : rodar)[nome](contexto, args, contexto);
    },
  };
}
