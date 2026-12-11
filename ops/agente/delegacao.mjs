// Delegação: a Revy da pessoa passa um pedido a um agente dela. O agente roda na entrada própria (pessoa--agente),
// num processo à parte; se a resposta passa de 45 s, ela chega depois pelo canal da conversa.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, closeSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { numeroParaEnvio } from "../canal/whatsapp.mjs";
import { enviosDoMotor } from "../aprovacao/envios-do-motor.mjs";
import { destinoEhDaPessoa, enviarForaDaConversa } from "../aprovacao/fora-da-conversa.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { idDaEntrada, lerAgentes } from "./agentes.mjs";
import { agentesDaPessoa, donoDe, lerPessoas } from "../pessoas/pessoa.mjs";

const DEZ_MIN = 600_000;
const UM_DIA = 86_400_000;
const ONZE_MIN = 660_000;
const LIMITE_EM_ANDAMENTO = 3;
const semAcento = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const lerJson = (arquivo) => JSON.parse(readFileSync(arquivo, "utf8"));
// Grava num .tmp e renomeia: quem lê nunca vê o arquivo pela metade.
function gravarAtomico(arquivo, conteudo) {
  const tmp = `${arquivo}.${process.pid}.tmp`;
  writeFileSync(tmp, conteudo);
  renameSync(tmp, arquivo);
}
const PATH_PADRAO = "/usr/local/bin:/usr/bin:/bin";
const FRASE_FALHA = (nome) => `${nome} não conseguiu responder agora. Tente de novo em alguns minutos.`;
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
  const dono = donoDe(pessoas);
  return { ok: false, texto: `Você ainda não tem acesso ao ${nome}. Peça ao ${dono ?? "dono"}.` };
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
  if (i < 0 || !/^[0-9a-f-]+$/.test(sessao ?? "")) return null;
  try { return readFileSync(join(pastaDasDelegacoes(raiz, entrada.slice(0, i), entrada.slice(i + 2)), "sessoes", `${sessao}.chave`), "utf8") || null; } catch { return null; }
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
        lista.push({ ...lerJson(arq), base: arq.replace(/\.pedido\.json$/, "") });
      } catch { /* arquivo sumiu ou quebrado: não conta */ }
    }
  }
  return lista;
}

function limparVelhos(pasta) {
  const velho = (arq) => Date.now() - statSync(arq).mtimeMs > UM_DIA;
  for (const n of readdirSync(pasta)) {
    if (n === "sessoes") continue;
    try { if (velho(join(pasta, n))) unlinkSync(join(pasta, n)); } catch { /* já apagado */ }
  }
  const sessoes = join(pasta, "sessoes");
  let nomes = [];
  try { nomes = readdirSync(sessoes); } catch { return; }
  for (const n of nomes) {
    try { if (velho(join(sessoes, n))) unlinkSync(join(sessoes, n)); } catch { /* já apagado */ }
  }
}

// Publica a vez inteira de uma vez: grava num .tmp e faz link para o nome final. EEXIST = outro chegou antes, vale o dele.
function tomarAVez(arquivo, valor) {
  const tmp = `${arquivo}.${process.pid}.tmp`;
  writeFileSync(tmp, valor);
  try {
    linkSync(tmp, arquivo);
    return valor;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    return readFileSync(arquivo, "utf8").trim();
  } finally {
    try { unlinkSync(tmp); } catch { /* já sumiu */ }
  }
}

// A resposta só vale se o JSON está inteiro; gravação em andamento conta como "ainda não".
function lerResposta(base) {
  try { return lerJson(`${base}.resposta.json`); } catch { return null; }
}

// O PATH leva a pasta do Node que está rodando na frente: o MCP roda com o ambiente do gateway, que pode não ter o Node certo.
export function ambienteDoProcesso(raiz, { env: base = process.env } = {}) {
  const env = ambienteComRaizes(raiz, { env: base });
  const atual = env.PATH ?? env.Path ?? PATH_PADRAO;
  for (const k of Object.keys(env)) if (k.toLowerCase() === "path") delete env[k];
  env.PATH = [dirname(process.execPath), atual].join(delimiter);
  return env;
}

const PROCESSO = () => scriptDoMotor("ops/agente/delegacao-processo.mjs");

