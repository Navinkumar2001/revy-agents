import { juntarYml } from "./juntar-yml-mac.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  BUNDLE_ID, URL_DO_YML, bundleDoExe, compararVersoes, criarAtualizadorMac, dentroDoRepo, eMaisNova, escolherArquivo,
  hashConfere, lerInfoPlist, lerYml, lugarRecusado, planoDeTroca, trocarBundle, urlDoArquivo,
} from "./atualizacao-mac.mjs";

test("versão: semver, com pré-versão antes da versão", () => {
  assert.equal(compararVersoes("0.3.6", "0.3.5"), 1);
  assert.equal(compararVersoes("0.3.5", "0.3.5"), 0);
  assert.equal(compararVersoes("0.3.10", "0.3.9"), 1, "número, não texto");
  assert.equal(compararVersoes("1.0.0", "0.99.99"), 1);
  assert.equal(compararVersoes("0.4.0-beta.1", "0.4.0"), -1);
  assert.equal(compararVersoes("0.4.0-beta.2", "0.4.0-beta.10"), -1);
  assert.equal(compararVersoes("v0.3.6", "0.3.5"), 1);
  assert.equal(compararVersoes("0.3", "0.3.5"), null);
  assert.equal(compararVersoes("x", "0.3.5"), null);
  assert.equal(eMaisNova("0.3.5", "0.3.5"), false);
  assert.equal(eMaisNova("lixo", "0.3.5"), false);
});

const YML = `version: 0.3.6
files:
  - url: Revy-0.3.6-x64-mac.zip
    sha512: AAAx64==
    size: 100
  - url: Revy-0.3.6-arm64-mac.zip
    sha512: AAAarm==
    size: 90
  - url: Revy-0.3.6-arm64-mac.dmg
    sha512: AAAdmg==
    size: 95
path: Revy-0.3.6-x64-mac.zip
sha512: AAAx64==
releaseDate: '2026-12-20T10:00:00.000Z'
`;

test("yml: versão e arquivos; sem versão válida, recusa", () => {
  const info = lerYml(YML);
  assert.equal(info.versao, "0.3.6");
  assert.equal(info.arquivos.length, 3);
  assert.throws(() => lerYml("files: []"), /sem versão/);
  assert.throws(() => lerYml("version: [1"), /ilegível/);
});

test("arquitetura: o zip do arm64 ou do x64, nunca o dmg; universal na falta", () => {
  const { arquivos } = lerYml(YML);
  assert.equal(escolherArquivo(arquivos, "arm64").url, "Revy-0.3.6-arm64-mac.zip");
  assert.equal(escolherArquivo(arquivos, "x64").url, "Revy-0.3.6-x64-mac.zip");
  assert.equal(escolherArquivo([{ url: "Revy-0.3.6-universal-mac.zip" }], "arm64").url, "Revy-0.3.6-universal-mac.zip");
  assert.equal(escolherArquivo([{ url: "Revy-0.3.6-arm64-mac.dmg" }], "arm64"), null);
  assert.equal(escolherArquivo([], "x64"), null);
});

test("hash: só passa igual; vazio ou diferente, não", () => {
  const sha = createHash("sha512").update("revy").digest("base64");
  assert.equal(hashConfere(sha, createHash("sha512").update("revy").digest("base64")), true);
  assert.equal(hashConfere(sha, createHash("sha512").update("revy!").digest("base64")), false);
  assert.equal(hashConfere("", ""), false);
  assert.equal(hashConfere(undefined, sha), false);
});

test("url: nome solto vira o download do repo; fora do repo, recusa", () => {
  assert.equal(urlDoArquivo("0.3.6", "Revy-0.3.6-arm64-mac.zip"), "https://github.com/gacherubini/revy-releases/releases/download/v0.3.6/Revy-0.3.6-arm64-mac.zip");
  assert.equal(urlDoArquivo("0.3.6", "https://github.com/gacherubini/revy-releases/releases/download/v0.3.6/a.zip"), "https://github.com/gacherubini/revy-releases/releases/download/v0.3.6/a.zip");
  for (const ruim of [
    "https://evil.example/Revy.zip",
    "http://github.com/gacherubini/revy-releases/releases/download/v0.3.6/a.zip",
    "https://github.com/outro/revy-releases/releases/download/v0.3.6/a.zip",
    "https://github.com/gacherubini/revy-releases/../../outro/x/releases/download/a.zip",
    "https://github.com.evil.example/gacherubini/revy-releases/releases/download/v1/a.zip",
    "https://user@github.com/gacherubini/revy-releases/releases/download/v1/a.zip",
    "../a.zip", "a/b.zip", "//evil.example/a.zip", "",
  ]) assert.throws(() => urlDoArquivo("0.3.6", ruim), /recusado/, ruim);
  assert.throws(() => urlDoArquivo("../x", "a.zip"), /versão inválida/);
  assert.equal(dentroDoRepo(URL_DO_YML), false, "o yml vem de /releases/latest, que não é arquivo de download");
});

