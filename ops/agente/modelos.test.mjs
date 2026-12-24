import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arquivoModelo } from "../comum/caminhos.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { acharBash, reiniciar as reiniciarServicos } from "../operacao/servico.mjs";
import { lerModelo } from "./modelo.mjs";
import { PROVEDORES, conectarChave, limparChave, principal } from "./modelos.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "modelos.mjs");
const CHAVE = "sk-teste-1234567890";

function montar(t) {
  const raiz = mkdtempSync(join(tmpdir(), "modelos-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const reinicios = [];
  const linhas = [];
  return { raiz, reinicios, linhas, reiniciar: async (n) => { reinicios.push(n); }, log: (l) => linhas.push(l) };
}

test("grava a chave, regrava o modelo pelo conectado e reinicia gateway e painel", async (t) => {
  const { raiz, reinicios, reiniciar, log, linhas } = montar(t);
  const r = await conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar, log });
  assert.equal(lerVariaveis(raiz).OPENCODE_API_KEY, CHAVE);
  assert.equal(lerModelo(raiz).primary, "opencode-go/deepseek-v4.1-flash");
  assert.equal(r.modelo.primary, "opencode-go/deepseek-v4.1-flash");
  assert.deepEqual(reinicios, [["gateway", "painel"]]);
  assert.deepEqual(linhas, ["chave gravada no .env (OPENCODE_API_KEY); modelo padrão: opencode-go/deepseek-v4.1-flash; gateway e painel reiniciados"]);
});

test("pede a chave com o nome do provedor", async (t) => {
  const { raiz, reiniciar, log } = montar(t);
  const perguntas = [];
  await conectarChave("deepseek", { raiz, ler: async (p) => { perguntas.push(p); return CHAVE; }, reiniciar, log });
  assert.deepEqual(perguntas, ["Chave de DeepSeek (direto) (não aparece na tela): "]);
  assert.equal(PROVEDORES.anthropic, "Claude (chave da API)");
});

test("Claude depois do DeepSeek: o padrão fica no DeepSeek e o Sonnet vira reserva", async (t) => {
  const { raiz, reiniciar, log } = montar(t);
  await conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar, log });
  await conectarChave("anthropic", { raiz, ler: async () => "sk-ant-teste-1234567890", reiniciar, log });
  assert.deepEqual(lerModelo(raiz), { primary: "opencode-go/deepseek-v4.1-flash", fallbacks: ["anthropic/claude-sonnet-5-5"] });
});

test("só Claude: o padrão vira o Sonnet", async (t) => {
  const { raiz, reiniciar, log } = montar(t);
  await conectarChave("anthropic", { raiz, ler: async () => "sk-ant-teste-1234567890", reiniciar, log });
  assert.equal(lerModelo(raiz).primary, "anthropic/claude-sonnet-5-5");
  assert.equal(lerVariaveis(raiz).ANTHROPIC_API_KEY, "sk-ant-teste-1234567890");
});

test("pontas aparadas; $, aspas, ~ e espaço no meio recusados sem mostrar a chave", async (t) => {
  assert.equal(limparChave("  sk-abc-12345678\r\n"), "sk-abc-12345678");
  for (const ruim of ["sk-$HOME-12345678", "sk-\"x\"-12345678", "sk abc 12345678", "a:~/x" + "0".repeat(8), "curta", "a".repeat(513), "sk-ç-12345678", ""]) assert.equal(limparChave(ruim), null, ruim);
  assert.equal(limparChave("a".repeat(512)), "a".repeat(512));
  assert.equal(limparChave("a:b/c+d=e._-12"), "a:b/c+d=e._-12");
  const { raiz, reiniciar, log } = montar(t);
  await assert.rejects(conectarChave("anthropic", { raiz, ler: async () => "sk-$segredo-123456", reiniciar, log }),
    (e) => e.message === "a chave tem caracteres que não esperava; confira e cole de novo" && !e.message.includes("segredo"));
  assert.equal(existsSync(join(raiz, ".env")), false);
});

test("o .env depois da chave ainda passa no source do bash", { skip: !acharBash() && "sem Git Bash" }, async (t) => {
  const { raiz, reiniciar, log } = montar(t);
  const chave = "sk-a.b_c+d/e=f:g-1234";
  await conectarChave("anthropic", { raiz, ler: async () => chave, reiniciar, log });
  const r = spawnSync(acharBash(), ["-c", 'set -a; . "$1"; printf %s "$ANTHROPIC_API_KEY"', "_", join(raiz, ".env").split("\\").join("/")], { encoding: "utf8" });
  assert.equal(r.stdout, chave);
});

test("a saída nunca mostra a chave", async (t) => {
  const { raiz, reiniciar, log, linhas } = montar(t);
  await conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar, log });
  assert.equal(linhas.join("\n").includes(CHAVE), false);
});

test("provedor desconhecido ou sem terminal: nada muda", async (t) => {
  const { raiz, reinicios, reiniciar, log } = montar(t);
  await assert.rejects(conectarChave("openai", { raiz, ler: async () => CHAVE, reiniciar, log }), /provedor desconhecido: use opencode-go, deepseek ou anthropic/);
  const sem = Object.assign(new Error("rode no seu terminal: o valor é pedido sem eco"), { codigo: "SEM_TERMINAL" });
  await assert.rejects(conectarChave("anthropic", { raiz, ler: async () => { throw sem; }, reiniciar, log }), /terminal/);
  assert.equal(existsSync(join(raiz, ".env")), false);
  assert.equal(existsSync(arquivoModelo(raiz)), false);
  assert.deepEqual(reinicios, []);
});

