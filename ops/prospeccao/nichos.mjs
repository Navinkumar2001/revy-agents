// Nichos e listas do agente. O nicho é dado (regex, buscas, trechos), nunca código; o servidor valida e limita ao salvar.
// Toda função recebe primeiro qualquer `{ consultar }`. Rascunho (proposto pelo agente) não vale até a pendência ser aprovada.
import { erro } from "../comum/util.mjs";
import { moldeDe } from "./print.mjs";

const SLUG = /^[a-z][a-z0-9-]{1,39}$/;
const ESTADOS = ["rascunho", "ativo", "pausado"];
const ALVOS = ["sem-site", "site-fraco"];
const TRECHOS = ["publico", "busca", "concorrente", "pedidoQueSePerde"];
const CAMPOS = ["slug", "nome", "canal", "buscas", "cidades", "profundidade", "entra", "corta", "alvo", "notaMin", "avaliacoesMin", "exigeCelular", "preco", "trechos", "link", "molde", "previa"];

export const LISTAS_PADRAO = Object.freeze({ franquias: [], regiao: [], cidades: [], ignorar: [], persona: null });

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const texto = (v, max) => typeof v === "string" && v.length <= max;

// Varre a expressão (bem escrita) pulando o que está escapado ou entre colchetes, e devolve o que recusar nela, se houver.
// Um grupo repetido (`*`, `+`, `{`) com repetição ou escolha dentro, em qualquer profundidade, pode levar horas num nome
// comprido. E muitos sinais em sequência (`a?a?a?…`, `(a|)(a|)…`) travam o V8 já ao compilar, quando nenhum limite de tempo
// interrompe: por isso o teto de sinais, que conta também a escolha entre parênteses.
const MAX_SINAIS = 10;
const MAX_VEZES = 50;
const REPETE = /[*+?]|\{\d+(?:,\d*)?\}/y;
const ABRE = /\((?:\?(?:<[=!]|<[^>]*>|[=!]|[a-z-]*:))?/y;
function pesadaDemais(r) {
  const aqui = (re, i) => { re.lastIndex = i; return re.exec(r)?.[0]; };
  const grupos = [false]; // por nível aberto: já tem repetição ou escolha dentro?
  let sinais = 0;
  let fechou = null; // o grupo que acabou de fechar, para ver se o que vem depois o repete
  for (let i = 0; i < r.length; i++) {
    const grupo = fechou;
    fechou = null;
    const repete = aqui(REPETE, i);
    if (repete) {
      if (grupo && repete !== "?") return { problema: "um trecho entre parênteses que se repete e já tem repetição ou escolha (|) dentro", saida: "Tire o sinal (* + ou {}) de depois do parêntese, ou escreva cada palavra numa linha." };
      if (repete.match(/\d+/g)?.some((n) => Number(n) > MAX_VEZES)) return { problema: `uma repetição acima de ${MAX_VEZES}`, saida: "Use um número menor, ou divida em duas expressões, uma em cada linha." };
      grupos[grupos.length - 1] = true;
      sinais++;
      i += repete.length - 1;
      if (r[i + 1] === "?") i++; // o `?` de preguiça faz parte do sinal
    } else if (r[i] === "\\") i++;
    else if (r[i] === "[") { while (r[++i] !== "]") if (r[i] === "\\") i++; }
    else if (r[i] === "(") { i += aqui(ABRE, i).length - 1; grupos.push(false); }
    else if (r[i] === ")") { fechou = grupos.pop(); if (fechou) grupos[grupos.length - 1] = true; }
    else if (r[i] === "|") { grupos[grupos.length - 1] = true; if (grupos.length > 1) sinais++; }
    if (sinais > MAX_SINAIS) return { problema: `sinais demais (mais de ${MAX_SINAIS} entre * + ? {} e | dentro de parênteses)`, saida: "Divida em duas expressões, uma em cada linha." };
  }
  return null;
}

function regexes(campo, lista) {
  if (!Array.isArray(lista) || lista.length > 20) throw erro(400, `O campo ${campo} deve ser uma lista de até 20 expressões.`);
  for (const r of lista) {
    if (!texto(r, 200) || r === "") throw erro(400, `O campo ${campo} tem uma expressão vazia ou com mais de 200 caracteres.`);
    try { new RegExp(r, "i"); } catch { throw erro(400, `O campo ${campo} tem uma expressão escrita errado: ${r.slice(0, 40)}`); }
    const recusa = pesadaDemais(r);
    if (recusa) throw erro(400, `O campo ${campo} tem ${recusa.problema}: ${r.slice(0, 40)} ${recusa.saida}`);
  }
  return [...lista];
}

function cidades(campo, lista) {
  const ok = Array.isArray(lista) && lista.length <= 30 && lista.every((c) => objeto(c) && texto(c.nome, 60) && c.nome !== ""
    && Number.isFinite(c.lat) && c.lat >= -90 && c.lat <= 90 && Number.isFinite(c.lon) && c.lon >= -180 && c.lon <= 180
    && Object.keys(c).every((k) => ["nome", "lat", "lon"].includes(k)));
  if (!ok) throw erro(400, `O campo ${campo} deve ter até 30 cidades com nome, latitude (-90 a 90) e longitude (-180 a 180).`);
  return lista.map(({ nome, lat, lon }) => ({ nome, lat, lon }));
}

const NOME_DO_MOLDE = /^[a-z0-9-]{1,40}$/;

// `raiz` (quando vem) confere que a pasta do molde existe e é confiável (moldeDe); sem ela só o formato do nome.
export function validarNicho(dados, { raiz } = {}) {
  if (!objeto(dados)) throw erro(400, "O nicho deve ser um objeto.");
  for (const k of Object.keys(dados)) if (!CAMPOS.includes(k)) throw erro(400, `O nicho tem um campo desconhecido: ${k}.`);
  if (typeof dados.slug !== "string" || !SLUG.test(dados.slug)) throw erro(400, "O campo slug deve ter de 2 a 40 letras minúsculas, números ou hífen, começando por letra.");
  if (!texto(dados.nome, 60) || dados.nome.trim() === "") throw erro(400, "O campo nome deve ter de 1 a 60 caracteres.");
  if (!["whatsapp", "instagram"].includes(dados.canal)) throw erro(400, "O campo canal deve ser whatsapp ou instagram.");
  const b = dados.buscas;
  if (!Array.isArray(b) || b.length < 1 || b.length > 10 || !b.every((x) => texto(x, 100) && x.trim() !== "" && !/[\r\n]/.test(x))) {
    throw erro(400, "O campo buscas deve ter de 1 a 10 textos de até 100 caracteres, sem quebra de linha.");
  }
  const n = { slug: dados.slug, nome: dados.nome, canal: dados.canal, buscas: [...b], cidades: cidades("cidades", dados.cidades ?? []) };
  const entra = regexes("entra", dados.entra ?? []);
  if (entra.length === 0) throw erro(400, "O campo entra precisa de ao menos uma expressão.");
  n.entra = entra;
  n.corta = regexes("corta", dados.corta ?? []);
  if (dados.profundidade !== undefined) {
    if (!Number.isInteger(dados.profundidade) || dados.profundidade < 1 || dados.profundidade > 20) throw erro(400, "O campo profundidade deve ser um inteiro de 1 a 20.");
    n.profundidade = dados.profundidade;
  }
  if (dados.alvo !== undefined) {
    if (!Array.isArray(dados.alvo) || !dados.alvo.every((a) => ALVOS.includes(a))) throw erro(400, "O campo alvo deve listar sem-site e/ou site-fraco.");
    n.alvo = [...dados.alvo];
  }
  for (const [k, max] of [["notaMin", 5], ["avaliacoesMin", 100000]]) {
    if (dados[k] === undefined) continue;
    if (typeof dados[k] !== "number" || !Number.isFinite(dados[k]) || dados[k] < 0 || dados[k] > max) throw erro(400, `O campo ${k} deve ser um número de 0 a ${max}.`);
    n[k] = dados[k];
  }
  if (dados.exigeCelular !== undefined) {
    if (typeof dados.exigeCelular !== "boolean") throw erro(400, "O campo exigeCelular deve ser ligado ou desligado.");
    n.exigeCelular = dados.exigeCelular;
  }
  if (dados.preco !== undefined) {
    if (!Array.isArray(dados.preco) || dados.preco.length < 1 || dados.preco.length > 8 || !dados.preco.every((p) => Number.isInteger(p) && p > 0)) throw erro(400, "O campo preco deve ter de 1 a 8 valores inteiros positivos.");
    n.preco = [...dados.preco];
  }
  if (dados.trechos !== undefined) {
    const t = dados.trechos;
    if (!objeto(t) || !Object.keys(t).every((k) => TRECHOS.includes(k)) || !TRECHOS.every((k) => texto(t[k], 300))) throw erro(400, "O campo trechos deve ter publico, busca, concorrente e pedidoQueSePerde, de até 300 caracteres cada.");
    n.trechos = Object.fromEntries(TRECHOS.map((k) => [k, t[k]]));
  }
  const link = dados.link ?? null;
  if (link !== null && !(texto(link, 200) && /^https:\/\/\S+$/.test(link))) throw erro(400, "O campo link deve começar com https:// e ter até 200 caracteres, ou ficar vazio.");
  n.link = link;
  const molde = dados.molde ?? null;
  if (molde !== null) {
    if (typeof molde !== "string" || !NOME_DO_MOLDE.test(molde)) throw erro(400, "O molde deve ser o nome de um dos moldes disponíveis.");
    if (raiz) { try { moldeDe(raiz, molde); } catch { throw erro(400, "Esse molde não existe."); } }
  }
  n.molde = molde;
  const previa = dados.previa ?? "nada";
  if (!["nada", "print"].includes(previa)) throw erro(400, "O campo previa deve ser nada ou print.");
  if (previa === "print" && molde === null) throw erro(400, "Escolha um molde para a prévia.");
  n.previa = previa;
  return n;
}

export function compilar(nicho) {
  const r = (l) => (l ?? []).map((x) => new RegExp(x, "i"));
  return { entra: r(nicho.entra), corta: r(nicho.corta) };
}

const gravado = (l) => !l ? null : { ...l.dados, id: Number(l.id), agente: l.agente, slug: l.slug, nome: l.nome, estado: l.estado, versao: l.versao, atualizado: l.atualizado.toISOString() };

// Upsert por (agente, slug), versão +1. Um rascunho nunca rebaixa um nicho que já vale (409).
export async function salvarNicho(banco, { agente, nicho, estado = "rascunho", raiz }) {
  if (!ESTADOS.includes(estado)) throw erro(400, "O estado do nicho deve ser rascunho, ativo ou pausado.");
  const n = validarNicho(nicho, { raiz });
  const { rows } = await banco.consultar(
    `insert into prospeccao_nichos (agente, slug, nome, estado, dados) values ($1, $2, $3, $4, $5)
     on conflict (agente, slug) do update set nome = excluded.nome, estado = excluded.estado, dados = excluded.dados,
       versao = prospeccao_nichos.versao + 1, atualizado = now()
     where excluded.estado <> 'rascunho' or prospeccao_nichos.estado = 'rascunho'
     returning id, versao`,
    [agente, n.slug, n.nome, estado, JSON.stringify(n)],
  );
  if (!rows[0]) throw erro(409, "Esse nicho já vale; um rascunho não o substitui.");
  return { id: Number(rows[0].id), versao: rows[0].versao };
}

export async function listarNichos(banco, agente, { estados } = {}) {
  const { rows } = await banco.consultar(
    "select * from prospeccao_nichos where agente = $1 and ($2::text[] is null or estado = any($2)) order by ordem, id",
    [agente, estados ?? null],
  );
  return rows.map(gravado);
}

/** Os slugs dos nichos que não estão ativos (pausado ou rascunho): lead deles não recebe frio novo. */
export async function nichosParados(banco, agente) {
  const { rows } = await banco.consultar("select slug from prospeccao_nichos where agente = $1 and estado <> 'ativo'", [agente]);
  return new Set(rows.map((r) => r.slug));
}

// `travar`: dentro de uma transação, quem mais quiser gravar este nicho espera.
export async function lerNicho(banco, agente, slug, { travar = false } = {}) {
  const { rows } = await banco.consultar(`select * from prospeccao_nichos where agente = $1 and slug = $2${travar ? " for update" : ""}`, [agente, slug]);
  return gravado(rows[0]);
}

// Só apaga o que ainda é rascunho. Devolve se apagou.
// Com `versao`, só apaga se o rascunho ainda é essa versão (o dono pode ter editado depois do pedido).
export async function apagarRascunho(banco, agente, slug, versao) {
  const { rowCount } = versao === undefined
    ? await banco.consultar("delete from prospeccao_nichos where agente = $1 and slug = $2 and estado = 'rascunho'", [agente, slug])
    : await banco.consultar("delete from prospeccao_nichos where agente = $1 and slug = $2 and estado = 'rascunho' and versao = $3", [agente, slug, versao]);
  return rowCount > 0;
}

export function validarListas(v) {
  if (!objeto(v)) throw erro(400, "As listas do agente devem ser um objeto.");
  for (const k of Object.keys(v)) if (!Object.hasOwn(LISTAS_PADRAO, k)) throw erro(400, `As listas do agente têm uma chave desconhecida: ${k}.`);
  const saida = { ...LISTAS_PADRAO, franquias: [], regiao: [], cidades: [], ignorar: [] };
  for (const k of ["franquias", "regiao", "ignorar"]) {
    if (v[k] === undefined) continue;
    if (!Array.isArray(v[k]) || v[k].length > 500 || !v[k].every((x) => texto(x, 100) && x.trim() !== "")) throw erro(400, `A lista ${k} deve ter até 500 textos de até 100 caracteres.`);
    saida[k] = [...v[k]];
  }
  if (v.cidades !== undefined) saida.cidades = cidades("cidades", v.cidades);
  if (v.persona !== undefined && v.persona !== null) {
    if (!texto(v.persona, 2000)) throw erro(400, "O campo persona deve ter até 2000 caracteres.");
    saida.persona = v.persona;
  }
  return saida;
}

export async function lerListas(banco, agente) {
  const { rows } = await banco.consultar("select listas from prospeccao_agentes where agente = $1", [agente]);
  return validarListas(rows[0]?.listas ?? {});
}

// Uma gravação por vez no Configurar do agente: trava a linha dele, que nasce aqui se ainda não existe. Só numa transação.
export async function travarAgente(tx, agente) {
  await tx.consultar("insert into prospeccao_agentes (agente) values ($1) on conflict do nothing", [agente]);
  await tx.consultar("select 1 from prospeccao_agentes where agente = $1 for update", [agente]);
}

export async function salvarListas(banco, agente, listas) {
  const l = validarListas(listas);
  await banco.consultar(
    `insert into prospeccao_agentes (agente, listas) values ($1, $2)
     on conflict (agente) do update set listas = excluded.listas, atualizado = now()`,
    [agente, JSON.stringify(l)],
  );
  return l;
}
