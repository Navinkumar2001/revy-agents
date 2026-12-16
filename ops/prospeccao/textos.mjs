// Textos longos versionados. Só o painel (ou uma pendência aprovada) grava; desfazer é voltar uma versão.
import { erro } from "../comum/util.mjs";

export const CHAVES_DE_TEXTO = Object.freeze(["roteiro", "negociacao", "rotina", "pos-venda", "abertura", "lembrete", "follow-up"]);
const MAX = 20000;

export function validarTexto({ chave, texto }) {
  if (!CHAVES_DE_TEXTO.includes(chave)) throw erro(400, `A chave do texto deve ser uma de: ${CHAVES_DE_TEXTO.join(", ")}.`);
  if (typeof texto !== "string" || texto.trim() === "" || texto.length > MAX) throw erro(400, `O texto deve ter de 1 a ${MAX} caracteres.`);
}

const lido = (l) => !l ? null : { chave: l.chave, versao: l.versao, texto: l.texto, autor: l.autor, criado: l.criado.toISOString() };

export async function lerTexto(banco, agente, chave, versao) {
  const { rows } = await banco.consultar(
    `select * from prospeccao_textos where agente = $1 and chave = $2 and ($3::int is null or versao = $3)
     order by versao desc limit 1`,
    [agente, chave, versao ?? null],
  );
  return lido(rows[0]);
}

// A última versão de cada chave, sem o texto.
export async function listarTextos(banco, agente) {
  const { rows } = await banco.consultar(
    `select distinct on (chave) chave, versao, autor, criado from prospeccao_textos where agente = $1 order by chave, versao desc`,
    [agente],
  );
  return rows.map((l) => ({ chave: l.chave, versao: l.versao, autor: l.autor, criado: l.criado.toISOString() }));
}

// Versão = máxima + 1. Duas gravações juntas disputam o índice único; a perdedora tenta de novo.
export async function novaVersao(banco, { agente, chave, texto, autor }) {
  validarTexto({ chave, texto });
  if (typeof autor !== "string" || autor === "") throw erro(400, "O texto precisa de um autor.");
  for (let i = 0; ; i++) {
    try {
      const { rows } = await banco.consultar(
        `insert into prospeccao_textos (agente, chave, versao, texto, autor)
         select $1, $2, coalesce(max(versao), 0) + 1, $3, $4 from prospeccao_textos where agente = $1 and chave = $2
         returning versao`,
        [agente, chave, texto, autor],
      );
      return rows[0].versao;
    } catch (e) {
      if (e.code !== "23505" || i >= 5) throw e;
    }
  }
}
