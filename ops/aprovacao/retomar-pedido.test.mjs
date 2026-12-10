import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { retomarPedido, avisarVencidos } from "./retomar-pedido.mjs";
import { conferir, decidir, registroEmMemoria, VALIDADE_MS } from "./aprovacao.mjs";

const SESSAO = "0f3a9c1e-1111-4222-8333-444455556666";
const CHAVE_ANA = "agent:ana:telegram:direct:123";
const envio = { toolName: "composio__GMAIL_SEND_EMAIL", params: { recipient_email: "joao@x.com", subject: "Oi", body: "x" } };

function montar() {
  const raiz = mkdtempSync(join(tmpdir(), "retomar-"));
  mkdirSync(join(raiz, "config"), { recursive: true });
  writeFileSync(join(raiz, "config", "pessoas.json"), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: ["financas"] } }));
  writeFileSync(join(raiz, "config", "agentes.json"), JSON.stringify({ agentes: { financas: { nome: "Finanças", personagem: "revy", faz: "x", instrucoes: "", modelo: "openclaw", contas: "todas" } } }));
  const pasta = join(raiz, "privado", "ana", "agentes", "financas", "delegacoes", "sessoes");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, `${SESSAO}.chave`), CHAVE_ANA);
  return raiz;
}
const aprovacaoDe = (extra) => ({ id: "a1", agente: "ana--financas", chave: SESSAO, sessao: SESSAO, titulo: "Você quer mandar um e-mail para joao@x.com?", estado: "aceito", aprovador: "gustavo", ...extra });
const juntos = (argv) => argv.join(" ");

test("aprovado, agente delegado: roda o gateway na Revy de ana, com a chave e o destino da conversa dela", async () => {
  const raiz = montar(), chamadas = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe(), decisao: "aceitar", rodar: async (argv) => { chamadas.push(argv); } });
  assert.equal(chamadas.length, 1);
  const argv = chamadas[0];
  const val = (opcao) => argv[argv.indexOf(opcao) + 1];
  assert.equal(argv[1], "agent");
  assert.equal(val("--agent"), "ana");
  assert.equal(val("--session-key"), CHAVE_ANA);
  assert.equal(val("--reply-channel"), "telegram");
  assert.equal(val("--reply-to"), "123");
  assert.ok(argv.includes("--deliver"));
  assert.equal(val("--message"), 'O gustavo aprovou "mandar um e-mail para joao@x.com". Peça de novo a Finanças com perguntar_ao_agente para fazer agora, e mande à pessoa: "O gustavo aprovou. Finanças vai fazer agora."');
});

test("aprovado, Revy da própria ana no canal: a chave do pedido já é a da conversa", async () => {
  const raiz = montar(), chamadas = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ agente: "ana", chave: "agent:ana:whatsapp:direct:+5511999999999", sessao: "x" }), decisao: "aceitar", estado: {}, rodar: async (argv) => { chamadas.push(argv); } });
  const argv = chamadas[0];
  assert.equal(argv[argv.indexOf("--session-key") + 1], "agent:ana:whatsapp:direct:+5511999999999");
  assert.equal(argv[argv.indexOf("--reply-channel") + 1], "whatsapp");
  assert.equal(argv[argv.indexOf("--reply-to") + 1], "+5511999999999");
  assert.equal(argv[argv.indexOf("--message") + 1], 'O gustavo aprovou "mandar um e-mail para joao@x.com". Pode fazer agora.');
});

test("recusado: avisa a pessoa fora da conversa e não roda o agente", async () => {
  const raiz = montar(), rodou = [], enviados = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ estado: "recusado" }), decisao: "recusar", rodar: async (a) => { rodou.push(a); }, enviar: { enviarAoDono: async (t) => enviados.push(["dono", t]), enviarPeloZap: async (d, t) => enviados.push([d, t]) } });
  assert.equal(rodou.length, 0);
  assert.deepEqual(enviados, [["dono", "O gustavo não aprovou: mandar um e-mail para joao@x.com."]]);
});

test("sem chave nem destino: não faz nada", async () => {
  const raiz = montar(), rodou = [], enviados = [];
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async (d, t) => enviados.push(t) };
  for (const decisao of ["aceitar", "recusar"]) {
    await retomarPedido({ raiz, aprovacao: aprovacaoDe({ sessao: "ffffffff-0000-4000-8000-000000000000", chave: "sem-destino" }), decisao, rodar: async (a) => { rodou.push(a); }, enviar });
  }
  assert.deepEqual([rodou.length, enviados.length], [0, 0]);
});

test("avisarVencidos: pedido vencido do colaborador avisa uma vez e some da lista", async () => {
  const raiz = montar(), registro = registroEmMemoria(), agora = 50_000_000, enviados = [];
  const a = (await conferir(registro, { agente: "ana--financas", chave: SESSAO, sessao: SESSAO, ...envio, aprovador: "gustavo" }, agora)).aprovacao;
  const dono = (await conferir(registro, { agente: "gustavo", chave: "k", sessao: "s", ...envio }, agora)).aprovacao;
  const enviar = { enviarAoDono: async (t) => enviados.push(t), enviarPeloZap: async (d, t) => enviados.push(t) };
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: agora + 1000 }), []);
  assert.equal(enviados.length, 0);
  const depois = agora + VALIDADE_MS + 1000;
  const [feito, ...resto] = await avisarVencidos({ registro, raiz, enviar, agora: depois });
  assert.equal(feito, a.id);
  assert.equal(resto.length, 0);
  assert.deepEqual(enviados, ['O pedido "mandar um e-mail para joao@x.com" venceu antes da aprovação. Peça de novo se ainda precisar.']);
  assert.deepEqual(await avisarVencidos({ registro, raiz, enviar, agora: depois + 1000 }), []);
  assert.equal(enviados.length, 1);
  assert.equal((await registro.ler(dono.id)).avisado, undefined);
  assert.ok((await registro.ler(a.id)).avisado);
  // decidir depois de vencido continua dizendo que expirou
  assert.equal((await decidir(registro, { id: a.id, pessoa: "gustavo", decisao: "aceitar" }, depois + 2000)).erro, "O pedido expirou.");
});

test("chave de outra pessoa na conversa: nada é retomado", async () => {
  const raiz = montar(), rodou = [];
  await retomarPedido({ raiz, aprovacao: aprovacaoDe({ chave: "agent:bia:telegram:direct:999", sessao: "x" }), decisao: "aceitar", rodar: async (a) => { rodou.push(a); } });
  assert.equal(rodou.length, 0);
});
