// Rotas do painel para a esteira do Desenvolvedor (/api/esteira/*). Só montam as respostas: quem decide é o criarEsteira
// (ops/esteira/esteira.mjs). Cada função devolve o corpo JSON ou lança erro(status, mensagem); o server.mjs cuida de
// dono, CSRF e origem, e do 404 com o módulo desligado.
import { join } from "node:path";
import { existsSync, readFileSync, readdirSync, lstatSync, realpathSync, statSync } from "node:fs";
import { lerAgentes } from "../../ops/agente/agentes.mjs";
import { lerCliente, moduloLigado } from "../../ops/comum/cliente.mjs";
import { pastaEsteira } from "../../ops/comum/caminhos.mjs";
import { segredosPadrao, mascarar } from "../../ops/comum/mascara.mjs";
import { erro } from "../../ops/comum/util.mjs";
import { cardDaConversa, cardsDaOrigem, cardsTerminados, evento, eventos, eventosDosCards, lerCard, listarCards, lugarNaFila, nasceuNoChat } from "../../ops/esteira/cards.mjs";
import { ESTEIRA_PADRAO, TICKETS_JUNTOS, esforcosDoCard, podeMandarNaMain, modelosDaEsteira, nomeDoModeloDoCard } from "../../ops/esteira/config.mjs";
import { CLAUDE_CODE, ehClaudeCodeOpencode } from "../../ops/agente/modelo.mjs";
import { lerContas } from "../../ops/claude-code/contas.mjs";
import { sobrasDaPR, ESTADOS_COM_ESFORCO, PARADO_PELO_DONO, contaParada, comentariosAbertos, discordanciasAbertas, perguntaDeDesfazer } from "../../ops/esteira/esteira.mjs";
import { MAX_ANEXOS, NOME_GERADO } from "./anexos.mjs";
import { ROTAS_POST_DO_APP } from "./apps-da-esteira.mjs";
import { localizarArquivo } from "./arquivos.mjs";
import { CONFERENCIAS, DA_REVISAO, MAX_DESIGN, ehFecho, lerQa, lerReview, lerTickets, precisa } from "../../ops/esteira/etapas.mjs";
import { fraseDoAviso } from "../../ops/esteira/ferramentas.mjs";
import { comFontes } from "../../ops/esteira/ver-tela.mjs";
import { avisoInterno, linhaDaEtapa } from "../../ops/esteira/voz.mjs";
import { cardDaEspera, ehEspera } from "../../ops/esteira/lugar.mjs";
import { caminhosDasTarefas } from "../../ops/esteira/caminho.mjs";
import { acaoDe, avisosDoCard, desdeQuando, papeisDe } from "../../ops/esteira/conversa-do-chat.mjs";
import { criarConfirmacoes } from "../../ops/esteira/confirmacoes.mjs";
import { comentariosDoHtml, versaoDoPlano } from "../../ops/esteira/plano.mjs";
import { ABRA_O_PLANO, PLANO_MUDOU, planoDoDono, versaoVista } from "../../ops/esteira/plano-do-dono.mjs";
import { soVisivel } from "../../ops/comum/invisivel.mjs";
import { algumChatLigado, chatLigado } from "../../ops/esteira/tarefas-tools.mjs";
import { entregasDoCard, tituloDaEntrega } from "../../ops/esteira/entregas.mjs";
import { ESPERAS_SEM_HORA } from "../../ops/operacao/estado-do-deploy.mjs";
import { enxuto, nivelDo, podeTrocarNivel } from "../../ops/esteira/nivel.mjs";
import { contagemDosCards, modoDoCard, progressoDoCard } from "../../ops/esteira/progresso.mjs";
import { TIPOS_DO_HISTORICO, perfilDoCard, pesosDe, tempoDoCard } from "../../ops/esteira/tempo.mjs";

export const ROTAS_POST_ESTEIRA = Object.freeze([
  "/api/esteira/criar", "/api/esteira/responder", "/api/esteira/mensagem", "/api/esteira/na-frente", "/api/esteira/parar", "/api/esteira/aprovar", "/api/esteira/mudar",
  "/api/esteira/cancelar", "/api/esteira/main", "/api/esteira/arrumar", "/api/esteira/decidir", "/api/esteira/retomar",
  "/api/esteira/comentario", "/api/esteira/nivel", "/api/esteira/conferido", "/api/esteira/publicar", "/api/esteira/esforco", "/api/esteira/conta", "/api/esteira/ordem", "/api/esteira/confirmacao", "/api/esteira/plano-visto",
  ...ROTAS_POST_DO_APP,
]);
const NADA_ESPERANDO = "Não há nada esperando.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDEM = ["grill", "produto", "design", "aprovacao", "dev", "review", "seguranca", "qa", "pr"];
const SEMPRE = new Set(["aprovacao", "pr"]);
const MAX_AVISOS = 10;
const MAX_ANDAMENTO = 60;
// Só imagem, nome simples, sem barra nem "..": o que a rota de prints serve de dentro de prints/ do card.
const NOME_DO_PRINT = /^[A-Za-z0-9_][\w.-]{0,79}\.(png|jpe?g|webp)$/i;
const TIPO_DO_PRINT = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const LIMITE_PRINT = 20 * 1024 * 1024;
const SEM_TELA = "Este card não tem tela.";
// Os eventos que a lista lê de cada card aberto: a pergunta, os comentários, o progresso, o modo e o tempo.
const DA_LISTA = ["pergunta", "pergunta-expirou", "resposta", "etapa", "retomado", "comentario-terceiro", "comentario-atendido", "comentario-ignorado",
  "concluida", "aprovado", "entregas", "subcard", "checagem", "gasto", "barrou", "reprovou", "qa", "review", "seguranca", "volta", "mudou", "nivel", "pr", "discordancia", "decisao", "travou"];
const VALE_O_HISTORICO = 10 * 60_000;
const FECHADOS = ["feito", "cancelado"];

// Perguntas do card sem resposta gravada, na ordem em que foram feitas. Vale também depois de um restart (vem do diário).
function perguntasAbertas(lidos) {
  const respondidas = new Set(lidos.filter((e) => e.tipo === "resposta").map((e) => e.dados?.id));
  return lidos.filter((e) => e.tipo === "pergunta" && !respondidas.has(e.dados?.id))
    .map((e) => ({ id: e.dados?.id, perguntas: e.dados?.perguntas ?? [], ...(e.dados?.expiraEm && { expiraEm: e.dados.expiraEm }) }));
}

// Com o card rodando sozinho (`fazendo`), só vale a pergunta da rodada atual: a de uma rodada que acabou não tem mais quem a ouça.
// Travado, só a pergunta de desfazer (o QA quer desfazer o que o dono pediu): é por ela que o card espera.
function perguntaDo(card, lidos) {
  if (card.estado === "travou") {
    const p = perguntaDeDesfazer(card, lidos);
    return p ? perguntasAbertas([p])[0] : null;
  }
  if (card.estado !== "grill" && card.estado !== "fazendo") return null;
  return perguntasAbertas(card.estado === "grill" ? lidos : lidos.slice(lidos.findLastIndex((e) => e.tipo === "etapa") + 1)).at(-1) ?? null;
}

