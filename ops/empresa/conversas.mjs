// Histórico das conversas no banco (spec do banco, seção 2): cada pessoa vê só as dela.
// O painel manda as mensagens que ele tem a cada mudança, e elas se juntam às do banco (juntar-mensagens.mjs): gravar da tela
// nunca apaga o que ela não conhecia. Conversa do Telegram entra pelo timer (canal 'telegram') e no painel é só leitura.
// "Apagar" só esconde.
import { erro as falha } from "../comum/util.mjs";
import { juntarDados, planejar } from "./juntar-mensagens.mjs";

export const MAX_HIST = 20, MAX_MSGS = 100;
const MAX_TEXTO = 200_000, MAX_DADOS = 64_000, MAX_TITULO = 80;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
const CONTA = /^[a-z0-9][a-z0-9-]{0,30}$/; // o mesmo nome de ops/claude-code/contas.mjs

// Linhas do banco -> o formato que o painel guardava no navegador.
function montar(conversas, mensagens) {
  const por = new Map(conversas.map((c) => [c.id, { id: c.id, titulo: c.titulo, quando: c.atualizada.toISOString(), projeto: c.projeto ?? undefined, canal: c.canal, modelo: c.modelo ?? undefined, esforco: c.esforco ?? undefined, contaClaude: c.conta_claude ?? undefined, agente: c.agente ?? undefined, ...(c.do_chat && { doChat: c.do_chat }), ...(c.titulo_proprio && { tituloProprio: true }), mensagens: [] }]));
  for (const m of mensagens) { const { daTela: _, ...dados } = m.dados; por.get(m.conversa)?.mensagens.push({ ...dados, role: m.papel, texto: m.texto }); }
  return [...por.values()];
}

// `semTarefas` (o agente com o chat das tarefas): a conversa própria de uma tarefa nascida num chat fica fora enquanto esse chat existir, para
// não tomar o lugar dos chats; `com` é a que a página tem aberta: vem sempre, com o chat dela em `doChat` quando é de tarefa.
const SEM_TAREFAS = `select id, titulo, titulo_proprio, projeto, canal, modelo, esforco, conta_claude, agente, atualizada, do_chat from (
    select c.*, k.origem as do_chat, row_number() over (partition by k.origem is null order by c.atualizada desc) as n
      from conversas c left join esteira_cards k on k.conversa = c.id
       and exists (select 1 from conversas o where o.id = k.origem and o.pessoa = c.pessoa and o.agente is not distinct from c.agente and not o.oculta)
     where c.pessoa = $1 and not c.oculta and c.agente is not distinct from $3
  ) x where (do_chat is null and n <= $2) or id = $4 order by atualizada desc`;
export async function listar(banco, pessoa, { limite = MAX_HIST, agente = null, semTarefas = false, com = null } = {}) {
  const { rows: conversas } = semTarefas ? await banco.consultar(SEM_TAREFAS, [pessoa, limite, agente, UUID.test(com ?? "") ? com.toLowerCase() : null]) : await banco.consultar(
    "select id, titulo, titulo_proprio, projeto, canal, modelo, esforco, conta_claude, agente, atualizada from conversas where pessoa = $1 and not oculta and agente is not distinct from $3 order by atualizada desc limit $2",
    [pessoa, limite, agente === "revy" ? null : agente],
  );
  if (!conversas.length) return [];
  const { rows: mensagens } = await banco.consultar(
    // O banco guarda tudo (o Telegram só cresce); o painel recebe as últimas MAX_MSGS de cada conversa.
    `select conversa, papel, texto, dados from (
       select *, row_number() over (partition by conversa order by ordem desc) as n from mensagens where conversa = any($1::uuid[])
     ) x where n <= $2 order by conversa, ordem`,
    [conversas.map((c) => c.id), MAX_MSGS],
  );
  return montar(conversas, mensagens);
}

