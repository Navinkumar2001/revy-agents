import test from "node:test";
import assert from "node:assert/strict";
import { criarGitHub, tokenDoServidor, TOKEN_GH } from "./github.mjs";

const ok = (stdout) => async () => ({ status: 0, stdout });

test("busca de prs monta os argumentos sem shell e com -- antes da consulta", async () => {
  let visto;
  const gh = criarGitHub({ executar: async (cmd, args, o) => { visto = [cmd, args, o]; return { status: 0, stdout: "[]" }; } });
  await gh.buscar("prs", "repo:a/b is:open");
  assert.deepEqual(visto.slice(0, 2), ["gh", ["search", "prs", "--json", "number,title,url,repository,author,isDraft", "--limit", "50", "--", "repo:a/b is:open"]]);
  assert.equal(visto[2].tempo, 30_000);
  assert.equal(visto[2].ambiente.GIT_TERMINAL_PROMPT, "0");
});

test("busca de issues não pede isDraft (o gh não tem esse campo)", async () => {
  let visto;
  const gh = criarGitHub({ executar: async (cmd, args) => { visto = args; return { status: 0, stdout: "[]" }; } });
  await gh.buscar("issues", "repo:a/b");
  assert.equal(visto[3], "number,title,url,repository,author");
});

test("alvo desconhecido lança sem chamar o gh", async () => {
  let chamou = false;
  const gh = criarGitHub({ executar: async () => { chamou = true; return { status: 0, stdout: "[]" }; } });
  await assert.rejects(gh.buscar("repos", "x"), /alvo/);
  assert.equal(chamou, false);
});

test("buscar lança com causa curta quando o gh falha, estoura o tempo ou devolve lixo", async () => {
  const falha = criarGitHub({ executar: async () => ({ status: 1, stdout: "x".repeat(5000), stderr: "boom\nresto" }) });
  await assert.rejects(falha.buscar("prs", "q"), (e) => /GitHub/.test(e.message) && e.message.length < 200 && !/xxxx/.test(e.message));
  const tempo = criarGitHub({ executar: async () => ({ status: null, timeout: true, stdout: "" }) });
  await assert.rejects(tempo.buscar("prs", "q"), /GitHub/);
  const lixo = criarGitHub({ executar: ok("não é json") });
  await assert.rejects(lixo.buscar("prs", "q"), /GitHub/);
  const objeto = criarGitHub({ executar: ok("{}") });
  await assert.rejects(objeto.buscar("prs", "q"), /GitHub/);
  const solta = criarGitHub({ executar: async () => { throw new Error("spawn gh ENOENT"); } });
  await assert.rejects(solta.buscar("prs", "q"), /GitHub/);
});

test("eu() lê o login e guarda por 1 hora", async () => {
  let n = 0, agora = 1000;
  const gh = criarGitHub({ agora: () => agora, executar: async (cmd, args) => { n++; assert.deepEqual(args, ["api", "user", "--jq", ".login"]); return { status: 0, stdout: "ana\n" }; } });
  assert.equal(await gh.eu(), "ana");
  agora += 59 * 60_000;
  assert.equal(await gh.eu(), "ana");
  assert.equal(n, 1);
  agora += 2 * 60_000;
  await gh.eu();
  assert.equal(n, 2);
});

test("eu() devolve null se o gh falha", async () => {
  const gh = criarGitHub({ executar: async () => ({ status: 1, stdout: "", stderr: "" }) });
  assert.equal(await gh.eu(), null);
});