// A soma dos eventos `gasto` (um por processo `claude`): { ms, entrada, cacheLido, cacheEscrito, saida }, ou null sem nenhum com número.
const CAMPOS_DO_GASTO = ["ms", "entrada", "cacheLido", "cacheEscrito", "saida"];
function somaDoGasto(lista) {
  const numero = (v) => Number.isFinite(v) && v >= 0;
  const validos = lista.filter((d) => d && typeof d === "object" && CAMPOS_DO_GASTO.some((c) => numero(d[c])));
  if (!validos.length) return null;
  return Object.fromEntries(CAMPOS_DO_GASTO.map((c) => [c, validos.reduce((s, d) => s + (numero(d[c]) ? d[c] : 0), 0)]));
}

// O mesmo por etapa, na ordem em que apareceram, para comparar os modos: [{ etapa, ms, tokens }]. `resposta` é o que ele gastou
// respondendo ao dono. Custo não há: o `claude` roda na assinatura, e o evento não traz preço.
function gastoPorEtapa(gastos) {
  const etapas = [...new Set(gastos.map((g) => g?.etapa).filter((e) => typeof e === "string"))];
  return etapas.flatMap((etapa) => {
    const g = somaDoGasto(gastos.filter((x) => x?.etapa === etapa));
    return g ? [{ etapa, ms: g.ms, tokens: g.entrada + g.cacheLido + g.cacheEscrito + g.saida }] : [];
  });
}

// O card com a PR pronta (ou já concluído) que voltou ao Dev só para responder a mensagem do dono: a última volta é dele, com as
// mensagens (`ids`), e nenhum código mudou desde ela. O topo continua na etapa real; se a volta mudar código, o "mudou" é gravado,
// a checagem vem e o card mostra o Fazer de novo. O conflito do Mandar na main volta sem `ids`: é trabalho, não resposta.
const DE_PRONTO = ["pr-pronta", "conferir", "feito"];
export function respondendoAoDono(card, todos = []) {
  if (card?.etapa !== "dev" || (card.estado !== "na-fila" && card.estado !== "fazendo")) return false;
  const i = todos.findLastIndex((e) => e?.tipo === "volta");
  const v = todos[i]?.dados;
  return v?.origem === "dono" && DE_PRONTO.includes(v.de) && Array.isArray(v.ids) && v.ids.length > 0 && !todos.slice(i + 1).some((e) => e?.tipo === "mudou");
}

// `gastos`: os dados dos eventos gasto; cada etapa leva o `ms` somado dos processos dela, quando há. `respondendo`: respondendoAoDono.
// `todos`: os eventos do card. O Review e a Segurança rodam juntos: com o card em um deles, o estado de cada um sai do que ele já gravou.
export function etapasDoCard(card, esteira, gastos = [], respondendo = false, todos = []) {
  const ligadas = esteira?.etapas ?? {};
  const curto = enxuto(card), rapida = nivelDo(card) === "rapida";
  const atual = ORDEM.indexOf(card.etapa);
  // Conferir: já está na main e no ar, só falta o dono olhar. Uma pergunta respondida no meio deixa a etapa em dev, mas nada falta.
  const terminou = respondendo || card.estado === "feito" || card.estado === "pr-pronta" || card.estado === "conferir";
  const naRevisao = DA_REVISAO.includes(card.etapa);
  const fechou = (etapa) => todos.some((e) => ehFecho(e, etapa));
  const passouAgora = (etapa) => todos.findLast((e) => ehFecho(e, etapa) || (e.tipo === "etapa" && (e.dados?.etapa === etapa || e.dados?.etapa === "dev")))?.tipo === etapa;
  return ORDEM.map((etapa, i) => {
    let estado;
    if (etapa === "seguranca" && i !== atual && !precisa(card, etapa, ligadas)) estado = "pulada";
    // Card que terminou antes de a etapa existir: ela não rodou.
    else if (etapa === "seguranca" && terminou && !fechou(etapa)) estado = "pulada";
    else if (etapa !== "seguranca" && !SEMPRE.has(etapa) && ligadas[etapa] !== true) estado = "pulada";
    // A etapa em que o card está aparece mesmo que o nível trocado no meio dela a pule.
    else if (i !== atual && curto && (etapa === "produto" || etapa === "design")) estado = "pulada";
    else if (i !== atual && rapida && (etapa === "aprovacao" || etapa === "qa")) estado = "pulada";
    else if (etapa === "design" && card.tela === false) estado = "pulada";
    else if (terminou) estado = "feita";
    else if (naRevisao && DA_REVISAO.includes(etapa)) estado = passouAgora(etapa) ? "feita" : "agora";
    else if (i === atual) estado = "agora";
    // O card de antes desta ordem chega ao QA sem a revisão.
    else if (card.etapa === "qa" && DA_REVISAO.includes(etapa)) estado = fechou(etapa) ? "feita" : "falta";
    else estado = atual >= 0 && i < atual ? "feita" : "falta";
    const ms = somaDoGasto(gastos.filter((g) => g?.etapa === etapa && Number.isFinite(g.ms)))?.ms;
    return { etapa, estado, ...(ms !== undefined && { ms }) };
  });
}

function lerArquivo(pasta, nome) {
  try { return readFileSync(join(pasta, nome), "utf8"); } catch { return ""; }
}

// Os nomes de imagem em prints/ (só os que a rota de prints serviria). Sem pasta, lista vazia.
function listarPrints(pasta) {
  try { return readdirSync(join(pasta, "prints")).filter((n) => NOME_DO_PRINT.test(n) && !n.includes("..")).sort(); } catch { return []; }
}

// O design.html que a rota de design serviria: arquivo comum até o teto, sem link simbólico no caminho (nem o card,
// nem o arquivo). Senão null. Só lê: não cria a pasta do card.
function designDoCard(raiz, numero) {
  const base = pastaEsteira(raiz), n = String(numero), arquivo = join(base, n, "design.html");
  try {
    if (lstatSync(join(base, n)).isSymbolicLink()) return null;
    const st = lstatSync(arquivo);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_DESIGN) return null;
    if (realpathSync(arquivo) !== join(realpathSync(base), n, "design.html")) return null;
    return arquivo;
  } catch { return null; }
}

// `arquivo`: o design.html que a rota serviria, ou null. Se ele sumir entre a conferência e o stat, fica sem tela.
function comTela(arquivo) {
  if (!arquivo) return { design: false };
  try { return { design: true, designVersao: Math.trunc(statSync(arquivo).mtimeMs) }; } catch { return { design: false }; }
}

// O relógio do painel chama isto a cada minuto: com o módulo desligado em runtime, nada é despachado.
// Sem shell (`terminal: false`, o app de desktop sem Acesso completo) o Desenvolvedor aparece, mas não roda: as etapas
// usam Bash livre neste computador. O Novo pedido mostra a frase e a escrita volta 409 com ela.
export const SEM_ACESSO = "O Desenvolvedor precisa do Acesso completo: ele roda comandos, testes e git neste computador. Para ligar, clique no ícone do Revy Agents perto do relógio e escolha \"Acesso completo…\".";
const comAcesso = (raiz) => lerCliente(raiz).terminal === true;

const podeDespachar = (raiz) => moduloLigado("desenvolvedor", raiz) && comAcesso(raiz);
export function tiqueSeLigado(esteira, raiz) {
  if (!esteira || !podeDespachar(raiz)) return null;
  return esteira.tique();
}

