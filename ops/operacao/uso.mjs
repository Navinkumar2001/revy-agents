// Registro de uso (spec do agente da empresa, seção 6): pessoa, tool ou script, leitura ou escrita,
// resultado, quando e o hash dos argumentos. Os argumentos em si nunca são gravados.
//
// Quem grava: o plugin brain-tetos (ops/agente/plugin), a cada tool chamada pelo agente, e os scripts das
// skills (fase 7) por registrarUso. Quem lê: a tela Pessoas do painel.
// Gravar é melhor esforço: banco fora ou não configurado não pode atrapalhar a tool.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { bancoPreguicoso, urlDoBanco } from "../comum/banco.mjs";
import { instanteLocal, fuso } from "../comum/fuso.mjs";

export const TIPOS_USO = ["tool", "script"];
export const MODOS_USO = ["leitura", "escrita"];
export const RESULTADOS_USO = ["ok", "erro", "barrado"];
// Como a ação com efeito passou: o agente age sozinho, o dono marcou "Sempre deixar", ou alguém aprovou aquela vez.
export const PASSOU = ["sozinho", "sempre", "aprovado"];
// Colunas da migração 040: só entram no comando quando a linha tem o dado.
const EXTRAS = ["passou", "conta", "destino", "chamada", "agente"];
export const LIMITE_LISTA = 200;
// O registro é para o dono ver o uso recente; 90 dias é o suficiente e a tabela não cresce sem fim.
export const DIAS_RETENCAO = 90;

