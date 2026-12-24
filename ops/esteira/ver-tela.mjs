// A tela do card (design.html) como ela aparece: as fontes do motor, a CSP com que o painel a serve e a foto tirada num
// Chromium filho (ver-tela-processo.mjs). O Designer não tem navegador: é o motor que mostra a ele o que desenhou.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ambienteDoFilho } from "../claude-code/ambiente.mjs";
import { comandoNoEscopo } from "../claude-code/escopos.mjs";
import { executar } from "../claude-code/proc.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";

// Origem opaca, nada de rede, nada de disco. Vale no painel (GET /api/esteira/design) e na foto.
export const CSP_DA_TELA = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

export const PASTA_DAS_FONTES = join(raizDoMotor(), "vendor", "esteira", "fontes");
export const FONTES = Object.freeze(["inter", "geist", "figtree", "instrument-sans", "source-serif-4"]);
// Cada troca põe dezenas de KB: sem teto, um arquivo com milhares de `url(fonte:...)` derrubaria o painel.
const MAX_TROCAS = 8;
const USO = /(url\(\s*["']?)fonte:([a-z0-9-]+)(?=["']?\s*\))/gi;

/** `url(fonte:<nome>)` vira a fonte em data:. Nome que o motor não tem fica como está. O arquivo em disco não muda. */
export function comFontes(html) {
  let trocas = 0;
  return String(html).replace(USO, (tudo, antes, nome) => {
    const n = nome.toLowerCase();
    if (!FONTES.includes(n) || ++trocas > MAX_TROCAS) return tudo;
    return `${antes}data:font/woff2;base64,${readFileSync(join(PASTA_DAS_FONTES, `${n}.woff2`)).toString("base64")}`;
  });
}

/** Deixa em <pasta do card>/fontes as fontes (e licenças) que o design.html usa: o Dev as copia de lá para o repo. */
export function copiarFontes(pasta) {
  let html;
  try { html = readFileSync(join(pasta, "design.html"), "utf8"); } catch { return []; }
  const usadas = [...new Set([...html.matchAll(USO)].map((m) => m[2].toLowerCase()))].filter((n) => FONTES.includes(n));
  if (!usadas.length) return [];
  const para = join(pasta, "fontes");
  rmSync(para, { recursive: true, force: true });
  mkdirSync(para);
  for (const n of usadas) for (const arquivo of [`${n}.woff2`, `${n}.LICENSE`]) copyFileSync(join(PASTA_DAS_FONTES, arquivo), join(para, arquivo));
  return usadas;
}

export const MAX_TELAS = 6;
/** Os nomes em <meta name="telas" content="funil,clientes">: cada tela abre por #nome. */
export function telasDoHtml(html) {
  const meta = String(html).replace(/<!--[\s\S]*?-->/g, "").match(/<meta\b[^>]*\bname\s*=\s*["']telas["'][^>]*>/i)?.[0];
  const lista = meta?.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] ?? "";
  const nomes = lista.split(",").map((n) => n.trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30)).filter(Boolean);
  return [...new Set(nomes)].slice(0, MAX_TELAS);
}

const PROCESSO = join(dirname(fileURLToPath(import.meta.url)), "ver-tela-processo.mjs");
// Onde o Chromium mora nesta instalação (app de desktop, container).
const DO_NAVEGADOR = ["PLAYWRIGHT_BROWSERS_PATH", "BRAIN_PRINT_CHROMIUM", "CHROME_PATH"];
const MAX_ARQUIVO = 1_048_576;

/**
 * Fotografa <pasta>/design.html em <pasta>/telas/ (apaga as fotos de antes). Nunca lança: sem Chromium, estourado o tempo ou
 * arquivo estranho devolve { ok: false, motivo }.
 */
export async function verTela({ pasta, sinal, tempoMs = 40_000, env = process.env }) {
  const saida = join(pasta, "telas");
  let escopo = null;
  try {
    rmSync(saida, { recursive: true, force: true });
    const arquivo = join(pasta, "design.html");
    const s = existsSync(arquivo) ? lstatSync(arquivo) : null;
    // Atalho não vale: a foto leria para o modelo um arquivo que o Read dele recusa.
    if (!s?.isFile() || s.size > MAX_ARQUIVO) return { ok: false, motivo: "sem design.html" };
    mkdirSync(saida);
    const ambiente = ambienteDoFilho(env);
    for (const nome of DO_NAVEGADOR) if (env[nome]) ambiente[nome] = env[nome];
    escopo = comandoNoEscopo({ bin: process.execPath, args: [PROCESSO, arquivo, saida, String(Math.max(1000, tempoMs - 5000))], ambiente, teto: "1500M" });
    const r = await executar(escopo.comando, escopo.args, { ambiente: escopo.env, tempo: tempoMs, sinal: sinal ?? new AbortController().signal });
    if (r.abortado) return { ok: false, motivo: "parado" };
    if (r.timeout) return { ok: false, motivo: "tempo" };
    let resposta = null;
    try { resposta = JSON.parse(r.stdout.trim().split("\n").pop()); } catch { /* saída fora do formato */ }
    if (!resposta) return { ok: false, motivo: `o navegador saiu com código ${r.status}` };
    return resposta.ok ? { ok: true, arquivos: resposta.arquivos.map((nome) => join(saida, nome)) } : { ok: false, motivo: String(resposta.motivo) };
  } catch (e) {
    return { ok: false, motivo: String(e?.message ?? e) };
  } finally {
    await escopo?.parar().catch(() => {});
  }
}