// A subida: reabre o que o reinício cortou e só então liga o despachante. Sem o Acesso completo nada reabre (o claude da esteira
// tem Bash livre); o relógio tenta de novo quando ele for ligado, e também se o recuperar falhar (banco caindo).
export function ligarEsteira(esteira, raiz, { intervalo = 60_000 } = {}) {
  let desligar = null, fechado = false, tentando = false;
  const subir = async () => {
    if (desligar || fechado || tentando || !podeDespachar(raiz)) return;
    tentando = true;
    try {
      await esteira.recuperar();
      if (!fechado) desligar = ligarDespachante(esteira, raiz, { intervalo });
      clearInterval(relogio);
    } catch (e) { console.error(`Painel: a esteira não recuperou: ${e?.message ?? e}`); } finally { tentando = false; }
  };
  const relogio = setInterval(subir, intervalo);
  relogio.unref?.();
  subir();
  return () => { fechado = true; clearInterval(relogio); desligar?.(); };
}

// O despachante do painel, depois do recuperar: a fila anda na hora (o card que entra na fila, a vaga que libera) e o relógio de
// 1 min fica de rede (cards no limite, PRs, o que a volta na hora não pegou). Devolve o que para os dois.
export function ligarDespachante(esteira, raiz, { intervalo = 60_000 } = {}) {
  esteira.naHora?.(() => podeDespachar(raiz));
  const relogio = setInterval(() => { tiqueSeLigado(esteira, raiz); }, intervalo);
  relogio.unref?.();
  return () => { clearInterval(relogio); esteira.naHora?.(null); };
}

