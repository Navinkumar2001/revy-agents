// Delegação: um agente da pessoa (a Revy ou outro) pergunta a outro agente dela. O chamado roda na entrada própria
// (pessoa ou pessoa--agente), com as permissões dele, num processo à parte; se a resposta passa de 45 s, ela chega depois
// pelo canal da conversa onde a pessoa está.
//
// Corrente: o pedido da pessoa pode passar de agente em agente (A pergunta a B, B pergunta a C). Cada pedido guarda no
// arquivo a origem (a chave da conversa com a pessoa), quem está esperando e o id da corrente; o teto conta as conversas
// da corrente inteira num diretório à parte. Nada disso vem do modelo: a chave e a sessão de quem chama vêm do plugin
// (paramsComChave) ou do ambiente do MCP no Claude Code, e o resto sai dos arquivos.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, closeSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { numeroParaEnvio } from "../canal/whatsapp.mjs";
import { enviosDoMotor } from "../aprovacao/envios-do-motor.mjs";
import { destinoEhDaPessoa, entradaDoBotDaChave, enviarForaDaConversa } from "../aprovacao/fora-da-conversa.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { agenteDaEntrada, idDaEntrada, idValido, lerAgentes, pessoaDaEntrada, REVY } from "./agentes.mjs";
import { agentesDaPessoa, donoDe, lerPessoas } from "../pessoas/pessoa.mjs";

const DEZ_MIN = 600_000;
const UM_DIA = 86_400_000;
const ONZE_MIN = 660_000;
const LIMITE_EM_ANDAMENTO = 3;
// Conversas entre agentes por pedido da pessoa, somando a corrente inteira (não é por agente).
export const TETO_DA_CORRENTE = 4;
export const FRASE_TETO = `Já foram ${TETO_DA_CORRENTE} conversas entre agentes neste pedido, o máximo. Não pergunte a mais ninguém: responda com o que você já tem.`;
export const FRASE_SEM_CONVERSA = "Não consegui identificar esta conversa, então não passei o pedido.";
export const FRASE_JA_TERMINOU = "O pedido que você está atendendo já terminou, então não passei adiante. Responda com o que você já tem.";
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

// O pedido é o id ou o nome do agente, sem diferença de caixa nem de acento. Vale a Revy da pessoa e os agentes a que ela
// tem acesso (agentesDaPessoa: colaborador só alcança os dele). `quem` (id do agente que pergunta) não pergunta a si mesmo.
export function alvoDaDelegacao(raiz, pessoa, pedido, { quem } = {}) {
  const pessoas = lerPessoas(raiz);
  const agentes = lerAgentes(raiz);
  const procurado = semAcento(pedido);
  const permitidos = [REVY, ...agentesDaPessoa(pessoas[pessoa], agentes)];
  const acha = (ids) => ids.find((id) => semAcento(id) === procurado || semAcento(agentes[id]?.nome) === procurado);
  const id = procurado ? acha(permitidos) : undefined;
  if (id && id === quem) return { ok: false, texto: `Você é ${agentes[id].nome}: não dá para perguntar a si mesmo. Responda você.` };
  if (id) return { ok: true, id, nome: agentes[id].nome, entrada: idDaEntrada(pessoa, id) };
  const existente = procurado ? acha(Object.keys(agentes).filter((i) => i !== REVY)) : undefined;
  const nome = existente ? agentes[existente].nome : String(pedido ?? "").trim();
  const dono = donoDe(pessoas);
  return { ok: false, texto: `Você ainda não tem acesso ao ${nome}. Peça ao ${dono ?? "dono"}.` };
}

// Quem pergunta, pela chave da conversa (agent:<entrada>:...): só entrada da própria pessoa, a Revy ou um agente com id válido.
export function quemChama(pessoa, chave) {
  const entrada = /^agent:([^:]+):[^:]/.exec(typeof chave === "string" ? chave : "")?.[1];
  if (!entrada || pessoaDaEntrada(entrada) !== pessoa) return null;
  const agente = agenteDaEntrada(entrada);
  if (agente !== REVY && !idValido(agente)) return null;
  return { entrada, agente };
}

// UUID determinístico: a mesma conversa com o mesmo agente cai na mesma sessão, e o agente guarda o contexto.
export function sessaoDaDelegacao(chave, agente) {
  const h = createHash("sha256").update(`${chave}\n${agente}`).digest("hex");
  const variante = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variante}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// Hook before_tool_call do plugin: a chave da conversa, a sessão e o turno vêm do contexto, nunca do modelo. Os três vão
