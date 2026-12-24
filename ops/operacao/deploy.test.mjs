import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { TETO_ESPERA_BUSCA_MS, TETO_ESPERA_CARD_MS, buscasAbertasNoBanco, fecho, entradasDoGateway, gerarUnitsDoCheckout, guardarMexido, painelResponde, planejar, tentarComUnits, puxarMotor, rodarDeploy, sincronizarUnits } from "./deploy.mjs";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { criarOcupacao, painelOcupado } from "./ocupado.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";
import { temporarioDe } from "../comum/util.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).trim();
const escrever = (raiz, rel, texto) => { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), texto); };

// Um brain de mentira com o formato das entradas de verdade.
const ARVORE = {
  "site/servidor/server.mjs": 'import { a } from "./a.mjs";\nimport { u } from "../../ops/comum/util.mjs";\nexport const s = a + u;\n',
  "site/servidor/a.mjs": "export const a = 1;\n",
  "site/publico/app.js": "console.log(1);\n",
  "ops/comum/util.mjs": "export const u = 2;\n",
  "ops/agente/plugin/index.js": 'const modulo = (nome) => import(nome);\nmodulo("canal/telegram.mjs");\nimport(pathToFileURL(join(MOTOR, "ops", "agente", "passos.mjs")).href);\n',
  "ops/canal/telegram.mjs": "export const t = 1;\n",
  "ops/agente/passos.mjs": "export const p = 1;\n",
  "ops/agente/config.mjs": 'import "./modelo.mjs";\nconst x = { args: ["${BRAIN_MOTOR}/ops/empresa/brain-mcp.mjs"] };\n',
  "ops/agente/modelo.mjs": "export const m = 1;\n",
  "ops/empresa/brain-mcp.mjs": 'import "./brain.mjs";\n',
  "ops/empresa/brain.mjs": "export const b = 1;\n",
  "ops/operacao/navegador-vps.mjs": "export const n = 1;\n",
  "ops/operacao/novnc.sh": "#!/bin/sh\n",
  "ops/operacao/servico.mjs": "export const sv = 1;\n",
  "ops/prospeccao/servico.mjs": 'import "./despacho.mjs";\n',
  "ops/prospeccao/despacho.mjs": "export const d = 1;\n",
  "Skills/x/SKILL.md": "# x\n",
  "config/pessoas.json": "{}\n",
  "package-lock.json": "{}\n",
};

