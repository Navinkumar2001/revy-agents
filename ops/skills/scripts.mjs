// scripts.mjs: scripts + scripts-cabecalho + scripts-sim + scripts-backup.
import { spawn } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { linhaJson } from "../comum/linhas.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { EXECUCOES_COM_SIM } from "../aprovacao/rotinas.mjs";
import { relativo, arquivoScriptsSim, pastaBackups } from "../comum/caminhos.mjs";

// ---- scripts ----
// Executor de scripts de skill (spec do agente da empresa, seção 7).
// Nível 1 e 2: Node com --permission (lê só a pasta da skill e a ponte, escreve só no tmp, sem processo filho),
// ambiente vazio. Nível 3: direto na máquina, com o ambiente mínimo do sistema mais as chaves que declarou.
// O modo de permissão NÃO bloqueia rede: isso é checado antes da fila.
// Protocolo em linhas JSON: stdin recebe {"entrada":...} e depois respostas da ponte; stdout devolve
// {"ponte":{id,tool,params}} (pedido de tool, só nível 2) e por fim {"saida":...}.
export const LIMITE_SAIDA = 1024 * 1024;
export const ARQUIVO_PONTE = fileURLToPath(new URL("./scripts-ponte.mjs", import.meta.url));
export const ARQUIVO_PRELOAD = fileURLToPath(new URL("./scripts-preload.mjs", import.meta.url));

export function scriptDaSkill(raiz, skill, acao) {
  if (typeof skill !== "string" || !NOME_SKILL.test(skill)) throw new Error(`Nome de skill inválido: ${skill}`);
  if (typeof acao !== "string" || !NOME_ACAO.test(acao)) throw new Error(`Nome de ação inválido: ${acao}`);
  let pasta = resolve(raiz, "Skills", skill);
  if (existsSync(pasta)) pasta = realpathSync(pasta); // o modo de permissão compara caminho real (macOS: /var -> /private/var)
  const md = join(pasta, "SKILL.md");
  if (!existsSync(md)) throw new Error(`Skill inexistente: ${skill}`);
  const def = scriptsDoCabecalho(readFileSync(md, "utf8")).find((s) => s.acao === acao);
  if (!def) throw new Error(`A skill ${skill} não declara o script ${acao}`);
  const arquivo = join(pasta, "scripts", `${acao}.mjs`);
  if (!existsSync(arquivo)) throw new Error(`Arquivo do script ausente: Skills/${skill}/scripts/${acao}.mjs`);
  if (!realpathSync(arquivo).startsWith(realpathSync(pasta) + sep)) throw new Error("O script precisa ficar dentro da pasta da skill");
  return { skill, acao, nivel: def.nivel, dominios: def.dominios, tools: def.tools, chaves: def.chaves, grava: def.grava, arquivo };
}

// O que o Windows (ou Unix) precisa para um processo Node funcionar; nenhuma chave do .env.
const AMBIENTE_DO_SISTEMA = ["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "SYSTEMDRIVE", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "LANG", "TZ"];

// Nível 3 recebe só isto. O nome é comparado sem caixa (no Windows, Path e PATH são a mesma variável).
export function ambienteDoNivel3(chaves = [], env = process.env) {
  const quer = new Set([...AMBIENTE_DO_SISTEMA, ...chaves].map((k) => k.toUpperCase()));
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && quer.has(k.toUpperCase())));
}

function sandboxDoNode(def, { tmp, ponte }) {
  return def.nivel === 3 ? [] : [
    "--permission",
    `--allow-fs-read=${dirname(dirname(def.arquivo))}`,
    `--allow-fs-read=${ponte}`,
    `--allow-fs-write=${tmp}`,
    `--allow-fs-read=${ARQUIVO_PRELOAD}`,
    "--disallow-code-generation-from-strings",
    `--import=${pathToFileURL(ARQUIVO_PRELOAD).href}`,
  ];
}

