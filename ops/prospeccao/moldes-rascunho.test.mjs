import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aplicarConteudo } from "./conteudo.mjs";
import { arquivoDaFoto } from "./fotos.mjs";
import { commitarMolde, instalarMolde, montarRascunho, pastaDasFotos, rascunhoDe, resumoDoConteudo, vitrineCompleta } from "./moldes-rascunho.mjs";
import { lerMolde, montarHtmlSite, validarMolde } from "./print.mjs";
import { TOKENS_PADRAO } from "./vitrine.mjs";

const HTML = `<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body>
<header><span class="brand__name">Travessa</span></header>
<main id="conteudo">
<section class="hero" data-hero><h1>Móveis planejados</h1><p class="hero__lead">Em <span data-slot="cidade">Porto Alegre</span>.</p><div data-hero-media><img src="assets/hero-1600.webp" alt="Cozinha"></div></section>
<section class="perks" id="condicoes"><p>Projeto 3D grátis</p></section>
<section class="showroom" id="showroom"><p>Visite o showroom</p></section>
</main><footer>Travessa Móveis</footer></body></html>`;
const CSS = ":root{--accent:#2F4B3F;--serif:\"Young Serif\",Georgia,serif}";
const URL_U = "https://images.unsplash.com/photo-1517841905240?ixid=M3wxfDB8MXxhbGx8&ixlib=rb-4.0.3&w=1920&q=80&fm=jpg&fit=max";
const VITRINE = { ...TOKENS_PADRAO, dark: "#2A1F24", destaque: "#D9A5B3" };