// `deploy`: o leitor do deploy do motor ({ repo, situacao, publicarAgora }, ops/operacao/estado-do-deploy.mjs); sem ele não há "Publicar agora".
export function criarRotasEsteira({ raiz, banco, esteira, claudeCode, deploy = null, env = process.env, apps = null }) {
  // O commit do card que entrou na main do motor e ainda não está no ar; senão null (outro repo passa por outro deploy).
  const commitNoDeploy = async (c, todos) => {
    const i = todos.findLastIndex((e) => e.tipo === "entrou");
    const entrou = todos[i]?.dados;
    if (!deploy || !entrou?.commit || todos.slice(i + 1).some((e) => e.tipo === "no-ar")) return null;
    const motor = await deploy.repo();
    return motor && motor.toLowerCase() === String(entrou.repo ?? c.repo).toLowerCase() ? entrou.commit : null;
  };
  // A espera lida ao vivo do deploy (a linha do diário é escrita uma vez): é dela que a tela decide o botão. Sem hora marcada
  // (esperando os testes, testes que falharam), vem a fase no lugar da hora.
  const esperaAoVivo = async (c, todos) => {
    try {
      const commit = await commitNoDeploy(c, todos);
      const s = commit ? await deploy.situacao(commit) : null;
      if (s?.fase === "segurando") return { sha: s.sha, sobeAs: s.sobeAs.toISOString() };
      return ESPERAS_SEM_HORA.has(s?.fase) ? { sha: s.sha, fase: s.fase } : null;
    } catch { return null; }
  };
  // "Publicar agora": um pedido por vez, para dois cliques juntos não porem a linha duas vezes.
  let filaDoPublicar = Promise.resolve();
  const publicarJa = async (numero) => {
    const c = Number.isSafeInteger(numero) && numero > 0 ? await lerCard(banco, numero) : null;
    if (!c) throw erro(404, "Card não encontrado.");
    const todos = await eventos(banco, c.numero);
    const commit = await commitNoDeploy(c, todos);
    const r = commit ? await deploy.publicarAgora(commit) : { publicou: false };
    if (!r.publicou) throw erro(409, NADA_ESPERANDO);
    const chave = `publicar:${r.sha}`;
    if (!todos.some((e) => e.tipo === "andamento" && e.dados?.chave === chave)) await evento(banco, c.numero, "andamento", { chave, texto: "Publicando agora, pedido do dono." });
    return { card: c, disparou: r.disparou, ...(!r.disparou && { aviso: "Pedido gravado. Sobe na próxima volta do relógio, em até 1 minuto." }) };
  };
  const publicar = (numero) => {
    const vez = filaDoPublicar.then(() => publicarJa(numero));
    filaDoPublicar = vez.catch(() => {});
    return vez;
  };
  // Anexos do painel (já salvos por /api/arquivos/enviar): só nome que o servidor gerou, na área de quem pede. A esteira recebe caminhos.
  const comAnexos = (pessoa, nomes) => {
    if (nomes === undefined || nomes === null) return {};
    if (!Array.isArray(nomes) || nomes.length > MAX_ANEXOS || nomes.some((n) => typeof n !== "string" || !NOME_GERADO.test(n))) throw erro(400, "Anexos inválidos.");
    const anexos = [...new Set(nomes)].map((n) => localizarArquivo(raiz, pessoa, n));
    if (anexos.some((a) => !a)) throw erro(400, "Anexos inválidos.");
    return anexos.length ? { anexos: anexos.map((a) => a.caminho) } : {};
  };
  // Comentários de terceiros esperando o Atender ou o Ignorar. Só a PR pronta os recebe; a esteira falsa dos testes pode devolver outra coisa.
  const pendentesDe = async (numero) => { const l = await esteira.comentariosPendentes(numero); return Array.isArray(l) ? l : []; };
  // O que cada card terminado levou (perfilDoCard), relido no máximo a cada 10 min. Depois da primeira vez, a releitura é em segundo
  // plano. Sem ele (banco falhou), o tempo cai para curta, media ou longa.
  let historia = null, lendo = null;
  const lerHistorico = () => (lendo ??= (async () => {
    try {
      const feitos = await cardsTerminados(banco), lidos = await eventosDosCards(banco, feitos.map((c) => c.numero), TIPOS_DO_HISTORICO);
      historia = { em: Date.now(), perfis: feitos.map((c) => perfilDoCard(c, lidos.get(c.numero))).filter(Boolean).sort((a, b) => a.fim - b.fim) };
    } catch (e) { console.error(`Painel: não li o histórico dos cards: ${e?.message ?? e}`); } finally { lendo = null; }
    return historia?.perfis ?? [];
  })());
  const historico = () => {
    if (!historia) return lerHistorico();
    if (Date.now() - historia.em > VALE_O_HISTORICO) lerHistorico();
    return historia.perfis;
  };
  // Quantas partes o plano tem, ou null. Na lista, o spec.md só é relido quando o card muda (`atualizado`); no card aberto, `spec` já veio.
  const planos = new Map();
  const partesDoPlano = (c, spec) => {
    if (spec !== undefined) return lerTickets(spec).length || null;
    if (FECHADOS.includes(c.estado) || c.estado === "pr-pronta" || c.etapa === "grill") return null;
    const quando = String(new Date(c.atualizado).getTime());
    if (planos.get(c.numero)?.quando !== quando) planos.set(c.numero, { quando, partes: lerTickets(lerArquivo(join(pastaEsteira(raiz), String(c.numero)), "spec.md")).length || null });
    return planos.get(c.numero).partes;
  };
  // O que a barra, o modo e o tempo precisam além do card e dos eventos: as etapas ligadas do agente, o plano e o histórico.
  // Card cancelado não tem progresso.
  const andamentoDoCard = (c, lidos, { bloco, perfis, pergunta, parado, spec }) => {
    const respondendo = respondendoAoDono(c, lidos), fase = esteira.fase?.(c.numero)?.nome ?? null, ligadas = bloco?.etapas;
    const partes = partesDoPlano(c, spec), pesos = new Map();
    const doNivel = (nivel) => { if (!pesos.has(nivel)) pesos.set(nivel, pesosDe(perfis, { nivel, antesDe: c.criado ?? null })); return pesos.get(nivel); };
    return {
      progresso: c.estado === "cancelado" ? null : progressoDoCard({ card: c, eventos: lidos, partes, pesos: doNivel, fase, pergunta, parado, respondendo }),
      modo: modoDoCard(c, lidos),
      tempo: pergunta || respondendo ? null : tempoDoCard({ card: c, eventos: lidos, ligadas, partes, historico: perfis }),
    };
  };
  // Trocar a conta do Claude: só com mais de uma, em tarefa que a usa e que ainda não fechou. O DeepSeek e o Ember não usam.
  const usaConta = (c) => !ehClaudeCodeOpencode(c.modelo);
  const podeTrocarConta = (c) => usaConta(c) && ESTADOS_COM_ESFORCO.includes(c.estado) && lerContas(raiz).contas.length > 1;
  // O que o menu "Trocar a conta" mostra: as contas, o login e o uso guardado de cada uma, como o seletor do chat.
  const contasDoCard = async (numero, dono) => {
    const c = /^[1-9]\d{0,8}$/.test(numero) ? await lerCard(banco, Number(numero)) : null;
    if (!c || c.pessoa !== dono || !usaConta(c)) throw erro(404, "Card não encontrado.");
    return { atual: c.conta ?? "pessoal", contas: (await claudeCode.contas()).map(({ nome, estado, limites }) => ({ nome, estado, limites })) };
  };
  // `lidos`: os eventos do card, já lidos (todos, ou os DA_LISTA). `comentarios`: os de terceiros que esperam o dono.
  const resumo = (c, lidos, { comentarios, ...mais }) => {
    const pergunta = perguntaDo(c, lidos), parado = c.estado === "travou" && c.motivo === PARADO_PELO_DONO;
    return {
      numero: c.numero, titulo: c.titulo, repo: c.repo, projeto: c.projeto ?? null, modelo: c.modelo ?? null, modeloNome: nomeDoModeloDoCard(c.modelo), esforco: c.esforco ?? null,
      // O esforço muda no meio do card (o modelo não): os do modelo do card, enquanto ele não fechou.
      esforcos: esforcosDoCard(c.modelo), podeTrocarEsforco: ESTADOS_COM_ESFORCO.includes(c.estado), estado: c.estado, etapa: c.etapa, volta: c.volta, conta: c.conta,
      // `contaParada` ('limite' | 'login' | null): o aviso ganha o botão da troca.
      podeTrocarConta: podeTrocarConta(c), contaParada: contaParada(c, lidos),
      motivo: c.motivo, retomarEm: c.retomarEm ?? null, pr: c.pr, conversa: c.conversa, atualizado: c.atualizado, agente: c.agente, origem: c.origem ?? null, noChat: nasceuNoChat(c), lugar: lugarNaFila(c),
      // Na fila atrás de um card que mexe nos mesmos arquivos: o número dele.
      esperandoCard: c.estado === "na-fila" ? cardDaEspera(c.motivo) : null,
      // Por que a fila o segura, qualquer que seja o motivo (lugar.mjs).
      espera: c.estado === "na-fila" && ehEspera(c.motivo) ? { frase: c.motivo } : null,
      // Parado pelo Parar do dono: a tela diz "Parado" e não "Travou" (o estado é o mesmo: a mensagem ou o Retomar seguem).
      parado,
      esperandoVoce: c.estado === "spec-para-aprovar" || c.estado === "travou" || c.estado === "conferir" || pergunta !== null || comentarios.length > 0,
      // progresso { pct, corrigindo, frase }, modo { nivel, motivo, por } e tempo { tipo, ... }: ops/esteira/progresso.mjs e tempo.mjs.
      ...andamentoDoCard(c, lidos, { ...mais, pergunta: pergunta !== null, parado }),
      // Quem está com a tarefa e o que ela espera do dono (conversa-do-chat.mjs). `entregou`: a última conferência que fechou, para a tarefa pronta dizer de quem veio.
      papeis: papeisDe(c, lidos), entregou: lidos.findLast((e) => CONFERENCIAS.includes(e.tipo))?.tipo ?? null,
      acao: acaoDe(c, { pergunta, parado, decidir: c.estado === "travou" && discordanciasAbertas(lidos).length > 0, comentarios: comentarios.length > 0 }),
      podeParar: c.estado !== "cancelado" && esteira.podeParar?.(c.numero, c) === true, podeTrocarNivel: podeTrocarNivel(c) && esteira.fase?.(c.numero)?.nome !== "pr",
    };
  };

  // Os eventos dos cards da lista, guardados entre duas leituras: a tela relê a cada 10 s e quase nenhum card mudou. Só vai ao banco
  // quem tem a `marca` diferente (ou não tem marca). Card fechado traz só os `nivel`.
  const guardados = new Map();
  const eventosDaLista = async (lista) => {
    const chave = (c) => (c.marca ? `${FECHADOS.includes(c.estado) ? "fechado" : "aberto"}:${c.marca}` : null);
    const mudaram = lista.filter((c) => !chave(c) || guardados.get(c.numero)?.chave !== chave(c));
    const [fechados, abertos] = [true, false].map((f) => mudaram.filter((c) => FECHADOS.includes(c.estado) === f).map((c) => c.numero));
    const novos = await eventosDosCards(banco, abertos, DA_LISTA, { soNivel: fechados, manter: ["perguntas"] });
    for (const c of mudaram) guardados.set(c.numero, { chave: chave(c), lidos: novos.get(c.numero) });
    return new Map(lista.map((c) => [c.numero, guardados.get(c.numero).lidos]));
  };

  // No máximo duas consultas para a lista toda, seja qual for o tamanho dela: os cards e os eventos dos que mudaram.
  async function cards(consulta) {
    const agente = consulta.get("agente");
    const lista = await listarCards(banco, { ...(agente && { agente }), marca: true });
    const [lidos, perfis] = await Promise.all([eventosDaLista(lista), historico()]);
    const agentes = lista.length ? lerAgentes(raiz) : {};
    const saida = lista.map((c) => {
      const doCard = lidos.get(c.numero);
      return resumo(c, doCard, { bloco: agentes[c.agente]?.esteira ?? null, perfis, comentarios: c.estado === "pr-pronta" ? comentariosAbertos(doCard) : [] });
    });
    return { cards: saida, resumo: contagemDosCards(saida) };
  }

  // As tarefas pedidas numa conversa do chat e os avisos delas (ops/esteira/conversa-do-chat.mjs). Só as da pessoa que lê; conversa sem
  // tarefa devolve as duas listas vazias.
  async function conversa(consulta, dono) {
    const id = consulta.get("conversa") ?? "";
    if (!UUID.test(id)) throw erro(400, "Conversa inválida.");
    const lista = await cardsDaOrigem(banco, id.toLowerCase(), { pessoa: dono });
    // A de aprovar pode ser de uma tarefa que nasceu noutra conversa: ela não vem em `tarefas`, e o plano vai na própria confirmação.
    const esperando = await Promise.all((await confirmacoes.abertas({ pessoa: dono, conversa: id.toLowerCase() })).map(async (x) => (
      x.tipo !== "aprovar" || lista.some((c) => c.numero === x.numero) ? x : { ...x, plano: planoNoChat(await lerCard(banco, x.numero), await eventos(banco, x.numero)) })));
    // `agora`: a tela põe na ordem do tempo a fala que acabou de sair dela, e o relógio do aparelho pode estar errado.
    const agora = new Date().toISOString();
    // `deCard`: a conversa é a de um card, com a tela dela.
    if (!lista.length) return { agora, tarefas: [], avisos: [], confirmacoes: esperando, ...((await cardDaConversa(banco, id.toLowerCase())) && { deCard: true }) };
    const [lidos, perfis] = await Promise.all([eventosDosCards(banco, lista.map((c) => c.numero), [...DA_LISTA, "fato", "main", "entrou", "no-ar"], { manter: ["perguntas", "respostas", "achados"] }), historico()]);
    const agentes = lerAgentes(raiz), regras = lerCliente(raiz).esteira, segredos = segredosPadrao(), limpar = (t) => mascarar(String(t), segredos);
    const tarefas = [], avisos = [];
    for (const c of lista) {
      const doCard = lidos.get(c.numero), pergunta = perguntaDo(c, doCard);
      const comentarios = c.estado === "pr-pronta" ? comentariosAbertos(doCard) : [];
      const r = resumo(c, doCard, { bloco: agentes[c.agente]?.esteira ?? null, perfis, comentarios }), dela = avisosDoCard(c, doCard, { pergunta, limpar });
      tarefas.push({ ...r, desde: desdeQuando(c, doCard, { acao: r.acao, avisos: dela }), motivo: r.motivo ? limpar(r.motivo) : null, podeMandarNaMain: c.estado === "pr-pronta" && podeMandarNaMain(c.repo, regras), indoParaMain: esteira.fase?.(c.numero)?.nome === "main",
        ...(c.estado === "spec-para-aprovar" && { plano: planoNoChat(c, await eventos(banco, c.numero)) }),
        sobras: sobrasNaTela(c, doCard, agentes[c.agente]?.esteira) });
      avisos.push(...dela);
    }
    return { agora, tarefas, avisos: avisos.sort((a, b) => new Date(a.quando) - new Date(b.quando)), confirmacoes: esperando, ...(apps && { apps: await apps.dosCards(lista, dono) }) };
  }
  // O que sobrou da revisão na PR pronta (sobrasDaPR): só a conta e o commit; o texto dos achados já vai no relatório do card.
  function sobrasNaTela(c, lidos, bloco) {
    const s = sobrasDaPR(c, lidos, bloco?.etapas);
    return s && { commit: s.commit, total: s.total };
  }
  // O cartão do chat mostra só as partes do plano que espera o dono. A `versao`, a mesma do popup, é a que o Aprovar do cartão manda de volta:
  // sai da mesma leitura das partes e de todos os eventos da tarefa (`lidos`). Sem texto de plano na pasta não há versão, nem o que aprovar.
  function planoNoChat(c, lidos) {
    const p = planoDoDono({ raiz, card: c, lidos }), { spec, decisoes } = p.arquivos;
    return { partes: lerTickets(spec ?? "").map(tituloDaEntrega), ...((spec || decisoes) && { versao: versaoDoPlano(p) }) };
  }
  // O que o chat propôs e espera o dono confirmar. Cumprir usa as mesmas rotas de baixo.
  const confirmacoes = criarConfirmacoes({ raiz, banco, duvidaDe: async (c) => perguntaDo(c, await eventos(banco, c.numero)), escrever: (...a) => rotas.escrever(...a) });

  // O plano que o Aprovar vale, inteiro (plano-do-dono.mjs): o popup mostra tudo o que está aqui. `comentariosNaTela`: o que a tela do
  // Designer tem escrito em comentário e não mostra. Só enquanto espera o dono.
  function planoParaAprovar(c, pasta, lidos) {
    if (c.estado !== "spec-para-aprovar" || !pasta) return null;
    const p = planoDoDono({ raiz, card: c, lidos });
    return { versao: versaoDoPlano(p), pedido: p.pedido, decisoes: p.arquivos.decisoes ?? "", spec: p.arquivos.spec ?? "", anexos: p.anexos.map((a) => ({ nome: soVisivel(a.nome), tamanho: a.tamanho })), comentariosNaTela: comentariosDoHtml(p.arquivos.design),
      instrucoes: p.instrucoes ?? "", falas: p.falas, voltas: p.voltas };
  }
  // O sim vale para a versão do plano que estava na tela, no popup ou no cartão do chat. Sem versão, só passa a tarefa que não nasceu do chat.
  async function conferirPlano(d) {
    const n = Number(d.numero), c = Number.isSafeInteger(n) && n > 0 ? await lerCard(banco, n) : null;
    if (!c || c.estado !== "spec-para-aprovar" || (d.versao === undefined && !nasceuNoChat(c))) return;
    if (d.versao === undefined) throw erro(409, ABRA_O_PLANO(n));
    if (d.versao !== versaoDoPlano(planoDoDono({ raiz, card: c, lidos: await eventos(banco, n) }))) throw erro(409, PLANO_MUDOU);
  }

  // Por `conversa` (a conversa do card) ou por `numero` (o quadro e o popup da tarefa).
  async function card(consulta) {
    const conversa = consulta.get("conversa") ?? "", numero = consulta.get("numero") ?? "";
    if (numero ? !/^[1-9]\d{0,8}$/.test(numero) : !UUID.test(conversa)) throw erro(400, numero ? "Card inválido." : "Conversa inválida.");
    const c = numero ? await lerCard(banco, Number(numero)) : await cardDaConversa(banco, conversa.toLowerCase());
    if (!c) throw erro(404, numero ? "Card não encontrado." : "Conversa não encontrada.");
    const bloco = lerAgentes(raiz)[c.agente]?.esteira ?? null;
    // Só lê: a pasta não é criada por uma consulta.
    const caminho = join(pastaEsteira(raiz), String(c.numero));
    const pasta = !c.limpoEm && existsSync(caminho) ? caminho : null;
    const qa = pasta ? lerArquivo(pasta, "qa.md") : "", review = pasta ? lerArquivo(pasta, "review.md") : "", seguranca = pasta ? lerArquivo(pasta, "seguranca.md") : "";
    const prints = pasta ? listarPrints(pasta) : [];
    const todos = await eventos(banco, c.numero);
    const abertas = c.estado === "travou" ? discordanciasAbertas(todos) : [];
    // O mesmo texto vai uma vez só (o vigia pode repetir um aviso entre duas leituras): fica a ocorrência mais nova.
    const vistos = new Set();
    // "Não consegui rodar os testes de X" sai da tela quando o QA passa depois dele: ele testou por outro caminho, e a PR ainda diz.
    const doQa = todos.findLastIndex((e) => e.tipo === "qa");
    const naoRodou = new Set(todos.slice(0, doQa + 1).filter((e) => e.tipo === "checagem").flatMap((e) => (e.dados?.avisos ?? []).map(fraseDoAviso)));
    const avisos = todos.filter((e, i) => e.tipo === "aviso" && typeof e.dados?.texto === "string" && !(i < doQa && naoRodou.has(e.dados.texto))).reverse()
      .filter((e) => !vistos.has(e.dados.texto) && vistos.add(e.dados.texto)).slice(0, MAX_AVISOS);
    const segredos = avisos.length ? segredosPadrao() : [];
    const andamento = todos.filter((e) => e.tipo === "andamento" && typeof e.dados?.texto === "string").slice(-MAX_ANDAMENTO);
    const fase = c.estado === "cancelado" ? null : esteira.fase?.(c.numero);
    const gastos = todos.filter((e) => e.tipo === "gasto").map((e) => e.dados);
    // Quando cada relatório saiu: a tela o põe ali na conversa, e o que veio depois fica embaixo dele. A rodada é quantas vezes
    // a etapa fechou: a tela guarda por rodada se o bloco estava aberto, e a rodada nova com falha abre sozinha.
    const fechos = (etapa) => todos.filter((e) => ehFecho(e, etapa));
    const saiuEm = (etapa) => fechos(etapa).at(-1)?.quando ?? null;
    const spec = pasta ? lerArquivo(pasta, "spec.md") : "";
    const respondendo = respondendoAoDono(c, todos);
    const comentarios = await pendentesDe(c.numero);
    return {
      // `respondendo`: o card pronto está só respondendo ao dono; a tela diz "Respondendo" no fim do trilho, não "Fazer".
      card: { ...resumo(c, todos, { bloco, perfis: await historico(), spec, comentarios: c.estado === "pr-pronta" ? comentarios : [] }), respondendo },
      etapas: etapasDoCard(c, bloco, gastos, respondendo, todos),
      // design: só se há tela; o HTML vai pela rota de design, nunca no JSON. designVersao (só com tela): o mtime do
      // design.html em ms, que muda quando o Design reescreve; a tela do pacote troca o iframe por ele.
      arquivos: { decisoes: pasta ? lerArquivo(pasta, "decisoes.md") : "", spec, qa, review, seguranca, ...comTela(pasta && designDoCard(raiz, c.numero)) },
      plano: planoParaAprovar(c, pasta, todos),
      voltas: bloco?.freios?.voltas ?? ESTEIRA_PADRAO.freios.voltas, // o máximo, para a "volta 2 de 5"
      // Os mesmos arquivos já lidos pelo motor (lerQa/lerReview), para a tela não reler o texto.
      // Os prints de cada critério são os que existem (um nome com * vale pelos que casam com ele).
      criterios: qa ? lerQa(qa, { prints }).criterios : [],
      // As entregas do plano ("## Entregas" do spec) com o estado de cada uma: { total, feitas, itens }; null no card sem a seção.
      // Só respondendo ao dono, nenhuma entrega está "fazendo": a lista fica como estava com a PR pronta.
      entregas: entregasDoCard({ spec, eventos: todos, card: respondendo ? { ...c, estado: "pr-pronta" } : c, juntos: bloco?.freios?.ticketsJuntos ?? TICKETS_JUNTOS }),
      achados: review ? lerReview(review).achados : [],
      achadosSeguranca: seguranca ? lerReview(seguranca, "seguranca").achados : [],
      prints,
      // Se cada conferência já barrou o card alguma vez (evento barrou); null quando a etapa nunca fechou.
      barrou: Object.fromEntries(CONFERENCIAS.map((et) => { const l = todos.filter((e) => e.tipo === "barrou" && e.dados?.etapa === et); return [et, l.length ? l.some((e) => e.dados.barrou === true) : null]; })),
      relatorios: { qa: saiuEm("qa"), review: saiuEm("review"), seguranca: saiuEm("seguranca"), rodadaQa: fechos("qa").length, rodadaReview: fechos("review").length, rodadaSeguranca: fechos("seguranca").length },
      discordancias: abertas.map((a) => ({ achado: a.achado, motivo: a.motivo ?? "", local: a.local ?? "", texto: a.texto ?? "" })),
      // Os últimos avisos do card (empate de projeto, conta, skill faltando, sem testes...), do mais novo ao mais velho.
      // Mascarados: um aviso pode trazer a mensagem de erro de um push (publicar no brain), com token na URL.
      // `interno`: o que a esteira resolveu sozinha (vai para dentro do bloco de trabalho); sem ele, pede o dono (voz.mjs).
      avisos: avisos.map((e) => ({ texto: mascarar(e.dados.texto, segredos), em: e.quando, interno: avisoInterno(e.dados) })),
      // As linhas do servidor, da mais velha à mais nova, e o que ele faz agora (`desde` em ms), entre um processo e outro.
      // `etapa`: a linha conta o trabalho de uma etapa (testes, QA, Review) e vai para dentro do bloco de trabalho.
      andamento: andamento.map((e) => ({ id: e.id, texto: e.dados.texto, quando: e.quando, ...(e.dados.link && { link: e.dados.link }), ...(linhaDaEtapa(e.dados.chave) && { etapa: true }) })),
      fase: typeof fase?.texto === "string" ? { nome: fase.nome, texto: fase.texto, desde: fase.desde } : null,
      // Há o que parar no card (a etapa, a fase do servidor, a fila, um turno de resposta): sem etapa ao vivo na tela, o Parar e o
      // Esc da conversa vão por aqui (/api/esteira/parar, /api/esteira/na-frente).
      podeParar: c.estado !== "cancelado" && esteira.podeParar?.(c.numero, c) === true,
      // Quantas vezes o card respondeu ao dono (eventos respondida). A resposta de quem só lê (card travado, na fila, entre etapas)
      // entra na conversa sem mudar o card: a tela relê as mensagens quando este número muda.
      respostas: todos.filter((e) => e.tipo === "respondida").length,
      // Com a PR abrindo a esteira já recusa a troca.
      nivel: nivelDo(c),
      podeTrocarNivel: podeTrocarNivel(c) && fase?.nome !== "pr",
      // Tokens e tempo de trabalho do card inteiro, somados dos processos (eventos gasto); null sem dado.
      gasto: somaDoGasto(gastos),
      gastoPorEtapa: gastoPorEtapa(gastos),
      podeRetomar: c.estado === "travou" && abertas.length === 0,
      perguntaAberta: perguntaDo(c, todos),
      comentarios,
      podeMandarNaMain: c.estado === "pr-pronta" && podeMandarNaMain(c.repo, lerCliente(raiz).esteira),
      sobras: sobrasNaTela(c, todos, bloco),
      // `{ sha, sobeAs }` só enquanto o commit do card espera os 10 min do deploy do motor: o botão "Publicar agora".
      esperaAoVivo: await esperaAoVivo(c, todos),
    };
  }

  // A PR pronta sem comentário também vem (tipo `pr-pronta`): o sino a mostra até ela ir para a main ou fechar. A Equipe e a
  // barra contam só os tipos que conhecem (barra-lista.mjs, equipe.js), então ela não muda a contagem delas.
  async function esperando() {
    const itens = [], lista = await listarCards(banco, { estados: ["grill", "fazendo", "spec-para-aprovar", "travou", "pr-pronta", "conferir"] });
    const lidos = await eventosDosCards(banco, lista.map((c) => c.numero), ["pergunta", "resposta", "etapa", "retomado", "comentario-terceiro", "comentario-atendido", "comentario-ignorado"]);
    for (const c of lista) {
      const tipo = c.estado === "spec-para-aprovar" ? "aprovar" : c.estado === "travou" ? "travou" : c.estado === "conferir" ? "conferir"
        : c.estado === "pr-pronta" ? (comentariosAbertos(lidos.get(c.numero)).length ? "comentario" : "pr-pronta")
        : perguntaDo(c, lidos.get(c.numero)) ? "pergunta" : null;
      if (!tipo) continue;
      const item = { numero: c.numero, titulo: c.titulo, tipo, conversa: c.conversa, agente: c.agente, atualizado: c.atualizado ?? null };
      // Parado pelo dono: travou porque ele parou. O sino não o mostra (não é alarme); a Equipe e a barra seguem como antes.
      if (tipo === "travou" && c.motivo === PARADO_PELO_DONO) item.parado = true;
      if (tipo === "aprovar") item.comTela = !c.limpoEm && designDoCard(raiz, c.numero) !== null;
      itens.push(item);
    }
    // A tarefa nascida no chat abre lá, com o popup dela (ops/esteira/caminho.mjs). Sem isso, a conversa do card.
    let links = new Map(); try { links = await caminhosDasTarefas({ raiz, banco }, lista); } catch { /* o aviso vale mais que o atalho */ }
    return { itens: itens.map((i) => (links.has(i.numero) ? { ...i, link: links.get(i.numero) } : i)) };
  }

  async function vps(dono) {
    let rotinas = [];
    try { rotinas = (await banco.consultar("select sessao, cron, pessoa, criada from rotinas_em_execucao order by criada")).rows; } catch { /* banco fora: só as conversas */ }
    return { conversas: claudeCode.andamento(dono), rotinas };
  }

  // Erro sem status (ciclo, gh) vira 409 com a frase dele; os com status (403 de repo sem envio direto) passam como estão.
  const como409 = (e) => { throw e?.status ? e : erro(409, mascarar(e?.message ?? "Não consegui concluir.", segredosPadrao())); };

  const rotas = {
    confirmacoes,
    /** O que os apps pedidos pelo dono têm a dizer ao Desenvolvedor (apps-da-esteira.mjs, paraANota). */
    notaDosApps: (cards) => apps?.paraANota(cards) ?? [],
    /** A última versão do plano que o popup mostrou a esta pessoa, se é a de agora; senão null. */
    async planoVisto({ pessoa, numero }) {
      const c = await lerCard(banco, numero);
      return c?.estado === "spec-para-aprovar" ? versaoVista({ raiz, card: c, lidos: await eventos(banco, numero), pessoa }) : null;
    },
    // GET /api/esteira/print: { tipo, dados } ou erro. Sem mkdir (um GET não cria pasta) e sem ler fora de prints/.
    print(consulta) {
      const n = consulta.get("numero") ?? "", nome = consulta.get("nome") ?? "";
      if (!/^[1-9]\d{0,9}$/.test(n)) throw erro(400, "Card inválido.");
      if (!NOME_DO_PRINT.test(nome) || nome.includes("..")) throw erro(400, "Nome de imagem inválido.");
      const base = pastaEsteira(raiz), pasta = join(base, n, "prints"), arquivo = join(pasta, nome);
      let dados;
      try {
        // Link simbólico não vale em lugar nenhum do caminho (o QA escreve na pasta do card): nem o card, nem prints/, nem o arquivo.
        for (const trecho of [join(base, n), pasta]) if (lstatSync(trecho).isSymbolicLink()) throw new Error("link");
        const st = lstatSync(arquivo);
        if (st.isSymbolicLink() || !st.isFile() || st.size > LIMITE_PRINT) throw new Error("fora do limite");
        if (realpathSync(arquivo) !== join(realpathSync(base), n, "prints", nome)) throw new Error("fora do lugar");
        dados = readFileSync(arquivo);
      } catch { throw erro(404, "Imagem não encontrada."); }
      return { tipo: TIPO_DO_PRINT[nome.split(".").pop().toLowerCase()], dados };
    },
    // Os dados da página /card/<n>/prints. Sem mkdir (um GET não cria pasta). Card limpo (7 dias depois do fim): sem pasta, `limpo`.
    async prints(numero) {
      const n = String(numero);
      if (!/^[1-9]\d{0,8}$/.test(n)) throw erro(404, "Card não encontrado.");
      const c = await lerCard(banco, Number(n));
      if (!c) throw erro(404, "Card não encontrado.");
      const caminho = join(pastaEsteira(raiz), n), pasta = !c.limpoEm && existsSync(caminho) ? caminho : null;
      const qa = pasta ? lerArquivo(pasta, "qa.md") : "";
      const prints = pasta ? listarPrints(pasta) : [];
      return { numero: c.numero, titulo: c.titulo, criterios: qa ? lerQa(qa, { prints }).criterios : [], prints, limpo: Boolean(c.limpoEm) };
    },
    // GET /api/esteira/design: o design.html do card (Buffer) ou 404. Card limpo não tem tela, mesmo com o arquivo lá.
    async design(consulta) {
      const n = consulta.get("numero") ?? "";
      // Até 9 dígitos: cabe no integer do banco (um número maior seria erro 500 do pg, não 404).
      if (!/^[1-9]\d{0,8}$/.test(n)) throw erro(400, "Card inválido.");
      const c = await lerCard(banco, Number(n));
      const arquivo = c && !c.limpoEm ? designDoCard(raiz, n) : null;
      try { if (arquivo) return Buffer.from(comFontes(readFileSync(arquivo, "utf8"))); } catch { /* sumiu entre a conferência e a leitura */ }
      throw erro(404, SEM_TELA);
    },
    // A rota comum do Claude Code recusa conversa de card (até a de card na fila, que ainda não passou pelo rodarEtapa).
    // Banco fora: false; a marca do card no estado do ciclo ainda segura as que já rodaram etapa.
    async ehDeCard(conversa) {
      if (typeof conversa !== "string" || !UUID.test(conversa)) return false;
      try { return Boolean(await cardDaConversa(banco, conversa.toLowerCase())); } catch { return false; }
    },
    // Corpo da resposta, ou undefined se o caminho não é desta tela.
    async ler(caminho, consulta, { dono }) {
      if (caminho === "/api/esteira/cards") return cards(consulta);
      if (caminho === "/api/esteira/card") return card(consulta);
      if (caminho === "/api/esteira/arquivos") {
        const n = consulta.get("numero") ?? "";
        if (!/^[1-9]\d{0,8}$/.test(n)) throw erro(400, "Card inválido.");
        // É do popup: com o chat desligado a rota não existe.
        const c = await lerCard(banco, Number(n));
        if (c && !chatLigado(raiz, c.agente)) throw erro(404, "Card não encontrado.");
        return { arquivos: await esteira.arquivosMudados(Number(n)) };
      }
      if (caminho === "/api/esteira/conversa") return conversa(consulta, dono);
      if (caminho === "/api/esteira/contas") return contasDoCard(consulta.get("numero") ?? "", dono);
      if (caminho === "/api/esteira/esperando") return esperando();
      if (caminho === "/api/esteira/app") return apps?.ler(consulta.get("numero"), dono);
      if (caminho === "/api/esteira/vps") return vps(dono);
      if (caminho === "/api/esteira/opcoes") {
        const registro = lerContas(raiz);
        return { modelos: modelosDaEsteira(env), contas: registro.contas.map((c) => c.nome), semAcesso: comAcesso(raiz) ? null : SEM_ACESSO, padrao: { conta: registro.padrao, modelo: CLAUDE_CODE.ref, esforco: CLAUDE_CODE.padrao } };
      }
      return undefined;
    },
    // `doChat`: só o servidor o passa (tarefas-do-chat.mjs), nunca o corpo do pedido: a conversa de origem, o modo do card e a marca de quem pediu.
    // `pedinte`: por onde o pedido chegou, para o endereço do app (apps-da-esteira.mjs).
    async escrever(caminho, d, { dono, doChat = null, pedinte = null }) {
      // Abrir o app também roda comando neste computador; fechar pode sempre.
      if (!comAcesso(raiz) && caminho !== "/api/esteira/app/parar") throw erro(409, SEM_ACESSO);
      if (ROTAS_POST_DO_APP.includes(caminho)) return pedinte ? apps?.escrever(caminho, d, { dono, pedinte }) : undefined;
      switch (caminho) {
        case "/api/esteira/criar": return { card: await esteira.criarCard({ pessoa: dono, agente: d.agente, repo: d.repo ?? null, pedido: d.pedido, conta: d.conta ?? null, modelo: d.modelo ?? null, esforco: d.esforco ?? null, ...(doChat && { exigePlano: true, origem: doChat.origem ?? null, nivel: doChat.nivel ?? null, marca: doChat.marca ?? null }), ...comAnexos(dono, d.anexos) }) };
        case "/api/esteira/responder": {
          const r = await esteira.responder({ numero: d.numero, id: d.id, respostas: d.respostas, ...comAnexos(dono, d.anexos) });
          if (r?.reaberta) tiqueSeLigado(esteira, raiz); // resposta que chegou depois do prazo e virou mensagem
          return r;
        }
        case "/api/esteira/mensagem": {
          const r = await esteira.mensagem({ numero: d.numero, texto: d.texto, pessoa: dono, agora: d.agora === true, ...comAnexos(dono, d.anexos) });
          if (r?.reaberta) tiqueSeLigado(esteira, raiz); // o card parado voltou à fila: começa já, sem esperar o relógio
          return r;
        }
        case "/api/esteira/na-frente": return esteira.passarNaFrente(d.numero);
        // Parar: o mesmo de todo agente. O card para e espera o dono; não cancela nada.
        case "/api/esteira/parar": return { card: await esteira.parar(d.numero) };
        case "/api/esteira/aprovar": {
          await conferirPlano(d);
          const card = await esteira.aprovar(d.numero, { versao: d.versao });
          if (algumChatLigado(raiz)) await confirmacoes.planoAprovado(card?.numero ?? Number(d.numero)).catch(() => { /* o plano já foi aprovado; a confirmação cai sozinha */ });
          // Não espera o relógio (até 1 min): o tique começa já, em segundo plano. Ele nunca rejeita.
          tiqueSeLigado(esteira, raiz);
          return { card };
        }
        // O popup mostrou este plano ao dono: é a esta versão que o "aprova a #N" dele vale. Outra que não a de agora é recusada.
        case "/api/esteira/plano-visto": {
          const n = Number(d.numero), c = Number.isSafeInteger(n) && n > 0 ? await lerCard(banco, n) : null;
          if (!c) throw erro(404, "Card não encontrado.");
          const lidos = await eventos(banco, n);
          if (c.estado !== "spec-para-aprovar" || d.versao !== versaoDoPlano(planoDoDono({ raiz, card: c, lidos }))) throw erro(409, PLANO_MUDOU);
          if (versaoVista({ raiz, card: c, lidos, pessoa: dono }) !== d.versao) await evento(banco, n, "plano-visto", { pessoa: dono, versao: d.versao });
          return { visto: true };
        }
        case "/api/esteira/mudar": {
          const etapa = d.etapa === undefined ? "produto" : d.etapa;
          if (etapa !== "produto" && etapa !== "design") throw erro(400, "Etapa inválida.");
          return { card: await esteira.pedirMudanca(d.numero, d.texto, { etapa }) };
        }
        case "/api/esteira/cancelar": return { card: await esteira.cancelar(d.numero) };
        case "/api/esteira/main": {
          try {
            const card = await esteira.mandarNaMain(d.numero);
            if (card?.estado === "na-fila") tiqueSeLigado(esteira, raiz); // conflito com a main: o agente já foi arrumar
            return { card };
          } catch (e) { return como409(e); }
        }
        case "/api/esteira/arrumar": {
          try {
            const card = await esteira.arrumarSobras({ numero: d.numero, commit: d.commit });
            tiqueSeLigado(esteira, raiz);
            return { card };
          } catch (e) { return como409(e); }
        }
        case "/api/esteira/conferido": {
          try { return { card: await esteira.conferido(d.numero) }; } catch (e) { return como409(e); }
        }
        case "/api/esteira/decidir": {
          if (d.decisao !== "manter" && d.decisao !== "descartar") throw erro(400, "Decisão inválida.");
          return { card: await esteira.decidirAchado({ numero: d.numero, achado: d.achado, decisao: d.decisao, texto: d.texto }) };
        }
        case "/api/esteira/comentario": {
          if (d.acao !== "atender" && d.acao !== "ignorar") throw erro(400, "Ação inválida.");
          const decidir = d.acao === "atender" ? esteira.atenderComentario : esteira.ignorarComentario;
          try { return { card: await decidir({ numero: d.numero, id: d.id }) }; } catch (e) { return como409(e); }
        }
        case "/api/esteira/nivel": return { card: await esteira.trocarNivel({ numero: d.numero, nivel: d.nivel }) };
        // Só o dono do card: card de outra pessoa responde 404, como card sumido.
        case "/api/esteira/esforco": return { card: await esteira.trocarEsforco({ numero: d.numero, esforco: d.esforco, pessoa: dono }) };
        case "/api/esteira/conta": {
          const card = await esteira.trocarConta({ numero: d.numero, conta: d.conta, pessoa: dono });
          tiqueSeLigado(esteira, raiz);
          return { card };
        }
        case "/api/esteira/retomar": return { card: await esteira.retomar({ numero: d.numero, texto: d.texto }) };
        case "/api/esteira/publicar": return publicar(d.numero);
        // O dono decidiu uma confirmação do chat: { id, sim, conversa }. O que vale é o que está gravado; do corpo só sai qual, se sim e a conversa
        // aberta, que tem de ser a da confirmação. A do Telegram (sem conversa) só se decide por lá.
        case "/api/esteira/confirmacao": {
          if (!algumChatLigado(raiz)) return undefined;
          return confirmacoes.decidir({ pessoa: dono, id: d.id, sim: d.sim, conversa: d.conversa ?? "" });
        }
        // O lugar na fila: "primeira", "ultima" ou { antesDe: <número> }.
        case "/api/esteira/ordem": {
          const card = await esteira.reordenar({ numero: d.numero, lugar: d.lugar });
          tiqueSeLigado(esteira, raiz);
          return { card };
        }
        default: return undefined;
      }
    },
  };
  return rotas;
}
