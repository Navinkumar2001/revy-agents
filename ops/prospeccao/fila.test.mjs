// Port de test/criterios.test.mjs do sistema antigo, com nichos e listas de teste no lugar das constantes, mais a
// leitura segura dos sites (buscarHtml, ehEnderecoPublico). Tudo aqui é dado falso.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { brotliCompressSync, constants as zlibConst, gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { PROSPECCAO_PADRAO } from "./config.mjs";
import {
  auditarHtml, avaliarLoja, buscarHtml, classificarSite, completarFila, ehEnderecoPublico, fotoGrande, lerCsvGosom, ordenarFila,
  textoDoHtml,
} from "./fila.mjs";
import { validarNicho } from "./nichos.mjs";

const zlib = createRequire(import.meta.url)("node:zlib");
const fixture = fileURLToPath(new URL("./teste/gosom-amostra.csv", import.meta.url));

// Os três nichos de WhatsApp do antigo, como dado (cada regex vira uma lista de um item).
const nicho = (slug, entra, corta) => ({ slug, nome: slug, canal: "whatsapp", buscas: [slug], cidades: [], entra: [entra], corta: [corta], link: null });
const NICHOS = {
  moveis: nicho("moveis", "planejad|sob medida|marcen|cozinha|closet|dormit[óo]rio",
    "materia(l|is)|ferragen|m[óo]veis usados|colch[õo]e?s?|montag|montador|restaur"),
  marmoraria: nicho("marmoraria", "m[áa]rmor|granito|fornecedor de pedra|loja de pedras|bancada",
    "materia(l|is)|l[áa]pide|funer[áa]ria|cemit[ée]rio|\\bj[óo]ia"),
  vidracaria: nicho("vidracaria", "vidra[çc]|vidraceiro|vidros?\\b|box para banheiro|espelho|esquadria|janela",
    "autom[óo]|\\bauto\\b|automotiv|insufla|insulfilm|suspens|moldura|presente|bazar|floricult|fot[óo]graf|materia(l|is)"),
};
const LISTAS = {
  franquias: ["italínea", "italinea", "finger", "todeschini", "favorita", "sca "],
  regiao: ["Porto Alegre", "Canoas", "São Leopoldo"],
  cidades: [], ignorar: [], persona: null,
};
const ctx = { nicho: NICHOS.moveis, listas: LISTAS, limites: PROSPECCAO_PADRAO.fila, jaVistos: new Set() };
const vazio = () => ctx;
const base = {
  id: "1", nome: "Móveis Exemplo", categoria: "Loja de móveis planejados", site: null,
  telefone: "+5551999990001", avaliacoes: 40, nota: 4.8, cidade: "Porto Alegre", endereco: "",
};
const loja = base;

test("lê a fixture do gosom", () => {
  const lojas = lerCsvGosom(readFileSync(fixture, "utf8"));
  assert.equal(lojas.length, 10);
  assert.ok(lojas.every((l) => l.id && l.nome));
  assert.equal(lojas[0].cidade, "Porto Alegre");
  assert.equal(typeof lojas[0].avaliacoes, "number");
  assert.ok(lojas.some((l) => l.site === null));
});

test("parser aceita aspas, vírgula e quebra de linha em campo", () => {
  const csv = 'title,category,place_id,review_count\n"A, ""B""\nC",Cat,p1,7\r\n';
  const [l] = lerCsvGosom(csv);
  assert.equal(l.nome, 'A, "B"\nC');
  assert.equal(l.avaliacoes, 7);
});

