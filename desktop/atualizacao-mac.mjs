// Atualização no Mac sem conta de desenvolvedor da Apple. O electron-updater no Mac (Squirrel.Mac) só aceita app assinado
// com Developer ID; o nosso é ad-hoc (`identity: "-"`). Então o Mac tem este atualizador, e o Windows segue no
// electron-updater (atualizacao.mjs).
//
// Caminho: lê o latest-mac.yml do release mais recente de gacherubini/revy-releases, compara a versão, baixa o .zip da
// arquitetura deste Mac, confere o sha512 do yml antes de qualquer coisa, abre com `ditto` numa pasta só dele e confere o
// Revy.app de dentro (bundle id, versão, `codesign --verify`). No "Reiniciar", troca o bundle: o atual vira .old, o novo
// entra no lugar e o .old sai; se falha no meio, o .old volta. Sem permissão de escrever onde o app está (rodando do dmg,
// da quarentena do macOS ou de uma pasta de outro usuário), não baixa: a pílula vira "Nova versão · Baixar".
//
// Este arquivo imita a parte do autoUpdater que o criarAtualizacao usa (on, checkForUpdates, quitAndInstall), para o
// agendamento e os avisos serem os mesmos do Windows. Tudo o que toca disco, rede ou processo vem em `io` (ioDoMac abaixo).
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createWriteStream, existsSync, constants } from "node:fs";
import { access, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import yaml from "js-yaml";

export const REPO = "https://github.com/gacherubini/revy-releases";
export const URL_DO_YML = `${REPO}/releases/latest/download/latest-mac.yml`;
export const PAGINA_DO_RELEASE = `${REPO}/releases/latest`;
export const BUNDLE_ID = "com.revy.desktop";
const PREFIXO_DOS_ARQUIVOS = "/gacherubini/revy-releases/releases/download/";

// --- versão ---
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
export function lerVersao(texto) {
  const m = SEMVER.exec(String(texto ?? "").trim().replace(/^v/, ""));
  if (!m) return null;
  return { numeros: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split(".") : [] };
}

// -1, 0 ou 1; null se uma das duas não é semver. Pré-versão (0.4.0-beta.1) vem antes da versão (0.4.0).
export function compararVersoes(a, b) {
  const x = lerVersao(a), y = lerVersao(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.numeros[i] !== y.numeros[i]) return x.numeros[i] > y.numeros[i] ? 1 : -1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const np = /^\d+$/.test(p), nq = /^\d+$/.test(q);
    if (np && nq) return Number(p) > Number(q) ? 1 : -1;
    if (np !== nq) return np ? -1 : 1;
    return p > q ? 1 : -1;
  }
  return 0;
}
export const eMaisNova = (nova, atual) => compararVersoes(nova, atual) === 1;

// --- latest-mac.yml ---
// O que o electron-builder grava: version, files[{ url, sha512, size }] (mais path/sha512 do primeiro, que não usamos).
export function lerYml(texto) {
  let dados;
  try { dados = yaml.load(String(texto), { schema: yaml.JSON_SCHEMA }); } catch { throw new Error("latest-mac.yml ilegível"); }
  const versao = String(dados?.version ?? "");
  if (!lerVersao(versao)) throw new Error(`latest-mac.yml sem versão válida (${versao || "vazia"})`);
  const arquivos = (Array.isArray(dados.files) ? dados.files : [])
    .filter((f) => f && typeof f.url === "string" && typeof f.sha512 === "string" && f.sha512)
    .map((f) => ({ url: f.url, sha512: f.sha512, size: Number(f.size) || null }));
  return { versao, arquivos };
}

