// Print da prévia: o molde do nicho com o nome, a nota e (se tiver) a foto da loja.
// O HTML do molde é renderizado só num navegador filho travado (print-processo.mjs): JavaScript desligado, rede fechada.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { comandoDoClaude, matarArvoreDoClaude } from "../claude-code/execucao.mjs";
import { lideraGrupo } from "../comum/arvore.mjs";
import { fraseNota } from "./modelos.mjs";

const MAX_ARQUIVOS = 200;
const MAX_BYTES = 3 * 1024 * 1024;
const NOME_MOLDE = /^[a-z0-9-]{1,40}$/;
const TETO_MEMORIA = "1G";
const HOSTS_PERMITIDOS = ["fonts.googleapis.com", "fonts.gstatic.com"];

function escapar(s) {
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Troca de string, sem parser. `molde = { nomes, cidadeMolde }` vem do molde.json da pasta. */
export function montarHtmlPrint(html, dados, molde) {
  const nome = escapar(dados.nome);
  let out = html;
  for (const antigo of molde.nomes ?? []) if (antigo) out = out.split(antigo).join(nome);

  const cidade = String(dados.cidade ?? "").trim();
  const cidadeMolde = String(molde.cidadeMolde ?? "").trim();
  if (cidade && cidadeMolde) {
    out = out.replace(/(<p class="hero__lead">)([\s\S]*?)(<\/p>)/, (_, a, miolo, z) =>
      a + miolo.split(cidadeMolde).join(escapar(cidade)) + z);
  }

  if (dados.foto) {
    const foto = escapar(dados.foto);
    out = out.replace(/(data-hero-media[^>]*>\s*)<img\b([^>]*)>/, (_, antes, attrs) => {
      const limpo = attrs.replace(/\s+srcset="[^"]*"/, "").replace(/\s+sizes="[^"]*"/, "")
        .replace(/\ssrc="[^"]*"/, () => ` src="${foto}"`);
      return `${antes}<img${limpo}>`;
    });
  }

  const nota = "<style>.print-nota{color:#17191c;font-weight:600;font-size:15px;margin:0 0 12px}</style>" +
    `<p class="print-nota">★ ${fraseNota(dados.nota, dados.avaliacoes)} no Google</p>`;
  if (String(dados.nome).length > 20) {
    out = out.replace("</head>", "<style>.brand__name{font-size:17px}</style></head>");
  }
  return out.replace(/(<div class="hero__actions">)/, () => `<div class="hero__actions">${nota}`);
}

/** Pasta do molde. Recusa nome fora do padrão, symlink e qualquer coisa que escape de config/prospeccao/moldes/. */
export function moldeDe(raiz, nome) {
  if (typeof nome !== "string" || !NOME_MOLDE.test(nome)) throw new Error("molde: nome inválido");
  const base = join(raiz, "config", "prospeccao", "moldes");
  let baseReal;
  let pastaReal;
  try {
    baseReal = realpathSync(base);
    const pasta = join(baseReal, nome);
    if (lstatSync(pasta).isSymbolicLink()) throw new Error("symlink");
    pastaReal = realpathSync(pasta);
    if (!lstatSync(pastaReal).isDirectory()) throw new Error("não é pasta");
  } catch {
    throw new Error("molde: pasta não encontrada ou não confiável");
  }
  const rel = relative(baseReal, pastaReal);
  if (!rel || rel.startsWith("..") || rel.includes(sep) || rel !== nome) throw new Error("molde: fora da pasta de moldes");
  return pastaReal;
}

/** Os nomes dos moldes que passam por `moldeDe`, em ordem. Sem a pasta de moldes: lista vazia. */
export function moldesDisponiveis(raiz) {
  let nomes;
  try { nomes = readdirSync(join(raiz, "config", "prospeccao", "moldes")); } catch { return []; }
  return nomes.filter((n) => { try { moldeDe(raiz, n); return true; } catch { return false; } }).sort();
}

export function lerMolde(pasta) {
  const m = JSON.parse(readFileSync(join(pasta, "molde.json"), "utf8"));
  return { nomes: Array.isArray(m.nomes) ? m.nomes.map(String) : [], cidadeMolde: String(m.cidadeMolde ?? "") };
}

function percorrer(pasta, problemas) {
  let arquivos = 0;
  let bytes = 0;
  const pilha = [pasta];
  while (pilha.length) {
    const dir = pilha.pop();
    for (const nome of readdirSync(dir)) {
      const caminho = join(dir, nome);
      const st = lstatSync(caminho);
      if (st.isSymbolicLink()) { problemas.push(`symlink no molde: ${relative(pasta, caminho)}`); continue; }
      if (st.isDirectory()) { pilha.push(caminho); continue; }
      arquivos += 1;
      bytes += st.size;
    }
  }
  if (arquivos > MAX_ARQUIVOS) problemas.push(`mais de ${MAX_ARQUIVOS} arquivos (${arquivos})`);
  if (bytes > MAX_BYTES) problemas.push(`passa de 3 MB (${bytes} bytes)`);
}

/** `ok` falso = molde não serve; `avisos` junta os motivos e as referências externas (que só avisam). */
export function validarMolde(pasta, molde) {
  const problemas = [];
  const externos = [];
  let html = "";
  try { html = readFileSync(join(pasta, "index.html"), "utf8"); } catch { problemas.push("sem index.html"); }
  try { percorrer(pasta, problemas); } catch { problemas.push("pasta ilegível"); }
  if (html) {
    if (!/class="hero__lead"/.test(html)) problemas.push("falta .hero__lead");
    if (!/data-hero-media[^>]*>\s*<img\b/.test(html)) problemas.push("falta [data-hero-media] img");
    if (!/class="hero__actions"/.test(html)) problemas.push("falta .hero__actions");
    if (!/class="brand__name"/.test(html)) problemas.push("falta .brand__name");
    for (const nome of molde?.nomes ?? []) if (nome && !html.includes(nome)) problemas.push(`nome do molde ausente do HTML: ${nome}`);
    const refs = [
      ...html.matchAll(/<(?:img|script|link|source|iframe|video|audio|embed|object)\b[^>]*?\b(?:src|href|srcset|data)=["']?(https?:\/\/[^"'\s>]+)/gi),
      ...html.matchAll(/url\(\s*["']?(https?:\/\/[^"')\s]+)/gi),
    ];
    for (const m of refs) {
      let host = "";
      try { host = new URL(m[1]).hostname; } catch { host = m[1]; }
      if (!HOSTS_PERMITIDOS.includes(host)) externos.push(`referência externa: ${host}`);
    }
  }
  return { ok: problemas.length === 0, avisos: [...problemas, ...[...new Set(externos)]] };
}

const AMBIENTE_DO_FILHO = ["PATH", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "PLAYWRIGHT_BROWSERS_PATH", "BRAIN_PRINT_CHROMIUM", "LANG"];

/** Roda o filho com teto de memória no Linux (scope do systemd, como o `claude`); no Windows, direto. */
export function rodarNoScope({ comando, args, tempoMs = 60_000 }) {
  const ambiente = Object.fromEntries(AMBIENTE_DO_FILHO.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
  const unidade = `print-${randomBytes(4).toString("hex")}`;
  const c = comandoDoClaude({ bin: comando, args, ambiente, teto: TETO_MEMORIA, unidade });
  const escopo = c.comando === "systemd-run";
  return new Promise((pronto) => {
    let saida = "";
    const filho = spawn(c.comando, c.args, { env: c.env, stdio: ["ignore", "pipe", "ignore"], detached: lideraGrupo(), windowsHide: true });
    let estourou = false;
    const relogio = setTimeout(() => { estourou = true; matarArvoreDoClaude({ filho, unidade, escopo, env: c.env }); }, tempoMs);
    filho.stdout.on("data", (b) => { if (saida.length < 100_000) saida += b; });
    const fim = (codigo) => { clearTimeout(relogio); pronto({ codigo: estourou ? null : codigo, saida, estourou }); };
    filho.on("error", () => fim(-1));
    filho.on("close", fim);
  });
}

const PROCESSO = join(dirname(fileURLToPath(import.meta.url)), "print-processo.mjs");

/** { ok: true } com o PNG em `saida`; { ok: false, motivo } com "molde", "foto", "tempo" ou "falha". Sem texto de lead no motivo. */
export async function gerarPrint({ pastaMolde, dados, saida, executar = rodarNoScope, tempoMs = 60_000 }) {
  let molde;
  try {
    molde = lerMolde(pastaMolde);
    if (!validarMolde(pastaMolde, molde).ok) return { ok: false, motivo: "molde" };
  } catch { return { ok: false, motivo: "molde" }; }
  const tmp = mkdtempSync(join(tmpdir(), "print-dados-"));
  try {
    const arquivo = join(tmp, "dados.json");
    writeFileSync(arquivo, JSON.stringify({
      nome: String(dados.nome), nota: Number(dados.nota) || 0, avaliacoes: Number(dados.avaliacoes) || 0,
      cidade: String(dados.cidade ?? ""), foto: dados.foto ? String(dados.foto) : null,
    }));
    const r = await executar({ comando: process.execPath, args: [PROCESSO, "--molde", pastaMolde, "--dados", arquivo, "--saida", saida], tempoMs });
    if (r.estourou) return { ok: false, motivo: "tempo" };
    const ultima = String(r.saida ?? "").trim().split("\n").pop();
    let resposta = null;
    try { resposta = JSON.parse(ultima); } catch { /* saída fora do formato */ }
    if (resposta?.ok === true && r.codigo === 0) return { ok: true };
    if (resposta?.ok === false && resposta.motivo === "foto") return { ok: false, motivo: "foto" };
    return { ok: false, motivo: "falha" };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