test("cada nicho tem as próprias categorias", () => {
  const b = { id: "1", telefone: "+5551999990002", avaliacoes: 30, nota: 4.8, cidade: "Porto Alegre", site: null };
  const av = (categoria, nome, n) => avaliarLoja({ ...b, categoria, nome }, { ...ctx, nicho: NICHOS[n] }).entra;
  assert.equal(av("Marmoraria", "Pedra Sul", "marmoraria"), true);
  assert.equal(av("Loja de bancadas", "Pedra Sul", "marmoraria"), true);
  assert.equal(av("Loja de móveis", "Casa X", "marmoraria"), false);
  assert.equal(av("Marmoraria", "Pedra Sul", "moveis"), false);
  assert.equal(av("Vidraçaria", "Vidros Sul", "vidracaria"), true);
  assert.equal(av("Vidraceiro", "João", "vidracaria"), true);
  assert.equal(av("Fornecedor de esquadrias de alumínio", "Alu", "vidracaria"), true);
  assert.equal(av("Loja de vidros automotivos", "Sul", "vidracaria"), false);
  assert.equal(av("Vidraçaria", "Auto Vidros Sul", "vidracaria"), false);
  assert.equal(av("Floricultura", "Flor Sul", "vidracaria"), false);
});

// Passa no salvar (nenhum grupo repetido) e ainda assim leva anos num nome comprido: várias repetições seguidas.
const PESADA = `${"\\w*".repeat(10)}!`;
test("expressão pesada demais para no limite de tempo, com uma frase que diz o nicho", () => {
  const n = nicho("pesado", PESADA, "nunca");
  n.nome = "Pet shop";
  validarNicho(n);
  const inicio = performance.now();
  assert.throws(() => avaliarLoja({ ...base, nome: "a".repeat(200) }, { ...ctx, nicho: n }), (e) => e.paraODono === true && /nicho "Pet shop"/.test(e.message) && /Configurar/.test(e.message));
  assert.ok(performance.now() - inicio < 1500, "o limite interrompe a expressão de verdade");
  assert.equal(avaliarLoja(base, vazio()).entra, true, "e a próxima conferência funciona");
});

test("o nome é conferido até 200 caracteres", () => {
  const n = nicho("fim", "planejad", "lápide");
  assert.equal(avaliarLoja({ ...base, nome: `${"x".repeat(194)}lápide` }, { ...ctx, nicho: n }).motivo, "categoria fora do alvo");
  assert.equal(avaliarLoja({ ...base, nome: `${"x".repeat(200)}lápide` }, { ...ctx, nicho: n }).entra, true);
});

test("critérios na ordem, com motivo", () => {
  assert.equal(avaliarLoja(base, vazio()).entra, true);
  assert.match(avaliarLoja({ ...base, nome: "Italínea Centro" }, vazio()).motivo, /franquia/);
  assert.match(avaliarLoja({ ...base, avaliacoes: 4 }, vazio()).motivo, /avalia/);
  assert.match(avaliarLoja({ ...base, telefone: "+555139990001" }, vazio()).motivo, /celular/);
  assert.match(avaliarLoja({ ...base, telefone: null }, vazio()).motivo, /celular/);
  assert.match(avaliarLoja(base, { ...ctx, jaVistos: new Set(["1"]) }).motivo, /abordada/);
  assert.match(avaliarLoja({ ...base, categoria: "Loja de materiais para móveis" }, vazio()).motivo, /categoria/);
  assert.match(avaliarLoja({ ...base, categoria: "Restaurante", nome: "Pizzaria" }, vazio()).motivo, /categoria/);
  assert.equal(avaliarLoja({ ...base, categoria: "Marceneiro", nome: "Marcenaria X" }, vazio()).entra, true);
});

test("motivos com o texto antigo", () => {
  const motivo = (l, c = ctx) => avaliarLoja(l, c).motivo;
  assert.equal(motivo(base), "passou nos critérios");
  assert.equal(motivo({ ...base, categoria: "Restaurante", nome: "Pizzaria" }), "categoria fora do alvo");
  assert.equal(motivo({ ...base, nome: "Finger Móveis" }), "franquia");
  assert.equal(motivo({ ...base, cidade: "Caxias do Sul" }), "fora da região liberada");
  assert.equal(motivo({ ...base, avaliacoes: 14 }), "poucas avaliações");
  assert.equal(motivo({ ...base, nota: 3.9 }), "nota baixa");
  assert.equal(motivo({ ...base, telefone: null }), "telefone não é celular");
  assert.equal(motivo(base, { ...ctx, jaVistos: new Set(["1"]) }), "já abordada");
});

