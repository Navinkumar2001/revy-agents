// O que espera o dono no sino. Aprovar nicho ativa o rascunho; aprovar texto grava a versão nova; os outros tipos só mudam de estado.
import { erro } from "../comum/util.mjs";
import { avisar } from "./avisos.mjs";
import { lerControle } from "./controle.mjs";
import { chegouNoBanco } from "./despertador.mjs";
import { ENVIO_LIBERADO } from "./envio.mjs";
import { esperarDono } from "./etapas.mjs";
import { mudarLead } from "./leads.mjs";
import { apagarRascunho } from "./nichos.mjs";
import { novaVersao, validarTexto } from "./textos.mjs";

const TIPOS = ["nicho", "texto", "envio", "pix", "call"];
const ESTADOS = ["aberta", "aprovada", "recusada"];

const lida = (l) => ({
  id: Number(l.id), agente: l.agente, tipo: l.tipo, estado: l.estado, dados: l.dados, rodada: l.rodada === null ? null : Number(l.rodada),
  criada: l.criada.toISOString(), decidida: l.decidida?.toISOString() ?? null, decididaPor: l.decidida_por,
});

// Sem `transacao`, o banco já é uma transação aberta (`{ consultar: q }`): roda nela.
const emTransacao = (banco, fazer) => (banco.transacao ? banco.transacao((q) => fazer({ consultar: q })) : fazer(banco));

export async function criarPendencia(banco, { agente, tipo, dados, rodada = null }) {
  if (!TIPOS.includes(tipo)) throw erro(400, "O tipo da pendência é inválido.");
  if (dados === null || typeof dados !== "object" || Array.isArray(dados)) throw erro(400, "Os dados da pendência devem ser um objeto.");
  if (tipo === "nicho" && typeof dados.slug !== "string") throw erro(400, "A pendência de nicho precisa do slug.");
  if (tipo === "texto") validarTexto(dados);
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
  const { rows } = await banco.consultar("select * from prospeccao_pendencias where estado = $1 order by id", [estado]);
  return rows.map(lida);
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

/** `liberado` só existe para os testes: em produção vale a constante do código. */
export async function decidirPendencia(banco, { id, decisao, por, liberado = ENVIO_LIBERADO }) {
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
    } else if (tipo === "texto" && decisao === "aprovar") {
      const { rows: [t] } = await tx.consultar("select coalesce(max(versao), 0) as v from prospeccao_textos where agente = $1 and chave = $2", [agente, dados.chave]);
      if (t.v !== (dados.base ?? 0)) throw erro(409, "O texto mudou depois do pedido; confira de novo.");
      await novaVersao(tx, { agente, chave: dados.chave, texto: dados.texto, autor: `pendencia:${id}` });
    }
    return { estado };
  });
}
