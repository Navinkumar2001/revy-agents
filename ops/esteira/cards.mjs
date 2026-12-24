// Cards da esteira do Desenvolvedor e o diário de eventos (tabelas esteira_cards e esteira_eventos).
// Toda função recebe o `banco` (ops/comum/banco.mjs) primeiro.

const CAMPOS = {
  agente: "agente", pessoa: "pessoa", repo: "repo", projeto: "projeto", conta: "conta", modelo: "modelo", esforco: "esforco", titulo: "titulo", pedido: "pedido",
  tipo: "tipo", tamanho: "tamanho", tela: "tela", nivel: "nivel", nivelMinimo: "nivel_minimo", estado: "estado", motivo: "motivo", etapa: "etapa",
  volta: "volta", semProgresso: "sem_progresso", subcard: "subcard", falhas: "falhas",
  sessao: "sessao", despacho: "despacho", pid: "pid", retomarEm: "retomar_em", retomar: "retomar",
  branch: "branch", pr: "pr", fim: "fim", limpoEm: "limpo_em", ordem: "ordem", exigePlano: "exige_plano",
};
const JSON_COLS = new Set(["falhas"]);

const card = (r) => r && ({
  numero: Number(r.numero), agente: r.agente, pessoa: r.pessoa, repo: r.repo, projeto: r.projeto, conta: r.conta, modelo: r.modelo, esforco: r.esforco,
  titulo: r.titulo, pedido: r.pedido, tipo: r.tipo, tamanho: r.tamanho, tela: r.tela, nivel: r.nivel, nivelMinimo: r.nivel_minimo, estado: r.estado,
  motivo: r.motivo, etapa: r.etapa, volta: r.volta, semProgresso: r.sem_progresso, subcard: r.subcard,
  falhas: r.falhas, conversa: r.conversa, origem: r.origem, ordem: r.ordem, exigePlano: r.exige_plano, sessao: r.sessao, despacho: r.despacho, pid: r.pid,
  retomarEm: r.retomar_em, retomar: r.retomar, branch: r.branch, pr: r.pr,
  criado: r.criado, atualizado: r.atualizado, fim: r.fim, limpoEm: r.limpo_em,
});

const um = async (banco, sql, valores) => card((await banco.consultar(sql, valores)).rows[0] ?? null);

// `origem`: a conversa do chat em que o card nasceu; sem ela, o card é a conversa dele, como sempre. `nivel`: o modo pedido.
// `exigePlano`: true no card que o chat criou, até o dono aprovar o plano. `marca`: quem o pediu, no evento `origem`. Vai no mesmo comando:
// sem ela o teto das rotinas e o turno refeito não contam o card, então ou ficam os dois, ou nenhum.
export const criarCard = (banco, { agente, pessoa, repo = null, projeto = null, conta = null, modelo = null, esforco = null, titulo, pedido, conversa, despacho = null, origem = null, nivel = null, exigePlano = null, marca = null }) =>
  um(banco, `${marca ? "with novo as (" : ""}insert into esteira_cards (agente, pessoa, repo, projeto, conta, modelo, esforco, titulo, pedido, conversa, despacho, origem, nivel, exige_plano)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning *${marca ? `),
             marcado as (insert into esteira_eventos (card, tipo, dados) select numero, 'origem', $15 from novo) select * from novo` : ""}`,
    [agente, pessoa, repo, projeto, conta, modelo, esforco, titulo, pedido, conversa, despacho, origem, nivel, exigePlano, ...(marca ? [JSON.stringify(marca)] : [])]);

/** Nasceu de um pedido ao chat das tarefas, na tela, no Telegram (sem `origem`) ou por uma rotina. O da tela tem os dois nulos. */
export const nasceuNoChat = (c) => c?.exigePlano != null || Boolean(c?.origem);

