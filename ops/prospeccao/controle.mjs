// O controle do envio de cada agente: ligado ou não, trava, pausa, despertador e rodízio de variações.
// `mudarControle` lê com `for update` numa transação e grava o que a função devolver.
import { erro } from "../comum/util.mjs";

const iso = (d) => (d == null ? null : new Date(d).toISOString());

const lido = (r) => ({
  envioLigado: r.envio_ligado, envioLigadoEm: iso(r.envio_ligado_em), travaAte: iso(r.trava_ate),
  pausado: r.pausado, despertador: r.despertador, rodizio: r.rodizio,
});

/** `travar` (dentro de uma transação) lê com `for update`: uma mudança simultânea espera esta transação acabar. */
export async function lerControle(banco, agente, { travar = false } = {}) {
  await banco.consultar("insert into prospeccao_controle (agente) values ($1) on conflict do nothing", [agente]);
  const { rows } = await banco.consultar(`select * from prospeccao_controle where agente = $1${travar ? " for update" : ""}`, [agente]);
  return lido(rows[0]);
}

/** `fn(controle, tx)` (`tx.consultar` roda na mesma transação) devolve o controle novo (ou muda o recebido). Grava tudo numa transação. */
export async function mudarControle(banco, agente, fn) {
  if (typeof fn !== "function") throw erro(400, "Falta a função que muda o controle.");
  const trabalho = async (tx) => {
    await tx.consultar("insert into prospeccao_controle (agente) values ($1) on conflict do nothing", [agente]);
    const { rows } = await tx.consultar("select * from prospeccao_controle where agente = $1 for update", [agente]);
    const atual = lido(rows[0]);
    const novo = (await fn({ ...atual }, tx)) ?? atual;
    await tx.consultar(
      `update prospeccao_controle set envio_ligado = $2, envio_ligado_em = $3, trava_ate = $4, pausado = $5,
         despertador = $6, rodizio = $7, atualizado = now() where agente = $1`,
      [agente, novo.envioLigado === true, novo.envioLigadoEm ?? null, novo.travaAte ?? null, novo.pausado === true,
        JSON.stringify(novo.despertador ?? {}), JSON.stringify(novo.rodizio ?? {})],
    );
    return { envioLigado: novo.envioLigado === true, envioLigadoEm: iso(novo.envioLigadoEm), travaAte: iso(novo.travaAte),
      pausado: novo.pausado === true, despertador: novo.despertador ?? {}, rodizio: novo.rodizio ?? {} };
  };
  return banco.transacao ? banco.transacao((q) => trabalho({ consultar: q })) : trabalho(banco);
}