test("Info.plist, bundle e lugar", () => {
  const xml = `<plist><dict><key>CFBundleIdentifier</key>\n\t<string>${BUNDLE_ID}</string><key>CFBundleShortVersionString</key><string>0.3.6</string></dict></plist>`;
  assert.deepEqual(lerInfoPlist(xml), { id: BUNDLE_ID, versao: "0.3.6" });
  assert.equal(bundleDoExe("/Applications/Revy.app/Contents/MacOS/Revy"), "/Applications/Revy.app");
  assert.equal(bundleDoExe("C:\\Revy\\Revy.exe"), null);
  assert.equal(lugarRecusado("/Applications/Revy.app"), null);
  assert.match(lugarRecusado("/Volumes/Revy 0.3.5/Revy.app"), /dmg/);
  assert.match(lugarRecusado("/private/var/folders/x/AppTranslocation/ABC/d/Revy.app"), /quarentena/);
  assert.match(lugarRecusado(null), /não achei/);
});

// Disco de mentira: um Set de caminhos e a lista do que rodou. `falhar`: "op caminho" que dá erro.
function disco(caminhos, falhar = new Set()) {
  const feitos = [];
  const talvez = (chave) => { if (falhar.has(chave)) throw new Error(`falhou: ${chave}`); };
  return {
    caminhos, feitos,
    async remover(a) { feitos.push(`remover ${a}`); talvez(`remover ${a}`); caminhos.delete(a); },
    async copiar(de, para) { feitos.push(`copiar ${de} ${para}`); talvez(`copiar ${para}`); caminhos.add(para); },
    async renomear(de, para) {
      feitos.push(`renomear ${de} ${para}`); talvez(`renomear ${de}`);
      if (!caminhos.has(de)) throw new Error(`não existe ${de}`);
      caminhos.delete(de); caminhos.add(para);
    },
    async existe(a) { return caminhos.has(a); },
  };
}
const APP = "/Applications/Revy.app", NOVO = "/dados/atualizacao/app/Revy.app";

test("troca: o atual vira .old, o novo entra, o .old sai", async () => {
  const d = disco(new Set([APP, NOVO]));
  await trocarBundle(planoDeTroca(APP, NOVO), d);
  assert.deepEqual(d.feitos, [
    `remover ${APP}.novo`, `remover ${APP}.old`, `copiar ${NOVO} ${APP}.novo`,
    `renomear ${APP} ${APP}.old`, `renomear ${APP}.novo ${APP}`, `remover ${APP}.old`,
  ]);
  assert.deepEqual([...d.caminhos].sort(), [NOVO, APP].sort());
});

test("troca: falhou ao pôr o novo, o .old volta e o .novo sai", async () => {
  const d = disco(new Set([APP, NOVO]), new Set([`renomear ${APP}.novo`]));
  await assert.rejects(trocarBundle(planoDeTroca(APP, NOVO), d), /a atual voltou/);
  assert.ok(d.caminhos.has(APP));
  assert.ok(!d.caminhos.has(`${APP}.old`));
  assert.ok(!d.caminhos.has(`${APP}.novo`));
});

test("troca: falhou ao copiar ou ao tirar o atual, o atual nem sai do lugar", async () => {
  for (const falha of [`copiar ${APP}.novo`, `renomear ${APP}`]) {
    const d = disco(new Set([APP, NOVO]), new Set([falha]));
    await assert.rejects(trocarBundle(planoDeTroca(APP, NOVO), d));
    assert.ok(d.caminhos.has(APP), falha);
    assert.ok(!d.caminhos.has(`${APP}.novo`), falha);
  }
});

test("troca: sobrar o .old não é erro", async () => {
  const linhas = [];
  const d = disco(new Set([APP, NOVO]));
  // só o último remover do .old (o da limpeza) falha
  const remover = d.remover;
  d.remover = async (a) => { if (a === `${APP}.old` && d.caminhos.has(a)) throw new Error("ocupado"); return remover(a); };
  await trocarBundle(planoDeTroca(APP, NOVO), d, (l) => linhas.push(l));
  assert.ok(d.caminhos.has(APP));
  assert.ok(linhas.some((l) => /sobrou/.test(l)));
});

// --- o atualizador inteiro, com rede e disco de mentira ---
const ZIP = Buffer.from("zip de verdade");
const SHA = createHash("sha512").update(ZIP).digest("base64");
const plist = (id, v) => `<key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleShortVersionString</key><string>${v}</string>`;
function ioFalso({ yml = YML.replace("AAAarm==", SHA), conteudo = ZIP, podeEscrever = true, apps = ["Revy.app"], info = plist(BUNDLE_ID, "0.3.6"), assinatura = true } = {}) {
  const io = {
    pedidos: [], abertos: [], reiniciou: false,
    async buscarTexto(url) { io.pedidos.push(url); return yml; },
    async baixar(url) { io.pedidos.push(url); return createHash("sha512").update(conteudo).digest("base64"); },
    async descompactar(zip, pasta) { io.abertos.push(pasta); },
    async listar() { return apps; },
    async lerTexto() { return info; },
    async conferirAssinatura() { if (!assinatura) throw new Error("codesign: invalid signature"); },
    async podeEscrever() { return podeEscrever; },
    async limpar() {},
    ...disco(new Set([APP, `/dados/atualizacao/app/Revy.app`])),
    reiniciar() { io.reiniciou = true; },
  };
  return io;
}
const criar = (io, versao = "0.3.5") => criarAtualizadorMac({ versao, exe: `${APP}/Contents/MacOS/Revy`, arch: "arm64", pasta: "/dados/atualizacao", io });