// Os cards que nasceram numa conversa do chat, na ordem em que foram criados.
export const cardsDaOrigem = async (banco, origem, { pessoa } = {}) =>
  (await banco.consultar("select * from esteira_cards where origem = $1 and ($2::text is null or pessoa = $2) order by numero", [origem, pessoa ?? null])).rows.map(card);

// O card desta pessoa que entrou por último na main de cada repo: Map do repo em minúsculas para o número.
export async function ultimosNaMain(banco, repos, { pessoa }) {
  const lista = [...new Set(repos.filter(Boolean).map((r) => r.toLowerCase()))];
  if (!lista.length) return new Map();
  const { rows } = await banco.consultar(
    `select distinct on (lower(c.repo)) lower(c.repo) as repo, c.numero from esteira_cards c join esteira_eventos e on e.card = c.numero
     where lower(c.repo) = any($1::text[]) and c.pessoa = $2 and e.tipo in ('entrou', 'main') order by lower(c.repo), e.id desc`, [lista, pessoa]);
  return new Map(rows.map((r) => [r.repo, Number(r.numero)]));
}

// Repos dos cards do agente, sem repetir, do card mais novo para o mais velho.
export async function reposUsados(banco, { agente, limite = 8 }) {
  const { rows } = await banco.consultar(
    `select repo from esteira_cards where agente = $1 and repo is not null
     group by repo order by max(numero) desc limit $2`, [agente, limite]);
  return rows.map((r) => r.repo);
}

export const lerCard = (banco, numero) => um(banco, "select * from esteira_cards where numero = $1", [numero]);

export const cardDaConversa = (banco, conversa) => um(banco, "select * from esteira_cards where conversa = $1", [conversa]);

// O lugar do card na fila: o que alguém escolheu, ou o número dele.
export const lugarNaFila = (c) => c.ordem ?? c.numero;
const NA_ORDEM = "coalesce(ordem, numero), numero";
// `fila`: na ordem em que a fila anda, e não na do número.
// `marca`: cada card leva `marca`, quantos eventos ele tem e o último. Mudou a marca, mudou o diário (até numa resposta desfeita).
export async function listarCards(banco, { agente, estados, marca = false, fila = false } = {}) {
  const onde = [];
  const valores = [];
  if (agente) { valores.push(agente); onde.push(`agente = $${valores.length}`); }
  if (estados?.length) { valores.push(estados); onde.push(`estado = any($${valores.length})`); }
  const filtro = onde.length ? `where ${onde.join(" and ")}` : "";
  if (!marca) return (await banco.consultar(`select * from esteira_cards ${filtro} order by ${fila ? NA_ORDEM : "numero"}`, valores)).rows.map(card);
  const { rows } = await banco.consultar(
    `select c.*, m.marca from (select * from esteira_cards ${filtro}) c
     left join (select card, count(*) || ':' || max(id) as marca from esteira_eventos group by card) m on m.card = c.numero order by c.numero`, valores);
  return rows.map((r) => ({ ...card(r), marca: r.marca ?? null }));
}

// Com `despacho`, só grava se a rodada ainda é a dona do card (decisão 29); senão devolve null e nada muda.
// Com `de` (lista de estados), só grava se o card ainda está num deles: a guarda de quem pega o card sem despacho.
// Com `nivelDe` (um card lido), só grava se o nível e o mínimo ainda são os dele: a troca do dono, o fecho do Grill e a trava de
// arquivo sensível escrevem o nível ao mesmo tempo, e quem leu antes lê de novo.
export async function mudar(banco, numero, campos, opcoes = {}) {
  return (await mudarComAntes(banco, numero, campos, opcoes))?.depois ?? null;
}