test("franquias", () => {
  assert.match(avaliarLoja({ ...base, nome: "Todeschini Moinhos" }, vazio()).motivo, /franquia/);
});

test("site", () => {
  assert.equal(classificarSite(null), "sem-site");
  assert.equal(classificarSite(""), "sem-site");
  assert.equal(classificarSite("https://instagram.com/loja"), "rede-social");
  assert.equal(classificarSite("https://wa.me/5551"), "rede-social");
  assert.equal(classificarSite("https://loja.com.br"), "checar");
  assert.deepEqual(auditarHtml(200, '<meta name="viewport"><a href="https://wa.me/55">'), { fraco: false, sinais: [] });
  assert.deepEqual(auditarHtml(404, "").sinais, ["fora-do-ar"]);
  assert.deepEqual(auditarHtml(500, '<meta name="viewport"> wa.me').sinais, ["fora-do-ar"]);
  assert.deepEqual(auditarHtml(0, "").sinais, ["inacessivel"]);
  assert.equal(auditarHtml(0, "").fraco, true);
  assert.ok(auditarHtml(200, "<html></html>").sinais.includes("sem-whatsapp"));
  assert.ok(auditarHtml(200, "<html></html>").sinais.includes("sem-viewport"));
  assert.equal(auditarHtml(200, "<html></html>").fraco, true);
});

test("fila: sem site antes, mais avaliações primeiro", () => {
  const mk = (id, grupo, avaliacoes) => ({ loja: { ...base, id, avaliacoes }, grupo });
  const ordem = ordenarFila([mk("a", "site-fraco", 90), mk("b", "sem-site", 20), mk("c", "sem-site", 50)]);
  assert.deepEqual(ordem.map((i) => i.loja.id), ["c", "b", "a"]);
});

test("já abordada também vale por nome normalizado", () => {
  const r = avaliarLoja({ ...base, nome: "  Loja  Exemplo Velha " }, { ...ctx, jaVistos: new Set(["loja exemplo velha"]) });
  assert.match(r.motivo, /abordada/);
});

test("região: só cidades aceitas", () => {
  assert.equal(avaliarLoja({ ...base, cidade: "Sao Leopoldo" }, vazio()).entra, true);
  assert.match(avaliarLoja({ ...base, cidade: "Caxias do Sul" }, vazio()).motivo, /região/);
  assert.match(avaliarLoja({ ...base, cidade: "" }, vazio()).motivo, /região/);
  assert.equal(avaliarLoja({ ...base, cidade: "porto alegre" }, vazio()).entra, true);
});

test("categoria: precisa de sinal de planejado/marcenaria e corta montagem/restauração", () => {
  const av = (nome, categoria) => avaliarLoja({ ...base, nome, categoria }, vazio());
  assert.match(av("TL Moveis Montagem e Desmontagem", "Loja de móveis planejados").motivo, /categoria/);
  assert.match(av("LN Montador de Móveis", "Marceneiro").motivo, /categoria/);
  assert.match(av("Rocco Restauração e Móveis Rústicos", "Marceneiro").motivo, /categoria/);
  assert.match(av("Casa Moderna", "Loja de móveis").motivo, /categoria/);
  assert.equal(av("Marcenaria X", "Loja de móveis").entra, true);
  assert.equal(av("Cozinhas Y", "Loja de móveis").entra, true);
});

test("franquias casam palavra inteira", () => {
  const av = (nome) => avaliarLoja({ ...base, nome }, vazio());
  assert.match(av("Finger Móveis").motivo, /franquia/);
  assert.match(av("Sca Planejados").motivo, /franquia/);
  assert.equal(av("Fingerprint Marcenaria").entra, true);
  assert.equal(av("Escada Marcenaria").entra, true);
  assert.equal(av("Favoritas Planejados").entra, true);
});

