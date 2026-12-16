// Fotos para o molde que o agente de Prospecção cria: busca só no Unsplash e no Pexels, pelas APIs deles, com a chave da instalação
// (UNSPLASH_ACCESS_KEY, PEXELS_API_KEY). O endereço da foto nunca vem do modelo: o id volta à API e a URL sai da resposta dela.
// Unsplash (regras da API): a foto não é baixada nem hospedada aqui. A ficha guarda o endereço em images.unsplash.com (hotlink, com
// o ixid), o fotógrafo e a página; o aviso de download (links.download_location) vai uma vez, quando a foto é escolhida; o site do
// molde mostra o crédito no rodapé (conteudo.mjs). Pexels: download com lista fixa de hosts em cada salto, tipo, tamanho e bytes
// mágicos conferidos, regravada como JPEG no navegador travado (foto-processo.mjs). Ao lado de cada foto fica um .json com a ficha.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { erro } from "../comum/util.mjs";
import { fotoDoUnsplash, perfilDoUnsplash } from "./conteudo.mjs";
import { rodarNoScope } from "./print.mjs";

// images.unsplash.com fica fora: a foto do Unsplash nunca é baixada pelo motor, só referenciada.
export const HOSTS = Object.freeze(["api.unsplash.com", "api.pexels.com", "images.pexels.com"]);
export const CHAVES = Object.freeze({ unsplash: "UNSPLASH_ACCESS_KEY", pexels: "PEXELS_API_KEY" });
const LICENCA = { unsplash: "Unsplash License (https://unsplash.com/license)", pexels: "Pexels License (https://www.pexels.com/license/)" };
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_JSON = 2 * 1024 * 1024;
const MAX_REDIRECIONAMENTOS = 3;
const TEMPO_MS = 15_000;
const TIPOS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const ID = { unsplash: /^[A-Za-z0-9_-]{4,40}$/, pexels: /^\d{1,12}$/ };
export const FOTO = /^(unsplash|pexels)-([A-Za-z0-9_-]{1,40})$/;

/** O host da lista fixa, em https, porta padrão, sem usuário. Fora disso: false. */
export function urlPermitida(href) {
  let u;
  try { u = new URL(href); } catch { return false; }
  return u.protocol === "https:" && !u.port && !u.username && !u.password && HOSTS.includes(u.hostname);
}

/** As fontes com chave configurada. */
export const fontesComChave = (env = process.env) => Object.keys(CHAVES).filter((f) => String(env[CHAVES[f]] ?? "").trim());

const semChave = () => erro(400, `Nenhuma chave de banco de fotos configurada: o dono precisa pôr ${CHAVES.unsplash} ou ${CHAVES.pexels} no .env da instalação. Sem ela não há fotos; siga sem trocar fotos.`);

/**
 * GET com a lista fixa em cada salto: o redirecionamento não é seguido pelo fetch, e o destino passa pela mesma regra.
 * Devolve a resposta final (2xx) ou lança.
 */
export async function buscarSeguro(url, { fetch = globalThis.fetch, cabecalhos = {} } = {}) {
  let atual = url;
  for (let salto = 0; salto <= MAX_REDIRECIONAMENTOS; salto++) {
    if (!urlPermitida(atual)) throw erro(400, "Endereço fora da lista de bancos de fotos.");
    const r = await fetch(atual, { redirect: "manual", headers: cabecalhos, signal: AbortSignal.timeout(TEMPO_MS) });
    if (r.status >= 300 && r.status < 400) {
      const destino = r.headers.get("location");
      if (!destino) throw erro(502, "O banco de fotos redirecionou sem destino.");
      atual = new URL(destino, atual).href;
      // Só manda a chave para a API, nunca para outro host.
      if (new URL(atual).hostname !== new URL(url).hostname) cabecalhos = {};
      continue;
    }
    if (!r.ok) throw erro(502, `O banco de fotos respondeu ${r.status}.`);
    return r;
  }
  throw erro(502, "Redirecionamentos demais.");
}

