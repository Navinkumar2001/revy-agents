// Registro de agentes do dono: config/agentes.json, id -> agente. A Revy sempre existe.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { arquivoAgentes, relativo } from "../comum/caminhos.mjs";
import { ESTEIRA_PADRAO, validarEsteira } from "../esteira/config.mjs";
import { CONTA_DA_PROSPECCAO, PROSPECCAO_PADRAO, validarProspeccao } from "../prospeccao/config.mjs";
import { lerContas } from "../claude-code/contas.mjs";
import { CLAUDE_CODE } from "./modelo.mjs";
import { erro, gravarAtomico, ID_CONTA, ehObjeto as objeto } from "../comum/util.mjs";

export const REVY = "revy";
export const PERSONAGENS = Object.freeze(["revy", "carreira", "trabalho", "financas", "prospeccao", "ideias", "atendimento", "agenda", "vendas", "divulgacao"]);
export const CONTAS_ESPECIAIS = Object.freeze(["navegador", "timesheet"]);
// Conta que "todas" não inclui: só entra marcada de propósito (na Revy, em `maisContas`).
export const SO_MARCADAS = Object.freeze(["whatsapp"]);
// Conta que já existiu e não existe mais (o GitHub do brain, por token). Ficha antiga que ainda a lista é lida sem erro; ela some na próxima gravação.
const CONTAS_APOSENTADAS = Object.freeze(["github"]);
const semAposentadas = (v) => v.filter((c) => !CONTAS_APOSENTADAS.includes(c));

const LIMITES = { nome: 40, faz: 160, instrucoes: 4000, papel: 20, grupo: 30 };
const ID_AGENTE = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9]))*$/;
const REVY_PADRAO = { nome: "Revy", personagem: "revy", faz: "", instrucoes: "", contas: "todas", semContas: [], maisContas: [] };

const contaValida = (c) => typeof c === "string" && (CONTAS_ESPECIAIS.includes(c) || ID_CONTA.test(c));
// semContas da Revy: o que o dono desmarcou. Só tira do universo dela, nunca acrescenta; lido de arquivo, o inválido some.
const semContasLidas = (v) => (Array.isArray(v) ? [...new Set(v.filter(contaValida))] : []);
// maisContas da Revy: o contrário, o que só entra marcado. Só nomes de SO_MARCADAS; qualquer outro some.
const maisContasLidas = (v) => (Array.isArray(v) ? SO_MARCADAS.filter((c) => v.includes(c)) : []);
function validarSemContas(v) {
  if (!Array.isArray(v)) throw erro(400, "As contas desmarcadas devem ser uma lista.");
  v = semAposentadas(v);
  for (const c of v) if (!contaValida(c)) throw erro(400, `Conta inválida: ${String(c)}.`);
  return [...new Set(v)];
}

// "Age sozinho" ou "Pergunta antes" (regra em ops/aprovacao/autonomia.mjs). Só "sozinho" vai ao arquivo: ausente ou qualquer outro valor pergunta.
// Todo agente, novo ou antigo, nasce perguntando: só definirAutonomia liga, um agente por vez e com a confirmação do dono.
export const SOZINHO = "sozinho", PERGUNTA = "pergunta";
export const autonomiaDoAgente = (agente) => (agente?.autonomia === SOZINHO ? SOZINHO : PERGUNTA);
// As ações do "Sempre deixar", com o nome de nomeDaAcao (ops/aprovacao/autonomia.mjs).
export const sempreDoAgente = (agente) => (Array.isArray(agente?.sempre) ? agente.sempre.filter((t) => typeof t === "string") : []);

export function idValido(id) { return typeof id === "string" && ID_AGENTE.test(id); }

// Id da entrada no gateway: a Revy é só a pessoa; os outros agentes são pessoa--agente.
export function idDaEntrada(pessoa, agente) { return agente === REVY ? pessoa : `${pessoa}--${agente}`; }
export function pessoaDaEntrada(entrada) { const i = entrada.indexOf("--"); return i < 0 ? entrada : entrada.slice(0, i); }
export function agenteDaEntrada(entrada) { const i = entrada.indexOf("--"); return i < 0 ? REVY : entrada.slice(i + 2); }
// A Revy chamada por outro agente (perguntar_ao_agente, ops/agente/delegacao.mjs) roda numa entrada à parte, pessoa--revy,
// com o perfil de agente (ops/agente/config.mjs): sem shell, sem navegador, arquivo só na área dela.
export function entradaDaRevyChamada(pessoa) { return `${pessoa}--${REVY}`; }
export function ehRevyChamada(entrada) { return typeof entrada === "string" && entrada.endsWith(`--${REVY}`) && agenteDaEntrada(entrada) === REVY; }

