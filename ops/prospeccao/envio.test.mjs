// As travas de envio. Port de test/comandos.test.mjs (liberarEnvio, follow-up) e test/donos.test.mjs (ja-enviada) do
// sistema antigo, sem o envelope `estado.conversas`. Dados todos falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ENVIO_LIBERADO, TEM_LINK, destino, ligarEnvio, liberar } from "./envio.mjs";
import { TIPOS_ENVIO } from "./etapas.mjs";
import { PROSPECCAO_PADRAO } from "./config.mjs";

// 2026-10-21 é quarta. 15:00Z = 12:00 em SP.
const AGORA = new Date("2026-10-21T15:00:00Z");
const RITMO = PROSPECCAO_PADRAO.ritmo;
const LINK_TERCA = "2026-10-20T13:00:00Z";
const FOLLOW = "Oi! Conseguiu ver o exemplo?";

const lead = (extra = {}) => ({ id: 1, etapa: "fila", assumida: false, aguardandoDono: null, abordadaEm: null, lembreteEm: null, followUpEm: null, ...extra });
const codigo = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
const pedir = (envio, l, extra = {}) => liberar({ envio, lead: l, ritmo: RITMO, canal: "whatsapp", agora: AGORA, ...extra });
const el = (tipo, texto = "Oi, tudo bem?", extra = {}) => ({ tipo, texto, ...extra });
const tudoDesligado = Object.fromEntries(TIPOS_ENVIO.map((t) => [t, false]));

test("ENVIO_LIBERADO é true: o envio real está liberado no código; o resto das chaves decide", () => assert.equal(ENVIO_LIBERADO, true));

test("com a liberação falsa, todo tipo é ensaio, mesmo com interruptor ligado, ensaio desligado e aprovado", () => {
  for (const tipo of TIPOS_ENVIO) {
    assert.equal(destino({ liberado: false, controle: { envioLigado: true }, ensaio: tudoDesligado, envio: { tipo, aprovado: true }, lead: lead(), agora: AGORA }), "ensaio");
  }
});

test("sem passar `liberado` vale a constante: interruptor ligado e ensaio desligado saem; interruptor desligado não", () => {
  for (const tipo of ["abertura", "resposta", "segunda"]) {
    assert.equal(destino({ controle: { envioLigado: true }, ensaio: tudoDesligado, envio: { tipo }, lead: lead(), agora: AGORA }), "enviar");
    assert.equal(destino({ controle: { envioLigado: false }, ensaio: tudoDesligado, envio: { tipo, aprovado: true }, lead: lead(), agora: AGORA }), "ensaio");
    assert.equal(destino({ controle: { envioLigado: true }, ensaio: { [tipo]: true }, envio: { tipo }, lead: lead(), agora: AGORA }), "ensaio");
  }
});

test("destino liberado: interruptor, ensaio do tipo e aprovação; importado espera 7 dias depois de ligar", () => {
  const ligado = { envioLigado: true, envioLigadoEm: "2026-10-21T00:00:00Z" };
  const base = { liberado: true, controle: ligado, ensaio: tudoDesligado, lead: lead(), agora: AGORA };
  assert.equal(destino({ ...base, envio: { tipo: "abertura" } }), "enviar");
  assert.equal(destino({ ...base, controle: { envioLigado: false }, envio: { tipo: "abertura", aprovado: true } }), "ensaio");
  assert.equal(destino({ ...base, ensaio: { abertura: true }, envio: { tipo: "abertura" } }), "ensaio");
  assert.equal(destino({ ...base, ensaio: { abertura: true }, envio: { tipo: "abertura", aprovado: true } }), "enviar");
  const velho = lead({ importado: true });
  assert.equal(destino({ ...base, lead: velho, envio: { tipo: "lembrete", aprovado: true } }), "ensaio");
  assert.equal(destino({ ...base, lead: velho, envio: { tipo: "abertura", aprovado: true } }), "enviar");
  assert.equal(destino({ ...base, lead: velho, agora: new Date("2026-10-29T00:00:00Z"), envio: { tipo: "follow-up" } }), "enviar");
  // sem data de ligação não há como medir os 7 dias: importado fica em ensaio
  assert.equal(destino({ ...base, controle: { envioLigado: true, envioLigadoEm: null }, lead: velho, envio: { tipo: "follow-up", aprovado: true } }), "ensaio");
});

