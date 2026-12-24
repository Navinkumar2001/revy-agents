// O bilhete do app, de ponta a ponta: o app abre o painel de verdade como faz no computador da pessoa (supervisor → servico.mjs →
// painel, com um processo no meio) e entra só com o que sai da própria memória. Quem fala com o painel por HTTP, lê o workspace ou
// enxerga a linha de comando dos processos não acha com que entrar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { definirVariavel } from "../../ops/comum/env-arquivo.mjs";
import { primeiraLivre } from "../../ops/comum/portas.mjs";
import { abrirServico, matarArvore, novoBilhete, rodarTarefa } from "./modo-local.mjs";
import { ambienteDosServicos } from "./logica-local.mjs";
import { entrarComBilhete } from "./sessao.mjs";
import { criarSupervisor } from "./supervisor.mjs";

const MOTOR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("o app entra com o bilhete, sem senha; de novo com o mesmo, ou sem ele, ninguém entra", { skip: process.platform !== "win32" && "o modo local do app é do Windows", timeout: 120_000 }, async (t) => {
  const casa = mkdtempSync(join(tmpdir(), "revy-bilhete-")), ws = join(casa, "Revy"), porta = await primeiraLivre(42000 + Math.floor(Math.random() * 8000));
  const env = { ...ambienteDosServicos({ ...process.env, HOME: casa, USERPROFILE: casa }, { node: process.execPath, motor: MOTOR, workspace: ws, mingit: join(casa, "mingit"), runtime: join(casa, "runtime"), claude: "", bin: casa }), BRAIN_BASH: "bash" };
  await rodarTarefa("workspace", { motor: MOTOR, workspace: ws, nome: "Ana Souza", email: "ana@exemplo.com" }, { node: process.execPath, env });
  definirVariavel(ws, "PAINEL_PORT", String(porta));
  const s = criarSupervisor({ servicos: [{ nome: "painel", sempre: true }], iniciar: (nome) => abrirServico(nome, { node: process.execPath, motor: MOTOR, workspace: ws, env }), matar: matarArvore });
  t.after(async () => { await s.desligar(); rmSync(casa, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  s.ligar();
  const origem = `http://127.0.0.1:${porta}`, noAr = async () => { for (let i = 0; i < 200; i++) { try { if ((await fetch(`${origem}/saude`)).ok) return; } catch { /* subindo */ } await new Promise((r) => setTimeout(r, 200)); } throw new Error(readFileSync(join(ws, ".git", "brain-servico-painel.log"), "utf8").slice(-800)); };
  await noAr();

  const bilhete = novoBilhete(s), cookies = await entrarComBilhete(origem, bilhete), cookie = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const perfil = await (await fetch(`${origem}/api/perfil`, { headers: { cookie } })).json();
  assert.equal(perfil.id, "ana-souza"); assert.equal(perfil.semSenha, true);
  await assert.rejects(entrarComBilhete(origem, bilhete, { vezes: 2, pausaMs: 10 }), /respondeu 401/);
  // Um bilhete inventado por quem está na mesma máquina.
  await assert.rejects(entrarComBilhete(origem, novoBilhete(null), { vezes: 2, pausaMs: 10 }), /respondeu 401/);
  assert.equal((await fetch(`${origem}/api/perfil`)).status, 401);
  // O bilhete por usar não está em arquivo nenhum do workspace, nem no log do painel.
  const solto = novoBilhete(s);
  for (const e of readdirSync(ws, { recursive: true, withFileTypes: true })) if (e.isFile() && !e.parentPath.includes("objects")) assert.ok(!readFileSync(join(e.parentPath, e.name), "latin1").includes(solto), e.name);
  // Entrar de novo tira a sessão velha; o painel que cai e volta continua recebendo.
  const nova = await entrarComBilhete(origem, solto, { cookie }); assert.ok(nova.length);
  assert.equal((await fetch(`${origem}/api/perfil`, { headers: { cookie } })).status, 401);
  await s.reiniciar("painel"); await new Promise((r) => setTimeout(r, 300)); await noAr();
  assert.ok((await entrarComBilhete(origem, novoBilhete(s))).length);
});
