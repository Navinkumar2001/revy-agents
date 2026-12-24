#!/usr/bin/env node
// Quanto cada pessoa gastou hoje e os tetos dela. O uso sai do que o OpenClaw grava por
// turno em <estado>/agents/<pessoa>/agent/openclaw-agent.sqlite (tabela transcript_events):
// cada resposta do modelo traz tokens e custo, cada resultado de tool é uma chamada.
// Só números saem daqui: o texto das mensagens é lido para contar e descartado.
//
// Os tetos moram em config/tetos.json: um padrão e a exceção por pessoa. Quem aplica é o
// plugin ops/agente/plugin (roda dentro do gateway) com a guarda criada aqui.
//
// Uso:
//   node ops/operacao/consumo.mjs [--raiz <dir>] [--estado <pasta do OpenClaw>]    imprime o uso de hoje
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bancoPreguicoso, urlDoBanco } from "../comum/banco.mjs";
import { pastaDeEstado, PREAMBULO } from "../aprovacao/crons.mjs";
import { perfilDoOpenClaw } from "../comum/cliente.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { diaDe, registrarErro } from "../comum/erros.mjs";
import { fraseEm } from "../comum/texto.mjs";
import { idiomaDaPessoa } from "../agente/idioma.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { agenteDaEntrada, entradasDasPessoas, pessoaDaEntrada } from "../agente/agentes.mjs";
import { arquivoTetos } from "../comum/caminhos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";

const SLUG = /^[a-z][a-z0-9-]*$/;
const NOME_DE_MODELO = /^[a-z0-9._-]{1,60}$/i;
const DIA_MS = 24 * 60 * 60 * 1000;

// Preço por milhão de tokens, em dólar. ESTIMATIVA: o OpenClaw já grava o custo de cada
// resposta com o catálogo dele, e esta tabela só entra quando ele não gravou.
// opencode-go: deduzido do custo gravado nas sessões desta máquina em 10 out 2026.
// deepseek: tarifa de pico citada em docs/providers/deepseek.md do OpenClaw 2026.9.9.
// O Go é assinatura: o valor é o que o uso consome da cota, não uma cobrança à parte.
export const PRECOS = {
  "opencode-go/deepseek-v4.1-flash": { entrada: 0.15, saida: 0.6, cacheLido: 0.003, cacheGravado: 0 },
  "deepseek/deepseek-flash": { entrada: 0.3, saida: 1.2, cacheLido: 0.006, cacheGravado: 0 },
  "deepseek/deepseek-v4.1-flash": { entrada: 0.3, saida: 1.2, cacheLido: 0.006, cacheGravado: 0 },
  // Claude: tabela da skill claude-api (cache de 6 out 2026). Cache gravado a 1,25x a entrada (5 min);
  // o cache lido do Haiku não está na tabela e foi estimado a 10% da entrada.
  "anthropic/claude-opus-5-5": { entrada: 4, saida: 20, cacheLido: 0.2, cacheGravado: 5 },
  "anthropic/claude-sonnet-5-5": { entrada: 2, saida: 10, cacheLido: 0.2, cacheGravado: 2.5 },
  "anthropic/claude-haiku-5-5": { entrada: 0.1, saida: 0.5, cacheLido: 0.01, cacheGravado: 0.125 },
};

// Padrões medidos nas 24 sessões desta máquina (10 out 2026): turno comum faz 3 chamadas de
// tool (p90 de 9) e custa US$ 0,001; os descontrolados fizeram 29, 38, 50 e 102 e o mais caro
// custou US$ 0,023. 20 chamadas dá o dobro do p90; US$ 0,50 por dia cobre uns 400 turnos comuns.
// claudeUsdPorMes: o teto do Claude escolhido no painel, por pessoa e por mês (spec do banco, seção 6).
export const TETOS_PADRAO = { toolsPorTurno: 20, usdPorDia: 0.5, claudeUsdPorMes: 100 };
export const PISO_PADRAO = { USD: 2, CNY: 15 };

