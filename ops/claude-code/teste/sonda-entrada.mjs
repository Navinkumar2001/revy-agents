// Sonda do protocolo stream-json do `claude` instalado. Roda o binário real com a assinatura
// (nunca define chave de API) e `--model haiku`. Uso: node ops/claude-code/teste/sonda-entrada.mjs [--saida arquivo.jsonl]
// Decide cinco perguntas (ver docs/superpowers/ledgers/2026-12-10-desenvolvedor-1-sonda.md).
// `--so interrupt-e-mensagem`: roda só esse caso (interrupt + `user` no mesmo tick, no modo da esteira) e grava em
// teste/fluxo-interrupt-e-mensagem.jsonl (ou no --saida), sem mexer no fluxo-entrada.jsonl dos testes.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, writeFileSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { raizDoMotor } from "../../comum/raizes.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const ia = process.argv.indexOf("--saida");
if (ia > 0 && (!process.argv[ia + 1] || process.argv[ia + 1].startsWith("--"))) { console.error("--saida precisa de um caminho de arquivo: --saida <arquivo.jsonl>"); process.exit(2); }
const is = process.argv.indexOf("--so");
const SO = is > 0 ? process.argv[is + 1] : null;
const CASOS_AVULSOS = ["interrupt-e-mensagem", "qa-review"];
// `--so qa-review`: casos 6-8 (skills de QA e review), com o vendor/superpowers em --plugin-dir; grava em fluxo-qa-review.jsonl.
const MOTOR = raizDoMotor();
const PLUGIN_SUPERPOWERS = join(MOTOR, "vendor", "superpowers");
if (is > 0 && !CASOS_AVULSOS.includes(SO)) { console.error(`--so precisa de um destes: ${CASOS_AVULSOS.join(", ")}`); process.exit(2); }
const SAIDA = resolve(ia > 0 ? process.argv[ia + 1] : join(AQUI, SO ? `fluxo-${SO}.jsonl` : "fluxo-entrada.jsonl"));
// Depois de fechar o stdin, quanto a sonda espera o claude sair sozinho antes de matar.
const ESPERA_SAIDA_MS = 20_000;
const TEMPO_MAX_MS = 90_000;
const GRACA_SEGUNDO_RESULT_MS = 30_000;
const SESSAO_ANONIMA = "00000000-0000-4000-8000-000000000000";
const GROUP = process.platform !== "win32";

const MSG_PERGUNTA = "Use AskUserQuestion to ask me one question with 2 options, then run `ls` and answer in one line.";
const MSG_BANANA = "also say the word banana";
const CMD_LONGO = `node -e "setTimeout(()=>{},25000)"`;
const MSG_LS_LONGO = `Run \`${CMD_LONGO}\` with the Bash tool, then answer in one line. Do not ask me anything.`;
const MSG_DUAS_SKILLS = "/research-skills-matt\n/grilling";
const MSG_DUAS_TROCADAS = "/grilling\n/research-skills-matt";
const MSG_DEPOIS = "now say the word apple";
const MSG_KIWI = "now just say the word kiwi";

const SETTINGS = '{"permissions":{"allow":["Read","Glob","Grep","Edit","Write","Bash"]}}';

// Windows: o shim npm `claude` é .cmd; o binário real fica em node_modules/@anthropic-ai/claude-code/bin/claude.exe e
// dispensa shell (aspas do --settings sobrevivem). Se não achar, cai em shell:true.
function resolverClaude() {
  if (process.platform !== "win32") return { cmd: "claude", shell: false };
  for (const d of (process.env.PATH ?? "").split(";").filter(Boolean)) {
    const exe = join(d, "claude.exe");
    if (existsSync(exe)) return { cmd: exe, shell: false };
    const nativo = join(d, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
    if (existsSync(join(d, "claude.cmd")) && existsSync(nativo)) return { cmd: nativo, shell: false };
  }
  return { cmd: "claude.cmd", shell: true };
}
const CLAUDE = resolverClaude();

const baseArgs = (modo) => [
  "-p", "--model", "haiku", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
  "--permission-prompts", "host", "--permission-prompt-tool", "stdio",
  "--tools", "Bash,Read,Edit,Write,Glob,Grep,Skill,AskUserQuestion,Agent",
  "--settings", SETTINGS, "--permission-mode", modo,
];

const user = (texto) => JSON.stringify({ type: "user", message: { role: "user", content: texto } });

// Ambiente: assinatura pessoal. Tira qualquer chave que o shell tenha.
function ambiente() {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|DEEPSEEK_API_KEY)$/.test(k)) delete e[k];
  return e;
}