function cenario(t) {
  const raiz = mkdtempSync(join(tmpdir(), "molde-raiz-"));
  const agente = mkdtempSync(join(tmpdir(), "molde-agente-"));
  t.after(() => { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); rmSync(agente, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  const base = join(raiz, "config", "prospeccao", "moldes", "moveis");
  mkdirSync(join(base, "assets"), { recursive: true });
  writeFileSync(join(base, "index.html"), HTML);
  writeFileSync(join(base, "styles.css"), CSS);
  writeFileSync(join(base, "assets", "hero-1600.webp"), "x");
  writeFileSync(join(base, "molde.json"), JSON.stringify({ nomes: ["Travessa Móveis", "Travessa"], cidadeMolde: "Porto Alegre" }));
  const fotos = pastaDasFotos(agente);
  mkdirSync(fotos, { recursive: true });
  // Unsplash: só a ficha, com o endereço da foto (hotlink); Pexels: a ficha e o .jpg baixado.
  writeFileSync(join(fotos, "unsplash-AbC123.json"), JSON.stringify({ fonte: "unsplash", id: "AbC123", url: URL_U, autor: "Ana", perfil: "https://unsplash.com/@ana", pagina: "https://unsplash.com/photos/AbC123", licenca: "Unsplash License", tamanho: { largura: 1920, altura: 1280 } }));
  writeFileSync(join(fotos, "pexels-42.jpg"), "jpg");
  writeFileSync(join(fotos, "pexels-42.json"), JSON.stringify({ fonte: "pexels", id: "42", autor: "Leo", pagina: "https://www.pexels.com/photo/42/", licenca: "Pexels License", tamanho: { largura: 1880, altura: 1253 } }));
  return { raiz, agente };
}
const ARGS = {
  nome: "estetica", base: "moveis", vitrine: VITRINE,
  textos: [{ de: "Móveis planejados", para: "Estética & cuidado" }], secoes: ["hero", "condicoes"], cores: { "--accent": "#8A4B5C" },
  familias: { "--serif": "'Fraunces', Georgia, serif" }, fontes: "https://fonts.googleapis.com/css2?family=Fraunces&display=block",
  fotos: [{ slot: "assets/hero-1600.webp", foto: "unsplash-AbC123", alt: "Rosto" }],
};

test("montarRascunho copia a base, grava a vitrine inteira e o conteúdo, referencia a foto do Unsplash sem arquivo e passa na conferência do molde", (t) => {
  const { raiz, agente } = cenario(t);
  const r = montarRascunho({ raiz, pastaAgente: agente, args: ARGS });
  assert.match(r.pasta, /^estetica\.[0-9a-f]{8}$/);
  assert.equal(r.resumo, "1 texto, 1 cor, 1 fonte, 1 foto, 1 seção oculta");
  assert.deepEqual(r.creditos, [{ fonte: "unsplash", autor: "Ana", licenca: "Unsplash License" }]);
  const pasta = rascunhoDe(agente, r.pasta);
  const molde = lerMolde(pasta);
  assert.deepEqual(molde.vitrine, VITRINE);
  assert.deepEqual(molde.nomes, ["Travessa Móveis", "Travessa"]);
  assert.ok(validarMolde(pasta, molde).ok);
  // A foto do Unsplash não é copiada: o molde.json guarda o endereço e o crédito.
  assert.ok(!existsSync(join(pasta, "assets", arquivoDaFoto("unsplash-AbC123"))));
  assert.deepEqual(molde.conteudo.fotos, [{ slot: "assets/hero-1600.webp", arquivo: URL_U, alt: "Rosto", credito: { nome: "Ana", perfil: "https://unsplash.com/@ana" } }]);
  assert.ok(!existsSync(join(pasta, "assets", "hero-1600.webp")), "a foto trocada da base não vai junto");
  const creditos = JSON.parse(readFileSync(join(pasta, "creditos.json"), "utf8"));
  assert.deepEqual(creditos[0], { url: URL_U, slot: "assets/hero-1600.webp", fonte: "unsplash", autor: "Ana", perfil: "https://unsplash.com/@ana", pagina: "https://unsplash.com/photos/AbC123", licenca: "Unsplash License" });
  // O site do rascunho: texto do ramo novo, sem o showroom, com o nome do lead e a foto nova.
  const site = montarHtmlSite(readFileSync(join(pasta, "index.html"), "utf8"), { nome: "Loja Exemplo", cidade: "Canoas" }, molde);
  assert.ok(site.includes("Estética &amp; cuidado"));
  assert.ok(!site.includes("showroom"));
  assert.ok(site.includes("Loja Exemplo") && !site.includes("Travessa"));
  assert.ok(site.includes(`src="${URL_U.replaceAll("&", "&amp;")}"`));
  // O crédito visível no rodapé, com os utm do app.
  assert.ok(site.includes(`<p class="fotos-credito">Fotos: <a href="https://unsplash.com/@ana?utm_source=brain_prospeccao&amp;utm_medium=referral" rel="noopener nofollow" target="_blank">Ana</a> no <a href="https://unsplash.com/?utm_source=brain_prospeccao&amp;utm_medium=referral" rel="noopener nofollow" target="_blank">Unsplash</a></p></body>`));
  assert.ok(site.includes(":root{--accent:#8A4B5C;--serif:'Fraunces', Georgia, serif}"));
  assert.equal(aplicarConteudo("x", null), "x");
});

test("montarRascunho com foto do Pexels copia o arquivo para assets/ e não põe crédito do Unsplash", (t) => {
  const { raiz, agente } = cenario(t);
  const r = montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, fotos: [{ slot: "assets/hero-1600.webp", foto: "pexels-42" }] } });
  const pasta = rascunhoDe(agente, r.pasta);
  const molde = lerMolde(pasta);
  assert.ok(existsSync(join(pasta, "assets", arquivoDaFoto("pexels-42"))));
  assert.deepEqual(molde.conteudo.fotos, [{ slot: "assets/hero-1600.webp", arquivo: `assets/${arquivoDaFoto("pexels-42")}` }]);
  assert.ok(validarMolde(pasta, molde).ok);
  assert.ok(!montarHtmlSite(readFileSync(join(pasta, "index.html"), "utf8"), { nome: "Loja Exemplo" }, molde).includes("fotos-credito"));
});

test("montarRascunho recusa nome com traversal, base que não existe, vitrine incompleta, foto não baixada e trecho que não existe, sem deixar pasta", (t) => {
  const { raiz, agente } = cenario(t);
  for (const nome of ["../x", "a/b", "Estetica", "", "x".repeat(41), "-x", "estetica\\..\\y"]) assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, nome } }), (e) => e.status === 400, nome);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, base: "../../x" } }), /base/);
  const { fontes, ...semFontes } = VITRINE;
  assert.ok(fontes);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, vitrine: semFontes } }), /Faltam tokens da vitrine: fontes/);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, vitrine: { ...VITRINE, dark: "red" } } }), /vitrine.dark/);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, fotos: [{ slot: "assets/hero-1600.webp", foto: "unsplash-Nao1" }] } }), /baixar_foto/);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, fotos: [{ slot: "assets/hero-1600.webp", foto: "../../../molde" }] } }), /baixar_foto/);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, textos: [{ de: "Não está no molde", para: "x" }] } }), /não encontrado/);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, cores: { "--accent": "#fff;}body{x" } } }), (e) => e.status === 400);
  const rascunhos = join(agente, "moldes-rascunho");
  assert.deepEqual(existsSync(rascunhos) ? readdirSync(rascunhos) : [], []);
  assert.throws(() => rascunhoDe(agente, "../moldes-rascunho"), (e) => e.status === 400);
  assert.throws(() => rascunhoDe(agente, "estetica.00000000"), (e) => e.status === 404);
});