export const FRASE_TETO_DIA = "Seu limite de uso de hoje acabou. Amanhã eu volto a responder.";
export const FRASE_TETO_AGENTE = "Cheguei ao meu limite de gasto de hoje. Libere mais em Ajustes, Agentes, ou fale comigo amanhã.";
export const FRASE_TETO_TOOLS = "Limite de chamadas de tool deste turno atingido. Não chame mais nenhuma tool: responda agora com o que já tem e diga o que faltou.";
// Como o pedido agendado começa (ops/aprovacao/crons.mjs): cron não é barrado pelo teto do dia.
// Lido na hora: crons.mjs -> ... -> modelo.mjs -> consumo.mjs fecha um ciclo, e quem entra por
// crons.mjs chega aqui antes de PREAMBULO existir.
const marcaDeCron = () => PREAMBULO.slice(0, PREAMBULO.indexOf(","));

// Onde o OpenClaw guarda o estado do perfil: o mesmo caminho que ops/agente/gateway.sh monta.
export function estadoDoOpenClaw(ambiente = process.env) {
  const perfil = perfilDoOpenClaw({ env: ambiente });
  return join(homedir(), perfil ? `.openclaw-${perfil}` : ".openclaw");
}

const inteiro = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const valor = (v, max) => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max;

function validarTeto(t, onde) {
  if (!t || typeof t !== "object" || Array.isArray(t)) throw new Error(`tetos: ${onde} deve ser objeto`);
  for (const k of Object.keys(t)) if (!Object.hasOwn(TETOS_PADRAO, k)) throw new Error(`tetos: campo desconhecido em ${onde}: ${k}`);
  if (t.toolsPorTurno !== undefined && !inteiro(t.toolsPorTurno, 1, 200)) throw new Error(`tetos: toolsPorTurno de ${onde} deve ser inteiro de 1 a 200`);
  if (t.usdPorDia !== undefined && !valor(t.usdPorDia, 1000)) throw new Error(`tetos: usdPorDia de ${onde} deve ser número maior que zero`);
  if (t.claudeUsdPorMes !== undefined && !valor(t.claudeUsdPorMes, 100000)) throw new Error(`tetos: claudeUsdPorMes de ${onde} deve ser número maior que zero`);
  return t;
}

// Recusa o arquivo inteiro se uma linha estiver errada: teto pela metade é pior que o padrão.
export function validarTetos(bruto) {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) throw new Error("tetos: o arquivo deve ser um objeto");
  for (const k of Object.keys(bruto)) if (!["padrao", "pessoas", "pisoSaldo", "extras", "agentes", "extrasAgentes"].includes(k)) throw new Error(`tetos: campo desconhecido: ${k}`);
  const padrao = { ...TETOS_PADRAO, ...validarTeto(bruto.padrao ?? {}, "padrao") };
  const pessoas = {};
  const lista = bruto.pessoas ?? {};
  if (typeof lista !== "object" || Array.isArray(lista)) throw new Error("tetos: pessoas deve ser objeto");
  for (const [p, t] of Object.entries(lista)) {
    if (!SLUG.test(p)) throw new Error(`tetos: nome inválido: ${p}`);
    pessoas[p] = { ...validarTeto(t, p) };
  }
  const piso = { ...PISO_PADRAO };
  const pisos = bruto.pisoSaldo ?? {};
  if (typeof pisos !== "object" || Array.isArray(pisos)) throw new Error("tetos: pisoSaldo deve ser objeto");
  for (const [moeda, v] of Object.entries(pisos)) {
    if (!Object.hasOwn(PISO_PADRAO, moeda)) throw new Error(`tetos: moeda desconhecida em pisoSaldo: ${moeda}`);
    if (!(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000)) throw new Error(`tetos: pisoSaldo.${moeda} deve ser número`);
    piso[moeda] = v;
  }
  // "Liberar mais" do painel: um valor a mais no teto do dia, só no dia marcado.
  const extras = {};
  const brutos = bruto.extras ?? {};
  if (typeof brutos !== "object" || Array.isArray(brutos)) throw new Error("tetos: extras deve ser objeto");
  for (const [p, e] of Object.entries(brutos)) {
    if (!SLUG.test(p)) throw new Error(`tetos: nome inválido em extras: ${p}`);
    if (!e || typeof e !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(e.dia ?? "") || !valor(e.usd, 1000)) throw new Error(`tetos: extras.${p} deve ter dia e usd`);
    extras[p] = { dia: e.dia, usd: e.usd };
  }
  // Limite por dia de um agente (Ajustes, Agentes) e o "Liberar mais" dele. Só aparecem quando há algum.
  const porAgente = {};
  for (const [campo, conferir] of [["agentes", (e) => valor(e?.usdPorDia, 1000) && { usdPorDia: e.usdPorDia }], ["extrasAgentes", (e) => /^\d{4}-\d{2}-\d{2}$/.test(e?.dia ?? "") && valor(e.usd, 1000) && { dia: e.dia, usd: e.usd }]]) {
    const linhas = bruto[campo] ?? {};
    if (typeof linhas !== "object" || Array.isArray(linhas)) throw new Error(`tetos: ${campo} deve ser objeto`);
    for (const [a, e] of Object.entries(linhas)) {
      const lido = SLUG.test(a) && conferir(e);
      if (!lido) throw new Error(`tetos: ${campo}.${a} inválido`);
      (porAgente[campo] ??= {})[a] = lido;
    }
  }
  return { padrao, pessoas, pisoSaldo: piso, extras, ...porAgente };
}

