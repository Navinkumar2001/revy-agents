#!/usr/bin/env node
// Rotinas que não travam (Projects/2026-10-19-spec-banco-e-aprendizado.md, seção 4).
//
// A proposta do cron lista as ações com efeito que a rotina fará (`acoes`, por tool). Aprovar o cron
// aprova essas ações com qualquer argumento: na execução elas passam. Ação fora da lista é pulada
// (o gancho responde "pule e continue", sem abrir pedido) e, no fim, a pessoa dona da rotina recebe
// "não fiz X, quer liberar?"; o "sim" acrescenta a tool. Cada ação tem um risco (nivelDeRisco, em
// ops/aprovacao/aprovacao.mjs): médio passa; alto (enviar, publicar, apagar, convidar, compartilhar) pede "sim" nas
// cinco primeiras execuções e, depois delas, sempre que aparecer um destinatário que esta rotina ainda não
// usou com "sim" (decisão de 24 out 2026). Um dono
// também pode liberar antes (botão "Liberar" na tarefa, no painel, ou a linha de comando abaixo). Editar horário,
// pedido, enviaPara ou projeto pela conversa muda a versão: lista, contagem e liberação deixam de valer. Pela tela
// de rotinas o dono muda só o horário, e a versão acompanha: o clique dele vale como o sim (peça 11).
//
// O timer grava o vínculo sessão → cron (tabela rotinas_em_execucao) antes de chamar o gateway; o
// gancho do plugin consulta esse vínculo para saber que a chamada é de rotina.
//
// Uso:
//   node ops/aprovacao/rotinas.mjs liberar <cron> <tool> --por <dono>   ação arriscada passa sem "sim" (depois de 5)
import { createHash, randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { destinatariosDe, ehArriscada, estavel, fraseDaTool, nivelDeRisco } from "./aprovacao.mjs";
import { eDeUmaVez, lerCrons, validarHorario } from "./crons.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { arquivoCrons } from "../comum/caminhos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { VALIDADE_ATRASADOS_MS } from "../rotinas/constantes.mjs";
import { ENVIO_WHATSAPP } from "../conexoes/whatsapp-pessoal/comum.mjs";
import { noIdiomaDe, tx, txFrase } from "../comum/texto.mjs";

export const EXECUCOES_COM_SIM = 5;
export const MAX_ACOES = 20;
// Pedido de liberação vale três dias, como a proposta da fila.
export const VALIDADE_LIBERAR_MS = 72 * 60 * 60 * 1000;
const NOME_DE_TOOL = /^[A-Za-z][A-Za-z0-9_-]{0,80}$/;

// No gateway cada perfil vê o servidor com o próprio nome (composio_dono__x); a lista guarda o nome comum.
export const nomeComum = (tool) => String(tool ?? "").replace(/^([a-z0-9]+)_[a-z0-9-]+__/i, "$1__");

export function validarAcoes(acoes) {
  if (acoes === undefined || acoes === null) return [];
  if (!Array.isArray(acoes) || acoes.length > MAX_ACOES || acoes.some((a) => typeof a !== "string" || !NOME_DE_TOOL.test(a.trim()))) {
    throw new Error(`acoes: lista de até ${MAX_ACOES} nomes de tool, por exemplo composio__GMAIL_SEND_EMAIL`);
  }
  return [...new Set(acoes.map((a) => nomeComum(a.trim())))];
}

// O que a ação de risco alto pode causar, em uma frase, para quem aprova a rotina. Por regra, sem modelo.
const RISCO_POR_TIPO = [
  [/send|enviar|reply|forward|mail/i, "Manda e-mail ou mensagem sozinha: se o dado de origem trouxer o destinatário errado, vai para a pessoa errada e não dá para desfazer."],
  [/publish|post|publicar/i, "Publica em nome do escritório: o texto sai para o público sem alguém conferir antes."],
  [/delete|trash|remove|apagar|excluir|empty/i, "Apaga arquivo ou registro: se a lixeira for esvaziada, não volta."],
  [/invite|convidar|attendee/i, "Convida pessoas de fora: o convite chega ao e-mail delas e o aviso já saiu."],
  [/share|compartilhar|permission/i, "Compartilha arquivo ou pasta: quem recebe o link passa a ver o conteúdo, inclusive o que não devia."],
];
const RISCO_GENERICO = "Faz uma ação que chega a outras pessoas ou não se desfaz.";

// Riscos para o dono ler antes de aprovar a rotina: vazio se nenhuma ação for de risco alto.
// Uma frase por tipo de ação, mais a regra de perguntar (5 primeiras execuções e destinatário novo).
export function riscosDaRotina({ acoes = [], enviaPara = [] } = {}) {
  const altas = acoes.filter((a) => nivelDeRisco(a) === "alto");
  if (!altas.length) return [];
  const frases = [];
  for (const a of altas) {
    const nome = String(a).split("__").pop().replace(/_/g, " ");
    const f = RISCO_POR_TIPO.find(([re]) => re.test(nome))?.[1] ?? RISCO_GENERICO;
    if (!frases.includes(f)) frases.push(f);
  }
  if (enviaPara.length) frases.push(`Manda o resultado para ${enviaPara.join(", ")} sem passar por você.`);
  frases.push(`Pergunta nas ${EXECUCOES_COM_SIM} primeiras execuções e a cada destinatário novo; depois disso age sem perguntar.`);
  return frases.slice(0, 5);
}

// O que define a rotina para o dono: mudou isto, a aprovação das ações não vale mais.
export function versaoDaRotina({ horario, pedido, enviaPara = [], projeto = null, agente = null, gatilho = null, executor = null, entrega = null }) {
  // Rotina de evento: o gatilho, o executor e a entrega também definem o que o dono aprovou.
  if (gatilho) return createHash("sha256").update(estavel(["evento", gatilho, executor, entrega ?? null, pedido, enviaPara, projeto ?? null, agente ?? null])).digest("hex").slice(0, 16);
  // O agente só entra na conta quando existe: a versão das rotinas de antes não muda.
  return createHash("sha256").update(JSON.stringify(agente ? [horario, pedido, enviaPara, projeto ?? null, agente] : [horario, pedido, enviaPara, projeto ?? null])).digest("hex").slice(0, 16);
}

// Lista, contagem e liberação só valem para a versão aprovada.
function daVersao(cron) {
  const vale = typeof cron?.versao === "string" && cron.versao === versaoDaRotina(cron);
  return {
    acoes: vale && Array.isArray(cron.acoes) ? cron.acoes : [],
    contagem: vale && cron.arriscadas && typeof cron.arriscadas === "object" ? cron.arriscadas : {},
    liberadas: vale && Array.isArray(cron.liberadas) ? cron.liberadas : [],
    destinatarios: vale && cron.destinatarios && typeof cron.destinatarios === "object" ? cron.destinatarios : {},
  };
}

// O gateway entrega o nome da tool em minúsculas (composio__gmail_send_email); a lista guarda como foi
// aprovada (composio__GMAIL_SEND_EMAIL). Compara sem caixa e devolve o nome da lista.
const canonica = (v, tool) => { const t = nomeComum(tool).toLowerCase(); return v.acoes.find((a) => a.toLowerCase() === t) ?? nomeComum(tool); };
const naLista = (v, tool) => v.acoes.some((a) => a.toLowerCase() === nomeComum(tool).toLowerCase());

// A contagem não libera rotina de evento (com `gatilho`): a entrada é texto de terceiro. Só a liberação manual vale.
const liberada = (v, tool, cron) => v.liberadas.includes(tool) || (!cron?.gatilho && (Number(v.contagem[tool]) || 0) >= EXECUCOES_COM_SIM);

// "passa", "pular" ou "pedir" (fluxo normal de aprovação). Só é chamada para tool que precisaria de "sim".
export function decidirNaRotina(cron, toolName, params) {
  // Mensagem do WhatsApp pessoal nunca sai sozinha: nem na lista, nem liberada, nem depois das cinco primeiras.
  if (ENVIO_WHATSAPP.test(String(toolName ?? ""))) return "pedir";
  const v = daVersao(cron);
  if (!naLista(v, toolName)) return "pular";
  const tool = canonica(v, toolName);
  // Arriscada pede "sim" nas EXECUCOES_COM_SIM primeiras; depois da quinta aprovada passa sozinha
  // (decisão do dono em 23 out 2026). A liberação manual continua valendo.
  if (nivelDeRisco(toolName, params) !== "alto") return "passa";
  if (!liberada(v, tool, cron)) return "pedir";
  return destinatariosNovos(cron, toolName, params).length ? "pedir" : "passa";
}

// Destinatários desta chamada que a rotina nunca usou com "sim" nesta ação.
export function destinatariosNovos(cron, toolName, params) {
  const v = daVersao(cron);
  const conhecidos = new Set(v.destinatarios[canonica(v, toolName)] ?? []);
  return destinatariosDe(params).filter((d) => !conhecidos.has(d));
}

function mudarCron(raiz, id, mudar) {
  const lista = lerCrons(raiz);
  const c = lista.find((x) => x.id === id);
  if (!c) throw new Error(`cron ${id} não existe`);
  mudar(c, daVersao(c));
  gravarAtomico(arquivoCrons(raiz), JSON.stringify(lista, null, 2) + "\n");
  return c;
}

// Desligar mantém a rotina no arquivo; religar apaga o campo, para a entrada voltar igual ao que era.
export function ligarRotina(raiz, id, ligada) {
  if (typeof ligada !== "boolean") throw new Error("ligada: true ou false");
  return mudarCron(raiz, id, (c) => {
    // Religar vale: o lembrete de um agente apagado passa desligado para a Revy.
    if (eDeUmaVez(c) && !ligada) throw new Error("lembrete de uma vez não desliga: apague ou mude pela conversa");
    if (ligada) delete c.ligada; else c.ligada = false;
  });
}

// O clique do dono no horário vale como o sim: a versão que valia acompanha o horário novo.
export function mudarHorarioDaRotina(raiz, id, horario) {
  const novo = validarHorario(horario);
  return mudarCron(raiz, id, (c) => {
    if (eDeUmaVez(c)) throw new Error("lembrete de uma vez muda pela conversa");
    const valia = typeof c.versao === "string" && c.versao === versaoDaRotina(c);
    c.horario = novo;
    if (valia) c.versao = versaoDaRotina(c);
  });
}

// O "sim" do "quer liberar?": a tool entra na lista da versão atual.
export function liberarAcao(raiz, id, tool) {
  return mudarCron(raiz, id, (c, v) => {
    c.versao = versaoDaRotina(c);
    c.acoes = naLista(v, tool) ? v.acoes : [...v.acoes, nomeComum(tool)];
    c.arriscadas = v.contagem;
    c.liberadas = v.liberadas;
    c.destinatarios = v.destinatarios;
  });
}

// Uma execução arriscada aprovada a mais; os destinatários dela passam a ser conhecidos desta rotina.
export function contarArriscada(raiz, id, tool, params = {}) {
  return mudarCron(raiz, id, (c, v) => {
    const t = canonica(v, tool);
    c.arriscadas = { ...v.contagem, [t]: (Number(v.contagem[t]) || 0) + 1 };
    const novos = destinatariosDe(params);
    if (novos.length) c.destinatarios = { ...v.destinatarios, [t]: [...new Set([...(v.destinatarios[t] ?? []), ...novos])].sort() };
  });
}

// As arriscadas que já passaram de EXECUCOES_COM_SIM aprovadas e ainda pedem "sim": o painel mostra o botão.
export function prontasParaLiberar(cron) {
  const v = daVersao(cron);
  return Object.entries(v.contagem)
    .filter(([t, n]) => (Number(n) || 0) >= EXECUCOES_COM_SIM && v.acoes.includes(t) && !v.liberadas.includes(t))
    .map(([t]) => t);
}

// O que a ficha da rotina mostra ao dono: o pedido, quem recebe e cada ação aprovada, com o "sim".
// `frase`: a ação em palavras (o painel só mostra o nome da ferramenta com os detalhes técnicos ligados).
// `sim`: "nao" (passa direto), "pede" (arriscada, ainda pede) ou "liberada" (arriscada, um dono liberou).
export function detalheDaRotina(cron) {
  const v = daVersao(cron);
  return {
    id: cron.id,
    pedido: cron.pedido,
    enviaPara: Array.isArray(cron.enviaPara) ? cron.enviaPara : [],
    projeto: cron.projeto ?? null,
    acoes: v.acoes.map((tool) => {
      const arriscada = ehArriscada(tool) || Object.hasOwn(v.contagem, tool);
      return { tool, frase: fraseDaTool(tool), sim: !arriscada ? "nao" : liberada(v, tool, cron) ? "liberada" : "pede", aprovadas: Number(v.contagem[tool]) || 0, destinatarios: v.destinatarios[tool] ?? [] };
    }),
    // Lista aprovada para outra versão (horário ou pedido mudou): as ações são puladas até novo "sim".
    versaoMudou: typeof cron.versao === "string" && cron.versao !== versaoDaRotina(cron),
  };
}

// Depois da quinta aprovada, um dono tira o "sim" da ação arriscada desta rotina.
export function liberarArriscada(raiz, id, tool, { por, ehDono }) {
  if (!ehDono(por)) throw new Error("só um dono libera ação arriscada de rotina");
  return mudarCron(raiz, id, (c, v) => {
    const t = canonica(v, tool);
    if (!naLista(v, t)) throw new Error(`"${fraseDaTool(t)}" não está nas ações aprovadas desta rotina`);
    if ((Number(v.contagem[t]) || 0) < EXECUCOES_COM_SIM) throw new Error(`faltam execuções aprovadas: ${Number(v.contagem[t]) || 0} de ${EXECUCOES_COM_SIM}`);
    c.liberadas = [...new Set([...v.liberadas, t])];
  });
}

// ---- vínculo sessão → rotina, no banco ----

export function vinculosNoBanco(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  return {
    async marcar(sessao, cron, agora = Date.now()) {
      await q("insert into rotinas_em_execucao (sessao, cron, pessoa, criada) values ($1, $2, $3, $4) on conflict (sessao) do nothing", [sessao, cron.id, cron.pessoa, agora]);
    },
    async daSessao(sessao) {
      return (await q("select sessao, cron, pessoa, puladas, aguardando from rotinas_em_execucao where sessao = $1", [sessao])).rows[0] ?? null;
    },
    async pular(sessao, tool) {
      await q("update rotinas_em_execucao set puladas = (select jsonb_agg(distinct x) from jsonb_array_elements(puladas || to_jsonb($2::text)) x) where sessao = $1", [sessao, nomeComum(tool)]);
    },
    async aguardar(sessao, aprovacao) {
      await q("update rotinas_em_execucao set aguardando = $2 where sessao = $1", [sessao, aprovacao]);
    },
    // A execução acabou: devolve o vínculo. Com pedido de "sim" aberto ele fica, para o timer retomar depois.
    async encerrar(sessao) {
      const r = (await q("select sessao, cron, pessoa, puladas, aguardando from rotinas_em_execucao where sessao = $1", [sessao])).rows[0] ?? null;
      if (r && !r.aguardando) await q("delete from rotinas_em_execucao where sessao = $1", [sessao]);
      return r;
    },
    async esperando() {
      return (await q("select sessao, cron, pessoa, puladas, aguardando from rotinas_em_execucao where aguardando is not null order by criada")).rows;
    },
    async apagar(sessao) {
      await q("delete from rotinas_em_execucao where sessao = $1", [sessao]);
    },
  };
}

export function vinculosEmMemoria() {
  const linhas = new Map();
  return {
    linhas,
    async marcar(sessao, cron) { if (!linhas.has(sessao)) linhas.set(sessao, { sessao, cron: cron.id, pessoa: cron.pessoa, puladas: [], aguardando: null }); },
    async daSessao(sessao) { return linhas.has(sessao) ? structuredClone(linhas.get(sessao)) : null; },
    async pular(sessao, tool) { const l = linhas.get(sessao); if (l && !l.puladas.includes(nomeComum(tool))) l.puladas.push(nomeComum(tool)); },
    async aguardar(sessao, aprovacao) { const l = linhas.get(sessao); if (l) l.aguardando = aprovacao; },
    async encerrar(sessao) { const l = linhas.get(sessao); if (l && !l.aguardando) linhas.delete(sessao); return l ? structuredClone(l) : null; },
    async esperando() { return [...linhas.values()].filter((l) => l.aguardando).map((l) => structuredClone(l)); },
    async apagar(sessao) { linhas.delete(sessao); },
  };
}

// O pedido "não fiz X, quer liberar?", no mesmo registro das aprovações: o sino do painel mostra,
// e o "sim" do Telegram decide. `tipo: "liberar"` diz que a decisão mexe na rotina, não refaz tool.
export function pedidoDeLiberar(cron, tool, agora = Date.now()) {
  const nome = cron.nome || cron.pedido.slice(0, 40), acao = fraseDaTool(nomeComum(tool));
  // `tool` guarda o nome cru, que é o que o Liberar grava na rotina; título e detalhes levam a frase, que é o que a pessoa lê.
  return {
    id: randomBytes(8).toString("hex"), tipo: "liberar", agente: cron.pessoa, chave: `rotina:${cron.id}`, sessao: null, canal: null, destino: null,
    hash: null, tool: nomeComum(tool), cron: cron.id,
    titulo: `Liberar a rotina "${nome}" para ${acao}`, onde: "Rotina", detalhes: [["Rotina", nome], ["Ação que ficou de fora", acao]],
    criado: agora, expira: agora + VALIDADE_LIBERAR_MS, estado: "pendente", decidido: null,
  };
}

// As duas perguntas vão à pessoa da rotina, no idioma dela.
export const perguntaDeLiberar = (cron, puladas) => noIdiomaDe(cron.pessoa, () => tx`Na rotina "${cron.nome || cron.pedido.slice(0, 40)}" não fiz: ${puladas.map((t) => txFrase(fraseDaTool(t))).join(", ")}. Quer liberar? Responda sim ou não.`);

// "Tem N esperando, faço essas também?": ao criar a rotina por evento, o que já existia só entra na fila com o "sim" do
// dono. Mesmo registro e mesmo "sim" do Telegram do pedido de liberar; `tipo: "atrasados"` diz que a decisão não refaz
// tool nem mexe na lista da rotina: quem age é `liberarAtrasados`, no timer. Sem resposta em 24 h o pedido vence e os
// itens de antes nunca rodam.
export function pedidoDeAtrasados(cron, n, agora = Date.now()) {
  const nome = cron.nome || cron.pedido.slice(0, 40);
  return {
    id: randomBytes(8).toString("hex"), tipo: "atrasados", agente: cron.pessoa, chave: `rotina:${cron.id}`, sessao: null, canal: null, destino: null,
    hash: null, cron: cron.id, n, base: agora,
    titulo: `Rodar a rotina "${nome}" nos ${n} itens que já esperavam`, onde: "Rotina", detalhes: [["Rotina", nome], ["Itens que já esperavam", String(n)]],
    criado: agora, expira: agora + VALIDADE_ATRASADOS_MS, estado: "pendente", decidido: null,
  };
}

export const perguntaDeAtrasados = (cron, n) => noIdiomaDe(cron.pessoa, () => tx`A rotina "${cron.nome || cron.pedido.slice(0, 40)}" começou. Já tem ${n} esperando de antes dela. Faço essas também? Responda sim ou não.`);

// O "sim" foi dado: os itens de antes vão para a fila, uma vez. Só pedido aceito e ainda dentro dos 24 h conta; recusado,
// pendente ou vencido não toca em nada. Quem ganha a troca aceito -> usado é quem libera (dois processos não liberam duas vezes).
export async function liberarAtrasados({ registro, fila, agora = Date.now() }) {
  let liberados = 0;
  for (const r of await registro.listar(0)) {
    if (r.tipo !== "atrasados" || r.estado !== "aceito" || typeof r.cron !== "string" || !Number.isFinite(r.base)) continue;
    if (agora > r.expira) {
      await registro.trocar({ ...r, estado: "expirado", decidido: r.decidido ?? agora }, "aceito");
      continue;
    }
    if (await registro.trocar({ ...r, estado: "usado", usado: agora }, "aceito")) liberados += await fila.liberarAntes(r.cron, { chegou: r.base });
  }
  return liberados;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [comando, id, tool] = process.argv.slice(2);
  const i = process.argv.indexOf("--por");
  const raiz = raizDoWorkspace();
  try {
    if (comando !== "liberar" || !id || !tool) throw new Error("uso: node ops/aprovacao/rotinas.mjs liberar <cron> <tool> --por <dono>");
    const { lerPessoas } = await import("../pessoas/pessoa.mjs");
    const pessoas = lerPessoas(raiz);
    const c = liberarArriscada(raiz, id, tool, { por: process.argv[i + 1], ehDono: (p) => pessoas[p]?.dono === true });
    console.log(`liberada: ${nomeComum(tool)} em ${c.id}`);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
