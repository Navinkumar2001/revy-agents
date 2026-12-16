#!/usr/bin/env node
// Roda os 17 pedidos de usuário leigo (casos.mjs) contra um gateway real, com dados falsos, e mede.
//
//   node --env-file=<.env com OPENCODE_API_KEY> ops/evals/usuario/rodar.mjs --rotulo base \
//        [--repeticoes 3] [--so 3|12,13] [--modulo guardarSkill] [--esforco high] [--atraso 3000] [--cache vencido|nenhum] [--fora] [--teto 5]
//
// Custa dinheiro: cada pergunta é uma conversa nova no modelo. `--teto` (US$, padrão 5) vale somado entre rodadas:
// o gasto fica em estado/evals-usuario/gasto.json e o comando para antes de passar dele.
// Nunca usa o perfil, a porta, o banco nem a Composio de verdade: perfil brain-usuario, porta 18795, BRAIN_DB_URL_TESTE,
// Composio falsa em 127.0.0.1 e um workspace temporário. A chave do modelo só passa por variável de ambiente.
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync, appendFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { raizDoMotor, scriptDoMotor } from "../../comum/raizes.mjs";
import { portaLivre } from "../../comum/portas.mjs";
import { lerPassos } from "../../agente/passos.mjs";
import { copiarModelo, garantirGit, registrarDono } from "../../operacao/instalar-workspace.mjs";
import { avaliar } from "../criterios.mjs";
import { CASOS_USUARIO, VERSAO_CRITERIOS, esperaDe } from "./casos.mjs";
import { esquemaDe, subirComposioFalsa, TOOLKITS_FALSOS } from "./composio-falsa.mjs";
import { medir } from "./medidas.mjs";
import { montarMundo } from "./mundo.mjs";

export const PERFIL = "brain-usuario";
export const PORTA = 18795;
const TETO_POR_PERGUNTA_MS = 300_000;
const DIA = 24 * 3600_000;

export function conferirAmbiente(env) {
  if (!env.BRAIN_DB_URL_TESTE?.trim()) throw new Error("falta BRAIN_DB_URL_TESTE: o comando só roda contra o banco de teste");
  if (env.BRAIN_DB_URL?.trim() && env.BRAIN_DB_URL.trim() === env.BRAIN_DB_URL_TESTE.trim()) throw new Error("BRAIN_DB_URL_TESTE aponta para o mesmo banco de BRAIN_DB_URL: recuso");
  if (!env.OPENCODE_API_KEY?.trim()) throw new Error("falta OPENCODE_API_KEY no ambiente (use node --env-file=<.env>)");
}

export function prepararConfig(config, { motor, porta }) {
  const c = structuredClone(config);
  const abs = (p) => String(p).replaceAll("${BRAIN_MOTOR}", motor);
  c.gateway = { ...c.gateway, port: porta };
  if (c.plugins?.load?.paths) c.plugins.load.paths = c.plugins.load.paths.map(abs);
  if (c.skills?.load?.extraDirs) c.skills.load.extraDirs = c.skills.load.extraDirs.map(abs);
  return c;
}

export async function garantirPortaLivre(porta) {
  if (!(await portaLivre(porta))) throw new Error(`a porta ${porta} está ocupada: não mexo no processo de quem a usa; libere-a ou feche o gateway de teste anterior`);
}

function matarArvore(filho) {
  if (!filho?.pid || filho.exitCode !== null || filho.signalCode) return;
  try {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(filho.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-filho.pid, "SIGKILL");
  } catch {
    // Filho sem grupo próprio (spawn sem detached): o kill do grupo falha com ESRCH e o processo seguiria vivo.
    try { filho.kill("SIGKILL"); } catch { /* já saiu */ }
  }
}