test("ligarEnvio sem liberação dá 409 e não muda o controle", () => {
  const controle = { envioLigado: false, envioLigadoEm: null };
  const copia = structuredClone(controle);
  try { ligarEnvio(controle, { liberado: false, agora: AGORA }); assert.fail("devia lançar"); } catch (e) { assert.equal(e.status, 409); assert.match(e.message, /ainda não foi liberado/); }
  assert.deepEqual(controle, copia);
  const novo = ligarEnvio(controle, { liberado: true, agora: AGORA });
  assert.equal(novo.envioLigado, true);
  assert.equal(novo.envioLigadoEm, AGORA.toISOString());
  assert.equal(controle.envioLigado, false);
  // Sem passar `liberado`, vale a constante (liberada): liga.
  assert.equal(ligarEnvio(controle, { agora: AGORA }).envioLigado, true);
});

test("TEM_LINK pega url, www e domínio", () => {
  for (const t of ["olha https://x.pages.dev", "www.loja.com", "travessa-moveis.pages.dev", "loja.com.br"]) assert.ok(TEM_LINK.test(t), t);
  for (const t of ["Oi, tudo bem?", "Bom dia! Vi a Loja Exemplo no Google."]) assert.ok(!TEM_LINK.test(t), t);
});

test("abertura só da fila, sem link, no horário, abaixo do teto e com intervalo", () => {
  const a = lead({ id: "a" });
  // 2 min depois da última abertura: espera pelo intervalo
  const r = pedir(el("abertura"), a, { ultimoFrioEm: "2026-10-21T14:58:00Z" });
  assert.equal(r.espera, "intervalo");
  assert.equal(r.ate.toISOString(), "2026-10-21T15:01:00.000Z");
  const depois = new Date("2026-10-21T15:02:00Z");
  const ok = pedir(el("abertura"), a, { agora: depois, ultimoFrioEm: "2026-10-21T14:58:00Z" });
  assert.equal(ok.ok, true);
  assert.ok(ok.esperarMin >= 3 && ok.esperarMin <= 8);
  assert.equal(codigo(() => pedir(el("abertura", "Oi! olha https://travessa-moveis.pages.dev"), a)), "link");
  assert.equal(codigo(() => pedir(el("abertura", "Oi! olha travessa-moveis.pages.dev"), a)), "link");
  assert.equal(codigo(() => pedir(el("abertura"), lead({ etapa: "abordada" }))), "etapa");
  assert.equal(codigo(() => pedir(el("abertura", "  "), a)), "entrada-invalida");
  assert.equal(codigo(() => pedir(el("outro"), a)), "entrada-invalida");
  const cheio = Array.from({ length: 30 }, (_, i) => ({ data: "2026-10-21", tipo: "abertura", i }));
  const t = pedir(el("abertura"), a, { envios: [{ data: "2026-10-20", tipo: "abertura" }, ...cheio] });
  assert.equal(t.espera, "teto");
  assert.equal(t.ate.toISOString(), "2026-10-22T12:00:00.000Z");
});

test("fora do horário e acima do teto é espera, não recusa (D8)", () => {
  const a = lead();
  const noite = pedir(el("abertura"), a, { agora: new Date("2026-10-21T22:00:00Z") });
  assert.equal(noite.espera, "horario");
  assert.equal(noite.ate.toISOString(), "2026-10-22T12:00:00.000Z");
  // sexta à noite espera até segunda 9h SP
  const sexta = pedir(el("abertura"), a, { agora: new Date("2026-10-23T22:00:00Z") });
  assert.equal(sexta.ate.toISOString(), "2026-10-26T12:00:00.000Z");
  // primeiro dia: teto 20
  const vinte = Array.from({ length: 20 }, () => ({ data: "2026-10-21", tipo: "abertura" }));
  assert.equal(pedir(el("abertura"), a, { envios: vinte }).espera, "teto");
  assert.equal(pedir(el("abertura"), a, { envios: vinte.slice(1) }).ok, true);
});

test("lembrete: um só, de abordada, nunca no Instagram, e só depois de dias.lembrete", () => {
  const abordada = lead({ etapa: "abordada", abordadaEm: "2026-10-20T14:00:00Z" });
  assert.equal(pedir(el("lembrete"), abordada).ok, true);
  assert.equal(codigo(() => pedir(el("lembrete"), lead({ etapa: "respondeu", abordadaEm: abordada.abordadaEm }))), "etapa");
  assert.equal(codigo(() => pedir(el("lembrete"), { ...abordada, lembreteEm: AGORA.toISOString() })), "etapa");
  assert.equal(codigo(() => pedir(el("lembrete"), abordada, { canal: "instagram" })), "etapa");
  assert.equal(codigo(() => pedir(el("lembrete"), { ...abordada, abordadaEm: "2026-10-21T12:00:00Z" })), "cedo");
  assert.equal(codigo(() => pedir(el("lembrete"), abordada, { dias: { lembrete: 3 } })), "cedo");
  // quem respondeu ao passo 1 não recebe o passo 2 como lembrete
  assert.equal(codigo(() => pedir(el("lembrete"), { ...abordada, ultimaDelaEm: "2026-10-20T15:00:00Z" })), "etapa");
  assert.equal(pedir(el("lembrete"), { ...abordada, ultimaDelaEm: "2026-10-20T13:00:00Z" }).ok, true);
  // o horário segura o de sexta até segunda
  const sexta = pedir(el("lembrete"), { ...abordada, abordadaEm: "2026-10-22T14:00:00Z" }, { agora: new Date("2026-10-24T15:00:00Z") });
  assert.equal(sexta.espera, "horario");
  assert.equal(sexta.ate.toISOString(), "2026-10-26T12:00:00.000Z");
});

