// Port de test/comandos.test.mjs e test/estado.test.mjs do sistema antigo de prospecção: o envelope
// `estado.conversas` saiu, cada função recebe o lead. Dados todos falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANTES_DO_PIX, COLUNAS, ETAPAS, ETAPAS_LIVRES, ROTULO_DA_ETAPA, TIPOS_ENVIO,
  anotar, assumir, colunaDoLead, conferir, confirmarCall, confirmarPix, detectarAssumida, devidoLembrete, devolver,
  enviosQueContamHoje, hashDoTexto, marcar, marcarCliente, marcarEntregue, marcarPerdido, modeloDoFollowUp, motivoSemFollowUp, pediuParaParar, previa, registrar, tetoDoDia,
} from "./etapas.mjs";

// 2026-10-21 é quarta. 15:00Z = 12:00 em SP.
const AGORA = new Date("2026-10-21T15:00:00Z");
const TETO = { primeiroDia: 20, diario: 30 };

function lead(extra = {}) {
  return {
    id: "l1", nome: "Loja Exemplo", telefone: "+5551999990001", cidade: "Cidade Exemplo",
    grupo: "sem-site", etapa: "fila", motivoPerda: null,
    precoAtual: null, assumida: false, aguardandoDono: null, abordadaEm: null,
    lembreteEm: null, enviadasPelaIA: [], notas: "", ...extra,
  };
}

// O que `registrar` guarda de um texto mandado pela IA.
const ia = (texto) => ({ hash: hashDoTexto(texto), versao: texto.toLowerCase().trim().replace(/\s+/g, " ") });

const codigo = (fn) => {
  try { fn(); } catch (e) { return e.code; }
  return null;
};

test("constantes da máquina de estados", () => {
  assert.deepEqual(ETAPAS, ["fila", "abordada", "respondeu", "viu-exemplo", "viu-print", "negociando", "call", "entrada-paga", "entregue", "perdido"]);
  assert.deepEqual(ETAPAS_LIVRES, ["respondeu", "viu-exemplo", "viu-print", "negociando", "call", "perdido"]);
  assert.deepEqual(ANTES_DO_PIX, ["respondeu", "viu-exemplo", "viu-print", "negociando", "call"]);
  assert.deepEqual(TIPOS_ENVIO, ["abertura", "lembrete", "follow-up", "previa", "resposta", "segunda"]);
  assert.deepEqual(COLUNAS.map((c) => c.id), ["fila", "abordado", "interessado", "cliente", "perdido"]);
  for (const e of ETAPAS) assert.equal(typeof ROTULO_DA_ETAPA[e], "string", e);
  assert.equal(ROTULO_DA_ETAPA["viu-exemplo"], "viu o exemplo");
});

test("devolver e assumir mexem só em assumida", () => {
  const l = lead({ assumida: true });
  devolver(l);
  assert.equal(l.assumida, false);
  assumir(l);
  assert.equal(l.assumida, true);
});

test("devolver com a leitura atual aprende as mensagens do dono e conferir não reassume", () => {
  const l = lead({ etapa: "respondeu", assumida: true, enviadasPelaIA: [ia("oi, tudo bem?")] });
  const lidas = [
    { de: "eu", texto: "Oi, tudo bem?" },
    { de: "ela", texto: "quem é?" },
    { de: "eu", texto: "Aqui é o dono mesmo" },
    { de: "ela", texto: "ah ok, manda o link" },
  ];
  devolver(l, lidas);
  assert.equal(l.assumida, false);
  assert.deepEqual(l.enviadasPelaIA, [ia("oi, tudo bem?"), ia("Aqui é o dono mesmo")]);
  const r = conferir(l, lidas);
  assert.equal(r.assumida, false);
  assert.deepEqual(r.novasDela, ["ah ok, manda o link"]);
  // mensagem nova do dono depois do devolve volta a assumir
  assert.equal(conferir(l, [...lidas, { de: "eu", texto: "deixa comigo" }]).assumida, true);
  assert.equal(codigo(() => devolver(l, "x")), "entrada-invalida");
});