// O limite do dia de um agente, já com o que foi liberado hoje. Sem limite: null.
export function tetoDoAgente(tetos, agente, agora = Date.now()) {
  const base = tetos.agentes && Object.hasOwn(tetos.agentes, agente) ? tetos.agentes[agente].usdPorDia : null;
  if (base === null) return null;
  const extra = tetos.extrasAgentes?.[agente], hoje = extra?.dia === diaDe(agora) ? extra.usd : 0;
  return { usdPorDia: Math.round((base + hoje) * 100) / 100, base, ...(hoje && { extraHoje: hoje }) };
}

// Grava o limite do agente (`usd` null tira) ou, com `liberar`, soma um valor só para hoje.
export function definirTetoDoAgente(raiz, agente, { usd, liberar = false }, agora = Date.now()) {
  if (!SLUG.test(agente ?? "")) throw new Error("agente inválido");
  if (usd !== null && !valor(usd, 1000)) throw new Error("valor inválido");
  const arquivo = arquivoTetos(raiz);
  const bruto = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {};
  if (liberar) {
    const dia = diaDe(agora), antes = bruto.extrasAgentes?.[agente]?.dia === dia ? bruto.extrasAgentes[agente].usd : 0;
    bruto.extrasAgentes = { ...bruto.extrasAgentes, [agente]: { dia, usd: Math.round((antes + usd) * 100) / 100 } };
  } else {
    bruto.agentes = { ...bruto.agentes };
    if (usd === null) delete bruto.agentes[agente]; else bruto.agentes[agente] = { usdPorDia: Math.round(usd * 100) / 100 };
    if (bruto.extrasAgentes) delete bruto.extrasAgentes[agente];
  }
  validarTetos(bruto);
  gravarAtomico(arquivo, JSON.stringify(bruto, null, 2) + "\n");
}

// Sem arquivo vale o padrão. Arquivo inválido lança: quem chama decide (a guarda cai no padrão).
export function lerTetos(raiz) {
  const arquivo = arquivoTetos(raiz);
  return validarTetos(existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {});
}

export function tetoDe(tetos, pessoa, agora = Date.now()) {
  const teto = { ...tetos.padrao, ...(Object.hasOwn(tetos.pessoas, pessoa) ? tetos.pessoas[pessoa] : {}) };
  const extra = Object.hasOwn(tetos.extras ?? {}, pessoa) ? tetos.extras[pessoa] : null;
  if (extra && extra.dia === diaDe(agora)) { teto.extraHoje = extra.usd; teto.usdPorDia = Math.round((teto.usdPorDia + extra.usd) * 100) / 100; }
  return teto;
}

