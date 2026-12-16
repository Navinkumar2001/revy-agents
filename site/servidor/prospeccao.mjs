// Rotas do painel para o agente de Prospecção (/api/prospeccao/<agente>/*): o Quadro de leads, a Busca e o Configurar. Só montam as
// respostas: as regras ficam em ops/prospeccao/. Cada função devolve o corpo JSON ou lança erro(status, mensagem); o
// server.mjs cuida de dono, CSRF e origem, e do 404 com o módulo desligado. O telefone do lead não sai daqui.
import { readFileSync } from "node:fs";
import { lerAgentes, slugDoNome, tipoDoAgente } from "../../ops/agente/agentes.mjs";
import { erro } from "../../ops/comum/util.mjs";
import { listarAvisos, marcarVisto, textoDoAviso } from "../../ops/prospeccao/avisos.mjs";
import { cidadesDoNicho } from "../../ops/prospeccao/busca.mjs";
import { nomeSeguro } from "../../ops/prospeccao/chegada.mjs";
import { lerControle, mudarControle } from "../../ops/prospeccao/controle.mjs";
import { ENVIO_LIBERADO, ligarEnvio } from "../../ops/prospeccao/envio.mjs";
import { estadoFino } from "../../ops/prospeccao/estado-fino.mjs";
import { DIAS_MAX, trabalhoDoAgente } from "../../ops/prospeccao/trabalho.mjs";
import { COLUNAS, ROTULO_DA_ETAPA, assumir, colunaDoLead, devolver, encerrarEspera, marcarCliente, marcarEntregue, marcarPerdido, motivoEmPalavras } from "../../ops/prospeccao/etapas.mjs";
import { lerLead, listarLeads, mensagensDoLead, mudarLead, paraLeitura, resumoDoAgente } from "../../ops/prospeccao/leads.mjs";
import { lerListas, lerNicho, listarNichos, salvarListas, salvarNicho, travarAgente, validarListas, validarNicho } from "../../ops/prospeccao/nichos.mjs";
import { avisoDaProposta, decidirPendencia, linkDaProposta, listarPendencias } from "../../ops/prospeccao/pendencias.mjs";
import { normalizar } from "../../ops/prospeccao/regras.mjs";
import { conferirToken } from "../../ops/prospeccao/rodadas.mjs";
import { CHAVES_DE_TEXTO, lerTexto, listarTextos, novaVersao } from "../../ops/prospeccao/textos.mjs";
import { chamarServico, pastaDoServico } from "../../ops/prospeccao/servico-comum.mjs";
import { PERFIL_DO_TIPO, criarTools } from "../../ops/prospeccao/tools.mjs";
import { moldesDisponiveis } from "../../ops/prospeccao/print.mjs";
import { criarPrints } from "../../ops/prospeccao/prints.mjs";
import { commitarMolde, instalarMolde, apagarRascunhoDoMolde, pastaDoAgente, rascunhoDe } from "../../ops/prospeccao/moldes-rascunho.mjs";
import { sync } from "../../ops/empresa/git-sync.mjs";
import { criarConexaoProspeccao } from "./prospeccao-conexao.mjs";

// /api/prospeccao/<agente>/<ação>; a ação pode ter barra ("lead/assumir").
const CAMINHO = /^\/api\/prospeccao\/([^/]+)\/(.+)$/;
const partes = (caminho) => { const [, agente, acao] = CAMINHO.exec(caminho) ?? []; return { agente, acao }; };

// As ações que escrevem, na lista de POST do server.mjs. Toda chave de `escritas` (abaixo) entra aqui.
const ACOES_POST = Object.freeze(["lead/assumir", "lead/cliente", "lead/entregue", "lead/perdido", "lead/devolver", "devolver-em-lote", "buscar", "nicho", "listas", "texto", "conectar", "desconectar", "controle", "previa"]);
// As pendências e os avisos do sino valem para todos os agentes de prospecção; casam antes das rotas por agente.
const ROTA_PENDENCIAS = "/api/prospeccao/pendencias", ROTA_DECIDIR = "/api/prospeccao/pendencias/decidir";
const ROTA_AVISOS = "/api/prospeccao/avisos", ROTA_VISTO = "/api/prospeccao/avisos/visto";
export const ehRotaPostProspeccao = (caminho) => caminho === ROTA_DECIDIR || caminho === ROTA_VISTO || ACOES_POST.includes(partes(caminho).acao);