test("baseDoRepo lê o branch padrão e valida o nome", async () => {
  let visto;
  const gh = criarGitHub({ executar: async (cmd, args) => { visto = args; return { status: 0, stdout: "main\n" }; } });
  assert.equal(await gh.baseDoRepo("a/b"), "main");
  assert.deepEqual(visto, ["repo", "view", "a/b", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"]);
  const ruim = criarGitHub({ executar: ok("--upload-pack=x\n") });
  await assert.rejects(ruim.baseDoRepo("a/b"), /GitHub/);
  await assert.rejects(gh.baseDoRepo("-x/y"), /repositório/);
  await assert.rejects(gh.baseDoRepo("a/b c"), /repositório/);
  const falha = criarGitHub({ executar: async () => ({ status: 1, stdout: "", stderr: "nope" }) });
  await assert.rejects(falha.baseDoRepo("a/b"), /GitHub/);
});

const TOKEN = "gho_" + "a1B2".repeat(9);

test("tokenDoServidor: gh auth token sem shell, com o ambiente do git, devolve o token sem espaço", async () => {
  let visto;
  const t = await tokenDoServidor({ executar: async (cmd, args, o) => { visto = [cmd, args, o]; return { status: 0, stdout: `${TOKEN}\n` }; } });
  assert.equal(t, TOKEN);
  assert.deepEqual(visto.slice(0, 2), ["gh", ["auth", "token"]]);
  assert.equal(visto[2].ambiente.GIT_TERMINAL_PROMPT, "0");
  assert.equal(visto[2].ambiente.GH_TOKEN, undefined, "o ambiente é a allowlist do git, não o do painel");
  assert.ok(visto[2].tempo > 0);
  assert.ok(TOKEN_GH.test(TOKEN));
});

test("tokenDoServidor lança sem login: status, tempo, vazio, lixo ou gh ausente; a mensagem nunca leva a saída do gh", async () => {
  const casos = [
    async () => ({ status: 1, stdout: "", stderr: `no oauth token found ${TOKEN}` }),
    async () => ({ status: null, timeout: true, stdout: TOKEN }),
    async () => ({ status: 0, stdout: "  \n" }),
    async () => ({ status: 0, stdout: `${TOKEN}\noutra linha` }),
    async () => ({ status: 0, stdout: "token com espaço e $(x)" }),
    async () => { throw new Error(`spawn gh ENOENT ${TOKEN}`); },
  ];
  for (const executar of casos) {
    await assert.rejects(tokenDoServidor({ executar }), (e) => e.message === "o gh do servidor não está logado" && !e.message.includes(TOKEN) && !String(e.stack).includes(TOKEN) && e.cause === undefined);
  }
});

test("momentoDoPedido lê a timeline com --paginate e --jq por página e devolve o último pedido ao login", async () => {
  let args;
  const saida = ["ana\t2026-12-15T10:00:00Z", "bia\t2026-12-16T10:00:00Z", "Ana\t2026-12-17T08:00:00Z", "\t2026-12-18T08:00:00Z", "ana\t2026-12-16T08:00:00Z", ""].join("\n");
  const gh = criarGitHub({ executar: async (cmd, a) => { args = [cmd, a]; return { status: 0, stdout: saida }; } });
  assert.equal(await gh.momentoDoPedido("a/b", 5, "ana"), "2026-12-17T08:00:00Z");
  assert.deepEqual(args, ["gh", ["api", "repos/a/b/issues/5/timeline", "--paginate", "--jq", '.[] | select(.event == "review_requested") | [.requested_reviewer.login // "", .created_at] | @tsv']]);
  assert.equal(await gh.momentoDoPedido("a/b", 5, "outra"), null);
});

test("momentoDoPedido recusa slug, número e login inválidos sem chamar o gh, e lança quando o gh falha", async () => {
  let chamou = 0;
  const gh = criarGitHub({ executar: async () => { chamou++; return { status: 0, stdout: "" }; } });
  await assert.rejects(gh.momentoDoPedido("a/b/../c", 5, "ana"), /GitHub/);
  await assert.rejects(gh.momentoDoPedido("a/b", "5", "ana"), /GitHub/);
  await assert.rejects(gh.momentoDoPedido("a/b", 5, "--x"), /GitHub/);
  await assert.rejects(gh.momentoDoPedido("a/b", 5, "a b"), /GitHub/);
  assert.equal(chamou, 0);
  const falha = criarGitHub({ executar: async () => ({ status: 1, stdout: "", stderr: "boom" }) });
  await assert.rejects(falha.momentoDoPedido("a/b", 5, "ana"), /GitHub/);
});