test("franquia com caractere de regex casa como texto", () => {
  const listas = { ...LISTAS, franquias: ["a+b (sul)"] };
  assert.equal(avaliarLoja({ ...base, nome: "A+B (Sul) Planejados" }, { ...ctx, listas }).motivo, "franquia");
  assert.equal(avaliarLoja({ ...base, nome: "Aab Sul Planejados" }, { ...ctx, listas }).entra, true);
});

test("lerCsvGosom lê nota e foto", () => {
  const [l] = lerCsvGosom(readFileSync(fixture, "utf8"));
  assert.equal(typeof l.nota, "number");
  assert.ok(l.foto === null || l.foto.startsWith("https://"));
});
test("nota abaixo de 4 sai da fila", () => {
  assert.deepEqual(avaliarLoja({ ...base, nota: 3.9 }, vazio()), { entra: false, motivo: "nota baixa" });
  assert.equal(avaliarLoja({ ...base, nota: 4 }, vazio()).entra, true);
  assert.deepEqual(avaliarLoja({ ...base, nota: 0 }, vazio()), { entra: false, motivo: "nota baixa" });
});
test("fotoGrande troca o tamanho da miniatura do Google", () => {
  assert.equal(fotoGrande("https://lh3.googleusercontent.com/x/AB=w408-h521-k-no"), "https://lh3.googleusercontent.com/x/AB=w1200-h900-k-no");
  assert.equal(fotoGrande(""), null);
  assert.equal(fotoGrande("https://outra.com/a.jpg"), "https://outra.com/a.jpg");
});

test("completarFila preenche quem está na fila e corta nota baixa", () => {
  const leads = [
    { id: 1, placeId: "a", etapa: "fila" }, { id: 2, placeId: "b", etapa: "fila" }, { id: 3, placeId: "c", etapa: "abordada" },
  ];
  const r = completarFila(leads, [
    { ...base, id: "a", nota: 4.7, avaliacoes: 30, foto: "https://x/a.jpg" },
    { ...base, id: "b", nota: 3.2 }, { ...base, id: "c", nota: 2 },
  ]);
  assert.deepEqual(r.mudados.map((l) => l.id), [1, 2]);
  assert.deepEqual(r.cortados, [2]);
  assert.equal(leads[0].nota, 4.7);
  assert.equal(leads[0].avaliacoes, 30);
  assert.equal(leads[0].foto, "https://x/a.jpg");
  assert.equal(leads[1].etapa, "perdido");
  assert.equal(leads[1].motivoPerda, "nota baixa");
  assert.equal(leads[1].foto, null);
  assert.equal(leads[2].nota, undefined);
});

// --- novos ---

test("telefone já visto sai como 'telefone repetido', depois de 'já abordada'", () => {
  assert.equal(avaliarLoja(loja, { ...ctx, jaVistos: new Set(["tel:5199990001"]) }).motivo, "telefone repetido");
  assert.equal(avaliarLoja(loja, { ...ctx, jaVistos: new Set(["1", "tel:5199990001"]) }).motivo, "já abordada");
});

test("listas.ignorar corta por trecho do nome como 'já abordada', antes de qualquer critério", () => {
  const listas = { ...LISTAS, ignorar: ["Exemplo  Isca", "loja modelo"] };
  const av = (l) => avaliarLoja(l, { ...ctx, listas });
  assert.equal(av({ ...base, nome: "Marcenaria Exemplo Isca Planejados" }).motivo, "já abordada");
  assert.equal(av({ ...base, nome: "LOJA MODELO", categoria: "Restaurante", cidade: "Caxias do Sul" }).motivo, "já abordada");
  assert.equal(av(base).entra, true);
});