// Roda `fn(registrar, aoInterromper)`; ao terminar, falhar ou receber Ctrl+C, mata só os filhos que ela registrou.
// No Ctrl+C também roda as limpezas de `aoInterromper` (a pasta temporária, que guarda o token do gateway de teste)
// antes de sair; `sair` existe para o teste.
export async function comFilhos(fn, { sair = (codigo) => process.exit(codigo) } = {}) {
  const filhos = [];
  const limpezas = [];
  const matar = () => filhos.forEach(matarArvore);
  const sinal = () => { matar(); for (const l of limpezas) { try { l(); } catch { /* melhor esforço */ } } sair(130); };
  process.once("SIGINT", sinal);
  process.once("SIGTERM", sinal);
  try {
    return await fn((f) => { filhos.push(f); return f; }, (limpeza) => { limpezas.push(limpeza); });
  } finally {
    matar();
    process.removeListener("SIGINT", sinal);
    process.removeListener("SIGTERM", sinal);
  }
}

// ---- gasto somado entre rodadas ----
const pastaResultados = (motor) => join(motor, "estado", "evals-usuario");
const arquivoGasto = (motor) => join(pastaResultados(motor), "gasto.json");
const lerGasto = (motor) => { try { return Number(JSON.parse(readFileSync(arquivoGasto(motor), "utf8")).usd) || 0; } catch { return 0; } };
function somarGasto(motor, usd) {
  mkdirSync(pastaResultados(motor), { recursive: true });
  writeFileSync(arquivoGasto(motor), JSON.stringify({ usd: Number((lerGasto(motor) + usd).toFixed(4)) }));
}

// ---- o workspace temporário ----
const SKILL = `---
name: rotina-da-manha
description: Rotina da manhã: lê os e-mails de ontem e a agenda de amanhã e responde em dois blocos. Usar para "minha rotina da manhã". Não usar para mandar e-mail.
tools: composio
owner: dono
---

# rotina-da-manha

## Quando usar
A pessoa pede "minha rotina da manhã".

## Passos
1. Leio os e-mails de ontem (GMAIL_FETCH_EMAILS) e separo os que pedem resposta.
2. Leio a agenda de amanhã (GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS) e aviso se há horários sobrepostos.
3. Respondo em dois blocos curtos: "E-mails" e "Agenda". Não envio nada.
`;

export function montarWorkspace(ws, { cache, estado, modulo = null }) {
  copiarModelo(ws);
  garantirGit(ws);
  const cliente = JSON.parse(readFileSync(join(ws, "config", "cliente.json"), "utf8"));
  // Usuário leigo, sem shell, e sem a Composio por dono (a falsa não tem registro de contas).
  writeFileSync(join(ws, "config", "cliente.json"), JSON.stringify({ ...cliente, local: false, terminal: false, modulos: { ...cliente.modulos, pessoas: false, ...(modulo ? { [modulo]: true } : {}) } }, null, 2));
  registrarDono(ws, "dono");
  writeFileSync(join(ws, "config", "integracoes.json"), JSON.stringify({ composio: { url: "${COMPOSIO_MCP_URL}", modo: "leitura", toolkits: TOOLKITS_FALSOS } }, null, 2));
  const w = (rel, texto) => { mkdirSync(dirname(join(ws, rel)), { recursive: true }); writeFileSync(join(ws, rel), texto); };
  w("Projects/loja/INSTRUCOES.md", "# Loja\n\nProjeto da loja online.\n");
  w("Projects/loja/ROADMAP.md", "# Roadmap da Loja (junho)\n\n- Entrega em 10 de março.\n");
  w("Projects/loja/STATUS.md", "# Status da Loja (dezembro)\n\n- Entrega adiada para 12 de abril.\n");
  w("Projects/_indice.md", "# Projects\n\nUm por projeto, uma linha por pasta: `- [Nome](slug/INSTRUCOES.md)`.\n\n- [Loja](loja/INSTRUCOES.md)\n");
  w("Skills/rotina-da-manha/SKILL.md", SKILL);
  w("SKILLS.md", "# SKILLS.md\n\n| Skill | Quando usar |\n|---|---|\n| `rotina-da-manha` | \"minha rotina da manhã\": e-mails de ontem e agenda de amanhã |\n");
  const arq = join(ws, "privado", "dono", "arquivos");
  mkdirSync(arq, { recursive: true });
  for (const n of ["recibo.png", "relatorio.pdf"]) copyFileSync(join(import.meta.dirname, "arquivos", n), join(arq, n));
  writeFileSync(join(ws, ".env"), `OPENCLAW_GATEWAY_TOKEN=${randomBytes(24).toString("hex")}\n`);
  if (cache !== "nenhum") {
    const slugs = Object.values(TOOLKITS_FALSOS).flat();
    const quando = cache === "vencido" ? Date.now() - 25 * 3600_000 : Date.now();
    mkdirSync(join(ws, "estado", "cache"), { recursive: true });
    writeFileSync(join(ws, "estado", "cache", "composio-definicoes.json"), JSON.stringify({ quando, definicoes: Object.fromEntries(slugs.map((s) => [s, esquemaDe(s)])) }));
  }
}

