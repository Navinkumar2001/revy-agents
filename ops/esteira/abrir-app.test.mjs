// O runner do "Abrir o app" com um app de verdade, pequeno, num repo git local: sobe, quebra, não responde, cancela, fica parado, troca de app.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matarClaudeOrfao } from "../../site/servidor/retomar-chat.mjs";
import { atendeNaRede, criarAbridor } from "./abrir-app.mjs";
import { pastaDoApp } from "./app-receita.mjs";
import { GB } from "./recursos.mjs";

const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
// O app: conta quantas vezes subiu num arquivo ignorado pelo git, e diz o que recebeu.
const APP = `
const http = require("node:http"), fs = require("node:fs");
const vezes = Number(fs.existsSync("dados.txt") ? fs.readFileSync("dados.txt", "utf8") : 0) + 1; fs.writeFileSync("dados.txt", String(vezes));
http.createServer((q, r) => { if (q.url === "/quebra") return r.writeHead(500).end("500"); r.end(JSON.stringify({ versao: "V1", vezes, host: process.env.HOST, navegador: process.env.BROWSER, preparou: fs.existsSync("pronto.txt") && fs.readFileSync("pronto.txt", "utf8"), chaves: Object.keys(process.env) })); }).listen(Number(process.argv[2]), "127.0.0.1");
`;
const RECEITA = { preparo: "echo feito >> pronto.txt", comando: "node app.js {porta}", caminho: "/", acesso: [{ usuario: "ana", senha: "exemplo" }] };
const espera = async (oQue, ms = 30_000) => { const fim = Date.now() + ms; for (;;) { const r = await oQue(); if (r) return r; if (Date.now() > fim) throw new Error("não aconteceu a tempo"); await new Promise((ok) => setTimeout(ok, 40)); } };
const escuta = (porta) => new Promise((ok) => { const s = connect(porta, "127.0.0.1"); s.on("connect", () => { s.destroy(); ok(true); }); s.on("error", () => ok(false)); });
const TEM = { livre: 8 * GB, total: 16 * GB };

function montar(t, { arquivos = { "app.js": APP }, opcoes = {} } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "abrir-")), origens = join(raiz, "origens");
  const repo = (slug, extra = arquivos) => {
    const o = join(origens, slug.replace("/", "-")); mkdirSync(o, { recursive: true }); git(o, "init", "-q", "-b", "main");
    for (const [n, c] of Object.entries({ ".gitignore": "dados.txt\npronto.txt\n", ...extra })) writeFileSync(join(o, n), c);
    git(o, "add", "-A"); git(o, "commit", "-qm", "a");
    return { origem: o, mudar(n, c) { writeFileSync(join(o, n), c); git(o, "add", "-A"); git(o, "commit", "-qm", "b"); } };
  };
  const receita = (slug, r = RECEITA) => { const p = pastaDoApp(raiz, slug); mkdirSync(p, { recursive: true }); writeFileSync(join(p, "receita.json"), JSON.stringify({ ...r, numero: 1 })); };
  const clones = [], fechados = [], abridores = [];
  const novo = (x = {}) => {
    const a = criarAbridor({
      raiz, recursos: async () => TEM, matarOrfao: matarClaudeOrfao, aoFechar: (id) => fechados.push(id),
      clonar: async ({ repo: r, base }) => { const p = join(base, "codigo"); clones.push(r); if (!existsSync(p)) git(raiz, "clone", "-q", join(origens, r.replace("/", "-")), p); return p; }, ...opcoes, ...x,
    });
    abridores.push(a);
    // As perguntas são sempre sobre um card: sem dizer qual, o último que abriu o repo.
    const ultimo = {}, de = (f) => (r, n = ultimo[r] ?? 1) => f(r, n);
    return { ...a, abrir: (o) => { ultimo[o.repo] = o.numero; return a.abrir(o); }, situacao: de(a.situacao), erroDe: de(a.erroDe) };
  };
  t.after(async () => { for (const a of abridores) await a.encerrar(); for (let i = 0; i < 40; i++) try { return rmSync(raiz, { recursive: true, force: true }); } catch { await new Promise((ok) => setTimeout(ok, 150)); } });
  return { raiz, repo, receita, novo, clones, fechados };
}
const ate = (a, slug, ...estados) => espera(() => { const s = a.situacao(slug); return estados.includes(s.estado) && s; });
const pedir = async (a, caminho = "/") => (await fetch(`http://127.0.0.1:${a.alvo().porta}${caminho}`)).json();