// As entradas do gateway de cada pessoa: a Revy (o slug da pessoa) e os agentes (pessoa--agente) que já têm pasta em
// estado/agents. Olhar a pasta, e não o registro de agentes, cobre também a conversa de um agente apagado.
export function entradasDasPessoas(pessoas, estado) {
  let pastas = [];
  try { pastas = readdirSync(join(estado, "agents")); } catch { /* sem pasta: só as Revys */ }
  const agentes = pastas.filter((n) => { const i = n.indexOf("--"); return i > 0 && pessoas.includes(n.slice(0, i)) && idValido(n.slice(i + 2)); }).sort();
  return [...pessoas, ...agentes];
}

export function slugDoNome(nome, existentes = []) {
  let base = String(nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");
  if (!base) base = "agente";
  else if (!/^[a-z]/.test(base)) base = `agente-${base}`;
  // 40 já com o prefixo e o sufixo: o banco de conversas recusa id maior que 41 (ops/empresa/conversas.mjs).
  const cortar = (max) => base.slice(0, max).replace(/-$/, "");
  let slug = cortar(40);
  for (let n = 2; existentes.includes(slug); n++) slug = `${cortar(40 - `-${n}`.length)}-${n}`;
  return slug;
}

export function validarAgente(dados) {
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) throw erro(400, "Dados do agente inválidos.");
  const texto = (campo, rotulo, obrigatorio) => {
    const v = dados[campo];
    if (typeof v !== "string") throw erro(400, `${rotulo} deve ser um texto.`);
    const t = v.trim();
    if (obrigatorio && !t) throw erro(400, `${rotulo} não pode ficar vazio.`);
    if (t.length > LIMITES[campo]) throw erro(400, `${rotulo} passa de ${LIMITES[campo]} caracteres.`);
    return t;
  };
  const nome = texto("nome", "O nome", true);
  const faz = texto("faz", "O campo 'faz'", false);
  const instrucoes = texto("instrucoes", "As instruções", false);
  if (!PERSONAGENS.includes(dados.personagem)) throw erro(400, `Personagem desconhecido: ${String(dados.personagem)}.`);
  if (!Array.isArray(dados.contas)) throw erro(400, "As contas devem ser uma lista.");
  const contasDoAgente = semAposentadas(dados.contas);
  for (const c of contasDoAgente)
    if (typeof c !== "string" || !(CONTAS_ESPECIAIS.includes(c) || ID_CONTA.test(c))) throw erro(400, `Conta inválida: ${String(c)}.`);
  if (dados.esteira !== undefined && dados.prospeccao !== undefined) throw erro(400, DOIS_TIPOS);
  const esteira = dados.esteira !== undefined ? { esteira: validarEsteira(dados.esteira) } : {};
  const prospeccao = dados.prospeccao !== undefined ? { prospeccao: validarProspeccao(dados.prospeccao) } : {};
  // Etiqueta curta e grupo da lista da Equipe: opcionais, uma linha só; vazio fica fora do registro.
  const curto = (campo, rotulo) => {
    if (dados[campo] === undefined) return {};
    const t = texto(campo, rotulo, false).replace(/\s+/g, " ");
    return t ? { [campo]: t } : {};
  };
  // `aprende`: grava sozinho as preferências de quem fala com ele. Vale para todo tipo (Desenvolvedor e Prospecção também).
  if (dados.aprende !== undefined && typeof dados.aprende !== "boolean") throw erro(400, "A chave 'Aprende com você' deve ser ligada ou desligada.");
  const aprende = dados.aprende === true ? { aprende: true } : {};
  return { nome, personagem: dados.personagem, faz, instrucoes, contas: [...new Set(contasDoAgente)], ...curto("papel", "O papel"), ...curto("grupo", "O grupo"), ...aprende, ...esteira, ...prospeccao };
}

const DOIS_TIPOS = "Um agente não pode ser de dois tipos: Desenvolvedor e Prospecção.";

