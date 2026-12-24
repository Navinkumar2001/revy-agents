// A Busca: o comando fixo do gosom (port de test/maps.test.mjs do antigo) e o trabalho do painel, com um `executar`
// falso que copia um CSV sintético para o out.csv da cidade. Nenhum teste roda o Docker de verdade. Tudo é dado falso.
import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bancoDeTeste, semBanco } from "../testes/banco-teste.mjs";
import { MAX_RETOMADAS, cidadesDoNicho, comandoGosom, consultasDaCidade, criarBuscas, executarPadrao, geoDe, verBusca } from "./busca.mjs";
import { inserirLead, lerLead, listarLeads } from "./leads.mjs";
import { salvarListas, salvarNicho } from "./nichos.mjs";

const FIXTURE = fileURLToPath(new URL("./teste/gosom-marmoraria.csv", import.meta.url));
const POA = { nome: "Porto Alegre", lat: -30.0346, lon: -51.2177 };
const CANOAS = { nome: "Canoas", lat: -29.9178, lon: -51.1839 };
const MARMORARIA = {
  slug: "marmoraria", nome: "Marmoraria", canal: "whatsapp", buscas: ["marmoraria"], cidades: [POA],
  entra: ["m[áa]rmor|granito"], corta: [], link: null,
};
const SITES = {
  "https://marmoraria-dois.example/": { status: 200, html: "<html><body>Marmoraria</body></html>" },
  "https://granitos-tres.example/": { status: 200, html: '<meta name="viewport" content="width=device-width"><a href="https://wa.me/5551999990013">zap</a>' },
};

function pastas(t) {
  const raiz = mkdtempSync(join(tmpdir(), "busca-raiz-"));
  const home = mkdtempSync(join(tmpdir(), "busca-home-"));
  t.after(() => { rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); rmSync(home, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }); });
  return { raiz, home };
}

// A pasta montada em /work, tirada dos argumentos do docker.
const pastaDoWork = (args) => args.find((a) => a.endsWith(":/work"))?.slice(0, -":/work".length);

// `executar` falso: registra [cmd, args], copia o CSV (ou grava `csv`) no out.csv da pasta, espera `antes` se houver.
function falso({ csv, antes, resposta = { codigo: 0 } } = {}) {
  const chamadas = [];
  const executar = async (cmd, args) => {
    chamadas.push([cmd, args]);
    if (args[0] !== "run") return { codigo: 0 };
    if (antes) await antes(chamadas.length);
    const pasta = pastaDoWork(args);
    if (csv === undefined) copyFileSync(FIXTURE, join(pasta, "out.csv"));
    else if (csv !== null) writeFileSync(join(pasta, "out.csv"), csv);
    return resposta;
  };
  return { chamadas, executar };
}

const buscarHtml = async (url) => SITES[url] ?? { status: 0, html: "" };

async function esperarEstado(b, id, estado) {
  for (let i = 0; i < 200; i++) {
    const { rows } = await b.consultar("select estado from prospeccao_buscas where id = $1", [id]);
    if (rows[0]?.estado === estado) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  const { rows } = await b.consultar("select estado, erro from prospeccao_buscas where id = $1", [id]);
  assert.fail(`a busca ${id} não chegou a ${estado}: ${JSON.stringify(rows[0])}`);
}

async function preparar(t, { nicho = MARMORARIA, estado = "ativo", listas, exec = falso(), html = buscarHtml, projeto, tetoPorCidade, cronometro } = {}) {
  const b = await bancoDeTeste(t, { migrado: true });
  const { raiz, home } = pastas(t);
  if (projeto) {
    mkdirSync(join(raiz, "config"), { recursive: true });
    writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ projetoBanco: projeto }));
  }
  await salvarNicho(b, { agente: "vendas", nicho, estado });
  if (listas) await salvarListas(b, "vendas", listas);
  const buscas = criarBuscas({ banco: b, raiz, home, executar: exec.executar, buscarHtml: html, tetoPorCidade, cronometro });
  return { b, raiz, home, buscas, chamadas: exec.chamadas };
}

// --- port de test/maps.test.mjs ---

