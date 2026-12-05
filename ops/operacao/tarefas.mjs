// Tarefas que o workspace declara em config/tarefas.json: scripts do cliente (ex.: tarefas/exemplo.mjs), fora do motor, rodados pela rodada lenta do timer no horário. `{ "<nome>": { "arquivo": "tarefas/x.mjs", "diarioAs": "06:00" | "cada": "1h", "env": ["VAR", ...] } }`. Mesmas regras de config/mcps.json (ops/agente/mcps-workspace.mjs). O script recebe só as variáveis declaradas, mais BRAIN_MOTOR e BRAIN_WORKSPACE, roda com cwd no workspace e importa do motor o que precisar; o que ele mexer vai no commit do git-sync da mesma rodada. Resultado no log das rotinas (estado/crons.log, linha com `tarefa` e sem `id`). Sem config/tarefas.json nada roda e nada é escrito.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pastaDeEstado } from "../aprovacao/crons.mjs";
import { ambienteDoFilho } from "../claude-code/ambiente.mjs";
import { arquivoCronsLog } from "../comum/caminhos.mjs";
import { diaDe, limparFrase, registrarErro } from "../comum/erros.mjs";
import { raizDoMotor } from "../comum/raizes.mjs";
import { gravarAtomico } from "../comum/util.mjs";

const NOME = /^[a-z][a-z0-9-]{0,40}$/;
const VARIAVEL = /^[A-Z][A-Z0-9_]*$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const CADA = /^([1-9]\d*)(min|h)$/;
const MAX_SAIDA = 64 * 1024;
const ESTADO = "brain-tarefas-estado.json";
const MINUTOS_MIN = 15;
const MINUTOS_MAX = 24 * 60;
const CHAVE_RESUMO = /^[a-z][a-zA-Z0-9]{0,30}$/;

export const TEMPO_MAX_MS = 600000;

const objetoSimples = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

// O `cada` em minutos, já validado contra CADA.
function minutosDe(cada) {
  const [, n, unidade] = CADA.exec(cada);
  return Number(n) * (unidade === "h" ? 60 : 1);
}