function estavel(v) {
  if (Array.isArray(v)) return `[${v.map(estavel).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${estavel(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
export const hashDosArgs = (args) => createHash("sha256").update(estavel(args ?? {})).digest("hex");

// As tools de arquivo (read, write, edit) mexem só na área privada da pessoa: ficam de fora.
export const deveRegistrar = (toolName) => /__/.test(String(toolName ?? "")) || /^web_/.test(String(toolName ?? ""));

// A fase de scripts passou a chamar os argumentos de `argumentos` e a recusa de `recusado`; o painel e a
// migração 011 usam `args` e `barrado`. Um só registro, os dois nomes.
function normalizar({ pessoa, tipo = "tool", alvo, modo, resultado, args, argumentos, passou, conta, destino, chamada, agente, quando = new Date() }) {
  return { pessoa, tipo, alvo, modo, resultado: resultado === "recusado" ? "barrado" : resultado, args: args ?? argumentos, quando, ...(PASSOU.includes(passou) && { passou }), ...(conta && { conta: String(conta).slice(0, 200) }), ...(destino && { destino: String(destino).slice(0, 500) }), ...(chamada && { chamada: String(chamada).slice(0, 200) }), ...(agente && { agente: String(agente).slice(0, 64) }) };
}

export function usoNoBanco(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  return {
    async registrar(entrada) {
      const { pessoa, tipo, alvo, modo, resultado, args, quando, ...mais } = normalizar(entrada);
      if (typeof pessoa !== "string" || !pessoa) throw new Error("uso sem pessoa");
      if (typeof alvo !== "string" || !alvo) throw new Error("uso sem tool ou script");
      if (!TIPOS_USO.includes(tipo)) throw new Error(`tipo de uso inválido: ${tipo}`);
      if (!MODOS_USO.includes(modo)) throw new Error(`modo de uso inválido: ${modo}`);
      if (!RESULTADOS_USO.includes(resultado)) throw new Error(`resultado de uso inválido: ${resultado}`);
      const extras = EXTRAS.filter((c) => mais[c]);
      await q(`insert into registro_uso (${["pessoa, tipo, alvo, modo, resultado, hash_args, quando", ...extras].join(", ")}) values ($1, $2, $3, $4, $5, $6, $7${extras.map((_, i) => `, $${i + 8}`).join("")})`, [pessoa, tipo, alvo.slice(0, 200), modo, resultado, hashDosArgs(args), quando, ...extras.map((c) => mais[c])]);
    },
    // A chamada que passou e não deu certo (o Claude Code só avisa depois).
    async falhou(chamada) { await q("update registro_uso set resultado = 'erro' where chamada = $1 and resultado = 'ok'", [chamada]); },
    // Do mais novo ao mais velho; `pessoa` filtra.
    async listar({ pessoa, limite = 50 } = {}) {
      const n = Math.min(Math.max(1, Number(limite) || 50), LIMITE_LISTA);
      const { rows } = pessoa
        ? await q("select pessoa, tipo, alvo, modo, resultado, hash_args, quando, passou, conta, destino, agente from registro_uso where pessoa = $1 order by quando desc, id desc limit $2", [pessoa, n])
        : await q("select pessoa, tipo, alvo, modo, resultado, hash_args, quando, passou, conta, destino, agente from registro_uso order by quando desc, id desc limit $1", [n]);
      return rows.map(({ hash_args, quando, passou, conta, destino, agente, ...r }) => ({ ...r, hash: hash_args, quando: quando.toISOString(), ...(passou && { passou }), ...(conta && { conta }), ...(destino && { destino }), ...(agente && { agente }) }));
    },
    async daPessoa(pessoa, limite = 100) {
      return this.listar({ pessoa, limite });
    },
    async desde(ms, ate = Date.now()) {
      const { rows } = await q("select pessoa, tipo, alvo, modo, resultado, hash_args, quando from registro_uso where quando >= $1 and quando < $2 order by quando, id", [new Date(ms), new Date(ate)]);
      return rows.map(({ hash_args, quando, ...r }) => ({ ...r, hash: hash_args, quando: quando.toISOString() }));
    },
    // Apaga o que passou da retenção. O timer chama numa rodada; a tabela é pequena e o índice por data ajuda.
    async limparAntigos({ dias = DIAS_RETENCAO } = {}) {
      const n = Math.min(Math.max(1, Number(dias) || DIAS_RETENCAO), 3650);
      const { rowCount } = await q("delete from registro_uso where quando < now() - make_interval(days => $1)", [n]);
      return rowCount ?? 0;
    },
  };
}

// Um registro por raiz, aberto no primeiro uso. Sem BRAIN_DB_URL não grava (testes, máquina sem banco).
const porRaiz = new Map();
// A mesma interface, na memória, para os testes que não querem o Postgres.
export function usoEmMemoria() {
  const linhas = [];
  const linha = (r, i) => ({ pessoa: r.pessoa, tipo: r.tipo, alvo: r.alvo, modo: r.modo, resultado: r.resultado, hash: hashDosArgs(r.args), quando: r.quando.toISOString(), ...(r.passou && { passou: r.passou }), ...(r.conta && { conta: r.conta }), ...(r.destino && { destino: r.destino }), ...(r.agente && { agente: r.agente }), _i: i });
  return {
    async registrar(entrada) { const r = normalizar(entrada); linhas.push(r); },
    async falhou(chamada) { for (const l of linhas) if (l.chamada === chamada && l.resultado === "ok") l.resultado = "erro"; },
    async daPessoa(pessoa, limite = 100) {
      return linhas.map(linha).filter((l) => l.pessoa === pessoa).sort((a, b) => b._i - a._i).slice(0, limite).map(({ _i, ...l }) => l);
    },
    async desde(ms, ate = Date.now()) {
      return linhas.map(linha).filter((l) => Date.parse(l.quando) >= ms && Date.parse(l.quando) < ate).sort((a, b) => a._i - b._i).map(({ _i, ...l }) => l);
    },
  };
}

export function usoDe(raiz) {
  const chave = resolve(raiz);
  if (!porRaiz.has(chave)) porRaiz.set(chave, urlDoBanco({ raiz }) ? usoNoBanco(bancoPreguicoso({ raiz })) : null);
  return porRaiz.get(chave);
}
export function usarUso(raiz, uso) { porRaiz.set(resolve(raiz), uso); }

// Para quem grava fora do plugin (os scripts da fase 7): { pessoa, tipo, alvo, modo, resultado, args }.
export async function registrarUso(raiz, entrada) {
  try { const uso = usoDe(raiz); if (!uso) return false; await uso.registrar(entrada); return true; } catch { return false; }
}
export async function usoFalhou(raiz, chamada) {
  try { if (chamada) await usoDe(raiz)?.falhou(String(chamada).slice(0, 200)); } catch { /* o registro é melhor esforço */ }
}

// ---- Gasto das respostas do painel ----
// Gasto das respostas do painel (migração 008): custo por resposta, total da conversa e do mês da pessoa,
// e quanto do mês foi no Claude, que tem teto (claudeUsdPorMes em config/tetos.json).

// Começo do mês corrente em São Paulo, como instante.
export function inicioDoMes(agora = Date.now()) {
  const [ano, mes] = new Intl.DateTimeFormat("en-CA", { timeZone: fuso(), year: "numeric", month: "2-digit" }).format(new Date(agora)).split("-");
  return new Date(instanteLocal(`${ano}-${mes}-01`));
}

export function criarGastos(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  return {
    async registrar({ pessoa, conversa = null, modelo, custo }) {
      const valor = Number(custo);
      if (!Number.isFinite(valor) || valor < 0) return;
      await q("insert into gastos (pessoa, conversa, modelo, custo) values ($1, $2, $3, $4)", [pessoa, conversa, modelo, valor]);
    },
    async resumo(pessoa, { conversa = null, agora = Date.now() } = {}) {
      const { rows: [r] } = await q(
        `select coalesce(sum(custo) filter (where criado >= $2), 0) as mes,
                coalesce(sum(custo) filter (where criado >= $2 and modelo like 'anthropic/%'), 0) as claude,
                coalesce(sum(custo) filter (where conversa = $3::uuid), 0) as conversa
         from gastos where pessoa = $1`,
        [pessoa, inicioDoMes(agora), conversa],
      );
      return { mes: Number(r.mes), claudeMes: Number(r.claude), conversa: Number(r.conversa) };
    },
  };
}
