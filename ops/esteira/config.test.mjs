import { test } from "node:test";
import assert from "node:assert/strict";
import { ALIASES_ANTIGOS, ESCRITA, ESTEIRA_PADRAO, ETAPAS, MSG_REPO_RECUSADO, TICKETS_JUNTOS, aliasAntigo, definirBrain, ehOBrain, escolhaDoCard, esforcoDaEtapa, modeloDaEtapa, modelosDaEsteira, nomeDoModeloDoCard, podeMandarNaMain, qaBarrado, repoRecebePush, repoValido, reposDoPedido, slugDoRemote, validarEsteira } from "./config.mjs";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerCliente } from "../comum/cliente.mjs";

const regras = { donosMain: ["gustavocardoso"], orgsBarradas: ["AcmeLabs"] };
const status400 = (msg) => (e) => e.status === 400 && (!msg || e.message === msg);

test("ETAPAS na ordem da esteira", () => assert.deepEqual(ETAPAS, ["grill", "produto", "design", "dev", "qa", "review", "seguranca"]));
test("validarEsteira({}) dá o padrão", () => assert.deepEqual(validarEsteira({}), ESTEIRA_PADRAO));
test("o padrão não tem lista de repos", () => assert.deepEqual(Object.keys(ESTEIRA_PADRAO).sort(), ["etapas", "freios"]));
test("esteira.repos antigo, de qualquer forma, é lido e ignorado sem erro", () => {
  for (const repos of ["lixo", [{ repo: "semdono" }], [{ repo: "a/b", projeto: "p", conta: "gh1" }], Array.from({ length: 31 }, (_, i) => ({ repo: `a/b${i}`, projeto: "p" })), null, 7]) {
    const e = validarEsteira({ repos });
    assert.deepEqual(e, { etapas: ESTEIRA_PADRAO.etapas, freios: ESTEIRA_PADRAO.freios }, JSON.stringify(repos));
    assert.equal("repos" in e, false);
  }
  assert.deepEqual(validarEsteira({ repos: "lixo", freios: { voltas: 7 } }).freios.voltas, 7);
});
test("chat: desligado por padrão e fora do bloco; ligado entra; o que não é booleano dá 400", () => {
  for (const v of [{}, { chat: false }, undefined]) assert.equal("chat" in validarEsteira(v), false);
  assert.deepEqual(validarEsteira({ chat: false }), ESTEIRA_PADRAO);
  assert.equal(validarEsteira({ chat: true }).chat, true);
  for (const chat of ["sim", 1, null]) assert.throws(() => validarEsteira({ chat }), status400());
});
test("freios fora de faixa dão 400; processos vai até 4", () => {
  assert.throws(() => validarEsteira({ freios: { voltas: 0 } }), status400());
  assert.throws(() => validarEsteira({ freios: { processos: 5 } }), status400());
  assert.throws(() => validarEsteira({ freios: { voltas: 1.5 } }), status400());
  assert.equal(validarEsteira({ freios: { voltas: 20, processos: 4 } }).freios.processos, 4);
});
test("ticketsJuntos: de 1 a 6, só quando gravado; o padrão é 2 e não entra no bloco salvo", () => {
  assert.equal(TICKETS_JUNTOS, 2);
  assert.equal(validarEsteira({ freios: { ticketsJuntos: 4 } }).freios.ticketsJuntos, 4);
  assert.equal("ticketsJuntos" in validarEsteira({}).freios, false);
  assert.throws(() => validarEsteira({ freios: { ticketsJuntos: 0 } }), status400());
  assert.throws(() => validarEsteira({ freios: { ticketsJuntos: 7 } }), status400());
});
test("o padrão liga qa, review e design", () => {
  const e = validarEsteira({});
  assert.equal(e.etapas.qa, true);
  assert.equal(e.etapas.review, true);
  assert.equal(e.etapas.design, true);
});
test("etapa desconhecida dá 400; etapas parciais completam com o padrão", () => {
  assert.throws(() => validarEsteira({ etapas: { voo: true } }), status400());
  assert.equal(validarEsteira({ etapas: { qa: true } }).etapas.qa, true);
  assert.equal(validarEsteira({ etapas: { qa: true } }).etapas.dev, true);
});
test("podeMandarNaMain: dono liberado, org barrada não, sem diferenciar maiúscula", () => {
  assert.equal(podeMandarNaMain("gustavocardoso/x", regras), true);
  assert.equal(podeMandarNaMain("AcmeLabs/caixa-de-ferramentas", regras), false);
  assert.equal(podeMandarNaMain("acmelabs/foo", regras), false);
  assert.equal(podeMandarNaMain("outro/x", regras), false);
  assert.equal(podeMandarNaMain("gustavocardoso/x", { donosMain: ["gustavocardoso"], orgsBarradas: ["gustavocardoso"] }), false);
});
test("ehOBrain: o brain injetado ou o definido; sem brain nada é o brain", () => {
  assert.equal(ehOBrain("Dono/Meu-Brain", { brain: "dono/meu-brain" }), true);
  assert.equal(ehOBrain("dono/x", { brain: "dono/meu-brain" }), false);
  assert.equal(ehOBrain("dono/meu-brain", { brain: null }), false);
  assert.equal(ehOBrain(undefined, { brain: "dono/meu-brain" }), false);
  definirBrain("dono/meu-brain");
  assert.equal(ehOBrain("DONO/meu-brain"), true);
  definirBrain(null);
  assert.equal(ehOBrain("dono/meu-brain"), false);
  definirBrain();
});