function matar(filho) {
  try {
    if (GROUP) process.kill(-filho.pid, "SIGKILL");
    else spawnSync("taskkill", ["/pid", String(filho.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } catch { /* já acabou */ }
  try { filho.kill("SIGKILL"); } catch { /* idem */ }
}

// roteiro({ enviar, linha, objs }) é chamado a cada objeto do stdout; devolve true quando o teste pode acabar.
function rodar(nome, args, cwd, mensagemInicial, aoReceber, opcoes = {}) {
  return new Promise((fim) => {
    const linhas = [];   // { dir: "out"|"in"|"err", texto }
    const objs = [];
    let filho, acabou = false, buf = "", stderr = "";
    const t0 = Date.now();
    try {
      filho = spawn(CLAUDE.cmd, args, { cwd, env: ambiente(), shell: CLAUDE.shell, windowsHide: true, detached: GROUP, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) { return fim({ nome, args, linhas, objs, erro: `não iniciou: ${e.message}`, ms: 0 }); }
    const enviar = (texto) => { linhas.push({ dir: "in", texto }); try { filho.stdin.write(texto + "\n"); } catch { /* fechou */ } };
    const concluir = (motivo) => {
      if (acabou) return; acabou = true; clearTimeout(rel);
      matar(filho);
      fim({ nome, args, linhas, objs, motivo, stderr: stderr.slice(-2000), ms: Date.now() - t0 });
    };
    const rel = setTimeout(() => concluir("timeout"), opcoes.tempoMaxMs ?? TEMPO_MAX_MS);
    // `fechar`: fecha o stdin (o que a esteira faz no último result) e marca no registro.
    const fechar = () => { linhas.push({ dir: "in", texto: JSON.stringify({ fechou_stdin: Date.now() - t0 }) }); try { filho.stdin.end(); } catch { /* já fechou */ } };
    const ctx = { enviar, fechar, concluir, objs, estado: {} };
    filho.stdout.on("data", (d) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!l) continue;
        linhas.push({ dir: "out", texto: l });
        let o; try { o = JSON.parse(l); } catch { continue; }
        objs.push(o);
        try { aoReceber(o, ctx); } catch (e) { stderr += `\n[sonda] ${e.message}`; }
      }
    });
    filho.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
    filho.on("error", (e) => { stderr += `\n[spawn] ${e.message}`; concluir("erro de spawn"); });
    filho.on("close", (c) => concluir(`saiu ${c}`));
    enviar(user(mensagemInicial));
  });
}

const tipo = (o) => o.type + (o.subtype ? "/" + o.subtype : "");
const blocos = (o) => (Array.isArray(o?.message?.content) ? o.message.content : []);
const usos = (r, nome) => r.objs.flatMap((o) => (o.type === "assistant" ? blocos(o) : [])).filter((b) => b.type === "tool_use" && (!nome || b.name === nome));
const results = (r) => r.objs.filter((o) => o.type === "result");

function responderPermissao(o, ctx, reg) {
  if (o.type !== "control_request" || o.request?.subtype !== "can_use_tool") return false;
  const input = o.request.input ?? {};
  reg.push({ ferramenta: o.request.tool_name, id: o.request_id });
  let updatedInput = input;
  if (o.request.tool_name === "AskUserQuestion") {
    const q = input.questions?.[0];
    const rotulo = q?.options?.[0]?.label ?? "1";
    updatedInput = { ...input, answers: { [q?.question ?? "q"]: rotulo } };
  }
  ctx.enviar(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: o.request_id, response: { behavior: "allow", updatedInput } } }));
  return true;
}

// Teste 1/2: pergunta + ls + segunda mensagem. Termina 3 s depois do 2º result, ou GRACA ms depois do 1º.
function testePergunta(modo, cwd) {
  const pedidos = [];
  return rodar(`pergunta-${modo}`, baseArgs(modo), cwd, MSG_PERGUNTA, (o, ctx) => {
    responderPermissao(o, ctx, pedidos);
    if (o.type === "assistant" && !ctx.estado.segunda) { ctx.estado.segunda = true; ctx.enviar(user(MSG_BANANA)); }
    if (o.type === "result") {
      const n = results({ objs: ctx.objs }).length;
      if (n >= 2) setTimeout(() => ctx.concluir("2 results"), 3000);
      else if (!ctx.estado.graca) { ctx.estado.graca = true; setTimeout(() => ctx.concluir("1 result (esperou)"), GRACA_SEGUNDO_RESULT_MS); }
    }
  }).then((r) => ({ ...r, pedidos }));
}

