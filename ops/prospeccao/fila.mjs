// A Fila: lê o CSV do gosom, avalia cada loja pelos critérios do nicho e das listas do agente, classifica e audita o
// site e lê o HTML dele com segurança. Port de lib/criterios.mjs do sistema antigo (ordem de recusa, constantes e
// textos dos motivos sem mudança); a leitura dos sites vem de buscarUmaVez/buscarHtml de fila.mjs do antigo, agora
// sem seguir redirect sozinho e sem nunca falar com endereço privado ou de loopback.
// O HTML de um site é dado de terceiro: aqui ele só é lido por expressão regular, nunca executado; o que for adiante
// (tela, rodada) passa por `textoDoHtml`.
import { lookup as resolverDns } from "node:dns";
import { request as pedirHttp } from "node:http";
import { request as pedirHttps } from "node:https";
import { BlockList, isIP } from "node:net";
import { Script, createContext } from "node:vm";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import { marcarPerdido } from "./etapas.mjs";
import { LISTAS_PADRAO, compilar } from "./nichos.mjs";
import { chaveTelefone, ehCelular, normalizar, paraE164 } from "./regras.mjs";

/**
 * @typedef {Object} Loja
 * @property {string} id place_id (ou cid)
 * @property {string} nome
 * @property {string} categoria
 * @property {string|null} site
 * @property {string|null} telefone E.164, ou null se vazio/inválido
 * @property {number} avaliacoes
 * @property {number} nota 0 quando vazio ou inválido
 * @property {string|null} foto miniatura do Maps em tamanho grande
 * @property {string} cidade
 * @property {string} endereco
 */

// Palavra inteira: sem letra ou dígito colado antes ou depois. O termo é texto do dono, não regex: vai escapado.
const LETRA = String.raw`[\p{L}\d]`;
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const regexFranquia = (f) => new RegExp(`(?<!${LETRA})${escapar(f.trim())}(?!${LETRA})`, "iu");

// Compilados uma vez por nicho e por lista, não uma vez por loja.
const regexesDoNicho = new WeakMap();
const regexesDasFranquias = new WeakMap();
const trechosIgnorados = new WeakMap();
function memo(mapa, chave, fazer) {
  if (!mapa.has(chave)) mapa.set(chave, fazer(chave));
  return mapa.get(chave);
}

// As expressões do nicho são texto do dono e rodam no processo do painel. `validarNicho` recusa as piores; as que sobram
// rodam no `vm`, que interrompe uma expressão no meio quando o tempo acaba. O nome da loja é dado: entra como valor.
const TEMPO_DAS_EXPRESSOES = 250;
const MAX_TEXTO = 200;
const caixa = createContext(Object.create(null));
const conferir = new Script("!corta.some((r) => r.test(tipo)) && entra.some((r) => r.test(tipo))");
function categoriaServe(nicho, tipo) {
  Object.assign(caixa, memo(regexesDoNicho, nicho, compilar), { tipo });
  try {
    return conferir.runInContext(caixa, { timeout: TEMPO_DAS_EXPRESSOES });
  } catch {
    // Estourou o tempo, ou a expressão é grande demais para rodar.
    throw Object.assign(new Error(`A busca parou: uma expressão do nicho "${nicho.nome}" é pesada demais para conferir os nomes das lojas. No Configurar do agente, em Fila, simplifique "Quem entra na fila" e "Quem fica de fora".`), { paraODono: true });
  }
}

/** Parser RFC 4180: campos entre aspas podem ter vírgula, aspas duplas e quebra de linha. */
function parsearCsv(texto) {
  const linhas = [];
  let campo = "";
  let linha = [];
  let aspas = false;
  const t = texto.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"') {
        if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      linhas.push(linha); linha = [];
    } else campo += c;
  }
  if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter((l) => l.length > 1 || l[0] !== "");
}

// O Maps às vezes manda a cidade sem acento ("Sao Leopoldo").
function mesmaCidade(a, b) {
  const tira = (t) => normalizar(t).normalize("NFD").replace(/\p{M}/gu, "");
  return tira(a) === tira(b);
}

function cidadeDe(completeAddress) {
  try {
    return String(JSON.parse(completeAddress).city || "");
  } catch {
    return "";
  }
}

/** Troca o tamanho da miniatura do Google (=w408-h521) por um grande; outras URLs ficam como estão. */
export function fotoGrande(url) {
  if (!url) return null;
  if (!/googleusercontent\.com/i.test(url)) return url;
  return url.replace(/=w\d+-h\d+/, "=w1200-h900");
}

