// Vários cards ao mesmo tempo: quantos cabem neste computador, quem espera por mexer no mesmo arquivo, e a ordem da fila.
import assert from "node:assert/strict";
import { eventos } from "./cards.mjs";
import { ENTRE_PARTIDAS, ESPERA } from "./lugar.mjs";
import { progressoDoCard } from "./progresso.mjs";
import { criarVagas } from "../claude-code/vagas.mjs";
import { GB, NADA, SPEC, ate, comBanco, fala, montar, portao } from "../testes/esteira-de-teste.mjs";

const FOLGA = { livre: 20 * GB, total: 32 * GB, nucleos: 16, cpu: 0.1 };
const T0 = Date.parse("2026-12-10T12:00:00Z"), MIN = 60_000;
const planoCom = (...arquivos) => `${SPEC}\n## Entregas\n\n1. Mudar ${arquivos.map((a) => `\`${a}\``).join(" e ")}.\n`;
// Uma esteira em que o Dev de cada card só acaba quando o teste manda; os outros lados passam direto.
function comDevPreso(t, banco, extra = {}) {
  const presos = new Map(), acabados = new Set();
  const m = montar(t, banco, {
    etapas: extra.etapas ?? { qa: false, review: false, seguranca: false }, recursos: async () => FOLGA, ciclo: { arquivosMudados: async () => [], ...extra.ciclo },
    rodar: { dev: async (o) => { const p = portao(); presos.set(o.card.numero, p); if (!acabados.has(o.card.numero)) await p.p; return fala("feito\nCommit: Add x"); }, ...extra.rodar },
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== "ciclo" && k !== "rodar")),
  });
  m.acabar = async (c) => { acabados.add(c.numero); presos.get(c.numero)?.abrir(); await ate(async () => (await m.ler(c)).estado === "pr-pronta" && !m.esteira.vivo(c.numero)); };
  m.fimDoDev = async (c) => { acabados.add(c.numero); presos.get(c.numero).abrir(); };
  m.minuto = async (n) => { await m.esteira.tique(T0 + n * MIN); };
  m.andam = async (...cs) => { await ate(() => cs.every((c) => presos.has(c.numero))); return cs.map((c) => c.numero); };
  m.vivos = (...cs) => cs.map((c) => m.esteira.vivo(c.numero));
  m.fim = async (...cs) => { for (const c of cs) { acabados.add(c.numero); presos.get(c.numero)?.abrir(); } await m.esteira.ocioso(); };
  return m;
}

comBanco("com folga, até três cards andam juntos, um a mais por minuto; o quarto espera a vez", async (t, banco) => {
  const m = comDevPreso(t, banco, { freios: { processos: 3 } });
  const cs = []; for (const a of "abcd") cs.push(await m.card({}, { spec: planoCom(`src/${a}.mjs`) }));
  await m.minuto(0);
  assert.deepEqual(m.vivos(...cs), [true, false, false, false], "quem acabou de partir ainda não usa a memória que vai usar");
  await m.minuto(1); await m.minuto(2); await m.minuto(3);
  assert.deepEqual(m.vivos(...cs), [true, true, true, false]);
  await m.andam(...cs.slice(0, 3));
  assert.equal((await m.ler(cs[3])).motivo, ESPERA.lugar);
  await m.acabar(cs[1]);
  await m.minuto(4);
  assert.deepEqual(m.vivos(...cs), [true, false, true, true]);
  await m.andam(cs[3]);
  await m.fim(...cs);
});

comBanco("sem folga, um card só: VPS de 8 GB, pouca memória livre, CPU ocupada, sem medida, a última vaga do chat ou freio em 1", async (t, banco) => {
  for (const [nome, extra, porque = ESPERA.lugar] of [
    ["8 GB", { recursos: async () => ({ livre: 7 * GB, total: 7.6 * GB, nucleos: 4, cpu: 0 }) }],
    ["memória", { recursos: async () => ({ ...FOLGA, livre: 4 * GB }) }, ESPERA.folga],
    ["CPU", { recursos: async () => ({ ...FOLGA, cpu: 0.95 }) }, ESPERA.folga],
    ["sem medida", { recursos: async () => { throw new Error("x"); } }],
    ["vaga", { vagas: criarVagas({ maximo: 1 }) }],
    ["freio", { freios: { processos: 1 } }],
  ]) {
    const m = comDevPreso(t, banco, extra);
    const a = await m.card({}, { spec: planoCom("src/a.mjs") }), b = await m.card({}, { spec: planoCom("src/b.mjs") });
    await m.minuto(0); await m.minuto(1); await m.minuto(2);
    assert.deepEqual(m.vivos(a, b), [true, false], nome);
    assert.equal((await m.ler(b)).motivo, porque, nome);
    assert.equal(progressoDoCard({ card: await m.ler(b), eventos: await eventos(banco, b.numero) }).frase, porque);
    await m.acabar(a);
    await m.minuto(3);
    assert.deepEqual(m.vivos(a, b), [false, true], nome);
    assert.equal((await m.ler(b)).motivo, null, nome);
    await m.andam(b);
    await m.fim(b);
  }
});

comBanco("dois cards prontos juntos: o segundo diz que já vai e parte quando o intervalo entre partidas acaba, sem esperar o relógio", async (t, banco) => {
  let agora = T0;
  const timers = [], m = comDevPreso(t, banco, { agora: () => agora, temporizador: { definir: (fn, ms) => { const x = { fn, ms }; timers.push(x); return x; }, limpar: () => {} } });
  const a = await m.card({}, { spec: planoCom("src/a.mjs") }), b = await m.card({}, { spec: planoCom("src/b.mjs") });
  m.esteira.naHora(() => true);
  await m.andam(a);
  await ate(async () => (await m.ler(b)).motivo === ESPERA.partida);
  const deles = () => timers.filter((x) => x.ms > 0 && x.ms <= ENTRE_PARTIDAS);
  await ate(() => deles().length > 0);
  await m.minuto(0);
  assert.equal(deles().length, 1, "um despertador só");
  assert.equal(m.esteira.vivo(b.numero), false);
  agora += ENTRE_PARTIDAS;
  deles()[0].fn();
  await m.andam(b);
  assert.equal((await m.ler(b)).motivo, null);
  await m.fim(a, b);
});

comBanco("o login expirado e o limite não são trocados pelo motivo da fila", async (t, banco) => {
  const m = comDevPreso(t, banco, { freios: { processos: 1 } });
  const a = await m.card({}, { spec: planoCom("src/a.mjs") }), b = await m.card({ motivo: "login da conta x expirado" }, { spec: planoCom("src/b.mjs") });
  await m.minuto(0); await m.minuto(1);
  assert.equal((await m.ler(b)).motivo, "login da conta x expirado");
  await m.fim(a, b);
});

comBanco("dois cards do mesmo repo nos mesmos arquivos: o segundo espera com o motivo, o terceiro passa, e o segundo volta sozinho", async (t, banco) => {
  const m = comDevPreso(t, banco);
  const a = await m.card({}, { spec: planoCom("src/tela/a.mjs") }), b = await m.card({}, { spec: planoCom("tela/a.mjs", "src/b.mjs") }), c = await m.card({}, { spec: planoCom("src/c.mjs") });
  await m.minuto(0); await m.minuto(1);
  assert.deepEqual(m.vivos(a, b, c), [true, false, true]);
  assert.deepEqual([(await m.ler(b)).estado, (await m.ler(b)).motivo], ["na-fila", `Esperando o card ${a.numero} terminar: os dois mexem nos mesmos arquivos.`]);
  assert.equal(progressoDoCard({ card: await m.ler(b), eventos: await eventos(banco, b.numero) }).frase, `Esperando o card ${a.numero} terminar: os dois mexem nos mesmos arquivos.`);
  await m.andam(a, c);
  await m.acabar(a);
  await m.minuto(2);
  assert.deepEqual([m.esteira.vivo(b.numero), (await m.ler(b)).motivo], [true, null]);
  await m.andam(b);
  await m.fim(b, c);
});

comBanco("o que a branch já mudou também conta, e o mesmo caminho noutro repo não", async (t, banco) => {
  const mudados = new Map();
  const m = comDevPreso(t, banco, { ciclo: { arquivosMudados: async ({ conversa }) => mudados.get(conversa) ?? null } });
  const a = await m.card(), b = await m.card(), c = await m.card({}, { repo: "acme/y" });
  for (const x of [a, b, c]) mudados.set(x.conversa, ["src/a.mjs"]);
  await m.minuto(0); await m.minuto(1);
  assert.deepEqual(m.vivos(a, b, c), [true, false, true]);
  assert.match((await m.ler(b)).motivo, /^Esperando o card/);
  await m.andam(a, c);
  await m.fim(a, b, c);
});

comBanco("sem fome: ninguém passa na frente de quem espera folga, nem mexe no arquivo que quem espera vai mexer", async (t, banco) => {
  let agora = { ...FOLGA, livre: 3 * GB };
  const m = comDevPreso(t, banco, { recursos: async () => agora, freios: { processos: 2 } });
  const a = await m.card({}, { spec: planoCom("src/a.mjs") }), b = await m.card({}, { spec: planoCom("src/b.mjs") }), c = await m.card({}, { spec: planoCom("src/c.mjs") });
  await m.minuto(0); await m.minuto(1);
  assert.deepEqual(m.vivos(a, b, c), [true, false, false]);
  agora = FOLGA;
  await m.minuto(2); await m.minuto(3);
  assert.deepEqual(m.vivos(a, b, c), [true, true, false], "a vez é do b, que chegou antes");
  await m.andam(a, b);
  await m.fim(a, b, c);
  await m.minuto(4); await m.esteira.ocioso();
  assert.equal((await m.ler(c)).estado, "pr-pronta");

  // e espera d; f mexe no que e vai mexer: passar agora faria e esperar de novo.
  const n = comDevPreso(t, banco);
  const d = await n.card({}, { spec: planoCom("src/d.mjs") }), e = await n.card({}, { spec: planoCom("src/d.mjs", "src/e.mjs") }), f = await n.card({}, { spec: planoCom("src/e.mjs") });
  await n.minuto(10); await n.minuto(11);
  assert.deepEqual(n.vivos(d, e, f), [true, false, false]);
  assert.match((await n.ler(f)).motivo, new RegExp(`^Esperando o card ${e.numero} `));
  await n.andam(d);
  await n.fim(d, e, f);
});

comBanco("dois despachos ao mesmo tempo partem um card a mais, nunca dois", async (t, banco) => {
  const m = comDevPreso(t, banco, { freios: { processos: 3 }, agora: () => T0 + MIN });
  const cs = []; for (const a of "abc") cs.push(await m.card({}, { spec: planoCom(`src/${a}.mjs`) }));
  await m.minuto(0); await m.andam(cs[0]);
  m.esteira.naHora(() => true); // liga o despachar na hora: a volta dele corre junto com a do tique
  await Promise.all([m.minuto(1), m.minuto(1)]);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(m.vivos(...cs).filter(Boolean).length, 2);
  m.esteira.naHora(null);
  await m.fim(...cs);
});

comBanco("os dois processos da revisão contam: com três, um card na revisão deixa lugar para um só", async (t, banco) => {
  const p = portao();
  const m = comDevPreso(t, banco, { etapas: { qa: false }, freios: { processos: 3 }, rodar: { review: async (o) => { if (o.card.numero === a.numero) await p.p; return fala(NADA); }, seguranca: async (o) => { if (o.card.numero === a.numero) await p.p; return fala(NADA); } } });
  const a = await m.card({}, { spec: planoCom("src/a.mjs") });
  await m.minuto(0); await m.andam(a);
  await m.fimDoDev(a);
  await ate(() => m.etapas().filter((e) => e === "review" || e === "seguranca").length === 2);
  const b = await m.card({}, { spec: planoCom("src/b.mjs") }), c = await m.card({}, { spec: planoCom("src/c.mjs") });
  await m.minuto(1); await m.minuto(2);
  assert.deepEqual(m.vivos(a, b, c), [true, true, false]);
  await m.andam(b);
  p.abrir();
  await m.fim(a, b, c);
});

comBanco("card com o dono entra com dois em segundo plano, e o segundo plano não ocupa a vez dele", async (t, banco) => {
  const m = comDevPreso(t, banco, { freios: { processos: 2 }, rodar: { grill: () => new Promise(() => {}) } });
  const a = await m.card({}, { spec: planoCom("src/a.mjs") }), b = await m.card({}, { spec: planoCom("src/b.mjs") });
  await m.minuto(0); await m.minuto(1);
  await m.andam(a, b);
  const g = await m.card({ etapa: "grill" });
  await m.minuto(2);
  assert.deepEqual(m.vivos(a, b, g), [true, true, true]);
  await m.esteira.cancelar(g.numero);
  await m.fim(a, b);
});