// A rota das tools (/api/prospeccao/rodada/<execução>/tool) é do MCP, que roda na mesma máquina: só chega direto por loopback,
// nunca pelo túnel nem por proxy (esses levam cabeçalhos de quem veio de fora).
const LOOPBACK = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
const CABECALHOS_DE_PROXY = ["cf-connecting-ip", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded"];
export const ehLoopbackDireto = (pedido) => LOOPBACK.includes(pedido.socket?.remoteAddress) && !CABECALHOS_DE_PROXY.some((h) => pedido.headers?.[h] !== undefined);
export const ROTA_TOOL = /^\/api\/prospeccao\/rodada\/(\d{1,15})\/tool$/;
export const LIMITE_TOOL = 64 * 1024;

/** Em produção `banco` é a função preguiçosa (ops/comum/banco.mjs); leads e buscas precisam de `consultar` e `transacao`. */
export const bancoDaProspeccao = (banco) => (typeof banco !== "function" ? banco : {
  consultar: async (...a) => (await banco()).consultar(...a),
  transacao: async (fazer) => (await banco()).transacao(fazer),
});

const CANAIS = ["whatsapp", "instagram"];
const DATAS_DE_CONTATO = ["abordadaEm", "lembreteEm", "followUpEm", "exemploEm", "printEm", "audioEm", "ultimaDelaEm"];

// O que for mais novo: a última mensagem guardada ou as datas do lead (o importado pode não ter conversa).
function ultimoContato(lead, tsDaMensagem) {
  const datas = [...DATAS_DE_CONTATO.map((c) => lead[c]), lead.previa?.enviadaEm].map((d) => Date.parse(d ?? ""));
  const quando = Math.max(...[...datas, tsDaMensagem ?? NaN].filter(Number.isFinite));
  return Number.isFinite(quando) ? new Date(quando).toISOString() : null;
}

// O card do Quadro: só o que a tela mostra.
const paraCard = (lead, tsDaMensagem, estadoFino = null) => ({
  id: lead.id, nome: lead.nome, nomeExibicao: lead.nomeExibicao, cidade: lead.cidade, canal: lead.canal, nicho: lead.nicho,
  etapa: lead.etapa, rotulo: ROTULO_DA_ETAPA[lead.etapa], estadoFino, coluna: colunaDoLead(lead), ultimoContato: ultimoContato(lead, tsDaMensagem),
  marcas: {
    previa: Boolean(lead.previa && !lead.previa.apagadaEm), aguardandoVoce: Boolean(lead.aguardandoDono),
    assumida: lead.assumida, telefoneRepetido: lead.telefoneRepetido,
  },
  // Por que o lead espera o dono, em palavras (texto nosso, não do lead).
  ...(lead.aguardandoDono && { esperando: { motivo: motivoEmPalavras(lead.aguardandoDono), desde: lead.aguardandoDono.desde ?? null } }),
});

function idDoLead(v) {
  const id = Number(v);
  if (!/^\d+$/.test(String(v ?? "")) || !Number.isSafeInteger(id) || id < 1) throw erro(400, "Lead inválido.");
  return id;
}

// O nicho como o Configurar lê e manda de volta: os campos dele, mais o estado e a versão.
const paraConfig = ({ id, agente, atualizado, ...nicho }) => nicho;

// O slug é interno: sai do nome, sem repetir, dentro do limite de `validarNicho` (2 a 40).
function slugDoNicho(nome, existentes) {
  const slug = slugDoNome(String(nome ?? "").slice(0, 30), []);
  return slugDoNome(slug.length < 2 ? `nicho-${slug}` : slug, existentes);
}

function versaoDoTexto(v) {
  const n = Number(v);
  if (!/^\d+$/.test(String(v)) || n < 1 || n > 2 ** 31 - 1) throw erro(400, "Versão do texto inválida.");
  return n;
}

/**
 * `buscas` é o criarBuscas do processo (ops/prospeccao/busca.mjs). Rota nova: uma função em `leituras` ou em `escritas`
 * (e, se escreve, o nome dela em ACOES_POST). Todas recebem o id de um agente de prospecção já conferido.
 */
export function criarRotasProspeccao({
  raiz, banco, buscas, agora = () => Date.now(), avisar = null, liberado = ENVIO_LIBERADO, paraSvg = null,
  conexao = criarConexaoProspeccao({ raiz, paraSvg }),
  // O print de amostra da seção Prévia; os testes põem um `gerarPrint` falso.
  prints = criarPrints({ banco, raiz }),
  // Depois de uma decisão que libera envio, o serviço despacha já. Serviço parado: em silêncio, o relógio dele pega depois.
  acordar = async (agente) => { try { await chamarServico(pastaDoServico(raiz), "/acordar", { agente }, { prazoMs: 3000 }); } catch { /* sem serviço */ } },
  // A pasta de trabalho do agente (rascunhos de molde) e o commit do molde aprovado (o painel passa o git-sync em processo à parte).
  pastaAgente = (agente) => pastaDoAgente(raiz, agente),
  sincronizar = async (opcoes) => sync(opcoes), pausaSync = 1000,
}) {
  // O ts da última mensagem de cada lead do agente (ou só do `lead`).
  async function ultimasMensagens(agente, lead = null) {
    const { rows } = await banco.consultar(
      `select c.lead, max(m.ts) as ts from prospeccao_conversas c join prospeccao_mensagens m on m.conversa = c.id
       where c.agente = $1 and c.lead is not null and ($2::bigint is null or c.lead = $2) group by c.lead`, [agente, lead]);
    return new Map(rows.map((r) => [Number(r.lead), Number(r.ts)]));
  }
  // Envios abertos, pendências abertas e a última mensagem de cada lead, para o estado fino do card.
  async function contextoDoCard(agente, lead = null) {
    const [envios, pendencias, mensagens] = await Promise.all([
      banco.consultar(`select lead, tipo, estado from prospeccao_envios where agente = $1 and estado in ('na-fila', 'enviando', 'ensaio') and lead is not null and ($2::bigint is null or lead = $2)`, [agente, lead]),
      banco.consultar(`select (dados->>'lead')::bigint as lead, tipo from prospeccao_pendencias where agente = $1 and estado = 'aberta' and dados->>'lead' ~ '^[0-9]+$' and ($2::bigint is null or (dados->>'lead')::bigint = $2)`, [agente, lead]),
      banco.consultar(`select distinct on (c.lead) c.lead, m.de_mim from prospeccao_conversas c join prospeccao_mensagens m on m.conversa = c.id
         where c.agente = $1 and c.lead is not null and ($2::bigint is null or c.lead = $2) order by c.lead, m.ts desc, m.id desc`, [agente, lead])]);
    const porLead = (rows, f) => { const m = new Map(); for (const r of rows) m.set(Number(r.lead), [...(m.get(Number(r.lead)) ?? []), f(r)]); return m; };
    return { envios: porLead(envios.rows, (r) => ({ tipo: r.tipo, estado: r.estado })), pendencias: porLead(pendencias.rows, (r) => ({ tipo: r.tipo })),
      mensagens: porLead(mensagens.rows, (r) => ({ deMim: r.de_mim })) };
  }
  const fino = (lead, c, dias) => estadoFino(lead, { envios: c.envios.get(lead.id), pendencias: c.pendencias.get(lead.id), mensagens: c.mensagens.get(lead.id), agora: new Date(agora()), dias });
  const cardDe = async (lead) => {
    const [ultimas, c] = await Promise.all([ultimasMensagens(lead.agente, lead.id), contextoDoCard(lead.agente, lead.id)]);
    return paraCard(lead, ultimas.get(lead.id), fino(lead, c, lerAgentes(raiz)[lead.agente].prospeccao.dias));
  };
  async function textoDoAgente(agente, chave, versao) {
    if (!CHAVES_DE_TEXTO.includes(chave)) throw erro(400, "Esse texto não existe.");
    const texto = await lerTexto(banco, agente, chave, versao);
    if (!texto) throw erro(404, versao === undefined ? "Esse texto ainda não foi escrito." : "Essa versão do texto não existe.");
    return texto;
  }
  const doAgente = (lead, agente) => { if (lead?.agente !== agente) throw erro(404, "Lead não encontrado."); return lead; };

  // Quatro coisas que o painel mostra do envio: o interruptor, a liberação do código, o ensaio por tipo e a pausa. `respostasLigadas`
  // é do bloco (Configurar), só lido aqui.
  async function estadoDoControle(agente) {
    const { ensaio, respostasLigadas } = lerAgentes(raiz)[agente].prospeccao;
    const c = await lerControle(banco, agente);
    return { envioLigado: c.envioLigado, liberado, ensaio, respostasLigadas, pausado: c.pausado };
  }

  const leituras = {
    async conexao(agente) { return conexao.estado(agente); },
    async "conexao/qr"(agente) {
      const svg = await conexao.qr(agente);
      if (!svg) throw erro(404, "Sem QR agora.");
      return { svg };
    },
    async controle(agente) { return estadoDoControle(agente); },
    // O print de amostra do molde do nicho ("Loja Exemplo", 4,8, 120 avaliações, a 1ª cidade), guardado por molde.
    async "previa/amostra"(agente, consulta) {
      const nicho = await lerNicho(banco, agente, consulta.get("nicho") ?? "");
      if (!nicho) throw erro(404, "Esse nicho não existe.");
      if (!nicho.molde) throw erro(404, "Esse nicho não tem molde.");
      let arquivo;
      try { arquivo = await prints.amostra({ agente, molde: nicho.molde, cidade: nicho.cidades?.[0]?.nome }); } catch { arquivo = null; }
      if (!arquivo) throw erro(404, "Não deu para gerar o print de amostra agora.");
      return { png: readFileSync(arquivo) };
    },
    // A vitrine de amostra do molde que o agente propôs (a pendência aberta ou já decidida), pelo mesmo navegador travado.
    async "previa/molde"(agente, consulta) {
      const id = Number(consulta.get("pendencia"));
      if (!Number.isSafeInteger(id) || id < 1) throw erro(400, "Pendência inválida.");
      const { rows: [p] } = await banco.consultar("select dados from prospeccao_pendencias where id = $1 and agente = $2 and tipo = 'molde'", [id, agente]);
      if (!p) throw erro(404, "Essa proposta de molde não existe.");
      let pasta;
      try { pasta = rascunhoDe(pastaAgente(agente), p.dados.pasta); } catch { throw erro(404, "O rascunho desse molde não existe mais."); }
      let arquivo;
      try { arquivo = await prints.amostra({ agente, molde: p.dados.pasta, rascunho: pasta }); } catch { arquivo = null; }
      if (!arquivo) throw erro(404, "Não deu para gerar a prévia agora.");
      return { png: readFileSync(arquivo) };
    },
    async leads(agente, consulta) {
      const nicho = consulta.get("nicho") || undefined, canal = consulta.get("canal") || undefined;
      if (canal && !CANAIS.includes(canal)) throw erro(400, "Canal desconhecido.");
      const [nichos, leads, ultimas, c] = await Promise.all([
        listarNichos(banco, agente, { estados: ["ativo", "pausado"] }), listarLeads(banco, { agente, nicho, canal }), ultimasMensagens(agente), contextoDoCard(agente)]);
      const { dias } = lerAgentes(raiz)[agente].prospeccao;
      return { colunas: COLUNAS, nichos: nichos.map((n) => ({ slug: n.slug, nome: n.nome })), leads: leads.map((l) => paraCard(l, ultimas.get(l.id), fino(l, c, dias))) };
    },
    async hoje(agente) {
      const { ritmo, dias } = lerAgentes(raiz)[agente].prospeccao;
      const { porEtapa, ...hoje } = await resumoDoAgente(banco, agente, { agora: new Date(agora()), ritmo, dias });
      return hoje;
    },
    async lead(agente, consulta) {
      const lead = doAgente(await lerLead(banco, idDoLead(consulta.get("id"))), agente);
      return { lead: await cardDe(lead), mensagens: await mensagensDoLead(banco, lead.id, { ultimas: 100 }) };
    },
    // `opcoes`: só o que a Busca aceita agora, nicho ativo com as cidades que ela usaria (nenhuma = não dá para buscar).
    async buscas(agente) {
      const [ultimas, ativos, listas] = await Promise.all([buscas.ultimas(agente, 10), listarNichos(banco, agente, { estados: ["ativo"] }), lerListas(banco, agente)]);
      return { buscas: ultimas, opcoes: ativos.map((n) => ({ slug: n.slug, nome: n.nome, cidades: cidadesDoNicho(n, listas).map((c) => c.nome) })) };
    },
    // O Trabalho do chat do agente: o que ele fez, um bloco por dia (`dias`, de 1 a 7; padrão 2), nome do lead sem telefone.
    async trabalho(agente, consulta) {
      const v = consulta.get("dias");
      const dias = v === null ? 2 : Number(v);
      if (!/^\d{1,2}$/.test(String(v ?? "2")) || dias < 1 || dias > DIAS_MAX) throw erro(400, `Os dias vão de 1 a ${DIAS_MAX}.`);
      return trabalhoDoAgente(banco, { agente, agora: new Date(agora()), dias });
    },
    async config(agente) {
      const [nichos, listas, textos] = await Promise.all([listarNichos(banco, agente), lerListas(banco, agente), listarTextos(banco, agente)]);
      return { nichos: nichos.map(paraConfig), listas, textos, moldes: moldesDisponiveis(raiz) };
    },
    async texto(agente, consulta) {
      const versao = consulta.get("versao");
      return { texto: await textoDoAgente(agente, consulta.get("chave"), versao === null ? undefined : versaoDoTexto(versao)) };
    },
  };

  // Ler, juntar e gravar numa transação só, com o agente travado: duas abas nunca apagam a mudança uma da outra.
  const noAgente = (agente, fazer) => banco.transacao(async (q) => { const tx = { consultar: q }; await travarAgente(tx, agente); return fazer(tx); });
  async function gravarNicho(tx, agente, nicho, estado) {
    const novo = nicho.slug === undefined, atual = novo ? null : await lerNicho(tx, agente, nicho.slug, { travar: true });
    if (!novo && !atual) throw erro(404, "Esse nicho não existe mais.");
    const salvos = await listarNichos(tx, agente), { estado: estadoAtual, versao: _versao, ...campos } = atual ? paraConfig(atual) : {};
    // A pasta do molde só é conferida quando o molde mudou: um nicho cujo molde sumiu ainda pode ser pausado ou trocar de prévia.
    const moldeNovo = (nicho.molde !== undefined ? nicho.molde : campos.molde) ?? null, conferir = moldeNovo !== (campos.molde ?? null) ? raiz : undefined;
    const n = validarNicho({ ...campos, ...nicho, ...(novo && { slug: slugDoNicho(nicho.nome, salvos.map((s) => s.slug)) }) }, { raiz: conferir });
    const chave = ({ nome, canal }) => `${canal} ${normalizar(nome)}`;
    const igual = atual && chave(atual) === chave(n) ? null : salvos.find((s) => s.slug !== n.slug && chave(s) === chave(n));
    if (igual) throw erro(409, `Já existe um nicho com o nome "${igual.nome}".`);
    const novoEstado = estado ?? estadoAtual;
    await salvarNicho(tx, { agente, nicho: n, estado: novoEstado, raiz: conferir });
    // Ativar (ou pausar) um rascunho pela Configurar decide o pedido dele: senão o sino guarda um item que nunca mais aprova.
    if (atual && estadoAtual === "rascunho" && novoEstado !== "rascunho") {
      await tx.consultar(
        `update prospeccao_pendencias set estado = $3, decidida = now(), decidida_por = 'dono'
         where agente = $1 and tipo = 'nicho' and estado = 'aberta' and dados->>'slug' = $2`,
        [agente, n.slug, novoEstado === "ativo" ? "aprovada" : "recusada"],
      );
    }
    return { nicho: paraConfig(await lerNicho(tx, agente, n.slug)) };
  }

  // Uma transação só por lead: trava a linha, confere o agente, roda `regra` (síncrona) e depois `ajuste` (com a conversa).
  async function comoDono(agente, dados, regra, ajuste) {
    const id = idDoLead(dados.id);
    const lead = await banco.transacao((q) => {
      const tx = { consultar: q };
      return mudarLead(tx, id, async (l) => {
        doAgente(l, agente);
        try { regra(l); if (ajuste) await ajuste(l, tx, id); } catch (e) {
          if (e.code === "etapa") throw erro(409, "Esse lead não está numa etapa que aceita isso.");
          if (e.code === "preco" || e.code === "entrada-invalida") throw erro(400, "O preço deve ser um número maior que zero.");
          throw e;
        }
      });
    });
    return { lead: await cardDe(lead) };
  }

  const escritas = {
    async conectar(agente) { return conexao.conectar(agente); },
    async desconectar(agente) { return conexao.desconectar(agente); },
    // Ligar o envio passa por `ligarEnvio`: sem a liberação do código dá 409 e o banco não muda.
    async controle(agente, dados) {
      if ("respostasLigadas" in dados) throw erro(400, "As respostas ligadas se mudam no Configurar do agente.");
      for (const campo of ["envioLigado", "pausado"]) if (dados[campo] !== undefined && typeof dados[campo] !== "boolean") throw erro(400, `O campo ${campo} deve ser verdadeiro ou falso.`);
      await mudarControle(banco, agente, (c) => {
        let novo = { ...c };
        if (dados.envioLigado === true && !c.envioLigado) novo = ligarEnvio(novo, { liberado, agora: new Date(agora()) });
        if (dados.envioLigado === false) novo.envioLigado = false;
        if (dados.pausado !== undefined) novo.pausado = dados.pausado;
        return novo;
      });
      if (dados.envioLigado === true || dados.pausado === false) await acordar(agente);
      return estadoDoControle(agente);
    },
    async "lead/assumir"(agente, dados) {
      const id = idDoLead(dados.id);
      if (typeof dados.assumir !== "boolean") throw erro(400, "Diga se é para assumir ou devolver.");
      // Uma transação só: o lead fica travado enquanto a conversa é lida. O devolver aprende a conversa inteira (limite
      // nulo), não só as 100 da tela: mensagem do dono que ficasse de fora faria a próxima leitura reassumir.
      const lead = await banco.transacao((q) => {
        const tx = { consultar: q };
        return mudarLead(tx, id, async (l) => {
          doAgente(l, agente);
          if (dados.assumir) assumir(l);
          else devolver(l, (await mensagensDoLead(tx, id, { ultimas: null })).map(paraLeitura));
        });
      });
      return { lead: await cardDe(lead) };
    },
    // O dono resolve a passagem. Cada uma troca a etapa e encerra a espera; erro de regra vira 409 (etapa) ou 400 (valor).
    async "lead/cliente"(agente, dados) {
      const preco = dados.preco === undefined || dados.preco === null || dados.preco === "" ? undefined : dados.preco;
      return comoDono(agente, dados, (l) => marcarCliente(l, { preco }, new Date(agora())));
    },
    async "lead/entregue"(agente, dados) { return comoDono(agente, dados, (l) => marcarEntregue(l, new Date(agora()))); },
    async "lead/perdido"(agente, dados) {
      const motivo = typeof dados.motivo === "string" ? dados.motivo.trim() : "";
      if (!motivo) throw erro(400, "Diga por que o lead foi perdido.");
      if (motivo.length > 300) throw erro(400, "O motivo é longo demais (até 300 letras).");
      return comoDono(agente, dados, (l) => {
        if (l.etapa === "perdido") throw erro(409, "Esse lead já está perdido.");
        if (["entrada-paga", "entregue"].includes(l.etapa)) throw erro(409, "Cliente não vira perdido.");
        marcarPerdido(l, motivo); encerrarEspera(l);
      });
    },
    // Devolver ao agente: a conversa volta para ele e a espera acaba.
    async "lead/devolver"(agente, dados) {
      return comoDono(agente, dados, (l) => { if (l.etapa === "perdido") throw erro(409, "Lead perdido não volta ao agente."); }, async (l, tx, id) => {
        devolver(l, (await mensagensDoLead(tx, id, { ultimas: null })).map(paraLeitura)); encerrarEspera(l);
      });
    },
    // Perdido fica como está: não entra no agente de novo por engano.
    async "devolver-em-lote"(agente, dados) {
      if (!Array.isArray(dados.ids) || !dados.ids.length || dados.ids.length > 200) throw erro(400, "Mande de 1 a 200 leads.");
      const ids = [...new Set(dados.ids.map(idDoLead))];
      // Tudo ou nada: um lead de outro agente (404) desfaz os que já tinham sido devolvidos. Em ordem de id, para duas abas não se travarem.
      let devolvidos = 0, ignorados = 0;
      await banco.transacao(async (q) => {
        const tx = { consultar: q };
        devolvidos = 0; ignorados = 0;
        for (const id of ids.sort((x, y) => x - y)) {
          let fez = false;
          await mudarLead(tx, id, async (l) => {
            doAgente(l, agente);
            if (l.etapa === "perdido") return;
            devolver(l, (await mensagensDoLead(tx, id, { ultimas: null })).map(paraLeitura)); encerrarEspera(l);
            fez = true;
          });
          if (fez) devolvidos++; else ignorados++;
        }
      });
      return { devolvidos, ignorados };
    },
    async buscar(agente, dados) {
      if (typeof dados.nicho !== "string" || !dados.nicho) throw erro(400, "Escolha o nicho da busca.");
      const nome = typeof dados.cidade === "string" ? dados.cidade.trim() : null;
      const cidade = nome === null ? dados.cidade : nome || undefined;
      try {
        const { id, avisos } = await buscas.iniciar({ agente, nicho: dados.nicho, cidade });
        return { busca: id, avisos };
      } catch (e) {
        // A frase da Busca pede lat e lon (é para quem manda a cidade pronta); aqui quem lê é o dono, na tela.
        if (nome && e.status === 400) throw erro(400, `A cidade "${nome.slice(0, 60)}" não está mais entre as cadastradas. Escolha outra da lista.`);
        throw e;
      }
    },
    // Sem `slug`, é um nicho novo e vem inteiro. Com `slug`, só o que mudou: o resto, e o estado, ficam como estão no banco.
    async nicho(agente, { nicho, estado }) {
      if (nicho === null || typeof nicho !== "object" || Array.isArray(nicho)) throw erro(400, "O nicho deve ser um objeto.");
      return noAgente(agente, (tx) => gravarNicho(tx, agente, nicho, estado));
    },
    // Prévia do nicho: sem prévia (o lembrete leva o link) ou o print do site. Trocar de molde é pedir no chat.
    async previa(agente, { nicho, previa }) {
      if (typeof nicho !== "string" || !nicho) throw erro(400, "Escolha o nicho.");
      if (!["nada", "print"].includes(previa)) throw erro(400, "A prévia deve ser nada ou print.");
      return noAgente(agente, (tx) => gravarNicho(tx, agente, { slug: nicho, previa }));
    },
    // Cada seção manda só as listas dela; as outras ficam como estão.
    async listas(agente, { listas }) {
      validarListas(listas);
      return noAgente(agente, async (tx) => ({ listas: await salvarListas(tx, agente, { ...await lerListas(tx, agente), ...listas }) }));
    },
    // Sempre uma versão nova: `voltarPara` grava de novo o texto da versão antiga.
    async texto(agente, dados) {
      const texto = "voltarPara" in dados ? (await textoDoAgente(agente, dados.chave, versaoDoTexto(dados.voltarPara))).texto : dados.texto;
      const versao = await novaVersao(banco, { agente, chave: dados.chave, texto, autor: "dono" });
      return { texto: await textoDoAgente(agente, dados.chave, versao) };
    },
  };

  const tools = criarTools({ banco, buscas, raiz, agora, avisar, acordar });
  // O token manda: o agente e o perfil saem da linha da execução, nunca do corpo. Qualquer recusa é o mesmo 403, sem detalhe.
  async function tool(id, token, dados) {
    const execucao = await conferirToken(banco, id, token);
    const agentes = execucao ? lerAgentes(raiz) : {};
    if (!execucao || !Object.hasOwn(agentes, execucao.agente) || tipoDoAgente(agentes[execucao.agente]) !== "prospeccao") throw erro(403, "Não permitido.");
    if (dados === null || typeof dados !== "object" || typeof dados.nome !== "string") throw erro(400, "Diga qual tool chamar.");
    const contexto = { agente: execucao.agente, perfil: PERFIL_DO_TIPO[execucao.tipo], dono: execucao.pessoa, execucao: execucao.id };
    return { resultado: await tools.executar(contexto, dados.nome, dados.args ?? {}) };
  }

  // As pendências abertas do dono, com o nome do agente e o que ele precisa ver (o nicho do rascunho, o texto atual e o novo). O sino
  // decide `envio`; `texto` e `nicho` são decididos no chat do agente (`conversa` = a da rodada que propôs) e o sino só mostra `aviso`.
  async function pendenciasAbertas() {
    const agentes = lerAgentes(raiz), saida = [];
    for (const p of await listarPendencias(banco)) {
      if (!Object.hasOwn(agentes, p.agente) || tipoDoAgente(agentes[p.agente]) !== "prospeccao") continue;
      const item = { id: p.id, agente: p.agente, nomeDoAgente: agentes[p.agente].nome, tipo: p.tipo, criada: p.criada, rodada: p.rodada, conversa: p.conversa };
      // Uma linha ruim não derruba a lista; o log leva só o id da pendência, nunca dado de lead.
      try {
      if (p.tipo === "nicho") {
        const n = await lerNicho(banco, p.agente, p.dados.slug);
        item.nicho = n ? paraConfig(n) : null;
        if (typeof p.dados.persona === "string" && p.dados.persona) item.persona = p.dados.persona;
      } else if (p.tipo === "texto") {
        item.texto = { chave: p.dados.chave, atual: (await lerTexto(banco, p.agente, p.dados.chave))?.texto ?? null, nova: p.dados.texto };
      } else if (p.tipo === "molde") {
        const creditos = Array.isArray(p.dados.creditos) ? p.dados.creditos.slice(0, 40).map((c) => ({ fonte: String(c?.fonte ?? "").slice(0, 20), autor: String(c?.autor ?? "").slice(0, 120) })) : [];
        item.molde = { nome: String(p.dados.nome ?? "").slice(0, 40), base: String(p.dados.base ?? "").slice(0, 40), atualizar: p.dados.atualizar === true, resumo: String(p.dados.resumo ?? "").slice(0, 200), creditos };
      }
      if (p.tipo === "nicho" || p.tipo === "texto" || p.tipo === "molde") {
        item.aviso = avisoDaProposta(p.tipo, { nomeDoAgente: item.nomeDoAgente, chave: p.dados.chave, nome: item.nicho?.nome ?? p.dados.nome });
        item.link = linkDaProposta(p.agente);
      }
      if (p.tipo === "envio") {
        // O texto do ensaio é o nosso (modelo renderizado), não de lead; o nome já passou por `nomeSeguro` ao nascer.
        item.envio = { tipo: String(p.dados.tipo ?? "").slice(0, 20), texto: String(p.dados.texto ?? "").slice(0, 2000), comImagem: Boolean(p.dados.imagem), lead: Number(p.dados.lead) || null, nomeExibicao: String(p.dados.nomeExibicao ?? "").slice(0, 80) || null };
      }
      } catch (e) { console.error(`Painel: pulei a pendência ${p.id} da prospecção: ${e?.name ?? "erro"}`); continue; }
      saida.push(item);
    }
    return saida;
  }
  async function decidir(dados, dono) {
    const id = Number(dados?.id);
    if (!Number.isSafeInteger(id) || id < 1) throw erro(400, "Pendência inválida.");
    const { rows: [antes] } = await banco.consultar("select agente, tipo from prospeccao_pendencias where id = $1", [id]);
    const instalar = ({ agente, dados: d }) => instalarMolde({ raiz, pastaAgente: pastaAgente(agente), dados: d });
    const feito = await decidirPendencia(banco, { id, decisao: dados.decisao, por: dono, liberado, instalarMolde: instalar });
    // Aprovado sai agora; recusado de resposta volta ao despertador e a rodada seguinte tenta de novo.
    if (antes?.tipo === "envio") await acordar(antes.agente);
    if (feito.molde) {
      // O molde já está no workspace: o commit (como o dono, só a pasta dele) é a trilha; falhou, o timer commita depois.
      const { rows: [p] } = await banco.consultar("select dados from prospeccao_pendencias where id = $1", [id]);
      const commit = await commitarMolde({ raiz, caminho: feito.molde.caminho, nome: p.dados.nome, atualizou: feito.molde.atualizou, sincronizar, pausaMs: pausaSync });
      apagarRascunhoDoMolde(pastaAgente(antes.agente), p.dados.pasta);
      return { estado: feito.estado, molde: { nome: p.dados.nome, commit } };
    }
    return feito;
  }

  // Os avisos abertos do sino: a frase fixa do tipo com o nome limpo do lead, e o link do lead. Nada de telefone nem de mensagem.
  async function avisosAbertos() {
    const agentes = lerAgentes(raiz), saida = [], listas = new Map();
    for (const a of await listarAvisos(banco)) {
      if (!Object.hasOwn(agentes, a.agente) || tipoDoAgente(agentes[a.agente]) !== "prospeccao") continue;
      if (!listas.has(a.agente)) listas.set(a.agente, await lerListas(banco, a.agente));
      const lead = a.lead === null ? null : await lerLead(banco, a.lead);
      const link = `/prospeccao?agente=${encodeURIComponent(a.agente)}${lead ? `&lead=${lead.id}` : ""}`;
      saida.push({ id: a.id, agente: a.agente, nomeDoAgente: agentes[a.agente].nome, lead: lead?.id ?? null, tipo: a.tipo, texto: textoDoAviso(a.tipo, { nomeExibicao: lead ? nomeSeguro(lead, listas.get(a.agente)) : null }), link, criado: a.criado, atualizado: a.atualizado });
    }
    return saida;
  }
  async function visto(dados, dono) {
    const id = Number(dados?.id);
    if (!Number.isSafeInteger(id) || id < 1) throw erro(400, "Aviso inválido.");
    await marcarVisto(banco, id, dono);
    return { ok: true };
  }

  // `undefined` = rota que não existe; agente que não é de prospecção não tem rota nenhuma.
  const chamar = async (tabela, caminho, dados) => {
    const { agente, acao } = partes(caminho);
    if (!Object.hasOwn(tabela, acao ?? "")) return undefined;
    const agentes = lerAgentes(raiz);
    if (!Object.hasOwn(agentes, agente) || tipoDoAgente(agentes[agente]) !== "prospeccao") throw erro(404, "Esse agente não existe mais ou não é de prospecção.");
    return tabela[acao](agente, dados);
  };
  return {
    ler: async (caminho, consulta) => {
      if (caminho === ROTA_PENDENCIAS) return { pendencias: await pendenciasAbertas() };
      if (caminho === ROTA_AVISOS) return { avisos: await avisosAbertos() };
      return chamar(leituras, caminho, consulta);
    },
    escrever: (caminho, dados, { dono } = {}) => {
      if (caminho === ROTA_DECIDIR) return decidir(dados, dono);
      if (caminho === ROTA_VISTO) return visto(dados, dono);
      return chamar(escritas, caminho, dados);
    },
    tool,
  };
}