test("slugDoRemote: https e ssh do github", () => {
  assert.equal(slugDoRemote("https://github.com/Dono/Brain.git\n"), "dono/brain");
  assert.equal(slugDoRemote("git@github.com:dono/brain.git"), "dono/brain");
  assert.equal(slugDoRemote("ssh://git@github.com/dono/brain"), "dono/brain");
  assert.equal(slugDoRemote("https://exemplo.com/x/y.git"), null);
});
test("slugDoRemote: apelido de host do ssh, porta 443 e credencial na URL; caminho no disco e outro site não são repo do GitHub", () => {
  for (const url of ["git@github-x:Dono/Brain.git", "github-x:dono/brain", "ssh://git@github-x/dono/brain.git", "ssh://git@ssh.github.com:443/dono/brain.git", "ssh://git@github.com:22/dono/brain", "https://x-access-token:abc@github.com/dono/brain.git"]) assert.equal(slugDoRemote(url), "dono/brain", url);
  for (const url of ["git@gitlab.com:dono/brain.git", "ssh://git@exemplo.com/dono/brain.git", "C:/dono/brain", "C:dono/brain", "/srv/dono/brain.git", "../dono/brain", "file:///dono/brain", "", null]) assert.equal(slugDoRemote(url), null, String(url));
});
test("ehOBrain: o remoto do workspace por apelido de ssh também é o brain", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "brain-remoto-")), antes = process.env.BRAIN_RAIZ;
  t.after(() => { if (antes === undefined) delete process.env.BRAIN_RAIZ; else process.env.BRAIN_RAIZ = antes; definirBrain(); rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  const git = (...a) => assert.equal(spawnSync("git", ["-C", raiz, ...a]).status, 0);
  git("init", "-q"); git("remote", "add", "origin", "git@github-zq:zq-dono/zq-brain.git");
  process.env.BRAIN_RAIZ = raiz;
  definirBrain();
  assert.equal(ehOBrain("ZQ-dono/zq-brain"), true);
  assert.equal(ehOBrain("zq-dono/outro"), false);
});
test("repo repetido na lista antiga não dá erro: a lista é ignorada", () => {
  assert.deepEqual(validarEsteira({ repos: [{ repo: "a/b", projeto: "p" }, { repo: "A/B", projeto: "q" }] }), validarEsteira({}));
});

// O alcance no formato do ciclo.alcancaRepo: { ok, privado, dono, permissao, arquivado, slug }.
const alcance = (permissao, extra = {}) => ({ ok: true, privado: true, dono: "acme", permissao, arquivado: false, slug: "acme/app", ...extra });

