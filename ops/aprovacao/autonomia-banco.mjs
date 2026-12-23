// Onde mora o que cada agente faz sem perguntar: as tabelas da migração 040. A regra está em autonomia.mjs; aqui se guarda, se
// muda (sempre com quem mudou, histórico e aviso no sino do dono) e se apaga.
import { lerAgentes, idValido, agenteDaEntrada } from "../agente/agentes.mjs";
import { registrarAviso } from "../operacao/avisos.mjs";
import { erro } from "../comum/util.mjs";
import { tx, txFrase } from "../comum/texto.mjs";

export const SOZINHO = "sozinho", PERGUNTA = "pergunta";
// `nascido` é o criadoEm do agente: o que foi dado a um agente apagado não vale para outro com o mesmo id.
export const chaveDoAgente = ({ agente, nascido }) => `${agente}@${nascido ?? ""}`;
const DIAS_DA_CONVERSA = 180;

export function naTabela(abrirBanco) {
  const q = async (sql, valores) => (await abrirBanco()).consultar(sql, valores);
  // A mudança e a linha do histórico saem no mesmo comando; sem mudança de fato, não há histórico (nem aviso).
  const mudar = async (sql, valores) => (await q(sql, valores)).rowCount > 0;
  return {
    // [{ agente, nascido }] -> { ligados: Set de chaveDoAgente, sempre: [{ agente, nascido, conta, acao, apelido }] }
    async estado(quem) {
      const v = [quem.map((x) => x.agente), quem.map((x) => x.nascido ?? "")], par = "(agente, nascido) in (select * from unnest($1::text[], $2::text[]))";
      const [ligados, sempre] = await Promise.all([q(`select agente, nascido from autonomia_agentes where ${par}`, v), q(`select agente, nascido, conta, acao, apelido from autonomia_sempre where ${par} order by quando, acao`, v)]);
      return { ligados: new Set(ligados.rows.map(chaveDoAgente)), sempre: sempre.rows };
    },
    ligar: ({ agente, nascido }, por) => mudar(`with m as (insert into autonomia_agentes (agente, nascido, por) values ($1, $2, $3) on conflict do nothing returning agente)
      insert into autonomia_historico (agente, mudanca, por) select agente, 'ligou', $3 from m`, [agente, nascido, por]),
    desligar: ({ agente, nascido }, por) => mudar(`with m as (delete from autonomia_agentes where agente = $1 and nascido = $2 returning agente)
      insert into autonomia_historico (agente, mudanca, por) select agente, 'desligou', $3 from m`, [agente, nascido, por]),
    liberar: ({ agente, nascido }, { acao, conta, apelido = "" }, por) => mudar(`with m as (insert into autonomia_sempre (agente, nascido, conta, acao, apelido, por) values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning agente)
      insert into autonomia_historico (agente, mudanca, acao, conta, por) select agente, 'sempre', $4, $3, $6 from m`, [agente, nascido, conta, acao, apelido, por]),
    tirar: ({ agente, nascido }, { acao, conta }, por) => mudar(`with m as (delete from autonomia_sempre where agente = $1 and nascido = $2 and conta = $3 and acao = $4 returning agente)
      insert into autonomia_historico (agente, mudanca, acao, conta, por) select agente, 'voltou-a-perguntar', $4, $3, $5 from m`, [agente, nascido, conta, acao, por]),
    // Agente apagado: a escolha, as liberações e os destinos dele, de todas as pessoas. O histórico fica.
    apagar: (agente, por) => mudar(`with a as (delete from autonomia_agentes where agente = $1), s as (delete from autonomia_sempre where agente = $1),
        d as (delete from destinos_conhecidos where escopo like 'entrada:%' and split_part(split_part(escopo, '@', 1), '--', 2) = $1)
      insert into autonomia_historico (agente, mudanca, por) values ($1, 'apagou', $2)`, [agente, por]),
    async historico(agente, limite = 50) {
      return (await q("select mudanca, acao, conta, por, quando from autonomia_historico where agente = $1 order by id desc limit $2", [agente, limite])).rows;
    },
    async guardar(escopo, conta, destinos) {
      if (!escopo || !destinos.length) return;
      await q("insert into destinos_conhecidos (escopo, conta, destino) select $1, $2, d from unnest($3::text[]) d on conflict (escopo, conta, destino) do update set quando = now()", [escopo, conta, destinos]);
      if (escopo.startsWith("conversa:")) await q("delete from destinos_conhecidos where escopo like 'conversa:%' and quando < now() - make_interval(days => $1)", [DIAS_DA_CONVERSA]);
    },
    async conhecidos({ entrada, conta, conversa }, destinos) {
      return new Set((await q("select destino from destinos_conhecidos where ((escopo = $1 and conta = $2) or (escopo = $3 and conta = '')) and destino = any($4::text[])", [entrada, conta, conversa, destinos])).rows.map((r) => r.destino));
    },
  };
}

