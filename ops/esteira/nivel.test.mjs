import { test } from "node:test";
import assert from "node:assert/strict";
import { NIVEIS, enxuto, nivelDo, sensiveis } from "./nivel.mjs";

test("nivelDo: sem nível, ou com valor desconhecido, vale normal", () => {
  for (const n of NIVEIS) assert.equal(nivelDo({ nivel: n }), n);
  for (const c of [null, undefined, {}, { nivel: null }, { nivel: "x" }]) assert.equal(nivelDo(c), "normal");
});
test("enxuto: rápida, pequeno ou refactor", () => {
  for (const c of [{ nivel: "rapida", tamanho: "grande" }, { tamanho: "pequeno" }, { tipo: "refactor", nivel: "cuidadosa" }]) assert.equal(enxuto(c), true);
  assert.equal(enxuto({ tamanho: "medio", tipo: "feature", nivel: "cuidadosa" }), false);
});
test("sensiveis: a palavra conta em qualquer parte do caminho, com acento, maiúscula no meio ou grupo de rota", () => {
  const sim = ["ops/aprovacao/aprovacao.mjs", "site/servidor/login.mjs", ".github/workflows/ci.yml", ".github/workflows/README.md", "src/userSession.ts", "src/OAuthClient.js", "src/oauth.js",
    "app/(auth)/page.tsx", "ops/comum/banco/migracoes/023-x.sql", "docs/permissões/regra.json", "ops/operacao/deploy.mjs", "db/migrations/1.rb", "src/reset_password.py", "src/authentication/index.ts"];
  assert.deepEqual(sensiveis(sim), sim);
});
test("sensiveis: estilo, imagem, fonte, texto, teste e palavra só parecida não contam", () => {
  assert.deepEqual(sensiveis(["site/publico/revy-tokens.css", "site/publico/login.css", "docs/deploy.md", "login.test.mjs", "src/Login.spec.tsx", "test_login.py", "img/login.png", "fonts/auth.woff2",
    "src/autor.mjs", "src/author.js", "src/tokens.mjs", "src/lista.mjs"]), []);
});
test("sensiveis: os prefixos do projeto contam com qualquer tipo de arquivo", () => {
  assert.deepEqual(sensiveis(["src/pagamento/cartao.css", "src/outro.mjs", "docs/legal/termos.md"], ["./src/Pagamento/", "docs/legal"]), ["src/pagamento/cartao.css", "docs/legal/termos.md"]);
  assert.deepEqual(sensiveis(["src/outro.mjs"], ["", "/"]), [], "prefixo vazio não pega o repo inteiro");
});
