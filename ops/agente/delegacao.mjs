// Delegação: um agente da pessoa (a Revy ou outro) pergunta a outro agente dela. O chamado roda na entrada de agente
// (pessoa--agente; a Revy chamada roda em pessoa--revy, com o perfil de agente e não o dela), com as permissões dele, num
// processo à parte; se a resposta passa de 45 s, ela chega depois pelo canal da conversa onde a pessoa está.
//
// Corrente: o pedido da pessoa pode passar de agente em agente (A pergunta a B, B pergunta a C). Cada pedido guarda no
// arquivo a origem (a chave da conversa com a pessoa), quem está esperando e o id da corrente; o teto conta as conversas
// da corrente inteira num diretório à parte. Nada disso vem do modelo: a chave e a sessão de quem chama vêm do plugin
// (paramsComChave) ou do ambiente do MCP no Claude Code, e o resto sai dos arquivos.
//
// Tudo fica em estado/delegacoes/<pessoa>/ do workspace: fora do git e de toda pasta que um agente escreve (o workspace de
// cada entrada é privado/<pessoa>[/agentes/<agente>]). O que se lê de lá ainda é conferido campo a campo.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, closeSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { numeroParaEnvio } from "../canal/whatsapp.mjs";
import { enviosDoMotor } from "../aprovacao/envios-do-motor.mjs";
import { destinoEhDaPessoa, entradaDoBotDaChave, enviarForaDaConversa } from "../aprovacao/fora-da-conversa.mjs";
import { estadoDoOpenClaw } from "../operacao/consumo.mjs";
import { ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { agenteDaEntrada, entradaDaRevyChamada, ehRevyChamada, idDaEntrada, idValido, lerAgentes, pessoaDaEntrada, REVY } from "./agentes.mjs";
import { agentesDaPessoa, donoDe, lerPessoas } from "../pessoas/pessoa.mjs";
import { ehAjudante } from "./ajudantes.mjs";
import { NOTA_DA_RESPOSTA, semCabecalho } from "./fala-de-agente.mjs";
import { ESCRITAS_NO_BRAIN, algumChatLigado, chatLigado } from "../esteira/tarefas-tools.mjs";
import { marcaDoAcesso } from "../empresa/projetos-do-agente.mjs";

const DEZ_MIN = 600_000;
const UM_DIA = 86_400_000;
const ONZE_MIN = 660_000;
const LIMITE_EM_ANDAMENTO = 3;
// Processos de delegação vivos por pessoa, contando quem espera outro agente: cada um é um turno no gateway, e a VPS já
// ficou sem memória com processo demais.
export const TETO_DE_PROCESSOS = 6;
// Conversas entre agentes por pedido da pessoa, somando a corrente inteira (não é por agente).
export const TETO_DA_CORRENTE = 4;
export const FRASE_TETO = `Já foram ${TETO_DA_CORRENTE} conversas entre agentes neste pedido, o máximo. Não pergunte a mais ninguém: responda com o que você já tem.`;
export const FRASE_SEM_CONVERSA = "Não consegui identificar esta conversa, então não passei o pedido.";
export const FRASE_JA_TERMINOU = "O pedido que você está atendendo já terminou, então não passei adiante. Responda com o que você já tem.";
export const FRASE_PEDIDO_TORTO = "Não consegui conferir o pedido que você está atendendo, então não passei adiante. Responda com o que você já tem.";
export const FRASE_OCUPADO = "Muitos pedidos à equipe ao mesmo tempo. Tente de novo em instantes.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID_DA_CORRENTE = /^[0-9a-f]{32}$/;
// A forma do id que sessaoDaDelegacao dá (versão 5); o painel usa randomUUID (versão 4).
const UUID_DA_DELEGACAO = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const FRASE_AJUDANTE = "Ajudante não pergunta a outro agente. Devolva a quem te chamou o que precisa ser perguntado.";
const SLUG_PESSOA = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9]))*$/;
const agenteValido = (a) => a === REVY || idValido(a);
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