test("recusa geo e depth fora do formato estrito", () => {
  const pasta = join(tmpdir(), "brain-busca-1");
  for (const geo of [undefined, "", "-30.0346", "-30.0346, -51.2177", "91,10", "10,181", "-30.0346,-51.2177 --privileged", "1e1,2", "-30.0346;-51.2177"]) {
    assert.throws(() => comandoGosom({ pasta, geo, profundidade: 10, nome: "brain-busca-1" }), /geo/, String(geo));
  }
  for (const profundidade of [0, 21, -1, 10.5, "10", "x", "10 -v /:/host", "", undefined, NaN]) {
    assert.throws(() => comandoGosom({ pasta, geo: "-30,-51", profundidade, nome: "brain-busca-1" }), /profundidade/, String(profundidade));
  }
  for (const cidade of [{ lat: 91, lon: 10 }, { lat: 10, lon: 181 }, { lat: -91, lon: 0 }, { lat: NaN, lon: 0 }, { lat: Infinity, lon: 0 }, { lat: "-30", lon: "-51" }, {}, null]) {
    assert.throws(() => geoDe(cidade), /latitude|longitude|cidade/, JSON.stringify(cidade));
  }
  assert.equal(geoDe(POA), "-30.0346,-51.2177");
  assert.equal(geoDe({ lat: -30.123456789, lon: 10 }), "-30.12345679,10");
  assert.equal(geoDe({ lat: 1e-9, lon: 180 }), "0,180");
});

test("o comando é o docker fixo do gosom, em argumentos separados, sem shell", () => {
  const pasta = "/home/u/.local/share/brain/prospeccao/vendas/buscas/7/0";
  assert.deepEqual(comandoGosom({ pasta, geo: "-30.0346,-51.2177", profundidade: 10, nome: "brain-busca-7" }), {
    cmd: "docker",
    args: [
      "run", "--rm", "--name", "brain-busca-7", "-v", "gmaps-pw-cache:/opt", "-v", `${pasta}:/work`,
      "gosom/google-maps-scraper:v1.30.1@sha256:f77e7ca726750bf46dfad9a1e4713d52dcd7870afcec3e834f2859fa8eb8a05a", "-input", "/work/queries.txt", "-results", "/work/out.csv", "-lang", "pt",
      "-geo", "-30.0346,-51.2177", "-depth", "10",
    ],
  });
  for (const nome of ["brain-busca-", "brain-busca-1 --privileged", "outro", "-busca-1", "A-busca-1", "x/y-busca-1", undefined]) {
    assert.throws(() => comandoGosom({ pasta, geo: "-30,-51", profundidade: 10, nome }), /nome/, String(nome));
  }
  for (const p of ["relativa/buscas/1/0", "/:/host", "/tmp/a:/b", "", undefined]) {
    assert.throws(() => comandoGosom({ pasta: p, geo: "-30,-51", profundidade: 10, nome: "brain-busca-1" }), /pasta/, String(p));
  }
});

test("as consultas da cidade são a busca do nicho mais o nome da cidade", () => {
  assert.deepEqual(consultasDaCidade({ buscas: ["marmoraria", "granito sob medida"] }, POA), ["marmoraria Porto Alegre", "granito sob medida Porto Alegre"]);
});

test("o executar padrão grava a saída no log, devolve o código e para no tempo", async (t) => {
  const { home } = pastas(t);
  const log = join(home, "gosom.log");
  assert.deepEqual(await executarPadrao(process.execPath, ["-e", "console.log('saida'); console.error('erro'); process.exit(3)"], { tempo: 10_000, log }), { codigo: 3 });
  assert.match(readFileSync(log, "utf8"), /saida[\s\S]*erro|erro[\s\S]*saida/);
  assert.deepEqual(await executarPadrao(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { tempo: 200 }), { codigo: null, esgotado: true });
  await assert.rejects(executarPadrao("comando-que-nao-existe-brain", [], { tempo: 5000 }), (e) => e.code === "ENOENT");
});

test("o executar padrão mata com SIGKILL: um filho que ignora SIGTERM não segura o tempo nem o aviso de parar", async () => {
  // O `docker run` sem TTY repassa o SIGTERM ao container e fica esperando; o SIGKILL ele não pega.
  const teimoso = ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"];
  const inicio = Date.now();
  assert.deepEqual(await executarPadrao(process.execPath, teimoso, { tempo: 300 }), { codigo: null, esgotado: true });
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), 300);
  assert.deepEqual(await executarPadrao(process.execPath, teimoso, { tempo: 60_000, sinal: ctrl.signal }), { codigo: null, esgotado: true });
  assert.ok(Date.now() - inicio < 10_000, `demorou ${Date.now() - inicio} ms`);
});

// --- o trabalho do painel ---