test("abre na porta que o painel escolheu, guarda os dados entre as aberturas e só prepara de novo quando o código muda", { timeout: 120_000 }, async (t) => {
  const m = montar(t), loja = m.repo("acme/loja"); m.receita("acme/loja");
  const a = m.novo({ portasFora: () => [8788], env: { ...process.env, BRAIN_DB_URL: "postgres://segredo", GITHUB_TOKEN: "x", CLAUDE_CONFIG_DIR: "/x", NODE_ENV: "production" } });
  assert.deepEqual(a.situacao("acme/loja"), { estado: "pronto" }); assert.equal(a.alvo(), null);
  await a.abrir({ repo: "acme/loja", numero: 1 });
  const s = a.situacao("acme/loja"); assert.equal(s.estado, "abrindo"); assert.equal(s.faltaS, null, "sem medida não há número"); assert.ok(s.progresso >= 0 && s.progresso < 1);
  assert.deepEqual(await ate(a, "acme/loja", "aberto", "erro"), { estado: "aberto", acesso: RECEITA.acesso });
  const r = await pedir(a); assert.deepEqual([r.versao, r.vezes, r.host, r.preparou, r.navegador], ["V1", 1, "127.0.0.1", "feito\n", "true"]);
  for (const k of ["BRAIN_DB_URL", "GITHUB_TOKEN", "CLAUDE_CONFIG_DIR", "NODE_ENV"]) assert.ok(!r.chaves.includes(k), k);
  assert.deepEqual(a.situacao("acme/loja", 9), { estado: "pronto" }, "o card que entrou depois ainda não abriu nada");
  const { porta, id } = a.alvo(); assert.ok(![8787, 8788, 18789, 6080].includes(porta));
  await a.abrir({ repo: "acme/loja", numero: 1 }); assert.equal(a.alvo().id, id, "já aberto: é a mesma abertura");
  assert.equal(await a.parar({ repo: "acme/outra" }), false); assert.equal(await a.parar({ repo: "Acme/Loja" }), true);
  assert.equal(await escuta(porta), false); assert.deepEqual(m.fechados, [id]); assert.deepEqual(a.situacao("acme/loja"), { estado: "pronto" });
  // O mesmo código: não prepara de novo. A estimativa vem da vez anterior.
  await a.abrir({ repo: "acme/loja", numero: 1 }); assert.ok(a.situacao("acme/loja").faltaS >= 1);
  await ate(a, "acme/loja", "aberto"); const r2 = await pedir(a); assert.deepEqual([r2.vezes, r2.preparou], [2, "feito\n"]); await a.parar();
  // A main andou: o código novo entra, os dados ficam e o preparo roda.
  loja.mudar("app.js", APP.replace("V1", "V2")); await a.abrir({ repo: "acme/loja", numero: 2 }); await ate(a, "acme/loja", "aberto");
  const r3 = await pedir(a); assert.deepEqual([r3.versao, r3.vezes, r3.preparou], ["V2", 3, "feito\nfeito\n"]); await a.parar();
  // Sem alcançar o repo, vale o que está na pasta.
  rmSync(loja.origem, { recursive: true, force: true }); await a.abrir({ repo: "acme/loja", numero: 2 }); await ate(a, "acme/loja", "aberto"); assert.equal((await pedir(a)).versao, "V2");
});

