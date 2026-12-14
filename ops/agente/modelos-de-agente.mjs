// Modelos prontos de agente para o "Novo agente": cada arquivo de modelos-de-agente/ preenche o formulário e, se tiver
// `rotina`, propõe uma rotina ao criar. `contas` aqui são TIPOS de conta (gmail, googlecalendar), não ids: o formulário
// marca as contas da pessoa que são desse tipo.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validarAgente } from "./agentes.mjs";

const PASTA = join(import.meta.dirname, "modelos-de-agente");
const TIPO = /^[a-z0-9_-]{1,40}$/;

function lerUm(arquivo, pasta) {
  const bruto = JSON.parse(readFileSync(join(pasta, arquivo), "utf8"));
  const { id, rotina, ...dados } = bruto;
  if (typeof id !== "string" || !TIPO.test(id) || `${id}.json` !== arquivo) throw new Error("id do modelo deve ser o nome do arquivo");
  const v = validarAgente(dados);
  if (rotina !== undefined && (!rotina || typeof rotina.quando !== "string" || typeof rotina.pedido !== "string" || !rotina.quando.trim() || !rotina.pedido.trim()))
    throw new Error("rotina do modelo precisa de quando e pedido");
  return { id, nome: v.nome, faz: v.faz, personagem: v.personagem, instrucoes: v.instrucoes, contas: v.contas, aprende: v.aprende === true, ...(rotina && { rotina: { quando: rotina.quando.trim(), pedido: rotina.pedido.trim() } }) };
}

export function lerModelos(pasta = PASTA) {
  let arquivos = [];
  try { arquivos = readdirSync(pasta).filter((n) => n.endsWith(".json")).sort(); } catch { return []; }
  const modelos = [];
  for (const a of arquivos) {
    try { modelos.push(lerUm(a, pasta)); } catch (e) { console.warn(`modelo de agente ${a} ignorado: ${e.message}`); }
  }
  return modelos;
}

export const modeloPorId = (id, pasta = PASTA) => lerModelos(pasta).find((m) => m.id === id) ?? null;
