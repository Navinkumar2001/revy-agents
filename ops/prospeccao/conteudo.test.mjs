import test from "node:test";
import assert from "node:assert/strict";
import { aplicarConteudo, conferirConteudo, fotoDoUnsplash, mapaDoMolde, secoesDoHtml, textosDoHtml, validarConteudo } from "./conteudo.mjs";

const HTML = `<!doctype html><html><head><title>Travessa</title><style>p{color:red}</style></head><body>
<!-- comentário com > dentro -->
<header><span class="brand__name">Travessa</span></header>
<main id="conteudo">
  <section class="hero" data-hero><h1>Planejados <em>sob medida</em></h1><p class="hero__lead">Móveis em <span data-slot="cidade">Porto Alegre</span>.</p>
    <div data-hero-media><img src="assets/hero-1600.webp" alt="Cozinha" srcset="x 1x"></div></section>
  <section class="perks" id="condicoes"><p>Projeto 3D &amp; grátis</p></section>
  <section class="manifesto"><p>A Travessa entrega no prazo.</p><img src="assets/sala-800.webp" alt="Sala"></section>
</main>
<script>var t = "Projeto 3D";</script>
<footer>Rodapé</footer></body></html>`;
const CSS = `:root{\n  --accent:#2F4B3F; --brass:#C6A06A;\n  --serif:"Young Serif",Georgia,serif;\n  --wrap:1240px; --line:rgba(0,0,0,.1);\n}`;

test("validarConteudo: aceita o formato fechado e recusa campo desconhecido, HTML, cor e fonte fora do formato", () => {
  const ok = validarConteudo({ textos: [{ de: "Projeto 3D & grátis", para: "Avaliação grátis" }], secoes: ["hero", "manifesto"], cores: { "--accent": "#aa0000" },
    familias: { "--serif": "'Fraunces', Georgia, serif" }, fontes: "https://fonts.googleapis.com/css2?family=Fraunces&display=block", fotos: [{ slot: "assets/sala-800.webp", arquivo: "assets/foto-0123456789ab.jpg", alt: "Sala clara" }] });
  assert.equal(ok.textos.length, 1);
  assert.equal(validarConteudo(undefined), null);
  for (const ruim of [
    { html: "<b>" }, { textos: [{ de: "a", para: "<script>x</script>" }] }, { textos: [{ de: "a", para: "b", extra: 1 }] },
    { cores: { "--accent": "red;}body{display:none" } }, { cores: { "accent": "#fff" } }, { familias: { "--serif": "x;}</style><script>" } },
    { fontes: "https://evil.example/css2?family=X" }, { fontes: "http://fonts.googleapis.com/css2?family=X" },
    { secoes: ["../x"] }, { secoes: ["hero", "hero"] }, { fotos: [{ slot: "../../etc/passwd", arquivo: "assets/foto-0123456789ab.jpg" }] },
    { fotos: [{ slot: "assets/a.webp", arquivo: "../molde.json" }] }, { fotos: [{ slot: "assets/a.webp", arquivo: "assets/foto-0123456789ab.jpg", alt: "\"><script>" }] },
  ]) assert.throws(() => validarConteudo(ruim), (e) => e.status === 400, JSON.stringify(ruim));
});

test("textos, seções, fotos e variáveis saem do HTML e do CSS; script, style e comentário ficam de fora", () => {
  const m = mapaDoMolde(HTML, CSS);
  assert.deepEqual(m.secoes, ["hero", "condicoes", "manifesto"]);
  assert.ok(m.textos.includes("Projeto 3D & grátis"));
  assert.ok(m.textos.includes("sob medida"));
  assert.ok(!m.textos.some((t) => t.includes("var t") || t.includes("color") || t.includes("comentário")));
  assert.deepEqual(m.fotos, [{ slot: "assets/hero-1600.webp", alt: "Cozinha" }, { slot: "assets/sala-800.webp", alt: "Sala" }]);
  assert.deepEqual(m.cores, { "--accent": "#2F4B3F", "--brass": "#C6A06A" });
  assert.deepEqual(Object.keys(m.familias), ["--serif"]);
  assert.equal(secoesDoHtml("<main><section><section></section></section></main>"), null);
});