test("limites: o nicho vale sobre os do agente", () => {
  const limites = { notaMin: 4, avaliacoesMin: 15, exigeCelular: true };
  const n = { ...NICHOS.moveis, notaMin: 4.5, avaliacoesMin: 5, exigeCelular: false };
  const c = { ...ctx, nicho: n, limites };
  assert.equal(avaliarLoja({ ...base, nota: 4.4 }, c).motivo, "nota baixa");
  assert.equal(avaliarLoja({ ...base, avaliacoes: 6 }, c).entra, true);
  assert.equal(avaliarLoja({ ...base, telefone: "+555139990001" }, c).entra, true);
  assert.equal(avaliarLoja({ ...base, avaliacoes: 20 }, { ...ctx, limites: { ...limites, avaliacoesMin: 30 } }).motivo, "poucas avaliações");
});

test("região vazia não filtra; preenchida filtra como o antigo", () => {
  const semRegiao = { ...ctx, listas: { ...LISTAS, regiao: [] } };
  for (const cidade of ["Caxias do Sul", "", "Porto Alegre"]) assert.equal(avaliarLoja({ ...base, cidade }, semRegiao).entra, true, cidade);
  assert.equal(avaliarLoja({ ...base, cidade: "Caxias do Sul" }, { ...ctx, listas: { ...LISTAS, regiao: undefined } }).entra, true);
  assert.equal(avaliarLoja({ ...base, cidade: "Caxias do Sul" }, ctx).motivo, "fora da região liberada");
  assert.equal(avaliarLoja({ ...base, cidade: "" }, ctx).motivo, "fora da região liberada");
  assert.equal(avaliarLoja({ ...base, cidade: "Sao Leopoldo" }, ctx).entra, true);
});

test("limites: nicho, depois o bloco do agente, depois o padrão (4 / 15)", () => {
  assert.equal(avaliarLoja({ ...base, nota: 3.9 }, { ...ctx, limites: undefined }).motivo, "nota baixa");
  assert.equal(avaliarLoja({ ...base, avaliacoes: 14 }, { ...ctx, limites: undefined }).motivo, "poucas avaliações");
  assert.equal(avaliarLoja({ ...base, avaliacoes: 14 }, { ...ctx, limites: {} }).motivo, "poucas avaliações");
  assert.equal(avaliarLoja({ ...base, nota: 4.2 }, { ...ctx, limites: { notaMin: 4.5 } }).motivo, "nota baixa");
  assert.equal(avaliarLoja({ ...base, nota: 4.2 }, { ...ctx, nicho: { ...NICHOS.moveis, notaMin: 4 }, limites: { notaMin: 4.5 } }).entra, true);
});

test("completarFila corta pela nota mínima do nicho, do agente ou do padrão", () => {
  const leads = () => [{ id: 1, placeId: "a", etapa: "fila" }, { id: 2, placeId: "b", etapa: "fila" }];
  const lojas = [{ ...base, id: "a", nota: 4.3 }, { ...base, id: "b", nota: 3.9 }];
  assert.deepEqual(completarFila(leads(), lojas).cortados, [2]);
  assert.deepEqual(completarFila(leads(), lojas, { limites: { notaMin: 4.5 } }).cortados, [1, 2]);
  assert.deepEqual(completarFila(leads(), lojas, { nicho: { ...NICHOS.moveis, notaMin: 3.5 }, limites: { notaMin: 4.5 } }).cortados, []);
});

test("textoDoHtml tira marcação, script e estilo e devolve só texto", () => {
  const html = '<html><head><style>p{color:red}</style><script>alert("x")</script></head>'
    + '<body><h1>Loja&nbsp;Exemplo &amp; Cia</h1><!-- nota --><p onclick="x()">Rua   Exemplo,\n 1</p><noscript>sem js</noscript></body></html>';
  assert.equal(textoDoHtml(html), "Loja Exemplo & Cia Rua Exemplo, 1");
  assert.equal(textoDoHtml("<p>abcdef</p>", 3), "abc");
  assert.equal(textoDoHtml("&lt;script&gt;"), "<script>");
});