// Liberar mais para uma pessoa: "hoje" soma ao extra do dia; "teto" troca o teto diário dela de vez.
export function liberarMais(raiz, pessoa, { modo, usd }, agora = Date.now()) {
  if (!SLUG.test(pessoa ?? "")) throw new Error("pessoa inválida");
  if (!valor(usd, 1000)) throw new Error("valor inválido");
  const arquivo = arquivoTetos(raiz);
  const bruto = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {};
  if (modo === "hoje") {
    const dia = diaDe(agora), antes = bruto.extras?.[pessoa]?.dia === dia ? bruto.extras[pessoa].usd : 0;
    bruto.extras = { ...(bruto.extras ?? {}), [pessoa]: { dia, usd: Math.round((antes + usd) * 100) / 100 } };
  } else if (modo === "teto") bruto.pessoas = { ...(bruto.pessoas ?? {}), [pessoa]: { ...(bruto.pessoas?.[pessoa] ?? {}), usdPorDia: Math.round(usd * 100) / 100 } };
  else throw new Error("modo inválido");
  validarTetos(bruto);
  gravarAtomico(arquivo, JSON.stringify(bruto, null, 2) + "\n");
  return tetoDe(validarTetos(bruto), pessoa, agora);
}

const numero = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const ZERO = () => ({ tokensEntrada: 0, tokensSaida: 0, tokensCache: 0, custoUsd: 0, chamadasModelo: 0, chamadasTool: 0, turnos: 0, semPreco: 0 });
const CAMPOS = Object.keys(ZERO());
// Os modelos de uma sessão no diário: só nome válido e números, o que veio de fora não passa.
const modelosValidos = (m) => Object.entries(m && typeof m === "object" ? m : {}).filter(([nome, v]) => /^[a-z0-9._-]{1,60}\/[a-z0-9._-]{1,60}$/i.test(nome) && v && typeof v === "object").map(([nome, v]) => [nome, { usd: numero(v.usd), respostas: numero(v.respostas) }]);
// Duas leituras do mesmo dia: fica o maior de cada modelo, como nos outros campos da sessão.
function juntarModelos(antes, agora) {
  const saida = Object.fromEntries(modelosValidos(antes));
  for (const [m, v] of modelosValidos(agora)) saida[m] = { usd: Math.max(saida[m]?.usd ?? 0, v.usd), respostas: Math.max(saida[m]?.respostas ?? 0, v.respostas) };
  return saida;
}

function custoPelaTabela(modelo, u) {
  const p = Object.hasOwn(PRECOS, modelo) ? PRECOS[modelo] : null;
  if (!p) return null;
  return (numero(u.input) * p.entrada + numero(u.output) * p.saida + numero(u.cacheRead) * p.cacheLido + numero(u.cacheWrite) * p.cacheGravado) / 1e6;
}
// Custo de uma chamada ao modelo (o `usage` de uma mensagem do transcript). O do OpenClaw vale quando
// existe; zero com tokens é modelo sem preço no catálogo dele. Null quando nem a tabela tem preço.
export const custoDaChamada = (modelo, u) => numero(u?.cost?.total) || custoPelaTabela(modelo, u ?? {});

// Soma o dia de `agora` (São Paulo) de um perfil, por sessão. `abrir` e `descomprimir` vêm de
// node:sqlite e node:zlib; evento que não dá para ler conta em `ilegiveis` e não derruba a soma.
function somarPerfil(arquivo, { agora, abrir, descomprimir }) {
  const hoje = diaDe(agora);
  const sessoes = {};
  let ultimo = null;
  let ilegiveis = 0;
  const db = abrir(arquivo);
  try {
    const linhas = db.prepare("select session_id, event_json, event_zstd, created_at from transcript_events where created_at >= ? order by created_at").all(agora - DIA_MS - 60 * 60 * 1000);
    const turnos = {};
    for (const l of linhas) {
      if (!Number.isFinite(l.created_at) || diaDe(l.created_at) !== hoje || typeof l.session_id !== "string") continue;
      let m;
      try {
        m = JSON.parse(l.event_json ?? descomprimir(l.event_zstd).toString("utf8")).message;
      } catch {
        ilegiveis++;
        continue;
      }
      if (!m || typeof m !== "object") continue;
      const s = (sessoes[l.session_id] ??= ZERO());
      if (m.role === "toolResult") s.chamadasTool++;
      if (m.role !== "assistant") continue;
      const u = m.usage && typeof m.usage === "object" ? m.usage : {};
      const modelo = NOME_DE_MODELO.test(m.provider ?? "") && NOME_DE_MODELO.test(m.model ?? "") ? `${m.provider}/${m.model}` : null;
      s.chamadasModelo++;
      s.tokensEntrada += numero(u.input);
      s.tokensSaida += numero(u.output);
      s.tokensCache += numero(u.cacheRead) + numero(u.cacheWrite);
      const custo = custoDaChamada(modelo, u);
      if (custo === null) s.semPreco++;
      else s.custoUsd += custo;
      // Quanto de cada modelo: o Consumo e o Meu perfil mostram por pessoa.
      if (modelo) { const mm = ((s.modelos ??= {})[modelo] ??= { usd: 0, respostas: 0 }); mm.usd += custo ?? 0; mm.respostas++; }
      const run = m.__openclaw?.runId;
      if (typeof run === "string" && !(turnos[l.session_id] ??= new Set()).has(run)) {
        turnos[l.session_id].add(run);
        s.turnos++;
      }
      if (modelo && (!ultimo || l.created_at >= ultimo.quando)) ultimo = { modelo, quando: l.created_at };
    }
  } finally {
    db.close();
  }
  return { sessoes, ultimo, ilegiveis };
}