test("registrar abertura: conta no teto, fila -> abordada, guarda o texto", () => {
  const l = lead();
  const envio = registrar(l, "abertura", "Oi,  tudo bem?", AGORA);
  assert.equal(l.etapa, "abordada");
  assert.equal(l.abordadaEm, AGORA.toISOString());
  assert.deepEqual(l.enviadasPelaIA, [ia("oi, tudo bem?")]);
  assert.deepEqual(envio, { data: "2026-10-21", tipo: "abertura" });
  assert.equal(enviosQueContamHoje([envio], AGORA), 1);
});

test("registrar abertura fora da fila é recusado (nada de abrir duas vezes)", () => {
  const l = lead({ etapa: "abordada" });
  assert.equal(codigo(() => registrar(l, "abertura", "Oi", AGORA)), "etapa");
  assert.deepEqual(l.enviadasPelaIA, []);
});

test("registrar lembrete só uma vez e só em abordada", () => {
  const l = lead({ etapa: "abordada", abordadaEm: "2026-10-17T15:00:00Z" });
  registrar(l, "lembrete", "Oi! Vocês desistiram da ideia de ter um site?", AGORA);
  assert.equal(l.lembreteEm, AGORA.toISOString());
  assert.equal(codigo(() => registrar(l, "lembrete", "de novo", AGORA)), "etapa");
  const r = lead({ etapa: "respondeu" });
  assert.equal(codigo(() => registrar(r, "lembrete", "x", AGORA)), "etapa");
});

test("registrar resposta não conta no teto e não muda a etapa", () => {
  const l = lead({ etapa: "respondeu" });
  const envio = registrar(l, "resposta", "Tá aqui o link", AGORA);
  assert.equal(l.etapa, "respondeu");
  assert.equal(l.enviadasPelaIA.length, 1);
  assert.deepEqual(envio, { data: "2026-10-21", tipo: "resposta" });
  assert.equal(enviosQueContamHoje([envio], AGORA), 0);
});

test("registrar recusa texto vazio, tipo inválido e conversa perdida", () => {
  const l = lead({ etapa: "respondeu" });
  const p = lead({ id: "p", etapa: "perdido" });
  assert.equal(codigo(() => registrar(l, "resposta", "   ", AGORA)), "entrada-invalida");
  assert.equal(codigo(() => registrar(l, "spam", "x", AGORA)), "entrada-invalida");
  assert.equal(codigo(() => registrar(p, "resposta", "x", AGORA)), "etapa");
  assert.deepEqual(l.enviadasPelaIA, []);
  assert.deepEqual(p.enviadasPelaIA, []);
});

test("marcar: etapas livres passam; perdido exige motivo", () => {
  const l = lead({ etapa: "abordada" });
  marcar(l, "respondeu");
  assert.equal(l.etapa, "respondeu");
  assert.equal(codigo(() => marcar(l, "perdido")), "entrada-invalida");
  marcar(l, "perdido", "pediu para parar");
  assert.equal(l.etapa, "perdido");
  assert.equal(l.motivoPerda, "pediu para parar");
});

test("marcar recusa entrada-paga, entregue, fila, abordada e etapa inventada", () => {
  const l = lead({ etapa: "negociando" });
  for (const etapa of ["entrada-paga", "entregue", "fila", "abordada", "fechado"]) {
    assert.equal(codigo(() => marcar(l, etapa)), "entrada-invalida", etapa);
  }
  assert.equal(l.etapa, "negociando");
});

test("perdido é final: marcar não tira de perdido", () => {
  const l = lead({ etapa: "perdido", motivoPerda: "pediu para parar" });
  assert.equal(codigo(() => marcar(l, "respondeu")), "etapa");
});