// sempre (null quando o contexto não tem): params devolvidos juntam aos da chamada, e um campo omitido deixaria o do modelo.
export const EH_PERGUNTAR = /^brain_[a-z0-9-]+__perguntar_ao_agente$/;
const doContexto = (v) => (typeof v === "string" && v ? v : null);
export function paramsComChave({ toolName, params }, ctx) {
  if (!EH_PERGUNTAR.test(toolName ?? "")) return undefined;
  const { chave: _c, sessao: _s, turno: _t, ...resto } = params ?? {};
  return { params: { ...resto, chave: doContexto(ctx?.sessionKey), sessao: doContexto(ctx?.sessionId), turno: doContexto(ctx?.runId) } };
}

// Numa sessão aberta por delegação, o que tem efeito fora sem passar pelo "sim" (comando na máquina, script de skill,
// prospecção) fica barrado pelo plugin: o chamado roda com as permissões dele, mas quem pergunta não ganha por ele o que
// não tem. As entradas de agente já negam isso na config; a Revy, que tem, é quem pode ser chamada.
const SEM_SIM_NA_DELEGACAO = /^(exec|process|code_execution|bash)$|^brain_[a-z0-9-]+__(rodar|prospeccao_.+)$/i;
export const FRASE_BARRADO_NA_DELEGACAO = "Este pedido veio de outro agente: aqui não rodo comando na máquina, script nem prospecção. Diga o que faria; a pessoa pede direto se quiser.";
export const barradoNaDelegacao = (toolName) => (SEM_SIM_NA_DELEGACAO.test(String(toolName ?? "")) ? FRASE_BARRADO_NA_DELEGACAO : null);

export function destinoDaChave(chave) {
  const chat = /:telegram:direct:(\d+)$/.exec(chave ?? "")?.[1];
  if (chat) return { canal: "telegram", destino: chat };
  const numero = /(\+\d+)$/.exec(chave ?? "")?.[1];
  if (numero) return { canal: "whatsapp", destino: numero };
  return null;
}

// A pasta das delegações de uma entrada (`ana` é a Revy, `ana--financas` um agente), ou null se a entrada é torta.
function pastaDaEntrada(raiz, entrada) {
  const pessoa = pessoaDaEntrada(String(entrada ?? "")), agente = agenteDaEntrada(String(entrada ?? ""));
  if (!/^[a-z][a-z0-9-]*$/.test(pessoa) || (agente !== REVY && !idValido(agente))) return null;
  return pastaDasDelegacoes(raiz, pessoa, agente);
}
const lerDaSessao = (raiz, entrada, sessao, ext) => {
  const pasta = pastaDaEntrada(raiz, entrada);
  if (!pasta || !/^[0-9a-f-]+$/.test(sessao ?? "")) return null;
  try { return readFileSync(join(pasta, "sessoes", `${sessao}.${ext}`), "utf8") || null; } catch { return null; }
};
// A chave da conversa com a pessoa (a origem da corrente) de uma sessão aberta por delegação; null em qualquer outra sessão.
export function chaveDaSessao(raiz, entrada, sessao) { return lerDaSessao(raiz, entrada, sessao, "chave"); }
// O agente a quem a origem perguntou primeiro (o primeiro elo da corrente que chegou a esta sessão): é a ele que a conversa
// da pessoa pede de novo depois do "sim". Null fora de delegação.
export function viaDaSessao(raiz, entrada, sessao) { return lerDaSessao(raiz, entrada, sessao, "via"); }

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
        lista.push({ ...lerJson(arq), id: n.replace(/\.pedido\.json$/, ""), base: arq.replace(/\.pedido\.json$/, "") });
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
  const destino = destinoDaEntrega(p.chave);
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

// ---- corrente ----
// A corrente de um pedido da pessoa: `id` (o mesmo para todos os elos), `esperando` (os agentes que esperam a resposta, na
// ordem) e `ancestrais` (os pedidos de que este depende). Guardada em cada pedido; o teto mora em CORRENTES.
const pastaDasCorrentes = (raiz, pessoa) => join(raiz, "privado", pessoa, "agentes", ".correntes");
const idDaCorrente = (texto) => createHash("sha256").update(texto).digest("hex").slice(0, 32);