// Entrega uma vez só: quem criar <id>.entregue com `wx` entrega; o outro não faz nada. Conversa sem destino não entrega.
export async function entregarUmaVez(p, base, resposta, entregar) {
  try { closeSync(openSync(`${base}.entregue`, "wx")); } catch (err) { if (err.code === "EEXIST") return; throw err; }
  const destino = destinoDaChave(p.chave);
  if (!destino) return; // conversa do painel: a resposta fica na sessão do agente
  const nome = p.nome ?? p.agente;
  const mensagem = resposta.ok ? `${nome}: ${resposta.texto}` : FRASE_FALHA(nome);
  // A saída do agente pode trazer texto de fora (um e-mail, uma página): vai direto ao canal, nunca como mensagem de usuário da Revy.
  await entregar({ pessoa: p.pessoa, chave: p.chave, ...destino, texto: mensagem });
}

// Pedido parado: mais de 11 min, sem resposta, e a tool desistiu (atrasado) ou morreu (sem .vez). O processo à parte morreu.
function varrerParados(raiz, pessoa, entregar) {
  const base = join(raiz, "privado", pessoa, "agentes");
  let agentes = [], varridos = 0;
  try { agentes = readdirSync(base); } catch { return varridos; }
  for (const agente of agentes) {
    const pasta = pastaDasDelegacoes(raiz, pessoa, agente);
    let nomes = [];
    try { nomes = readdirSync(pasta); } catch { continue; }
    for (const n of nomes.filter((x) => x.endsWith(".pedido.json"))) {
      const arq = join(pasta, n);
      const b = arq.replace(/\.pedido\.json$/, "");
      try {
        if (Date.now() - statSync(arq).mtimeMs <= ONZE_MIN || existsSync(`${b}.resposta.json`)) continue;
        const vez = existsSync(`${b}.vez`) ? readFileSync(`${b}.vez`, "utf8").trim() : "";
        if (vez && vez !== "atrasado") continue;
        const p = lerJson(arq);
        const resposta = { ok: false, texto: FRASE_FALHA(p.nome ?? p.agente) };
        gravarAtomico(`${b}.resposta.json`, JSON.stringify(resposta));
        varridos++;
        entregarUmaVez(p, b, resposta, entregar).catch((err) => registrarLog(b, err));
      } catch { /* arquivo sumiu ou quebrado: fica para o limpador */ }
    }
  }
  return varridos;
}

// A varredura de todas as pessoas, para o timer: sem ela, um pedido que o gateway levou na reinicialização só seria dado como
// perdido na próxima delegação da mesma pessoa. Devolve quantos pedidos parados foram dados como falhos.
export function varrerTodos(raiz, { entregar = entregarNoCanal(raiz) } = {}) {
  let pessoas = [];
  try { pessoas = readdirSync(join(raiz, "privado")); } catch { return 0; }
  return pessoas.reduce((total, pessoa) => total + varrerParados(raiz, pessoa, entregar), 0);
}

function registrarLog(base, err) {
  try { appendFileSync(`${base}.log`, `${new Date().toISOString()} ${err?.message ?? err}\n`); } catch { /* sem log */ }
}