/** O corpo inteiro, com teto: passou de `max` (pelo content-length ou lendo), lança. */
async function lerComTeto(r, max) {
  const declarado = Number(r.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > max) throw erro(400, "Arquivo grande demais.");
  const partes = [];
  let total = 0;
  for await (const p of r.body) {
    total += p.length;
    if (total > max) throw erro(400, "Arquivo grande demais.");
    partes.push(p);
  }
  return Buffer.concat(partes);
}

async function json(url, opcoes) {
  const r = await buscarSeguro(url, opcoes);
  if (!/^application\/json\b/i.test(r.headers.get("content-type") ?? "")) throw erro(502, "O banco de fotos não respondeu JSON.");
  return JSON.parse((await lerComTeto(r, MAX_JSON)).toString("utf8"));
}

const cabecalhoDe = (fonte, env) => (fonte === "unsplash"
  ? { Authorization: `Client-ID ${String(env[CHAVES.unsplash]).trim()}`, "Accept-Version": "v1" }
  : { Authorization: String(env[CHAVES.pexels]).trim() });
// Texto de terceiro (descrição, autor): curto e marcado como dado.
const dado = (v, max) => ({ dado: String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max) });

const limpo = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
// Parâmetros do redimensionamento dinâmico do Unsplash sobre urls.raw (o ixid que vem nela fica).
const TAMANHO_UNSPLASH = { w: "1920", q: "80", fm: "jpg", fit: "max" };

const paraResultado = {
  unsplash: (f) => ({ foto: `unsplash-${f.id}`, descricao: dado(f.alt_description ?? f.description, 160), autor: dado(f.user?.name, 80), largura: f.width, altura: f.height }),
  pexels: (f) => ({ foto: `pexels-${f.id}`, descricao: dado(f.alt, 160), autor: dado(f.photographer, 80), largura: f.width, altura: f.height }),
};

/** Até `quantas` fotos (máx. 15) de `termo` nas fontes com chave. Sem chave nenhuma: erro 400 com a frase para o dono. */
export async function buscarFotos({ termo, fonte, quantas = 8, orientacao = "landscape", env = process.env, fetch = globalThis.fetch }) {
  const t = typeof termo === "string" ? termo.trim() : "";
  if (t.length < 2 || t.length > 100) throw erro(400, "O termo da busca deve ter de 2 a 100 caracteres.");
  if (fonte !== undefined && !Object.hasOwn(CHAVES, fonte)) throw erro(400, "A fonte deve ser unsplash ou pexels.");
  if (!["landscape", "portrait", "squarish"].includes(orientacao)) throw erro(400, "A orientação deve ser landscape, portrait ou squarish.");
  const n = Math.min(Math.max(Number.isInteger(quantas) ? quantas : 8, 1), 15);
  const fontes = fontesComChave(env).filter((f) => !fonte || f === fonte);
  if (!fontes.length) throw semChave();
  const fotos = [];
  for (const f of fontes) {
    const url = f === "unsplash"
      ? `https://api.unsplash.com/search/photos?${new URLSearchParams({ query: t, per_page: String(n), orientation: orientacao, content_filter: "high" })}`
      : `https://api.pexels.com/v1/search?${new URLSearchParams({ query: t, per_page: String(n), orientation: orientacao === "squarish" ? "square" : orientacao })}`;
    const corpo = await json(url, { fetch, cabecalhos: cabecalhoDe(f, env) });
    const lista = f === "unsplash" ? corpo?.results : corpo?.photos;
    for (const item of Array.isArray(lista) ? lista : []) if (ID[f].test(String(item?.id ?? ""))) fotos.push(paraResultado[f](item));
  }
  return { fotos };
}