test("busca grava os aceitos em fila com nicho, grupo e contagens", { skip: semBanco }, async (t) => {
  const { b, buscas, chamadas, raiz, home } = await preparar(t);
  // Já está no banco, em fila, com nota velha: a busca completa a nota e as avaliações e conta "já está no estado".
  const velho = await inserirLead(b, { agente: "vendas", canal: "whatsapp", nicho: "marmoraria", placeId: "fake-marm-07", nome: "Marmoraria Exemplo Sete", telefone: "+5551999990017", nota: 4.0, avaliacoes: 45 });

  const { id, avisos } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  assert.deepEqual(avisos, []);
  await esperarEstado(b, id, "pronta");
  const r = (await buscas.ultimas("vendas"))[0];
  assert.equal(r.id, id);
  assert.equal(r.contagens.entraram, 2);
  assert.equal(r.contagens.sairam["categoria fora do alvo"], 1);
  assert.deepEqual(r.contagens, {
    lidas: 8, entraram: 2, semSite: 1, siteFraco: 1,
    sairam: { "duplicada no CSV": 1, "já está no estado": 1, "categoria fora do alvo": 1, "site bom": 1, "poucas avaliações": 1, "telefone não é celular": 1 },
  });
  assert.deepEqual(r.cidades, [POA]);
  assert.ok(r.inicio && r.fim);

  const fila = await listarLeads(b, { agente: "vendas", etapas: ["fila"] });
  assert.ok(fila.every((l) => l.nicho === "marmoraria"));
  const novos = fila.filter((l) => l.id !== velho);
  assert.deepEqual(novos.map((l) => [l.placeId, l.canal, l.grupo, l.motivo]).sort(), [
    ["fake-marm-01", "whatsapp", "sem-site", "sem site no Maps"],
    ["fake-marm-02", "whatsapp", "site-fraco", "sem-viewport, sem-whatsapp"],
  ]);
  const completado = await lerLead(b, velho);
  assert.equal(completado.nota, 4.2);
  assert.equal(completado.avaliacoes, 50);

  // Um container, com o nome da busca, a pasta dela fora do git e a consulta da cidade.
  assert.equal(chamadas.length, 1);
  const [cmd, args] = chamadas[0];
  assert.equal(cmd, "docker");
  assert.equal(args[args.indexOf("--name") + 1], `brain-banco-busca-${id}`);
  assert.equal(args[args.indexOf("-depth") + 1], "10");
  const pasta = pastaDoWork(args);
  assert.ok(pasta.startsWith(home) && pasta.replaceAll("\\", "/").endsWith(`/prospeccao/vendas/buscas/${id}/0`), pasta);
  assert.ok(!pasta.startsWith(raiz));
  assert.equal(readFileSync(join(pasta, "queries.txt"), "utf8"), "marmoraria Porto Alegre\n");
});

test("alvo do nicho corta depois da classificação do site, com 'fora do alvo'", { skip: semBanco }, async (t) => {
  const { b, buscas } = await preparar(t, { nicho: { ...MARMORARIA, alvo: ["site-fraco"] } });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "pronta");
  const { contagens } = (await buscas.ultimas("vendas"))[0];
  assert.equal(contagens.entraram, 1);
  assert.equal(contagens.siteFraco, 1);
  assert.equal(contagens.semSite, 0);
  assert.equal(contagens.sairam["fora do alvo"], 2); // as duas sem site (01 e 07)
  assert.equal(contagens.sairam["site bom"], 1);
  assert.deepEqual((await listarLeads(b, { agente: "vendas", etapas: ["fila"] })).map((l) => l.placeId), ["fake-marm-02"]);
});

test("rede social e site inacessível entram com os motivos antigos; telefone repetido no mesmo CSV sai", { skip: semBanco }, async (t) => {
  const cab = "title,category,website,phone,review_count,place_id,complete_address,review_rating";
  const cidade = '"{""city"":""Porto Alegre""}"';
  const csv = [
    cab,
    `Marmoraria Rede,Marmoraria,https://www.instagram.com/marmoraria.rede,(51) 99999-0021,30,fake-r-1,${cidade},4.5`,
    `Marmoraria Fora,Marmoraria,https://fora-do-ar.example/,(51) 99999-0022,30,fake-r-2,${cidade},4.5`,
    `Marmoraria Mesmo Fone,Marmoraria,,(51) 99999-0021,20,fake-r-3,${cidade},4.5`,
  ].join("\n");
  const { b, buscas } = await preparar(t, { exec: falso({ csv }) });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "pronta");
  const { contagens } = (await buscas.ultimas("vendas"))[0];
  assert.deepEqual(contagens, { lidas: 3, entraram: 2, semSite: 1, siteFraco: 1, sairam: { "telefone repetido": 1 } });
  const motivos = (await listarLeads(b, { agente: "vendas" })).map((l) => [l.placeId, l.grupo, l.motivo]);
  assert.deepEqual(motivos, [
    ["fake-r-1", "sem-site", "só rede social no Maps"],
    ["fake-r-2", "site-fraco", "site inacessível daqui (não confirmado fora do ar)"],
  ]);
});