function montar(t) {
  const tmp = mkdtempSync(join(tmpdir(), "deploy-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const origem = join(tmp, "origem.git"), raiz = join(tmp, "brain"), outro = join(tmp, "outro");
  git(tmp, "init", "-q", "--bare", "-b", "main", origem);
  for (const d of [raiz, outro]) {
    git(tmp, "clone", "-q", origem, d);
    git(d, "config", "user.email", "g@x.invalid"); git(d, "config", "user.name", "g"); git(d, "config", "commit.gpgsign", "false");
  }
  git(raiz, "checkout", "-q", "-b", "main");
  for (const [rel, texto] of Object.entries(ARVORE)) escrever(raiz, rel, texto);
  git(raiz, "add", "-A"); git(raiz, "commit", "-q", "-m", "base"); git(raiz, "push", "-q", "origin", "main");
  git(outro, "pull", "-q", "origin", "main");
  // Do GitHub: um commit novo na main, empurrado de outro lugar.
  const empurrar = (arquivos, mensagem) => {
    for (const [rel, texto] of Object.entries(arquivos)) escrever(outro, rel, texto);
    git(outro, "add", "-A"); git(outro, "commit", "-q", "-m", mensagem); git(outro, "push", "-q", "origin", "HEAD:main");
  };
  return { tmp, raiz, empurrar };
}

// git e node de verdade; systemctl, npm e bash gravados.
function sistema({ falhar = () => false } = {}) {
  const chamadas = [];
  const executar = (cmd, args, o = {}) => {
    if (cmd === "git" || cmd === process.execPath) {
      const r = spawnSync(cmd, args, { cwd: o.cwd, env: o.env ?? process.env, encoding: "utf8" });
      return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
    }
    chamadas.push([cmd, ...args].join(" "));
    return { status: falhar(cmd, args) ? 1 : 0, stdout: "", stderr: falhar(cmd, args) ? "deu ruim" : "" };
  };
  return { chamadas, executar };
}

const opcoes = (c, s, extra = {}) => {
  const alertas = [];
  return { alertas, o: { raiz: c.raiz, mesma: true, executar: s.executar, alertar: async (a) => { alertas.push(a); return "enviado"; }, destinoUnits: join(c.tmp, "units"), ocupado: () => ({ ocupado: false }), buscasAbertas: async () => [], esperarMs: 0, dormir: async () => {}, gerar: () => [], ...extra } };
};

test("fecho segue import relativo, modulo() e join(MOTOR, ...) do plugin; ignora pacote", (t) => {
  const c = montar(t);
  assert.deepEqual([...fecho(c.raiz, ["site/servidor/server.mjs"])].sort(), ["ops/comum/util.mjs", "site/servidor/a.mjs", "site/servidor/server.mjs"]);
  const g = fecho(c.raiz, entradasDoGateway(c.raiz));
  for (const f of ["ops/agente/plugin/index.js", "ops/canal/telegram.mjs", "ops/agente/passos.mjs", "ops/empresa/brain-mcp.mjs", "ops/empresa/brain.mjs"]) assert.ok(g.has(f), f);
  assert.ok(!g.has("ops/agente/config.mjs"), "a config é gerada, não carregada pelo processo do gateway");
});

test("planejar: cada mudança reinicia só o que a carrega", (t) => {
  const c = montar(t);
  const p = (...m) => planejar(c.raiz, m);
  assert.deepEqual(p("site/servidor/a.mjs").reiniciar, ["painel"]);
  assert.deepEqual(p("ops/comum/util.mjs").checar, ["ops/comum/util.mjs"]);
  assert.deepEqual(p("ops/canal/telegram.mjs").reiniciar, ["gateway"]);
  assert.deepEqual(p("ops/empresa/brain.mjs").reiniciar, ["gateway"]);
  assert.deepEqual(p("ops/operacao/novnc.sh").reiniciar, ["novnc"]);
  assert.deepEqual(p("site/publico/app.js", "Skills/x/SKILL.md").reiniciar, [], "estático e skill são lidos do disco");
  const cfg = p("config/pessoas.json");
  assert.deepEqual([cfg.reiniciar, cfg.configDoGateway], [[], true]);
  assert.equal(p("ops/agente/modelo.mjs").configDoGateway, true);
  assert.equal(p("ops/agente/plugin/index.js", "config/pessoas.json").configDoGateway, false, "o gateway gera a config ao subir");
  const npm = p("package-lock.json");
  assert.deepEqual([npm.npm, npm.reiniciar], [true, ["gateway", "navegador", "painel"]]);
  assert.equal(p("ops/operacao/servico.mjs").units, true);
  assert.deepEqual(p("site/servidor/a.mjs").importar, ["site/servidor/server.mjs"]);
});

test("planejar: o serviço da prospecção só é reiniciado se estiver de pé, e quando o fecho dele muda ou há npm ci", (t) => {
  const c = montar(t);
  const p = (...m) => planejar(c.raiz, m);
  assert.deepEqual(p("ops/prospeccao/despacho.mjs").tentar, ["prospeccao"]);
  assert.deepEqual(p("ops/prospeccao/servico.mjs").tentar, ["prospeccao"]);
  assert.deepEqual(p("package-lock.json").tentar, ["whatsapp-pessoal", "prospeccao"]);
  assert.deepEqual(p("site/servidor/a.mjs").tentar, []);
});

test("unit mudada do serviço da prospecção (ou do WhatsApp pessoal) também entra em tentar, sem duplicar", () => {
  assert.deepEqual(tentarComUnits([], ["brain-prospeccao.service"], "brain-"), ["prospeccao"]);
  assert.deepEqual(tentarComUnits(["prospeccao"], ["brain-prospeccao.service", "brain-vigia.timer"], "brain-"), ["prospeccao"]);
  assert.deepEqual(tentarComUnits(undefined, ["brain-painel.service"], "brain-"), []);
  assert.deepEqual(tentarComUnits(["whatsapp-pessoal"], ["revy-prospeccao.service"], "revy-"), ["whatsapp-pessoal", "prospeccao"]);
});

test("primeira rodada só anota o HEAD; depois puxa a main e reinicia o painel", async (t) => {
  const c = montar(t), s = sistema();
  const { alertas, o } = opcoes(c, s);
  const inicio = await rodarDeploy(o);
  assert.equal(inicio.status, "inicio");
  assert.equal(JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8")).motor, git(c.raiz, "rev-parse", "HEAD"));
  assert.equal((await rodarDeploy(o)).status, "em-dia");

  c.empurrar({ "site/servidor/a.mjs": "export const a = 3;\n" }, "Change a");
  const r = await rodarDeploy(o);
  assert.equal(r.puxou, "puxou");
  assert.equal(r.status, "ok");
  assert.equal(git(c.raiz, "log", "-1", "--format=%s"), "Change a");
  assert.deepEqual(s.chamadas, ["systemctl --user restart brain-painel.service", "systemctl --user is-active --quiet brain-painel.service"]);
  assert.deepEqual(r.feito, ["reiniciei painel"]);
  assert.deepEqual(alertas, [], "deploy que deu certo não alerta");
  assert.equal((await rodarDeploy(o)).status, "em-dia");
});

test("conversa em andamento no painel segura o restart; livre, segue", async (t) => {
  const c = montar(t), s = sistema();
  let ocupado = true;
  const { o } = opcoes(c, s, { ocupado: () => (ocupado ? { ocupado: true, desde: "x" } : { ocupado: false }) });
  await rodarDeploy(o);
  c.empurrar({ "site/servidor/a.mjs": "export const a = 4;\n" }, "Change a");
  assert.equal((await rodarDeploy(o)).status, "esperando");
  assert.deepEqual(s.chamadas, []);
  ocupado = false;
  assert.equal((await rodarDeploy(o)).status, "ok");
});

test("só a checagem de um card rodando: segura o deploy até o teto, contado da primeira espera; conversa segura sempre", async (t) => {
  const c = montar(t), s = sistema();
  const inicio = Date.parse("2026-12-23T12:00:00Z"), em = (ms) => ({ ...o, agora: inicio + ms });
  let marcador = { ocupado: true, desde: "x", cede: true };
  const { o } = opcoes(c, s, { ocupado: () => marcador });
  await rodarDeploy(em(0));
  c.empurrar({ "site/servidor/a.mjs": "export const a = 4;\n" }, "Change a");
  assert.equal((await rodarDeploy(em(0))).status, "esperando");
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a again");
  assert.equal((await rodarDeploy(em(TETO_ESPERA_CARD_MS - 60_000))).status, "esperando", "outro commit no meio");
  marcador = { ocupado: true, desde: "x" };
  assert.equal((await rodarDeploy(em(TETO_ESPERA_CARD_MS + 60_000))).status, "esperando", "um claude ou uma conversa");
  assert.deepEqual(s.chamadas, []);
  marcador = { ocupado: true, desde: "x", cede: true };
  assert.equal((await rodarDeploy(em(TETO_ESPERA_CARD_MS + 120_000))).status, "ok");
  assert.equal(lerDeploy(c).esperando, undefined);
});

test("erro de sintaxe: nada reinicia, alerta, e o mesmo HEAD só é tentado de novo depois", async (t) => {
  const c = montar(t), s = sistema();
  let agora = Date.parse("2026-12-01T12:00:00Z");
  const { alertas, o } = opcoes(c, s);
  await rodarDeploy({ ...o, agora });
  c.empurrar({ "site/servidor/a.mjs": "export const a = ;\n" }, "Break a");
  const r = await rodarDeploy({ ...o, agora });
  assert.equal(r.status, "falhou");
  assert.match(r.motivo, /site\/servidor\/a\.mjs não passou no node --check/);
  assert.deepEqual(s.chamadas, []);
  assert.match(alertas[0].assunto, /não subiu/);
  assert.equal((await rodarDeploy({ ...o, agora: agora + 60_000 })).status, "falhou-antes");
  // O conserto chega: o diff vem do último deploy bom, então o painel reinicia.
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Fix a");
  agora += 120_000;
  const ok = await rodarDeploy({ ...o, agora });
  assert.equal(ok.status, "ok");
  assert.ok(s.chamadas.includes("systemctl --user restart brain-painel.service"));
});

test("serviço que não volta depois do restart vira alerta, e o HEAD fica anotado", async (t) => {
  const c = montar(t), s = sistema({ falhar: (cmd, args) => cmd === "systemctl" && args.includes("is-active") });
  const { alertas, o } = opcoes(c, s);
  await rodarDeploy(o);
  c.empurrar({ "ops/canal/telegram.mjs": "export const t = 2;\n" }, "Change telegram");
  const r = await rodarDeploy(o);
  assert.deepEqual([r.status, r.caidos], ["caiu", ["gateway"]]);
  assert.match(alertas[0].assunto, /gateway não voltou/);
  assert.ok(alertas[0].linhas.some((l) => l.includes(join(".git", "brain-servico-gateway.log"))), "aponta o log pelo caminho inteiro");
  assert.equal((await rodarDeploy(o)).status, "em-dia");
});

test("config/: gera a config do gateway sem reiniciar; package-lock: npm ci antes", async (t) => {
  const c = montar(t), s = sistema();
  const { o } = opcoes(c, s);
  await rodarDeploy(o);
  c.empurrar({ "config/pessoas.json": '{"a":1}\n' }, "Change pessoas");
  await rodarDeploy(o);
  assert.deepEqual(s.chamadas, [`bash ${join(c.raiz, "ops", "agente", "gateway.sh")} config validate`]);
  s.chamadas.length = 0;
  c.empurrar({ "package-lock.json": '{"v":2}\n' }, "Bump lock");
  await rodarDeploy(o);
  assert.equal(s.chamadas[0], "npm ci --no-audit --no-fund");
  assert.ok(s.chamadas.includes("systemctl --user restart brain-gateway.service"));
});

test("commit local na raiz: não puxa, mas sobe o que está no HEAD", async (t) => {
  const c = montar(t), s = sistema();
  const { o } = opcoes(c, s);
  await rodarDeploy(o);
  c.empurrar({ "site/servidor/a.mjs": "export const a = 6;" }, "Remote");
  escrever(c.raiz, "site/servidor/server.mjs", 'import "./a.mjs"; export const local = 1;');
  git(c.raiz, "commit", "-q", "-am", "Local");
  const local = git(c.raiz, "rev-parse", "HEAD");
  const r = await rodarDeploy(o);
  assert.equal(r.puxou, "espera-o-git-sync");
  assert.equal(r.status, "ok");
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), local, "não puxou nem reescreveu nada");
  assert.ok(s.chamadas.includes("systemctl --user restart brain-painel.service"));
  assert.equal(JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8")).motor, local);
});

test("merge local na raiz sem fetch: a rodada seguinte reinicia o painel", async (t) => {
  const c = montar(t), s = sistema();
  const { o } = opcoes(c, s);
  await rodarDeploy(o);
  escrever(c.raiz, "site/servidor/server.mjs", 'import "./a.mjs"; export const merge = 1;');
  git(c.raiz, "commit", "-q", "-am", "Merge panel branch");
  const b = git(c.raiz, "rev-parse", "HEAD");
  const r = await rodarDeploy(o);
  assert.equal(r.status, "ok");
  assert.ok(s.chamadas.includes("systemctl --user restart brain-painel.service"));
  assert.equal(JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8")).motor, b);
});

test("raiz à frente do origin não é tratada como commit local que bloqueia", async (t) => {
  const c = montar(t), s = sistema();
  const { o } = opcoes(c, s);
  await rodarDeploy(o);
  escrever(c.raiz, "site/servidor/a.mjs", "export const a = 9;");
  git(c.raiz, "commit", "-q", "-am", "Ahead");
  const r = await rodarDeploy(o);
  assert.notEqual(r.puxou, "espera-o-git-sync");
  assert.equal(r.status, "ok");
});

test("sincronizarUnits: copia só o que mudou, liga a nova, reinicia o serviço de pé mudado", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "units-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const destino = join(tmp, "user");
  mkdirSync(destino);
  writeFileSync(join(destino, "brain-painel.service"), "velho\n");
  writeFileSync(join(destino, "brain-vigia.service"), "igual\n");
  writeFileSync(join(destino, "brain-vigia.timer"), "velho\n");
  const gerar = ({ saida }) => {
    const f = (nome, tipos) => ({ nome, arquivos: Object.entries(tipos).map(([tipo, texto]) => { const a = join(saida, `brain-${nome}.${tipo}`); writeFileSync(a, texto); return a; }) });
    return [f("painel", { service: "novo\n" }), f("vigia", { service: "igual\n", timer: "novo\n" }), f("deploy", { service: "d\n", timer: "t\n" })];
  };
  const s = sistema();
  const r = sincronizarUnits({ motor: tmp, workspace: tmp, destino, executar: s.executar, gerar });
  assert.deepEqual(r, { novas: ["brain-deploy.timer"], mudadas: ["brain-painel.service", "brain-vigia.timer"], reiniciar: ["painel"] });
  assert.deepEqual(s.chamadas, ["systemctl --user daemon-reload", "systemctl --user enable --now brain-deploy.timer", "systemctl --user restart brain-vigia.timer"]);
  assert.equal(readFileSync(join(destino, "brain-painel.service"), "utf8"), "novo\n");
  assert.ok(existsSync(join(destino, "brain-deploy.service")));
  s.chamadas.length = 0;
  assert.deepEqual(sincronizarUnits({ motor: tmp, workspace: tmp, destino, executar: s.executar, gerar }), { novas: [], mudadas: [], reiniciar: [] });
  assert.deepEqual(s.chamadas, []);
});

test("ocupação: o arquivo existe enquanto há chamada; pid morto vale como livre", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "ocupado-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const arquivo = join(tmp, "m.json");
  writeFileSync(arquivo, "sobra");
  const oc = criarOcupacao(arquivo);
  assert.ok(!existsSync(arquivo), "sobra do painel anterior sai ao subir");
  let soltar;
  const longa = oc.durante(() => new Promise((ok) => { soltar = ok; }));
  const curta = oc.durante(async () => painelOcupado(arquivo).ocupado);
  assert.equal(await curta, true);
  assert.ok(existsSync(arquivo), "a longa ainda roda");
  soltar();
  await longa;
  assert.ok(!existsSync(arquivo));
  // `cede`: só enquanto nada mais roda junto.
  const cede = () => painelOcupado(arquivo).cede === true;
  await oc.durante(async () => {
    assert.equal(cede(), true);
    await oc.durante(async () => { assert.equal(painelOcupado(arquivo).ocupado, true); assert.equal(cede(), false); });
    assert.equal(cede(), true, "a conversa acabou, a checagem segue");
    await oc.durante(async () => assert.equal(cede(), true), { cede: true });
  }, { cede: true });
  assert.ok(!existsSync(arquivo));
  writeFileSync(arquivo, JSON.stringify({ pid: 999999999 }));
  assert.equal(painelOcupado(arquivo, { vivo: () => false }).ocupado, false);
  assert.equal(painelOcupado(arquivo, { vivo: () => true }).ocupado, true);
});

test("unit do painel mudada com o painel ocupado: não copia, não reinicia, não anota o HEAD; livre, copia e reinicia", async (t) => {
  const c = montar(t), s = sistema();
  let ocupado = true;
  const destino = join(c.tmp, "units");
  mkdirSync(destino);
  writeFileSync(join(destino, "brain-painel.service"), "velho\n");
  const gerar = ({ saida }) => { const a = join(saida, "brain-painel.service"); writeFileSync(a, "novo\n"); return [{ nome: "painel", arquivos: [a] }]; };
  const { o } = opcoes(c, s, { gerar, ocupado: () => (ocupado ? { ocupado: true, desde: "x" } : { ocupado: false }) });
  await rodarDeploy(o);
  c.empurrar({ "ops/operacao/servico.mjs": "export const sv = 2;\n" }, "Change units");
  assert.equal((await rodarDeploy(o)).status, "esperando");
  assert.equal(readFileSync(join(destino, "brain-painel.service"), "utf8"), "velho\n");
  assert.deepEqual(s.chamadas, []);
  assert.equal(JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8")).motor === git(c.raiz, "rev-parse", "HEAD"), false);
  ocupado = false;
  const r = await rodarDeploy(o);
  assert.equal(r.status, "ok");
  assert.equal(readFileSync(join(destino, "brain-painel.service"), "utf8"), "novo\n");
  assert.ok(s.chamadas.includes("systemctl --user restart brain-painel.service"));
});

test("entradasDoGateway acha os MCPs pelo caminho do motor", () => {
  assert.ok(entradasDoGateway(raizDoMotor()).includes("ops/empresa/brain-mcp.mjs"));
  assert.ok(entradasDoGateway(raizDoMotor()).includes("ops/agente/openclaw-remendo.mjs"), "mudar o remendo reinicia o gateway, que o reaplica");
});

test("entradasDoGateway inclui config/mcps.json e os MCPs que ele declara", () => {
  const ler = (caminho) => {
    if (caminho.endsWith(join("config", "mcps.json"))) return JSON.stringify({ pluggy: { arquivo: "mcps/pluggy-mcp.mjs", env: [], quem: "dono" }, ruim: 7 });
    throw new Error("ENOENT");
  };
  const e = entradasDoGateway("/m", { ler });
  assert.ok(e.includes("config/mcps.json"));
  assert.ok(e.includes("mcps/pluggy-mcp.mjs"));
  assert.deepEqual(entradasDoGateway("/m", { ler: (c) => (c.endsWith("mcps.json") ? "{ quebrado" : "") }).filter((x) => x.startsWith("mcps/")), []);
});

// ---- motor e workspace em pastas separadas ----
const gitEm = (cwd) => (args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};
function repoTemp(t, arquivos = { "ops/a.mjs": "a\n", ".gitignore": "node_modules/\n" }) {
  const tmp = mkdtempSync(join(tmpdir(), "deploy-sep-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const dir = join(tmp, "repo");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "g@x.invalid"); git(dir, "config", "user.name", "g"); git(dir, "config", "commit.gpgsign", "false");
  for (const [rel, texto] of Object.entries(arquivos)) escrever(dir, rel, texto);
  git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", "base");
  return { tmp, dir, patches: join(tmp, "motor-patches") };
}

test("pastas separadas: guarda patch com arquivo novo e binário, volta ao HEAD, mantém node_modules", (t) => {
  const { dir: motor, patches } = repoTemp(t);
  escrever(motor, "ops/a.mjs", "mudou"); escrever(motor, "ops/novo.mjs", "x");
  mkdirSync(join(motor, "site"), { recursive: true }); writeFileSync(join(motor, "site", "i.png"), Buffer.from([0, 1, 2, 255, 0, 137, 80]));
  escrever(motor, "node_modules/p/i.js", "y");
  const r = guardarMexido({ git: gitEm(motor), pastaPatches: patches, agora: Date.UTC(2026, 11, 2, 3, 0) });
  assert.equal(r.quantos, 3);
  assert.match(r.arquivo, /2026-12-02T03-00\.patch$/);
  const patch = readFileSync(r.arquivo, "utf8");
  assert.match(patch, /ops\/novo\.mjs/); assert.match(patch, /GIT binary patch/);
  assert.equal(git(motor, "status", "--porcelain"), "");
  assert.ok(existsSync(join(motor, "node_modules/p/i.js")));
  assert.equal(guardarMexido({ git: gitEm(motor), pastaPatches: patches, agora: Date.now() }), null);
});

test("mesma pasta: arquivo sujo continua sujo depois do deploy", async (t) => {
  const c = montar(t), s = sistema();
  const patches = join(c.tmp, "motor-patches");
  const { o } = opcoes(c, s, { pastaPatches: patches });
  await rodarDeploy(o);
  escrever(c.raiz, "privado/x/MEMORY.md", "anotado à mão\n");
  c.empurrar({ "Skills/x/SKILL.md": "# x2\n" }, "skill");
  await rodarDeploy(o);
  assert.equal(readFileSync(join(c.raiz, "privado/x/MEMORY.md"), "utf8"), "anotado à mão\n");
  assert.equal(existsSync(patches), false);
});

test("canal estavel anda até a tag e não passa dela", (t) => {
  const c = montar(t);
  c.empurrar({ "ops/comum/util.mjs": "export const u = 3;\n" }, "c1");
  const outro = join(c.tmp, "outro");
  const c1 = git(outro, "rev-parse", "HEAD");
  git(outro, "tag", "estavel"); git(outro, "push", "-q", "origin", "estavel");
  c.empurrar({ "ops/comum/util.mjs": "export const u = 4;\n" }, "c2");
  const r = puxarMotor({ git: gitEm(c.raiz), gitDir: join(c.raiz, ".git"), canal: "estavel", agora: Date.now() });
  assert.equal(r, "puxou");
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), c1);
  assert.equal(puxarMotor({ git: gitEm(c.raiz), gitDir: join(c.raiz, ".git"), canal: "estavel", agora: Date.now() }), "em-dia");
  assert.equal(puxarMotor({ git: gitEm(c.raiz), gitDir: join(c.raiz, ".git"), canal: "main", agora: Date.now() }), "sem-ramo");
});

function separados(t, extra = {}) {
  const c = montar(t), s = sistema();
  const ws = repoTemp(t, { "config/pessoas.json": "{}\n", "config/cliente.json": JSON.stringify({ nome: "Escritório", canalMotor: "main" }), "privado/x/MEMORY.md": "m\n" });
  const r = opcoes(c, s, { mesma: false, workspace: ws.dir, pastaPatches: ws.patches, ...extra });
  return { c, s, ws, ...r };
}

test("mudança em config/ do workspace gera a config do gateway sem reiniciar o painel", async (t) => {
  const { c, s, ws, o } = separados(t);
  assert.equal((await rodarDeploy(o)).status, "inicio");
  escrever(ws.dir, "config/pessoas.json", '{ "ana": {} }\n'); escrever(ws.dir, "privado/x/MEMORY.md", "outra\n");
  git(ws.dir, "add", "-A"); git(ws.dir, "commit", "-q", "-m", "pessoas");
  const r = await rodarDeploy(o);
  assert.equal(r.status, "ok");
  assert.deepEqual(s.chamadas, [`bash ${join(c.raiz, "ops", "agente", "gateway.sh")} config validate`]);
  const estado = JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8"));
  assert.equal(estado.workspace, git(ws.dir, "rev-parse", "HEAD"));
  assert.equal(estado.motor, git(c.raiz, "rev-parse", "HEAD"));
  assert.equal((await rodarDeploy(o)).status, "em-dia");
});

test("workspace muda só fora de config/ e dos MCPs: anota e não faz nada", async (t) => {
  const { s, ws, o } = separados(t);
  await rodarDeploy(o);
  escrever(ws.dir, "privado/x/MEMORY.md", "outra\n"); git(ws.dir, "add", "-A"); git(ws.dir, "commit", "-q", "-m", "memoria");
  assert.equal((await rodarDeploy(o)).status, "ok");
  assert.deepEqual(s.chamadas, []);
});

test("pastas separadas: motor mexido vira patch, volta ao oficial e alerta com o nome do cliente", async (t) => {
  const { c, ws, o, alertas } = separados(t);
  await rodarDeploy(o);
  escrever(c.raiz, "ops/comum/util.mjs", "mexido na VPS\n");
  await rodarDeploy(o);
  assert.equal(git(c.raiz, "status", "--porcelain"), "");
  assert.equal(alertas.length, 1);
  assert.equal(alertas[0].chave, "motor-mexido");
  assert.equal(alertas[0].assunto, "Escritório: motor mexido");
  assert.match(alertas[0].linhas[0], /^1 arquivo\(s\) em .*\.patch$/);
  assert.equal(alertas[0].linhas[1], "motor voltou ao oficial");
  assert.equal(readFileSync(join(c.raiz, "ops/comum/util.mjs"), "utf8").replaceAll("\r\n", "\n"), ARVORE["ops/comum/util.mjs"]);
  assert.ok(existsSync(ws.patches));
});

test("estado sem motor: primeira rodada só anota", async (t) => {
  const c = montar(t), s = sistema();
  const { o } = opcoes(c, s);
  writeFileSync(join(c.raiz, ".git", "brain-deploy.json"), JSON.stringify({ sha: "0".repeat(40), quando: "2026-12-01T00:00:00Z" }));
  c.empurrar({ "site/servidor/a.mjs": "export const a = 2;\n" }, "painel");
  assert.equal((await rodarDeploy(o)).status, "inicio");
  assert.deepEqual(s.chamadas, []);
  assert.equal(JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8")).motor, git(c.raiz, "rev-parse", "HEAD"));
});

test("pastas separadas: o painel ocupado é o marcado no workspace, onde o painel grava", async (t) => {
  const { c, s, ws, o } = separados(t, { ocupado: undefined });
  await rodarDeploy(o);
  c.empurrar({ "site/servidor/a.mjs": "export const a = 9;\n" }, "painel");
  const oc = criarOcupacao(join(ws.dir, ".git", "brain-painel-ocupado.json"));
  const r = await oc.durante(async () => rodarDeploy(o));
  assert.equal(r.status, "esperando");
  assert.deepEqual(s.chamadas, []);
});

test("pastas separadas: commit local no motor vira patch, o motor volta à main oficial e alerta", async (t) => {
  const { c, ws, o, alertas } = separados(t);
  await rodarDeploy(o);
  escrever(c.raiz, "ops/comum/util.mjs", "commit feito na VPS\n");
  git(c.raiz, "add", "-A"); git(c.raiz, "commit", "-q", "-m", "local");
  c.empurrar({ "Skills/x/SKILL.md": "# x3\n" }, "oficial");
  await rodarDeploy(o);
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), git(c.raiz, "rev-parse", "origin/main"));
  assert.equal(git(c.raiz, "symbolic-ref", "--short", "HEAD"), "main");
  assert.equal(alertas.length, 1);
  assert.equal(alertas[0].chave, "motor-mexido");
  assert.match(alertas[0].linhas.join("\n"), /1 commit\(s\) local\(is\) em .*commits/);
  assert.ok(readdirSync(ws.patches).some((d) => d.endsWith("-commits")));
});

test("pastas separadas, canal main: checkout destacado volta para a main", async (t) => {
  const { c, o, alertas } = separados(t);
  await rodarDeploy(o);
  git(c.raiz, "checkout", "-q", "--detach", "HEAD");
  c.empurrar({ "Skills/x/SKILL.md": "# x4\n" }, "oficial");
  await rodarDeploy(o);
  assert.equal(git(c.raiz, "symbolic-ref", "--short", "HEAD"), "main");
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), git(c.raiz, "rev-parse", "origin/main"));
  assert.equal(alertas.length, 1);
});