// O pedido que a sessão de quem pergunta está atendendo agora (sem resposta, com menos de 10 min). Só ele diz a corrente.
function pedidoDaSessao(raiz, pessoa, agente, sessao) {
  const pasta = pastaDasDelegacoes(raiz, pessoa, agente);
  let nomes = [];
  try { nomes = readdirSync(pasta); } catch { return null; }
  for (const n of nomes.filter((x) => x.endsWith(".pedido.json"))) {
    const arq = join(pasta, n);
    try {
      if (Date.now() - statSync(arq).mtimeMs >= DEZ_MIN || existsSync(arq.replace(/\.pedido\.json$/, ".resposta.json"))) continue;
      const p = lerJson(arq);
      if (p.sessao === sessao) return { ...p, id: n.replace(/\.pedido\.json$/, "") };
    } catch { /* sumiu ou quebrado: não é o pedido */ }
  }
  return null;
}

// De onde vem quem pergunta. Sessão aberta por delegação (o arquivo sessoes/<sessao>.chave existe): herda a corrente do pedido
// que ela atende, e sem esse pedido não passa adiante. Qualquer outra sessão é a conversa com a pessoa: começa uma corrente,
// com id pela conversa e pelo turno (o mesmo pedido da pessoa soma no mesmo teto; sem turno, cada pergunta é uma corrente).
function correnteDe(raiz, pessoa, quem, { chave, sessao, turno }) {
  const daSessao = typeof sessao === "string" && sessao ? sessao : /:explicit:([0-9a-f-]+)$/i.exec(chave)?.[1];
  const origem = daSessao ? chaveDaSessao(raiz, quem.entrada, daSessao) : null;
  if (!origem) return { origem: chave, id: idDaCorrente(`${chave}\n${turno || randomUUID()}`), esperando: [quem.agente], ancestrais: [], pai: null, via: null };
  const pai = pedidoDaSessao(raiz, pessoa, quem.agente, daSessao);
  if (!pai) return { recusa: FRASE_JA_TERMINOU };
  const c = pai.corrente && typeof pai.corrente === "object" ? pai.corrente : {};
  const lista = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  return { origem, id: typeof c.id === "string" && c.id ? c.id : idDaCorrente(pai.id), esperando: [...lista(c.esperando), quem.agente], ancestrais: [...lista(c.ancestrais), pai.id], pai: pai.id, via: pai.via ?? pai.agente };
}

// Uma vaga no teto da corrente: o arquivo <n> criado com `wx` é da pergunta que o criou; duas ao mesmo tempo nunca pegam o mesmo.
function tomarVagaDaCorrente(raiz, pessoa, id) {
  const pasta = join(pastaDasCorrentes(raiz, pessoa), id);
  mkdirSync(pasta, { recursive: true });
  for (let n = 1; n <= TETO_DA_CORRENTE; n++) {
    try { closeSync(openSync(join(pasta, String(n)), "wx")); return n; } catch (err) { if (err.code !== "EEXIST") throw err; }
  }
  return 0;
}

function limparCorrentes(raiz, pessoa) {
  const base = pastaDasCorrentes(raiz, pessoa);
  let nomes = [];
  try { nomes = readdirSync(base); } catch { return; }
  for (const n of nomes) {
    try { if (Date.now() - statSync(join(base, n)).mtimeMs > UM_DIA) rmSync(join(base, n), { recursive: true, force: true }); } catch { /* já apagado */ }
  }
}

// Quem o agente chamado chamou pelo caminho, para a tela: "Finanças perguntou ao Jurídico". Pedidos desta pessoa que têm
// `id` entre os ancestrais, na ordem em que nasceram.
export function trilhaDoPedido(raiz, pessoa, id) {
  const base = join(raiz, "privado", pessoa, "agentes");
  const achados = [];
  let agentes = [];
  try { agentes = readdirSync(base); } catch { return []; }
  for (const agente of agentes) {
    let nomes = [];
    try { nomes = readdirSync(pastaDasDelegacoes(raiz, pessoa, agente)); } catch { continue; }
    for (const n of nomes.filter((x) => x.endsWith(".pedido.json"))) {
      try {
        const p = lerJson(join(pastaDasDelegacoes(raiz, pessoa, agente), n));
        if (Array.isArray(p.corrente?.ancestrais) && p.corrente.ancestrais.includes(id)) achados.push(p);
      } catch { /* quebrado: fica de fora */ }
    }
  }
  return achados.sort((a, b) => String(a.criado).localeCompare(String(b.criado))).map((p) => `${p.nomeDeQuem ?? p.quem} perguntou ao ${p.nome ?? p.agente}`);
}
export const linhaDaTrilha = (trilha) => (trilha.length ? `\n\n(Pelo caminho: ${trilha.join("; ")}.)` : "");

