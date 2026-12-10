import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { alvoDaDelegacao, chaveDaSessao, delegar, destinoDaChave, paramsComChave, pastaDasDelegacoes, rodarDelegacao, sessaoDaDelegacao } from "./delegacao.mjs";

function montar() {
  const raiz = mkdtempSync(join(tmpdir(), "deleg-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: ["financas"] } }));
  const ag = (nome) => ({ nome, personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas" });
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { financas: ag("Finanças"), trabalho: ag("Trabalho"), outro: ag("Outro"), mais: ag("Mais") } }));
  return raiz;
}
const CHAVE = "agent:ana:telegram:direct:123";
const filhoFalso = () => ({ on() {}, unref() {} });
const pedidoDe = (raiz, agente = "financas") => { const p = pastaDasDelegacoes(raiz, "ana", agente); return readdirSync(p).filter((n) => n.endsWith(".pedido.json")).map((n) => join(p, n)); };
const ler = (f) => JSON.parse(readFileSync(f, "utf8"));
const entrada = { pessoa: "ana", agente: "financas", pedido: "quanto gastei?", chave: CHAVE };

test("alvoDaDelegacao: id ou nome, sem caixa nem acento", () => {
  const raiz = montar();
  for (const p of ["Finanças", "financas", "  FINANCAS "]) assert.deepEqual(alvoDaDelegacao(raiz, "ana", p), { ok: true, id: "financas", nome: "Finanças", entrada: "ana--financas" });
  assert.deepEqual(alvoDaDelegacao(raiz, "ana", "Trabalho"), { ok: false, texto: "Você ainda não tem acesso ao Trabalho. Peça ao gustavo." });
  assert.equal(alvoDaDelegacao(raiz, "ana", "revy").ok, false);
  assert.match(alvoDaDelegacao(raiz, "ana", "Inexistente").texto, /acesso ao Inexistente\./);
  rmSync(raiz, { recursive: true });
});

test("sessaoDaDelegacao é determinística", () => {
  const a = sessaoDaDelegacao(CHAVE, "financas");
  assert.equal(a, sessaoDaDelegacao(CHAVE, "financas"));
  assert.notEqual(a, sessaoDaDelegacao(CHAVE, "trabalho"));
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test("paramsComChave põe a chave do contexto", () => {
  const r = paramsComChave({ toolName: "brain_ana__perguntar_ao_agente", params: { agente: "x", chave: "falsa" } }, { sessionKey: CHAVE });
  assert.deepEqual(r, { params: { agente: "x", chave: CHAVE } });
  assert.deepEqual(paramsComChave({ toolName: "brain_ana__perguntar_ao_agente", params: { chave: "falsa" } }, {}), { params: {} });
  assert.equal(paramsComChave({ toolName: "brain_ana__ler", params: {} }, { sessionKey: CHAVE }), undefined);
});

test("destinoDaChave", () => {
  assert.deepEqual(destinoDaChave("agent:ana:telegram:direct:123"), { canal: "telegram", destino: "123" });
  assert.deepEqual(destinoDaChave("agent:ana:whatsapp:direct:+5551999999999"), { canal: "whatsapp", destino: "+5551999999999" });
  assert.equal(destinoDaChave("agent:ana:explicit:x"), null);
});

test("delegar sem acesso não inicia nada", async () => {
  const raiz = montar();
  let n = 0;
  const t = await delegar({ ...entrada, raiz, agente: "trabalho" }, { iniciar: () => { n++; return filhoFalso(); } });
  assert.equal(t, "Você ainda não tem acesso ao Trabalho. Peça ao gustavo.");
  assert.equal(n, 0);
});

test("delegar: resposta antes do prazo", async () => {
  const raiz = montar();
  let env, args;
  const iniciar = (cmd, a, o) => { args = a; env = o.env; writeFileSync(a[1].replace(".pedido.json", ".resposta.json"), JSON.stringify({ ok: true, texto: "42 reais" })); return filhoFalso(); };
  const t = await delegar({ ...entrada, raiz }, { iniciar, esperarMs: 500, intervaloMs: 5 });
  assert.equal(t, "Finanças: 42 reais");
  assert.equal(readFileSync(args[1].replace(".pedido.json", ".vez"), "utf8"), "turno");
  assert.ok(env.PATH.startsWith(dirname(process.execPath)));
  const p = ler(args[1]);
  assert.equal(p.entrada, "ana--financas");
  assert.equal(chaveDaSessao(raiz, "ana--financas", p.sessao), CHAVE);
  rmSync(raiz, { recursive: true });
});

test("delegar: sem resposta no prazo vira atrasado", async () => {
  const raiz = montar();
  const t = await delegar({ ...entrada, raiz }, { iniciar: filhoFalso, esperarMs: 30, intervaloMs: 5 });
  assert.equal(t, "Finanças está cuidando disso, te aviso aqui.");
  const [f] = pedidoDe(raiz);
  assert.equal(readFileSync(f.replace(".pedido.json", ".vez"), "utf8"), "atrasado");
  rmSync(raiz, { recursive: true });
});

test("delegar: mesmo pedido em andamento", async () => {
  const raiz = montar();
  await delegar({ ...entrada, raiz }, { iniciar: filhoFalso, esperarMs: 10, intervaloMs: 5 });
  let n = 0;
  const t = await delegar({ ...entrada, raiz }, { iniciar: () => { n++; return filhoFalso(); }, esperarMs: 10, intervaloMs: 5 });
  assert.equal(t, "Finanças ainda está cuidando do pedido anterior. Te aviso quando terminar.");
  assert.equal(n, 0);
  rmSync(raiz, { recursive: true });
});

test("delegar: limite de 3 em andamento, e pedido velho não conta", async () => {
  const raiz = montar();
  const op = { iniciar: filhoFalso, esperarMs: 10, intervaloMs: 5 };
  for (const [c, a] of [["c1", "financas"], ["c2", "financas"], ["c3", "financas"]]) await delegar({ ...entrada, raiz, chave: c, agente: a }, op);
  assert.equal(await delegar({ ...entrada, raiz, chave: "c4" }, op), "Já tem 3 pedidos com a equipe em andamento. Espere um terminar.");
  const velho = pedidoDe(raiz)[0];
  const antes = new Date(Date.now() - 11 * 60_000);
  utimesSync(velho, antes, antes);
  assert.equal(await delegar({ ...entrada, raiz, chave: "c5" }, op), "Finanças está cuidando disso, te aviso aqui.");
  rmSync(raiz, { recursive: true });
});

test("delegar apaga arquivos com mais de 1 dia", async () => {
  const raiz = montar();
  const pasta = pastaDasDelegacoes(raiz, "ana", "financas");
  mkdirSync(pasta, { recursive: true });
  const velho = join(pasta, "x.resposta.json");
  writeFileSync(velho, "{}");
  const antes = new Date(Date.now() - 2 * 86_400_000);
  utimesSync(velho, antes, antes);
  await delegar({ ...entrada, raiz }, { iniciar: filhoFalso, esperarMs: 10, intervaloMs: 5 });
  assert.equal(existsSync(velho), false);
  rmSync(raiz, { recursive: true });
});

function pedidoPronto(vez) {
  const raiz = montar();
  const pasta = pastaDasDelegacoes(raiz, "ana", "financas");
  mkdirSync(pasta, { recursive: true });
  const arquivo = join(pasta, "a.pedido.json");
  writeFileSync(arquivo, JSON.stringify({ pessoa: "ana", agente: "financas", nome: "Finanças", entrada: "ana--financas", sessao: "s", chave: CHAVE, pedido: "oi" }));
  if (vez) writeFileSync(join(pasta, "a.vez"), vez);
  return { raiz, arquivo, pasta };
}

test("rodarDelegacao: atrasado entrega", async () => {
  const { raiz, arquivo, pasta } = pedidoPronto("atrasado");
  const dados = [];
  await rodarDelegacao(arquivo, { raiz, executar: async () => ({ ok: true, texto: "42 reais" }), entregar: async (d) => dados.push(d), esperarVezMs: 50, intervaloMs: 5 });
  assert.equal(dados.length, 1);
  assert.equal(dados[0].canal, "telegram");
  assert.equal(dados[0].destino, "123");
  assert.match(dados[0].aviso, /Finanças terminou\. Mande à pessoa exatamente esta mensagem, sem comentar:\n\nFinanças: 42 reais$/);
  assert.deepEqual(ler(join(pasta, "a.resposta.json")), { ok: true, texto: "42 reais" });
  rmSync(raiz, { recursive: true });
});

test("rodarDelegacao: turno não entrega", async () => {
  const { raiz, arquivo } = pedidoPronto("turno");
  let n = 0;
  await rodarDelegacao(arquivo, { raiz, executar: async () => ({ ok: true, texto: "x" }), entregar: async () => n++, esperarVezMs: 50, intervaloMs: 5 });
  assert.equal(n, 0);
  rmSync(raiz, { recursive: true });
});

test("rodarDelegacao: falha entrega a frase de erro", async () => {
  const { raiz, arquivo } = pedidoPronto("atrasado");
  const dados = [];
  await rodarDelegacao(arquivo, { raiz, executar: async () => ({ ok: false }), entregar: async (d) => dados.push(d), esperarVezMs: 50, intervaloMs: 5 });
  assert.match(dados[0].aviso, /Finanças não conseguiu responder agora\. Tente de novo em alguns minutos\.$/);
  rmSync(raiz, { recursive: true });
});

test("rodarDelegacao: sem .vez no prazo entrega", async () => {
  const { raiz, arquivo } = pedidoPronto(null);
  let n = 0;
  await rodarDelegacao(arquivo, { raiz, executar: async () => ({ ok: true, texto: "x" }), entregar: async () => n++, esperarVezMs: 30, intervaloMs: 5 });
  assert.equal(n, 1);
  rmSync(raiz, { recursive: true });
});