test("conferirConteudo: trecho, seção, variável e slot que não existem viram problema; o nome da loja não some", () => {
  const c = validarConteudo({ textos: [{ de: "não existe", para: "x" }, { de: "A Travessa entrega no prazo.", para: "Entregamos no prazo." }],
    secoes: ["condicoes", "hero"], cores: { "--nada": "#fff" }, familias: { "--accent": "'X', serif" }, fotos: [{ slot: "assets/outra.webp", arquivo: "assets/foto-0123456789ab.jpg" }] });
  const p = conferirConteudo(HTML, CSS, c, ["Travessa"]).join("\n");
  for (const parte of ["não encontrado", "nome da loja", "primeira seção deve ser hero", "--nada", "familias: --accent", "assets/outra.webp"]) assert.match(p, new RegExp(parte));
  assert.deepEqual(conferirConteudo(HTML, CSS, validarConteudo({ textos: [{ de: "A Travessa entrega no prazo.", para: "A Travessa cuida de você." }] }), ["Travessa"]), []);
});

test("aplicarConteudo troca só o texto do corpo, escapa, reordena e esconde seções, troca a foto e põe as variáveis depois do CSS", () => {
  const c = validarConteudo({
    textos: [{ de: "Projeto 3D & grátis", para: "Avaliação & retorno" }, { de: "sob medida", para: "com carinho" }],
    secoes: ["hero", "manifesto"], cores: { "--accent": "#aa0000" }, familias: { "--serif": "'Fraunces', serif" },
    fontes: "https://fonts.googleapis.com/css2?family=Fraunces&display=block",
    fotos: [{ slot: "assets/hero-1600.webp", arquivo: "assets/foto-0123456789ab.jpg", alt: "Rosto & pele" }],
  });
  const out = aplicarConteudo(HTML, c);
  assert.ok(out.includes("<em>com carinho</em>"));
  assert.ok(!out.includes('id="condicoes"'), "seção fora da lista some");
  assert.ok(out.indexOf('class="hero"') < out.indexOf('class="manifesto"'));
  assert.ok(out.includes('var t = "Projeto 3D"'), "script não muda");
  assert.ok(out.includes('<img src="assets/foto-0123456789ab.jpg" alt="Rosto &amp; pele">'));
  assert.ok(!out.includes("srcset"));
  assert.ok(out.includes('<link href="https://fonts.googleapis.com/css2?family=Fraunces&amp;display=block" rel="stylesheet"><style>:root{--accent:#aa0000;--serif:\'Fraunces\', serif}</style></head>'));
  assert.ok(out.includes("<title>Travessa</title>"), "head não muda");
  // Reordenar põe a seção de volta na ordem pedida
  const r = aplicarConteudo(HTML, validarConteudo({ secoes: ["hero", "manifesto", "condicoes"] }));
  assert.ok(r.indexOf('class="manifesto"') < r.indexOf('id="condicoes"'));
  assert.equal(aplicarConteudo(HTML, null), HTML);
  const menu = '<body><nav><ul><li><a href="#condicoes">Condições</a></li><li><a href="#outra">Outra</a></li></ul></nav><a class="btn" href="#condicoes"><span>Ver</span></a>';
  const semLink = aplicarConteudo(HTML.replace("<header>", menu.slice(6) + "<header>"), validarConteudo({ secoes: ["hero", "manifesto"] }));
  assert.ok(!semLink.includes('href="#condicoes"'), "link para a seção escondida sai");
  assert.ok(semLink.includes('<li><a href="#outra">Outra</a></li>'));
});

test("textosDoHtml decodifica entidades e junta espaços; o texto trocado entra escapado", () => {
  assert.deepEqual(textosDoHtml("<body><p>A&nbsp;&amp;\n  B</p></body>"), ["A & B"]);
  const out = aplicarConteudo("<body><p> A &amp; B </p></body>", validarConteudo({ textos: [{ de: "A & B", para: "C \"D\" 'E'" }] }));
  assert.equal(out, "<body><p> C &quot;D&quot; &#39;E&#39; </p></body>");
});

