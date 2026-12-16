// Onde a fila de propostas mora: a tabela `propostas` do Postgres (migração 003).
// ops/empresa/brain.mjs valida e aplica; aqui só se guarda e se resolve. Banco fora do ar lança o erro 503
// de ops/comum/banco.mjs: quem propõe responde que não guardou, e nada cai para arquivo.
//
// `resolver(id, fazer)` trava a linha, chama `fazer(proposta)` e grava os campos que ela devolve,
// tudo numa transação: se aplicar na pasta falhar, a proposta continua pendente; dois "sim" ao mesmo
// tempo não aplicam duas vezes.

const naoPendente = (id) => new Error(`${id} não está pendente`);

export function criarFila(abrirBanco) {
  const linha = (r) => ({ ...r.dados, estado: r.estado });
  return {
    // A fila de aprovação, e também o que conta para a vaga e para a expiração.
    async pendentes() {
      const { rows } = await (await abrirBanco()).consultar("select dados, estado from propostas where estado = 'pendente' order by criada, id");
      return rows.map(linha);
    },
    async inserir(proposta) {
      await (await abrirBanco()).consultar(
        "insert into propostas (id, pessoa, tipo, dados, criada) values ($1, $2, $3, $4, $5)",
        [proposta.id, proposta.pessoa, proposta.tipo ?? "linha", JSON.stringify(proposta), proposta.criadaEm],
      );
      return proposta;
    },
    async carregar(id) {
      const { rows } = await (await abrirBanco()).consultar("select dados, estado from propostas where id = $1 and estado = 'pendente'", [id]);
      if (!rows.length) throw naoPendente(id);
      return linha(rows[0]);
    },
    async marcarAvisada(id, quando = new Date().toISOString()) {
      const { rows } = await (await abrirBanco()).consultar(
        "update propostas set dados = jsonb_set(dados, '{avisadaEm}', to_jsonb($2::text), true) where id = $1 and estado = 'pendente' returning dados, estado",
        [id, quando],
      );
      if (!rows.length) throw naoPendente(id);
      return linha(rows[0]);
    },
    async descartar(id, { estado = "expirada", motivo = "", resolvidaEm = new Date().toISOString(), resolvidaPor = null } = {}) {
      const { rows } = await (await abrirBanco()).consultar(
        `update propostas set estado = $2,
          dados = jsonb_set(jsonb_set(jsonb_set(jsonb_set(dados, '{estado}', to_jsonb($2::text), true), '{motivo}', to_jsonb($3::text), true), '{resolvidaEm}', to_jsonb($4::text), true), '{resolvidaPor}', coalesce(to_jsonb($5::text), 'null'::jsonb), true),
          motivo = $3, resolvida = $4::timestamptz, resolvida_por = $5
         where id = $1 and estado = 'pendente' returning dados, estado`,
        [id, estado, motivo, resolvidaEm, resolvidaPor],
      );
      if (!rows.length) throw naoPendente(id);
      return linha(rows[0]);
    },
    async resolver(id, fazer) {
      return (await abrirBanco()).transacao(async (q) => {
        const { rows } = await q(`select dados, estado from propostas where id = $1 and estado = 'pendente' for update`, [id]);
        if (!rows.length) throw naoPendente(id);
        const proposta = linha(rows[0]);
        const final = { ...proposta, ...(await fazer(proposta)) };
        await q(
          "update propostas set estado = $2, dados = $3, motivo = $4, resolvida = $5, resolvida_por = $6 where id = $1",
          [id, final.estado, JSON.stringify(final), final.motivo || null, final.resolvidaEm, final.resolvidaPor ?? null],
        );
        return final;
      });
    },
    // As skills propostas numa conversa (chave do gateway) ou numa sessão do painel, em qualquer estado.
    async daConversa({ conversa = null, sessao = null } = {}) {
      const { rows } = await (await abrirBanco()).consultar(
        "select dados, estado from propostas where tipo = 'skill' and ((dados->>'conversa') = $1 or (dados->>'sessao') = $2) order by criada, id",
        [conversa, sessao],
      );
      return rows.map(linha);
    },
    // Recusadas com motivo, para a colheita e o aprendizado.
    async resolvidas({ desde } = {}) {
      const { rows } = await (await abrirBanco()).consultar(
        "select dados, estado from propostas where estado <> 'pendente' and ($1::timestamptz is null or resolvida >= $1) order by resolvida",
        [desde ? new Date(desde).toISOString() : null],
      );
      return rows.map(linha);
    },
  };
}

// A mesma fila na memória do processo, para os testes que não precisam do Postgres.
export function filaEmMemoria() {
  const linhas = new Map();
  const copia = (p) => structuredClone(p);
  return {
    linhas,
    async pendentes() {
      return [...linhas.values()].filter((p) => p.estado === "pendente").sort((a, b) => a.criadaEm.localeCompare(b.criadaEm) || a.id.localeCompare(b.id)).map(copia);
    },
    async inserir(proposta) { linhas.set(proposta.id, copia(proposta)); return proposta; },
    async carregar(id) {
      const p = linhas.get(id);
      if (p?.estado !== "pendente") throw naoPendente(id);
      return copia(p);
    },
    async marcarAvisada(id, quando = new Date().toISOString()) {
      const p = linhas.get(id);
      if (p?.estado !== "pendente") throw naoPendente(id);
      const final = copia({ ...p, avisadaEm: quando });
      linhas.set(id, final);
      return copia(final);
    },
    async descartar(id, { estado = "expirada", motivo = "", resolvidaEm = new Date().toISOString(), resolvidaPor = null } = {}) {
      const p = linhas.get(id);
      if (p?.estado !== "pendente") throw naoPendente(id);
      const final = copia({ ...p, estado, motivo, resolvidaEm, resolvidaPor });
      linhas.set(id, final);
      return copia(final);
    },
    async resolver(id, fazer) {
      const p = linhas.get(id);
      if (p?.estado !== "pendente") throw naoPendente(id);
      const final = { ...copia(p), ...(await fazer(copia(p))) };
      linhas.set(id, copia(final));
      return final;
    },
    async daConversa({ conversa = null, sessao = null } = {}) {
      return [...linhas.values()]
        .filter((p) => p.tipo === "skill" && ((conversa !== null && p.conversa === conversa) || (sessao !== null && p.sessao === sessao)))
        .sort((a, b) => a.criadaEm.localeCompare(b.criadaEm) || a.id.localeCompare(b.id)).map(copia);
    },
    async resolvidas({ desde } = {}) {
      return [...linhas.values()].filter((p) => p.estado !== "pendente" && (!desde || Date.parse(p.resolvidaEm) >= desde)).map(copia);
    },
  };
}