test("as falhas dizem o motivo, a saída fica guardada sem segredo, e a que é do computador não vai ao Desenvolvedor", { timeout: 180_000 }, async (t) => {
  const m = montar(t); m.repo("acme/loja");
  const a = m.novo({ limites: { ligar: 3000, erroSeguido: 500, preparar: 1500 }, segredos: () => ["segredo-bem-comprido"] });
  const falha = async (r) => { m.receita("acme/loja", { ...RECEITA, preparo: "", ...r }); await a.abrir({ repo: "acme/loja", numero: 1 }); const s = await ate(a, "acme/loja", "erro", "aberto"); assert.equal(a.alvo(), null); return s; };
  const parou = await falha({ comando: "node -e \"console.error('\\u001b[31mfalta SECRET_KEY segredo-bem-comprido'); process.exit(1)\"" });
  assert.deepEqual(parou, { estado: "erro", motivo: "parou", arrumar: true });
  assert.match(a.erroDe("acme/loja").saida, /^falta SECRET_KEY •••$/);
  assert.equal((await falha({ comando: "node -e \"setTimeout(() => {}, 60000)\"" })).motivo, "naoRespondeu");
  assert.equal((await falha({ caminho: "/quebra" })).motivo, "erro500");
  assert.equal((await falha({ preparo: "echo ruim && exit 3" })).motivo, "preparo"); assert.match(a.erroDe("acme/loja").saida, /ruim/);
  assert.equal((await falha({ preparo: "sleep 30" })).motivo, "preparoTempo");
  assert.deepEqual(await falha({ preparo: "echo getaddrinfo ENOTFOUND registry.npmjs.org; exit 1" }), { estado: "erro", motivo: "internet", arrumar: false });
  assert.deepEqual(await falha({ comando: "ferramenta-que-nao-ha {porta}" }), { estado: "erro", motivo: "ferramenta", detalhe: "ferramenta-que-nao-ha", arrumar: false });
  const semMemoria = m.novo({ recursos: async () => ({ livre: GB, total: 2 * GB }) }); await semMemoria.abrir({ repo: "acme/loja", numero: 1 });
  assert.equal((await ate(semMemoria, "acme/loja", "erro")).motivo, "memoria");
  const semRede = m.novo({ clonar: async () => { throw new Error("não consegui clonar"); } }); m.receita("acme/nova"); await semRede.abrir({ repo: "acme/nova", numero: 1 });
  assert.equal((await ate(semRede, "acme/nova", "erro")).motivo, "baixar");
  assert.equal(a.situacao("acme/loja", 1).estado, "erro"); assert.equal(a.situacao("acme/loja", 2).estado, "pronto", "o erro é do card que tentou abrir"); assert.equal(a.erroDe("acme/loja", 2), null);
  await assert.rejects(a.abrir({ repo: "acme/sem-receita", numero: 1 }), { status: 409 });
});

test("o app que cai depois de aberto vira erro; Cancelar no meio não vira", { timeout: 120_000 }, async (t) => {
  const m = montar(t); m.repo("acme/loja"); const a = m.novo();
  m.receita("acme/loja", { ...RECEITA, preparo: "", comando: "node -e \"const s=require('http').createServer((q,r)=>{r.end('oi');if(q.url==='/cai')setTimeout(()=>process.exit(1),50)}).listen({porta},'127.0.0.1')\"" });
  await a.abrir({ repo: "acme/loja", numero: 1 }); await ate(a, "acme/loja", "aberto"); await fetch(`http://127.0.0.1:${a.alvo().porta}/cai`);
  assert.equal((await ate(a, "acme/loja", "erro")).motivo, "caiu"); assert.equal(a.alvo(), null);
  m.receita("acme/loja", { ...RECEITA, preparo: "sleep 60" }); await a.abrir({ repo: "acme/loja", numero: 1 });
  await espera(() => a.situacao("acme/loja").passo === 1); const ini = Date.now(); assert.equal(await a.parar(), true);
  assert.ok(Date.now() - ini < 15_000); assert.deepEqual(a.situacao("acme/loja"), { estado: "pronto" });
});