// O primeiro motivo que impede a tarefa de existir; null quando ela vale.
function motivo(raiz, nome, m, env) {
  if (!NOME.test(nome)) return "nome inválido";
  if (!objetoSimples(m)) return "não é um objeto";
  const a = m.arquivo;
  // A barra invertida é recusada, não trocada por "/": no Linux ela é letra de nome de arquivo.
  if (typeof a !== "string" || !a.trim() || isAbsolute(a) || a.includes("\\") || !/\.(mjs|js)$/.test(a)) return "arquivo inválido";
  const abs = resolve(raiz, a);
  const rel = relative(resolve(raiz), abs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return "arquivo fora do workspace";
  if (!existsSync(abs) || !statSync(abs).isFile()) return `arquivo ${a} não existe`;
  const relReal = relative(realpathSync(raiz), realpathSync(abs));
  if (!relReal || relReal.startsWith("..") || isAbsolute(relReal)) return "arquivo fora do workspace";
  const temDiario = m.diarioAs !== undefined;
  const temCada = m.cada !== undefined;
  if (temDiario === temCada) return "horário: use diarioAs (HH:MM) ou cada (ex.: 1h), um dos dois";
  if (temDiario) {
    if (!HORA.test(m.diarioAs)) return "diarioAs inválido (HH:MM)";
  } else {
    const minutos = CADA.test(m.cada) ? minutosDe(m.cada) : NaN;
    if (!Number.isFinite(minutos) || minutos < MINUTOS_MIN || minutos > MINUTOS_MAX) return "cada inválido (de 15min a 24h)";
  }
  if (!Array.isArray(m.env) || m.env.some((v) => typeof v !== "string" || !VARIAVEL.test(v))) return "env inválido";
  const faltando = m.env.filter((v) => !String(env[v] ?? "").trim());
  if (faltando.length) return `variável faltando no .env: ${faltando.join(", ")}`;
  return null;
}

export function lerTarefas(raiz, { env = process.env, registrar = registrarErro } = {}) {
  const invalidas = [];
  const avisar = (nome, motivo) => {
    invalidas.push({ nome, motivo });
    try { registrar(raiz, { origem: "timer", tipo: "tarefa-invalida", frase: `${nome}: ${motivo}`, unico: true }); } catch { /* log indisponível */ }
  };
  let dado;
  try {
    dado = JSON.parse(readFileSync(join(raiz, "config", "tarefas.json"), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") avisar("?", `config/tarefas.json não é JSON válido: ${e.message}`);
    return { tarefas: {}, invalidas };
  }
  if (!objetoSimples(dado)) {
    avisar("?", "config/tarefas.json não é um objeto");
    return { tarefas: {}, invalidas };
  }
  const tarefas = {};
  for (const [nome, m] of Object.entries(dado)) {
    const efetivo = NOME.test(nome) ? nome : "?";
    const ruim = motivo(raiz, nome, m, env);
    if (ruim) { avisar(efetivo, ruim); continue; }
    tarefas[nome] = m.diarioAs !== undefined
      ? { arquivo: m.arquivo, env: [...m.env], diarioAs: m.diarioAs }
      : { arquivo: m.arquivo, env: [...m.env], cada: m.cada, minutos: minutosDe(m.cada) };
  }
  return { tarefas, invalidas };
}

const FORMATO_HORA = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const horaLocal = (agora) => {
  const p = Object.fromEntries(FORMATO_HORA.formatToParts(new Date(agora)).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
};

export function devida(tarefa, estado, agora) {
  if (tarefa.diarioAs !== undefined) return horaLocal(agora) >= tarefa.diarioAs && estado?.ok !== diaDe(agora);
  return !Number.isFinite(estado?.tentativa) || agora - estado.tentativa >= tarefa.minutos * 60_000 - 60_000;
}

function executar(abs, { cwd, env, tempoMaxMs }) {
  return new Promise((fim) => {
    let saida = "", erro = "", passou = false, filho;
    const cortar = (s) => (s.length > MAX_SAIDA ? s.slice(-MAX_SAIDA) : s);
    // No POSIX o filho lidera o próprio grupo, para o timeout matar também os netos que herdaram o stdio.
    const grupo = process.platform !== "win32";
    try { filho = spawn(process.execPath, [abs], { cwd, env, windowsHide: true, detached: grupo, stdio: ["ignore", "pipe", "pipe"] }); }
    catch { return fim({ causa: "não iniciou", saida, erro }); }
    const matar = () => {
      try {
        if (grupo) process.kill(-filho.pid, "SIGKILL");
        else spawnSync("taskkill", ["/pid", String(filho.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      } catch { /* o grupo já acabou */ }
      try { filho.kill("SIGKILL"); } catch { /* idem */ }
    };
    let acabou = false;
    const concluir = (causa) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(relogio);
      filho.stdout.destroy();
      filho.stderr.destroy();
      fim({ causa, saida, erro });
    };
    const causaDe = (codigo) => (passou ? "passou do tempo máximo" : codigo === 0 ? null : `saiu com código ${codigo}`);
    const relogio = setTimeout(() => { passou = true; matar(); }, tempoMaxMs);
    filho.stdout.on("data", (d) => { saida = cortar(saida + d); });
    filho.stderr.on("data", (d) => { erro = cortar(erro + d); });
    filho.on("error", () => concluir("não iniciou"));
    filho.on("close", (codigo) => concluir(causaDe(codigo)));
    // Um neto com o pipe aberto segura o 'close': no 'exit' esperamos um instante a saída e soltamos.
    filho.on("exit", (codigo) => { setTimeout(() => concluir(causaDe(codigo)), passou ? 0 : 500).unref(); });
  });
}

// A última linha não vazia, se for um objeto simples: só números finitos e booleanos, nas 10 primeiras chaves válidas.
function resumoDe(saida) {
  const linhas = String(saida ?? "").split("\n").filter((l) => l.trim());
  if (!linhas.length) return undefined;
  let dado;
  try { dado = JSON.parse(linhas.at(-1)); } catch { return undefined; }
  if (!objetoSimples(dado)) return undefined;
  const resumo = {};
  for (const [k, v] of Object.entries(dado)) {
    if (!CHAVE_RESUMO.test(k)) continue;
    if (!(typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)))) continue;
    resumo[k] = v;
    if (Object.keys(resumo).length === 10) break;
  }
  return Object.keys(resumo).length ? resumo : undefined;
}

// A linha do Error, não o rodapé "Node.js v..." que o Node põe depois do stack.
function linhaDoErro(texto) {
  const linhas = String(texto ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const comErro = linhas.find((l) => l.includes("Error:"));
  if (comErro) return comErro;
  return [...linhas].reverse().find((l) => !l.startsWith("Node.js v")) ?? "(sem saída de erro)";
}

function lerEstado(arquivo) {
  try {
    const lido = JSON.parse(readFileSync(arquivo, "utf8"));
    return objetoSimples(lido) ? lido : {};
  } catch {
    return {};
  }
}

export async function rodarTarefas(raiz, { agora = Date.now(), env = process.env, motor = raizDoMotor(), tempoMaxMs = TEMPO_MAX_MS, registrar = registrarErro } = {}) {
  const { tarefas, invalidas } = lerTarefas(raiz, { env, registrar });
  const falhas = invalidas.map((i) => ({ tarefa: i.nome, causa: `declaração inválida: ${i.motivo}` }));
  const nomes = Object.keys(tarefas);
  if (!nomes.length && !invalidas.length) return null;
  if (!nomes.length) return { rodadas: [], falhas };

  const arquivoEstado = join(pastaDeEstado(raiz), ESTADO);
  const estado = lerEstado(arquivoEstado);
  const arquivoLog = arquivoCronsLog(raiz);
  const registrarLinha = (linha) => {
    mkdirSync(dirname(arquivoLog), { recursive: true });
    appendFileSync(arquivoLog, JSON.stringify({ quando: new Date(agora).toISOString(), ...linha }) + "\n");
  };
  const rodadas = [];
  for (const nome of nomes) {
    const tarefa = tarefas[nome];
    const anterior = objetoSimples(estado[nome]) ? estado[nome] : undefined;
    if (!devida(tarefa, anterior, agora)) continue;
    estado[nome] = { ...(anterior ?? {}), tentativa: agora };
    gravarAtomico(arquivoEstado, JSON.stringify(estado));
    const declaradas = Object.fromEntries(tarefa.env.map((v) => [v, String(env[v])]));
    const ambiente = { ...ambienteDoFilho(env), ...declaradas, BRAIN_MOTOR: motor, BRAIN_WORKSPACE: raiz };
    const inicio = Date.now();
    const { causa, saida, erro } = await executar(resolve(raiz, tarefa.arquivo), { cwd: raiz, env: ambiente, tempoMaxMs });
    const ms = Date.now() - inicio;
    const resumo = resumoDe(saida);
    const ok = causa === null;
    if (ok) {
      estado[nome] = { ...estado[nome], ok: diaDe(agora) };
      gravarAtomico(arquivoEstado, JSON.stringify(estado));
    }
    registrarLinha({ tarefa: nome, ok, ms, ...(resumo ? { resumo } : {}), ...(causa ? { erro: causa } : {}) });
    if (!ok) {
      registrar(raiz, { origem: "timer", tipo: "tarefa", frase: `${nome}: ${causa}`, agora, unico: true });
      console.error(`tarefa ${nome}: ${limparFrase(linhaDoErro(erro))}`);
      falhas.push({ tarefa: nome, causa });
    }
    rodadas.push({ tarefa: nome, ok, ms, ...(resumo ? { resumo } : {}) });
  }
  return { rodadas, falhas };
}
