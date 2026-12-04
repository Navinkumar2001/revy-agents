// Coleta de fatos das fontes ligadas (email; drive quando tiver leitor). Cada item passa por um modelo sem tools
// (extrator.mjs) e cada fato sai direto ou vai para a fila do dono, conforme o nível da fonte
// (config/fontes-nivel.json) e o tipo do fato. O texto da fonte é dado, nunca instrução.
// Estado em <git-dir>/brain-coleta-fontes.json: { [id]: { desde, paginaToken, vistos, tentativas } }.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { gravarAtomico, lerJson } from "../comum/util.mjs";
import { FONTES, lerChaves } from "../conexoes/fontes-coleta.mjs";
import { MAX_PENDENTES, nivelDaFonte, pendentes, precisaSim, propor } from "./brain.mjs";
import { extrair, MAX_TEXTO_ITEM, umaLinha } from "./extrator.mjs";
import { DO_CLIENTE, TIPOS, UNICOS, lerFato } from "./fatos.mjs";
import { acharSegredos } from "./git-sync.mjs";
import { fatosDoArquivo, gravarFato } from "./memoria.mjs";
import { criarProjeto, lerProjeto, listarProjetos } from "./projetos.mjs";

export const PROJETO_DONOS = "assuntos-dos-donos";
export const MAX_ITENS = 50;
const JANELA_DIAS = 30;
const SOBREPOSICAO_DIAS = 2;
const NOME_DA_FONTE = { email: "Gmail", drive: "Drive" };
const FILA_CHEIA = /^pendentes demais esperando o dono/;
// Recusa de um candidato só (a validação de `propor`): conta em `recusados` e o item segue. Erro de banco ou de rede não casa.
const RECUSA_DO_CANDIDATO = /^(parece conter segredo|fora do alcance|texto (vazio|longo demais)|a proposta:|a fonte:|fonte sem colchetes|link:|substitui|tipo inválido|ate no formato)/;
const TENTATIVAS_EXTRATOR = 3; // a primeira mais 2 repetições
const MAX_LEITURAS = 100; // por fonte e por rodada: um ciclo de tokens não prende a coleta
const CONTROLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

const maisDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const arquivoDeEstado = (raiz) => join(pastaDeEstado(raiz), "brain-coleta-fontes.json");
const vivo = (f) => !f.substituido && !f.resolvido;
const objetoPuro = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

// Texto que vai dentro dos colchetes da linha do fato: sem aspas duplas, colchete nem o separador " · ".
const limparTag = (t, max) => umaLinha(String(t ?? "")).replaceAll('"', "'").replace(/[[\]]/g, "").replaceAll(" · ", " ").replace(/\s+/g, " ").slice(0, max).trim();

// Quem mandou, como o Gmail entrega ("Nome" <email>): "Nome (email)", só o email quando não há nome.
export function remetente(de) {
  const m = /^\s*(.*?)\s*<([^<>\s]+)>\s*$/.exec(String(de ?? ""));
  const nome = limparTag((m ? m[1] : "").replace(/^'+|'+$/g, "").replace(/^"+|"+$/g, ""), 80);
  const email = limparTag(m ? m[2] : de, 120);
  return nome && email ? `${nome} (${email})` : nome || email;
}

function rotulo(id, titulo, de) {
  const limpo = limparTag(titulo, 120);
  const quem = remetente(de);
  return `${NOME_DA_FONTE[id] ?? FONTES[id]?.nome ?? id} "${limpo || "sem assunto"}"${quem ? ` de ${quem}` : ""}`;
}

const linkValido = (url) => (typeof url === "string" && url.length <= 500 && !/[\p{Cc}\p{Cf}]/u.test(url) && /^https:\/\/[^\s[\]]+$/.test(url) ? url : undefined);

function projetosParaOModelo(raiz) {
  return listarProjetos(raiz).filter((p) => p.slug !== PROJETO_DONOS).map((p) => ({
    slug: p.slug,
    nome: p.nome,
    cliente: p.cliente ?? null,
    fatos: fatosDoArquivo(raiz, `Projects/${p.slug}/MEMORY.md`).filter((f) => vivo(f) && TIPOS.includes(f.tipo)).map((f) => ({ indice: f.indice, tipo: f.tipo, texto: f.texto, ate: f.ate })),
  }));
}