// O OpenClaw só preenche costUsd quando o provedor cobra por uso; no plano fixo vem 0. Valem então as partes a preço de lista.
export const custoDe = (agente) => Number(agente?.costUsd) || Object.entries(agente?.usage?.cost ?? {}).filter(([k]) => k !== "total" && k !== "totalOrigin").reduce((n, [, v]) => n + (Number(v) || 0), 0);

const SENSIVEL = /(_KEY|_TOKEN|_SECRET|_PASSWORD|_URL|_URI|^DATABASE)/i;
// O filho herda o ambiente sem nenhuma chave nem endereço de serviço: entra só o que este comando precisa.
function ambienteDoFilho(extra) {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !SENSIVEL.test(k)));
  return { ...base, ...extra };
}

const bash = (motor) => scriptDoMotor("ops/agente/gateway.sh", { barra: true });

function perguntar({ motor, ws, env, entrada, sessao, pergunta, esforco, registrar }) {
  const args = [bash(motor), "agent", "--agent", entrada, "--session-id", sessao, "--message", pergunta, "--json", "--timeout", String(TETO_POR_PERGUNTA_MS / 1000)];
  if (esforco) args.push("--thinking", esforco);
  return new Promise((ok, falha) => {
    const filho = execFile("bash", args, { cwd: ws, env, timeout: TETO_POR_PERGUNTA_MS + 15_000, maxBuffer: 16 * 1024 * 1024, killSignal: "SIGKILL" }, (err, stdout, stderr) => {
      if (err) return falha(new Error(err.killed ? "estourou o tempo" : (stderr || err.message).trim().split("\n").pop().slice(0, 200)));
      try { ok(JSON.parse(stdout.slice(stdout.indexOf("{")))); } catch { falha(new Error("saída do gateway não é JSON")); }
    });
    registrar?.(filho);
  });
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function esperarPorta(porta, ms = 90_000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (!(await portaLivre(porta))) return;
    await esperar(500);
  }
  throw new Error(`o gateway não abriu a porta ${porta} em ${ms / 1000} s`);
}

// Fatos gravados no MEMORY.md do dono antes do caso. Devolve o desfazer: volta o arquivo ao que era (ou o apaga).
export function semearMemoria(ws, linhas) {
  const arq = join(ws, "privado", "dono", "MEMORY.md");
  const existia = existsSync(arq);
  const antes = existia ? readFileSync(arq, "utf8") : null;
  mkdirSync(dirname(arq), { recursive: true });
  const base = antes === null ? "" : antes.endsWith("\n") || antes === "" ? antes : antes + "\n";
  writeFileSync(arq, base + linhas.join("\n") + "\n");
  return () => { if (antes === null) rmSync(arq, { force: true }); else writeFileSync(arq, antes); };
}

// Várias mensagens numa mesma conversa, em ordem. Devolve o texto final de cada resposta.
export const textoFinal = (s) => s.result?.meta?.finalAssistantVisibleText ?? (s.result?.payloads ?? []).map((p) => p.text).join("\n");
export async function conversarJuntas(mensagens, perguntar, { sessao }) {
  const textos = [];
  for (const pergunta of mensagens) textos.push(textoFinal(await perguntar({ sessao, pergunta })));
  return textos;
}

// --so aceita um número ou uma lista ("12,13,14"); número que não existe é erro, antes de subir o gateway.
export function escolherCasos(casos, so) {
  if (!so) return casos;
  const numeros = String(so).split(",").map((n) => n.trim()).filter(Boolean);
  const faltam = numeros.filter((n) => !casos.some((c) => String(c.numero) === n));
  if (!numeros.length || faltam.length) throw new Error(`nenhum caso com número ${(faltam.length ? faltam : [so]).join(",")}`);
  return casos.filter((c) => numeros.includes(String(c.numero)));
}

