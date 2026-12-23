// O progresso do card: só trabalho feito, nunca diminui, 100 só com a PR pronta; a frase do agora, o modo e a contagem.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PESOS, caminhoDoCard, contagemDosCards, emAndamento, modoDoCard, progressoDoCard, proximasEtapas } from "./progresso.mjs";

import { seguinte } from "./etapas.mjs";
import { motivoDaEspera } from "./lugar.mjs";

const LIGADAS = { grill: true, produto: true, design: true, dev: true, qa: true, review: true, seguranca: false };
const card = (o = {}) => ({ numero: 1, nivel: "normal", tamanho: "medio", tipo: "feature", tela: false, estado: "fazendo", etapa: "dev", subcard: 0, pr: null, ...o });
const ev = (tipo, dados = {}) => ({ tipo, dados });
const etapa = (e) => ev("etapa", { etapa: e, nova: true });
const lote = (de, ate, total) => ev("entregas", { de, ate, total });
const ver = (c, eventos, o = {}) => progressoDoCard({ card: c, eventos, ligadas: LIGADAS, partes: 4, ...o });
// A ordem que vem: o Review e a Segurança juntos, depois o QA.
const ordemNova = (c, ligadas) => {
  if (c.etapa === "dev") return ["review", "seguranca"];
  if (c.etapa === "review" || c.etapa === "seguranca") return "qa";
  if (c.etapa === "qa") return "pr";
  return seguinte(c, ligadas);
};

test("o caminho sai da função da ordem: a de hoje, a rápida e a nova com duas etapas juntas", () => {
  assert.deepEqual(caminhoDoCard(card(), LIGADAS), [["grill"], ["produto"], ["aprovacao"], ["dev"], ["review"], ["qa"], ["pr"]]);
  assert.deepEqual(caminhoDoCard(card(), { ...LIGADAS, seguranca: true }).slice(3), [["dev"], ["review", "seguranca"], ["qa"], ["pr"]]);
  assert.deepEqual(caminhoDoCard(card({ nivel: "rapida" }), LIGADAS), [["grill"], ["dev"], ["review"], ["pr"]]);
  assert.deepEqual(caminhoDoCard(card({ tela: true }), { ...LIGADAS, qa: false }).flat(), ["grill", "produto", "design", "aprovacao", "dev", "review", "pr"]);
  assert.deepEqual(caminhoDoCard(card(), LIGADAS, ordemNova), [["grill"], ["produto"], ["aprovacao"], ["dev"], ["review", "seguranca"], ["qa"], ["pr"]]);
  assert.deepEqual(caminhoDoCard(card(), LIGADAS, () => "dev").flat(), ["grill", "dev", "pr"], "ordem que dá volta não prende");
});

test("a dupla da revisão: o seguinte diz só o Review, e a Segurança entra junto quando o card precisa dela", () => {
  const deLa = {
    seguinte: (c, l) => (c.etapa === "dev" ? "review" : c.etapa === "review" || c.etapa === "seguranca" ? "qa" : c.etapa === "qa" ? "pr" : seguinte(c, l)),
    DA_REVISAO: ["review", "seguranca"], precisa: (c, e) => e !== "seguranca" || c.nivel === "cuidadosa",
  };
  const proxima = (c, l) => proximasEtapas(c, l, deLa);
  assert.deepEqual(caminhoDoCard(card({ nivel: "cuidadosa" }), LIGADAS, proxima).slice(3), [["dev"], ["review", "seguranca"], ["qa"], ["pr"]]);
  assert.deepEqual(caminhoDoCard(card(), LIGADAS, proxima).slice(3), [["dev"], ["review"], ["qa"], ["pr"]]);
});

test("anda pelas etapas e pelos tickets; o relógio não muda nada; 100 só com a PR pronta", () => {
  const passos = [[etapa("grill"), "grill"], [ev("concluida", { etapa: "grill" })], [etapa("produto"), "produto"], [ev("concluida", { etapa: "produto" })], [etapa("dev"), "dev"],
    [lote(0, 1, 4)], [lote(1, 3, 4)], [lote(3, 4, 4)], [etapa("qa"), "qa"], [ev("qa")], [etapa("review"), "review"], [ev("review")]];
  const lidos = [], pcts = [];
  let agora = "grill";
  for (const [e, muda] of passos) { lidos.push(e); agora = muda ?? agora; pcts.push(ver(card({ etapa: agora }), lidos).pct); }
  assert.equal(pcts[0], 0);
  assert.deepEqual(pcts, [...pcts].sort((a, b) => a - b));
  assert.ok(pcts[5] > pcts[4] && pcts[6] > pcts[5] && pcts[9] > pcts[8] && pcts[11] > pcts[10], pcts.join());
  assert.ok(pcts.at(-1) < 100);
  assert.equal(ver(card({ etapa: "pr" }), lidos).pct, pcts.at(-1), "abrindo a PR ainda não é 100");
  for (const estado of ["pr-pronta", "conferir", "feito"]) assert.equal(ver(card({ estado, etapa: "review" }), lidos).pct, 100, estado);
});