// Teste extra de Q3: segunda mensagem só depois do 1º result. Termina no 2º result.
function testeDepois(modo, cwd) {
  const pedidos = [];
  return rodar("segunda-depois-do-result", baseArgs(modo), cwd, "say the word pear", (o, ctx) => {
    responderPermissao(o, ctx, pedidos);
    if (o.type === "result") {
      const n = results({ objs: ctx.objs }).length;
      if (n === 1) ctx.enviar(user(MSG_DEPOIS));
      else setTimeout(() => ctx.concluir("2 results"), 2000);
    }
  }).then((r) => ({ ...r, pedidos }));
}

function testeInterrupt(modo, cwd) {
  const pedidos = [];
  return rodar("interrupt", baseArgs(modo), cwd, MSG_LS_LONGO, (o, ctx) => {
    responderPermissao(o, ctx, pedidos);
    const bash = o.type === "assistant" && blocos(o).some((b) => b.type === "tool_use" && b.name === "Bash" && /setTimeout/.test(b.input?.command ?? ""));
    if (bash && !ctx.estado.int) {
      ctx.estado.int = true;
      setTimeout(() => ctx.enviar(JSON.stringify({ type: "control_request", request_id: "x1", request: { subtype: "interrupt" } })), 3000);
    }
    if (o.type === "result") setTimeout(() => ctx.concluir("result"), 2000);
  }, { tempoMaxMs: 60_000 }).then((r) => ({ ...r, pedidos }));
}

// Caso avulso para o contador de result da esteira: no meio de um Bash longo manda `interrupt` e uma `user` no mesmo tick
// (como o "Mandar agora" do card). Conta quantos result chegam; fecha o stdin no 2º result, ou GRACA ms depois do 1º
// se o 2º não vier, e anota se o claude sai sozinho depois disso (ESPERA_SAIDA_MS).
function testeInterruptEMensagem(modo, cwd) {
  const pedidos = [];
  return rodar("interrupt-e-mensagem", baseArgs(modo), cwd, MSG_LS_LONGO, (o, ctx) => {
    responderPermissao(o, ctx, pedidos);
    const bash = o.type === "assistant" && blocos(o).some((b) => b.type === "tool_use" && b.name === "Bash" && /setTimeout/.test(b.input?.command ?? ""));
    if (bash && !ctx.estado.int) {
      ctx.estado.int = true;
      setTimeout(() => {
        ctx.enviar(JSON.stringify({ type: "control_request", request_id: "x1", request: { subtype: "interrupt" } }));
        ctx.enviar(user(MSG_KIWI));
      }, 3000);
    }
    if (o.type !== "result") return;
    const fecharEEsperar = (motivo) => {
      if (ctx.estado.fechou) return;
      ctx.estado.fechou = true;
      ctx.fechar();
      setTimeout(() => ctx.concluir(`${motivo}; NÃO saiu ${ESPERA_SAIDA_MS / 1000} s depois do stdin fechado`), ESPERA_SAIDA_MS);
    };
    const n = results({ objs: ctx.objs }).length;
    if (n >= 2) fecharEEsperar(`${n} results`);
    else if (!ctx.estado.graca) { ctx.estado.graca = true; setTimeout(() => fecharEEsperar("1 result (esperou o 2º)"), GRACA_SEGUNDO_RESULT_MS); }
  }, { tempoMaxMs: 120_000 }).then((r) => ({ ...r, pedidos }));
}

function resumoInterruptEMensagem(r) {
  const res = results(r);
  const fechou = r.linhas.find((l) => l.dir === "in" && l.texto.includes("fechou_stdin"));
  const ctl = r.objs.filter((o) => o.type === "control_response").map((o) => trecho(o, 200));
  return `${r.nome}: results=${res.length} (${res.map((x) => `${x.subtype}${x.is_error ? "!err" : ""} num_turns=${x.num_turns} queued_turn_count=${x.queued_turn_count} result_index=${x.result_index}`).join(" | ")}); `
    + `control_response=[${ctl.join(" || ")}]; stdin fechado=${fechou ? `${JSON.parse(fechou.texto).fechou_stdin} ms` : "não"}; fim=${r.motivo}; texto=${textos(r).slice(0, 200)}`;
}

function testeMensagem(nome, modo, cwd, texto, extras = []) {
  const pedidos = [];
  return rodar(nome, [...baseArgs(modo), ...extras], cwd, texto, (o, ctx) => {
    responderPermissao(o, ctx, pedidos);
    if (o.type === "result") setTimeout(() => ctx.concluir("result"), 2000);
  }).then((r) => ({ ...r, pedidos }));
}