test("confirmarPix entrada: só com preço combinado; vira entrada-paga e limpa a espera", () => {
  const sem = lead({ etapa: "negociando" });
  assert.equal(codigo(() => confirmarPix(sem, "entrada", AGORA)), "preco");
  const l = lead({
    etapa: "negociando", precoAtual: 847,
    aguardandoDono: { tipo: "pix-entrada", desde: AGORA.toISOString() },
  });
  confirmarPix(l, "entrada", AGORA);
  assert.equal(l.etapa, "entrada-paga");
  assert.equal(l.aguardandoDono, null);
  assert.match(l.notas, /entrada de R\$ 423,50 confirmada pelo dono/);
});

test("confirmarPix final só depois da entrada; vira entregue", () => {
  const l = lead({ etapa: "negociando", precoAtual: 997 });
  assert.equal(codigo(() => confirmarPix(l, "final", AGORA)), "etapa");
  confirmarPix(l, "entrada", AGORA);
  confirmarPix(l, "final", AGORA);
  assert.equal(l.etapa, "entregue");
  assert.equal(codigo(() => confirmarPix(l, "meio", AGORA)), "entrada-invalida");
});

test("confirmarPix recusa perdido e fila", () => {
  for (const etapa of ["perdido", "fila", "abordada"]) {
    const l = lead({ etapa, precoAtual: 997 });
    assert.equal(codigo(() => confirmarPix(l, "entrada", AGORA)), "etapa", etapa);
  }
});

test("confirmarCall: etapa call, nota com o horário, limpa a espera", () => {
  const l = lead({ etapa: "negociando", aguardandoDono: { tipo: "call", desde: "x" } });
  confirmarCall(l, "quinta 14h", AGORA);
  assert.equal(l.etapa, "call");
  assert.equal(l.aguardandoDono, null);
  assert.match(l.notas, /call confirmada: quinta 14h/);
  assert.equal(codigo(() => confirmarCall(l, " ", AGORA)), "entrada-invalida");
  assert.equal(codigo(() => confirmarCall(lead({ etapa: "perdido" }), "quinta", AGORA)), "etapa");
});

test("anotar acrescenta linha datada", () => {
  const l = lead();
  anotar(l, "viu o exemplo", AGORA);
  anotar(l, "dono é o Paulo", AGORA);
  assert.equal(l.notas, "2026-10-21: viu o exemplo\n2026-10-21: dono é o Paulo");
  assert.equal(codigo(() => anotar(l, " ", AGORA)), "entrada-invalida");
});

test("conferir marca assumida quando há mensagem minha que a IA não mandou", () => {
  const l = lead({ etapa: "respondeu", enviadasPelaIA: [ia("oi, tudo bem?")] });
  const r = conferir(l, [
    { de: "eu", texto: "Oi, tudo bem?" },
    { de: "ela", texto: "quem é?" },
    { de: "eu", texto: "Aqui é o dono, pode falar comigo" },
  ]);
  assert.equal(r.assumida, true);
  assert.equal(l.assumida, true);
  assert.deepEqual(r.novasDela, []);
});

test("conferir: envio do servidor sem registro é registrado, não vira assumida", () => {
  const l = lead({ etapa: "respondeu", enviadasPelaIA: [] });
  const r = conferir(l, [
    { de: "eu", texto: "Oi, tudo bem? Aqui é a Lia.", peloServidor: true },
    { de: "ela", texto: "oi" },
  ]);
  assert.equal(r.assumida, false);
  assert.deepEqual(r.semRegistro, ["Oi, tudo bem? Aqui é a Lia."]);
  assert.deepEqual(r.novasDela, ["oi"]);
  assert.deepEqual(l.enviadasPelaIA, [ia("oi, tudo bem? aqui é a lia.")]);
});

test("conferir: mensagem minha que não passou pelo servidor continua sendo assumida", () => {
  const l = lead({ etapa: "respondeu", enviadasPelaIA: [] });
  const r = conferir(l, [{ de: "eu", texto: "Opa! Trabalho com site" }]);
  assert.equal(r.assumida, true);
  assert.deepEqual(r.semRegistro, []);
});

