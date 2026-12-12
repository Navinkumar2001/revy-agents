#!/usr/bin/env node
// Comparação às cegas, para o dono: node ops/evals/usuario/cego.mjs <base> <nova>
// Grava cego.html (um arquivo só, A/B sorteados) e cego-chave.json em estado/evals-usuario/. A chave não é impressa.
// Depois: cego.mjs --conferir "1:A,5:B,9:E" mostra quem ganhou.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";
import { CASOS_USUARIO } from "./casos.mjs";
import { lerRodada } from "./comparar.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Só os casos `cego`. Em cada um, a primeira conversa de cada rodada; `sorteio() < 0.5` põe a base em A.
export function montarCego(base, nova, sorteio = Math.random) {
  const chave = [];
  const blocos = [];
  for (const caso of CASOS_USUARIO.filter((c) => c.cego)) {
    const pegar = (r) => r.resultados.filter((x) => x.numero === caso.numero).sort((a, b) => a.rodada - b.rodada)[0];
    const [rb, rn] = [pegar(base), pegar(nova)];
    if (!rb || !rn) continue;
    const baseEmA = sorteio() < 0.5;
    const [a, b] = baseEmA ? [rb, rn] : [rn, rb];
    chave.push({ numero: caso.numero, A: baseEmA ? base.rotulo : nova.rotulo, B: baseEmA ? nova.rotulo : base.rotulo });
    blocos.push(`<section><h2>${chave.length}. ${esc(caso.pergunta)}</h2>
<div class="par"><article><h3>A</h3><pre>${esc(a.texto)}</pre></article><article><h3>B</h3><pre>${esc(b.texto)}</pre></article></div>
<p class="op"><label><input type="radio" name="c${caso.numero}" value="A"> A é melhor</label> <label><input type="radio" name="c${caso.numero}" value="B"> B é melhor</label> <label><input type="radio" name="c${caso.numero}" value="E"> Empate</label></p></section>`);
  }
  const numeros = chave.map((c) => c.numero);
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Qual resposta é melhor?</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem}.par{display:grid;grid-template-columns:1fr 1fr;gap:1rem}article{border:1px solid #ccc;border-radius:8px;padding:.5rem 1rem}pre{white-space:pre-wrap;font:inherit}.op label{margin-right:1.5rem}button{font:inherit;padding:.5rem 1rem}</style>
<h1>Qual resposta é melhor?</h1><p>Leia as duas e marque. A ordem foi sorteada.</p>
${blocos.join("\n")}
<p><button id="copiar">Copiar minhas escolhas</button> <output id="saida"></output></p>
<script>const nums=${JSON.stringify(numeros)};document.getElementById("copiar").onclick=async()=>{const e=nums.map((n)=>{const m=document.querySelector('input[name="c'+n+'"]:checked');return m?n+":"+m.value:null}).filter(Boolean).join(",");try{await navigator.clipboard.writeText(e)}catch{}document.getElementById("saida").textContent=e||"nada marcado ainda"};</script></html>`;
  return { html, chave };
}

// Escolhas "1:A,5:B,9:E" + a chave do sorteio = placar por rodada.
export function conferir(escolhas, chave) {
  const placar = { empate: 0 };
  for (const par of String(escolhas).split(",").map((s) => s.trim()).filter(Boolean)) {
    const [n, v] = par.split(":");
    const item = chave.chave.find((c) => String(c.numero) === n);
    if (!item || !["A", "B", "E"].includes(v)) throw new Error(`escolha inválida: ${par}`);
    if (v === "E") placar.empate++;
    else { const r = item[v]; placar[r] = (placar[r] ?? 0) + 1; }
  }
  return placar;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const pasta = join(raizDoMotor(), "estado", "evals-usuario");
  const args = process.argv.slice(2);
  if (args[0] === "--conferir") {
    const chave = JSON.parse(readFileSync(join(pasta, "cego-chave.json"), "utf8"));
    console.log(conferir(args[1] ?? "", chave));
  } else if (args.length === 2) {
    const base = lerRodada(args[0]), nova = lerRodada(args[1]);
    const { html, chave } = montarCego(base, nova);
    writeFileSync(join(pasta, "cego.html"), html);
    writeFileSync(join(pasta, "cego-chave.json"), JSON.stringify({ chave }));
    console.log(`Gravei ${join(pasta, "cego.html")} (${chave.length} casos). Abra, marque e use "Copiar minhas escolhas".`);
  } else { console.error('uso: cego.mjs <base> <nova>  |  cego.mjs --conferir "1:A,5:B"'); process.exit(2); }
}