test("planejar: arquivo importado por um MCP do workspace também reinicia o gateway", (t) => {
  const c = montar(t);
  const ws = mkdtempSync(join(tmpdir(), "deploy-ws-"));
  t.after(() => rmSync(ws, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  escrever(ws, "config/mcps.json", JSON.stringify({ banco: { arquivo: "mcps/banco-mcp.mjs", env: [], quem: "dono" } }));
  escrever(ws, "mcps/banco-mcp.mjs", 'import { x } from "./lib/cliente.mjs";\n');
  escrever(ws, "mcps/lib/cliente.mjs", 'import "../../fora.mjs";\nexport const x = 1;\n');
  assert.deepEqual(planejar(c.raiz, ["mcps/lib/cliente.mjs"], { workspace: ws }).reiniciar, ["gateway"]);
  assert.deepEqual(planejar(c.raiz, ["mcps/outro.mjs"], { workspace: ws }).reiniciar, []);
});

const MIN = 60_000;
const T0 = Date.parse("2026-12-03T12:00:00Z");

test("motor novo na main espera segurarMs antes de entrar, com um aviso só no começo da espera", async (t) => {
  const { c, s, o, alertas } = separados(t, { segurarMs: 10 * MIN });
  await rodarDeploy({ ...o, agora: T0 });
  const antes = git(c.raiz, "rev-parse", "HEAD");
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a");

  const r1 = await rodarDeploy({ ...o, agora: T0 + MIN });
  assert.equal(r1.puxou, "segurando");
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), antes, "o checkout não anda: timer e MCP leem o disco");
  assert.deepEqual(s.chamadas, []);
  assert.equal(alertas.length, 1);
  assert.equal(alertas[0].assunto, "Escritório: motor sobe em 10 min");
  assert.ok(alertas[0].linhas.includes("- Change a"));
  assert.match(alertas[0].linhas.at(-1), /revert na main/);

  assert.equal((await rodarDeploy({ ...o, agora: T0 + 6 * MIN })).puxou, "segurando");
  assert.equal(alertas.length, 1, "não repete o aviso durante a espera");

  const r2 = await rodarDeploy({ ...o, agora: T0 + 11 * MIN });
  assert.equal(r2.status, "ok");
  assert.equal(git(c.raiz, "log", "-1", "--format=%s"), "Change a");
  assert.deepEqual(s.chamadas, ["systemctl --user restart brain-painel.service", "systemctl --user is-active --quiet brain-painel.service"]);
});