test("resposta e segunda passam fora do horário, acima do teto e dentro do intervalo, e não contam no teto", () => {
  const noite = new Date("2026-10-21T23:00:00Z");
  const cheio = Array.from({ length: 30 }, () => ({ data: "2026-10-21", tipo: "abertura", em: noite.toISOString() }));
  const l = lead({ etapa: "respondeu", abordadaEm: "2026-10-20T14:00:00Z", ultimaDelaEm: "2026-10-21T14:00:00Z", print: { arquivo: "x.png" } });
  const extra = { agora: noite, envios: cheio, ultimoFrioEm: noite.toISOString() };
  assert.deepEqual(pedir(el("resposta", "Tá aqui", { ateMensagem: 1 }), l, extra), { ok: true, esperarMin: 0 });
  assert.deepEqual(pedir(el("segunda", "Sou desenvolvedor"), l, extra), { ok: true, esperarMin: 0 });
  assert.equal(codigo(() => pedir(el("segunda"), lead({ ...l, print: null }), extra)), "etapa");
  assert.equal(pedir(el("segunda"), lead({ ...l, print: null }), { ...extra, temLink: true }).ok, true);
  assert.equal(codigo(() => pedir(el("segunda"), lead({ ...l, etapa: "negociando" }), extra)), "etapa");
  assert.equal(pedir(el("segunda"), lead({ ...l, etapa: "abordada" }), extra).ok, true);
  // só para quem respondeu depois da abertura
  assert.equal(codigo(() => pedir(el("segunda"), lead({ ...l, ultimaDelaEm: null }), extra)), "etapa");
  assert.equal(codigo(() => pedir(el("segunda"), lead({ ...l, etapa: "abordada", ultimaDelaEm: "2026-10-20T13:00:00Z" }), extra)), "etapa");
  // a conversa pendente e a última mensagem nossa recente não seguram resposta nem segunda
  const conversa = { pendente: true, ultimaNossa: { ts: noite.getTime() - 1000, papel: "abertura", rodada: 1 } };
  assert.equal(pedir(el("resposta", "ok", { rodada: 2, ateMensagem: 1 }), l, { ...extra, conversa }).ok, true);
});

test("perdido, assumida e prévia recusam; segunda e resposta também", () => {
  assert.equal(codigo(() => pedir(el("resposta", "oi", { ateMensagem: 1 }), lead({ etapa: "perdido" }))), "etapa");
  assert.equal(codigo(() => pedir(el("resposta", "oi", { ateMensagem: 1 }), lead({ etapa: "respondeu", assumida: true }))), "assumida");
  assert.equal(codigo(() => pedir(el("abertura"), lead({ assumida: true }))), "assumida");
  assert.equal(codigo(() => pedir(el("previa", "oi"), lead({ etapa: "respondeu" }))), "etapa");
});

test("lead esperando o dono não recebe lembrete, follow-up nem segunda; resposta só se aprovada", () => {
  const esp = lead({ etapa: "respondeu", aguardandoDono: { tipo: "duvida", desde: LINK_TERCA }, print: { arquivo: "x.png" } });
  for (const tipo of ["lembrete", "follow-up", "segunda", "abertura"]) assert.equal(codigo(() => pedir(el(tipo), esp)), "aguardando-dono", tipo);
  assert.equal(codigo(() => pedir(el("resposta"), esp)), "aguardando-dono");
  assert.equal(pedir(el("resposta", "ok", { aprovado: true, ateMensagem: 1 }), esp).ok, true);
});

test("resposta recusada quando ela escreveu depois de ateMensagem; a 3ª seguida passa", () => {
  const l = lead({ etapa: "respondeu" });
  const e = el("resposta", "Oi", { ateMensagem: 1000 });
  assert.equal(codigo(() => pedir(el("resposta", "Oi"), l, { conversa: { ultimaDelaTs: 1000 } })), "entrada-invalida");
  assert.equal(pedir(e, l, { conversa: { ultimaDelaTs: 1000 } }).ok, true);
  assert.equal(codigo(() => pedir(e, l, { conversa: { ultimaDelaTs: 2000 } })), "ela-escreveu");
  assert.equal(codigo(() => pedir(e, l, { conversa: { ultimaDelaTs: 2000, recusasSeguidas: 1 } })), "ela-escreveu");
  assert.equal(pedir(e, l, { conversa: { ultimaDelaTs: 2000, recusasSeguidas: 2 } }).ok, true);
});