test("um app por vez: abrir outro fecha o primeiro; sem pedido por 30 minutos, fecha sozinho", { timeout: 120_000 }, async (t) => {
  const m = montar(t); for (const r of ["acme/loja", "acme/blog"]) { m.repo(r); m.receita(r, { ...RECEITA, preparo: "" }); }
  let agora = Date.now(); const a = m.novo({ agora: () => agora, limites: { parado: 200 } });
  await a.abrir({ repo: "acme/loja", numero: 1 }); await ate(a, "acme/loja", "aberto"); const antes = a.alvo();
  await a.abrir({ repo: "acme/blog", numero: 2 }); assert.equal(a.situacao("acme/loja").estado, "pronto"); assert.equal(await escuta(antes.porta), false);
  await ate(a, "acme/blog", "aberto"); const velho = a.alvo();
  // Outro card do mesmo repo entrou na main: abrir por ele começa de novo, com o código de agora.
  await a.abrir({ repo: "acme/blog", numero: 3 }); await ate(a, "acme/blog", "aberto"); const { id, porta } = a.alvo(); assert.notEqual(id, velho.id);
  agora += 150; a.tocar(id); agora += 150; await new Promise((ok) => setTimeout(ok, 500)); assert.equal(a.alvo()?.id, id, "teve pedido há 150 ms");
  agora += 1000; await espera(() => !a.alvo()); await espera(async () => !(await escuta(porta))); assert.equal(a.situacao("acme/blog").estado, "pronto");
});

test("script que troca de processo com exec, e que solta um ajudante: nada fica vivo depois do Parar", { timeout: 60_000 }, async (t) => {
  const AJUDANTE = "require('node:http').createServer((q, r) => r.end('ajudo')).listen(Number(process.argv[2]) + 1, '127.0.0.1');";
  const m = montar(t, { arquivos: { "app.js": APP, "ajudante.js": AJUDANTE, "rodar.sh": "#!/usr/bin/env bash\nset -e\nnode ajudante.js $1 &\nexec node app.js $1\n" } }); m.repo("acme/loja"); const a = m.novo();
  m.receita("acme/loja", { ...RECEITA, preparo: "", comando: "bash ./rodar.sh {porta}" }); await a.abrir({ repo: "acme/loja", numero: 1 }); await ate(a, "acme/loja", "aberto");
  const { porta } = a.alvo(); await espera(() => escuta(porta + 1)); await a.parar(); assert.deepEqual([await escuta(porta), await escuta(porta + 1)], [false, false]);
});

// O endereço que faz o papel da rede: outro do próprio computador, para o teste não abrir porta para fora. O macOS só tem o 127.0.0.1.
const REDE = () => ({ lo: [{ address: "127.0.0.1", internal: true }], rede: [{ address: "127.0.0.5", internal: false }] }), semOutro = process.platform === "darwin";
test("app que atende também na rede não abre, e o Desenvolvedor recebe o porquê", { skip: semOutro, timeout: 60_000 }, async (t) => {
  const m = montar(t); m.repo("acme/loja"); const a = m.novo({ interfaces: REDE }), app = (hosts) => `node -e "for (const h of ${hosts}) require('http').createServer((q,r)=>r.end('oi')).listen({porta},h)"`;
  m.receita("acme/loja", { ...RECEITA, preparo: "", comando: app("['127.0.0.1','127.0.0.5']") }); await a.abrir({ repo: "acme/loja", numero: 1 });
  assert.deepEqual(await ate(a, "acme/loja", "aberto", "erro"), { estado: "erro", motivo: "naRede", arrumar: true }); assert.equal(a.alvo(), null); assert.match(a.erroDe("acme/loja").saida, /só em 127\.0\.0\.1/);
  m.receita("acme/loja", { ...RECEITA, preparo: "", comando: app("['127.0.0.1']") }); await a.abrir({ repo: "acme/loja", numero: 1 }); assert.equal((await ate(a, "acme/loja", "aberto", "erro")).estado, "aberto");
  const { porta } = a.alvo(); assert.equal(await atendeNaRede(porta, () => ({ lo: [{ address: "127.0.0.1", internal: true }] })), false, "o endereço interno não conta"); assert.equal(await atendeNaRede(porta), false, "as redes de verdade deste computador");
});

