import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { registrarErro } from "../comum/erros.mjs";
import { montarResumo, rodadaDoVigia, verificar } from "./vigia.mjs";
import { arquivoCronsLog, arquivoPessoas } from "../comum/caminhos.mjs";

const AGORA = Date.parse("2026-10-10T15:00:00Z");
const MIN = 60 * 1000;

// Uma pasta com git e a batida do timer `haMin` minutos atrás (null: o timer nunca rodou).
function raiz(haMin = 1) {
  const r = mkdtempSync(join(tmpdir(), "vigia-"));
  execFileSync("git", ["init", "-q", r]);
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true }); mkdirSync(dirname(arquivoCronsLog(r)), { recursive: true });
  if (haMin !== null) writeFileSync(join(r, ".git/brain-crons-estado.json"), JSON.stringify({ ultimaRodada: AGORA - haMin * MIN }));
  return r;
}

const pronto = async () => ({ json: async () => ({ ready: true, failing: [] }) });
const falhando = (...nomes) => async () => ({ json: async () => ({ ready: false, failing: nomes }) });
const caido = async () => { throw new Error("ECONNREFUSED"); };

test("gateway pronto e timer recente: nenhum problema", async () => {
  assert.deepEqual(await verificar({ raiz: raiz(), agora: AGORA, buscar: pronto }), []);
});

test("consulta /readyz do gateway local", async () => {
  const urls = [];
  await verificar({ raiz: raiz(), agora: AGORA, buscar: async (url) => { urls.push(url); return pronto(); } });
  assert.deepEqual(urls, ["http://127.0.0.1:18789/readyz"]);
});

test("gateway fora do ar, canal falhando e timer parado viram problemas com chave própria", async () => {
  assert.deepEqual((await verificar({ raiz: raiz(), agora: AGORA, buscar: caido })).map((p) => p.chave), ["gateway"]);
  assert.deepEqual((await verificar({ raiz: raiz(), agora: AGORA, buscar: falhando("whatsapp") })).map((p) => p.chave), ["gateway:whatsapp"]);
  assert.deepEqual((await verificar({ raiz: raiz(), agora: AGORA, buscar: falhando() })).map((p) => p.chave), ["gateway:nao-pronto"]);
  assert.deepEqual((await verificar({ raiz: raiz(45), agora: AGORA, buscar: pronto })).map((p) => p.chave), ["timer"]);
  assert.deepEqual((await verificar({ raiz: raiz(null), agora: AGORA, buscar: pronto })).map((p) => p.chave), ["timer"]);
});

test("nome estranho na lista do gateway não vai para o alerta", async () => {
  const p = await verificar({ raiz: raiz(), agora: AGORA, buscar: falhando("whatsapp\r\nBcc: x", { a: 1 }) });
  assert.deepEqual(p.map((x) => x.chave), ["gateway:nao-pronto"]);
});

test("só alerta na segunda rodada seguida, uma vez por dia, e avisa quando volta", async () => {
  const r = raiz();
  const enviados = [];
  const enviar = async (m) => enviados.push(m.assunto);

  await rodadaDoVigia({ raiz: r, agora: AGORA, buscar: caido, enviar });
  assert.deepEqual(enviados, []);
  await rodadaDoVigia({ raiz: r, agora: AGORA + 5 * MIN, buscar: caido, enviar });
  assert.deepEqual(enviados, ["[brain] gateway não respondeu em /readyz"]);
  await rodadaDoVigia({ raiz: r, agora: AGORA + 10 * MIN, buscar: caido, enviar });
  assert.equal(enviados.length, 1);

  writeFileSync(join(r, ".git/brain-crons-estado.json"), JSON.stringify({ ultimaRodada: AGORA + 14 * MIN }));
  const volta = await rodadaDoVigia({ raiz: r, agora: AGORA + 15 * MIN, buscar: pronto, enviar });
  assert.deepEqual(volta.problemas, []);
  assert.deepEqual(enviados.slice(1), ["[brain] voltou: gateway"]);
  await rodadaDoVigia({ raiz: r, agora: AGORA + 20 * MIN, buscar: pronto, enviar });
  assert.equal(enviados.length, 2);
});

test("tropeço de uma rodada só (gateway subindo) não vira email", async () => {
  const r = raiz();
  const enviados = [];
  const enviar = async (m) => enviados.push(m.assunto);
  await rodadaDoVigia({ raiz: r, agora: AGORA, buscar: falhando("startup-sidecars"), enviar });
  await rodadaDoVigia({ raiz: r, agora: AGORA + MIN, buscar: pronto, enviar });
  await rodadaDoVigia({ raiz: r, agora: AGORA + 2 * MIN, buscar: falhando("startup-sidecars"), enviar });
  assert.deepEqual(enviados, []);
});

test("sem email configurado o problema aparece no resultado mesmo assim", async () => {
  const r = raiz();
  await rodadaDoVigia({ raiz: r, agora: AGORA, buscar: caido, ambiente: {} });
  const segunda = await rodadaDoVigia({ raiz: r, agora: AGORA + MIN, buscar: caido, ambiente: {} });
  assert.deepEqual(segunda.problemas.map((p) => p.chave), ["gateway"]);
  assert.deepEqual(segunda.emails, [{ chave: "gateway", resultado: "sem-canal" }]);
});

