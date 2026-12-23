import { test } from "node:test";
import assert from "node:assert/strict";
import { falhasDosJobs, testesDoCommit } from "./testes-do-github.mjs";

const SHA = "a".repeat(40), SLUG = "dono/motor", MIN = 60_000;
const T0 = Date.parse("2026-12-23T12:00:00Z");
const RUN = { databaseId: 9, attempt: 1, status: "completed", conclusion: "success", headSha: SHA, createdAt: "2026-12-23T12:00:10Z", url: "https://github.com/dono/motor/actions/runs/9" };
const PASSO = [{ name: "Tests", conclusion: "failure" }];

// `runs`/`jobs`: o que o gh devolve; null é o gh que falhou.
function olhar({ runs = [], jobs = [], ...extra } = {}) {
  const chamadas = [];
  const gh = (args) => { chamadas.push(args); return args[1] === "list" ? runs : jobs && { jobs }; };
  return { chamadas, r: testesDoCommit({ sha: SHA, slug: SLUG, desde: new Date(T0).toISOString(), agora: T0 + MIN, gh, ...extra }) };
}

test("falhasDosJobs: job vermelho sem passo nenhum é o GitHub que recusou; um só com passo já é teste que rodou", () => {
  assert.deepEqual(falhasDosJobs([{ name: "decidir", conclusion: "failure", steps: [] }, { name: "suite", conclusion: "skipped", steps: [] }]), { nomes: ["decidir"], rodou: false });
  assert.deepEqual(falhasDosJobs([{ name: "a", conclusion: "failure", steps: [] }, { name: "b", conclusion: "failure", steps: PASSO }]), { nomes: ["a", "b"], rodou: true });
  assert.deepEqual(falhasDosJobs(null), { nomes: [], rodou: false });
});

test("verde, rodando e vermelho; a consulta é pelo sha e só execução de push", () => {
  const verde = olhar({ runs: [RUN] });
  assert.deepEqual(verde.r, { estado: "verde" });
  assert.equal(verde.chamadas.length, 1, "verde não pede os jobs");
  assert.deepEqual(verde.chamadas[0].slice(0, 10), ["run", "list", "--repo", SLUG, "--workflow", "testes.yml", "--commit", SHA, "--event", "push"]);
  assert.equal(olhar({ runs: [{ ...RUN, status: "in_progress", conclusion: "" }] }).r.estado, "rodando");
  const { r } = olhar({ runs: [{ ...RUN, conclusion: "failure" }], jobs: [{ name: "tests", conclusion: "failure", steps: PASSO }] });
  assert.deepEqual(r, { estado: "falhou", run: "9:1", link: RUN.url, jobs: ["tests"] });
});

test("vale a execução mais nova do sha pedido; a de outro sha não conta", () => {
  assert.equal(olhar({ runs: [{ ...RUN, conclusion: "failure" }, { ...RUN, databaseId: 10, createdAt: "2026-12-23T12:05:00Z" }] }).r.estado, "verde");
  assert.equal(olhar({ runs: [{ ...RUN, headSha: "b".repeat(40) }] }).r.estado, "rodando");
});

test("cota ou pagamento (nenhum passo), cancelado e pulado: não rodou", () => {
  assert.equal(olhar({ runs: [{ ...RUN, conclusion: "failure" }], jobs: [{ name: "tests", conclusion: "failure", steps: [] }] }).r.estado, "nao-rodou");
  for (const conclusion of ["cancelled", "skipped"]) assert.equal(olhar({ runs: [{ ...RUN, conclusion }] }).r.estado, "nao-rodou", conclusion);
});

test("sem execução ou gh fora do ar: espera 30 min desde a última vez que viu uma; depois, não rodou", () => {
  for (const runs of [[], null]) {
    assert.equal(olhar({ runs, agora: T0 + 29 * MIN }).r.estado, "rodando");
    assert.equal(olhar({ runs, agora: T0 + 30 * MIN }).r.estado, "nao-rodou");
    const visto = new Date(T0 + 20 * MIN).toISOString();
    assert.equal(olhar({ runs, agora: T0 + 40 * MIN, antes: { estado: "rodando", visto } }).r.estado, "rodando", "um soluço do gh no meio dos testes não alarma");
  }
  assert.equal(olhar({ runs: [{ ...RUN, conclusion: "failure" }], jobs: null }).r.estado, "rodando", "sem ler os jobs não dá para dizer se é teste ou cota");
});

test("execução já lida não pede os jobs de novo, e o gh fora do ar não apaga o que se sabia; rodada de novo volta a contar", () => {
  const antes = { estado: "falhou", run: "9:1", link: RUN.url, jobs: ["tests"] };
  const lida = olhar({ runs: [{ ...RUN, conclusion: "failure" }], antes });
  assert.deepEqual([lida.r, lida.chamadas.length], [antes, 1]);
  assert.deepEqual(olhar({ runs: null, antes, agora: T0 + 90 * MIN }).r, antes);
  assert.equal(olhar({ runs: [{ ...RUN, attempt: 2, status: "in_progress" }], antes }).r.estado, "rodando");
  assert.equal(olhar({ runs: [{ ...RUN, attempt: 2 }], antes }).r.estado, "verde");
});

test("sha que não é 40 hex ou repo estranho nunca chega ao gh", () => {
  for (const extra of [{ sha: "--help" }, { sha: "abc" }, { sha: `${SHA}\n` }, { slug: null }, { slug: "-x/y z" }]) assert.equal(olhar({ runs: [RUN], ...extra }).chamadas.length, 0, JSON.stringify(extra));
});