test("só está aberto quando responde ao Host com que vai ser visto", { timeout: 60_000 }, async (t) => {
  const m = montar(t); m.repo("acme/loja"); const a = m.novo({ limites: { erroSeguido: 500 } });
  m.receita("acme/loja", { ...RECEITA, preparo: "", comando: "node -e \"require('http').createServer((q,r)=>r.writeHead(q.headers.host==='127.0.0.1:8788'?200:500).end()).listen({porta},'127.0.0.1')\"" });
  await a.abrir({ repo: "acme/loja", numero: 1, nome: "127.0.0.1:8788" }); assert.equal((await ate(a, "acme/loja", "aberto", "erro")).estado, "aberto");
  await a.abrir({ repo: "acme/loja", numero: 2, nome: "localhost:8788" }); assert.equal((await ate(a, "acme/loja", "aberto", "erro")).motivo, "erro500");
});

test("app que escreve sem parar espera pelo painel, e a saída que fica é a do fim", { timeout: 60_000 }, async (t) => {
  // O filho escreve; o app conta, por um arquivo, quanto ele já conseguiu.
  const FALA = "const fs = require('node:fs'), b = Buffer.alloc(65536, 120); let n = 0; for (;;) { try { n += fs.writeSync(1, b); } catch { continue; } fs.writeFileSync('dados.txt', String(n)); }";
  const m = montar(t, { arquivos: { "fala.js": FALA, "app.js": "const fs = require('node:fs'); require('node:child_process').spawn(process.execPath, ['fala.js'], { stdio: ['ignore', 'inherit', 'inherit'] }); require('node:http').createServer((q, r) => r.end(fs.readFileSync('dados.txt', 'utf8'))).listen(process.argv[2], '127.0.0.1');" } }); m.repo("acme/fala"); const a = m.novo();
  m.receita("acme/fala", { ...RECEITA, preparo: "", comando: "node app.js {porta}" }); await a.abrir({ repo: "acme/fala", numero: 1 }); await ate(a, "acme/fala", "aberto");
  const quanto = async () => { for (;;) { const n = Number(await (await fetch(`http://127.0.0.1:${a.alvo().porta}/`)).text()); if (n) return n; } }, antes = await quanto(), ini = Date.now();
  await new Promise((ok) => setTimeout(ok, 2000)); const porSegundo = (await quanto() - antes) / ((Date.now() - ini) / 1000);
  assert.ok(porSegundo > 0, "não travou"); assert.ok(porSegundo < 10e6, `${Math.round(porSegundo / 1e6)} MB por segundo`); await a.parar();
});

test("Windows: o taskkill só vai a quem ainda está vivo", { skip: process.platform !== "win32", timeout: 60_000 }, async (t) => {
  // O preparo já saiu quando o painel limpa o que sobrou dele: o pid pode ser de outro programa.
  const m = montar(t), mortos = []; m.repo("acme/loja"); m.receita("acme/loja", RECEITA);
  const a = m.novo({ matarPids: async (pids) => { mortos.push(...pids); for (const p of pids) try { execFileSync("taskkill", ["/PID", String(p), "/T", "/F"], { stdio: "ignore" }); } catch { /* caiu com o grupo */ } } });
  await a.abrir({ repo: "acme/loja", numero: 1 }); await ate(a, "acme/loja", "aberto"); assert.deepEqual(mortos, [], "o preparo terminou sozinho");
  const { porta } = a.alvo(); await a.parar(); assert.equal(await escuta(porta), false);
});