// pastaDeEstado chama o git a cada vez, e o painel passa por aqui a cada 5 segundos: guarda por raiz.
const pastas = new Map();
export function pastaDoBrain(raiz) {
  if (!pastas.has(raiz)) pastas.set(raiz, pastaDeEstado(raiz));
  return pastas.get(raiz);
}

// Onde fica o diário do dia: a tabela consumo_dia do banco. Sem banco configurado (testes, máquina
// sem Postgres), só na memória do processo. Banco fora do ar: lê vazio e não grava; nada vai para arquivo.
export function diarioNoBanco(abrirBanco) {
  return {
    async ler(dia) {
      const { rows } = await (await abrirBanco()).consultar("select quando, pessoas from consumo_dia where dia = $1", [dia]);
      return rows[0] ? { dia, quando: Number(rows[0].quando), pessoas: rows[0].pessoas } : null;
    },
    async gravar(d) {
      await (await abrirBanco()).consultar(
        "insert into consumo_dia (dia, quando, pessoas) values ($1, $2, $3) on conflict (dia) do update set quando = excluded.quando, pessoas = excluded.pessoas",
        [d.dia, d.quando, JSON.stringify(d.pessoas)],
      );
    },
  };
}
export function diarioEmMemoria() {
  let guardado = null;
  return {
    async ler(dia) { return guardado?.dia === dia ? structuredClone(guardado) : null; },
    async gravar(d) { guardado = structuredClone(d); },
  };
}
const diarios = new Map();
export function diarioDe(raiz) {
  const chave = resolve(raiz);
  if (!diarios.has(chave)) diarios.set(chave, urlDoBanco({ raiz }) ? diarioNoBanco(bancoPreguicoso({ raiz })) : diarioEmMemoria());
  return diarios.get(chave);
}