test("ESCRITA: as permissões do GitHub que deixam empurrar", () => assert.deepEqual(ESCRITA, ["ADMIN", "MAINTAIN", "WRITE"]));
test("repoRecebePush: WRITE, MAINTAIN e ADMIN passam, público ou privado, de qualquer dono", () => {
  for (const p of ["WRITE", "MAINTAIN", "ADMIN"]) {
    assert.equal(repoRecebePush(alcance(p)), true, p);
    assert.equal(repoRecebePush(alcance(p, { privado: false })), true, `${p} público`);
    assert.equal(repoRecebePush(alcance(p, { dono: "AcmeLabs", slug: "AcmeLabs/caixa-de-ferramentas" })), true, `${p} de org`);
  }
});
test("repoRecebePush: os dois repos reais da VPS (ADMIN e MAINTAIN, privados) recebem push", () => {
  const doGh = (j) => ({ ok: true, privado: j.isPrivate, dono: j.nameWithOwner.split("/")[0], permissao: j.viewerPermission, arquivado: j.isArchived, slug: j.nameWithOwner });
  assert.equal(repoRecebePush(doGh({ isArchived: false, isPrivate: true, nameWithOwner: "gustavocardoso/esteira-teste", viewerPermission: "ADMIN" })), true);
  assert.equal(repoRecebePush(doGh({ isArchived: false, isPrivate: true, nameWithOwner: "AcmeLabs/caixa-de-ferramentas", viewerPermission: "MAINTAIN" })), true);
});
test("repoRecebePush: READ, TRIAGE, sem permissão, arquivado e alcance com erro não passam", () => {
  for (const p of ["READ", "TRIAGE", null, undefined, "", "write"]) assert.equal(repoRecebePush(alcance(p)), false, String(p));
  assert.equal(repoRecebePush(alcance("ADMIN", { arquivado: true })), false);
  assert.equal(repoRecebePush({ erro: "gh: Could not resolve to a Repository" }), false);
  assert.equal(repoRecebePush({ ok: false, permissao: "ADMIN" }), false);
  assert.equal(repoRecebePush(null), false);
  assert.equal(repoRecebePush(undefined), false);
});
test("MSG_REPO_RECUSADO: cita a permissão, ou diz que está arquivado", () => {
  assert.equal(MSG_REPO_RECUSADO("a/b", { permissao: "READ" }), "O GitHub do servidor não pode empurrar para a/b (permissão: READ).");
  assert.equal(MSG_REPO_RECUSADO("a/b", { permissao: null }), "O GitHub do servidor não pode empurrar para a/b (permissão: desconhecida).");
  assert.equal(MSG_REPO_RECUSADO("a/b", undefined), "O GitHub do servidor não pode empurrar para a/b (permissão: desconhecida).");
  assert.equal(MSG_REPO_RECUSADO("a/b", { permissao: "ADMIN", arquivado: true }), "O repo a/b está arquivado no GitHub: não sai PR.");
});

test("repoValido: só dono/nome do GitHub; nada que vire opção, caminho ou outro host chega ao gh/git", () => {
  for (const ruim of ["-x/y", "a/../b", "a/..", "a/.", "../a", "a/b c", "a/b --upload-pack=x", "a/b\n--upload-pack=x", "git@x:a/b", "git@evil:x/y",
    "https://github.com/a/b", "site/publico/conversa.js", "a/b/c", "a", "/a/b", "a/", "a/-b", "a-/b", "a\\b", "a/b;rm", "a/b$(x)", "", "   ", "a/b\u0000",
    `${"a".repeat(40)}/b`, `a/${"b".repeat(101)}`]) {
    assert.equal(repoValido(ruim), null, JSON.stringify(ruim));
  }
  for (const ruim of [null, undefined, 7, {}, ["a/b"]]) assert.equal(repoValido(ruim), null, String(ruim));
  assert.equal(repoValido(" acme/app "), "acme/app");
  assert.equal(repoValido("AcmeLabs/caixa-de-ferramentas"), "AcmeLabs/caixa-de-ferramentas");
  assert.equal(repoValido("acme/.github"), "acme/.github");
  assert.equal(repoValido("a-b/c_d.e"), "a-b/c_d.e");
  assert.equal(repoValido(`${"a".repeat(39)}/${"b".repeat(100)}`), `${"a".repeat(39)}/${"b".repeat(100)}`);
});