// O .zip deste Mac: o da arquitetura (Revy-<versão>-arm64-mac.zip / -x64-mac.zip) ou, na falta, um universal.
export function escolherArquivo(arquivos, arch) {
  const zips = (arquivos ?? []).filter((f) => /\.zip$/i.test(nomeDaUrl(f.url)));
  const tem = (f, a) => new RegExp(`[-_.]${a}[-_.]`, "i").test(nomeDaUrl(f.url));
  return zips.find((f) => tem(f, arch)) ?? zips.find((f) => tem(f, "universal")) ?? null;
}
const nomeDaUrl = (url) => String(url ?? "").split(/[/?#]/).filter(Boolean).pop() ?? "";

// Só o repositório de instaladores, por https, sem usuário nem porta.
export function dentroDoRepo(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  return u.protocol === "https:" && u.hostname === "github.com" && !u.port && !u.username && !u.password && u.pathname.startsWith(PREFIXO_DOS_ARQUIVOS);
}

// O endereço de download de um arquivo do yml. O yml traz o nome solto (o electron-builder grava assim); um endereço
// inteiro só passa se for do próprio repositório. Nunca segue para outro lugar.
export function urlDoArquivo(versao, url) {
  if (!lerVersao(versao)) throw new Error(`versão inválida: ${versao}`);
  const texto = String(url ?? "");
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(texto) && !texto.includes("..")) return `${REPO}/releases/download/v${versao}/${texto}`;
  if (dentroDoRepo(texto)) return new URL(texto).href;
  throw new Error(`endereço recusado no latest-mac.yml: ${texto.slice(0, 120)}`);
}

// O sha512 do yml é base64; o calculado também. Os dois têm de existir e bater.
export function hashConfere(esperado, obtido) {
  const a = String(esperado ?? "").trim(), b = String(obtido ?? "").trim();
  return a.length > 0 && a === b;
}

// --- o Revy.app ---
// Info.plist em XML (o electron-builder grava assim).
export function lerInfoPlist(xml) {
  const chave = (k) => new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`).exec(String(xml))?.[1] ?? null;
  return { id: chave("CFBundleIdentifier"), versao: chave("CFBundleShortVersionString") };
}

// /Applications/Revy.app/Contents/MacOS/Revy → /Applications/Revy.app
export function bundleDoExe(exe) {
  const m = /^(.*?\.app)\/Contents\/MacOS\/[^/]+$/.exec(String(exe ?? ""));
  return m ? m[1] : null;
}

// Lugares onde trocar o app não faz sentido: o dmg montado e a cópia que o macOS abre da quarentena (App Translocation).
export function lugarRecusado(bundle) {
  if (!bundle) return "não achei o Revy.app";
  if (bundle.startsWith("/Volumes/")) return "rodando de dentro do dmg";
  if (bundle.includes("/AppTranslocation/")) return "rodando da cópia em quarentena do macOS";
  return null;
}

// A troca do bundle, como dados: o novo é copiado ao lado do atual (mesmo disco, para o rename ser atômico), o atual
// vira .old, o novo entra no lugar e o .old sai. `desfazer` roda se a troca falha depois de tirar o atual do lugar.
export function planoDeTroca(atual, extraido) {
  const novo = `${atual}.novo`, velho = `${atual}.old`;
  return {
    atual, novo, velho,
    preparar: [["remover", novo], ["remover", velho], ["copiar", extraido, novo]],
    trocar: [["renomear", atual, velho], ["renomear", novo, atual]],
    desfazer: [["renomear", velho, atual], ["remover", novo]],
    limpar: [["remover", velho]],
  };
}

// Roda o plano. `io`: { remover, copiar, renomear, existe }. Falhou ao preparar ou ao tirar o atual: ele fica como
// estava. Falhou ao pôr o novo: o .old volta. Sobrar o .old depois de trocar não é erro.
export async function trocarBundle(plano, io, log = () => {}) {
  const rodar = ([op, ...args]) => io[op](...args);
  try {
    for (const p of plano.preparar) await rodar(p);
  } catch (e) {
    await io.remover(plano.novo).catch(() => {});
    throw new Error(`não deu para preparar a versão nova: ${e.message}`);
  }
  try {
    await rodar(plano.trocar[0]);
  } catch (e) {
    await io.remover(plano.novo).catch(() => {});
    throw new Error(`não deu para tirar a versão atual do lugar: ${e.message}`);
  }
  try {
    await rodar(plano.trocar[1]);
  } catch (e) {
    if (!(await io.existe(plano.atual))) await rodar(plano.desfazer[0]);
    await rodar(plano.desfazer[1]).catch(() => {});
    throw new Error(`não deu para pôr a versão nova; a atual voltou: ${e.message}`);
  }
  for (const p of plano.limpar) await rodar(p).catch((e) => log(`atualização: sobrou ${plano.velho} (${e.message})`));
}

// --- o atualizador ---
// `versao`: a do app; `exe`: app.getPath("exe"); `arch`: "arm64" ou "x64"; `pasta`: onde baixa e abre o zip.
export function criarAtualizadorMac({ versao, exe, arch, pasta, io, log = () => {} }) {
  const at = new EventEmitter();
  let pronto = null;
  at.acao = "reiniciar";
  at.setFeedURL = () => {}; // o endereço é fixo (URL_DO_YML)

  at.checkForUpdates = async () => {
    const info = lerYml(await io.buscarTexto(URL_DO_YML));
    if (!eMaisNova(info.versao, versao)) { at.emit("update-not-available", { version: info.versao }); return; }
    at.emit("update-available", { version: info.versao });

    const bundle = bundleDoExe(exe);
    const recusa = lugarRecusado(bundle) ?? ((await io.podeEscrever(bundle)) ? null : `sem permissão para escrever em ${dirname(bundle)}`);
    if (recusa) {
      log(`atualização ${info.versao}: ${recusa}; fica o link para baixar`);
      at.acao = "baixar";
      at.emit("update-downloaded", { version: info.versao });
      return;
    }

    const arquivo = escolherArquivo(info.arquivos, arch);
    if (!arquivo) throw new Error(`latest-mac.yml sem .zip para ${arch}`);
    const url = urlDoArquivo(info.versao, arquivo.url);
    await io.limpar(pasta);
    const zip = join(pasta, "revy.zip");
    const hash = await io.baixar(url, zip);
    if (!hashConfere(arquivo.sha512, hash)) {
      await io.limpar(pasta);
      throw new Error(`o sha512 de ${nomeDaUrl(arquivo.url)} não bate com o latest-mac.yml: recusei`);
    }

    const aberto = join(pasta, "app");
    await io.descompactar(zip, aberto);
    const apps = (await io.listar(aberto)).filter((n) => n.endsWith(".app"));
    if (apps.length !== 1) throw new Error(`o zip devia ter um .app e tem ${apps.length}`);
    const novo = join(aberto, apps[0]);
    const plist = lerInfoPlist(await io.lerTexto(join(novo, "Contents", "Info.plist")));
    if (plist.id !== BUNDLE_ID) throw new Error(`o app baixado é outro (${plist.id})`);
    if (plist.versao !== info.versao || !eMaisNova(plist.versao, versao)) throw new Error(`o app baixado está na versão ${plist.versao}, esperava ${info.versao}`);
    await io.conferirAssinatura(novo);

    pronto = { versao: info.versao, bundle, novo };
    at.acao = "reiniciar";
    at.emit("update-downloaded", { version: info.versao });
  };

  // Troca o bundle e reinicia. Rejeita se não trocou (o app segue na versão atual).
  at.quitAndInstall = async () => {
    if (!pronto) throw new Error("nada baixado");
    await trocarBundle(planoDeTroca(pronto.bundle, pronto.novo), io, log);
    log(`atualização ${pronto.versao}: trocada; reiniciando`);
    await io.limpar(pasta).catch(() => {});
    io.reiniciar();
  };
  return at;
}

// --- disco, rede e processos, de verdade (só no Mac) ---
const rodarProg = promisify(execFile);
export function ioDoMac({ reiniciar }) {
  return {
    async buscarTexto(url) {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(`latest-mac.yml: ${r.status}`);
      const texto = await r.text();
      if (texto.length > 64 * 1024) throw new Error("latest-mac.yml grande demais");
      return texto;
    },
    // Grava o arquivo e devolve o sha512 em base64, calculado no caminho.
    async baixar(url, destino) {
      if (!dentroDoRepo(url)) throw new Error(`endereço recusado: ${url}`);
      const r = await fetch(url);
      if (!r.ok || !r.body) throw new Error(`download: ${r.status}`);
      const hash = createHash("sha512");
      const contar = new Transform({ transform(pedaco, _c, feito) { hash.update(pedaco); feito(null, pedaco); } });
      await pipeline(Readable.fromWeb(r.body), contar, createWriteStream(destino));
      return hash.digest("base64");
    },
    async descompactar(zip, pasta) { await mkdir(pasta, { recursive: true }); await rodarProg("ditto", ["-x", "-k", zip, pasta]); },
    listar: (pasta) => readdir(pasta),
    lerTexto: (arquivo) => readFile(arquivo, "utf8"),
    async conferirAssinatura(app) { await rodarProg("codesign", ["--verify", "--deep", "--strict", app]); },
    async podeEscrever(bundle) {
      try { await access(dirname(bundle), constants.W_OK); await access(bundle, constants.W_OK); return true; } catch { return false; }
    },
    async limpar(pasta) { await rm(pasta, { recursive: true, force: true }); await mkdir(pasta, { recursive: true }); },
    remover: (alvo) => rm(alvo, { recursive: true, force: true }),
    copiar: (de, para) => rodarProg("ditto", [de, para]),
    renomear: (de, para) => rename(de, para),
    existe: async (alvo) => existsSync(alvo),
    reiniciar,
  };
}