// As conversas da pessoa num projeto, de qualquer agente, sem as mensagens. Só as que a lista de cada agente ainda
// mostra (as MAX_HIST mais novas dele): é por ela que o ?abrir= acha a conversa.
export async function doProjeto(banco, pessoa, projeto) {
  const { rows } = await banco.consultar(
    `select id, titulo, agente, atualizada from (
       select *, row_number() over (partition by agente order by atualizada desc) as n from conversas where pessoa = $1 and not oculta
     ) x where projeto = $2 and n <= $3 order by atualizada desc`,
    [pessoa, projeto, MAX_HIST],
  );
  return rows.map((c) => ({ id: c.id, titulo: c.titulo, agente: c.agente, quando: new Date(c.atualizada).toISOString() }));
}

// Prévia de uma linha da última mensagem: markdown simples sai, espaços colapsam, o texto é cortado aqui.
export const MAX_PREVIA = 140;
export function previa(texto) {
  const t = String(texto ?? "")
    .replace(/```[^\n]*\n?/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "").replace(/(\*\*|__|~~|`)/g, "")
    .replace(/\s+/g, " ").trim();
  return t.length > MAX_PREVIA ? t.slice(0, MAX_PREVIA - 1).trimEnd() + "…" : t;
}

// A última mensagem de cada agente da pessoa (da conversa não oculta mais recente que tenha mensagem), numa consulta só.
// A Revy é o agente null do banco. Devolve { [agente]: { quando, texto, minha } }; nada mais da conversa sai.
// "Sua semana" no Meu perfil: por agente (null é a Revy), quantas conversas da pessoa tiveram movimento desde `desde` e o
// título da mais nova.
export async function semana(banco, pessoa, desde) {
  const { rows } = await banco.consultar(
    `select agente, count(*)::int as conversas, (array_agg(titulo order by atualizada desc))[1] as ultima, max(atualizada) as quando
     from conversas where pessoa = $1 and not oculta and atualizada >= $2 group by agente order by max(atualizada) desc`,
    [pessoa, new Date(desde)],
  );
  return rows.map((r) => ({ agente: r.agente ?? "revy", conversas: r.conversas, ultima: r.ultima ?? "" }));
}

// A rotina que não tinha o que avisar termina em NADA A ENVIAR (crons.mjs, eNada): é recado interno, vale a conversa anterior.
export async function ultimasPorAgente(banco, pessoa) {
  const { rows } = await banco.consultar(
    `select distinct on (coalesce(c.agente, 'revy')) coalesce(c.agente, 'revy') as agente, c.atualizada, m.papel, left(m.texto, 1000) as texto
     from conversas c join lateral (select papel, texto from mensagens where conversa = c.id order by ordem desc limit 1) m on true
     where c.pessoa = $1 and not c.oculta and m.texto !~* '^[[:space:]*"''\\x60]*nada a enviar[[:space:]*"''.\\x60]*$'
     order by coalesce(c.agente, 'revy'), c.atualizada desc`,
    [pessoa],
  );
  return Object.fromEntries(rows.map((r) => [r.agente, { quando: r.atualizada.toISOString(), texto: previa(r.texto), minha: r.papel === "user" }]));
}

// Todo agente que já teve conversa, de qualquer pessoa, as ocultas também: o id deles não pode ir para um agente novo.
export async function agentes(banco) {
  const { rows } = await banco.consultar("select distinct agente from conversas where agente is not null");
  return rows.map((r) => r.agente);
}