test("devolvido pela revisão: fica onde estava, com corrigindo; a checagem vermelha do próprio Dev não é correção", () => {
  const ate = [ev("concluida", { etapa: "grill" }), ev("concluida", { etapa: "produto" }), etapa("dev"), lote(0, 4, 4), etapa("qa"), ev("qa"), etapa("review")];
  const antes = ver(card({ etapa: "review" }), ate);
  assert.equal(antes.corrigindo, false);
  const volta = [...ate, ev("barrou", { etapa: "review", barrou: true }), ev("volta", { origem: "review" })];
  const depois = ver(card({ etapa: "dev", subcard: 3 }), volta);
  assert.deepEqual(depois, { pct: antes.pct, corrigindo: true, frase: "Corrigindo o que a revisão achou" });
  assert.equal(ver(card({ etapa: "dev", subcard: 3 }), [...volta, etapa("dev"), ev("volta", { origem: "checagem" })]).corrigindo, true, "a checagem vermelha no meio não apaga a revisão");
  assert.equal(ver(card({ etapa: "dev" }), [...ate, ev("volta", { origem: "review", conferentes: ["seguranca"] })]).frase, "Corrigindo o que a segurança achou");
  const denovo = ver(card({ etapa: "qa" }), [...volta, etapa("dev"), lote(3, 4, 4), etapa("qa")]);
  assert.deepEqual([denovo.pct, denovo.corrigindo], [antes.pct, false]);
  assert.equal(ver(card(), [etapa("dev"), ev("volta", { origem: "checagem" })]).corrigindo, false);
});

test("nunca diminui: nível que sobe, plano que cresce e pesos de cada nível", () => {
  const rapida = card({ nivel: "rapida", etapa: "review" });
  const lidos = [ev("concluida", { etapa: "grill" }), etapa("dev"), lote(0, 1, 1), etapa("review")];
  const antes = ver(rapida, lidos, { partes: null }).pct;
  const subiu = [...lidos, ev("nivel", { de: "rapida", para: "cuidadosa", por: "sensivel", arquivos: ["login.mjs"] })];
  assert.equal(ver({ ...rapida, nivel: "cuidadosa" }, subiu, { partes: null }).pct, antes);
  const dois = [etapa("dev"), lote(0, 2, 4)];
  assert.equal(ver(card(), dois, { partes: 9 }).pct, ver(card(), dois, { partes: 4 }).pct);
});

test("nunca diminui: cards sorteados, evento a evento, com volta, nível que sobe e as duas ordens", () => {
  let semente = 3;
  const r = (n) => { semente = (semente * 48271) % 2147483647; return semente % n; };
  for (let caso = 0; caso < 300; caso++) {
    const total = 1 + r(6), proxima = r(2) ? ordemNova : seguinte, ligadas = { ...LIGADAS, seguranca: proxima === ordemNova };
    const c = card({ nivel: ["rapida", "normal", "cuidadosa"][r(3)], tela: r(2) === 1 }), lidos = [];
    let maior = 0;
    const passo = (e, muda = {}) => {
      lidos.push(e); Object.assign(c, muda);
      const { pct } = progressoDoCard({ card: c, eventos: lidos, ligadas, partes: total, proxima });
      assert.ok(pct >= maior && pct < 100, `caso ${caso}: ${maior} -> ${pct} em ${JSON.stringify(e)}`);
      maior = pct;
    };
    const conferir = () => caminhoDoCard(c, ligadas, proxima).flat().filter((e) => ["qa", "review", "seguranca"].includes(e));
    for (const e of caminhoDoCard(c, ligadas, proxima).flat().filter((x) => ["grill", "produto", "design"].includes(x))) { passo(etapa(e), { etapa: e }); passo(ev("concluida", { etapa: e })); }
    for (let i = 0; i < total; i++) { passo(etapa("dev"), { etapa: "dev" }); if (!r(4)) passo(ev("volta", { origem: "checagem" })); passo(lote(i, i + 1, total), { subcard: i }); }
    for (let volta = 0; volta < 3; volta++) for (const e of conferir()) {
      passo(etapa(e), { etapa: e });
      if (!r(3)) { passo(ev("volta", { origem: e }), { etapa: "dev" }); if (c.nivel !== "cuidadosa") passo(ev("nivel", { de: c.nivel, para: "cuidadosa", por: "sensivel" }), { nivel: "cuidadosa" }); passo(etapa("dev")); passo(lote(total - 1, total, total)); break; }
      passo(ev(e));
    }
  }
});