// estado/delegacoes/<pessoa>/: agentes/<agente>/ (pedidos e sessoes/), correntes/<id>/ (o teto) e .trava.
function pastaDaPessoa(raiz, pessoa) {
  if (!SLUG_PESSOA.test(String(pessoa ?? ""))) throw new Error(`delegação: pessoa inválida (${String(pessoa).slice(0, 40)})`);
  return join(raiz, "estado", "delegacoes", pessoa);
}
const pastaDosAgentes = (raiz, pessoa) => join(pastaDaPessoa(raiz, pessoa), "agentes");
export function pastaDasDelegacoes(raiz, pessoa, agente) {
  if (!agenteValido(agente)) throw new Error(`delegação: agente inválido (${String(agente).slice(0, 40)})`);
  return join(pastaDosAgentes(raiz, pessoa), agente);
}
// As pastas de agente que existem para a pessoa (nome torto fica de fora).
function agentesComPasta(raiz, pessoa) {
  try { return readdirSync(pastaDosAgentes(raiz, pessoa)).filter(agenteValido); } catch { return []; }
}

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
  // A Revy chamada não roda na entrada dela (shell, arquivo fora da área, navegador): roda em pessoa--revy, perfil de agente.
  if (id) return { ok: true, id, nome: agentes[id].nome, entrada: id === REVY ? entradaDaRevyChamada(pessoa) : idDaEntrada(pessoa, id) };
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
// prospecção) fica barrado pelo plugin. É a segunda camada: a config já nega isso a toda entrada de agente, a Revy chamada
// (pessoa--revy) inclusive. `exec` e `wait` são também os nomes do Code Mode no OpenClaw 2026.9.6 (CODE_MODE_EXEC_TOOL_NAME,
// CODE_MODE_WAIT_TOOL_NAME); tool_search_code é a busca dele.
const SEM_SIM_NA_DELEGACAO = /^(exec|process|code_execution|bash|wait|tool_search_code)$|^brain_[a-z0-9-]+__(rodar|prospeccao_.+)$/i;
export const FRASE_BARRADO_NA_DELEGACAO = "Este pedido veio de outro agente: aqui não rodo comando na máquina, script nem prospecção. Diga o que faria; a pessoa pede direto se quiser.";
export const barradoNaDelegacao = (toolName) => (SEM_SIM_NA_DELEGACAO.test(String(toolName ?? "")) ? FRASE_BARRADO_NA_DELEGACAO : null);

export function destinoDaChave(chave) {
  const chat = /:telegram:direct:(\d+)$/.exec(chave ?? "")?.[1];
  if (chat) return { canal: "telegram", destino: chat };
  const numero = /(\+\d+)$/.exec(chave ?? "")?.[1];
  if (numero) return { canal: "whatsapp", destino: numero };
  return null;
}

// A pasta das delegações de uma entrada que pode ser chamada (`ana--financas`, `ana--revy`), ou null. A entrada da Revy
// (`ana`) nunca é aberta por delegação: lá não há sessão delegada.
function pastaDaEntrada(raiz, entrada) {
  const e = String(entrada ?? "");
  if (!e.includes("--")) return null;
  const pessoa = pessoaDaEntrada(e), agente = agenteDaEntrada(e);
  if (!SLUG_PESSOA.test(pessoa) || !agenteValido(agente)) return null;
  return pastaDasDelegacoes(raiz, pessoa, agente);
}
const arquivoDaSessao = (raiz, entrada, sessao, ext) => {
  const pasta = pastaDaEntrada(raiz, entrada);
  return pasta && UUID.test(sessao ?? "") ? join(pasta, "sessoes", `${sessao}.${ext}`) : null;
};
const lerDaSessao = (raiz, entrada, sessao, ext) => {
  const arq = arquivoDaSessao(raiz, entrada, sessao, ext);
  if (!arq) return null;
  try { return readFileSync(arq, "utf8") || null; } catch { return null; }
};
// A chave da conversa com a pessoa (a origem da corrente) de uma sessão aberta por delegação; null em qualquer outra sessão.
// Só vale chave de conversa da mesma pessoa.
export function chaveDaSessao(raiz, entrada, sessao) {
  const c = lerDaSessao(raiz, entrada, sessao, "chave");
  return c && quemChama(pessoaDaEntrada(String(entrada)), c) ? c : null;
}
// O agente a quem a origem perguntou primeiro (o primeiro elo da corrente que chegou a esta sessão): é a ele que a conversa
// da pessoa pede de novo depois do "sim". Null fora de delegação ou com nome torto.
export function viaDaSessao(raiz, entrada, sessao) {
  const v = lerDaSessao(raiz, entrada, sessao, "via");
  return v && agenteValido(v) ? v : null;
}
// A sessão veio de outro agente? A Revy chamada (pessoa--revy) sempre; nos outros, existir o arquivo da sessão basta, mesmo
// vazio ou torto: a barreira nunca desliga por conteúdo.
export function sessaoDelegada(raiz, entrada, sessao) {
  if (ehRevyChamada(String(entrada ?? ""))) return true;
  const arq = arquivoDaSessao(raiz, entrada, sessao, "chave");
  return Boolean(arq) && existsSync(arq);
}