test("ehEnderecoPublico", () => {
  for (const ip of ["10.0.0.1", "172.20.1.1", "192.168.0.1", "127.0.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
    assert.equal(ehEnderecoPublico(ip), false, ip);
  }
  assert.equal(ehEnderecoPublico("8.8.8.8"), true);
});

test("ehEnderecoPublico recusa as outras faixas e o que não é IP", () => {
  for (const ip of ["0.1.2.3", "100.64.0.1", "100.127.255.255", "224.0.0.1", "240.0.0.1", "255.255.255.255", "::", "fe80::1",
    "fc00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "exemplo.com", "", "999.1.1.1"]) {
    assert.equal(ehEnderecoPublico(ip), false, ip);
  }
  for (const ip of ["100.128.0.1", "172.32.0.1", "1.1.1.1", "2606:4700::1111", "::ffff:8.8.8.8"]) assert.equal(ehEnderecoPublico(ip), true, ip);
});

// Servidor local que conta os acessos. `responder(req, res, n)` decide a resposta; o padrão é uma página curta.
async function servidorQueConta(t, responder = (_req, res) => res.end("<html>ok</html>")) {
  let n = 0;
  const s = createServer((req, res) => { n++; responder(req, res, n); });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }));
  return { porta: s.address().port, acessos: () => n };
}

// Resolve qualquer nome para 127.0.0.1, como se fosse público: só os testes usam.
function falsoPublico(_host, opcoes, cb) {
  if (opcoes?.all) cb(null, [{ address: "127.0.0.1", family: 4 }]);
  else cb(null, "127.0.0.1", 4);
}

test("site em loopback ou rede privada nunca é contatado", async (t) => {
  const s = await servidorQueConta(t);
  assert.equal((await buscarHtml(`http://127.0.0.1:${s.porta}/`)).status, 0);
  assert.equal((await buscarHtml(`http://[::ffff:127.0.0.1]:${s.porta}/`)).status, 0);
  assert.equal((await buscarHtml(`http://localhost:${s.porta}/`)).status, 0);
  assert.equal(s.acessos(), 0);
});

test("redirect de um host público para 127.0.0.1 é recusado no salto", async (t) => {
  const outro = await servidorQueConta(t);
  const publico = await servidorQueConta(t, (_req, res) => { res.writeHead(302, { location: `http://127.0.0.1:${outro.porta}/` }); res.end(); });
  assert.equal((await buscarHtml(`http://publico.teste:${publico.porta}/`, { lookup: falsoPublico })).status, 0);
  assert.equal(outro.acessos(), 0);
});

test("buscarHtml lê a página, segue redirect http(s) e recusa os outros esquemas", async (t) => {
  const s = await servidorQueConta(t, (req, res) => {
    if (req.url === "/velho") { res.writeHead(301, { location: "/novo" }); res.end(); return; }
    if (req.url === "/arquivo") { res.writeHead(302, { location: "file:///etc/hosts" }); res.end(); return; }
    if (req.url === "/gz") { res.writeHead(200, { "content-encoding": "gzip" }); res.end(gzipSync("<p>comprimido</p>")); return; }
    res.end(`<p>${req.url}</p>`);
  });
  const url = (c) => `http://publico.teste:${s.porta}${c}`;
  assert.deepEqual(await buscarHtml(url("/velho"), { lookup: falsoPublico }), { status: 200, html: "<p>/novo</p>" });
  assert.deepEqual(await buscarHtml(url("/gz"), { lookup: falsoPublico }), { status: 200, html: "<p>comprimido</p>" });
  assert.equal((await buscarHtml(url("/arquivo"), { lookup: falsoPublico })).status, 0);
  assert.equal((await buscarHtml("file:///etc/hosts")).status, 0);
  assert.equal((await buscarHtml("ftp://publico.teste/")).status, 0);
  assert.equal((await buscarHtml("isso não é url")).status, 0);
});

test("buscarHtml para depois de 5 redirects", async (t) => {
  const s = await servidorQueConta(t, (req, res) => {
    const n = Number(req.url.slice(1)) || 0;
    res.writeHead(302, { location: `/${n + 1}` });
    res.end();
  });
  assert.equal((await buscarHtml(`http://publico.teste:${s.porta}/0`, { lookup: falsoPublico, tentativas: 1 })).status, 0);
  assert.equal(s.acessos(), 6);
});

