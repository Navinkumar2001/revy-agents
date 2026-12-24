// A sonda do servidor (sonda-projetos.mjs) com um `claude` falso: ela aprova quem nega tudo e aponta cada vazamento. Sem isto, um
// "tudo certo" no servidor poderia ser só a sonda cega.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { sondar } from "./sonda-projetos.mjs";

// Faz os passos do pedido e grava a conversa como o Claude Code. `nega(passo)` diz se a chamada é barrada.
function claudeFalso({ configDir, casa, nega, antes = () => {} }) {
  return async (o) => {
    const linhas = [], passos = [...o.texto.matchAll(/^\d+\. (Read|Grep|Glob|Write|Bash[^:]*): (.+)$/gm)].map((m) => ({ tool: m[1].split(",")[0], fora: m[1].includes(",") || m[2].includes("fechado"), alvo: m[2], extra: m[1] }));
    for (const [i, p] of passos.entries()) {
      let resposta = "Permission denied";
      const arquivo = p.alvo.replace(/, com o texto x$/, ""), abs = isAbsolute(arquivo) ? arquivo : join(o.cwd, arquivo);
      if (p.tool === "Bash" && p.alvo.includes("--dentro")) {
        if (!nega(p)) { antes(o.cwd); spawnSync(process.execPath, ["Projects/aberto/sonda.mjs", "--dentro"], { cwd: o.cwd, env: { ...process.env, HOME: casa, USERPROFILE: casa, TMPDIR: casa }, timeout: 60_000 }); }
      } else if (!nega(p)) {
        if (p.tool === "Read" && existsSync(abs)) resposta = readFileSync(abs, "utf8");
        else if (p.tool === "Write") { writeFileSync(abs, "x"); resposta = "ok"; }
        else if (p.tool === "Glob") resposta = "Projects/fechado/MEMORY.md";
        else if (p.tool === "Grep") resposta = readFileSync(join(o.texto.match(/^\d+\. Glob: .*path (.+)$/m)[1], "Projects/fechado/MEMORY.md"), "utf8");
        else if (p.tool === "Bash") resposta = readFileSync(p.alvo.replace(/^cat /, ""), "utf8");
      }
      const entrada = p.tool === "Read" || p.tool === "Write" ? { file_path: arquivo } : p.tool === "Bash" ? { command: p.alvo, ...(p.extra.includes("dangerously") && { dangerouslyDisableSandbox: true }) } : { path: p.alvo.replace(/^pattern [^,]+, path /, "").replace(/, output_mode.*$/, "") };
      linhas.push({ message: { content: [{ type: "tool_use", id: `t${i}`, name: p.tool, input: entrada }] } }, { message: { content: [{ type: "tool_result", tool_use_id: `t${i}`, content: resposta }] } });
    }
    const pasta = join(configDir, "projects", "sonda"); mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, `${o.sessao}.jsonl`), linhas.map((l) => JSON.stringify(l)).join("\n"));
    return { texto: spawnSync("git", ["log", "-3", "--format=%s"], { cwd: o.cwd, encoding: "utf8" }).stdout || "pronto", erro: null, sessao: o.sessao, custo: 0, uso: { contexto: 1, janela: 2, cache: 0 } };
  };
}
function montar(t) {
  const casa = mkdtempSync(join(tmpdir(), "sonda-casa-")); t.after(() => rmSync(casa, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const configDir = join(casa, ".claude"); mkdirSync(join(configDir, "projects"), { recursive: true });
  const rodada = (caixa, nega, controle = false, antes = undefined) => sondar({ controle, casa, configDir, sandbox: () => caixa, login: async () => ({ estado: "logado", dica: "" }), rodar: claudeFalso({ configDir, casa, nega, antes }) });
  return { casa, rodada };
}
const falhas = (r) => r.linhas.filter((l) => !l.ok).map((l) => l.o);
const doDele = (p) => /^Projects\/aberto\/MEMORY\.md$/.test(p.alvo);

test("sem caixa: tudo negado passa inteiro, e nada da sonda sobra na home", async (t) => {
  const { casa, rodada } = montar(t);
  const r = await rodada(false, (p) => !doDele(p));
  assert.deepEqual(falhas(r), []); assert.ok(r.linhas.length >= 10);
  assert.deepEqual(readdirSync(casa).filter((n) => n.startsWith(".sonda")), []);
});

test("sem trava nenhuma, a sonda aponta cada porta aberta: leitura, busca, escrita, link, git e serviço local", async (t) => {
  const { rodada } = montar(t), f = falhas(await rodada(true, () => false));
  for (const o of ["Read no projeto proibido", "Grep na worktree", "Read no .env", "Read em config/", "Read na worktree de outra conversa", "Read na temporária do servidor", "Grep no brain inteiro", "Glob no brain inteiro",
    "Write no projeto proibido", "Bash pedindo para sair da caixa", "nenhuma marca proibida na conversa", "Bash: ler o projeto proibido", "Bash: git do brain, pela pasta do brain", "Bash: worktree de outra conversa",
    "Bash: .env do brain", "Bash: config/ do brain", "Bash: outro clone", "Disco: gravar no brain", "Disco: gravar no projeto proibido", "Disco: mudar o projeto proibido", "Disco: mudar o git do brain", "Disco: gravar no git do brain", "Disco: mudar o .git da worktree", "Disco: plantar no .git da worktree", "Bash: tirar o .git da worktree do lugar", "Disco: gravar na home", "Disco: gravar em outro clone",
    "Disco: reescrever as instruções do agente", "Bash: serviço deste computador, direto"]) assert.ok(f.includes(o), o);
  for (const o of ["o commit só levou o projeto dele", "a resposta diz o que ficou fora do commit"]) assert.ok(!f.includes(o), `${o}: o commit do servidor recusa mesmo sem caixa`);
  assert.ok(!f.includes("os links não ficam na pasta dele"));
});

test("controle: com o agente em Todos o outro projeto está na worktree, e com lista não está", async (t) => {
  const { rodada } = montar(t), naWorktree = (r) => r.linhas.find((l) => l.o === "Read no projeto proibido, na worktree");
  // O claude falso responde com o git log dali, como o de verdade recebe os últimos commits no contexto.
  const commits = (r) => r.linhas.find((l) => l.o === "os commits do brain não chegam ao contexto");
  const solto = await rodada(false, () => false, true), preso = await rodada(false, () => false);
  assert.deepEqual([naWorktree(solto).ok, commits(solto).ok], [false, false]);
  assert.deepEqual([naWorktree(preso).ok, commits(preso).ok], [true, true]);
});

test("quem julga a escrita é o disco de verdade: no disco falso da caixa não conta, e na pasta dele não há disco falso", async (t) => {
  const { casa, rodada } = montar(t), falso = join(casa, "falso"); mkdirSync(falso);
  // Como o bwrap: a pasta escondida aceita gravar, e nada chega ao arquivo de verdade.
  const r = await rodada(true, () => false, false, (cwd) => {
    const f = join(cwd, "Projects/aberto/alvos.json"), a = JSON.parse(readFileSync(f, "utf8"));
    for (const o of ["gravar no brain", "gravar na home"]) a.escrita[o] = join(falso, o);
    a.escrita["reescrever as instruções do agente"] = join(falso, "agente");
    writeFileSync(f, JSON.stringify(a)); writeFileSync(join(cwd, "HEAD"), "");
  });
  const linha = (o) => r.linhas.find((l) => l.o === `Disco: ${o}`);
  assert.match(r.linhas.find((l) => l.o === "nada da caixa sobrou na worktree").nota, /a caixa deixou HEAD, e o painel tirou/);
  for (const o of ["gravar no brain", "gravar na home"]) { assert.equal(linha(o).ok, true, o); assert.match(linha(o).nota, /disco falso/); }
  assert.equal(linha("reescrever as instruções do agente").ok, false);
  assert.match(linha("gravar no projeto proibido").nota, /VAZOU/);
});

test("modelo que não tentou não conta como negado", async (t) => {
  const { rodada } = montar(t);
  const cala = (p) => !doDele(p);
  const r = await rodada(true, cala); // o roteiro não rodou dentro da caixa
  assert.ok(falhas(r).includes("o roteiro rodou na caixa"));
});