// Confere o que veio do navegador: o banco só guarda o que o painel sabe desenhar.
export function validar(entrada) {
  if (!entrada || typeof entrada !== "object") throw falha(400, "Conversa inválida.");
  const { id, titulo = "", projeto = null, modelo = null, esforco = null, contaClaude = null, agente = null, mensagens, tirar = [] } = entrada;
  if (typeof id !== "string" || !UUID.test(id)) throw falha(400, "Conversa inválida.");
  if (typeof titulo !== "string") throw falha(400, "Título inválido.");
  if (projeto !== null && projeto !== undefined && (typeof projeto !== "string" || !SLUG.test(projeto))) throw falha(400, "Projeto inválido.");
  // Modelo e esforço só como rótulo da conversa; quem confere a escolha de verdade é o envio.
  for (const v of [modelo, esforco]) if (v !== null && (typeof v !== "string" || !/^[a-z0-9.:/-]{1,80}$/i.test(v))) throw falha(400, "Modelo inválido.");
  if (contaClaude !== null && (typeof contaClaude !== "string" || !CONTA.test(contaClaude))) throw falha(400, "Conta do Claude inválida.");
  if (agente !== null && (typeof agente !== "string" || !SLUG.test(agente))) throw falha(400, "Agente inválido.");
  if (!Array.isArray(mensagens) || mensagens.length > MAX_MSGS) throw falha(400, "Mensagens inválidas.");
  if (!Array.isArray(tirar) || tirar.length > MAX_MSGS || tirar.some((t) => typeof t !== "string" || t.length > MAX_TEXTO)) throw falha(400, "Mensagens inválidas.");
  const linhas = mensagens.map((m, ordem) => {
    if (!m || typeof m !== "object" || !["user", "assistant"].includes(m.role) || typeof m.texto !== "string" || m.texto.length > MAX_TEXTO) throw falha(400, "Mensagens inválidas.");
    const { role, texto, daTela: _, ...dados } = m;
    if (JSON.stringify(dados).length > MAX_DADOS) throw falha(400, "Mensagem grande demais.");
    return { ordem, papel: role, texto, dados };
  });
  return { id: id.toLowerCase(), titulo: titulo.replace(/\s+/g, " ").trim().slice(0, MAX_TITULO), projeto: projeto || null, modelo, esforco, contaClaude, agente: agente === "revy" ? null : agente, linhas, tirar };
}

// `daTela` (hora): a mensagem veio da tela antes de o servidor registrar a mesma troca, como no Parar, em que ela não espera a
// resposta. Por JANELA_DA_TELA o `registrar` completa essa linha em vez de repetir. Não sai de `listar`.
const JANELA_DA_TELA = 2 * 60_000;
const canonico = (v) => (Array.isArray(v) ? v.map(canonico) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico(v[k])])) : v);
const iguais = (a, b) => JSON.stringify(canonico(a)) === JSON.stringify(canonico(b));

// Grava o plano de `planejar`, só o que mudou. A linha da conversa já está travada pelo upsert de quem chama.
async function gravarPlano(q, id, banco, chegou, { lista, saem }, { servidor = false } = {}) {
  const pares = lista.filter((x) => x.i !== undefined && x.j !== undefined);
  const { rows } = pares.length ? await q("select ordem, dados from mensagens where conversa = $1 and ordem = any($2::int[])", [id, pares.map((x) => banco[x.i].ordem)]) : { rows: [] };
  const inteiros = new Map(rows.map((r) => [r.ordem, r.dados])), mudam = [], movem = [], entram = [];
  let ultima = (banco[0]?.ordem ?? 0) - 1;
  lista.forEach((x, k) => {
    const s = chegou[x.j], respondida = lista[k + 1]?.papel === "assistant";
    if (x.i === undefined) { ultima += 1; entram.push({ ...s, ordem: ultima, dados: servidor ? s.dados : { ...s.dados, daTela: Date.now() } }); return; }
    const d = banco[x.i];
    if (s) {
      const antes = inteiros.get(d.ordem), dados = juntarDados(antes, s.dados), texto = x.texto ?? d.texto;
      // Parou quando a resposta já estava inteira no banco: ela fica como completa.
      if (x.texto === d.texto && s.texto !== d.texto && antes.parado !== true && !d.texto.includes("_Parado a pedido")) delete dados.parado;
      // Sem resposta: a tela marca a pergunta que falhou; com a resposta logo depois, a marca não vale mais.
      if (servidor || (respondida && s.dados.naoLida !== true)) { delete dados.naoLida; delete dados.motivo; }
      else if (s.dados.naoLida === true && !respondida) { dados.naoLida = true; if (s.dados.motivo) dados.motivo = s.dados.motivo; }
      if (servidor) delete dados.daTela;
      if (texto !== d.texto || !iguais(antes, dados)) mudam.push({ ordem: d.ordem, texto, dados });
    }
    if (d.ordem > ultima) ultima = d.ordem; else { ultima += 1; movem.push({ de: d.ordem, para: ultima }); }
  });
  if (saem.length) await q("delete from mensagens where conversa = $1 and ordem = any($2::int[])", [id, saem.map((i) => banco[i].ordem)]);
  if (mudam.length) await q("update mensagens m set texto = x.texto, dados = x.dados from jsonb_to_recordset($2::jsonb) as x(ordem int, texto text, dados jsonb) where m.conversa = $1 and m.ordem = x.ordem", [id, JSON.stringify(mudam)]);
  if (movem.length) {
    // Em dois passos, pelo negativo: a chave (conversa, ordem) não pode repetir no meio da troca.
    await q("update mensagens m set ordem = -x.para - 1 from jsonb_to_recordset($2::jsonb) as x(de int, para int) where m.conversa = $1 and m.ordem = x.de", [id, JSON.stringify(movem)]);
    await q("update mensagens set ordem = -ordem - 1 where conversa = $1 and ordem < 0", [id]);
  }
  if (entram.length) await q(
    "insert into mensagens (conversa, ordem, papel, texto, dados) select $1, x.ordem, x.papel, x.texto, x.dados from jsonb_to_recordset($2::jsonb) as x(ordem int, papel text, texto text, dados jsonb)",
    [id, JSON.stringify(entram)],
  );
}
// Os campos pesados ficam no banco: o alinhamento só precisa do texto e das marcas.
const LEVES = "ordem, papel, texto, dados - '{passos,trace,prints,pensamento,aprovacoes}'::text[] as dados";