test("duas cidades: um container por cidade, em sequência, e o CSV repetido sai como duplicada", { skip: semBanco }, async (t) => {
  const { b, buscas, chamadas } = await preparar(t, { nicho: { ...MARMORARIA, cidades: [POA, CANOAS], profundidade: 3 } });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "pronta");
  assert.equal(chamadas.length, 2);
  assert.deepEqual(chamadas.map(([, a]) => a[a.indexOf("-geo") + 1]), ["-30.0346,-51.2177", "-29.9178,-51.1839"]);
  assert.ok(chamadas.every(([, a]) => a[a.indexOf("-depth") + 1] === "3"));
  assert.equal(readFileSync(join(pastaDoWork(chamadas[1][1]), "queries.txt"), "utf8"), "marmoraria Canoas\n");
  const { contagens } = (await buscas.ultimas("vendas"))[0];
  assert.equal(contagens.lidas, 16);
  assert.equal(contagens.entraram, 3);
  assert.equal(contagens.sairam["duplicada no CSV"], 9);
});

test("sem cidade: valem as do nicho e, se ele não tem, as do agente; sem nenhuma, a recusa diz onde cadastrar", { skip: semBanco }, async (t) => {
  const listas = { regiao: [], cidades: [CANOAS, POA] };
  const { b, buscas } = await preparar(t, { nicho: { ...MARMORARIA, cidades: [] }, listas, exec: falso({ csv: null }) });
  await salvarNicho(b, { agente: "vendas", nicho: { ...MARMORARIA, slug: "com-cidade", cidades: [POA] }, estado: "ativo" });
  await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await buscas.iniciar({ agente: "vendas", nicho: "com-cidade" });
  assert.deepEqual((await buscas.ultimas("vendas")).map((u) => u.cidades), [[POA], [CANOAS, POA]]);
  assert.deepEqual(cidadesDoNicho({ cidades: [POA] }, listas), [POA]);

  await salvarListas(b, "vendas", {});
  await assert.rejects(buscas.iniciar({ agente: "vendas", nicho: "marmoraria" }), (e) => e.status === 400 && /Configurar/.test(e.message) && !/mande uma cidade/.test(e.message));
  for (const id of [1, 2]) await esperarEstado(b, id, "pronta");
});

test("cidade: nome do nicho ou das listas, ou lat/lon; fora da região vira aviso; desconhecida é recusada", { skip: semBanco }, async (t) => {
  const listas = { regiao: ["Porto Alegre"], cidades: [CANOAS] };
  const { b, buscas, chamadas } = await preparar(t, { listas });
  const r1 = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria", cidade: "canoas", rodada: 42 });
  assert.deepEqual(r1.avisos, ["Canoas: as lojas de lá serão cortadas: mude a região no Configurar"]);
  await esperarEstado(b, r1.id, "pronta");
  const r2 = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria", cidade: { nome: "Gravataí", lat: -29.9436, lon: -50.9919 } });
  assert.equal(r2.avisos.length, 1);
  await esperarEstado(b, r2.id, "pronta");
  const r3 = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria", cidade: "Porto Alegre" });
  assert.deepEqual(r3.avisos, []);
  await esperarEstado(b, r3.id, "pronta");
  const [u3, u2, u1] = await buscas.ultimas("vendas");
  assert.deepEqual([u1.cidades, u2.cidades, u3.cidades], [[CANOAS], [{ nome: "Gravataí", lat: -29.9436, lon: -50.9919 }], [POA]]);
  assert.equal(u1.rodada, 42);
  assert.equal(chamadas.length, 3);

  for (const cidade of ["Pelotas", { nome: "X", lat: 91, lon: 0 }, { nome: "", lat: 0, lon: 0 }, { nome: "A\nB", lat: 0, lon: 0 }, 7]) {
    await assert.rejects(buscas.iniciar({ agente: "vendas", nicho: "marmoraria", cidade }), (e) => e.status === 400, JSON.stringify(cidade));
  }
  assert.equal((await buscas.ultimas("vendas")).length, 3);
});