test("conferir devolve as mensagens dela depois da última minha e pega pedido para parar", () => {
  const l = lead({ etapa: "abordada", enviadasPelaIA: [ia("oi, tudo bem?")] });
  const r = conferir(l, [
    { de: "eu", texto: "Oi, tudo bem?" },
    { de: "ela", texto: "oi" },
    { de: "ela", texto: "para de mandar mensagem" },
  ]);
  assert.equal(r.assumida, false);
  assert.equal(r.pediuParaParar, true);
  assert.deepEqual(r.novasDela, ["oi", "para de mandar mensagem"]);
  assert.equal(l.etapa, "perdido");
  assert.equal(l.motivoPerda, "pediu para parar");
});

test("conferir recusa formato errado", () => {
  const l = lead();
  assert.equal(codigo(() => conferir(l, { de: "eu" })), "entrada-invalida");
  assert.equal(codigo(() => conferir(l, [{ de: "x", texto: "a" }])), "entrada-invalida");
});

// Follow-up de quem recebeu o link do exemplo e não escreveu mais. AGORA é quarta 12h; o link saiu na terça 10h (13:00Z).
const LINK_TERCA = "2026-10-20T13:00:00Z";
const FOLLOW = "Oi! Conseguiu dar uma olhada no site de exemplo?\n\nAtrapalharia se eu montasse uma prévia com as fotos da Loja Exemplo pra você ver como ficaria?";

test("marcar viu-exemplo guarda quando o link saiu, só na primeira vez", () => {
  const l = lead({ etapa: "respondeu" });
  marcar(l, "viu-exemplo", "", AGORA);
  assert.equal(l.exemploEm, AGORA.toISOString());
  marcar(l, "viu-exemplo", "", new Date("2026-10-22T15:00:00Z"));
  assert.equal(l.exemploEm, AGORA.toISOString());
});

test("conferir guarda quando ela escreveu por último", () => {
  const l = lead({ etapa: "viu-exemplo", enviadasPelaIA: [ia("tá aqui o link")] });
  conferir(l, [{ de: "eu", texto: "Tá aqui o link" }], AGORA);
  assert.equal(l.ultimaDelaEm ?? null, null);
  conferir(l, [{ de: "eu", texto: "Tá aqui o link" }, { de: "ela", texto: "vou ver" }], AGORA);
  assert.equal(l.ultimaDelaEm, AGORA.toISOString());
});

// Só as linhas do `registrar` do teste antigo "follow-up: no dia útil seguinte ao link..." (as de liberarEnvio vão para a 2a).
test("follow-up pelo registrar: cedo no dia do link, uma vez só, conta no teto", () => {
  const l = lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA, ultimaDelaEm: "2026-10-20T12:59:00Z" });
  assert.equal(motivoSemFollowUp(l, AGORA), null);
  assert.equal(codigo(() => registrar(l, "follow-up", FOLLOW, new Date("2026-10-20T19:00:00Z"))), "cedo");
  const envio = registrar(l, "follow-up", FOLLOW, AGORA);
  assert.equal(l.followUpEm, AGORA.toISOString());
  assert.equal(l.etapa, "viu-exemplo");
  assert.equal(enviosQueContamHoje([envio], AGORA), 1);
  assert.equal(codigo(() => registrar(l, "follow-up", FOLLOW, AGORA)), "etapa");
});

test("follow-up recusado: outra etapa, ela escreveu depois do link, esperando o dono", () => {
  const neg = lead({ id: "neg", etapa: "negociando", exemploEm: LINK_TERCA });
  const falou = lead({ id: "falou", etapa: "viu-exemplo", exemploEm: LINK_TERCA, ultimaDelaEm: "2026-10-20T16:00:00Z" });
  const esp = lead({ id: "esp", etapa: "viu-exemplo", exemploEm: LINK_TERCA, aguardandoDono: { tipo: "duvida", desde: LINK_TERCA } });
  assert.equal(codigo(() => registrar(neg, "follow-up", FOLLOW, AGORA)), "etapa");
  assert.equal(codigo(() => registrar(falou, "follow-up", FOLLOW, AGORA)), "etapa");
  assert.equal(codigo(() => registrar(esp, "follow-up", FOLLOW, AGORA)), "etapa");
});