/** Os dados da foto direto da API (nunca do modelo): a URL de download, o autor, a página e, no Unsplash, o ping de download. */
async function detalhes(fonte, id, { env, fetch }) {
  const cabecalhos = cabecalhoDe(fonte, env);
  if (fonte === "unsplash") {
    const f = await json(`https://api.unsplash.com/photos/${encodeURIComponent(id)}`, { fetch, cabecalhos });
    let u;
    try { u = new URL(String(f?.urls?.raw ?? "")); } catch { throw erro(502, "O banco de fotos não devolveu o endereço da foto."); }
    for (const [k, v] of Object.entries(TAMANHO_UNSPLASH)) u.searchParams.set(k, v);
    const largura = Math.min(Number(f?.width) || 0, Number(TAMANHO_UNSPLASH.w));
    const altura = largura && Number(f?.height) ? Math.round((Number(f.height) * largura) / Number(f.width)) : 0;
    return {
      url: u.href, autor: limpo(f?.user?.name, 80), perfil: `https://unsplash.com/@${String(f?.user?.username ?? "")}`,
      pagina: `https://unsplash.com/photos/${id}`, ping: String(f?.links?.download_location ?? ""), cabecalhos, tamanho: { largura, altura },
    };
  }
  const f = await json(`https://api.pexels.com/v1/photos/${encodeURIComponent(id)}`, { fetch, cabecalhos });
  return { url: String(f?.src?.large2x ?? f?.src?.large ?? ""), autor: String(f?.photographer ?? "").slice(0, 120), pagina: String(f?.url ?? "").slice(0, 300), ping: null, cabecalhos };
}