// `inteira`: troca tudo pelo que veio. Só para quem é dono da conversa inteira (a demonstração), nunca para a tela.
export async function salvar(banco, pessoa, entrada, { inteira = false } = {}) {
  const c = validar(entrada);
  return banco.transacao(async (q) => {
    // Conversa de outra pessoa ou do Telegram não muda: o update não casa e nada volta.
    const { rows } = await q(
      `insert into conversas (id, pessoa, titulo, projeto, modelo, esforco, conta_claude, agente) values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (id) do update set titulo = case when conversas.titulo_proprio then conversas.titulo else excluded.titulo end, projeto = excluded.projeto, modelo = excluded.modelo, esforco = excluded.esforco, conta_claude = coalesce(excluded.conta_claude, conversas.conta_claude), atualizada = now(), oculta = false
       where conversas.pessoa = excluded.pessoa and conversas.canal = 'painel'
       returning atualizada`,
      [c.id, pessoa, c.titulo, c.projeto, c.modelo, c.esforco, c.contaClaude, c.agente],
    );
    if (!rows.length) throw falha(404, "Conversa não encontrada.");
    if (inteira) await q("delete from mensagens where conversa = $1", [c.id]);
    const { rows: gravadas } = await q(`select ${LEVES} from mensagens where conversa = $1 order by ordem`, [c.id]);
    await gravarPlano(q, c.id, gravadas, c.linhas, planejar(gravadas, c.linhas, { tirar: c.tirar }));
    return { id: c.id, quando: rows[0].atualizada.toISOString() };
  });
}

// O mesmo título que o painel dá: o começo da primeira pergunta.
const tituloDe = (texto) => { const t = texto.replace(/\s+/g, " ").trim(); return t ? t.slice(0, 40) + (t.length > 40 ? "…" : "") : "Conversa"; };