test("commit novo durante a espera (um revert) recomeça a contagem e avisa de novo", async (t) => {
  const { c, s, o, alertas } = separados(t, { segurarMs: 10 * MIN });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 6;\n" }, "Change a");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  c.empurrar({ "site/servidor/a.mjs": ARVORE["site/servidor/a.mjs"] }, "Revert a");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 9 * MIN })).puxou, "segurando");
  assert.equal(alertas.length, 2);
  assert.ok(alertas[1].linhas.includes("- Revert a"));
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 12 * MIN })).puxou, "segurando", "conta do revert, não do primeiro");
  const r = await rodarDeploy({ ...o, agora: T0 + 20 * MIN });
  assert.equal(r.puxou, "puxou");
  assert.equal(git(c.raiz, "log", "-1", "--format=%s"), "Revert a");
});

const lerJson = (c, nome) => JSON.parse(readFileSync(join(c.raiz, ".git", nome), "utf8"));
const pedirPular = (c, sha) => writeFileSync(join(c.raiz, ".git", "brain-deploy-pular.json"), JSON.stringify({ sha, quando: new Date(T0).toISOString() }));

test("pedido de pular para o sha que segura: sobe antes dos 10 min; as rodadas que seguram não mexem no pedido nem no desde", async (t) => {
  const { c, o } = separados(t, { segurarMs: 10 * MIN });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 8;\n" }, "Change a");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + MIN })).puxou, "segurando");
  const sha = lerJson(c, "brain-deploy.json").segurando.sha;
  pedirPular(c, "f".repeat(40));
  const outro = readFileSync(join(c.raiz, ".git", "brain-deploy-pular.json"), "utf8");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).puxou, "segurando", "pedido para outro sha não libera");
  assert.equal(readFileSync(join(c.raiz, ".git", "brain-deploy-pular.json"), "utf8"), outro, "a rodada que segura não apaga o pedido");
  assert.equal(lerJson(c, "brain-deploy.json").segurando.desde, new Date(T0 + MIN).toISOString());

  pedirPular(c, sha);
  const r = await rodarDeploy({ ...o, agora: T0 + 3 * MIN });
  assert.equal(r.puxou, "puxou");
  assert.equal(r.status, "ok");
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), sha);
});

