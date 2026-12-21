// As conversas do WhatsApp pessoal no banco. Só se chega aos dados por `guardaDe(banco, pessoa)`: a pessoa entra uma vez,
// fixada por quem abre (o serviço ou o MCP, nunca o modelo), e toda consulta filtra por ela e pelo número ligado agora.
import { GUARDA_MS, pessoaValida } from "./comum.mjs";
import { ehGrupo, ehLid, numeroDe, numeroLegivel } from "./mensagens.mjs";

const LOTE = 500;
// Busca sem acento e sem caixa, igual dos dois lados.
const COM = "áàâãäéèêëíìîïóòôõöúùûüçñ", SEM = "aaaaaeeeeiiiiooooouuuucn";
const raso = (sql) => `translate(lower(${sql}), '${COM}', '${SEM}')`;
const molde = (t) => `%${String(t).replace(/[\\%_]/g, "\\$&")}%`;

// `nome` é o da agenda (ou o assunto do grupo); o apelido é o que a outra pessoa escreveu no perfil dela e vem com ~.
export function nomeDe({ id, nome, apelido }) {
  if (nome) return nome;
  if (apelido) return `~${apelido}`;
  const n = numeroDe(id);
  return n ? numeroLegivel(n) : ehGrupo(id) ? "Grupo sem nome" : "Contato sem número";
}