test("reposDoPedido: a URL do GitHub sempre conta, com ou sem .git, /pull ou /tree", () => {
  assert.deepEqual(reposDoPedido("conserta o login em https://github.com/acme/app/pull/3"), ["acme/app"]);
  assert.deepEqual(reposDoPedido("clona https://github.com/acme/app.git e roda"), ["acme/app"]);
  assert.deepEqual(reposDoPedido("veja https://www.github.com/acme/app/tree/main/src."), ["acme/app"]);
  assert.deepEqual(reposDoPedido("(https://github.com/acme/app)"), ["acme/app"]);
  assert.deepEqual(reposDoPedido("em https://github.com/acme/app."), ["acme/app"]);
});
test("reposDoPedido: dono/nome solto só com dono conhecido, cercado de espaço, pontuação ou crase", () => {
  const conhecidos = ["dono1"];
  assert.deepEqual(reposDoPedido("no dono1/x e em src/app.mjs", { conhecidos }), ["dono1/x"]);
  assert.deepEqual(reposDoPedido("no `Dono1/x`, por favor", { conhecidos }), ["Dono1/x"]);
  assert.deepEqual(reposDoPedido("arruma dono1/x.", { conhecidos }), ["dono1/x"]);
  assert.deepEqual(reposDoPedido("muda site/publico/conversa.js", { conhecidos }), []);
  assert.deepEqual(reposDoPedido("muda ops/esteira", { conhecidos }), []);
  assert.deepEqual(reposDoPedido("no a/b", { conhecidos }), []);
  assert.deepEqual(reposDoPedido("no dono1/x/src/app.mjs", { conhecidos }), []);
  assert.deepEqual(reposDoPedido("em pasta/dono1/x", { conhecidos }), []);
  assert.deepEqual(reposDoPedido("em https://gitlab.com/dono1/x", { conhecidos }), []);
  assert.deepEqual(reposDoPedido("no dono1/x", {}), []);
});
test("reposDoPedido: dois repos diferentes dão os dois, na ordem do texto, sem repetir", () => {
  const conhecidos = ["dono1"];
  assert.deepEqual(reposDoPedido("leva de https://github.com/acme/app para dono1/site", { conhecidos }), ["acme/app", "dono1/site"]);
  assert.deepEqual(reposDoPedido("dono1/site e https://github.com/acme/app", { conhecidos }), ["dono1/site", "acme/app"]);
  assert.deepEqual(reposDoPedido("https://github.com/Acme/App/pull/1 e https://github.com/acme/app/pull/2 e acme/app", { conhecidos: ["acme"] }), ["Acme/App"]);
});
test("reposDoPedido: slug hostil não sai", () => {
  const conhecidos = ["dono1"];
  assert.deepEqual(reposDoPedido("https://github.com/-x/y e https://github.com/a/..", { conhecidos }), []);
  assert.deepEqual(reposDoPedido("git@evil:dono1/x --upload-pack=y", { conhecidos: [] }), []);
  assert.deepEqual(reposDoPedido(undefined), []);
});

test("modelosDaEsteira: Claude e, só com a chave do OpenCode, DeepSeek e Ember (todos no Claude Code); nunca o OpenClaw", () => {
  assert.deepEqual(modelosDaEsteira({}), [{ ref: "claude-code", nome: "Claude", esforcos: ["low", "medium", "high", "xhigh", "max"], padrao: "high" }]);
  assert.deepEqual(modelosDaEsteira({ OPENCODE_API_KEY: "  " }).map((m) => m.ref), ["claude-code"]);
  const com = modelosDaEsteira({ OPENCODE_API_KEY: "oc" });
  assert.deepEqual(com.map((m) => [m.ref, m.nome, m.padrao]), [["claude-code-deepseek", "DeepSeek", "high"], ["claude-code-ember", "Ember", "high"], ["claude-code", "Claude", "high"]]);
  assert.deepEqual(com[1].esforcos, ["low", "medium", "high", "xhigh", "max"]);
});