test("nicho em rascunho é recusado", { skip: semBanco }, async (t) => {
  const { buscas, chamadas } = await preparar(t, { estado: "rascunho" });
  await assert.rejects(buscas.iniciar({ agente: "vendas", nicho: "marmoraria" }), (e) => e.status === 409 && /rascunho/.test(e.message));
  await assert.rejects(buscas.iniciar({ agente: "vendas", nicho: "vidracaria" }), (e) => e.status === 404);
  assert.deepEqual(await buscas.ultimas("vendas"), []);
  assert.equal(chamadas.length, 0);
});

test("duas buscas não rodam juntas: a segunda espera a primeira", { skip: semBanco }, async (t) => {
  let soltar;
  const porta = new Promise((r) => { soltar = r; });
  const exec = falso({ antes: (n) => (n === 1 ? porta : undefined) });
  const { b, buscas, chamadas } = await preparar(t, { exec });
  const a = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  const c = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, a.id, "rodando");
  await new Promise((r) => setTimeout(r, 100));
  const estados = Object.fromEntries((await buscas.ultimas("vendas")).map((x) => [x.id, x.estado]));
  assert.deepEqual(estados, { [a.id]: "rodando", [c.id]: "na-fila" });
  assert.equal(chamadas.length, 1);
  soltar();
  await esperarEstado(b, a.id, "pronta");
  await esperarEstado(b, c.id, "pronta");
  assert.equal(chamadas.length, 2);
});

// Cabeçalho do gosom e uma loja por nome, todas de nota e celular que passam.
const csvDe = (nomes) => ["title,category,place_id,review_count,review_rating,phone,complete_address",
  ...nomes.map((n, i) => `${n},Marmoraria,lugar-${i},40,4.8,(51) 9${String(99990000 + i).slice(-8)},"{""city"":""Canoas""}"`)].join("\n");

test("expressão pesada demais: a busca falha dizendo o nicho, nada entra na fila e a próxima busca roda", { skip: semBanco, timeout: 30_000 }, async (t) => {
  const exec = falso({ csv: csvDe(["a".repeat(200), "Marmoraria Dois"]) });
  const { b, buscas } = await preparar(t, { exec, nicho: { ...MARMORARIA, entra: [`${"\\w*".repeat(10)}!`] } });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "falhou");
  const [busca] = await buscas.ultimas("vendas", 1);
  assert.match(busca.erro, /^A busca parou: .*nicho "Marmoraria"/);
  assert.deepEqual(await listarLeads(b, { agente: "vendas" }), []);
  await salvarNicho(b, { agente: "vendas", nicho: MARMORARIA, estado: "ativo" });
  await esperarEstado(b, (await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" })).id, "pronta");
});

test("conferindo as lojas, o painel volta a atender quando o relógio passa de 50 ms, e só então", { skip: semBanco }, async (t) => {
  // O relógio é injetado: cada leitura anda `passo` ms. Cada leitura agenda uma marca para a próxima volta do painel;
  // uma marca já contada na leitura seguinte quer dizer que o painel atendeu entre as duas.
  const rodar = async (passo) => {
    let agora = 0, marcas = 0, vezes = 0, antes = 0;
    const cronometro = () => { if (marcas > antes) vezes++; antes = marcas; setImmediate(() => { marcas++; }); return (agora += passo); };
    const { b, buscas } = await preparar(t, { exec: falso({ csv: csvDe(Array.from({ length: 30 }, (_, i) => `Marmoraria ${i}`)) }), cronometro });
    await esperarEstado(b, (await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" })).id, "pronta");
    return vezes;
  };
  assert.ok(await rodar(100) >= 30, "uma volta por loja");
  assert.equal(await rodar(1), 0, "relógio parado: nenhuma volta à toa");
});

test("sem Docker a busca falha com o aviso, e a próxima ainda roda", { skip: semBanco }, async (t) => {
  let vez = 0;
  const chamadas = [];
  const executar = async (cmd, args) => {
    chamadas.push([cmd, args]);
    if (++vez === 1) throw Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" });
    copyFileSync(FIXTURE, join(pastaDoWork(args), "out.csv"));
    return { codigo: 0 };
  };
  const { b, buscas } = await preparar(t, { exec: { executar, chamadas } });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "falhou");
  const [r] = await buscas.ultimas("vendas");
  assert.equal(r.erro, "A Busca precisa do Docker no servidor.");
  assert.equal(r.contagens, null);
  const outra = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, outra.id, "pronta");
});

test("gosom que passa do tempo é parado e removido; o que ele gravou ainda é lido", { skip: semBanco }, async (t) => {
  const exec = falso({ resposta: { codigo: null, esgotado: true } });
  const { b, buscas, chamadas } = await preparar(t, { exec });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "pronta");
  assert.deepEqual(chamadas.at(-1), ["docker", ["rm", "-f", `brain-banco-busca-${id}`]]);
  const [r] = await buscas.ultimas("vendas");
  assert.equal(r.contagens.lidas, 8);
  assert.equal(r.erro, "Porto Alegre: o gosom passou de 20 min e foi parado.");
});

