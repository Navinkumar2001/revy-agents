import test from "node:test";
import assert from "node:assert/strict";
import { bancoDeTeste, semBanco } from "../../testes/banco-teste.mjs";
import { guardaDe, limparVelhas, nomeDe } from "./guarda.mjs";

const DIA = 86_400_000, AGORA = Date.parse("2026-12-14T12:00:00Z"), agora = () => AGORA;
const ANA = "5511988881234@s.whatsapp.net", BIA = "5511977775678@s.whatsapp.net", GRUPO = "120363021111111111@g.us", LID = "111222333444@lid";
const C1 = "5511900000001", C2 = "5511900000002";
let seq = 0;
const msg = (conversa, texto, extra = {}) => ({ conversa: { id: conversa, lid: null }, grupo: conversa.endsWith("@g.us"), id: `M${++seq}`, deMim: false, autor: { id: conversa.endsWith("@g.us") ? ANA : conversa, lid: null }, apelido: null, quando: AGORA - 3_600_000 + seq * 1000, tipo: "texto", texto, ...extra });

async function com(t, pessoa = "ana-dona", conta = C1, banco) {
  const b = banco ?? await bancoDeTeste(t, { migrado: true });
  const g = guardaDe(b, pessoa, { agora });
  await g.ligar(conta);
  return { banco: b, g };
}

test("uma pessoa nunca lê, acha nem busca a conversa da outra", { skip: semBanco }, async (t) => {
  const { banco, g: dela } = await com(t, "ana-dona", C1);
  const { g: dele } = await com(t, "bruno", C2, banco);
  await dela.guardarMensagens(C1, [msg(ANA, "segredo da ana")]);
  await dele.guardarMensagens(C2, [msg(ANA, "recado do bruno"), msg(BIA, "oi bia")]);
  assert.deepEqual((await dela.listar()).map((c) => c.ultima.texto), ["segredo da ana"]);
  assert.deepEqual((await dela.ler(ANA)).map((m) => m.texto), ["segredo da ana"]);
  assert.deepEqual((await dele.ler(ANA)).map((m) => m.texto), ["recado do bruno"]);
  assert.deepEqual(await dele.buscar("segredo"), []);
  assert.equal((await dela.achar(BIA)).conversa, null);
  await dele.apagarTudo();
  assert.equal((await dela.listar()).length, 1);
  assert.equal(await dele.quantas(), 0);
});

test("trocar de número não mistura as conversas, e sem conta ligada nada volta", { skip: semBanco }, async (t) => {
  const { g } = await com(t);
  await g.guardarMensagens(C1, [msg(ANA, "no número antigo")]);
  await g.ligar(C2);
  assert.deepEqual(await g.listar(), []);
  assert.deepEqual(await g.ler(ANA), []);
  await g.ligar(C1);
  assert.equal((await g.ler(ANA)).length, 1);
  await g.desligar();
  assert.deepEqual(await g.listar(), []);
  assert.deepEqual(await g.buscar("antigo"), []);
});

test("90 dias: o velho não entra, não volta e sai na limpeza", { skip: semBanco }, async (t) => {
  const { banco, g } = await com(t);
  assert.equal(await g.guardarMensagens(C1, [msg(ANA, "velha", { quando: AGORA - 91 * DIA }), msg(ANA, "quase", { quando: AGORA - 89 * DIA })]), 1);
  // Dois dias depois a "quase" passou do prazo: some da leitura mesmo antes da limpeza.
  const depois = guardaDe(banco, "ana-dona", { agora: () => AGORA + 2 * DIA });
  assert.deepEqual(await depois.ler(ANA), []);
  assert.deepEqual(await depois.listar(), []);
  assert.equal(await limparVelhas(banco, AGORA + 2 * DIA), 1);
  for (const tabela of ["mensagens", "conversas"]) assert.equal((await banco.consultar(`select 1 from whatsapp_pessoal_${tabela}`)).rowCount, 0, tabela);
});

test("conversa temporária não guarda nada", { skip: semBanco }, async (t) => {
  const { g } = await com(t);
  await g.guardarConversa(C1, { par: { id: ANA, lid: null }, temporaria: 86400 });
  assert.equal(await g.guardarMensagens(C1, [msg(ANA, "some")]), 0);
  await g.guardarConversa(C1, { par: { id: ANA, lid: null }, temporaria: 0 });
  assert.equal(await g.guardarMensagens(C1, [msg(ANA, "fica")]), 1);
});