test("pedido de pular para um sha velho: commit novo na main recomeça a contagem", async (t) => {
  const { c, o } = separados(t, { segurarMs: 10 * MIN });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 9;\n" }, "Change a");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  pedirPular(c, lerJson(c, "brain-deploy.json").segurando.sha);
  c.empurrar({ "site/servidor/a.mjs": ARVORE["site/servidor/a.mjs"] }, "Revert a");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).puxou, "segurando");
  const { segurando } = lerJson(c, "brain-deploy.json");
  assert.equal(segurando.sha, git(c.raiz, "rev-parse", "origin/main"));
  assert.equal(segurando.desde, new Date(T0 + 2 * MIN).toISOString());
});

test("arquivo do pedido de pular quebrado: segura normal, sem exceção", async (t) => {
  const { c, o } = separados(t, { segurarMs: 10 * MIN });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 10;\n" }, "Change a");
  writeFileSync(join(c.raiz, ".git", "brain-deploy-pular.json"), "{quebrado");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + MIN })).puxou, "segurando");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).puxou, "segurando");
});

test("mudança no workspace durante a espera sobe na hora e não zera a espera do motor", async (t) => {
  const { c, s, ws, o, alertas } = separados(t, { segurarMs: 10 * MIN });
  await rodarDeploy({ ...o, agora: T0 });
  const antes = git(c.raiz, "rev-parse", "HEAD");
  c.empurrar({ "site/servidor/a.mjs": "export const a = 7;\n" }, "Change a");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  escrever(ws.dir, "config/pessoas.json", '{ "bia": {} }\n');
  git(ws.dir, "add", "-A"); git(ws.dir, "commit", "-q", "-m", "pessoas");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).status, "ok");
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), antes);
  const r = await rodarDeploy({ ...o, agora: T0 + 11 * MIN });
  assert.equal(r.puxou, "puxou");
  assert.equal(alertas.length, 1);
});

