// O que espera o dono: `envio` no sino; `texto`, `nicho` e `molde` no chat do agente (o sino só avisa). Aprovar nicho ativa o
// rascunho; aprovar texto grava a versão nova; aprovar molde instala o rascunho no workspace (`instalarMolde`, de quem chama);
// os outros tipos só mudam de estado.
import { erro } from "../comum/util.mjs";
import { avisar } from "./avisos.mjs";
import { lerControle } from "./controle.mjs";
import { chegouNoBanco } from "./despertador.mjs";
import { ENVIO_LIBERADO } from "./envio.mjs";
import { esperarDono } from "./etapas.mjs";
import { mudarLead } from "./leads.mjs";
import { apagarRascunho } from "./nichos.mjs";
import { novaVersao, validarTexto } from "./textos.mjs";

const TIPOS = ["nicho", "texto", "envio", "pix", "call", "molde"];
/** As propostas que o dono decide no cartão do chat; a chave diz o alvo (a proposta nova do mesmo alvo troca a aberta). */
export const PROPOSTAS = Object.freeze({ texto: "chave", nicho: "slug", molde: "nome" });
const ESTADOS = ["aberta", "aprovada", "recusada"];

const lida = (l) => ({
  id: Number(l.id), agente: l.agente, tipo: l.tipo, estado: l.estado, dados: l.dados, rodada: l.rodada === null ? null : Number(l.rodada),
  criada: l.criada.toISOString(), decidida: l.decidida?.toISOString() ?? null, decididaPor: l.decidida_por,
  conversa: l.conversa ?? null,
});

/**
 * O aviso de uma proposta de texto ou nicho, igual no sino e no Telegram: "Vendas propôs um texto: abertura". O nome do nicho
 * vem do modelo: vai cortado e só como texto (textContent no painel, `cru` no Telegram).
 */
export function avisoDaProposta(tipo, { nomeDoAgente, chave, nome }) {
  if (tipo === "texto") return `${nomeDoAgente} propôs um texto: ${String(chave ?? "").slice(0, 40)}`;
  if (tipo === "nicho") return `${nomeDoAgente} propôs um nicho: ${String(nome ?? "").slice(0, 80)}`;
  if (tipo === "molde") return `${nomeDoAgente} propôs um molde de prévia: ${String(nome ?? "").slice(0, 40)}`;
  throw erro(400, "Só texto, nicho e molde têm aviso de proposta.");
}
export const linkDaProposta = (agente) => `/conversa?agente=${encodeURIComponent(agente)}`;

/**
 * A proposta nova toma o lugar da antiga do mesmo alvo (o "Ajustar" do chat): as abertas de `tipo` cujo `dados.<chave|slug>`
 * está em `alvos` ficam recusadas pelo sistema. Devolve os dados das recusadas (o nicho apaga o rascunho delas).
 */
export async function substituirAbertas(banco, { agente, tipo, alvos }) {
  if (!Object.hasOwn(PROPOSTAS, tipo)) throw erro(400, "Só texto, nicho e molde são substituídos.");
  if (!alvos.length) return [];
  const { rows } = await banco.consultar(
    `update prospeccao_pendencias set estado = 'recusada', decidida = now(), decidida_por = 'sistema'
     where agente = $1 and tipo = $2 and estado = 'aberta' and dados->>$3 = any($4::text[]) returning dados`,
    [agente, tipo, PROPOSTAS[tipo], alvos],
  );
  return rows.map((r) => r.dados);
}

// Sem `transacao`, o banco já é uma transação aberta (`{ consultar: q }`): roda nela.
const emTransacao = (banco, fazer) => (banco.transacao ? banco.transacao((q) => fazer({ consultar: q })) : fazer(banco));