test("apagada some, e só quem escreveu apaga ou edita numa conversa de duas pessoas", { skip: semBanco }, async (t) => {
  const { g } = await com(t);
  await g.guardarMensagens(C1, [msg(ANA, "dela", { id: "D" }), msg(ANA, "minha", { id: "E", deMim: true, autor: null })]);
  const par = { id: ANA, lid: null };
  assert.equal(await g.mudarMensagem(C1, { conversa: par, id: "E", deMim: false, autor: null, acao: "apagar" }), 0);
  assert.equal(await g.mudarMensagem(C1, { conversa: par, id: "E", deMim: false, autor: null, acao: "editar", texto: "trocada" }), 0);
  assert.equal(await g.mudarMensagem(C1, { conversa: par, id: "D", deMim: false, autor: null, acao: "editar", texto: "dela, corrigida" }), 1);
  assert.deepEqual((await g.ler(ANA)).map((m) => m.texto), ["dela, corrigida", "minha"]);
  assert.equal(await g.mudarMensagem(C1, { conversa: par, id: "D", deMim: false, autor: null, acao: "apagar" }), 1);
  assert.deepEqual((await g.ler(ANA)).map((m) => m.texto), ["minha"]);
  // No grupo, editar é só do autor.
  await g.guardarMensagens(C1, [msg(GRUPO, "da ana", { id: "G" })]);
  const grupo = { id: GRUPO, lid: null };
  assert.equal(await g.mudarMensagem(C1, { conversa: grupo, id: "G", deMim: false, autor: { id: BIA, lid: null }, acao: "editar", texto: "x" }), 0);
  assert.equal(await g.mudarMensagem(C1, { conversa: grupo, id: "G", deMim: false, autor: { id: ANA, lid: null }, acao: "editar", texto: "da ana, ok" }), 1);
});

test("mensagem com id repetido não troca a que já estava", { skip: semBanco }, async (t) => {
  const { g } = await com(t);
  await g.guardarMensagens(C1, [msg(ANA, "a verdadeira", { id: "X" })]);
  assert.equal(await g.guardarMensagens(C1, [msg(ANA, "a trocada", { id: "X" })]), 0);
  assert.deepEqual((await g.ler(ANA)).map((m) => m.texto), ["a verdadeira"]);
});

test("conversa guardada pelo lid passa para o número quando ele aparece", { skip: semBanco }, async (t) => {
  const { banco, g } = await com(t);
  await g.guardarMensagens(C1, [msg(LID, "sem número ainda", { apelido: "Ana P" })]);
  assert.equal((await g.listar())[0].numero, null);
  await g.guardarMensagens(C1, [msg(ANA, "agora com número", { conversa: { id: ANA, lid: LID }, autor: { id: ANA, lid: LID } })]);
  const [c, ...resto] = await g.listar();
  assert.deepEqual([c.id, c.nome, resto.length], [ANA, "~Ana P", 0]);
  assert.equal((await g.ler(ANA)).length, 2);
  // Daqui em diante o lid sozinho cai na mesma conversa, mesmo num processo novo.
  const nova = guardaDe(banco, "ana-dona", { agora });
  await nova.guardarMensagens(C1, [msg(LID, "de novo pelo lid")]);
  assert.equal((await nova.ler(ANA)).length, 3);
  assert.equal((await nova.listar()).length, 1);
});

test("nome da agenda vence o apelido; busca sem acento; conversa pedida pelo nome só se for uma", { skip: semBanco }, async (t) => {
  const { g } = await com(t);
  await g.guardarContatos(C1, [{ par: { id: ANA, lid: null }, nome: "Ana Conceição" }]);
  await g.guardarMensagens(C1, [msg(ANA, "A reunião é amanhã às 10h", { apelido: "aninha" }), msg(BIA, "oi", { apelido: "Ana Conceição" })]);
  assert.deepEqual((await g.listar({ nome: "conceicao" })).map((c) => c.nome).sort(), ["Ana Conceição", "~Ana Conceição"]);
  assert.equal((await g.buscar("reuniao AMANHA"))[0].conversaNome, "Ana Conceição");
  assert.deepEqual(await g.buscar("100%"), []);
  // Quem se apresenta com o nome de outra pessoa não é confundido com ela.
  const r = await g.achar("Ana Conceição");
  assert.equal(r.conversa, null);
  assert.equal(r.opcoes.length, 2);
  assert.equal((await g.achar("(11) 98888-1234")).conversa.id, ANA);
});

test("não respondidas: só conversa de duas pessoas em que a última é da outra", { skip: semBanco }, async (t) => {
  const { g } = await com(t);
  await g.guardarMensagens(C1, [msg(ANA, "me responde?"), msg(BIA, "oi"), msg(BIA, "respondi", { deMim: true, autor: null }), msg(GRUPO, "bom dia")]);
  assert.deepEqual((await g.listar({ naoRespondidas: true })).map((c) => c.id), [ANA]);
});

const MIDIA = { url: "https://mmg.whatsapp.net/x.enc", directPath: "/v/t62/x.enc", mediaKey: "AQID", fileSha256: "c2hh", fileEncSha256: "ZW5j", segundos: 12, bytes: 34567, mimetype: "audio/ogg; codecs=opus" };
const audio = (conversa, extra = {}) => msg(conversa, null, { tipo: "áudio", midia: MIDIA, ...extra });
const midiaNoBanco = async (banco, id) => (await banco.consultar("select midia from whatsapp_pessoal_mensagens where id = $1", [id])).rows[0]?.midia;