// A mesma interface na memória, para os testes da regra que não precisam do Postgres.
export function emMemoria() {
  const ligados = new Set(), sempre = [], destinos = new Set(), historico = [];
  const anotar = (agente, mudanca, por, mais = {}) => { historico.unshift({ agente, mudanca, por, acao: null, conta: null, ...mais }); return true; };
  const igual = (q, l) => (s) => chaveDoAgente(s) === chaveDoAgente(q) && s.conta === l.conta && s.acao === l.acao;
  return {
    destinos,
    async estado(quem) { const k = new Set(quem.map(chaveDoAgente)); return { ligados: new Set([...ligados].filter((x) => k.has(x))), sempre: sempre.filter((s) => k.has(chaveDoAgente(s))) }; },
    async ligar(q, por) { if (ligados.has(chaveDoAgente(q))) return false; ligados.add(chaveDoAgente(q)); return anotar(q.agente, "ligou", por); },
    async desligar(q, por) { return ligados.delete(chaveDoAgente(q)) && anotar(q.agente, "desligou", por); },
    async liberar(q, l, por) { if (sempre.some(igual(q, l))) return false; sempre.push({ agente: q.agente, nascido: q.nascido, conta: l.conta, acao: l.acao, apelido: l.apelido ?? "" }); return anotar(q.agente, "sempre", por, { acao: l.acao, conta: l.conta }); },
    async tirar(q, l, por) { const i = sempre.findIndex(igual(q, l)); if (i < 0) return false; sempre.splice(i, 1); return anotar(q.agente, "voltou-a-perguntar", por, { acao: l.acao, conta: l.conta }); },
    async apagar(agente, por) {
      for (const k of [...ligados]) if (k.split("@")[0] === agente) ligados.delete(k);
      for (let i = sempre.length; i--;) if (sempre[i].agente === agente) sempre.splice(i, 1);
      for (const d of [...destinos]) if (d.startsWith("entrada:") && d.split("\n")[0].split("@")[0].split("--")[1] === agente) destinos.delete(d);
      return anotar(agente, "apagou", por);
    },
    async historico(agente, limite = 50) { return historico.filter((h) => h.agente === agente).slice(0, limite); },
    async guardar(escopo, conta, lista) { if (escopo) for (const d of lista) destinos.add(`${escopo}\n${conta}\n${d}`); },
    async conhecidos({ entrada, conta, conversa }, lista) { return new Set(lista.filter((d) => destinos.has(`${entrada}\n${conta}\n${d}`) || destinos.has(`${conversa}\n\n${d}`))); },
  };
}

// ---- o que o dono muda ----

function agenteDe(raiz, id) {
  const todos = lerAgentes(raiz);
  if (!idValido(id) || !Object.hasOwn(todos, id)) throw erro(404, "Esse agente não existe mais.");
  return { quem: { agente: id, nascido: String(todos[id].criadoEm ?? "") }, nome: todos[id].nome ?? id };
}
const noBanco = async (fn) => { try { return await fn(); } catch (e) { console.error(`autonomia: banco falhou: ${e?.message ?? e}`); throw erro(503, "Não consegui falar com o banco agora. Nada mudou."); } };
const avisar = (raiz, id, titulo, texto) => registrarAviso(raiz, { tipo: "alerta", titulo, texto, agente: id });
const NAO_FOI = () => tx("Se não foi você, desligue em Configurar.");