export async function delegar({ raiz, pessoa, agente, pedido, chave }, { iniciar = spawn, esperarMs = 45_000, intervaloMs = 500, entregar = entregarNoCanal(raiz) } = {}) {
  if (typeof agente !== "string" || !agente.trim() || typeof pedido !== "string" || !pedido.trim()) return "Diga o agente e o pedido.";
  // Agente não passa pedido a outro agente: a chave de uma entrada de agente (agent:pessoa--agente:...) recusa antes de gravar qualquer coisa.
  if (typeof chave === "string" && /^agent:[^:]+--/.test(chave)) return "Agente não passa pedido a outro agente.";
  const alvo = alvoDaDelegacao(raiz, pessoa, agente);
  if (!alvo.ok) return alvo.texto;
  // Até o plugin travar a chave (hook before_tool_call), ela vem do modelo: só vale a da Revy desta pessoa.
  if (typeof chave !== "string" || !chave.startsWith(`agent:${pessoa}:`)) chave = undefined;
  const pasta = pastaDasDelegacoes(raiz, pessoa, alvo.id);
  mkdirSync(join(pasta, "sessoes"), { recursive: true });
  // As delegações não vão para o git do workspace (a pasta agentes/ da pessoa, como em sincronizarAgentes).
  const ignorar = join(raiz, "privado", pessoa, "agentes", ".gitignore");
  if (!existsSync(ignorar)) writeFileSync(ignorar, "*\n");
  limparVelhos(pasta);
  varrerParados(raiz, pessoa, entregar);
  // Só promete avisar onde a entrega tardia vai ser aceita: o destino tem de ser o cadastrado da pessoa (a mesma conferência de entregarNoCanal).
  const entregavel = (c) => { const d = destinoDaChave(c); return Boolean(d) && destinoEhDaPessoa(raiz, pessoa, d); };
  const andamento = emAndamento(raiz, pessoa);
  const repetido = chave ? andamento.find((p) => p.chave === chave && p.agente === alvo.id) : undefined;
  if (repetido) {
    registrarLog(repetido.base, `nova delegação recusada: o pedido anterior ainda está em andamento (${String(pedido).replace(/\s+/g, " ").slice(0, 80)})`);
    return `${alvo.nome} ainda está cuidando do pedido anterior. ${entregavel(chave) ? "Te aviso quando terminar." : "Pergunte de novo em alguns minutos."}`;
  }
  if (andamento.length >= LIMITE_EM_ANDAMENTO) return `Já tem ${LIMITE_EM_ANDAMENTO} pedidos com a equipe em andamento. Espere um terminar.`;

  const id = randomUUID();
  const sessao = sessaoDaDelegacao(chave ?? id, alvo.id);
  const arquivo = join(pasta, `${id}.pedido.json`);
  const base = join(pasta, id);
  gravarAtomico(arquivo, JSON.stringify({ pessoa, agente: alvo.id, nome: alvo.nome, entrada: alvo.entrada, sessao, chave: chave ?? null, pedido, criado: new Date().toISOString() }, null, 2));
  if (chave) gravarAtomico(join(pasta, "sessoes", `${sessao}.chave`), chave);
  const log = openSync(`${base}.log`, "a");
  try {
    const filho = iniciar(process.execPath, [PROCESSO(), arquivo], { detached: true, stdio: ["ignore", "ignore", log], cwd: raiz, env: ambienteDoProcesso(raiz) });
    filho?.on?.("error", (err) => {
      registrarLog(base, err);
      if (!existsSync(`${base}.resposta.json`)) gravarAtomico(`${base}.resposta.json`, JSON.stringify({ ok: false }));
    });
    filho?.unref?.();
  } finally { closeSync(log); }

  const turno = (r) => (r.ok ? `${alvo.nome}: ${r.texto}` : FRASE_FALHA(alvo.nome));
  // Só promete avisar onde há para onde entregar: conversa do painel ou sem chave não tem destino, e a resposta ficaria na sessão do agente.
  const avisaAqui = entregavel(chave);
  const atrasado = avisaAqui ? `${alvo.nome} está cuidando disso, te aviso aqui.` : `${alvo.nome} ainda está trabalhando nisso. Pergunte de novo em alguns minutos.`;
  const fim = Date.now() + esperarMs;
  while (true) {
    const r = lerResposta(base);
    if (r) return tomarAVez(`${base}.vez`, "turno") === "turno" ? turno(r) : atrasado;
    if (Date.now() >= fim) break;
    await dormir(Math.min(intervaloMs, Math.max(1, fim - Date.now())));
  }
  const vez = tomarAVez(`${base}.vez`, "atrasado");
  const r = vez === "turno" ? lerResposta(base) : null;
  return r ? turno(r) : atrasado;
}

function jsonDaSaida(saida) {
  const linhas = saida.split("\n");
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (!linhas[i].startsWith("{")) continue;
    try { return JSON.parse(linhas[i]); } catch { break; }
  }
  return JSON.parse(saida.slice(saida.indexOf("{")));
}