test("a chave do áudio fica no banco, só lerAudio devolve, e as leituras de sempre não", { skip: semBanco }, async (t) => {
  const { banco, g } = await com(t);
  await g.guardarContatos(C1, [{ par: { id: ANA, lid: null }, nome: "Ana" }]);
  await g.guardarMensagens(C1, [audio(ANA, { id: "AU", apelido: "aninha" }), msg(ANA, "sem chave", { id: "TX" })]);
  assert.deepEqual(await midiaNoBanco(banco, "AU"), MIDIA);
  assert.equal(await midiaNoBanco(banco, "TX"), null);
  const lida = await g.lerAudio(ANA, "AU");
  assert.deepEqual(lida, { id: "AU", conversa: ANA, deMim: false, autor: "Ana", quando: lida.quando, tipo: "áudio", texto: null, midia: MIDIA });
  assert.equal(typeof lida.quando, "number");
  assert.equal(await g.lerAudio(ANA, "nao-existe"), null);
  assert.equal(await g.lerAudio(BIA, "AU"), null);
  const itens = [...await g.ler(ANA), ...await g.buscar("chave"), ...await g.listar(), (await g.achar(ANA)).conversa];
  for (const item of itens) assert.ok(!JSON.stringify(item).includes("mediaKey") && !("midia" in item) && !("midia" in (item.ultima ?? {})), JSON.stringify(item));
});

test("a chave some com a mensagem: apagada, editada, 90 dias; e vai junto do lid para o número", { skip: semBanco }, async (t) => {
  const { banco, g } = await com(t);
  const par = { id: ANA, lid: null };
  await g.guardarMensagens(C1, [audio(ANA, { id: "AP" }), audio(ANA, { id: "ED" }), audio(ANA, { id: "VE", quando: AGORA - 89 * DIA })]);
  assert.equal(await g.mudarMensagem(C1, { conversa: par, id: "AP", deMim: false, autor: null, acao: "apagar" }), 1);
  assert.equal((await banco.consultar("select 1 from whatsapp_pessoal_mensagens where id = 'AP'")).rowCount, 0);
  assert.equal(await g.mudarMensagem(C1, { conversa: par, id: "ED", deMim: false, autor: null, acao: "editar", texto: "agora é texto" }), 1);
  assert.equal(await midiaNoBanco(banco, "ED"), null);
  assert.equal(await limparVelhas(banco, AGORA + 2 * DIA), 1);
  assert.equal((await banco.consultar("select 1 from whatsapp_pessoal_mensagens where id = 'VE'")).rowCount, 0);
  await g.guardarMensagens(C1, [audio(LID, { id: "PL" })]);
  await g.guardarMensagens(C1, [msg(ANA, "com número", { conversa: { id: ANA, lid: LID }, autor: { id: ANA, lid: LID } })]);
  assert.deepEqual((await banco.consultar("select conversa, midia from whatsapp_pessoal_mensagens where id = 'PL'")).rows, [{ conversa: ANA, midia: MIDIA }]);
});

test("a transcrição só preenche áudio sem texto, uma vez, e só pela dona com a conta ligada", { skip: semBanco }, async (t) => {
  const { banco, g } = await com(t);
  const { g: outra } = await com(t, "bruno", C2, banco);
  await g.guardarMensagens(C1, [audio(ANA, { id: "AU" }), audio(ANA, { id: "LG", texto: "legenda" }), msg(ANA, "só texto", { id: "TX" })]);
  assert.equal(await outra.gravarTranscricao(ANA, "AU", "invasão"), false);
  assert.equal(await outra.lerAudio(ANA, "AU"), null);
  await g.ligar(C2);
  assert.equal(await g.gravarTranscricao(ANA, "AU", "outra conta"), false);
  assert.equal(await g.lerAudio(ANA, "AU"), null);
  await g.ligar(C1);
  assert.equal(await g.gravarTranscricao(ANA, "AU", "oi, tudo bem?"), true);
  assert.equal(await g.gravarTranscricao(ANA, "AU", "de novo"), false);
  assert.equal(await g.gravarTranscricao(ANA, "LG", "por cima da legenda"), false);
  assert.equal(await g.gravarTranscricao(ANA, "TX", "por cima do texto"), false);
  assert.deepEqual((await g.ler(ANA)).map((m) => [m.id, m.tipo, m.texto]), [["AU", "áudio", "oi, tudo bem?"], ["LG", "áudio", "legenda"], ["TX", "texto", "só texto"]]);
  assert.deepEqual(await midiaNoBanco(banco, "AU"), MIDIA);
});

test("nome de quem não tem nome", () => {
  assert.equal(nomeDe({ id: ANA }), "+55 11 98888-1234");
  assert.equal(nomeDe({ id: LID }), "Contato sem número");
  assert.throws(() => guardaDe({}, "../x"));
});