// O mesmo mudar, mas devolve também o estado de antes ({ antes, depois }, ou null se nada gravou). O estado antigo vem na
// mesma instrução (CTE que trava a linha), nunca de uma leitura anterior: quem avisa da entrada em pr-pronta/travou não
// pode enxergar um estado que outra rodada já trocou.
// `fatos`: o card que nasceu numa conversa do chat e entrou num estado que espera o dono (plano, PR pronta, travou) ganha, na mesma
// instrução, o evento `fato` que vira o aviso lá (tarefas.mjs). Junto do estado, ele nunca falta nem sai duas vezes, mesmo caindo no meio.
export const VIRA_FATO = Object.freeze(["spec-para-aprovar", "pr-pronta", "travou"]);
export async function mudarComAntes(banco, numero, campos, { despacho, de, nivelDe, fatos = false } = {}) {
  const sets = [];
  const valores = [numero];
  for (const [k, v] of Object.entries(campos ?? {})) {
    const coluna = CAMPOS[k];
    if (!coluna) throw new Error(`campo do card desconhecido: ${k}`);
    valores.push(JSON_COLS.has(k) ? JSON.stringify(v) : v);
    sets.push(`${coluna} = $${valores.length}`);
  }
  sets.push("atualizado = now()");
  if ((campos?.estado === "feito" || campos?.estado === "cancelado") && campos.fim === undefined) sets.push("fim = now()");
  let onde = "esteira_cards.numero = $1";
  if (despacho !== undefined) { valores.push(despacho); onde += ` and esteira_cards.despacho = $${valores.length}`; }
  if (de !== undefined) { valores.push(de); onde += ` and esteira_cards.estado = any($${valores.length})`; }
  if (nivelDe) {
    valores.push(nivelDe.nivel, nivelDe.nivelMinimo);
    onde += ` and esteira_cards.nivel is not distinct from $${valores.length - 1} and esteira_cards.nivel_minimo is not distinct from $${valores.length}`;
  }
  const troca = `update esteira_cards set ${sets.join(", ")} from velho where ${onde} returning esteira_cards.*, velho.estado as estado_antes`;
  const velho = "with velho as (select estado from esteira_cards where numero = $1 for update)";
  const comFato = fatos && VIRA_FATO.includes(campos?.estado);
  const { rows } = await banco.consultar(!comFato ? `${velho} ${troca}` : `${velho}, novo as (${troca}),
     fato as (insert into esteira_eventos (card, tipo, dados) select numero, 'fato', jsonb_build_object('estado', estado, 'motivo', motivo, 'pr', pr)
              from novo where origem is not null and estado <> estado_antes)
     select * from novo`, valores);
  if (!rows[0]) return null;
  return { antes: rows[0].estado_antes, depois: card(rows[0]) };
}

// false só quando o índice único de `resposta` recusa a segunda resposta à mesma pergunta.
export async function evento(banco, numero, tipo, dados = {}) {
  const r = await banco.consultar(
    "insert into esteira_eventos (card, tipo, dados) values ($1, $2, $3) on conflict do nothing returning id",
    [numero, tipo, JSON.stringify(dados)]);
  return r.rows.length === 1;
}

// A resposta gravada que não chegou a ninguém (a etapa não reabriu por falta de vaga) sai, para poder ser mandada de novo.
export async function desfazerResposta(banco, numero, id) {
  await banco.consultar("delete from esteira_eventos where card = $1 and tipo = 'resposta' and dados->>'id' = $2", [numero, id]);
}

const doEvento = (r) => ({ id: Number(r.id), card: Number(r.card), quando: r.quando, tipo: r.tipo, dados: r.dados });
export async function eventos(banco, numero, { desde = 0 } = {}) {
  const { rows } = await banco.consultar("select * from esteira_eventos where card = $1 and id > $2 order by id", [numero, desde]);
  return rows.map(doEvento);
}