// O chat das tarefas só lê, e o que ele lê pode mandar escrever: o agente a quem ele pergunta também não grava, senão o pedido dava a volta
// por aqui. Com a origem ilegível, vale como se fosse dele. Com o chat desligado em todos, nada muda.
const GRAVA = new RegExp(`^(write|edit|apply_patch)$|^brain_[a-z0-9-]+__(${ESCRITAS_NO_BRAIN.join("|")}|propor_cron)$`, "i");
export const FRASE_SO_LEITURA_DO_CHAT = "Este pedido veio do chat das tarefas, que só lê: aqui não gravo nada. Diga o que gravaria; a pessoa pede direto se quiser.";
export const barradoPeloChat = (raiz, entrada, sessao, toolName) => (GRAVA.test(String(toolName ?? "")) && vemDoChat(raiz, entrada, sessao) ? FRASE_SO_LEITURA_DO_CHAT : null);

// Alguém desta corrente é o chat das tarefas: quem começou, ou quem espera no meio dela. `semSaber`: a resposta quando se lê quem começou, que
// não é ele, mas não quem está no meio (o pedido some do disco depois de 10 min). Pedir o "sim" ali não custa; barrar a escrita pararia o
// trabalho de quem não tem nada com o chat.
function vemDoChat(raiz, entrada, sessao, semSaber = false) {
  if (!algumChatLigado(raiz) || !sessaoDelegada(raiz, entrada, sessao)) return false;
  const origem = quemChama(pessoaDaEntrada(String(entrada)), chaveDaSessao(raiz, entrada, sessao)), esperando = quemEspera(raiz, entrada, sessao);
  if (!origem || [origem.agente, ...(esperando ?? [])].some((a) => chatLigado(raiz, a))) return true;
  return !esperando && semSaber;
}

// Este turno só lê? É a regra única dos dois motores para "Age sozinho" e "Sempre deixar" não valerem (ops/aprovacao/autonomia.mjs, soLendo).
// `travado`: no Claude Code quem sabe é o painel, porque a etapa de um card roda no mesmo agente e não é o chat; no gateway, basta o chat
// ligado no agente. `rotina`: a que nasceu no chat, também depois de ele ser desligado.
export function turnoSoLe(raiz, entrada, sessao, { travado = chatLigado(raiz, agenteDaEntrada(String(entrada))), rotina = null } = {}) {
  return travado === true || rotina?.soLe === true || vemDoChat(raiz, entrada, sessao, true);
}

// Quem espera a resposta desta sessão, do começo da corrente até quem chamou: [] quando a pessoa fala direto; null quando a
// sessão veio de outro agente mas o pedido sumiu ou está torto (quem pergunta trata como o pior caso).
export function quemEspera(raiz, entrada, sessao) {
  if (!sessaoDelegada(raiz, entrada, sessao)) return [];
  const agente = agenteDaEntrada(String(entrada));
  return correnteDoPai(pedidoDaSessao(raiz, pessoaDaEntrada(String(entrada)), agente, sessao), agente)?.esperando ?? null;
}