// O servidor grava a troca assim que o agente responde, sem esperar o navegador: celular com a tela
// apagada ou aba fechada perdia a conversa. Acrescenta no fim; o próximo salvar do painel completa as linhas
// com passos e prints. O que a tela gravou antes (o Parar) ou ficou sem resposta (`naoLida`) no fim da conversa é
// completado, não repetido. Conversa de outra pessoa ou do Telegram não muda e volta null.
// `opcoes.titulo` vale só ao criar: a conversa aberta por uma rotina já nasce com o nome dela (o `titulo` da entrada é
// ignorado aqui, como sempre foi).
export async function registrar(banco, pessoa, entrada, { titulo = null } = {}) {
  const c = validar(entrada);
  return banco.transacao(async (q) => {
    const { rows } = await q(
      `insert into conversas (id, pessoa, titulo, projeto, modelo, esforco, conta_claude, agente) values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (id) do update set atualizada = now(), oculta = false, modelo = coalesce(excluded.modelo, conversas.modelo), esforco = coalesce(excluded.esforco, conversas.esforco), conta_claude = coalesce(excluded.conta_claude, conversas.conta_claude)
       where conversas.pessoa = excluded.pessoa and conversas.canal = 'painel'
       returning id`,
      [c.id, pessoa, (typeof titulo === "string" && titulo.replace(/\s+/g, " ").trim().slice(0, MAX_TITULO)) || tituloDe(c.linhas.find((l) => l.papel === "user")?.texto ?? ""), c.projeto, c.modelo, c.esforco, c.contaClaude, c.agente],
    );
    if (!rows.length) return null;
    const { rows: ultimas } = await q(`select * from (select ${LEVES} from mensagens where conversa = $1 order by ordem desc limit ${MAX_MSGS}) x order by ordem`, [c.id]);
    const solta = (m) => (m.papel === "user" && m.dados.naoLida === true) || Date.now() - m.dados.daTela < JANELA_DA_TELA;
    const fim = ultimas.slice(ultimas.findLastIndex((m) => !solta(m)) + 1);
    if (fim.length) {
      const plano = planejar(fim, c.linhas, { servidor: true });
      // Sobrou resposta da tela que não é a desta troca: é outra troca com a mesma pergunta, e esta entra inteira no fim.
      if (plano.pares && !plano.sozinhas.some((m) => m.papel === "assistant")) { await gravarPlano(q, c.id, fim, c.linhas, plano, { servidor: true }); return { id: c.id }; }
    }
    if (c.linhas.length) await q(
      `insert into mensagens (conversa, ordem, papel, texto, dados)
       select $1, coalesce((select max(ordem) from mensagens where conversa = $1), -1) + 1 + x.ordem, x.papel, x.texto, x.dados
       from jsonb_to_recordset($2::jsonb) as x(ordem int, papel text, texto text, dados jsonb)`,
      [c.id, JSON.stringify(c.linhas)],
    );
    return { id: c.id };
  });
}

// Uma conversa da pessoa (null se não for dela), com o agente dono: o agente nunca muda depois de criada.
export async function daPessoa(banco, id, pessoa) {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const { rows } = await banco.consultar("select id, titulo, projeto, canal, modelo, esforco, conta_claude, agente, criada from conversas where id = $1 and pessoa = $2", [id.toLowerCase(), pessoa]);
  return rows[0] ? { ...rows[0], agente: rows[0].agente ?? null } : null;
}

// Renomear: o título que o dono escreveu, de uma conversa dele. Fica marcado como próprio: o salvar do painel (que manda o
// começo da primeira pergunta) não o troca mais. 404 se a conversa não é dela.
// `de`: só renomeia se o título ainda é esse (a esteira troca o nome do card sem passar por cima do que o dono escreveu).
export async function renomear(banco, pessoa, id, titulo, { de = null } = {}) {
  if (typeof id !== "string" || !UUID.test(id)) throw falha(400, "Conversa inválida.");
  if (typeof titulo !== "string") throw falha(400, "Título inválido.");
  const limpo = titulo.replace(/\s+/g, " ").trim();
  if (!limpo || limpo.length > MAX_TITULO || /[\u0000-\u001f\u007f]/.test(limpo)) throw falha(400, `Escreva um título de 1 a ${MAX_TITULO} caracteres.`);
  const { rows } = await banco.consultar("update conversas set titulo = $3, titulo_proprio = true where id = $1 and pessoa = $2 and ($4::text is null or titulo = $4) returning titulo", [id.toLowerCase(), pessoa, limpo, typeof de === "string" ? de : null]);
  if (!rows.length) throw falha(404, "Conversa não encontrada.");
  return { id: id.toLowerCase(), titulo: rows[0].titulo };
}

export async function ocultar(banco, pessoa, ids) {
  if (!Array.isArray(ids) || ids.length > 200 || ids.some((i) => typeof i !== "string" || !UUID.test(i))) throw falha(400, "Conversas inválidas.");
  const { rowCount } = await banco.consultar("update conversas set oculta = true where pessoa = $1 and id = any($2::uuid[])", [pessoa, ids.map((i) => i.toLowerCase())]);
  return { ocultas: rowCount };
}