// Destino da entrega tardia: o chat ou número da conversa da origem e, na conversa com o bot de um agente, a entrada dele
// (a mensagem sai pelo mesmo bot). Conversa com o número de um agente (fora do Telegram) não recebe entrega tardia.
function destinoDaEntrega(chave) {
  const d = destinoDaChave(chave);
  if (!d) return null;
  const entrada = entradaDoBotDaChave(chave);
  if (d.canal !== "telegram" && /^agent:[^:]+--/.test(String(chave))) return null;
  return entrada ? { ...d, entrada } : d;
}

export async function delegar({ raiz, pessoa, agente, pedido, chave, sessao, turno }, { iniciar = spawn, esperarMs = 45_000, intervaloMs = 500, entregar = entregarNoCanal(raiz) } = {}) {
  if (typeof agente !== "string" || !agente.trim() || typeof pedido !== "string" || !pedido.trim()) return "Diga o agente e o pedido.";
  // A chave vem do plugin ou do ambiente: sem ela, ou de outra pessoa, não se sabe quem pergunta nem de onde, e nada é gravado.
  const quem = quemChama(pessoa, chave);
  if (!quem) return FRASE_SEM_CONVERSA;
  const alvo = alvoDaDelegacao(raiz, pessoa, agente, { quem: quem.agente });
  if (!alvo.ok) return alvo.texto;
  const corrente = correnteDe(raiz, pessoa, quem, { chave, sessao, turno });
  if (corrente.recusa) return corrente.recusa;
  // Quem já espera nesta corrente não é chamado de novo: A→B→A faria um laço.
  if (corrente.esperando.includes(alvo.id)) return `${alvo.nome} está esperando a resposta deste mesmo pedido, então não dá para perguntar a ele de volta. Responda com o que você já tem.`;
  const origem = corrente.origem;
  const pasta = pastaDasDelegacoes(raiz, pessoa, alvo.id);
  mkdirSync(join(pasta, "sessoes"), { recursive: true });
  // As delegações não vão para o git do workspace (a pasta agentes/ da pessoa, como em sincronizarAgentes).
  const ignorar = join(raiz, "privado", pessoa, "agentes", ".gitignore");
  if (!existsSync(ignorar)) writeFileSync(ignorar, "*\n");
  limparVelhos(pasta);
  limparCorrentes(raiz, pessoa);
  varrerParados(raiz, pessoa, entregar);
  // Só promete avisar onde a entrega tardia vai ser aceita: o destino tem de ser o cadastrado da pessoa (a mesma conferência de entregarNoCanal).
  const entregavel = (c) => { const d = destinoDaEntrega(c); return Boolean(d) && destinoEhDaPessoa(raiz, pessoa, d); };
  const andamento = emAndamento(raiz, pessoa);
  const repetido = andamento.find((p) => p.chave === origem && p.agente === alvo.id);
  if (repetido) {
    registrarLog(repetido.base, `nova delegação recusada: o pedido anterior ainda está em andamento (${String(pedido).replace(/\s+/g, " ").slice(0, 80)})`);
    return `${alvo.nome} ainda está cuidando do pedido anterior. ${entregavel(origem) ? "Te aviso quando terminar." : "Pergunte de novo em alguns minutos."}`;
  }
  // Quem está esperando outro agente não ocupa vaga: senão uma corrente de 4 travaria o limite sozinha.
  const esperando = new Set(andamento.map((p) => p.pai).filter(Boolean));
  if (andamento.filter((p) => !esperando.has(p.id)).length >= LIMITE_EM_ANDAMENTO) return `Já tem ${LIMITE_EM_ANDAMENTO} pedidos com a equipe em andamento. Espere um terminar.`;
  if (!tomarVagaDaCorrente(raiz, pessoa, corrente.id)) return FRASE_TETO;

  const id = randomUUID();
  const sessaoDoAlvo = sessaoDaDelegacao(origem, alvo.id);
  const arquivo = join(pasta, `${id}.pedido.json`);
  const base = join(pasta, id);
  const nomes = lerAgentes(raiz);
  const via = corrente.via ?? alvo.id;
  gravarAtomico(arquivo, JSON.stringify({
    pessoa, agente: alvo.id, nome: alvo.nome, entrada: alvo.entrada, sessao: sessaoDoAlvo, chave: origem, pedido, criado: new Date().toISOString(),
    quem: quem.agente, nomeDeQuem: nomes[quem.agente]?.nome ?? quem.agente, pai: corrente.pai, via,
    corrente: { id: corrente.id, esperando: corrente.esperando, ancestrais: corrente.ancestrais },
  }, null, 2));
  gravarAtomico(join(pasta, "sessoes", `${sessaoDoAlvo}.chave`), origem);
  gravarAtomico(join(pasta, "sessoes", `${sessaoDoAlvo}.via`), via);
  const log = openSync(`${base}.log`, "a");
  try {
    const filho = iniciar(process.execPath, [PROCESSO(), arquivo], { detached: true, stdio: ["ignore", "ignore", log], cwd: raiz, env: ambienteDoProcesso(raiz) });
    filho?.on?.("error", (err) => {
      registrarLog(base, err);
      if (!existsSync(`${base}.resposta.json`)) gravarAtomico(`${base}.resposta.json`, JSON.stringify({ ok: false }));
    });
    filho?.unref?.();
  } finally { closeSync(log); }

  const turnoDaResposta = (r) => (r.ok ? `${alvo.nome}: ${r.texto}${linhaDaTrilha(trilhaDoPedido(raiz, pessoa, id))}` : FRASE_FALHA(alvo.nome));
  // Só promete avisar onde há para onde entregar: conversa do painel não tem destino, e a resposta ficaria na sessão do agente.
  const avisaAqui = entregavel(origem);
  const atrasado = avisaAqui ? `${alvo.nome} está cuidando disso, te aviso aqui.` : `${alvo.nome} ainda está trabalhando nisso. Pergunte de novo em alguns minutos.`;
  const fim = Date.now() + esperarMs;
  while (true) {
    const r = lerResposta(base);
    if (r) return tomarAVez(`${base}.vez`, "turno") === "turno" ? turnoDaResposta(r) : atrasado;
    if (Date.now() >= fim) break;
    await dormir(Math.min(intervaloMs, Math.max(1, fim - Date.now())));
  }
  const vez = tomarAVez(`${base}.vez`, "atrasado");
  const r = vez === "turno" ? lerResposta(base) : null;
  return r ? turnoDaResposta(r) : atrasado;
}

