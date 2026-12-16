import test from "node:test";
import assert from "node:assert/strict";
import { TOKENS_PADRAO, assinaturaSegura, linhaDaNota, montarHtmlVitrine, tokensDaVitrine } from "./vitrine.mjs";

const TOKENS = {
  dark: "#16181B", paper: "#E9EAE8", ink: "#131517", muted: "#53575B", destaque: "#E2703F",
  display: "'Barlow Condensed', sans-serif", texto: "'Barlow', sans-serif", peso: 600, tracking: "0", caixa: "uppercase",
  fontes: "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600&family=Barlow:wght@400;500;600&display=block",
};
const DADOS = { nome: "Loja Exemplo", nota: 4.8, avaliacoes: 132, cidade: "Canoas", assinatura: "Ana Exemplo" };
const html = (dados = DADOS, tokens = TOKENS) => montarHtmlVitrine({ tokens, dados, pc: "/_vitrine/pc.png", cel: "/_vitrine/cel.png" });

test("linha da nota: nota alta, avaliações e cidade", () => {
  assert.deepEqual(linhaDaNota({ nota: 4.8, avaliacoes: 132, cidade: "Canoas" }), { estrela: true, html: "<b>4,8</b> no Google, 132 avaliações em Canoas" });
  assert.deepEqual(linhaDaNota({ nota: 5, avaliacoes: 1, cidade: "" }), { estrela: true, html: "<b>5,0</b> no Google, 1 avaliação" });
  assert.deepEqual(linhaDaNota({ nota: 4.7, avaliacoes: 1234, cidade: "Novo Hamburgo" }), { estrela: true, html: "<b>4,7</b> no Google, 1.234 avaliações em Novo Hamburgo" });
  assert.deepEqual(linhaDaNota({ nota: 4.9, avaliacoes: 0, cidade: "Canoas" }), { estrela: true, html: "<b>4,9</b> no Google em Canoas" });
});

test("linha da nota: nota baixa mostra só as avaliações; sem nota, só a cidade; sem nada, some", () => {
  assert.deepEqual(linhaDaNota({ nota: 4.2, avaliacoes: 20, cidade: "Canoas" }), { estrela: true, html: "20 avaliações no Google em Canoas" });
  assert.deepEqual(linhaDaNota({ nota: null, avaliacoes: null, cidade: "Canoas" }), { estrela: false, html: "Canoas" });
  assert.deepEqual(linhaDaNota({ nota: 0, avaliacoes: 0, cidade: " " }), null);
  assert.deepEqual(linhaDaNota({}), null);
});

test("a vitrine põe nome, nota, cidade e assinatura", () => {
  const out = html();
  assert.match(out, /<h1 class="nome">Loja Exemplo<\/h1>/);
  assert.match(out, /<span class="estrelas" aria-hidden="true">★<\/span><span><b>4,8<\/b> no Google, 132 avaliações em Canoas<\/span>/);
  assert.match(out, /Prévia feita para vocês por <b>Ana Exemplo<\/b>/);
  assert.match(out, /<img src="\/_vitrine\/pc\.png"/);
  assert.match(out, /<img src="\/_vitrine\/cel\.png"/);
  assert.match(out, /background:#16181B/);
  assert.match(out, /\.estrelas\{color:#E2703F/);
});

test("a linha some sem nota, avaliações e cidade; sem a estrela quando é só a cidade", () => {
  assert.doesNotMatch(html({ nome: "X", cidade: "" }), /class="nota"/);
  const soCidade = html({ nome: "X", cidade: "Canoas" });
  assert.match(soCidade, /<p class="nota"><span>Canoas<\/span><\/p>/);
  assert.doesNotMatch(soCidade, /★/);
});

test("texto do lead entra escapado", () => {
  const out = html({ nome: '<img src=x onerror="y">', nota: 4.8, avaliacoes: 9, cidade: "<script>a</script>", assinatura: "<b>Ana</b>" });
  assert.doesNotMatch(out, /<img src=x/);
  assert.doesNotMatch(out, /<script>/);
  assert.match(out, /&lt;img src=x onerror=&quot;y&quot;&gt;/);
  assert.match(out, /em &lt;script&gt;a&lt;\/script&gt;/);
  assert.match(out, /por <b>&lt;b&gt;Ana&lt;\/b&gt;<\/b>/);
});

test("caixa alta só quando o molde pede", () => {
  assert.match(html(), /\.nome\{[^}]*text-transform:uppercase/);
  const minusculo = html(DADOS, { ...TOKENS, caixa: "none" });
  assert.match(minusculo, /\.nome\{[^}]*text-transform:none/);
  assert.doesNotMatch(minusculo, /uppercase/);
  assert.match(html(DADOS, null), /text-transform:none/);
});

test("sem assinatura: só 'Prévia feita para vocês'; assinatura longa ou com quebra não entra", () => {
  assert.match(html({ ...DADOS, assinatura: null }), /<p class="assina">Prévia feita para vocês<\/p>/);
  assert.equal(assinaturaSegura("x".repeat(61)), null);
  assert.equal(assinaturaSegura("Ana\nB"), null);
  assert.equal(assinaturaSegura("  Ana Exemplo "), "Ana Exemplo");
});

test("nome longo diminui a fonte", () => {
  assert.match(html({ ...DADOS, nome: "Loja Curta" }), /font-size:118px/);
  assert.match(html({ ...DADOS, nome: "Vidraçaria Horizonte" }), /font-size:104px/);
  assert.match(html({ ...DADOS, nome: "Marmoraria e Granitos Serra Alta Ltda" }), /font-size:84px/);
});

test("tokens: padrões no que falta, recusa campo fora do formato ou desconhecido", () => {
  assert.deepEqual(tokensDaVitrine(undefined), { ...TOKENS_PADRAO });
  assert.equal(tokensDaVitrine({ dark: "#000" }).dark, "#000");
  assert.equal(tokensDaVitrine({ dark: "#000" }).paper, TOKENS_PADRAO.paper);
  for (const ruim of [
    { dark: "red;}body{x" }, { display: "x;}</style><script>" }, { peso: 450 }, { tracking: "1em;x" }, { caixa: "lowercase" },
    { fontes: "https://evil.example/css2?family=X" }, { fontes: 'https://fonts.googleapis.com/css2?family=X"><script>' }, { outro: 1 },
  ]) assert.throws(() => tokensDaVitrine(ruim), /molde: vitrine/, JSON.stringify(ruim));
  assert.throws(() => tokensDaVitrine([]), /molde: vitrine/);
});