// Liga e desliga o "Age sozinho" de um agente. Ligar exige `confirmo: true`, que só o "tem certeza?" da tela manda; desligar não.
export async function mudarAutonomia({ raiz, banco, por, id, autonomia, confirmo }) {
  if (![SOZINHO, PERGUNTA].includes(autonomia)) throw erro(400, "Escolha se o agente age sozinho ou pergunta antes.");
  if (autonomia === SOZINHO && confirmo !== true) throw erro(400, "Confirme que quer deixar este agente agir sozinho.");
  const { quem, nome } = agenteDe(raiz, id), liga = autonomia === SOZINHO;
  const mudou = await noBanco(() => (liga ? banco.ligar(quem, por) : banco.desligar(quem, por)));
  if (mudou) avisar(raiz, id, liga ? tx`${nome} agora age sozinho` : tx`${nome} voltou a perguntar`, liga ? `${tx`Quem mudou: ${por}.`} ${NAO_FOI()}` : tx`Quem mudou: ${por}.`);
  return { id, autonomia };
}

// A liberação na lista da tela: a ação e a conta num nome só, que a tela devolve inteiro em `tirar`.
export const nomeDaLiberacao = ({ acao, conta }) => `${acao}@${conta}`;
export async function tirarSempre({ raiz, banco, por, id, nome: qual }) {
  const { quem, nome } = agenteDe(raiz, id), m = /^([a-z0-9][a-z0-9_-]{2,199})@(.{1,200})$/.exec(typeof qual === "string" ? qual : "");
  if (!m) throw erro(400, "Ação inválida.");
  if (await noBanco(() => banco.tirar(quem, { acao: m[1], conta: m[2] }, por))) avisar(raiz, id, tx`${nome} voltou a perguntar`, tx`Quem mudou: ${por}.`);
  return { id, autonomia: await autonomiaDe({ banco, quem }) };
}
const autonomiaDe = async ({ banco, quem }) => ((await noBanco(() => banco.estado([quem]))).ligados.size ? SOZINHO : PERGUNTA);

// "Sempre deixar" do cartão: esta ação, nesta conta, deste agente. `pedido` é o registro aprovado que ofereceu isso; quem chama
// confere que é o dono. `frase`: a ação por extenso, para o aviso.
export async function liberarSempre({ raiz, banco, por, pedido, acao, frase }) {
  const { quem, nome } = agenteDe(raiz, agenteDaEntrada(pedido?.agente ?? ""));
  const conta = pedido?.alcance?.conta;
  if (pedido?.sempre !== true || !conta || !/^[a-z0-9][a-z0-9_-]{2,199}$/.test(acao ?? "")) throw erro(400, "Esta ação sempre pede o seu sim.");
  const apelido = pedido.alcance.apelido ?? "";
  if (await noBanco(() => banco.liberar(quem, { acao, conta, apelido }, por))) avisar(raiz, quem.agente, tx`${nome} não pergunta mais para isto`, `${txFrase(frase)}${apelido ? ` (${apelido})` : ""}. ${tx`Quem mudou: ${por}.`} ${NAO_FOI()}`);
}

// Junta à lista de agentes da tela o que está no banco (`comLista`: as liberações também, na ficha de um só). Banco fora: todos perguntam, que é o que eles fazem.
export async function comAutonomia({ raiz, banco, agentes, frase, comLista = false }) {
  const todos = lerAgentes(raiz), par = (id) => ({ agente: id, nascido: String(todos[id]?.criadoEm ?? "") });
  let e = { ligados: new Set(), sempre: [] };
  try { e = await banco.estado(agentes.map((a) => par(a.id))); } catch { /* todos perguntam */ }
  return agentes.map((a) => ({
    ...a, autonomia: e.ligados.has(chaveDoAgente(par(a.id))) ? SOZINHO : PERGUNTA,
    ...(comLista && { sempre: e.sempre.filter((s) => chaveDoAgente(s) === chaveDoAgente(par(a.id))).map((s) => ({ acao: nomeDaLiberacao(s), frase: `${frase(s.acao)}${s.apelido ? ` (${s.apelido})` : ""}` })) }),
  }));
}