test("nunca diminui: ligar ou desligar etapas no Configurar no meio do card só vale na etapa seguinte, e não puxa a barra para trás", () => {
  const sem = ["grill", "produto", "design", "dev", "qa", "review"], com = [...sem, "seguranca"];
  const comeco = (e, ligadas) => ev("etapa", { etapa: e, nova: true, ligadas });
  const passos = [[comeco("grill", sem), "grill"], [ev("concluida", { etapa: "grill" })], [comeco("produto", sem), "produto"], [ev("concluida", { etapa: "produto" })], [comeco("dev", sem), "dev"],
    [lote(0, 2, 4)], [lote(2, 4, 4)], [comeco("review", com), "review"], [ev("review")], [comeco("seguranca", com), "seguranca"], [ev("seguranca")], [comeco("qa", com), "qa"], [ev("qa")]];
  const lidos = [];
  let agora = "grill", maior = 0;
  for (const [e, muda] of passos) {
    lidos.push(e); agora = muda ?? agora;
    // A tela relê o card com a Segurança desligada, ligada e desligada de novo, entre dois eventos.
    for (const seguranca of [false, true, false]) {
      const { pct } = ver(card({ etapa: agora }), lidos, { ligadas: { ...LIGADAS, seguranca } });
      assert.ok(pct >= maior && pct < 100, `${maior} -> ${pct} em ${JSON.stringify(e)}, segurança ${seguranca}`);
      maior = pct;
    }
  }
  assert.ok(maior > 90, String(maior));
});

test("nunca diminui: o plano reescrito que encolhe e cresce de novo", () => {
  const lidos = [etapa("dev"), lote(0, 2, 4)];
  const pcts = [4, 3, 4, 9].map((partes) => ver(card(), lidos, { partes }).pct);
  assert.deepEqual(pcts, [...pcts].sort((a, b) => a - b));
});

test("depois da PR: o CI que falhou e o pedido do dono seguem em 100, com a frase certa", () => {
  const lidos = [etapa("dev"), lote(0, 4, 4), etapa("qa"), ev("qa"), etapa("review"), ev("review"), ev("pr", { pr: "x" })];
  const ci = ver(card({ pr: "x" }), [...lidos, ev("volta", { origem: "ci" })]);
  assert.deepEqual(ci, { pct: 100, corrigindo: true, frase: "Corrigindo o teste que falhou no GitHub" });
  const pedido = [...lidos, ev("volta", { origem: "dono", de: "pr-pronta", ids: ["a"] })];
  assert.deepEqual(ver(card({ pr: "x" }), pedido, { respondendo: true }), { pct: 100, corrigindo: false, frase: "Respondendo você" });
  assert.deepEqual(ver(card({ pr: "x" }), pedido), { pct: 100, corrigindo: true, frase: "Fazendo o que você pediu" });
});

test("a frase diz a parte do plano, a etapa, as duas juntas e quem espera quem", () => {
  const frase = (c, eventos = [], o) => ver(card(c), eventos, o).frase;
  assert.equal(frase({}, [etapa("dev"), lote(0, 1, 4)]), "Escrevendo o código, parte 2 de 4");
  assert.equal(frase({}, [etapa("dev")], { partes: null }), "Escrevendo o código");
  assert.equal(frase({}, [etapa("dev"), lote(0, 1, 4)], { fase: "testes" }), "Rodando os testes");
  assert.equal(frase({ etapa: "review" }, [etapa("dev"), etapa("review"), etapa("seguranca")]), "Revisando o código e a segurança");
  assert.equal(frase({ etapa: "review" }, [etapa("dev"), etapa("review"), etapa("seguranca"), ev("seguranca")]), "Revisando o código");
  assert.equal(frase({ etapa: "review" }, [etapa("dev"), etapa("review"), etapa("seguranca"), ev("reprovou", { etapa: "review" })]), "Conferindo a segurança", "o Review fechou e a Segurança segue");
  assert.equal(frase({ etapa: "seguranca" }, [etapa("seguranca")]), "Conferindo a segurança");
  assert.equal(frase({ etapa: "qa" }, [etapa("qa")]), "Testando como um usuário");
  assert.equal(frase({ etapa: "grill", estado: "grill" }), "Entendendo o pedido");
  assert.equal(frase({ etapa: "grill", estado: "grill" }, [], { pergunta: true }), "Esperando a sua resposta");
  assert.equal(frase({ etapa: "aprovacao", estado: "spec-para-aprovar" }), "Plano pronto, esperando você aprovar");
  assert.equal(frase({ estado: "na-fila" }), "Na fila");
  assert.equal(frase({ estado: "na-fila", motivo: motivoDaEspera(12) }), "Esperando o card 12 terminar: os dois mexem nos mesmos arquivos.");
  assert.equal(frase({ estado: "na-fila", retomarEm: "2030-01-01T00:00:00Z" }, [], { agora: Date.parse("2029-12-31T00:00:00Z") }), "Esperando o limite de uso voltar");
  assert.equal(frase({ estado: "travou" }), "Travou e precisa de você");
  assert.equal(frase({ estado: "travou" }, [], { parado: true }), "Parado por você");
  assert.equal(frase({ estado: "pr-pronta" }), "Pronto para você ver");
  assert.equal(frase({ etapa: "inventada" }), "Trabalhando");
});

