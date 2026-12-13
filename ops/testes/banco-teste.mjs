// Ajuda dos testes que usam o Postgres de verdade (database brain_teste, BRAIN_DB_URL_TESTE).
// Sem a variável, `semBanco` é o motivo do skip; com ela, cada teste ganha um schema próprio, apagado no fim.
import { abrir, migrar } from "../comum/banco.mjs";

export const URL_TESTE = process.env.BRAIN_DB_URL_TESTE;
// A variável aponta para um database que nunca foi criado (3D000): pula como sem a variável. Postgres parado continua falhando.
const naoCriado = async () => {
  const b = abrir(URL_TESTE);
  try { await b.consultar("select 1"); return false; } catch (e) { return e.cause?.code === "3D000"; } finally { await b.fechar(); }
};
export const semBanco = !URL_TESTE ? "sem BRAIN_DB_URL_TESTE" : (await naoCriado()) ? "o database de BRAIN_DB_URL_TESTE não existe" : false;

export async function bancoDeTeste(t, { migrado = false } = {}) {
  const esquema = `t_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = abrir(URL_TESTE);
  await admin.consultar(`create schema ${esquema}`);
  const banco = Object.assign(abrir(URL_TESTE, { esquema }), { esquema });
  t.after(async () => { await banco.fechar(); await admin.consultar(`drop schema ${esquema} cascade`); await admin.fechar(); });
  if (migrado) await migrar(banco);
  return banco;
}