export async function criarPendencia(banco, { agente, tipo, dados, rodada = null }) {
  if (!TIPOS.includes(tipo)) throw erro(400, "O tipo da pendência é inválido.");
  if (dados === null || typeof dados !== "object" || Array.isArray(dados)) throw erro(400, "Os dados da pendência devem ser um objeto.");
  if (tipo === "nicho" && typeof dados.slug !== "string") throw erro(400, "A pendência de nicho precisa do slug.");
  if (tipo === "texto") validarTexto(dados);
  if (tipo === "molde" && (typeof dados.nome !== "string" || typeof dados.pasta !== "string")) throw erro(400, "A pendência de molde precisa do nome e da pasta do rascunho.");
  // Fixa a versão que o dono viu: nicho = versão do rascunho; texto = versão atual da chave (a base da comparação).
  if (tipo === "nicho" && dados.versao === undefined) {
    const { rows: [n] } = await banco.consultar("select versao from prospeccao_nichos where agente = $1 and slug = $2 and estado = 'rascunho'", [agente, dados.slug]);
    dados = { ...dados, versao: n?.versao ?? null };
  }
  if (tipo === "texto" && dados.base === undefined) {
    const { rows: [t] } = await banco.consultar("select coalesce(max(versao), 0) as v from prospeccao_textos where agente = $1 and chave = $2", [agente, dados.chave]);
    dados = { ...dados, base: t.v };
  }
  const { rows } = await banco.consultar(
    "insert into prospeccao_pendencias (agente, tipo, dados, rodada) values ($1, $2, $3, $4) returning id",
    [agente, tipo, JSON.stringify(dados), rodada],
  );
  return Number(rows[0].id);
}

export async function listarPendencias(banco, { estado = "aberta" } = {}) {
  if (!ESTADOS.includes(estado)) throw erro(400, "O estado da pendência é inválido.");
  // A conversa sai da rodada que criou a pendência: o chat do agente põe o cartão na conversa certa.
  const { rows } = await banco.consultar(
    "select p.*, r.conversa::text as conversa from prospeccao_pendencias p left join prospeccao_rodadas r on r.id = p.rodada where p.estado = $1 order by p.id", [estado]);
  return rows.map(lida);
}

/**
 * O que o dono decidiu no cartão (nicho e texto) desde que a última rodada desta conversa começou: o próximo turno do agente sabe,
 * sem perguntar de novo. A troca feita pelo sistema (proposta nova no lugar da antiga) não conta. Sem rodada anterior, nada.
 * Devolve a nota para o começo do pedido, ou null.
 */
export async function notaDasDecisoes(banco, { agente, conversa }) {
  const { rows } = await banco.consultar(
    `select tipo, estado, dados from prospeccao_pendencias
      where agente = $1 and tipo in ('nicho', 'texto', 'molde') and estado <> 'aberta' and decidida_por <> 'sistema'
        and decidida > (select max(criada) from prospeccao_rodadas where agente = $1 and conversa = $2 and tipo = 'pedido')
      order by id limit 5`, [agente, conversa]);
  if (!rows.length) return null;
  const alvo = (r) => (r.tipo === "texto" ? `o texto ${String(r.dados.chave ?? "").slice(0, 20)}`
    : r.tipo === "molde" ? `o molde ${String(r.dados.nome ?? "").slice(0, 40)}` : `o nicho "${String(r.dados.nome ?? r.dados.slug ?? "").slice(0, 80)}"`);
  const itens = rows.map((r) => `${r.estado === "aprovada" ? "aprovou" : "recusou"} ${alvo(r)}`);
  return `[Painel: desde a sua última resposta, o dono decidiu no cartão: ${itens.join("; ")}.]`;
}

/**
 * O dono recusou a resposta que o agente ia mandar (ensaio). A primeira vez o lead volta ao despertador e a próxima rodada tenta de
 * novo; a segunda recusa do mesmo lead vira dúvida para o dono (coluna "Esperando você") com aviso, em vez de um laço.
 */
async function recusouResposta(tx, { agente, lead }) {
  const { rows: [r] } = await tx.consultar(
    `select count(*)::int as n from prospeccao_pendencias where agente = $1 and tipo = 'envio' and estado = 'recusada' and decidida_por <> 'sistema'
     and dados->>'tipo' = 'resposta' and dados->>'lead' = $2`, [agente, String(lead)]);
  if (r.n <= 1) { await chegouNoBanco(tx, { agente, lead }); return; }
  let achou = true;
  await mudarLead(tx, lead, (l) => { if (l.agente !== agente) { achou = false; return; } if (!l.aguardandoDono) esperarDono(l, "duvida", Date.now()); });
  if (achou) await avisar(tx, { agente, lead, tipo: "esperando", agora: new Date() });
}

