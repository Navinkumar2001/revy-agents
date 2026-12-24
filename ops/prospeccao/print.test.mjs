import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerMolde, montarHtmlSite, moldeDe, validarMolde, gerarPrint } from "./print.mjs";
import { TOKENS_PADRAO } from "./vitrine.mjs";

const MOLDE = { nomes: ["Frontão Mármores e Granitos", "Frontão"], cidadeMolde: "Porto Alegre" };
const HERO = `<html><head></head><body><span class="brand__name">Frontão</span><p class="hero__lead">x</p><div data-hero-media><img src="a.webp"></div><div class="hero__actions"></div><p>Frontão Mármores e Granitos</p></body></html>`;

function raizTemporaria(t) {
  const raiz = mkdtempSync(join(tmpdir(), "print-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return raiz;
}
function moldeEm(raiz, nome, html = HERO) {
  const pasta = join(raiz, "config", "prospeccao", "moldes", nome);
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "index.html"), html);
  writeFileSync(join(pasta, "molde.json"), JSON.stringify(MOLDE));
  return pasta;
}

test("troca nome e foto; a nota fica na vitrine, não no site", () => {
  const out = montarHtmlSite(HERO, { nome: "Pedra & Cia", nota: 4.8, avaliacoes: 47, foto: "https://x/f.jpg" }, MOLDE);
  assert.ok(!out.includes("Frontão"));
  assert.ok(out.includes("Pedra &amp; Cia"));
  assert.ok(out.includes('src="https://x/f.jpg"'));
  assert.ok(!out.includes("avaliações"));
  assert.ok(!out.includes("print-nota"));
});

test("nome com tag e aspas não injeta HTML", () => {
  const out = montarHtmlSite(HERO, { nome: '<b>"A"</b>', nota: 4.1, avaliacoes: 9, foto: null }, MOLDE);
  assert.ok(!out.includes('<b>"A"</b>'));
  assert.ok(out.includes("&lt;b&gt;&quot;A&quot;&lt;/b&gt;"));
});

test("foto com aspas não escapa do atributo", () => {
  const out = montarHtmlSite(HERO, { nome: "X", nota: 4.6, avaliacoes: 20, foto: 'https://x/"onerror="y' }, MOLDE);
  assert.ok(!out.includes('onerror="y'));
});

test("sem foto, a hero do molde fica", () => {
  const out = montarHtmlSite(HERO, { nome: "X", nota: 4.6, avaliacoes: 20, foto: null }, MOLDE);
  assert.match(out, /data-hero-media[\s\S]*?<img src="a\.webp"/);
});

test("nome longo deixa o nome da marca menor no site", () => {
  const html = "<html><head></head><body><div class=\"hero__actions\"></div></body></html>";
  const molde = { nomes: [], cidadeMolde: "Porto Alegre" };
  const longo = montarHtmlSite(html, { nome: "Marmoraria Com Nome Bem Comprido", nota: 4.8, avaliacoes: 9 }, molde);
  assert.match(longo, /\.brand__name\{font-size:17px\}/);
  assert.doesNotMatch(montarHtmlSite(html, { nome: "Pedra Nobre", nota: 4.8, avaliacoes: 9 }, molde), /brand__name/);
});

test("a cidade da loja troca a cidade do molde só no lead da hero", () => {
  const html = '<html><head></head><body><p class="hero__lead">Pedra em <span data-slot="cidade">Porto Alegre</span>. Foto.</p><p>Porto Alegre</p><div class="hero__actions"></div></body></html>';
  const molde = { nomes: [], cidadeMolde: "Porto Alegre" };
  const out = montarHtmlSite(html, { nome: "X", nota: 4.8, avaliacoes: 9, cidade: "Canoas" }, molde);
  assert.match(out, /em <span data-slot="cidade">Canoas<\/span>\. Foto/);
  assert.match(out, /<p>Porto Alegre<\/p>/);
  assert.match(montarHtmlSite(html, { nome: "X", nota: 4.8, avaliacoes: 9, cidade: "" }, molde), /Porto Alegre<\/span>\. Foto/);
});

test("a cidade do molde vem do molde.json, não de um texto fixo", () => {
  const html = '<p class="hero__lead">em Caxias do Sul. Uma</p><div class="hero__actions"></div>';
  const out = montarHtmlSite(html, { nome: "X", nota: 4.8, avaliacoes: 9, cidade: "Gravataí" }, { nomes: [], cidadeMolde: "Caxias do Sul" });
  assert.match(out, /em Gravataí\. Uma/);
  const semTroca = montarHtmlSite(html, { nome: "X", nota: 4.8, avaliacoes: 9, cidade: "Gravataí" }, { nomes: [], cidadeMolde: "Porto Alegre" });
  assert.match(semTroca, /Caxias do Sul/);
});