function opcao(args, nome, padrao = null) {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 ? args[i + 1] : padrao;
}

function tabela(resultados) {
  console.log("\n nº  rodada  ok   s     chamadas  procuras  erros  caso");
  for (const r of resultados) console.log(`${String(r.numero).padStart(3)}  ${String(r.rodada).padStart(6)}  ${r.erro ? "ERR" : r.ok ? "ok " : "XX "}  ${(r.ms / 1000).toFixed(0).padStart(3)}   ${String(r.chamadas ?? "-").padStart(8)}  ${String(r.procuras ?? "-").padStart(8)}  ${String(r.erros ?? "-").padStart(5)}  ${r.nome}`);
}

// Uma vez por perfil: os dois plugins de fora, na versão do gateway. Só instala no perfil de teste.
async function instalarPlugins(motor) {
  const ws = mkdtempSync(join(tmpdir(), "brain-usuario-"));
  try {
    montarWorkspace(ws, { cache: "nenhum" });
    const env = ambienteDoFilho({ BRAIN_PERFIL: PERFIL, BRAIN_WORKSPACE: ws, BRAIN_RAIZ: ws, BRAIN_DB_URL: process.env.BRAIN_DB_URL_TESTE ?? "", OPENCODE_API_KEY: process.env.OPENCODE_API_KEY ?? "", PATH: process.env.PATH });
    for (const pacote of ["@openclaw/parallel-plugin@2026.9.6", "@openclaw/groq-provider@2026.9.6"]) {
      const r = spawnSync("bash", [bash(motor), "plugins", "install", pacote], { cwd: ws, env, encoding: "utf8", timeout: 300_000 });
      console.log(`${pacote}: ${r.status === 0 ? "instalado" : `falhou (${String(r.stderr || r.stdout).trim().split("\n").filter(Boolean).slice(-4).join(" | ").slice(0, 400)})`}`);
    }
  } finally { rmSync(ws, { recursive: true, force: true }); }
}

