import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { devida, lerTarefas, rodarTarefas } from "./tarefas.mjs";
import { ultimasExecucoes } from "../aprovacao/crons.mjs";
import { ultimoEnvio } from "../../site/servidor/telegram.mjs";

function ws(t, { tarefas, arquivos = {} } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "tarefas-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  execFileSync("git", ["init", "-q", raiz]);
  for (const [rel, texto] of Object.entries(arquivos)) { mkdirSync(dirname(join(raiz, rel)), { recursive: true }); writeFileSync(join(raiz, rel), texto); }
  if (tarefas !== undefined) { mkdirSync(join(raiz, "config"), { recursive: true }); writeFileSync(join(raiz, "config", "tarefas.json"), typeof tarefas === "string" ? tarefas : JSON.stringify(tarefas)); }
  return raiz;
}
const ENV = { ...process.env, A: "valor-a" };
// O registrar de verdade (registrarErro com unico) separa por dia com Date.now(), porque lerTarefas não recebe agora.
// Na produção está certo; aqui o stub só conta as chamadas. Não "consertar" passando agora ao lerTarefas.
const NADA = () => assert.fail("não devia registrar");
const X = { "tarefas/x.mjs": "console.log('{}');\n" };
const linhasDoLog = (raiz) => readFileSync(join(raiz, "estado", "crons.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("lerTarefas: sem config/tarefas.json, nada e nenhum erro", (t) => {
  assert.deepEqual(lerTarefas(ws(t), { env: ENV, registrar: NADA }), { tarefas: {}, invalidas: [] });
});

test("lerTarefas: diarioAs e cada válidos, normalizados", (t) => {
  const raiz = ws(t, { arquivos: X, tarefas: { coleta: { arquivo: "tarefas/x.mjs", diarioAs: "06:00", env: ["A"] }, hora: { arquivo: "tarefas/x.mjs", cada: "1h", env: [] } } });
  assert.deepEqual(lerTarefas(raiz, { env: ENV, registrar: NADA }), { invalidas: [], tarefas: {
    coleta: { arquivo: "tarefas/x.mjs", env: ["A"], diarioAs: "06:00" },
    hora: { arquivo: "tarefas/x.mjs", env: [], cada: "1h", minutos: 60 } } });
});

const INVALIDAS = {
  "nome com maiúscula": [{ Coleta: { arquivo: "tarefas/x.mjs", cada: "1h", env: [] } }, "?", /nome inválido/],
  "arquivo fora": [{ t: { arquivo: "../fora.mjs", cada: "1h", env: [] } }, "t", /arquivo fora do workspace/],
  "arquivo absoluto": [{ t: { arquivo: join(tmpdir(), "x.mjs"), cada: "1h", env: [] } }, "t", /arquivo inválido/],
  "arquivo que não existe": [{ t: { arquivo: "tarefas/nao.mjs", cada: "1h", env: [] } }, "t", /arquivo tarefas\/nao\.mjs não existe/],
  "arquivo que não é .mjs nem .js": [{ t: { arquivo: "tarefas/x.txt", cada: "1h", env: [] } }, "t", /arquivo inválido/],
  "arquivo com barra invertida": [{ t: { arquivo: "tarefas\\x.mjs", cada: "1h", env: [] } }, "t", /arquivo inválido/],
  "env minúsculo": [{ t: { arquivo: "tarefas/x.mjs", cada: "1h", env: ["a"] } }, "t", /env inválido/],
  "variável faltando": [{ t: { arquivo: "tarefas/x.mjs", cada: "1h", env: ["A", "FALTA"] } }, "t", /variável faltando no \.env: FALTA/],
  "sem horário": [{ t: { arquivo: "tarefas/x.mjs", env: [] } }, "t", /diarioAs \(HH:MM\) ou cada/],
  "os dois horários": [{ t: { arquivo: "tarefas/x.mjs", diarioAs: "06:00", cada: "1h", env: [] } }, "t", /diarioAs \(HH:MM\) ou cada/],
  "diarioAs 6:00": [{ t: { arquivo: "tarefas/x.mjs", diarioAs: "6:00", env: [] } }, "t", /diarioAs inválido/],
  "diarioAs 24:00": [{ t: { arquivo: "tarefas/x.mjs", diarioAs: "24:00", env: [] } }, "t", /diarioAs inválido/],
  "cada 5min": [{ t: { arquivo: "tarefas/x.mjs", cada: "5min", env: [] } }, "t", /cada inválido/],
  "cada 25h": [{ t: { arquivo: "tarefas/x.mjs", cada: "25h", env: [] } }, "t", /cada inválido/],
  "cada 1d": [{ t: { arquivo: "tarefas/x.mjs", cada: "1d", env: [] } }, "t", /cada inválido/],
};
for (const [caso, [tarefas, nome, motivo]] of Object.entries(INVALIDAS)) {
  test(`lerTarefas: ${caso} fica de fora e vira um registro`, (t) => {
    const erros = [];
    const r = lerTarefas(ws(t, { arquivos: { ...X, "tarefas/x.txt": "" }, tarefas }), { env: ENV, registrar: (_, e) => erros.push(e) });
    assert.deepEqual(r.tarefas, {});
    assert.equal(r.invalidas.length, 1);
    assert.equal(r.invalidas[0].nome, nome);
    assert.match(r.invalidas[0].motivo, motivo);
    assert.equal(erros.length, 1);
    assert.equal(erros[0].origem, "timer");
    assert.equal(erros[0].tipo, "tarefa-invalida");
  });
}

