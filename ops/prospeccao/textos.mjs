// Textos longos versionados. Só o painel (ou uma pendência aprovada) grava; desfazer é voltar uma versão.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { erro } from "../comum/util.mjs";

export const CHAVES_DE_TEXTO = Object.freeze(["roteiro", "negociacao", "rotina", "pos-venda", "abertura", "lembrete", "follow-up", "follow-up-print", "apresentacao", "argumentos", "passagem"]);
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

/**
 * Uma pendência de texto por arquivo `<chave>.md` da pasta cuja versão atual é diferente (ou que ainda não tem versão).
 * Devolve só as chaves propostas: nunca o texto.
 */
export async function proporTextos(banco, { agente, pasta }) {
  const { criarPendencia } = await import("./pendencias.mjs");
  const propostas = [];
  for (const chave of CHAVES_DE_TEXTO) {
    const arquivo = join(pasta, `${chave}.md`);
    if (!existsSync(arquivo)) continue;
    const texto = readFileSync(arquivo, "utf8");
    const atual = await lerTexto(banco, agente, chave);
    if (atual?.texto === texto) continue;
    await criarPendencia(banco, { agente, tipo: "texto", dados: { chave, texto } });
    propostas.push(chave);
  }
  return propostas;
}

const USO = "Uso: node ops/prospeccao/textos.mjs --agente <id> --propor <pasta>";

async function principal(argv) {
  let o;
  try {
    const texto = { type: "string" };
    o = parseArgs({ args: argv, options: { agente: texto, propor: texto } }).values;
  } catch { o = {}; }
  const { idValido, lerAgentes, tipoDoAgente } = await import("../agente/agentes.mjs");
  if (!idValido(o.agente) || !o.propor) { console.error(USO); return 2; }
  const { raizDoWorkspace } = await import("../comum/raizes.mjs");
  let banco;
  try {
    if (tipoDoAgente(lerAgentes(raizDoWorkspace())[o.agente]) !== "prospeccao") throw erro(404, `${o.agente} não é um agente de prospecção neste workspace.`);
    const { bancoPreguicoso } = await import("../comum/banco.mjs");
    const { raizDoMotor } = await import("../comum/raizes.mjs");
    banco = await bancoPreguicoso({ raiz: raizDoWorkspace(), motor: raizDoMotor() })();
    const chaves = await proporTextos(banco, { agente: o.agente, pasta: resolve(o.propor) });
    console.log(chaves.length ? `Propostos: ${chaves.join(", ")}` : "Nada diferente da versão atual.");
    return 0;
  } catch (e) {
    console.error(e.status ? e.message : "Não consegui propor os textos.");
    return 1;
  } finally { await banco?.fechar(); }
}

// Sem await no topo: `pendencias.mjs` importa este arquivo, e um await aqui travaria o import circular (saída 13).
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) principal(process.argv.slice(2)).then((c) => { process.exitCode = c; });