const trecho = (o, n = 220) => JSON.stringify(o).slice(0, n);
const skillsAbertas = (r) => usos(r, "Skill").map((b) => b.input?.skill ?? b.input?.command ?? JSON.stringify(b.input));
const textos = (r) => r.objs.flatMap((o) => (o.type === "assistant" ? blocos(o) : [])).filter((b) => b.type === "text").map((b) => b.text).join(" | ");

function resumoPergunta(r) {
  const ask = r.pedidos.filter((p) => p.ferramenta === "AskUserQuestion").length;
  const outros = r.pedidos.filter((p) => p.ferramenta !== "AskUserQuestion").map((p) => p.ferramenta);
  const res = results(r);
  return `${r.nome}: fim=${r.motivo}; control_request AskUserQuestion=${ask}; prompts de outras ferramentas=[${outros.join(",")}]; results=${res.length} (${res.map((x) => x.subtype + (x.is_error ? "!err" : "")).join(",")}); usos=[${usos(r).map((b) => b.name).join(",")}]`;
}

// Casos 6-8, indexados por nome (nunca por posição).
const CASOS_QA_REVIEW = [
  ["qa-6a-superpowers-verification", "/superpowers:verification-before-completion"],
  ["qa-6b-verification-curto", "/verification-before-completion"],
  ["qa-7-code-review", "/code-review"],
  ["qa-8a-security-review", "/security-review"],
  ["qa-8b-security-e-code-review", "/security-review\n/code-review"],
];

function resumoQaReview(r) {
  const init = r.objs.find((o) => o.type === "system" && o.subtype === "init");
  const lista = Array.isArray(init?.skills) ? init.skills : [];
  const relevantes = lista.filter((k) => /verification|code-review|security-review/i.test(k));
  const erros = r.linhas.filter((l) => l.dir === "out" && /unknown (command|skill)|<local-command-stderr>|"is_error":true/i.test(l.texto)).map((l) => l.texto.slice(0, 160));
  const res = results(r).map((x) => `${x.subtype}${x.is_error ? "!err" : ""}`);
  return `${r.nome}: skills no init(relevantes)=[${relevantes}] (${lista.length} no total); abertas via Skill=[${skillsAbertas(r)}]; usos=[${usos(r).map((b) => b.name)}]; `
    + `erros=[${erros.join(" || ")}]; result=[${res}]; fim=${r.motivo}; texto=${textos(r).slice(0, 200)}`;
}

async function main() {
  const cwd = mkdtempSync(join(tmpdir(), "sonda-entrada-"));
  let versao = "?";
  try { versao = execFileSync(CLAUDE.cmd, ["--version"], { shell: CLAUDE.shell, encoding: "utf8", env: ambiente() }).trim(); } catch { /* segue */ }
  console.log(`claude: ${versao}; spawn: ${CLAUDE.cmd} (shell=${CLAUDE.shell}); plataforma ${process.platform}; cwd ${cwd}`);

  const rs = [];
  if (SO === "interrupt-e-mensagem") {
    // Mesmo modo da esteira (MODO_DA_ESTEIRA em execucao.mjs).
    rs.push(await testeInterruptEMensagem("manual", cwd));
    gravar(rs, versao, cwd);
    console.log(`\nstdout gravado em ${SAIDA}\n\n${resumoInterruptEMensagem(rs[0])}`);
    return;
  }
  if (SO === "qa-review") {
    if (!existsSync(PLUGIN_SUPERPOWERS)) { console.error(`não achei ${PLUGIN_SUPERPOWERS} (vendor/superpowers)`); process.exit(2); }
    const extras = ["--plugin-dir", PLUGIN_SUPERPOWERS];
    for (const [nome, texto] of CASOS_QA_REVIEW) {
      rs.push(await testeMensagem(nome, "manual", cwd, texto, extras));
      console.log(resumoQaReview(rs.at(-1)));
    }
    gravar(rs, versao, cwd);
    console.log(`\nstdout gravado em ${SAIDA}\n\n=== Resumo por nome (${versao}) ===`);
    for (const r of rs) console.log(resumoQaReview(r));
    return;
  }
  for (const modo of ["dontAsk", "manual", "default"]) { rs.push(await testePergunta(modo, cwd)); console.log(resumoPergunta(rs.at(-1))); }
  // Q1: modo em que a pergunta chegou como control_request sem outros prompts.
  const bom = rs.find((r) => r.pedidos.some((p) => p.ferramenta === "AskUserQuestion") && r.pedidos.every((p) => p.ferramenta === "AskUserQuestion"));
  if (!bom) console.warn("AVISO: nenhum modo deixou so o AskUserQuestion como control_request; usando dontAsk como reserva (o Q1 fica sem resposta limpa).");
  const modoEscolhido = bom ? bom.nome.replace("pergunta-", "") : "dontAsk";
  rs.push(await testeDepois(modoEscolhido, cwd));
  rs.push(await testeInterrupt(modoEscolhido, cwd));
  rs.push(await testeMensagem("skill-to-spec", modoEscolhido, cwd, "/to-spec"));
  rs.push(await testeMensagem("skill-duas-linhas", modoEscolhido, cwd, MSG_DUAS_SKILLS));
  rs.push(await testeMensagem("skill-duas-linhas-trocadas", modoEscolhido, cwd, MSG_DUAS_TROCADAS));

  gravar(rs, versao, cwd);
  console.log(`\nstdout gravado em ${SAIDA}\n\n=== Resumo por pergunta (${versao}) ===`);
  resumoGeral(rs, bom, modoEscolhido);
}

