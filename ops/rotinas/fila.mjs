// Fila das rotinas por evento: o estado da leitura de cada fonte e os itens que chegaram, no banco (painel e timer)
// ou em memória (testes). Mesma interface nas duas, como vinculosNoBanco/vinculosEmMemoria em aprovacao/rotinas.mjs.
// Estados do item: antes (existia quando a rotina nasceu), fila, rodando, feito, falhou.

const CAMPOS_FONTE = { consultada: "consultada", falhas: "falhas", avisada: "avisada", baseFeita: "base_feita", gatilho: "gatilho" };
const ESTADOS_FINAIS = ["feito", "falhou"];

const numero = (v) => (v === null || v === undefined ? null : Number(v));
const daLinha = (r) => ({
  rotina: r.rotina, item: r.item, dados: r.dados, chegou: Number(r.chegou),
  tentativas: Number(r.tentativas), avisadoEspera: !!r.avisado_espera, avisadoLimite: !!r.avisado_limite,
});

// Troca de formato de id (A31): `it.herdaDe` é o id antigo (`slug#n`). Se ele já foi visto e nenhum id novo
// (`slug#n@momento`) foi, o id novo entra como visto (feito, "migrado") e não vira item novo. Com um `@momento`
// já visto, o id novo é um pedido de verdade e segue o caminho normal.
const MIGRADO = "migrado";