/** O tipo pelos bytes mágicos (JPEG, PNG, WebP), ou null. */
export function tipoPelosBytes(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

/** O nome do arquivo da foto no molde: hash do id, sem nada que venha do modelo. */
export const arquivoDaFoto = (foto) => `foto-${createHash("sha256").update(foto).digest("hex").slice(0, 12)}.jpg`;

const PROCESSO = join(dirname(fileURLToPath(import.meta.url)), "foto-processo.mjs");

/** Decodifica e regrava como JPEG (até 1920 px de largura) no navegador travado. `{ ok, largura, altura }` ou `{ ok: false, motivo }`. */
export async function regravar({ entrada, saida, executar = rodarNoScope, tempoMs = 60_000 }) {
  const r = await executar({ comando: process.execPath, args: [PROCESSO, "--entrada", entrada, "--saida", saida], tempoMs });
  if (r.estourou) return { ok: false, motivo: "tempo" };
  let resposta = null;
  try { resposta = JSON.parse(String(r.saida ?? "").trim().split("\n").pop()); } catch { /* fora do formato */ }
  if (resposta?.ok === true && r.codigo === 0) return { ok: true, largura: Number(resposta.largura), altura: Number(resposta.altura) };
  return { ok: false, motivo: typeof resposta?.motivo === "string" ? resposta.motivo : "falha" };
}

/**
 * Escolhe `foto` ("unsplash-<id>" ou "pexels-<id>") para o molde. Pexels: baixa para `pasta` como <foto>.jpg, com <foto>.json ao
 * lado (fonte, autor, página, licença, quando). Unsplash: só a ficha, com o hotlink e o crédito (escolherDoUnsplash). Já
 * escolhida: devolve a que existe, sem ir à rede.
 */
export async function baixarFoto({ foto, pasta, env = process.env, fetch = globalThis.fetch, regravarFoto = regravar, agora = Date.now }) {
  const m = typeof foto === "string" ? FOTO.exec(foto) : null;
  if (!m || !ID[m[1]].test(m[2])) throw erro(400, "Foto inválida: use o campo foto que buscar_fotos devolveu.");
  const [, fonte, id] = m;
  if (!fontesComChave(env).includes(fonte)) throw semChave();
  if (fonte === "unsplash") return escolherDoUnsplash({ foto, id, pasta, env, fetch, agora });
  const destino = join(pasta, `${foto}.jpg`), ficha = join(pasta, `${foto}.json`);
  try { const f = JSON.parse(readFileSync(ficha, "utf8")); if (statSync(destino).isFile()) return { foto, ...f.tamanho, autor: f.autor, licenca: f.licenca }; } catch { /* baixa */ }
  const d = await detalhes(fonte, id, { env, fetch });
  if (!urlPermitida(d.url)) throw erro(502, "O banco de fotos devolveu um endereço fora da lista.");
  const r = await buscarSeguro(d.url, { fetch });
  const declarado = String(r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!Object.hasOwn(TIPOS, declarado)) throw erro(400, "O arquivo não é uma foto JPEG, PNG ou WebP.");
  const bytes = await lerComTeto(r, MAX_BYTES);
  const tipo = tipoPelosBytes(bytes);
  if (!tipo) throw erro(400, "O arquivo não é uma foto JPEG, PNG ou WebP.");
  mkdirSync(pasta, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), "foto-"));
  try {
    const entrada = join(tmp, `entrada.${tipo}`), saida = join(tmp, "saida.jpg");
    writeFileSync(entrada, bytes);
    const r2 = await regravarFoto({ entrada, saida });
    if (!r2.ok) throw erro(400, r2.motivo === "pequena" ? "A foto é pequena demais (menos de 800 px de largura)." : r2.motivo === "grande" ? "A foto tem pixels demais." : "Não deu para abrir a foto.");
    const tamanho = { largura: r2.largura, altura: r2.altura };
    const dados = { fonte, id, autor: d.autor, pagina: d.pagina, licenca: LICENCA[fonte], baixada: new Date(agora()).toISOString(), tamanho };
    renameSync(saida, destino);
    writeFileSync(ficha, `${JSON.stringify(dados, null, 2)}\n`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const f = JSON.parse(readFileSync(ficha, "utf8"));
  return { foto, ...f.tamanho, autor: f.autor, licenca: f.licenca };
}

/** O aviso de download do Unsplash: só https://api.unsplash.com/photos/<id>/download..., com a chave. */
const pingDoUnsplash = (href, id) => {
  if (!urlPermitida(href)) return false;
  const u = new URL(href);
  return u.hostname === "api.unsplash.com" && u.pathname === `/photos/${id}/download`;
};

/**
 * Unsplash: nada é baixado. Grava a ficha com o endereço da foto em images.unsplash.com, o fotógrafo, o perfil e a página, depois
 * de mandar o aviso de download (uma vez por foto escolhida: já escolhida, devolve a ficha sem ir à rede).
 */
async function escolherDoUnsplash({ foto, id, pasta, env, fetch, agora }) {
  const ficha = join(pasta, `${foto}.json`);
  const ja = fichaDaFoto(pasta, foto);
  if (ja) return { foto, url: ja.url, ...ja.tamanho, autor: ja.autor, licenca: ja.licenca };
  const d = await detalhes("unsplash", id, { env, fetch });
  if (!fotoDoUnsplash(d.url)) throw erro(502, "O banco de fotos devolveu um endereço fora de images.unsplash.com.");
  if (!d.autor || !perfilDoUnsplash(d.perfil)) throw erro(502, "O banco de fotos não devolveu o fotógrafo da foto.");
  if (!pingDoUnsplash(d.ping, id)) throw erro(502, "O banco de fotos não devolveu o aviso de download da foto.");
  // Regra da API: o aviso de download vai quando a foto é usada. Sem ele, a foto não é escolhida.
  try { await buscarSeguro(d.ping, { fetch, cabecalhos: d.cabecalhos }); } catch { throw erro(502, "O Unsplash não recebeu o aviso de download; tente de novo."); }
  const dados = { fonte: "unsplash", id, url: d.url, autor: d.autor, perfil: d.perfil, pagina: d.pagina, licenca: LICENCA.unsplash, escolhida: new Date(agora()).toISOString(), tamanho: d.tamanho };
  mkdirSync(pasta, { recursive: true });
  writeFileSync(ficha, `${JSON.stringify(dados, null, 2)}\n`);
  return { foto, url: d.url, ...d.tamanho, autor: d.autor, licenca: dados.licenca };
}

/**
 * A ficha de uma foto pronta para o molde ({ fonte, id, autor, pagina, licenca, ... }) ou null. Pexels: a ficha e o .jpg baixado.
 * Unsplash: só a ficha, com `url` em images.unsplash.com, o autor e o perfil conferidos.
 */
export function fichaDaFoto(pasta, foto) {
  const m = typeof foto === "string" ? FOTO.exec(foto) : null;
  if (!m) return null;
  try {
    const f = JSON.parse(readFileSync(join(pasta, `${foto}.json`), "utf8"));
    if (m[1] === "unsplash") return f?.fonte === "unsplash" && fotoDoUnsplash(f.url) && perfilDoUnsplash(f.perfil) && typeof f.autor === "string" && f.autor.trim() ? f : null;
    if (!statSync(join(pasta, `${foto}.jpg`)).isFile()) return null;
    return f;
  } catch { return null; }
}