test("escolhaDoCard: sem modelo, o Claude Code no esforço padrão; fora da lista, 400; DeepSeek sem chave, 400 com a frase da chave", () => {
  const env = { OPENCODE_API_KEY: "oc" };
  assert.deepEqual(escolhaDoCard({}, {}), { modelo: "claude-code", esforco: "high" });
  assert.deepEqual(escolhaDoCard({ modelo: null, esforco: null }, {}), { modelo: "claude-code", esforco: "high" });
  assert.deepEqual(escolhaDoCard({ modelo: "claude-code", esforco: "max" }, {}), { modelo: "claude-code", esforco: "max" });
  assert.deepEqual(escolhaDoCard({ modelo: "claude-code-deepseek" }, env), { modelo: "claude-code-deepseek", esforco: "high" });
  assert.deepEqual(escolhaDoCard({ modelo: "claude-code-deepseek", esforco: "low" }, env), { modelo: "claude-code-deepseek", esforco: "low" });
  for (const modelo of ["opus", "fable", "opencode-go/deepseek-v4.1-flash", "anthropic/claude-opus-5-5", "", "Claude-Code", 7, {}]) {
    assert.throws(() => escolhaDoCard({ modelo }, env), status400("Modelo inválido."), String(modelo));
  }
  for (const esforco of ["off", "minimal", "", "MAX", 3]) {
    assert.throws(() => escolhaDoCard({ modelo: "claude-code", esforco }, env), status400("Esforço indisponível para esse modelo."), String(esforco));
  }
  assert.deepEqual(escolhaDoCard({ modelo: "claude-code-ember" }, env), { modelo: "claude-code-ember", esforco: "high" });
  assert.throws(() => escolhaDoCard({ modelo: "claude-code-deepseek" }, {}), status400("Este modelo precisa da OPENCODE_API_KEY no .env da VPS."));
  assert.throws(() => escolhaDoCard({ modelo: "claude-code-ember" }, {}), status400("Este modelo precisa da OPENCODE_API_KEY no .env da VPS."));
});

test("nomeDoModeloDoCard: o nome do seletor; card antigo sem modelo rodou no Claude Code, com alias diz qual", () => {
  assert.equal(nomeDoModeloDoCard("claude-code"), "Claude");
  assert.equal(nomeDoModeloDoCard("claude-code-deepseek"), "DeepSeek");
  assert.equal(nomeDoModeloDoCard("claude-code-ember"), "Ember");
  assert.equal(nomeDoModeloDoCard(null), "Claude");
  assert.equal(nomeDoModeloDoCard("opus"), "Claude (Opus)");
  assert.equal(nomeDoModeloDoCard("haiku"), "Claude (Haiku)");
  assert.equal(nomeDoModeloDoCard("<b>x</b>"), "Claude");
});

test("aliasAntigo: os aliases dos cards de antes de 11 dez continuam valendo só na execução", () => {
  assert.deepEqual(ALIASES_ANTIGOS, ["fable", "opus", "sonnet", "haiku"]);
  for (const m of ["fable", "opus", "sonnet", "haiku"]) assert.equal(aliasAntigo(m), true, m);
  for (const m of [null, undefined, "claude-code", "claude-code-deepseek", "gpt", "", "Sonnet", " sonnet", "--model", 7, {}]) assert.equal(aliasAntigo(m), false, String(m));
});

test("esforcoDaEtapa: o QA abaixo da cuidadosa desce para médio; o menor, o sem esforço, a cuidadosa e as outras etapas ficam", () => {
  for (const modelo of ["claude-code", "claude-code-deepseek", null, "opus"]) {
    for (const nivel of [null, "normal"]) {
      for (const [esforco, qa] of [["max", "medium"], ["high", "medium"], ["medium", "medium"], ["low", "low"], [null, null]]) {
        assert.equal(esforcoDaEtapa({ modelo, nivel, esforco }, "qa"), qa, `${modelo} ${esforco}`);
        for (const etapa of ["grill", "dev", "review"]) assert.equal(esforcoDaEtapa({ modelo, nivel, esforco }, etapa), esforco);
      }
    }
    assert.equal(esforcoDaEtapa({ modelo, nivel: "cuidadosa", esforco: "max" }, "qa"), "max");
  }
});

test("esforcoDaEtapa: o ticket mecânico do Dev desce para médio, nunca sobe; na cuidadosa e fora do Dev, fica", () => {
  for (const modelo of ["claude-code", "claude-code-deepseek", null]) {
    for (const [esforco, dev] of [["max", "medium"], ["high", "medium"], ["medium", "medium"], ["low", "low"], [null, null]]) {
      assert.equal(esforcoDaEtapa({ modelo, nivel: "normal", esforco }, "dev", { mecanico: true }), dev, `${modelo} ${esforco}`);
      assert.equal(esforcoDaEtapa({ modelo, nivel: "normal", esforco }, "dev", { mecanico: false }), esforco);
      for (const etapa of ["grill", "review"]) assert.equal(esforcoDaEtapa({ modelo, nivel: "normal", esforco }, etapa, { mecanico: true }), esforco);
    }
    assert.equal(esforcoDaEtapa({ modelo, nivel: "cuidadosa", esforco: "max" }, "dev", { mecanico: true }), "max");
  }
});

