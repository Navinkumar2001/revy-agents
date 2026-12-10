// Delegação: a Revy da pessoa passa um pedido a um agente dela. O agente roda na entrada própria (pessoa--agente),
// num processo à parte; se a resposta passa de 45 s, ela chega depois pelo canal da conversa.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { numeroParaEnvio } from "../canal/whatsapp.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { idDaEntrada, lerAgentes } from "./agentes.mjs";
import { agentesDaPessoa, donoDe, lerPessoas } from "../pessoas/pessoa.mjs";

const DEZ_MIN = 600_000;
const UM_DIA = 86_400_000;
const LIMITE_EM_ANDAMENTO = 3;
const semAcento = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const lerJson = (arquivo) => JSON.parse(readFileSync(arquivo, "utf8"));
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export function pastaDasDelegacoes(raiz, pessoa, agente) { return join(raiz, "privado", pessoa, "agentes", agente, "delegacoes"); }

// O pedido é o id ou o nome do agente, sem diferença de caixa nem de acento. A Revy não conta.
export function alvoDaDelegacao(raiz, pessoa, pedido) {
  const pessoas = lerPessoas(raiz);
  const agentes = lerAgentes(raiz);
  const procurado = semAcento(pedido);
  const permitidos = agentesDaPessoa(pessoas[pessoa], agentes);
  const acha = (ids) => ids.find((id) => semAcento(id) === procurado || semAcento(agentes[id].nome) === procurado);
  const id = procurado ? acha(permitidos) : undefined;
  if (id) return { ok: true, id, nome: agentes[id].nome, entrada: idDaEntrada(pessoa, id) };
  const existente = procurado ? acha(Object.keys(agentes).filter((i) => i !== "revy")) : undefined;
  const nome = existente ? agentes[existente].nome : String(pedido ?? "").trim();
  return { ok: false, texto: `Você ainda não tem acesso ao ${nome}. Peça ao ${donoDe(pessoas)}.` };
}

// UUID determinístico: a mesma conversa com o mesmo agente cai na mesma sessão, e o agente guarda o contexto.
export function sessaoDaDelegacao(chave, agente) {
  const h = createHash("sha256").update(`${chave}\n${agente}`).digest("hex");
  const variante = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variante}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// Hook before_tool_call do plugin: a chave da conversa vem do contexto, nunca do modelo.
export function paramsComChave({ toolName, params }, ctx) {
  if (!/^brain_[a-z0-9-]+__perguntar_ao_agente$/.test(toolName ?? "")) return undefined;
  const { chave: _modelo, ...resto } = params ?? {};
  return { params: ctx?.sessionKey ? { ...resto, chave: ctx.sessionKey } : resto };
}

export function destinoDaChave(chave) {
  const chat = /:telegram:direct:(\d+)$/.exec(chave ?? "")?.[1];
  if (chat) return { canal: "telegram", destino: chat };
  const numero = /(\+\d+)$/.exec(chave ?? "")?.[1];
  if (numero) return { canal: "whatsapp", destino: numero };
  return null;
}

export function chaveDaSessao(raiz, entrada, sessao) {
  const i = entrada.indexOf("--");
  if (i < 0) return null;
  try { return lerJson(join(pastaDasDelegacoes(raiz, entrada.slice(0, i), entrada.slice(i + 2)), "sessoes.json"))[sessao] ?? null; } catch { return null; }
}

// Em andamento: pedido com menos de 10 min e sem resposta.
function emAndamento(raiz, pessoa) {
  const base = join(raiz, "privado", pessoa, "agentes");
  const lista = [];
  let agentes = [];
  try { agentes = readdirSync(base); } catch { return lista; }
  for (const agente of agentes) {
    const pasta = pastaDasDelegacoes(raiz, pessoa, agente);
    let nomes = [];
    try { nomes = readdirSync(pasta); } catch { continue; }
    for (const n of nomes.filter((x) => x.endsWith(".pedido.json"))) {
      const arq = join(pasta, n);
      try {
        if (Date.now() - statSync(arq).mtimeMs >= DEZ_MIN || existsSync(arq.replace(/\.pedido\.json$/, ".resposta.json"))) continue;
        lista.push(lerJson(arq));
      } catch { /* arquivo sumiu ou quebrado: não conta */ }
    }
  }
  return lista;
}