function garantirDonos(raiz, hoje, mexidos) {
  if (lerProjeto(raiz, PROJETO_DONOS)) return;
  // Arquivado: criar de novo geraria assuntos-dos-donos-2, -3... a cada rodada. Bloqueia e vira alerta.
  if (existsSync(join(raiz, "Archives", "projetos", PROJETO_DONOS))) throw new Error(`o projeto ${PROJETO_DONOS} está arquivado: desarquive para a coleta voltar a propor fatos dos donos`);
  const r = criarProjeto(raiz, {
    nome: "Assuntos dos donos", descricao: "Fatos da coleta que não são de nenhum projeto. Só os donos veem.", icone: "", cor: "#6b7280",
    colaboradores: [],
  }, new Date(`${hoje}T12:00:00Z`));
  if (r.slug !== PROJETO_DONOS) throw new Error(`o projeto dos donos nasceu com outro identificador: ${r.slug}`);
  r.mexidos.forEach((m) => mexidos.add(m));
}

function destinoDe(raiz, c) {
  if (c.projeto === null) return `Projects/${PROJETO_DONOS}/MEMORY.md`;
  const cliente = DO_CLIENTE.includes(c.tipo) ? lerProjeto(raiz, c.projeto)?.cliente : null;
  return cliente ? `Spaces/${cliente}/MEMORY.md` : `Projects/${c.projeto}/MEMORY.md`;
}

// Devolve "gravado", "proposto", "recusado" ou "pulado". A fila cheia lança e quem chama para a rodada.
async function aplicar({ raiz, hoje, agora, resultado }, c, item, id, nivel) {
  const caminho = destinoDe(raiz, c);
  const vivos = fatosDoArquivo(raiz, caminho).filter(vivo);
  if (vivos.some((f) => f.texto === c.texto)) return "pulado";
  if ((await pendentes(raiz)).some((p) => p.caminho === caminho && lerFato(p.linha)?.texto === c.texto)) return "pulado";

  let contradito = null;
  if (c.contradiz != null && c.projeto !== null) {
    const f = fatosDoArquivo(raiz, `Projects/${c.projeto}/MEMORY.md`).find((x) => x.indice === c.contradiz);
    if (f && vivo(f) && f.tipo === c.tipo) contradito = f;
  }
  if (!contradito && UNICOS.includes(c.tipo)) contradito = vivos.find((f) => f.tipo === c.tipo && f.texto !== c.texto) ?? null;

  // Só o email tem remetente; o Drive sai com o título.
  const fonte = rotulo(id, item.titulo, id === "email" ? item.de : null);
  const link = linkValido(item.url);
  const conferido = nivel !== "interna";
  const dosDonos = c.projeto === null;
  const fila = dosDonos || contradito || precisaSim(c.tipo, nivel);
  const base = { tipo: c.tipo, ate: c.ate ?? undefined, texto: c.texto, fonte, ...(link ? { link } : {}), conferido };

  if (fila) {
    if (dosDonos) garantirDonos(raiz, hoje, resultado.mexidosSet);
    try {
      await propor(raiz, { pessoa: "coleta", caminho, ...base, ...(contradito ? { substitui: contradito.cru } : {}), alcanceTotal: true, agora });
    } catch (e) {
      if (RECUSA_DO_CANDIDATO.test(e?.message ?? "")) return "recusado";
      throw e;
    }
    resultado.propostos++;
    if (dosDonos) resultado.dosDonos++;
    return "proposto";
  }
  if ([c.texto, fonte, link ?? ""].some((t) => CONTROLE.test(t) || acharSegredos(t).length)) return "recusado";
  gravarFato(raiz, caminho, { ...base, ate: c.ate ?? null, link: link ?? null, autor: "coleta" }, { hoje });
  resultado.gravados++;
  resultado.mexidosSet.add(caminho);
  return "gravado";
}