test("follow-up de quem viu o print: conta do printEm, um só, e escreveu depois do print não recebe", () => {
  const l = lead({ etapa: "viu-print", printEm: LINK_TERCA });
  assert.equal(modeloDoFollowUp(l), "follow-up-print");
  assert.equal(modeloDoFollowUp(lead({ etapa: "viu-exemplo" })), "follow-up");
  assert.equal(motivoSemFollowUp(l, new Date("2026-10-20T19:00:00Z")), "cedo");
  assert.equal(motivoSemFollowUp(l, AGORA), null);
  registrar(l, "follow-up", FOLLOW, AGORA);
  assert.equal(l.etapa, "viu-print");
  assert.equal(motivoSemFollowUp(l, AGORA), "etapa");
  const falou = lead({ etapa: "viu-print", printEm: LINK_TERCA, ultimaDelaEm: "2026-10-20T16:00:00Z" });
  assert.equal(motivoSemFollowUp(falou, AGORA), "etapa");
  assert.equal(motivoSemFollowUp(lead({ etapa: "abordada", printEm: LINK_TERCA }), AGORA), "etapa");
  assert.equal(motivoSemFollowUp(lead({ etapa: "viu-print" }), AGORA), "etapa"); // importado, sem data do print
});

test("previa: aceita, publicada, enviada", () => {
  const l = lead({ etapa: "viu-exemplo", exemploEm: LINK_TERCA, followUpEm: LINK_TERCA });
  assert.equal(codigo(() => previa(l, ["publicada", "loja-7k2q", "https://loja-7k2q.pages.dev"], AGORA)), "etapa");
  previa(l, ["aceita"], AGORA);
  assert.equal(l.previa.aceitaEm, AGORA.toISOString());
  assert.equal(l.previa.publicadaEm, null);
  assert.equal(codigo(() => previa(l, ["enviada"], AGORA)), "etapa");
  assert.equal(codigo(() => previa(l, ["publicada", "Loja X", "https://a.pages.dev"], AGORA)), "entrada-invalida");
  assert.equal(codigo(() => previa(l, ["publicada", "loja-7k2q", "loja"], AGORA)), "entrada-invalida");
  previa(l, ["publicada", "loja-7k2q", "https://loja-7k2q.pages.dev"], AGORA);
  assert.equal(l.previa.publicadaEm, AGORA.toISOString());
  assert.equal(l.previa.projeto, "loja-7k2q");
  previa(l, ["enviada"], AGORA);
  assert.equal(l.previa.enviadaEm, AGORA.toISOString());
  assert.equal(codigo(() => previa(l, ["feita"], AGORA)), "entrada-invalida");
  const p = lead({ etapa: "perdido" });
  assert.equal(codigo(() => previa(p, ["aceita"], AGORA)), "etapa");
});

test("previa falhou fica para o dono; aceita de novo rearma", () => {
  const l = lead({ etapa: "viu-exemplo" });
  previa(l, ["aceita"], AGORA);
  assert.equal(codigo(() => previa(l, ["falhou"], AGORA)), "entrada-invalida");
  previa(l, ["falhou", "wrangler", "sem", "token"], AGORA);
  assert.deepEqual(l.previa.falhou, { em: AGORA.toISOString(), motivo: "wrangler sem token" });
  previa(l, ["aceita"], AGORA);
  assert.equal(l.previa.falhou, null);
});

// Só as linhas do `registrar` do teste antigo "pode-enviar previa..." (as de liberarEnvio vão para a 2a).
test("registrar previa: só publicada e não enviada, sem contar no teto", () => {
  const l = lead({ etapa: "viu-exemplo" });
  const LINK = "Tá aqui a prévia da Loja Exemplo: https://loja-7k2q.pages.dev";
  assert.equal(codigo(() => registrar(l, "previa", LINK, AGORA)), "etapa");
  previa(l, ["aceita"], AGORA);
  assert.equal(codigo(() => registrar(l, "previa", LINK, AGORA)), "etapa");
  previa(l, ["publicada", "loja-7k2q", "https://loja-7k2q.pages.dev"], AGORA);
  const envio = registrar(l, "previa", LINK, AGORA);
  assert.equal(enviosQueContamHoje([envio], AGORA), 0);
  previa(l, ["enviada"], AGORA);
  assert.equal(codigo(() => registrar(l, "previa", LINK, AGORA)), "etapa");
});