function limparVelhos(pasta) {
  for (const n of readdirSync(pasta)) {
    if (n === "sessoes.json") continue;
    try { if (Date.now() - statSync(join(pasta, n)).mtimeMs > UM_DIA) unlinkSync(join(pasta, n)); } catch { /* já apagado */ }
  }
}

// Cria <id>.vez com `wx`; se já existe, vale o que está nele.
function tomarAVez(arquivo, valor) {
  try {
    const fd = openSync(arquivo, "wx");
    try { writeFileSync(fd, valor); } finally { closeSync(fd); }
    return valor;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    return readFileSync(arquivo, "utf8").trim();
  }
}

// O PATH leva a pasta do Node que está rodando na frente: o MCP roda com o ambiente do gateway, que pode não ter o Node certo.
function ambienteDoProcesso(raiz) {
  const env = ambienteComRaizes(raiz);
  const atual = env.PATH ?? env.Path ?? "";
  for (const k of Object.keys(env)) if (k.toLowerCase() === "path") delete env[k];
  env.PATH = [dirname(process.execPath), atual].filter(Boolean).join(delimiter);
  return env;
}

const PROCESSO = () => scriptDoMotor("ops/agente/delegacao-processo.mjs");

export async function delegar({ raiz, pessoa, agente, pedido, chave }, { iniciar = spawn, esperarMs = 45_000, intervaloMs = 500 } = {}) {
  const alvo = alvoDaDelegacao(raiz, pessoa, agente);
  if (!alvo.ok) return alvo.texto;
  const pasta = pastaDasDelegacoes(raiz, pessoa, alvo.id);
  mkdirSync(pasta, { recursive: true });
  limparVelhos(pasta);
  const andamento = emAndamento(raiz, pessoa);
  if (chave && andamento.some((p) => p.chave === chave && p.agente === alvo.id)) return `${alvo.nome} ainda está cuidando do pedido anterior. Te aviso quando terminar.`;
  if (andamento.length >= LIMITE_EM_ANDAMENTO) return `Já tem ${LIMITE_EM_ANDAMENTO} pedidos com a equipe em andamento. Espere um terminar.`;

  const id = randomUUID();
  const sessao = sessaoDaDelegacao(chave ?? id, alvo.id);
  const arquivo = join(pasta, `${id}.pedido.json`);
  const base = join(pasta, id);
  writeFileSync(arquivo, JSON.stringify({ pessoa, agente: alvo.id, nome: alvo.nome, entrada: alvo.entrada, sessao, chave: chave ?? null, pedido, criado: new Date().toISOString() }, null, 2));
  if (chave) {
    let indice = {};
    try { indice = lerJson(join(pasta, "sessoes.json")); } catch { /* primeiro pedido */ }
    writeFileSync(join(pasta, "sessoes.json"), JSON.stringify({ ...indice, [sessao]: chave }, null, 2));
  }
  const filho = iniciar(process.execPath, [PROCESSO(), arquivo], { detached: true, stdio: "ignore", cwd: raiz, env: ambienteDoProcesso(raiz) });
  filho?.on?.("error", () => {});
  filho?.unref?.();

  const fim = Date.now() + esperarMs;
  while (true) {
    if (existsSync(`${base}.resposta.json`)) {
      const vez = tomarAVez(`${base}.vez`, "turno");
      if (vez === "turno") {
        const r = lerJson(`${base}.resposta.json`);
        return r.ok ? `${alvo.nome}: ${r.texto}` : `${alvo.nome} não conseguiu responder agora. Tente de novo em alguns minutos.`;
      }
      return `${alvo.nome} está cuidando disso, te aviso aqui.`;
    }
    if (Date.now() >= fim) break;
    await dormir(Math.min(intervaloMs, Math.max(1, fim - Date.now())));
  }
  const vez = tomarAVez(`${base}.vez`, "atrasado");
  if (vez === "turno" && existsSync(`${base}.resposta.json`)) {
    const r = lerJson(`${base}.resposta.json`);
    return r.ok ? `${alvo.nome}: ${r.texto}` : `${alvo.nome} não conseguiu responder agora. Tente de novo em alguns minutos.`;
  }
  return `${alvo.nome} está cuidando disso, te aviso aqui.`;
}

