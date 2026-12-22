// Modelos prontos de agente para o "Novo agente": cada arquivo de modelos-de-agente/ preenche o formulário e, se tiver
// `rotina`, propõe uma rotina ao criar. `contas` aqui são TIPOS de conta (gmail, googlecalendar), não ids: o formulário
// marca as contas da pessoa que são desse tipo. `algumaDas` (opcional) são tipos em que basta ter um.
// O texto em outro idioma fica em <idioma>/<id>.json: { nome, faz, instrucoes, pedido? }; sem ele, sai o português.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validarAgente } from "./agentes.mjs";
import { validarHorario } from "../aprovacao/crons.mjs";

const PASTA = join(import.meta.dirname, "modelos-de-agente");
const DIAS = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };
// "seg-sex 08:00" (como o modelo escreve) -> cron "0 8 * * 1-5". Aceita "todo-dia", um dia ou uma faixa de dias.
export function cronDoModelo(quando) {
  const m = /^(todo-dia|[a-z]{3}(?:-[a-z]{3})?) (\d{1,2}):(\d{2})$/.exec(String(quando).trim());
  if (!m) throw new Error(`horário do modelo ilegível: ${quando}`);
  const dias = m[1] === "todo-dia" ? "*" : m[1].split("-").map((d) => { if (!(d in DIAS)) throw new Error(`dia desconhecido: ${d}`); return DIAS[d]; }).join("-");
  return validarHorario(`${Number(m[3])} ${Number(m[2])} * * ${dias}`);
}

const TIPO = /^[a-z0-9_-]{1,40}$/;

function lerUm(arquivo, pasta, idioma) {
  const bruto = JSON.parse(readFileSync(join(pasta, arquivo), "utf8")), traduzido = join(pasta, idioma, arquivo);
  if (idioma !== "pt" && existsSync(traduzido)) {
    const { nome, faz, instrucoes, pedido } = JSON.parse(readFileSync(traduzido, "utf8"));
    Object.assign(bruto, { nome, faz, instrucoes });
    if (bruto.rotina) bruto.rotina.pedido = pedido;
  }
  const { id, rotina, algumaDas, ...dados } = bruto;
  if (typeof id !== "string" || !TIPO.test(id) || `${id}.json` !== arquivo) throw new Error("id do modelo deve ser o nome do arquivo");
  const v = validarAgente(dados);
  if (rotina !== undefined && (!rotina || typeof rotina.quando !== "string" || typeof rotina.pedido !== "string" || !rotina.quando.trim() || !rotina.pedido.trim()))
    throw new Error("rotina do modelo precisa de quando e pedido");
  if (rotina) cronDoModelo(rotina.quando);
  // `algumaDas`: o modelo funciona com qualquer uma destas contas (Excel, Planilhas, Notion...), à parte das `contas` fixas.
  if (algumaDas !== undefined) {
    if (!Array.isArray(algumaDas) || !algumaDas.length || algumaDas.some((t) => typeof t !== "string" || !TIPO.test(t)) || new Set(algumaDas).size !== algumaDas.length)
      throw new Error("algumaDas do modelo deve ser uma lista não vazia de tipos de conta, sem repetir");
    if (algumaDas.some((t) => v.contas.includes(t))) throw new Error("algumaDas repete um tipo que já está em contas");
  }
  return { id, nome: v.nome, faz: v.faz, personagem: v.personagem, instrucoes: v.instrucoes, contas: v.contas, ...(algumaDas && { algumaDas: [...algumaDas] }), aprende: v.aprende === true, ...(rotina && { rotina: { quando: rotina.quando.trim(), pedido: rotina.pedido.trim() } }) };
}

export function lerModelos(pasta = PASTA, idioma = "pt") {
  let arquivos = [];
  try { arquivos = readdirSync(pasta).filter((n) => n.endsWith(".json")).sort(); } catch { return []; }
  const modelos = [];
  for (const a of arquivos) {
    try { modelos.push(lerUm(a, pasta, idioma)); } catch (e) { console.warn(`modelo de agente ${a} ignorado: ${e.message}`); }
  }
  return modelos;
}

export const modeloPorId = (id, pasta = PASTA, idioma = "pt") => lerModelos(pasta, idioma).find((m) => m.id === id) ?? null;