test("segunda só sai para quem respondeu, com print ou link, e leva a viu-print", () => {
  const l = lead({ id: "p", etapa: "respondeu", print: null, abordadaEm: "2026-10-20T14:00:00.000Z", ultimaDelaEm: "2026-10-21T14:00:00.000Z" });
  assert.equal(codigo(() => registrar(l, "segunda", "oi", AGORA)), "etapa");
  assert.equal(codigo(() => registrar(l, "segunda", "oi", AGORA, { temLink: true })), null);
  const m = lead({ id: "q", etapa: "abordada", abordadaEm: "2026-10-20T14:00:00.000Z", print: { arquivo: "x.png", geradoEm: AGORA.toISOString() } });
  assert.equal(codigo(() => registrar(m, "segunda", "oi", AGORA)), "etapa");
  m.ultimaDelaEm = "2026-10-21T14:00:00.000Z";
  const envio = registrar(m, "segunda", "oi", AGORA);
  assert.equal(m.etapa, "viu-print");
  assert.equal(m.printEm, AGORA.toISOString());
  assert.equal(enviosQueContamHoje([envio], AGORA), 0);
});

test("segunda não sai de etapa fora de respondeu/abordada", () => {
  const l = lead({ id: "p", etapa: "negociando", print: { arquivo: "x.png", geradoEm: "y" } });
  assert.equal(codigo(() => registrar(l, "segunda", "oi", AGORA)), "etapa");
});

test("lembrete de conversa com print grava printEm e marca viu-print", () => {
  const l = lead({ id: "v", etapa: "abordada", abordadaEm: "2026-10-17T15:00:00Z", print: { arquivo: "x.png", geradoEm: "y" } });
  registrar(l, "lembrete", "oi de novo", AGORA);
  assert.equal(l.etapa, "viu-print");
  assert.equal(l.printEm, AGORA.toISOString());
});

// Port de test/estado.test.mjs

test("teto conta só o dia de SP e só abertura/lembrete", () => {
  const envios = [
    ...Array.from({ length: 29 }, () => ({ data: "2026-10-21", tipo: "abertura" })),
    { data: "2026-10-20", tipo: "abertura" },
  ];
  const agora = new Date("2026-10-21T15:00:00Z");
  assert.equal(enviosQueContamHoje(envios, agora), 29);
  assert.equal(tetoDoDia(envios, agora, TETO), 30);
  envios.push({ data: "2026-10-21", tipo: "lembrete" });
  assert.equal(enviosQueContamHoje(envios, agora), 30);
});

test("registrar empurra em enviadasPelaIA, devolve o envio e marca datas", () => {
  const l = lead();
  const agora = new Date("2026-10-21T15:00:00Z");
  const envio = registrar(l, "abertura", "Oi,  Tudo bem? ", agora);
  assert.deepEqual(envio, { data: "2026-10-21", tipo: "abertura" });
  assert.deepEqual(l.enviadasPelaIA, [ia("oi, tudo bem?")]);
  assert.equal(l.abordadaEm, agora.toISOString());
  assert.equal(l.lembreteEm, null);
  registrar(l, "lembrete", "Lembrete", agora);
  assert.equal(l.lembreteEm, agora.toISOString());
});

test("devidoLembrete sem dias vale 1 dia (padrão da config)", () => {
  const l = lead({ etapa: "abordada", abordadaEm: "2026-10-20T15:00:00.000Z" });
  assert.equal(devidoLembrete(l, new Date("2026-10-21T14:59:00Z"), { canal: "whatsapp" }), false);
  assert.equal(devidoLembrete(l, new Date("2026-10-21T15:00:00Z"), { canal: "whatsapp" }), true);
});