/** @returns {Loja[]} */
export function lerCsvGosom(texto) {
  const [cab, ...linhas] = parsearCsv(texto);
  const col = (nome) => cab.indexOf(nome);
  const get = (l, nome) => (col(nome) >= 0 ? (l[col(nome)] ?? "").trim() : "");
  return linhas.map((l) => {
    const fone = get(l, "phone");
    return {
      id: get(l, "place_id") || get(l, "cid"),
      nome: get(l, "title"),
      categoria: get(l, "category"),
      site: get(l, "website") || null,
      telefone: fone ? paraE164(fone) : null,
      avaliacoes: Number(get(l, "review_count")) || 0,
      nota: Number(get(l, "review_rating")) || 0,
      foto: fotoGrande(get(l, "thumbnail")),
      cidade: cidadeDe(get(l, "complete_address")),
      endereco: get(l, "address"),
    };
  });
}

export function classificarSite(url) {
  if (!url) return "sem-site";
  if (/(^|\/\/|\.)(instagram\.com|facebook\.com|fb\.com|linktr\.ee|linktree\.com|wa\.me)(\/|$)/i.test(url)) {
    return "rede-social";
  }
  return "checar";
}

export function auditarHtml(status, html) {
  const sinais = [];
  if (status === 0) return { fraco: true, sinais: ["inacessivel"] };
  if (status >= 400) sinais.push("fora-do-ar");
  if (!/<meta[^>]+name=["']?viewport/i.test(html)) sinais.push("sem-viewport");
  if (!/wa\.me|api\.whatsapp\.com|whatsapp:\/\//i.test(html)) sinais.push("sem-whatsapp");
  // Fora do ar: o HTML é de página de erro, o resto dos sinais não diz nada.
  if (sinais[0] === "fora-do-ar") return { fraco: true, sinais: ["fora-do-ar"] };
  return { fraco: sinais.length > 0, sinais };
}

/** O limite da Fila: o do nicho, senão o do bloco `prospeccao` do agente (`limites`), senão `PROSPECCAO_PADRAO.fila`. */
const limiteDe = (campo, nicho, limites) => nicho?.[campo] ?? limites?.[campo] ?? PROSPECCAO_PADRAO.fila[campo];

/**
 * Critérios na ordem antiga. Antes de tudo, um nome que contém um trecho de `listas.ignorar` sai como "já abordada"
 * (as iscas de fila.mjs:57-59 do antigo, agora dado). Depois: categoria, franquia, região, avaliações, nota, celular,
 * já abordada (id ou nome normalizado em `jaVistos`) e, por último, "telefone repetido" (`tel:<chave>` em `jaVistos`).
 * Lança (com `paraODono`) se as expressões do nicho passam do tempo. Região vazia não filtra. Nota mínima, avaliações mínimas e exige celular: ver `limiteDe`.
 */
export function avaliarLoja(loja, { nicho, listas = LISTAS_PADRAO, limites, jaVistos = new Set() }) {
  const nomeN = normalizar(loja.nome);
  const ignorados = memo(trechosIgnorados, listas.ignorar ?? [], (l) => l.map(normalizar).filter(Boolean));
  if (ignorados.some((p) => nomeN.includes(p))) return { entra: false, motivo: "já abordada" };
  const tipo = `${loja.categoria.slice(0, MAX_TEXTO)} ${loja.nome.slice(0, MAX_TEXTO)}`;
  if (!categoriaServe(nicho, tipo)) return { entra: false, motivo: "categoria fora do alvo" };
  const franquias = memo(regexesDasFranquias, listas.franquias ?? [], (l) => l.filter((f) => f.trim()).map(regexFranquia));
  if (franquias.some((r) => r.test(loja.nome))) return { entra: false, motivo: "franquia" };
  const regiao = listas.regiao ?? [];
  if (regiao.length && !regiao.some((c) => mesmaCidade(c, loja.cidade))) {
    return { entra: false, motivo: "fora da região liberada" };
  }
  const notaMin = limiteDe("notaMin", nicho, limites);
  const avaliacoesMin = limiteDe("avaliacoesMin", nicho, limites);
  const exigeCelular = limiteDe("exigeCelular", nicho, limites);
  if (loja.avaliacoes < avaliacoesMin) return { entra: false, motivo: "poucas avaliações" };
  if (!(loja.nota >= notaMin)) return { entra: false, motivo: "nota baixa" };
  if (exigeCelular && (!loja.telefone || !ehCelular(loja.telefone))) {
    return { entra: false, motivo: "telefone não é celular" };
  }
  if (jaVistos.has(loja.id) || jaVistos.has(nomeN)) return { entra: false, motivo: "já abordada" };
  const chave = chaveTelefone(loja.telefone);
  if (chave && jaVistos.has(`tel:${chave}`)) return { entra: false, motivo: "telefone repetido" };
  return { entra: true, motivo: "passou nos critérios" };
}

export function ordenarFila(itens) {
  const peso = (g) => (g === "sem-site" ? 0 : 1);
  return [...itens].sort(
    (a, b) => peso(a.grupo) - peso(b.grupo) || b.loja.avaliacoes - a.loja.avaliacoes,
  );
}

/**
 * Grava nota, avaliações e foto nos leads em `fila` cuja loja voltou na busca (por `placeId`); nota abaixo da mínima
 * (`limiteDe`: nicho, agente, padrão 4) sai com 'nota baixa'. Muda os próprios leads recebidos; quem não está em `fila` não muda. Quem grava é quem chama.
 * @param {Object[]} leadsNaFila
 * @param {Loja[]} lojas
 * @param {{ nicho?: Object, limites?: Object }} [opcoes] o nicho dos leads e o bloco `fila` do agente
 * @returns {{ mudados: Object[], cortados: number[] }}
 */
export function completarFila(leadsNaFila, lojas, { nicho, limites } = {}) {
  const notaMin = limiteDe("notaMin", nicho, limites);
  const porLugar = new Map(leadsNaFila.filter((l) => l.placeId).map((l) => [l.placeId, l]));
  const mudados = new Set();
  const cortados = [];
  for (const loja of lojas) {
    const l = porLugar.get(loja.id);
    if (!l || l.etapa !== "fila") continue;
    l.nota = loja.nota;
    l.avaliacoes = loja.avaliacoes;
    l.foto = loja.foto ?? null;
    mudados.add(l);
    if (!(loja.nota >= notaMin)) { marcarPerdido(l, "nota baixa"); cortados.push(l.id); }
  }
  return { mudados: [...mudados], cortados };
}

// --- leitura segura dos sites ---

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const FALHA = Object.freeze({ status: 0, html: "" });

const NAO_PUBLICOS = new BlockList();
for (const [rede, prefixo] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.168.0.0", 16], ["224.0.0.0", 3],
]) NAO_PUBLICOS.addSubnet(rede, prefixo, "ipv4");
NAO_PUBLICOS.addAddress("::", "ipv6");
NAO_PUBLICOS.addAddress("::1", "ipv6");
NAO_PUBLICOS.addSubnet("fc00::", 7, "ipv6");
NAO_PUBLICOS.addSubnet("fe80::", 10, "ipv6");

/** IP que se pode contatar: nem privado, nem loopback, nem link-local, nem multicast (IPv4 mapeado em IPv6 incluso). */
export function ehEnderecoPublico(ip) {
  const versao = isIP(String(ip));
  if (!versao) return false;
  try {
    return !NAO_PUBLICOS.check(String(ip), versao === 4 ? "ipv4" : "ipv6");
  } catch {
    return false;
  }
}

/** O `lookup` de `http.request`: resolve o nome e só entrega endereços públicos; sem nenhum, a conexão falha. */
export function lookupPublico(host, opcoes, cb) {
  if (typeof opcoes === "function") { cb = opcoes; opcoes = {}; }
  resolverDns(host, { ...opcoes, all: true }, (err, enderecos) => {
    if (err) { cb(err); return; }
    const publicos = enderecos.filter((e) => ehEnderecoPublico(e.address));
    if (!publicos.length) { cb(Object.assign(new Error("endereço não público"), { code: "ENDERECO_NAO_PUBLICO" })); return; }
    if (opcoes.all) cb(null, publicos);
    else cb(null, publicos[0].address, publicos[0].family);
  });
}

// http ou https, e IP literal só se for público. Nome passa pelo `lookup` na hora de conectar.
function urlPermitida(texto, base) {
  let u;
  try { u = new URL(texto, base); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !ehEnderecoPublico(host)) return null;
  return u;
}

function descomprimir(res) {
  const codificacao = String(res.headers["content-encoding"] ?? "").trim().toLowerCase();
  const fazer = { gzip: createGunzip, "x-gzip": createGunzip, deflate: createInflate, br: createBrotliDecompress }[codificacao];
  return fazer ? res.pipe(fazer()) : res;
}

// Um pedido, sem seguir redirect: devolve `{ status, location }` num redirect, senão `{ status, html }` cortado em
// `maxBytes` (contados depois de descomprimir). Rejeita em erro de rede, de descompressão ou quando `sinal` aborta.
// Toda saída passa por `fim`, que desmonta descompressor, resposta e pedido e solta o sinal: nada segue
// descomprimindo nem fica com socket aberto depois que o pedido volta.
function pedir(alvo, { lookup, sinal, maxBytes }) {
  return new Promise((resolver, rejeitar) => {
    let pronto = false;
    let res = null;
    let corpo = null;
    const fim = (fazer, valor) => {
      if (pronto) return;
      pronto = true;
      sinal.removeEventListener("abort", abortar);
      corpo?.destroy();
      res?.destroy();
      req.destroy();
      fazer(valor);
    };
    const abortar = () => fim(rejeitar, new Error("tempo esgotado"));
    const pedirCom = alvo.protocol === "https:" ? pedirHttps : pedirHttp;
    const req = pedirCom(alvo, {
      method: "GET", agent: false, lookup,
      headers: { "user-agent": UA, accept: "text/html,*/*;q=0.8", "accept-encoding": "gzip, deflate, br" },
    }, (resposta) => {
      res = resposta;
      res.on("error", (e) => fim(rejeitar, e));
      const status = res.statusCode;
      if (REDIRECTS.has(status) && res.headers.location) {
        fim(resolver, { status, location: res.headers.location });
        return;
      }
      corpo = descomprimir(res);
      const partes = [];
      let total = 0;
      const entregar = () => { if (!pronto) fim(resolver, { status, html: Buffer.concat(partes).toString("utf8") }); };
      corpo.on("data", (pedaco) => {
        if (pronto) return;
        const resta = maxBytes - total;
        partes.push(pedaco.length > resta ? pedaco.subarray(0, resta) : pedaco);
        total += Math.min(pedaco.length, resta);
        if (total >= maxBytes) entregar();
      });
      corpo.on("end", entregar);
      corpo.on("error", (e) => fim(rejeitar, e));
    });
    req.on("error", (e) => fim(rejeitar, e));
    if (sinal.aborted) abortar();
    else sinal.addEventListener("abort", abortar, { once: true });
    req.end();
  });
}

// Uma tentativa inteira, redirects inclusos, dentro de `tempo` ms. Erro, recusa ou tempo = status 0.
async function buscarUmaVez(url, { lookup, tempo, maxBytes }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), tempo);
  try {
    let alvo = urlPermitida(url);
    for (let salto = 0; alvo; salto++) {
      const r = await pedir(alvo, { lookup, sinal: ctrl.signal, maxBytes });
      if (r.location === undefined) return { status: r.status, html: r.html };
      if (salto === MAX_REDIRECTS) return FALHA;
      alvo = urlPermitida(r.location, alvo);
    }
    return FALHA;
  } catch {
    return FALHA;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lê o HTML de um site vindo do Maps. Só http(s); IP literal privado ou de loopback é recusado antes de conectar, e
 * nome é resolvido por `lookup` (padrão `lookupPublico`). Redirect manual, até 5, cada salto pelas mesmas regras.
 * Erro de rede, recusa ou tempo = `{ status: 0 }`, e status 0 ganha a próxima tentativa.
 */
export async function buscarHtml(url, { lookup = lookupPublico, tempo = 10_000, tentativas = 2, maxBytes = 1_048_576 } = {}) {
  let r = FALHA;
  for (let i = 0; i < tentativas && r.status === 0; i++) r = await buscarUmaVez(url, { lookup, tempo, maxBytes });
  return r;
}

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function entidade(inteira, nome) {
  if (nome[0] !== "#") return ENTIDADES[nome.toLowerCase()] ?? inteira;
  const n = nome[1] === "x" || nome[1] === "X" ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : inteira;
}

/** HTML de terceiro → só texto: sem comentário, script, estilo nem marcação, espaços juntados, até `max` caracteres. */
export function textoDoHtml(html, max = 20_000) {
  return String(html ?? "")
    .replace(/<!--[\s\S]*?(-->|$)/g, " ")
    .replace(/<(script|style|noscript|template|svg|iframe|object)\b[\s\S]*?(<\/\1\s*>|$)/gi, " ")
    .replace(/<[^>]*>?/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, entidade)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