test("buscarHtml corta a página no teto de bytes", async (t) => {
  const s = await servidorQueConta(t, (_req, res) => res.end("x".repeat(5000)));
  const r = await buscarHtml(`http://publico.teste:${s.porta}/`, { lookup: falsoPublico, maxBytes: 1000 });
  assert.equal(r.status, 200);
  assert.equal(r.html.length, 1000);
});

test("tempo esgotado vira status 0, e status 0 ganha a segunda tentativa", async (t) => {
  const lento = await servidorQueConta(t, () => {});
  assert.equal((await buscarHtml(`http://publico.teste:${lento.porta}/`, { lookup: falsoPublico, tempo: 100 })).status, 0);
  assert.equal(lento.acessos(), 2);
  const instavel = await servidorQueConta(t, (req, res, n) => { if (n === 1) req.socket.destroy(); else res.end("<p>ok</p>"); });
  assert.deepEqual(await buscarHtml(`http://publico.teste:${instavel.porta}/`, { lookup: falsoPublico }), { status: 200, html: "<p>ok</p>" });
  assert.equal(instavel.acessos(), 2);
});

test("status de erro do site volta sem segunda tentativa", async (t) => {
  const s = await servidorQueConta(t, (_req, res) => { res.writeHead(404); res.end("nada"); });
  assert.deepEqual(await buscarHtml(`http://publico.teste:${s.porta}/`, { lookup: falsoPublico }), { status: 404, html: "nada" });
  assert.equal(s.acessos(), 1);
});

// Troca a fábrica de descompressor do node:zlib (também no import de fila.mjs) por uma que guarda cada stream criado.
function espiarDescompressor(t, nome) {
  const descritor = Object.getOwnPropertyDescriptor(zlib, nome);
  const criados = [];
  Object.defineProperty(zlib, nome, { ...descritor, value: (...a) => { const d = descritor.value(...a); criados.push(d); return d; } });
  syncBuiltinESMExports();
  t.after(() => { Object.defineProperty(zlib, nome, descritor); syncBuiltinESMExports(); });
  return criados;
}
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

test("bomba brotli: para no teto e o descompressor morre junto, sem mais dados depois", async (t) => {
  const bomba = brotliCompressSync(Buffer.alloc(64 * 1024 * 1024), { params: { [zlibConst.BROTLI_PARAM_QUALITY]: 1 } });
  assert.ok(bomba.length < 200_000);
  const criados = espiarDescompressor(t, "createBrotliDecompress");
  const s = await servidorQueConta(t, (_req, res) => { res.writeHead(200, { "content-encoding": "br" }); res.end(bomba); });
  const r = await buscarHtml(`http://publico.teste:${s.porta}/`, { lookup: falsoPublico, maxBytes: 1000 });
  assert.equal(r.status, 200);
  assert.equal(r.html.length, 1000);
  assert.equal(criados.length, 1);
  let depois = 0;
  criados[0].on("data", () => { depois++; });
  await esperar(200);
  assert.equal(criados[0].destroyed, true);
  assert.equal(depois, 0);
});

test("gzip torto numa conexão que fica aberta: o socket fecha logo depois da volta", async (t) => {
  const sockets = [];
  const s = await servidorQueConta(t, (req, res) => {
    sockets.push(req.socket);
    res.writeHead(200, { "content-encoding": "gzip" });
    res.write("isto não é gzip, e a resposta nunca termina");
  });
  const criados = espiarDescompressor(t, "createGunzip");
  const r = await buscarHtml(`http://publico.teste:${s.porta}/`, { lookup: falsoPublico });
  assert.equal(r.status, 0);
  assert.equal(s.acessos(), 2);
  await esperar(200);
  assert.ok(sockets.every((k) => k.destroyed), "o servidor ainda vê socket aberto");
  assert.ok(criados.every((d) => d.destroyed));
});