test("index.html solto: o painel serve a pasta, sem o .git", { timeout: 60_000 }, async (t) => {
  const m = montar(t), arquivos = { "index.html": "<h1>oi</h1>", "a.css": "a{}" }; m.repo("acme/site", arquivos); const a = m.novo();
  m.receita("acme/site", { estatico: true, detectada: true }); await a.abrir({ repo: "acme/site", numero: 1 }); await ate(a, "acme/site", "aberto");
  const ir = async (c) => { const r = await fetch(`http://127.0.0.1:${a.alvo().porta}${c}`); return [r.status, await r.text(), r.headers.get("content-type")]; };
  assert.deepEqual(await ir("/"), [200, "<h1>oi</h1>", "text/html; charset=utf-8"]); assert.equal((await ir("/a.css"))[2], "text/css; charset=utf-8");
  for (const c of ["/.git/config", "/%2e%2e/%2e%2e/estado.json", "/nada", "/..%5c..%5cestado.json", "/GIT~1/config", "/git~1/HEAD", "/a%7E2.css"]) assert.equal((await ir(c))[0], 404, c);
  // Pedido torto não o derruba, e o domínio de outro site apontado para cá não o lê.
  const cru = (path, host) => new Promise((ok, falha) => { const p = request({ host: "127.0.0.1", port: a.alvo().porta, path, headers: { host }, agent: false }, (r) => { r.resume(); ok(r.statusCode); }); p.on("error", falha); p.end(); });
  assert.equal(await cru("//", "localhost"), 200); assert.equal(await cru("//x/y", "127.0.0.1:8788"), 404); assert.equal(await cru("http://[/", "localhost"), 400); assert.equal(await cru("/", "mal.com"), 421); assert.equal(await cru("/", "localhost.mal.com"), 421);
  assert.equal(a.situacao("acme/site").estado, "aberto");
});

test("o painel que caiu deixou o app vivo: a subida seguinte o fecha, e não toca em processo de outro", { timeout: 120_000 }, async (t) => {
  const m = montar(t); m.repo("acme/loja"); m.receita("acme/loja", { ...RECEITA, preparo: "" });
  // Outro processo faz o papel do painel que morreu: abre o app e sai sem fechar nada.
  const url = (f) => JSON.stringify(new URL(f, import.meta.url).href), codigo = join(m.raiz, "painel.mjs");
  mkdirSync(join(pastaDoApp(m.raiz, "acme/loja")), { recursive: true }); git(m.raiz, "clone", "-q", join(m.raiz, "origens", "acme-loja"), join(pastaDoApp(m.raiz, "acme/loja"), "codigo"));
  writeFileSync(codigo, `import { criarAbridor } from ${url("./abrir-app.mjs")};
const a = criarAbridor({ raiz: ${JSON.stringify(m.raiz)}, recursos: async () => (${JSON.stringify(TEM)}), clonar: async () => {} });
await a.abrir({ repo: "acme/loja", numero: 1 }); while (!a.alvo()) await new Promise((ok) => setTimeout(ok, 50));
process.stdout.write(String(a.alvo().porta), () => process.kill(process.pid, "SIGKILL"));`);
  const p = spawn(process.execPath, [codigo], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true }); let porta = ""; p.stdout.on("data", (d) => { porta += d; });
  await new Promise((ok) => p.on("exit", ok)); porta = Number(porta); assert.ok(porta > 0); assert.equal(await escuta(porta), true, "o app ficou vivo");
  const aberto = join(m.raiz, "estado/apps/aberto.json"); assert.ok(existsSync(aberto));
  const a = m.novo(); await a.recuperar(); await espera(async () => !(await escuta(porta)), 5000); assert.equal(existsSync(aberto), false);
  // Um registro velho, com o pid de quem não é nosso.
  const alheio = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore", windowsHide: true, env: { ...process.env, REVY_APP: "de-outro" } }); t.after(() => alheio.kill());
  writeFileSync(aberto, JSON.stringify({ pid: alheio.pid, marca: "velha" }));
  await a.recuperar(); assert.equal(alheio.exitCode ?? alheio.signalCode, null); assert.doesNotThrow(() => process.kill(alheio.pid, 0)); assert.equal(existsSync(aberto), false);
});