export function argumentosDoNode(def, { tmp, ponte = ARQUIVO_PONTE }) {
  return [...sandboxDoNode(def, { tmp, ponte }), def.arquivo, pathToFileURL(ponte).href];
}

// Roda os casos de um script pelo rodarScript (fora do sandbox; o script, dentro dele, no isolamento do nível).
// Com `codigo`, testa numa cópia da pasta da skill com o script declarado; sem ele, testa o que já está em `raiz`.
// Devolve { ok, saida }: saida lista os casos que falharam (nome, esperado, recebido), aparada.
export async function rodarCasos(raiz, { skill, acao, nivel, dominios = [], tools = [], chaves = [], grava = [], codigo, casos, tempoMs = TEMPO_MAXIMO_MS, tmpBase }) {
  let lista;
  try { lista = validarCasos(casos); } catch (e) { return { ok: false, saida: e.message }; }
  const tmp = realpathSync(mkdtempSync(join(tmpBase ?? tmpdir(), "casos-script-")));
  try {
    let base = raiz;
    if (codigo !== undefined) {
      const pasta = join(tmp, "Skills", skill);
      cpSync(join(raiz, "Skills", skill), pasta, { recursive: true });
      const md = join(pasta, "SKILL.md");
      writeFileSync(md, comScriptDeclarado(readFileSync(md, "utf8"), { acao, nivel, dominios, tools, chaves, grava }));
      mkdirSync(join(pasta, "scripts"), { recursive: true });
      writeFileSync(join(pasta, "scripts", `${acao}.mjs`), codigo);
      base = tmp;
    }
    const falhas = [];
    const fim = Date.now() + tempoMs;
    const mostra = (v) => JSON.stringify(v) ?? "undefined";
    for (const c of lista) {
      const fixa = c.ponte ?? {};
      const ponte = async (tool) => {
        if (!Object.hasOwn(fixa, tool)) throw new Error(`a ponte do caso não responde a ${tool}`);
        return fixa[tool];
      };
      // Nível 3 roda direto na máquina: os casos vão em ensaio, para a checagem não mexer em nada.
      const r = await rodarScript(base, { skill, acao, entrada: c.entrada, ponte, tempoMs: Math.max(1, fim - Date.now()), tmpBase, ensaio: nivel === 3 });
      if ("erro" in c) {
        if (r.ok) falhas.push(`${c.nome}: esperava erro com "${c.erro}", recebeu saída ${mostra(r.saida)}`);
        else if (!r.erro.includes(c.erro)) falhas.push(`${c.nome}: esperava erro com "${c.erro}", recebeu "${r.erro}"`);
      } else if (!r.ok) falhas.push(`${c.nome}: esperava ${mostra(c.saida)}, deu erro "${r.erro}"`);
      else if (!isDeepStrictEqual(r.saida, c.saida)) falhas.push(`${c.nome}: esperava ${mostra(c.saida)}, recebeu ${mostra(r.saida)}`);
    }
    return { ok: !falhas.length, saida: falhas.map((f) => f.slice(0, 300)).join(" | ").slice(0, 1000) };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

// `ensaio`: o script recebe ensaio() verdadeiro e não deve mudar nada (nível 3: primeira execução e casos).
export async function rodarScript(raiz, { skill, acao, entrada, ponte = null, tempoMs = TEMPO_MAXIMO_MS, tmpBase, env = process.env, ensaio }) {
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  let def;
  try { def = scriptDaSkill(raiz, skill, acao); } catch (e) { return { ok: false, erro: e.message, ms: ms() }; }
  const tmp = mkdtempSync(join(tmpBase ?? tmpdir(), "script-"));
  try {
    return await new Promise((fim) => {
      const filho = spawn(process.execPath, argumentosDoNode(def, { tmp: realpathSync(tmp) }), {
        cwd: tmp, env: def.nivel === 3 ? ambienteDoNivel3(def.chaves, env) : {}, stdio: ["pipe", "pipe", "pipe"],
      });
      let saida, buf = "", err = "", estourou = false, acabou = false;
      const terminar = (r) => { if (acabou) return; acabou = true; clearTimeout(timer); fim({ ...r, ms: ms() }); };
      const timer = setTimeout(() => { estourou = true; filho.kill("SIGKILL"); }, tempoMs);
      const escrever = (obj) => { if (!filho.stdin.destroyed) filho.stdin.write(linhaJson(obj)); };
      filho.stdin.on("error", () => {});
      escrever({ entrada, ensaio: ensaio === true });

      async function tratarPonte(p) {
        const id = p?.id;
        try {
          if (def.nivel !== 2 || typeof ponte !== "function") throw new Error("este script não tem ponte");
          if (typeof p.tool !== "string" || !def.tools.includes(p.tool)) throw new Error(`tool não declarada no script: ${p.tool}`);
          escrever({ ponte: { id, resultado: await ponte(p.tool, p.params ?? {}) } });
        } catch (e) { escrever({ ponte: { id, erro: String(e?.message ?? e).slice(0, 300) } }); }
      }
      const linha = (l) => {
        let j; try { j = JSON.parse(l); } catch { return; }
        if (j && typeof j === "object" && j.ponte) tratarPonte(j.ponte);
        else if (j && typeof j === "object" && "saida" in j) saida = j;
      };
      filho.stdout.on("data", (d) => {
        buf += d;
        if (buf.length > LIMITE_SAIDA) { estourou = "saida"; filho.kill("SIGKILL"); return; }
        const partes = buf.split("\n"); buf = partes.pop();
        partes.forEach(linha);
      });
      filho.stderr.on("data", (d) => { err = (err + d).slice(-LIMITE_SAIDA); });
      filho.on("error", (e) => terminar({ ok: false, erro: `não consegui iniciar o script: ${e.message}` }));
      filho.on("close", (codigo) => {
        if (buf.trim()) linha(buf);
        if (estourou === true) return terminar({ ok: false, erro: "tempo esgotado" });
        if (estourou === "saida") return terminar({ ok: false, erro: "saída grande demais" });
        if (codigo !== 0) {
          const ultima = err.split("\n").filter((x) => x.trim() && !/^\s+at /.test(x) && !/^Node\.js v/.test(x) && !/^[\s^~]+$/.test(x)).pop() ?? "";
          return terminar({ ok: false, erro: `script saiu com código ${codigo}${ultima ? `: ${ultima.trim().slice(0, 300)}` : ""}` });
        }
        if (!saida) return terminar({ ok: false, erro: "saída não é JSON" });
        terminar({ ok: true, saida: saida.saida });
      });
    });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

// ---- scripts-cabecalho ----
// Contrato dos scripts de skill (spec do agente da empresa, seção 7).
// O SKILL.md declara os scripts numa linha do frontmatter, em JSON:
//   scripts: [{"acao":"calcular","nivel":1}, {"acao":"buscar","nivel":2,"tools":["brain_horas"]}]
// Nível 3 lista em "chaves" as variáveis de ambiente que recebe (o resto do .env não chega a ele) e em
// "grava" as pastas ou arquivos que altera (copiados antes de cada execução de verdade).
// Cada um mora em Skills/<skill>/scripts/<acao>.mjs, com <acao>.casos.json ao lado:
// lista de 1 a 50 casos { nome, entrada, saida } ou { nome, entrada, erro: "trecho" } (nível 2: "ponte" opcional,
// { "<tool>": resultado fixo }). O brain roda cada caso pelo executor e compara a saída por igualdade profunda.
// Recebe JSON pela entrada padrão e devolve JSON na saída padrão; nível 2 chama tools pela ponte.
export const NIVEIS = [1, 2, 3];
export const TEMPO_MAXIMO_MS = 60_000;
export const NOME_ACAO = /^[a-z][a-z0-9-]{0,39}$/;
export const NOME_SKILL = /^[a-z][a-z0-9-]{0,59}$/;
export const NOME_CHAVE = /^[A-Z][A-Z0-9_]{0,63}$/;

// Devolve a lista validada, [] quando a skill não declara scripts, ou lança com o motivo.
export function scriptsDoCabecalho(texto) {
  const fm = String(texto).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return [];
  const linha = fm[1].split(/\r?\n/).find((l) => /^scripts:/.test(l));
  if (!linha) return [];
  let lista;
  try { lista = JSON.parse(linha.slice("scripts:".length).trim()); }
  catch { throw new Error("scripts: precisa ser uma lista em JSON numa linha só"); }
  if (!Array.isArray(lista) || !lista.length) throw new Error("scripts: lista vazia ou não é lista");
  const vistas = new Set();
  return lista.map((s, i) => {
    const onde = `scripts[${i}]`;
    if (s === null || typeof s !== "object" || Array.isArray(s)) throw new Error(`${onde}: precisa ser objeto`);
    const extra = Object.keys(s).filter((k) => !["acao", "nivel", "dominios", "tools", "chaves", "grava"].includes(k));
    if (extra.length) throw new Error(`${onde}: campo desconhecido ${extra.join(", ")}`);
    if (typeof s.acao !== "string" || !NOME_ACAO.test(s.acao)) throw new Error(`${onde}: acao em minúsculas, números e hífen`);
    if (vistas.has(s.acao)) throw new Error(`${onde}: acao repetida ${s.acao}`);
    vistas.add(s.acao);
    if (!NIVEIS.includes(s.nivel)) throw new Error(`${onde}: nivel 1, 2 ou 3`);
    for (const campo of ["dominios", "tools", "chaves", "grava"]) {
      if (s[campo] === undefined) continue;
      if (!Array.isArray(s[campo]) || s[campo].some((v) => typeof v !== "string" || !v)) throw new Error(`${onde}: ${campo} é lista de texto`);
    }
    if (s.nivel === 1 && (s.dominios?.length || s.tools?.length)) throw new Error(`${onde}: nível 1 não usa dominios nem tools`);
    if (s.nivel !== 3 && s.chaves?.length) throw new Error(`${onde}: só o nível 3 recebe chaves`);
    if (s.nivel !== 3 && s.grava?.length) throw new Error(`${onde}: só o nível 3 declara grava`);
    const fora = (s.grava ?? []).find((g) => g.replaceAll("\\", "/").split("/").includes(".."));
    if (fora) throw new Error(`${onde}: grava sem "..": ${fora}`);
    const ruim = (s.chaves ?? []).find((c) => !NOME_CHAVE.test(c));
    if (ruim) throw new Error(`${onde}: chave em maiúsculas, números e _: ${ruim}`);
    return { acao: s.acao, nivel: s.nivel, dominios: s.dominios ?? [], tools: s.tools ?? [], chaves: [...new Set(s.chaves ?? [])].sort(), grava: [...new Set(s.grava ?? [])] };
  });
}

// Põe (ou troca) o script na linha `scripts:` do frontmatter; o resto do texto fica byte a byte igual.
export function comScriptDeclarado(texto, { acao, nivel, dominios = [], tools = [], chaves = [], grava = [] }) {
  const fm = String(texto).match(/^---(\r?\n)([\s\S]*?)\r?\n---/);
  if (!fm) throw new Error("o SKILL.md não tem frontmatter");
  const nl = fm[1];
  const existentes = scriptsDoCabecalho(texto).filter((s) => s.acao !== acao);
  const enxuto = (s) => ({ acao: s.acao, nivel: s.nivel, ...(s.dominios?.length ? { dominios: s.dominios } : {}), ...(s.tools?.length ? { tools: s.tools } : {}), ...(s.chaves?.length ? { chaves: s.chaves } : {}), ...(s.grava?.length ? { grava: s.grava } : {}) });
  const nova = `scripts: ${JSON.stringify([...existentes, { acao, nivel, dominios, tools, chaves, grava }].map(enxuto))}`;
  scriptsDoCabecalho(`---\n${nova}\n---`); // confere que o resultado vale
  const linhas = fm[2].split(/\r?\n/);
  const i = linhas.findIndex((l) => /^scripts:/.test(l));
  if (i >= 0) linhas[i] = nova; else linhas.push(nova);
  return `---${nl}${linhas.join(nl)}${nl}---${texto.slice(fm[0].length)}`;
}

export const MAX_CASOS = 50;

// Confere o texto (ou a lista) de casos de um script. Devolve a lista ou lança com o motivo em português.
export function validarCasos(texto) {
  let lista = texto;
  if (typeof texto === "string") {
    try { lista = JSON.parse(texto); } catch { throw new Error("casos: precisa ser JSON válido"); }
  }
  if (!Array.isArray(lista) || !lista.length) throw new Error("casos: precisa ser uma lista com pelo menos 1 caso");
  if (lista.length > MAX_CASOS) throw new Error(`casos: no máximo ${MAX_CASOS} casos`);
  const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  lista.forEach((c, i) => {
    const onde = `casos[${i}]`;
    if (!objeto(c)) throw new Error(`${onde}: precisa ser objeto`);
    const extra = Object.keys(c).filter((k) => !["nome", "entrada", "saida", "erro", "ponte"].includes(k));
    if (extra.length) throw new Error(`${onde}: campo desconhecido ${extra.join(", ")}`);
    if (typeof c.nome !== "string" || !c.nome.trim()) throw new Error(`${onde}: nome é texto não vazio`);
    if (!("entrada" in c)) throw new Error(`${onde}: falta entrada`);
    if (("saida" in c) === ("erro" in c)) throw new Error(`${onde}: informe saida ou erro, só um dos dois`);
    if ("erro" in c && (typeof c.erro !== "string" || !c.erro)) throw new Error(`${onde}: erro é um trecho de texto`);
    if ("ponte" in c && !objeto(c.ponte)) throw new Error(`${onde}: ponte é objeto { tool: resultado }`);
  });
  return lista;
}

// ---- scripts-sim ----
// Estado do nível 3, guardado em estado/scripts-sim.json, uma entrada por <skill>/<acao>:
//   versao       hash do arquivo do script mais chaves e grava declarados; mudou algum, a entrada recomeça
//   aprovacao    { proposta, por: [{ por, papel, quando }], em, chaves } — dono e desenvolvedor que aprovaram esta versão
//   ensaiado     a primeira execução desta versão já rodou em ensaio (não muda nada, conta o que faria)
//   aprovadas    execuções com "sim"; a partir de EXECUCOES_COM_SIM o script passa sem perguntar (igual às rotinas)
//   liberado     um dono liberou antes das 5
//   revogado     { por, em } — um dono cortou: o script não roda até uma nova proposta ser aprovada
// Script de nível 3 sem aprovação da versão atual (editado fora da fila, por exemplo) não roda.
export const ARQUIVO_SIM = relativo.scriptsSim;

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const lerSim = (raiz) => { try { const j = JSON.parse(readFileSync(arquivoScriptsSim(raiz), "utf8")); return objeto(j) ? j : {}; } catch { return {}; } };
export const versaoDoScript = (def) => createHash("sha256").update(readFileSync(def.arquivo)).update(`\0${JSON.stringify(def.chaves ?? [])}\0${JSON.stringify(def.grava ?? [])}`).digest("hex").slice(0, 16);
const chaveDe = (def) => `${def.skill}/${def.acao}`;
const doScript = (raiz, def) => {
  const versao = versaoDoScript(def), e = lerSim(raiz)[chaveDe(def)];
  return e?.versao === versao ? e : { versao, aprovacao: null, aprovadas: 0, liberado: false };
};
function gravarSim(raiz, def, e) {
  mkdirSync(dirname(arquivoScriptsSim(raiz)), { recursive: true });
  gravarAtomico(arquivoScriptsSim(raiz), JSON.stringify({ ...lerSim(raiz), [chaveDe(def)]: e }, null, 2) + "\n");
}
const passaSozinho = (e) => e.liberado === true || e.aprovadas >= EXECUCOES_COM_SIM;

// Por que este script de nível 3 não pode rodar agora, ou null. Níveis 1 e 2 nunca são barrados aqui.
export function bloqueioDoScript(raiz, skill, acao) {
  let def;
  try { def = scriptDaSkill(raiz, skill, acao); } catch { return null; }
  if (def.nivel !== 3) return null;
  const e = doScript(raiz, def);
  if (e.revogado) return `script revogado por @${e.revogado.por} em ${e.revogado.em.slice(0, 10)}; precisa de nova proposta`;
  if (!e.aprovacao) return "esta versão do script não foi aprovada por um dono e um desenvolvedor";
  return null;
}

// Chamado quando a proposta de nível 3 é aplicada: guarda quem aprovou esta versão e zera a contagem.
export function registrarAprovacao(raiz, skill, acao, { proposta, aprovacoes, agora = Date.now() }) {
  const def = scriptDaSkill(raiz, skill, acao);
  gravarSim(raiz, def, { versao: versaoDoScript(def), aprovacao: { proposta, por: aprovacoes, em: new Date(agora).toISOString(), chaves: def.chaves, grava: def.grava }, ensaiado: false, aprovadas: 0, liberado: false });
  return ARQUIVO_SIM;
}

// Script de nível 3 aprovado que ainda pede "sim" devolve o cartão. Barrado, passando sozinho ou outro nível: null.
export function simDoScript(raiz, skill, acao, entrada) {
  let def;
  try { def = scriptDaSkill(raiz, skill, acao); } catch { return null; }
  if (def.nivel !== 3 || bloqueioDoScript(raiz, skill, acao) || passaSozinho(doScript(raiz, def))) return null;
  const e = JSON.stringify(entrada ?? {});
  const ensaio = precisaDeEnsaio(raiz, skill, acao);
  return {
    titulo: ensaio ? `Ensaiar o script ${skill}/${acao} (primeira vez: não muda nada)` : `Rodar o script ${skill}/${acao}`,
    onde: "Script de skill (roda na máquina)",
    detalhes: [["Entrada", e.length > 160 ? `${e.slice(0, 159)}…` : e], ["Chaves", def.chaves.join(", ") || "nenhuma"], ...(def.grava.length && !ensaio ? [["Copia antes", def.grava.join(", ")]] : [])],
  };
}
// Primeira execução de uma versão aprovada roda em ensaio. Entrada sem o campo já passou dessa fase.
export function precisaDeEnsaio(raiz, skill, acao) {
  let def;
  try { def = scriptDaSkill(raiz, skill, acao); } catch { return false; }
  return def.nivel === 3 && doScript(raiz, def).ensaiado === false;
}
export function marcarEnsaio(raiz, skill, acao) {
  const def = scriptDaSkill(raiz, skill, acao);
  gravarSim(raiz, def, { ...doScript(raiz, def), ensaiado: true });
}
export function contarScript(raiz, skill, acao) {
  const def = scriptDaSkill(raiz, skill, acao), e = doScript(raiz, def);
  gravarSim(raiz, def, { ...e, aprovadas: e.aprovadas + 1 });
}
export function liberarScript(raiz, skill, acao, { por, ehDono }) {
  if (!ehDono(por)) throw new Error("só um dono libera script de nível 3");
  const def = scriptDaSkill(raiz, skill, acao), e = doScript(raiz, def);
  if (!e.aprovacao) throw new Error("esta versão do script não foi aprovada");
  if (e.aprovadas < EXECUCOES_COM_SIM) throw new Error(`faltam execuções aprovadas: ${e.aprovadas} de ${EXECUCOES_COM_SIM}`);
  gravarSim(raiz, def, { ...e, liberado: true });
}
export function revogarScript(raiz, skill, acao, { por, ehDono, agora = Date.now() }) {
  if (!ehDono(por)) throw new Error("só um dono revoga script de nível 3");
  const def = scriptDaSkill(raiz, skill, acao);
  if (def.nivel !== 3) throw new Error("só script de nível 3 é revogado");
  gravarSim(raiz, def, { ...doScript(raiz, def), liberado: false, revogado: { por, em: new Date(agora).toISOString() } });
  return ARQUIVO_SIM;
}
export const aprovadasDoScript = (raiz, skill, acao) => doScript(raiz, scriptDaSkill(raiz, skill, acao)).aprovadas;

// O que o painel mostra dos scripts de uma skill. Script declarado sem arquivo aparece com `erro`.
export function estadoDosScripts(raiz, skill) {
  let lista;
  try { lista = scriptsDoCabecalho(readFileSync(join(raiz, "Skills", skill, "SKILL.md"), "utf8")); } catch { return []; }
  return lista.map((s) => {
    let def;
    try { def = scriptDaSkill(raiz, skill, s.acao); } catch (e) { return { acao: s.acao, nivel: s.nivel, erro: e.message }; }
    const base = { acao: def.acao, nivel: def.nivel, tools: def.tools, chaves: def.chaves, ...(def.nivel === 3 ? { grava: def.grava } : {}) };
    if (def.nivel !== 3) return base;
    const e = doScript(raiz, def);
    return { ...base, versao: e.versao, aprovacao: e.aprovacao, aprovadas: e.aprovadas, ensaiado: e.ensaiado !== false, passaSozinho: passaSozinho(e), revogado: e.revogado ?? null, bloqueio: bloqueioDoScript(raiz, skill, s.acao) };
  });
}

// ---- scripts-backup ----
// Cópia do que um script de nível 3 declara em `grava`, antes de cada execução de verdade.
// Fica em estado/backups/scripts/<skill>-<acao>/<quando>/, fora do git e fora do alcance do agente; guarda as MAX_COPIAS últimas.
// Caminho relativo é da pasta do brain; absoluto vale como está. O que não existe é pulado.
export const MAX_COPIAS = 5;
export const MAX_BYTES = 100 * 1024 * 1024;

function tamanho(caminho, limite) {
  const st = lstatSync(caminho);
  if (st.isSymbolicLink()) return 0;
  if (!st.isDirectory()) return st.size;
  let total = 0;
  for (const nome of readdirSync(caminho)) {
    total += tamanho(join(caminho, nome), limite - total);
    if (total > limite) break;
  }
  return total;
}

// Devolve a pasta da cópia, ou null quando não há o que copiar. Grande demais: lança, e o script não roda.
export function copiarAntes(raiz, def, agora = Date.now()) {
  const alvos = (def.grava ?? []).map((g) => (isAbsolute(g) ? g : join(raiz, g))).filter((c) => existsSync(c));
  if (!alvos.length) return null;
  let total = 0;
  for (const c of alvos) {
    total += tamanho(c, MAX_BYTES - total);
    if (total > MAX_BYTES) throw new Error(`o que o script grava passa de ${MAX_BYTES / 1024 / 1024} MB; não deu para copiar antes`);
  }
  const base = join(pastaBackups(raiz), "scripts", `${def.skill}-${def.acao}`);
  const pasta = join(base, new Date(agora).toISOString().replace(/[:.]/g, "-"));
  mkdirSync(pasta, { recursive: true });
  alvos.forEach((c, i) => cpSync(c, join(pasta, `${i + 1}-${basename(c)}`), { recursive: true, verbatimSymlinks: true }));
  for (const velha of readdirSync(base).sort().slice(0, -MAX_COPIAS)) rmSync(join(base, velha), { recursive: true, force: true });
  return pasta;
}
