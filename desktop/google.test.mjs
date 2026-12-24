import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { criarGoogleDoApp, enderecoDaIda } from "./google.mjs";
import { agenteSemElectron, ficaNaJanela } from "./logica.mjs";
import { ENTRADA_PADRAO } from "../site/servidor/google-login.mjs";

const PAINEL = "https://painel.exemplo.com", IDA = `${PAINEL}/entrar/google/app#passe=abc.def`, BILHETE = "b".repeat(43);
const ler = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const pedir = (porta, caminho, { metodo = "GET", host = `127.0.0.1:${porta}` } = {}) => new Promise((ok, falha) => {
  const r = request({ host: "127.0.0.1", port: porta, path: caminho, method: metodo, headers: { host } }, (res) => { res.resume(); res.on("end", () => ok({ status: res.statusCode, vai: res.headers.location })); });
  r.on("error", falha); r.end();
});
function subir(t, o = {}) {
  const abertos = [], conta = { voltou: 0 }, app = criarGoogleDoApp({ abrirNoNavegador: async (u) => { abertos.push(u); }, voltou: () => { conta.voltou++; }, ...o });
  t.after(() => app.encerrar());
  return { app, abertos, conta };
}

test("só a página do painel que começa a ida abre no navegador", () => {
  assert.equal(enderecoDaIda(IDA, PAINEL), IDA);
  for (const ruim of [`https://ruim.com/entrar/google/app#passe=abc.def`, `${PAINEL}/entrar/google/app`, `${PAINEL}/entrar/google/app?x=1#passe=a`, `${PAINEL}/entrar/google/app#outro=a`, `${PAINEL}/sair#passe=a`, `https://eu@painel.exemplo.com.ruim.com/entrar/google/app#passe=a`, "ms-settings:", "file:///c:/x", "", null, undefined, {}]) assert.equal(enderecoDaIda(ruim, PAINEL), null, String(ruim));
  assert.equal(enderecoDaIda(IDA, null), null); assert.equal(enderecoDaIda("http://painel.exemplo.com/entrar/google/app#passe=a", PAINEL), null);
});

test("a volta traz o bilhete, junta o segredo que não saiu do app e leva o navegador para a página final", async (t) => {
  const { app, abertos, conta } = subir(t), { porta, prova } = await app.preparar(); assert.match(prova, /^[0-9a-f]{64}$/);
  const espera = app.abrir(IDA, PAINEL); await new Promise((r) => setTimeout(r, 10)); assert.deepEqual(abertos, [IDA]);
  // Quem não sabe a prova, ou chega por outro nome (uma página que aponta um domínio para 127.0.0.1), não entrega nada.
  for (const [caminho, o] of [[`/?bilhete=${BILHETE}`], [`/${"0".repeat(64)}?bilhete=${BILHETE}`], [`/${prova}`], [`/${prova}?bilhete=curto`], [`/${prova}?bilhete=${BILHETE}`, { metodo: "POST" }], [`/${prova}?bilhete=${BILHETE}`, { host: `ruim.com:${porta}` }], [`/${prova}?bilhete=${BILHETE}`, { host: `localhost:${porta}` }]]) assert.equal((await pedir(porta, caminho, o)).status, 404, caminho);
  assert.deepEqual(await pedir(porta, `/${prova}?bilhete=${BILHETE}`), { status: 303, vai: `${PAINEL}/entrar/google/pronto` });
  const [bilhete, segredo] = (await espera).split("."); assert.equal(bilhete, BILHETE); assert.equal(createHash("sha256").update(segredo).digest("hex"), prova); assert.equal(conta.voltou, 1);
  await assert.rejects(pedir(porta, `/${prova}?bilhete=${BILHETE}`), "a porta fecha depois da volta");
});

test("desistir, demorar ou começar outra solta quem esperava, e a porta fecha", async (t) => {
  const { app } = subir(t), um = await app.preparar(), a = app.abrir(IDA, PAINEL); await pedir(um.porta, `/${um.prova}?erro=cancelou`); assert.equal(await a, null);
  const dois = await app.preparar(), b = app.abrir(IDA, PAINEL), tres = await app.preparar(); assert.equal(await b, null); await assert.rejects(pedir(dois.porta, "/")); assert.notEqual(tres.prova, dois.prova);
  const curto = subir(t, { esperaMs: 30 }); const quatro = await curto.app.preparar(), segura = setTimeout(() => {}, 5000); assert.equal(await curto.app.abrir(IDA, PAINEL), null); clearTimeout(segura); await assert.rejects(pedir(quatro.porta, "/"));
});

test("endereço que não é do painel não abre, e antes de a ida sair a porta não aceita volta", async (t) => {
  const { app, abertos } = subir(t); assert.equal(await app.abrir(IDA, PAINEL), null, "sem preparar"); const { porta, prova } = await app.preparar();
  assert.equal((await pedir(porta, `/${prova}?bilhete=${BILHETE}`)).status, 404); assert.equal(await app.abrir("https://ruim.com/entrar/google/app#passe=a", PAINEL), null); assert.deepEqual(abertos, []);
});

// O Google recusa login dentro de janela de aplicativo: o endereço do meio não pode ficar entre os que abrem nela.
test("o Continuar com Google sai da janela do app: endereço do meio no navegador, ponte conferida e arquivo no pacote", () => {
  assert.equal(ficaNaJanela(`${ENTRADA_PADRAO}/google?volta=x`, PAINEL), false); assert.equal(ficaNaJanela(`${ENTRADA_PADRAO}/google`, "http://127.0.0.1:8787"), false);
  assert.ok(JSON.parse(ler("package.json")).build.files.includes("google.mjs"));
  const main = ler("main.mjs"), preload = ler("preload.cjs");
  for (const canal of ["revy:google-preparar", "revy:google-abrir"]) { assert.match(main, new RegExp(`ipcMain\\.handle\\("${canal}", \\(e[^)]*\\) => \\(doPainel\\(e\\) \\? `)); assert.ok(preload.includes(`"${canal}"`)); }
  assert.match(main, /const doPainel = \(e\) => e\.senderFrame === e\.sender\.mainFrame && naOrigemDoPainel\(/);
  // O login do Cloudflare Access segue na janela, sem dizer que é um app.
  assert.doesNotMatch(agenteSemElectron("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) revy-desktop/0.4.0 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36"), /Electron|revy/i);
});
