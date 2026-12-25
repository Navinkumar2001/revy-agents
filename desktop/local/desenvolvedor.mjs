// O que o agente Desenvolvedor precisa num computador que só tem a Revy: o GitHub CLI logado (clonar, push, PR), o
// Chromium do QA e Node para os projetos. Cada peça diz o estado e se instala com um clique na tela do app
// (paginas/desenvolvedor.html). Nada usa conta do dono do app: o login é o GitHub da própria pessoa, pelo código de
// aparelho (sem token colado). O Node é o do próprio app (`node` ao lado dele + npm da pasta de dados), já no PATH dos serviços.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tarDoSistema } from "./openclaw-pronto.mjs";

export const GH = Object.freeze({
  versao: "2.108.0",
  url: "https://github.com/cli/cli/releases/download/v2.108.0/gh_2.108.0_windows_amd64.zip",
  sha256: "fbf16c540c4c167fd0b55da15e52cd62ee47a36bdb54e3092583699eff301ef7",
});
// No Mac os arquivos do zip ficam dentro de uma pasta com o nome da versão (`tirar`).
export const GH_MAC = Object.freeze({
  arm64: { versao: GH.versao, tirar: 1, url: "https://github.com/cli/cli/releases/download/v2.108.0/gh_2.108.0_macOS_arm64.zip", sha256: "1d64e18a3b08c9c22109179b4c7e71efee59851afdcf36a67f0dbedbb77dc509" },
  x64: { versao: GH.versao, tirar: 1, url: "https://github.com/cli/cli/releases/download/v2.108.0/gh_2.108.0_macOS_amd64.zip", sha256: "6cbee34b495083414c5d24539741b1cd0628ac96f8ee1007ca205f1a4a3f50c4" },
});
export const ghDaPlataforma = (plataforma = process.platform, arch = process.arch) => (plataforma === "darwin" ? GH_MAC[arch] : GH);
export const PAGINA_DO_CODIGO = "https://github.com/login/device";
export const ghDaPasta = (pasta, plataforma = process.platform) => join(pasta, "bin", plataforma === "darwin" ? "gh" : "gh.exe");