test("follow-up: no dia útil seguinte ao link, uma vez só", () => {
  const l = lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA, ultimaDelaEm: "2026-10-20T12:59:00Z" });
  assert.equal(pedir(el("follow-up", FOLLOW), l).ok, true);
  assert.equal(codigo(() => pedir(el("follow-up", FOLLOW), l, { agora: new Date("2026-10-20T19:00:00Z") })), "cedo");
  assert.equal(pedir(el("follow-up", FOLLOW), l, { agora: new Date("2026-10-21T22:00:00Z") }).espera, "horario");
  assert.equal(codigo(() => pedir(el("follow-up", FOLLOW), { ...l, followUpEm: AGORA.toISOString() })), "etapa");
});

test("follow-up de sexta sai na segunda", () => {
  const l = lead({ etapa: "viu-exemplo", exemploEm: "2026-10-23T19:00:00Z" });
  assert.equal(pedir(el("follow-up", FOLLOW), l, { agora: new Date("2026-10-24T15:00:00Z") }).espera, "horario");
  assert.equal(pedir(el("follow-up", FOLLOW), l, { agora: new Date("2026-10-26T12:00:00Z") }).ok, true);
});

test("follow-up recusado: outra etapa, ela escreveu depois do link, assumida, esperando o dono", () => {
  assert.equal(codigo(() => pedir(el("follow-up", FOLLOW), lead({ etapa: "negociando", exemploEm: LINK_TERCA }))), "etapa");
  assert.equal(codigo(() => pedir(el("follow-up", FOLLOW), lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA, ultimaDelaEm: "2026-10-20T16:00:00Z" }))), "etapa");
  assert.equal(codigo(() => pedir(el("follow-up", FOLLOW), lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA, assumida: true }))), "assumida");
  assert.equal(codigo(() => pedir(el("follow-up", FOLLOW), lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA, aguardandoDono: { tipo: "duvida" } }))), "aguardando-dono");
});

test("follow-up respeita teto e intervalo de quem conta", () => {
  const l = lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA });
  assert.equal(pedir(el("follow-up", FOLLOW), l, { ultimoFrioEm: "2026-10-21T14:58:00Z" }).espera, "intervalo");
  const depois = new Date("2026-10-21T15:02:00Z");
  assert.equal(pedir(el("follow-up", FOLLOW), l, { agora: depois, ultimoFrioEm: "2026-10-21T14:58:00Z" }).ok, true);
  const cheio = Array.from({ length: 30 }, () => ({ data: "2026-10-21", tipo: "abertura" }));
  assert.equal(pedir(el("follow-up", FOLLOW), l, { agora: depois, envios: [...cheio, { data: "2026-10-20", tipo: "abertura" }] }).espera, "teto");
});

test("lembrete e follow-up com mensagem dela sem resposta: quem responde é a conversa", () => {
  const abordada = lead({ etapa: "abordada", abordadaEm: "2026-10-20T14:00:00Z" });
  assert.equal(codigo(() => pedir(el("lembrete"), abordada, { conversa: { pendente: true } })), "pendente");
  const fu = lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA });
  assert.equal(codigo(() => pedir(el("follow-up", FOLLOW), fu, { conversa: { pendente: true } })), "pendente");
  assert.equal(pedir(el("abertura"), lead(), { conversa: { pendente: true } }).ok, true);
});

test("ja-enviada: abertura, lembrete ou follow-up repetidos de outra rodada em 20 h", () => {
  const l = lead();
  const nossa = (extra) => ({ ultimaNossa: { ts: AGORA.getTime() - 3600_000, papel: "abertura", rodada: 7, ...extra } });
  assert.equal(codigo(() => pedir(el("abertura", "Oi", { rodada: 8 }), l, { conversa: nossa() })), "ja-enviada");
  // a mesma rodada, mensagem velha (20 h) ou sem papel (dono na mão) passam
  assert.equal(pedir(el("abertura", "Oi", { rodada: 7 }), l, { conversa: nossa() }).ok, true);
  assert.equal(pedir(el("abertura", "Oi", { rodada: 8 }), l, { conversa: nossa({ ts: AGORA.getTime() - 20 * 3600_000 }) }).ok, true);
  assert.equal(pedir(el("abertura", "Oi", { rodada: 8 }), l, { conversa: nossa({ papel: null }) }).ok, true);
  assert.equal(pedir(el("abertura", "Oi", { rodada: 8 }), l, { conversa: { ultimaNossa: null } }).ok, true);
});