// O que pesa num evento e nenhuma lista usa: a saída dos testes, os textos do QA e do Review, a foto do worktree.
const PESADOS = ["saida", "itens", "achados", "criterios", "foto", "comando", "perguntas", "respostas", "texto"];
// Os eventos de vários cards numa consulta só, sem os campos pesados: Map do número do card para a lista dele (sempre há uma).
// `tipos` vale para `numeros`; dos cards de `soNivel` vêm só os eventos `nivel`. `manter`: campos pesados que quem chama usa.
export async function eventosDosCards(banco, numeros, tipos, { soNivel = [], manter = [] } = {}) {
  const mapa = new Map([...numeros, ...soNivel].map((n) => [n, []]));
  if (!mapa.size) return mapa;
  const { rows } = await banco.consultar(
    `select id, card, quando, tipo, dados - $3::text[] as dados from esteira_eventos
     where (card = any($1::bigint[]) and tipo = any($2::text[])) or (card = any($4::bigint[]) and tipo = 'nivel') order by id`, [numeros, tipos, PESADOS.filter((c) => !manter.includes(c)), soNivel]);
  for (const r of rows) mapa.get(Number(r.card))?.push(doEvento(r));
  return mapa;
}

// Os últimos cards que chegaram à PR (ou entregaram sem ela), do mais velho ao mais novo: a história de onde sai o tempo (tempo.mjs).
export async function cardsTerminados(banco, limite = 200) {
  const { rows } = await banco.consultar(
    `select * from (select * from esteira_cards c where exists (select 1 from esteira_eventos e where e.card = c.numero and e.tipo in ('pr', 'feito'))
     order by numero desc limit $1) t order by numero`, [limite]);
  return rows.map(card);
}

// Cards parados com mensagem do dono sem resposta: evento `mensagem` com id que nenhum `respondida` cita.
export async function comMensagemPendente(banco, estados) {
  const { rows } = await banco.consultar(
    `select * from esteira_cards c where estado = any($1) and limpo_em is null and exists (
       select 1 from esteira_eventos m where m.card = c.numero and m.tipo = 'mensagem' and m.dados->>'id' is not null and not exists (
         select 1 from esteira_eventos r where r.card = c.numero and r.tipo = 'respondida' and r.dados->'ids' ? (m.dados->>'id')))
     order by numero`, [estados]);
  return rows.map(card);
}

// Cards que entraram na main nos últimos 7 dias, com o commit guardado e sem `no-ar` depois: esperam o deploy.
// Um `no-ar` com `entrou` cobre só aquele `entrou`; sem `entrou` cobre os anteriores a ele.
export async function esperandoDeploy(banco, agora, dias = 7) {
  const desde = new Date((agora instanceof Date ? agora.getTime() : Number(agora)) - dias * 86_400_000);
  const { rows } = await banco.consultar(
    `select e.id, e.card, e.quando, e.dados from esteira_eventos e
     where e.tipo = 'entrou' and e.dados->>'commit' is not null and e.quando > $1
       and not exists (select 1 from esteira_eventos n where n.card = e.card and n.tipo = 'no-ar' and n.id > e.id
                       and (n.dados->>'entrou' is null or n.dados->>'entrou' = e.id::text))
     order by e.id`, [desde]);
  const saida = [];
  for (const r of rows) {
    const c = await lerCard(banco, Number(r.card));
    if (c) saida.push({ card: c, entrou: { id: Number(r.id), quando: r.quando, commit: r.dados.commit, repo: r.dados.repo ?? null, por: r.dados.por ?? null } });
  }
  return saida;
}

export const proximoNaFila = (banco, agora) =>
  um(banco, `select * from esteira_cards where estado = 'na-fila' and (retomar_em is null or retomar_em <= $1)
             order by ${NA_ORDEM} limit 1`, [agora]);

export async function vencidosParaLimpar(banco, agora, dias = 7) {
  const { rows } = await banco.consultar(
    `select * from esteira_cards where estado in ('feito', 'cancelado') and limpo_em is null
       and fim < $1::timestamptz - make_interval(days => $2) order by numero`, [agora, dias]);
  return rows.map(card);
}