test("cliente do docker que nunca fecha: no teto o container sai na hora e a busca segue para a próxima cidade", { skip: semBanco }, async (t) => {
  const chamadas = [];
  const sinais = [];
  const executar = (cmd, args, opcoes = {}) => {
    chamadas.push([cmd, args]);
    if (args[0] !== "run") return Promise.resolve({ codigo: 0 });
    sinais.push(opcoes.sinal);
    copyFileSync(FIXTURE, join(pastaDoWork(args), "out.csv"));
    // A primeira cidade nunca termina, nem depois do kill: o `close` não vem.
    return chamadas.filter(([, a]) => a[0] === "run").length === 1 ? new Promise(() => {}) : Promise.resolve({ codigo: 0 });
  };
  const { b, buscas } = await preparar(t, { exec: { executar, chamadas }, nicho: { ...MARMORARIA, cidades: [POA, CANOAS] }, projeto: "casa-a", tetoPorCidade: 150 });
  const inicio = Date.now();
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "pronta");
  assert.ok(Date.now() - inicio < 3000, `demorou ${Date.now() - inicio} ms`);
  const nome = `casa-a-busca-${id}`;
  assert.deepEqual(chamadas.map(([, a]) => (a[0] === "run" ? ["run", a[a.indexOf("-geo") + 1]] : a)), [
    ["run", "-30.0346,-51.2177"], ["rm", "-f", nome], ["run", "-29.9178,-51.1839"],
  ]);
  assert.equal(sinais[0]?.aborted, true);
  const [r] = await buscas.ultimas("vendas");
  assert.equal(r.erro, "Porto Alegre: o gosom passou de 20 min e foi parado.");
  assert.equal(r.contagens.lidas, 16);
});

test("duas instalações no mesmo Docker: o nome leva o projeto, e recuperar A nunca remove o container de B", { skip: semBanco }, async (t) => {
  const a = await preparar(t, { projeto: "casa-a" });
  const b = await preparar(t, { projeto: "casa-b" });
  const ida = await a.buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(a.b, ida.id, "pronta");
  assert.equal(a.chamadas[0][1][a.chamadas[0][1].indexOf("--name") + 1], `casa-a-busca-${ida.id}`);
  for (const x of [a, b]) await x.b.consultar("insert into prospeccao_buscas (agente, nicho, estado) values ('vendas', 'marmoraria', 'rodando')");
  const antes = a.chamadas.length;
  assert.equal(await a.buscas.recuperar(), 1);
  const removidos = a.chamadas.slice(antes).map(([, args]) => args.at(-1));
  assert.equal(removidos.length, 1);
  assert.match(removidos[0], /^casa-a-busca-\d+$/);
  assert.ok([...a.chamadas, ...b.chamadas].every(([, args]) => !args.some((x) => String(x).startsWith("casa-b-"))));
  assert.equal(b.chamadas.length, 0);
});

test("gosom que sai com erro e não grava nada: a busca falha com o código", { skip: semBanco }, async (t) => {
  const { b, buscas } = await preparar(t, { exec: falso({ csv: null, resposta: { codigo: 125 } }) });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  await esperarEstado(b, id, "falhou");
  assert.equal((await buscas.ultimas("vendas"))[0].erro, "Porto Alegre: o gosom saiu com código 125.");
});

