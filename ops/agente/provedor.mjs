#!/usr/bin/env node
// Confere o provedor do modelo principal e o da reserva, para saber de chave recusada ou
// saldo zerado antes da equipe. O resultado fica em <pasta de estado do brain>/brain-provedor.json:
// o painel e o vigia só leem esse arquivo, nunca chamam o provedor.
//
//   deepseek      GET /user/balance: diz o saldo e se a chave vale. Não gasta token.
//                 Formato: https://api-docs.deepseek.com/api/get-user-balance
//   opencode-go   não tem consulta de saldo nem de cota (https://opencode.ai/docs/go/ manda
//                 olhar no console; /v1/models responde 200 até com chave errada, medido em
//                 10 out 2026). A conferência é uma chamada de 1 token de saída, uma vez por dia.
//
// Quem mede é a rodada do vigia (ops/operacao/vigia.mjs), que tem o .env. Cada provedor tem o seu
// intervalo: saldo a cada 15 minutos, chamada de 1 token uma vez por dia depois das 6h, e
// de novo a cada rodada enquanto estiver falhando.
//
// Uso:
//   node --env-file=.env ops/agente/provedor.mjs [--forcar] [--raiz <dir>]    mede e imprime
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { montarConfig } from "./config.mjs";
import { lerModelo } from "./modelo.mjs";
import { lerTetos, pastaDoBrain, validarTetos } from "../operacao/consumo.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { diaDe } from "../comum/erros.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { fuso } from "../comum/fuso.mjs";

const SALDO_MS = 15 * 60 * 1000;
const FALHA_MS = 4 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const HORA_DA_CHAMADA = 6;
const ESTADOS = ["ok", "sem-saldo", "chave-recusada", "erro", "sem-resposta", "sem-chave"];
const MOEDAS = ["USD", "CNY"];
export const SEM_SALDO = "provedor não informa saldo";

const horaDe = (ms) => Number(new Intl.DateTimeFormat("en-US", { timeZone: fuso(), hourCycle: "h23", hour: "numeric" }).format(new Date(ms)));

// O que cada provedor conhecido oferece. Provedor fora desta lista fica sem conferência.
const CONHECIDOS = {
  "opencode-go": { variavel: "OPENCODE_API_KEY", tempoMs: 20_000, medir: chamadaMinima },
  deepseek: { variavel: "DEEPSEEK_API_KEY", tempoMs: 8000, medir: saldoDeepSeek },
};

// 402 e 429 como "sem saldo ou cota": é o que a DeepSeek documenta; no Go a doc não diz o código.
const estadoDoStatus = (status) => (status === 401 || status === 403 ? "chave-recusada" : status === 402 || status === 429 ? "sem-saldo" : "erro");

async function chamadaMinima({ chave, modelo, buscar, tempoMs }) {
  const res = await buscar("https://opencode.ai/zen/go/v1/chat/completions", {
    method: "POST",
    // Sem x-opencode-session o Go recusa com 400 (medido em 10 out 2026).
    headers: { Authorization: `Bearer ${chave}`, "content-type": "application/json", "x-opencode-session": randomUUID() },
    body: JSON.stringify({ model: modelo, messages: [{ role: "user", content: "ok" }], max_tokens: 1, stream: false }),
    signal: AbortSignal.timeout(tempoMs),
  });
  return { estado: res.status === 200 ? "ok" : estadoDoStatus(res.status), saldo: null };
}

async function saldoDeepSeek({ chave, buscar, tempoMs }) {
  const res = await buscar("https://api.deepseek.com/user/balance", {
    method: "GET",
    headers: { Authorization: `Bearer ${chave}`, Accept: "application/json" },
    signal: AbortSignal.timeout(tempoMs),
  });
  if (res.status !== 200) return { estado: estadoDoStatus(res.status), saldo: null };
  const corpo = await res.json();
  // Um saldo por moeda, valores em texto ("110.00"). Dólar na frente quando há os dois.
  const saldos = (Array.isArray(corpo?.balance_infos) ? corpo.balance_infos : [])
    .map((b) => ({ moeda: String(b?.currency ?? "").trim().toUpperCase(), valor: typeof b?.total_balance === "string" && b.total_balance.trim() ? Number(b.total_balance) : NaN }))
    .filter((b) => MOEDAS.includes(b.moeda) && Number.isFinite(b.valor) && b.valor >= 0)
    .sort((a, b) => MOEDAS.indexOf(a.moeda) - MOEDAS.indexOf(b.moeda));
  if (!saldos.length) return { estado: "erro", saldo: null };
  return { estado: corpo.is_available === false ? "sem-saldo" : "ok", saldo: saldos[0] };
}