function jsonDaSaida(saida) {
  const linhas = saida.split("\n");
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (!linhas[i].startsWith("{")) continue;
    try { return JSON.parse(linhas[i]); } catch { break; }
  }
  return JSON.parse(saida.slice(saida.indexOf("{")));
}

// O que o agente chamado lê: quem pergunta (outro agente, não a pessoa) e o pedido. Pedido antigo, sem `nomeDeQuem`, vai cru.
export function mensagemDoPedido(p) {
  return typeof p?.nomeDeQuem === "string" && p.nomeDeQuem ? `[Quem pede: ${p.nomeDeQuem}, outro agente da equipe.]\n\n${p.pedido}` : p.pedido;
}

// Roda o agente na entrada dele, pelo gateway. Custa dinheiro: o teste injeta um falso.
export function executarNoGateway(raiz, { iniciar = spawn } = {}) {
  return (p, { log = () => {} } = {}) => new Promise((resolve) => {
    const args = [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "agent", "--agent", p.entrada, "--session-id", p.sessao, "--message", mensagemDoPedido(p), "--json"];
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
// Conversa com o bot de um agente (`entrada`): sai pelo mesmo bot, nunca pelo da Revy.
export function entregarNoCanal(raiz, { enviar = enviosDoMotor(raiz), estado } = {}) {
  return async ({ pessoa, canal, destino, entrada, texto }) => {
    if (!destinoEhDaPessoa(raiz, pessoa, { canal, destino, entrada })) throw new Error(`entrega tardia recusada: o destino não é o cadastrado de ${pessoa}`);
    const chat = canal === "whatsapp" ? numeroParaEnvio(estado ?? estadoDoOpenClaw(), destino) : destino;
    await enviarForaDaConversa(raiz, { canal, pessoa, destino: { chat }, ...(entrada ? { entrada } : {}) }, texto, enviar);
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