test("lerTarefas: link dentro do workspace que aponta para fora fica de fora", { skip: process.platform === "win32" && "link simbólico pede permissão no Windows" }, (t) => {
  const fora = mkdtempSync(join(tmpdir(), "tarefas-fora-"));
  t.after(() => rmSync(fora, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(fora, "fora.mjs"), "console.log('{}');\n");
  const raiz = ws(t, { tarefas: { t: { arquivo: "tarefas/link.mjs", cada: "1h", env: [] } } });
  mkdirSync(join(raiz, "tarefas"), { recursive: true });
  symlinkSync(join(fora, "fora.mjs"), join(raiz, "tarefas", "link.mjs"));
  const r = lerTarefas(raiz, { env: ENV, registrar: () => {} });
  assert.deepEqual(r.tarefas, {});
  assert.match(r.invalidas[0].motivo, /arquivo fora do workspace/);
});

test("lerTarefas: arquivo que não é JSON, ou não é objeto, registra e não lança", (t) => {
  for (const [texto, motivo] of [["{ quebrado", /não é JSON válido/], ["[]", /não é um objeto/]]) {
    const erros = [];
    const r = lerTarefas(ws(t, { tarefas: texto }), { env: ENV, registrar: (_, e) => erros.push(e) });
    assert.deepEqual(r.tarefas, {});
    assert.equal(r.invalidas[0].nome, "?");
    assert.match(r.invalidas[0].motivo, motivo);
    assert.equal(erros.length, 1);
  }
});

test("devida: diarioAs no fuso de São Paulo, uma vez por dia de lá", () => {
  const t = { diarioAs: "06:00" };
  assert.equal(devida(t, undefined, Date.parse("2026-12-05T08:59:00Z")), false); // 05:59 em São Paulo
  assert.equal(devida(t, undefined, Date.parse("2026-12-05T09:00:00Z")), true);
  assert.equal(devida(t, { ok: "2026-12-05" }, Date.parse("2026-12-05T12:00:00Z")), false);
  assert.equal(devida(t, { ok: "2026-12-04", tentativa: Date.parse("2026-12-05T09:00:00Z") }, Date.parse("2026-12-05T09:15:00Z")), true); // falhou às 06:00, tenta de novo
  assert.equal(devida(t, { ok: "2026-12-05" }, Date.parse("2026-12-06T02:00:00Z")), false); // 23:00 do dia 5 em São Paulo
});

test("devida: cada conta da última tentativa, com um minuto de folga", () => {
  const t = { cada: "1h", minutos: 60 };
  const agora = Date.parse("2026-12-05T12:00:00Z");
  assert.equal(devida(t, undefined, agora), true);
  assert.equal(devida(t, { tentativa: agora - 59 * 60_000 }, agora), true);
  assert.equal(devida(t, { tentativa: agora - 58 * 60_000 }, agora), false);
});

test("rodarTarefas: sem config/tarefas.json devolve null e não cria estado nem log", async (t) => {
  const raiz = ws(t);
  assert.equal(await rodarTarefas(raiz, { env: ENV, registrar: NADA }), null);
  assert.ok(!existsSync(join(raiz, ".git", "brain-tarefas-estado.json")));
  assert.ok(!existsSync(join(raiz, "estado", "crons.log")));
});

test("rodarTarefas: pasta fora do git e sem config/tarefas.json devolve null sem chamar o git", async (t) => {
  // pastaDeEstado (crons.mjs:199) lança fora de um repositório: devolver null prova que a saída cedo vem antes dele.
  const raiz = mkdtempSync(join(tmpdir(), "tarefas-sem-git-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.equal(await rodarTarefas(raiz, { env: ENV, registrar: NADA }), null);
  assert.deepEqual(readdirSync(raiz), []);
});

test("rodarTarefas: o filho recebe as duas raízes e só as variáveis declaradas; o log leva só o resumo numérico", async (t) => {
  const espia = [
    'import { writeFileSync } from "node:fs";',
    'writeFileSync("saida.json", JSON.stringify({ cwd: process.cwd(), motor: process.env.BRAIN_MOTOR, workspace: process.env.BRAIN_WORKSPACE, gh: process.env.GH_CONFIG_DIR, chaves: Object.keys(process.env) }));',
    'console.log("linha qualquer");',
    'console.log(JSON.stringify({ criados: 1, fatos: 2, texto: "não vai", ligado: true, "Ruim": 3 }));',
  ].join("\n");
  const raiz = ws(t, { arquivos: { "tarefas/espia.mjs": espia }, tarefas: { espia: { arquivo: "tarefas/espia.mjs", cada: "1h", env: ["A"] } } });
  const env = { ...ENV, SEGREDO: "nao-passa", BRAIN_DB_URL: "postgres://x", TELEGRAM_BOT_TOKEN: "t", BRAIN_RAIZ: "/outra", BRAIN_WORKSPACE: "/outro" };
  const agora = Date.parse("2026-12-05T12:00:00Z");
  const r = await rodarTarefas(raiz, { agora, env, motor: "C:/motor-de-mentira", registrar: NADA });
  assert.deepEqual(r.falhas, []);
  assert.equal(r.rodadas.length, 1);
  assert.equal(typeof r.rodadas[0].ms, "number");
  assert.deepEqual({ ...r.rodadas[0], ms: 0 }, { tarefa: "espia", ok: true, ms: 0, resumo: { criados: 1, fatos: 2, ligado: true } });
  const saida = JSON.parse(readFileSync(join(raiz, "saida.json"), "utf8"));
  assert.equal(realpathSync(saida.cwd), realpathSync(raiz));
  assert.equal(saida.motor, "C:/motor-de-mentira");
  assert.equal(saida.workspace, raiz);
  assert.ok(saida.chaves.includes("A"));
  for (const k of ["SEGREDO", "BRAIN_DB_URL", "TELEGRAM_BOT_TOKEN", "BRAIN_RAIZ"]) assert.ok(!saida.chaves.includes(k), k);
  // GH_CONFIG_DIR fica, numa pasta vazia: sem ele, o gh do script acharia o login do dono pelo HOME.
  assert.ok(saida.chaves.includes("GH_CONFIG_DIR"));
  assert.ok(saida.gh && existsSync(saida.gh));
  assert.deepEqual(readdirSync(saida.gh), []);
  const [linha] = linhasDoLog(raiz);
  assert.deepEqual({ ...linha, ms: 0 }, { quando: "2026-12-05T12:00:00.000Z", tarefa: "espia", ok: true, ms: 0, resumo: { criados: 1, fatos: 2, ligado: true } });
  assert.deepEqual(ultimasExecucoes(raiz), {});
  assert.equal(ultimoEnvio(raiz), null);
});

test("rodarTarefas: diarioAs que falha tenta de novo na rodada seguinte; depois de dar certo, só amanhã", async (t) => {
  const talvez = 'import { existsSync } from "node:fs";\nif (existsSync("falhar")) { console.error("linha 1\\ndeu errado"); process.exit(1); }\nconsole.log(JSON.stringify({ feitos: 1 }));\n';
  const raiz = ws(t, { arquivos: { "tarefas/talvez.mjs": talvez, falhar: "" }, tarefas: { talvez: { arquivo: "tarefas/talvez.mjs", diarioAs: "06:00", env: [] } } });
  const erros = [];
  const rodar = (iso) => rodarTarefas(raiz, { agora: Date.parse(iso), env: ENV, registrar: (_, e) => erros.push(e) });
  const r1 = await rodar("2026-12-05T09:00:00Z");
  assert.deepEqual(r1.falhas, [{ tarefa: "talvez", causa: "saiu com código 1" }]);
  assert.equal(r1.rodadas[0].ok, false);
  assert.deepEqual(erros.map((e) => [e.origem, e.tipo]), [["timer", "tarefa"]]);
  unlinkSync(join(raiz, "falhar"));
  const r2 = await rodar("2026-12-05T09:15:00Z");
  assert.deepEqual([r2.falhas, r2.rodadas[0].ok], [[], true]);
  assert.deepEqual(await rodar("2026-12-05T09:30:00Z"), { rodadas: [], falhas: [] });
  assert.equal((await rodar("2026-12-06T09:00:00Z")).rodadas.length, 1);
  const log = linhasDoLog(raiz);
  assert.deepEqual(log.map((l) => [l.ok, l.erro ?? null]), [[false, "saiu com código 1"], [true, null], [true, null]]);
  assert.ok(!JSON.stringify(log).includes("deu errado"));
});

test("rodarTarefas: tarefa que passa do tempo é parada e a seguinte roda", async (t) => {
  const raiz = ws(t, {
    arquivos: { "tarefas/trava.mjs": "setInterval(() => {}, 1000);\n", "tarefas/ok.mjs": "console.log('{}');\n" },
    tarefas: { trava: { arquivo: "tarefas/trava.mjs", cada: "1h", env: [] }, ok: { arquivo: "tarefas/ok.mjs", cada: "1h", env: [] } },
  });
  // O limite vale para as duas: 3 s dá ao ok.mjs tempo de subir o Node no PC com pouca memória e o Defender;
  // o trava.mjs nunca termina, então passa do limite de qualquer jeito.
  const r = await rodarTarefas(raiz, { env: ENV, tempoMaxMs: 3000, registrar: () => {} });
  assert.deepEqual(r.falhas, [{ tarefa: "trava", causa: "passou do tempo máximo" }]);
  assert.deepEqual(r.rodadas.map((x) => [x.tarefa, x.ok]), [["trava", false], ["ok", true]]);
});

test("rodarTarefas: neto com o stdio herdado não segura a rodada, e o neto morre junto", async (t) => {
  // O neto herda o stdout/stderr do filho: sem matar o grupo, o 'close' não vem e a rodada fica parada.
  const neto = [
    'import { spawn } from "node:child_process";',
    'import { writeFileSync } from "node:fs";',
    'const filho = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });',
    'writeFileSync("neto.pid", String(filho.pid));',
    "setInterval(() => {}, 1000);",
  ].join("\n");
  const raiz = ws(t, {
    arquivos: { "tarefas/neto.mjs": neto, "tarefas/ok.mjs": "console.log('{}');\n" },
    tarefas: { neto: { arquivo: "tarefas/neto.mjs", cada: "1h", env: [] }, ok: { arquivo: "tarefas/ok.mjs", cada: "1h", env: [] } },
  });
  const pidDoNeto = () => {
    try { return Number(readFileSync(join(raiz, "neto.pid"), "utf8")); } catch { return 0; }
  };
  // Se a rodada falhar antes de matar o neto, o teste não pode deixar o processo vivo.
  t.after(() => { try { const pid = pidDoNeto(); if (pid > 0) process.kill(pid, "SIGKILL"); } catch { /* já morreu */ } });
  const inicio = Date.now();
  const r = await rodarTarefas(raiz, { env: ENV, tempoMaxMs: 3000, registrar: () => {} });
  const decorrido = Date.now() - inicio;
  assert.deepEqual(r.falhas, [{ tarefa: "neto", causa: "passou do tempo máximo" }]);
  assert.deepEqual(r.rodadas.map((x) => [x.tarefa, x.ok]), [["neto", false], ["ok", true]]);
  assert.ok(decorrido < 15000, `a rodada demorou ${decorrido} ms`);
  const pid = pidDoNeto();
  assert.ok(pid > 0, "a tarefa não gravou o pid do neto");
  // Best-effort: o sistema pode demorar um instante para soltar o pid depois do kill.
  const fim = Date.now() + 10000;
  let vivo = true;
  while (vivo && Date.now() < fim) {
    try { process.kill(pid, 0); } catch { vivo = false; break; }
    await new Promise((ok) => setTimeout(ok, 100));
  }
  assert.equal(vivo, false, `o neto ${pid} continuou vivo`);
});

test("rodarTarefas: stdout grande e última linha que não é JSON não quebram nem viram resumo", async (t) => {
  const raiz = ws(t, { arquivos: { "tarefas/muito.mjs": 'process.stdout.write("x".repeat(300000) + "\\nfim\\n");\n' }, tarefas: { muito: { arquivo: "tarefas/muito.mjs", cada: "1h", env: [] } } });
  const r = await rodarTarefas(raiz, { env: ENV, registrar: NADA });
  assert.deepEqual(r.rodadas.map((x) => [x.ok, "resumo" in x]), [[true, false]]);
});

test("rodarTarefas: erro não tratado vai ao journal pela linha do Error, não pelo rodapé do Node", async (t) => {
  const raiz = ws(t, { arquivos: { "tarefas/lanca.mjs": 'throw new Error("quebrou aqui");\n' }, tarefas: { lanca: { arquivo: "tarefas/lanca.mjs", cada: "1h", env: [] } } });
  const linhas = [];
  const antes = console.error;
  console.error = (...a) => linhas.push(a.join(" "));
  let r;
  try { r = await rodarTarefas(raiz, { env: ENV, registrar: () => {} }); } finally { console.error = antes; }
  assert.deepEqual(r.falhas, [{ tarefa: "lanca", causa: "saiu com código 1" }]);
  assert.equal(linhas.length, 1);
  assert.match(linhas[0], /^tarefa lanca: .*Error: quebrou aqui/);
  assert.doesNotMatch(linhas[0], /Node\.js v/);
});

test("rodarTarefas: declaração inválida vira falha com o motivo, não roda e não escreve no log", async (t) => {
  const raiz = ws(t, { arquivos: X, tarefas: { t: { arquivo: "tarefas/x.mjs", cada: "1h", env: ["FALTA"] } } });
  const r = await rodarTarefas(raiz, { env: ENV, registrar: () => {} });
  assert.deepEqual(r, { rodadas: [], falhas: [{ tarefa: "t", causa: "declaração inválida: variável faltando no .env: FALTA" }] });
  assert.ok(!existsSync(join(raiz, "estado", "crons.log")));
});