test("lembrete só depois de 3 dias e uma vez", () => {
  const base = { etapa: "abordada", abordadaEm: "2026-10-18T13:00:00.000Z" };
  const mk = (extra) => lead({ ...base, ...extra });
  const wa = { canal: "whatsapp", dias: 3 };
  const antes = new Date("2026-10-21T12:59:00Z");
  const depois = new Date("2026-10-21T13:00:00Z");
  assert.equal(devidoLembrete(mk({}), antes, wa), false);
  assert.equal(devidoLembrete(mk({}), depois, wa), true);
  assert.equal(devidoLembrete(mk({ lembreteEm: "2026-10-21T13:00:00.000Z" }), depois, wa), false);
  assert.equal(devidoLembrete(mk({ assumida: true }), depois, wa), false);
  assert.equal(devidoLembrete(mk({ etapa: "respondeu" }), depois, wa), false);
});

test("mensagem minha que a IA não mandou = o dono assumiu", () => {
  const l = { enviadasPelaIA: [ia("oi, tudo bem? eu sou a lia")] };
  assert.equal(detectarAssumida(l, ["Oi, tudo bem?  Eu sou a Lia"]), false);
  assert.equal(detectarAssumida(l, ["Oi, tudo bem? Eu sou a Lia", "deixa comigo"]), true);
});

test("pedido para parar", () => {
  for (const t of [
    "para de me mandar mensagem", "Não quero", "me tira dessa lista", "vou bloquear",
    "Pode parar de mandar mensagem", "Não quero, obrigado", "não quero mais", "sai fora", "Sai!",
    "para de me incomodar", "não me mande mais nada", "remove meu número", "PARA", "chega de mensagem",
  ]) assert.equal(pediuParaParar(t), true, t);
  for (const t of [
    "pode mandar", "não, manda o link", "quanto custa?", "dá para de repente mudar a cor?",
    "não quero pagar 997", "não quero site com loja virtual", "vou parar pra almoçar e te respondo",
    "sai mais barato?", "para quando fica pronto?",
    "fique à vontade para enviar referências ou dúvidas!",
    "para enviar a foto é só clicar na câmera",
  ]) assert.equal(pediuParaParar(t), false, t);
});

test("teto do dia: 20 no primeiro dia de envios, 30 depois", () => {
  const agora = new Date("2026-10-23T15:00:00Z");
  assert.equal(tetoDoDia([], agora, TETO), 20);
  const hoje = Array.from({ length: 20 }, () => ({ data: "2026-10-23", tipo: "abertura" }));
  assert.equal(tetoDoDia(hoje, agora, TETO), 20);
  assert.equal(enviosQueContamHoje(hoje, agora) >= tetoDoDia(hoje, agora, TETO), true);
  assert.equal(tetoDoDia([{ data: "2026-10-22", tipo: "abertura" }], agora, TETO), 30);
  assert.equal(tetoDoDia([{ data: "2026-10-22", tipo: "resposta" }], agora, TETO), 20);
  assert.equal(tetoDoDia([], agora, { primeiroDia: 10, diario: 15 }), 10);
});

test("detectarAssumida tolera mensagem da IA cortada, com negrito ou com prévia de link", () => {
  const longa = "Tá aqui: https://loja-exemplo.pages.dev. É um exemplo. O de vocês teria os móveis, as fotos e o WhatsApp da Loja Exemplo. O que te chamou mais atenção?";
  const l = lead({ enviadasPelaIA: [ia(longa)] });
  assert.equal(detectarAssumida(l, ["Tá aqui: https://loja-exemplo.pages.dev. É um exemplo. O de vocês teria os... Ler mais"]), false);
  assert.equal(detectarAssumida(l, ["loja-exemplo.pages.dev Loja Exemplo Planejados " + longa]), false);
  assert.equal(detectarAssumida(l, ["Tá aqui: *https://loja-exemplo.pages.dev*. É um exemplo. O de vocês teria os móveis, as fotos e o WhatsApp da Loja Exemplo. O que te chamou mais atenção?"]), false);
  assert.equal(detectarAssumida(l, ["Tá aqui"]), true);
  assert.equal(detectarAssumida(l, ["oi, aqui é o dono"]), true);
});