test("moldeDe devolve a pasta e recusa nome fora do padrão, .. e symlink", (t) => {
  const raiz = raizTemporaria(t);
  const pasta = moldeEm(raiz, "moveis");
  assert.equal(moldeDe(raiz, "moveis"), realpathSync(pasta));
  for (const ruim of ["../moveis", "..", "a/b", "Moveis", "", "x".repeat(41), "a.b", "moveis\0"]) {
    assert.throws(() => moldeDe(raiz, ruim), /molde/i, JSON.stringify(ruim));
  }
  assert.throws(() => moldeDe(raiz, "nao-existe"), /molde/i);
  const fora = mkdtempSync(join(tmpdir(), "fora-"));
  t.after(() => rmSync(fora, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  writeFileSync(join(fora, "index.html"), HERO);
  try {
    symlinkSync(fora, join(raiz, "config", "prospeccao", "moldes", "ligado"), "junction");
  } catch { return; }
  assert.throws(() => moldeDe(raiz, "ligado"), /molde/i);
});

test("validarMolde confere o contrato e avisa de referência externa", (t) => {
  const raiz = raizTemporaria(t);
  const pasta = moldeEm(raiz, "moveis");
  assert.deepEqual(validarMolde(pasta, MOLDE), { ok: true, avisos: [] });

  const sem = moldeEm(raiz, "sem-hero", "<html><body>Frontão Mármores e Granitos Frontão</body></html>");
  const r = validarMolde(sem, MOLDE);
  assert.equal(r.ok, false);
  assert.ok(r.avisos.some((a) => /hero__lead/.test(a)));

  const semNome = moldeEm(raiz, "sem-nome", HERO.replace(/Frontão/g, "Outra"));
  assert.equal(validarMolde(semNome, MOLDE).ok, false);

  const ext = moldeEm(raiz, "externo", HERO.replace("</body>", '<img src="https://evil.example/p.png"></body>'));
  const re = validarMolde(ext, MOLDE);
  assert.equal(re.ok, true);
  assert.ok(re.avisos.some((a) => /evil\.example/.test(a)));

  const vazia = join(raiz, "vazia");
  mkdirSync(vazia);
  assert.equal(validarMolde(vazia, MOLDE).ok, false);
});

test("lerMolde traz os tokens da vitrine, com os padrões sem o bloco, e recusa token fora do formato", (t) => {
  const raiz = raizTemporaria(t);
  const pasta = moldeEm(raiz, "moveis");
  assert.deepEqual(lerMolde(pasta).vitrine, { ...TOKENS_PADRAO });
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, vitrine: { dark: "#1F2420", caixa: "uppercase" } }));
  const m = lerMolde(pasta);
  assert.equal(m.vitrine.dark, "#1F2420");
  assert.equal(m.vitrine.caixa, "uppercase");
  assert.equal(m.vitrine.paper, TOKENS_PADRAO.paper);
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, vitrine: { dark: "red}" } }));
  assert.throws(() => lerMolde(pasta), /vitrine\.dark/);
});

test("gerarPrint recusa molde com token da vitrine fora do formato sem chamar o filho", async (t) => {
  const raiz = raizTemporaria(t);
  const pasta = moldeEm(raiz, "moveis");
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, vitrine: { fontes: "https://evil.example/x" } }));
  let chamou = false;
  const r = await gerarPrint({ pastaMolde: pasta, dados: { nome: "X", nota: 4.8, avaliacoes: 1 }, saida: join(raiz, "a.png"), executar: async () => { chamou = true; return { codigo: 0, saida: "{\"ok\":true}" }; } });
  assert.deepEqual(r, { ok: false, motivo: "molde" });
  assert.equal(chamou, false);
});

test("validarMolde recusa symlink dentro, passar de 200 arquivos e de 3 MB", (t) => {
  const raiz = raizTemporaria(t);
  const muitos = moldeEm(raiz, "muitos");
  for (let i = 0; i < 200; i++) writeFileSync(join(muitos, `f${i}.txt`), "x");
  assert.equal(validarMolde(muitos, MOLDE).ok, false);

  const grande = moldeEm(raiz, "grande");
  writeFileSync(join(grande, "g.bin"), Buffer.alloc(3 * 1024 * 1024 + 1));
  assert.equal(validarMolde(grande, MOLDE).ok, false);

  const ligado = moldeEm(raiz, "ligado");
  const alvo = join(raiz, "alvo.txt");
  writeFileSync(alvo, "x");
  try { symlinkSync(alvo, join(ligado, "l.txt")); } catch { return; }
  assert.equal(validarMolde(ligado, MOLDE).ok, false);
});

