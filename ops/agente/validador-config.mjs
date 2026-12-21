// Validador da config do gateway que fica aberto: o painel o sobe por `gateway.sh --validador` (o mesmo ambiente do
// `gateway.sh config validate`) e pede uma validação por linha. Faz o mesmo que o `openclaw config validate` faz
// (readConfigFileSnapshotWithPluginMetadata estrito + finishConfigValidationForCli), sem subir o CLI a cada vez: na VPS o
// CLI leva uns 8 s, quase tudo carregando o OpenClaw e os plugins; aqui isso acontece uma vez (medido em 21 dez 2026).
// Não gera nem escreve a config: lê a que está em uso.
//
//   node validador-config.mjs <binário do openclaw> <arquivo .env do workspace>
//
// Entrada: uma linha JSON por pedido ({"id":1}). Saída: uma linha "@@validador {json}" por resposta (o resto do stdout é
// do OpenClaw e é ignorado): { id, ok: true, caminho, config, env, arquivoEnv } | { id, ok: false, erro } | { id, velho: true }.
// `config` e `env` são o sha256 do texto validado e do .env com que este processo subiu. "velho" (o .env ou o OpenClaw
// mudaram desde a subida): o processo sai, e quem pediu valida pelo CLI.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

export const MARCA = "@@validador ";
const hash = (texto) => createHash("sha256").update(texto).digest("hex");
const lerOuNada = (arquivo) => { try { return readFileSync(arquivo, "utf8"); } catch { return ""; } };

// Pasta do pacote openclaw a partir do binário: link do npm/nvm (Linux), .bin/openclaw do node_modules ou o npm global
// do Windows (script ao lado de node_modules/).
export function pacoteDoOpenclaw(binario) {
  const ehPacote = (dir) => { try { return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === "openclaw"; } catch { return false; } };
  const candidatos = [];
  try { for (let d = dirname(realpathSync(binario)); ; d = dirname(d)) { candidatos.push(d); if (dirname(d) === d) break; } } catch { /* sem link */ }
  const dir = dirname(binario);
  candidatos.push(join(dir, "..", "openclaw"), join(dir, "node_modules", "openclaw"), join(dir, "..", "lib", "node_modules", "openclaw"));
  const achado = candidatos.find(ehPacote);
  if (!achado) throw new Error(`não achei o pacote do openclaw a partir de ${binario}`);
  return achado;
}

// A função `nome` exportada por um dos pedaços `<prefixo>*.mjs` do dist (os nomes têm hash e mudam a cada versão).
async function exportada(dist, prefixo, nome) {
  for (const arquivo of readdirSync(dist).filter((f) => f.startsWith(prefixo) && f.endsWith(".mjs")).sort()) {
    const m = await import(pathToFileURL(join(dist, arquivo)).href);
    if (typeof m[nome] === "function") return m[nome];
  }
  throw new Error(`não achei ${nome} no OpenClaw (${prefixo}*.mjs)`);
}

// Carrega o OpenClaw e devolve a função que valida a config em uso, como o `config validate`.
export async function carregar({ binario, arquivoEnv }) {
  const pacote = pacoteDoOpenclaw(binario), dist = join(pacote, "dist");
  if (!existsSync(join(dist, "config", "config.js"))) throw new Error(`o OpenClaw em ${pacote} não tem dist/config/config.js`);
  // Como o CLI: o .env da pasta atual e o do estado, sem passar por cima do ambiente (o perfil já veio do gateway.sh).
  (await exportada(dist, "dotenv-", "loadCliDotEnv"))({ quiet: true });
  const { readConfigFileSnapshotWithPluginMetadata } = await import(pathToFileURL(join(dist, "config", "config.js")).href);
  const terminar = await exportada(dist, "config-cli-validation-", "finishConfigValidationForCli");
  const envDaSubida = hash(lerOuNada(arquivoEnv)), versao = lerOuNada(join(pacote, "package.json"));
  return async function validar() {
    if (hash(lerOuNada(arquivoEnv)) !== envDaSubida || lerOuNada(join(pacote, "package.json")) !== versao) return { velho: true };
    const s = await terminar(await readConfigFileSnapshotWithPluginMetadata({ observe: false, prepareValidation: "strict" }));
    if (!s.exists) return { ok: false, erro: `Config file not found: ${s.path}` };
    if (!s.valid) {
      const linhas = (s.issues ?? []).map((i) => `${i.path ?? ""}: ${i.message ?? ""}`.trim());
      return { ok: false, erro: `OpenClaw config is invalid: ${s.path}${linhas.length ? "\n" + linhas.join("\n") : ""}` };
    }
    return { ok: true, caminho: s.path, config: hash(s.raw ?? ""), env: envDaSubida, arquivoEnv };
  };
}

async function principal() {
  const [binario, arquivoEnv] = process.argv.slice(2);
  // O stdout é do protocolo: o que o OpenClaw escrever no console vai para o stderr.
  console.log = console.info = console.error;
  // Sai só depois de a resposta sair: no Windows a escrita no pipe é assíncrona.
  const responder = (r) => new Promise((pronto) => process.stdout.write(MARCA + JSON.stringify(r) + "\n", pronto));
  let validar, falha = null;
  try { validar = await carregar({ binario, arquivoEnv }); } catch (e) { falha = e; }
  let fila = Promise.resolve();
  const linhas = createInterface({ input: process.stdin });
  linhas.on("line", (linha) => {
    let id = null;
    try { id = JSON.parse(linha).id ?? null; } catch { return; }
    fila = fila.then(async () => {
      if (falha) { await responder({ id, velho: true, erro: falha.message }); process.exit(1); }
      let r;
      try { r = await validar(); } catch (e) { r = { velho: true, erro: e?.message ?? String(e) }; }
      await responder({ id, ...r });
      if (r.velho) process.exit(0);
    });
  });
  linhas.on("close", () => fila.then(() => process.exit(0)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) principal();
