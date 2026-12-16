// O molde de prévia que o agente de Prospecção cria: um rascunho por proposta, na pasta de trabalho do agente (fora do git), em
// <pasta da prospecção>/moldes-rascunho/<nome>.<8 hex>/. É uma cópia do molde `base` com um molde.json novo: os nomes e a cidade
// da base, a `vitrine` inteira que o agente mandou e o `conteudo` (conteudo.mjs). As fotos vêm de <pasta>/fotos (fotos.mjs): a do
// Pexels entra em assets/; a do Unsplash nunca é copiada, o conteudo guarda o endereço em images.unsplash.com e o crédito (regra da
// API do Unsplash). A ficha de cada uma vai em creditos.json. Antes de valer, o rascunho passa por lerMolde e validarMolde,
// como qualquer molde. Aprovado no cartão, vira config/prospeccao/moldes/<nome>/ no workspace, num commit normal do dono.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { erro } from "../comum/util.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { pastaDaProspeccao } from "./config.mjs";
import { secoesDoHtml, validarConteudo } from "./conteudo.mjs";
import { arquivoDaFoto, fichaDaFoto } from "./fotos.mjs";
import { lerMolde, moldeDe, validarMolde } from "./print.mjs";
import { tokensDaVitrine, TOKENS_PADRAO } from "./vitrine.mjs";