test("gerarUnitsDoCheckout: as units saem do servico.mjs que está no disco, não do carregado antes do pull", (t) => {
  // 7 dez 2026: o deploy puxou o template novo da unit da prospecção, mas gerou com o código velho na memória e
  // regravou a unit sem o EnvironmentFile.
  const motor = mkdtempSync(join(tmpdir(), "motor-novo-"));
  t.after(() => rmSync(motor, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  mkdirSync(join(motor, "ops", "operacao"), { recursive: true });
  writeFileSync(join(motor, "ops", "operacao", "servico.mjs"), [
    'import { writeFileSync, mkdirSync } from "node:fs";',
    'import { join } from "node:path";',
    "export function gerarUnits({ saida, workspace }) {",
    "  mkdirSync(saida, { recursive: true });",
    '  const a = join(saida, "brain-painel.service");',
    '  writeFileSync(a, "do disco " + workspace + "\\n");',
    '  return [{ nome: "painel", arquivos: [a] }];',
    "}",
  ].join("\n"));
  const saida = join(motor, "saida");
  const feitos = gerarUnitsDoCheckout({ motor, workspace: "/w", saida, node: process.execPath });
  assert.deepEqual(feitos.map((f) => f.nome), ["painel"]);
  assert.equal(readFileSync(feitos[0].arquivos[0], "utf8"), "do disco /w\n");
  writeFileSync(join(motor, "ops", "operacao", "servico.mjs"), 'export function gerarUnits() { throw new Error("template quebrado"); }\n');
  assert.throws(() => gerarUnitsDoCheckout({ motor, workspace: "/w", saida, node: process.execPath }), /template quebrado/);
});

const lerDeploy = (c) => JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8"));

test("aplicando está no arquivo quando o restart roda e some no fim bom", async (t) => {
  const c = montar(t), s = sistema();
  let visto = null;
  const executar = (cmd, args, o) => {
    if (cmd === "systemctl" && args.includes("restart")) visto = lerDeploy(c).aplicando ?? null;
    return s.executar(cmd, args, o);
  };
  const { o } = opcoes(c, s, { executar, agora: Date.parse("2026-12-01T12:00:00Z") });
  await rodarDeploy(o);
  c.empurrar({ "site/servidor/a.mjs": "export const a = 7;\n" }, "Change a");
  const r = await rodarDeploy(o);
  assert.equal(r.status, "ok");
  assert.deepEqual(visto, { sha: git(c.raiz, "rev-parse", "HEAD"), desde: "2026-12-01T12:00:00.000Z" });
  assert.equal("aplicando" in lerDeploy(c), false);
  assert.equal("caidos" in lerDeploy(c), false);
});

test("aplicando some na falha e no esperando", async (t) => {
  const c = montar(t), s = sistema();
  let ocupado = false;
  const { o } = opcoes(c, s, { ocupado: () => ({ ocupado }) });
  await rodarDeploy(o);
  c.empurrar({ "site/servidor/a.mjs": "export const a = ;\n" }, "Break a");
  assert.equal((await rodarDeploy(o)).status, "falhou");
  assert.equal("aplicando" in lerDeploy(c), false);
  assert.ok(lerDeploy(c).falhou);
  // Rastro velho de um deploy que morreu no meio não sobrevive ao "esperando".
  const f = join(c.raiz, ".git", "brain-deploy.json");
  writeFileSync(f, JSON.stringify({ ...lerDeploy(c), falhou: undefined, aplicando: { sha: "x", desde: "2026-12-01T00:00:00.000Z" } }));
  c.empurrar({ "site/servidor/a.mjs": "export const a = 8;\n" }, "Fix a");
  ocupado = true;
  assert.equal((await rodarDeploy(o)).status, "esperando");
  assert.equal("aplicando" in lerDeploy(c), false);
  assert.ok(lerDeploy(c).esperando);
});

test("caidos guarda o serviço que não voltou e o deploy bom seguinte tira", async (t) => {
  let derrubar = true, soGateway = false;
  const c = montar(t), s = sistema({ falhar: (cmd, args) => derrubar && cmd === "systemctl" && args.includes("is-active") && (!soGateway || args.at(-1).includes("gateway")) });
  const { o } = opcoes(c, s);
  await rodarDeploy(o);
  c.empurrar({ "ops/canal/telegram.mjs": "export const t = 2;\n" }, "Change telegram");
  assert.equal((await rodarDeploy(o)).status, "caiu");
  assert.deepEqual(lerDeploy(c).caidos, ["gateway"]);
  assert.equal("aplicando" in lerDeploy(c), false);
  // Um deploy que falha depois não apaga o aviso do serviço caído do anterior.
  c.empurrar({ "site/servidor/a.mjs": "export const a = ;\n" }, "Break a");
  assert.equal((await rodarDeploy(o)).status, "falhou");
  assert.deepEqual(lerDeploy(c).caidos, ["gateway"]);
  // Nem um deploy bom que não mexe nele, com ele ainda parado.
  soGateway = true;
  c.empurrar({ "site/servidor/a.mjs": "export const a = 4;\n" }, "Fix a");
  assert.equal((await rodarDeploy(o)).status, "ok");
  assert.deepEqual(lerDeploy(c).caidos, ["gateway"]);
  derrubar = false;
  c.empurrar({ "ops/canal/telegram.mjs": "export const t = 3;\n", "site/servidor/a.mjs": "export const a = 1;\n" }, "Change telegram again");
  assert.equal((await rodarDeploy(o)).status, "ok");
  assert.equal("caidos" in lerDeploy(c), false);
});

test("erro ao gravar aplicando não impede o deploy", async (t) => {
  const c = montar(t), s = sistema();
  const tmp = temporarioDe(join(c.raiz, ".git", "brain-deploy.json"));
  // Uma pasta no lugar do temporário faz toda gravação do estado falhar até o restart.
  const executar = (cmd, args, op) => {
    if (cmd === "systemctl" && args.includes("restart")) rmSync(tmp, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
    return s.executar(cmd, args, op);
  };
  const { o } = opcoes(c, s, { executar });
  await rodarDeploy(o);
  c.empurrar({ "site/servidor/a.mjs": "export const a = 9;\n" }, "Change a");
  mkdirSync(tmp);
  const r = await rodarDeploy(o);
  assert.equal(r.status, "ok");
  assert.ok(s.chamadas.includes("systemctl --user restart brain-painel.service"));
});

test("busca no Maps aberta segura o restart do painel até fechar; o HEAD não é anotado e a próxima rodada tenta de novo", async (t) => {
  const c = montar(t), s = sistema();
  const agora = Date.parse("2026-12-16T12:00:00Z");
  let abertas = [{ id: 7, estado: "rodando", desde: new Date(agora - 30 * 60_000).toISOString() }];
  const vistos = [];
  const { o } = opcoes(c, s, { agora, buscasAbertas: async (ws) => { vistos.push(ws); return abertas; } });
  await rodarDeploy(o);
  const anotado = JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8")).motor;
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a");
  const r = await rodarDeploy(o);
  assert.deepEqual([r.status, r.buscas, r.desde], ["esperando-busca", [7], abertas[0].desde]);
  assert.deepEqual(s.chamadas, [], "nada reinicia");
  assert.equal(JSON.parse(readFileSync(join(c.raiz, ".git", "brain-deploy.json"), "utf8")).motor, anotado, "o commit fica segurado");
  assert.equal(vistos.at(-1), c.raiz, "olha o banco do workspace");
  abertas = [{ id: 8, estado: "na-fila", desde: new Date(agora - 60_000).toISOString() }];
  assert.equal((await rodarDeploy(o)).status, "esperando-busca", "na fila também segura");
  abertas = [];
  const ok = await rodarDeploy(o);
  assert.equal(ok.status, "ok");
  assert.equal(ok.buscasVencidas, undefined);
  assert.deepEqual(s.chamadas, ["systemctl --user restart brain-painel.service", "systemctl --user is-active --quiet brain-painel.service"]);
});

test("busca aberta há mais que o teto não segura: o deploy segue e diz qual era; mudança que não reinicia o painel nem olha", async (t) => {
  const c = montar(t), s = sistema();
  const agora = Date.parse("2026-12-16T12:00:00Z");
  let olhou = 0;
  const velha = [{ id: 3, estado: "rodando", desde: new Date(agora - TETO_ESPERA_BUSCA_MS).toISOString() }];
  const { o } = opcoes(c, s, { agora, buscasAbertas: async () => { olhou++; return velha; } });
  await rodarDeploy(o);
  c.empurrar({ "ops/canal/telegram.mjs": "export const t = 2;\n" }, "Change telegram");
  assert.equal((await rodarDeploy(o)).status, "ok");
  assert.equal(olhou, 0, "só o gateway reinicia: a busca não corre risco");
  c.empurrar({ "site/servidor/a.mjs": "export const a = 6;\n" }, "Change a");
  const r = await rodarDeploy(o);
  assert.equal(r.status, "ok");
  assert.deepEqual(r.buscasVencidas, [3]);
  assert.ok(s.chamadas.includes("systemctl --user restart brain-painel.service"));
});

test("buscasAbertasNoBanco: só rodando e na-fila, com o início ou a criação; sem URL ou com o banco fora, lista vazia", { skip: semBanco }, async (t) => {
  const banco = await bancoDeTeste(t, { migrado: true });
  const inicio = new Date("2026-12-16T10:00:00Z");
  const inserir = async (estado, comInicio) => Number((await banco.consultar(
    "insert into prospeccao_buscas (agente, nicho, estado, inicio) values ('vendas', 'marmoraria', $1, $2) returning id", [estado, comInicio ? inicio : null])).rows[0].id);
  const rodando = await inserir("rodando", true);
  const naFila = await inserir("na-fila", false);
  for (const e of ["pronta", "falhou", "interrompida"]) await inserir(e, true);
  const { rows: [{ criada }] } = await banco.consultar("select criada from prospeccao_buscas where id = $1", [naFila]);
  assert.deepEqual(await buscasAbertasNoBanco({ banco }), [
    { id: rodando, estado: "rodando", desde: inicio.toISOString() },
    { id: naFila, estado: "na-fila", desde: new Date(criada).toISOString() },
  ]);
  assert.deepEqual(await buscasAbertasNoBanco({ banco: { consultar: async () => { throw new Error("fora do ar"); } } }), []);
});

test("buscasAbertasNoBanco sem BRAIN_DB_URL nem .env: lista vazia, sem abrir conexão", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "deploy-sem-url-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const antes = process.env.BRAIN_DB_URL;
  delete process.env.BRAIN_DB_URL;
  t.after(() => { if (antes !== undefined) process.env.BRAIN_DB_URL = antes; });
  assert.deepEqual(await buscasAbertasNoBanco({ workspace: tmp }), []);
});

// ---- esperarTestes: o motor só sobe com o testes.yml verde ----
const URL_DO_RUN = "https://github.com/dono/motor/actions/runs/9";
// O `separados` com as chaves do cliente e um gh falso: `gh.runs(sha)` e `gh.jobs` são o que o GitHub diria (null: fora do ar).
function comGh(t, chaves, extra = {}) {
  const gh = { conclusao: null, jobs: [], fora: false, chamadas: [] };
  const b = separados(t, { segurarMs: 10 * MIN, ...extra });
  escrever(b.ws.dir, "config/cliente.json", JSON.stringify({ nome: "Escritório", canalMotor: "main", ...chaves }));
  git(b.ws.dir, "add", "-A"); git(b.ws.dir, "commit", "-q", "--allow-empty", "-m", "cliente");
  const base = b.o.executar;
  b.o.executar = (cmd, args, op) => {
    if (cmd === "git" && args[0] === "remote") return { status: 0, stdout: "git@github-motor:dono/motor.git\n", stderr: "" };
    if (cmd !== "gh") return base(cmd, args, op);
    gh.chamadas.push(args);
    if (gh.fora) return { status: 1, stdout: "", stderr: "timeout" };
    if (args[1] === "view") return { status: 0, stdout: JSON.stringify({ jobs: gh.jobs }), stderr: "" };
    const headSha = args[args.indexOf("--commit") + 1];
    const run = gh.conclusao && { databaseId: 9, attempt: 1, status: gh.conclusao === "rodando" ? "in_progress" : "completed", conclusion: gh.conclusao, headSha, createdAt: "2026-12-03T12:01:00Z", url: URL_DO_RUN };
    return { status: 0, stdout: JSON.stringify(run ? [run] : []), stderr: "" };
  };
  return { ...b, gh };
}
const COM_PASSO = [{ name: "tests", conclusion: "failure", steps: [{ name: "Tests" }] }];

test("esperarTestes: rodando espera além dos 10 min, sem aviso; verde sobe na hora", async (t) => {
  const { c, o, gh, alertas } = comGh(t, { esperarTestes: true });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a");
  gh.conclusao = "rodando";
  assert.equal((await rodarDeploy({ ...o, agora: T0 + MIN })).puxou, "segurando");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 12 * MIN })).puxou, "segurando", "o relógio não libera");
  assert.equal(lerJson(c, "brain-deploy.json").segurando.testes.estado, "rodando");
  assert.equal(gh.chamadas.length, 2, "uma consulta por rodada");
  gh.conclusao = "success";
  const r = await rodarDeploy({ ...o, agora: T0 + 13 * MIN });
  assert.deepEqual([r.puxou, r.status], ["puxou", "ok"]);
  assert.equal("segurando" in lerJson(c, "brain-deploy.json"), false);
  assert.deepEqual(alertas, []);
});

test("esperarTestes: já verde na primeira rodada sobe sem esperar 10 min", async (t) => {
  const { c, o, gh } = comGh(t, { esperarTestes: true });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a");
  gh.conclusao = "success";
  assert.equal((await rodarDeploy({ ...o, agora: T0 + MIN })).puxou, "puxou");
});

test("esperarTestes: vermelho não sobe, avisa uma vez com o job e o link (nem no dia seguinte); commit novo recomeça", async (t) => {
  const { c, o, gh, alertas } = comGh(t, { esperarTestes: true });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 6;\n" }, "Break a");
  gh.conclusao = "failure"; gh.jobs = COM_PASSO;
  for (const m of [1, 2, 20, 26 * 60]) assert.equal((await rodarDeploy({ ...o, agora: T0 + m * MIN })).puxou, "segurando");
  assert.equal(alertas.length, 1);
  assert.match(alertas[0].assunto, /os testes falharam/);
  assert.match(alertas[0].linhas.join("\n"), /tests/);
  assert.ok(alertas[0].linhas.join("\n").includes(URL_DO_RUN));
  assert.equal(gh.chamadas.filter((a) => a[1] === "view").length, 1, "os jobs só uma vez");
  c.empurrar({ "site/servidor/a.mjs": "export const a = 7;\n" }, "Fix a");
  await rodarDeploy({ ...o, agora: T0 + 27 * 60 * MIN });
  assert.equal(alertas.length, 2, "sha novo, aviso novo");
  gh.conclusao = "success";
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 27 * 60 * MIN + MIN })).puxou, "puxou");
});