export async function coletarFontes({ raiz, hoje, adaptadores, chamarModelo, agora = Date.now() }) {
  const resultado = { gravados: 0, propostos: 0, dosDonos: 0, recusados: 0, restam: false, filaCheia: false, mexidosSet: new Set() };
  const chaves = lerChaves(raiz);
  const estado = lerJson(arquivoDeEstado(raiz), {}) ?? {};
  const salvar = () => gravarAtomico(arquivoDeEstado(raiz), JSON.stringify(estado, null, 2) + "\n");
  let feitos = 0;
  let parou = false;

  for (const id of Object.keys(FONTES)) {
    const adaptador = adaptadores?.[id];
    if (!chaves[id]?.ligada || !adaptador || parou) continue;
    if (feitos >= MAX_ITENS) { resultado.restam = true; break; }
    // Fila sem vaga: nem lê a fonte nem chama o modelo; o dia não é marcado e a próxima rodada lenta tenta de novo.
    if ((await pendentes(raiz)).filter((x) => x.pessoa === "coleta").length >= MAX_PENDENTES) { resultado.filaCheia = true; break; }
    const nivel = nivelDaFonte(raiz, id);
    const st = estado[id] = { desde: maisDias(chaves[id].ligadaEm ?? hoje, -JANELA_DIAS), paginaToken: null, vistos: [], tentativas: {}, ...estado[id] };
    st.tentativas = objetoPuro(st.tentativas);
    st.vistos = Array.isArray(st.vistos) ? st.vistos.filter((v) => typeof v === "string") : [];
    // Nunca lê além de 30 dias atrás (fonte religada meses depois, ligadaEm antigo): o token da página antiga some.
    let passouDoLimite = false;
    if (st.desde < maisDias(hoje, -JANELA_DIAS)) { st.desde = maisDias(hoje, -JANELA_DIAS); st.paginaToken = null; passouDoLimite = true; }
    const doZero = st.paginaToken == null;
    const vistosAgora = new Set();
    let recomecou = false;
    let leituras = 0;

    for (;;) {
      if (leituras >= MAX_LEITURAS) { resultado.restam = true; salvar(); break; } // só esta fonte para; a posição fica
      leituras++;
      let pagina;
      try {
        pagina = await adaptador.ler({ desde: st.desde, paginaToken: st.paginaToken ?? null, max: MAX_ITENS });
      } catch (e) {
        if (st.paginaToken == null || recomecou) throw e;
        // Token recusado: recomeça do topo uma vez por rodada; a segunda falha propaga.
        recomecou = true;
        st.paginaToken = null;
        salvar();
        continue;
      }
      const { itens, proximo, incompleta } = pagina;
      for (const item of itens ?? []) {
        if (!item?.id) continue;
        vistosAgora.add(item.id);
        if (st.vistos.includes(item.id)) continue;
        if (feitos >= MAX_ITENS) { resultado.restam = true; parou = true; break; }
        const corpo = { ...item, texto: String(item.texto ?? "").slice(0, MAX_TEXTO_ITEM) };
        const candidatos = await extrair({ item: corpo, projetos: projetosParaOModelo(raiz), chamarModelo });
        feitos++;
        if (candidatos === null) {
          // Resposta ilegível: não entra em vistos até esgotar as tentativas, para não perder os fatos do email.
          const n = (st.tentativas[item.id] ?? 0) + 1;
          if (n < TENTATIVAS_EXTRATOR) { st.tentativas[item.id] = n; salvar(); continue; }
          delete st.tentativas[item.id];
          resultado.recusados++;
          st.vistos.push(item.id);
          salvar();
          continue;
        }
        delete st.tentativas[item.id];
        try {
          for (const c of candidatos) {
            if ((await aplicar({ raiz, hoje, agora, resultado }, c, corpo, id, nivel)) === "recusado") resultado.recusados++;
          }
        } catch (e) {
          if (FILA_CHEIA.test(e?.message ?? "")) { parou = true; resultado.filaCheia = true; salvar(); break; }
          salvar();
          throw e;
        }
        st.vistos.push(item.id);
        salvar();
      }
      if (parou) break;
      st.paginaToken = proximo || null;
      if (incompleta) { salvar(); break; } // resposta só de prévia: mantém a posição, não avança o "desde" nem poda os vistos
      if (!proximo) {
        if (doZero) {
          // O limite de 30 dias andou: tentativa de email que a fonte não devolve mais não volta, sai do mapa.
          if (passouDoLimite) for (const v of Object.keys(st.tentativas)) if (!vistosAgora.has(v)) delete st.tentativas[v];
          // Passada completa desde o começo: esquece os ids que saíram da janela e avança o "desde".
          // Com tentativa aberta o "desde" fica, senão o email ilegível sai da leitura sem ser contado.
          if (!Object.keys(st.tentativas).length) {
            st.vistos = st.vistos.filter((v) => vistosAgora.has(v));
            const novo = maisDias(hoje, -SOBREPOSICAO_DIAS);
            if (novo > st.desde) st.desde = novo;
          }
        }
        salvar();
        break;
      }
      salvar();
      if (feitos >= MAX_ITENS) { resultado.restam = true; parou = true; break; }
    }
  }
  salvar();
  const { mexidosSet, ...saida } = resultado;
  return { ...saida, mexidos: [...mexidosSet] };
}