test("nome que já existe só com atualizar: true; atualizar um que não existe é recusado", (t) => {
  const { raiz, agente } = cenario(t);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, nome: "moveis" } }), (e) => e.status === 409);
  assert.throws(() => montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, atualizar: true } }), /Não existe molde estetica/);
  assert.ok(montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, nome: "moveis", atualizar: true } }).atualizar);
});

test("instalarMolde põe o rascunho em config/prospeccao/moldes/<nome>/; nome que já existe sem atualizar dá 409; atualizar troca a pasta", (t) => {
  const { raiz, agente } = cenario(t);
  const r = montarRascunho({ raiz, pastaAgente: agente, args: ARGS });
  const feito = instalarMolde({ raiz, pastaAgente: agente, dados: { nome: "estetica", pasta: r.pasta } });
  assert.deepEqual(feito, { caminho: "config/prospeccao/moldes/estetica/", atualizou: false });
  const instalado = join(raiz, "config", "prospeccao", "moldes", "estetica");
  assert.ok(validarMolde(instalado, lerMolde(instalado)).ok);
  // O molde aprovado leva o endereço e o crédito, não o arquivo da foto do Unsplash.
  assert.equal(lerMolde(instalado).conteudo.fotos[0].arquivo, URL_U);
  assert.deepEqual(readdirSync(join(instalado, "assets")), []);
  assert.throws(() => instalarMolde({ raiz, pastaAgente: agente, dados: { nome: "estetica", pasta: r.pasta } }), (e) => e.status === 409);
  // pasta de outro nome, traversal: recusados
  assert.throws(() => instalarMolde({ raiz, pastaAgente: agente, dados: { nome: "outro", pasta: r.pasta } }), (e) => e.status === 400);
  assert.throws(() => instalarMolde({ raiz, pastaAgente: agente, dados: { nome: "../estetica", pasta: r.pasta } }), (e) => e.status === 400);
  const r2 = montarRascunho({ raiz, pastaAgente: agente, args: { ...ARGS, atualizar: true, textos: [] } });
  assert.deepEqual(instalarMolde({ raiz, pastaAgente: agente, dados: { nome: "estetica", pasta: r2.pasta, atualizar: true } }).atualizou, true);
  assert.equal(lerMolde(instalado).conteudo.textos.length, 0);
  assert.deepEqual(readdirSync(join(raiz, "config", "prospeccao", "moldes")).sort(), ["estetica", "moveis"], "sem pasta temporária sobrando");
});

test("commitarMolde: só a pasta do molde, mensagem em inglês; git ocupado tenta de novo e vira pendente; erro do git não lança", async () => {
  let pedido;
  assert.equal(await commitarMolde({ raiz: "/r", caminho: "config/prospeccao/moldes/estetica/", nome: "estetica", atualizou: false, sincronizar: async (o) => { pedido = o; return { status: "local" }; } }), "feito");
  assert.deepEqual(pedido, { raiz: "/r", mensagem: "Add preview mold estetica", apenas: ["config/prospeccao/moldes/estetica/"] });
  let n = 0;
  assert.equal(await commitarMolde({ raiz: "/r", caminho: "c/", nome: "x", atualizou: true, pausaMs: 0, sincronizar: (o) => { n++; assert.equal(o.mensagem, "Update preview mold x"); return { status: "ocupado" }; } }), "pendente");
  assert.equal(n, 5);
  assert.equal(await commitarMolde({ raiz: "/r", caminho: "c/", nome: "x", sincronizar: () => ({ status: "limpo" }) }), "sem-mudanca");
  assert.equal(await commitarMolde({ raiz: "/r", caminho: "c/", nome: "x", sincronizar: async () => { throw new Error("fatal: not a git repository"); } }), "sem-git");
  assert.equal(await commitarMolde({ raiz: "/r", caminho: "c/", nome: "x", sincronizar: () => { throw new Error("boom"); } }), "falhou");
});

test("vitrineCompleta pede todos os tokens; resumo sem mudança diz só a vitrine", () => {
  assert.deepEqual(vitrineCompleta(VITRINE), VITRINE);
  assert.throws(() => vitrineCompleta(null), /todos os tokens/);
  assert.throws(() => vitrineCompleta({ ...VITRINE, outro: 1 }), /desconhecido/);
  assert.equal(resumoDoConteudo(null), "só a vitrine");
});