// Confere uma chave antes de gravar (rota do painel, site/servidor/chave-modelo.mjs): a mesma medição do vigia, com o
// modelo barato de cada provedor. Devolve o estado ("ok", "sem-saldo", "chave-recusada", "erro"); nunca a chave.
const MODELO_DA_CONFERENCIA = { "opencode-go": "deepseek-v4.1-flash", deepseek: "deepseek-flash" };
export async function conferirChave({ provedor, chave, buscar = fetch }) {
  const c = CONHECIDOS[provedor];
  if (!c) throw new Error("provedor sem conferência");
  return (await c.medir({ chave, modelo: MODELO_DA_CONFERENCIA[provedor], buscar, tempoMs: c.tempoMs })).estado;
}

// Principal e reserva como a config do gateway declara: [{ id, papel, modelo }].
export function provedoresDaConfig(raiz) {
  const m = raiz ? lerModelo(raiz) : montarConfig({}).agents.defaults.model;
  const lista = [["principal", m.primary], ...(m.fallbacks ?? []).slice(0, 1).map((f) => ["reserva", f])];
  return lista.flatMap(([papel, ref]) => {
    const corte = typeof ref === "string" ? ref.indexOf("/") : -1;
    if (corte < 1 || !/^[a-z0-9._/-]{1,120}$/i.test(ref)) return [];
    return [{ id: ref.slice(0, corte), papel, modelo: ref.slice(corte + 1), ref }];
  });
}

const arquivoDeEstado = (raiz) => join(pastaDoBrain(raiz), "brain-provedor.json");

// Só campos fixos e conferidos saem daqui, mesmo que o arquivo tenha sido editado à mão.
export function lerProvedores(raiz) {
  let bruto = {};
  try {
    bruto = JSON.parse(readFileSync(arquivoDeEstado(raiz), "utf8"));
  } catch {
    // ausente ou truncado: ninguém mediu ainda
  }
  const medidos = {};
  for (const [id, m] of Object.entries(bruto && typeof bruto === "object" && !Array.isArray(bruto) ? bruto : {})) {
    if (!/^[a-z0-9-]{1,40}$/.test(id) || !m || typeof m !== "object" || !ESTADOS.includes(m.estado) || !Number.isFinite(m.quando)) continue;
    const s = m.saldo;
    const saldo = s && MOEDAS.includes(s.moeda) && typeof s.valor === "number" && Number.isFinite(s.valor) && s.valor >= 0 ? { valor: s.valor, moeda: s.moeda } : null;
    medidos[id] = { estado: m.estado, quando: m.quando, saldo };
  }
  return medidos;
}

function vencido(id, anterior, agora) {
  if (!anterior || anterior.estado === "sem-chave") return true;
  const idade = agora - anterior.quando;
  if (idade < 0) return true;
  if (anterior.estado !== "ok") return idade >= FALHA_MS;
  if (id !== "opencode-go") return idade >= SALDO_MS;
  // Chamada que gasta token: uma por dia, na primeira rodada depois das 6h de São Paulo.
  return idade >= DIA_MS || (diaDe(anterior.quando) !== diaDe(agora) && horaDe(agora) >= HORA_DA_CHAMADA);
}

// Mede o que venceu e grava. Nunca lança e nunca devolve nem registra o valor da chave.
export async function medirProvedores({ raiz, ambiente = process.env, buscar = fetch, agora = Date.now(), forcar = false }) {
  const medidos = lerProvedores(raiz);
  for (const { id, modelo } of provedoresDaConfig(raiz)) {
    const conhecido = Object.hasOwn(CONHECIDOS, id) ? CONHECIDOS[id] : null;
    if (!conhecido) continue;
    const chave = ambiente[conhecido.variavel];
    if (typeof chave !== "string" || !chave.trim()) {
      medidos[id] = { estado: "sem-chave", quando: agora, saldo: null };
      continue;
    }
    if (!forcar && !vencido(id, medidos[id], agora)) continue;
    let r;
    try {
      r = await conhecido.medir({ chave: chave.trim(), modelo, buscar, tempoMs: conhecido.tempoMs });
    } catch {
      r = { estado: "sem-resposta", saldo: null };
    }
    medidos[id] = { estado: r.estado, quando: agora, saldo: r.saldo };
  }
  try { gravarAtomico(arquivoDeEstado(raiz), JSON.stringify(medidos)); } catch { /* sem pasta de estado: fica só no retorno */ }
  return medidos;
}