// Grava o stdout cru, sem session_id real nem o caminho do usuário.
function gravar(rs, versao, cwd) {
  const reais = new Set();
  for (const r of rs) for (const o of r.objs) if (typeof o.session_id === "string") reais.add(o.session_id);
  const limpar = (s) => {
    for (const id of reais) s = s.split(id).join(SESSAO_ANONIMA);
    const casa = homedir();
    for (const v of [casa, casa.replaceAll("\\", "\\\\"), casa.replaceAll("\\", "/")]) s = s.split(v).join("~");
    for (const v of [cwd, cwd.replaceAll("\\", "\\\\"), cwd.replaceAll("\\", "/")]) s = s.split(v).join("<cwd-da-sonda>");
    const eu = userInfo().username;
    if (eu.length >= 4) s = s.split(eu).join("usuario");
    return s;
  };
  const saida = [];
  for (const r of rs) {
    saida.push(JSON.stringify({ sonda: r.nome, claude: versao, args: r.args.filter((a) => a !== SETTINGS), fim: r.motivo, ms: r.ms }));
    for (const l of r.linhas) saida.push(l.dir === "in" ? JSON.stringify({ sonda_stdin: JSON.parse(l.texto) }) : l.texto);
    if (r.stderr?.trim()) saida.push(JSON.stringify({ sonda_stderr: r.stderr.trim() }));
  }
  writeFileSync(SAIDA, limpar(saida.join("\n") + "\n"));
}

function resumoGeral(rs, bom, modoEscolhido) {
  // rs = dontAsk, manual, default, depois, interrupt, to-spec, duas, trocadas (o `default` fica de fora do resumo).
  const [a, b, , dep, i, ts, dois, troc] = rs;
  console.log(`Q1 modo da esteira: ${bom ? modoEscolhido : "NENHUM atendeu limpo"} | ${resumoPergunta(a)} | ${resumoPergunta(b)}`);
  const ctl = a.objs.concat(b.objs).find((o) => o.type === "control_request" && o.request?.tool_name === "AskUserQuestion");
  const enviado = rs.flatMap((r) => r.linhas).filter((l) => l.dir === "in" && l.texto.includes("control_response"))[0];
  console.log(`Q2 control_request: ${ctl ? trecho(ctl, 400) : "(nenhum)"}\n   control_response enviado: ${enviado ? enviado.texto.slice(0, 400) : "(nenhum)"}`);
  const resA = results(a), resB = results(b);
  console.log(`Q3 results por mensagem: dontAsk=${resA.length}, manual=${resB.length} (2 mensagens enviadas em cada)`);
  console.log(`Q3b segunda mensagem depois do result: results=${results(dep).length}; fim=${dep.motivo}`);
  const cI = i.linhas.find((l) => l.dir === "in" && l.texto.includes("interrupt"));
  console.log(`Q-extra interrupt: enviado=${!!cI}; fim=${i.motivo}; ${i.objs.filter((o) => o.type === "control_response" || o.type === "result").map((o) => trecho(o, 200)).join(" || ") || "sem control_response/result"}`);
  console.log(`Q4 /to-spec: skills abertas=[${skillsAbertas(ts)}]; unknown=${/unknown (command|skill)/i.test(ts.linhas.map((l) => l.texto).join(" "))}; texto=${textos(ts).slice(0, 200)}; fim=${ts.motivo}`);
  console.log(`Q5 duas skills: abertas=[${skillsAbertas(dois)}]; texto=${textos(dois).slice(0, 200)}; fim=${dois.motivo}`);
  console.log(`Q5b ordem trocada: abertas=[${skillsAbertas(troc)}]; texto=${textos(troc).slice(0, 200)}; fim=${troc.motivo}`);
  console.log(`\nConfira o jsonl para a evidência; os resumos acima são heurísticos.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