// O uso de hoje por pessoa. O OpenClaw apaga e compacta transcrição, então o que já foi
// contado fica num diário (diarioDe), por sessão, e só cresce durante o dia. Leitura com menos
// de `maxIdadeMs` devolve o diário sem abrir o sqlite do OpenClaw.
// Nunca lança: perfil sem leitura entra em `falhas` e os outros seguem.
export async function usoDoDia({ raiz, estado, pessoas, agora = Date.now(), maxIdadeMs = 30_000, diario: diarioDado = null }) {
  const hoje = diaDe(agora);
  const guarda = diarioDado ?? (raiz ? diarioDe(raiz) : null);
  const lido = guarda ? await guarda.ler(hoje).catch(() => null) : null;
  const diario = lido && lido.pessoas && typeof lido.pessoas === "object" ? lido : { dia: hoje, quando: 0, pessoas: {} };
  const nomes = pessoas.filter((p) => typeof p === "string" && SLUG.test(p));
  // O diário é por entrada do gateway (a Revy e cada pessoa--agente); a soma por pessoa vem no fim.
  const entradas = entradasDasPessoas(nomes, estado ?? "");
  const falhasDe = new Set();
  const fresco = agora - diario.quando < maxIdadeMs && agora >= diario.quando && entradas.every((p) => Object.hasOwn(diario.pessoas, p));
  if (!fresco) {
    let sqlite, zlib;
    try {
      sqlite = await import("node:sqlite");
      zlib = await import("node:zlib");
    } catch {
      return { dia: hoje, quando: null, motivo: "este Node não lê o banco do OpenClaw", pessoas: {}, ultimo: null, falhas: nomes };
    }
    const opcoes = { agora, abrir: (a) => new sqlite.DatabaseSync(a, { readOnly: true }), descomprimir: zlib.zstdDecompressSync };
    for (const p of entradas) {
      const arquivo = join(estado, "agents", p, "agent", "openclaw-agent.sqlite");
      const anterior = Object.hasOwn(diario.pessoas, p) ? diario.pessoas[p] : { sessoes: {}, ultimo: null };
      // Perfil que nunca conversou não tem banco: uso zero, não falha.
      if (!existsSync(arquivo)) { diario.pessoas[p] = anterior; continue; }
      try {
        const lido = somarPerfil(arquivo, opcoes);
        const sessoes = { ...anterior.sessoes };
        for (const [id, s] of Object.entries(lido.sessoes)) {
          const antes = Object.hasOwn(sessoes, id) ? sessoes[id] : ZERO();
          sessoes[id] = { ...Object.fromEntries(CAMPOS.map((c) => [c, Math.max(numero(antes[c]), s[c])])), modelos: juntarModelos(antes.modelos, s.modelos) };
        }
        const ultimo = [anterior.ultimo, lido.ultimo].filter(Boolean).sort((a, b) => b.quando - a.quando)[0] ?? null;
        diario.pessoas[p] = { sessoes, ultimo, ...(lido.ilegiveis ? { ilegiveis: lido.ilegiveis } : {}) };
      } catch {
        falhasDe.add(pessoaDaEntrada(p));
        diario.pessoas[p] = anterior;
      }
    }
    diario.quando = agora;
    // Sem diário: a próxima leitura refaz a conta.
    await guarda?.gravar(diario).catch(() => {});
  }
  const porPessoa = {};
  let ultimo = null;
  for (const p of nomes) {
    const soma = ZERO();
    const porModelo = {};
    for (const e of entradas.filter((x) => pessoaDaEntrada(x) === p)) {
      const d = Object.hasOwn(diario.pessoas, e) ? diario.pessoas[e] : { sessoes: {}, ultimo: null };
      for (const s of Object.values(d.sessoes ?? {})) {
        for (const c of CAMPOS) soma[c] += numero(s?.[c]);
        for (const [m, v] of modelosValidos(s?.modelos)) { const t = (porModelo[m] ??= { usd: 0, respostas: 0 }); t.usd += v.usd; t.respostas += v.respostas; }
      }
      const u = d.ultimo;
      if (u && typeof u.modelo === "string" && Number.isFinite(u.quando) && (!ultimo || u.quando > ultimo.quando)) ultimo = { modelo: u.modelo, quando: u.quando };
    }
    porPessoa[p] = { ...soma, porModelo };
  }
  // O gasto de hoje por agente, somando as pessoas: é o que o limite por agente olha.
  const porAgente = {};
  for (const e of entradas) {
    for (const s of Object.values(diario.pessoas[e]?.sessoes ?? {})) porAgente[agenteDaEntrada(e)] = (porAgente[agenteDaEntrada(e)] ?? 0) + numero(s?.custoUsd);
  }
  return { dia: hoje, quando: diario.quando, motivo: null, agentes: porAgente, pessoas: porPessoa, ultimo, falhas: [...falhasDe] };
}