test("recuperar marca rodando como interrompida e remove o container", { skip: semBanco }, async (t) => {
  const { b, buscas, chamadas } = await preparar(t);
  const { rows: [{ id }] } = await b.consultar("insert into prospeccao_buscas (agente, nicho, estado) values ('vendas', 'marmoraria', 'rodando') returning id");
  await b.consultar("insert into prospeccao_buscas (agente, nicho, estado) values ('vendas', 'marmoraria', 'pronta')");
  assert.equal(await buscas.recuperar(), 1);
  assert.deepEqual(chamadas.at(-1), ["docker", ["rm", "-f", `brain-banco-busca-${id}`]]);
  assert.deepEqual((await buscas.ultimas("vendas")).map((x) => x.estado), ["pronta", "interrompida"]);
  assert.ok((await buscas.ultimas("vendas"))[1].fim);
});

test("recuperar ignora erro do docker rm", { skip: semBanco }, async (t) => {
  const executar = async () => { throw Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" }); };
  const { b, buscas } = await preparar(t, { exec: { executar, chamadas: [] } });
  await b.consultar("insert into prospeccao_buscas (agente, nicho, estado) values ('vendas', 'marmoraria', 'na-fila')");
  assert.equal(await buscas.recuperar(), 1);
  assert.equal((await buscas.ultimas("vendas"))[0].estado, "interrompida");
});

// --- entrada por cidade e retomada ---

// Uma promessa que só termina quando o teste manda: o "painel" antigo fica parado nela, como se tivesse caído ali.
function parado(t) {
  let falhar;
  const promessa = new Promise((_, f) => { falhar = f; });
  t.after(() => falhar(new Error("fim do teste")));
  return promessa;
}
const geoDaChamada = ([, a]) => a[a.indexOf("-geo") + 1];

test("os leads de cada cidade entram na Fila assim que ela termina, e o andamento fica na busca", { skip: semBanco }, async (t) => {
  let soltar;
  const porta = new Promise((r) => { soltar = r; });
  const exec = falso({ antes: (n) => (n === 2 ? porta : undefined) });
  const { b, buscas } = await preparar(t, { exec, nicho: { ...MARMORARIA, cidades: [POA, CANOAS] } });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  // A cidade feita e a seguinte são gravadas uma depois da outra: espera as duas.
  let meio;
  for (let i = 0; i < 200; i++) { meio = await verBusca(b, "vendas"); if (meio?.cidadesFeitas === 1 && meio.cidadeAtual === "Canoas") break; await new Promise((r) => setTimeout(r, 25)); }
  assert.deepEqual({ ...meio, inicio: !!meio.inicio }, {
    busca: id, estado: "rodando", nicho: "marmoraria", cidadeAtual: "Canoas", cidadesFeitas: 1, cidadesTotal: 2, leadsEntraram: 3, erro: null, inicio: true, fim: null,
  });
  assert.equal((await listarLeads(b, { agente: "vendas", etapas: ["fila"] })).length, 3, "Porto Alegre já está na Fila com Canoas rodando");
  soltar();
  await esperarEstado(b, id, "pronta");
  const fim = await verBusca(b, "vendas", id);
  assert.equal(fim.cidadeAtual, null);
  assert.equal(fim.cidadesFeitas, 2);
  assert.ok(fim.fim);
  assert.equal(await verBusca(b, "vendas", id + 1), null);
  assert.equal(await verBusca(b, "outro", id), null, "busca de outro agente não aparece");
});

test("painel reiniciado no meio: a busca volta da primeira cidade sem leads gravados, relendo os CSVs já feitos, sem duplicar", { skip: semBanco }, async (t) => {
  const pendura = parado(t);
  const exec = falso({ antes: (n) => (n === 2 ? pendura : undefined) });
  const nicho = { ...MARMORARIA, cidades: [POA, CANOAS] };
  const { b, raiz, home, buscas } = await preparar(t, { exec, nicho });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  for (let i = 0; i < 200 && (await verBusca(b, "vendas"))?.cidadesFeitas !== 1; i++) await new Promise((r) => setTimeout(r, 25));
  const { rows: [antes] } = await b.consultar("select inicio from prospeccao_buscas where id = $1", [id]);

  // O painel novo: outro criarBuscas sobre o mesmo banco e a mesma pasta.
  const exec2 = falso();
  const novo = criarBuscas({ banco: b, raiz, home, executar: exec2.executar, buscarHtml });
  assert.equal(await novo.recuperar(), 1);
  await esperarEstado(b, id, "pronta");
  const runs = exec2.chamadas.filter(([, a]) => a[0] === "run");
  assert.deepEqual(runs.map(geoDaChamada), ["-29.9178,-51.1839"], "só Canoas roda de novo");
  assert.deepEqual(exec2.chamadas[0], ["docker", ["rm", "-f", `brain-banco-busca-${id}`]], "o container que sobrou sai antes");
  const [r] = await novo.ultimas("vendas");
  assert.equal(r.contagens.lidas, 16);
  assert.equal(r.contagens.entraram, 3);
  assert.equal(r.contagens.sairam["duplicada no CSV"], 9, "Porto Alegre relido do disco conta como já visto");
  const { rows: [depois] } = await b.consultar("select inicio, retomadas from prospeccao_buscas where id = $1", [id]);
  assert.equal(depois.retomadas, 1);
  assert.equal(depois.inicio.toISOString(), antes.inicio.toISOString(), "o inicio é o da primeira vez");
  const ids = (await listarLeads(b, { agente: "vendas" })).map((l) => l.placeId);
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, ids.length);
});