test("etapas em andamento: a que fechou sai, a do Dev derruba as conferências", () => {
  assert.deepEqual(emAndamento(card({ etapa: "review" }), [etapa("review"), etapa("seguranca")]), ["review", "seguranca"]);
  assert.deepEqual(emAndamento(card({ etapa: "review" }), [etapa("review"), etapa("seguranca"), ev("review")]), ["seguranca"]);
  assert.deepEqual(emAndamento(card({ etapa: "review" }), [etapa("review"), ev("review")]), ["review"], "entre um e outro, a do card");
  const da = (e, despacho) => ev("etapa", { etapa: e, despacho });
  assert.deepEqual(emAndamento(card({ etapa: "review" }), [da("review", "a"), da("seguranca", "a"), da("review", "b")]), ["review"], "a rodada que caiu não conta como aberta");
  assert.deepEqual(emAndamento(card({ etapa: "dev" }), [etapa("review"), etapa("seguranca"), etapa("dev")]), ["dev"]);
  assert.deepEqual(emAndamento(card({ estado: "na-fila" }), [etapa("dev")]), []);
});

test("card antigo, sem evento nenhum ou com evento torto, não quebra", () => {
  for (const eventos of [[], [{ tipo: "entregas" }, { tipo: "etapa", dados: null }, { tipo: "nivel" }, { tipo: "volta" }, { tipo: "subcard", dados: { subcard: "x" } }]]) {
    const r = ver(card({ nivel: null, tamanho: null, tela: null, tipo: null }), eventos, { partes: null });
    assert.ok(Number.isInteger(r.pct) && r.pct >= 0 && r.pct < 100);
  }
  // Card de antes do evento `entregas`: vale o ticket em que ele está.
  assert.ok(ver(card({ subcard: 2 }), [etapa("dev"), ev("subcard", { subcard: 2 })]).pct > ver(card(), [etapa("dev")]).pct);
  assert.equal(ver(card({ estado: "cancelado" }), []).frase, "Cancelado");
});

test("os pesos mudam a barra: o Dev que pesa mais anda mais", () => {
  const lidos = [etapa("dev"), lote(0, 4, 4)];
  assert.ok(ver(card(), lidos, { pesos: () => ({ ...PESOS, dev: PESOS.dev * 4 }) }).pct > ver(card(), lidos).pct);
});

test("modo: o nível e o motivo do último evento que o levou até ele; sem evento, sem motivo", () => {
  assert.deepEqual(modoDoCard(card(), []), { nivel: "normal", motivo: null, por: null });
  const grill = ev("nivel", { de: null, para: "normal", por: "grill", motivo: "Tela nova na conversa" });
  assert.deepEqual(modoDoCard(card(), [grill]), { nivel: "normal", motivo: "Tela nova na conversa", por: "grill" });
  const sobe = ev("nivel", { de: "normal", para: "cuidadosa", por: "sensivel", arquivos: ["site/login.mjs", "db/migrations/1.sql"] });
  assert.deepEqual(modoDoCard(card({ nivel: "cuidadosa" }), [grill, sobe]), { nivel: "cuidadosa", motivo: "Mexe em login e senha e banco", por: "sensivel" });
  assert.deepEqual(modoDoCard(card({ nivel: "rapida" }), [grill, ev("nivel", { de: "normal", para: "rapida", por: "dono" })]), { nivel: "rapida", motivo: "Você escolheu", por: "dono" });
  assert.equal(modoDoCard(card(), [ev("nivel", { de: "rapida", para: "normal", por: "sem-lista" })]).motivo, "Não deu para ver tudo o que mudou");
  assert.equal(modoDoCard(card({ nivel: null, estado: "grill", etapa: "grill" }), []), null, "o Grill ainda não escolheu");
});

test("contagem: cada card num lugar só; terminado e cancelado ficam de fora", () => {
  const c = (estado, esperandoVoce = false) => ({ estado, esperandoVoce });
  assert.deepEqual(contagemDosCards([c("pr-pronta"), c("pr-pronta", true), c("travou", true), c("fazendo"), c("grill", true), c("grill"), c("na-fila"), c("feito"), c("cancelado"), c("conferir", true)]),
    { prontas: 1, esperando: 4, trabalhando: 2, fila: 1 });
  assert.deepEqual(contagemDosCards([]), { prontas: 0, esperando: 0, trabalhando: 0, fila: 0 });
});