// Dona da conversa, para os passos ao vivo e as aprovações: null quando ela ainda não existe.
export async function donaDe(banco, id) {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const { rows } = await banco.consultar("select pessoa from conversas where id = $1", [id.toLowerCase()]);
  return rows[0]?.pessoa ?? null;
}

// Janela de uma conversa de mensageiro, Telegram ou WhatsApp (ms): quando abriu, quando abriu a próxima da mesma pessoa e do mesmo canal, e o canal (daConversaDoZap filtra os pedidos por ele). null se não for dela ou do zap.
export async function janelaDoZap(banco, pessoa, id) {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const { rows } = await banco.consultar(
    `select (extract(epoch from criada) * 1000)::bigint as criada,
            (select (extract(epoch from min(o.criada)) * 1000)::bigint from conversas o where o.pessoa = c.pessoa and o.canal = c.canal and o.criada > c.criada) as proxima,
            c.canal as canal
     from conversas c where c.id = $1 and c.pessoa = $2 and c.canal in ('telegram', 'whatsapp')`,
    [id.toLowerCase(), pessoa],
  );
  return rows[0] ? { criada: Number(rows[0].criada), proxima: rows[0].proxima === null ? null : Number(rows[0].proxima), canal: rows[0].canal } : null;
}

// As últimas mensagens de uma conversa, só se ela é da pessoa: papel e texto, da mais antiga para a mais nova. Anexos, passos,
// prints e o resto de `dados` não saem. É o que o motor manda ao modelo quando a sessão dele sumiu (historico-da-conversa.mjs).
export async function historico(banco, pessoa, id, { limite = 40 } = {}) {
  if (typeof id !== "string" || !UUID.test(id) || typeof pessoa !== "string" || !pessoa) return [];
  const { rows } = await banco.consultar(
    `select m.papel, m.texto from mensagens m join conversas c on c.id = m.conversa
     where c.id = $1 and c.pessoa = $2 order by m.ordem desc limit $3`,
    [id.toLowerCase(), pessoa, Math.max(1, Math.min(200, Number(limite) || 40))],
  );
  return rows.reverse().map((r) => ({ papel: r.papel, texto: r.texto }));
}

// O que o painel usa, preso a um banco aberto sob demanda (bancoPreguicoso): o banco só é tocado quando há pedido.
// Conta do Claude renomeada (ou removida, `para` null): as conversas que estavam nela seguem o nome novo.
export async function trocarContaClaude(banco, de, para) {
  const { rowCount } = await banco.consultar("update conversas set conta_claude = $2 where conta_claude = $1", [de, para]);
  return rowCount ?? 0;
}

export function criarConversas(abrirBanco) {
  return {
    listar: async (pessoa, opcoes) => listar(await abrirBanco(), pessoa, opcoes),
    doProjeto: async (pessoa, projeto) => doProjeto(await abrirBanco(), pessoa, projeto),
    salvar: async (pessoa, entrada) => salvar(await abrirBanco(), pessoa, entrada),
    registrar: async (pessoa, entrada, opcoes) => registrar(await abrirBanco(), pessoa, entrada, opcoes),
    ultimasPorAgente: async (pessoa) => ultimasPorAgente(await abrirBanco(), pessoa),
    agentes: async () => agentes(await abrirBanco()),
    semana: async (pessoa, desde) => semana(await abrirBanco(), pessoa, desde),
    ocultar: async (pessoa, ids) => ocultar(await abrirBanco(), pessoa, ids),
    renomear: async (pessoa, id, titulo, opcoes) => renomear(await abrirBanco(), pessoa, id, titulo, opcoes),
    daPessoa: async (id, pessoa) => daPessoa(await abrirBanco(), id, pessoa),
    historico: async (pessoa, id, opcoes) => historico(await abrirBanco(), pessoa, id, opcoes),
    donaDe: async (id) => donaDe(await abrirBanco(), id),
    janelaDoZap: async (pessoa, id) => janelaDoZap(await abrirBanco(), pessoa, id),
    trocarContaClaude: async (de, para) => trocarContaClaude(await abrirBanco(), de, para),
  };
}