const MOTIVOS = {
  "sem-saldo": "sem saldo ou cota esgotada",
  "chave-recusada": "chave recusada",
  erro: "conferência com erro",
  "sem-resposta": "sem resposta",
  "sem-chave": "chave ausente",
};
const dinheiro = (valor, moeda) => `${moeda === "USD" ? "US$" : "CN¥"} ${valor.toFixed(2)}`;

// O que o painel mostra de cada provedor, só com texto fixo:
//   { id, papel, modelo, estado, falha, saldo, motivo, quando, piso, abaixoDoPiso }
// `estado` é ok, falha, sem-chave ou sem-medicao, e `falha` diz qual foi. `saldo` é
// { valor, moeda } ou null com `motivo`; `quando` é a hora da medição ou null.
export function situacaoDosProvedores(raiz) {
  const medidos = lerProvedores(raiz);
  let pisos;
  try { pisos = lerTetos(raiz).pisoSaldo; } catch { pisos = validarTetos({}).pisoSaldo; }
  return provedoresDaConfig(raiz).map(({ id, papel, ref }) => {
    const m = Object.hasOwn(medidos, id) ? medidos[id] : null;
    const base = { id, papel, modelo: ref };
    if (!Object.hasOwn(CONHECIDOS, id)) return { ...base, estado: "sem-medicao", falha: null, saldo: null, motivo: "provedor sem conferência", quando: null, piso: null, abaixoDoPiso: false };
    if (!m) return { ...base, estado: "sem-medicao", falha: null, saldo: null, motivo: "ainda não medido", quando: null, piso: null, abaixoDoPiso: false };
    const piso = m.saldo ? pisos[m.saldo.moeda] : null;
    return {
      ...base,
      estado: m.estado === "ok" ? "ok" : m.estado === "sem-chave" ? "sem-chave" : "falha",
      falha: m.estado === "ok" || m.estado === "sem-chave" ? null : MOTIVOS[m.estado],
      saldo: m.saldo,
      motivo: m.saldo ? null : m.estado === "ok" ? SEM_SALDO : MOTIVOS[m.estado],
      quando: new Date(m.quando).toISOString(),
      piso,
      abaixoDoPiso: m.saldo !== null && m.saldo.valor < piso,
    };
  });
}

// Problemas no formato do vigia ({ chave, detalhe }), lidos do arquivo. Chave ausente não
// entra: ops/agente/gateway.sh já avisa na subida, e seria um email por dia para sempre.
export function problemasDoProvedor(raiz) {
  try {
    return situacaoDosProvedores(raiz).flatMap((p) => {
      const quem = `provedor ${p.id} (${p.papel})`;
      if (p.estado === "falha") return [{ chave: `provedor:${p.id}`, detalhe: `${quem}: ${p.falha}` }];
      if (p.abaixoDoPiso) return [{ chave: `provedor:${p.id}:piso`, detalhe: `${quem}: saldo em ${dinheiro(p.saldo.valor, p.saldo.moeda)}, abaixo do piso de ${dinheiro(p.piso, p.saldo.moeda)}` }];
      return [];
    });
  } catch {
    return [];
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const i = process.argv.indexOf("--raiz");
  const raiz = resolve(i > 0 && process.argv[i + 1] ? process.argv[i + 1] : raizDoWorkspace());
  await medirProvedores({ raiz, forcar: process.argv.includes("--forcar") });
  console.log(JSON.stringify(situacaoDosProvedores(raiz), null, 2));
  const problemas = problemasDoProvedor(raiz);
  for (const p of problemas) console.error(`ALERTA provedor: ${p.detalhe}`);
  process.exit(problemas.length ? 2 : 0);
}