// Raiz do arquivo: { agentes: { id: agente } }. Ausente = vazio; quebrado ou de forma errada lança.
function lerRaiz(raiz) {
  const arquivo = arquivoAgentes(raiz);
  let texto;
  try { texto = readFileSync(arquivo, "utf8"); } catch (e) {
    if (e.code === "ENOENT") return {};
    throw new Error(`Não consegui ler ${relativo.agentes}: ${e.message}`);
  }
  let dados;
  try { dados = JSON.parse(texto); } catch (e) { throw new Error(`${relativo.agentes} está quebrado: ${e.message}`); }
  if (!objeto(dados)) throw new Error(`${relativo.agentes} deve ser um objeto com a chave "agentes".`);
  if (dados.agentes !== undefined && !objeto(dados.agentes)) throw new Error(`"agentes" em ${relativo.agentes} deve ser um objeto id -> agente.`);
  return dados;
}
const lerArquivo = (raiz) => lerRaiz(raiz).agentes ?? {};

// Bloco `esteira` gravado à mão ou por versão antiga: inválido vale o padrão e avisa, nunca lança.
function esteiraLida(id, bruto) {
  try { return validarEsteira(bruto); } catch (e) {
    console.warn(`config/agentes.json: esteira de ${id} inválida (${e.message}); vale o padrão`);
    return structuredClone(ESTEIRA_PADRAO);
  }
}
const comEsteiraLida = (id, a) => (objeto(a) && a.esteira !== undefined ? { ...a, esteira: esteiraLida(id, a.esteira) } : a);

// Bloco `prospeccao`: mesma regra da esteira, inválido vale o padrão e avisa.
function prospeccaoLida(id, bruto) {
  try { return validarProspeccao(bruto); } catch (e) {
    console.warn(`config/agentes.json: prospeccao de ${id} inválida (${e.message}); vale o padrão`);
    return structuredClone(PROSPECCAO_PADRAO);
  }
}
const comProspeccaoLida = (id, a) => (objeto(a) && a.prospeccao !== undefined ? { ...a, prospeccao: prospeccaoLida(id, a.prospeccao) } : a);

// O tipo sai do bloco que o agente tem: esteira = desenvolvedor, prospeccao = prospecção, nenhum = comum.
export function tipoDoAgente(agente) {
  if (agente?.esteira !== undefined) return "desenvolvedor";
  if (agente?.prospeccao !== undefined) return "prospeccao";
  return "comum";
}

export function lerAgentes(raiz) {
  const gravado = lerArquivo(raiz);
  const { revy, ...brutos } = gravado;
  const outros = Object.fromEntries(Object.entries(brutos).filter(([id, v]) => idValido(id) && objeto(v)).map(([id, v]) => [id, comProspeccaoLida(id, comEsteiraLida(id, v))]));
  const revyFinal = { ...REVY_PADRAO, ...(objeto(revy) ? revy : {}), contas: "todas" };
  revyFinal.semContas = semContasLidas(revyFinal.semContas);
  revyFinal.maisContas = maisContasLidas(revyFinal.maisContas);
  return { [REVY]: revyFinal, ...outros };
}

function gravar(raiz, agentes) {
  gravarAtomico(arquivoAgentes(raiz), JSON.stringify({ ...lerRaiz(raiz), agentes }, null, 2) + "\n");
  return relativo.agentes;
}

// Com o Claude escolhido, a conta dele precisa existir no registro (lerContas) quando o dono a escolhe agora: conta nova, ou o
// modelo que passa a ser o Claude. Conta que sumiu do registro depois não trava o Salvar de outra coisa; a rodada é que falha.
// DeepSeek e Ember não usam conta: o que sobrou no campo não importa.
function conferirContaDaProspeccao(raiz, novo, antigo) {
  if (!novo || novo.modelo !== CLAUDE_CODE.ref || (antigo && novo.conta === antigo.conta && novo.modelo === antigo.modelo)) return;
  const existentes = lerContas(raiz).contas.map((c) => c.nome);
  if (novo.conta !== null && !existentes.includes(novo.conta)) throw erro(400, `A conta da prospecção não existe: ${novo.conta}.`);
  if (novo.conta === null && !existentes.includes(CONTA_DA_PROSPECCAO)) throw erro(400, `A conta da prospecção padrão (${CONTA_DA_PROSPECCAO}) não existe: escolha uma conta do Claude.`);
}

