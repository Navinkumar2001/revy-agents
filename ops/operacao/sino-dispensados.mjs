// O que o dono tirou do sino ("×" num item ou "Limpar" na gaveta). Dispensar só esconde do sino: não aprova, não recusa,
// não decide nada; o item segue decidível na conversa do agente ou em "Esperando você". A marca vale para a `versao` que o
// painel viu: se o item muda (review nova, proposta trocada, mensagem nova na fila de envios), a versão muda e ele volta.
// Gravado no banco por pessoa, para valer em todo aparelho.

export const MAX_ITENS = 300;
// A chave do item no sino: "aprov-<id>", "prosp-12", "prosp-envios-vendas", "aviso-<id>", "fila-<id>", "colheita".
const CHAVE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
// A versão é opaca (data, id, hash), só texto de uma linha.
const VERSAO = /^[^\u0000-\u001f\u007f]{1,200}$/u;
// Marca velha não serve para nada depois que o item some; limpa na escrita.
const GUARDA_DIAS = 180;

/** `[{ chave, versao }]` validado, sem repetir chave (a última vence), ou null. */
export function lerItens(itens) {
  if (!Array.isArray(itens) || !itens.length || itens.length > MAX_ITENS) return null;
  const porChave = new Map();
  for (const i of itens) {
    if (!i || typeof i !== "object" || typeof i.chave !== "string" || typeof i.versao !== "string") return null;
    if (!CHAVE.test(i.chave) || !VERSAO.test(i.versao)) return null;
    porChave.set(i.chave, i.versao);
  }
  return [...porChave].map(([chave, versao]) => ({ chave, versao }));
}

/** Lista de chaves validada, sem repetir, ou null. */
export function lerChaves(chaves) {
  if (!Array.isArray(chaves) || !chaves.length || chaves.length > MAX_ITENS) return null;
  if (!chaves.every((c) => typeof c === "string" && CHAVE.test(c))) return null;
  return [...new Set(chaves)];
}

export function dispensadosNoBanco(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  return {
    async listar(pessoa) {
      const { rows } = await q("select chave, versao from sino_dispensados where pessoa = $1 order by dispensado desc limit 5000", [pessoa]);
      return rows.map((r) => ({ chave: r.chave, versao: r.versao }));
    },
    async dispensar(pessoa, itens) {
      await q(
        `insert into sino_dispensados (pessoa, chave, versao)
         select $1, chave, versao from unnest($2::text[], $3::text[]) as i(chave, versao)
         on conflict (pessoa, chave) do update set versao = excluded.versao, dispensado = now()`,
        [pessoa, itens.map((i) => i.chave), itens.map((i) => i.versao)],
      );
      await q(`delete from sino_dispensados where pessoa = $1 and dispensado < now() - interval '${GUARDA_DIAS} days'`, [pessoa]);
    },
    async desfazer(pessoa, chaves) {
      await q("delete from sino_dispensados where pessoa = $1 and chave = any($2::text[])", [pessoa, chaves]);
    },
  };
}

export function dispensadosEmMemoria() {
  const porPessoa = new Map();
  const de = (p) => { if (!porPessoa.has(p)) porPessoa.set(p, new Map()); return porPessoa.get(p); };
  return {
    async listar(pessoa) { return [...de(pessoa)].map(([chave, versao]) => ({ chave, versao })); },
    async dispensar(pessoa, itens) { for (const i of itens) de(pessoa).set(i.chave, i.versao); },
    async desfazer(pessoa, chaves) { for (const c of chaves) de(pessoa).delete(c); },
  };
}