export function guardaDe(banco, pessoa, { agora = Date.now } = {}) {
  if (!pessoaValida(pessoa)) throw new Error("pessoa inválida");
  const q = (sql, v) => banco.consultar(sql, v);
  const corte = () => new Date(agora() - GUARDA_MS);
  const conta = async () => (await q("select conta from whatsapp_pessoal_contas where pessoa = $1", [pessoa])).rows[0]?.conta ?? null;

  // --- escrita: só o serviço chama, com o número da sessão aberta ---
  const lids = new Map();

  // Conversa guardada pelo lid (id sem número) passa para o número quando ele aparece.
  async function juntar(num, id, lid) {
    if (!lid || ehLid(id) || ehGrupo(id) || lids.get(`${num} ${lid}`) === id) return;
    await banco.transacao(async (t) => {
      await t(`insert into whatsapp_pessoal_contatos as c (pessoa, conta, id, lid, nome, apelido)
        select $1, $2, $3, $4, v.nome, v.apelido from (select 1) u left join whatsapp_pessoal_contatos v on v.pessoa = $1 and v.conta = $2 and v.id = $4
        on conflict (pessoa, conta, id) do update set lid = excluded.lid, nome = coalesce(c.nome, excluded.nome), apelido = coalesce(c.apelido, excluded.apelido)`, [pessoa, num, id, lid]);
      // O mesmo lid em dois números (a pessoa trocou de número): vale o último.
      await t("update whatsapp_pessoal_contatos set lid = null where pessoa = $1 and conta = $2 and lid = $4 and id <> $3", [pessoa, num, id, lid]);
      await t(`insert into whatsapp_pessoal_conversas as c (pessoa, conta, id, nome, temporaria)
        select pessoa, conta, $3, nome, temporaria from whatsapp_pessoal_conversas where pessoa = $1 and conta = $2 and id = $4
        on conflict (pessoa, conta, id) do update set temporaria = greatest(c.temporaria, excluded.temporaria)`, [pessoa, num, id, lid]);
      await t(`insert into whatsapp_pessoal_mensagens (pessoa, conta, conversa, id, de_mim, autor, apelido, quando, tipo, texto, midia)
        select pessoa, conta, $3, id, de_mim, autor, apelido, quando, tipo, texto, midia from whatsapp_pessoal_mensagens where pessoa = $1 and conta = $2 and conversa = $4
        on conflict do nothing`, [pessoa, num, id, lid]);
      await t("update whatsapp_pessoal_mensagens set autor = $3 where pessoa = $1 and conta = $2 and autor = $4", [pessoa, num, id, lid]);
      await t("delete from whatsapp_pessoal_mensagens where pessoa = $1 and conta = $2 and conversa = $3", [pessoa, num, lid]);
      await t("delete from whatsapp_pessoal_conversas where pessoa = $1 and conta = $2 and id = $3", [pessoa, num, lid]);
      await t("delete from whatsapp_pessoal_contatos where pessoa = $1 and conta = $2 and id = $3", [pessoa, num, lid]);
    });
    lids.set(`${num} ${lid}`, id);
  }

  // O id em que o par está guardado: o número quando se sabe, senão o lid.
  async function idDoPar(num, p) {
    if (!p) return null;
    if (p.lid) await juntar(num, p.id, p.lid);
    if (!ehLid(p.id)) return p.id;
    const chave = `${num} ${p.id}`;
    if (!lids.has(chave)) {
      const { rows } = await q("select id from whatsapp_pessoal_contatos where pessoa = $1 and conta = $2 and lid = $3", [pessoa, num, p.id]);
      if (!rows[0]) return p.id;
      lids.set(chave, rows[0].id);
    }
    return lids.get(chave);
  }

  async function guardarContatos(num, lista) {
    for (const c of lista) {
      if (!c.par || ehGrupo(c.par.id)) continue;
      const id = await idDoPar(num, c.par);
      if (!c.nome && !c.apelido) continue;
      await q(`insert into whatsapp_pessoal_contatos as c (pessoa, conta, id, nome, apelido) values ($1, $2, $3, $4, $5)
        on conflict (pessoa, conta, id) do update set nome = coalesce(excluded.nome, c.nome), apelido = coalesce(excluded.apelido, c.apelido)`, [pessoa, num, id, c.nome ?? null, c.apelido ?? null]);
    }
  }

  // `nome` só de grupo: o nome de uma pessoa mora no contato. `temporaria` undefined não mexe.
  async function guardarConversa(num, { par: p, nome = null, temporaria }) {
    const id = await idDoPar(num, p);
    if (!id) return;
    await q(`insert into whatsapp_pessoal_conversas as c (pessoa, conta, id, nome, temporaria) values ($1, $2, $3, $4, coalesce($5::integer, 0))
      on conflict (pessoa, conta, id) do update set nome = coalesce(excluded.nome, c.nome), temporaria = coalesce($5::integer, c.temporaria)`, [pessoa, num, id, ehGrupo(id) ? nome : null, temporaria ?? null]);
  }

  // Guarda o que está dentro dos 90 dias e fora de conversa temporária. Devolve quantas entraram.
  async function guardarMensagens(num, lista) {
    const limite = corte().getTime(), teto = agora();
    const prontas = [], conversas = new Set(), apelidos = new Map();
    for (const m of lista) {
      if (!m || m.quando < limite) continue;
      const conversa = await idDoPar(num, m.conversa), autor = m.grupo ? await idDoPar(num, m.autor) : m.deMim ? null : conversa;
      conversas.add(conversa);
      if (autor && m.apelido) apelidos.set(autor, m.apelido);
      prontas.push({ conversa, id: m.id, de_mim: m.deMim, autor, apelido: m.apelido, quando: new Date(Math.min(m.quando, teto)).toISOString(), tipo: m.tipo, texto: m.texto, midia: m.midia ?? null });
    }
    if (!prontas.length) return 0;
    const ids = [...conversas];
    await q("insert into whatsapp_pessoal_conversas (pessoa, conta, id) select $1, $2, unnest($3::text[]) on conflict do nothing", [pessoa, num, ids]);
    const somem = new Set((await q("select id from whatsapp_pessoal_conversas where pessoa = $1 and conta = $2 and id = any($3) and temporaria > 0", [pessoa, num, ids])).rows.map((r) => r.id));
    let entraram = 0;
    const vivas = prontas.filter((m) => !somem.has(m.conversa));
    for (let i = 0; i < vivas.length; i += LOTE) {
      // Id repetido não regrava: quem reusa o id de uma mensagem não troca o texto dela.
      entraram += (await q(`insert into whatsapp_pessoal_mensagens (pessoa, conta, conversa, id, de_mim, autor, apelido, quando, tipo, texto, midia)
        select $1, $2, x.conversa, x.id, x.de_mim, x.autor, x.apelido, x.quando, x.tipo, x.texto, x.midia
        from jsonb_to_recordset($3::jsonb) as x(conversa text, id text, de_mim boolean, autor text, apelido text, quando timestamptz, tipo text, texto text, midia jsonb)
        on conflict do nothing`, [pessoa, num, JSON.stringify(vivas.slice(i, i + LOTE))])).rowCount;
    }
    await guardarContatos(num, [...apelidos].map(([id, apelido]) => ({ par: { id, lid: null }, apelido })));
    return entraram;
  }

  // Apagada ou editada do outro lado. Numa conversa de duas pessoas só mexe em mensagem de quem pediu; no grupo o
  // administrador apaga a de qualquer um, e editar é só do autor.
  async function mudarMensagem(num, m) {
    const conversa = await idDoPar(num, m.conversa), autor = await idDoPar(num, m.autor);
    const alvo = [pessoa, num, conversa, m.id];
    if (m.acao === "apagar") {
      if (ehGrupo(conversa)) return (await q("delete from whatsapp_pessoal_mensagens where pessoa = $1 and conta = $2 and conversa = $3 and id = $4", alvo)).rowCount;
      return (await q("delete from whatsapp_pessoal_mensagens where pessoa = $1 and conta = $2 and conversa = $3 and id = $4 and de_mim = $5", [...alvo, m.deMim])).rowCount;
    }
    // Editada vira outra mensagem: a chave do áudio de antes não vale mais.
    return (await q("update whatsapp_pessoal_mensagens set texto = $5, midia = null where pessoa = $1 and conta = $2 and conversa = $3 and id = $4 and de_mim = $6 and ($6 or $7::text is null or autor = $7)",
      [...alvo, m.texto, m.deMim, ehGrupo(conversa) ? autor ?? "" : null])).rowCount;
  }
  // Apagadas "para mim" no celular: some daqui também.
  async function apagarMensagens(num, p, ids) {
    const conversa = await idDoPar(num, p);
    if (conversa) await q("delete from whatsapp_pessoal_mensagens where pessoa = $1 and conta = $2 and conversa = $3 and ($4::text[] is null or id = any($4))", [pessoa, num, conversa, ids ?? null]);
  }

  const ligar = (num) => q(`insert into whatsapp_pessoal_contas (pessoa, conta, ligada) values ($1, $2, $3)
    on conflict (pessoa) do update set conta = excluded.conta, ligada = excluded.ligada`, [pessoa, num, new Date(agora())]);
  // Sem a linha da conta nada se lê nem se envia; as mensagens ficam até a pessoa apagar ou vencerem.
  const desligar = () => q("delete from whatsapp_pessoal_contas where pessoa = $1", [pessoa]);
  async function apagarTudo() {
    lids.clear();
    await banco.transacao(async (t) => {
      for (const tabela of ["mensagens", "conversas", "contatos"]) await t(`delete from whatsapp_pessoal_${tabela} where pessoa = $1`, [pessoa]);
      // Os envios da última hora ficam só até o teto e o "sim" deles vencerem (limparVelhas).
      await t("delete from whatsapp_pessoal_envios where pessoa = $1 and quando < now() - interval '1 hour'", [pessoa]);
    });
  }
  const quantas = async () => (await q("select count(*)::int as n from whatsapp_pessoal_mensagens where pessoa = $1 and quando > $2", [pessoa, corte()])).rows[0].n;

  // --- leitura: serviço e MCP ---
  const NOME = "coalesce(ct.nome, c.nome) as nome, ct.apelido";
  const DE_CONVERSA = `from whatsapp_pessoal_conversas c
    join whatsapp_pessoal_contas k on k.pessoa = c.pessoa and k.conta = c.conta
    left join whatsapp_pessoal_contatos ct on ct.pessoa = c.pessoa and ct.conta = c.conta and ct.id = c.id
    join lateral (select m.de_mim, m.quando, m.tipo, m.texto, m.autor, m.apelido from whatsapp_pessoal_mensagens m
      where m.pessoa = c.pessoa and m.conta = c.conta and m.conversa = c.id and m.quando > $2 order by m.quando desc, m.id desc limit 1) u on true
    where c.pessoa = $1`;
  const daLinha = (r) => ({ id: r.id, nome: nomeDe(r), naAgenda: Boolean(r.nome), numero: numeroDe(r.id), grupo: ehGrupo(r.id), temporaria: r.temporaria, ultima: { deMim: r.de_mim, quando: r.quando.getTime(), tipo: r.tipo, texto: r.texto } });
  const COLUNAS = `select c.id, c.temporaria, ${NOME}, u.de_mim, u.quando, u.tipo, u.texto`;

  async function listar({ naoRespondidas = false, nome = "", limite = 20 } = {}) {
    const digitos = /^[\d\s()+-]{4,}$/.test(nome) ? nome.replace(/\D/g, "") : "";
    const { rows } = await q(`${COLUNAS} ${DE_CONVERSA}
      and (not $3::boolean or (not u.de_mim and c.id not like '%@g.us'))
      and ($4::text = '' or ${raso("coalesce(ct.nome, c.nome, '') || ' ' || coalesce(ct.apelido, '')")} like ${raso("$5::text")} or ($6::text <> '' and split_part(c.id, '@', 1) like '%' || $6))
      order by u.quando desc limit $7`, [pessoa, corte(), naoRespondidas, nome, molde(nome), digitos, limite]);
    return rows.map(daLinha);
  }

  // A conversa pedida pelo agente: o id que listar devolveu, ou o nome ou número exato. Nunca adivinha entre duas.
  async function achar(referencia) {
    const ref = String(referencia ?? "").trim();
    if (!ref) return { conversa: null, opcoes: [] };
    const { rows } = await q(`${COLUNAS} ${DE_CONVERSA} and c.id = $3`, [pessoa, corte(), ref]);
    if (rows[0]) return { conversa: daLinha(rows[0]), opcoes: [] };
    const raso2 = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^~/, "").trim();
    const opcoes = await listar({ nome: ref.replace(/^~/, ""), limite: 10 }), digitos = ref.replace(/\D/g, "");
    const iguais = opcoes.filter((c) => raso2(c.nome) === raso2(ref) || (c.numero && digitos.length >= 10 && c.numero.endsWith(digitos)));
    return iguais.length === 1 ? { conversa: iguais[0], opcoes } : { conversa: null, opcoes: iguais.length ? iguais : opcoes };
  }

  const DE_MENSAGEM = `from whatsapp_pessoal_mensagens m
    join whatsapp_pessoal_contas k on k.pessoa = m.pessoa and k.conta = m.conta
    left join whatsapp_pessoal_contatos a on a.pessoa = m.pessoa and a.conta = m.conta and a.id = m.autor`;
  const COLUNAS_M = "select m.id, m.conversa, m.de_mim, m.autor, m.quando, m.tipo, m.texto, a.nome, coalesce(a.apelido, m.apelido) as apelido";
  const daMensagem = (r) => ({ id: r.id, conversa: r.conversa, deMim: r.de_mim, autor: r.de_mim ? null : nomeDe({ id: r.autor ?? r.conversa, nome: r.nome, apelido: r.apelido }), quando: r.quando.getTime(), tipo: r.tipo, texto: r.texto });

  // As mais novas do período, da mais antiga para a mais nova.
  async function ler(conversa, { de = null, ate = null, limite = 50 } = {}) {
    const { rows } = await q(`${COLUNAS_M} ${DE_MENSAGEM} where m.pessoa = $1 and m.quando > $2 and m.conversa = $3
      and ($4::timestamptz is null or m.quando >= $4) and ($5::timestamptz is null or m.quando < $5) order by m.quando desc, m.id desc limit $6`, [pessoa, corte(), conversa, de, ate, limite]);
    return rows.reverse().map(daMensagem);
  }

  async function buscar(texto, { de = null, ate = null, limite = 20 } = {}) {
    const palavras = String(texto ?? "").split(/\s+/).filter(Boolean).slice(0, 8).map(molde);
    if (!palavras.length) return [];
    const { rows } = await q(`${COLUNAS_M}, coalesce(ct.nome, c.nome) as conversa_nome, ct.apelido as conversa_apelido ${DE_MENSAGEM}
      left join whatsapp_pessoal_conversas c on c.pessoa = m.pessoa and c.conta = m.conta and c.id = m.conversa
      left join whatsapp_pessoal_contatos ct on ct.pessoa = m.pessoa and ct.conta = m.conta and ct.id = m.conversa
      where m.pessoa = $1 and m.quando > $2 and ($3::timestamptz is null or m.quando >= $3) and ($4::timestamptz is null or m.quando < $4)
      and not exists (select 1 from unnest($5::text[]) p where ${raso("coalesce(m.texto, '')")} not like ${raso("p")})
      order by m.quando desc limit $6`, [pessoa, corte(), de, ate, palavras, limite]);
    return rows.map((r) => ({ ...daMensagem(r), conversaNome: nomeDe({ id: r.conversa, nome: r.conversa_nome, apelido: r.conversa_apelido }) }));
  }

  // Uma mensagem pelo id, com a chave do áudio (`midia`), para o serviço transcrever. Não filtra o tipo: quem chama diz
  // "não é áudio". Só aqui a chave sai do banco.
  async function lerAudio(conversa, id) {
    const { rows } = await q(`${COLUNAS_M}, m.midia ${DE_MENSAGEM} where m.pessoa = $1 and m.quando > $2 and m.conversa = $3 and m.id = $4`, [pessoa, corte(), conversa, id]);
    return rows[0] ? { ...daMensagem(rows[0]), midia: rows[0].midia } : null;
  }
  // Só áudio ainda sem texto: legenda, edição e transcrição anterior nunca são trocadas. true quando gravou.
  async function gravarTranscricao(conversa, id, texto) {
    return (await q(`update whatsapp_pessoal_mensagens m set texto = $5 from whatsapp_pessoal_contas k
      where k.pessoa = m.pessoa and k.conta = m.conta and m.pessoa = $1 and m.quando > $2 and m.conversa = $3 and m.id = $4 and m.tipo = 'áudio' and m.texto is null`,
    [pessoa, corte(), conversa, id, texto])).rowCount === 1;
  }

  return { pessoa, conta, ligar, desligar, apagarTudo, quantas, guardarContatos, guardarConversa, guardarMensagens, mudarMensagem, apagarMensagens, juntar, listar, achar, ler, buscar, lerAudio, gravarTranscricao };
}