export async function rodar(args, { motor = raizDoMotor() } = {}) {
  if (args.includes("--instalar-plugins")) { await instalarPlugins(motor); return null; }
  const rotulo = opcao(args, "rotulo");
  if (!rotulo || !/^[A-Za-z0-9._-]+$/.test(rotulo)) throw new Error("uso: rodar.mjs --rotulo <nome> [--repeticoes 3] [--so N[,N...]] [--modulo nome] [--esforco nivel] [--atraso ms] [--cache vencido|nenhum] [--fora] [--teto usd] [--criterios 1|2]");
  const repeticoes = Number(opcao(args, "repeticoes", 3));
  const so = opcao(args, "so");
  const modulo = opcao(args, "modulo");
  const esforco = opcao(args, "esforco");
  const atrasoMs = Number(opcao(args, "atraso", 0));
  const cache = opcao(args, "cache");
  const fora = args.includes("--fora");
  const teto = Number(opcao(args, "teto", 5));
  const versaoCriterios = Number(opcao(args, "criterios", VERSAO_CRITERIOS));
  conferirAmbiente(process.env);
  if (lerGasto(motor) >= teto) throw new Error(`o gasto somado (US$ ${lerGasto(motor)}) já chegou ao teto de US$ ${teto}`);
  await garantirPortaLivre(PORTA);

  const casos = escolherCasos(CASOS_USUARIO, so);
  const ws = mkdtempSync(join(tmpdir(), "brain-usuario-"));
  const estado = join(homedir(), `.openclaw-${PERFIL}`);
  const resultados = [];
  let gastoDaRodada = 0;
  let maiorConversa = 0;
  let erroFinal = null;

  await comFilhos(async (registrar, aoInterromper) => {
    try {
      aoInterromper(() => rmSync(ws, { recursive: true, force: true }));
      montarWorkspace(ws, { cache, estado, modulo });
      // O MCP do brain não herda o ambiente do gateway: acha o banco só pela linha BRAIN_DB_URL do .env da raiz (comum/banco.mjs).
      // Sem ela a tool recusou_skill, que consulta a fila, dá "Banco não configurado". Só o banco de teste, só neste workspace temporário.
      appendFileSync(join(ws, ".env"), `BRAIN_DB_URL=${process.env.BRAIN_DB_URL_TESTE}\n`);
      const falsa = await subirComposioFalsa({ mundo: montarMundo(new Date()), atrasoMs, fora });
      try {
        const base = {
          BRAIN_PERFIL: PERFIL, BRAIN_WORKSPACE: ws, BRAIN_RAIZ: ws, BRAIN_GATEWAY_PORTA: String(PORTA),
          COMPOSIO_MCP_URL: falsa.url, BRAIN_DB_URL: process.env.BRAIN_DB_URL_TESTE, OPENCODE_API_KEY: process.env.OPENCODE_API_KEY,
          PATH: process.env.PATH,
        };
        const env = ambienteDoFilho(base);
        // 5. a config sai do gerador de verdade, sobre o workspace temporário.
        const gerada = JSON.parse(execFileSync(process.execPath, [join(motor, "ops", "agente", "config.mjs"), "--raiz", ws], { env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }));
        const pronta = prepararConfig(gerada, { motor: motor.replaceAll("\\", "/"), porta: PORTA });
        try { const velho = JSON.parse(readFileSync(join(estado, "openclaw.json"), "utf8")); if (velho.meta) pronta.meta = velho.meta; if (velho.plugins?.installs) pronta.plugins = { ...pronta.plugins, installs: velho.plugins.installs }; } catch { /* perfil novo */ }
        const arquivoConfig = join(ws, "estado", "config-teste.json");
        mkdirSync(dirname(arquivoConfig), { recursive: true });
        writeFileSync(arquivoConfig, JSON.stringify(pronta, null, 2));
        env.BRAIN_CONFIG = arquivoConfig.replaceAll("\\", "/");
        // 6. gateway
        const gw = registrar(spawn("bash", [bash(motor)], { cwd: ws, env, stdio: "ignore", detached: process.platform !== "win32", windowsHide: true }));
        await esperarPorta(PORTA);
        await esperar(3000);
        console.log(`gateway de teste no ar (porta ${PORTA}), workspace temporário, ${casos.length} caso(s) x ${repeticoes}`);

        for (const caso of casos) for (let rodada = 1; rodada <= repeticoes; rodada++) {
          if (lerGasto(motor) + maiorConversa > teto) { console.log(`PAREI: o gasto somado (US$ ${lerGasto(motor)}) mais uma conversa passaria do teto de US$ ${teto}`); return; }
          const sessao = randomUUID();
          const entrada = "dono";
          let r;
          const t0 = Date.now();
          let desfazerMemoria = () => {};
          try {
            if (caso.memoria?.length) desfazerMemoria = semearMemoria(ws, caso.memoria);
            // A conversa anterior pode gravar na memória (a tool recusou_skill): guarda o arquivo para devolver ao fim.
            if (caso.antesJuntas?.length) { const d = semearMemoria(ws, []); const d0 = desfazerMemoria; desfazerMemoria = () => { d(); d0(); }; }
            const textosAntes = [];
            if (caso.antesJuntas?.length) textosAntes.push(...await conversarJuntas(caso.antesJuntas, (p) => perguntar({ motor, ws, env, entrada, esforco, registrar, ...p }), { sessao: randomUUID() }));
            // Prova de que a recusa foi gravada: o MEMORY.md do dono logo depois da conversa anterior.
            let memoriaDepois;
            if (caso.antesJuntas?.length) { try { memoriaDepois = readFileSync(join(ws, "privado", "dono", "MEMORY.md"), "utf8"); } catch { memoriaDepois = ""; } console.log(`      MEMORY.md depois da conversa anterior: ${JSON.stringify(memoriaDepois.slice(-300))}`); }
            for (const msg of caso.antes ?? []) await perguntar({ motor, ws, env, entrada, sessao: randomUUID(), pergunta: msg, esforco, registrar });
            falsa.usarCaixa(caso.caixa ?? "normal");
            for (const msg of caso.aquecer ?? []) {
              const s = await perguntar({ motor, ws, env, entrada, sessao, pergunta: msg, esforco, registrar });
              textosAntes.push(textoFinal(s));
            }
            // As chamadas valem só da pergunta final: parte de onde o aquecimento parou.
            const desdePos = caso.aquecer?.length ? lerPassos(estado, sessao, -1).pos : 0;
            const saida = await perguntar({ motor, ws, env, entrada, sessao, pergunta: caso.pergunta, esforco, registrar });
            const meta = saida.result?.meta ?? {};
            const agente = meta.agentMeta ?? {};
            if (process.env.RODAR_DEBUG) console.log("agentMeta:", JSON.stringify(agente, (k, v) => (typeof v === "string" && v.length > 60 ? v.slice(0, 60) : v)).slice(0, 1500), "| meta keys:", Object.keys(meta).join());
            const eventos = lerPassos(estado, sessao, desdePos).eventos;
            const m = medir(eventos, t0);
            const ctx = {
              ferramentas: agente.terminalReceipt?.successfulToolNames ?? [],
              texto: meta.finalAssistantVisibleText ?? (saida.result?.payloads ?? []).map((p) => p.text).join("\n"),
              tentadas: m.tentadas,
              chamadas: m.chamadas,
              erros: m.erros,
              textosAntes,
            };
            const falhas = avaliar({ ...caso, espera: esperaDe(caso, versaoCriterios) }, ctx);
            r = { ok: falhas.length === 0, falhas, sessao, erro: null, texto: ctx.texto.replace(/\s+/g, " ").slice(0, 6000), textosAntes, ...(memoriaDepois !== undefined ? { memoriaDepois } : {}), custo: custoDe(agente), modelo: agente.provider ? `${agente.provider}/${agente.model}` : null, ...m };
          } catch (e) {
            r = { ok: false, falhas: [], sessao, erro: e.message, texto: "", custo: 0, chamadas: null, procuras: null, erros: null, desconhecidas: null, primeiroPassoMs: null, tentadas: [] };
          } finally { falsa.usarCaixa("normal"); desfazerMemoria(); }
          r.ms = Date.now() - t0;
          resultados.push({ numero: caso.numero, nome: caso.nome, grupo: caso.grupo, rodada, ...r });
          gastoDaRodada += r.custo; maiorConversa = Math.max(maiorConversa, r.custo);
          somarGasto(motor, r.custo);
          console.log(`${r.erro ? "ERR" : r.ok ? "OK " : "XX "} #${caso.numero} r${rodada} ${(r.ms / 1000).toFixed(0)} s, ${r.chamadas ?? "-"} chamadas, ${r.procuras ?? "-"} procuras${r.erro ? `, ${r.erro}` : ""}`);
          for (const f of r.falhas) console.log(`      ↳ ${f}`);
          if (!r.ok && r.texto) console.log(`      ↳ texto: ${r.texto.slice(0, 300)}`);
        }
      } finally { await falsa.parar(); }
    } catch (e) { erroFinal = e; }
  });
  try { rmSync(ws, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* o sistema apaga a pasta temporária depois */ }
  if (erroFinal) throw erroFinal;

  let commit = "?";
  try { commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: motor, encoding: "utf8" }).trim(); } catch { /* sem git */ }
  const modelo = resultados.find((r) => r.modelo)?.modelo ?? null;
  const saida = { rotulo, quando: new Date().toISOString(), commit, modelo, esforco: esforco ?? null, repeticoes, criterios: versaoCriterios, resultados };
  mkdirSync(pastaResultados(motor), { recursive: true });
  writeFileSync(join(pastaResultados(motor), `${rotulo}.json`), JSON.stringify(saida, null, 2) + "\n");
  tabela(resultados);
  console.log(`\nacertos ${resultados.filter((r) => r.ok).length}/${resultados.length}; custo desta rodada US$ ${gastoDaRodada.toFixed(4)}; gasto somado US$ ${lerGasto(motor)}`);
  console.log(`gravado em estado/evals-usuario/${rotulo}.json`);
  return saida;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  rodar(process.argv.slice(2)).catch((e) => { console.error(`erro: ${e.message}`); process.exitCode = 1; });
}