/**
 * `liberado` só existe para os testes: em produção vale a constante do código. `instalarMolde({ agente, dados })` põe o molde
 * aprovado no workspace; lança = a decisão desfaz. Sem ela, molde não se aprova (409).
 */
export async function decidirPendencia(banco, { id, decisao, por, liberado = ENVIO_LIBERADO, instalarMolde = null }) {
  if (!["aprovar", "recusar"].includes(decisao)) throw erro(400, "A decisão deve ser aprovar ou recusar.");
  if (typeof por !== "string" || por === "") throw erro(400, "Falta dizer quem decidiu.");
  const estado = decisao === "aprovar" ? "aprovada" : "recusada";
  return emTransacao(banco, async (tx) => {
    // O update condicionado é a trava: só uma decisão passa, e os efeitos abaixo desfazem junto se falharem.
    const { rows } = await tx.consultar(
      `update prospeccao_pendencias set estado = $2, decidida = now(), decidida_por = $3 where id = $1 and estado = 'aberta'
       returning agente, tipo, dados`,
      [id, estado, por],
    );
    if (!rows[0]) {
      const { rows: existe } = await tx.consultar("select 1 from prospeccao_pendencias where id = $1", [id]);
      throw existe[0] ? erro(409, "Essa pendência já foi decidida.") : erro(404, "Pendência não encontrada.");
    }
    const { agente, tipo, dados } = rows[0];
    if (tipo === "nicho") {
      if (decisao === "aprovar") {
        const { rowCount } = await tx.consultar("update prospeccao_nichos set estado = 'ativo', atualizado = now() where agente = $1 and slug = $2 and estado = 'rascunho' and versao = $3", [agente, dados.slug, dados.versao ?? null]);
        if (rowCount === 0) throw erro(409, "O rascunho desse nicho mudou ou não existe mais; confira de novo.");
      } else {
        await apagarRascunho(tx, agente, dados.slug, dados.versao ?? null);
      }
    } else if (tipo === "envio") {
      // O ensaio de um envio. Aprovar só vale com a liberação do código E o interruptor do agente ligados: senão 409 e
      // nada muda (a decisão acima desfaz junto). Ligado, o envio volta à fila já aprovado e o despacho confere as travas de novo.
      const envio = Number.isSafeInteger(Number(dados?.envio)) ? Number(dados.envio) : null;
      if (decisao === "aprovar") {
        if (!liberado || !(await lerControle(tx, agente, { travar: true })).envioLigado) throw erro(409, "Envio desligado.");
        const { rowCount } = await tx.consultar("update prospeccao_envios set estado = 'na-fila', aprovado = true, ate = null, motivo = null where id = $1 and agente = $2 and estado = 'ensaio'", [envio, agente]);
        if (rowCount === 0) throw erro(409, "Esse envio já não está esperando.");
      } else {
        await tx.consultar("update prospeccao_envios set estado = 'recusado', motivo = 'recusado pelo dono' where id = $1 and agente = $2 and estado = 'ensaio'", [envio, agente]);
        if (dados?.tipo === "resposta" && Number.isSafeInteger(Number(dados.lead))) await recusouResposta(tx, { agente, lead: Number(dados.lead) });
      }
    } else if (tipo === "molde" && decisao === "aprovar") {
      if (!instalarMolde) throw erro(409, "Molde só se aprova no cartão do chat.");
      return { estado, molde: await instalarMolde({ agente, dados }) };
    } else if (tipo === "texto" && decisao === "aprovar") {
      const { rows: [t] } = await tx.consultar("select coalesce(max(versao), 0) as v from prospeccao_textos where agente = $1 and chave = $2", [agente, dados.chave]);
      if (t.v !== (dados.base ?? 0)) throw erro(409, "O texto mudou depois do pedido; confira de novo.");
      await novaVersao(tx, { agente, chave: dados.chave, texto: dados.texto, autor: `pendencia:${id}` });
    }
    return { estado };
  });
}