test("qaBarrado: repo da lista (sem diferenciar maiúscula) dá o motivo com o nome dele; fora da lista, null", () => {
  // Fixture do cliente do dono: o padrão do cliente.json é vazio.
  const regras = { donosMain: ["gustavocardoso"], orgsBarradas: ["AcmeLabs"], qaBarrado: ["AcmeLabs/caixa-de-ferramentas"] };
  assert.equal(qaBarrado("AcmeLabs/caixa-de-ferramentas", lerCliente(mkdtempSync(join(tmpdir(), "qa-barrado-"))).esteira), null, "sem cliente.json, nada barrado");
  assert.equal(qaBarrado("acmelabs/caixa-de-ferramentas", regras), "O QA do caixa-de-ferramentas precisa do ambiente de teste na VPS (ponto 6 do spec de 8 dez), que ainda não existe. Quando existir, tire o repo de esteira.qaBarrado em config/cliente.json e clique em Retomar.");
  assert.equal(qaBarrado("AcmeLabs/caixa-de-ferramentas", regras), qaBarrado("acmelabs/caixa-de-ferramentas", regras));
  assert.equal(qaBarrado("gustavocardoso/x", regras), null);
  assert.equal(qaBarrado("AcmeLabs/outro", regras), null);
  assert.match(qaBarrado("Dono/Loja", { qaBarrado: ["dono/loja"] }), /^O QA do loja precisa do ambiente de teste na VPS \(ponto 6/);
  assert.equal(qaBarrado("gustavocardoso/x", { qaBarrado: [] }), null);
  assert.equal(qaBarrado("gustavocardoso/x", undefined), null);
  assert.equal(qaBarrado("", regras), null);
});

test("modeloDaEtapa: grill, QA e review rodam no Sonnet; o dev e quem escolheu outro modelo ficam como estão", () => {
  for (const etapa of ["grill", "qa", "review"]) {
    for (const modelo of [undefined, null, "", "claude-code"]) assert.equal(modeloDaEtapa({ modelo }, etapa), "sonnet", `${etapa} ${modelo}`);
    assert.equal(modeloDaEtapa({}, etapa), "sonnet");
    for (const modelo of ["claude-code-deepseek", "claude-code-ember", "opus"]) assert.equal(modeloDaEtapa({ modelo }, etapa), modelo, `${etapa} ${modelo}`);
  }
  assert.equal(modeloDaEtapa({}, "dev"), undefined);
  assert.equal(modeloDaEtapa({ modelo: "claude-code" }, "dev"), "claude-code");
  assert.equal(modeloDaEtapa({ modelo: "claude-code-deepseek" }, "dev"), "claude-code-deepseek");
});

test("versão do Claude no card: gravada na criação; vale em tudo menos perguntas, testes e revisão, que seguem no Sonnet", () => {
  for (const [versao, nome] of [["opus", "Claude Opus"], ["sonnet", "Claude Sonnet"], ["haiku", "Claude Haiku"], ["fable", "Claude Fable"]]) {
    const modelo = `claude-code:${versao}`;
    assert.deepEqual(escolhaDoCard({ modelo }, {}), { modelo, esforco: "high" });
    assert.deepEqual(escolhaDoCard({ modelo, esforco: "max" }, {}), { modelo, esforco: "max" });
    for (const etapa of ["grill", "qa", "review", "seguranca"]) assert.equal(modeloDaEtapa({ modelo }, etapa), "sonnet", `${etapa} ${versao}`);
    for (const etapa of ["produto", "design", "dev"]) assert.equal(modeloDaEtapa({ modelo }, etapa), modelo, `${etapa} ${versao}`);
    assert.equal(nomeDoModeloDoCard(modelo), nome);
    assert.equal(esforcoDaEtapa({ modelo, esforco: "max" }, "qa"), "medium");
  }
  assert.throws(() => escolhaDoCard({ modelo: "claude-code:gpt-5" }, {}), status400("Modelo inválido."));
});