test("gerarPrint monta o comando do filho sem texto de lead na linha de comando e devolve o motivo", async (t) => {
  const raiz = raizTemporaria(t);
  const pasta = moldeEm(raiz, "moveis");
  const chamadas = [];
  let gravado = null;
  const executar = async (c) => {
    chamadas.push(c);
    gravado = JSON.parse(readFileSync(c.args[c.args.indexOf("--dados") + 1], "utf8"));
    return { codigo: 0, saida: JSON.stringify({ ok: true }) };
  };
  const r = await gerarPrint({ pastaMolde: pasta, dados: { nome: "Loja Secreta", nota: 4.8, avaliacoes: 10, cidade: "", foto: null, assinatura: "Ana Exemplo" }, saida: join(raiz, "a.png"), executar });
  assert.equal(gravado.assinatura, "Ana Exemplo");
  assert.equal(gravado.nome, "Loja Secreta");
  assert.deepEqual(r, { ok: true });
  assert.equal(chamadas.length, 1);
  assert.ok(!JSON.stringify(chamadas[0]).includes("Loja Secreta"));
  assert.ok(chamadas[0].args.includes("--molde") && chamadas[0].args.includes("--saida") && chamadas[0].args.includes("--dados"));

  const foto = await gerarPrint({ pastaMolde: pasta, dados: { nome: "X", nota: 4.8, avaliacoes: 10 }, saida: join(raiz, "b.png"), executar: async () => ({ codigo: 0, saida: JSON.stringify({ ok: false, motivo: "foto" }) }) });
  assert.deepEqual(foto, { ok: false, motivo: "foto" });
  const quebrou = await gerarPrint({ pastaMolde: pasta, dados: { nome: "X", nota: 4.8, avaliacoes: 10 }, saida: join(raiz, "c.png"), executar: async () => ({ codigo: 1, saida: "lixo com Loja Secreta" }) });
  assert.equal(quebrou.ok, false);
  assert.ok(!JSON.stringify(quebrou).includes("Loja Secreta"));
  const invalido = await gerarPrint({ pastaMolde: join(raiz, "nada"), dados: { nome: "X", nota: 4.8, avaliacoes: 10 }, saida: join(raiz, "d.png"), executar });
  assert.equal(invalido.ok, false);
  assert.equal(chamadas.length, 1);
});

test("conteudo no molde.json: lerMolde valida, montarHtmlSite aplica antes do nome do lead e validarMolde recusa o que não casa com o HTML", (t) => {
  const raiz = raizTemporaria(t);
  const pasta = moldeEm(raiz, "com-conteudo");
  const conteudo = { textos: [{ de: "Frontão Mármores e Granitos", para: "Frontão Mármores e Granitos, estética" }] };
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, conteudo }));
  const molde = lerMolde(pasta);
  assert.deepEqual(molde.conteudo, conteudo);
  assert.ok(validarMolde(pasta, molde).ok);
  const out = montarHtmlSite(HERO, { nome: "Pele & Cia" }, molde);
  assert.ok(out.includes("<p>Pele &amp; Cia, estética</p>"));
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, conteudo: { textos: [{ de: "não tem", para: "x" }], fotos: [{ slot: "assets/a.webp", arquivo: "assets/foto-0123456789ab.jpg" }] } }));
  const ruim = validarMolde(pasta, lerMolde(pasta));
  assert.equal(ruim.ok, false);
  assert.match(ruim.avisos.join("\n"), /texto não encontrado[\s\S]*slot assets\/a\.webp[\s\S]*foto ausente/);
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, conteudo: { html: "<script>" } }));
  assert.throws(() => lerMolde(pasta), /molde: conteúdo: campo html desconhecido/);
});

test("validarMolde aceita a foto do Unsplash por endereço (sem arquivo) na hero; montarHtmlSite põe o hotlink e o crédito", (t) => {
  const raiz = raizTemporaria(t);
  const html = HERO.replace('src="a.webp"', 'src="assets/hero.webp"');
  const pasta = moldeEm(raiz, "remota", html);
  const url = "https://images.unsplash.com/photo-1517841905240?ixid=M3w&w=1920&q=80&fm=jpg&fit=max";
  const fotos = [{ slot: "assets/hero.webp", arquivo: url, credito: { nome: "Ana", perfil: "https://unsplash.com/@ana" } }];
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, conteudo: { fotos } }));
  const molde = lerMolde(pasta);
  assert.deepEqual(validarMolde(pasta, molde), { ok: true, avisos: [] });
  const out = montarHtmlSite(html, { nome: "Pele" }, molde);
  assert.match(out, /data-hero-media><img src="https:\/\/images\.unsplash\.com\/photo-1517841905240\?ixid=M3w&amp;w=1920/);
  assert.match(out, /Fotos: <a href="https:\/\/unsplash\.com\/@ana\?utm_source=brain_prospeccao&amp;utm_medium=referral"[^>]*>Ana<\/a> no <a href="https:\/\/unsplash\.com\/\?utm_source=brain_prospeccao/);
  // Outro host no lugar da foto: o molde nem é lido.
  writeFileSync(join(pasta, "molde.json"), JSON.stringify({ ...MOLDE, conteudo: { fotos: [{ ...fotos[0], arquivo: url.replace("images.unsplash.com", "evil.com") }] } }));
  assert.throws(() => lerMolde(pasta), /arquivo fora do formato/);
});