test("resumo traz só contagens das últimas 24 horas", () => {
  const r = raiz(3);
  const linha = (haHoras, resto) => JSON.stringify({ quando: new Date(AGORA - haHoras * 60 * MIN).toISOString(), ...resto });
  writeFileSync(arquivoCronsLog(r), [
    linha(2, { id: "c1", pessoa: "ana", destino: "ana", entregue: true }),
    linha(3, { id: "c2", pessoa: "ana", entregue: false, motivo: "nada a enviar" }),
    linha(4, { id: "c3", pessoa: "bia", erro: "consulta ao gateway falhou" }),
    linha(30, { id: "c1", pessoa: "ana", destino: "ana", entregue: true }),
    linha(1, { adiados: ["c9"] }),
  ].join("\n") + "\n");
  registrarErro(r, { pessoa: "ana", origem: "tool", tipo: "brain__ler", frase: "arquivo fora da lista", agora: AGORA - 60 * MIN });
  registrarErro(r, { origem: "timer", tipo: "sync", frase: "passo timer falhou", agora: AGORA - 26 * 60 * MIN });

  const texto = montarResumo({ raiz: r, agora: AGORA, problemas: [] }).join("\n");
  assert.match(texto, /^Tudo de pé\./);
  assert.match(texto, /Crons em 24 h: 1 entregues, 1 sem entrega, 1 com erro\./);
  assert.match(texto, /Erros registrados em 24 h: 1 \(tool 1\)\./);
  assert.doesNotMatch(texto, /ana|bia|arquivo fora da lista/);

  const comProblema = montarResumo({ raiz: r, agora: AGORA, problemas: [{ chave: "gateway", detalhe: "gateway não respondeu em /readyz" }] });
  assert.equal(comProblema[0], "PROBLEMAS AGORA: 1");
});

// Uma pasta de destino com um backup gravado `haHoras` atrás (null: pasta vazia).
function destinoComBackup(haHoras) {
  const d = mkdtempSync(join(tmpdir(), "vigia-backup-"));
  if (haHoras !== null) {
    const arquivo = join(d, "openclaw-2026-10-09.tgz");
    writeFileSync(arquivo, "x");
    const quando = new Date(AGORA - haHoras * 60 * MIN);
    utimesSync(arquivo, quando, quando);
  }
  return d;
}

test("backup: recente não é problema; atrasado, ausente ou com a pasta fora do ar é", async () => {
  const chaves = async (ambiente) => (await verificar({ raiz: raiz(), agora: AGORA, buscar: pronto, ambiente })).map((p) => p.chave);
  assert.deepEqual(await chaves({ BACKUP_DESTINO: destinoComBackup(13) }), []);
  assert.deepEqual(await chaves({ BACKUP_DESTINO: destinoComBackup(35) }), []);
  assert.deepEqual(await chaves({ BACKUP_DESTINO: destinoComBackup(37) }), ["backup"]);
  assert.deepEqual(await chaves({ BACKUP_DESTINO: destinoComBackup(null) }), ["backup"]);
  assert.deepEqual(await chaves({ BACKUP_DESTINO: join(tmpdir(), "vigia-backup-nao-existe") }), ["backup"]);
});

test("backup: sem BACKUP_DESTINO o vigia não confere, e backup de outro perfil não conta", async () => {
  assert.deepEqual(await verificar({ raiz: raiz(), agora: AGORA, buscar: pronto, ambiente: {} }), []);
  const p = await verificar({ raiz: raiz(), agora: AGORA, buscar: pronto, ambiente: { BACKUP_DESTINO: destinoComBackup(1), BRAIN_PERFIL: "outro" } });
  assert.deepEqual(p, [{ chave: "backup", detalhe: "backup: nenhum arquivo na pasta de destino" }]);
});

test("backup atrasado vira email na segunda rodada, com a hora do último e sem o caminho", async () => {
  const r = raiz();
  const destino = destinoComBackup(40);
  const enviados = [];
  const enviar = async (m) => enviados.push(m);
  const ambiente = { BACKUP_DESTINO: destino };
  await rodadaDoVigia({ raiz: r, agora: AGORA, buscar: pronto, enviar, ambiente });
  await rodadaDoVigia({ raiz: r, agora: AGORA + 5 * MIN, buscar: pronto, enviar, ambiente });
  assert.equal(enviados.length, 1);
  assert.match(enviados[0].assunto, /^\[brain\] backup atrasado: último em 08\/10,? 20:00$/);
  assert.ok(!enviados[0].texto.includes(destino));
});

test("banco configurado que não responde vira o problema \"banco fora do ar\"; sem banco configurado, nada", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "vigia-banco-"));
  const buscar = async () => ({ json: async () => ({ ready: true }) });
  const fora = await verificar({ raiz, buscar, ambiente: {}, saudeDoBanco: async () => false });
  assert.ok(fora.some((p) => p.chave === "banco" && p.detalhe === "banco fora do ar"));
  const semUrl = await verificar({ raiz, buscar, ambiente: {} });
  assert.ok(!semUrl.some((p) => p.chave === "banco"));
  const caido = await verificar({ raiz, buscar, ambiente: { BRAIN_DB_URL: "postgres://brain:x@127.0.0.1:1/brain" } });
  assert.ok(caido.some((p) => p.chave === "banco"));
});

test("o texto do alerta não cita email nem WhatsApp", async () => {
  const r = raiz();
  const textos = [];
  const enviar = async (m) => textos.push(m.texto);
  await rodadaDoVigia({ raiz: r, agora: AGORA, buscar: caido, enviar });
  await rodadaDoVigia({ raiz: r, agora: AGORA + 5 * MIN, buscar: caido, enviar });
  assert.match(textos[0], /Um aviso por dia enquanto durar\./);
  assert.doesNotMatch(textos[0], /email|whatsapp/i);
});