// "! One-time code (5BC6-5C40) copied to clipboard" (2.108) ou "First copy your one-time code: 5BC6-5C40".
export const codigoDoGh = (texto) => /one-time code\W*([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(String(texto))?.[1] ?? null;

// O gh nunca abre o navegador sozinho: a tela mostra o código antes e abre o GitHub num botão. Sem token de fora.
export const ambienteDoGh = (env, plataforma = process.platform) => {
  const e = { ...env, GH_BROWSER: plataforma === "darwin" ? "true" : "cmd /c rem", GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" };
  delete e.GH_TOKEN; delete e.GITHUB_TOKEN;
  return e;
};

// Baixa o gh (zip oficial, sha256 conferido) para `pasta`. Já baixado nesta versão, não faz nada.
export async function baixarGh({ pasta, fonte = ghDaPlataforma(), buscar = fetch, tar = tarDoSistema(), extrair = (zip, destino) => spawnSync(tar, ["-xf", zip, "-C", destino, ...(fonte.tirar ? ["--strip-components", String(fonte.tirar)] : [])], { windowsHide: true }) }) {
  const marca = join(pasta, `versao-${fonte.versao}`);
  if (existsSync(ghDaPasta(pasta)) && existsSync(marca)) return { baixou: false };
  const r = await buscar(fonte.url);
  if (!r.ok) throw new Error(`o GitHub respondeu ${r.status} ao baixar o gh`);
  const zip = Buffer.from(await r.arrayBuffer());
  const hash = createHash("sha256").update(zip).digest("hex");
  if (hash !== fonte.sha256) throw new Error("o gh baixado não confere (sha256); tente de novo");
  const tmp = `${pasta}.baixando`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const arquivo = join(dirname(pasta), "gh.zip");
  writeFileSync(arquivo, zip);
  try {
    const x = extrair(arquivo, tmp);
    if (x.status !== 0 || !existsSync(ghDaPasta(tmp))) throw new Error("não deu para abrir o zip do gh");
    writeFileSync(join(tmp, `versao-${fonte.versao}`), "");
    rmSync(pasta, { recursive: true, force: true });
    renameSync(tmp, pasta);
  } finally { rmSync(arquivo, { force: true }); rmSync(tmp, { recursive: true, force: true }); }
  return { baixou: true };
}

// { gh, logado, conta }. Sem o gh baixado, não está logado.
export function estadoDoGithub({ gh, env, rodar = spawnSync }) {
  if (!existsSync(gh)) return { gh: false, logado: false, conta: null };
  const r = rodar(gh, ["auth", "status", "--hostname", "github.com"], { env: ambienteDoGh(env), encoding: "utf8", windowsHide: true, timeout: 20_000 });
  const texto = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  return { gh: true, logado: r.status === 0, conta: r.status === 0 ? (/account\s+(\S+)/.exec(texto)?.[1] ?? /as\s+(\S+)/.exec(texto)?.[1] ?? null) : null };
}

// Login pelo código de aparelho. `aoCodigo(codigo)` assim que o gh dá o código; resolve quando a pessoa autoriza
// no GitHub, depois de ligar o gh como ajudante de credencial do git (push por https). `cancelar` mata a espera.
export function entrarNoGithub({ gh, env, aoCodigo = () => {}, gerar = spawn, rodar = spawnSync }) {
  const e = ambienteDoGh(env);
  const p = gerar(gh, ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web", "--skip-ssh-key", "--scopes", "workflow"], { env: e, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let saida = "", avisado = false;
  const ler = (d) => {
    saida += d;
    const c = codigoDoGh(saida);
    if (c && !avisado) { avisado = true; aoCodigo(c); }
  };
  p.stdout.on("data", ler);
  p.stderr.on("data", ler);
  const fim = new Promise((ok, falha) => {
    p.on("error", falha);
    p.on("exit", (codigo) => {
      if (codigo !== 0) return falha(new Error(saida.trim().split(/\r?\n/).pop() || "o login do GitHub não terminou"));
      const s = rodar(gh, ["auth", "setup-git", "--hostname", "github.com"], { env: e, encoding: "utf8", windowsHide: true, timeout: 20_000 });
      if (s.status !== 0) return falha(new Error(`entrou, mas o git não ficou ligado ao GitHub: ${(s.stderr ?? "").trim()}`));
      ok({ ok: true });
    });
  });
  return { fim, cancelar: () => { try { p.kill(); } catch { /* já saiu */ } } };
}

// O Chromium do QA (Playwright do motor) em `pasta`. Pronto = há uma pasta chromium* lá dentro.
export const navegadorPronto = (pasta) => { try { return readdirSync(pasta).some((n) => /^chromium/i.test(n)); } catch { return false; } };

// Baixa com o próprio Playwright do motor (a mesma versão que o MCP do QA usa). `aoLinha` recebe o andamento.
export function baixarNavegador({ node, motor, pasta, env, aoLinha = () => {}, gerar = spawn }) {
  const cli = join(motor, "node_modules", "playwright", "cli.js");
  const p = gerar(node, [cli, "install", "chromium"], { env: { ...env, PLAYWRIGHT_BROWSERS_PATH: pasta }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let ultima = "";
  const ler = (d) => { for (const l of String(d).split(/\r?\n|\r/)) if (l.trim()) { ultima = l.trim(); aoLinha(ultima); } };
  p.stdout.on("data", ler);
  p.stderr.on("data", ler);
  return new Promise((ok, falha) => {
    p.on("error", falha);
    p.on("exit", (c) => (c === 0 && navegadorPronto(pasta) ? ok({ ok: true }) : falha(new Error(ultima || "o navegador não foi baixado"))));
  });
}