// A guarda que o plugin do gateway chama. `antesDaResposta` roda antes de o modelo ser chamado
// e `antesDaTool` antes de cada tool. Qualquer falha de leitura deixa passar: medidor quebrado
// não pode calar o escritório.
export function criarGuarda({ raiz, estado = estadoDoOpenClaw(), agora = () => Date.now(), maxIdadeMs = 10_000, diario = null }) {
  const porTurno = new Map();
  const tetos = () => {
    try { return lerTetos(raiz); } catch { return validarTetos({}); }
  };
  return {
    async antesDaResposta({ agentId: entrada, corpo }) {
      try {
        // A entrada do gateway é a pessoa ou pessoa--agente; o teto e o gasto são da pessoa.
        const agentId = typeof entrada === "string" ? pessoaDaEntrada(entrada) : entrada;
        const pessoas = lerPessoas(raiz);
        if (typeof agentId !== "string" || !Object.hasOwn(pessoas, agentId)) return undefined;
        // O limite do agente vale para qualquer pessoa, o dono também: foi ele quem pôs. A rotina segue.
        const agente = agenteDaEntrada(String(entrada)), doAgente = tetoDoAgente(tetos(), agente, agora());
        if (doAgente && !(typeof corpo === "string" && corpo.includes(marcaDeCron()))) {
          const gasto = (await usoDoDia({ raiz, estado, pessoas: Object.keys(pessoas), agora: agora(), maxIdadeMs, diario })).agentes?.[agente] ?? 0;
          if (gasto >= doAgente.usdPorDia) {
            registrarErro(raiz, { pessoa: agentId, origem: "agente", tipo: "teto-dia", frase: "limite de gasto do dia atingido", agora: agora(), unico: true });
            return { handled: true, reply: { text: fraseEm(idiomaDaPessoa(raiz, agentId), FRASE_TETO_AGENTE) } };
          }
        }
        // O dono é contado, nunca bloqueado.
        if (pessoas[agentId].dono === true) return undefined;
        // Cron roda sempre: o teto do dia corta a conversa, não a rotina do escritório.
        if (typeof corpo === "string" && corpo.includes(marcaDeCron())) return undefined;
        const uso = await usoDoDia({ raiz, estado, pessoas: [agentId], agora: agora(), maxIdadeMs, diario });
        const teto = tetoDe(tetos(), agentId).usdPorDia;
        if (!(uso.pessoas[agentId]?.custoUsd >= teto)) return undefined;
        registrarErro(raiz, { pessoa: agentId, origem: "agente", tipo: "teto-dia", frase: "limite de gasto do dia atingido", agora: agora(), unico: true });
        return { handled: true, reply: { text: fraseEm(idiomaDaPessoa(raiz, agentId), FRASE_TETO_DIA) } };
      } catch {
        return undefined;
      }
    },
    antesDaTool({ agentId: entrada, runId, toolName }) {
      try {
        const agentId = typeof entrada === "string" ? pessoaDaEntrada(entrada) : entrada;
        if (typeof agentId !== "string" || !SLUG.test(agentId) || typeof runId !== "string" || !runId) return undefined;
        // No modo directory a tool de MCP vem embrulhada: o tool_call passa por aqui e a tool que
        // ele chama passa de novo. Contar os dois cortava o turno na metade das chamadas reais.
        if (toolName === "tool_call") return undefined;
        const n = (porTurno.get(runId) ?? 0) + 1;
        porTurno.set(runId, n);
        // Turno acabado não avisa: os mais antigos saem quando o mapa cresce.
        if (porTurno.size > 500) porTurno.delete(porTurno.keys().next().value);
        const teto = tetoDe(tetos(), agentId).toolsPorTurno;
        if (n <= teto) return undefined;
        if (n === teto + 1) registrarErro(raiz, { pessoa: agentId, origem: "agente", tipo: "teto-tools", frase: "limite de chamadas de tool do turno atingido", agora: agora() });
        return { block: true, blockReason: FRASE_TETO_TOOLS };
      } catch {
        return undefined;
      }
    },
    fimDoTurno({ runId }) {
      porTurno.delete(runId);
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (nome) => {
    const i = process.argv.indexOf(nome);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const raiz = resolve(arg("--raiz") ?? raizDoWorkspace());
  const pessoas = lerPessoas(raiz);
  const tetos = lerTetos(raiz);
  const uso = await usoDoDia({ raiz, estado: arg("--estado") ?? estadoDoOpenClaw(), pessoas: Object.keys(pessoas), maxIdadeMs: 0 });
  console.log(JSON.stringify({ ...uso, tetos: Object.fromEntries(Object.keys(pessoas).map((p) => [p, tetoDe(tetos, p)])) }, null, 2));
}