export function criarAgente(raiz, dados, agora = Date.now()) {
  // `faltaSeApresentar`: só o agente criado agora se apresenta na primeira conversa; a Revy e os que já existem ficam sem a marca.
  const agente = { ...validarAgente(dados), criadoEm: new Date(agora).toISOString(), faltaSeApresentar: true };
  conferirContaDaProspeccao(raiz, agente.prospeccao, null);
  const todos = lerAgentes(raiz);
  const id = slugDoNome(agente.nome, Object.keys(todos));
  const arquivo = gravar(raiz, { ...lerArquivo(raiz), [id]: agente });
  return { id, agente, arquivo };
}

export function salvarAgente(raiz, id, dados) {
  const gravado = lerArquivo(raiz);
  if (id !== REVY && !Object.hasOwn(gravado, id)) throw erro(404, `Agente não encontrado: ${id}.`);
  const novo = validarAgente(dados);
  // O bloco que não veio continua gravado (abaixo): mandar o do outro tipo deixaria o agente com os dois.
  for (const [um, outro] of [["esteira", "prospeccao"], ["prospeccao", "esteira"]]) {
    if (dados[um] !== undefined && gravado[id]?.[outro] !== undefined) throw erro(400, DOIS_TIPOS);
  }
  // Quem não manda `esteira` (a tela Configurar antiga) não apaga o bloco gravado.
  if (dados?.esteira === undefined && gravado[id]?.esteira !== undefined) novo.esteira = esteiraLida(id, gravado[id].esteira);
  // O painel não edita os freios e manda a esteira sem eles: o que já está gravado fica, em vez de voltar ao padrão.
  if (dados?.esteira !== undefined && dados.esteira.freios === undefined && gravado[id]?.esteira?.freios !== undefined) novo.esteira = { ...novo.esteira, freios: esteiraLida(id, gravado[id].esteira).freios };
  // Idem para `prospeccao`: salvar sem o bloco não o apaga.
  if (dados?.prospeccao === undefined && gravado[id]?.prospeccao !== undefined) novo.prospeccao = prospeccaoLida(id, gravado[id].prospeccao);
  else conferirContaDaProspeccao(raiz, novo.prospeccao, gravado[id]?.prospeccao !== undefined ? prospeccaoLida(id, gravado[id].prospeccao) : null);
  // O bot do Telegram é ligado por definirBot, não pelo formulário: salvar sem `telegram` não o apaga. O número do
  // agente idem (definirNumeroDoAgente): a ficha nunca o manda nem o apaga.
  if (id !== REVY && gravado[id]?.telegram !== undefined) novo.telegram = gravado[id].telegram;
  if (id !== REVY && gravado[id]?.whatsapp === true) novo.whatsapp = true; else delete novo.whatsapp;
  // Quem não manda papel, grupo, `aprende` ou `cor` (a ficha nunca manda a cor) não os apaga; a Revy fica fora dos grupos.
  for (const campo of ["papel", "grupo", "aprende", "cor"]) if (dados?.[campo] === undefined && gravado[id]?.[campo] !== undefined) novo[campo] = gravado[id][campo];
  // Autonomia não passa por aqui: o que vier no formulário é ignorado e o gravado fica (definirAutonomia, liberarSempre).
  for (const campo of ["autonomia", "sempre"]) if (gravado[id]?.[campo] !== undefined) novo[campo] = gravado[id][campo];
  if (id === REVY) delete novo.grupo;
  const semContas = dados?.semContas !== undefined ? validarSemContas(dados.semContas) : semContasLidas(gravado[REVY]?.semContas);
  const maisContas = maisContasLidas(dados?.maisContas !== undefined ? dados.maisContas : gravado[REVY]?.maisContas);
  const agente = id === REVY ? { ...novo, contas: "todas", semContas, ...(maisContas.length ? { maisContas } : {}) } : { ...novo, ...(gravado[id].criadoEm !== undefined ? { criadoEm: gravado[id].criadoEm } : {}), ...(gravado[id].faltaSeApresentar === true ? { faltaSeApresentar: true, ...(gravado[id].apresentacaoIniciadaEm !== undefined ? { apresentacaoIniciadaEm: gravado[id].apresentacaoIniciadaEm } : {}) } : {}) };
  const arquivo = gravar(raiz, { ...gravado, [id]: agente });
  return { id, agente, arquivo };
}