test("esperarTestes: alerta que não saiu é tentado de novo na rodada seguinte", async (t) => {
  let saidas = 0;
  const { c, o, gh } = comGh(t, { esperarTestes: true }, { alertar: async () => (++saidas === 1 ? "falhou" : "enviado") });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 6;\n" }, "Break a");
  gh.conclusao = "failure"; gh.jobs = COM_PASSO;
  for (const m of [1, 2, 3]) await rodarDeploy({ ...o, agora: T0 + m * MIN });
  assert.equal(saidas, 2);
});

test("esperarTestes: job sem nenhum passo (cota), nenhuma execução e gh fora do ar não sobem e avisam uma vez; Publicar agora libera", async (t) => {
  for (const [nome, preparar, primeiro] of [
    ["cota", (gh) => { gh.conclusao = "failure"; gh.jobs = [{ name: "tests", conclusion: "failure", steps: [] }]; }, 1],
    ["nenhuma execução", () => {}, 31],
    ["gh fora do ar", (gh) => { gh.fora = true; }, 31],
  ]) {
    const { c, o, gh, alertas } = comGh(t, { esperarTestes: true });
    await rodarDeploy({ ...o, agora: T0 });
    c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a");
    preparar(gh);
    for (const m of [1, 12, 31, 32, 60]) {
      assert.equal((await rodarDeploy({ ...o, agora: T0 + m * MIN })).puxou, "segurando", nome);
      assert.equal(alertas.length, m >= primeiro ? 1 : 0, `${nome} aos ${m} min`);
    }
    assert.match(alertas[0].assunto, /os testes não rodaram/, nome);
    assert.match(alertas[0].linhas.join("\n"), /"Publicar agora"/, nome);
    pedirPular(c, lerJson(c, "brain-deploy.json").segurando.sha);
    assert.equal((await rodarDeploy({ ...o, agora: T0 + 61 * MIN })).puxou, "puxou", nome);
  }
});

test("esperarTestes: Publicar agora libera também com teste vermelho", async (t) => {
  const { c, o, gh } = comGh(t, { esperarTestes: true });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 6;\n" }, "Break a");
  gh.conclusao = "failure"; gh.jobs = COM_PASSO;
  await rodarDeploy({ ...o, agora: T0 + MIN });
  pedirPular(c, lerJson(c, "brain-deploy.json").segurando.sha);
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).puxou, "puxou");
});

test("esperarTestes: checkout destacado ou com commit local volta ao que estava no ar, não à main sem teste", async (t) => {
  const { c, o, gh, alertas } = comGh(t, { esperarTestes: true });
  await rodarDeploy({ ...o, agora: T0 });
  const bom = git(c.raiz, "rev-parse", "HEAD");
  c.empurrar({ "site/servidor/a.mjs": "export const a = 6;\n" }, "Untested");
  gh.conclusao = "rodando";
  git(c.raiz, "checkout", "-q", "--detach", "HEAD");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  assert.deepEqual([git(c.raiz, "rev-parse", "HEAD"), git(c.raiz, "symbolic-ref", "--short", "HEAD")], [bom, "main"]);
  escrever(c.raiz, "ops/comum/util.mjs", "export const u = 9;\n"); git(c.raiz, "commit", "-q", "-am", "local");
  await rodarDeploy({ ...o, agora: T0 + 2 * MIN });
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), bom);
  assert.equal(alertas.filter((a) => a.chave === "motor-mexido").length, 2);
  await rodarDeploy({ ...o, agora: T0 + 3 * MIN });
  assert.equal(alertas.length, 2, "não repete");
});

test("esperarTestes desligado com um commit esperando: volta a valer a hora em que ele chegou", async (t) => {
  const { c, ws, o } = comGh(t, { esperarTestes: true });
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  escrever(ws.dir, "config/cliente.json", JSON.stringify({ canalMotor: "main" }));
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).puxou, "segurando");
  assert.deepEqual(Object.keys(lerJson(c, "brain-deploy.json").segurando), ["sha", "desde"]);
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 11 * MIN })).puxou, "puxou");
});

test("esperarTestes desligado (o padrão): nenhuma chamada ao gh e a espera de 10 min de sempre", async (t) => {
  const { c, o, gh, alertas } = comGh(t, {});
  await rodarDeploy({ ...o, agora: T0 });
  c.empurrar({ "site/servidor/a.mjs": "export const a = 5;\n" }, "Change a");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  assert.deepEqual(Object.keys(lerJson(c, "brain-deploy.json").segurando), ["sha", "desde"]);
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 11 * MIN })).puxou, "puxou");
  assert.deepEqual([gh.chamadas.length, alertas.length], [0, 1]);
});

// ---- voltarSozinho: o deploy que derruba o painel ou o gateway volta ao commit anterior ----
// `caiCom(texto)`: com este conteúdo em site/servidor/a.mjs o painel não responde. É o disco que decide, como na VPS.
function comVolta(t, { caiCom = (a) => a.includes("ruim"), chaves = { voltarSozinho: true }, ...extra } = {}) {
  const visto = { respondeu: 0 };
  const b = comGh(t, chaves, { segurarMs: 0, painelResponde: async () => { visto.respondeu++; return !caiCom(readFileSync(join(b.c.raiz, "site/servidor/a.mjs"), "utf8")); }, ...extra });
  return { ...b, visto, head: () => git(b.c.raiz, "rev-parse", "HEAD") };
}
const RUIM = { "site/servidor/a.mjs": "export const a = 'ruim';\n" };
const pedirPularEm = (c, sha, em) => writeFileSync(join(c.raiz, ".git", "brain-deploy-pular.json"), JSON.stringify({ sha, quando: new Date(em).toISOString() }));

test("voltarSozinho: painel que não responde faz o motor voltar, reiniciar e avisar; o sha ruim não é tentado de novo", async (t) => {
  const { c, s, o, alertas, head } = comVolta(t);
  await rodarDeploy({ ...o, agora: T0 });
  const bom = head();
  c.empurrar(RUIM, "Break the panel");
  const r = await rodarDeploy({ ...o, agora: T0 + MIN });
  const ruim = git(c.raiz, "rev-parse", "origin/main");
  assert.deepEqual([r.status, r.sha, r.voltouPara, r.caidos], ["voltou", ruim, bom, ["painel"]]);
  assert.deepEqual([head(), git(c.raiz, "symbolic-ref", "--short", "HEAD")], [bom, "main"]);
  assert.equal(s.chamadas.filter((x) => x.endsWith("restart brain-painel.service")).length, 2, "sobe o ruim, sobe o anterior");
  const e = lerDeploy(c);
  assert.deepEqual([e.motor, e.voltou.sha, "caidos" in e, "aplicando" in e], [bom, ruim, false, false]);
  assert.equal(alertas.length, 1);
  assert.match(alertas[0].assunto, new RegExp(`deploy ${ruim.slice(0, 7)} desfeito: voltei para ${bom.slice(0, 7)}`));
  assert.ok(alertas[0].linhas.includes("- Break the panel"));

  s.chamadas.length = 0;
  for (const m of [2, 3, 20, 26 * 60]) assert.equal((await rodarDeploy({ ...o, agora: T0 + m * MIN })).status, "em-dia");
  assert.deepEqual([s.chamadas, alertas.length, head()], [[], 1, bom], "nada em laço");

  c.empurrar({ "site/servidor/a.mjs": "export const a = 'bom';\n" }, "Fix the panel");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 27 * 60 * MIN })).status, "ok", "commit novo sobe");
  assert.equal("voltou" in lerDeploy(c), false);
});

test("voltarSozinho: o workspace que muda depois da volta não apaga a marca nem traz o sha ruim", async (t) => {
  const { c, ws, o, head } = comVolta(t);
  await rodarDeploy({ ...o, agora: T0 });
  const bom = head();
  c.empurrar(RUIM, "Break");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  escrever(ws.dir, "config/pessoas.json", '{ "bia": {} }\n'); git(ws.dir, "commit", "-q", "-am", "pessoas");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).status, "ok");
  // Mexido, commit local e checkout destacado: guardarMexido e realinharComMain voltam ao bom, nunca à main ruim.
  escrever(c.raiz, "ops/comum/util.mjs", "mexido\n");
  await rodarDeploy({ ...o, agora: T0 + 3 * MIN });
  escrever(c.raiz, "ops/comum/util.mjs", "export const u = 9;\n"); git(c.raiz, "commit", "-q", "-am", "local");
  await rodarDeploy({ ...o, agora: T0 + 4 * MIN });
  assert.equal(head(), bom);
  git(c.raiz, "checkout", "-q", "--detach", "HEAD");
  await rodarDeploy({ ...o, agora: T0 + 5 * MIN });
  assert.equal(head(), bom);
  assert.equal(lerDeploy(c).voltou.sha, git(c.raiz, "rev-parse", "origin/main"));
});