export const NOME_MOLDE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const PASTA_RASCUNHO = /^([a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)\.([0-9a-f]{8})$/;
const MAX_ARQUIVOS = 200;

/** A pasta de trabalho do agente (a mesma dos prints). */
export const pastaDoAgente = (raiz, agente, casa = homedir()) => pastaDaProspeccao(lerCliente(raiz), casa, agente);
export const pastaDosRascunhos = (pastaAgente) => join(pastaAgente, "moldes-rascunho");
export const pastaDasFotos = (pastaAgente) => join(pastaAgente, "fotos");

/** Copia a pasta do molde, arquivo por arquivo: symlink, pasta funda demais ou arquivos demais param tudo. */
function copiarPasta(origem, destino) {
  let n = 0;
  const pilha = [[origem, destino, 0]];
  while (pilha.length) {
    const [de, para, fundo] = pilha.pop();
    if (fundo > 3) throw erro(400, "O molde base tem pastas fundas demais.");
    mkdirSync(para, { recursive: true });
    for (const nome of readdirSync(de)) {
      const a = join(de, nome), b = join(para, nome), st = lstatSync(a);
      if (st.isSymbolicLink()) throw erro(400, "O molde base tem um symlink.");
      if (st.isDirectory()) { pilha.push([a, b, fundo + 1]); continue; }
      if (!st.isFile()) continue;
      if (++n > MAX_ARQUIVOS) throw erro(400, "O molde base tem arquivos demais.");
      copyFileSync(a, b);
    }
  }
}

/** A pasta de um rascunho, conferida: nome no formato e realpath dentro da pasta de rascunhos, sem symlink. */
export function rascunhoDe(pastaAgente, pasta) {
  if (typeof pasta !== "string" || !PASTA_RASCUNHO.test(pasta)) throw erro(400, "Rascunho de molde inválido.");
  const base = pastaDosRascunhos(pastaAgente);
  let real;
  try {
    const caminho = join(realpathSync(base), pasta);
    if (lstatSync(caminho).isSymbolicLink()) throw new Error("symlink");
    real = realpathSync(caminho);
    if (!lstatSync(real).isDirectory()) throw new Error("não é pasta");
    const rel = relative(realpathSync(base), real);
    if (rel !== pasta || rel.includes(sep)) throw new Error("fora");
  } catch { throw erro(404, "O rascunho desse molde não existe mais."); }
  return real;
}

/** Apaga um rascunho (o nome é conferido antes). Sem ele: nada. */
export function apagarRascunhoDoMolde(pastaAgente, pasta) {
  try { rmSync(rascunhoDe(pastaAgente, pasta), { recursive: true, force: true }); } catch { /* já não existe */ }
}

/** O bloco `vitrine` inteiro: todo token obrigatório (a composição 1080×1350 sempre fecha), no formato da vitrine.mjs. */
export function vitrineCompleta(bruto) {
  if (bruto === null || typeof bruto !== "object" || Array.isArray(bruto)) throw erro(400, "Mande a vitrine com todos os tokens: " + Object.keys(TOKENS_PADRAO).join(", ") + ".");
  const falta = Object.keys(TOKENS_PADRAO).filter((k) => !Object.hasOwn(bruto, k));
  if (falta.length) throw erro(400, `Faltam tokens da vitrine: ${falta.join(", ")}.`);
  try { return tokensDaVitrine(bruto); } catch (e) { throw erro(400, e.message.replace(/^molde: /, "")); }
}

const contar = (n, um, varios) => (n ? `${n} ${n === 1 ? um : varios}` : null);
/** A linha do cartão: o que muda em relação à base. */
export function resumoDoConteudo(conteudo, secoesDaBase = []) {
  const c = conteudo ?? {};
  const ocultas = c.secoes ? secoesDaBase.filter((s) => !c.secoes.includes(s)).length : 0;
  return [
    contar(c.textos?.length, "texto", "textos"), contar(Object.keys(c.cores ?? {}).length, "cor", "cores"),
    contar(Object.keys(c.familias ?? {}).length, "fonte", "fontes"), contar(c.fotos?.length, "foto", "fotos"),
    ocultas ? `${ocultas} ${ocultas === 1 ? "seção oculta" : "seções ocultas"}` : null,
    c.secoes && !ocultas ? "seções reordenadas" : null,
  ].filter(Boolean).join(", ") || "só a vitrine";
}

/**
 * Monta o rascunho e confere como molde. `args` = { nome, base, atualizar, vitrine, textos, secoes, cores, familias, fontes,
 * fotos: [{ slot, foto, alt }] } (o que o agente mandou).
 * Devolve { pasta, nome, base, atualizar, resumo, creditos }. Falhou: apaga o que montou e lança 400 com os motivos.
 */
export function montarRascunho({ raiz, pastaAgente, args }) {
  const nome = args.nome;
  if (typeof nome !== "string" || !NOME_MOLDE.test(nome)) throw erro(400, "O nome do molde deve ter de 1 a 40 letras minúsculas, números ou hífen (ex.: estetica).");
  const atualizar = args.atualizar === true;
  if (args.atualizar !== undefined && typeof args.atualizar !== "boolean") throw erro(400, "atualizar deve ser true ou false.");
  const existe = (() => { try { moldeDe(raiz, nome); return true; } catch { return false; } })();
  if (existe && !atualizar) throw erro(409, `Já existe um molde ${nome}. Para mudar esse molde, mande atualizar: true; para um molde novo, outro nome.`);
  if (!existe && atualizar) throw erro(400, `Não existe molde ${nome} para atualizar.`);
  let pastaBase;
  try { pastaBase = moldeDe(raiz, typeof args.base === "string" ? args.base : ""); } catch { throw erro(400, "A base deve ser um dos moldes disponíveis."); }
  const molde = lerMolde(pastaBase);
  const vitrine = vitrineCompleta(args.vitrine);

  // As fotos: o id que buscar_fotos/baixar_foto devolveu vira assets/foto-<hash>.jpg (Pexels) ou o endereço da foto no
  // images.unsplash.com com o crédito (Unsplash: sem arquivo); a ficha vai junto.
  const fotosPedidas = args.fotos === undefined ? [] : args.fotos;
  if (!Array.isArray(fotosPedidas)) throw erro(400, "fotos deve ser uma lista de { slot, foto, alt }.");
  const creditos = [], copiar = [];
  const fotos = fotosPedidas.map((f, i) => {
    if (f === null || typeof f !== "object" || Array.isArray(f)) throw erro(400, `fotos[${i}] deve ser { slot, foto, alt }.`);
    const ficha = fichaDaFoto(pastaDasFotos(pastaAgente), f.foto);
    if (!ficha) throw erro(400, `fotos[${i}]: a foto ${String(f.foto ?? "").slice(0, 60)} não foi escolhida; chame baixar_foto antes.`);
    const alt = f.alt !== undefined && { alt: f.alt };
    if (ficha.fonte === "unsplash") {
      creditos.push({ url: ficha.url, slot: f.slot, fonte: "unsplash", autor: ficha.autor, perfil: ficha.perfil, pagina: ficha.pagina, licenca: ficha.licenca });
      return { slot: f.slot, arquivo: ficha.url, ...alt, credito: { nome: ficha.autor, perfil: ficha.perfil } };
    }
    const arquivo = `assets/${arquivoDaFoto(f.foto)}`;
    copiar.push([join(pastaDasFotos(pastaAgente), `${f.foto}.jpg`), arquivo]);
    creditos.push({ arquivo, slot: f.slot, fonte: ficha.fonte, autor: ficha.autor, pagina: ficha.pagina, licenca: ficha.licenca });
    return { slot: f.slot, arquivo, ...alt };
  });
  const bruto = Object.fromEntries(["textos", "secoes", "cores", "familias", "fontes"].filter((k) => args[k] !== undefined).map((k) => [k, args[k]]));
  if (fotos.length) bruto.fotos = fotos;
  let conteudo;
  try { conteudo = validarConteudo(bruto); } catch (e) { throw erro(400, e.message); }
  // A base que já tem `conteudo` (um molde que o agente fez): o novo vale inteiro no lugar dele, sobre o mesmo HTML (ver_molde mostra o atual).

  const raizRascunhos = pastaDosRascunhos(pastaAgente);
  mkdirSync(raizRascunhos, { recursive: true });
  const pasta = `${nome}.${randomBytes(4).toString("hex")}`;
  const destino = join(raizRascunhos, pasta);
  try {
    copiarPasta(pastaBase, destino);
    // creditos.json da base não vale para este; as fotos da base continuam (o slot que não mudou usa a dela).
    rmSync(join(destino, "creditos.json"), { force: true });
    mkdirSync(join(destino, "assets"), { recursive: true });
    for (const [de, para] of copiar) copyFileSync(de, join(destino, para));
    // A foto da base que todo <img> trocou não aparece mais (o teto de 3 MB do molde conta): sai, salvo se o CSS a usa.
    let css = "";
    try { css = readFileSync(join(destino, "styles.css"), "utf8"); } catch { /* sem CSS */ }
    for (const f of fotos) if (!css.includes(f.slot.slice("assets/".length))) rmSync(join(destino, f.slot), { force: true });
    const json = { nomes: molde.nomes, cidadeMolde: molde.cidadeMolde, vitrine, ...(conteudo && Object.keys(conteudo).length && { conteudo }) };
    writeFileSync(join(destino, "molde.json"), `${JSON.stringify(json, null, 2)}\n`);
    if (creditos.length) writeFileSync(join(destino, "creditos.json"), `${JSON.stringify(creditos, null, 2)}\n`);
    let conferido;
    try { conferido = validarMolde(destino, lerMolde(destino)); } catch (e) { conferido = { ok: false, avisos: [e.message] }; }
    if (!conferido.ok) throw erro(400, `O molde não passou na conferência: ${conferido.avisos.slice(0, 8).join("; ")}.`);
  } catch (e) {
    rmSync(destino, { recursive: true, force: true });
    throw e;
  }
  let secoesDaBase = [];
  try { secoesDaBase = (secoesDoHtml(readFileSync(join(pastaBase, "index.html"), "utf8")) ?? []).map((s) => s.chave); } catch { /* só o resumo */ }
  return { pasta, nome, base: args.base, atualizar, resumo: resumoDoConteudo(conteudo, secoesDaBase), creditos: creditos.map(({ fonte, autor, licenca }) => ({ fonte, autor, licenca })) };
}

/**
 * Põe o rascunho aprovado em config/prospeccao/moldes/<nome>/. Molde com esse nome já existe e a proposta não era de atualizar:
 * 409. Copia para uma pasta temporária ao lado e troca de uma vez (a antiga, se havia, vai embora depois). Devolve o caminho
 * relativo da pasta para o commit.
 */
export function instalarMolde({ raiz, pastaAgente, dados }) {
  const { nome, pasta } = dados ?? {};
  if (typeof nome !== "string" || !NOME_MOLDE.test(nome) || PASTA_RASCUNHO.exec(String(pasta ?? ""))?.[1] !== nome) throw erro(400, "Proposta de molde inválida.");
  const origem = rascunhoDe(pastaAgente, pasta);
  const moldes = join(raiz, "config", "prospeccao", "moldes");
  mkdirSync(moldes, { recursive: true });
  const alvo = join(moldes, nome);
  const existe = existsSync(alvo);
  if (existe && dados.atualizar !== true) throw erro(409, `Já existe um molde ${nome}; a proposta não era de atualizar.`);
  // A pasta existente passa pela mesma conferência (sem symlink, dentro de moldes/).
  if (existe) { try { moldeDe(raiz, nome); } catch { throw erro(409, `A pasta do molde ${nome} não é confiável; confira à mão.`); } }
  const temp = join(moldes, `.${nome}.${randomBytes(4).toString("hex")}`);
  const velha = `${temp}-velha`;
  try {
    copiarPasta(origem, temp);
    const conferido = validarMolde(temp, lerMolde(temp));
    if (!conferido.ok) throw erro(409, `O rascunho não passou na conferência: ${conferido.avisos.slice(0, 5).join("; ")}.`);
    if (existe) renameSync(alvo, velha);
    renameSync(temp, alvo);
  } catch (e) {
    rmSync(temp, { recursive: true, force: true });
    if (existe && !existsSync(alvo) && existsSync(velha)) renameSync(velha, alvo);
    throw e;
  }
  rmSync(velha, { recursive: true, force: true });
  return { caminho: `config/prospeccao/moldes/${nome}/`, atualizou: existe };
}

/** A mensagem do commit do molde aprovado: inglês, sem agente nem pessoa (sai como o dono, pelo git-sync). */
export const mensagemDoMolde = ({ nome, atualizou }) => `${atualizou ? "Update" : "Add"} preview mold ${nome}`;

/**
 * Commita só a pasta do molde, como as propostas aprovadas no painel: `sincronizar` é o git-sync (no painel, num processo à parte);
 * git ocupado tenta de novo até 5 vezes. "feito", "sem-mudanca", "pendente" (ainda ocupado: o timer commita depois), "sem-git" ou
 * "falhou"; o molde já está gravado de qualquer jeito.
 */
export async function commitarMolde({ raiz, caminho, nome, atualizou, sincronizar, pausaMs = 1000 }) {
  try {
    let r;
    for (let i = 0; i < 5; i++) {
      if (i && pausaMs) await new Promise((ok) => setTimeout(ok, pausaMs));
      r = await sincronizar({ raiz, mensagem: mensagemDoMolde({ nome, atualizou }), apenas: [caminho] });
      if (r.status !== "ocupado") break;
    }
    return r.status === "ocupado" ? "pendente" : r.status === "limpo" ? "sem-mudanca" : "feito";
  } catch (e) {
    return /not a git repository/i.test(e.message) ? "sem-git" : "falhou";
  }
}