test("principal: sucesso 0; uso errado 2; sem terminal 2; Ctrl-C 130; erro 1, cada um com mensagem própria", async (t) => {
  const { raiz, reiniciar, linhas, log } = montar(t);
  const erros = [];
  const dep = (ler) => ({ raiz, ler, reiniciar, log, erro: (m) => erros.push(m) });
  assert.equal(await principal(["chave", "anthropic"], dep(async () => CHAVE)), 0);
  for (const argv of [[], ["chave"], ["chave", "a", "b"], ["outra", "anthropic"]]) assert.equal(await principal(argv, dep(async () => CHAVE)), 2);
  const usos = erros.splice(0);
  assert.equal(usos.length, 4);
  assert.match(usos[0], /uso: node ops\/agente\/modelos\.mjs chave/);
  const sem = Object.assign(new Error("rode no seu terminal: o valor é pedido sem eco"), { codigo: "SEM_TERMINAL" });
  assert.equal(await principal(["chave", "deepseek"], dep(async () => { throw sem; })), 2);
  assert.equal(erros.pop(), "sem terminal: rode `node ops/agente/modelos.mjs chave deepseek` no seu terminal; a chave é pedida sem eco");
  assert.equal(await principal(["chave", "deepseek"], dep(async () => { throw Object.assign(new Error("cancelado"), { codigo: "CANCELADO" }); })), 130);
  assert.equal(erros.pop(), "cancelado");
  assert.equal(await principal(["chave", "openai"], dep(async () => CHAVE)), 2);
  assert.match(erros.splice(0).join("\n"), /provedor desconhecido: use opencode-go, deepseek ou anthropic\nuso: node ops/);
  assert.equal(await principal(["chave", "deepseek"], dep(async () => "sk-$ruim-12345678")), 1);
  assert.equal([...erros, ...linhas].join("\n").includes("ruim"), false);
  assert.equal(usos.some((u) => u === "sem terminal"), false);
});

test("CLI sem terminal: sai 2 com a mensagem do terminal e não toca no .env", (t) => {
  const { raiz } = montar(t);
  for (const [REVY_IDIOMA, frase] of [["pt", "sem terminal: rode"], ["en", "no terminal: run"]]) {
    const r = spawnSync(process.execPath, [SCRIPT, "chave", "anthropic"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BRAIN_RAIZ: raiz, REVY_IDIOMA } });
    assert.equal(r.status, 2);
    assert.ok(r.stderr.includes(`${frase} \`node ops/agente/modelos.mjs chave anthropic\``), r.stderr);
  }
  assert.equal(existsSync(join(raiz, ".env")), false);
});

test("reinício que não subiu: imprime a chave gravada, falha dizendo quais e o comando", async (t) => {
  const { raiz, log, linhas } = montar(t);
  const reiniciar = async () => [{ nome: "gateway", subiu: true }, { nome: "painel", subiu: false }];
  await assert.rejects(conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar, log }),
    { message: "a chave está salva, mas não reiniciou: painel. Rode: node ops/operacao/servico.mjs reiniciar painel" });
  assert.deepEqual(linhas, ["chave gravada no .env (OPENCODE_API_KEY); modelo padrão: opencode-go/deepseek-v4.1-flash"]);
  assert.equal(lerVariaveis(raiz).OPENCODE_API_KEY, CHAVE);
});

test("reinício que lança: chave salva, os dois serviços nomeados e o erro original", async (t) => {
  const { raiz, log, linhas } = montar(t);
  const reiniciar = async () => { throw new Error("schtasks falhou"); };
  await assert.rejects(conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar, log }),
    { message: "a chave está salva, mas não reiniciou: gateway, painel. Rode: node ops/operacao/servico.mjs reiniciar gateway painel. schtasks falhou" });
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].includes("reiniciados"), false);
});

test("reiniciar que devolve número ou nada conta como sucesso", async (t) => {
  const { raiz, log, linhas } = montar(t);
  await conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar: async () => 0, log });
  assert.match(linhas[0], /gateway e painel reiniciados$/);
});

test("falha ao gravar o .env: sem a chave na saída e sem reinício", async (t) => {
  const { raiz, reinicios, reiniciar, log, linhas } = montar(t);
  mkdirSync(join(raiz, ".env")); // diretório no lugar do arquivo: a gravação falha em qualquer sistema
  await assert.rejects(conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar, log }), (e) => !e.message.includes(CHAVE));
  assert.deepEqual(reinicios, []);
  assert.deepEqual(linhas, []);
});

test("com o BRAIN_PERFIL de outro brain no shell, conectar a chave não derruba o gateway dele", async (t) => {
  const { raiz, log } = montar(t);
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ local: true, perfil: "revy", prefixoUnits: "revy-" }));
  const antes = process.env.BRAIN_PERFIL;
  process.env.BRAIN_PERFIL = "outro";
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_PERFIL; else process.env.BRAIN_PERFIL = antes; });
  const gateway = (ProcessId, perfil) => ({ ProcessId, CommandLine: `node openclaw.mjs --profile ${perfil} gateway` });
  const mortos = [];
  const executar = (comando, args) => {
    if (comando === "taskkill") mortos.push(args[1]);
    return { status: 0, stdout: comando === "powershell" ? JSON.stringify([gateway(40, "revy"), gateway(41, "outro")]) : "", stderr: "" };
  };
  const reiniciar = (nomes) => reiniciarServicos(nomes, { raiz, plataforma: "win32", executar });
  await conectarChave("opencode-go", { raiz, ler: async () => CHAVE, reiniciar, log });
  assert.deepEqual(mortos, ["40"]);
});