// Marca uma conta de SO_MARCADAS em `ids` e tira de todos os outros, sem tocar no resto das fichas. Devolve o arquivo, ou null se nada mudou.
export function marcarConta(raiz, conta, ids) {
  if (!SO_MARCADAS.includes(conta)) throw erro(400, "Conta inválida.");
  if (!Array.isArray(ids)) throw erro(400, "Os agentes devem ser uma lista.");
  const gravado = lerArquivo(raiz), todos = lerAgentes(raiz);
  for (const id of ids) if (!Object.hasOwn(todos, id)) throw erro(404, "Esse agente não existe mais.");
  const novo = { ...gravado };
  for (const id of Object.keys(todos)) {
    const campo = id === REVY ? "maisContas" : "contas", lista = Array.isArray(gravado[id]?.[campo]) ? gravado[id][campo] : [];
    if (lista.includes(conta) === ids.includes(id)) continue;
    novo[id] = { ...(objeto(gravado[id]) ? gravado[id] : {}), [campo]: ids.includes(id) ? [...lista, conta] : lista.filter((c) => c !== conta) };
  }
  return JSON.stringify(novo) === JSON.stringify(gravado) ? null : gravar(raiz, novo);
}

// Liga ou desliga só a chave "Aprende com você" (tela Memória): o resto da ficha fica como está no arquivo.
export function definirAprende(raiz, id, ligado) {
  if (typeof ligado !== "boolean") throw erro(400, "A chave 'Aprende com você' deve ser ligada ou desligada.");
  const gravado = lerArquivo(raiz);
  if (!idValido(id) || !Object.hasOwn(gravado, id)) throw erro(404, "Esse agente não existe mais.");
  const { aprende, ...resto } = gravado[id];
  const agente = ligado ? { ...resto, aprende: true } : resto;
  const arquivo = gravar(raiz, { ...gravado, [id]: agente });
  return { id, agente, arquivo };
}

// Liga e desliga o "Age sozinho" de um agente. Ligar exige `confirmo: true`, que só o "tem certeza?" da tela manda; desligar não.
export function definirAutonomia(raiz, id, autonomia, confirmo) {
  if (![SOZINHO, PERGUNTA].includes(autonomia)) throw erro(400, "Escolha se o agente age sozinho ou pergunta antes.");
  if (autonomia === SOZINHO && confirmo !== true) throw erro(400, "Confirme que quer deixar este agente agir sozinho.");
  return mudarGravado(raiz, id, ({ autonomia: _antes, ...resto }) => (autonomia === SOZINHO ? { ...resto, autonomia } : resto));
}
export const tirarSempre = (raiz, id, acao) => mudarGravado(raiz, id, ({ sempre: _antes, ...resto }) => {
  const sempre = sempreDoAgente({ sempre: _antes }).filter((t) => t !== acao);
  return sempre.length ? { ...resto, sempre } : resto;
});
function mudarGravado(raiz, id, mudar) {
  const gravado = lerArquivo(raiz);
  if (!idValido(id) || (id !== REVY && !Object.hasOwn(gravado, id))) throw erro(404, "Esse agente não existe mais.");
  const agente = mudar(objeto(gravado[id]) ? gravado[id] : {});
  return { id, agente, arquivo: gravar(raiz, { ...gravado, [id]: agente }) };
}

// "Sempre deixar" do cartão: esta ação deste agente não pergunta mais. Quem chama confere que é o dono e que o pedido a ofereceu.
export function liberarSempre(raiz, id, acao) {
  if (typeof acao !== "string" || !/^[a-z0-9][a-z0-9_-]{2,199}$/.test(acao)) throw erro(400, "Ação inválida.");
  return mudarGravado(raiz, id, (antes) => ({ ...antes, sempre: [...new Set([...sempreDoAgente(antes), acao])] }));
}

// Cor da conversa (gaveta de ajustes do chat): "#rrggbb" guardado em minúscula, ou null para voltar ao padrão. Mexe só na
// chave; a Revy também tem a dela. Não muda nada no gateway: é só a tela.
const COR = /^#[0-9a-f]{6}$/i;
export function definirCor(raiz, id, cor) {
  if (cor !== null && (typeof cor !== "string" || !COR.test(cor))) throw erro(400, "Cor inválida.");
  const gravado = lerArquivo(raiz);
  if (!idValido(id) || (id !== REVY && !Object.hasOwn(gravado, id))) throw erro(404, "Esse agente não existe mais.");
  const { cor: _antiga, ...resto } = objeto(gravado[id]) ? gravado[id] : {};
  const agente = cor === null ? resto : { ...resto, cor: cor.toLowerCase() };
  const arquivo = gravar(raiz, { ...gravado, [id]: agente });
  return { id, agente, arquivo };
}