const U = "https://images.unsplash.com/photo-1517841905240?ixid=M3wxfDB8MXxhbGx8&ixlib=rb-4.0.3&w=1920&q=80&fm=jpg&fit=max";
const ANA = { nome: "Ana", perfil: "https://unsplash.com/@ana" };

test("foto do Unsplash: só https://images.unsplash.com, canônico, e sempre com o crédito { nome, perfil }", () => {
  assert.ok(fotoDoUnsplash(U));
  for (const ruim of [U.replace("https:", "http:"), U.replace("images.unsplash.com", "images.unsplash.com.evil.com"), U.replace("images.unsplash.com", "images.unsplash.com:444"),
    U.replace("https://", "https://u@"), `${U}#x`, U.replace("?", "/../x?"), U.replace("?", "\"?"), "https://plus.unsplash.com/p?ixid=a", "https://images.pexels.com/p?w=1", "javascript:alert(1)", 1]) {
    assert.equal(fotoDoUnsplash(ruim), false, String(ruim));
    assert.throws(() => validarConteudo({ fotos: [{ slot: "assets/a.webp", arquivo: ruim, credito: ANA }] }), /arquivo fora do formato/, String(ruim));
  }
  assert.deepEqual(validarConteudo({ fotos: [{ slot: "assets/a.webp", arquivo: U, credito: ANA }] }).fotos, [{ slot: "assets/a.webp", arquivo: U, credito: ANA }]);
  for (const credito of [undefined, {}, { nome: "Ana" }, { ...ANA, perfil: "https://evil.com/@ana" }, { ...ANA, perfil: "https://unsplash.com/@ana?x=1" }, { ...ANA, nome: "<b>" }, { ...ANA, extra: 1 }]) {
    assert.throws(() => validarConteudo({ fotos: [{ slot: "assets/a.webp", arquivo: U, credito }] }), /credito/, JSON.stringify(credito));
  }
  assert.throws(() => validarConteudo({ fotos: [{ slot: "assets/a.webp", arquivo: "assets/foto-0123456789ab.jpg", credito: ANA }] }), /só vale para foto do Unsplash/);
});

test("aplicarConteudo com foto do Unsplash: src remoto escapado e a linha de crédito visível, com os utm do app, um link por fotógrafo", () => {
  const c = validarConteudo({ fotos: [
    { slot: "assets/hero-1600.webp", arquivo: U, credito: ANA },
    { slot: "assets/sala-800.webp", arquivo: U.replace("1517841905240", "99"), credito: ANA },
  ] });
  const out = aplicarConteudo(HTML, c);
  assert.ok(out.includes(`<img src="${U.replaceAll("&", "&amp;")}" alt="Cozinha">`));
  const utm = "utm_source=brain_prospeccao&amp;utm_medium=referral";
  const linha = `<p class="fotos-credito">Fotos: <a href="https://unsplash.com/@ana?${utm}" rel="noopener nofollow" target="_blank">Ana</a> no <a href="https://unsplash.com/?${utm}" rel="noopener nofollow" target="_blank">Unsplash</a></p></body>`;
  assert.ok(out.includes(linha));
  assert.ok(/<style>\.fotos-credito\{/.test(out));
  const dois = aplicarConteudo(HTML, validarConteudo({ fotos: [{ slot: "assets/hero-1600.webp", arquivo: U, credito: ANA }, { slot: "assets/sala-800.webp", arquivo: U, credito: { nome: "Leo & Cia", perfil: "https://unsplash.com/@leo" } }] }));
  assert.ok(dois.includes(`>Ana</a>, <a href="https://unsplash.com/@leo?${utm}" rel="noopener nofollow" target="_blank">Leo &amp; Cia</a> no <a`));
  assert.ok(!aplicarConteudo(HTML, validarConteudo({ fotos: [{ slot: "assets/hero-1600.webp", arquivo: "assets/foto-0123456789ab.jpg" }] })).includes("fotos-credito"));
});