// Roda o agente na entrada dele, pelo gateway. Custa dinheiro: o teste injeta um falso.
export function executarNoGateway(raiz, { iniciar = spawn } = {}) {
  return (p, { log = () => {} } = {}) => new Promise((resolve) => {
    const args = [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "agent", "--agent", p.entrada, "--session-id", p.sessao, "--message", p.pedido, "--json"];
    let saida = "";
    const filho = iniciar("bash", args, { cwd: raiz, env: ambienteDoProcesso(raiz), timeout: DEZ_MIN, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "pipe"] });
    filho.stdout?.on("data", (d) => { saida += d; });
    filho.stderr?.on("data", (d) => log(String(d).trim()));
    filho.on("error", (err) => { log(err.message); resolve({ ok: false }); });
    filho.on("close", (codigo) => {
      if (codigo !== 0) { log(`gateway saiu com ${codigo}`); return resolve({ ok: false }); }
      try {
        const texto = (jsonDaSaida(saida)?.result?.payloads ?? []).map((x) => x.text).filter(Boolean).join("\n").trim();
        resolve(texto ? { ok: true, texto } : { ok: false });
      } catch { log("saída do gateway sem JSON"); resolve({ ok: false }); }
    });
  });
}

// Argumentos do gateway.sh que mandam uma mensagem pela conversa de uma pessoa, no canal dela, como retomarNoTelegram/retomarNoWhatsapp.
// Sem `entrada`, roda a Revy da pessoa. `conta` (a do bot do agente, contaDaEntrada) vai junto do canal e do chat: só com
// --reply-channel e --reply-to o OpenClaw 2026.9.6 entrega pela conta padrão, a da Revy, mesmo na sessão do bot do agente.
export function argvDeEntrega(raiz, { pessoa, entrada, conta, chave, canal, destino, aviso, estado }) {
  const para = canal === "whatsapp" ? numeroParaEnvio(estado ?? estadoDoOpenClaw(), destino) : destino;
  return [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "agent", "--agent", entrada ?? pessoa, "--session-key", chave, "--message", aviso, "--deliver", "--reply-channel", canal, ...(conta ? ["--reply-account", conta] : []), "--reply-to", para];
}

// Roda o gateway.sh com esses argumentos e espera sair. Custa dinheiro quando o agente responde: o teste injeta um falso.
export function rodarNoGateway(raiz, { iniciar = spawn } = {}) {
  return (args) => new Promise((resolve, reject) => {
    const filho = iniciar("bash", args, { cwd: raiz, env: ambienteDoProcesso(raiz), timeout: DEZ_MIN, killSignal: "SIGKILL", stdio: "ignore" });
    filho.on("error", reject);
    filho.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`saiu com ${c}`))));
  });
}

// Entrega tardia: o texto final sai direto pelo canal (enviarForaDaConversa), sem turno de modelo, e só para o destino
// cadastrado da própria pessoa. A chave da conversa vem de um arquivo: sem esta conferência, uma chave forjada levaria a
// resposta do agente a outro chat ou número.
export function entregarNoCanal(raiz, { enviar = enviosDoMotor(raiz), estado } = {}) {
  return async ({ pessoa, canal, destino, texto }) => {
    if (!destinoEhDaPessoa(raiz, pessoa, { canal, destino })) throw new Error(`entrega tardia recusada: o destino não é o cadastrado de ${pessoa}`);
    const chat = canal === "whatsapp" ? numeroParaEnvio(estado ?? estadoDoOpenClaw(), destino) : destino;
    await enviarForaDaConversa(raiz, { canal, pessoa, destino: { chat } }, texto, enviar);
  };
}

export async function rodarDelegacao(arquivo, { raiz, executar = executarNoGateway(raiz), entregar = entregarNoCanal(raiz), esperarVezMs = 60_000, intervaloMs = 250 } = {}) {
  const p = lerJson(arquivo);
  const base = arquivo.replace(/\.pedido\.json$/, "");
  const log = (linha) => { for (const l of String(linha).split("\n").filter(Boolean)) registrarLog(base, l); };
  let resposta;
  try { resposta = await executar(p, { log }); } catch (err) { log(err); resposta = { ok: false }; }
  if (!resposta?.ok) resposta = { ok: false };
  gravarAtomico(`${base}.resposta.json`, JSON.stringify(resposta));

  const fim = Date.now() + esperarVezMs;
  const lerVez = () => { try { return readFileSync(`${base}.vez`, "utf8").trim(); } catch { return ""; } };
  let vez = lerVez();
  while (!vez && Date.now() < fim) { await dormir(Math.min(intervaloMs, Math.max(1, fim - Date.now()))); vez = lerVez(); }
  if (vez === "turno") return;
  await entregarUmaVez(p, base, resposta, entregar);
}
