#!/usr/bin/env node
// Mede a memória na VPS enquanto conversas do claude rodam: free, processos claude, navegador e /tmp.
//   node ops/operacao/medir-memoria.mjs --minutos 10
// Amostra a cada 5 s e imprime o JSON do pico no fim (ou no Ctrl-C). Só roda em Linux; as funções puras testam em qualquer lugar.
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { executar } from "../claude-code/proc.mjs";

const INTERVALO_MS = 5000;

export function lerFree(texto) {
  const mem = /^Mem:\s+(\d+)\s+\d+\s+\d+\s+\d+\s+\d+\s+(\d+)/m.exec(texto);
  const swap = /^Swap:\s+\d+\s+(\d+)/m.exec(texto);
  return { totalMb: mem ? Number(mem[1]) : 0, disponivelMb: mem ? Number(mem[2]) : 0, swapUsadoMb: swap ? Number(swap[1]) : 0 };
}

// Linhas de `ps -eo rss=,args=`: { rssKb, args, primeiro } (primeiro = basename do 1º token do args)
function linhasDoPs(texto) {
  const saida = [];
  for (const linha of String(texto).split("\n")) {
    const m = /^\s*(\d+)\s+(\S.*)$/.exec(linha);
    if (!m) continue;
    saida.push({ rssKb: Number(m[1]), args: m[2], primeiro: basename(m[2].split(/\s+/)[0]) });
  }
  return saida;
}

function somar(linhas) {
  return { processos: linhas.length, rssMb: Math.round(linhas.reduce((t, l) => t + l.rssKb, 0) / 1024) };
}

const ENVOLTORIOS = new Set(["systemd-run", "choom", "env"]);

export function somarClaude(textoPs) {
  return somar(linhasDoPs(textoPs).filter((l) => !ENVOLTORIOS.has(l.primeiro) && (l.args.includes("/claude") || l.args.startsWith("claude "))));
}

export function somarNavegador(textoPs) {
  return somar(linhasDoPs(textoPs).filter((l) => /chrom(e|ium)/i.test(l.primeiro)));
}

export function lerTmp(textoDf) {
  const linhas = String(textoDf).trim().split("\n");
  const col = linhas[linhas.length - 1].trim().split(/\s+/);
  return { usadoMb: Number(col[2]) || 0 };
}

export function pico(amostras) {
  const maior = (campo) => Math.max(0, ...amostras.map((a) => a[campo] ?? 0));
  return {
    menorDisponivelMb: amostras.length ? Math.min(...amostras.map((a) => a.disponivelMb)) : 0,
    maiorSwapMb: maior("swapUsadoMb"),
    maiorClaudeMb: maior("claudeMb"),
    maxProcessos: maior("processos"),
    maiorNavegadorMb: maior("navegadorMb"),
    maiorTmpMb: maior("tmpMb"),
  };
}

async function amostrar() {
  const [free, ps, df] = await Promise.all([
    executar("free", ["-m"]),
    executar("ps", ["-eo", "rss=,args="]),
    executar("df", ["-m", "/tmp"]),
  ]);
  const f = lerFree(free.stdout);
  const c = somarClaude(ps.stdout);
  return { disponivelMb: f.disponivelMb, swapUsadoMb: f.swapUsadoMb, claudeMb: c.rssMb, processos: c.processos, navegadorMb: somarNavegador(ps.stdout).rssMb, tmpMb: lerTmp(df.stdout).usadoMb };
}

async function main(argv) {
  const i = argv.indexOf("--minutos");
  const minutos = i >= 0 ? Number(argv[i + 1]) : NaN;
  if (!(minutos > 0)) {
    console.error("uso: node ops/operacao/medir-memoria.mjs --minutos N");
    process.exit(2);
  }
  const amostras = [];
  let parar = false;
  const acabar = () => { parar = true; };
  process.on("SIGINT", acabar);
  const fim = Date.now() + minutos * 60_000;
  while (!parar && Date.now() < fim) {
    amostras.push(await amostrar());
    if (parar) break;
    await new Promise((ok) => { const t = setTimeout(ok, INTERVALO_MS); process.once("SIGINT", () => { clearTimeout(t); ok(); }); });
  }
  console.log(JSON.stringify(pico(amostras)));
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
