// Executa o script de uma skill a pedido do agente (tool `rodar` do brain, spec seção 7): roda, registra o uso
// e devolve texto. Também monta a ponte do nível 2 (somente leitura). Nível 3 sem aprovação da versão atual não roda.
import { ehArriscada, precisaDeSim } from "../aprovacao/aprovacao.mjs";
import { clienteMcp, cabecalhoDaConexao, criarLeituras as leiturasOauth } from "../conexoes/mcp-conexao.mjs";
import { clienteComposio, criarLeituras as leiturasComposio, expandir } from "../conexoes/composio-mcp.mjs";
import { variavelDoToken } from "../agente/config.mjs";
import { lerIntegracoes, validarIntegracoes } from "../conexoes/integracoes.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { rodarScript, scriptDaSkill, bloqueioDoScript, marcarEnsaio, precisaDeEnsaio, copiarAntes } from "./scripts.mjs";
import { relative, sep } from "node:path";
import { registrarUso } from "../operacao/uso.mjs";

export const LIMITE_TEXTO = 20_000;
export const RECUSA = "tool não liberada para script";

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const corta = (s, n) => (s.length > n ? `${s.slice(0, n)}\n… (cortado em ${n} caracteres)` : s);

// Resultado de uma tool MCP: o conteúdo estruturado, ou o texto (JSON quando der).
function desembrulhar(r) {
  if (r?.isError) throw new Error("a tool respondeu com erro");
  if (r?.structuredContent !== undefined) return r.structuredContent;
  const t = r?.content?.find((c) => c.type === "text")?.text;
  if (typeof t !== "string") return r ?? null;
  try { return JSON.parse(t); } catch { return t; }
}

// Ponte do nível 2: `timesheet__<tool>` (com o token da pessoa) ou `<integração>__<tool>` (só dono, só as
// leituras confirmadas em config/integracoes.json). Efeito ou fora da lista: lança. Tudo injetável, para teste.
export function ponteDaPessoa(raiz, pessoa, { env = process.env, buscar = fetch, pessoas, integracoes, clienteTimesheet, clienteIntegracao } = {}) {
  const cache = new Map();
  return async (tool, params) => {
    const m = /^([a-z][a-z0-9_]*)__([A-Za-z][A-Za-z0-9_-]*)$/.exec(String(tool ?? ""));
    if (!m) throw new Error(RECUSA);
    const [, servidor, nome] = m;
    const args = objeto(params) ? params : {};
    const dados = pessoas ?? lerPessoas(raiz);
    if (servidor === "timesheet") {
      const completo = `timesheet_${pessoa}__${nome}`;
      if (!dados[pessoa]?.timesheet || precisaDeSim(completo, args) || ehArriscada(completo, args)) throw new Error(RECUSA);
      const token = env[variavelDoToken(pessoa)];
      if (!clienteTimesheet && (!env.TS_MCP_URL || !token)) throw new Error("timesheet indisponível aqui: faltam TS_MCP_URL ou o token da pessoa no ambiente do servidor brain");
      const rpc = clienteTimesheet ?? (cache.get("ts") ?? cache.set("ts", clienteMcp({ url: env.TS_MCP_URL, cabecalho: async () => ({ authorization: `Bearer ${token}` }), buscar })).get("ts"));
      return desembrulhar(await rpc("tools/call", { name: nome, arguments: args }));
    }
    if (dados[pessoa]?.dono !== true) throw new Error(RECUSA);
    const i = validarIntegracoes(integracoes ?? lerIntegracoes(raiz))[servidor];
    if (!i || !i.tools.includes(nome) || precisaDeSim(tool, args) || ehArriscada(tool, args)) throw new Error(RECUSA);
    let leituras = cache.get(servidor);
    if (!leituras) {
      if (clienteIntegracao) leituras = clienteIntegracao(servidor, i);
      else if (i.modo === "leitura") leituras = leiturasComposio({ tools: i.tools, chamar: clienteComposio({ url: expandir(i.url, env), headers: Object.fromEntries(Object.entries(i.headers ?? {}).map(([k, v]) => [k, expandir(v, env)])), buscar }) });
      else if (i.login === "oauth") leituras = leiturasOauth({ tools: i.tools, rpc: clienteMcp({ url: i.url, ...cabecalhoDaConexao({ raiz, nome: servidor, buscar }), buscar }) });
      else throw new Error(RECUSA);
      cache.set(servidor, leituras);
    }
    return desembrulhar(await leituras.executar(nome, args));
  };
}

// Nível 3: a primeira execução de cada versão aprovada é ensaio; as outras copiam antes o que o script grava.
export async function executar(raiz, { pessoa, skill, acao, entrada, ponte, agora = Date.now() }) {
  let def = null, recusou = false;
  try { def = scriptDaSkill(raiz, skill, acao); } catch { /* o runner devolve o erro */ }
  const nivel = def?.nivel ?? null;
  const uso = (resultado, modo = nivel === 3 ? "escrita" : "leitura") => registrarUso(raiz, { pessoa, alvo: `${skill}/${acao}`, tipo: "script", modo, resultado, args: entrada });
  const barrado = bloqueioDoScript(raiz, skill, acao);
  if (barrado) { await uso("barrado", "escrita"); return `Erro no script: ${barrado}`; }
  const ensaio = nivel === 3 && precisaDeEnsaio(raiz, skill, acao);
  let copia = null;
  if (nivel === 3 && !ensaio) {
    try { copia = copiarAntes(raiz, def, agora); } catch (e) { await uso("erro"); return `Erro no script: ${e.message}`; }
  }
  const usar = ponte ?? ponteDaPessoa(raiz, pessoa);
  const r = await rodarScript(raiz, {
    skill, acao, entrada, ensaio,
    ponte: async (tool, params) => { try { return await usar(tool, params); } catch (e) { if (e.message === RECUSA) recusou = true; throw e; } },
  });
  await uso(r.ok ? "ok" : recusou || nivel === null ? "barrado" : "erro");
  if (!r.ok) return `Erro no script: ${r.erro}`;
  const texto = corta(JSON.stringify(r.saida ?? null, null, 2) ?? "null", LIMITE_TEXTO);
  if (ensaio) {
    marcarEnsaio(raiz, skill, acao);
    return `Ensaio: o script não mudou nada; abaixo está o que ele faria. Mostre à pessoa. A próxima execução vale de verdade.\n${texto}`;
  }
  return copia ? `${texto}\n(Antes de rodar, copiei o que o script grava para ${relative(raiz, copia).split(sep).join("/")}.)` : texto;
}

// O "sim" do nível 3 mora em ops/skills/scripts.mjs; reexportado aqui para quem já importava daqui.
export { aprovadasDoScript, contarScript, liberarScript, revogarScript, simDoScript } from "./scripts.mjs";