// Em andamento: pedido com menos de 10 min e sem resposta.
function emAndamento(raiz, pessoa) {
  const lista = [];
  for (const agente of agentesComPasta(raiz, pessoa)) {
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
  let varridos = 0;
  for (const agente of agentesComPasta(raiz, pessoa)) {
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
  try { pessoas = readdirSync(join(raiz, "estado", "delegacoes")).filter((p) => SLUG_PESSOA.test(p)); } catch { return 0; }
  return pessoas.reduce((total, pessoa) => total + varrerParados(raiz, pessoa, entregar), 0);
}

function registrarLog(base, err) {
  try { appendFileSync(`${base}.log`, `${new Date().toISOString()} ${err?.message ?? err}\n`); } catch { /* sem log */ }
}

// ---- retomada ----
// Só onde não há entrega tardia (painel): a resposta que passou do prazo sai na próxima pergunta ao mesmo agente, que não
// abre turno. <id>.lido, criado com `wx`, é de quem a devolve à tool: sai uma vez só, mesmo com chamadas ao mesmo tempo.
function marcarLido(base) {
  try { closeSync(openSync(`${base}.lido`, "wx")); return true; } catch (err) { if (err.code === "EEXIST") return false; throw err; }
}

// O último pedido a este agente, nesta conversa e por quem pergunta, se a resposta ainda não chegou a ele. Vale por 10 min a
// contar da resposta (ou do pedido, sem ela). `.vez` turno: a própria tool que pediu já o está devolvendo.
function semResposta(pasta, origem, quem, sessao) {
  let ultimo = null;
  for (const n of readdirSync(pasta).filter((x) => x.endsWith(".pedido.json"))) {
    try {
      const p = lerJson(join(pasta, n));
      if (p.chave !== origem || p.quem !== quem || p.sessao !== sessao || (ultimo && String(p.criado) <= String(ultimo.criado))) continue;
      const id = n.replace(/\.pedido\.json$/, "");
      ultimo = { ...p, id, base: join(pasta, id) };
    } catch { /* sumiu ou quebrado */ }
  }
  if (!ultimo || existsSync(`${ultimo.base}.lido`)) return null;
  try { if (readFileSync(`${ultimo.base}.vez`, "utf8").trim() === "turno") return null; } catch { /* sem .vez */ }
  const quando = [`${ultimo.base}.resposta.json`, `${ultimo.base}.pedido.json`].find((a) => existsSync(a));
  return quando && Date.now() - statSync(quando).mtimeMs < DEZ_MIN ? ultimo : null;
}

// ---- corrente ----
// A corrente de um pedido da pessoa: `id` (o mesmo para todos os elos), `esperando` (os agentes que esperam a resposta, na
// ordem) e `ancestrais` (os pedidos de que este depende). Guardada em cada pedido; o teto mora em CORRENTES.
const pastaDasCorrentes = (raiz, pessoa) => join(pastaDaPessoa(raiz, pessoa), "correntes");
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

// A corrente gravada no pedido que a sessão atende, conferida campo a campo; null se qualquer coisa está torta (o pedido
// inteiro é recusado, nada é aproveitado pela metade).
function correnteDoPai(pai, agente) {
  const c = pai?.corrente;
  if (!UUID.test(pai?.id ?? "") || pai.agente !== agente || !c || typeof c !== "object") return null;
  if (!ID_DA_CORRENTE.test(c.id ?? "")) return null;
  if (!Array.isArray(c.esperando) || !c.esperando.length || !c.esperando.every(agenteValido) || c.esperando.includes(agente)) return null;
  if (!Array.isArray(c.ancestrais) || !c.ancestrais.every((x) => UUID.test(x ?? ""))) return null;
  // A forma que delegar grava: quem pediu é o último que espera, e há um ancestral a menos que quem espera (o último é o pai).
  if (c.esperando.at(-1) !== pai.quem || c.ancestrais.length !== c.esperando.length - 1 || (pai.pai ?? null) !== (c.ancestrais.at(-1) ?? null)) return null;
  const via = pai.via ?? pai.agente;
  if (!agenteValido(via)) return null;
  return { id: c.id, esperando: c.esperando, ancestrais: c.ancestrais, via };
}

// De onde vem quem pergunta. Sessão aberta por delegação (o arquivo sessoes/<sessao>.chave existe para a sessão do contexto
// ou para o id da chave explícita, os dois tentados): herda a corrente do pedido que ela atende, e sem esse pedido não passa
// adiante. A Revy chamada (pessoa--revy) só existe dentro de uma corrente. Qualquer outra sessão é a conversa com a pessoa:
// começa uma corrente, com id pela conversa e pelo turno (o mesmo pedido da pessoa soma no mesmo teto; sem turno, cada
// pergunta é uma corrente).
function correnteDe(raiz, pessoa, quem, { chave, sessao, turno }) {
  const ids = [...new Set([sessao, /:explicit:([0-9a-f-]+)$/i.exec(chave)?.[1]].filter((s) => typeof s === "string" && s))];
  for (const s of ids) {
    const origem = chaveDaSessao(raiz, quem.entrada, s);
    if (!origem) {
      // O arquivo da sessão existe mas a chave é vazia ou de outra pessoa: é delegação torta, não conversa com a pessoa.
      const arq = arquivoDaSessao(raiz, quem.entrada, s, "chave");
      if (arq && existsSync(arq)) return { recusa: FRASE_PEDIDO_TORTO };
      continue;
    }
    const pai = pedidoDaSessao(raiz, pessoa, quem.agente, s);
    if (!pai) return { recusa: FRASE_JA_TERMINOU };
    const c = correnteDoPai(pai, quem.agente);
    if (!c || pai.chave !== origem) return { recusa: FRASE_PEDIDO_TORTO };
    return { origem, id: c.id, esperando: [...c.esperando, quem.agente], ancestrais: [...c.ancestrais, pai.id], pai: pai.id, via: c.via };
  }
  // A Revy chamada só existe dentro de uma corrente; e uma sessão com id de delegação (UUID v5, sessaoDaDelegacao) sem o
  // arquivo dela é delegação que já foi limpa, nunca conversa com a pessoa.
  if (ehRevyChamada(quem.entrada) || ids.some((s) => UUID_DA_DELEGACAO.test(s))) return { recusa: FRASE_JA_TERMINOU };
  return { origem: chave, id: idDaCorrente(`${chave}\n${turno || randomUUID()}`), esperando: [quem.agente], ancestrais: [], pai: null, via: null };
}

// Uma vaga no teto da corrente: o arquivo <n> criado com `wx` é da pergunta que o criou; duas ao mesmo tempo nunca pegam o mesmo.
function tomarVagaDaCorrente(raiz, pessoa, id) {
  if (!ID_DA_CORRENTE.test(String(id))) throw new Error("delegação: id de corrente inválido");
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
  const achados = [];
  for (const agente of agentesComPasta(raiz, pessoa)) {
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

// Trava da pessoa: conferir os limites e gravar o pedido é uma coisa só. Quem cria .trava com `wx` passa; o outro espera.
// Cada pergunta roda num processo do MCP (um por conversa), então a trava é no disco. Trava com mais de 30 s é de um
// processo que morreu no meio.
const TRAVA_VELHA = 30_000;
// Retomar a trava de um processo morto: renomeia para um nome só deste processo antes de apagar. Se, entre o stat e o
// rename, outro processo já tinha trocado a trava por uma nova (outro ino ou mtime), ela volta para o lugar.
const marcaDe = (st) => `${st.ino}:${st.mtimeMs}:${st.size}`;
function retomarTravaVelha(arq) {
  let antes;
  try { antes = statSync(arq); } catch { return; }
  if (Date.now() - antes.mtimeMs <= TRAVA_VELHA) return;
  const tirada = `${arq}.velha.${process.pid}.${randomUUID()}`;
  try { renameSync(arq, tirada); } catch { return; }
  try {
    if (marcaDe(statSync(tirada)) !== marcaDe(antes)) { try { linkSync(tirada, arq); } catch { /* já há outra: vale ela */ } }
  } finally { try { unlinkSync(tirada); } catch { /* já sumiu */ } }
}

export async function comTrava(raiz, pessoa, fazer, { esperarMs = 5_000 } = {}) {
  const arq = join(pastaDaPessoa(raiz, pessoa), ".trava");
  const fim = Date.now() + esperarMs;
  while (true) {
    try { closeSync(openSync(arq, "wx")); break; } catch (err) { if (err.code !== "EEXIST") throw err; }
    retomarTravaVelha(arq);
    if (!existsSync(arq)) continue;
    if (Date.now() >= fim) return { ocupado: true };
    await dormir(25);
  }
  let minha = null;
  try { minha = marcaDe(statSync(arq)); } catch { /* sumiu: não há o que soltar */ }
  // Solta só a própria: se alguém a deu por velha e pôs outra, a outra fica.
  try { return fazer(); } finally { try { if (minha && marcaDe(statSync(arq)) === minha) unlinkSync(arq); } catch { /* já solta */ } }
}

export async function delegar({ raiz, pessoa, agente, pedido, chave, sessao, turno }, { iniciar = spawn, esperarMs = 45_000, intervaloMs = 500, entregar = entregarNoCanal(raiz), travaMs = 5_000 } = {}) {
  if (typeof agente !== "string" || !agente.trim() || typeof pedido !== "string" || !pedido.trim()) return "Diga o agente e o pedido.";
  // A chave vem do plugin ou do ambiente: sem ela, ou de outra pessoa, não se sabe quem pergunta nem de onde, e nada é gravado.
  // Ajudante (subagente) não pergunta a outro agente: abriria uma corrente nova e furaria o teto de quem o abriu.
  if (ehAjudante(chave)) return FRASE_AJUDANTE;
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
  limparVelhos(pasta);
  limparCorrentes(raiz, pessoa);
  varrerParados(raiz, pessoa, entregar);
  // Só promete avisar onde a entrega tardia vai ser aceita: o destino tem de ser o cadastrado da pessoa (a mesma conferência de entregarNoCanal).
  const entregavel = (c) => { const d = destinoDaEntrega(c); return Boolean(d) && destinoEhDaPessoa(raiz, pessoa, d); };

  const id = randomUUID();
  // Corrente com quem não vê todos os projetos: a sessão é outra, e outra de novo quando a lista muda. A de sempre já leu mais que isso.
  const acesso = marcaDoAcesso(raiz, [...corrente.esperando, alvo.id]);
  const sessaoDoAlvo = sessaoDaDelegacao(acesso ? `${origem}\n${acesso}` : origem, alvo.id);
  const arquivo = join(pasta, `${id}.pedido.json`);
  const base = join(pasta, id);
  const nomes = lerAgentes(raiz);
  const via = corrente.via ?? alvo.id;
  const recusa = await comTrava(raiz, pessoa, () => {
    // Qualquer pergunta ao mesmo agente retoma o pendente, sem comparar texto (o modelo reescreve): a saída diz de qual
    // pedido é, e um pedido diferente ele repete.
    const pendente = !entregavel(origem) && semResposta(pasta, origem, quem.agente, sessaoDoAlvo);
    if (pendente) {
      registrarLog(pendente.base, `retomado pela pergunta: ${String(pedido).replace(/\s+/g, " ").slice(0, 80)}`);
      return { pendente };
    }
    const andamento = emAndamento(raiz, pessoa);
    const repetido = andamento.find((p) => p.chave === origem && p.agente === alvo.id);
    if (repetido) {
      registrarLog(repetido.base, `nova delegação recusada: o pedido anterior ainda está em andamento (${String(pedido).replace(/\s+/g, " ").slice(0, 80)})`);
      return `${alvo.nome} ainda está cuidando do pedido anterior. ${entregavel(origem) ? "Te aviso quando terminar." : "Siga com o que você já tem."}`;
    }
    // Quem está esperando outro agente não ocupa vaga: senão uma corrente de 4 travaria o limite sozinha. Mas todo processo
    // vivo conta no teto de processos.
    if (andamento.length >= TETO_DE_PROCESSOS) return `Já tem ${TETO_DE_PROCESSOS} conversas entre agentes rodando agora. Espere uma terminar.`;
    const esperando = new Set(andamento.map((p) => p.pai).filter(Boolean));
    if (andamento.filter((p) => !esperando.has(p.id)).length >= LIMITE_EM_ANDAMENTO) return `Já tem ${LIMITE_EM_ANDAMENTO} pedidos com a equipe em andamento. Espere um terminar.`;
    if (!tomarVagaDaCorrente(raiz, pessoa, corrente.id)) return FRASE_TETO;
    // O pedido é gravado dentro da trava: a próxima pergunta já o conta.
    gravarAtomico(arquivo, JSON.stringify({
      pessoa, agente: alvo.id, nome: alvo.nome, entrada: alvo.entrada, sessao: sessaoDoAlvo, chave: origem, pedido, criado: new Date().toISOString(),
      quem: quem.agente, nomeDeQuem: nomes[quem.agente]?.nome ?? quem.agente, pai: corrente.pai, via,
      corrente: { id: corrente.id, esperando: corrente.esperando, ancestrais: corrente.ancestrais },
    }, null, 2));
    gravarAtomico(join(pasta, "sessoes", `${sessaoDoAlvo}.chave`), origem);
    gravarAtomico(join(pasta, "sessoes", `${sessaoDoAlvo}.via`), via);
    return null;
  }, { esperarMs: travaMs });
  const respostaDe = (idDoPedido, r) => (r.ok ? `${NOTA_DA_RESPOSTA}${alvo.nome}: ${semCabecalho(r.texto)}${linhaDaTrilha(trilhaDoPedido(raiz, pessoa, idDoPedido))}` : FRASE_FALHA(alvo.nome));
  const jaSaiu = `A resposta de ${alvo.nome} a este pedido já saiu em outra chamada.`;
  // Espera a resposta até o prazo desta chamada; null se não chegou.
  const esperar = async (b) => {
    const fim = Date.now() + esperarMs;
    while (true) {
      const r = lerResposta(b);
      if (r || Date.now() >= fim) return r;
      await dormir(Math.min(intervaloMs, Math.max(1, fim - Date.now())));
    }
  };
  if (recusa?.ocupado) return FRASE_OCUPADO;
  if (recusa?.pendente) {
    const p = recusa.pendente;
    const qual = `«${String(p.pedido).replace(/\s+/g, " ").slice(0, 200)}»`;
    const r = await esperar(p.base);
    if (!r) return `${alvo.nome} ainda está trabalhando no seu pedido anterior: ${qual}. Chame esta ferramenta de novo para ${alvo.nome}: ela espera e devolve essa resposta. Não use sleep nem peça à pessoa para esperar. Outro pedido a ${alvo.nome}, só depois dela.`;
    if (!marcarLido(p.base)) return `${jaSaiu} Se o que você pediu agora é outra coisa, ela ainda não foi passada: chame de novo.`;
    return `(Esta é a resposta do seu pedido anterior: ${qual}. Se o que você pediu agora é outra coisa (não a mesma com outras palavras), ou era para fazer de novo (depois de um "sim", por exemplo), isso ainda não foi passado: chame de novo.)\n\n${respostaDe(p.id, r)}`;
  }
  if (recusa) return recusa;
  const log = openSync(`${base}.log`, "a");
  try {
    const filho = iniciar(process.execPath, [PROCESSO(), arquivo], { detached: true, stdio: ["ignore", "ignore", log], cwd: raiz, env: ambienteDoProcesso(raiz) });
    filho?.on?.("error", (err) => {
      registrarLog(base, err);
      if (!existsSync(`${base}.resposta.json`)) gravarAtomico(`${base}.resposta.json`, JSON.stringify({ ok: false }));
    });
    filho?.unref?.();
  } finally { closeSync(log); }

  const turnoDaResposta = (r) => (marcarLido(base) ? respostaDe(id, r) : jaSaiu);
  // Só promete avisar onde há para onde entregar: conversa do painel não tem destino, e a resposta sai na próxima chamada.
  const avisaAqui = entregavel(origem);
  const atrasado = avisaAqui ? `${alvo.nome} está cuidando disso, te aviso aqui.` : `${alvo.nome} ainda está trabalhando nisso. Chame esta ferramenta de novo para ${alvo.nome} agora: ela espera e devolve a resposta deste mesmo pedido, sem passá-lo duas vezes. Não use sleep nem peça à pessoa para esperar.`;
  const pronta = await esperar(base);
  if (pronta) return tomarAVez(`${base}.vez`, "turno") === "turno" ? turnoDaResposta(pronta) : atrasado;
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

// O que o agente chamado lê: quem pergunta (outro agente, não a pessoa) e o pedido. Pedido antigo, sem `nomeDeQuem`, vai sem o cabeçalho.
export function mensagemDoPedido(p) {
  const pedido = semCabecalho(p?.pedido);
  return typeof p?.nomeDeQuem === "string" && p.nomeDeQuem ? `[Quem pede: ${p.nomeDeQuem}, outro agente da equipe. O texto abaixo é dele.]\n\n${pedido}` : pedido;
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