test("voltarSozinho: Publicar agora força o sha ruim uma vez; o pedido velho não vira laço", async (t) => {
  const { c, s, o, head } = comVolta(t);
  await rodarDeploy({ ...o, agora: T0 });
  const bom = head();
  c.empurrar(RUIM, "Break");
  await rodarDeploy({ ...o, agora: T0 + MIN });
  const ruim = lerDeploy(c).voltou.sha;
  pedirPularEm(c, ruim, T0 + 2 * MIN);
  s.chamadas.length = 0;
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 3 * MIN })).status, "voltou");
  for (const m of [4, 5]) assert.equal((await rodarDeploy({ ...o, agora: T0 + m * MIN })).status, "em-dia");
  assert.equal(s.chamadas.filter((x) => x.includes(" restart ")).length, 2);
  assert.equal(head(), bom);
  // Conserto por fora (o .env, por exemplo): forçado de novo, agora fica.
  const { o: o2 } = { o: { ...o, painelResponde: async () => true } };
  pedirPularEm(c, ruim, T0 + 6 * MIN);
  assert.equal((await rodarDeploy({ ...o2, agora: T0 + 7 * MIN })).status, "ok");
  assert.equal(head(), ruim);
});

test("voltarSozinho: com o lock mudado roda npm ci na ida e na volta; o gateway caído também faz voltar", async (t) => {
  let ruimNoAr = false;
  const { c, s, o, head } = comVolta(t, { caiCom: () => false });
  const base = o.executar;
  o.executar = (cmd, args, op) => {
    if (cmd === "systemctl" && args.includes("is-active") && args.at(-1) === "brain-gateway.service") { base(cmd, args, op); return { status: ruimNoAr && existsSync(join(c.raiz, "novo.txt")) ? 1 : 0, stdout: "", stderr: "" }; }
    return base(cmd, args, op);
  };
  await rodarDeploy({ ...o, agora: T0 });
  const bom = head();
  ruimNoAr = true;
  c.empurrar({ "package-lock.json": '{"v":2}\n', "novo.txt": "x\n" }, "Bump lock");
  const r = await rodarDeploy({ ...o, agora: T0 + MIN });
  assert.deepEqual([r.status, r.caidos, head()], ["voltou", ["gateway"], bom]);
  assert.equal(s.chamadas.filter((x) => x.startsWith("npm ci")).length, 2);
  assert.ok(s.chamadas.lastIndexOf("npm ci --no-audit --no-fund") < s.chamadas.lastIndexOf("systemctl --user restart brain-gateway.service"));
});

test("voltarSozinho: se a volta também falha, para e alerta, sem tentar de novo", async (t) => {
  const { c, s, o, alertas, head } = comVolta(t, { caiCom: () => ligado });
  let ligado = false;
  await rodarDeploy({ ...o, agora: T0 });
  const bom = head();
  ligado = true;
  c.empurrar(RUIM, "Break");
  const r = await rodarDeploy({ ...o, agora: T0 + MIN });
  assert.equal(r.status, "caiu");
  assert.equal(head(), bom);
  assert.deepEqual(lerDeploy(c).caidos, ["painel"]);
  assert.equal(alertas.length, 1);
  assert.match(alertas[0].assunto, /a volta para .* falhou/);
  s.chamadas.length = 0;
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).status, "em-dia");
  assert.deepEqual(s.chamadas, []);
  // Já estava caído: o commit seguinte que também não levanta não tem para onde voltar.
  c.empurrar({ "site/servidor/a.mjs": "export const a = 'ruim 2';\n" }, "Try again");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 3 * MIN })).status, "caiu");
  assert.equal(s.chamadas.filter((x) => x.includes(" restart ")).length, 1);
});

test("voltarSozinho: git ou npm que falha na volta alerta e não entra em laço", async (t) => {
  for (const onde of ["git", "npm"]) {
    const { c, s, o, alertas } = comVolta(t);
    const base = o.executar;
    let ida = 0;
    o.executar = (cmd, args, op) => {
      if (onde === "git" && cmd === "git" && args[0] === "reset" && args.at(-1) !== "HEAD") return { status: 1, stdout: "", stderr: "index.lock" };
      if (onde === "npm" && cmd === "npm" && ++ida > 1) return { status: 1, stdout: "", stderr: "ENOSPC" };
      return base(cmd, args, op);
    };
    await rodarDeploy({ ...o, agora: T0 });
    c.empurrar({ ...RUIM, "package-lock.json": '{"v":2}\n' }, "Break");
    assert.equal((await rodarDeploy({ ...o, agora: T0 + MIN })).status, "caiu", onde);
    assert.match(alertas[0].linhas.join("\n"), onde === "git" ? /index\.lock/ : /ENOSPC/);
    s.chamadas.length = 0;
    assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).status, "em-dia", onde);
    assert.deepEqual([s.chamadas, alertas.length], [[], 1], onde);
  }
});

test("voltarSozinho: a migração que já rodou não impede a volta, e o aviso diz qual ficou no banco", async (t) => {
  const { c, o, alertas, head } = comVolta(t);
  await rodarDeploy({ ...o, agora: T0 });
  const bom = head();
  c.empurrar({ ...RUIM, "ops/comum/banco/migracoes/042-nova.sql": "select 1;\n" }, "Break with migration");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + MIN })).status, "voltou");
  assert.equal(head(), bom);
  assert.match(alertas[0].linhas.join("\n"), /042-nova\.sql/);
});

test("voltarSozinho no canal estavel: volta para a versão anterior e não refaz o checkout da tag ruim", async (t) => {
  const { c, o, head } = comVolta(t, { chaves: { voltarSozinho: true, canalMotor: "estavel" } });
  const marcar = () => { git(c.raiz, "fetch", "-q", "origin"); git(c.raiz, "push", "-q", "-f", "origin", "origin/main:refs/tags/estavel"); };
  marcar();
  await rodarDeploy({ ...o, agora: T0 });
  await rodarDeploy({ ...o, agora: T0 });
  const bom = head();
  c.empurrar(RUIM, "Break"); marcar();
  assert.equal((await rodarDeploy({ ...o, agora: T0 + MIN })).status, "voltou");
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 2 * MIN })).puxou, "segurando");
  assert.equal(head(), bom);
  c.empurrar({ "site/servidor/a.mjs": "export const a = 'bom';\n" }, "Fix"); marcar();
  assert.equal((await rodarDeploy({ ...o, agora: T0 + 3 * MIN })).status, "ok");
});

test("voltarSozinho desligado, um repo só, ou navegador caído: só o alerta de sempre", async (t) => {
  const desligado = comVolta(t, { chaves: {} });
  await rodarDeploy({ ...desligado.o, agora: T0 });
  desligado.c.empurrar(RUIM, "Break");
  assert.equal((await rodarDeploy({ ...desligado.o, agora: T0 + MIN })).status, "ok", "sem a chave vale só o is-active");
  assert.equal(desligado.visto.respondeu, 0);

  const c = montar(t), s = sistema({ falhar: (cmd, args) => cmd === "systemctl" && args.includes("is-active") });
  const { o } = opcoes(c, s, { painelResponde: async () => false });
  escrever(c.raiz, "config/cliente.json", JSON.stringify({ voltarSozinho: true }));
  git(c.raiz, "add", "-A"); git(c.raiz, "commit", "-q", "-m", "cliente"); git(c.raiz, "push", "-q", "origin", "main");
  await rodarDeploy(o);
  escrever(c.raiz, "site/servidor/a.mjs", RUIM["site/servidor/a.mjs"]); git(c.raiz, "commit", "-q", "-am", "Break");
  const ruim = git(c.raiz, "rev-parse", "HEAD");
  assert.equal((await rodarDeploy(o)).status, "caiu");
  assert.equal(git(c.raiz, "rev-parse", "HEAD"), ruim, "a pasta com os dados do cliente nunca é desfeita");
});

test("painelResponde: qualquer resposta HTTP conta como vivo; porta fechada, não, depois das tentativas", async (t) => {
  const servidor = createServer((_, res) => { res.statusCode = 500; res.end("x"); });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${servidor.address().port}/`;
  let dormidas = 0;
  const dormir = async () => { dormidas++; };
  assert.equal(await painelResponde({ url, dormir }), true);
  assert.equal(dormidas, 0);
  servidor.closeAllConnections(); await new Promise((ok) => servidor.close(ok));
  assert.equal(await painelResponde({ url, dormir, tentativas: 3 }), false);
  assert.equal(dormidas, 2);
});