// A apresentação do agente novo. `faltaSeApresentar` só sai quando a fala foi gravada (`concluirApresentacao`). Quem pede a
// apresentação reivindica antes de rodar: `apresentacaoIniciadaEm` impede a segunda aba (uma fala). Reivindicação com mais de
// 10 min e sem fala (reinício do painel no meio) vale de novo; `devolverApresentacao` reabre na hora quando a fala falhou.
const ESPERA_DA_APRESENTACAO_MS = 10 * 60 * 1000;
export function reivindicarApresentacao(raiz, id, agora = Date.now()) {
  if (id === REVY || !idValido(id)) return false;
  const gravado = lerArquivo(raiz), a = gravado[id];
  if (!objeto(a) || a.faltaSeApresentar !== true) return false;
  const inicio = Date.parse(a.apresentacaoIniciadaEm);
  if (Number.isFinite(inicio) && agora - inicio < ESPERA_DA_APRESENTACAO_MS) return false;
  gravar(raiz, { ...gravado, [id]: { ...a, apresentacaoIniciadaEm: new Date(agora).toISOString() } });
  return true;
}
function tirarDaApresentacao(raiz, id, campos) {
  const gravado = lerArquivo(raiz);
  if (id === REVY || !objeto(gravado[id]) || !campos.some((c) => c in gravado[id])) return;
  const resto = { ...gravado[id] }; for (const c of campos) delete resto[c];
  gravar(raiz, { ...gravado, [id]: resto });
}
export const concluirApresentacao = (raiz, id) => tirarDaApresentacao(raiz, id, ["faltaSeApresentar", "apresentacaoIniciadaEm"]);
export const devolverApresentacao = (raiz, id) => tirarDaApresentacao(raiz, id, ["apresentacaoIniciadaEm"]);

// Bot do Telegram do agente: a conta no gateway e a variável do token no .env saem do id do agente.
export const contaDoBot = (id) => `agente-${id}`;
export const variavelDoBot = (id) => `TELEGRAM_BOT_TOKEN_${id.toUpperCase().replaceAll("-", "_")}`;

const USUARIO_BOT = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
export function botDoAgente(agente) {
  const t = agente?.telegram;
  if (!objeto(t) || typeof t.usuario !== "string" || !USUARIO_BOT.test(t.usuario) || !Number.isSafeInteger(t.id) || t.id <= 0) return null;
  return { usuario: t.usuario, id: t.id };
}

// Grava (ou, com null, tira) o bloco `telegram` do agente. Só guarda usuário e id, nunca o token.
export function definirBot(raiz, id, bot) {
  if (id === REVY) throw erro(400, "A Revy usa o bot principal; não tem bot de agente.");
  const gravado = lerArquivo(raiz);
  if (!Object.hasOwn(gravado, id)) throw erro(404, `Agente não encontrado: ${id}.`);
  const { telegram: _antigo, ...resto } = gravado[id];
  let agente = resto;
  if (bot !== null) {
    const valido = botDoAgente({ telegram: bot });
    if (!valido) throw erro(400, "Bot do Telegram inválido.");
    agente = { ...resto, telegram: valido };
  }
  return { arquivo: gravar(raiz, { ...gravado, [id]: agente }) };
}

// Liga (true) ou tira o número próprio do agente: a conta agente-<id> do gateway (ops/canal/whatsapp.mjs). A Revy usa o
// canal de sempre (modulos do cliente) e não passa por aqui.
export function definirNumeroDoAgente(raiz, id, ligado) {
  if (id === REVY) throw erro(400, "A Revy usa o canal principal; não tem número de agente.");
  if (typeof ligado !== "boolean") throw erro(400, "Ligado deve ser verdadeiro ou falso.");
  const gravado = lerArquivo(raiz);
  if (!idValido(id) || !Object.hasOwn(gravado, id) || !objeto(gravado[id])) throw erro(404, "Esse agente não existe mais.");
  const { whatsapp: _antes, ...resto } = gravado[id];
  return { arquivo: gravar(raiz, { ...gravado, [id]: ligado ? { ...resto, whatsapp: true } : resto }) };
}

export function apagarAgente(raiz, id) {
  if (id === REVY) throw erro(400, "A Revy não se apaga.");
  const gravado = lerArquivo(raiz);
  if (!Object.hasOwn(gravado, id)) throw erro(404, `Agente não encontrado: ${id}.`);
  const { [id]: _fora, ...resto } = gravado;
  return { arquivo: gravar(raiz, resto) };
}