export function filaNoBanco(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  async function herdado(it, agora) {
    const antigo = (await q("select 1 from rotina_itens where rotina = $1 and item = $2", [it.rotina, it.herdaDe])).rows.length;
    if (!antigo) return false;
    if ((await q("select 1 from rotina_itens where rotina = $1 and starts_with(item, $2)", [it.rotina, `${it.herdaDe}@`])).rows.length) return false;
    await q("insert into rotina_itens (rotina, item, dados, estado, chegou, terminou, motivo) values ($1, $2, $3, 'feito', $4, $4, $5) on conflict do nothing", [it.rotina, it.id, JSON.stringify(it), agora, MIGRADO]);
    return true;
  }
  return {
    async fonte(rotina) {
      const r = (await q("select consultada, falhas, avisada, base_feita, gatilho from rotina_fontes where rotina = $1", [rotina])).rows[0];
      return r ? { consultada: numero(r.consultada), falhas: Number(r.falhas), avisada: !!r.avisada, baseFeita: !!r.base_feita, gatilho: r.gatilho ?? null } : null;
    },
    async gravarFonte(rotina, campos) {
      const chaves = Object.keys(CAMPOS_FONTE).filter((k) => campos[k] !== undefined);
      const colunas = chaves.map((k) => CAMPOS_FONTE[k]);
      const valores = chaves.map((k) => campos[k]);
      const lugares = colunas.map((_, i) => `$${i + 2}`);
      const atualiza = colunas.length ? `do update set ${colunas.map((c) => `${c} = excluded.${c}`).join(", ")}` : "do nothing";
      await q(`insert into rotina_fontes (rotina${colunas.map((c) => `, ${c}`).join("")}) values ($1${lugares.map((l) => `, ${l}`).join("")}) on conflict (rotina) ${atualiza}`, [rotina, ...valores]);
    },
    async registrar(rotina, itens, { estado, agora, limite = Infinity }) {
      const entraram = [];
      for (const it of itens) {
        if (entraram.length >= limite) break;
        if (it.herdaDe && await herdado({ ...it, rotina }, agora)) continue;
        const r = await q("insert into rotina_itens (rotina, item, dados, estado, chegou) values ($1, $2, $3, $4, $5) on conflict do nothing returning item", [rotina, it.id, JSON.stringify(it), estado, agora]);
        if (r.rows.length) entraram.push(r.rows[0].item);
      }
      return entraram;
    },
    async proximo(rotinas, agora) {
      if (!rotinas.length) return null;
      const r = (await q("select rotina, item, dados, chegou, tentativas, avisado_espera, avisado_limite from rotina_itens where rotina = any($1) and estado = 'fila' and (retomar_em is null or retomar_em <= $2) order by chegou, rotina, item limit 1", [rotinas, agora])).rows[0];
      return r ? daLinha(r) : null;
    },
    async tomar(rotina, item, agora) {
      const r = await q("update rotina_itens set estado = 'rodando', comecou = $3, tentativas = tentativas + 1 where rotina = $1 and item = $2 and estado = 'fila' returning item", [rotina, item, agora]);
      return r.rows.length > 0;
    },
    async concluir(rotina, item, { estado, motivo = null, agora }) {
      if (!ESTADOS_FINAIS.includes(estado)) throw new Error(`estado final inválido: ${estado}`);
      await q("update rotina_itens set estado = $3, motivo = $4, terminou = $5 where rotina = $1 and item = $2", [rotina, item, estado, motivo, agora]);
    },
    // `devolverTentativa`: o item foi tomado (tentativas + 1) mas não chegou a rodar o modelo (o review esperando o CI);
    // a tentativa volta, senão 3 esperas o dariam por "parou 3 vezes no meio".
    async adiar(rotina, item, { retomarEm, motivo = null, devolverTentativa = false }) {
      await q("update rotina_itens set estado = 'fila', retomar_em = $3, motivo = $4, tentativas = case when $5 then greatest(tentativas - 1, 0) else tentativas end where rotina = $1 and item = $2", [rotina, item, retomarEm, motivo, devolverTentativa === true]);
    },
    // Estado da entrega guardado no item (`dados.entrega`), para a reexecução saber o que a execução anterior viu.
    async anotarEntrega(rotina, item, campos) {
      const r = await q("update rotina_itens set dados = jsonb_set(dados, '{entrega}', coalesce(dados->'entrega', '{}'::jsonb) || $3::jsonb) where rotina = $1 and item = $2 returning item", [rotina, item, JSON.stringify(campos)]);
      return r.rows.length > 0;
    },
    async marcarAvisoDeEspera(rotina, item) {
      return (await q("update rotina_itens set avisado_espera = true where rotina = $1 and item = $2 and not avisado_espera returning item", [rotina, item])).rows.length > 0;
    },
    async marcarAvisoDoLimite(rotina, item) {
      return (await q("update rotina_itens set avisado_limite = true where rotina = $1 and item = $2 and not avisado_limite returning item", [rotina, item])).rows.length > 0;
    },
    async liberarAntes(rotina, { chegou }) {
      return (await q("update rotina_itens set estado = 'fila' where rotina = $1 and estado = 'antes' and chegou = $2", [rotina, chegou])).rowCount;
    },
    // Boot do painel: só as rotinas que o painel roda (claude-code). O executor agente é do timer e tem devolverTravados.
    async devolverRodando({ rotinas }) {
      if (!rotinas?.length) return 0;
      return (await q("update rotina_itens set estado = 'fila' where estado = 'rodando' and rotina = any($1)", [rotinas])).rowCount;
    },
    async devolverTravados({ agora, idadeMs, rotinas }) {
      if (!rotinas?.length) return 0;
      return (await q("update rotina_itens set estado = 'fila' where estado = 'rodando' and comecou <= $1 and rotina = any($2)", [agora - idadeMs, rotinas])).rowCount;
    },
    async ultimas(rotina, n) {
      const r = await q(`select item, dados, estado, motivo, terminou from rotina_itens where rotina = $1 and estado = any($2) and motivo is distinct from '${MIGRADO}' order by terminou desc, item limit $3`, [rotina, ESTADOS_FINAIS, n]);
      return r.rows.map((l) => ({ item: l.item, dados: l.dados, estado: l.estado, motivo: l.motivo, terminou: numero(l.terminou) }));
    },
  };
}