// A limpeza do timer, para todo mundo e mesmo com o serviço parado: o que passou de 90 dias, a conversa que ficou vazia
// e os contatos de quem desligou a conta e não tem mais mensagem.
export async function limparVelhas(banco, agora = Date.now()) {
  const { rowCount } = await banco.consultar("delete from whatsapp_pessoal_mensagens where quando <= $1", [new Date(agora - GUARDA_MS)]);
  await banco.consultar(`delete from whatsapp_pessoal_conversas c where not exists (select 1 from whatsapp_pessoal_mensagens m where m.pessoa = c.pessoa and m.conta = c.conta and m.conversa = c.id)
    and (c.temporaria = 0 or not exists (select 1 from whatsapp_pessoal_contas k where k.pessoa = c.pessoa and k.conta = c.conta))`);
  await banco.consultar(`delete from whatsapp_pessoal_contatos c where not exists (select 1 from whatsapp_pessoal_contas k where k.pessoa = c.pessoa and k.conta = c.conta)
    and not exists (select 1 from whatsapp_pessoal_mensagens m where m.pessoa = c.pessoa and m.conta = c.conta)`);
  await banco.consultar("delete from whatsapp_pessoal_envios where quando < $1", [new Date(agora - 2 * 86_400_000)]);
  await banco.consultar("delete from whatsapp_pessoal_leituras where quando < $1", [new Date(agora - GUARDA_MS)]);
  return rowCount;
}