test("gosom que terminou antes da queda não roda de novo: o out.csv dele entra na retomada, sem lead em dobro", { skip: semBanco }, async (t) => {
  // O painel antigo cai conferindo os sites de Porto Alegre: o gosom de lá saiu com 0, os leads ainda não entraram.
  const pendura = parado(t);
  const { b, raiz, home, buscas, chamadas } = await preparar(t, { html: () => pendura });
  const { id } = await buscas.iniciar({ agente: "vendas", nicho: "marmoraria" });
  for (let i = 0; i < 200; i++) {
    const { rows: [x] } = await b.consultar("select colhidas from prospeccao_buscas where id = $1", [id]);
    if (x.colhidas.length) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(chamadas.length, 1);
  assert.deepEqual((await verBusca(b, "vendas")).cidadesFeitas, 0);

  const exec2 = falso({ csv: "nao deveria ser lido" });
  const novo = criarBuscas({ banco: b, raiz, home, executar: exec2.executar, buscarHtml });
  assert.equal(await novo.recuperar(), 1);
  await esperarEstado(b, id, "pronta");
  assert.deepEqual(exec2.chamadas.filter(([, a]) => a[0] === "run"), [], "o gosom não roda de novo");
  const [r] = await novo.ultimas("vendas");
  assert.equal(r.contagens.lidas, 8);
  assert.equal(r.contagens.entraram, 3);
  assert.equal((await listarLeads(b, { agente: "vendas" })).length, 3);
});

test("retomada tem teto: caída rodando mais vezes que o teto vira falhou; na fila não conta; nicho pausado vira interrompida", { skip: semBanco }, async (t) => {
  const { b, buscas, chamadas } = await preparar(t, { nicho: { ...MARMORARIA, cidades: [POA, CANOAS] } });
  await salvarNicho(b, { agente: "vendas", nicho: { ...MARMORARIA, slug: "pausado" }, estado: "pausado" });
  const cidades = JSON.stringify([POA, CANOAS]);
  const inserir = async (nicho, estado, retomadas, feitas = 0) => Number((await b.consultar(
    "insert into prospeccao_buscas (agente, nicho, cidades, estado, retomadas, cidades_feitas, cidade_atual) values ('vendas', $1, $2, $3, $4, $5, $5) returning id",
    [nicho, cidades, estado, retomadas, feitas])).rows[0].id);
  const esgotada = await inserir("marmoraria", "rodando", MAX_RETOMADAS, 1);
  const naFila = await inserir("marmoraria", "na-fila", MAX_RETOMADAS);
  const pausada = await inserir("pausado", "rodando", 0);
  assert.equal(await buscas.recuperar(), 3);
  await esperarEstado(b, naFila, "pronta");
  const por = Object.fromEntries((await buscas.ultimas("vendas")).map((x) => [x.id, x]));
  assert.equal(por[esgotada].estado, "falhou");
  assert.match(por[esgotada].erro, /caiu 4 vezes com o painel reiniciando, a última em Canoas.*1 de 2 cidades terminaram/);
  assert.ok(por[esgotada].fim);
  assert.equal(por[pausada].estado, "interrompida");
  assert.match(por[pausada].erro, /nicho foi pausado/);
  const { rows: [nf] } = await b.consultar("select retomadas from prospeccao_buscas where id = $1", [naFila]);
  assert.equal(nf.retomadas, MAX_RETOMADAS);
  assert.equal(chamadas.filter(([, a]) => a[0] === "run").length, 2, "só a que estava na fila rodou");
});