export function filaEmMemoria() {
  const fontes = new Map();
  const itens = new Map(); // chave rotina\0item, na ordem de entrada
  const chave = (rotina, item) => `${rotina}\0${item}`;
  const dev = (l) => ({ rotina: l.rotina, item: l.item, dados: structuredClone(l.dados), chegou: l.chegou, tentativas: l.tentativas, avisadoEspera: l.avisadoEspera, avisadoLimite: l.avisadoLimite });
  const herdado = (rotina, it, agora) => {
    if (!itens.has(chave(rotina, it.herdaDe))) return false;
    for (const l of itens.values()) if (l.rotina === rotina && l.item.startsWith(`${it.herdaDe}@`)) return false;
    itens.set(chave(rotina, it.id), { rotina, item: it.id, dados: structuredClone(it), estado: "feito", chegou: agora, retomarEm: null, comecou: null, terminou: agora, motivo: MIGRADO, tentativas: 0, avisadoEspera: false, avisadoLimite: false });
    return true;
  };
  const devolver = (filtro) => { let n = 0; for (const l of itens.values()) if (l.estado === "rodando" && filtro(l)) { l.estado = "fila"; n++; } return n; };
  return {
    async fonte(rotina) { return fontes.has(rotina) ? { ...fontes.get(rotina) } : null; },
    async gravarFonte(rotina, campos) {
      const atual = fontes.get(rotina) ?? { consultada: null, falhas: 0, avisada: false, baseFeita: false, gatilho: null };
      for (const k of Object.keys(CAMPOS_FONTE)) if (campos[k] !== undefined) atual[k] = campos[k];
      fontes.set(rotina, atual);
    },
    async registrar(rotina, lista, { estado, agora, limite = Infinity }) {
      const entraram = [];
      for (const it of lista) {
        if (entraram.length >= limite) break;
        if (itens.has(chave(rotina, it.id))) continue;
        if (it.herdaDe && herdado(rotina, it, agora)) continue;
        itens.set(chave(rotina, it.id), { rotina, item: it.id, dados: structuredClone(it), estado, chegou: agora, retomarEm: null, comecou: null, terminou: null, motivo: null, tentativas: 0, avisadoEspera: false, avisadoLimite: false });
        entraram.push(it.id);
      }
      return entraram;
    },
    async proximo(rotinas, agora) {
      const achados = [...itens.values()].filter((l) => rotinas.includes(l.rotina) && l.estado === "fila" && (l.retomarEm === null || l.retomarEm <= agora));
      achados.sort((a, b) => a.chegou - b.chegou || (a.rotina < b.rotina ? -1 : a.rotina > b.rotina ? 1 : a.item < b.item ? -1 : a.item > b.item ? 1 : 0));
      return achados[0] ? dev(achados[0]) : null;
    },
    async tomar(rotina, item, agora) {
      const l = itens.get(chave(rotina, item));
      if (!l || l.estado !== "fila") return false;
      l.estado = "rodando"; l.comecou = agora; l.tentativas++;
      return true;
    },
    async concluir(rotina, item, { estado, motivo = null, agora }) {
      if (!ESTADOS_FINAIS.includes(estado)) throw new Error(`estado final inválido: ${estado}`);
      const l = itens.get(chave(rotina, item));
      if (l) Object.assign(l, { estado, motivo, terminou: agora });
    },
    async adiar(rotina, item, { retomarEm, motivo = null, devolverTentativa = false }) {
      const l = itens.get(chave(rotina, item));
      if (l) Object.assign(l, { estado: "fila", retomarEm, motivo, ...(devolverTentativa === true && { tentativas: Math.max(l.tentativas - 1, 0) }) });
    },
    async anotarEntrega(rotina, item, campos) {
      const l = itens.get(chave(rotina, item));
      if (!l) return false;
      l.dados.entrega = { ...(l.dados.entrega ?? {}), ...structuredClone(campos) };
      return true;
    },
    async marcarAvisoDeEspera(rotina, item) {
      const l = itens.get(chave(rotina, item));
      if (!l || l.avisadoEspera) return false;
      l.avisadoEspera = true;
      return true;
    },
    async marcarAvisoDoLimite(rotina, item) {
      const l = itens.get(chave(rotina, item));
      if (!l || l.avisadoLimite) return false;
      l.avisadoLimite = true;
      return true;
    },
    async liberarAntes(rotina, { chegou }) {
      let n = 0;
      for (const l of itens.values()) if (l.rotina === rotina && l.estado === "antes" && l.chegou === chegou) { l.estado = "fila"; n++; }
      return n;
    },
    async devolverRodando({ rotinas }) { return rotinas?.length ? devolver((l) => rotinas.includes(l.rotina)) : 0; },
    async devolverTravados({ agora, idadeMs, rotinas }) { return rotinas?.length ? devolver((l) => rotinas.includes(l.rotina) && l.comecou !== null && l.comecou <= agora - idadeMs) : 0; },
    async ultimas(rotina, n) {
      return [...itens.values()].filter((l) => l.rotina === rotina && ESTADOS_FINAIS.includes(l.estado) && l.motivo !== MIGRADO)
        .sort((a, b) => b.terminou - a.terminou || (a.item < b.item ? -1 : a.item > b.item ? 1 : 0)).slice(0, n)
        .map((l) => ({ item: l.item, dados: structuredClone(l.dados), estado: l.estado, motivo: l.motivo, terminou: l.terminou }));
    },
  };
}