// Roda o agente na entrada dele, pelo gateway. Custa dinheiro: o teste injeta um falso.
export function executarNoGateway(raiz, { iniciar = spawn } = {}) {
  return (p) => new Promise((resolve) => {
    const args = [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "agent", "--agent", p.entrada, "--session-id", p.sessao, "--message", p.pedido, "--json"];
    let saida = "";
    const filho = iniciar("bash", args, { cwd: raiz, env: ambienteDoProcesso(raiz), timeout: DEZ_MIN, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"] });
    filho.stdout?.on("data", (d) => { saida += d; });
    filho.on("error", () => resolve({ ok: false }));
    filho.on("close", (codigo) => {
      if (codigo !== 0) return resolve({ ok: false });
      try {
        const json = JSON.parse(saida.slice(saida.indexOf("{")));
        const texto = (json?.result?.payloads ?? []).map((x) => x.text).filter(Boolean).join("\n").trim();
        resolve(texto ? { ok: true, texto } : { ok: false });
      } catch { resolve({ ok: false }); }
    });
  });
}

// Manda a mensagem pelo canal da conversa, como retomarNoTelegram/retomarNoWhatsapp.
export function entregarNoCanal(raiz, { iniciar = spawn, estado } = {}) {
  return ({ pessoa, chave, canal, destino, aviso }) => new Promise((resolve, reject) => {
    const para = canal === "whatsapp" ? numeroParaEnvio(estado ?? estadoDoOpenClaw(), destino) : destino;
    const args = [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "agent", "--agent", pessoa, "--session-key", chave, "--message", aviso, "--deliver", "--reply-channel", canal, "--reply-to", para];
    const filho = iniciar("bash", args, { cwd: raiz, env: ambienteDoProcesso(raiz), timeout: DEZ_MIN, killSignal: "SIGKILL", stdio: "ignore" });
    filho.on("error", reject);
    filho.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`saiu com ${c}`))));
  });
}

export async function rodarDelegacao(arquivo, { raiz, executar = executarNoGateway(raiz), entregar = entregarNoCanal(raiz), esperarVezMs = 60_000, intervaloMs = 250 } = {}) {
  const p = lerJson(arquivo);
  const base = arquivo.replace(/\.pedido\.json$/, "");
  let resposta;
  try { resposta = await executar(p); } catch { resposta = { ok: false }; }
  if (!resposta?.ok) resposta = { ok: false };
  writeFileSync(`${base}.resposta.json`, JSON.stringify(resposta));

  const fim = Date.now() + esperarVezMs;
  while (!existsSync(`${base}.vez`) && Date.now() < fim) await dormir(Math.min(intervaloMs, Math.max(1, fim - Date.now())));
  let vez = "";
  try { vez = readFileSync(`${base}.vez`, "utf8").trim(); } catch { /* a tool morreu: entrega */ }
  if (vez === "turno") return;
  const destino = destinoDaChave(p.chave);
  if (!destino) return; // conversa do painel: a resposta fica na sessão do agente
  const nome = p.nome ?? p.agente;
  const mensagem = resposta.ok ? `${nome}: ${resposta.texto}` : `${nome} não conseguiu responder agora. Tente de novo em alguns minutos.`;
  const aviso = `${nome} terminou. Mande à pessoa exatamente esta mensagem, sem comentar:

${mensagem}`;
  await entregar({ pessoa: p.pessoa, chave: p.chave, ...destino, aviso });
}