test("detectarAssumida: mensagem do servidor nunca é assumida; mensagem dela não conta", () => {
  const l = lead();
  assert.equal(detectarAssumida(l, [{ de: "eu", texto: "qualquer coisa", peloServidor: true }]), false);
  assert.equal(detectarAssumida(l, [{ de: "ela", texto: "qualquer coisa" }]), false);
  assert.equal(detectarAssumida(l, [{ de: "eu", texto: "qualquer coisa" }]), true);
});

test("marcarPerdido", () => {
  const l = lead();
  marcarPerdido(l, "sem interesse");
  assert.equal(l.etapa, "perdido");
  assert.equal(l.motivoPerda, "sem interesse");
});

// Testes novos

test("colunaDoLead segue a tabela da spec", () => {
  assert.equal(colunaDoLead(lead({ etapa: "viu-print", respostaDe: null })), "abordado");
  assert.equal(colunaDoLead(lead({ etapa: "viu-print", respostaDe: "automatica" })), "abordado");
  assert.equal(colunaDoLead(lead({ etapa: "viu-print", respostaDe: "gente" })), "interessado");
  for (const e of ["respondeu", "viu-exemplo", "negociando", "call"]) assert.equal(colunaDoLead(lead({ etapa: e })), "interessado");
  for (const e of ["entrada-paga", "entregue"]) assert.equal(colunaDoLead(lead({ etapa: e })), "cliente");
  assert.equal(colunaDoLead(lead({ etapa: "fila" })), "fila");
  assert.equal(colunaDoLead(lead({ etapa: "abordada" })), "abordado");
  assert.equal(colunaDoLead(lead({ etapa: "perdido" })), "perdido");
});

test("enviadasPelaIA guarda hash e versão, nunca o texto cru além da versão normalizada", () => {
  const l = lead(); registrar(l, "abertura", "Oi, tudo bem?", AGORA);
  assert.deepEqual(l.enviadasPelaIA, [{ hash: hashDoTexto("oi, tudo bem?"), versao: "oi, tudo bem?" }]);
  assert.match(hashDoTexto("oi"), /^[0-9a-f]{32}$/);
});

test("devidoLembrete é o port exato: resposta dela não tira o lembrete (M-c)", () => {
  const l = lead({ etapa: "abordada", abordadaEm: "2026-10-17T15:00:00Z", ultimaDelaEm: "2026-10-18T15:00:00Z" });
  assert.equal(devidoLembrete(l, AGORA, { canal: "whatsapp" }), true);
  assert.equal(devidoLembrete(l, AGORA, { canal: "instagram" }), false);
});

test("marcarCliente: sem preço passa, com preço grava, e limpa a espera; etapa errada recusa", () => {
  const a = lead({ etapa: "negociando", aguardandoDono: { tipo: "interesse", motivo: "fechar" } });
  marcarCliente(a, {}, AGORA);
  assert.equal(a.etapa, "entrada-paga");
  assert.equal(a.precoAtual, null);
  assert.equal(a.aguardandoDono, null);
  const b = lead({ etapa: "call" });
  marcarCliente(b, { preco: 847 }, AGORA);
  assert.equal(b.precoAtual, 847);
  for (const preco of [0, -1, "abc", NaN]) assert.throws(() => marcarCliente(lead({ etapa: "abordada" }), { preco }, AGORA), { code: "preco" });
  for (const etapa of ["fila", "perdido", "entrada-paga", "entregue"]) assert.throws(() => marcarCliente(lead({ etapa }), {}, AGORA), { code: "etapa" }, etapa);
  assert.throws(() => marcarEntregue(lead({ etapa: "negociando" }), AGORA), { code: "etapa" });
  const c = lead({ etapa: "entrada-paga" });
  marcarEntregue(c, AGORA);
  assert.equal(c.etapa, "entregue");
});