test("atualizador: baixa o zip do arm64, confere tudo e troca no reiniciar", async () => {
  const io = ioFalso(), at = criar(io), eventos = [];
  at.on("update-downloaded", (i) => eventos.push(i.version));
  await at.checkForUpdates();
  assert.deepEqual(io.pedidos, [URL_DO_YML, "https://github.com/gacherubini/revy-releases/releases/download/v0.3.6/Revy-0.3.6-arm64-mac.zip"]);
  assert.deepEqual(eventos, ["0.3.6"]);
  assert.equal(at.acao, "reiniciar");
  await at.quitAndInstall();
  assert.equal(io.reiniciou, true);
});

test("atualizador: já na última, não baixa", async () => {
  const io = ioFalso(), at = criar(io, "0.3.6"); let nada = false;
  at.on("update-not-available", () => { nada = true; });
  await at.checkForUpdates();
  assert.equal(nada, true);
  assert.deepEqual(io.pedidos, [URL_DO_YML]);
});

test("atualizador: hash errado, recusa e nunca abre o zip", async () => {
  const io = ioFalso({ conteudo: Buffer.from("zip trocado no caminho") }), at = criar(io); let pronta = false;
  at.on("update-downloaded", () => { pronta = true; });
  await assert.rejects(at.checkForUpdates(), /sha512.*recusei/);
  assert.equal(pronta, false);
  assert.deepEqual(io.abertos, []);
  await assert.rejects(at.quitAndInstall(), /nada baixado/);
});

test("atualizador: zip com outro app, outra versão ou assinatura quebrada, recusa", async () => {
  for (const [opcoes, erro] of [
    [{ info: plist("com.outro.app", "0.3.6") }, /outro/],
    [{ info: plist(BUNDLE_ID, "0.3.5") }, /versão 0\.3\.5/],
    [{ apps: ["Revy.app", "Outro.app"] }, /um \.app/],
    [{ assinatura: false }, /codesign/],
  ]) {
    const at = criar(ioFalso(opcoes)); let pronta = false;
    at.on("update-downloaded", () => { pronta = true; });
    await assert.rejects(at.checkForUpdates(), erro);
    assert.equal(pronta, false);
  }
});

test("atualizador: endereço de fora no yml, recusa antes de baixar", async () => {
  const yml = YML.replace("url: Revy-0.3.6-arm64-mac.zip", "url: https://evil.example/Revy-0.3.6-arm64-mac.zip");
  const io = ioFalso({ yml }), at = criar(io);
  await assert.rejects(at.checkForUpdates(), /recusado/);
  assert.deepEqual(io.pedidos, [URL_DO_YML]);
});

test("atualizador: sem permissão de escrever (ou no dmg), não baixa e vira Baixar", async () => {
  const io = ioFalso({ podeEscrever: false }), at = criar(io), eventos = [];
  at.on("update-downloaded", (i) => eventos.push(i.version));
  await at.checkForUpdates();
  assert.equal(at.acao, "baixar");
  assert.deepEqual(eventos, ["0.3.6"]);
  assert.deepEqual(io.pedidos, [URL_DO_YML]);

  const noDmg = ioFalso(), doDmg = criarAtualizadorMac({ versao: "0.3.5", exe: "/Volumes/Revy/Revy.app/Contents/MacOS/Revy", arch: "x64", pasta: "/tmp/x", io: noDmg });
  await doDmg.checkForUpdates();
  assert.equal(doDmg.acao, "baixar");
  assert.deepEqual(noDmg.pedidos, [URL_DO_YML]);
});

test("um latest-mac.yml de cada Mac vira um só, e cada arquitetura acha o zip dela", () => {
  const de = (arch, versao = "0.4.0") => `version: ${versao}\nfiles:\n  - url: Revy-${versao}-${arch}-mac.zip\n    sha512: zip-${arch}\n    size: 10\n  - url: Revy-${versao}-${arch}-mac.dmg\n    sha512: dmg-${arch}\n    size: 20\npath: Revy-${versao}-${arch}-mac.zip\nsha512: zip-${arch}\nreleaseDate: '2026-12-23T00:00:00.000Z'\n`;
  const { versao, arquivos } = lerYml(juntarYml([de("arm64"), de("x64")]));
  assert.equal(versao, "0.4.0");
  assert.equal(arquivos.length, 4);
  for (const arch of ["arm64", "x64"]) assert.equal(escolherArquivo(arquivos, arch).sha512, `zip-${arch}`);
  assert.throws(() => juntarYml([de("arm64"), de("x64", "0.4.1")]), /versões diferentes/);
  assert.throws(() => juntarYml(["outra coisa"]), /formato/);
});
