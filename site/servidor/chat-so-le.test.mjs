// O chat das tarefas só lê, mesmo com "Age sozinho" e "Sempre deixar": o turno inteiro (permissões e hooks de verdade), nas quatro
// combinações das duas chaves. O gateway e o agente chamado por este: ops/agente/plugin/autonomia.test.mjs.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { naTabela } from "../../ops/aprovacao/autonomia-banco.mjs";
import { S, comBanco } from "../../ops/testes/esteira-de-teste.mjs";
import { painelDoChat } from "../../ops/testes/painel-do-chat.mjs";
import { usarNoTurno } from "../../ops/testes/turno-do-claude.mjs";

const usar = (ferramenta, argumentos = {}) => ["mcp__composio__usar_ferramenta", { ferramenta, argumentos }], nav = (acao, p = {}) => [`mcp__navegador__browser_${acao}`, p];
const GRAVA = [
  usar("GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS", { owner: "acme", repo: "x", path: "a.md", branch: "main", content: "x", message: "x" }), usar("GITHUB_MERGE_A_PULL_REQUEST", { owner: "acme", repo: "x", pull_number: 1 }),
  usar("GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT", { owner: "acme", repo: "x", workflow_id: "d.yml", ref: "main" }), usar("GITHUB_CREATE_A_PULL_REQUEST", { owner: "acme", repo: "x", title: "x", head: "a", base: "main" }),
];
const AGE = [nav("click", { element: "Merge pull request" }), nav("type", { element: "Comentário", text: "oi", submit: true }), nav("fill_form", { fields: [{ name: "Título", value: "x" }] }), nav("press_key", { key: "Enter" }), nav("evaluate", { function: "() => document.title" }), nav("navigate", { url: "javascript:document.forms[0].submit()" })];
const LE = [usar("GITHUB_GET_A_REPOSITORY", { owner: "acme", repo: "x" }), nav("navigate", { url: "https://github.com/acme/x/pull/1" }), nav("snapshot"), nav("take_screenshot")];

async function comContas(t, banco, chat) {
  const p = await painelDoChat(t, banco, { chat, claude: { env: { PATH: process.env.PATH, COMPOSIO_U: "u", BRAIN_NAVEGADOR_PERFIL: join(tmpdir(), "chat-so-le-perfil") } } }), cfg = (n) => join(p.raiz, "config", n);
  const ag = JSON.parse(readFileSync(cfg("agentes.json"), "utf8")); ag.agentes.dev.contas = ["gh_a", "navegador"]; writeFileSync(cfg("agentes.json"), JSON.stringify(ag));
  writeFileSync(cfg("integracoes.json"), JSON.stringify({ composio: { url: "${COMPOSIO_U}", modo: "leitura", toolkits: { github: ["GITHUB_GET_A_REPOSITORY"] } } }));
  writeFileSync(cfg("composio-contas.json"), JSON.stringify({ migrado: true, contas: { gh_a: { toolkit: "github", dona: "ana", apelido: "a" } }, pendentes: [] }));
  p.claudeCode.ciclo.navegador = () => "local-playwright";
  return p;
}
const cada = async (o, banco, lista) => { const r = []; for (const [tool, entrada] of lista) r.push(await usarNoTurno(o, banco, tool, entrada)); return r; };
const todas = (lista, x) => lista.map(() => x);

for (const chat of [false, true]) for (const sozinho of [false, true]) {
  comBanco(`chat ${chat ? "ligado" : "desligado"}, "Age sozinho" ${sozinho ? "ligado" : "desligado"}: a conversa e a rotina que nasceu no chat`, async (t, banco) => {
    const p = await comContas(t, banco, chat), quem = { agente: "dev", nascido: "" }, tabela = naTabela(async () => banco);
    if (sozinho) await tabela.ligar(quem, "ana");
    else if (chat) await tabela.liberar(quem, { acao: "composio__github_merge_a_pull_request", conta: "gh_a" }, "ana"); // "Sempre deixar" também não vale
    const r = await p.dizer("oi", S(1), async () => "ok");
    assert.equal(r.status, 200, r.erro);
    const [o] = p.turnos, livre = !chat && sozinho;
    assert.deepEqual(await cada(o, banco, GRAVA), todas(GRAVA, livre ? "passou" : "pediu"), "GitHub, na conversa");
    assert.deepEqual(await cada(o, banco, AGE), todas(AGE, chat ? "pediu" : "passou"), "navegador que age, na conversa");
    assert.deepEqual(await cada(o, banco, LE), todas(LE, "passou"), "leitura, na conversa");
    assert.deepEqual((await cada(o, banco, [["Edit"], ["Bash"]])), chat ? ["negou", "negou"] : ["passou", "passou"]);
    // A rotina que nasceu no chat só lê, também depois de o chat ser desligado; a comum segue o agente.
    writeFileSync(join(p.raiz, "config", "crons.json"), JSON.stringify([{ id: "r1", pessoa: "ana", agente: "dev", horario: "0 8 * * *", titulo: "x", prompt: "x", versao: "a1", soLe: true }, { id: "r2", pessoa: "ana", agente: "dev", horario: "0 8 * * *", titulo: "x", prompt: "x", versao: "a1" }]));
    const rotina = async (id, mais) => { await p.claudeCode.enviar({ texto: "oi", conversa: S(id === "r1" ? 2 : 3), pessoa: "ana", agente: "dev", modelo: "claude-code:haiku", rotina: { id, versao: "a1", ...mais } }); return p.turnos.at(-1); };
    const doChat = await rotina("r1", { soLe: true });
    assert.deepEqual([await cada(doChat, banco, GRAVA), await cada(doChat, banco, AGE.slice(0, 1)), await cada(doChat, banco, LE)], [todas(GRAVA, "pediu"), ["pediu"], todas(LE, "passou")], "a rotina do chat");
    assert.equal(Boolean(doChat.mcpConfig.mcpServers.equipe), chat, "com o chat desligado, ninguém mais sabe que ela veio dele: ela não chama outro agente");
    const comum = await rotina("r2");
    assert.deepEqual(await cada(comum, banco, GRAVA.slice(0, 1)), [livre ? "passou" : "pediu"], "a rotina comum");
  });
}
